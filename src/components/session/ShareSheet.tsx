"use client";

import { Check, Copy, Globe, MessageCircle, Wifi, X } from "lucide-react";
import QRCode from "qrcode";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui";

export function ShareSheet({
  code,
  restaurantName,
  hostName,
  onClose,
}: {
  code: string;
  restaurantName: string;
  hostName: string;
  onClose: () => void;
}) {
  const [qr, setQr] = useState<string | null>(null);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "manual">("idle");
  const linkRef = useRef<HTMLInputElement>(null);
  // On localhost, swap in the laptop's Wi-Fi address so phones can actually open it.
  const [lanOrigin, setLanOrigin] = useState<string | null>(null);
  const [originKind, setOriginKind] = useState<"lan" | "public">("lan");
  const origin = lanOrigin ?? (typeof window !== "undefined" ? window.location.origin : "");
  const link = `${origin}/s/${code}`;
  const message = `🍽️ ${hostName} is ordering from ${restaurantName} — add your food to our squad order and we all save on delivery!\n${link}`;

  useEffect(() => {
    if (!/^(localhost|127\.0\.0\.1|\[::1\])$/.test(window.location.hostname)) return;
    fetch("/api/lan")
      .then((r) => r.json())
      .then((d: { origin: string | null; kind?: "lan" | "public" }) => {
        setLanOrigin(d.origin);
        setOriginKind(d.kind ?? "lan");
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    QRCode.toDataURL(link, { width: 480, margin: 1, color: { dark: "#1c1c28", light: "#ffffff" } }).then(setQr);
  }, [link]);

  /** Only say "Copied" when it really was. Plain-http LAN pages often block the clipboard API. */
  async function copy() {
    let ok = false;
    try {
      await navigator.clipboard.writeText(link);
      ok = true;
    } catch {
      const el = linkRef.current;
      if (el) {
        el.focus();
        el.select();
        try {
          ok = document.execCommand("copy"); // older fallback that works on http
        } catch {
          ok = false;
        }
      }
    }
    if (!ok) {
      linkRef.current?.select(); // leave it selected so a long-press copies it
      setCopyState("manual");
      return;
    }
    setCopyState("copied");
    setTimeout(() => setCopyState("idle"), 1800);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center" onClick={onClose}>
      <div
        className="animate-toast-in w-full max-w-sm rounded-t-3xl bg-white p-6 pb-[calc(1.5rem+var(--host-badge,0px))] sm:rounded-3xl sm:pb-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between">
          <div>
            <h2 className="text-xl font-extrabold">Invite your squad</h2>
            <p className="text-sm text-muted">Roommates scan or open the link. No app or login needed.</p>
          </div>
          <button onClick={onClose} className="grid h-9 w-9 place-items-center rounded-full bg-black/5" aria-label="Close">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mx-auto mt-5 w-56 rounded-2xl border border-black/10 p-3">
          {qr ? <img src={qr} alt="QR code to join the squad" className="aspect-square w-full" /> : <div className="aspect-square w-full animate-pulse rounded-xl bg-black/5" />}
        </div>
        <p className="mt-3 text-center text-xs font-bold uppercase tracking-widest text-muted">Squad code</p>
        <p className="text-center font-mono text-3xl font-extrabold tracking-[0.3em] text-ink">{code}</p>

        <div className="mt-4 flex items-center gap-2 rounded-xl bg-black/[0.04] p-2 pl-3">
          <input
            ref={linkRef}
            readOnly
            value={link}
            onFocus={(e) => e.currentTarget.select()}
            aria-label="Squad link"
            className="min-w-0 flex-1 truncate bg-transparent text-sm font-semibold outline-none"
          />
          <Button size="sm" variant="dark" onClick={copy}>
            {copyState === "copied" ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
            {copyState === "copied" ? "Copied" : "Copy"}
          </Button>
        </div>
        {copyState === "manual" && (
          <p className="mt-1.5 text-center text-xs font-semibold text-amber-700">
            Your browser blocked copying. The link is selected — copy it by hand.
          </p>
        )}
        {lanOrigin && (
          <p className="mt-2 flex items-center justify-center gap-1.5 text-center text-xs text-muted">
            {originKind === "public" ? (
              <>
                <Globe className="h-3.5 w-3.5" /> Using your public link, so anyone can join from anywhere.
              </>
            ) : (
              <>
                <Wifi className="h-3.5 w-3.5" /> Using your Wi-Fi address so phones on the same network can join.
              </>
            )}
          </p>
        )}
        <a
          href={`https://wa.me/?text=${encodeURIComponent(message)}`}
          target="_blank"
          rel="noreferrer"
          className="mt-3 flex h-12 items-center justify-center gap-2 rounded-xl bg-[#25D366] text-sm font-bold text-white"
        >
          <MessageCircle className="h-5 w-5" /> Share on WhatsApp
        </a>
      </div>
    </div>
  );
}
