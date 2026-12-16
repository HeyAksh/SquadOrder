"use client";

import { Loader2 } from "lucide-react";
import { useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { formatINR } from "@/lib/money";

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(" ");
}

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cx("inline-flex items-center gap-2 font-extrabold tracking-tight", className)}>
      <span className="grid h-8 w-8 place-items-center rounded-xl bg-brand-500 text-white shadow-sm shadow-brand-500/40">
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
          <circle cx="8" cy="9" r="2.6" />
          <circle cx="16" cy="9" r="2.6" />
          <path d="M3.5 19c.8-3 2.6-4.5 4.5-4.5s3.2 1 4 2.4c.8-1.4 2.1-2.4 4-2.4s3.7 1.5 4.5 4.5" />
        </svg>
      </span>
      <span>
        Squad<span className="text-brand-500">Order</span>
      </span>
    </span>
  );
}

export function VegMark({ veg, className }: { veg: boolean; className?: string }) {
  return (
    <span
      title={veg ? "Veg" : "Non-veg"}
      className={cx(
        "inline-grid h-3.5 w-3.5 shrink-0 place-items-center rounded-[3px] border-[1.5px]",
        veg ? "border-veg" : "border-nonveg",
        className,
      )}
    >
      {veg ? (
        <span className="h-1.5 w-1.5 rounded-full bg-veg" />
      ) : (
        <span className="h-0 w-0 border-x-[3.5px] border-b-[6px] border-x-transparent border-b-nonveg" />
      )}
    </span>
  );
}

const AVATAR_COLORS = ["#ff5a1f", "#7c3aed", "#0891b2", "#16a34a", "#db2777", "#ca8a04", "#2563eb", "#dc2626", "#0d9488"];

export function colorFor(name: string) {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}

export function Avatar({ name, size = 32, ring }: { name: string; size?: number; ring?: boolean }) {
  const initials = name
    .split(/\s+/)
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  return (
    <span
      className={cx("inline-grid shrink-0 place-items-center rounded-full font-bold text-white", ring && "ring-2 ring-white")}
      style={{ width: size, height: size, background: colorFor(name), fontSize: size * 0.38 }}
    >
      {initials}
    </span>
  );
}

export function AvatarStack({ names, max = 5, size = 28 }: { names: string[]; max?: number; size?: number }) {
  const shown = names.slice(0, max);
  return (
    <span className="flex -space-x-2">
      {shown.map((n, i) => (
        <Avatar key={i} name={n} size={size} ring />
      ))}
      {names.length > max && (
        <span
          className="inline-grid place-items-center rounded-full bg-ink text-[11px] font-bold text-white ring-2 ring-white"
          style={{ width: size, height: size }}
        >
          +{names.length - max}
        </span>
      )}
    </span>
  );
}

export function Money({ p, className }: { p: number; className?: string }) {
  return <span className={cx("tabular-nums", className)}>{formatINR(p)}</span>;
}

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost" | "dark";
  size?: "sm" | "md" | "lg";
  loading?: boolean;
};

export function Button({ variant = "primary", size = "md", loading, className, children, disabled, ...rest }: BtnProps) {
  return (
    <button
      {...rest}
      disabled={disabled || loading}
      className={cx(
        "inline-flex items-center justify-center gap-2 rounded-xl font-bold transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50",
        size === "sm" && "h-9 px-3 text-sm",
        size === "md" && "h-11 px-4 text-sm",
        size === "lg" && "h-14 px-6 text-base",
        variant === "primary" && "bg-brand-500 text-white shadow-md shadow-brand-500/25 hover:bg-brand-600",
        variant === "secondary" && "border border-black/10 bg-white text-ink hover:bg-black/[0.03]",
        variant === "ghost" && "text-ink hover:bg-black/5",
        variant === "dark" && "bg-ink text-white hover:bg-black",
        className,
      )}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin" />}
      {children}
    </button>
  );
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx("rounded-2xl border border-black/[0.06] bg-white shadow-sm", className)}>{children}</div>;
}

export function Pill({ children, tone = "neutral", className }: { children: ReactNode; tone?: "neutral" | "brand" | "green" | "dark"; className?: string }) {
  return (
    <span
      className={cx(
        "inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold",
        tone === "neutral" && "bg-black/5 text-ink",
        tone === "brand" && "bg-brand-50 text-brand-700",
        tone === "green" && "bg-emerald-50 text-emerald-700",
        tone === "dark" && "bg-ink text-white",
        className,
      )}
    >
      {children}
    </span>
  );
}

export function Spinner({ label }: { label?: string }) {
  return (
    <div className="flex min-h-[50vh] flex-col items-center justify-center gap-3 text-muted">
      <Loader2 className="h-7 w-7 animate-spin text-brand-500" />
      {label && <p className="text-sm font-medium">{label}</p>}
    </div>
  );
}

/** Square restaurant "photo": emoji on a tinted gradient (no external images). */
export function RestaurantArt({
  emoji,
  color,
  imageUrl,
  size = 64,
  className,
}: {
  emoji: string;
  color: string;
  imageUrl?: string | null;
  size?: number;
  className?: string;
}) {
  const [broken, setBroken] = useState(false);
  const style = {
    width: size,
    height: size,
    fontSize: size * 0.5,
    background: `radial-gradient(circle at 30% 25%, ${color}33, ${color}14 60%, ${color}26)`,
  };
  if (imageUrl && !broken)
    return (
      // eslint-disable-next-line @next/next/no-img-element -- remote Swiggy CDN images, any size
      <img
        src={imageUrl}
        alt=""
        loading="lazy"
        onError={() => setBroken(true)}
        className={cx("shrink-0 rounded-2xl object-cover", className)}
        style={style}
      />
    );
  return (
    <span className={cx("grid shrink-0 place-items-center rounded-2xl", className)} style={style}>
      {emoji}
    </span>
  );
}
