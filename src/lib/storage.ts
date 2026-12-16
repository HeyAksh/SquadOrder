/**
 * Document storage for squads and mock orders (server only).
 *
 * Two interchangeable backends behind one small async interface:
 *   sqlite  local runs, `npm start`, Render (lib/db.ts, Node's node:sqlite)
 *   blobs   Netlify, where functions have no lasting disk and run as many
 *           instances; uses Netlify Blobs with strong consistency
 *
 * Writes are compare-and-swap: `putSession(doc, version)` only succeeds if the
 * stored copy is still the one that was read (version null = create new).
 * lib/store.ts retries on conflict, so concurrent cart edits from different
 * instances can't overwrite each other.
 *
 * Backend choice: SQUADORDER_STORAGE=blobs|sqlite. Netlify builds bake in
 * "blobs" through next.config.ts; anything else defaults to sqlite.
 */
import type { Order, Session } from "./types";

export interface Versioned<T> {
  doc: T;
  version: string;
}

export interface Storage {
  getSession(id: string): Promise<Versioned<Session> | null>;
  /** CAS write. version null = only if no session with this id exists. Returns false on conflict. */
  putSession(s: Session, version: string | null): Promise<boolean>;
  deleteSession(id: string): Promise<void>;
  /** Delete sessions whose expiresAt has passed. */
  sweep(now: number): Promise<void>;
  getOrder(orderId: string): Promise<Order | null>;
  putOrder(order: Order): Promise<void>;
  /** Small expiring key/value records (Swiggy logins, menu snapshots, search cache). */
  getKv<T>(key: string): Promise<T | null>;
  putKv(key: string, value: unknown, ttlMs: number): Promise<void>;
  deleteKv(key: string): Promise<void>;
}

// ---------------------------------------------------------------------------
// SQLite
// ---------------------------------------------------------------------------

const ORDER_RETENTION_MS = 3 * 24 * 60 * 60_000;

async function sqliteStorage(): Promise<Storage> {
  const { db } = await import("./db");
  return {
    async getSession(id) {
      const row = db().prepare("SELECT data FROM sessions WHERE id = ?").get(id) as { data: string } | undefined;
      // The stored JSON text itself is the version: an UPDATE matching it is a CAS.
      return row ? { doc: JSON.parse(row.data) as Session, version: row.data } : null;
    },
    async putSession(s, version) {
      const data = JSON.stringify(s);
      const now = Date.now();
      if (version === null) {
        const r = db()
          .prepare(
            "INSERT OR IGNORE INTO sessions (id, data, status, expires_at, updated_at) VALUES (?, ?, ?, ?, ?)",
          )
          .run(s.id, data, s.status, s.expiresAt, now);
        return r.changes === 1;
      }
      const r = db()
        .prepare("UPDATE sessions SET data = ?, status = ?, expires_at = ?, updated_at = ? WHERE id = ? AND data = ?")
        .run(data, s.status, s.expiresAt, now, s.id, version);
      return r.changes === 1;
    },
    async deleteSession(id) {
      db().prepare("DELETE FROM sessions WHERE id = ?").run(id);
    },
    async sweep(now) {
      db().prepare("DELETE FROM sessions WHERE expires_at < ?").run(now);
    },
    async getOrder(orderId) {
      const row = db().prepare("SELECT data FROM mock_orders WHERE order_id = ?").get(orderId) as
        | { data: string }
        | undefined;
      return row ? (JSON.parse(row.data) as Order) : null;
    },
    async putOrder(order) {
      const conn = db();
      conn.prepare("DELETE FROM mock_orders WHERE created_at < ?").run(Date.now() - ORDER_RETENTION_MS);
      conn
        .prepare("INSERT OR REPLACE INTO mock_orders (order_id, data, created_at) VALUES (?, ?, ?)")
        .run(order.orderId, JSON.stringify(order), order.placedAt);
    },
    async getKv<T>(key: string) {
      const row = db().prepare("SELECT data, expires_at FROM kv WHERE key = ?").get(key) as
        | { data: string; expires_at: number }
        | undefined;
      if (!row) return null;
      if (row.expires_at < Date.now()) {
        db().prepare("DELETE FROM kv WHERE key = ?").run(key);
        return null;
      }
      return JSON.parse(row.data) as T;
    },
    async putKv(key, value, ttlMs) {
      const conn = db();
      conn.prepare("DELETE FROM kv WHERE expires_at < ?").run(Date.now());
      conn
        .prepare("INSERT OR REPLACE INTO kv (key, data, expires_at) VALUES (?, ?, ?)")
        .run(key, JSON.stringify(value), Date.now() + ttlMs);
    },
    async deleteKv(key) {
      db().prepare("DELETE FROM kv WHERE key = ?").run(key);
    },
  };
}

// ---------------------------------------------------------------------------
// Netlify Blobs
// ---------------------------------------------------------------------------

async function blobsStorage(): Promise<Storage> {
  const { getStore } = await import("@netlify/blobs");
  // Site-wide stores (persist across deploys). Strong reads so a poll right
  // after a write always sees it.
  // Next.js wraps global fetch and its response bodies. Blobs throws away the
  // body of a 404 with body.cancel(), which never settles there, so reading a
  // MISSING key hung the request until the function timed out. Buffer every
  // Blobs response (they're small JSON docs) and hand back a fresh Response,
  // so there is never a half-read stream to cancel.
  const rawFetch: typeof globalThis.fetch = async (input, init) => {
    const res = await globalThis.fetch(input, { ...init, cache: "no-store" });
    const empty = res.status === 204 || res.status === 304 || init?.method?.toUpperCase() === "HEAD";
    const body = empty ? null : await res.arrayBuffer();
    return new Response(body, { status: res.status, statusText: res.statusText, headers: res.headers });
  };
  const sessions = getStore({ name: "squad-sessions", consistency: "strong", fetch: rawFetch });
  const orders = getStore({ name: "squad-mock-orders", consistency: "strong", fetch: rawFetch });
  const kv = getStore({ name: "squad-kv", consistency: "strong", fetch: rawFetch });

  return {
    async getSession(id) {
      const r = await sessions.getWithMetadata(id, { type: "json" });
      if (!r || r.data == null) return null;
      return { doc: r.data as Session, version: r.etag ?? "" };
    },
    async putSession(s, version) {
      const opts =
        version === null ? { onlyIfNew: true as const } : version ? { onlyIfMatch: version } : {};
      const r = await sessions.setJSON(s.id, s, { ...opts, metadata: { expiresAt: s.expiresAt } });
      return r.modified;
    },
    async deleteSession(id) {
      await sessions.delete(id);
    },
    async sweep(now) {
      // Expired squads are also deleted lazily when someone opens them; this
      // catches the ones nobody revisits. Bounded so a request never stalls.
      const { blobs } = await sessions.list();
      for (const b of blobs.slice(0, 50)) {
        const m = await sessions.getMetadata(b.key);
        const exp = Number(m?.metadata?.expiresAt ?? Infinity);
        if (exp < now) await sessions.delete(b.key);
      }
      const { blobs: ob } = await orders.list();
      for (const b of ob.slice(0, 50)) {
        const m = await orders.getMetadata(b.key);
        if (Number(m?.metadata?.placedAt ?? Infinity) < now - ORDER_RETENTION_MS) await orders.delete(b.key);
      }
    },
    async getOrder(orderId) {
      return ((await orders.get(orderId, { type: "json" })) as Order | null) ?? null;
    },
    async putOrder(order) {
      await orders.setJSON(order.orderId, order, { metadata: { placedAt: order.placedAt } });
    },
    async getKv<T>(rawKey: string) {
      const key = await kvKey(rawKey);
      const r = await kv.getWithMetadata(key, { type: "json" });
      if (!r || r.data == null) return null;
      if (Number(r.metadata?.expiresAt ?? Infinity) < Date.now()) {
        await kv.delete(key);
        return null;
      }
      return r.data as T;
    },
    async putKv(rawKey, value, ttlMs) {
      await kv.setJSON(await kvKey(rawKey), value, { metadata: { expiresAt: Date.now() + ttlMs } });
    },
    async deleteKv(rawKey) {
      await kv.delete(await kvKey(rawKey));
    },
  };
}

/** Blob keys: a readable prefix plus a hash, so URLs, spaces and colons in kv keys are always safe. */
async function kvKey(raw: string): Promise<string> {
  const { createHash } = await import("node:crypto");
  const prefix = raw.split(":").slice(0, 2).join("-").replace(/[^a-z0-9-]/gi, "").slice(0, 40);
  return `${prefix}-${createHash("sha256").update(raw).digest("hex").slice(0, 32)}`;
}

// ---------------------------------------------------------------------------

export function storageKind(): "blobs" | "sqlite" {
  return process.env.SQUADORDER_STORAGE === "blobs" ? "blobs" : "sqlite";
}

const g = globalThis as unknown as { __squadStorage?: Promise<Storage> };
export function storage(): Promise<Storage> {
  return (g.__squadStorage ??= storageKind() === "blobs" ? blobsStorage() : sqliteStorage());
}
