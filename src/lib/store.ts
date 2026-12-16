/**
 * Session store + all session business rules (server only).
 *
 * Sessions are persisted in SQLite (lib/db.ts) as one JSON document per row,
 * so a page refresh or a server restart never loses a squad.
 *
 * Concurrency rule: every mutation goes through `update()`, which does
 * load -> change -> save synchronously. Anything async (menu lookups, placing
 * the order) happens BEFORE `update()` is called, never inside it.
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
import { db } from "./db";
import { get_menu, place_order, track_order } from "./foodMcpAdapter";
import { computeSplit } from "./split";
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

function save(s: Session) {
  s.expiresAt = computeExpiry(s);
  db()
    .prepare(
      `INSERT INTO sessions (id, data, status, expires_at, updated_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET data = excluded.data, status = excluded.status,
         expires_at = excluded.expires_at, updated_at = excluded.updated_at`,
    )
    .run(s.id, JSON.stringify(s), s.status, s.expiresAt, Date.now());
}

let lastSweep = 0;
/** Delete expired sessions, at most once a minute. */
function sweep(now: number) {
  if (now - lastSweep < 60_000) return;
  lastSweep = now;
  db().prepare("DELETE FROM sessions WHERE expires_at < ?").run(now);
}

/** Load a session, apply the lazy window-close, and persist that if it changed. */
function load(sessionId: string): Session {
  const now = Date.now();
  const row = db().prepare("SELECT data FROM sessions WHERE id = ?").get(sessionId.toUpperCase()) as
    | { data: string }
    | undefined;
  if (!row) throw new SquadError(404, "This squad doesn't exist, or it has expired.");
  const s = JSON.parse(row.data) as Session;
  if (now >= s.expiresAt) {
    db().prepare("DELETE FROM sessions WHERE id = ?").run(s.id);
    throw new SquadError(410, "This squad has expired.");
  }
  if (s.status === "open" && now >= s.closesAt) {
    s.status = "locked";
    save(s);
  }
  sweep(now); // after the lookup, so an expired squad gets a clear 410 first
  return s;
}

/** Load -> mutate -> save, synchronously (no awaits inside `fn`). */
function update<T>(sessionId: string, fn: (s: Session) => T): T {
  const s = load(sessionId);
  const result = fn(s);
  save(s);
  return result;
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
  const s = load(sessionId);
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
}): Promise<{ sessionId: string; memberId: string }> {
  const hostName = input.hostName.trim().slice(0, 24);
  if (!hostName) throw new SquadError(400, "Please enter your name.");
  if (!(input.windowMinutes >= 1 && input.windowMinutes <= 120))
    throw new SquadError(400, "Window must be between 1 and 120 minutes.");
  if (!["equal", "proportional", "custom"].includes(input.splitMethod))
    throw new SquadError(400, "Unknown split method.");
  await get_menu(input.restaurantId); // validates the restaurant exists

  const exists = db().prepare("SELECT 1 FROM sessions WHERE id = ?");
  let sessionId = code(6);
  while (exists.get(sessionId)) sessionId = code(6);

  const now = Date.now();
  const host: Member = { id: id("mem"), name: hostName, isHost: true, joinedAt: now };
  save({
    id: sessionId,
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
    orderId: null,
    orderedAt: null,
    expiresAt: 0, // set by save()
  });
  return { sessionId, memberId: host.id };
}

export function joinSession(sessionId: string, name: string): { memberId: string } {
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
  const { restaurantId } = load(sessionId);
  const { items } = await get_menu(restaurantId); // async work first...
  const m: MenuItem | undefined = items.find((i) => i.id === menuItemId);
  if (!m) throw new SquadError(404, "That item isn't on the menu.");

  update(sessionId, (s) => {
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
export function setItemQuantity(sessionId: string, memberId: string, itemId: string, quantity: number) {
  if (!Number.isInteger(quantity) || quantity < 0) throw new SquadError(400, "Bad quantity.");
  update(sessionId, (s) => {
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

export function lockSession(sessionId: string, memberId: string) {
  update(sessionId, (s) => {
    mustBeHost(s, memberId);
    if (s.status === "open") {
      s.status = "locked";
      s.closesAt = Math.min(s.closesAt, Date.now());
    }
  });
}

/** Re-open a locked (not yet ordered) session for a few more minutes. */
export function extendSession(sessionId: string, memberId: string, minutes: number) {
  update(sessionId, (s) => {
    mustBeHost(s, memberId);
    mustNotBeOrdered(s);
    s.status = "open";
    s.closesAt = Math.max(s.closesAt, Date.now()) + minutes * 60_000;
  });
}

export function setSplitMethod(sessionId: string, memberId: string, method: SplitMethod) {
  if (!["equal", "proportional", "custom"].includes(method)) throw new SquadError(400, "Unknown split method.");
  update(sessionId, (s) => {
    mustBeHost(s, memberId);
    mustNotBeOrdered(s);
    s.splitMethod = method;
  });
}

/** Pin (amount) or un-pin (null) a member's final amount for the custom split. */
export function setCustomOverride(
  sessionId: string,
  memberId: string,
  targetMemberId: string,
  amount: Paise | null,
) {
  update(sessionId, (s) => {
    mustBeHost(s, memberId);
    mustBeMember(s, targetMemberId);
    mustNotBeOrdered(s);
    if (amount == null) delete s.customOverrides[targetMemberId];
    else s.customOverrides[targetMemberId] = Math.round(amount);
  });
}

/** null = auto-apply the best coupon. */
export function setCoupon(sessionId: string, memberId: string, couponCode: string | null) {
  update(sessionId, (s) => {
    mustBeHost(s, memberId);
    mustNotBeOrdered(s);
    s.couponCode = couponCode;
  });
}

export async function placeSquadOrder(sessionId: string, memberId: string): Promise<Order> {
  // Validate on a snapshot...
  const view = await getSessionView(sessionId);
  const s = view.session;
  mustBeHost(s, memberId);
  mustNotBeOrdered(s);
  if (s.status === "open") throw new SquadError(409, "Lock the cart before placing the order.");
  if (s.items.length === 0) throw new SquadError(409, "The cart is empty.");
  if (view.split.errors.length) throw new SquadError(409, view.split.errors[0]);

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
    latest.status = "ordered";
    return order;
  });
}

export function setPaid(sessionId: string, memberId: string, targetMemberId: string, paid: boolean) {
  update(sessionId, (s) => {
    mustBeHost(s, memberId);
    mustBeMember(s, targetMemberId);
    s.paid[targetMemberId] = paid;
  });
}

// ---------------------------------------------------------------------------
// Demo helper (only exposed when the UI runs with ?demo=1)
// ---------------------------------------------------------------------------

const DEMO_NAMES = ["Priya", "Rohan", "Sneha", "Kabir", "Ananya", "Vikram", "Meera", "Arjun"];

/** Adds a simulated roommate who joins and picks 1–3 items. */
export async function addDemoRoommate(sessionId: string): Promise<void> {
  const s = load(sessionId);
  mustBeOpen(s);
  const taken = new Set(s.members.map((m) => m.name.toLowerCase()));
  const name = DEMO_NAMES.find((n) => !taken.has(n.toLowerCase())) ?? `Roommate ${s.members.length}`;
  const { memberId } = joinSession(sessionId, name);
  const { items } = await get_menu(s.restaurantId);
  const picks = [...items].sort(() => Math.random() - 0.5).slice(0, 1 + Math.floor(Math.random() * 3));
  for (const p of picks) await addItem(sessionId, memberId, p.id);
}
