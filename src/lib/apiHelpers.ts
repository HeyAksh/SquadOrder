import { NextResponse } from "next/server";
import { FoodMcpError } from "./foodMcpAdapter";
import { SquadError } from "./store";
import { SwiggyAuthError } from "./swiggy/auth";
import { SwiggyToolError } from "./swiggy/client";

export async function handle<T>(fn: () => Promise<T>) {
  try {
    return NextResponse.json(await fn());
  } catch (e) {
    if (e instanceof SquadError) return NextResponse.json({ error: e.message }, { status: e.status });
    if (e instanceof FoodMcpError)
      return NextResponse.json({ error: e.message, code: e.code }, { status: e.code.endsWith("NOT_FOUND") ? 404 : 400 });
    if (e instanceof SwiggyAuthError)
      return NextResponse.json({ error: e.message, code: "SWIGGY_SIGNED_OUT" }, { status: 401 });
    if (e instanceof SwiggyToolError)
      return NextResponse.json({ error: `Swiggy: ${e.message}`, code: "SWIGGY_ERROR" }, { status: 502 });
    console.error(e);
    return NextResponse.json({ error: "Something went wrong." }, { status: 500 });
  }
}
