import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  CLOSED_RETENTION,
  ORDERED_RETENTION,
  addItem,
  createSession,
  getSessionView,
  joinSession,
  lockSession,
  placeSquadOrder,
  removeMember,
  claimPaid,
  setHostUpi,
  setPaid,
} from "./store";

// Use a real file so we can simulate a server restart by reopening it.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "squadorder-test-"));
const g = globalThis as unknown as { __squadDb?: { close(): void } };

function restartServer() {
  g.__squadDb?.close();
  delete g.__squadDb; // next db() call reopens the file, like a fresh process
}

beforeAll(() => {
  restartServer();
  process.env.SQUADORDER_DB_PATH = path.join(dir, "test.db");
});
afterAll(() => {
  restartServer();
  vi.useRealTimers();
  fs.rmSync(dir, { recursive: true, force: true });
});

const newSquad = (windowMinutes = 20) =>
  createSession({
    hostName: "Aakash",
    restaurantId: "rst_burger_baba",
    windowMinutes,
    splitMethod: "proportional",
    deliveryAddress: "Room 214",
  });

describe("persistent store", () => {
  it("keeps members and cart items across a server restart", async () => {
    const { sessionId, memberId: host } = await newSquad();
    const { memberId: priya } = await joinSession(sessionId, "Priya");
    await addItem(sessionId, host, "bb-03");
    await addItem(sessionId, priya, "bb-10");
    await addItem(sessionId, priya, "bb-10");

    restartServer();

    const v = await getSessionView(sessionId.toLowerCase()); // codes are case-insensitive
    expect(v.session.members.map((m) => m.name)).toEqual(["Aakash", "Priya"]);
    expect(v.session.items.find((i) => i.memberId === priya)?.quantity).toBe(2);
    expect(v.split.bill.subtotal).toBe(15900 + 2 * 8900);
  });

  it("does not lose concurrent adds from several people", async () => {
    const { sessionId } = await newSquad();
    const ids: string[] = [];
    for (const n of ["A", "B", "C", "D", "E"]) ids.push((await joinSession(sessionId, n)).memberId);
    await Promise.all(ids.flatMap((m) => [addItem(sessionId, m, "bb-01"), addItem(sessionId, m, "bb-07")]));
    const v = await getSessionView(sessionId);
    expect(v.session.items).toHaveLength(10);
  });

  it("lets the host remove only members with no items", async () => {
    const { sessionId, memberId: host } = await newSquad();
    const { memberId: ghost } = await joinSession(sessionId, "Ghost");
    const { memberId: eater } = await joinSession(sessionId, "Eater");
    await addItem(sessionId, eater, "bb-01");
    await expect(removeMember(sessionId, eater, ghost)).rejects.toMatchObject({ status: 403 });
    await expect(removeMember(sessionId, host, eater)).rejects.toMatchObject({ status: 409 });
    await expect(removeMember(sessionId, host, host)).rejects.toMatchObject({ status: 400 });
    await removeMember(sessionId, host, ghost);
    const v = await getSessionView(sessionId);
    expect(v.session.members.map((m) => m.name)).toEqual(["Aakash", "Eater"]);
    expect(v.session.paid[ghost]).toBeUndefined();
  });

  it("runs the payment flow: host UPI, restaurant payment, claims, confirmation", async () => {
    const { sessionId, memberId: host } = await newSquad();
    const { memberId: priya } = await joinSession(sessionId, "Priya");
    await addItem(sessionId, host, "bb-03");
    await addItem(sessionId, priya, "bb-10");

    await expect(setHostUpi(sessionId, priya, "priya@ybl")).rejects.toMatchObject({ status: 403 });
    await expect(setHostUpi(sessionId, host, "not a upi")).rejects.toMatchObject({ status: 400 });
    await setHostUpi(sessionId, host, " Aakash.K@OkAxis ");
    expect((await getSessionView(sessionId)).session.hostUpiId).toBe("aakash.k@okaxis");

    // Can't claim before the amounts are final.
    await expect(claimPaid(sessionId, priya, true)).rejects.toMatchObject({ status: 409 });

    await lockSession(sessionId, host);
    await expect(placeSquadOrder(sessionId, host, { confirmed: false })).rejects.toMatchObject({ status: 402 });
    const order = await placeSquadOrder(sessionId, host, { confirmed: true });
    let v = await getSessionView(sessionId);
    expect(v.session.restaurantPayment).toMatchObject({ method: "UPI_DEMO", amount: order.billTotal });

    await expect(claimPaid(sessionId, host, true)).rejects.toMatchObject({ status: 400 });
    await claimPaid(sessionId, priya, true);
    v = await getSessionView(sessionId);
    expect(v.session.paymentClaims[priya]).toBeTypeOf("number");
    expect(v.session.paid[priya]).toBe(false);

    await setPaid(sessionId, host, priya, true); // host confirms
    v = await getSessionView(sessionId);
    expect(v.session.paid[priya]).toBe(true);
    expect(v.session.paymentClaims[priya]).toBeUndefined();
  });

  it("locks when the window ends, and persists the lock", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-16T12:00:00Z"));
    const { sessionId, memberId } = await newSquad(10);
    await addItem(sessionId, memberId, "bb-01");

    vi.setSystemTime(new Date("2026-12-16T12:10:01Z"));
    expect((await getSessionView(sessionId)).session.status).toBe("locked");
    restartServer();
    expect((await getSessionView(sessionId)).session.status).toBe("locked");
    await expect(joinSession(sessionId, "Late")).rejects.toThrow(/window is closed/);
    vi.useRealTimers();
  });

  it("expires an unordered squad after the retention period", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const start = new Date("2026-12-16T12:00:00Z").getTime();
    vi.setSystemTime(start);
    const { sessionId } = await newSquad(10);

    vi.setSystemTime(start + 10 * 60_000 + CLOSED_RETENTION + 1000);
    await expect(getSessionView(sessionId)).rejects.toMatchObject({ status: 410 });
    await expect(getSessionView(sessionId)).rejects.toMatchObject({ status: 404 });
    vi.useRealTimers();
  });

  it("keeps an ordered squad (with tracking) across a restart, then expires it", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const start = new Date("2026-12-16T12:00:00Z").getTime();
    vi.setSystemTime(start);
    const { sessionId, memberId } = await newSquad();
    await addItem(sessionId, memberId, "bb-03");
    await lockSession(sessionId, memberId);
    const order = await placeSquadOrder(sessionId, memberId, { confirmed: true });

    vi.setSystemTime(start + 30_000);
    restartServer();
    const v = await getSessionView(sessionId);
    expect(v.session.status).toBe("ordered");
    expect(v.order?.orderId).toBe(order.orderId);
    expect(v.order?.status).toBe("PREPARING");

    vi.setSystemTime(order.placedAt + ORDERED_RETENTION + 1000);
    await expect(getSessionView(sessionId)).rejects.toMatchObject({ status: 410 });
    vi.useRealTimers();
  });
});
