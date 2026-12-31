import { useMemo } from "react";
import { useReducedMotion } from "framer-motion";
import {
  PolarAngleAxis,
  RadialBar,
  RadialBarChart,
  ResponsiveContainer,
  Tooltip,
} from "recharts";
import { CountUpNumber } from "./CountUpNumber";
import { ChartTooltip } from "./ChartTooltip";

export type RadialSummaryTone = "neutral" | "success" | "warning" | "error";

interface RadialSummaryChartProps {
  readiness: number;
  appPct: number;
  appMeta: string;
  tweakPct: number;
  tweakMeta: string;
  versionLabel?: string;
  tone?: RadialSummaryTone;
  onSelectApps?: () => void;
  onSelectTweaks?: () => void;
  className?: string;
}

const TONE_COLOR: Record<RadialSummaryTone, string> = {
  neutral: "var(--text-primary)",
  success: "var(--status-success-dot)",
  warning: "var(--status-warning-dot)",
  error: "var(--status-error-dot)",
};

export function RadialSummaryChart({
  readiness,
  appPct,
  appMeta,
  tweakPct,
  tweakMeta,
  versionLabel,
  tone = "neutral",
  onSelectApps,
  onSelectTweaks,
  className = "",
}: RadialSummaryChartProps) {
  const reduceMotion = useReducedMotion();
  const clamp = (v: number) =>
    Number.isFinite(v) ? Math.min(100, Math.max(0, Math.round(v))) : 0;

  const safeReadiness = clamp(readiness);
  const safeAppPct = clamp(appPct);
  const safeTweakPct = clamp(tweakPct);

  const readinessColor = TONE_COLOR[tone];
  const tweakColor =
    safeTweakPct > 0 ? "var(--text-primary)" : "var(--text-tertiary)";
  const appColor = "var(--text-secondary)";

  // Inner -> outer order in Recharts RadialBarChart
  const chartData = useMemo(
    () => [
      {
        id: "tweaks",
        name: "Tối ưu",
        value: safeTweakPct,
        meta: tweakMeta,
        fill: tweakColor,
      },
      {
        id: "apps",
        name: "Phần mềm",
        value: safeAppPct,
        meta: appMeta,
        fill: appColor,
      },
      {
        id: "readiness",
        name: "Độ sẵn sàng",
        value: safeReadiness,
        meta: versionLabel ?? "Tổng hợp",
        fill: readinessColor,
      },
    ],
    [
      safeReadiness,
      safeAppPct,
      safeTweakPct,
      appMeta,
      tweakMeta,
      versionLabel,
      readinessColor,
      appColor,
      tweakColor,
    ]
  );

  const legendItems = [
    {
      id: "readiness",
      label: "Sẵn sàng",
      pct: safeReadiness,
      meta: versionLabel ?? `${safeReadiness}%`,
      color: readinessColor,
      onClick: undefined,
    },
    {
      id: "apps",
      label: "Phần mềm",
      pct: safeAppPct,
      meta: appMeta,
      color: appColor,
      onClick: onSelectApps,
    },
    {
      id: "tweaks",
      label: "Tối ưu",
      pct: safeTweakPct,
      meta: tweakMeta,
      color: tweakColor,
      onClick: onSelectTweaks,
    },
  ];

  return (
    <div className={`flex flex-col justify-between gap-3 h-full ${className}`}>
      <div className="relative h-[186px] w-full min-w-0">
        <ResponsiveContainer width="100%" height="100%">
          <RadialBarChart
            cx="50%"
            cy="52%"
            innerRadius="42%"
            outerRadius="96%"
            barSize={10}
            data={chartData}
            startAngle={215}
            endAngle={-35}
          >
            <PolarAngleAxis
              type="number"
              domain={[0, 100]}
              angleAxisId={0}
              tick={false}
            />
            <RadialBar
              dataKey="value"
              cornerRadius={6}
              background={{ fill: "var(--surface-subtle-hover)" }}
              isAnimationActive={!reduceMotion}
              animationDuration={720}
              animationEasing="ease-out"
            />
            <Tooltip
              content={({ active, payload }) => (
                <ChartTooltip
                  active={active}
                  label={
                    typeof payload?.[0]?.payload?.name === "string"
                      ? payload[0].payload.name
                      : undefined
                  }
                  payload={payload?.map((entry) => ({
                    name: "Tỷ lệ",
                    value: `${Number(entry.value ?? 0)}%`,
                    color:
                      typeof entry.payload?.fill === "string"
                        ? entry.payload.fill
                        : readinessColor,
                    payload: entry.payload,
                  }))}
                  footer={(items) =>
                    typeof items[0]?.payload?.meta === "string"
                      ? `Chi tiết: ${items[0].payload.meta}`
                      : null
                  }
                />
              )}
            />
          </RadialBarChart>
        </ResponsiveContainer>

        {/* Centered animated KPI readout */}
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center pt-1.5 text-center">
          <div className="flex items-baseline justify-center">
            <CountUpNumber
              value={safeReadiness}
              className="text-[36px] font-semibold leading-none tracking-[-0.035em] text-[var(--text-primary)]"
            />
            <span className="ml-0.5 text-[14px] font-medium text-[var(--text-tertiary)]">
              %
            </span>
          </div>
          <span className="mt-1 text-[11.5px] font-medium text-[var(--text-tertiary)]">
            Sẵn sàng
          </span>
        </div>
      </div>

      {/* 3 concise mini-legend stats */}
      <div className="grid grid-cols-3 gap-2">
        {legendItems.map((item) => {
          const content = (
            <>
              <span className="inline-flex items-center gap-1.5 text-[11.5px] text-[var(--text-tertiary)] min-w-0">
                <span
                  aria-hidden="true"
                  className="h-2 w-2 rounded-full shrink-0"
                  style={{ backgroundColor: item.color }}
                />
                <span className="truncate">{item.label}</span>
              </span>
              <span className="text-[13px] font-semibold tabular-nums text-[var(--text-primary)]">
                {item.meta}
              </span>
            </>
          );

          if (item.onClick) {
            return (
              <button
                key={item.id}
                type="button"
                onClick={item.onClick}
                className="flex flex-col items-start gap-0.5 rounded-lg px-2.5 py-2 text-left bg-[var(--surface-subtle)] border border-[var(--border-subtle)] transition-colors duration-150 hover:bg-[var(--surface-subtle-hover)] hover:border-[var(--border-strong)]"
              >
                {content}
              </button>
            );
          }

          return (
            <div
              key={item.id}
              className="flex flex-col items-start gap-0.5 rounded-lg px-2.5 py-2 bg-[var(--surface-subtle)] border border-[var(--border-subtle)]"
            >
              {content}
            </div>
          );
        })}
      </div>
    </div>
  );
}
