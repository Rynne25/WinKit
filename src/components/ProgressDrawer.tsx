import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  ChevronDown,
  ChevronUp,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Loader2,
  Trash2,
  X,
  RotateCcw,
} from "lucide-react";
import type { TrackedJobItem } from "../hooks/useJobStream";
import type { JobKind, JobStatus } from "../types/contracts";

interface ProgressDrawerProps {
  items: TrackedJobItem[];
  open: boolean;
  collapsed: boolean;
  onToggleCollapsed: () => void;
  onClearCompleted: () => void;
  onClose: () => void;
}

const KIND_LABELS: Record<JobKind, string> = {
  app: "App",
  tweak: "Tối ưu",
  runtime: "RT",
  tool: "Công cụ",
  restore: "Khôi phục",
  winget: "Winget",
};

const STATUS_LABELS: Record<JobStatus, string> = {
  pending: "Chờ",
  running: "Chạy",
  success: "Xong",
  warning: "Cảnh báo",
  error: "Lỗi",
  reverted: "Hoàn tác",
};

const STATUS_RANK: Record<JobStatus, number> = {
  running: 0,
  pending: 1,
  error: 2,
  warning: 3,
  success: 4,
  reverted: 5,
};

function statusIcon(status: JobStatus) {
  switch (status) {
    case "success":
      return (
        <CheckCircle2
          className="h-3.5 w-3.5 shrink-0"
          style={{ color: "var(--status-success-dot)" }}
          strokeWidth={2}
        />
      );
    case "warning":
      return (
        <AlertTriangle
          className="h-3.5 w-3.5 shrink-0"
          style={{ color: "var(--status-warning-dot)" }}
          strokeWidth={2}
        />
      );
    case "error":
      return (
        <XCircle
          className="h-3.5 w-3.5 shrink-0"
          style={{ color: "var(--status-error-dot)" }}
          strokeWidth={2}
        />
      );
    case "reverted":
      return (
        <RotateCcw
          className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]"
          strokeWidth={2}
        />
      );
    case "running":
      return (
        <Loader2
          className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--text-primary)]"
          strokeWidth={2}
        />
      );
    default:
      return (
        <span
          className="h-1.5 w-1.5 rounded-full shrink-0 mx-1 bg-[var(--text-tertiary)]"
          aria-hidden="true"
        />
      );
  }
}

export function ProgressDrawer({
  items,
  open,
  collapsed,
  onToggleCollapsed,
  onClearCompleted,
  onClose,
}: ProgressDrawerProps) {
  const reduceMotion = useReducedMotion();

  const running = items.filter((i) => i.status === "running").length;
  const pending = items.filter((i) => i.status === "pending").length;
  const done = items.filter((i) => i.status === "success" || i.status === "reverted").length;
  const failed = items.filter((i) => i.status === "error").length;
  const hasCompleted = items.some((i) => i.status !== "running" && i.status !== "pending");

  const sortedItems = items
    .slice()
    .sort((a, b) => STATUS_RANK[a.status] - STATUS_RANK[b.status] || b.updatedAt - a.updatedAt);

  return (
    <AnimatePresence>
      {open ? (
        <motion.section
          key="progress-drawer"
          aria-label="Bảng tiến trình tác vụ"
          initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: "100%" }}
          animate={reduceMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
          exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: "100%" }}
          transition={
            reduceMotion
              ? { duration: 0.14 }
              : { type: "spring", bounce: 0, duration: 0.3 }
          }
          className="fixed bottom-3 right-4 left-[calc(var(--sidebar-width)+16px)] z-30 glass-sheet rounded-xl overflow-hidden"
        >
          <div className="flex items-center justify-between gap-3 px-3.5 h-10 border-b border-[var(--border-subtle)]">
            <button
              type="button"
              onClick={onToggleCollapsed}
              className="flex items-center gap-2 min-w-0 flex-1 text-left bg-transparent border-0 p-0 h-full"
              aria-expanded={!collapsed}
            >
              {collapsed ? (
                <ChevronUp className="h-3.5 w-3.5 text-[var(--text-secondary)] shrink-0" strokeWidth={1.75} />
              ) : (
                <ChevronDown className="h-3.5 w-3.5 text-[var(--text-secondary)] shrink-0" strokeWidth={1.75} />
              )}
              <span className="text-[12.5px] font-semibold text-[var(--text-primary)] shrink-0">
                Tiến trình
              </span>
              <span className="flex items-center gap-1.5 text-[11px] tabular-nums truncate">
                {running > 0 ? (
                  <span className="px-1.5 py-[1px] rounded-full bg-[var(--accent-soft)] text-[var(--text-primary)] border border-[var(--border-subtle)]">
                    Chạy {running}
                  </span>
                ) : null}
                {pending > 0 ? (
                  <span className="px-1.5 py-[1px] rounded-full bg-[var(--surface-subtle)] text-[var(--text-secondary)]">
                    Chờ {pending}
                  </span>
                ) : null}
                {done > 0 ? (
                  <span
                    className="px-1.5 py-[1px] rounded-full"
                    style={{
                      backgroundColor: "var(--status-success-bg)",
                      color: "var(--status-success-fg)",
                    }}
                  >
                    Xong {done}
                  </span>
                ) : null}
                {failed > 0 ? (
                  <span
                    className="px-1.5 py-[1px] rounded-full"
                    style={{
                      backgroundColor: "var(--status-error-bg)",
                      color: "var(--status-error-fg)",
                    }}
                  >
                    Lỗi {failed}
                  </span>
                ) : null}
                {items.length === 0 ? (
                  <span className="text-[var(--text-tertiary)]">Trống</span>
                ) : null}
              </span>
            </button>

            <div className="flex items-center gap-1 shrink-0">
              {hasCompleted ? (
                <button
                  type="button"
                  onClick={onClearCompleted}
                  className="btn-ghost !h-6.5 !px-2 !text-[11.5px]"
                  title="Xóa các mục đã hoàn tất"
                >
                  <Trash2 className="h-3 w-3" strokeWidth={1.75} />
                  <span>Dọn</span>
                </button>
              ) : null}
              <button
                type="button"
                onClick={onClose}
                className="btn-ghost !h-6.5 !w-6.5 !p-0"
                aria-label="Ẩn bảng tiến trình"
                title="Ẩn bảng tiến trình"
              >
                <X className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
            </div>
          </div>

          <AnimatePresence initial={false}>
            {!collapsed ? (
              <motion.div
                key="drawer-body"
                initial={reduceMotion ? { opacity: 0 } : { opacity: 0, height: 0 }}
                animate={reduceMotion ? { opacity: 1 } : { opacity: 1, height: "auto" }}
                exit={reduceMotion ? { opacity: 0 } : { opacity: 0, height: 0 }}
                transition={{ duration: 0.18, ease: [0.23, 1, 0.32, 1] }}
                className="overflow-hidden"
              >
                {sortedItems.length === 0 ? (
                  <div className="px-4 py-4 text-[12.5px] text-[var(--text-tertiary)] text-center">
                    Chưa có tác vụ trong phiên này.
                  </div>
                ) : (
                  <ul className="max-h-52 overflow-y-auto divide-y divide-[var(--border-subtle)] m-0 p-0 list-none">
                    {sortedItems.map((item) => {
                      const pct = Math.max(0, Math.min(100, Math.round(item.percent)));
                      const barColor =
                        item.status === "error"
                          ? "rgba(239, 68, 68, 0.78)"
                          : item.status === "warning"
                            ? "rgba(245, 158, 11, 0.8)"
                            : item.status === "success"
                              ? "rgba(34, 197, 94, 0.75)"
                              : "var(--text-primary)";

                      return (
                        <li
                          key={`${item.jobId}-${item.itemId}`}
                          className="px-3.5 py-2 flex items-center gap-2.5"
                        >
                          {statusIcon(item.status)}
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="text-[12.5px] font-medium truncate text-[var(--text-primary)]">
                                  {item.itemName}
                                </span>
                                <span className="text-[10.5px] px-1.5 rounded bg-[var(--surface-subtle)] text-[var(--text-tertiary)] shrink-0">
                                  {KIND_LABELS[item.kind]}
                                </span>
                              </div>
                              <span className="text-[11px] text-[var(--text-secondary)] tabular-nums shrink-0">
                                {STATUS_LABELS[item.status]} · {pct}%
                              </span>
                            </div>
                            <div className="h-1 w-full rounded-full bg-[var(--surface-subtle)] overflow-hidden">
                              <div
                                className="h-full rounded-full transition-[width] duration-200 ease-out"
                                style={{
                                  width: `${pct}%`,
                                  backgroundColor: barColor,
                                }}
                              />
                            </div>
                            {(item.error || item.message) ? (
                              <div className="text-[11px] text-[var(--text-tertiary)] truncate">
                                {item.error || item.message}
                              </div>
                            ) : null}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </motion.div>
            ) : null}
          </AnimatePresence>
        </motion.section>
      ) : null}
    </AnimatePresence>
  );
}
