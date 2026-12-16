"use client";

import { ArrowLeft, Check, Clock, MapPin, QrCode, Star } from "lucide-react";
import { SPLIT_OPTIONS } from "@/components/splitOptions";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Button, Card, Logo, RestaurantArt, Spinner, cx } from "@/components/ui";
import { ApiError, api, saveIdentity } from "@/lib/client";
import { isSwiggyId } from "@/lib/swiggy/normalize";
import { loadLocation } from "@/components/NearbySwiggy";
import { formatINR } from "@/lib/money";
import type { Menu, SplitMethod } from "@/lib/types";
import { isValidUpiId } from "@/lib/upi";
import { UPI_STORAGE_KEY } from "@/components/session/Payments";

const WINDOWS = [10, 15, 20, 30, 45];


export default function NewSquadPage() {
  return (
    <Suspense fallback={<Spinner label="Loading restaurant…" />}>
      <NewSquad />
    </Suspense>
  );
}

function NewSquad() {
  const { restaurantId } = useParams<{ restaurantId: string }>();
  const search = useSearchParams();
  const live = isSwiggyId(restaurantId);
  const [needsLogin, setNeedsLogin] = useState(false);
  const router = useRouter();
  const [menu, setMenu] = useState<Menu | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [windowMinutes, setWindow] = useState(20);
  const [splitMethod, setSplit] = useState<SplitMethod>("proportional");
  const [address, setAddress] = useState("Room 214, Block C, North Campus Hostels");
  const [upi, setUpi] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (live) {
      // Fetch the live menu once with the host's Swiggy login and save a snapshot
      // that roommates read without signing in.
      const saved = loadLocation();
      const lat = search.get("lat") ?? (saved ? String(saved.lat) : null);
      const lng = search.get("lng") ?? (saved ? String(saved.lng) : null);
      const place = search.get("place") ?? saved?.label;
      if (place && place !== "Your current location") setAddress(place);
      else setAddress("");
      if (!lat || !lng) setError("Pick a location on the home page first.");
      else
        api<Menu>(`/api/swiggy/menu/${restaurantId}?${new URLSearchParams({ lat, lng })}`, {})
          .then(setMenu)
          .catch((e) => {
            if (e instanceof ApiError && e.status === 401) setNeedsLogin(true);
            setError(e.message);
          });
    } else {
      api<Menu>(`/api/restaurants/${restaurantId}/menu`).then(setMenu).catch((e) => setError(e.message));
    }
    setName(localStorage.getItem("squadorder:name") ?? "");
    setUpi(localStorage.getItem(UPI_STORAGE_KEY) ?? "");
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load once per restaurant
  }, [restaurantId]);

  async function start() {
    if (upi.trim() && !isValidUpiId(upi)) {
      setError("That UPI ID doesn't look right (e.g. name@okaxis). Leave it empty to add it later.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ sessionId: string; memberId: string }>("/api/sessions", {
        hostName: name,
        restaurantId,
        windowMinutes,
        splitMethod,
        deliveryAddress: address,
        hostUpiId: upi.trim() || null,
      });
      if (upi.trim()) localStorage.setItem(UPI_STORAGE_KEY, upi.trim().toLowerCase());
      localStorage.setItem("squadorder:name", name.trim());
      saveIdentity(res.sessionId, { memberId: res.memberId, name: name.trim() });
      router.push(`/s/${res.sessionId}?m=${res.memberId}&share=1`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  if (!menu)
    return error ? (
      <div className="mx-auto max-w-md p-10 text-center">
        <p>{error}</p>
        {needsLogin && (
          <a
            href={`/api/swiggy/login?returnTo=${encodeURIComponent(`/new/${restaurantId}?${search.toString()}`)}`}
            className="mt-4 inline-flex h-11 items-center rounded-xl bg-[#fc8019] px-4 text-sm font-bold text-white"
          >
            Connect Swiggy
          </a>
        )}
        <Link href="/" className="mt-4 block text-sm font-bold text-brand-600">
          Back to restaurants
        </Link>
      </div>
    ) : (
      <Spinner label={live ? "Fetching the live menu from Swiggy…" : "Loading restaurant…"} />
    );
  const r = menu.restaurant;

  return (
    <main className="mx-auto max-w-xl px-4 pb-32">
      <header className="flex items-center gap-3 py-4">
        <Link href="/" className="grid h-10 w-10 place-items-center rounded-full bg-white shadow-sm">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <Logo className="text-lg" />
      </header>

      <Card className="flex items-center gap-4 p-4">
        <RestaurantArt emoji={r.emoji} color={r.accentColor} imageUrl={r.imageUrl} size={64} />
        <div className="min-w-0">
          <h1 className="truncate text-lg font-extrabold">{r.name}</h1>
          <p className="truncate text-sm text-muted">{r.cuisines.join(", ")} · {r.area}</p>
          <p className="mt-0.5 flex items-center gap-1 text-xs font-semibold">
            <Star className="h-3.5 w-3.5 fill-veg text-veg" /> {r.rating} · {r.deliveryTimeMins} mins
          </p>
          {r.source === "swiggy" && (
            <p className="mt-1 text-[11px] font-bold text-brand-600">
              Live Swiggy menu · {menu.items.length} items · ordering is simulated
            </p>
          )}
        </div>
      </Card>

      <h2 className="mt-6 text-2xl font-extrabold">Start a squad session</h2>
      <p className="text-sm text-muted">
        You&apos;re the host: you place the order and your roommates pay you back their share.
      </p>

      <Section label="Your name">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Aakash"
          maxLength={24}
          autoFocus
          className="h-12 w-full rounded-xl border border-black/10 bg-white px-4 text-base font-semibold outline-none focus:border-brand-500"
        />
      </Section>

      <Section label="Order window" hint="Roommates can add items until the timer runs out">
        <div className="grid grid-cols-5 gap-2">
          {WINDOWS.map((w) => (
            <button
              key={w}
              onClick={() => setWindow(w)}
              className={cx(
                "flex h-14 flex-col items-center justify-center rounded-xl border text-sm font-extrabold transition",
                windowMinutes === w ? "border-brand-500 bg-brand-50 text-brand-700" : "border-black/10 bg-white",
              )}
            >
              {w}
              <span className="text-[10px] font-semibold text-muted">min</span>
            </button>
          ))}
        </div>
      </Section>

      <Section label="How should fees & discounts be split?" hint="You can change this before placing the order">
        <div className="grid gap-2">
          {SPLIT_OPTIONS.map((o) => (
            <button
              key={o.id}
              onClick={() => setSplit(o.id)}
              className={cx(
                "flex items-center gap-3 rounded-xl border bg-white p-3 text-left transition",
                splitMethod === o.id ? "border-brand-500 ring-2 ring-brand-500/20" : "border-black/10",
              )}
            >
              <span className={cx("grid h-10 w-10 place-items-center rounded-lg", splitMethod === o.id ? "bg-brand-500 text-white" : "bg-black/5")}>
                <o.icon className="h-5 w-5" />
              </span>
              <span className="flex-1">
                <span className="block text-sm font-extrabold">{o.title}</span>
                <span className="block text-xs text-muted">{o.desc}</span>
              </span>
              {splitMethod === o.id && <Check className="h-5 w-5 text-brand-500" />}
            </button>
          ))}
        </div>
      </Section>

      <Section label="Deliver to">
        <div className="flex items-center gap-2 rounded-xl border border-black/10 bg-white px-3 focus-within:border-brand-500">
          <MapPin className="h-5 w-5 shrink-0 text-brand-500" />
          <input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Flat / room, building, area" className="h-12 w-full bg-transparent text-sm font-semibold outline-none" />
        </div>
      </Section>

      <Section label="Your UPI ID (optional)" hint="Roommates get a QR for their exact share that pays you directly. You can add it later.">
        <div className="flex items-center gap-2 rounded-xl border border-black/10 bg-white px-3 focus-within:border-brand-500">
          <QrCode className="h-5 w-5 shrink-0 text-brand-500" />
          <input
            value={upi}
            onChange={(e) => setUpi(e.target.value)}
            placeholder="yourname@okaxis"
            inputMode="email"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            aria-label="Your UPI ID"
            className="h-12 w-full bg-transparent font-mono text-sm font-semibold outline-none"
          />
        </div>
      </Section>

      <div className="mt-5 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">
        <b>One order = one delivery fee.</b> {formatINR(r.fees.deliveryFee)} delivery + {formatINR(r.fees.platformFee)} platform fee,
        paid once and shared by the whole squad instead of by each person.
        {r.feesEstimated && " (Fees are estimated from distance; Swiggy prices them at checkout.)"}
      </div>

      {error && <p className="mt-4 rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-700">{error}</p>}

      <div className="fixed inset-x-0 bottom-0 border-t border-black/5 bg-white/90 p-4 pb-[calc(1rem+var(--host-badge,0px))] backdrop-blur">
        <div className="mx-auto max-w-xl">
          <Button size="lg" className="w-full" disabled={!name.trim()} loading={busy} onClick={start}>
            <Clock className="h-5 w-5" /> Start {windowMinutes}-min squad
          </Button>
        </div>
      </div>
    </main>
  );
}

function Section({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="mt-6">
      <h3 className="text-sm font-extrabold">{label}</h3>
      {hint && <p className="mb-2 text-xs text-muted">{hint}</p>}
      <div className={hint ? "" : "mt-2"}>{children}</div>
    </section>
  );
}
