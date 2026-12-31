import { useMemo } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  Check,
  Cpu,
  Download,
  ExternalLink,
  HardDrive,
  Loader2,
  Monitor,
  RefreshCw,
} from "lucide-react";
import type { HardwareInfo, RuntimeItem } from "../types/contracts";
import { GlassCard } from "../components/GlassCard";
import { StatusBadge } from "../components/StatusBadge";

interface RuntimesPageProps {
  runtimes: RuntimeItem[];
  hardware: HardwareInfo | null;
  hardwareLoading: boolean;
  hardwareError: string | null;
  selectedIds: Set<string>;
  onToggleSelect: (id: string) => void;
  onClearSelection: () => void;
  onRefreshHardware: () => void;
  onInstallRuntimes: (items: RuntimeItem[]) => Promise<void>;
  installing: boolean;
  wingetAvailable: boolean;
}

function shortPhrase(text: string): string {
  return text.split(/[.,;]/)[0]?.trim() ?? text.trim();
}

export function RuntimesPage({
  runtimes,
  hardware,
  hardwareLoading,
  hardwareError,
  selectedIds,
  onToggleSelect,
  onClearSelection,
  onRefreshHardware,
  onInstallRuntimes,
  installing,
  wingetAvailable,
}: RuntimesPageProps) {
  const reduceMotion = useReducedMotion();

  const installableRuntimes = useMemo(
    () => runtimes.filter((r) => Boolean(r.wingetId || r.downloadUrl)),
    [runtimes]
  );

  const driverHelpers = useMemo(
    () => runtimes.filter((r) => Boolean(r.officialUrl)),
    [runtimes]
  );

  const matchedVendors = useMemo(
    () => new Set((hardware?.matchedDriverVendors ?? []).map((v) => v.toLowerCase())),
    [hardware]
  );

  const selectedItems = useMemo(
    () => installableRuntimes.filter((r) => selectedIds.has(r.id)),
    [installableRuntimes, selectedIds]
  );

  const primaryGpu = hardware?.gpus?.[0];

  return (
    <div className="w-full max-w-[1680px] mx-auto space-y-6">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-[28px] leading-tight font-semibold tracking-tight">Runtime &amp; Driver</h1>
        <button
          type="button"
          className="btn-secondary shrink-0"
          onClick={onRefreshHardware}
          disabled={hardwareLoading}
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${hardwareLoading ? "animate-spin" : ""}`}
            strokeWidth={1.75}
          />
          <span>Quét lại</span>
        </button>
      </div>

      {/* Hardware chip bento */}
      {hardwareError ? (
        <div
          className="rounded-lg p-3 text-[12.5px]"
          style={{
            backgroundColor: "var(--status-error-bg)",
            border: "1px solid var(--status-error-border)",
            color: "var(--status-error-fg)",
          }}
        >
          {hardwareError}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 items-stretch">
          <GlassCard className="h-full p-4 flex items-center gap-3.5 min-w-0">
            <span className="h-10 w-10 rounded-[10px] flex items-center justify-center shrink-0 bg-[var(--surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">
              <Cpu className="h-4.5 w-4.5" strokeWidth={1.75} />
            </span>
            <div className="min-w-0 space-y-0.5">
              <div className="text-[11.5px] text-[var(--text-tertiary)]">CPU</div>
              <div className="text-[14px] font-semibold truncate">
                {hardware?.cpuName || (hardwareLoading ? "Đang quét..." : "—")}
              </div>
            </div>
          </GlassCard>

          <GlassCard className="h-full p-4 flex items-center gap-3.5 min-w-0">
            <span className="h-10 w-10 rounded-[10px] flex items-center justify-center shrink-0 bg-[var(--surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">
              <Monitor className="h-4.5 w-4.5" strokeWidth={1.75} />
            </span>
            <div className="min-w-0 space-y-0.5">
              <div className="text-[11.5px] text-[var(--text-tertiary)]">GPU</div>
              <div className="text-[14px] font-semibold truncate">
                {primaryGpu?.name || (hardwareLoading ? "Đang quét..." : "—")}
              </div>
              {primaryGpu?.driverVersion ? (
                <div className="text-[11.5px] text-[var(--text-tertiary)] tabular-nums truncate">
                  {primaryGpu.driverVersion}
                </div>
              ) : null}
            </div>
          </GlassCard>

          <GlassCard className="h-full p-4 flex items-center gap-3.5 min-w-0">
            <span className="h-10 w-10 rounded-[10px] flex items-center justify-center shrink-0 bg-[var(--surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">
              <HardDrive className="h-4.5 w-4.5" strokeWidth={1.75} />
            </span>
            <div className="min-w-0 space-y-0.5">
              <div className="text-[11.5px] text-[var(--text-tertiary)]">Bo mạch</div>
              <div className="text-[14px] font-semibold truncate">
                {hardware?.motherboard || (hardwareLoading ? "Đang quét..." : "—")}
              </div>
            </div>
          </GlassCard>
        </div>
      )}

      {/* Installable Runtimes */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-[15px] font-semibold text-[var(--text-secondary)]">Thư viện nền tảng</h2>
          {selectedItems.length > 0 ? (
            <button
              type="button"
              className="btn-ghost !h-7 !text-[12px]"
              onClick={onClearSelection}
            >
              Bỏ chọn
            </button>
          ) : null}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5 items-stretch">
          {installableRuntimes.map((item) => {
            const selected = selectedIds.has(item.id);
            return (
              <GlassCard
                key={item.id}
                interactive
                selected={selected}
                role="checkbox"
                aria-checked={selected}
                tabIndex={0}
                onClick={() => onToggleSelect(item.id)}
                onKeyDown={(e) => {
                  if (e.key === " " || e.key === "Enter") {
                    e.preventDefault();
                    onToggleSelect(item.id);
                  }
                }}
                className="h-full p-4 flex items-center justify-between gap-3.5 select-none"
              >
                <div className="min-w-0 space-y-1">
                  <div className="text-[15px] font-semibold truncate">{item.name}</div>
                  <div
                    className="text-[12.5px] leading-snug text-[var(--text-secondary)] line-clamp-2"
                    title={item.summary}
                  >
                    {shortPhrase(item.summary)}
                  </div>
                </div>
                <span
                  aria-hidden="true"
                  className="h-5 w-5 rounded-[6px] flex items-center justify-center shrink-0 transition-[background-color,border-color] duration-150"
                  style={{
                    backgroundColor: selected ? "var(--accent-bg)" : "transparent",
                    border: `1px solid ${selected ? "var(--accent-bg)" : "var(--border-strong)"}`,
                    color: "var(--accent-fg)",
                  }}
                >
                  {selected ? <Check className="h-3 w-3" strokeWidth={2.5} /> : null}
                </span>
              </GlassCard>
            );
          })}
        </div>
      </section>

      {/* Matched Driver Links */}
      <section className="space-y-3">
        <h2 className="text-[15px] font-semibold text-[var(--text-secondary)]">Driver chính hãng</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5 items-stretch">
          {driverHelpers.map((driver) => {
            const matched = driver.vendor ? matchedVendors.has(driver.vendor.toLowerCase()) : false;
            return (
              <GlassCard
                key={driver.id}
                selected={matched}
                className="h-full p-4 flex flex-col justify-between gap-3.5"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-[15px] font-semibold truncate">
                      {driver.vendor ? driver.vendor.toUpperCase() : driver.name}
                    </div>
                    {matched ? (
                      <StatusBadge tone="success" label="Phù hợp" className="!py-0 !px-2 !text-[11px]" />
                    ) : null}
                  </div>
                  <div
                    className="text-[12.5px] text-[var(--text-secondary)] line-clamp-2"
                    title={driver.name}
                  >
                    {driver.name}
                  </div>
                </div>

                {driver.officialUrl ? (
                  <a
                    href={driver.officialUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="btn-secondary !h-9 !text-[13px] w-full no-underline"
                  >
                    <span>Trang tải</span>
                    <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.75} />
                  </a>
                ) : null}
              </GlassCard>
            );
          })}
        </div>
      </section>

      <AnimatePresence>
        {selectedItems.length > 0 ? (
          <motion.div
            key="runtimes-action-bar"
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 14 }}
            animate={reduceMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 12 }}
            transition={{ duration: 0.18, ease: [0.23, 1, 0.32, 1] }}
            className="sticky bottom-3 z-20 flex justify-center pointer-events-none"
          >
            <div className="pointer-events-auto glass-sheet rounded-xl px-3.5 py-2 flex items-center gap-3.5">
              <span className="text-[12.5px] font-medium tabular-nums">
                Đã chọn {selectedItems.length}
              </span>
              <button
                type="button"
                className="btn-primary !h-7.5 !text-[12px]"
                onClick={() => void onInstallRuntimes(selectedItems)}
                disabled={installing || !wingetAvailable}
              >
                {installing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Download className="h-3.5 w-3.5" strokeWidth={1.75} />
                )}
                <span>{installing ? "Đang cài..." : "Cài đặt"}</span>
              </button>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
