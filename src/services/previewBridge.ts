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
import type { VaultMode } from "../types/vault";

import rawConfig from "../../config.json";
import rawManifest from "../../catalog/manifest.json";
import rawApps from "../../catalog/apps.json";
import rawTweaks from "../../catalog/tweaks.json";
import rawRuntimes from "../../catalog/runtimes.json";
import rawTools from "../../catalog/tools.json";
import rawPresets from "../../catalog/presets.json";

const MOCK_CATALOG: CatalogBundle = {
  manifest: rawManifest as CatalogBundle["manifest"],
  apps: rawApps as AppItem[],
  tweaks: rawTweaks as TweakItem[],
  runtimes: rawRuntimes as RuntimeItem[],
  tools: rawTools as ToolItem[],
  presets: rawPresets as PresetItem[],
  fetchedAt: new Date().toISOString(),
};

const MOCK_HARDWARE: HardwareInfo = {
  cpuName: "Intel Core i5-12400F (6 nhân / 12 luồng)",
  ramTotalGb: 16,
  osName: "Windows 11 Pro",
  osBuild: 26100,
  motherboard: "ASUS PRIME B660M-A D4",
  diskSummary: "NVMe SSD 512 GB",
  diskFreeGb: 214,
  diskTotalGb: 476,
  gpus: [
    {
      name: "NVIDIA GeForce RTX 3060",
      vendor: "nvidia",
      driverVersion: "32.0.15.6636",
    },
  ],
  matchedDriverVendors: ["nvidia"],
};

const MOCK_HISTORY: HistoryEntry[] = [
  {
    id: "hist-1",
    timestamp: new Date(Date.now() - 1000 * 60 * 12).toISOString(),
    kind: "tweak",
    itemId: MOCK_CATALOG.tweaks[0]?.id ?? "tweak-1",
    itemName: MOCK_CATALOG.tweaks[0]?.name ?? "Menu chuột phải cổ điển",
    status: "success",
    message: "Đã áp dụng tối ưu thành công và lưu điểm khôi phục.",
    canRevert: true,
    reverted: false,
  },
  {
    id: "hist-2",
    timestamp: new Date(Date.now() - 1000 * 60 * 24).toISOString(),
    kind: "app",
    itemId: MOCK_CATALOG.apps[0]?.id ?? "app-1",
    itemName: MOCK_CATALOG.apps[0]?.name ?? "Google Chrome",
    status: "success",
    message: "Đã cài đặt hoàn tất qua Winget.",
    canRevert: false,
    reverted: false,
  },
  {
    id: "hist-3",
    timestamp: new Date(Date.now() - 1000 * 60 * 38).toISOString(),
    kind: "tool",
    itemId: MOCK_CATALOG.tools[0]?.id ?? "tool-1",
    itemName: MOCK_CATALOG.tools[0]?.name ?? "Dọn dẹp tệp rác tạm",
    status: "warning",
    message: "Đã dọn 1,4 GB. Một vài tệp đang mở bởi hệ thống nên được bỏ qua.",
    canRevert: false,
    reverted: false,
  },
];

let previewProgressListener: ((event: JobProgressEvent) => void) | null = null;

const mockTweakStateMap = new Map<string, boolean>();
let mockTweakStateInitialized = false;

function ensureMockTweakStates(tweaks: TweakItem[]) {
  if (mockTweakStateInitialized) return;
  mockTweakStateInitialized = true;
  tweaks.forEach((t, idx) => {
    mockTweakStateMap.set(t.id, idx === 0 || idx === 3);
  });
}

export function getPreviewJobSeed(): JobProgressEvent[] {
  return [
    {
      jobId: "preview-batch-1",
      itemId: MOCK_CATALOG.apps[0]?.id ?? "chrome",
      itemName: MOCK_CATALOG.apps[0]?.name ?? "Google Chrome",
      kind: "app",
      status: "success",
      percent: 100,
      message: "Đã cài đặt hoàn tất qua Winget.",
    },
    {
      jobId: "preview-batch-1",
      itemId: MOCK_CATALOG.apps[1]?.id ?? "firefox",
      itemName: MOCK_CATALOG.apps[1]?.name ?? "Mozilla Firefox",
      kind: "app",
      status: "running",
      percent: 64,
      message: "Đang tải gói cài đặt (42,6 / 66,4 MB)...",
    },
    {
      jobId: "preview-batch-1",
      itemId: MOCK_CATALOG.tweaks[0]?.id ?? "tweak-1",
      itemName: MOCK_CATALOG.tweaks[0]?.name ?? "Tắt gợi ý quảng cáo",
      kind: "tweak",
      status: "pending",
      percent: 0,
      message: "Đang chờ tới lượt xử lý.",
    },
    {
      jobId: "preview-batch-1",
      itemId: MOCK_CATALOG.apps[4]?.id ?? "vscode",
      itemName: MOCK_CATALOG.apps[4]?.name ?? "Visual Studio Code",
      kind: "app",
      status: "error",
      percent: 100,
      message: "Tải thất bại do gián đoạn mạng tạm thời.",
      error: "Mã lỗi mạng tạm thời. Hãy thử chạy lại.",
    },
  ];
}

export function emitPreviewJobs(events: JobProgressEvent[]) {
  if (!previewProgressListener) return;
  for (const ev of events) {
    previewProgressListener(ev);
  }
}

function getPreviewParams() {
  if (typeof window === "undefined") {
    return {
      preflightMode: null as string | null,
      page: null as string | null,
      drawer: false,
      modal: false,
      vaultMode: null as VaultMode | null,
      hasLocalVault: null as boolean | null,
    };
  }
  const sp = new URLSearchParams(window.location.search);
  const rawVaultMode = sp.get("vaultMode");
  const rawHasLocal = sp.get("hasLocalVault");
  return {
    preflightMode: sp.get("preflight"),
    page: sp.get("page"),
    drawer: sp.get("drawer") === "1",
    modal: sp.get("modal") === "1",
    vaultMode:
      rawVaultMode === "local" || rawVaultMode === "remote"
        ? (rawVaultMode as VaultMode)
        : null,
    hasLocalVault:
      rawHasLocal === "1" || rawHasLocal === "true"
        ? true
        : rawHasLocal === "0" || rawHasLocal === "false"
        ? false
        : null,
  };
}

function buildMockPreflight(): PreflightReport {
  const { preflightMode } = getPreviewParams();
  const base: PreflightReport = {
    osSupported: true,
    osName: "Windows 11 Pro",
    osVersion: "24H2",
    osBuild: 26100,
    isAdmin: true,
    wingetInstalled: true,
    wingetVersion: "v1.30.320",
    catalogReachable: true,
    catalogUrl: (rawConfig as AppConfig).catalogBaseUrl,
    ready: true,
  };
  if (preflightMode === "offline") {
    return {
      ...base,
      catalogReachable: false,
      catalogError: "Không thể kết nối tới kho danh mục trực tuyến. Vui lòng kiểm tra Internet rồi thử lại.",
      ready: false,
    };
  }
  if (preflightMode === "nowinget") {
    return {
      ...base,
      wingetInstalled: false,
      wingetVersion: undefined,
      ready: false,
    };
  }
  return base;
}

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export const previewBridge = {
  getParams: getPreviewParams,
  getVaultPreviewDefaults(): { mode: VaultMode; hasLocalVault: boolean } {
    const p = getPreviewParams();
    return {
      mode: p.vaultMode ?? "remote",
      hasLocalVault: p.hasLocalVault ?? false,
    };
  },
  setListener(handler: ((event: JobProgressEvent) => void) | null) {
    previewProgressListener = handler;
  },
  async getConfig(): Promise<AppConfig> {
    await delay(60);
    return { ...(rawConfig as AppConfig), configSource: "preview-local-catalog" };
  },
  async checkPreflight(): Promise<PreflightReport> {
    await delay(80);
    return buildMockPreflight();
  },
  async installWinget(): Promise<ActionResult> {
    await delay(400);
    return { success: true, message: "[Xem trước] Đã mô phỏng cài đặt Winget." };
  },
  async fetchCatalog(): Promise<CatalogBundle> {
    await delay(90);
    return MOCK_CATALOG;
  },
  async getInstalledAppsStatus(apps: AppItem[]): Promise<Record<string, boolean>> {
    await delay(50);
    const out: Record<string, boolean> = {};
    apps.forEach((a, idx) => {
      out[a.id] = idx % 4 === 0;
    });
    return out;
  },
  async runAppInstalls(apps: AppItem[]): Promise<JobBatchResult> {
    const jobId = `preview-app-${Date.now()}`;
    for (const app of apps) {
      emitPreviewJobs([
        {
          jobId,
          itemId: app.id,
          itemName: app.name,
          kind: "app",
          status: "running",
          percent: 45,
          message: "Đang tải và cài đặt (xem trước)...",
        },
      ]);
    }
    await delay(450);
    const results = apps.map((app) => ({
      itemId: app.id,
      itemName: app.name,
      status: "success" as const,
      message: "Hoàn tất (chế độ xem trước).",
    }));
    emitPreviewJobs(
      results.map((r) => ({
        jobId,
        itemId: r.itemId,
        itemName: r.itemName,
        kind: "app" as const,
        status: r.status,
        percent: 100,
        message: r.message,
      }))
    );
    return { jobId, succeeded: results.length, failed: 0, warnings: 0, results };
  },
  async getTweakStates(tweaks: TweakItem[]): Promise<Record<string, boolean>> {
    await delay(50);
    ensureMockTweakStates(tweaks);
    const out: Record<string, boolean> = {};
    tweaks.forEach((t) => {
      out[t.id] = mockTweakStateMap.get(t.id) ?? false;
    });
    return out;
  },
  async runTweaks(tweaks: TweakItem[], createRestorePoint: boolean): Promise<JobBatchResult> {
    const jobId = `preview-tweak-${Date.now()}`;
    await delay(300);
    tweaks.forEach((t) => {
      mockTweakStateMap.set(t.id, true);
    });
    const results = tweaks.map((t) => ({
      itemId: t.id,
      itemName: t.name,
      status: "success" as const,
      message: "Đã áp dụng (chế độ xem trước).",
    }));
    emitPreviewJobs(
      results.map((r) => ({
        jobId,
        itemId: r.itemId,
        itemName: r.itemName,
        kind: "tweak" as const,
        status: r.status,
        percent: 100,
        message: r.message,
      }))
    );
    return {
      jobId,
      succeeded: results.length,
      failed: 0,
      warnings: 0,
      results,
      restorePointCreated: createRestorePoint,
      restorePointMessage: createRestorePoint
        ? "Đã tạo điểm khôi phục (mô phỏng)."
        : undefined,
    };
  },
  async revertTweak(tweak: TweakItem): Promise<ActionResult> {
    await delay(200);
    mockTweakStateMap.set(tweak.id, false);
    return { success: true, message: `Đã hoàn tác "${tweak.name}" (chế độ xem trước).` };
  },
  async getDetectedHardware(): Promise<HardwareInfo> {
    await delay(70);
    return MOCK_HARDWARE;
  },
  async runRuntimes(runtimes: RuntimeItem[]): Promise<JobBatchResult> {
    const jobId = `preview-rt-${Date.now()}`;
    await delay(300);
    const results = runtimes.map((r) => ({
      itemId: r.id,
      itemName: r.name,
      status: "success" as const,
      message: "Đã cài đặt (chế độ xem trước).",
    }));
    return { jobId, succeeded: results.length, failed: 0, warnings: 0, results };
  },
  async runTool(tool: ToolItem): Promise<ToolResult> {
    await delay(350);
    if (tool.action === "check_activation_status") {
      return {
        success: true,
        message: "Đã kiểm tra trạng thái kích hoạt hệ thống và ứng dụng văn phòng.",
        details: [
          { label: "Trạng thái Windows", value: "Đã kích hoạt bản quyền số (HWID)" },
          { label: "Phiên bản Windows", value: "Windows 11 Pro (Channel: Retail)" },
          { label: "Trạng thái Office", value: "Đã kích hoạt giấy phép Volume / KMS" },
          { label: "Sản phẩm Office", value: "Microsoft 365 Apps for enterprise" },
        ],
      };
    }
    if (tool.action === "activate_windows") {
      return {
        success: true,
        message: "Kích hoạt bản quyền số Windows thành công.",
        details: [
          { label: "Phương thức", value: "Digital License (HWID)" },
          { label: "Trạng thái", value: "Vĩnh viễn (Permanent)" },
        ],
      };
    }
    if (tool.action === "activate_office") {
      return {
        success: true,
        message: "Kích hoạt bản quyền Office thành công.",
        details: [
          { label: "Phiên bản", value: "Microsoft 365 / Office Mondo" },
          { label: "Loại giấy phép", value: "Volume License (KMS Auto-Renew)" },
        ],
      };
    }
    return {
      success: true,
      message: `Đã hoàn tất "${tool.name}" (chế độ xem trước).`,
      freedBytes: tool.action === "clean_temp" ? 1_482_901_504 : undefined,
      details: [
        { label: "Phiên bản hệ điều hành", value: "Windows 11 Pro 24H2 (26100)" },
        { label: "Bộ nhớ còn trống", value: "214 GB / 476 GB" },
      ],
    };
  },
  async getHistory(): Promise<HistoryEntry[]> {
    await delay(50);
    return MOCK_HISTORY;
  },
  async createRestorePoint(): Promise<ActionResult> {
    await delay(300);
    return { success: true, message: "Đã tạo điểm khôi phục hệ thống (chế độ xem trước)." };
  },
  async exportPreset(preset: PresetItem): Promise<ActionResult> {
    return {
      success: true,
      message: `Đã xuất preset "${preset.name}" (mô phỏng).`,
      path: `C:\\Users\\Preview\\Downloads\\${preset.id}.json`,
    };
  },
  async importPreset(rawJson?: string): Promise<PresetItem> {
    if (!rawJson) {
      throw new Error("Không có dữ liệu JSON để nhập.");
    }
    return JSON.parse(rawJson) as PresetItem;
  },
};
