/**
 * GET -> { origin } a phone on the same Wi-Fi can open, or { origin: null }.
 *
 * Only answers when the page itself was opened on localhost: then the share
 * link/QR would point at "localhost", which a phone can't reach, so we offer
 * the laptop's LAN address instead. Deployed sites always get null.
 */
import { NextResponse } from "next/server";
import { lanAddress } from "@/lib/lan";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const host = req.headers.get("host") ?? "";
  const [hostname, port] = host.split(":");
  if (!["localhost", "127.0.0.1", "[::1]"].includes(hostname)) return NextResponse.json({ origin: null });
  const ip = lanAddress();
  return NextResponse.json({ origin: ip ? `http://${ip}${port ? `:${port}` : ""}` : null });
}
