/**
 * Tiny SQLite persistence layer (server only).
 *
 * Uses Node's built-in `node:sqlite` (Node 22.12+), so there is no native
 * module to compile, which matters on Windows. The file lives at
 * SQUADORDER_DB_PATH, default `.data/squadorder.db` in the project folder.
 * Set it to ":memory:" for tests.
 *
 * Two tables, each storing whole JSON documents:
 *   sessions     owned by lib/store.ts (squad sessions + carts)
 *   mock_orders  owned by lib/foodMcpAdapter.ts (stands in for Swiggy's
 *                own order records; goes away with the real MCP)
 *
 * All calls are synchronous. A read-modify-write done without an `await` in
 * the middle can't interleave with another request in Node, so concurrent cart
 * edits can't overwrite each other.
 */
import fs from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";

type SqliteModule = typeof import("node:sqlite");

function open(): DatabaseSync {
  // getBuiltinModule keeps the bundler from trying to resolve node:sqlite.
  const { DatabaseSync } = process.getBuiltinModule("node:sqlite") as SqliteModule;
  const file = process.env.SQUADORDER_DB_PATH || path.join(process.cwd(), ".data", "squadorder.db");
  if (file !== ":memory:") fs.mkdirSync(path.dirname(file), { recursive: true });

  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 3000;
    CREATE TABLE IF NOT EXISTS sessions (
      id          TEXT PRIMARY KEY,
      data        TEXT NOT NULL,
      status      TEXT NOT NULL,
      expires_at  INTEGER NOT NULL,
      updated_at  INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS sessions_expires ON sessions (expires_at);
    CREATE TABLE IF NOT EXISTS kv (
      key         TEXT PRIMARY KEY,
      data        TEXT NOT NULL,
      expires_at  INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS mock_orders (
      order_id    TEXT PRIMARY KEY,
      data        TEXT NOT NULL,
      created_at  INTEGER NOT NULL
    );
  `);
  return db;
}

// One connection per server process; kept on globalThis to survive dev reloads.
const g = globalThis as unknown as { __squadDb?: DatabaseSync };
export function db(): DatabaseSync {
  return (g.__squadDb ??= open());
}
