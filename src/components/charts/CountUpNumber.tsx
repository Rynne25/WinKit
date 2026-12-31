import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "framer-motion";

interface CountUpNumberProps {
  value: number;
  decimals?: number;
  durationMs?: number;
  prefix?: string;
  suffix?: string;
  className?: string;
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

export function CountUpNumber({
  value,
  decimals = 0,
  durationMs = 680,
  prefix = "",
  suffix = "",
  className = "",
}: CountUpNumberProps) {
  const reduceMotion = useReducedMotion();
  const safeTarget = Number.isFinite(value) ? value : 0;
  const [display, setDisplay] = useState<number>(() =>
    reduceMotion ? safeTarget : 0
  );
  const currentRef = useRef<number>(reduceMotion ? safeTarget : 0);

  useEffect(() => {
    if (reduceMotion) {
      currentRef.current = safeTarget;
      setDisplay(safeTarget);
      return;
    }

    const from = currentRef.current;
    const delta = safeTarget - from;
    if (Math.abs(delta) < 0.0001) {
      currentRef.current = safeTarget;
      setDisplay(safeTarget);
      return;
    }

    let rafId = 0;
    const startTime = performance.now();
    const duration = Math.max(120, durationMs);

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / duration);
      const next = from + delta * easeOutCubic(progress);
      currentRef.current = next;
      setDisplay(next);

      if (progress < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        currentRef.current = safeTarget;
        setDisplay(safeTarget);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [safeTarget, durationMs, reduceMotion]);

  const formatted =
    decimals > 0
      ? display.toFixed(decimals)
      : Math.round(display).toLocaleString("vi-VN");

  return (
    <span className={`tabular-nums ${className}`}>
      {prefix}
      {formatted}
      {suffix}
    </span>
  );
}
