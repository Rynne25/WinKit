import { useEffect } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  Activity,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Loader2,
  Minus,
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
  onOpenBubble: () => void;
  onClearCompleted: () => void;
  onClose: () => void;
  /** True when a higher-z-index modal is open so Escape is not swallowed here. */
  modalOpen?: boolean;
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

const RING_RADIUS = 19;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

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
  onOpenBubble,
  onClearCompleted,
  onClose,
  modalOpen = false,
}: ProgressDrawerProps) {
  const reduceMotion = useReducedMotion();

  const running = items.filter((i) => i.status === "running").length;
  const pending = items.filter((i) => i.status === "pending").length;
  const activeCount = running + pending;
  const done = items.filter((i) => i.status === "success" || i.status === "reverted").length;
  const warnings = items.filter((i) => i.status === "warning").length;
  const failed = items.filter((i) => i.status === "error").length;
  const hasCompleted = items.some((i) => i.status !== "running" && i.status !== "pending");
  const isEmpty = items.length === 0;
  const popupOpen = open && !collapsed;

  // Aggregate progress across tracked tasks for the circular bubble ring.
  const aggregatePercent = isEmpty
    ? 0
    : Math.max(
        0,
        Math.min(
          100,
          Math.round(
            items.reduce((sum, item) => sum + Math.max(0, Math.min(100, item.percent)), 0) /
              items.length
          )
        )
      );
  const ringOffset = RING_CIRCUMFERENCE * (1 - aggregatePercent / 100);

  const badgeCount = activeCount > 0 ? activeCount : failed > 0 ? failed : items.length;
  const badgeStyle =
    activeCount > 0
      ? {
          backgroundColor: "var(--accent-bg)",
          color: "var(--accent-fg)",
        }
      : failed > 0
        ? {
            backgroundColor: "var(--status-error-dot)",
            color: "#ffffff",
          }
        : warnings > 0
          ? {
              backgroundColor: "var(--status-warning-dot)",
              color: "#111216",
            }
          : {
              backgroundColor: "var(--status-success-dot)",
              color: "#ffffff",
            };

  const ringStroke =
    activeCount > 0
      ? "var(--text-primary)"
      : failed > 0
        ? "var(--status-error-dot)"
        : warnings > 0
          ? "var(--status-warning-dot)"
          : "var(--status-success-dot)";

  const sortedItems = items
    .slice()
    .sort((a, b) => STATUS_RANK[a.status] - STATUS_RANK[b.status] || b.updatedAt - a.updatedAt);

  useEffect(() => {
    if (!popupOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || modalOpen) return;
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      onToggleCollapsed();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [popupOpen, modalOpen, onToggleCollapsed]);

  const handleBubbleClick = () => {
    if (!open) {
      onOpenBubble();
      return;
    }
    onToggleCollapsed();
  };

  const handleClosePopup = () => {
    if (isEmpty) {
      onClose();
    } else {
      onToggleCollapsed();
    }
  };

  const tooltipText =
    activeCount > 0
      ? `Tiến trình · ${activeCount} đang chạy (${aggregatePercent}%)`
      : failed > 0
        ? `Tiến trình · ${failed} lỗi`
        : warnings > 0
          ? `Tiến trình · ${warnings} cảnh báo`
          : !isEmpty
            ? `Tiến trình · ${done} hoàn tất`
            : "Tiến trình";

  return (
    <>
      <AnimatePresence>
        {popupOpen ? (
          <motion.section
            key="progress-popup"
            id="progress-popup-panel"
            role="region"
            aria-label="Hộp tiến trình tác vụ"
            initial={
              reduceMotion
                ? { opacity: 0 }
                : { opacity: 0, scale: 0.92, y: 12 }
            }
            animate={
              reduceMotion
                ? { opacity: 1 }
                : { opacity: 1, scale: 1, y: 0 }
            }
            exit={
              reduceMotion
                ? { opacity: 0 }
                : { opacity: 0, scale: 0.92, y: 12 }
            }
            transition={
              reduceMotion
                ? { duration: 0.14 }
                : { type: "spring", stiffness: 460, damping: 32, mass: 0.82 }
            }
            style={{
              transformOrigin: "bottom right",
              boxShadow: "var(--shadow-elevated), inset 0 1px 0 var(--border-specular)",
            }}
            className="fixed bottom-[68px] right-4 z-40 w-[340px] sm:w-[372px] max-w-[calc(100vw-32px)] max-h-[420px] flex flex-col glass-sheet rounded-2xl overflow-hidden"
          >
            {/* Header bar */}
            <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 border-b border-[var(--border-subtle)] shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <span className="h-6 w-6 rounded-full flex items-center justify-center shrink-0 bg-[var(--accent-soft)] border border-[var(--border-subtle)] text-[var(--text-primary)]">
                  {activeCount > 0 ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={2} />
                  ) : (
                    <Activity className="h-3.5 w-3.5" strokeWidth={1.9} />
                  )}
                </span>
                <span className="text-[13px] font-semibold text-[var(--text-primary)] shrink-0">
                  Tiến trình
                </span>
                {!isEmpty ? (
                  <div className="flex items-center gap-1 text-[10.5px] font-medium tabular-nums min-w-0 overflow-hidden">
                    {running > 0 ? (
                      <span className="px-1.5 py-[1px] rounded-full bg-[var(--accent-soft)] text-[var(--text-primary)] border border-[var(--border-subtle)] shrink-0">
                        Chạy {running}
                      </span>
                    ) : null}
                    {pending > 0 ? (
                      <span className="px-1.5 py-[1px] rounded-full bg-[var(--surface-subtle)] text-[var(--text-secondary)] shrink-0">
                        Chờ {pending}
                      </span>
                    ) : null}
                    {done > 0 ? (
                      <span
                        className="px-1.5 py-[1px] rounded-full shrink-0"
                        style={{
                          backgroundColor: "var(--status-success-bg)",
                          color: "var(--status-success-fg)",
                        }}
                      >
                        Xong {done}
                      </span>
                    ) : null}
                    {warnings > 0 && running === 0 && failed === 0 ? (
                      <span
                        className="px-1.5 py-[1px] rounded-full shrink-0"
                        style={{
                          backgroundColor: "var(--status-warning-bg)",
                          color: "var(--status-warning-fg)",
                        }}
                      >
                        CB {warnings}
                      </span>
                    ) : null}
                    {failed > 0 ? (
                      <span
                        className="px-1.5 py-[1px] rounded-full shrink-0"
                        style={{
                          backgroundColor: "var(--status-error-bg)",
                          color: "var(--status-error-fg)",
                        }}
                      >
                        Lỗi {failed}
                      </span>
                    ) : null}
                  </div>
                ) : null}
              </div>

              <div className="flex items-center gap-0.5 shrink-0">
                {hasCompleted ? (
                  <button
                    type="button"
                    onClick={onClearCompleted}
                    className="btn-ghost !h-6.5 !px-1.5 !text-[11.5px]"
                    title="Xóa các mục đã hoàn tất"
                  >
                    <Trash2 className="h-3 w-3" strokeWidth={1.8} />
                    <span>Dọn</span>
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={onToggleCollapsed}
                  className="btn-ghost !h-6.5 !w-6.5 !p-0"
                  aria-label="Thu gọn tiến trình"
                  title="Thu gọn"
                >
                  <Minus className="h-3.5 w-3.5" strokeWidth={1.9} />
                </button>
                <button
                  type="button"
                  onClick={handleClosePopup}
                  className="btn-ghost !h-6.5 !w-6.5 !p-0"
                  aria-label={isEmpty ? "Đóng hộp tiến trình" : "Thu gọn về biểu tượng"}
                  title={isEmpty ? "Đóng" : "Thu gọn về biểu tượng"}
                >
                  <X className="h-3.5 w-3.5" strokeWidth={1.9} />
                </button>
              </div>
            </div>

            {/* Body */}
            {isEmpty ? (
              <div className="flex flex-col items-center justify-center gap-2 py-10 px-5 text-center">
                <span className="h-10 w-10 rounded-full flex items-center justify-center bg-[var(--surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-tertiary)]">
                  <Activity className="h-5 w-5" strokeWidth={1.7} />
                </span>
                <p className="text-[12.5px] text-[var(--text-secondary)]">
                  Chưa có tác vụ nào trong phiên này.
                </p>
              </div>
            ) : (
              <ul className="flex-1 min-h-0 overflow-y-auto p-2 space-y-1.5 m-0 list-none">
                {sortedItems.map((item) => {
                  const pct = Math.max(0, Math.min(100, Math.round(item.percent)));
                  const barColor =
                    item.status === "error"
                      ? "var(--status-error-dot)"
                      : item.status === "warning"
                        ? "var(--status-warning-dot)"
                        : item.status === "success"
                          ? "var(--status-success-dot)"
                          : "var(--text-primary)";

                  const detailText = item.error || item.message;
                  const detailColor =
                    item.status === "error"
                      ? "var(--status-error-fg)"
                      : item.status === "warning"
                        ? "var(--status-warning-fg)"
                        : "var(--text-tertiary)";

                  return (
                    <li
                      key={`${item.jobId}-${item.itemId}`}
                      className="rounded-xl px-3 py-2.5 bg-[var(--surface-subtle)] border border-[var(--border-subtle)] flex items-start gap-2.5"
                    >
                      <div className="mt-0.5 shrink-0">{statusIcon(item.status)}</div>
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center flex-wrap gap-1.5 min-w-0">
                            <span className="text-[12.5px] font-medium leading-snug text-[var(--text-primary)] break-words">
                              {item.itemName}
                            </span>
                            <span className="text-[10px] font-medium px-1.5 py-[1px] rounded bg-[var(--surface-card)] border border-[var(--border-subtle)] text-[var(--text-tertiary)] shrink-0">
                              {KIND_LABELS[item.kind]}
                            </span>
                          </div>
                          <span className="text-[11px] font-medium text-[var(--text-secondary)] tabular-nums shrink-0 leading-snug">
                            {STATUS_LABELS[item.status]} · {pct}%
                          </span>
                        </div>

                        <div className="h-1 w-full rounded-full bg-[var(--surface-card-active)] overflow-hidden">
                          <div
                            className="h-full rounded-full transition-[width] duration-200 ease-out"
                            style={{
                              width: `${pct}%`,
                              backgroundColor: barColor,
                            }}
                          />
                        </div>

                        {detailText ? (
                          <p
                            className="text-[11.5px] leading-relaxed line-clamp-2 break-words"
                            style={{ color: detailColor }}
                            title={detailText}
                          >
                            {detailText}
                          </p>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </motion.section>
        ) : null}
      </AnimatePresence>

      {/* Bottom-right Messenger-style floating chat-head bubble */}
      <motion.button
        type="button"
        onClick={handleBubbleClick}
        aria-label={tooltipText}
        aria-expanded={popupOpen}
        aria-controls={popupOpen ? "progress-popup-panel" : undefined}
        title={tooltipText}
        whileTap={reduceMotion ? undefined : { scale: 0.92 }}
        whileHover={reduceMotion ? undefined : { scale: 1.05 }}
        transition={
          reduceMotion
            ? { duration: 0.01 }
            : { type: "spring", stiffness: 520, damping: 28 }
        }
        style={{
          boxShadow: "var(--shadow-elevated), inset 0 1px 0 var(--border-specular)",
        }}
        className={`fixed bottom-4 right-4 z-40 h-11 w-11 rounded-full glass-sheet flex items-center justify-center cursor-pointer transition-opacity duration-200 ${
          isEmpty && !popupOpen ? "opacity-75 hover:opacity-100" : "opacity-100"
        }`}
      >
        {/* SVG circular progress ring */}
        {!isEmpty ? (
          <svg
            className="pointer-events-none absolute inset-0 h-full w-full -rotate-90"
            viewBox="0 0 44 44"
            aria-hidden="true"
          >
            <circle
              cx="22"
              cy="22"
              r={RING_RADIUS}
              fill="none"
              stroke="var(--border-subtle)"
              strokeWidth="2.5"
            />
            <circle
              cx="22"
              cy="22"
              r={RING_RADIUS}
              fill="none"
              stroke={ringStroke}
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeDasharray={RING_CIRCUMFERENCE}
              strokeDashoffset={ringOffset}
              className="transition-[stroke-dashoffset] duration-300 ease-out"
            />
          </svg>
        ) : null}

        {/* Subtle pulse ring while actively running */}
        {activeCount > 0 && !reduceMotion ? (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -inset-0.5 rounded-full border border-[var(--border-strong)] opacity-50 animate-ping"
            style={{ animationDuration: "2s" }}
          />
        ) : null}

        {/* Center icon */}
        <span className="relative z-10 flex items-center justify-center text-[var(--text-primary)]">
          {popupOpen ? (
            <X className="h-[18px] w-[18px]" strokeWidth={2} aria-hidden="true" />
          ) : activeCount > 0 ? (
            <Loader2 className="h-[18px] w-[18px] animate-spin" strokeWidth={2} aria-hidden="true" />
          ) : (
            <Activity
              className={`h-[18px] w-[18px] ${
                isEmpty ? "text-[var(--text-secondary)]" : "text-[var(--text-primary)]"
              }`}
              strokeWidth={1.85}
              aria-hidden="true"
            />
          )}
        </span>

        {/* Messenger-style notification count badge */}
        {!isEmpty ? (
          <span
            aria-hidden="true"
            style={badgeStyle}
            className="absolute -top-1 -right-1 z-20 min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-bold leading-none flex items-center justify-center tabular-nums shadow-sm border border-[var(--surface-sheet)]"
          >
            {badgeCount > 99 ? "99+" : badgeCount}
          </span>
        ) : null}
      </motion.button>
    </>
  );
}
