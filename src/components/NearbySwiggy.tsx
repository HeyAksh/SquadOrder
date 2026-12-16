"use client";

import { ArrowRight, Clock, Crosshair, Loader2, LogOut, MapPin, RefreshCw, Search, Star, Tag, X, Zap } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Card, RestaurantArt, cx } from "@/components/ui";
import { ApiError, api } from "@/lib/client";
import { formatINR } from "@/lib/money";
import type { NearbyRestaurant } from "@/lib/swiggy/normalize";
import { CHIPS } from "@/lib/swiggy/queries";

export interface PickedLocation {
  label: string;
  lat: number;
  lng: number;
}

const LOC_KEY = "squadorder:loc";

export function loadLocation(): PickedLocation | null {
  try {
    const l = JSON.parse(localStorage.getItem(LOC_KEY) ?? "null") as PickedLocation | null;
    return l && Number.isFinite(l.lat) && Number.isFinite(l.lng) ? l : null;
  } catch {
    return null;
  }
}

export function saveLocation(l: PickedLocation | null) {
  if (l) localStorage.setItem(LOC_KEY, JSON.stringify(l));
  else localStorage.removeItem(LOC_KEY);
}

const NOTICES: Record<string, { text: string; tone: "ok" | "warn" }> = {
  connected: { text: "Swiggy connected. These are real restaurants delivering to your location.", tone: "ok" },
  cancelled: { text: "Swiggy sign-in was cancelled. The demo restaurants below still work.", tone: "warn" },
  failed: {
    text: "Swiggy sign-in didn't finish. On the hosted site Swiggy must first approve this app's address; locally (npm run dev) it works. The demo restaurants below still work.",
    tone: "warn",
  },
  unavailable: { text: "Couldn't reach Swiggy's sign-in right now. The demo restaurants below still work.", tone: "warn" },
};

/**
 * Live nearby restaurants from the Swiggy Food MCP (read-only). The host picks
 * a location (GPS or a typed place) and connects Swiggy once; ordering itself
 * stays simulated.
 */
export function NearbySwiggy({ loc, onLoc }: { loc: PickedLocation | null; onLoc: (l: PickedLocation | null) => void }) {
  const [connected, setConnected] = useState<boolean | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [chip, setChip] = useState<string>("popular");
  const [q, setQ] = useState("");
  const [list, setList] = useState<NearbyRestaurant[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    const url = new URL(window.location.href);
    const s = url.searchParams.get("swiggy");
    if (s) {
      setNotice(s);
      url.searchParams.delete("swiggy");
      window.history.replaceState(null, "", url.pathname + url.search);
    }
    api<{ connected: boolean }>("/api/swiggy/status")
      .then((r) => setConnected(r.connected))
      .catch(() => setConnected(false));
  }, []);

  const load = useCallback(async () => {
    if (!loc || !connected) return;
    setLoading(true);
    setError(null);
    const params = new URLSearchParams({ lat: String(loc.lat), lng: String(loc.lng) });
    if (q.trim()) params.set("q", q.trim());
    else params.set("chip", chip);
    try {
      const r = await api<{ restaurants: NearbyRestaurant[] }>(`/api/swiggy/restaurants?${params}`);
      setList(r.restaurants);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) setConnected(false);
      setError((e as Error).message);
      setList(null);
    } finally {
      setLoading(false);
    }
  }, [loc, connected, chip, q]);

  useEffect(() => {
    const t = setTimeout(load, q ? 500 : 0);
    return () => clearTimeout(t);
  }, [load, q]);

  const n = notice ? NOTICES[notice] : null;

  return (
    <section className="mt-8">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <p className="inline-flex items-center gap-1 rounded-full bg-brand-50 px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-wide text-brand-700">
            <Zap className="h-3 w-3" /> Live via Swiggy MCP
          </p>
          <h2 className="mt-1 text-xl font-extrabold">Real restaurants near you</h2>
        </div>
        {connected && (
          <button
            onClick={async () => {
              await api("/api/swiggy/logout", {}).catch(() => {});
              setConnected(false);
              setList(null);
            }}
            className="flex items-center gap-1 text-xs font-semibold text-muted hover:text-ink"
          >
            <LogOut className="h-3.5 w-3.5" /> Disconnect Swiggy
          </button>
        )}
      </div>

      {n && (
        <p
          className={cx(
            "mt-3 flex items-start gap-2 rounded-xl p-3 text-sm",
            n.tone === "ok" ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-900",
          )}
        >
          <span className="flex-1">{n.text}</span>
          <button onClick={() => setNotice(null)} aria-label="Dismiss">
            <X className="h-4 w-4" />
          </button>
        </p>
      )}

      {/* Step 1: where */}
      {!loc || editing ? (
        <LocationPicker
          onPick={(l) => {
            onLoc(l);
            setEditing(false);
          }}
          onCancel={loc ? () => setEditing(false) : undefined}
        />
      ) : (
        <button
          onClick={() => setEditing(true)}
          className="mt-3 flex w-full items-center gap-2 rounded-2xl border border-black/[0.06] bg-white px-4 py-3 text-left shadow-sm hover:border-black/20"
        >
          <MapPin className="h-5 w-5 shrink-0 text-brand-500" />
          <span className="min-w-0 flex-1">
            <span className="block text-[11px] font-bold uppercase tracking-wide text-muted">Delivering to</span>
            <span className="block truncate text-sm font-extrabold">{loc.label}</span>
          </span>
          <span className="text-xs font-bold text-brand-600">Change</span>
        </button>
      )}

      {/* Step 2: connect */}
      {loc && !editing && connected === false && (
        <Card className="mt-3 p-4">
          <p className="text-sm font-extrabold">Connect Swiggy to see what delivers here</p>
          <p className="mt-1 text-xs text-muted">
            Only the host signs in (Swiggy phone + OTP). Roommates still join with just a name. SquadOrder only reads
            restaurants and menus: <b>ordering stays simulated</b> and nothing is ever sent to Swiggy.
          </p>
          <a
            href="/api/swiggy/login?returnTo=/"
            className="mt-3 inline-flex h-11 items-center gap-2 rounded-xl bg-[#fc8019] px-4 text-sm font-bold text-white hover:brightness-95"
          >
            Connect Swiggy <ArrowRight className="h-4 w-4" />
          </a>
        </Card>
      )}

      {/* Step 3: browse */}
      {loc && !editing && connected && (
        <>
          <div className="mt-3 flex h-11 items-center gap-2 rounded-2xl border border-black/[0.06] bg-white px-4 shadow-sm focus-within:border-brand-500">
            <Search className="h-4 w-4 text-muted" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search Swiggy near this place: momos, dosa, KFC…"
              className="h-full w-full bg-transparent text-sm outline-none"
            />
          </div>
          {!q && (
            <div className="no-scrollbar -mx-4 mt-3 flex gap-2 overflow-x-auto px-4">
              {CHIPS.map((c) => (
                <button
                  key={c.id}
                  onClick={() => setChip(c.id)}
                  className={cx(
                    "h-9 shrink-0 rounded-full border px-4 text-sm font-semibold transition",
                    chip === c.id ? "border-ink bg-ink text-white" : "border-black/10 bg-white hover:border-black/30",
                  )}
                >
                  {c.label}
                </button>
              ))}
            </div>
          )}

          {error && (
            <p className="mt-3 flex items-center gap-2 rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-700">
              <span className="flex-1">{error}</span>
              <button onClick={load} className="flex items-center gap-1 text-xs font-bold">
                <RefreshCw className="h-3.5 w-3.5" /> Retry
              </button>
            </p>
          )}

          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {loading && !list && Array.from({ length: 4 }).map((_, i) => <div key={i} className="h-36 animate-pulse rounded-2xl bg-white" />)}
            {list && list.length === 0 && !loading && (
              <p className="col-span-full py-8 text-center text-sm text-muted">
                Swiggy has nothing for that here. Try another dish, or check the location.
              </p>
            )}
            {list?.map((r) => <NearbyCard key={r.id} r={r} loc={loc} dim={loading} />)}
          </div>
        </>
      )}
    </section>
  );
}

function LocationPicker({ onPick, onCancel }: { onPick: (l: PickedLocation) => void; onCancel?: () => void }) {
  const [text, setText] = useState("");
  const [places, setPlaces] = useState<PickedLocation[]>([]);
  const [busy, setBusy] = useState<"gps" | "search" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);

  useEffect(() => {
    if (text.trim().length < 3) {
      setPlaces([]);
      return;
    }
    const mine = ++seq.current;
    const t = setTimeout(async () => {
      setBusy("search");
      try {
        const r = await api<{ places: PickedLocation[] }>(`/api/geocode?q=${encodeURIComponent(text.trim())}`);
        if (mine === seq.current) {
          setPlaces(r.places);
          setError(r.places.length ? null : "No place found. Try an area and city, like “Koramangala, Bengaluru”.");
        }
      } catch (e) {
        if (mine === seq.current) setError((e as Error).message);
      } finally {
        if (mine === seq.current) setBusy(null);
      }
    }, 600);
    return () => clearTimeout(t);
  }, [text]);

  function useGps() {
    if (!navigator.geolocation) {
      setError("This browser can't share your location. Type a place instead.");
      return;
    }
    setBusy("gps");
    setError(null);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setBusy(null);
        onPick({ label: "Your current location", lat: +p.coords.latitude.toFixed(5), lng: +p.coords.longitude.toFixed(5) });
      },
      (e) => {
        setBusy(null);
        setError(
          e.code === e.PERMISSION_DENIED
            ? "Location permission was blocked. Type a place instead, or allow location in your browser settings."
            : "Couldn't get your location. Type a place instead.",
        );
      },
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 5 * 60_000 },
    );
  }

  return (
    <Card className="mt-3 p-4">
      <div className="flex items-center justify-between">
        <p className="text-sm font-extrabold">Where should the food come to?</p>
        {onCancel && (
          <button onClick={onCancel} className="text-xs font-bold text-muted hover:text-ink">
            Cancel
          </button>
        )}
      </div>
      <button
        onClick={useGps}
        disabled={busy === "gps"}
        className="mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-ink text-sm font-bold text-white disabled:opacity-60"
      >
        {busy === "gps" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Crosshair className="h-4 w-4" />} Use my current location
      </button>
      <div className="my-3 flex items-center gap-3 text-[11px] font-bold uppercase text-muted">
        <span className="h-px flex-1 bg-black/10" /> or order to another place <span className="h-px flex-1 bg-black/10" />
      </div>
      <div className="flex h-11 items-center gap-2 rounded-xl border border-black/10 bg-white px-3 focus-within:border-brand-500">
        <MapPin className="h-4 w-4 shrink-0 text-brand-500" />
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Area, college or landmark, e.g. HSR Layout, Bengaluru"
          aria-label="Type a place"
          className="h-full w-full bg-transparent text-sm outline-none"
        />
        {busy === "search" && <Loader2 className="h-4 w-4 animate-spin text-muted" />}
      </div>
      {places.length > 0 && (
        <ul className="mt-2 divide-y divide-black/5 overflow-hidden rounded-xl border border-black/5">
          {places.map((p) => (
            <li key={`${p.lat},${p.lng}`}>
              <button onClick={() => onPick(p)} className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm hover:bg-black/[0.03]">
                <MapPin className="h-4 w-4 shrink-0 text-muted" /> <span className="truncate">{p.label}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && <p className="mt-2 text-xs font-semibold text-red-700">{error}</p>}
      <p className="mt-3 text-[11px] text-muted">Place search by OpenStreetMap. Your location stays on this device.</p>
    </Card>
  );
}

function NearbyCard({ r, loc, dim }: { r: NearbyRestaurant; loc: PickedLocation; dim: boolean }) {
  const href = `/new/${r.id}?${new URLSearchParams({ lat: String(loc.lat), lng: String(loc.lng), place: loc.label })}`;
  const body = (
    <Card className={cx("flex h-full gap-4 p-4 transition", r.open ? "group-hover:-translate-y-0.5 group-hover:shadow-md" : "opacity-60", dim && "opacity-60")}>
      <RestaurantArt emoji={r.emoji} color={r.accentColor} imageUrl={r.imageUrl} size={84} />
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <h3 className="truncate text-base font-extrabold">{r.name}</h3>
          {r.rating ? (
            <span className="flex shrink-0 items-center gap-0.5 rounded-md bg-veg px-1.5 py-0.5 text-xs font-bold text-white">
              {r.rating.toFixed(1)} <Star className="h-3 w-3 fill-white" />
            </span>
          ) : null}
        </div>
        <p className="truncate text-sm text-muted">
          {r.cuisines.slice(0, 3).join(", ")}
          {r.area ? ` · ${r.area}` : ""}
        </p>
        <p className="mt-1 flex items-center gap-2 text-xs font-semibold text-ink/80">
          <Clock className="h-3.5 w-3.5" />
          {[
            r.deliveryTimeMins ? `${r.deliveryTimeMins} mins` : null,
            r.distanceKm != null ? `${r.distanceKm} km` : null,
            r.costForTwo ? `${formatINR(r.costForTwo)} for two` : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
        {r.offer && (
          <p className="mt-2 flex items-center gap-1.5 truncate text-xs font-bold text-brand-600">
            <Tag className="h-3.5 w-3.5 shrink-0" /> {r.offer}
          </p>
        )}
        {r.open ? (
          <p className="mt-2 flex items-center gap-1 text-sm font-bold text-ink group-hover:text-brand-600">
            Start a squad here <ArrowRight className="h-4 w-4 transition group-hover:translate-x-0.5" />
          </p>
        ) : (
          <p className="mt-2 text-sm font-bold text-muted">Closed{r.nextOpenTime ? ` · opens ${r.nextOpenTime}` : ""}</p>
        )}
      </div>
    </Card>
  );
  return r.open ? (
    <Link href={href} className="group">
      {body}
    </Link>
  ) : (
    <div>{body}</div>
  );
}
