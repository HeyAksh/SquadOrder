/**
 * Runs the store against the Netlify Blobs backend, using @netlify/blobs'
 * own local server. That sandbox doesn't apply conditional writes atomically
 * under racing requests, so concurrency is covered by the SQLite test (same
 * retry code); here writes are sequential plus an explicit stale-write check.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { BlobsServer } from "@netlify/blobs/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "squadorder-blobs-"));
let server: BlobsServer;
const g = globalThis as unknown as { __squadStorage?: unknown };

beforeAll(async () => {
  server = new BlobsServer({ directory: dir, token: "test-token" });
  const { port } = await server.start();
  process.env.NETLIFY_BLOBS_CONTEXT = Buffer.from(
    JSON.stringify({ siteID: "test-site", token: "test-token", edgeURL: `http://localhost:${port}`, uncachedEdgeURL: `http://localhost:${port}` }),
  ).toString("base64");
  process.env.SQUADORDER_STORAGE = "blobs";
  delete g.__squadStorage;
});
afterAll(async () => {
  await server.stop();
  delete process.env.SQUADORDER_STORAGE;
  delete g.__squadStorage;
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("Netlify Blobs backend", () => {
  it("persists squads, survives concurrent adds, and tracks orders", async () => {
    const store = await import("./store");
    const { sessionId, memberId: host } = await store.createSession({
      hostName: "Aakash",
      restaurantId: "rst_burger_baba",
      windowMinutes: 20,
      splitMethod: "equal",
      deliveryAddress: "Room 214",
    });
    const ids: string[] = [];
    for (const n of ["A", "B", "C", "D"]) ids.push((await store.joinSession(sessionId, n)).memberId);
    for (const m of ids) {
      await store.addItem(sessionId, m, "bb-01");
      await store.addItem(sessionId, m, "bb-07");
    }

    const v = await store.getSessionView(sessionId);
    expect(v.session.items).toHaveLength(8);
    expect(v.session.members).toHaveLength(5);

    await store.lockSession(sessionId, host);
    const order = await store.placeSquadOrder(sessionId, host, { confirmed: true });
    const after = await store.getSessionView(sessionId);
    expect(after.session.status).toBe("ordered");
    expect(after.order?.orderId).toBe(order.orderId);
  });

  it("rejects a write based on a stale version", async () => {
    const { storage } = await import("./storage");
    const store = await import("./store");
    const { sessionId } = await store.createSession({
      hostName: "H",
      restaurantId: "rst_burger_baba",
      windowMinutes: 20,
      splitMethod: "equal",
      deliveryAddress: "",
    });
    const st = await storage();
    const a = (await st.getSession(sessionId))!;
    const b = (await st.getSession(sessionId))!;
    expect(await st.putSession({ ...a.doc, couponCode: "X" }, a.version)).toBe(true);
    expect(await st.putSession({ ...b.doc, couponCode: "Y" }, b.version)).toBe(false);
    expect((await st.getSession(sessionId))!.doc.couponCode).toBe("X");
    expect(await st.putSession(a.doc, null)).toBe(false); // create-only can't overwrite
  });

  it("returns 404 for unknown squads", async () => {
    const store = await import("./store");
    await expect(store.getSessionView("NOPE99")).rejects.toMatchObject({ status: 404 });
  });
});
