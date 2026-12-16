/**
 * ============================================================================
 *  foodMcpAdapter — the ONLY module in SquadOrder that touches restaurant data
 * ============================================================================
 *
 * SquadOrder is a group-ordering layer that sits on top of Swiggy. Restaurant
 * discovery, menus, order placement and tracking all belong to Swiggy and are
 * exposed through Swiggy's Food MCP server (mcp.swiggy.com/food).
 *
 * For this prototype the four functions below run against local mock data
 * (src/data/mock-restaurants.json). Each one mirrors the shape of a Swiggy
 * Food MCP tool:
 *
 *   Mock function here                              Swiggy Food MCP tool
 *   ----------------------------------------------  -----------------------------
 *   search_restaurants(query, location)          -> restaurant discovery / search
 *   get_menu(restaurantId)                        -> restaurant menu (+ fees, offers)
 *   place_order(cart, restaurantId, address)      -> place order (one per squad)
 *   track_order(orderId)                          -> order status / tracking
 *
 * Exact tool names and argument schemas should be confirmed against the
 * Builders Club documentation once API access is granted.
 *
 * Swapping in the real thing: replace the bodies of these four functions with
 * calls through an MCP client (e.g. `client.callTool({ name, arguments })`) and
 * map the response onto the types in lib/types.ts. Nothing else in the app
 * imports the mock JSON, so this is a one-file change.
 *
 * Mock-only behaviour (clearly not part of the real contract):
 *  - Amounts in the JSON are rupees; they are converted to integer paise here.
 *  - Placed orders are kept in the `mock_orders` SQLite table (standing in for
 *    Swiggy's own order records) and advance through statuses on a compressed
 *    timeline (about 2 minutes end-to-end) so the demo video shows tracking.
 *  - A small artificial latency (MOCK_LATENCY_MS, default 150 ms) imitates a
 *    network round-trip so loading states are realistic.
 * ============================================================================
 */
import raw from "@/data/mock-restaurants.json";
import { db } from "./db";
import { computeBill } from "./split";
import type { Menu, MenuItem, Order, OrderLine, OrderStatus, Restaurant } from "./types";

// ---------------------------------------------------------------------------
// Mock data loading (rupees -> paise)
// ---------------------------------------------------------------------------

type RawData = typeof raw;
type RawRestaurant = RawData["restaurants"][number];

const toPaise = (r: number) => Math.round(r * 100);

function mapRestaurant(r: RawRestaurant): Restaurant {
  return {
    id: r.id,
    name: r.name,
    cuisines: r.cuisines,
    category: r.category as Restaurant["category"],
    rating: r.rating,
    ratingCount: r.ratingCount,
    deliveryTimeMins: r.deliveryTimeMins,
    distanceKm: r.distanceKm,
    costForTwo: toPaise(r.costForTwo),
    area: r.area,
    emoji: r.emoji,
    accentColor: r.accentColor,
    fees: {
      deliveryFee: toPaise(r.fees.deliveryFee),
      platformFee: toPaise(r.fees.platformFee),
      smallCartThreshold: toPaise(r.fees.smallCartThreshold),
      smallCartFee: toPaise(r.fees.smallCartFee),
      gstPercent: r.fees.gstPercent,
    },
    offers: r.offers.map((o) => ({
      code: o.code,
      description: o.description,
      type: o.type as "flat" | "percent",
      value: o.type === "flat" ? toPaise(o.value) : o.value,
      maxDiscount: "maxDiscount" in o && o.maxDiscount != null ? toPaise(o.maxDiscount) : undefined,
      minOrder: toPaise(o.minOrder),
    })),
  };
}

function mapMenuItem(restaurantId: string, m: RawRestaurant["menu"][number]): MenuItem {
  return {
    id: m.id,
    restaurantId,
    name: m.name,
    description: m.description,
    price: toPaise(m.price),
    isVeg: m.isVeg,
    category: m.category,
    bestseller: "bestseller" in m ? Boolean(m.bestseller) : false,
    emoji: m.emoji,
  };
}

const RESTAURANTS: Restaurant[] = raw.restaurants.map(mapRestaurant);
const MENUS: Map<string, MenuItem[]> = new Map(
  raw.restaurants.map((r) => [r.id, r.menu.map((m) => mapMenuItem(r.id, m))]),
);

export const DEFAULT_LOCATION = raw.defaultLocation;

const LATENCY = Number(process.env.MOCK_LATENCY_MS ?? 150);
const latency = () => (LATENCY > 0 ? new Promise((r) => setTimeout(r, LATENCY)) : Promise.resolve());

export class FoodMcpError extends Error {
  constructor(public code: string, message: string) {
    super(message);
  }
}

// ---------------------------------------------------------------------------
// search_restaurants  ->  Swiggy Food MCP: restaurant discovery / search
// ---------------------------------------------------------------------------

export interface Location {
  label?: string;
  lat: number;
  lng: number;
}

export async function search_restaurants(
  query: string,
  location: Location = DEFAULT_LOCATION,
): Promise<Restaurant[]> {
  await latency();
  void location; // mock: every restaurant delivers to the default campus location
  const q = query.trim().toLowerCase();
  if (!q) return RESTAURANTS;
  return RESTAURANTS.filter((r) => {
    const haystack = [
      r.name,
      r.category,
      r.area,
      ...r.cuisines,
      ...(MENUS.get(r.id) ?? []).map((m) => m.name),
    ]
      .join(" ")
      .toLowerCase();
    return q.split(/\s+/).every((word) => haystack.includes(word));
  });
}

// ---------------------------------------------------------------------------
// get_menu  ->  Swiggy Food MCP: restaurant menu
// ---------------------------------------------------------------------------

export async function get_menu(restaurantId: string): Promise<Menu> {
  await latency();
  const restaurant = RESTAURANTS.find((r) => r.id === restaurantId);
  const items = MENUS.get(restaurantId);
  if (!restaurant || !items) {
    throw new FoodMcpError("RESTAURANT_NOT_FOUND", `No restaurant with id ${restaurantId}`);
  }
  const categories = [...new Set(items.map((i) => i.category))];
  return { restaurant, categories, items };
}

// ---------------------------------------------------------------------------
// place_order  ->  Swiggy Food MCP: place order
// ---------------------------------------------------------------------------

export interface OrderCart {
  items: { menuItemId: string; quantity: number }[];
  couponCode?: string | null;
}

/** Mock order book, persisted so tracking survives a server restart. */
const ORDER_RETENTION_MS = 3 * 24 * 60 * 60_000;
function saveOrder(order: Order) {
  const conn = db();
  conn.prepare("DELETE FROM mock_orders WHERE created_at < ?").run(Date.now() - ORDER_RETENTION_MS);
  conn.prepare("INSERT INTO mock_orders (order_id, data, created_at) VALUES (?, ?, ?)").run(
    order.orderId,
    JSON.stringify(order),
    order.placedAt,
  );
}
function loadOrder(orderId: string): Order | null {
  const row = db().prepare("SELECT data FROM mock_orders WHERE order_id = ?").get(orderId) as
    | { data: string }
    | undefined;
  return row ? (JSON.parse(row.data) as Order) : null;
}

/** Seconds after placing at which each status is reached (compressed for demo). */
const TIMELINE: { status: OrderStatus; afterSec: number }[] = [
  { status: "PLACED", afterSec: 0 },
  { status: "CONFIRMED", afterSec: 8 },
  { status: "PREPARING", afterSec: 20 },
  { status: "OUT_FOR_DELIVERY", afterSec: 60 },
  { status: "DELIVERED", afterSec: 120 },
];

const PARTNERS = [
  { name: "Ravi K.", phone: "+91 98XXX XX214" },
  { name: "Imran S.", phone: "+91 97XXX XX538" },
  { name: "Suresh P.", phone: "+91 99XXX XX071" },
];

export async function place_order(
  cart: OrderCart,
  restaurantId: string,
  deliveryAddress: string,
): Promise<Order> {
  await latency();
  const { restaurant, items: menu } = await get_menu(restaurantId);
  if (cart.items.length === 0) throw new FoodMcpError("EMPTY_CART", "Cart is empty");

  // Re-price server-side from the menu (never trust client prices).
  const lines: OrderLine[] = cart.items.map(({ menuItemId, quantity }) => {
    const m = menu.find((x) => x.id === menuItemId);
    if (!m) throw new FoodMcpError("ITEM_UNAVAILABLE", `Item ${menuItemId} is not on the menu`);
    if (!Number.isInteger(quantity) || quantity < 1)
      throw new FoodMcpError("BAD_QUANTITY", `Bad quantity for ${m.name}`);
    return { menuItemId, name: m.name, quantity, unitPrice: m.price };
  });

  const subtotal = lines.reduce((s, l) => s + l.unitPrice * l.quantity, 0);
  const coupon = cart.couponCode
    ? restaurant.offers.find((o) => o.code === cart.couponCode) ?? null
    : null;
  const bill = computeBill(subtotal, restaurant.fees, coupon);

  const now = Date.now();
  const orderId = `SWG${now.toString().slice(-8)}${Math.floor(Math.random() * 90 + 10)}`;
  const order: Order = {
    orderId,
    restaurantId,
    restaurantName: restaurant.name,
    lines,
    deliveryAddress,
    couponCode: bill.couponApplied?.code ?? null,
    billTotal: bill.total,
    placedAt: now,
    status: "PLACED",
    statusHistory: [{ status: "PLACED", at: now }],
    etaMinutes: restaurant.deliveryTimeMins,
  };
  saveOrder(order);
  return order;
}

// ---------------------------------------------------------------------------
// track_order  ->  Swiggy Food MCP: order tracking
// ---------------------------------------------------------------------------

export async function track_order(orderId: string): Promise<Order> {
  await latency();
  const order = loadOrder(orderId);
  if (!order) throw new FoodMcpError("ORDER_NOT_FOUND", `No order ${orderId}`);

  const elapsedSec = (Date.now() - order.placedAt) / 1000;
  const reached = TIMELINE.filter((t) => elapsedSec >= t.afterSec);
  order.status = reached[reached.length - 1].status;
  order.statusHistory = reached.map((t) => ({
    status: t.status,
    at: order.placedAt + t.afterSec * 1000,
  }));

  const total = TIMELINE[TIMELINE.length - 1].afterSec;
  const fractionLeft = Math.max(0, 1 - elapsedSec / total);
  const fullEta = RESTAURANTS.find((r) => r.id === order.restaurantId)?.deliveryTimeMins ?? 30;
  order.etaMinutes = order.status === "DELIVERED" ? 0 : Math.max(1, Math.round(fullEta * fractionLeft));

  if (order.status === "OUT_FOR_DELIVERY" || order.status === "DELIVERED") {
    order.deliveryPartner ??= PARTNERS[order.orderId.charCodeAt(order.orderId.length - 1) % PARTNERS.length];
  }
  return order; // status is derived from placedAt, so nothing needs saving
}
