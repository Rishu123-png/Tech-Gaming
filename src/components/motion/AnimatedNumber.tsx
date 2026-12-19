"use client";

import { useLayoutEffect, useRef } from "react";

/**
 * Counts up to `value` once on mount (e.g. when a leaderboard tab opens).
 * Server output is the final value, so there is no hydration mismatch and no-JS readers see the number.
 * The DOM text is written directly, so no React state updates run per frame.
 */
export function AnimatedNumber({
  value,
  duration = 900,
  className,
  padLength,
}: {
  value: number;
  duration?: number;
  className?: string;
  padLength?: number;
}) {
  const ref = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const format = (n: number) => {
      const rounded = Math.round(n).toLocaleString("en-IN");
      return padLength ? rounded.padStart(padLength, "0") : rounded;
    };

    let frame = 0;
    const start = performance.now();
    el.textContent = format(0);

    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      el.textContent = format(value * eased);
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value, duration, padLength]);

  const initial = padLength
    ? value.toLocaleString("en-IN").padStart(padLength, "0")
    : value.toLocaleString("en-IN");

  return (
    <span ref={ref} className={className} style={{ fontVariantNumeric: "tabular-nums" }}>
      {initial}
    </span>
  );
}
