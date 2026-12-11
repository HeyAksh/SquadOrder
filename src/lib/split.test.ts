import { describe, expect, it } from "vitest";
import { allocate } from "./money";
import { bestCoupon, computeBill, computeSplit, type SplitInput } from "./split";
import type { CartItem, Coupon, FeeStructure, Member } from "./types";

// Burger Baba's real mock config, in paise.
const fees: FeeStructure = {
  deliveryFee: 3500,
  platformFee: 1000,
  smallCartThreshold: 14900,
  smallCartFee: 2500,
  gstPercent: 5,
};
const offers: Coupon[] = [
  { code: "SQUAD75", description: "", type: "flat", value: 7500, minOrder: 49900 },
  { code: "BABA20", description: "", type: "percent", value: 20, maxDiscount: 6000, minOrder: 24900 },
];

const m = (id: string, name: string, isHost = false): Member => ({ id, name, isHost, joinedAt: 0 });
const members = [m("a", "Aakash", true), m("p", "Priya"), m("r", "Rohan"), m("s", "Sneha"), m("k", "Kabir")];

let n = 0;
const item = (memberId: string, name: string, rupees: number, quantity = 1): CartItem => ({
  id: `i${n++}`, memberId, menuItemId: name, name, unitPrice: rupees * 100, isVeg: true, quantity, addedAt: 0,
});
const items = [
  item("a", "Crispy Chicken Burger", 159), item("a", "Peri-Peri Fries", 109), // 268
  item("p", "Paneer Makhani Burger", 149), item("p", "Cold Coffee", 89),      // 238
  item("r", "Aloo Tikki Burger", 79), item("r", "Coke", 45),                 // 124
  item("s", "Veg Crunch Wrap", 119),                                          // 119
  // Kabir joined but ordered nothing
];

const base: SplitInput = { members, items, fees, offers, couponCode: null, method: "equal" };
const byName = (r: ReturnType<typeof computeSplit>, name: string) => r.shares.find((s) => s.name === name)!;
const sumFinals = (r: ReturnType<typeof computeSplit>) => r.shares.reduce((s, x) => s + x.final, 0);

describe("allocate (largest remainder)", () => {
  it("always sums exactly to the total", () => {
    expect(allocate(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(allocate(1000, [3, 3, 3, 1]).reduce((a, b) => a + b)).toBe(1000);
    expect(allocate(-7500, [1, 1, 1, 1])).toEqual([-1875, -1875, -1875, -1875]);
    expect(allocate(10, [0, 0])).toEqual([5, 5]);
  });
});

describe("single-order bill", () => {
  it("auto-picks the bigger coupon", () => {
    expect(bestCoupon(74900, offers)?.code).toBe("SQUAD75"); // ₹75 beats 20% capped at ₹60
    expect(bestCoupon(26800, offers)?.code).toBe("BABA20");
    expect(bestCoupon(23800, offers)).toBeNull();
  });

  it("group bill: ₹749 food − ₹75 + ₹35 delivery + ₹10 platform + 5% GST", () => {
    const b = computeBill(74900, fees, offers[0]);
    expect(b).toMatchObject({ discount: 7500, taxes: 3370, smallCartFee: 0, total: 75270 });
  });

  it("charges the small-cart fee below ₹149", () => {
    expect(computeBill(11900, fees, null)).toMatchObject({ smallCartFee: 2500, total: 19495 });
  });
});

describe("computeSplit", () => {
  it("equal: shared charges split evenly across the 4 people who ordered", () => {
    const r = computeSplit(base);
    expect(r.participantCount).toBe(4);
    expect(r.bill.total).toBe(75270);
    expect(sumFinals(r)).toBe(75270);
    // shared = 3500 + 1000 + 3370 − 7500 = 370 paise -> 92.5 each -> 93,93,92,92
    expect(byName(r, "Aakash").final).toBe(26800 + 93);
    expect(byName(r, "Sneha").final).toBe(11900 + 92);
    expect(byName(r, "Kabir").final).toBe(0);
  });

  it("proportional: shared charges follow each person's food subtotal", () => {
    const r = computeSplit({ ...base, method: "proportional" });
    expect(sumFinals(r)).toBe(75270);
    const a = byName(r, "Aakash");
    // 370 * 268/749 ≈ 132.4 paise; each component is rounded separately, so allow ±2 paise
    expect(Math.abs(a.deliveryFee + a.platformFee + a.taxes - a.discount - 132.4)).toBeLessThanOrEqual(2);
    expect(byName(r, "Kabir").final).toBe(0);
  });

  it("custom: pin Rohan at ₹100, remainder spread over the other three", () => {
    const r = computeSplit({ ...base, method: "custom", customOverrides: { r: 10000 } });
    expect(r.errors).toEqual([]);
    expect(byName(r, "Rohan").final).toBe(10000);
    expect(byName(r, "Rohan").isOverridden).toBe(true);
    expect(sumFinals(r)).toBe(75270);
    // Others absorb Rohan's ~₹24.6 discount, in proportion to their own amounts.
    expect(byName(r, "Aakash").customAdjustment).toBeGreaterThan(0);
  });

  it("custom: rejects pins that exceed the bill or don't add up", () => {
    expect(computeSplit({ ...base, method: "custom", customOverrides: { r: 90000 } }).errors).toHaveLength(1);
    const allPinned = { a: 20000, p: 20000, r: 20000, s: 10000 };
    expect(computeSplit({ ...base, method: "custom", customOverrides: allPinned }).errors).toHaveLength(1);
  });

  it("savings: compares against each person ordering alone", () => {
    const r = computeSplit(base);
    // Solo: Aakash ₹270.12 (BABA20), Priya ₹294.90, Rohan ₹200.20 & Sneha ₹194.95 (small-cart fee)
    expect(r.shares.map((s) => s.soloCost)).toEqual([27012, 29490, 20020, 19495, 0]);
    expect(r.savings.deliveryFees).toBe(3 * 3500);
    expect(r.savings.platformFees).toBe(3 * 1000);
    expect(r.savings.smallCartFees).toBe(2 * 2500);
    expect(r.savings.couponGain).toBe(7500 - 5360);
    expect(r.savings.total).toBe(96017 - 75270);
    const { deliveryFees, platformFees, smallCartFees, couponGain, taxDifference, total } = r.savings;
    expect(deliveryFees + platformFees + smallCartFees + couponGain + taxDifference).toBe(total);
    expect(r.shares.reduce((s, x) => s + x.saved, 0)).toBe(total);
  });

  it("warns when a chosen coupon isn't unlocked yet", () => {
    const r = computeSplit({ ...base, items: items.slice(0, 2), couponCode: "SQUAD75" });
    expect(r.bill.discount).toBe(0);
    expect(r.warnings[0]).toMatch(/add ₹231 more/);
  });

  it("empty cart is all zeros", () => {
    const r = computeSplit({ ...base, items: [] });
    expect(r.bill.total).toBe(0);
    expect(r.savings.total).toBe(0);
  });
});
