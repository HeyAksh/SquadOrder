"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { SessionView } from "./store";

export type { SessionView };

export const POLL_MS = 2500;

export async function api<T>(url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method: body === undefined ? "GET" : "POST",
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `Request failed (${res.status})`);
  return data as T;
}

// ---------------------------------------------------------------------------
// Identity: the member id lives in the URL (?m=...) so several tabs can be
// several people during a demo. localStorage remembers who you were on this
// device, so reopening the plain share link offers "Continue as …".
// ---------------------------------------------------------------------------

export interface Identity {
  memberId: string;
  name: string;
}

const key = (code: string) => `squadorder:ids:${code.toUpperCase()}`;

export function getIdentities(code: string): Identity[] {
  if (typeof window === "undefined") return [];
  try {
    return JSON.parse(localStorage.getItem(key(code)) ?? "[]");
  } catch {
    return [];
  }
}

export function saveIdentity(code: string, id: Identity) {
  const list = getIdentities(code).filter((x) => x.memberId !== id.memberId);
  localStorage.setItem(key(code), JSON.stringify([id, ...list].slice(0, 6)));
}

// ---------------------------------------------------------------------------
// Live session view: poll every POLL_MS; actions return the fresh view.
// ---------------------------------------------------------------------------

export function useSessionView(code: string) {
  const [view, setView] = useState<SessionView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [clockOffset, setClockOffset] = useState(0);
  const lastWrite = useRef(0);

  const accept = useCallback((v: SessionView) => {
    setView(v);
    setError(null);
    setClockOffset(v.serverTime - Date.now());
  }, []);

  const refresh = useCallback(async () => {
    const started = Date.now();
    try {
      const v = await api<SessionView>(`/api/sessions/${code}`);
      // Drop poll responses that started before our latest action landed.
      if (started >= lastWrite.current) accept(v);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [code, accept]);

  useEffect(() => {
    refresh();
    const t = setInterval(refresh, POLL_MS);
    return () => clearInterval(t);
  }, [refresh]);

  const act = useCallback(
    async (body: Record<string, unknown>) => {
      const v = await api<SessionView>(`/api/sessions/${code}`, body);
      lastWrite.current = Date.now();
      accept(v);
      return v;
    },
    [code, accept],
  );

  return { view, error, act, refresh, clockOffset, setView: accept };
}

/** Re-render every `ms` (for countdowns). */
export function useNow(ms = 1000, offset = 0) {
  const [now, setNow] = useState(() => Date.now() + offset);
  useEffect(() => {
    setNow(Date.now() + offset);
    const t = setInterval(() => setNow(Date.now() + offset), ms);
    return () => clearInterval(t);
  }, [ms, offset]);
  return now;
}
