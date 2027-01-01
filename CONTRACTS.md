# WinKit IPC Contracts

Shared contract between the Rust backend (`src-tauri/src/`) and TypeScript frontend (`src/`).
All JSON fields use `camelCase`. All errors returned from Tauri commands are `String` messages written in concise Vietnamese suitable for displaying to the user.

## Module Ownership

- `@scaffold`: `package.json`, `vite.config.ts`, `tsconfig*.json`, `index.html`, `config.json`, `catalog/*.json`, `CONTRACTS.md`, `README.md`, `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`, `src-tauri/build.rs`, `src-tauri/capabilities/default.json`, `src-tauri/icons/*`, `src-tauri/src/main.rs`, `src-tauri/src/lib.rs`, `src-tauri/src/models/*`, `src/vite-env.d.ts`
- `@backend-local`:
  - `src-tauri/src/services/local_vault_service.rs` (AES-256-GCM encrypted Offline Local Vault stored at `%LOCALAPPDATA%\WinKit\local-vault.enc`)
  - `src-tauri/src/services/vault_service.rs` (dual-mode `local` | `remote` routing)
  - `src-tauri/src/commands/vault_cmd.rs`
  - `src/types/vault.ts`, `src/services/vaultClient.ts`, `src/services/previewBridge.ts`
- `@backend-core`:
  - `src-tauri/src/services/mod.rs` (exports ALL services below)
  - `src-tauri/src/services/config_service.rs`
  - `src-tauri/src/services/catalog_service.rs`
  - `src-tauri/src/services/preflight_service.rs`
  - `src-tauri/src/services/office_service.rs`
  - `src-tauri/src/services/activation_service.rs`
  - `src-tauri/src/services/restore_point_service.rs`
  - `src-tauri/src/services/snapshot_store.rs`
  - `src-tauri/src/services/preset_service.rs`
  - `src-tauri/src/commands/mod.rs` (exports ALL command modules below)
  - `src-tauri/src/commands/preflight_cmd.rs`
  - `src-tauri/src/commands/catalog_cmd.rs`
  - `src-tauri/src/commands/history_cmd.rs`
  - `src-tauri/src/commands/preset_cmd.rs`
- `@backend-ops`:
  - `src-tauri/src/services/job_emitter.rs`
  - `src-tauri/src/services/winget_service.rs`
  - `src-tauri/src/services/registry_service.rs`
  - `src-tauri/src/services/tweak_service.rs`
  - `src-tauri/src/services/hardware_service.rs`
  - `src-tauri/src/services/tools_service.rs`
  - `src-tauri/src/commands/apps_cmd.rs`
  - `src-tauri/src/commands/tweaks_cmd.rs`
  - `src-tauri/src/commands/runtimes_cmd.rs`
  - `src-tauri/src/commands/tools_cmd.rs`
- `@frontend-ui`: everything else under `src/`

## Required `mod.rs` Exports (for `lib.rs` compatibility)

`src-tauri/src/services/mod.rs` MUST declare:
```rust
pub mod catalog_service;
pub mod config_service;
pub mod hardware_service;
pub mod job_emitter;
pub mod preflight_service;
pub mod preset_service;
pub mod registry_service;
pub mod restore_point_service;
pub mod snapshot_store;
pub mod tools_service;
pub mod tweak_service;
pub mod winget_service;
```

`src-tauri/src/commands/mod.rs` MUST declare:
```rust
pub mod apps_cmd;
pub mod catalog_cmd;
pub mod history_cmd;
pub mod preflight_cmd;
pub mod preset_cmd;
pub mod runtimes_cmd;
pub mod tools_cmd;
pub mod tweaks_cmd;
```

## Required Rust Command Signatures (`lib.rs` registers these exact names)

Note: Tauri v2 automatically converts Rust `snake_case` argument names to `camelCase` on the JS side during `invoke(cmd, args)`. Always pass `camelCase` keys from TypeScript as listed below.

| Command Name | Module | JS `invoke` Args | Rust Return Type |
|---|---|---|---|
| `get_config` | `commands::preflight_cmd` | `{}` | `Result<AppConfig, String>` |
| `check_preflight` | `commands::preflight_cmd` | `{}` | `Result<PreflightReport, String>` |
| `install_winget` | `commands::preflight_cmd` | `{}` | `Result<ActionResult, String>` |
| `fetch_catalog` | `commands::catalog_cmd` | `{}` | `Result<CatalogBundle, String>` |
| `get_installed_apps_status` | `commands::apps_cmd` | `{ appIds: string[] }` (optional; pass `apps: AppItem[]`) -> **Use `{ apps: AppItem[] }`** | `Result<Record<string, boolean>, String>` |
| `run_app_installs` | `commands::apps_cmd` | `{ apps: AppItem[] }` | `Result<JobBatchResult, String>` |
| `get_tweak_states` | `commands::tweaks_cmd` | `{ tweaks: TweakItem[] }` | `Result<Record<string, boolean>, String>` |
| `run_tweaks` | `commands::tweaks_cmd` | `{ tweaks: TweakItem[], createRestorePoint: boolean }` | `Result<JobBatchResult, String>` |
| `revert_tweak` | `commands::tweaks_cmd` | `{ tweak: TweakItem }` | `Result<ActionResult, String>` |
| `get_detected_hardware` | `commands::runtimes_cmd` | `{}` | `Result<HardwareInfo, String>` |
| `run_runtimes` | `commands::runtimes_cmd` | `{ runtimes: RuntimeItem[] }` | `Result<JobBatchResult, String>` |
| `run_tool` | `commands::tools_cmd` | `{ tool: ToolItem, targetPath?: string }` | `Result<ToolResult, String>` |
| `get_history` | `commands::history_cmd` | `{}` | `Result<HistoryEntry[], String>` |
| `create_restore_point` | `commands::history_cmd` | `{ description?: string }` | `Result<ActionResult, String>` |
| `export_preset` | `commands::preset_cmd` | `{ preset: PresetItem, outputPath?: string }` | `Result<ActionResult, String>` |
| `import_preset` | `commands::preset_cmd` | `{ rawJson?: string, filePath?: string }` | `Result<PresetItem, String>` |

Exact Rust parameter names matching the JS `camelCase` args above:
- `get_config()`
- `check_preflight()`
- `install_winget(app: tauri::AppHandle)`
- `fetch_catalog()`
- `get_installed_apps_status(apps: Vec<AppItem>)`
- `run_app_installs(app: tauri::AppHandle, apps: Vec<AppItem>)`
- `get_tweak_states(tweaks: Vec<TweakItem>)`
- `run_tweaks(app: tauri::AppHandle, tweaks: Vec<TweakItem>, create_restore_point: bool)`
- `revert_tweak(app: tauri::AppHandle, tweak: TweakItem)`
- `get_detected_hardware()`
- `run_runtimes(app: tauri::AppHandle, runtimes: Vec<RuntimeItem>)`
- `run_tool(app: tauri::AppHandle, tool: ToolItem, target_path: Option<String>)`
- `activate_windows(app: tauri::AppHandle)`
- `activate_office(app: tauri::AppHandle)`
- `check_activation_status(app: tauri::AppHandle)`
- `get_history()`
- `create_restore_point(description: Option<String>)`
- `export_preset(preset: PresetItem, output_path: Option<String>)`
- `import_preset(raw_json: Option<String>, file_path: Option<String>)`

## Event Contract

- Event name: `"job-progress"`
- Rust struct: `models::job::JobProgressEvent`
- TypeScript payload:
```ts
export type JobKind = "app" | "tweak" | "runtime" | "tool" | "restore" | "winget";
export type JobStatus = "pending" | "running" | "success" | "warning" | "error" | "reverted";

export interface JobProgressEvent {
  jobId: string;
  itemId: string;
  itemName: string;
  kind: JobKind;
  status: JobStatus;
  percent: number; // 0..100
  message: string;
  error?: string;
}
```

## Shared Data Shapes (matches `src-tauri/src/models/*`)

### `AppConfig`
```ts
{
  appName: string;
  version: string;
  catalogBaseUrl: string;
  catalogTimeoutSeconds: number;
  configSource?: string;
}
```

### `PreflightReport`
```ts
{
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
```

### `CatalogBundle`
```ts
{
  manifest: {
    version: string;
    updatedAt: string;
    files: Record<string, string>;
  };
  apps: AppItem[];
  tweaks: TweakItem[];
  runtimes: RuntimeItem[];
  tools: ToolItem[];
  presets: PresetItem[];
  fetchedAt: string;
}
```

### `AppItem`
```ts
{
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
```

### `TweakItem`
NOTE: Frontend MUST NEVER render `target`, `applyValue`, `defaultValue`, or `kind` to end users. Display ONLY `name`, `summary`, `category`, `risk`, `rebootRequired`.
```ts
{
  id: string;
  name: string;
  summary: string;
  category: string;
  risk: "safe" | "advanced" | "caution";
  kind: "registry" | "appx" | "power_plan" | "service";
  target: string;
  applyValue: string;
  defaultValue: string;
  rebootRequired: boolean;
}
```

### `RuntimeItem`
```ts
{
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
```

### `ToolItem`
```ts
{
  id: string;
  name: string;
  summary: string;
  category: string;
  action: "clean_temp" | "system_info" | "repair_windows_update" | "reset_network" | "backup_drivers" | "restore_drivers" | "activate_windows" | "activate_office" | "check_activation_status";
  risk: "safe" | "advanced" | "caution";
}
```

### `PresetItem`
```ts
{
  id: string;
  name: string;
  summary: string;
  appIds: string[];
  tweakIds: string[];
  runtimeIds: string[];
}
```

### `HardwareInfo`
```ts
{
  cpuName: string;
  ramTotalGb: number;
  osName: string;
  osBuild: number;
  motherboard: string;
  diskSummary: string;
  diskFreeGb: number;
  diskTotalGb: number;
  gpus: {
    name: string;
    vendor: string;
    driverVersion?: string;
  }[];
  matchedDriverVendors: string[];
}
```

### `HistoryEntry`
```ts
{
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
```

### `ActionResult` / `JobBatchResult` / `ToolResult`
```ts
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

export interface ToolResult {
  success: boolean;
  message: string;
  freedBytes?: number;
  outputPath?: string;
  details: { label: string; value: string }[];
}
```

## Snapshot Storage Format (for `@backend-core` <-> `@backend-ops`)

`TweakSnapshot` (in `src-tauri/src/models/history.rs`) stores the pre-change state for rollback:
- `tweak_id: String`
- `item_name: String`
- `kind: TweakKind`
- `target: String`
- `existed: bool`
- `previous_type: Option<String>` (e.g., `"REG_DWORD"`, `"REG_SZ"`)
- `previous_value: Option<String>`
- `captured_at: String`

Persisted in `%LOCALAPPDATA%\WinKit\snapshots.json` and `%LOCALAPPDATA%\WinKit\history.json` via atomic write (temp file + rename).

## 2FA Vault IPC Contract (`commands::vault_cmd` / `services::vault_service`)

Optional `AppConfig` field:
- `vaultApiUrl?: string` (in `config.json`, default `""`; must be empty or start with `https://` / `http://`; remote plain `http://` is rejected at login, allowing `https://` and loopback `http://localhost`, `http://127.0.0.1`, `http://[::1]`).

URL persistence (`%LOCALAPPDATA%\WinKit\vault_settings.json`):
- Stores ONLY `{ "apiUrl": "https://..." }` via atomic write (temp + rename). Never stores PIN or cookie.
- Resolution priority: `vault_settings.json` `apiUrl` (if non-empty) > `config.json` `vaultApiUrl`.
- Automatically updated on successful `vault_login` and preserved on `vault_logout`. `vault_save_api_url` updates or clears it (empty string clears the override).

Session storage:
- Remote mode: active cookie stays in RAM (`tauri::State<VaultState>`), and optional "Ghi nhớ phiên" persists `{ apiUrl, cookie }` in Windows Credential Manager (`WinKit/2FAVaultSession`, `CRED_TYPE_GENERIC`, `CRED_PERSIST_LOCAL_MACHINE`).
- Local mode (Community Offline Vault): encrypted vault file `%LOCALAPPDATA%\WinKit\local-vault.enc` (`WINKIT_LOCAL_VAULT_V1`, wrapping `vault_core::security::{encrypt_vault_archive, decrypt_vault_archive}` AES-256-GCM + PBKDF2-HMAC-SHA256) with optional Duress decoy archive; decrypted data stays in RAM while unlocked, and optional "Ghi nhớ phiên" persists the local PIN in Windows Credential Manager (`WinKit/2FAVaultLocalSession`, `CRED_TYPE_GENERIC`, `CRED_PERSIST_LOCAL_MACHINE`), never in plaintext JSON on disk.
- HTTP `401` on any authenticated Remote Vault request automatically clears the in-memory session cookie.
- `vault_change_pin` refreshes the stored cookie in RAM/Credential Manager (Remote mode) or re-encrypts `local-vault.enc` and updates `WinKit/2FAVaultLocalSession` if remembered (Local mode).
- `vault_get_status` / `vault_try_restore_session` / `vault_login` / `vault_logout` return `VaultSessionStatus`:
  `{ configuredUrl, activeUrl, authenticated, hasCookie, isDecoy, remembered, serverTime, sessionExpiresAt?, autoLockSeconds, mode, hasLocalVault }` where `mode: "local" | "remote"`.
- `autoLockSeconds` is synced best-effort from `GET /api/settings` on login/restore (Remote, non-decoy) or from `securityPrefs.autoLockMinutes` (Local, non-decoy), and updated on `vault_get_settings` / `vault_update_prefs`.
- Cloud-only commands in Local mode (`vault_create_share`, `vault_update_telegram`, `vault_test_telegram`, and `vault_consume_share` when `configuredUrl` is empty) return a clear Vietnamese error explaining Cloud Worker mode is required.

All 42 `vault_*` commands:

| Command Name | JS `invoke` Args | Rust Return Type |
|---|---|---|
| `vault_get_status` | `{}` | `Result<VaultSessionStatus, String>` |
| `vault_try_restore_session` | `{}` | `Result<VaultSessionStatus, String>` |
| `vault_login` | `{ apiUrl, pin, remember, mode? }` | `Result<VaultSessionStatus, String>` |
| `vault_logout` | `{ forgetRemembered }` | `Result<VaultSessionStatus, String>` |
| `vault_list_accounts` | `{ trash }` | `Result<serde_json::Value, String>` |
| `vault_refresh_totps` | `{ items, unixSeconds? }` | `Result<HashMap<String, TotpCodeDto>, String>` |
| `vault_create_account` | `{ account }` | `Result<serde_json::Value, String>` |
| `vault_update_account` | `{ id, account }` | `Result<serde_json::Value, String>` |
| `vault_delete_account` | `{ id, hard }` | `Result<serde_json::Value, String>` |
| `vault_restore_account` | `{ id }` | `Result<serde_json::Value, String>` |
| `vault_mark_checked` | `{ id }` | `Result<serde_json::Value, String>` |
| `vault_get_account_qr` | `{ id }` | `Result<serde_json::Value, String>` |
| `vault_list_spaces` | `{}` | `Result<Vec<Space>, String>` |
| `vault_create_space` | `{ input }` | `Result<Space, String>` |
| `vault_delete_space` | `{ id }` | `Result<serde_json::Value, String>` |
| `vault_generate_password` | `{ opts }` | `Result<GeneratedPasswordDto, String>` |
| `vault_parse_otpauth` | `{ uri }` | `Result<ParsedOtpAuthDto, String>` |
| `vault_build_otpauth_uri` | `{ email, secret, serviceType, otp }` | `Result<UriDto, String>` |
| `vault_export_archive` | `{ passphrase, includeTrash }` | `Result<ArchiveExportDto, String>` |
| `vault_decrypt_archive` | `{ archiveJson, passphrase }` | `Result<ArchiveDecryptDto, String>` |
| `vault_import_accounts` | `{ accounts }` | `Result<ImportResultDto, String>` |
| `vault_save_api_url` | `{ apiUrl }` | `Result<SaveApiUrlDto, String>` |
| `vault_change_pin` | `{ currentPin, newPin }` | `Result<serde_json::Value, String>` |
| `vault_get_account_versions` | `{ id }` | `Result<serde_json::Value, String>` |
| `vault_import_bulk` | `{ text, tags, spaceId?, replaceAll }` | `Result<serde_json::Value, String>` |
| `vault_bulk_action` | `{ ids, action }` | `Result<serde_json::Value, String>` |
| `vault_export_data` | `{ format, template?, passphrase?, ids? }` | `Result<serde_json::Value, String>` |
| `vault_get_health_report` | `{}` | `Result<serde_json::Value, String>` |
| `vault_get_duplicates` | `{}` | `Result<serde_json::Value, String>` |
| `vault_get_audit` | `{}` | `Result<serde_json::Value, String>` |
| `vault_list_snapshots` | `{}` | `Result<serde_json::Value, String>` |
| `vault_create_snapshot` | `{}` | `Result<serde_json::Value, String>` |
| `vault_delete_snapshot` | `{ id }` | `Result<serde_json::Value, String>` |
| `vault_create_share` | `{ input }` | `Result<serde_json::Value, String>` |
| `vault_consume_share` | `{ token }` | `Result<serde_json::Value, String>` |
| `vault_get_settings` | `{}` | `Result<serde_json::Value, String>` |
| `vault_update_prefs` | `{ prefs }` | `Result<serde_json::Value, String>` |
| `vault_update_duress` | `{ pin }` | `Result<serde_json::Value, String>` |
| `vault_update_telegram` | `{ config }` | `Result<serde_json::Value, String>` |
| `vault_test_telegram` | `{}` | `Result<serde_json::Value, String>` |
| `vault_decode_migration` | `{ uri }` | `Result<Vec<MigratedOtpEntryDto>, String>` |
| `vault_encode_migration` | `{ entries }` | `Result<UriDto, String>` |

`vault_consume_share` works with or without an active session (falls back to `configuredUrl` when not logged in). `vault_create_share` returns `{ id, token, expiresAt, maxViews }` matching `vault-worker`; the frontend constructs the share URL from `activeUrl` + `token`.
