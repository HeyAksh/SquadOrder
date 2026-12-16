"use client";

import { AlertTriangle, ChevronDown, Pin, PinOff, RotateCcw, Send, Tag } from "lucide-react";
import { useEffect, useState } from "react";
import { SPLIT_OPTIONS } from "@/components/splitOptions";
import { Avatar, Button, Card, Money, VegMark, cx } from "@/components/ui";
import type { SessionView } from "@/lib/client";
import { formatINR } from "@/lib/money";
import { couponDiscount } from "@/lib/split";
import type { MemberShare, SplitMethod } from "@/lib/types";
import { HostUpiCard, PayRestaurantSheet } from "./Payments";
import { SavingsHero } from "./Savings";
import { RemoveMemberButton } from "./SquadCart";

type Act = (body: Record<string, unknown>) => Promise<unknown>;

export function SplitReview({ view, meId, act }: { view: SessionView; meId: string; act: Act }) {
  const { session: s, split, restaurant: r } = view;
  const isHost = s.hostMemberId === meId;
  const host = s.members.find((m) => m.isHost)!;
  const [paying, setPaying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (body: Record<string, unknown>) => {
    setError(null);
    try {
      await act(body);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const participants = split.shares.filter((x) => x.subtotal > 0);
  const idle = split.shares.filter((x) => x.subtotal === 0);

  return (
    <div className="mx-auto max-w-2xl space-y-4 px-4 py-5 pb-36">
      <div className={cx("rounded-2xl p-4", isHost ? "bg-ink text-white" : "bg-white shadow-sm")}>
        <p className="text-lg font-extrabold">{isHost ? "Cart locked. Review the split." : `Cart locked. ${host.name} is reviewing the split.`}</p>
        <p className={cx("text-sm", isHost ? "text-white/70" : "text-muted")}>
          {isHost
            ? "Check everyone's share, then place one order for the whole squad."
            : "Your amount below updates live if the host changes the split."}
        </p>
      </div>

      <SavingsHero split={split} meId={meId} />

      {isHost && <HostUpiCard view={view} meId={meId} act={act} />}

      {/* Split method */}
      <Card className="p-4">
        <h3 className="text-sm font-extrabold">Split method</h3>
        <div className="mt-2 grid grid-cols-3 gap-1 rounded-xl bg-black/5 p-1">
          {SPLIT_OPTIONS.map((o) => (
            <button
              key={o.id}
              disabled={!isHost}
              onClick={() => run({ action: "setSplit", memberId: meId, method: o.id as SplitMethod })}
              className={cx(
                "flex h-10 items-center justify-center gap-1.5 rounded-lg text-sm font-bold transition",
                s.splitMethod === o.id ? "bg-white shadow-sm" : "text-muted",
                isHost && s.splitMethod !== o.id && "hover:text-ink",
              )}
            >
              <o.icon className="h-4 w-4" /> {o.title}
            </button>
          ))}
        </div>
        <p className="mt-2 text-xs text-muted">
          {s.splitMethod === "equal" && "Delivery, platform fee, GST and the coupon discount are divided equally between everyone who ordered."}
          {s.splitMethod === "proportional" && "Delivery, platform fee, GST and the coupon discount are divided in proportion to each person's food total."}
          {s.splitMethod === "custom" &&
            (isHost
              ? "Pin anyone's final amount. Everyone else's share auto-adjusts so the total still matches the bill."
              : `${host.name} is setting custom amounts. Everyone else's share auto-adjusts.`)}
        </p>
      </Card>

      {/* Per person */}
      <div className="space-y-2">
        <h3 className="px-1 text-sm font-extrabold">Who pays what</h3>
        {participants.map((share) => (
          <PersonRow
            key={share.memberId}
            share={share}
            view={view}
            isMe={share.memberId === meId}
            canEdit={isHost && s.splitMethod === "custom"}
            onPin={(amount) => run({ action: "setOverride", memberId: meId, targetMemberId: share.memberId, amount })}
          />
        ))}
        {idle.length > 0 && (
          <div className="px-1 text-xs text-muted">
            <p>
              {idle.map((x) => x.name).join(", ")} didn&apos;t add anything, so they owe ₹0 and don&apos;t share fees.
            </p>
            {isHost && (
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {idle
                  .filter((x) => x.memberId !== s.hostMemberId)
                  .map((x) => (
                    <span key={x.memberId} className="flex items-center gap-1 rounded-lg bg-white py-0.5 pl-2 shadow-sm">
                      <span className="font-bold text-ink">{x.name}</span>
                      <RemoveMemberButton
                        name={x.name}
                        onRemove={() => run({ action: "removeMember", memberId: meId, targetMemberId: x.memberId })}
                      />
                    </span>
                  ))}
              </div>
            )}
          </div>
        )}
      </div>

      {(split.errors.length > 0 || split.warnings.length > 0) && (
        <div className="space-y-1 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
          {[...split.errors, ...split.warnings].map((w) => (
            <p key={w} className="flex gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {w}
            </p>
          ))}
        </div>
      )}

      {/* Bill */}
      <Card className="p-4">
        <h3 className="text-sm font-extrabold">One order, one bill</h3>
        {isHost && (
          <div className="no-scrollbar -mx-4 mt-3 flex gap-2 overflow-x-auto px-4">
            <CouponChip active={s.couponCode === null} onClick={() => run({ action: "setCoupon", memberId: meId, couponCode: null })}>
              Best coupon (auto)
            </CouponChip>
            {r.offers.map((o) => {
              const ok = split.bill.subtotal >= o.minOrder;
              return (
                <CouponChip
                  key={o.code}
                  active={s.couponCode === o.code}
                  disabled={!ok}
                  onClick={() => run({ action: "setCoupon", memberId: meId, couponCode: o.code })}
                >
                  {o.code} · {ok ? `−${formatINR(couponDiscount(split.bill.subtotal, o))}` : `needs ${formatINR(o.minOrder)}`}
                </CouponChip>
              );
            })}
          </div>
        )}
        <dl className="mt-3 space-y-1.5 text-sm">
          <Line label={`Food (${s.items.reduce((n, i) => n + i.quantity, 0)} items from ${split.participantCount} people)`} p={split.bill.subtotal} />
          {split.bill.discount > 0 && (
            <Line label={<span className="flex items-center gap-1"><Tag className="h-3.5 w-3.5" /> {split.bill.couponApplied?.code}</span>} p={-split.bill.discount} green />
          )}
          <Line label={`Delivery fee (charged once${r.feesEstimated ? ", estimated" : ""})`} p={split.bill.deliveryFee} />
          <Line label="Platform fee (charged once)" p={split.bill.platformFee} />
          {split.bill.smallCartFee > 0 && <Line label="Small-cart fee" p={split.bill.smallCartFee} />}
          <Line label={`GST (${r.fees.gstPercent}% on food)`} p={split.bill.taxes} />
          <div className="flex justify-between border-t border-dashed border-black/10 pt-2 text-base font-extrabold">
            <dt>Order total</dt>
            <Money p={split.bill.total} />
          </div>
        </dl>
      </Card>

      {error && <p className="rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-700">{error}</p>}

      {isHost && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-black/5 bg-white/95 p-4 pb-[calc(1rem+var(--host-badge,0px))] backdrop-blur">
          <div className="mx-auto flex max-w-2xl gap-2">
            <Button variant="secondary" size="lg" className="px-4" onClick={() => run({ action: "extend", memberId: meId, minutes: 5 })}>
              <RotateCcw className="h-4 w-4" /> <span className="hidden sm:inline">Reopen</span> +5 min
            </Button>
            <Button
              size="lg"
              className="flex-1"
              disabled={split.errors.length > 0 || split.bill.total === 0}
              onClick={() => setPaying(true)}
            >
              <Send className="h-5 w-5" /> Pay & place order · {formatINR(split.bill.total)}
            </Button>
          </div>
        </div>
      )}

      {paying && (
        <PayRestaurantSheet
          view={view}
          onClose={() => setPaying(false)}
          onPaid={async () => {
            await act({ action: "placeOrder", memberId: meId, paymentConfirmed: true });
            setPaying(false);
          }}
        />
      )}
    </div>
  );
}

function CouponChip({ active, disabled, onClick, children }: { active: boolean; disabled?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      disabled={disabled}
      onClick={onClick}
      className={cx(
        "h-8 shrink-0 rounded-full border px-3 text-xs font-bold transition disabled:opacity-40",
        active ? "border-brand-500 bg-brand-50 text-brand-700" : "border-black/10 bg-white",
      )}
    >
      {children}
    </button>
  );
}

function Line({ label, p, green }: { label: React.ReactNode; p: number; green?: boolean }) {
  return (
    <div className={cx("flex justify-between gap-3", green ? "font-semibold text-emerald-700" : "text-muted")}>
      <dt>{label}</dt>
      <Money p={p} className={green ? "" : "text-ink"} />
    </div>
  );
}

function PersonRow({
  share,
  view,
  isMe,
  canEdit,
  onPin,
}: {
  share: MemberShare;
  view: SessionView;
  isMe: boolean;
  canEdit: boolean;
  onPin: (amountPaise: number | null) => Promise<void>;
}) {
  const [open, setOpen] = useState(isMe);
  const [draft, setDraft] = useState("");
  const member = view.session.members.find((m) => m.id === share.memberId)!;
  const items = view.session.items.filter((i) => i.memberId === share.memberId);
  const pinned = view.session.customOverrides[share.memberId];

  useEffect(() => {
    setDraft(pinned != null ? String(pinned / 100) : "");
  }, [pinned]);

  const commit = () => {
    const t = draft.trim();
    if (t === "") return pinned != null ? onPin(null) : undefined;
    const v = Number(t);
    if (Number.isFinite(v) && Math.round(v * 100) !== pinned) onPin(Math.round(v * 100));
  };

  const fees = share.deliveryFee + share.platformFee + share.smallCartFee;

  return (
    <Card className={cx("overflow-hidden", isMe && "ring-2 ring-brand-500")}>
      <button onClick={() => setOpen((o) => !o)} className="flex w-full items-center gap-3 p-4 text-left">
        <Avatar name={share.name} size={40} />
        <div className="min-w-0 flex-1">
          <p className="truncate font-extrabold">
            {share.name}
            {isMe && <span className="ml-1 text-sm font-semibold text-muted">(you)</span>}
            {member.isHost && <span className="ml-1.5 rounded bg-ink px-1.5 py-0.5 align-middle text-[10px] font-bold text-white">HOST</span>}
          </p>
          <p className="text-xs text-muted">
            {share.itemCount} item{share.itemCount === 1 ? "" : "s"} · food <Money p={share.subtotal} />
            {share.saved > 0 && <span className="font-semibold text-emerald-700"> · saves {formatINR(share.saved)}</span>}
          </p>
        </div>
        <div className="text-right">
          <p className="text-lg font-extrabold">
            {share.isOverridden && <Pin className="mr-1 inline h-3.5 w-3.5 text-brand-500" />}
            <Money p={share.final} />
          </p>
          <ChevronDown className={cx("ml-auto h-4 w-4 text-muted transition", open && "rotate-180")} />
        </div>
      </button>

      {open && (
        <div className="space-y-1 border-t border-black/5 bg-black/[0.015] px-4 py-3 text-sm">
          {items.map((i) => (
            <div key={i.id} className="flex items-center gap-2">
              <VegMark veg={i.isVeg} />
              <span className="flex-1 truncate">
                {i.name} <span className="text-muted">×{i.quantity}</span>
              </span>
              <Money p={i.unitPrice * i.quantity} />
            </div>
          ))}
          <div className="my-2 border-t border-dashed border-black/10" />
          <Row label="Share of delivery & platform fees" p={fees} />
          <Row label="Share of GST" p={share.taxes} />
          {share.discount > 0 && <Row label="Share of coupon discount" p={-share.discount} green />}
          {share.customAdjustment !== 0 && <Row label="Custom adjustment" p={share.customAdjustment} />}
          <div className="flex justify-between pt-1 font-extrabold">
            <span>Pays</span>
            <Money p={share.final} />
          </div>
          <p className="text-xs text-muted">
            Ordering alone: <Money p={share.soloCost} className="line-through" />
          </p>
        </div>
      )}

      {canEdit && (
        <div className="flex items-center gap-2 border-t border-black/5 px-4 py-2.5">
          <span className="text-xs font-bold text-muted">Set amount</span>
          <div className="flex h-9 flex-1 items-center rounded-lg border border-black/10 bg-white px-2 focus-within:border-brand-500">
            <span className="text-sm font-bold text-muted">₹</span>
            <input
              inputMode="decimal"
              value={draft}
              placeholder={(share.final / 100).toFixed(2)}
              onChange={(e) => setDraft(e.target.value.replace(/[^\d.]/g, ""))}
              onBlur={commit}
              onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
              className="w-full bg-transparent px-1 text-sm font-bold outline-none"
            />
          </div>
          {pinned != null ? (
            <Button size="sm" variant="ghost" onClick={() => onPin(null)}>
              <PinOff className="h-4 w-4" /> Unpin
            </Button>
          ) : (
            <span className="w-20 text-center text-xs text-muted">auto</span>
          )}
        </div>
      )}
    </Card>
  );
}

function Row({ label, p, green }: { label: string; p: number; green?: boolean }) {
  return (
    <div className={cx("flex justify-between", green ? "text-emerald-700" : "text-muted")}>
      <span>{label}</span>
      <Money p={p} />
    </div>
  );
}
