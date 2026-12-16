import { NextResponse } from "next/server";
import { SESSION_COOKIE, logout } from "@/lib/swiggy/auth";
import { swiggySid } from "@/lib/swiggy/http";

export const dynamic = "force-dynamic";

export async function POST() {
  await logout(await swiggySid());
  const res = NextResponse.json({ ok: true });
  res.cookies.delete(SESSION_COOKIE);
  return res;
}
