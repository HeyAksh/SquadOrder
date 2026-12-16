"use client";

import confetti from "canvas-confetti";
import { Check, ShoppingBag } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Avatar, Button, cx } from "@/components/ui";
import type { SessionView } from "@/lib/client";
import { formatINR } from "@/lib/money";
import type { MenuItem } from "@/lib/types";
import { useCountUp } from "@/lib/useCountUp";

/**
 * The payoff moment, shown to everyone in the squad when the one order is placed:
 *   1. each person's dishes pop up next to them...
 *   2. ...and fly into a single squad bag in the middle,
 *   3. the bag turns into an "order placed" check,
 *   4. confetti + the savings number counting up.
 * About 5 s end to end; tap anywhere to skip.
 */

const STAGE = 300; // px, square
const RADIUS = 112; // avatar ring
const MAX_CHIPS = 18;

type Phase = "gather" | "placed" | "saved";

export function BookingCelebration({
  view,
  meId,
  menuItems,
  onDone,
}: {
  view: SessionView;
  meId: string;
  menuItems: MenuItem[];
  onDone: () => void;
}) {
  const { session: s, split } = view;
  const reduce = useMemo(
    () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    [],
  );
  const [phase, setPhase] = useState<Phase>(reduce ? "saved" : "gather");
  // The parent re-renders on every poll; keep timers from restarting with each new callback.
  const done = useRef(onDone);
  done.current = onDone;
  const close = () => done.current();

  const people = split.shares.filter((x) => x.subtotal > 0);
  const itemCount = s.items.reduce((n, i) => n + i.quantity, 0);
  const me = split.shares.find((x) => x.memberId === meId);
  const emojiOf = useMemo(() => new Map(menuItems.map((m) => [m.id, m.emoji])), [menuItems]);

  // Place each person on a ring; their dishes start just outside their avatar.
  const layout = useMemo(() => {
    const n = Math.max(people.length, 1);
    const seats = people.map((p, k) => {
      const angle = -Math.PI / 2 + (2 * Math.PI * k) / n;
      return { ...p, angle, x: Math.cos(angle) * RADIUS, y: Math.sin(angle) * RADIUS };
    });
    const chips: { key: string; emoji: string; dx: number; dy: number; delay: number }[] = [];
    seats.forEach((seat) => {
      const mine = s.items
        .filter((i) => i.memberId === seat.memberId)
        .flatMap((i) => Array.from({ length: Math.min(i.quantity, 3) }, (_, q) => ({ i, q })));
      mine.forEach(({ i, q }, j) => {
        const spread = (j - (mine.length - 1) / 2) * 0.32; // fan the chips around the avatar
        const r = RADIUS + 34;
        chips.push({
          key: `${i.id}-${q}`,
          emoji: emojiOf.get(i.menuItemId) ?? "🍽️",
          dx: Math.cos(seat.angle + spread) * r,
          dy: Math.sin(seat.angle + spread) * r,
          delay: 0,
        });
      });
    });
    const shown = chips.slice(0, MAX_CHIPS).map((c, k) => ({ ...c, delay: 250 + k * 70 }));
    return { seats, chips: shown };
  }, [people, s.items, emojiOf]);

  const lastChipLands = (layout.chips.at(-1)?.delay ?? 250) + 1500;

  // Phase timeline.
  useEffect(() => {
    if (reduce) return;
    const t1 = setTimeout(() => setPhase("placed"), lastChipLands);
    const t2 = setTimeout(() => setPhase("saved"), lastChipLands + 900);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [reduce, lastChipLands]);

  // Confetti + a little haptic buzz when the order lands.
  useEffect(() => {
    if (phase !== "placed" || reduce) return;
    navigator.vibrate?.([30, 40, 70]);
    const colors = ["#ff5a1f", "#ffb020", "#1ba672", "#ffffff", "#7c3aed"];
    confetti({ particleCount: 90, spread: 80, startVelocity: 42, origin: { y: 0.45 }, colors, zIndex: 70 });
    const side = setTimeout(() => {
      confetti({ particleCount: 60, angle: 60, spread: 60, origin: { x: 0, y: 0.7 }, colors, zIndex: 70 });
      confetti({ particleCount: 60, angle: 120, spread: 60, origin: { x: 1, y: 0.7 }, colors, zIndex: 70 });
    }, 450);
    return () => clearTimeout(side);
  }, [phase, reduce]);

  // Auto-dismiss once everything has been on screen for a moment.
  useEffect(() => {
    if (phase !== "saved") return;
    const t = setTimeout(() => done.current(), reduce ? 4000 : 3800);
    return () => clearTimeout(t);
  }, [phase, reduce]);

  const saved = useCountUp(split.savings.total, { enabled: phase === "saved" && !reduce, duration: 1300, delay: 150 });
  const showSavings = phase === "saved" && split.participantCount > 1 && split.savings.total > 0;

  return (
    <div
      role="dialog"
      aria-label="Squad order placed"
      onClick={close}
      className="fixed inset-0 z-[60] flex flex-col items-center justify-center overflow-hidden bg-ink/95 px-4 text-white backdrop-blur-sm"
    >
      {/* Stage: avatars on a ring, dishes flying into the bag */}
      <div className="relative shrink-0 sm:my-14 sm:scale-[1.45]" style={{ width: STAGE, height: STAGE }}>
        {layout.seats.map((p) => (
          <div
            key={p.memberId}
            className={cx(
              "absolute flex flex-col items-center gap-1 transition-all duration-700",
              phase !== "gather" && "opacity-0",
            )}
            style={{
              left: STAGE / 2 + p.x,
              top: STAGE / 2 + p.y,
              transform: `translate(-50%, -50%) ${phase !== "gather" ? "scale(0.6)" : ""}`,
            }}
          >
            <Avatar name={p.name} size={44} ring />
            <span className="max-w-20 truncate text-xs font-bold text-white/80">
              {p.memberId === meId ? "You" : p.name}
            </span>
          </div>
        ))}

        {!reduce &&
          layout.chips.map((c) => (
            <span
              key={c.key}
              className="animate-fly-to-bag absolute grid h-9 w-9 place-items-center rounded-full bg-white text-lg shadow-lg"
              style={
                {
                  left: STAGE / 2 - 18,
                  top: STAGE / 2 - 18,
                  "--dx": `${c.dx}px`,
                  "--dy": `${c.dy}px`,
                  animationDelay: `${c.delay}ms`,
                } as React.CSSProperties
              }
            >
              {c.emoji}
            </span>
          ))}

        {/* The squad bag -> order placed check */}
        <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
          {phase === "gather" ? (
            <div className="animate-bag-gulp grid h-24 w-24 place-items-center rounded-3xl bg-brand-500 shadow-2xl shadow-brand-500/40">
              <ShoppingBag className="h-12 w-12" />
            </div>
          ) : (
            <div className="relative">
              {!reduce && <span className="animate-ring-pulse absolute inset-0 rounded-full bg-emerald-400" />}
              <div className="animate-stamp-in relative grid h-28 w-28 place-items-center rounded-full bg-emerald-500 shadow-2xl shadow-emerald-500/40">
                <Check className="h-16 w-16" strokeWidth={3} />
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Caption */}
      <div className="mt-2 min-h-[220px] w-full max-w-sm text-center sm:max-w-md">
        {phase === "gather" ? (
          <p className="text-lg font-extrabold text-white/90">
            Combining {people.length} carts into one order…
          </p>
        ) : (
          <>
            <p className="animate-rise-in text-2xl font-extrabold">Squad order placed!</p>
            <p className="animate-rise-in mt-1 text-sm text-white/70" style={{ animationDelay: "120ms" }}>
              1 order · {people.length} people · {itemCount} items · {view.restaurant.name}
            </p>
          </>
        )}

        {showSavings && (
          <div className="animate-rise-in mt-5 rounded-3xl bg-gradient-to-br from-emerald-500 to-emerald-700 p-5 shadow-xl shadow-emerald-900/40">
            <p className="text-xs font-bold uppercase tracking-widest text-emerald-100">Your squad saved</p>
            <p className="text-5xl font-extrabold tabular-nums tracking-tight">{formatINR(saved)}</p>
            <p className="mt-1 text-sm text-emerald-50">
              vs {split.participantCount} separate orders
              {me && me.subtotal > 0 && me.saved > 0 && (
                <>
                  {" · "}
                  <b>you save {formatINR(me.saved)}</b>
                </>
              )}
            </p>
          </div>
        )}

        {phase === "saved" && (
          <Button
            variant="secondary"
            className="animate-rise-in mt-5 border-white/20 bg-white/10 text-white hover:bg-white/20"
            style={{ animationDelay: "400ms" }}
            onClick={close}
          >
            Track the order
          </Button>
        )}
      </div>
    </div>
  );
}
