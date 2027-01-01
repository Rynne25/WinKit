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
  ShieldCheck,
  KeyRound,
  FileCheck,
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
  check_activation_status: ShieldCheck,
  activate_windows: KeyRound,
  activate_office: FileCheck,
};

const RISK_META: Record<TweakRisk, { tone: BadgeTone; label: string; dot: string }> = {
  safe: { tone: "success", label: "An toàn", dot: "var(--status-success-dot)" },
  advanced: { tone: "warning", label: "Nâng cao", dot: "var(--status-warning-dot)" },
  caution: { tone: "error", label: "Thận trọng", dot: "var(--status-error-dot)" },
};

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
  const [runSeq, setRunSeq] = useState(0);
  const [lastResult, setLastResult] = useState<{
    seq: number;
    tool: ToolItem;
    result: ToolResult;
  } | null>(null);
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
        const nextSeq = runSeq + 1;
        setRunSeq(nextSeq);
        setLastResult({ seq: nextSeq, tool, result });
      }
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : "Không thể chạy công cụ.");
    } finally {
      setRunningId(null);
    }
  };

  return (
    <div className="w-full max-w-[1680px] mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[28px] leading-tight font-semibold tracking-tight">Công cụ</h1>

        <div className="relative w-full sm:w-80">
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
            className="glass-input !pl-9 !text-[13px]"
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

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5 items-stretch">
        {tools.map((tool) => {
          const Icon = TOOL_ICONS[tool.action] || Info;
          const risk = RISK_META[tool.risk];
          const isRunning = runningId === tool.id;

          return (
            <GlassCard key={tool.id} className="h-full p-4 flex flex-col justify-between gap-3.5">
              <div className="flex items-start gap-3.5 min-w-0">
                <div className="h-10 w-10 rounded-[10px] flex items-center justify-center shrink-0 bg-[var(--surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-primary)]">
                  <Icon className="h-4.5 w-4.5" strokeWidth={1.75} />
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      aria-hidden="true"
                      className="h-2 w-2 rounded-full shrink-0"
                      style={{ backgroundColor: risk.dot }}
                      title={risk.label}
                    />
                    <span className="text-[15px] font-semibold truncate">{tool.name}</span>
                  </div>
                  <p
                    className="text-[13px] leading-relaxed text-[var(--text-secondary)] line-clamp-2"
                    title={tool.summary}
                  >
                    {tool.summary}
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-1 border-t border-[var(--border-subtle)]">
                <span className="text-[11.5px] font-medium text-[var(--text-tertiary)]">
                  {risk.label}
                </span>
                <button
                  type="button"
                  className="btn-secondary !h-8.5 !px-3.5 !text-[12.5px] shrink-0"
                  onClick={() => void handleExecute(tool)}
                  disabled={runningId !== null}
                >
                  {isRunning ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Play className="h-3.5 w-3.5" strokeWidth={2} />
                  )}
                  <span>{isRunning ? "Chạy..." : "Chạy"}</span>
                </button>
              </div>
            </GlassCard>
          );
        })}
      </div>

      <AnimatePresence mode="wait">
        {lastResult ? (
          <motion.div
            key={`${lastResult.tool.id}-${lastResult.seq}`}
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 6 }}
            animate={reduceMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -4 }}
            transition={{ duration: 0.18, ease: [0.23, 1, 0.32, 1] }}
          >
            <GlassCard className="p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="text-[15px] font-semibold truncate">{lastResult.tool.name}</div>
                <StatusBadge
                  tone={lastResult.result.success ? "success" : "warning"}
                  label={lastResult.result.success ? "Thành công" : "Cảnh báo"}
                  className="!py-0.5 !px-2.5 !text-[11.5px]"
                />
              </div>

              <p className="text-[13px] text-[var(--text-secondary)]">{lastResult.result.message}</p>

              {typeof lastResult.result.freedBytes === "number" ? (
                <div className="text-[13px] font-semibold tabular-nums">
                  Giải phóng: {formatBytes(lastResult.result.freedBytes)}
                </div>
              ) : null}

              {lastResult.result.outputPath ? (
                <div className="text-[12.5px] text-[var(--text-secondary)] break-all rounded-lg px-3 py-2 bg-[var(--surface-subtle)] border border-[var(--border-subtle)]">
                  {lastResult.result.outputPath}
                </div>
              ) : null}

              {lastResult.result.details.length > 0 ? (
                <dl className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-x-6 gap-y-2.5 pt-3 border-t border-[var(--border-subtle)] m-0">
                  {lastResult.result.details.map((row, idx) => {
                    const isLong = row.value.length > 64;
                    return (
                      <div
                        key={`${row.label}-${idx}`}
                        className={
                          isLong
                            ? "flex flex-col gap-0.5 md:col-span-2 xl:col-span-3"
                            : "flex items-baseline justify-between gap-3"
                        }
                      >
                        <dt className="text-[12.5px] text-[var(--text-tertiary)] shrink-0">
                          {row.label}
                        </dt>
                        <dd
                          className={`text-[12.5px] font-medium m-0 tabular-nums break-words ${
                            isLong ? "text-left text-[var(--text-secondary)]" : "text-right"
                          }`}
                        >
                          {row.value}
                        </dd>
                      </div>
                    );
                  })}
                </dl>
              ) : null}
            </GlassCard>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
