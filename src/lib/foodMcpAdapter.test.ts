import { describe, expect, it } from "vitest";
import { get_menu, place_order, search_restaurants, track_order } from "./foodMcpAdapter";

describe("foodMcpAdapter (mock)", () => {
  it("search_restaurants returns all for empty query and filters by cuisine/dish", async () => {
    expect((await search_restaurants("")).length).toBe(6);
    expect((await search_restaurants("momos")).map((r) => r.id)).toEqual(["rst_wok_on_fire"]);
    expect((await search_restaurants("thali")).map((r) => r.id)).toContain("rst_annapurna_thali");
  });

  it("get_menu returns prices in paise with fees and offers", async () => {
    const menu = await get_menu("rst_burger_baba");
    expect(menu.items.find((i) => i.id === "bb-01")?.price).toBe(7900);
    expect(menu.restaurant.fees.deliveryFee).toBe(3500);
    expect(menu.categories).toContain("Burgers");
    await expect(get_menu("nope")).rejects.toThrow(/No restaurant/);
  });

  it("place_order re-prices from the menu and track_order returns status", async () => {
    const order = await place_order(
      { items: [{ menuItemId: "bb-01", quantity: 2 }, { menuItemId: "bb-08", quantity: 1 }], couponCode: null },
      "rst_burger_baba",
      "Room 214, Block C",
    );
    // 2×79 + 109 = 267; +35 +10 + 5% GST (13.35) = 325.35
    expect(order.billTotal).toBe(32535);
    const tracked = await track_order(order.orderId);
    expect(tracked.status).toBe("PLACED");
    await expect(
      place_order({ items: [{ menuItemId: "zz", quantity: 1 }] }, "rst_burger_baba", "x"),
    ).rejects.toThrow(/not on the menu/);
  });
});
