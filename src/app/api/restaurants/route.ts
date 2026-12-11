import { search_restaurants } from "@/lib/foodMcpAdapter";
import { handle } from "@/lib/apiHelpers";

export const dynamic = "force-dynamic";

export function GET(req: Request) {
  const q = new URL(req.url).searchParams.get("q") ?? "";
  return handle(() => search_restaurants(q));
}
