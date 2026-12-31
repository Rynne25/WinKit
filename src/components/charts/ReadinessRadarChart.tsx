import { useId } from "react";
import { useReducedMotion } from "framer-motion";
import {
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
} from "recharts";
import { ChartTooltip } from "./ChartTooltip";

export interface ReadinessRadarDatum {
  axis: string;
  score: number;
  detail: string;
}

interface ReadinessRadarChartProps {
  data: ReadinessRadarDatum[];
  averageScore?: number;
  className?: string;
}

export function ReadinessRadarChart({
  data,
  averageScore,
  className = "",
}: ReadinessRadarChartProps) {
  const reduceMotion = useReducedMotion();
  const gradientId = useId().replace(/:/g, "");

  const avg =
    averageScore ??
    (data.length > 0
      ? Math.round(data.reduce((sum, item) => sum + item.score, 0) / data.length)
      : 0);

  const isHealthy = avg >= 80;
  const strokeColor = isHealthy
    ? "var(--status-success-dot)"
    : "var(--text-primary)";

  return (
    <div className={`flex flex-col justify-between gap-2 h-full ${className}`}>
      <div className="h-[224px] w-full min-w-0">
        <ResponsiveContainer width="100%" height="100%">
          <RadarChart
            data={data}
            cx="50%"
            cy="52%"
            outerRadius="58%"
            margin={{ top: 10, right: 32, bottom: 10, left: 32 }}
          >
            <defs>
              <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                <stop
                  offset="0%"
                  stopColor={
                    isHealthy
                      ? "var(--status-success-dot)"
                      : "var(--text-primary)"
                  }
                  stopOpacity={isHealthy ? 0.34 : 0.28}
                />
                <stop
                  offset="100%"
                  stopColor="var(--text-secondary)"
                  stopOpacity={0.05}
                />
              </linearGradient>
            </defs>

            <PolarGrid
              stroke="var(--border-subtle)"
              strokeDasharray="3 3"
              gridType="polygon"
            />
            <PolarAngleAxis
              dataKey="axis"
              tick={{
                fill: "var(--text-secondary)",
                fontSize: 11.5,
                fontWeight: 500,
              }}
              tickLine={false}
            />
            <PolarRadiusAxis
              domain={[0, 100]}
              tickCount={5}
              axisLine={false}
              tick={false}
            />
            <Radar
              name="Điểm"
              dataKey="score"
              stroke={strokeColor}
              strokeWidth={1.9}
              fill={`url(#${gradientId})`}
              fillOpacity={1}
              isAnimationActive={!reduceMotion}
              animationDuration={640}
              animationEasing="ease-out"
              dot={{
                r: 3,
                fill: strokeColor,
                stroke: "var(--surface-elevated)",
                strokeWidth: 1.5,
              }}
              activeDot={{
                r: 4.5,
                fill: strokeColor,
                stroke: "var(--surface-elevated)",
                strokeWidth: 2,
              }}
            />
            <Tooltip
              content={({ active, payload }) => (
                <ChartTooltip
                  active={active}
                  label={
                    typeof payload?.[0]?.payload?.axis === "string"
                      ? payload[0].payload.axis
                      : undefined
                  }
                  payload={payload?.map((entry) => ({
                    name: "Chỉ số",
                    value: `${Number(entry.value ?? 0)}%`,
                    color: strokeColor,
                    payload: entry.payload,
                  }))}
                  footer={(items) =>
                    typeof items[0]?.payload?.detail === "string"
                      ? items[0].payload.detail
                      : null
                  }
                />
              )}
            />
          </RadarChart>
        </ResponsiveContainer>
      </div>

      <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--border-subtle)] text-[12px]">
        <span className="inline-flex items-center gap-1.5 text-[var(--text-tertiary)]">
          <span
            aria-hidden="true"
            className="h-2 w-2 rounded-full"
            style={{ backgroundColor: strokeColor }}
          />
          {isHealthy ? "Hệ thống đạt chuẩn" : "Cần kiểm tra thêm"}
        </span>
        <span className="font-semibold tabular-nums text-[var(--text-primary)]">
          TB {avg}%
        </span>
      </div>
    </div>
  );
}
