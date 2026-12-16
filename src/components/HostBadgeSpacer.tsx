"use client";

import { useEffect } from "react";

/**
 * Netlify's free plan injects a fixed "Powered by Netlify" badge in the
 * bottom-right corner. We keep the badge but lift our bottom action bars
 * above it (via --host-badge) so it never covers a button.
 */
export function HostBadgeSpacer() {
  useEffect(() => {
    const root = document.documentElement;
    const check = () => {
      const badge = document.getElementById("nl-badge-frame");
      const h = badge ? badge.getBoundingClientRect().height : 0;
      root.style.setProperty("--host-badge", h > 0 ? `${Math.round(h) - 8}px` : "0px");
      return h > 0;
    };
    if (check()) return;
    const obs = new MutationObserver(() => {
      if (check()) obs.disconnect();
    });
    obs.observe(document.body, { childList: true, subtree: true });
    const stop = setTimeout(() => obs.disconnect(), 20_000);
    return () => {
      obs.disconnect();
      clearTimeout(stop);
    };
  }, []);
  return null;
}
