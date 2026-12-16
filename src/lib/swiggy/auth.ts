/**
 * Swiggy MCP login (server only): OAuth 2.1 + PKCE, as documented at
 * mcp.swiggy.com/builders/docs/start/authenticate.
 *
 *   /api/swiggy/login     -> registers this app (Dynamic Client Registration),
 *                            stores the PKCE verifier, redirects to Swiggy
 *   (user enters phone + OTP on Swiggy's own page)
 *   /api/swiggy/callback  -> exchanges the code for tokens
 *
 * Tokens never reach the browser: they're kept server-side (lib/storage kv)
 * under a random id, and the browser only holds that id in an httpOnly
 * cookie. Only the host needs to sign in; roommates see the menu snapshot.
 */
import crypto from "node:crypto";
import { storage } from "../storage";

export const SWIGGY_BASE = (process.env.SWIGGY_MCP_BASE || "https://mcp.swiggy.com").replace(/\/$/, "");
export const SESSION_COOKIE = "swiggy_sid";
const SESSION_TTL = 30 * 24 * 60 * 60_000; // Swiggy refresh tokens last 30 days
const PKCE_TTL = 10 * 60_000;

export class SwiggyAuthError extends Error {
  constructor(message = "Sign in to Swiggy again.") {
    super(message);
  }
}

interface PkceState {
  verifier: string;
  redirectUri: string;
  clientId: string;
  returnTo: string;
}

interface SwiggySession {
  accessToken: string;
  refreshToken?: string;
  expiresAt: number;
  clientId: string;
}

const b64url = (buf: Buffer) => buf.toString("base64url");
const randomId = () => b64url(crypto.randomBytes(32));

/** Dynamic Client Registration (RFC 7591), cached per redirect URI. */
async function clientIdFor(redirectUri: string): Promise<string> {
  const st = await storage();
  const key = `swiggy:client:${redirectUri}`;
  const t0 = Date.now();
  const cached = await st.getKv<string>(key);
  console.log(`swiggy: client cache read ${Date.now() - t0}ms`);
  if (cached) return cached;
  const res = await fetch(`${SWIGGY_BASE}/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      client_name: "SquadOrder",
      redirect_uris: [redirectUri],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    }),
    signal: AbortSignal.timeout(15_000),
  });
  console.log(`swiggy: register ${res.status} after ${Date.now() - t0}ms`);
  if (!res.ok) throw new Error(`Swiggy client registration failed (${res.status})`);
  const { client_id } = (await res.json()) as { client_id: string };
  await st.putKv(key, client_id, 7 * 24 * 60 * 60_000);
  return client_id;
}

/** Build the Swiggy sign-in URL and remember the PKCE verifier for the callback. */
export async function startLogin(origin: string, returnTo: string): Promise<string> {
  const redirectUri = `${origin}/api/swiggy/callback`;
  const clientId = await clientIdFor(redirectUri);
  const verifier = b64url(crypto.randomBytes(32));
  const challenge = b64url(crypto.createHash("sha256").update(verifier).digest());
  const state = randomId();
  const safeReturn = returnTo.startsWith("/") && !returnTo.startsWith("//") ? returnTo : "/";
  await (await storage()).putKv(
    `swiggy:pkce:${state}`,
    { verifier, redirectUri, clientId, returnTo: safeReturn } satisfies PkceState,
    PKCE_TTL,
  );
  const q = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: redirectUri,
    code_challenge: challenge,
    code_challenge_method: "S256",
    state,
    scope: "mcp:tools",
  });
  return `${SWIGGY_BASE}/auth/authorize?${q}`;
}

async function tokenRequest(body: Record<string, string>) {
  const res = await fetch(`${SWIGGY_BASE}/auth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new SwiggyAuthError(`Swiggy sign-in failed (${res.status}).`);
  return (await res.json()) as { access_token: string; refresh_token?: string; expires_in?: number };
}

/** Finish the redirect: returns a new session id (for the cookie) and where to send the user. */
export async function finishLogin(code: string, state: string): Promise<{ sid: string; returnTo: string }> {
  const st = await storage();
  const pkce = await st.getKv<PkceState>(`swiggy:pkce:${state}`);
  if (!pkce) throw new SwiggyAuthError("That sign-in link expired. Please try again.");
  await st.deleteKv(`swiggy:pkce:${state}`); // single use
  const t = await tokenRequest({
    grant_type: "authorization_code",
    code,
    code_verifier: pkce.verifier,
    redirect_uri: pkce.redirectUri,
    client_id: pkce.clientId,
  });
  const sid = randomId();
  await st.putKv(
    `swiggy:sess:${sid}`,
    {
      accessToken: t.access_token,
      refreshToken: t.refresh_token,
      expiresAt: Date.now() + (t.expires_in ?? 3600) * 1000,
      clientId: pkce.clientId,
    } satisfies SwiggySession,
    SESSION_TTL,
  );
  return { sid, returnTo: pkce.returnTo };
}

export async function isSignedIn(sid: string | undefined): Promise<boolean> {
  if (!sid) return false;
  return (await (await storage()).getKv<SwiggySession>(`swiggy:sess:${sid}`)) !== null;
}

/** A valid access token for this session, refreshing it if needed. */
export async function accessToken(sid: string | undefined, forceRefresh = false): Promise<string> {
  if (!sid) throw new SwiggyAuthError("Sign in to Swiggy to see restaurants near you.");
  const st = await storage();
  const s = await st.getKv<SwiggySession>(`swiggy:sess:${sid}`);
  if (!s) throw new SwiggyAuthError();
  if (!forceRefresh && s.expiresAt - Date.now() > 60_000) return s.accessToken;
  if (!s.refreshToken) {
    await st.deleteKv(`swiggy:sess:${sid}`);
    throw new SwiggyAuthError();
  }
  try {
    const t = await tokenRequest({ grant_type: "refresh_token", refresh_token: s.refreshToken, client_id: s.clientId });
    const next: SwiggySession = {
      ...s,
      accessToken: t.access_token,
      refreshToken: t.refresh_token ?? s.refreshToken,
      expiresAt: Date.now() + (t.expires_in ?? 3600) * 1000,
    };
    await st.putKv(`swiggy:sess:${sid}`, next, SESSION_TTL);
    return next.accessToken;
  } catch {
    await st.deleteKv(`swiggy:sess:${sid}`);
    throw new SwiggyAuthError();
  }
}

export async function logout(sid: string | undefined) {
  if (!sid) return;
  const st = await storage();
  const s = await st.getKv<SwiggySession>(`swiggy:sess:${sid}`);
  await st.deleteKv(`swiggy:sess:${sid}`);
  if (s) {
    await fetch(`${SWIGGY_BASE}/auth/logout`, {
      method: "POST",
      headers: { Authorization: `Bearer ${s.accessToken}` },
    }).catch(() => {});
  }
}
