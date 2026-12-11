"use client";

import { Check, Copy, MessageCircle, X } from "lucide-react";
import QRCode from "qrcode";
import { useEffect, useState } from "react";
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
  const [copied, setCopied] = useState(false);
  const link = typeof window !== "undefined" ? `${window.location.origin}/s/${code}` : "";
  const message = `🍽️ ${hostName} is ordering from ${restaurantName} — add your food to our squad order and we all save on delivery!\n${link}`;

  useEffect(() => {
    QRCode.toDataURL(link, { width: 480, margin: 1, color: { dark: "#1c1c28", light: "#ffffff" } }).then(setQr);
  }, [link]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
    } catch {
      /* clipboard can be blocked on http — the link is still visible */
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center" onClick={onClose}>
      <div
        className="animate-toast-in w-full max-w-sm rounded-t-3xl bg-white p-6 sm:rounded-3xl"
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
          <span className="min-w-0 flex-1 truncate text-sm font-semibold">{link}</span>
          <Button size="sm" variant="dark" onClick={copy}>
            {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
            {copied ? "Copied" : "Copy"}
          </Button>
        </div>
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
