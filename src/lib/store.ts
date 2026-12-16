/**
 * Session store + all session business rules (server only).
 *
 * Sessions are persisted through lib/storage.ts (SQLite locally, Netlify Blobs
 * on Netlify) as one JSON document per squad,
 * so a page refresh or a server restart never loses a squad.
 *
 * Concurrency rule: every mutation goes through `update()`, which does
 * load -> change -> compare-and-swap save, retrying on conflict. The change
 * function is synchronous; anything async (menu lookups, placing the order)
 * happens BEFORE `update()` is called, never inside it.
 *
 * Lifecycle and retention:
 *   open    -> locked   when the window timer runs out (or the host locks)
 *   locked  -> ordered  when the host places the one consolidated order
 *   A session is deleted CLOSED_RETENTION after its window closes if it was
 *   never ordered, or ORDERED_RETENTION after the order (time to settle the
 *   ledger). Persistence is for surviving refreshes, not for keeping squads forever.
 *
 * Restaurant data comes exclusively from foodMcpAdapter.
 */
import { storage } from "./storage";
import { get_menu, place_order, track_order } from "./foodMcpAdapter";
import { computeSplit } from "./split";
import { isValidUpiId, normalizeUpiId } from "./upi";
import type {
  CartItem,
  Member,
  MenuItem,
  Order,
  Paise,
  Restaurant,
  Session,
  SplitMethod,
  SplitResult,
} from "./types";

export class SquadError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

// Unambiguous characters only (no 0/O, 1/I/L) — easy to read out loud.
const ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
function code(len: number) {
  let s = "";
  for (let i = 0; i < len; i++) s += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
  return s;
}
const id = (prefix: string) => `${prefix}_${code(10)}`;

export const WINDOW_OPTIONS = [10, 15, 20, 30, 45] as const;
export const MAX_MEMBERS = 12;
const MAX_QTY = 20;

const HOUR = 60 * 60_000;
/** Unordered squads are kept this long after their window closes (host can still reopen). */
export const CLOSED_RETENTION = 2 * HOUR;
/** Ordered squads are kept this long after ordering, so everyone can settle up. */
export const ORDERED_RETENTION = 24 * HOUR;

// ---------------------------------------------------------------------------
// Persistence
// ---------------------------------------------------------------------------

function computeExpiry(s: Session): number {
  return s.status === "ordered" && s.orderedAt != null
    ? s.orderedAt + ORDERED_RETENTION
    : s.closesAt + CLOSED_RETENTION;
}

let lastSweep = 0;
/** Delete expired sessions, at most once a minute (per server instance). */
function sweep(now: number) {
  if (now - lastSweep < 60_000) return;
  lastSweep = now;
  storage()
    .then((st) => st.sweep(now))
    .catch((e) => console.warn("[store] sweep failed", e));
}

/** Read a session plus its storage version; 404/410 if missing or expired. */
async function read(sessionId: string): Promise<{ s: Session; version: string }> {
  const st = await storage();
  const now = Date.now();
  const got = await st.getSession(sessionId.toUpperCase());
  if (!got) throw new SquadError(404, "This squad doesn't exist, or it has expired.");
  const s = got.doc;
  // Squads saved before payments existed.
  s.hostUpiId ??= null;
  s.paymentClaims ??= {};
  s.restaurantPayment ??= null;
  if (now >= s.expiresAt) {
    await st.deleteSession(s.id);
    throw new SquadError(410, "This squad has expired.");
  }
  sweep(now); // after the lookup, so an expired squad gets a clear 410 first
  return { s, version: got.version };
}

/** Apply the lazy window-close. Returns true if it changed anything. */
function applyClock(s: Session, now = Date.now()) {
  if (s.status === "open" && now >= s.closesAt) {
    s.status = "locked";
    return true;
  }
  return false;
}

/** Load a session for reading, persisting the lazy window-close if it happened. */
async function load(sessionId: string): Promise<Session> {
  const { s, version } = await read(sessionId);
  if (applyClock(s)) {
    s.expiresAt = computeExpiry(s);
    await (await storage()).putSession(s, version); // a conflict here is harmless
  }
  return s;
}

/**
 * Load -> mutate -> compare-and-swap save, retried if someone else saved in
 * between. `fn` must be synchronous and may run more than once.
 */
async function update<T>(sessionId: string, fn: (s: Session) => T): Promise<T> {
  const st = await storage();
  for (let attempt = 0; attempt < 8; attempt++) {
    const { s, version } = await read(sessionId);
    applyClock(s);
    const result = fn(s);
    s.expiresAt = computeExpiry(s);
    if (await st.putSession(s, version)) return result;
    await new Promise((r) => setTimeout(r, 15 + Math.random() * 40 * (attempt + 1)));
  }
  throw new SquadError(503, "The squad is busy, please try again.");
}

// ---------------------------------------------------------------------------
// Guards
// ---------------------------------------------------------------------------

function mustBeMember(s: Session, memberId: string): Member {
  const m = s.members.find((x) => x.id === memberId);
  if (!m) throw new SquadError(403, "You're not part of this squad.");
  return m;
}

function mustBeHost(s: Session, memberId: string) {
  if (s.hostMemberId !== memberId) throw new SquadError(403, "Only the host can do that.");
}

function mustBeOpen(s: Session) {
  if (s.status !== "open") throw new SquadError(409, "The order window is closed.");
}

function mustNotBeOrdered(s: Session) {
  if (s.status === "ordered") throw new SquadError(409, "Already ordered.");
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

export interface SessionView {
  session: Session;
  restaurant: Restaurant;
  split: SplitResult;
  order: Order | null;
  serverTime: number;
}

export async function getSessionView(sessionId: string): Promise<SessionView> {
  const s = await load(sessionId);
  const { restaurant } = await get_menu(s.restaurantId);
  const split = computeSplit({
    members: s.members,
    items: s.items,
    fees: restaurant.fees,
    offers: restaurant.offers,
    couponCode: s.couponCode,
    method: s.splitMethod,
    customOverrides: s.customOverrides,
  });
  const order = s.orderId ? await track_order(s.orderId) : null;
  return { session: s, restaurant, split, order, serverTime: Date.now() };
}

// ---------------------------------------------------------------------------
// Session lifecycle
// ---------------------------------------------------------------------------

export async function createSession(input: {
  hostName: string;
  restaurantId: string;
  windowMinutes: number;
  splitMethod: SplitMethod;
  deliveryAddress: string;
  hostUpiId?: string | null;
}): Promise<{ sessionId: string; memberId: string }> {
  const hostName = input.hostName.trim().slice(0, 24);
  if (!hostName) throw new SquadError(400, "Please enter your name.");
  if (!(input.windowMinutes >= 1 && input.windowMinutes <= 120))
    throw new SquadError(400, "Window must be between 1 and 120 minutes.");
  if (!["equal", "proportional", "custom"].includes(input.splitMethod))
    throw new SquadError(400, "Unknown split method.");
  const hostUpiId = cleanUpi(input.hostUpiId);
  await get_menu(input.restaurantId); // validates the restaurant exists

  const now = Date.now();
  const host: Member = { id: id("mem"), name: hostName, isHost: true, joinedAt: now };
  const session: Session = {
    id: "",
    restaurantId: input.restaurantId,
    hostMemberId: host.id,
    deliveryAddress: input.deliveryAddress.trim() || "Hostel, Block C",
    createdAt: now,
    windowMinutes: input.windowMinutes,
    closesAt: now + input.windowMinutes * 60_000,
    status: "open",
    splitMethod: input.splitMethod,
    customOverrides: {},
    couponCode: null,
    members: [host],
    items: [],
    paid: { [host.id]: true }, // the host fronts the bill, so they're "paid"
    hostUpiId,
    paymentClaims: {},
    restaurantPayment: null,
    orderId: null,
    orderedAt: null,
    expiresAt: 0,
  };
  session.expiresAt = computeExpiry(session);
  const st = await storage();
  for (let attempt = 0; ; attempt++) {
    session.id = code(6);
    if (await st.putSession(session, null)) break; // null = only if the code is unused
    if (attempt > 20) throw new SquadError(503, "Couldn't create a squad, please try again.");
  }
  return { sessionId: session.id, memberId: host.id };
}

/** "" / null -> null; otherwise must look like handle@bank. */
function cleanUpi(raw: string | null | undefined): string | null {
  if (raw == null || raw.trim() === "") return null;
  if (!isValidUpiId(raw)) throw new SquadError(400, "That doesn't look like a UPI ID (e.g. name@okaxis).");
  return normalizeUpiId(raw);
}

export async function joinSession(sessionId: string, name: string): Promise<{ memberId: string }> {
  const clean = name.trim().slice(0, 24);
  if (!clean) throw new SquadError(400, "Please enter your name.");
  return update(sessionId, (s) => {
    mustBeOpen(s);
    if (s.members.length >= MAX_MEMBERS) throw new SquadError(409, "This squad is full.");
    // Make duplicate names distinguishable ("Rahul", "Rahul 2").
    let display = clean;
    for (let n = 2; s.members.some((m) => m.name.toLowerCase() === display.toLowerCase()); n++) {
      display = `${clean} ${n}`;
    }
    const member: Member = { id: id("mem"), name: display, isHost: false, joinedAt: Date.now() };
    s.members.push(member);
    s.paid[member.id] = false;
    return { memberId: member.id };
  });
}

// ---------------------------------------------------------------------------
// Cart
// ---------------------------------------------------------------------------

/** Add one of a menu item to this member's slice (or bump the quantity). */
export async function addItem(sessionId: string, memberId: string, menuItemId: string) {
  const { restaurantId } = await load(sessionId);
  const { items } = await get_menu(restaurantId); // async work first...
  const m: MenuItem | undefined = items.find((i) => i.id === menuItemId);
  if (!m) throw new SquadError(404, "That item isn't on the menu.");

  await update(sessionId, (s) => {
    // ...then a synchronous read-modify-write.
    mustBeMember(s, memberId);
    mustBeOpen(s);
    const existing = s.items.find((i) => i.memberId === memberId && i.menuItemId === menuItemId);
    if (existing) {
      existing.quantity = Math.min(MAX_QTY, existing.quantity + 1);
      return;
    }
    const item: CartItem = {
      id: id("itm"),
      memberId,
      menuItemId,
      name: m.name,
      unitPrice: m.price,
      isVeg: m.isVeg,
      quantity: 1,
      addedAt: Date.now(),
    };
    s.items.push(item);
  });
}

/** Set quantity of a cart line the member owns; 0 removes it. */
export async function setItemQuantity(sessionId: string, memberId: string, itemId: string, quantity: number) {
  if (!Number.isInteger(quantity) || quantity < 0) throw new SquadError(400, "Bad quantity.");
  await update(sessionId, (s) => {
    mustBeMember(s, memberId);
    mustBeOpen(s);
    const item = s.items.find((i) => i.id === itemId);
    if (!item) throw new SquadError(404, "Item not found.");
    if (item.memberId !== memberId) throw new SquadError(403, "You can only change your own items.");
    if (quantity === 0) s.items = s.items.filter((i) => i.id !== itemId);
    else item.quantity = Math.min(MAX_QTY, quantity);
  });
}

// ---------------------------------------------------------------------------
// Host controls
// ---------------------------------------------------------------------------

export async function lockSession(sessionId: string, memberId: string) {
  await update(sessionId, (s) => {
    mustBeHost(s, memberId);
    if (s.status === "open") {
      s.status = "locked";
      s.closesAt = Math.min(s.closesAt, Date.now());
    }
  });
}

/** Re-open a locked (not yet ordered) session for a few more minutes. */
export async function extendSession(sessionId: string, memberId: string, minutes: number) {
  await update(sessionId, (s) => {
    mustBeHost(s, memberId);
    mustNotBeOrdered(s);
    s.status = "open";
    s.closesAt = Math.max(s.closesAt, Date.now()) + minutes * 60_000;
  });
}

export async function setSplitMethod(sessionId: string, memberId: string, method: SplitMethod) {
  if (!["equal", "proportional", "custom"].includes(method)) throw new SquadError(400, "Unknown split method.");
  await update(sessionId, (s) => {
    mustBeHost(s, memberId);
    mustNotBeOrdered(s);
    s.splitMethod = method;
  });
}

/** Pin (amount) or un-pin (null) a member's final amount for the custom split. */
export async function setCustomOverride(
  sessionId: string,
  memberId: string,
  targetMemberId: string,
  amount: Paise | null,
) {
  await update(sessionId, (s) => {
    mustBeHost(s, memberId);
    mustBeMember(s, targetMemberId);
    mustNotBeOrdered(s);
    if (amount == null) delete s.customOverrides[targetMemberId];
    else s.customOverrides[targetMemberId] = Math.round(amount);
  });
}

/** null = auto-apply the best coupon. */
export async function setCoupon(sessionId: string, memberId: string, couponCode: string | null) {
  await update(sessionId, (s) => {
    mustBeHost(s, memberId);
    mustNotBeOrdered(s);
    s.couponCode = couponCode;
  });
}

/**
 * Place the one consolidated order. `payment.confirmed` stands in for the
 * host's payment to the restaurant: with the real Swiggy MCP, checkout and
 * payment happen on Swiggy's side; here the UI shows a demo QR and the host
 * taps "Simulate payment".
 */
export async function placeSquadOrder(
  sessionId: string,
  memberId: string,
  payment: { confirmed: boolean },
): Promise<Order> {
  // Validate on a snapshot...
  const view = await getSessionView(sessionId);
  const s = view.session;
  mustBeHost(s, memberId);
  mustNotBeOrdered(s);
  if (s.status === "open") throw new SquadError(409, "Lock the cart before placing the order.");
  if (s.items.length === 0) throw new SquadError(409, "The cart is empty.");
  if (view.split.errors.length) throw new SquadError(409, view.split.errors[0]);
  if (!payment?.confirmed) throw new SquadError(402, "Pay the restaurant to place the order.");

  // Merge identical items across members into single order lines.
  const merged = new Map<string, number>();
  for (const i of s.items) merged.set(i.menuItemId, (merged.get(i.menuItemId) ?? 0) + i.quantity);

  const order = await place_order(
    {
      items: [...merged].map(([menuItemId, quantity]) => ({ menuItemId, quantity })),
      couponCode: view.split.bill.couponApplied?.code ?? null,
    },
    s.restaurantId,
    s.deliveryAddress,
  );
  if (order.billTotal !== view.split.bill.total) {
    // Would indicate our split maths drifted from the platform's bill.
    console.warn(`[squad ${s.id}] bill mismatch: split=${view.split.bill.total} order=${order.billTotal}`);
  }

  // ...then record it. If a double-click raced us here, keep the first order.
  return update(sessionId, (latest) => {
    if (latest.status === "ordered" && latest.orderId) return order;
    latest.orderId = order.orderId;
    latest.orderedAt = order.placedAt;
    latest.restaurantPayment = {
      method: "UPI_DEMO",
      ref: `DEMO${order.orderId.slice(-8)}`,
      amount: order.billTotal,
      paidAt: order.placedAt,
    };
    latest.status = "ordered";
    return order;
  });
}

export async function setPaid(sessionId: string, memberId: string, targetMemberId: string, paid: boolean) {
  await update(sessionId, (s) => {
    mustBeHost(s, memberId);
    mustBeMember(s, targetMemberId);
    s.paid[targetMemberId] = paid;
    delete s.paymentClaims[targetMemberId]; // confirmed, or the host says it didn't arrive
  });
}

/** Host sets (or clears) the UPI ID members pay their share to. */
export async function setHostUpi(sessionId: string, memberId: string, upiId: string | null) {
  const clean = cleanUpi(upiId);
  await update(sessionId, (s) => {
    mustBeHost(s, memberId);
    s.hostUpiId = clean;
  });
}

/** A member says they've paid the host (or takes it back). The host confirms with setPaid. */
export async function claimPaid(sessionId: string, memberId: string, claimed: boolean) {
  await update(sessionId, (s) => {
    mustBeMember(s, memberId);
    if (s.hostMemberId === memberId) throw new SquadError(400, "The host doesn't owe themselves.");
    if (s.status !== "ordered") throw new SquadError(409, "Pay once the order is placed and the amounts are final.");
    if (s.paid[memberId]) return;
    if (claimed) s.paymentClaims[memberId] = Date.now();
    else delete s.paymentClaims[memberId];
  });
}

/** Host removes someone who joined but never added anything (keeps the ledger tidy). */
export async function removeMember(sessionId: string, memberId: string, targetMemberId: string) {
  await update(sessionId, (s) => {
    mustBeHost(s, memberId);
    mustBeMember(s, targetMemberId);
    mustNotBeOrdered(s);
    if (targetMemberId === s.hostMemberId) throw new SquadError(400, "The host can't be removed.");
    if (s.items.some((i) => i.memberId === targetMemberId))
      throw new SquadError(409, "They have items in the cart, so they can't be removed.");
    s.members = s.members.filter((m) => m.id !== targetMemberId);
    delete s.paid[targetMemberId];
    delete s.customOverrides[targetMemberId];
  });
}

// ---------------------------------------------------------------------------
// Demo helper (only exposed when the UI runs with ?demo=1)
// ---------------------------------------------------------------------------

const DEMO_NAMES = ["Priya", "Rohan", "Sneha", "Kabir", "Ananya", "Vikram", "Meera", "Arjun"];

/** Adds a simulated roommate who joins and picks 1–3 items. */
export async function addDemoRoommate(sessionId: string): Promise<void> {
  const s = await load(sessionId);
  mustBeOpen(s);
  const taken = new Set(s.members.map((m) => m.name.toLowerCase()));
  const name = DEMO_NAMES.find((n) => !taken.has(n.toLowerCase())) ?? `Roommate ${s.members.length}`;
  const { memberId } = await joinSession(sessionId, name);
  const { items } = await get_menu(s.restaurantId);
  const picks = [...items].sort(() => Math.random() - 0.5).slice(0, 1 + Math.floor(Math.random() * 3));
  for (const p of picks) await addItem(sessionId, memberId, p.id);
}
