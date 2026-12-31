import { motion, useReducedMotion } from "framer-motion";

interface StorageMeterProps {
  usedGb: number;
  freeGb: number;
  totalGb: number;
  loading?: boolean;
  label?: string;
  segments?: number;
  className?: string;
}

const EASE_OUT = [0.23, 1, 0.32, 1] as const;

export function StorageMeter({
  usedGb,
  freeGb,
  totalGb,
  loading = false,
  label = "Dung lượng ổ đĩa",
  segments = 18,
  className = "",
}: StorageMeterProps) {
  const reduceMotion = useReducedMotion();

  if (loading && totalGb <= 0) {
    return (
      <div className={`flex flex-col justify-between gap-3 h-full ${className}`}>
        <div className="text-[12.5px] font-medium text-[var(--text-secondary)]">
          {label}
        </div>
        <div className="text-[20px] font-semibold tabular-nums text-[var(--text-tertiary)]">
          —
        </div>
        <div className="flex items-center gap-1">
          {Array.from({ length: segments }).map((_, idx) => (
            <div
              key={idx}
              className="h-3.5 flex-1 rounded-[3px] bg-[var(--surface-subtle)] animate-pulse"
            />
          ))}
        </div>
      </div>
    );
  }

  const safeTotal = totalGb > 0 ? totalGb : 0;
  const safeUsed = Math.min(safeTotal, Math.max(0, usedGb));
  const safeFree = Math.max(0, freeGb > 0 ? freeGb : safeTotal - safeUsed);
  const usedPct = safeTotal > 0 ? Math.round((safeUsed / safeTotal) * 100) : 0;
  const filledSegments =
    safeTotal > 0 ? Math.round((usedPct / 100) * segments) : 0;

  const isCritical = usedPct >= 90;
  const isWarning = usedPct >= 75 && usedPct < 90;
  const activeColor = isCritical
    ? "var(--status-error-dot)"
    : isWarning
      ? "var(--status-warning-dot)"
      : "var(--text-primary)";

  return (
    <div className={`flex flex-col justify-between gap-3 h-full ${className}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12.5px] font-medium text-[var(--text-secondary)]">
          {label}
        </span>
        <span
          className="text-[11.5px] font-semibold tabular-nums px-2 py-0.5 rounded-full border"
          style={{
            color: isCritical
              ? "var(--status-error-fg)"
              : isWarning
                ? "var(--status-warning-fg)"
                : "var(--text-primary)",
            backgroundColor: isCritical
              ? "var(--status-error-bg)"
              : isWarning
                ? "var(--status-warning-bg)"
                : "var(--surface-subtle)",
            borderColor: isCritical
              ? "var(--status-error-border)"
              : isWarning
                ? "var(--status-warning-border)"
                : "var(--border-subtle)",
          }}
        >
          {safeTotal > 0 ? `${usedPct}%` : "—"}
        </span>
      </div>

      <div className="space-y-2.5">
        <div className="flex items-baseline gap-1.5 tabular-nums">
          <span className="text-[24px] font-semibold leading-none tracking-[-0.02em] text-[var(--text-primary)]">
            {safeTotal > 0 ? `${safeFree.toFixed(0)}` : "—"}
          </span>
          <span className="text-[12px] text-[var(--text-tertiary)]">
            {safeTotal > 0 ? `GB trống / ${safeTotal.toFixed(0)} GB` : "Chưa rõ"}
          </span>
        </div>

        {/* Segmented capacity bar */}
        <div
          className="flex items-center gap-[3px]"
          role="progressbar"
          aria-valuenow={usedPct}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={`${label}: ${usedPct}% đã dùng`}
        >
          {Array.from({ length: segments }).map((_, idx) => {
            const isFilled = idx < filledSegments;
            return (
              <motion.span
                key={idx}
                className="h-3.5 flex-1 rounded-[3px]"
                style={{
                  backgroundColor: isFilled
                    ? activeColor
                    : "var(--surface-subtle-hover)",
                  opacity: isFilled ? 1 : 0.72,
                  transformOrigin: "bottom center",
                }}
                initial={reduceMotion ? { opacity: isFilled ? 1 : 0.72 } : { opacity: 0.2 }}
                animate={{
                  opacity: isFilled ? 1 : 0.72,
                }}
                transition={
                  reduceMotion
                    ? { duration: 0 }
                    : { duration: 0.28, delay: idx * 0.018, ease: EASE_OUT }
                }
              />
            );
          })}
        </div>

        <div className="flex items-center justify-between text-[11px] tabular-nums text-[var(--text-tertiary)]">
          <span className="inline-flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="h-1.5 w-1.5 rounded-full"
              style={{ backgroundColor: activeColor }}
            />
            Đã dùng {safeTotal > 0 ? `${safeUsed.toFixed(0)} GB` : "—"}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="h-1.5 w-1.5 rounded-full bg-[var(--surface-subtle-hover)] border border-[var(--border-strong)]"
            />
            Trống {safeTotal > 0 ? `${safeFree.toFixed(0)} GB` : "—"}
          </span>
        </div>
      </div>
    </div>
  );
}
