"use client";

import { ArrowRight, Clock, Lock, UserRound } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { AvatarStack, Button, Card, Logo, Money, RestaurantArt } from "@/components/ui";
import { getIdentities, type Identity, type SessionView } from "@/lib/client";
import { Countdown } from "./SquadHeader";

export function JoinScreen({
  view,
  clockOffset,
  onJoin,
  onContinue,
}: {
  view: SessionView;
  clockOffset: number;
  onJoin: (name: string) => Promise<void>;
  onContinue: (id: Identity) => void;
}) {
  const { session: s, restaurant: r, split } = view;
  const host = s.members.find((m) => m.isHost)!;
  const [name, setName] = useState("");
  const [known, setKnown] = useState<Identity[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Members change on every poll; only refresh the "welcome back" list then.
  useEffect(() => {
    setKnown(getIdentities(s.id).filter((k) => s.members.some((m) => m.id === k.memberId)));
  }, [s.id, s.members]);

  // Prefill the name once. Never on polls, or it would wipe what the user is typing.
  useEffect(() => {
    setName((current) => current || (localStorage.getItem("squadorder:name") ?? ""));
  }, [s.id]);

  const open = s.status === "open";

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col px-4 py-6">
      <Link href="/">
        <Logo className="text-lg" />
      </Link>

      <Card className="mt-6 overflow-hidden">
        <div className="flex items-center gap-4 p-5" style={{ background: `${r.accentColor}12` }}>
          <RestaurantArt emoji={r.emoji} color={r.accentColor} imageUrl={r.imageUrl} size={64} className="bg-white" />
          <div className="min-w-0">
            <p className="text-sm font-semibold text-muted">
              <b className="text-ink">{host.name}</b> invited you to a squad order
            </p>
            <h1 className="truncate text-xl font-extrabold">{r.name}</h1>
            <p className="truncate text-xs text-muted">{r.cuisines.join(", ")} · {r.deliveryTimeMins} mins</p>
          </div>
        </div>
        <div className="flex items-center justify-between border-t border-black/5 px-5 py-3">
          <span className="flex items-center gap-2 text-sm font-semibold">
            <AvatarStack names={s.members.map((m) => m.name)} size={26} />
            {s.members.length} in squad
          </span>
          {open ? (
            <span className="flex items-center gap-1 text-sm font-bold text-brand-600">
              <Clock className="h-4 w-4" />
              <Countdown closesAt={s.closesAt} offset={clockOffset} />
            </span>
          ) : (
            <span className="flex items-center gap-1 text-sm font-bold text-muted">
              <Lock className="h-4 w-4" /> Closed
            </span>
          )}
        </div>
        {split.bill.subtotal > 0 && (
          <div className="border-t border-black/5 px-5 py-3 text-sm text-muted">
            Squad cart so far: <Money p={split.bill.subtotal} className="font-bold text-ink" /> · you&apos;ll share one{" "}
            <Money p={r.fees.deliveryFee} className="font-bold text-ink" /> delivery fee
          </div>
        )}
      </Card>

      {known.length > 0 && (
        <div className="mt-6">
          <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">Welcome back</p>
          <div className="grid gap-2">
            {known.map((k) => (
              <button
                key={k.memberId}
                onClick={() => onContinue(k)}
                className="flex items-center justify-between rounded-xl border border-black/10 bg-white p-3 text-left text-sm font-bold hover:border-brand-500"
              >
                <span className="flex items-center gap-2">
                  <UserRound className="h-4 w-4 text-muted" /> Continue as {k.name}
                </span>
                <ArrowRight className="h-4 w-4" />
              </button>
            ))}
          </div>
        </div>
      )}

      {open ? (
        <form
          className="mt-6"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError(null);
            try {
              await onJoin(name);
            } catch (err) {
              setError((err as Error).message);
              setBusy(false);
            }
          }}
        >
          <label className="text-sm font-extrabold">{known.length ? "Or join as someone new" : "What should we call you?"}</label>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Your name"
            maxLength={24}
            autoFocus={known.length === 0}
            className="mt-2 h-12 w-full rounded-xl border border-black/10 bg-white px-4 text-base font-semibold outline-none focus:border-brand-500"
          />
          {error && <p className="mt-2 text-sm font-semibold text-red-600">{error}</p>}
          <Button size="lg" className="mt-4 w-full" disabled={!name.trim()} loading={busy}>
            Join squad & add my food
          </Button>
          <p className="mt-3 text-center text-xs text-muted">No login, no app. Just your name, so everyone knows whose biryani is whose.</p>
        </form>
      ) : (
        known.length === 0 && (
          <p className="mt-6 rounded-xl bg-white p-4 text-center text-sm text-muted">
            This squad&apos;s order window has closed. Ask {host.name} to reopen it, or{" "}
            <Link href="/" className="font-bold text-brand-600">start your own squad</Link>.
          </p>
        )
      )}
    </main>
  );
}
