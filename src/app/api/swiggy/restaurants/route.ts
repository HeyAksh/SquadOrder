import { NextResponse } from "next/server";
import { handle } from "@/lib/apiHelpers";
import { searchNearby } from "@/lib/foodMcpAdapter";
import { coords, swiggySid } from "@/lib/swiggy/http";
import { queriesFor } from "@/lib/swiggy/queries";

export const dynamic = "force-dynamic";

/** GET ?lat&lng&chip=popular|biryani|... or &q=free text → live nearby restaurants. */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const at = coords(url);
  if (!at) return NextResponse.json({ error: "Pick a location first." }, { status: 400 });
  const q = url.searchParams.get("q")?.trim().slice(0, 60);
  const queries = q ? [q] : queriesFor(url.searchParams.get("chip") ?? "popular", new Date());
  const sid = await swiggySid();
  return handle(async () => ({ restaurants: await searchNearby(sid, at.lat, at.lng, queries) }));
}
