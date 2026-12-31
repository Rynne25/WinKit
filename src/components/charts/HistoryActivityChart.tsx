import { useMemo, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import type { HistoryEntry, JobStatus } from "../../types/contracts";

interface HistoryActivityChartProps {
  entries: HistoryEntry[];
  className?: string;
}

type BucketKey = "success" | "warning" | "error" | "reverted";

interface BucketDef {
  key: BucketKey;
  label: string;
  color: string;
  fg: string;
}

const BUCKETS: BucketDef[] = [
  {
    key: "success",
    label: "Thành công",
    color: "var(--status-success-dot)",
    fg: "var(--status-success-fg)",
  },
  {
    key: "warning",
    label: "Cảnh báo",
    color: "var(--status-warning-dot)",
    fg: "var(--status-warning-fg)",
  },
  {
    key: "error",
    label: "Lỗi",
    color: "var(--status-error-dot)",
    fg: "var(--status-error-fg)",
  },
  {
    key: "reverted",
    label: "Hoàn tác",
    color: "var(--status-neutral-dot)",
    fg: "var(--status-neutral-fg)",
  },
];

const EASE_OUT = [0.23, 1, 0.32, 1] as const;

function mapStatusToBucket(status: JobStatus, reverted: boolean): BucketKey | null {
  if (reverted || status === "reverted") return "reverted";
  if (status === "success") return "success";
  if (status === "warning") return "warning";
  if (status === "error") return "error";
  return null;
}

export function HistoryActivityChart({
  entries,
  className = "",
}: HistoryActivityChartProps) {
  const reduceMotion = useReducedMotion();
  const [activeKey, setActiveKey] = useState<BucketKey | null>(null);

  const summary = useMemo(() => {
    const counts: Record<BucketKey, number> = {
      success: 0,
      warning: 0,
      error: 0,
      reverted: 0,
    };

    for (const entry of entries) {
      const bucket = mapStatusToBucket(entry.status, entry.reverted);
      if (bucket) counts[bucket] += 1;
    }

    const total = counts.success + counts.warning + counts.error + counts.reverted;
    const maxCount = Math.max(
      counts.success,
      counts.warning,
      counts.error,
      counts.reverted,
      1
    );

    const recent = entries.slice(0, 12).reverse();
    return { counts, total, maxCount, recent };
  }, [entries]);

  const activeBucket = activeKey ? BUCKETS.find((b) => b.key === activeKey) : null;

  if (summary.total === 0) {
    return (
      <div className={`flex flex-col justify-between gap-4 h-full ${className}`}>
        <div className="flex h-28 items-center justify-center rounded-lg border border-dashed border-[var(--border-subtle)] text-[12.5px] text-[var(--text-tertiary)]">
          Chưa có hoạt động nào
        </div>
        <div className="grid grid-cols-2 gap-2">
          {BUCKETS.map((b) => (
            <div
              key={b.key}
              className="flex items-center justify-between rounded-lg px-2.5 py-1.5 bg-[var(--surface-subtle)] border border-[var(--border-subtle)]"
            >
              <span className="inline-flex items-center gap-1.5 text-[11.5px] text-[var(--text-tertiary)]">
                <span
                  aria-hidden="true"
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: b.color }}
                />
                {b.label}
              </span>
              <span className="text-[11.5px] font-medium tabular-nums text-[var(--text-tertiary)]">
                0
              </span>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className={`flex flex-col justify-between gap-4 ${className}`}>
      {/* Spark bars — recent chronological outcome timeline */}
      <div className="space-y-2">
        <div className="flex items-center justify-between text-[11.5px] text-[var(--text-tertiary)]">
          <span>
            {activeBucket
              ? `${activeBucket.label}: ${summary.counts[activeBucket.key]}`
              : `${summary.total} thao tác`}
          </span>
          <span className="tabular-nums">
            {summary.recent.length} gần nhất
          </span>
        </div>

        <div className="flex items-end gap-1.5 h-20 px-2.5 pt-3 pb-2 rounded-lg bg-[var(--surface-subtle)] border border-[var(--border-subtle)]">
          {summary.recent.map((item, idx) => {
            const bucketKey = mapStatusToBucket(item.status, item.reverted) ?? "reverted";
            const bucket = BUCKETS.find((b) => b.key === bucketKey)!;
            const dimmed = activeKey !== null && activeKey !== bucketKey;
            const barHeightPct =
              bucketKey === "success"
                ? 88
                : bucketKey === "warning"
                  ? 62
                  : bucketKey === "error"
                    ? 74
                    : 48;

            return (
              <motion.div
                key={item.id}
                title={`${item.itemName} · ${bucket.label}`}
                className="flex-1 min-w-[6px] max-w-[20px] rounded-full cursor-pointer transition-opacity duration-150"
                style={{
                  backgroundColor: bucket.color,
                  opacity: dimmed ? 0.22 : 0.92,
                }}
                initial={
                  reduceMotion ? { height: `${barHeightPct}%` } : { height: "12%" }
                }
                animate={{ height: `${barHeightPct}%` }}
                transition={
                  reduceMotion
                    ? { duration: 0 }
                    : { duration: 0.42, delay: idx * 0.03, ease: EASE_OUT }
                }
                onMouseEnter={() => setActiveKey(bucketKey)}
                onMouseLeave={() => setActiveKey(null)}
              />
            );
          })}
        </div>
      </div>

      {/* Interactive distribution mini-bars & Vietnamese legend */}
      <div className="grid grid-cols-2 gap-2">
        {BUCKETS.map((bucket) => {
          const count = summary.counts[bucket.key];
          const ratioPct = Math.round((count / summary.maxCount) * 100);
          const isActive = activeKey === bucket.key;

          return (
            <button
              key={bucket.key}
              type="button"
              className="flex flex-col gap-1.5 rounded-lg px-2.5 py-2 text-left transition-colors duration-150 border"
              style={{
                backgroundColor: isActive
                  ? "var(--surface-subtle-hover)"
                  : "var(--surface-subtle)",
                borderColor: isActive
                  ? "var(--border-strong)"
                  : "var(--border-subtle)",
              }}
              onMouseEnter={() => setActiveKey(bucket.key)}
              onMouseLeave={() => setActiveKey(null)}
              onFocus={() => setActiveKey(bucket.key)}
              onBlur={() => setActiveKey(null)}
            >
              <div className="flex items-center justify-between gap-2 w-full">
                <span className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-[var(--text-secondary)] truncate">
                  <span
                    aria-hidden="true"
                    className="h-1.5 w-1.5 rounded-full shrink-0"
                    style={{ backgroundColor: bucket.color }}
                  />
                  {bucket.label}
                </span>
                <span
                  className="text-[12px] font-semibold tabular-nums shrink-0"
                  style={{ color: count > 0 ? bucket.fg : "var(--text-tertiary)" }}
                >
                  {count}
                </span>
              </div>

              <div className="h-1 w-full rounded-full overflow-hidden bg-[var(--surface-subtle-hover)]">
                <motion.div
                  className="h-full rounded-full"
                  style={{ backgroundColor: bucket.color }}
                  initial={
                    reduceMotion ? { width: `${ratioPct}%` } : { width: "0%" }
                  }
                  animate={{ width: `${count > 0 ? Math.max(8, ratioPct) : 0}%` }}
                  transition={
                    reduceMotion ? { duration: 0 } : { duration: 0.48, ease: EASE_OUT }
                  }
                />
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
