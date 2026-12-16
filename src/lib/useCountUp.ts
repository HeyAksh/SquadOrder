"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Animate a number towards `target` (ease-out), e.g. a rupee amount in paise.
 * Starts from `from` on first run, then tweens from the current value whenever
 * the target changes. Jumps straight to the target if `enabled` is false or the
 * user prefers reduced motion.
 */
export function useCountUp(target: number, { duration = 1200, from = 0, enabled = true, delay = 0 } = {}) {
  const [value, setValue] = useState(enabled ? from : target);
  const current = useRef(value);

  useEffect(() => {
    const reduce = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!enabled || reduce) {
      current.current = target;
      setValue(target);
      return;
    }
    const start = current.current;
    let raf = 0;
    let t0 = 0;
    const timer = setTimeout(() => {
      const step = (t: number) => {
        if (!t0) t0 = t;
        const p = Math.min(1, (t - t0) / duration);
        const eased = 1 - Math.pow(1 - p, 3);
        const v = Math.round(start + (target - start) * eased);
        current.current = v;
        setValue(v);
        if (p < 1) raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
    }, delay);
    return () => {
      clearTimeout(timer);
      cancelAnimationFrame(raf);
    };
  }, [target, duration, enabled, delay]);

  return value;
}
