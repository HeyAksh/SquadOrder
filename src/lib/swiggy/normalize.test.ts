import { describe, expect, it } from "vitest";
import { computeBill } from "../split";
import { emojiFor, estimateFees, normalizeMenu, normalizeSearch, parseOffer, rankNearby, type RawMenuPage } from "./normalize";

const search = normalizeSearch([
  {
    id: "123",
    name: "Meghana Foods",
    cuisines: ["Biryani", "Andhra"],
    avgRating: 4.5,
    totalRatings: "10K+",
    costForTwo: "₹500 for two",
    areaName: "Koramangala",
    distanceKm: 2.1,
    deliveryTimeMinutes: 32,
    offer: "50% OFF UPTO ₹100",
    imageUrl: "https://media-assets.swiggy.com/x.jpg",
    availabilityStatus: "OPEN",
  },
  { id: "456", name: "Far Pizza", cuisines: ["Pizzas"], avgRating: 4.6, distanceKm: 9.5, availabilityStatus: "OPEN" },
  { id: "789", name: "Closed Cafe", cuisines: ["Cafe"], avgRating: 4.9, distanceKm: 0.5, availabilityStatus: "CLOSED", nextOpenTime: "8 AM" },
  { name: "No id" },
]);

describe("Swiggy search normalisation", () => {
  it("maps fields and prefixes ids", () => {
    expect(search).toHaveLength(3);
    expect(search[0]).toMatchObject({
      id: "swg_123",
      rating: 4.5,
      costForTwo: 50000,
      distanceKm: 2.1,
      deliveryTimeMins: 32,
      open: true,
      emoji: "🍛",
    });
    expect(search[2]).toMatchObject({ open: false, nextOpenTime: "8 AM" });
  });
  it("ranks open first, then near and well rated, without duplicates", () => {
    const ranked = rankNearby([search, [search[0]]]);
    expect(ranked.map((r) => r.id)).toEqual(["swg_123", "swg_456", "swg_789"]);
  });
});

describe("offers and fees", () => {
  it("parses common offer texts", () => {
    expect(parseOffer("50% OFF UPTO ₹100")).toMatchObject({ type: "percent", value: 50, maxDiscount: 10000, minOrder: 0 });
    expect(parseOffer("₹125 OFF ABOVE ₹249")).toMatchObject({ type: "flat", value: 12500, minOrder: 24900 });
    expect(parseOffer("FLAT ₹50 OFF")).toMatchObject({ type: "flat", value: 5000 });
    expect(parseOffer("ITEMS AT ₹99")).toBeNull();
    expect(parseOffer(undefined)).toBeNull();
  });
  it("estimates delivery by distance, capped", () => {
    expect(estimateFees(2).deliveryFee).toBe(2500);
    expect(estimateFees(5.2).deliveryFee).toBe(2500 + 3 * 700);
    expect(estimateFees(40).deliveryFee).toBe(8000);
  });
  it("guesses dish emoji", () => {
    expect(emojiFor("Chicken Dum Biryani")).toBe("🍛");
    expect(emojiFor("Veg Momos")).toBe("🥟");
    expect(emojiFor("Something Unknown")).toBe("🍽️");
  });
});

describe("menu normalisation", () => {
  const pages: RawMenuPage[] = [
    {
      restaurant: { id: "123", name: "Meghana Foods", cuisines: ["Biryani"], avgRating: 4.5, deliveryTime: 30, costForTwoMessage: "₹500 for two" },
      categories: [
        {
          title: "Recommended",
          items: [
            { id: "a", name: "Chicken Biryani", price: 320, isVeg: false, isBestseller: true, imageUrl: "https://img/a.jpg" },
            { id: "b", name: "Paneer Biryani", price: 290, isVeg: true },
            { id: "z", name: "Sold out", price: 100, inStock: 0 },
          ],
        },
      ],
      hasMore: true,
    },
    {
      restaurant: { id: "123", name: "Meghana Foods" },
      categories: [
        {
          title: "Starters",
          subcategories: [{ title: "Veg", items: [{ id: "c", name: "Gobi 65", price: 210, isVeg: true }, { id: "a", name: "dup", price: 1 }] }],
        },
      ],
      hasMore: false,
    },
  ];
  const nearby = search[0];
  const menu = normalizeMenu(pages, nearby);

  it("flattens categories, converts to paise, drops sold-out and duplicates", () => {
    expect(menu.items.map((i) => [i.id, i.price, i.category])).toEqual([
      ["a", 32000, "Recommended"],
      ["b", 29000, "Recommended"],
      ["c", 21000, "Starters · Veg"],
    ]);
    expect(menu.items[0]).toMatchObject({ restaurantId: "swg_123", bestseller: true, imageUrl: "https://img/a.jpg", isVeg: false });
  });
  it("builds a restaurant with estimated fees and the parsed offer", () => {
    expect(menu.restaurant).toMatchObject({
      id: "swg_123",
      source: "swiggy",
      feesEstimated: true,
      costForTwo: 50000,
      distanceKm: 2.1,
      offers: [{ code: "SWIGGYOFFER", type: "percent", value: 50 }],
    });
    // The bill maths work on it like any other restaurant.
    const bill = computeBill(32000 + 29000, menu.restaurant.fees, menu.restaurant.offers[0]);
    expect(bill.discount).toBe(10000); // 50% capped at ₹100
  });
  it("treats very large prices as paise", () => {
    const m = normalizeMenu([{ restaurant: { id: "9", name: "X" }, categories: [{ title: "A", items: [{ id: "1", name: "Thing", price: 25000 }] }] }]);
    expect(m.items[0].price).toBe(25000);
  });
});
