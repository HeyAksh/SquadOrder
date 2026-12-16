import { NextResponse } from "next/server";
import { startLogin } from "@/lib/swiggy/auth";
import { requestOrigin } from "@/lib/swiggy/http";

export const dynamic = "force-dynamic";

/** Sends the host to Swiggy's sign-in page (phone + OTP). Only discovery uses this login. */
export async function GET(req: Request) {
  const returnTo = new URL(req.url).searchParams.get("returnTo") ?? "/";
  const origin = await requestOrigin(req);
  try {
    return NextResponse.redirect(await startLogin(origin, returnTo));
  } catch (e) {
    console.error("Swiggy login start failed:", e);
    const back = new URL(returnTo.startsWith("/") ? returnTo : "/", origin);
    back.searchParams.set("swiggy", "unavailable");
    return NextResponse.redirect(back);
  }
}
