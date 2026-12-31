import { useId, useMemo } from "react";
import { useReducedMotion } from "framer-motion";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { HistoryEntry, JobStatus } from "../../types/contracts";
import { ChartTooltip } from "./ChartTooltip";

export interface SetupProgressDatum {
  label: string;
  done: number;
  remaining: number;
}

interface HistoryActivityChartProps {
  entries: HistoryEntry[];
  setupProgress?: SetupProgressDatum[];
  className?: string;
}

type BucketKey = "success" | "warning" | "error" | "reverted";

const BUCKETS: Array<{ key: BucketKey; label: string; color: string; fg: string }> = [
  { key: "success", label: "Thành công", color: "var(--status-success-dot)", fg: "var(--status-success-fg)" },
  { key: "warning", label: "Cảnh báo", color: "var(--status-warning-dot)", fg: "var(--status-warning-fg)" },
  { key: "error", label: "Lỗi", color: "var(--status-error-dot)", fg: "var(--status-error-fg)" },
  { key: "reverted", label: "Hoàn tác", color: "var(--status-neutral-dot)", fg: "var(--status-neutral-fg)" },
];

function mapStatusToBucket(status: JobStatus, reverted: boolean): BucketKey | null {
  if (reverted || status === "reverted") return "reverted";
  if (status === "success" || status === "warning" || status === "error") return status;
  return null;
}

function formatShortDay(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso.slice(0, 5);
  return `${String(dt.getDate()).padStart(2, "0")}/${String(dt.getMonth() + 1).padStart(2, "0")}`;
}

export function HistoryActivityChart({
  entries,
  setupProgress = [],
  className = "",
}: HistoryActivityChartProps) {
  const reduceMotion = useReducedMotion();
  const uid = useId().replace(/:/g, "");
  const doneGradId = `setup-done-${uid}`;
  const remainGradId = `setup-rem-${uid}`;

  const summary = useMemo(() => {
    const counts: Record<BucketKey, number> = { success: 0, warning: 0, error: 0, reverted: 0 };
    const byDay = new Map<string, { label: string; success: number; warning: number; error: number; reverted: number }>();

    for (const entry of [...entries].reverse()) {
      const bucket = mapStatusToBucket(entry.status, entry.reverted);
      if (!bucket) continue;
      counts[bucket] += 1;
      const dayKey = entry.timestamp.slice(0, 10) || formatShortDay(entry.timestamp);
      const row = byDay.get(dayKey) ?? {
        label: formatShortDay(entry.timestamp),
        success: 0,
        warning: 0,
        error: 0,
        reverted: 0,
      };
      row[bucket] += 1;
      byDay.set(dayKey, row);
    }

    const total = counts.success + counts.warning + counts.error + counts.reverted;
    return { counts, total, timeline: Array.from(byDay.values()).slice(-10) };
  }, [entries]);

  const fallbackSeries = useMemo(
    () =>
      setupProgress.length > 0
        ? setupProgress
        : [
            { label: "Hệ thống", done: 1, remaining: 0 },
            { label: "Phần mềm", done: 0, remaining: 1 },
            { label: "Tối ưu", done: 0, remaining: 1 },
          ],
    [setupProgress]
  );

  if (summary.total === 0) {
    const totalDone = fallbackSeries.reduce((s, d) => s + d.done, 0);
    const totalRemain = fallbackSeries.reduce((s, d) => s + d.remaining, 0);

    return (
      <div className={`flex flex-col justify-between gap-3 h-full ${className}`}>
        <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-[var(--text-tertiary)]">
          <div className="flex items-center gap-3.5">
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: "var(--status-success-dot)" }} />
              <span className="text-[var(--text-secondary)]">Đã hoàn tất</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: "var(--text-tertiary)" }} />
              <span>Cần làm tiếp</span>
            </span>
          </div>
          <span className="tabular-nums font-medium text-[var(--text-secondary)]">
            {totalDone}/{totalDone + totalRemain} hạng mục
          </span>
        </div>

        <div className="h-[192px] w-full min-w-0">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={fallbackSeries} margin={{ top: 8, right: 12, left: -18, bottom: 4 }}>
              <defs>
                <linearGradient id={doneGradId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--status-success-dot)" stopOpacity={0.38} />
                  <stop offset="100%" stopColor="var(--status-success-dot)" stopOpacity={0.04} />
                </linearGradient>
                <linearGradient id={remainGradId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--text-secondary)" stopOpacity={0.28} />
                  <stop offset="100%" stopColor="var(--text-secondary)" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid vertical={false} stroke="var(--border-subtle)" strokeDasharray="3 3" />
              <XAxis dataKey="label" axisLine={false} tickLine={false} tickMargin={8} tick={{ fill: "var(--text-secondary)", fontSize: 11.5 }} />
              <YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={{ fill: "var(--text-tertiary)", fontSize: 11.5 }} />
              <Tooltip
                content={({ active, label, payload }) => (
                  <ChartTooltip
                    active={active}
                    label={label}
                    payload={payload?.map((entry) => ({
                      name: entry.dataKey === "done" ? "Đã hoàn tất" : "Cần làm tiếp",
                      value: Number(entry.value ?? 0),
                      color: entry.dataKey === "done" ? "var(--status-success-dot)" : "var(--text-secondary)",
                      payload: entry.payload,
                    }))}
                  />
                )}
              />
              <Area type="monotone" dataKey="remaining" name="Cần làm tiếp" stroke="var(--text-secondary)" strokeWidth={1.75} fill={`url(#${remainGradId})`} isAnimationActive={!reduceMotion} animationDuration={620} />
              <Area type="monotone" dataKey="done" name="Đã hoàn tất" stroke="var(--status-success-dot)" strokeWidth={2} fill={`url(#${doneGradId})`} isAnimationActive={!reduceMotion} animationDuration={620} />
            </AreaChart>
          </ResponsiveContainer>
        </div>

        <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--border-subtle)] text-[12px] text-[var(--text-tertiary)]">
          <span>Chưa có nhật ký chạy — hiển thị tiến độ thiết lập</span>
          <span className="tabular-nums font-semibold text-[var(--text-primary)]">0 thao tác</span>
        </div>
      </div>
    );
  }

  return (
    <div className={`flex flex-col justify-between gap-3 h-full ${className}`}>
      <div className="flex items-center justify-between text-[12px] text-[var(--text-tertiary)]">
        <span>Phân bố kết quả theo ngày</span>
        <span className="tabular-nums font-semibold text-[var(--text-primary)]">{summary.total} thao tác</span>
      </div>

      <div className="h-[186px] w-full min-w-0">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={summary.timeline} margin={{ top: 8, right: 8, left: -18, bottom: 4 }} barCategoryGap="30%">
            <CartesianGrid vertical={false} stroke="var(--border-subtle)" strokeDasharray="3 3" />
            <XAxis dataKey="label" axisLine={false} tickLine={false} tickMargin={8} tick={{ fill: "var(--text-secondary)", fontSize: 11.5 }} />
            <YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={{ fill: "var(--text-tertiary)", fontSize: 11.5 }} />
            <Tooltip
              cursor={{ fill: "var(--surface-subtle)", radius: 6 }}
              content={({ active, label, payload }) => (
                <ChartTooltip
                  active={active}
                  label={`Ngày ${label ?? ""}`}
                  payload={payload?.map((entry) => {
                    const def = BUCKETS.find((b) => b.key === entry.dataKey);
                    return {
                      name: def?.label ?? String(entry.name ?? ""),
                      value: Number(entry.value ?? 0),
                      color: def?.color ?? "var(--text-secondary)",
                      payload: entry.payload,
                    };
                  })}
                />
              )}
            />
            {BUCKETS.map((bucket) => (
              <Bar key={bucket.key} dataKey={bucket.key} name={bucket.label} stackId="outcome" fill={bucket.color} maxBarSize={32} radius={[2, 2, 2, 2]} isAnimationActive={!reduceMotion} animationDuration={560} />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>

      <div className="flex flex-wrap gap-2 pt-2 border-t border-[var(--border-subtle)]">
        {BUCKETS.map((bucket) => {
          const count = summary.counts[bucket.key];
          return (
            <div key={bucket.key} className="flex flex-1 basis-[calc(50%-0.25rem)] items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 bg-[var(--surface-subtle)] border border-[var(--border-subtle)] min-w-[116px]">
              <span className="inline-flex items-center gap-1.5 text-[11.5px] text-[var(--text-secondary)] whitespace-nowrap">
                <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full shrink-0" style={{ backgroundColor: bucket.color }} />
                <span>{bucket.label}</span>
              </span>
              <span className="text-[12px] font-semibold tabular-nums shrink-0" style={{ color: count > 0 ? bucket.fg : "var(--text-tertiary)" }}>
                {count}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
