import { get_menu } from "@/lib/foodMcpAdapter";
import { handle } from "@/lib/apiHelpers";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return handle(() => get_menu(id));
}
