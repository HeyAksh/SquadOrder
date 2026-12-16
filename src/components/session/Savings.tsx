"use client";

import { PiggyBank } from "lucide-react";
import { Money, cx } from "@/components/ui";
import { formatINR } from "@/lib/money";
import { useCountUp } from "@/lib/useCountUp";
import type { SplitResult } from "@/lib/types";

/** The business-impact moment: what the squad saved vs ordering separately. */
export function SavingsHero({ split, meId, compact }: { split: SplitResult; meId?: string; compact?: boolean }) {
  const n = split.participantCount;
  const sv = split.savings;
  const separate = split.bill.total + sv.total;
  const me = split.shares.find((s) => s.memberId === meId);
  // Counts up from ₹0 when the banner first appears (the cart-lock moment).
  const shownTotal = useCountUp(sv.total, { duration: 1400, delay: 200, enabled: !compact });

  if (n < 2) {
    return (
      <div className="rounded-2xl border-2 border-dashed border-emerald-300 bg-emerald-50 p-5 text-emerald-800">
        <p className="font-extrabold">Savings kick in with 2+ people ordering</p>
        <p className="text-sm">Every extra roommate saves the squad another {formatINR(split.bill.deliveryFee)} delivery fee.</p>
      </div>
    );
  }

  const discountAndTax = sv.couponGain + sv.taxDifference;
  const chips = [
    { amt: sv.deliveryFees, label: `delivery fee${n > 1 ? "s" : ""} · ${n} → 1` },
    { amt: sv.platformFees, label: `platform fees · ${n} → 1` },
    { amt: sv.smallCartFees, label: "small-cart fees avoided" },
    { amt: discountAndTax, label: discountAndTax >= 0 ? "bigger squad coupon" : "coupon & GST difference" },
  ].filter((c) => c.amt !== 0);

  return (
    <div className="animate-pop relative overflow-hidden rounded-3xl bg-gradient-to-br from-emerald-600 to-emerald-800 p-5 text-white shadow-lg shadow-emerald-700/25 sm:p-6">
      <div className="pointer-events-none absolute -right-8 -top-8 h-40 w-40 rounded-full bg-white/10 blur-2xl" />
      <div className="relative flex items-start gap-4">
        <span className="hidden h-14 w-14 shrink-0 place-items-center rounded-2xl bg-white/15 sm:grid">
          <PiggyBank className="h-8 w-8" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold uppercase tracking-wide text-emerald-100">Your squad saved</p>
          <p className={cx("font-extrabold leading-none tracking-tight", compact ? "text-4xl" : "text-5xl sm:text-6xl")}>
            {formatINR(shownTotal)}
          </p>
          <p className="mt-1 text-sm text-emerald-100">
            vs {n} people ordering separately
            {me && me.subtotal > 0 && (
              <>
                {" · "}
                <b className="text-white">you {me.saved >= 0 ? "save" : "pay"} {formatINR(Math.abs(me.saved))}{me.saved < 0 ? " extra" : ""}</b>
              </>
            )}
          </p>
        </div>
      </div>

      {!compact && (
        <div className="relative mt-5 space-y-2 text-sm">
          <Bar label={`${n} separate orders`} amount={separate} pct={100} muted />
          <Bar label="1 squad order" amount={split.bill.total} pct={(split.bill.total / separate) * 100} />
        </div>
      )}

      <div className="relative mt-4 flex flex-wrap gap-2">
        {chips.map((c) => (
          <span key={c.label} className="rounded-full bg-white/15 px-3 py-1 text-xs font-semibold">
            <b>{formatINR(c.amt)}</b> {c.label}
          </span>
        ))}
      </div>
    </div>
  );
}

function Bar({ label, amount, pct, muted }: { label: string; amount: number; pct: number; muted?: boolean }) {
  return (
    <div>
      <div className="mb-1 flex justify-between text-xs font-semibold text-emerald-50">
        <span>{label}</span>
        <Money p={amount} className={cx("font-extrabold", muted && "line-through decoration-2 opacity-80")} />
      </div>
      <div className="h-2.5 overflow-hidden rounded-full bg-black/20">
        <div className={cx("h-full rounded-full transition-all duration-1000", muted ? "bg-white/40" : "bg-white")} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}
