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
  if (!res.ok) throw new ApiError(res.status, (data as { error?: string }).error ?? `Request failed (${res.status})`);
  return data as T;
}

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** The squad is gone for good (expired, or never existed), not a network blip. */
export const isGone = (e: unknown) => e instanceof ApiError && (e.status === 404 || e.status === 410);

// ---------------------------------------------------------------------------
// Identity: who you are in each squad, remembered on this device.
//
// The member id also lives in the URL (?m=...), so several tabs can be several
// people during a demo. localStorage is what lets a refresh, the plain invite
// link or the home page put you straight back into your squad.
// ---------------------------------------------------------------------------

export interface Identity {
  memberId: string;
  name: string;
}

export interface SavedSquad extends Identity {
  code: string;
  isHost: boolean;
  restaurantName: string;
  emoji: string;
  savedAt: number;
}

const REGISTRY_KEY = "squadorder:squads";
const MAX_SAVED = 20;

function readRegistry(): SavedSquad[] {
  if (typeof window === "undefined") return [];
  try {
    const list = JSON.parse(localStorage.getItem(REGISTRY_KEY) ?? "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function writeRegistry(list: SavedSquad[]) {
  try {
    localStorage.setItem(REGISTRY_KEY, JSON.stringify(list.slice(0, MAX_SAVED)));
  } catch {
    /* storage full or blocked (private mode): the ?m= URL still works */
  }
}

/** Every squad this device has joined, most recent first. */
export function getSavedSquads(): SavedSquad[] {
  return readRegistry().sort((a, b) => b.savedAt - a.savedAt);
}

/** Identities saved for one squad (several when a demo uses tabs as people). */
export function getIdentities(code: string): SavedSquad[] {
  return getSavedSquads().filter((x) => x.code === code.toUpperCase());
}

export function saveIdentity(
  code: string,
  id: Identity & Partial<Pick<SavedSquad, "isHost" | "restaurantName" | "emoji">>,
) {
  const c = code.toUpperCase();
  const list = readRegistry();
  const old = list.find((x) => x.code === c && x.memberId === id.memberId);
  const entry: SavedSquad = {
    code: c,
    memberId: id.memberId,
    name: id.name,
    isHost: id.isHost ?? old?.isHost ?? false,
    restaurantName: id.restaurantName ?? old?.restaurantName ?? "",
    emoji: id.emoji ?? old?.emoji ?? "🍽️",
    savedAt: Date.now(),
  };
  writeRegistry([entry, ...list.filter((x) => !(x.code === c && x.memberId === id.memberId))]);
}

/** Forget one identity, or every identity for a squad (when it has expired). */
export function forgetSquad(code: string, memberId?: string) {
  const c = code.toUpperCase();
  writeRegistry(readRegistry().filter((x) => !(x.code === c && (!memberId || x.memberId === memberId))));
}

// ---------------------------------------------------------------------------
// Live session view: poll every POLL_MS; actions return the fresh view.
// ---------------------------------------------------------------------------

export function useSessionView(code: string) {
  const [view, setView] = useState<SessionView | null>(null);
  const [error, setError] = useState<ApiError | Error | null>(null);
  const [clockOffset, setClockOffset] = useState(0);
  const lastWrite = useRef(0);
  const gone = useRef(false);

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
      if (isGone(e)) gone.current = true; // stop polling a squad that no longer exists
      setError(e as Error);
    }
  }, [code, accept]);

  useEffect(() => {
    gone.current = false;
    refresh();
    const t = setInterval(() => {
      if (!gone.current) refresh();
    }, POLL_MS);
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
