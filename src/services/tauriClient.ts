import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type {
  ActionResult,
  AppConfig,
  AppItem,
  CatalogBundle,
  HardwareInfo,
  HistoryEntry,
  JobBatchResult,
  JobProgressEvent,
  PreflightReport,
  PresetItem,
  RuntimeItem,
  ToolItem,
  ToolResult,
  TweakItem,
} from "../types/contracts";

const USE_PREVIEW_BRIDGE = import.meta.env.MODE === "preview";

async function loadPreviewBridge() {
  const mod = await import("./previewBridge");
  return mod.previewBridge;
}

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export function isPreviewMode(): boolean {
  return USE_PREVIEW_BRIDGE && !isTauriRuntime();
}

function formatInvokeError(err: unknown): string {
  if (typeof err === "string" && err.trim().length > 0) {
    return err;
  }
  if (err instanceof Error && err.message.trim().length > 0) {
    return err.message;
  }
  return "Không thể hoàn tất thao tác. Vui lòng kiểm tra lại môi trường hệ thống.";
}

async function callCommand<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  if (!isTauriRuntime()) {
    throw new Error(
      "Ứng dụng cần chạy trong cửa sổ desktop WinKit để truy cập hệ thống Windows."
    );
  }
  try {
    return await invoke<T>(command, args);
  } catch (err) {
    throw new Error(formatInvokeError(err));
  }
}

export const tauriClient = {
  getConfig: async () =>
    isPreviewMode()
      ? (await loadPreviewBridge()).getConfig()
      : callCommand<AppConfig>("get_config"),

  checkPreflight: async () =>
    isPreviewMode()
      ? (await loadPreviewBridge()).checkPreflight()
      : callCommand<PreflightReport>("check_preflight"),

  installWinget: async () =>
    isPreviewMode()
      ? (await loadPreviewBridge()).installWinget()
      : callCommand<ActionResult>("install_winget"),

  fetchCatalog: async () =>
    isPreviewMode()
      ? (await loadPreviewBridge()).fetchCatalog()
      : callCommand<CatalogBundle>("fetch_catalog"),

  getInstalledAppsStatus: async (apps: AppItem[]) =>
    isPreviewMode()
      ? (await loadPreviewBridge()).getInstalledAppsStatus(apps)
      : callCommand<Record<string, boolean>>("get_installed_apps_status", { apps }),

  runAppInstalls: async (apps: AppItem[]) =>
    isPreviewMode()
      ? (await loadPreviewBridge()).runAppInstalls(apps)
      : callCommand<JobBatchResult>("run_app_installs", { apps }),

  getTweakStates: async (tweaks: TweakItem[]) =>
    isPreviewMode()
      ? (await loadPreviewBridge()).getTweakStates(tweaks)
      : callCommand<Record<string, boolean>>("get_tweak_states", { tweaks }),

  runTweaks: async (tweaks: TweakItem[], createRestorePoint: boolean) =>
    isPreviewMode()
      ? (await loadPreviewBridge()).runTweaks(tweaks, createRestorePoint)
      : callCommand<JobBatchResult>("run_tweaks", { tweaks, createRestorePoint }),

  revertTweak: async (tweak: TweakItem) =>
    isPreviewMode()
      ? (await loadPreviewBridge()).revertTweak(tweak)
      : callCommand<ActionResult>("revert_tweak", { tweak }),

  getDetectedHardware: async () =>
    isPreviewMode()
      ? (await loadPreviewBridge()).getDetectedHardware()
      : callCommand<HardwareInfo>("get_detected_hardware"),

  runRuntimes: async (runtimes: RuntimeItem[]) =>
    isPreviewMode()
      ? (await loadPreviewBridge()).runRuntimes(runtimes)
      : callCommand<JobBatchResult>("run_runtimes", { runtimes }),

  runTool: async (tool: ToolItem, targetPath?: string) =>
    isPreviewMode()
      ? (await loadPreviewBridge()).runTool(tool)
      : callCommand<ToolResult>("run_tool", { tool, targetPath }),

  getHistory: async () =>
    isPreviewMode()
      ? (await loadPreviewBridge()).getHistory()
      : callCommand<HistoryEntry[]>("get_history"),

  createRestorePoint: async (description?: string) =>
    isPreviewMode()
      ? (await loadPreviewBridge()).createRestorePoint()
      : callCommand<ActionResult>("create_restore_point", { description }),

  exportPreset: async (preset: PresetItem, outputPath?: string) =>
    isPreviewMode()
      ? (await loadPreviewBridge()).exportPreset(preset)
      : callCommand<ActionResult>("export_preset", { preset, outputPath }),

  importPreset: async (rawJson?: string, filePath?: string) =>
    isPreviewMode()
      ? (await loadPreviewBridge()).importPreset(rawJson)
      : callCommand<PresetItem>("import_preset", { rawJson, filePath }),

  listenJobProgress: async (
    handler: (event: JobProgressEvent) => void
  ): Promise<UnlistenFn> => {
    if (isPreviewMode()) {
      const bridge = await loadPreviewBridge();
      bridge.setListener(handler);
      return () => bridge.setListener(null);
    }
    if (!isTauriRuntime()) {
      return () => {};
    }
    return listen<JobProgressEvent>("job-progress", (e) => {
      handler(e.payload);
    });
  },
};
