import { createSession } from "@/lib/store";
import { handle } from "@/lib/apiHelpers";

export async function POST(req: Request) {
  const body = await req.json();
  return handle(() =>
    createSession({
      hostName: String(body.hostName ?? ""),
      restaurantId: String(body.restaurantId ?? ""),
      windowMinutes: Number(body.windowMinutes ?? 20),
      splitMethod: body.splitMethod ?? "equal",
      deliveryAddress: String(body.deliveryAddress ?? ""),
      hostUpiId: body.hostUpiId == null ? null : String(body.hostUpiId),
    }),
  );
}
