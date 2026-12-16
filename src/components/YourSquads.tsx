"use client";

import { ArrowRight, Clock } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Countdown } from "@/components/session/SquadHeader";
import { Card, Pill, RestaurantArt } from "@/components/ui";
import { api, forgetSquad, getSavedSquads, isGone, type SavedSquad, type SessionView } from "@/lib/client";
import { formatINR } from "@/lib/money";

interface Live {
  saved: SavedSquad;
  view: SessionView;
}

const ORDER_LABEL: Record<string, string> = {
  PLACED: "Order placed",
  CONFIRMED: "Confirmed",
  PREPARING: "Being prepared",
  OUT_FOR_DELIVERY: "On the way",
  DELIVERED: "Delivered",
};

/** Squads this device is part of that still exist on the server. */
export function YourSquads() {
  const [live, setLive] = useState<Live[]>([]);

  useEffect(() => {
    let cancelled = false;
    // One entry per squad (a demo may have several identities for the same code).
    const seen = new Set<string>();
    const saved = getSavedSquads().filter((s) => !seen.has(s.code) && seen.add(s.code)).slice(0, 5);
    Promise.all(
      saved.map(async (s) => {
        try {
          const view = await api<SessionView>(`/api/sessions/${s.code}`);
          if (!view.session.members.some((m) => m.id === s.memberId)) {
            forgetSquad(s.code, s.memberId);
            return null;
          }
          return { saved: s, view };
        } catch (e) {
          if (isGone(e)) forgetSquad(s.code);
          return null;
        }
      }),
    ).then((rows) => {
      if (!cancelled) setLive(rows.filter((r): r is Live => r !== null));
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (live.length === 0) return null;

  return (
    <section className="mb-5">
      <h2 className="mb-2 text-sm font-extrabold uppercase tracking-wide text-muted">Your squads</h2>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {live.map(({ saved, view }) => {
          const s = view.session;
          const host = s.members.find((m) => m.isHost)?.name;
          return (
            <Link key={s.id} href={`/s/${s.id}?m=${saved.memberId}`} className="group min-w-0">
              <Card className="flex items-center gap-3 p-3 transition group-hover:shadow-md">
                <RestaurantArt emoji={view.restaurant.emoji} color={view.restaurant.accentColor} imageUrl={view.restaurant.imageUrl} size={48} />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-extrabold">{view.restaurant.name}</p>
                  <p className="truncate text-xs text-muted">
                    {saved.memberId === s.hostMemberId ? "You're hosting" : `${host}'s squad · you're ${saved.name}`} ·{" "}
                    {s.members.length} people · <span className="font-mono">#{s.id}</span>
                  </p>
                  <PaymentLine view={view} memberId={saved.memberId} />
                </div>
                {s.status === "open" && (
                  <Pill tone="brand">
                    <Clock className="h-3 w-3" /> <Countdown closesAt={s.closesAt} offset={view.serverTime - Date.now()} />
                  </Pill>
                )}
                {s.status === "locked" && <Pill tone="dark">Reviewing split</Pill>}
                {s.status === "ordered" && <Pill tone="green">{ORDER_LABEL[view.order?.status ?? "PLACED"]}</Pill>}
                <ArrowRight className="h-4 w-4 shrink-0 text-muted transition group-hover:translate-x-0.5" />
              </Card>
            </Link>
          );
        })}
      </div>
    </section>
  );
}

/** After the order: what this person still owes, or (host) what's left to collect. */
function PaymentLine({ view, memberId }: { view: SessionView; memberId: string }) {
  const s = view.session;
  if (s.status !== "ordered") return null;
  const host = s.members.find((m) => m.isHost)?.name ?? "the host";
  if (memberId === s.hostMemberId) {
    const owing = view.split.shares.filter((x) => x.final > 0 && x.memberId !== s.hostMemberId && !s.paid[x.memberId]);
    if (owing.length === 0) return <p className="mt-0.5 text-xs font-bold text-emerald-700">Everyone has paid you back</p>;
    const claims = owing.filter((x) => s.paymentClaims?.[x.memberId] != null).length;
    return (
      <p className="mt-0.5 truncate text-xs font-bold text-amber-700">
        {formatINR(owing.reduce((t, x) => t + x.final, 0))} still to collect
        {claims > 0 && <span className="text-sky-700"> · {claims} to confirm</span>}
      </p>
    );
  }
  const me = view.split.shares.find((x) => x.memberId === memberId);
  if (!me || me.final <= 0) return null;
  if (s.paid[memberId]) return <p className="mt-0.5 text-xs font-bold text-emerald-700">Paid {host} {formatINR(me.final)}</p>;
  if (s.paymentClaims?.[memberId] != null)
    return <p className="mt-0.5 text-xs font-bold text-sky-700">Waiting for {host} to confirm {formatINR(me.final)}</p>;
  return <p className="mt-0.5 text-xs font-bold text-amber-700">Pay {host} {formatINR(me.final)} · tap for QR</p>;
}
