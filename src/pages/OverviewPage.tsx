import { useMemo } from "react";
import { motion, useReducedMotion } from "framer-motion";
import {
  Activity, ArrowRight, Cpu, HardDrive, MemoryStick,
  Monitor, Package, Radar, RefreshCw, ShieldCheck,
} from "lucide-react";
import type {
  CatalogBundle, HardwareInfo, HistoryEntry, NavPageId, PreflightReport, PresetItem,
} from "../types/contracts";
import { GlassCard } from "../components/GlassCard";
import { StatusBadge } from "../components/StatusBadge";
import { RadialSummaryChart } from "../components/charts/RadialSummaryChart";
import { ReadinessRadarChart, type ReadinessRadarDatum } from "../components/charts/ReadinessRadarChart";
import { CategoryBarChart, type CategoryBarDatum } from "../components/charts/CategoryBarChart";
import { HistoryActivityChart, type SetupProgressDatum } from "../components/charts/HistoryActivityChart";
import { StorageMeter } from "../components/charts/StorageMeter";

interface OverviewPageProps {
  report: PreflightReport | null;
  catalog: CatalogBundle;
  hardware: HardwareInfo | null;
  hardwareLoading: boolean;
  installedAppsCount: number;
  appliedTweaksCount: number;
  installedAppsMap?: Record<string, boolean>;
  historyEntries?: HistoryEntry[];
  onRefreshAll: () => void;
  onNavigate: (page: NavPageId) => void;
  onApplyPreset: (preset: PresetItem) => void;
}

const EASE_OUT = [0.23, 1, 0.32, 1] as const;

export function OverviewPage({
  report, catalog, hardware, hardwareLoading, installedAppsCount,
  appliedTweaksCount, installedAppsMap, historyEntries = [],
  onRefreshAll, onNavigate, onApplyPreset,
}: OverviewPageProps) {
  const reduceMotion = useReducedMotion();
  const totalApps = catalog.apps.length;
  const totalTweaks = catalog.tweaks.length;
  const appPct = totalApps > 0 ? Math.round((installedAppsCount / totalApps) * 100) : 0;
  const tweakPct = totalTweaks > 0 ? Math.round((appliedTweaksCount / totalTweaks) * 100) : 0;

  const diskTotal = hardware?.diskTotalGb ?? 0;
  const diskFree = hardware?.diskFreeGb ?? 0;
  const diskUsed = Math.max(0, diskTotal - diskFree);
  const diskUsedPct = diskTotal > 0 ? Math.round((diskUsed / diskTotal) * 100) : 0;

  const osSupported = report?.osSupported ?? true;
  const isAdmin = report?.isAdmin ?? false;
  const wingetInstalled = report?.wingetInstalled ?? false;
  const catalogReachable = report?.catalogReachable ?? true;

  const readiness = useMemo(() => {
    let score = (osSupported ? 25 : 0) + (isAdmin ? 20 : 0) + (wingetInstalled ? 20 : 0) + (catalogReachable ? 10 : 0);
    score += diskTotal > 0 ? (diskUsedPct < 80 ? 10 : diskUsedPct < 90 ? 5 : 0) : 5;
    score += Math.round(((appPct + tweakPct) / 200) * 15);
    return Math.min(100, Math.max(0, score));
  }, [osSupported, isAdmin, wingetInstalled, catalogReachable, diskTotal, diskUsedPct, appPct, tweakPct]);

  const readinessTone = readiness >= 80 ? "success" : readiness >= 55 ? "warning" : "error";

  const osLabel = useMemo(() => {
    const raw = report?.osName || hardware?.osName || "Windows";
    if (raw.includes("11")) return "Win 11";
    if (raw.includes("10")) return "Win 10";
    return raw;
  }, [report?.osName, hardware?.osName]);

  const radarData = useMemo<ReadinessRadarDatum[]>(() => {
    const diskScore = diskTotal > 0 ? Math.max(15, Math.min(100, 100 - Math.max(0, diskUsedPct - 15))) : 60;
    return [
      { axis: "Hệ điều hành", score: osSupported ? 100 : 35, detail: osSupported ? `${osLabel} tương thích` : "Cần kiểm tra phiên bản" },
      { axis: "Admin", score: isAdmin ? 100 : 30, detail: isAdmin ? "Đã nâng quyền quản trị" : "Đang chạy quyền chuẩn" },
      { axis: "Winget", score: wingetInstalled ? 100 : 25, detail: wingetInstalled ? "Sẵn sàng cài gói" : "Chưa phát hiện Winget" },
      { axis: "Ổ đĩa", score: diskScore, detail: diskTotal > 0 ? `Còn trống ${diskFree.toFixed(0)}/${diskTotal.toFixed(0)} GB` : "Đang chờ quét dung lượng" },
      { axis: "Thiết lập", score: Math.round((appPct + tweakPct) / 2), detail: `${installedAppsCount}/${totalApps} ứng dụng · ${appliedTweaksCount}/${totalTweaks} tối ưu` },
    ];
  }, [osSupported, osLabel, isAdmin, wingetInstalled, diskTotal, diskFree, diskUsedPct, appPct, tweakPct, installedAppsCount, totalApps, appliedTweaksCount, totalTweaks]);

  const categoryData = useMemo<CategoryBarDatum[]>(() => {
    const counts = new Map<string, { installed: number; total: number }>();
    for (const app of catalog.apps) {
      const entry = counts.get(app.category) ?? { installed: 0, total: 0 };
      entry.total += 1;
      if (installedAppsMap && installedAppsMap[app.id]) entry.installed += 1;
      counts.set(app.category, entry);
    }
    const items = Array.from(counts.entries()).map(([label, stat]) => ({ id: label, label, value: stat.installed, total: stat.total }));
    if (!installedAppsMap && installedAppsCount > 0 && totalApps > 0) {
      let remaining = installedAppsCount;
      for (const item of items) {
        const share = Math.min(item.total, remaining, Math.round((item.total / totalApps) * installedAppsCount));
        item.value = share;
        remaining -= share;
      }
    }
    return items.sort((a, b) => b.total - a.total).slice(0, 6);
  }, [catalog.apps, installedAppsMap, installedAppsCount, totalApps]);

  const setupProgressData = useMemo<SetupProgressDatum[]>(() => {
    const preflightDone = (osSupported ? 1 : 0) + (isAdmin ? 1 : 0) + (wingetInstalled ? 1 : 0) + (catalogReachable ? 1 : 0);
    return [
      { label: "Kiểm tra", done: preflightDone, remaining: 4 - preflightDone },
      { label: "Phần mềm", done: installedAppsCount, remaining: Math.max(0, totalApps - installedAppsCount) },
      { label: "Tối ưu", done: appliedTweaksCount, remaining: Math.max(0, totalTweaks - appliedTweaksCount) },
      { label: "Thư viện", done: 0, remaining: catalog.runtimes.length },
      { label: "Công cụ", done: 0, remaining: catalog.tools.length },
    ];
  }, [osSupported, isAdmin, wingetInstalled, catalogReachable, installedAppsCount, totalApps, appliedTweaksCount, totalTweaks, catalog.runtimes.length, catalog.tools.length]);

  const hardwareChips = [
    { id: "cpu", label: "CPU", value: hardware?.cpuName || (hardwareLoading ? "Đang quét..." : "—"), icon: Cpu },
    { id: "ram", label: "RAM", value: hardware ? `${hardware.ramTotalGb.toFixed(0)} GB` : hardwareLoading ? "Đang quét..." : "—", icon: MemoryStick },
    { id: "gpu", label: "GPU", value: hardware?.gpus?.[0]?.name || (hardwareLoading ? "Đang quét..." : "—"), icon: Monitor },
    { id: "disk", label: "Ổ đĩa", value: diskTotal > 0 ? `${diskFree.toFixed(0)} / ${diskTotal.toFixed(0)} GB` : hardwareLoading ? "Đang quét..." : "—", icon: HardDrive },
  ];

  const getRevealProps = (index: number) => ({
    initial: reduceMotion ? { opacity: 1 } : { opacity: 0, y: 12 },
    animate: { opacity: 1, y: 0 },
    transition: reduceMotion ? { duration: 0 } : { duration: 0.36, ease: EASE_OUT, delay: index * 0.04 },
  });

  return (
    <div className="w-full max-w-[1680px] mx-auto space-y-5">
      <motion.header {...getRevealProps(0)} className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          <h1 className="text-[28px] font-semibold tracking-[-0.025em] leading-tight mr-1.5">Tổng quan</h1>
          <StatusBadge tone="neutral" label={osLabel} withDot={false} />
          <StatusBadge tone={isAdmin ? "success" : "warning"} label="Admin" />
          <StatusBadge tone={wingetInstalled ? "success" : "warning"} label="Winget" />
        </div>
        <button type="button" className="btn-secondary !h-9 !px-3.5 shrink-0" onClick={onRefreshAll} title="Làm mới" aria-label="Làm mới">
          <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.75} />
          <span className="text-[13px]">Làm mới</span>
        </button>
      </motion.header>

      {/* Bento Row 1: Hero Radial Summary + Radar + Storage Donut */}
      <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-4 items-stretch">
        <motion.div {...getRevealProps(1)} className="lg:col-span-4 flex">
          <GlassCard className="p-5 xl:p-6 w-full flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <ShieldCheck className="h-4 w-4 text-[var(--text-secondary)] shrink-0" strokeWidth={1.75} />
                <h2 className="text-[15px] font-semibold truncate">Độ sẵn sàng</h2>
              </div>
              <span className="text-[12px] tabular-nums text-[var(--text-tertiary)] shrink-0">v{catalog.manifest.version}</span>
            </div>
            <RadialSummaryChart
              readiness={readiness} appPct={appPct} appMeta={`${installedAppsCount}/${totalApps}`}
              tweakPct={tweakPct} tweakMeta={`${appliedTweaksCount}/${totalTweaks}`}
              versionLabel={`v${catalog.manifest.version}`} tone={readinessTone}
              onSelectApps={() => onNavigate("apps")} onSelectTweaks={() => onNavigate("tweaks")} className="flex-1"
            />
          </GlassCard>
        </motion.div>

        <motion.div {...getRevealProps(2)} className="lg:col-span-4 flex">
          <GlassCard className="p-5 xl:p-6 w-full flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Radar className="h-4 w-4 text-[var(--text-secondary)] shrink-0" strokeWidth={1.75} />
                <h2 className="text-[15px] font-semibold truncate">Biểu đồ hệ thống</h2>
              </div>
              <span className="text-[12px] text-[var(--text-tertiary)] shrink-0">5 chỉ số</span>
            </div>
            <ReadinessRadarChart data={radarData} className="flex-1" />
          </GlassCard>
        </motion.div>

        <motion.div {...getRevealProps(3)} className="md:col-span-2 lg:col-span-4 flex">
          <GlassCard className="p-5 xl:p-6 w-full flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <HardDrive className="h-4 w-4 text-[var(--text-secondary)] shrink-0" strokeWidth={1.75} />
                <h2 className="text-[15px] font-semibold truncate">Ổ đĩa hệ thống</h2>
              </div>
              <span className="text-[12px] tabular-nums text-[var(--text-tertiary)] shrink-0">{diskTotal > 0 ? `${diskTotal.toFixed(0)} GB` : "—"}</span>
            </div>
            <StorageMeter usedGb={diskUsed} freeGb={diskFree} totalGb={diskTotal} loading={hardwareLoading} label="Ổ đĩa hệ thống" className="flex-1" />
          </GlassCard>
        </motion.div>
      </section>

      {/* Bento Row 2: Category Bar Chart + History & Setup Area Chart */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        <motion.div {...getRevealProps(4)} className="lg:col-span-7 flex">
          <GlassCard className="p-5 xl:p-6 w-full flex flex-col gap-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Package className="h-4 w-4 text-[var(--text-secondary)] shrink-0" strokeWidth={1.75} />
                <h2 className="text-[15px] font-semibold truncate">Phân bổ phần mềm</h2>
              </div>
              <button type="button" className="btn-ghost !h-8 !px-2.5 !text-[12.5px] shrink-0" onClick={() => onNavigate("apps")}>
                <span>Danh sách</span>
                <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
            </div>
            <CategoryBarChart data={categoryData} unitLabel="ứng dụng" emptyLabel="Chưa có phần mềm" className="flex-1" />
          </GlassCard>
        </motion.div>

        <motion.div {...getRevealProps(5)} className="lg:col-span-5 flex">
          <GlassCard className="p-5 xl:p-6 w-full flex flex-col gap-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Activity className="h-4 w-4 text-[var(--text-secondary)] shrink-0" strokeWidth={1.75} />
                <h2 className="text-[15px] font-semibold truncate">Hoạt động & Thiết lập</h2>
              </div>
              <button type="button" className="btn-ghost !h-8 !px-2.5 !text-[12.5px] shrink-0" onClick={() => onNavigate("history")}>
                <span>Lịch sử</span>
                <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
            </div>
            <HistoryActivityChart entries={historyEntries} setupProgress={setupProgressData} className="flex-1" />
          </GlassCard>
        </motion.div>
      </section>

      {/* Bento Row 3: 4-Column Hardware Chips */}
      <motion.section {...getRevealProps(6)} className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 items-stretch">
        {hardwareChips.map((chip) => {
          const Icon = chip.icon;
          return (
            <GlassCard key={chip.id} className="px-4 py-3.5 flex items-center gap-3.5 min-w-0">
              <div className="h-10 w-10 rounded-xl flex items-center justify-center shrink-0 bg-[var(--surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">
                <Icon className="h-4.5 w-4.5" strokeWidth={1.75} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[12px] font-medium text-[var(--text-tertiary)]">{chip.label}</div>
                <div className="text-[13.5px] font-semibold text-[var(--text-primary)] leading-snug break-words tabular-nums" title={chip.value}>
                  {chip.value}
                </div>
              </div>
            </GlassCard>
          );
        })}
      </motion.section>

      {/* Bento Row 4: Quick Presets */}
      <motion.section {...getRevealProps(7)} className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[15px] font-semibold">Preset nhanh</h2>
          <button type="button" className="btn-ghost !h-8 !px-2.5 !text-[12.5px]" onClick={() => onNavigate("presets")}>
            <span>Tất cả</span>
            <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5 items-stretch">
          {catalog.presets.slice(0, 4).map((preset) => (
            <GlassCard key={preset.id} className="p-4 flex items-center justify-between gap-3 min-w-0">
              <div className="min-w-0 space-y-1.5">
                <div className="text-[14px] font-semibold text-[var(--text-primary)] truncate">{preset.name}</div>
                <div className="flex flex-wrap items-center gap-1.5 text-[11.5px] tabular-nums">
                  <span className="px-2 py-0.5 rounded-full bg-[var(--surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">{preset.appIds.length} ứng dụng</span>
                  <span className="px-2 py-0.5 rounded-full bg-[var(--surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">{preset.tweakIds.length} tối ưu</span>
                  <span className="px-2 py-0.5 rounded-full bg-[var(--surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">{preset.runtimeIds.length} RT</span>
                </div>
              </div>
              <button type="button" className="btn-secondary !h-8 !px-3 !text-[12.5px] shrink-0" onClick={() => onApplyPreset(preset)}>
                Áp dụng
              </button>
            </GlassCard>
          ))}
        </div>
      </motion.section>
    </div>
  );
}
