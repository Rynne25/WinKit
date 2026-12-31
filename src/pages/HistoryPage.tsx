import { useState } from "react";
import { History, RotateCcw, RefreshCw, ShieldPlus, Loader2 } from "lucide-react";
import type { HistoryEntry, JobKind, JobStatus, TweakItem } from "../types/contracts";
import { GlassCard } from "../components/GlassCard";
import { StatusBadge, type BadgeTone } from "../components/StatusBadge";
import { EmptyState } from "../components/EmptyState";

interface HistoryPageProps {
  entries: HistoryEntry[];
  tweaks: TweakItem[];
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
  onRevertTweak: (tweak: TweakItem) => Promise<void>;
  onCreateRestorePoint: () => Promise<void>;
}

const KIND_LABELS: Record<JobKind, string> = {
  app: "App",
  tweak: "Tối ưu",
  runtime: "RT",
  tool: "Công cụ",
  restore: "Khôi phục",
  winget: "Winget",
};

const STATUS_META: Record<JobStatus, { tone: BadgeTone; label: string; dot: string }> = {
  pending: { tone: "neutral", label: "Chờ", dot: "var(--status-neutral-dot)" },
  running: { tone: "neutral", label: "Chạy", dot: "var(--text-primary)" },
  success: { tone: "success", label: "Thành công", dot: "var(--status-success-dot)" },
  warning: { tone: "warning", label: "Cảnh báo", dot: "var(--status-warning-dot)" },
  error: { tone: "error", label: "Lỗi", dot: "var(--status-error-dot)" },
  reverted: { tone: "neutral", label: "Đã hoàn tác", dot: "var(--status-neutral-dot)" },
};

function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function HistoryPage({
  entries,
  tweaks,
  loading,
  error,
  onRefresh,
  onRevertTweak,
  onCreateRestorePoint,
}: HistoryPageProps) {
  const [revertingId, setRevertingId] = useState<string | null>(null);
  const [creatingRestore, setCreatingRestore] = useState(false);

  const handleRevert = async (entry: HistoryEntry) => {
    const matchedTweak = tweaks.find((t) => t.id === entry.itemId);
    if (!matchedTweak) return;
    setRevertingId(entry.id);
    try {
      await onRevertTweak(matchedTweak);
    } finally {
      setRevertingId(null);
    }
  };

  const handleRestorePoint = async () => {
    setCreatingRestore(true);
    try {
      await onCreateRestorePoint();
    } finally {
      setCreatingRestore(false);
    }
  };

  return (
    <div className="w-full max-w-[1680px] mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <h1 className="text-[28px] leading-tight font-semibold tracking-tight">Lịch sử</h1>
          <span className="text-[12.5px] font-medium tabular-nums px-2.5 py-0.5 rounded-full bg-[var(--surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">
            {entries.length}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            className="btn-secondary"
            onClick={() => void handleRestorePoint()}
            disabled={creatingRestore}
          >
            {creatingRestore ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <ShieldPlus className="h-3.5 w-3.5" strokeWidth={1.75} />
            )}
            <span>Điểm khôi phục</span>
          </button>
          <button
            type="button"
            className="btn-ghost !h-9 !w-9 !p-0"
            onClick={onRefresh}
            disabled={loading}
            aria-label="Làm mới lịch sử"
            title="Làm mới"
          >
            <RefreshCw
              className={`h-4 w-4 ${loading ? "animate-spin" : ""}`}
              strokeWidth={1.75}
            />
          </button>
        </div>
      </div>

      {error ? (
        <div
          className="rounded-lg p-3 text-[12.5px]"
          style={{
            backgroundColor: "var(--status-error-bg)",
            border: "1px solid var(--status-error-border)",
            color: "var(--status-error-fg)",
          }}
        >
          {error}
        </div>
      ) : null}

      {entries.length === 0 ? (
        <EmptyState
          icon={History}
          title="Chưa có lịch sử"
          description="Mọi thao tác cài đặt và tối ưu sẽ hiển thị tại đây."
        />
      ) : (
        <GlassCard className="overflow-hidden">
          <div className="divide-y divide-[var(--border-subtle)]">
            {entries.map((entry) => {
              const meta = STATUS_META[entry.status];
              const matchedTweak =
                entry.kind === "tweak" ? tweaks.find((t) => t.id === entry.itemId) : undefined;
              const showRevert = entry.canRevert && !entry.reverted && Boolean(matchedTweak);
              const isReverting = revertingId === entry.id;

              return (
                <div
                  key={entry.id}
                  className="px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-[var(--surface-subtle)] transition-colors duration-150"
                >
                  <div className="flex items-center gap-3.5 min-w-0 flex-1">
                    <span
                      aria-hidden="true"
                      className="h-2 w-2 rounded-full shrink-0"
                      style={{ backgroundColor: meta.dot }}
                    />
                    <span className="text-[12.5px] text-[var(--text-tertiary)] tabular-nums shrink-0 w-[96px]">
                      {formatTime(entry.timestamp)}
                    </span>
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-[14.5px] font-semibold truncate">
                          {entry.itemName}
                        </span>
                        <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-[var(--surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-tertiary)] shrink-0">
                          {KIND_LABELS[entry.kind]}
                        </span>
                      </div>
                      {entry.message ? (
                        <div className="text-[12.5px] text-[var(--text-secondary)] truncate">
                          {entry.message}
                        </div>
                      ) : null}
                    </div>
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0">
                    <StatusBadge
                      tone={meta.tone}
                      label={meta.label}
                      withDot={false}
                      className="!py-0.5 !px-2.5 !text-[11.5px]"
                    />
                    {showRevert ? (
                      <button
                        type="button"
                        className="btn-secondary !h-8 !px-3 !text-[12px]"
                        onClick={() => void handleRevert(entry)}
                        disabled={isReverting}
                      >
                        {isReverting ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
                        )}
                        <span>Hoàn tác</span>
                      </button>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        </GlassCard>
      )}
    </div>
  );
}
