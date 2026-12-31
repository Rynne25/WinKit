import { useCallback, useState } from "react";
import { tauriClient } from "../services/tauriClient";
import type {
  AppItem,
  CatalogBundle,
  PresetItem,
  RuntimeItem,
  ToolItem,
  TweakItem,
} from "../types/contracts";
import type { useJobStream } from "./useJobStream";

const CUSTOM_PRESETS_KEY = "winkit_custom_presets_v1";

function loadCustomPresets(): PresetItem[] {
  try {
    const raw = localStorage.getItem(CUSTOM_PRESETS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function useCustomPresets() {
  const [customPresets, setCustomPresets] = useState<PresetItem[]>(loadCustomPresets);

  const saveCustomPreset = useCallback((preset: PresetItem) => {
    setCustomPresets((prev) => {
      const next = [preset, ...prev.filter((p) => p.id !== preset.id)];
      try {
        localStorage.setItem(CUSTOM_PRESETS_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage quota errors gracefully.
      }
      return next;
    });
  }, []);

  const deleteCustomPreset = useCallback((id: string) => {
    setCustomPresets((prev) => {
      const next = prev.filter((p) => p.id !== id);
      try {
        localStorage.setItem(CUSTOM_PRESETS_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage quota errors gracefully.
      }
      return next;
    });
  }, []);

  return { customPresets, saveCustomPreset, deleteCustomPreset };
}

interface UseActionRunnerParams {
  jobs: ReturnType<typeof useJobStream>;
  catalog: CatalogBundle | null;
  refreshStatuses: (bundle: CatalogBundle) => Promise<void>;
  loadHistory: () => Promise<void>;
  clearApps: () => void;
  clearTweaks: () => void;
  clearRuntimes: () => void;
}

export function useActionRunner({
  jobs,
  catalog,
  refreshStatuses,
  loadHistory,
  clearApps,
  clearTweaks,
  clearRuntimes,
}: UseActionRunnerParams) {
  const [busyAction, setBusyAction] = useState<"apps" | "tweaks" | "runtimes" | null>(null);

  const installApps = useCallback(
    async (items: AppItem[]) => {
      setBusyAction("apps");
      jobs.expandDrawer();
      try {
        await tauriClient.runAppInstalls(items);
        clearApps();
        if (catalog) void refreshStatuses(catalog);
        void loadHistory();
      } catch (err) {
        jobs.pushManualEvent({
          jobId: `err-apps-${Date.now()}`,
          itemId: "batch-apps",
          itemName: "Cài đặt phần mềm",
          kind: "app",
          status: "error",
          percent: 100,
          message: "Không thể hoàn tất cài đặt phần mềm.",
          error: err instanceof Error ? err.message : "Đã xảy ra lỗi không xác định.",
        });
      } finally {
        setBusyAction(null);
      }
    },
    [jobs, clearApps, catalog, refreshStatuses, loadHistory]
  );

  const applyTweaks = useCallback(
    async (batch: TweakItem[], createRestorePoint: boolean) => {
      setBusyAction("tweaks");
      jobs.expandDrawer();
      try {
        await tauriClient.runTweaks(batch, createRestorePoint);
        clearTweaks();
        if (catalog) void refreshStatuses(catalog);
        void loadHistory();
      } catch (err) {
        jobs.pushManualEvent({
          jobId: `err-tweaks-${Date.now()}`,
          itemId: "batch-tweaks",
          itemName: "Áp dụng tối ưu",
          kind: "tweak",
          status: "error",
          percent: 100,
          message: "Không thể hoàn tất áp dụng tối ưu.",
          error: err instanceof Error ? err.message : "Đã xảy ra lỗi không xác định.",
        });
      } finally {
        setBusyAction(null);
      }
    },
    [jobs, clearTweaks, catalog, refreshStatuses, loadHistory]
  );

  const installRuntimes = useCallback(
    async (items: RuntimeItem[]) => {
      setBusyAction("runtimes");
      jobs.expandDrawer();
      try {
        await tauriClient.runRuntimes(items);
        clearRuntimes();
        void loadHistory();
      } catch (err) {
        jobs.pushManualEvent({
          jobId: `err-rt-${Date.now()}`,
          itemId: "batch-runtimes",
          itemName: "Cài đặt thư viện nền tảng",
          kind: "runtime",
          status: "error",
          percent: 100,
          message: "Không thể hoàn tất cài đặt thư viện.",
          error: err instanceof Error ? err.message : "Đã xảy ra lỗi không xác định.",
        });
      } finally {
        setBusyAction(null);
      }
    },
    [jobs, clearRuntimes, loadHistory]
  );

  const runTool = useCallback(
    async (tool: ToolItem, targetPath?: string) => {
      jobs.expandDrawer();
      const result = await tauriClient.runTool(tool, targetPath);
      void loadHistory();
      return result;
    },
    [jobs, loadHistory]
  );

  const revertTweak = useCallback(
    async (tweak: TweakItem) => {
      jobs.expandDrawer();
      try {
        const res = await tauriClient.revertTweak(tweak);
        jobs.pushManualEvent({
          jobId: `rev-${Date.now()}`,
          itemId: tweak.id,
          itemName: tweak.name,
          kind: "tweak",
          status: res.success ? "reverted" : "error",
          percent: 100,
          message: res.message,
        });
        if (catalog) void refreshStatuses(catalog);
        void loadHistory();
      } catch (err) {
        jobs.pushManualEvent({
          jobId: `rev-err-${Date.now()}`,
          itemId: tweak.id,
          itemName: tweak.name,
          kind: "tweak",
          status: "error",
          percent: 100,
          message: "Không thể hoàn tác mục tối ưu này.",
          error: err instanceof Error ? err.message : "Đã xảy ra lỗi.",
        });
      }
    },
    [jobs, catalog, refreshStatuses, loadHistory]
  );

  const createRestorePoint = useCallback(async () => {
    jobs.expandDrawer();
    const jobId = `rp-${Date.now()}`;
    jobs.pushManualEvent({
      jobId,
      itemId: "restore-point",
      itemName: "Điểm khôi phục hệ thống",
      kind: "restore",
      status: "running",
      percent: 35,
      message: "Đang tạo điểm khôi phục an toàn trên Windows...",
    });
    try {
      const res = await tauriClient.createRestorePoint("WinKit - Điểm khôi phục thủ công");
      jobs.pushManualEvent({
        jobId,
        itemId: "restore-point",
        itemName: "Điểm khôi phục hệ thống",
        kind: "restore",
        status: res.success ? "success" : "error",
        percent: 100,
        message: res.message,
      });
      void loadHistory();
    } catch (err) {
      jobs.pushManualEvent({
        jobId,
        itemId: "restore-point",
        itemName: "Điểm khôi phục hệ thống",
        kind: "restore",
        status: "error",
        percent: 100,
        message: "Không thể tạo điểm khôi phục.",
        error: err instanceof Error ? err.message : "Đã xảy ra lỗi.",
      });
    }
  }, [jobs, loadHistory]);

  return {
    busyAction,
    installApps,
    applyTweaks,
    installRuntimes,
    runTool,
    revertTweak,
    createRestorePoint,
  };
}
