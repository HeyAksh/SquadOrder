/**
 * Turn Swiggy Food MCP results into SquadOrder's own types (lib/types.ts).
 * Pure functions, so they're unit-tested against sample payloads.
 *
 * Assumptions, documented in one place:
 * - Prices from the MCP are rupees (Swiggy's own ₹1000 cart cap is compared
 *   against them in its docs). A menu whose median price is above ₹2,000 is
 *   treated as paise instead, as a guard.
 * - Delivery/platform/small-cart fees and GST aren't part of the menu data
 *   (Swiggy prices them in the cart, which SquadOrder never creates because
 *   ordering is simulated). We estimate them from distance and mark the
 *   restaurant `feesEstimated`.
 * - The restaurant's headline offer text ("50% OFF UPTO ₹100") is parsed into
 *   one coupon when it matches a known shape; otherwise there's no coupon.
 */
import type { Coupon, FeeStructure, Menu, MenuItem, Paise, Restaurant } from "../types";

export const SWIGGY_PREFIX = "swg_";
export const isSwiggyId = (id: string) => id.startsWith(SWIGGY_PREFIX);
export const toSwiggyId = (id: string) => `${SWIGGY_PREFIX}${id}`;
export const fromSwiggyId = (id: string) => id.slice(SWIGGY_PREFIX.length);

// --- raw shapes (from the docs' output schemas; everything optional is optional) ---

export interface RawSearchRestaurant {
  id?: string;
  name: string;
  cuisines?: string[];
  avgRating?: number;
  totalRatings?: string;
  costForTwo?: string;
  areaName?: string;
  distanceKm?: number;
  deliveryTimeMinutes?: number;
  deliveryTimeRange?: string;
  veg?: boolean;
  offer?: string;
  imageUrl?: string;
  availabilityStatus?: string;
  nextOpenTime?: string;
}

export interface RawMenuItem {
  id: string;
  name: string;
  description?: string;
  price?: number;
  inStock?: number | boolean;
  isVeg?: boolean;
  isBestseller?: boolean;
  imageUrl?: string;
}
export interface RawMenuCategory {
  title: string;
  items?: RawMenuItem[];
  subcategories?: RawMenuCategory[];
}
export interface RawMenuPage {
  restaurant: {
    id: string;
    name: string;
    areaName?: string;
    cuisines?: string[];
    avgRating?: number;
    avgRatingString?: string;
    totalRatingsString?: string;
    costForTwoMessage?: string;
    isOpen?: boolean;
    deliveryTime?: number;
    imageUrl?: string;
  };
  categories: RawMenuCategory[];
  hasMore?: boolean;
  page?: number;
}

/** What the home page lists for a nearby Swiggy restaurant. */
export interface NearbyRestaurant {
  id: string; // swg_...
  name: string;
  cuisines: string[];
  rating: number | null;
  ratingCount: string;
  area: string;
  distanceKm: number | null;
  deliveryTimeMins: number | null;
  costForTwo: Paise | null;
  offer: string | null;
  imageUrl: string | null;
  open: boolean;
  nextOpenTime: string | null;
  emoji: string;
  accentColor: string;
  pureVeg: boolean;
}

// --- helpers ---

const rupeesIn = (s: string | undefined): number | null => {
  const m = s?.replace(/,/g, "").match(/(\d+(?:\.\d+)?)/);
  return m ? Number(m[1]) : null;
};

const ACCENTS = ["#fc8019", "#e23744", "#8b5cf6", "#0ea5e9", "#16a34a", "#d97706", "#db2777"];
function accentFor(key: string) {
  let h = 0;
  for (const c of key) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return ACCENTS[h % ACCENTS.length];
}

const EMOJI_RULES: [RegExp, string][] = [
  [/biryani|pulao/i, "🍛"],
  [/pizza/i, "🍕"],
  [/burger/i, "🍔"],
  [/momo|dumpling|dim sum/i, "🥟"],
  [/noodle|chowmein|hakka|ramen|maggi/i, "🍜"],
  [/fried rice|rice bowl|\brice\b/i, "🍚"],
  [/roll|wrap|kathi|shawarma|frankie/i, "🌯"],
  [/sandwich|sub\b/i, "🥪"],
  [/fries|wedges/i, "🍟"],
  [/dosa|idli|vada|uttapam/i, "🫓"],
  [/paratha|naan|roti|kulcha|bread/i, "🫓"],
  [/thali|meal|combo/i, "🍱"],
  [/chicken|tikka|kebab|kabab|tandoori|wings/i, "🍗"],
  [/paneer/i, "🧀"],
  [/egg|omelette/i, "🍳"],
  [/fish|prawn|seafood/i, "🐟"],
  [/pasta|spaghetti|penne/i, "🍝"],
  [/salad/i, "🥗"],
  [/soup/i, "🍲"],
  [/curry|masala|dal|gravy|korma|makhani/i, "🍛"],
  [/cake|pastry|brownie/i, "🍰"],
  [/ice ?cream|sundae|kulfi/i, "🍨"],
  [/gulab|jamun|rasgulla|sweet|dessert|halwa|kheer/i, "🍮"],
  [/coffee|latte|cappuccino|espresso/i, "☕"],
  [/tea|chai/i, "🍵"],
  [/shake|smoothie|lassi/i, "🥤"],
  [/juice|lime|mojito|cooler|soda|coke|pepsi|drink|beverage/i, "🧃"],
  [/samosa|pakora|bhaji|chaat|pav/i, "🥘"],
];
export function emojiFor(...texts: (string | undefined)[]): string {
  const t = texts.filter(Boolean).join(" ");
  return EMOJI_RULES.find(([re]) => re.test(t))?.[1] ?? "🍽️";
}

const CATEGORY_RULES: [RegExp, Restaurant["category"]][] = [
  [/biryani/i, "biryani"],
  [/chinese|asian|tibetan|momos|thai/i, "chinese"],
  [/thali|north indian|south indian|home ?food|gujarati|rajasthani/i, "thali"],
  [/bakery|cafe|dessert|beverages|ice cream|sweets|coffee/i, "bakery-cafe"],
  [/burger|pizza|fast food|snacks|american|rolls/i, "fast-food"],
];
function categoryFor(cuisines: string[]): Restaurant["category"] {
  const t = cuisines.join(" ");
  return CATEGORY_RULES.find(([re]) => re.test(t))?.[1] ?? "other";
}

/** Rough Swiggy-like fees; shown as "estimated" in the UI. */
export function estimateFees(distanceKm: number | null): FeeStructure {
  const d = distanceKm ?? 3;
  const delivery = Math.min(80, 25 + Math.max(0, Math.ceil(d - 3)) * 7);
  return {
    deliveryFee: delivery * 100,
    platformFee: 1000,
    smallCartThreshold: 14900,
    smallCartFee: 2500,
    gstPercent: 5,
  };
}

/** "50% OFF UPTO ₹100" / "₹125 OFF ABOVE ₹249" / "FLAT ₹50 OFF" -> one coupon. */
export function parseOffer(text: string | null | undefined): Coupon | null {
  if (!text) return null;
  const t = text.toUpperCase().replace(/,/g, "").replace(/RS\.?\s?/g, "₹");
  const pct = t.match(/(\d{1,2})%\s*OFF(?:\s*UPTO\s*₹\s*(\d+))?(?:.*ABOVE\s*₹\s*(\d+))?/);
  if (pct) {
    return {
      code: "SWIGGYOFFER",
      description: text,
      type: "percent",
      value: Number(pct[1]),
      maxDiscount: pct[2] ? Number(pct[2]) * 100 : undefined,
      minOrder: pct[3] ? Number(pct[3]) * 100 : 0,
    };
  }
  const flat = t.match(/₹\s*(\d+)\s*OFF(?:.*ABOVE\s*₹\s*(\d+))?/);
  if (flat) {
    return {
      code: "SWIGGYOFFER",
      description: text,
      type: "flat",
      value: Number(flat[1]) * 100,
      minOrder: flat[2] ? Number(flat[2]) * 100 : 0,
    };
  }
  return null; // "ITEMS AT ₹99" etc. aren't cart coupons
}

// --- search results ---

export function normalizeSearch(raw: RawSearchRestaurant[]): NearbyRestaurant[] {
  return raw
    .filter((r) => r.id)
    .map((r) => {
      const cuisines = r.cuisines ?? [];
      const cost = rupeesIn(r.costForTwo);
      return {
        id: toSwiggyId(r.id!),
        name: r.name,
        cuisines,
        rating: typeof r.avgRating === "number" ? r.avgRating : null,
        ratingCount: r.totalRatings ?? "",
        area: r.areaName ?? "",
        distanceKm: typeof r.distanceKm === "number" ? r.distanceKm : null,
        deliveryTimeMins: r.deliveryTimeMinutes ?? rupeesIn(r.deliveryTimeRange),
        costForTwo: cost != null ? cost * 100 : null,
        offer: r.offer ?? null,
        imageUrl: r.imageUrl ?? null,
        open: (r.availabilityStatus ?? "OPEN") === "OPEN",
        nextOpenTime: r.nextOpenTime ?? null,
        emoji: emojiFor(cuisines.join(" "), r.name),
        accentColor: accentFor(r.id!),
        pureVeg: r.veg === true,
      };
    });
}

/** Merge several searches: de-duplicate, open first, then nearer and better rated. */
export function rankNearby(lists: NearbyRestaurant[][]): NearbyRestaurant[] {
  const byId = new Map<string, NearbyRestaurant>();
  for (const list of lists) for (const r of list) if (!byId.has(r.id)) byId.set(r.id, r);
  const score = (r: NearbyRestaurant) => (r.rating ?? 3.8) * 2 - (r.distanceKm ?? 4) * 0.6;
  return [...byId.values()].sort((a, b) => Number(b.open) - Number(a.open) || score(b) - score(a));
}

// --- menu ---

function flattenCategories(cats: RawMenuCategory[], parent = ""): { title: string; items: RawMenuItem[] }[] {
  return cats.flatMap((c) => {
    const title = parent ? `${parent} · ${c.title}` : c.title;
    return [
      ...(c.items?.length ? [{ title, items: c.items }] : []),
      ...(c.subcategories ? flattenCategories(c.subcategories, c.title) : []),
    ];
  });
}

/** Build a SquadOrder Menu from one or more get_restaurant_menu pages. */
export function normalizeMenu(pages: RawMenuPage[], nearby?: NearbyRestaurant | null): Menu {
  const head = pages[0].restaurant;
  const id = toSwiggyId(head.id);
  const cuisines = head.cuisines ?? nearby?.cuisines ?? [];
  const sections = pages.flatMap((p) => flattenCategories(p.categories ?? []));

  const raws = sections.flatMap((s) => s.items.map((i) => ({ section: s.title, i })));
  const prices = raws.map((x) => x.i.price ?? 0).filter((p) => p > 0).sort((a, b) => a - b);
  const median = prices.length ? prices[Math.floor(prices.length / 2)] : 0;
  const toPaise = (p: number) => Math.round(median > 2000 ? p : p * 100);

  const seen = new Set<string>();
  const items: MenuItem[] = [];
  for (const { section, i } of raws) {
    if (seen.has(i.id) || !i.price || i.price <= 0) continue;
    if (i.inStock === 0 || i.inStock === false) continue; // out of stock right now
    seen.add(i.id);
    items.push({
      id: i.id,
      restaurantId: id,
      name: i.name,
      description: i.description ?? "",
      price: toPaise(i.price),
      isVeg: i.isVeg !== false,
      category: section,
      bestseller: i.isBestseller === true,
      emoji: emojiFor(i.name, section),
      imageUrl: i.imageUrl || undefined,
    });
  }

  const distanceKm = nearby?.distanceKm ?? null;
  const offer = parseOffer(nearby?.offer);
  const cost = rupeesIn(head.costForTwoMessage);
  const restaurant: Restaurant = {
    id,
    name: head.name,
    cuisines,
    category: categoryFor(cuisines),
    rating: head.avgRating ?? (Number(head.avgRatingString) || nearby?.rating || 0),
    ratingCount: head.totalRatingsString ?? nearby?.ratingCount ?? "",
    deliveryTimeMins: head.deliveryTime ?? nearby?.deliveryTimeMins ?? 35,
    distanceKm: distanceKm ?? 0,
    costForTwo: cost != null ? cost * 100 : nearby?.costForTwo ?? 0,
    area: head.areaName ?? nearby?.area ?? "",
    emoji: nearby?.emoji ?? emojiFor(cuisines.join(" "), head.name),
    accentColor: nearby?.accentColor ?? accentFor(head.id),
    fees: estimateFees(distanceKm),
    offers: offer ? [offer] : [],
    source: "swiggy",
    imageUrl: head.imageUrl ?? nearby?.imageUrl ?? undefined,
    feesEstimated: true,
  };
  return { restaurant, categories: [...new Set(items.map((i) => i.category))], items };
}
