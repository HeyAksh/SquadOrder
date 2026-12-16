import { NextResponse } from "next/server";
import { handle } from "@/lib/apiHelpers";
import { snapshotSwiggyMenu } from "@/lib/foodMcpAdapter";
import { coords, swiggySid } from "@/lib/swiggy/http";

export const dynamic = "force-dynamic";

/** Fetches the live menu with the host's login and saves a snapshot the whole squad can read. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const at = coords(new URL(req.url));
  if (!at) return NextResponse.json({ error: "Pick a location first." }, { status: 400 });
  const sid = await swiggySid();
  return handle(() => snapshotSwiggyMenu(sid, id, at.lat, at.lng));
}
