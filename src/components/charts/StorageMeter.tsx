import { useId, useMemo } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { CountUpNumber } from "./CountUpNumber";
import { ChartTooltip } from "./ChartTooltip";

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
  segments = 20,
  className = "",
}: StorageMeterProps) {
  const reduceMotion = useReducedMotion();
  const uid = useId().replace(/:/g, "");
  const usedGradId = `disk-used-${uid}`;
  const freeGradId = `disk-free-${uid}`;

  const safeTotal = totalGb > 0 ? totalGb : 0;
  const safeUsed = Math.min(safeTotal, Math.max(0, usedGb));
  const safeFree = Math.max(0, freeGb > 0 ? freeGb : safeTotal - safeUsed);
  const usedPct = safeTotal > 0 ? Math.round((safeUsed / safeTotal) * 100) : 0;
  const filledSegments =
    safeTotal > 0 ? Math.round((usedPct / 100) * segments) : 0;

  const isCritical = usedPct >= 90;
  const isWarning = usedPct >= 75 && usedPct < 90;
  const usedColor = isCritical
    ? "var(--status-error-dot)"
    : isWarning
      ? "var(--status-warning-dot)"
      : "var(--text-primary)";

  const pieData = useMemo(
    () =>
      safeTotal > 0
        ? [
            { name: "Đã dùng", value: Number(safeUsed.toFixed(1)), kind: "used" },
            { name: "Còn trống", value: Number(safeFree.toFixed(1)), kind: "free" },
          ]
        : [{ name: "Chưa rõ", value: 1, kind: "free" }],
    [safeTotal, safeUsed, safeFree]
  );

  if (loading && safeTotal <= 0) {
    return (
      <div className={`flex flex-col justify-between gap-3 h-full ${className}`}>
        <div className="flex h-[176px] items-center justify-center">
          <div className="h-32 w-32 rounded-full border-[12px] border-[var(--surface-subtle)] animate-pulse" />
        </div>
        <div className="space-y-2">
          <div className="h-3 w-full rounded bg-[var(--surface-subtle)] animate-pulse" />
          <div className="flex items-center gap-1">
            {Array.from({ length: segments }).map((_, idx) => (
              <div
                key={idx}
                className="h-2.5 flex-1 rounded-[2px] bg-[var(--surface-subtle)] animate-pulse"
              />
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={`flex flex-col justify-between gap-3 h-full ${className}`}>
      <div className="relative h-[176px] w-full min-w-0">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <defs>
              <linearGradient id={usedGradId} x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor={usedColor} stopOpacity={0.96} />
                <stop offset="100%" stopColor={usedColor} stopOpacity={0.62} />
              </linearGradient>
              <linearGradient id={freeGradId} x1="0" y1="0" x2="1" y2="1">
                <stop
                  offset="0%"
                  stopColor="var(--surface-subtle-hover)"
                  stopOpacity={0.9}
                />
                <stop
                  offset="100%"
                  stopColor="var(--surface-subtle)"
                  stopOpacity={0.6}
                />
              </linearGradient>
            </defs>

            <Pie
              data={pieData}
              dataKey="value"
              nameKey="name"
              cx="50%"
              cy="50%"
              innerRadius="64%"
              outerRadius="88%"
              paddingAngle={safeTotal > 0 ? 4 : 0}
              cornerRadius={6}
              startAngle={90}
              endAngle={-270}
              stroke="none"
              isAnimationActive={!reduceMotion}
              animationDuration={680}
              animationEasing="ease-out"
            >
              {pieData.map((entry) => (
                <Cell
                  key={entry.kind}
                  fill={
                    entry.kind === "used"
                      ? `url(#${usedGradId})`
                      : `url(#${freeGradId})`
                  }
                />
              ))}
            </Pie>

            {safeTotal > 0 ? (
              <Tooltip
                content={({ active, payload }) => (
                  <ChartTooltip
                    active={active}
                    label={label}
                    payload={payload?.map((entry) => ({
                      name: String(entry.name ?? ""),
                      value: `${Number(entry.value ?? 0).toFixed(1)} GB`,
                      color:
                        entry.payload?.kind === "used"
                          ? usedColor
                          : "var(--text-tertiary)",
                      payload: entry.payload,
                    }))}
                    footer={() => `Đã sử dụng ${usedPct}% / ${safeTotal.toFixed(0)} GB`}
                  />
                )}
              />
            ) : null}
          </PieChart>
        </ResponsiveContainer>

        {/* Centered free GB readout */}
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          {safeTotal > 0 ? (
            <>
              <CountUpNumber
                value={safeFree}
                className="text-[30px] font-semibold leading-none tracking-[-0.03em] text-[var(--text-primary)]"
              />
              <span className="mt-1 text-[11.5px] font-medium text-[var(--text-tertiary)]">
                GB còn trống
              </span>
            </>
          ) : (
            <span className="text-[20px] font-semibold text-[var(--text-tertiary)]">
              —
            </span>
          )}
        </div>
      </div>

      {/* Stats + Sleek Segmented Bar */}
      <div className="space-y-2.5 pt-2 border-t border-[var(--border-subtle)]">
        <div className="flex items-center justify-between text-[12px] tabular-nums">
          <span className="inline-flex items-center gap-1.5 text-[var(--text-secondary)]">
            <span
              aria-hidden="true"
              className="h-2 w-2 rounded-full"
              style={{ backgroundColor: usedColor }}
            />
            Đã dùng{" "}
            <strong className="font-semibold text-[var(--text-primary)]">
              {safeTotal > 0 ? `${safeUsed.toFixed(0)} GB` : "—"}
            </strong>
          </span>
          <span
            className="px-2 py-0.5 rounded-full text-[11px] font-semibold border"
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
                className="h-2.5 flex-1 rounded-[2.5px]"
                style={{
                  backgroundColor: isFilled
                    ? usedColor
                    : "var(--surface-subtle-hover)",
                }}
                initial={
                  reduceMotion ? { opacity: isFilled ? 1 : 0.65 } : { opacity: 0.2 }
                }
                animate={{ opacity: isFilled ? 1 : 0.65 }}
                transition={
                  reduceMotion
                    ? { duration: 0 }
                    : { duration: 0.28, delay: idx * 0.015, ease: EASE_OUT }
                }
              />
            );
          })}
        </div>

        <div className="flex items-center justify-between text-[11.5px] tabular-nums text-[var(--text-tertiary)]">
          <span>Trống {safeTotal > 0 ? `${safeFree.toFixed(0)} GB` : "—"}</span>
          <span>Tổng {safeTotal > 0 ? `${safeTotal.toFixed(0)} GB` : "—"}</span>
        </div>
      </div>
    </div>
  );
}
