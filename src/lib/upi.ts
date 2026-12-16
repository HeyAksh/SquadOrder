/**
 * UPI helpers (shared by server and browser).
 *
 * Members pay the host with a standard UPI "intent" link encoded as a QR:
 *   upi://pay?pa=<vpa>&pn=<name>&am=<rupees>&cu=INR&tn=<note>
 * Every UPI app (GPay, PhonePe, Paytm, BHIM...) understands it. Money goes
 * straight from the member's bank to the host's; SquadOrder never touches it,
 * which is also why the app can't verify payment by itself: the member taps
 * "I've paid" and the host confirms.
 */
import type { Paise } from "./types";

/** handle@psp, e.g. aakash.k@okaxis or 9876543210@ybl */
const UPI_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{1,255}@[a-zA-Z][a-zA-Z0-9]{1,63}$/;

export function normalizeUpiId(raw: string): string {
  return raw.trim().toLowerCase();
}

export function isValidUpiId(raw: string): boolean {
  return UPI_RE.test(normalizeUpiId(raw));
}

/** Paise -> "123.45" (UPI wants rupees with at most 2 decimals). */
export function upiAmount(p: Paise): string {
  return (Math.max(0, Math.round(p)) / 100).toFixed(2);
}

export function upiPayUri(input: { upiId: string; payeeName: string; amount: Paise; note: string }): string {
  const q = new URLSearchParams({
    pa: normalizeUpiId(input.upiId),
    pn: input.payeeName.slice(0, 40),
    am: upiAmount(input.amount),
    cu: "INR",
    tn: input.note.slice(0, 50),
  });
  // UPI apps expect %20 (not "+") for spaces, and a literal @ in the UPI ID.
  return `upi://pay?${q.toString().replace(/\+/g, "%20").replace(/%40/g, "@")}`;
}
