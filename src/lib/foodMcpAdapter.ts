/**
 * ============================================================================
 *  foodMcpAdapter — the ONLY module in SquadOrder that touches restaurant data
 * ============================================================================
 *
 * SquadOrder is a group-ordering layer that sits on top of Swiggy. Restaurant
 * discovery and menus come from Swiggy's Food MCP server (mcp.swiggy.com/food)
 * when the host signs in to Swiggy; a bundled demo campus (mock JSON) is the
 * fallback when they don't. Order placement and tracking are SIMULATED for
 * every restaurant, by design: SquadOrder demonstrates the group flow and
 * never sends an order to Swiggy.
 *
 *   SquadOrder function                     Swiggy Food MCP tool         Here
 *   --------------------------------------  ---------------------------  ---------------
 *   searchNearby(sid, lat, lng, query)  ->  search_restaurants           LIVE (read-only)
 *   snapshotSwiggyMenu(sid, id, lat, lng)-> get_restaurant_menu          LIVE (read-only)
 *   get_menu(restaurantId)              ->  (menu snapshot / mock)       snapshot or mock
 *   search_restaurants(query)           ->  search_restaurants           mock campus
 *   place_order(cart, restaurantId, ..) ->  update_food_cart +           SIMULATED
 *                                           place_food_order
 *   track_order(orderId)                ->  track_food_order             SIMULATED
 *
 * Live restaurants get ids "swg_<swiggy id>". When the host opens one, its
 * menu is fetched once with the host's Swiggy login and saved as a snapshot,
 * so roommates (who never sign in to Swiggy) read the same menu.
 * lib/swiggy/client.ts only allows read tools, so nothing here can place or
 * change a real Swiggy order.
 *
 * Mock/simulated behaviour (clearly not part of the real contract):
 *  - Mock amounts are rupees in the JSON, converted to integer paise here.
 *  - Placed orders are stored by lib/storage (standing in for Swiggy's order
 *    records) and advance through statuses on a compressed ~2 minute timeline.
 *  - MOCK_LATENCY_MS (default 150 ms) imitates a round-trip for mock calls.
 * ============================================================================
 */
import raw from "@/data/mock-restaurants.json";
import { storage } from "./storage";
import { withSwiggy } from "./swiggy/client";
import {
  isSwiggyId,
  fromSwiggyId,
  normalizeMenu,
  normalizeSearch,
  rankNearby,
  type NearbyRestaurant,
  type RawMenuPage,
  type RawSearchRestaurant,
} from "./swiggy/normalize";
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
  if (isSwiggyId(restaurantId)) {
    const menu = await (await storage()).getKv<Menu>(menuKey(restaurantId));
    if (!menu) throw new FoodMcpError("RESTAURANT_NOT_FOUND", "This Swiggy menu is no longer available. Start a new squad.");
    return menu;
  }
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

/** Mock order book lives in lib/storage.ts, so tracking survives a restart. */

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
  await (await storage()).putOrder(order);
  return order;
}

// ---------------------------------------------------------------------------
// track_order  ->  Swiggy Food MCP: order tracking
// ---------------------------------------------------------------------------

export async function track_order(orderId: string): Promise<Order> {
  await latency();
  const order = await (await storage()).getOrder(orderId);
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

// ---------------------------------------------------------------------------
// LIVE Swiggy Food MCP (read-only): nearby restaurants + menu snapshots
// ---------------------------------------------------------------------------

const menuKey = (id: string) => `swiggy:menu:${id}`;
const nearbyKey = (id: string) => `swiggy:rest:${id}`;
const MENU_TTL = 3 * 24 * 60 * 60_000; // longer than an ordered squad is kept
const SEARCH_TTL = 10 * 60_000;

/**
 * Restaurants delivering to (lat, lng) for one or more queries (Swiggy's
 * search needs a query, e.g. "biryani"). One MCP session for all queries.
 */
export async function searchNearby(
  sid: string | undefined,
  lat: number,
  lng: number,
  queries: string[],
): Promise<NearbyRestaurant[]> {
  const st = await storage();
  const at = `${lat.toFixed(3)},${lng.toFixed(3)}`;
  const lists: NearbyRestaurant[][] = [];
  const missing: string[] = [];
  for (const q of queries) {
    const hit = await st.getKv<NearbyRestaurant[]>(`swiggy:search:${at}:${q.toLowerCase()}`);
    if (hit) lists.push(hit);
    else missing.push(q);
  }
  if (missing.length) {
    await withSwiggy(sid, async (call) => {
      for (const query of missing) {
        // Sequential on purpose: Swiggy asks callers not to burst parallel calls.
        const data = await call<{ restaurants?: RawSearchRestaurant[] }>("search_restaurants", {
          latitude: lat,
          longitude: lng,
          query,
        });
        const list = normalizeSearch(data.restaurants ?? []);
        lists.push(list);
        await st.putKv(`swiggy:search:${at}:${query.toLowerCase()}`, list, SEARCH_TTL);
      }
    });
  }
  const ranked = rankNearby(lists);
  for (const r of ranked.slice(0, 40)) await st.putKv(nearbyKey(r.id), r, MENU_TTL);
  return ranked;
}

/** Fetch a live menu once (host's login) and save it for the whole squad. */
export async function snapshotSwiggyMenu(sid: string | undefined, restaurantId: string, lat: number, lng: number): Promise<Menu> {
  if (!isSwiggyId(restaurantId)) throw new FoodMcpError("RESTAURANT_NOT_FOUND", "Not a Swiggy restaurant");
  const st = await storage();
  const pages = await withSwiggy(sid, async (call) => {
    // Try the picked coordinates first. Swiggy's live server can insist on
    // one of the user's saved addresses instead; then use their default one.
    let where: Record<string, unknown> = { latitude: lat, longitude: lng };
    const fetchPage = async (page: number) => {
      try {
        return await call<RawMenuPage>("get_restaurant_menu", { restaurantId: fromSwiggyId(restaurantId), ...where, page, pageSize: 8 });
      } catch (e) {
        if (page !== 1 || !/addressId/i.test((e as Error).message)) throw e;
        where = { addressId: await defaultAddressId(call) };
        return call<RawMenuPage>("get_restaurant_menu", { restaurantId: fromSwiggyId(restaurantId), ...where, page, pageSize: 8 });
      }
    };
    const out: RawMenuPage[] = [];
    for (let page = 1; page <= 5; page++) {
      const p = await fetchPage(page);
      out.push(p);
      if (!p.hasMore) break;
    }
    return out;
  });
  if (!pages[0]?.restaurant) throw new FoodMcpError("RESTAURANT_NOT_FOUND", "Swiggy didn't return this menu.");
  const menu = normalizeMenu(pages, await st.getKv<NearbyRestaurant>(nearbyKey(restaurantId)));
  if (menu.items.length === 0) throw new FoodMcpError("MENU_EMPTY", "Nothing on this menu can be ordered right now.");
  await st.putKv(menuKey(restaurantId), menu, MENU_TTL);
  return menu;
}

/** The user's default saved Swiggy address id (used in the call only, never stored). */
async function defaultAddressId(call: <T>(name: string, args: Record<string, unknown>) => Promise<T>): Promise<string> {
  const data = await call<{
    addresses?: { id: string }[];
    pagination?: { total?: number };
    resolution?: { defaultAddressId?: string };
  }>("get_addresses", {});
  const id = data.resolution?.defaultAddressId ?? data.addresses?.[0]?.id;
  if (!id)
    throw new FoodMcpError(
      "NO_SWIGGY_ADDRESS",
      "Swiggy needs a saved delivery address to show menus. Add one in the Swiggy app, then try again.",
    );
  return id;
}
