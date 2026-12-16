"use client";

import { Bike, Check, ChefHat, CircleCheckBig, Home, Phone, Receipt, Wallet } from "lucide-react";
import { useState } from "react";
import { Avatar, Card, Money, VegMark, cx } from "@/components/ui";
import type { SessionView } from "@/lib/client";
import { formatINR } from "@/lib/money";
import type { OrderStatus } from "@/lib/types";
import { HostUpiCard, PayHostCard } from "./Payments";
import { SavingsHero } from "./Savings";

type Act = (body: Record<string, unknown>) => Promise<unknown>;

const STEPS: { status: OrderStatus; label: string; icon: typeof Check; headline: string }[] = [
  { status: "PLACED", label: "Placed", icon: Receipt, headline: "Order placed" },
  { status: "CONFIRMED", label: "Confirmed", icon: CircleCheckBig, headline: "Restaurant confirmed your order" },
  { status: "PREPARING", label: "Cooking", icon: ChefHat, headline: "Your squad's food is being prepared" },
  { status: "OUT_FOR_DELIVERY", label: "On the way", icon: Bike, headline: "On the way to your hostel" },
  { status: "DELIVERED", label: "Delivered", icon: Home, headline: "Delivered. Enjoy, squad! 🎉" },
];

export function OrderPanel({ view, meId, act }: { view: SessionView; meId: string; act: Act }) {
  const { session: s, split, order, restaurant: r } = view;
  const isHost = s.hostMemberId === meId;
  const host = s.members.find((m) => m.isHost)!;
  const [showItems, setShowItems] = useState(false);
  if (!order) return null;

  const stepIdx = STEPS.findIndex((x) => x.status === order.status);
  const step = STEPS[stepIdx];
  const me = split.shares.find((x) => x.memberId === meId);
  const payers = split.shares.filter((x) => x.subtotal > 0 && x.memberId !== s.hostMemberId);
  const owedToHost = payers.reduce((t, x) => t + x.final, 0);
  const collected = payers.filter((x) => s.paid[x.memberId]).reduce((t, x) => t + x.final, 0);
  const itemCount = order.lines.reduce((n, l) => n + l.quantity, 0);

  return (
    <div className="mx-auto max-w-2xl space-y-4 px-4 py-5 pb-16">
      {/* Tracking */}
      <Card className="overflow-hidden">
        <div className="bg-ink p-5 text-white">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-bold uppercase tracking-wide text-brand-200">Squad order #{order.orderId}</p>
              <p className="mt-1 text-xl font-extrabold leading-tight">{step.headline}</p>
              <p className="mt-1 text-sm text-white/70">
                1 order · {split.participantCount} people · {itemCount} items · {r.name}
              </p>
              {r.source === "swiggy" && (
                <p className="mt-2 inline-block rounded-md bg-white/10 px-2 py-0.5 text-[11px] font-bold text-amber-200">
                  Simulated order: real Swiggy menu, nothing was sent to Swiggy
                </p>
              )}
            </div>
            {order.status !== "DELIVERED" && (
              <div className="shrink-0 rounded-2xl bg-white/10 px-3 py-2 text-center">
                <p className="text-2xl font-extrabold leading-none">{order.etaMinutes}</p>
                <p className="text-[10px] font-bold uppercase text-white/60">mins</p>
              </div>
            )}
          </div>
        </div>
        <div className="px-5 py-5">
          <div className="relative flex justify-between">
            <div className="absolute left-4 right-4 top-4 h-1 rounded bg-black/10" />
            <div
              className="absolute left-4 top-4 h-1 rounded bg-brand-500 transition-all duration-1000"
              style={{ width: `calc((100% - 2rem) * ${stepIdx / (STEPS.length - 1)})` }}
            />
            {STEPS.map((st, i) => (
              <div key={st.status} className="relative flex w-14 flex-col items-center gap-1.5">
                <span
                  className={cx(
                    "grid h-9 w-9 place-items-center rounded-full border-2 transition",
                    i < stepIdx && "border-brand-500 bg-brand-500 text-white",
                    i === stepIdx && "animate-pop border-brand-500 bg-white text-brand-600 ring-4 ring-brand-500/20",
                    i > stepIdx && "border-black/10 bg-white text-black/30",
                  )}
                >
                  {i < stepIdx ? <Check className="h-4 w-4" /> : <st.icon className="h-4 w-4" />}
                </span>
                <span className={cx("text-center text-[11px] font-bold", i <= stepIdx ? "text-ink" : "text-muted")}>{st.label}</span>
              </div>
            ))}
          </div>
          {order.deliveryPartner && (
            <div className="mt-5 flex items-center gap-3 rounded-xl bg-black/[0.03] p-3">
              <span className="grid h-10 w-10 place-items-center rounded-full bg-brand-50 text-brand-600">
                <Bike className="h-5 w-5" />
              </span>
              <div className="flex-1 text-sm">
                <p className="font-extrabold">{order.deliveryPartner.name}</p>
                <p className="text-xs text-muted">Your delivery partner · one drop at {order.deliveryAddress}</p>
              </div>
              <span className="grid h-9 w-9 place-items-center rounded-full bg-white shadow-sm">
                <Phone className="h-4 w-4" />
              </span>
            </div>
          )}
        </div>
      </Card>

      {/* Your amount */}
      {isHost ? (
        <Card className="p-5">
          <p className="flex items-center gap-2 text-sm font-bold text-muted">
            <Wallet className="h-4 w-4" /> You paid {formatINR(order.billTotal)} for the squad
          </p>
          <p className="mt-1 text-2xl font-extrabold">
            {formatINR(collected)} <span className="text-base font-semibold text-muted">of {formatINR(owedToHost)} collected</span>
          </p>
          <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-black/5">
            <div className="h-full rounded-full bg-emerald-500 transition-all duration-700" style={{ width: `${owedToHost ? (collected / owedToHost) * 100 : 100}%` }} />
          </div>
          {me && me.subtotal > 0 && (
            <p className="mt-2 text-xs text-muted">Your own share: {formatINR(me.final)}</p>
          )}
          {s.restaurantPayment && (
            <p className="mt-1 text-xs text-muted">
              Restaurant payment {s.restaurantPayment.ref} (demo) · {formatINR(s.restaurantPayment.amount)}
            </p>
          )}
        </Card>
      ) : (
        <PayHostCard view={view} meId={meId} act={act} />
      )}

      {isHost && <HostUpiCard view={view} meId={meId} act={act} compact />}

      {/* Ledger */}
      <Card className="p-4">
        <h3 className="mb-2 text-sm font-extrabold">
          Squad ledger {isHost && <span className="font-semibold text-muted">· confirm once the money arrives</span>}
        </h3>
        <div className="divide-y divide-black/5">
          {split.shares
            .filter((x) => x.subtotal > 0)
            .map((x) => {
              const isHostRow = x.memberId === s.hostMemberId;
              const paid = s.paid[x.memberId];
              const claimed = !paid && s.paymentClaims[x.memberId] != null;
              return (
                <div key={x.memberId} className="flex items-center gap-3 py-2.5">
                  <Avatar name={x.name} size={34} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-extrabold">
                      {x.name}
                      {x.memberId === meId && <span className="ml-1 font-semibold text-muted">(you)</span>}
                    </p>
                    <p className={cx("text-xs", claimed ? "font-bold text-sky-700" : "text-muted")}>
                      {isHostRow ? "Paid the restaurant" : paid ? "Settled up" : claimed ? "Says they've paid" : `Owes ${host.name}`}
                    </p>
                  </div>
                  <Money p={x.final} className="text-sm font-extrabold" />
                  {isHostRow ? (
                    <span className="w-24 rounded-full bg-black/5 py-1.5 text-center text-xs font-bold text-muted">Host</span>
                  ) : (
                    <button
                      disabled={!isHost}
                      onClick={() => act({ action: "setPaid", memberId: meId, targetMemberId: x.memberId, paid: !paid })}
                      className={cx(
                        "flex w-24 items-center justify-center gap-1 rounded-full py-1.5 text-xs font-extrabold transition",
                        paid
                          ? "bg-emerald-600 text-white"
                          : claimed
                            ? isHost
                              ? "bg-sky-600 text-white shadow-sm shadow-sky-600/30"
                              : "bg-sky-100 text-sky-800"
                            : "border border-black/15 bg-white text-ink",
                        isHost && !paid && !claimed && "hover:border-emerald-600 hover:text-emerald-700",
                        !isHost && "cursor-default",
                      )}
                    >
                      {paid ? (
                        <>
                          <Check className="h-3.5 w-3.5" /> Paid
                        </>
                      ) : claimed ? (
                        isHost ? "Confirm" : "Checking"
                      ) : isHost ? (
                        "Mark paid"
                      ) : (
                        "Pending"
                      )}
                    </button>
                  )}
                </div>
              );
            })}
        </div>
      </Card>

      <SavingsHero split={split} meId={meId} compact />

      {/* Consolidated order */}
      <Card className="p-4">
        <button onClick={() => setShowItems((v) => !v)} className="flex w-full items-center justify-between text-sm font-extrabold">
          <span>What went to {r.name} (one consolidated order)</span>
          <span className="text-brand-600">{showItems ? "Hide" : "Show"}</span>
        </button>
        {showItems && (
          <ul className="mt-3 space-y-1.5 text-sm">
            {order.lines.map((l) => {
              const veg = s.items.find((i) => i.menuItemId === l.menuItemId)?.isVeg ?? true;
              return (
                <li key={l.menuItemId} className="flex items-center gap-2">
                  <VegMark veg={veg} />
                  <span className="flex-1">
                    {l.name} <span className="text-muted">×{l.quantity}</span>
                  </span>
                  <Money p={l.unitPrice * l.quantity} />
                </li>
              );
            })}
            <li className="flex justify-between border-t border-dashed border-black/10 pt-2 font-extrabold">
              <span>Paid to restaurant {order.couponCode && <span className="font-semibold text-emerald-700">(with {order.couponCode})</span>}</span>
              <Money p={order.billTotal} />
            </li>
          </ul>
        )}
      </Card>
    </div>
  );
}
