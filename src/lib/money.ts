import type { Paise } from "./types";

export const rupees = (r: number): Paise => Math.round(r * 100);

/** ₹1,234 or ₹1,234.50 (Indian digit grouping). */
export function formatINR(p: Paise, opts: { forceDecimals?: boolean } = {}): string {
  const negative = p < 0;
  const abs = Math.abs(p);
  const hasPaise = abs % 100 !== 0;
  const str = (abs / 100).toLocaleString("en-IN", {
    minimumFractionDigits: hasPaise || opts.forceDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  });
  return `${negative ? "−" : ""}₹${str}`;
}

/**
 * Split an integer `total` into integer parts proportional to `weights`, such
 * that the parts sum EXACTLY to `total` (largest-remainder / Hamilton method).
 *
 * - Negative totals are supported (used for discounts).
 * - If every weight is 0, the total is split equally.
 * - Ties on the leftover paise go to the earliest index, so results are
 *   deterministic (same inputs -> same split on every client).
 */
export function allocate(total: number, weights: number[]): number[] {
  const n = weights.length;
  if (n === 0) return [];
  if (total < 0) return allocate(-total, weights).map((x) => (x === 0 ? 0 : -x));
  if (weights.some((w) => w < 0)) throw new Error("allocate: weights must be >= 0");

  const sumW = weights.reduce((a, b) => a + b, 0);
  const w = sumW === 0 ? weights.map(() => 1) : weights;
  const W = sumW === 0 ? n : sumW;

  const exact = w.map((wi) => (total * wi) / W);
  const floors = exact.map(Math.floor);
  let leftover = total - floors.reduce((a, b) => a + b, 0);

  const order = exact
    .map((x, i) => ({ i, frac: x - Math.floor(x) }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);

  for (let k = 0; leftover > 0; k = (k + 1) % n, leftover--) {
    floors[order[k].i] += 1;
  }
  return floors;
}
