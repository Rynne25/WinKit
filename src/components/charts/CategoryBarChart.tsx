import { useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";

export interface CategoryBarDatum {
  id: string;
  label: string;
  value: number;
  total: number;
}

interface CategoryBarChartProps {
  data: CategoryBarDatum[];
  unitLabel?: string;
  emptyLabel?: string;
  orientation?: "horizontal" | "vertical";
  className?: string;
}

const EASE_OUT = [0.23, 1, 0.32, 1] as const;

export function CategoryBarChart({
  data,
  unitLabel = "mục",
  emptyLabel = "Chưa có dữ liệu nhóm",
  orientation = "horizontal",
  className = "",
}: CategoryBarChartProps) {
  const reduceMotion = useReducedMotion();
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  if (data.length === 0) {
    return (
      <div
        className={`flex h-36 items-center justify-center rounded-lg border border-dashed border-[var(--border-subtle)] text-[12.5px] text-[var(--text-tertiary)] ${className}`}
      >
        {emptyLabel}
      </div>
    );
  }

  const maxTotal = Math.max(...data.map((d) => Math.max(d.total, d.value, 1)));

  if (orientation === "vertical") {
    return (
      <div className={`flex items-end gap-3 h-40 pt-6 pb-1 ${className}`}>
        {data.map((item, idx) => {
          const trackPct = Math.max(12, Math.round((item.total / maxTotal) * 100));
          const fillPct =
            item.total > 0 ? Math.min(100, Math.round((item.value / item.total) * 100)) : 0;
          const isHovered = hoveredId === item.id;

          return (
            <div
              key={item.id}
              className="relative flex flex-1 flex-col items-center h-full justify-end gap-2 min-w-0"
              onMouseEnter={() => setHoveredId(item.id)}
              onMouseLeave={() => setHoveredId(null)}
              onFocus={() => setHoveredId(item.id)}
              onBlur={() => setHoveredId(null)}
              tabIndex={0}
            >
              <AnimatePresence>
                {isHovered ? (
                  <motion.div
                    initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 4 }}
                    animate={reduceMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
                    exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 4 }}
                    transition={{ duration: 0.14, ease: EASE_OUT }}
                    className="pointer-events-none absolute -top-2 z-20 whitespace-nowrap rounded-md px-2 py-1 text-[11px] font-medium tabular-nums shadow-md"
                    style={{
                      background: "var(--surface-elevated)",
                      border: "1px solid var(--border-strong)",
                      color: "var(--text-primary)",
                    }}
                  >
                    {item.value}/{item.total} {unitLabel} ({fillPct}%)
                  </motion.div>
                ) : null}
              </AnimatePresence>

              <div
                className="relative w-full max-w-[34px] rounded-md overflow-hidden border transition-colors duration-150"
                style={{
                  height: `${trackPct}%`,
                  background: "var(--surface-subtle)",
                  borderColor: isHovered ? "var(--border-strong)" : "var(--border-subtle)",
                }}
              >
                <motion.div
                  className="absolute inset-x-0 bottom-0 rounded-t-[4px]"
                  style={{
                    backgroundColor: isHovered
                      ? "var(--text-primary)"
                      : "var(--text-secondary)",
                    opacity: isHovered ? 1 : 0.82,
                  }}
                  initial={reduceMotion ? { height: `${fillPct}%` } : { height: "0%" }}
                  animate={{ height: `${fillPct}%` }}
                  transition={
                    reduceMotion
                      ? { duration: 0 }
                      : { duration: 0.52, delay: idx * 0.045, ease: EASE_OUT }
                  }
                />
              </div>

              <span className="w-full truncate text-center text-[11px] text-[var(--text-tertiary)]">
                {item.label}
              </span>
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <div className={`space-y-2.5 ${className}`}>
      {data.map((item, idx) => {
        const trackWidthPct = Math.max(24, Math.round((item.total / maxTotal) * 100));
        const fillPct =
          item.total > 0 ? Math.min(100, Math.round((item.value / item.total) * 100)) : 0;
        const isHovered = hoveredId === item.id;

        return (
          <div
            key={item.id}
            className="relative rounded-lg px-2 py-1.5 -mx-2 transition-colors duration-150 outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)]"
            style={{
              backgroundColor: isHovered ? "var(--surface-subtle)" : "transparent",
            }}
            onMouseEnter={() => setHoveredId(item.id)}
            onMouseLeave={() => setHoveredId(null)}
            onFocus={() => setHoveredId(item.id)}
            onBlur={() => setHoveredId(null)}
            tabIndex={0}
          >
            <div className="mb-1.5 flex items-center justify-between gap-3">
              <span
                className="text-[12.5px] font-medium truncate transition-colors duration-150"
                style={{
                  color: isHovered ? "var(--text-primary)" : "var(--text-secondary)",
                }}
              >
                {item.label}
              </span>
              <span className="text-[11.5px] tabular-nums shrink-0 text-[var(--text-tertiary)]">
                <strong className="font-semibold text-[var(--text-primary)]">
                  {item.value}
                </strong>
                /{item.total}
              </span>
            </div>

            <div className="relative flex items-center gap-2">
              <div
                className="relative h-2 rounded-full overflow-hidden border border-[var(--border-subtle)] bg-[var(--surface-subtle)]"
                style={{ width: `${trackWidthPct}%` }}
              >
                <motion.div
                  className="h-full rounded-full"
                  style={{
                    backgroundColor:
                      fillPct === 100
                        ? "var(--status-success-dot)"
                        : isHovered
                          ? "var(--text-primary)"
                          : "var(--text-secondary)",
                  }}
                  initial={reduceMotion ? { width: `${fillPct}%` } : { width: "0%" }}
                  animate={{ width: `${fillPct}%` }}
                  transition={
                    reduceMotion
                      ? { duration: 0 }
                      : { duration: 0.56, delay: idx * 0.04, ease: EASE_OUT }
                  }
                />
              </div>

              <span className="text-[11px] tabular-nums text-[var(--text-tertiary)] shrink-0">
                {fillPct}%
              </span>
            </div>

            <AnimatePresence>
              {isHovered ? (
                <motion.div
                  initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 3 }}
                  animate={reduceMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
                  exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 3 }}
                  transition={{ duration: 0.14, ease: EASE_OUT }}
                  className="pointer-events-none absolute right-2 -top-6 z-20 whitespace-nowrap rounded-md px-2 py-0.5 text-[11px] font-medium tabular-nums"
                  style={{
                    background: "var(--surface-elevated)",
                    border: "1px solid var(--border-strong)",
                    color: "var(--text-primary)",
                    boxShadow: "var(--shadow-card)",
                  }}
                >
                  {item.value} đã cài · {Math.max(0, item.total - item.value)} chưa cài ({unitLabel})
                </motion.div>
              ) : null}
            </AnimatePresence>
          </div>
        );
      })}
    </div>
  );
}
