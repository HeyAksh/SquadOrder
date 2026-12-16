/**
 * Minimal Swiggy Food MCP client (server only), using the official MCP SDK
 * over streamable HTTP with the signed-in host's bearer token.
 *
 * Only READ tools are ever called from SquadOrder (search_restaurants,
 * get_restaurant_menu). Ordering stays simulated by design.
 */
import { SWIGGY_BASE, SwiggyAuthError, accessToken } from "./auth";

/** Read tools only: a guard so nothing here can place or change a real order. */
// get_addresses is a pure read: it's only used to find an address id that
// Swiggy's menu tool accepts. The id is used in the call and never stored.
const ALLOWED_TOOLS = new Set(["search_restaurants", "get_restaurant_menu", "search_menu", "get_addresses"]);

import { SwiggyToolError } from "./errors";
export { SwiggyToolError };

function isAuthFailure(e: unknown) {
  const err = e as { code?: number; status?: number; name?: string; message?: string };
  return (
    err?.code === 401 ||
    err?.status === 401 ||
    err?.code === -32001 ||
    err?.name === "UnauthorizedError" ||
    /401|unauthori[sz]ed|invalid_token/i.test(err?.message ?? "")
  );
}

/** Tool results: structuredContent, or a JSON envelope in the first text block. */
export function readToolData<T>(result: {
  structuredContent?: unknown;
  content?: unknown;
  isError?: boolean;
}): T {
  const blocks = (Array.isArray(result.content) ? result.content : []) as { type: string; text?: string }[];
  const text = blocks.find((b) => b.type === "text")?.text;
  let envelope = result.structuredContent as Record<string, unknown> | undefined;
  if (!envelope || Object.keys(envelope).length === 0) {
    try {
      envelope = text ? JSON.parse(text) : undefined;
    } catch {
      envelope = undefined;
    }
  }
  const failed = result.isError || envelope?.success === false;
  if (failed) {
    const msg = (envelope?.error as { message?: string } | undefined)?.message ?? text ?? "Swiggy request failed";
    throw new SwiggyToolError(msg);
  }
  if (!envelope) throw new SwiggyToolError("Swiggy returned an empty response.");
  return ((envelope.data ?? envelope) as T);
}

type Call = <T>(name: string, args: Record<string, unknown>) => Promise<T>;

async function withConnection<R>(token: string, fn: (call: Call) => Promise<R>): Promise<R> {
  // Loaded on demand so squad routes never pull the MCP SDK in.
  const [{ Client }, { StreamableHTTPClientTransport }] = await Promise.all([
    import("@modelcontextprotocol/sdk/client/index.js"),
    import("@modelcontextprotocol/sdk/client/streamableHttp.js"),
  ]);
  const transport = new StreamableHTTPClientTransport(new URL(`${SWIGGY_BASE}/food`), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  });
  const client = new Client({ name: "squadorder", version: "1.0.0" });
  try {
    await client.connect(transport);
    const call: Call = async <T,>(name: string, args: Record<string, unknown>) => {
      if (!ALLOWED_TOOLS.has(name)) throw new Error(`SquadOrder does not call ${name}: ordering is simulated.`);
      const result = await client.callTool({ name, arguments: args });
      return readToolData<T>(result as Parameters<typeof readToolData>[0]);
    };
    return await fn(call);
  } finally {
    await client.close().catch(() => {});
  }
}

/**
 * Run read-only Swiggy Food calls as the signed-in user over ONE MCP session
 * (Swiggy asks for one session per user, not one per call). Retries once
 * with a refreshed token on 401.
 */
export async function withSwiggy<R>(sid: string | undefined, fn: (call: Call) => Promise<R>): Promise<R> {
  try {
    return await withSwiggyRaw(sid, fn);
  } catch (e) {
    if (e instanceof SwiggyAuthError || e instanceof SwiggyToolError) throw e;
    const msg = (e as Error)?.message ?? "";
    console.error("Swiggy MCP failed:", msg);
    if (/429|rate.?limit|too many/i.test(msg)) throw new SwiggyToolError("busy right now, try again in a minute.");
    throw new SwiggyToolError("couldn't reach Swiggy right now. Try again, or use the demo restaurants.");
  }
}

async function withSwiggyRaw<R>(sid: string | undefined, fn: (call: Call) => Promise<R>): Promise<R> {
  const token = await accessToken(sid);
  try {
    return await withConnection(token, fn);
  } catch (e) {
    if (!isAuthFailure(e)) throw e;
    const fresh = await accessToken(sid, true); // throws SwiggyAuthError if refresh fails
    try {
      return await withConnection(fresh, fn);
    } catch (e2) {
      if (isAuthFailure(e2)) throw new SwiggyAuthError();
      throw e2;
    }
  }
}
