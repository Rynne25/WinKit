export interface AppConfig {
  appName: string;
  version: string;
  catalogBaseUrl: string;
  catalogTimeoutSeconds: number;
  configSource?: string;
  vaultApiUrl?: string;
}

export interface PreflightReport {
  osSupported: boolean;
  osName: string;
  osVersion: string;
  osBuild: number;
  isAdmin: boolean;
  wingetInstalled: boolean;
  wingetVersion?: string;
  catalogReachable: boolean;
  catalogUrl: string;
  catalogError?: string;
  ready: boolean;
}

export interface CatalogManifest {
  version: string;
  updatedAt: string;
  files: Record<string, string>;
}

export interface AppItem {
  id: string;
  name: string;
  summary: string;
  category: string;
  wingetId: string;
  iconUrl?: string;
  downloadUrl?: string;
  silentArgs?: string;
  officeProfile?: string;
}

export type TweakRisk = "safe" | "advanced" | "caution";
export type TweakKind = "registry" | "appx" | "power_plan" | "service";

export interface TweakItem {
  id: string;
  name: string;
  summary: string;
  category: string;
  risk: TweakRisk;
  kind: TweakKind;
  target: string;
  applyValue: string;
  defaultValue: string;
  rebootRequired: boolean;
}

export interface RuntimeItem {
  id: string;
  name: string;
  summary: string;
  category: string;
  wingetId?: string;
  downloadUrl?: string;
  silentArgs?: string;
  vendor?: "nvidia" | "amd" | "intel" | string;
  officialUrl?: string;
}

export type ToolAction =
  | "clean_temp"
  | "system_info"
  | "repair_windows_update"
  | "reset_network"
  | "backup_drivers"
  | "restore_drivers"
  | "activate_windows"
  | "activate_office"
  | "check_activation_status";

export interface ToolItem {
  id: string;
  name: string;
  summary: string;
  category: string;
  action: ToolAction;
  risk: TweakRisk;
}

export interface PresetItem {
  id: string;
  name: string;
  summary: string;
  appIds: string[];
  tweakIds: string[];
  runtimeIds: string[];
}

export interface CatalogBundle {
  manifest: CatalogManifest;
  apps: AppItem[];
  tweaks: TweakItem[];
  runtimes: RuntimeItem[];
  tools: ToolItem[];
  presets: PresetItem[];
  fetchedAt: string;
}

export interface GpuInfo {
  name: string;
  vendor: string;
  driverVersion?: string;
}

export interface HardwareInfo {
  cpuName: string;
  ramTotalGb: number;
  osName: string;
  osBuild: number;
  motherboard: string;
  diskSummary: string;
  diskFreeGb: number;
  diskTotalGb: number;
  gpus: GpuInfo[];
  matchedDriverVendors: string[];
}

export type JobKind = "app" | "tweak" | "runtime" | "tool" | "restore" | "winget";
export type JobStatus = "pending" | "running" | "success" | "warning" | "error" | "reverted";

export interface JobProgressEvent {
  jobId: string;
  itemId: string;
  itemName: string;
  kind: JobKind;
  status: JobStatus;
  percent: number;
  message: string;
  error?: string;
}

export interface HistoryEntry {
  id: string;
  timestamp: string;
  kind: JobKind;
  itemId: string;
  itemName: string;
  status: JobStatus;
  message: string;
  canRevert: boolean;
  reverted: boolean;
  technicalDetail?: string;
}

export interface ActionResult {
  success: boolean;
  message: string;
  detail?: string;
  path?: string;
}

export interface JobItemResult {
  itemId: string;
  itemName: string;
  status: JobStatus;
  message: string;
  error?: string;
}

export interface JobBatchResult {
  jobId: string;
  succeeded: number;
  failed: number;
  warnings: number;
  results: JobItemResult[];
  restorePointCreated?: boolean;
  restorePointMessage?: string;
}

export interface ToolDetail {
  label: string;
  value: string;
}

export interface ToolResult {
  success: boolean;
  message: string;
  freedBytes?: number;
  outputPath?: string;
  details: ToolDetail[];
}

export type NavPageId =
  | "overview"
  | "apps"
  | "tweaks"
  | "runtimes"
  | "tools"
  | "presets"
  | "vault"
  | "history";
