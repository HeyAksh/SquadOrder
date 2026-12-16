/** Small helpers shared by the /api/swiggy routes. */
import { cookies, headers } from "next/headers";
import { SESSION_COOKIE } from "./auth";

/** The public origin of this request (works behind Netlify's proxy and on a LAN IP). */
export async function requestOrigin(req: Request): Promise<string> {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const proto = h.get("x-forwarded-proto")?.split(",")[0] ?? new URL(req.url).protocol.replace(":", "");
  return host ? `${proto}://${host}` : new URL(req.url).origin;
}

export async function swiggySid(): Promise<string | undefined> {
  return (await cookies()).get(SESSION_COOKIE)?.value;
}

/** Parse ?lat=&lng= (India-ish bounds are not enforced; Swiggy decides serviceability). */
export function coords(url: URL): { lat: number; lng: number } | null {
  const lat = Number(url.searchParams.get("lat"));
  const lng = Number(url.searchParams.get("lng"));
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  if (!url.searchParams.get("lat") || !url.searchParams.get("lng")) return null;
  return { lat, lng };
}
