import { useId, useMemo } from "react";
import { useReducedMotion } from "framer-motion";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ChartTooltip } from "./ChartTooltip";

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
  className?: string;
}

export function CategoryBarChart({
  data,
  unitLabel = "ứng dụng",
  emptyLabel = "Chưa có dữ liệu nhóm",
  className = "",
}: CategoryBarChartProps) {
  const reduceMotion = useReducedMotion();
  const uid = useId().replace(/:/g, "");
  const installedGradId = `cat-inst-${uid}`;
  const remainingGradId = `cat-rem-${uid}`;

  const chartData = useMemo(
    () =>
      data.map((item) => {
        const installed = Math.max(0, Math.min(item.value, item.total));
        const remaining = Math.max(0, item.total - installed);
        const pct =
          item.total > 0 ? Math.round((installed / item.total) * 100) : 0;
        return {
          ...item,
          installed,
          remaining,
          pct,
        };
      }),
    [data]
  );

  const totalInstalled = chartData.reduce((s, d) => s + d.installed, 0);
  const totalAll = chartData.reduce((s, d) => s + d.total, 0);

  if (chartData.length === 0) {
    return (
      <div
        className={`flex h-[240px] items-center justify-center rounded-xl bg-[var(--surface-subtle)] border border-[var(--border-subtle)] text-[13px] text-[var(--text-tertiary)] ${className}`}
      >
        {emptyLabel}
      </div>
    );
  }

  return (
    <div className={`flex flex-col justify-between gap-3 h-full ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-[var(--text-tertiary)]">
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="h-2.5 w-2.5 rounded-[3px]"
              style={{ backgroundColor: "var(--text-primary)" }}
            />
            <span className="text-[var(--text-secondary)]">Đã cài</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="h-2.5 w-2.5 rounded-[3px] border border-[var(--border-strong)]"
              style={{ backgroundColor: "var(--surface-subtle-hover)" }}
            />
            <span>Chưa cài</span>
          </span>
        </div>
        <span className="tabular-nums font-medium text-[var(--text-secondary)]">
          {totalInstalled}/{totalAll} {unitLabel}
        </span>
      </div>

      <div className="h-[240px] w-full min-w-0">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={chartData}
            margin={{ top: 8, right: 8, left: -18, bottom: 8 }}
            barCategoryGap="28%"
          >
            <defs>
              <linearGradient id={installedGradId} x1="0" y1="0" x2="0" y2="1">
                <stop
                  offset="0%"
                  stopColor="var(--text-primary)"
                  stopOpacity={0.96}
                />
                <stop
                  offset="100%"
                  stopColor="var(--text-secondary)"
                  stopOpacity={0.78}
                />
              </linearGradient>
              <linearGradient id={remainingGradId} x1="0" y1="0" x2="0" y2="1">
                <stop
                  offset="0%"
                  stopColor="var(--text-tertiary)"
                  stopOpacity={0.32}
                />
                <stop
                  offset="100%"
                  stopColor="var(--surface-subtle-hover)"
                  stopOpacity={0.42}
                />
              </linearGradient>
            </defs>

            <CartesianGrid
              vertical={false}
              stroke="var(--border-subtle)"
              strokeDasharray="3 3"
            />
            <XAxis
              dataKey="label"
              axisLine={false}
              tickLine={false}
              interval={0}
              tickMargin={8}
              tick={{
                fill: "var(--text-secondary)",
                fontSize: 11.5,
                fontWeight: 500,
              }}
              tickFormatter={(val: string) =>
                val.length > 18 ? `${val.slice(0, 17)}…` : val
              }
            />
            <YAxis
              allowDecimals={false}
              axisLine={false}
              tickLine={false}
              tick={{
                fill: "var(--text-tertiary)",
                fontSize: 11.5,
              }}
            />
            <Tooltip
              cursor={{ fill: "var(--surface-subtle)", radius: 8 }}
              content={({ active, label, payload }) => (
                <ChartTooltip
                  active={active}
                  label={label}
                  payload={payload?.map((entry) => ({
                    name:
                      entry.dataKey === "installed" ? "Đã cài" : "Chưa cài",
                    value: `${Number(entry.value ?? 0)} ${unitLabel}`,
                    color:
                      entry.dataKey === "installed"
                        ? "var(--text-primary)"
                        : "var(--text-tertiary)",
                    payload: entry.payload,
                  }))}
                  footer={(items) => {
                    const row = items[0]?.payload;
                    if (!row) return null;
                    const pct = Number(row.pct ?? 0);
                    const total = Number(row.total ?? 0);
                    return `Hoàn tất ${pct}% (tổng ${total} ${unitLabel})`;
                  }}
                />
              )}
            />
            <Bar
              dataKey="installed"
              name="Đã cài"
              stackId="apps"
              fill={`url(#${installedGradId})`}
              radius={[0, 0, 4, 4]}
              maxBarSize={44}
              isAnimationActive={!reduceMotion}
              animationDuration={620}
              animationEasing="ease-out"
            />
            <Bar
              dataKey="remaining"
              name="Chưa cài"
              stackId="apps"
              fill={`url(#${remainingGradId})`}
              stroke="var(--border-subtle)"
              strokeWidth={1}
              radius={[6, 6, 0, 0]}
              maxBarSize={44}
              isAnimationActive={!reduceMotion}
              animationDuration={620}
              animationEasing="ease-out"
            />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
