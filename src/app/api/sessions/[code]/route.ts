/**
 * GET  -> full live session view (polled every ~2.5s by every participant)
 * POST -> { action, memberId, ...args }; responds with the fresh view
 *         (join responds with { memberId, view }).
 */
import * as store from "@/lib/store";
import { handle } from "@/lib/apiHelpers";
import type { SplitMethod } from "@/lib/types";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ code: string }> };

export async function GET(_req: Request, { params }: Params) {
  const { code } = await params;
  return handle(() => store.getSessionView(code));
}

export async function POST(req: Request, { params }: Params) {
  const { code } = await params;
  const b = await req.json();
  const me = String(b.memberId ?? "");
  return handle(async () => {
    switch (b.action) {
      case "join": {
        const { memberId } = await store.joinSession(code, String(b.name ?? ""));
        return { memberId, view: await store.getSessionView(code) };
      }
      case "add":
        await store.addItem(code, me, String(b.menuItemId));
        break;
      case "setQty":
        await store.setItemQuantity(code, me, String(b.itemId), Number(b.quantity));
        break;
      case "lock":
        await store.lockSession(code, me);
        break;
      case "extend":
        await store.extendSession(code, me, Number(b.minutes ?? 5));
        break;
      case "setSplit":
        await store.setSplitMethod(code, me, b.method as SplitMethod);
        break;
      case "setOverride":
        await store.setCustomOverride(code, me, String(b.targetMemberId), b.amount == null ? null : Number(b.amount));
        break;
      case "setCoupon":
        await store.setCoupon(code, me, b.couponCode ?? null);
        break;
      case "placeOrder":
        await store.placeSquadOrder(code, me, { confirmed: b.paymentConfirmed === true });
        break;
      case "setPaid":
        await store.setPaid(code, me, String(b.targetMemberId), Boolean(b.paid));
        break;
      case "setUpi":
        await store.setHostUpi(code, me, b.upiId == null ? null : String(b.upiId));
        break;
      case "claimPaid":
        await store.claimPaid(code, me, b.claimed !== false);
        break;
      case "removeMember":
        await store.removeMember(code, me, String(b.targetMemberId));
        break;
      case "demoRoommate":
        await store.addDemoRoommate(code);
        break;
      default:
        throw new store.SquadError(400, `Unknown action ${b.action}`);
    }
    return store.getSessionView(code);
  });
}
