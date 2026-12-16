"use client";

import { useEffect, useState } from "react";
import { Lock, Minus, Plus, ShoppingBag, UserMinus } from "lucide-react";
import { Avatar, Button, Money, VegMark, cx } from "@/components/ui";
import type { SessionView } from "@/lib/client";
import { formatINR } from "@/lib/money";
import { couponDiscount } from "@/lib/split";

/** Next coupon the squad hasn't unlocked yet (only if it beats the current one). */
export function nextUnlock(view: SessionView) {
  const sub = view.split.bill.subtotal;
  const current = view.split.bill.discount;
  return view.restaurant.offers
    .filter((o) => o.minOrder > sub)
    .map((o) => ({ offer: o, need: o.minOrder - sub, gain: couponDiscount(o.minOrder, o) }))
    .filter((x) => x.gain > current)
    .sort((a, b) => a.need - b.need)[0];
}

export function UnlockBanner({ view }: { view: SessionView }) {
  const sub = view.split.bill.subtotal;
  const next = nextUnlock(view);
  const applied = view.split.bill.couponApplied;
  if (!next && !applied) return null;
  const pct = next ? Math.min(100, (sub / next.offer.minOrder) * 100) : 100;
  return (
    <div className="rounded-2xl bg-gradient-to-r from-brand-500 to-orange-400 p-4 text-white shadow-md shadow-brand-500/20">
      {applied && (
        <p className="text-sm font-bold">
          🎉 {applied.code} unlocked: {formatINR(view.split.bill.discount)} off the squad order
        </p>
      )}
      {next && (
        <>
          <p className={cx("text-sm", applied ? "mt-1 text-white/85" : "font-bold")}>
            Add <b>{formatINR(next.need)}</b> more as a squad to unlock <b>{formatINR(next.gain)} off</b> ({next.offer.code})
          </p>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/25">
            <div className="h-full rounded-full bg-white transition-all duration-700" style={{ width: `${pct}%` }} />
          </div>
        </>
      )}
    </div>
  );
}

/** Host-only, two taps: "Remove" -> "Remove Kabir?" (resets after a few seconds). */
export function RemoveMemberButton({ name, onRemove }: { name: string; onRemove: () => void }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(t);
  }, [armed]);
  return (
    <button
      onClick={() => (armed ? onRemove() : setArmed(true))}
      className={cx(
        "flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-xs font-bold transition",
        armed ? "bg-red-600 text-white" : "text-muted hover:bg-black/5",
      )}
      aria-label={`Remove ${name} from the squad`}
    >
      <UserMinus className="h-3.5 w-3.5" />
      {armed ? `Remove ${name}?` : "Remove"}
    </button>
  );
}

export function SquadCart({
  view,
  meId,
  freshIds,
  onSetQty,
  onLock,
  locking,
  onRemoveMember,
}: {
  view: SessionView;
  meId: string;
  freshIds: Set<string>;
  onSetQty: (itemId: string, qty: number) => void;
  onRemoveMember?: (memberId: string) => void;
  onLock?: () => void;
  locking?: boolean;
}) {
  const { session: s, split } = view;
  const isHost = s.hostMemberId === meId;
  const host = s.members.find((m) => m.isHost)!;
  const itemCount = s.items.reduce((n, i) => n + i.quantity, 0);
  const myShare = split.shares.find((x) => x.memberId === meId);
  // Me first, then everyone else in join order.
  const members = [...s.members].sort((a, b) => (a.id === meId ? -1 : b.id === meId ? 1 : 0));

  return (
    <div className="flex flex-col rounded-2xl bg-white shadow-sm">
      <div className="flex items-center justify-between border-b border-black/5 px-4 py-3">
        <h2 className="flex items-center gap-2 text-lg font-extrabold">
          <ShoppingBag className="h-5 w-5" /> Squad cart
        </h2>
        <span className="flex items-center gap-1.5 text-xs font-bold text-emerald-600">
          <span className="relative flex h-2 w-2">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
          </span>
          LIVE · {itemCount} item{itemCount === 1 ? "" : "s"}
        </span>
      </div>

      <div className="divide-y divide-black/5">
        {members.map((m) => {
          const items = s.items.filter((i) => i.memberId === m.id);
          const sub = items.reduce((t, i) => t + i.unitPrice * i.quantity, 0);
          const isMe = m.id === meId;
          return (
            <div key={m.id} className={cx("px-4 py-3", isMe && "bg-brand-50/40")}>
              <div className="flex items-center gap-2">
                <Avatar name={m.name} size={28} />
                <span className="flex-1 truncate text-sm font-extrabold">
                  {m.name}
                  {isMe && <span className="ml-1 font-semibold text-muted">(you)</span>}
                  {m.isHost && <span className="ml-1.5 rounded bg-ink px-1.5 py-0.5 text-[10px] font-bold text-white">HOST</span>}
                </span>
                {items.length === 0 && isHost && !m.isHost && onRemoveMember ? (
                  <RemoveMemberButton name={m.name} onRemove={() => onRemoveMember(m.id)} />
                ) : (
                  <Money p={sub} className="text-sm font-bold" />
                )}
              </div>
              {items.length === 0 ? (
                <p className="mt-1 pl-9 text-xs italic text-muted">{isMe ? "Add something from the menu" : "Still browsing the menu…"}</p>
              ) : (
                <ul className="mt-1.5 space-y-1 pl-9">
                  {items.map((i) => (
                    <li key={i.id} className={cx("flex items-center gap-2 rounded-md text-sm", freshIds.has(i.id) && "animate-flash-in")}>
                      <VegMark veg={i.isVeg} />
                      <span className="min-w-0 flex-1 truncate">{i.name}</span>
                      {isMe && s.status === "open" ? (
                        <span className="flex items-center rounded-md border border-black/10 text-brand-600">
                          <button onClick={() => onSetQty(i.id, i.quantity - 1)} className="px-1.5 py-0.5" aria-label="Remove one">
                            <Minus className="h-3 w-3" />
                          </button>
                          <span className="w-4 text-center text-xs font-extrabold">{i.quantity}</span>
                          <button onClick={() => onSetQty(i.id, i.quantity + 1)} className="px-1.5 py-0.5" aria-label="Add one">
                            <Plus className="h-3 w-3" />
                          </button>
                        </span>
                      ) : (
                        <span className="text-xs font-bold text-muted">×{i.quantity}</span>
                      )}
                      <Money p={i.unitPrice * i.quantity} className="w-14 text-right text-xs text-muted" />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </div>

      <div className="space-y-2 border-t border-black/5 bg-black/[0.015] px-4 py-3 text-sm">
        <div className="flex justify-between">
          <span className="text-muted">Squad food total</span>
          <Money p={split.bill.subtotal} className="font-bold" />
        </div>
        {split.savings.total > 0 && (
          <div className="flex justify-between font-bold text-emerald-700">
            <span>Squad saving so far</span>
            <Money p={split.savings.total} />
          </div>
        )}
        {myShare && myShare.subtotal > 0 && (
          <div className="flex justify-between">
            <span className="text-muted">Your estimated share</span>
            <Money p={myShare.final} className="font-extrabold" />
          </div>
        )}
        {isHost && onLock ? (
          <Button className="mt-1 w-full" variant="dark" onClick={onLock} loading={locking} disabled={itemCount === 0}>
            <Lock className="h-4 w-4" /> Lock cart & review split
          </Button>
        ) : (
          <p className="pt-1 text-center text-xs text-muted">{host.name} will lock the cart when the timer ends.</p>
        )}
      </div>
    </div>
  );
}
