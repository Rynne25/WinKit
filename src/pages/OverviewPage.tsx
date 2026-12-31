import { useMemo } from "react";
import {
  ArrowRight,
  Cpu,
  HardDrive,
  MemoryStick,
  Monitor,
  Package,
  RefreshCw,
  SlidersHorizontal,
} from "lucide-react";
import type {
  CatalogBundle,
  HardwareInfo,
  HistoryEntry,
  NavPageId,
  PreflightReport,
  PresetItem,
} from "../types/contracts";
import { GlassCard } from "../components/GlassCard";
import { StatusBadge } from "../components/StatusBadge";
import { RingGauge } from "../components/charts/RingGauge";
import {
  CategoryBarChart,
  type CategoryBarDatum,
} from "../components/charts/CategoryBarChart";
import { HistoryActivityChart } from "../components/charts/HistoryActivityChart";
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

export function OverviewPage({
  report,
  catalog,
  hardware,
  hardwareLoading,
  installedAppsCount,
  appliedTweaksCount,
  installedAppsMap,
  historyEntries = [],
  onRefreshAll,
  onNavigate,
  onApplyPreset,
}: OverviewPageProps) {
  const totalApps = catalog.apps.length;
  const totalTweaks = catalog.tweaks.length;

  const appPct = totalApps > 0 ? Math.round((installedAppsCount / totalApps) * 100) : 0;
  const tweakPct = totalTweaks > 0 ? Math.round((appliedTweaksCount / totalTweaks) * 100) : 0;

  const diskTotal = hardware?.diskTotalGb ?? 0;
  const diskFree = hardware?.diskFreeGb ?? 0;
  const diskUsed = Math.max(0, diskTotal - diskFree);
  const diskUsedPct = diskTotal > 0 ? Math.round((diskUsed / diskTotal) * 100) : 0;

  // Readiness blends preflight signals + disk headroom + app/tweak coverage
  const readiness = useMemo(() => {
    let score = 0;
    if (report?.osSupported ?? true) score += 25;
    if (report?.isAdmin) score += 20;
    if (report?.wingetInstalled) score += 20;
    if (report?.catalogReachable ?? true) score += 10;
    if (diskTotal > 0) {
      if (diskUsedPct < 80) score += 10;
      else if (diskUsedPct < 90) score += 5;
    } else {
      score += 5;
    }
    const coverageBoost = Math.round(((appPct + tweakPct) / 200) * 15);
    score += coverageBoost;
    return Math.min(100, Math.max(0, score));
  }, [report, diskTotal, diskUsedPct, appPct, tweakPct]);

  const readinessTone =
    readiness >= 80 ? "success" : readiness >= 55 ? "warning" : "error";

  const osLabel = useMemo(() => {
    const raw = report?.osName || hardware?.osName || "Windows";
    if (raw.includes("11")) return "Win 11";
    if (raw.includes("10")) return "Win 10";
    return raw;
  }, [report?.osName, hardware?.osName]);

  const categoryData = useMemo<CategoryBarDatum[]>(() => {
    const counts = new Map<string, { installed: number; total: number }>();
    for (const app of catalog.apps) {
      const entry = counts.get(app.category) ?? { installed: 0, total: 0 };
      entry.total += 1;
      if (installedAppsMap && installedAppsMap[app.id]) {
        entry.installed += 1;
      }
      counts.set(app.category, entry);
    }

    const items = Array.from(counts.entries()).map(([label, stat]) => ({
      id: label,
      label,
      value: stat.installed,
      total: stat.total,
    }));

    // Fallback when per-app map is absent: allocate proportionally so chart remains legible
    if (!installedAppsMap && installedAppsCount > 0 && totalApps > 0) {
      let remaining = installedAppsCount;
      for (const item of items) {
        const share = Math.min(
          item.total,
          remaining,
          Math.round((item.total / totalApps) * installedAppsCount)
        );
        item.value = share;
        remaining -= share;
      }
    }

    return items.sort((a, b) => b.total - a.total).slice(0, 6);
  }, [catalog.apps, installedAppsMap, installedAppsCount, totalApps]);

  const gpuPrimary =
    hardware?.gpus?.[0]?.name || (hardwareLoading ? "Đang quét..." : "—");
  const cpuShort = hardware?.cpuName || (hardwareLoading ? "Đang quét..." : "—");
  const ramShort = hardware
    ? `${hardware.ramTotalGb.toFixed(0)} GB`
    : hardwareLoading
      ? "Đang quét..."
      : "—";
  const diskShort =
    diskTotal > 0
      ? `${diskFree.toFixed(0)} / ${diskTotal.toFixed(0)} GB`
      : hardwareLoading
        ? "Đang quét..."
        : "—";

  const hardwareChips = [
    { id: "cpu", label: "CPU", value: cpuShort, icon: Cpu },
    { id: "ram", label: "RAM", value: ramShort, icon: MemoryStick },
    { id: "gpu", label: "GPU", value: gpuPrimary, icon: Monitor },
    { id: "disk", label: "Ổ đĩa", value: diskShort, icon: HardDrive },
  ];

  return (
    <div className="space-y-4 max-w-6xl">
      {/* Compact Header */}
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          <h1 className="text-[22px] font-semibold tracking-tight mr-1">Tổng quan</h1>
          <StatusBadge
            tone="neutral"
            label={osLabel}
            withDot={false}
          />
          <StatusBadge
            tone={report?.isAdmin ? "success" : "warning"}
            label="Admin"
          />
          <StatusBadge
            tone={report?.wingetInstalled ? "success" : "warning"}
            label="Winget"
          />
        </div>

        <button
          type="button"
          className="btn-secondary !h-8 !w-8 !px-0 shrink-0"
          onClick={onRefreshAll}
          title="Làm mới"
          aria-label="Làm mới"
        >
          <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.75} />
        </button>
      </header>

      {/* Bento Row 1: Readiness + App Ring + Tweak Ring + Disk Meter */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3.5">
        <GlassCard className="p-5 sm:col-span-2 lg:col-span-4 flex items-center justify-center">
          <RingGauge
            value={readiness}
            unit="%"
            label="Độ sẵn sàng"
            meta={`v${catalog.manifest.version}`}
            size={152}
            strokeWidth={11}
            tone={readinessTone}
            variant="hero"
          />
        </GlassCard>

        <GlassCard
          interactive
          className="p-4 lg:col-span-2 flex items-center justify-center"
          onClick={() => onNavigate("apps")}
        >
          <RingGauge
            value={appPct}
            unit="%"
            label="Phần mềm"
            meta={`${installedAppsCount}/${totalApps}`}
            size={104}
            strokeWidth={8}
            tone="neutral"
          />
        </GlassCard>

        <GlassCard
          interactive
          className="p-4 lg:col-span-2 flex items-center justify-center"
          onClick={() => onNavigate("tweaks")}
        >
          <RingGauge
            value={tweakPct}
            unit="%"
            label="Tối ưu"
            meta={`${appliedTweaksCount}/${totalTweaks}`}
            size={104}
            strokeWidth={8}
            tone={appliedTweaksCount > 0 ? "success" : "neutral"}
          />
        </GlassCard>

        <GlassCard className="p-5 sm:col-span-2 lg:col-span-4 flex flex-col justify-between">
          <StorageMeter
            usedGb={diskUsed}
            freeGb={diskFree}
            totalGb={diskTotal}
            loading={hardwareLoading}
          />
        </GlassCard>
      </section>

      {/* Bento Row 2: Category Distribution + History Activity */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-3.5">
        <GlassCard className="p-5 lg:col-span-7 flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Package className="h-4 w-4 text-[var(--text-secondary)] shrink-0" strokeWidth={1.75} />
              <h2 className="text-[14px] font-semibold truncate">
                Phân bổ phần mềm
              </h2>
            </div>
            <button
              type="button"
              className="btn-ghost !h-7 !px-2 !text-[12px] shrink-0"
              onClick={() => onNavigate("apps")}
            >
              <span>Danh sách</span>
              <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} />
            </button>
          </div>
          <CategoryBarChart
            data={categoryData}
            unitLabel="ứng dụng"
            emptyLabel="Chưa có phần mềm"
          />
        </GlassCard>

        <GlassCard className="p-5 lg:col-span-5 flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <SlidersHorizontal className="h-4 w-4 text-[var(--text-secondary)] shrink-0" strokeWidth={1.75} />
              <h2 className="text-[14px] font-semibold truncate">
                Hoạt động gần đây
              </h2>
            </div>
            <button
              type="button"
              className="btn-ghost !h-7 !px-2 !text-[12px] shrink-0"
              onClick={() => onNavigate("history")}
            >
              <span>Lịch sử</span>
              <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} />
            </button>
          </div>
          <HistoryActivityChart entries={historyEntries} className="flex-1" />
        </GlassCard>
      </section>

      {/* Bento Row 3: Quick Hardware Chips */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {hardwareChips.map((chip) => {
          const Icon = chip.icon;
          return (
            <GlassCard
              key={chip.id}
              className="px-3.5 py-3 flex items-center gap-3 min-w-0"
            >
              <div className="h-8 w-8 rounded-lg flex items-center justify-center shrink-0 bg-[var(--surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">
                <Icon className="h-4 w-4" strokeWidth={1.75} />
              </div>
              <div className="min-w-0">
                <div className="text-[11px] font-medium text-[var(--text-tertiary)]">
                  {chip.label}
                </div>
                <div
                  className="text-[12.5px] font-semibold text-[var(--text-primary)] truncate tabular-nums"
                  title={chip.value}
                >
                  {chip.value}
                </div>
              </div>
            </GlassCard>
          );
        })}
      </section>

      {/* Bento Row 3b: Compact Quick Presets */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-[14px] font-semibold">Preset nhanh</h2>
          <button
            type="button"
            className="btn-ghost !h-7 !px-2 !text-[12px]"
            onClick={() => onNavigate("presets")}
          >
            <span>Tất cả</span>
            <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {catalog.presets.slice(0, 4).map((preset) => (
            <GlassCard
              key={preset.id}
              className="px-3.5 py-3 flex items-center justify-between gap-2.5 min-w-0"
            >
              <div className="min-w-0 space-y-1">
                <div className="text-[13px] font-semibold truncate text-[var(--text-primary)]">
                  {preset.name}
                </div>
                <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-tertiary)] tabular-nums">
                  <span>{preset.appIds.length} app</span>
                  <span>·</span>
                  <span>{preset.tweakIds.length} tối ưu</span>
                  <span>·</span>
                  <span>{preset.runtimeIds.length} RT</span>
                </div>
              </div>
              <button
                type="button"
                className="btn-secondary !h-7 !px-2.5 !text-[11.5px] shrink-0"
                onClick={() => onApplyPreset(preset)}
              >
                Áp dụng
              </button>
            </GlassCard>
          ))}
        </div>
      </section>
    </div>
  );
}
