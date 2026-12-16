"use client";

import { ArrowRight, Clock, MapPin, Search, Star, Tag, Users } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Card, Logo, RestaurantArt, cx } from "@/components/ui";
import { YourSquads } from "@/components/YourSquads";
import { NearbySwiggy, loadLocation, saveLocation, type PickedLocation } from "@/components/NearbySwiggy";
import { api } from "@/lib/client";
import { formatINR } from "@/lib/money";
import type { Restaurant } from "@/lib/types";

const CATEGORIES: { id: Restaurant["category"] | "all"; label: string }[] = [
  { id: "all", label: "All" },
  { id: "fast-food", label: "🍔 Fast food" },
  { id: "thali", label: "🍛 Thali" },
  { id: "chinese", label: "🥡 Chinese" },
  { id: "bakery-cafe", label: "🥐 Bakery & café" },
  { id: "biryani", label: "🍚 Biryani" },
  { id: "late-night", label: "🌙 Late night" },
];

export default function Home() {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [cat, setCat] = useState<(typeof CATEGORIES)[number]["id"]>("all");
  const [restaurants, setRestaurants] = useState<Restaurant[] | null>(null);
  const [code, setCode] = useState("");
  const [loc, setLoc] = useState<PickedLocation | null>(null);

  useEffect(() => setLoc(loadLocation()), []);

  useEffect(() => {
    const t = setTimeout(() => {
      api<Restaurant[]>(`/api/restaurants?q=${encodeURIComponent(q)}`).then(setRestaurants).catch(() => setRestaurants([]));
    }, 200);
    return () => clearTimeout(t);
  }, [q]);

  const shown = (restaurants ?? []).filter((r) => cat === "all" || r.category === cat);

  return (
    <main className="mx-auto max-w-5xl px-4 pb-16">
      <header className="flex items-center justify-between py-4">
        <Logo className="text-xl" />
        <span className="flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-xs font-semibold shadow-sm">
          <MapPin className="h-3.5 w-3.5 text-brand-500" />
          <span className="max-w-[45vw] truncate">{loc?.label ?? "Set your location below"}</span>
        </span>
      </header>

      <YourSquads />

      {/* Hero */}
      <section className="relative overflow-hidden rounded-3xl bg-ink px-6 py-8 text-white sm:px-10 sm:py-10">
        <div className="pointer-events-none absolute -right-10 -top-10 h-56 w-56 rounded-full bg-brand-500/30 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-16 right-24 h-40 w-40 rounded-full bg-amber-400/20 blur-3xl" />
        <div className="relative grid gap-6 sm:grid-cols-[1.4fr_1fr] sm:items-center">
          <div>
            <p className="mb-3 inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-xs font-bold text-brand-200">
              <Users className="h-3.5 w-3.5" /> For hostel floors & PG flats
            </p>
            <h1 className="text-3xl font-extrabold leading-tight sm:text-4xl">
              One cart for the whole floor.
              <br />
              <span className="text-brand-500">One delivery fee.</span> Fair split.
            </h1>
            <p className="mt-3 max-w-md text-sm text-white/70">
              Start a squad, share the link, and everyone adds their own food to the same order. SquadOrder splits the bill
              and tracks who&apos;s paid you back.
            </p>
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (code.trim()) router.push(`/s/${code.trim().toUpperCase()}`);
            }}
            className="rounded-2xl bg-white/10 p-4 backdrop-blur"
          >
            <label className="text-xs font-bold uppercase tracking-wide text-white/60">Got a squad code?</label>
            <div className="mt-2 flex gap-2">
              <input
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="e.g. K7QX2M"
                maxLength={6}
                className="h-11 w-full min-w-0 rounded-xl bg-white px-3 font-mono text-base font-bold tracking-widest text-ink outline-none placeholder:font-sans placeholder:text-sm placeholder:font-medium placeholder:tracking-normal placeholder:text-muted"
              />
              <button className="h-11 shrink-0 rounded-xl bg-brand-500 px-4 text-sm font-bold hover:bg-brand-600">Join</button>
            </div>
          </form>
        </div>
      </section>

      {/* How it works */}
      <section className="mt-5 grid grid-cols-3 gap-2 text-center sm:gap-3">
        {[
          ["1", "Pick a place", "Host starts a squad"],
          ["2", "Share the link", "Roommates add their items"],
          ["3", "One order", "Fair split, everyone saves"],
        ].map(([n, t, d]) => (
          <div key={n} className="rounded-2xl bg-white p-3 shadow-sm">
            <div className="mx-auto mb-1 grid h-7 w-7 place-items-center rounded-full bg-brand-50 text-sm font-extrabold text-brand-600">{n}</div>
            <div className="text-sm font-bold">{t}</div>
            <div className="text-xs text-muted">{d}</div>
          </div>
        ))}
      </section>

      <NearbySwiggy
        loc={loc}
        onLoc={(l) => {
          saveLocation(l);
          setLoc(l);
        }}
      />

      {/* Demo restaurants: always available, no sign-in */}
      <section className="mt-10">
        <h2 className="text-xl font-extrabold">Or try the demo restaurants</h2>
        <p className="text-sm text-muted">Sample menus that work without signing in to Swiggy.</p>
        <div className="mt-3 flex h-12 items-center gap-2 rounded-2xl border border-black/[0.06] bg-white px-4 shadow-sm focus-within:border-brand-500">
          <Search className="h-5 w-5 text-muted" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search restaurants or dishes — momos, thali, biryani…"
            className="h-full w-full bg-transparent text-sm outline-none"
          />
        </div>
        <div className="no-scrollbar -mx-4 mt-3 flex gap-2 overflow-x-auto px-4">
          {CATEGORIES.map((c) => (
            <button
              key={c.id}
              onClick={() => setCat(c.id)}
              className={cx(
                "h-9 shrink-0 rounded-full border px-4 text-sm font-semibold transition",
                cat === c.id ? "border-ink bg-ink text-white" : "border-black/10 bg-white hover:border-black/30",
              )}
            >
              {c.label}
            </button>
          ))}
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {restaurants === null &&
            Array.from({ length: 4 }).map((_, i) => <div key={i} className="h-36 animate-pulse rounded-2xl bg-white" />)}
          {restaurants !== null && shown.length === 0 && (
            <p className="col-span-full py-10 text-center text-sm text-muted">No restaurants match “{q}”.</p>
          )}
          {shown.map((r) => (
            <RestaurantCard key={r.id} r={r} />
          ))}
        </div>
      </section>

      <footer className="mt-12 text-center text-xs text-muted">
        Live restaurants &amp; menus via the Swiggy Food MCP (read-only). Ordering, tracking and payments are simulated:
        no order is ever sent to Swiggy.
      </footer>
    </main>
  );
}

function RestaurantCard({ r }: { r: Restaurant }) {
  const squadOffer = [...r.offers].sort((a, b) => b.minOrder - a.minOrder)[0];
  return (
    <Link href={`/new/${r.id}`} className="group">
      <Card className="flex h-full gap-4 p-4 transition group-hover:-translate-y-0.5 group-hover:shadow-md">
        <RestaurantArt emoji={r.emoji} color={r.accentColor} size={84} />
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <h3 className="truncate text-base font-extrabold">{r.name}</h3>
            <span className="flex shrink-0 items-center gap-0.5 rounded-md bg-veg px-1.5 py-0.5 text-xs font-bold text-white">
              {r.rating.toFixed(1)} <Star className="h-3 w-3 fill-white" />
            </span>
          </div>
          <p className="truncate text-sm text-muted">{r.cuisines.join(", ")}</p>
          <p className="mt-1 flex items-center gap-2 text-xs font-semibold text-ink/80">
            <Clock className="h-3.5 w-3.5" /> {r.deliveryTimeMins} mins · {r.distanceKm} km · {formatINR(r.costForTwo)} for two
          </p>
          {squadOffer && (
            <p className="mt-2 flex items-center gap-1.5 truncate text-xs font-bold text-brand-600">
              <Tag className="h-3.5 w-3.5 shrink-0" /> {squadOffer.description}
            </p>
          )}
          <p className="mt-2 flex items-center gap-1 text-sm font-bold text-ink group-hover:text-brand-600">
            Start a squad here <ArrowRight className="h-4 w-4 transition group-hover:translate-x-0.5" />
          </p>
        </div>
      </Card>
    </Link>
  );
}
