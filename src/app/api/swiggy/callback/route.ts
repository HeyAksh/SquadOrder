import { NextResponse } from "next/server";
import { SESSION_COOKIE, finishLogin } from "@/lib/swiggy/auth";
import { requestOrigin } from "@/lib/swiggy/http";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const origin = await requestOrigin(req);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  if (!code || !state) {
    const back = new URL("/", origin);
    back.searchParams.set("swiggy", url.searchParams.get("error") === "access_denied" ? "cancelled" : "failed");
    return NextResponse.redirect(back);
  }
  try {
    const { sid, returnTo } = await finishLogin(code, state);
    const back = new URL(returnTo, origin);
    back.searchParams.set("swiggy", "connected");
    const res = NextResponse.redirect(back);
    res.cookies.set(SESSION_COOKIE, sid, {
      httpOnly: true,
      sameSite: "lax",
      secure: origin.startsWith("https://"),
      path: "/",
      maxAge: 30 * 24 * 60 * 60,
    });
    return res;
  } catch (e) {
    console.error("Swiggy callback failed:", e);
    const back = new URL("/", origin);
    back.searchParams.set("swiggy", "failed");
    return NextResponse.redirect(back);
  }
}
