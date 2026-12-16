import { NextResponse } from "next/server";
import { isSignedIn } from "@/lib/swiggy/auth";
import { swiggySid } from "@/lib/swiggy/http";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({ connected: await isSignedIn(await swiggySid()) });
}
