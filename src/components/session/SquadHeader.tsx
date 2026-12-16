"use client";

import { ArrowLeft, CheckCircle2, Clock, Lock, Share2 } from "lucide-react";
import Link from "next/link";
import { AvatarStack, RestaurantArt, cx } from "@/components/ui";
import { useNow, type SessionView } from "@/lib/client";

export function Countdown({ closesAt, offset }: { closesAt: number; offset: number }) {
  const now = useNow(1000, offset);
  const left = Math.max(0, closesAt - now);
  const m = Math.floor(left / 60000);
  const s = Math.floor((left % 60000) / 1000);
  return <span className="tabular-nums">{`${m}:${s.toString().padStart(2, "0")}`}</span>;
}

export function SquadHeader({
  view,
  clockOffset,
  onShare,
}: {
  view: SessionView;
  clockOffset: number;
  onShare: () => void;
}) {
  const { session: s, restaurant: r } = view;
  const now = useNow(1000, clockOffset);
  const urgent = s.status === "open" && s.closesAt - now < 2 * 60_000;

  return (
    <header className="sticky top-0 z-30 border-b border-black/5 bg-white/90 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-3">
        <Link href="/" className="grid h-9 w-9 shrink-0 place-items-center rounded-full hover:bg-black/5" aria-label="Home">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <RestaurantArt emoji={r.emoji} color={r.accentColor} imageUrl={r.imageUrl} size={40} className="rounded-xl" />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-base font-extrabold leading-tight">{r.name}</h1>
          <p className="flex items-center gap-2 text-xs text-muted">
            <span className="font-mono font-bold tracking-wider text-ink">#{s.id}</span>
            <span className="hidden items-center gap-1.5 sm:flex">
              <AvatarStack names={s.members.map((m) => m.name)} size={18} max={6} /> {s.members.length} in squad
            </span>
          </p>
        </div>

        {s.status === "open" && (
          <span
            className={cx(
              "flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-extrabold",
              urgent ? "animate-pulse bg-red-50 text-red-600" : "bg-brand-50 text-brand-700",
            )}
          >
            <Clock className="h-4 w-4" />
            <Countdown closesAt={s.closesAt} offset={clockOffset} />
          </span>
        )}
        {s.status === "locked" && (
          <span className="flex items-center gap-1.5 rounded-full bg-ink px-3 py-1.5 text-sm font-bold text-white">
            <Lock className="h-4 w-4" /> Locked
          </span>
        )}
        {s.status === "ordered" && (
          <span className="flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1.5 text-sm font-bold text-emerald-700">
            <CheckCircle2 className="h-4 w-4" /> Ordered
          </span>
        )}
        {s.status === "open" && (
          <button
            onClick={onShare}
            className="flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-ink px-3 text-sm font-bold text-white"
          >
            <Share2 className="h-4 w-4" /> <span className="hidden sm:inline">Invite</span>
          </button>
        )}
      </div>
    </header>
  );
}
