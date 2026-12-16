import { NextResponse } from "next/server";
import { storage } from "@/lib/storage";

export const dynamic = "force-dynamic";

interface Place {
  label: string;
  lat: number;
  lng: number;
}

/**
 * Typed place → coordinates, via OpenStreetMap Nominatim (India only).
 * Server-side so we can send a proper User-Agent and cache (Nominatim asks
 * for at most 1 request/second; results are cached for a day).
 */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams.get("q")?.trim().slice(0, 120) ?? "";
  if (q.length < 3) return NextResponse.json({ places: [] });
  const t0 = Date.now();
  const st = await storage();
  const key = `geo:${q.toLowerCase()}`;
  const hit = await st.getKv<Place[]>(key);
  console.log(`geocode: cache read ${Date.now() - t0}ms`);
  if (hit) return NextResponse.json({ places: hit });
  try {
    const u = new URL("https://nominatim.openstreetmap.org/search");
    u.search = new URLSearchParams({ q, format: "jsonv2", countrycodes: "in", limit: "5", addressdetails: "0" }).toString();
    const res = await fetch(u, {
      headers: { "User-Agent": "SquadOrder/1.0 (group-ordering prototype)", "Accept-Language": "en" },
      signal: AbortSignal.timeout(8000),
    });
    console.log(`geocode: nominatim ${res.status} after ${Date.now() - t0}ms`);
    if (!res.ok) throw new Error(`Nominatim ${res.status}`);
    const raw = (await res.json()) as { display_name: string; lat: string; lon: string }[];
    const places: Place[] = raw.map((r) => ({
      label: r.display_name.split(",").slice(0, 3).join(",").trim(),
      lat: Number(r.lat),
      lng: Number(r.lon),
    }));
    await st.putKv(key, places, 24 * 60 * 60_000);
    return NextResponse.json({ places });
  } catch (e) {
    console.error("Geocode failed:", e);
    return NextResponse.json({ error: "Couldn't look that place up. Try “Use my location”." }, { status: 502 });
  }
}
