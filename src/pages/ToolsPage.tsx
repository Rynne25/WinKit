import { useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  Trash2,
  Info,
  RefreshCw,
  Wifi,
  HardDriveDownload,
  HardDriveUpload,
  Loader2,
  Play,
  Folder,
} from "lucide-react";
import type { ToolAction, ToolItem, ToolResult, TweakRisk } from "../types/contracts";
import { GlassCard } from "../components/GlassCard";
import { StatusBadge, type BadgeTone } from "../components/StatusBadge";

interface ToolsPageProps {
  tools: ToolItem[];
  onRunTool: (tool: ToolItem, targetPath?: string) => Promise<ToolResult | null>;
}

const TOOL_ICONS: Record<ToolAction, typeof Info> = {
  clean_temp: Trash2,
  system_info: Info,
  repair_windows_update: RefreshCw,
  reset_network: Wifi,
  backup_drivers: HardDriveDownload,
  restore_drivers: HardDriveUpload,
};

const RISK_META: Record<TweakRisk, { tone: BadgeTone; label: string; dot: string }> = {
  safe: { tone: "success", label: "An toàn", dot: "var(--status-success-dot)" },
  advanced: { tone: "warning", label: "Nâng cao", dot: "var(--status-warning-dot)" },
  caution: { tone: "error", label: "Thận trọng", dot: "var(--status-error-dot)" },
};

function shortPhrase(text: string): string {
  return text.split(/[.,;]/)[0]?.trim() ?? text.trim();
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(1)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}

export function ToolsPage({ tools, onRunTool }: ToolsPageProps) {
  const reduceMotion = useReducedMotion();
  const [runningId, setRunningId] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<{ tool: ToolItem; result: ToolResult } | null>(null);
  const [targetPath, setTargetPath] = useState("");
  const [errorText, setErrorText] = useState<string | null>(null);

  const handleExecute = async (tool: ToolItem) => {
    setRunningId(tool.id);
    setErrorText(null);
    const needsPath = tool.action === "backup_drivers" || tool.action === "restore_drivers";
    try {
      const result = await onRunTool(
        tool,
        needsPath && targetPath.trim().length > 0 ? targetPath.trim() : undefined
      );
      if (result) {
        setLastResult({ tool, result });
      }
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : "Không thể chạy công cụ.");
    } finally {
      setRunningId(null);
    }
  };

  return (
    <div className="space-y-4 max-w-5xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[22px] font-semibold tracking-tight">Công cụ</h1>

        <div className="relative w-full sm:w-64">
          <Folder
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[var(--text-tertiary)]"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <input
            type="text"
            value={targetPath}
            onChange={(e) => setTargetPath(e.target.value)}
            placeholder="Thư mục driver (tùy chọn)"
            className="glass-input !h-8.5 !pl-8 !text-[12.5px]"
            aria-label="Đường dẫn thư mục sao lưu hoặc phục hồi driver"
          />
        </div>
      </div>

      {errorText ? (
        <div
          className="rounded-lg px-3.5 py-2.5 text-[12.5px]"
          style={{
            backgroundColor: "var(--status-error-bg)",
            border: "1px solid var(--status-error-border)",
            color: "var(--status-error-fg)",
          }}
        >
          {errorText}
        </div>
      ) : null}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {tools.map((tool) => {
          const Icon = TOOL_ICONS[tool.action] || Info;
          const risk = RISK_META[tool.risk];
          const isRunning = runningId === tool.id;

          return (
            <GlassCard key={tool.id} className="p-3.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <div className="h-9 w-9 rounded-lg flex items-center justify-center shrink-0 bg-[var(--surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-primary)]">
                  <Icon className="h-4 w-4" strokeWidth={1.75} />
                </div>
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      aria-hidden="true"
                      className="h-1.5 w-1.5 rounded-full shrink-0"
                      style={{ backgroundColor: risk.dot }}
                      title={risk.label}
                    />
                    <span className="text-[13.5px] font-semibold truncate">{tool.name}</span>
                  </div>
                  <div
                    className="text-[11.5px] text-[var(--text-secondary)] truncate"
                    title={tool.summary}
                  >
                    {shortPhrase(tool.summary)}
                  </div>
                </div>
              </div>

              <button
                type="button"
                className="btn-secondary !h-8 !px-3 !text-[12px] shrink-0"
                onClick={() => void handleExecute(tool)}
                disabled={runningId !== null}
              >
                {isRunning ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Play className="h-3 w-3" strokeWidth={2} />
                )}
                <span>{isRunning ? "Chạy..." : "Chạy"}</span>
              </button>
            </GlassCard>
          );
        })}
      </div>

      <AnimatePresence mode="wait">
        {lastResult ? (
          <motion.div
            key={`${lastResult.tool.id}-${lastResult.result.message}`}
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 6 }}
            animate={reduceMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -4 }}
            transition={{ duration: 0.18, ease: [0.23, 1, 0.32, 1] }}
          >
            <GlassCard className="p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="text-[14px] font-semibold truncate">{lastResult.tool.name}</div>
                <StatusBadge
                  tone={lastResult.result.success ? "success" : "error"}
                  label={lastResult.result.success ? "Thành công" : "Lỗi"}
                  className="!py-0 !px-2 !text-[11px]"
                />
              </div>

              <p className="text-[12.5px] text-[var(--text-secondary)]">{lastResult.result.message}</p>

              {typeof lastResult.result.freedBytes === "number" ? (
                <div className="text-[12.5px] font-medium tabular-nums">
                  Giải phóng: {formatBytes(lastResult.result.freedBytes)}
                </div>
              ) : null}

              {lastResult.result.outputPath ? (
                <div className="text-[12px] text-[var(--text-secondary)] break-all">
                  {lastResult.result.outputPath}
                </div>
              ) : null}

              {lastResult.result.details.length > 0 ? (
                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1.5 pt-2 border-t border-[var(--border-subtle)] m-0">
                  {lastResult.result.details.map((row, idx) => (
                    <div key={`${row.label}-${idx}`} className="flex items-baseline justify-between gap-3">
                      <dt className="text-[12px] text-[var(--text-tertiary)] shrink-0">{row.label}</dt>
                      <dd className="text-[12px] font-medium text-right m-0 tabular-nums break-words">
                        {row.value}
                      </dd>
                    </div>
                  ))}
                </dl>
              ) : null}
            </GlassCard>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
