"use client";

import { Check, Clock, Info, Pencil, QrCode, ShieldCheck, Smartphone, Wallet, X } from "lucide-react";
import QRCode from "qrcode";
import { useEffect, useState } from "react";
import { Button, Card, Money, cx } from "@/components/ui";
import type { SessionView } from "@/lib/client";
import { formatINR } from "@/lib/money";
import { isValidUpiId, upiPayUri } from "@/lib/upi";

type Act = (body: Record<string, unknown>) => Promise<unknown>;

export const UPI_STORAGE_KEY = "squadorder:upi";

function useQr(text: string | null, dark = "#1c1c28") {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    if (!text) return setSrc(null);
    let live = true;
    QRCode.toDataURL(text, { width: 480, margin: 1, color: { dark, light: "#ffffff" } }).then((d) => live && setSrc(d));
    return () => {
      live = false;
    };
  }, [text, dark]);
  return src;
}

function QrImage({ text, alt, dark }: { text: string; alt: string; dark?: string }) {
  const src = useQr(text, dark);
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={alt} className="aspect-square w-full" />
  ) : (
    <div className="aspect-square w-full animate-pulse rounded-xl bg-black/5" />
  );
}

/** Phones can open the UPI app straight from the link; laptops can't. */
function useIsPhone() {
  const [phone, setPhone] = useState(false);
  useEffect(() => setPhone(/android|iphone|ipad|ipod/i.test(navigator.userAgent)), []);
  return phone;
}

// ---------------------------------------------------------------------------
// Host: where roommates pay you
// ---------------------------------------------------------------------------

export function HostUpiCard({ view, meId, act, compact }: { view: SessionView; meId: string; act: Act; compact?: boolean }) {
  const current = view.session.hostUpiId;
  const [editing, setEditing] = useState(!current);
  const [value, setValue] = useState(current ?? "");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!current) setValue((v) => v || localStorage.getItem(UPI_STORAGE_KEY) || "");
  }, [current]);

  async function save() {
    if (!isValidUpiId(value)) return setError("Enter a UPI ID like name@okaxis or 98xxxxxx10@ybl.");
    setSaving(true);
    setError(null);
    try {
      await act({ action: "setUpi", memberId: meId, upiId: value });
      localStorage.setItem(UPI_STORAGE_KEY, value.trim().toLowerCase());
      setEditing(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  if (!editing && current) {
    return (
      <Card className={cx("flex items-center gap-3", compact ? "p-3" : "p-4")}>
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-emerald-50 text-emerald-700">
          <Wallet className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-bold text-muted">Roommates pay you at</p>
          <p className="truncate font-mono text-sm font-extrabold">{current}</p>
        </div>
        <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>
          <Pencil className="h-3.5 w-3.5" /> Change
        </Button>
      </Card>
    );
  }

  return (
    <Card className="border-2 border-brand-200 p-4">
      <p className="flex items-center gap-2 text-sm font-extrabold">
        <QrCode className="h-4 w-4 text-brand-600" /> Get paid back by UPI
      </p>
      <p className="mt-0.5 text-xs text-muted">
        Add your UPI ID and each roommate gets a QR for their exact share. Money goes straight to your bank.
      </p>
      <div className="mt-3 flex gap-2">
        <input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && save()}
          placeholder="yourname@okaxis"
          inputMode="email"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          aria-label="Your UPI ID"
          className="h-11 min-w-0 flex-1 rounded-xl border border-black/10 bg-white px-3 font-mono text-sm font-semibold outline-none focus:border-brand-500"
        />
        <Button onClick={save} loading={saving}>
          Save
        </Button>
        {current && (
          <Button variant="secondary" onClick={() => (setEditing(false), setValue(current), setError(null))} aria-label="Cancel">
            <X className="h-4 w-4" />
          </Button>
        )}
      </div>
      {error && <p className="mt-2 text-xs font-semibold text-red-700">{error}</p>}
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Member: pay the host
// ---------------------------------------------------------------------------

export function PayHostCard({ view, meId, act }: { view: SessionView; meId: string; act: Act }) {
  const { session: s, split } = view;
  const host = s.members.find((m) => m.isHost)!;
  const me = split.shares.find((x) => x.memberId === meId);
  const isPhone = useIsPhone();
  const [busy, setBusy] = useState(false);
  if (!me || me.final <= 0) return null;

  const paid = !!s.paid[meId];
  const claimed = !paid && s.paymentClaims[meId] != null;
  const uri = s.hostUpiId
    ? upiPayUri({ upiId: s.hostUpiId, payeeName: host.name, amount: me.final, note: `SquadOrder ${s.id}` })
    : null;

  const claim = async (claimed: boolean) => {
    setBusy(true);
    try {
      await act({ action: "claimPaid", memberId: meId, claimed });
    } finally {
      setBusy(false);
    }
  };

  if (paid) {
    return (
      <Card className="bg-emerald-50 p-5">
        <p className="text-sm font-bold text-emerald-800">You&apos;ve paid {host.name}</p>
        <p className="mt-1 flex items-center gap-3 text-4xl font-extrabold">
          <Money p={me.final} />
          <span className="flex items-center gap-1 rounded-full bg-emerald-600 px-3 py-1 text-sm text-white">
            <Check className="h-4 w-4" /> Settled
          </span>
        </p>
        <Saved view={view} meId={meId} />
      </Card>
    );
  }

  return (
    <Card className="overflow-hidden">
      <div className="p-5 pb-4">
        <p className="text-sm font-bold text-muted">Pay {host.name} your share</p>
        <p className="mt-1 flex flex-wrap items-center gap-3 text-4xl font-extrabold">
          <Money p={me.final} />
          {claimed ? (
            <span className="flex items-center gap-1 rounded-full bg-sky-100 px-3 py-1 text-sm text-sky-800">
              <Clock className="h-4 w-4" /> Waiting for {host.name}
            </span>
          ) : (
            <span className="rounded-full bg-amber-100 px-3 py-1 text-sm text-amber-800">Pending</span>
          )}
        </p>
        <Saved view={view} meId={meId} />
      </div>

      {uri ? (
        <div className="border-t border-black/5 bg-black/[0.02] p-5">
          <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-start">
            <div className="w-48 shrink-0 rounded-2xl border border-black/10 bg-white p-2.5">
              <QrImage text={uri} alt={`UPI QR to pay ${host.name} ${formatINR(me.final)}`} />
            </div>
            <div className="w-full min-w-0 space-y-2 text-center sm:text-left">
              <p className="text-sm font-semibold">
                Scan with GPay, PhonePe, Paytm or any UPI app. The amount is filled in for you.
              </p>
              <p className="truncate font-mono text-xs text-muted">to {s.hostUpiId}</p>
              {isPhone && (
                <a
                  href={uri}
                  className="flex h-11 items-center justify-center gap-2 rounded-xl bg-ink text-sm font-bold text-white"
                >
                  <Smartphone className="h-4 w-4" /> Open UPI app · {formatINR(me.final)}
                </a>
              )}
              {claimed ? (
                <button onClick={() => claim(false)} disabled={busy} className="w-full text-xs font-bold text-muted underline">
                  I haven&apos;t paid yet, undo
                </button>
              ) : (
                <Button variant="secondary" className="w-full" loading={busy} onClick={() => claim(true)}>
                  <Check className="h-4 w-4" /> I&apos;ve paid
                </Button>
              )}
            </div>
          </div>
          <p className="mt-3 flex gap-1.5 text-[11px] leading-snug text-muted">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
            Paid directly from your bank to {host.name}&apos;s. SquadOrder never holds the money, so {host.name} confirms once it arrives.
          </p>
        </div>
      ) : (
        <div className="flex gap-2 border-t border-black/5 bg-black/[0.02] p-4 text-sm text-muted">
          <Info className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="min-w-0 flex-1">
            <p>{host.name} hasn&apos;t added a UPI ID yet. Their QR shows up here as soon as they do, or pay them another way.</p>
            {!claimed && (
              <Button size="sm" variant="secondary" className="mt-2" loading={busy} onClick={() => claim(true)}>
                <Check className="h-4 w-4" /> I&apos;ve paid another way
              </Button>
            )}
            {claimed && (
              <button onClick={() => claim(false)} disabled={busy} className="mt-2 text-xs font-bold underline">
                Undo &quot;I&apos;ve paid&quot;
              </button>
            )}
          </div>
        </div>
      )}
    </Card>
  );
}

function Saved({ view, meId }: { view: SessionView; meId: string }) {
  const me = view.split.shares.find((x) => x.memberId === meId);
  if (!me || me.saved <= 0) return null;
  return (
    <p className="mt-2 text-sm font-semibold text-emerald-700">
      That&apos;s {formatINR(me.saved)} less than ordering the same food alone ({formatINR(me.soloCost)}).
    </p>
  );
}

// ---------------------------------------------------------------------------
// Host: pay the restaurant (simulated, the restaurants are mock)
// ---------------------------------------------------------------------------

export function PayRestaurantSheet({
  view,
  onPaid,
  onClose,
}: {
  view: SessionView;
  onPaid: () => Promise<void>;
  onClose: () => void;
}) {
  const { restaurant: r, split } = view;
  const [stage, setStage] = useState<"pay" | "processing" | "error">("pay");
  const [error, setError] = useState<string | null>(null);
  // Deliberately NOT a upi:// link: scanning this can never move real money.
  const demoPayload = `SQUADORDER DEMO PAYMENT - not a real payment request. ${r.name} ${formatINR(split.bill.total)}`;

  async function pay() {
    setStage("processing");
    setError(null);
    await new Promise((res) => setTimeout(res, 1400)); // feels like a UPI app round-trip
    try {
      await onPaid();
    } catch (e) {
      setError((e as Error).message);
      setStage("error");
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center"
      onClick={stage === "processing" ? undefined : onClose}
    >
      <div className="animate-toast-in w-full max-w-sm rounded-t-3xl bg-white p-6 pb-[calc(1.5rem+var(--host-badge,0px))] sm:rounded-3xl sm:pb-6" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-extrabold">Pay {r.name}</h2>
            <p className="text-sm text-muted">One payment for the whole squad&apos;s order.</p>
          </div>
          {stage !== "processing" && (
            <button onClick={onClose} className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-black/5" aria-label="Close">
              <X className="h-5 w-5" />
            </button>
          )}
        </div>

        <p className="mt-4 text-center text-4xl font-extrabold">{formatINR(split.bill.total)}</p>
        <p className="text-center text-xs text-muted">
          {split.participantCount} people · {split.bill.couponApplied ? `${split.bill.couponApplied.code} applied` : "no coupon"}
        </p>

        <div className="relative mx-auto mt-4 w-48 rounded-2xl border border-black/10 p-2.5">
          <QrImage text={demoPayload} alt="Demo payment QR" dark="#6b7280" />
          <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 -rotate-12 rounded-lg bg-amber-400 px-3 py-1 text-sm font-extrabold tracking-widest text-ink shadow">
            DEMO
          </span>
        </div>

        <p className="mt-3 rounded-xl bg-amber-50 p-3 text-xs leading-snug text-amber-900">
          <b>Demo payment.</b>{" "}
          {r.source === "swiggy"
            ? "The restaurant and menu are live from Swiggy, but ordering is simulated: no order is sent to Swiggy and no real money moves."
            : "The restaurants are mock, so no real money moves here."}{" "}
          In the live version this step is Swiggy&apos;s own checkout.
        </p>

        {error && <p className="mt-3 rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-700">{error}</p>}

        <Button size="lg" className="mt-4 w-full" loading={stage === "processing"} onClick={pay}>
          {stage === "processing" ? "Processing payment…" : stage === "error" ? "Try again" : `Simulate UPI payment · ${formatINR(split.bill.total)}`}
        </Button>
      </div>
    </div>
  );
}
