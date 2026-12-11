/**
 * Bill calculation + fair split. PURE functions only: no I/O, no store, no
 * adapter. Every client (host & members) runs the same deterministic maths, and
 * this file is what the unit tests in split.test.ts pin down.
 *
 * Rules
 * -----
 * 1. A person's SUBTOTAL is the sum of their own items. Always paid by them.
 * 2. Shared charges (delivery fee, platform fee, small-cart fee, GST) and the
 *    coupon discount are charged ONCE for the group order, then divided:
 *      - equal        : evenly across participants
 *      - proportional : by each participant's share of the food subtotal
 *      - custom       : host pins any person's final amount; the remainder is
 *                       spread over everyone else in proportion to what they
 *                       would owe under the proportional split
 * 3. "Participants" = members with at least one item. Someone who joined but
 *    ordered nothing owes ₹0 and doesn't dilute anyone's share.
 * 4. All maths in integer paise; every component is divided with
 *    largest-remainder rounding, so shares always sum EXACTLY to the bill.
 * 5. Savings compare the group order against each participant placing the
 *    same items as their own order (paying full fees and using the best coupon
 *    they'd qualify for alone).
 */
import { allocate } from "./money";
import type {
  Bill,
  CartItem,
  Coupon,
  FeeStructure,
  Member,
  MemberShare,
  Paise,
  SplitMethod,
  SplitResult,
} from "./types";

// ---------------------------------------------------------------------------
// Single-order bill
// ---------------------------------------------------------------------------

export function couponDiscount(subtotal: Paise, coupon: Coupon | null): Paise {
  if (!coupon || subtotal <= 0 || subtotal < coupon.minOrder) return 0;
  const raw =
    coupon.type === "flat"
      ? coupon.value
      : Math.round((subtotal * coupon.value) / 100);
  const capped = coupon.maxDiscount != null ? Math.min(raw, coupon.maxDiscount) : raw;
  return Math.min(capped, subtotal);
}

/** The coupon giving the biggest discount for this subtotal, or null. */
export function bestCoupon(subtotal: Paise, offers: Coupon[]): Coupon | null {
  let best: Coupon | null = null;
  let bestAmt = 0;
  for (const c of offers) {
    const d = couponDiscount(subtotal, c);
    if (d > bestAmt) {
      best = c;
      bestAmt = d;
    }
  }
  return best;
}

export function computeBill(subtotal: Paise, fees: FeeStructure, coupon: Coupon | null): Bill {
  if (subtotal <= 0) {
    return {
      subtotal: 0, discount: 0, couponApplied: null, deliveryFee: 0,
      platformFee: 0, smallCartFee: 0, taxes: 0, total: 0,
    };
  }
  const discount = couponDiscount(subtotal, coupon);
  const smallCartFee = subtotal < fees.smallCartThreshold ? fees.smallCartFee : 0;
  const taxes = Math.round(((subtotal - discount) * fees.gstPercent) / 100);
  const total =
    subtotal - discount + fees.deliveryFee + fees.platformFee + smallCartFee + taxes;
  return {
    subtotal,
    discount,
    couponApplied: discount > 0 ? coupon : null,
    deliveryFee: fees.deliveryFee,
    platformFee: fees.platformFee,
    smallCartFee,
    taxes,
    total,
  };
}

// ---------------------------------------------------------------------------
// Group split
// ---------------------------------------------------------------------------

export interface SplitInput {
  members: Member[];
  items: CartItem[];
  fees: FeeStructure;
  offers: Coupon[];
  /** null = auto-apply the best available coupon for the group cart. */
  couponCode: string | null;
  method: SplitMethod;
  customOverrides?: Record<string, Paise>;
}

export function memberSubtotals(members: Member[], items: CartItem[]) {
  return members.map((m) => {
    const mine = items.filter((i) => i.memberId === m.id);
    return {
      member: m,
      subtotal: mine.reduce((s, i) => s + i.unitPrice * i.quantity, 0),
      itemCount: mine.reduce((s, i) => s + i.quantity, 0),
    };
  });
}

export function computeSplit(input: SplitInput): SplitResult {
  const { members, items, fees, offers, method } = input;
  const errors: string[] = [];
  const warnings: string[] = [];

  const perMember = memberSubtotals(members, items);
  const groupSubtotal = perMember.reduce((s, p) => s + p.subtotal, 0);

  // --- coupon for the group order -----------------------------------------
  let coupon: Coupon | null;
  if (input.couponCode) {
    coupon = offers.find((o) => o.code === input.couponCode) ?? null;
    if (!coupon) warnings.push(`Coupon ${input.couponCode} isn't offered by this restaurant.`);
    else if (groupSubtotal < coupon.minOrder)
      warnings.push(
        `${coupon.code} needs a cart of at least ₹${coupon.minOrder / 100} — add ₹${
          (coupon.minOrder - groupSubtotal) / 100
        } more to unlock it.`,
      );
  } else {
    coupon = bestCoupon(groupSubtotal, offers);
  }

  const bill = computeBill(groupSubtotal, fees, coupon);

  // --- divide shared components among participants ------------------------
  const participants = perMember.filter((p) => p.subtotal > 0);
  const weights =
    method === "equal"
      ? participants.map(() => 1)
      : participants.map((p) => p.subtotal); // proportional + custom baseline

  const split = (amount: Paise) => allocate(amount, weights);
  const del = split(bill.deliveryFee);
  const plat = split(bill.platformFee);
  const small = split(bill.smallCartFee);
  const tax = split(bill.taxes);
  const disc = split(bill.discount);

  const baseFinals = participants.map(
    (p, k) => p.subtotal + del[k] + plat[k] + small[k] + tax[k] - disc[k],
  );

  // --- custom overrides ----------------------------------------------------
  let finals = baseFinals.slice();
  const overridden = participants.map(() => false);
  if (method === "custom") {
    const overrides = input.customOverrides ?? {};
    for (const id of Object.keys(overrides)) {
      if (!participants.some((p) => p.member.id === id)) {
        const who = members.find((m) => m.id === id)?.name ?? id;
        warnings.push(`${who} has no items, so their pinned amount is ignored.`);
      }
    }
    const pinned = participants.map((p) => overrides[p.member.id]);
    pinned.forEach((v, k) => {
      if (v == null) return;
      if (!Number.isInteger(v) || v < 0)
        errors.push(`${participants[k].member.name}'s amount must be ₹0 or more.`);
      else overridden[k] = true;
    });

    if (errors.length === 0) {
      const pinnedSum = pinned.reduce<number>((s, v, k) => s + (overridden[k] ? v! : 0), 0);
      const remainder = bill.total - pinnedSum;
      const rest = participants.map((_, k) => k).filter((k) => !overridden[k]);

      if (remainder < 0) {
        errors.push(
          `Pinned amounts add up to ₹${pinnedSum / 100}, more than the bill total of ₹${bill.total / 100}.`,
        );
      } else if (rest.length === 0 && remainder !== 0) {
        errors.push(
          `Everyone's amount is pinned but they add up to ₹${pinnedSum / 100}, not the bill total of ₹${bill.total / 100}.`,
        );
      } else {
        const restShares = allocate(
          remainder,
          rest.map((k) => Math.max(0, baseFinals[k])),
        );
        finals = participants.map((_, k) =>
          overridden[k] ? pinned[k]! : restShares[rest.indexOf(k)],
        );
      }
    }
    if (errors.length) finals = baseFinals.slice(); // fall back, UI blocks ordering
  }

  // --- assemble shares + savings ------------------------------------------
  const shares: MemberShare[] = perMember.map((p) => {
    const k = participants.indexOf(p);
    const solo = computeBill(p.subtotal, fees, bestCoupon(p.subtotal, offers));
    if (k === -1) {
      return {
        memberId: p.member.id, name: p.member.name, itemCount: 0, subtotal: 0,
        deliveryFee: 0, platformFee: 0, smallCartFee: 0, taxes: 0, discount: 0,
        customAdjustment: 0, isOverridden: false, final: 0, soloCost: 0, saved: 0,
      };
    }
    const final = finals[k];
    if (final < 0) warnings.push(`${p.member.name}'s share comes out negative (${final / 100}).`);
    return {
      memberId: p.member.id,
      name: p.member.name,
      itemCount: p.itemCount,
      subtotal: p.subtotal,
      deliveryFee: del[k],
      platformFee: plat[k],
      smallCartFee: small[k],
      taxes: tax[k],
      discount: disc[k],
      customAdjustment: final - baseFinals[k],
      isOverridden: overridden[k],
      final,
      soloCost: solo.total,
      saved: solo.total - final,
    };
  });

  const solos = participants.map((p) =>
    computeBill(p.subtotal, fees, bestCoupon(p.subtotal, offers)),
  );
  const sum = (f: (b: Bill) => number) => solos.reduce((s, b) => s + f(b), 0);
  const n = participants.length;

  const savings = {
    deliveryFees: n > 0 ? sum((b) => b.deliveryFee) - bill.deliveryFee : 0,
    platformFees: n > 0 ? sum((b) => b.platformFee) - bill.platformFee : 0,
    smallCartFees: sum((b) => b.smallCartFee) - bill.smallCartFee,
    couponGain: bill.discount - sum((b) => b.discount),
    taxDifference: sum((b) => b.taxes) - bill.taxes,
    total: sum((b) => b.total) - bill.total,
  };

  return {
    method,
    bill,
    shares,
    participantCount: n,
    savings,
    errors,
    warnings,
  };
}
