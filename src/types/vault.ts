export type VaultAccountStatus = "live" | "check" | "die";

export type VaultMode = "local" | "remote";

export type VaultServiceType =
  | "google"
  | "roblox"
  | "discord"
  | "github"
  | "facebook"
  | "steam"
  | "bank"
  | "custom";

export type VaultOtpAlgorithm = "SHA1" | "SHA256" | "SHA512";

export type VaultExportFormat = "txt" | "csv" | "json" | "migration" | "encrypted";

export type VaultViewMode = "grid" | "row" | "table";

export type VaultSubTab = "vault" | "health" | "duplicates" | "trash" | "audit" | "settings";

export interface VaultOtpConfig {
  algorithm: VaultOtpAlgorithm;
  digits: number;
  period: number;
  isHotp: boolean;
  counter: number;
  issuer: string;
}

export interface VaultBackupCode {
  code: string;
  used: boolean;
}

export interface VaultCustomField {
  label: string;
  value: string;
  secret: boolean;
}

export interface VaultAppPassword {
  label: string;
  password: string;
}

export interface VaultTotpCode {
  code: string;
  formatted: string;
  remainingSeconds: number;
  period: number;
}

export interface VaultAccountPayload {
  email: string;
  password: string;
  secret: string;
  note: string;
  backupCodes: VaultBackupCode[];
  recoveryEmail: string;
  recoveryPhone: string;
  birthDate: string;
  createdHint: string;
  source: string;
  proxyHint: string;
  appPasswords: VaultAppPassword[];
  customFields: VaultCustomField[];
  otp: VaultOtpConfig;
}

export interface VaultAccount {
  id: string;
  email: string;
  password: string;
  secret: string;
  cleanSecret: string;
  strippedChars: string;
  note: string;
  backupCodes: VaultBackupCode[];
  recoveryEmail: string;
  recoveryPhone: string;
  birthDate: string;
  createdHint: string;
  source: string;
  proxyHint: string;
  appPasswords: VaultAppPassword[];
  customFields: VaultCustomField[];
  otp: VaultOtpConfig;
  pinned: boolean;
  status: VaultAccountStatus;
  tags: string[];
  spaceId?: string | null;
  serviceType: VaultServiceType;
  isDecoy: boolean;
  lastCheckedAt?: number | null;
  deletedAt?: number | null;
  duplicateCount: number;
  createdAt: number;
  updatedAt: number;
  totp?: VaultTotpCode | null;
}

export interface VaultAccountUpsert {
  email: string;
  password?: string;
  secret?: string;
  note?: string;
  backupCodes?: VaultBackupCode[];
  recoveryEmail?: string;
  recoveryPhone?: string;
  birthDate?: string;
  createdHint?: string;
  source?: string;
  proxyHint?: string;
  appPasswords?: VaultAppPassword[];
  customFields?: VaultCustomField[];
  otp?: VaultOtpConfig;
  pinned?: boolean;
  status?: VaultAccountStatus;
  tags?: string[];
  spaceId?: string | null;
  serviceType?: VaultServiceType;
  isDecoy?: boolean;
}

export interface VaultSpace {
  id: string;
  name: string;
  icon: string;
  color: string;
  sortOrder: number;
  createdAt: number;
}

export interface VaultSpaceInput {
  name: string;
  icon: string;
  color: string;
  sortOrder: number;
}

export interface VaultPasswordOptions {
  length: number;
  upper: boolean;
  lower: boolean;
  digits: boolean;
  symbols: boolean;
  excludeAmbiguous: boolean;
}

export interface VaultSessionStatus {
  configuredUrl: string;
  activeUrl: string;
  authenticated: boolean;
  isDecoy: boolean;
  remembered: boolean;
  serverTime: number;
  autoLockSeconds: number;
  hasCookie?: boolean;
  sessionExpiresAt?: number | null;
  mode: VaultMode;
  hasLocalVault: boolean;
}

export interface VaultListAccountsResult {
  accounts: VaultAccount[];
  isDecoy: boolean;
  serverTime: number;
}

export interface VaultTotpRefreshItem {
  id: string;
  secret: string;
  otp: VaultOtpConfig;
}

export interface VaultQrResult {
  svg: string;
  uri: string;
  cleanSecret: string;
}

export interface VaultParsedOtpauth {
  email: string;
  issuer: string;
  secret: string;
  otp: VaultOtpConfig;
}

export interface VaultExportResult {
  json: string;
  count: number;
}

export interface VaultExportDataResult {
  ok: boolean;
  format: VaultExportFormat | string;
  content: string;
}

export interface VaultImportResult {
  imported: number;
  failed: number;
  errors: string[];
}

export interface VaultBulkImportResult {
  ok: boolean;
  imported: number;
}

export interface VaultBulkActionResult {
  ok: boolean;
  affected: number;
}

/** Matches vault-core/src/models/account.rs AccountVersion */
export interface VaultVersionEntry {
  id: string;
  accountId: string;
  reason: string;
  status: VaultAccountStatus;
  tags: string[];
  payload: VaultAccountPayload;
  createdAt: number;
}

/** Matches vault-core/src/security/health.rs HealthIssue */
export interface VaultHealthIssue {
  accountId: string;
  email: string;
  severity: "high" | "medium" | "low" | string;
  code: string;
  message: string;
}

/** Matches vault-core/src/security/health.rs HealthReport */
export interface VaultHealthReport {
  score: number;
  totalAccounts: number;
  missingPassword: number;
  missing2fa: number;
  missingBackup: number;
  lowBackup: number;
  weakPassword: number;
  reusedPassword: number;
  issues: VaultHealthIssue[];
}

export interface VaultDuplicateMember {
  id: string;
  email: string;
  serviceType: VaultServiceType;
  status: VaultAccountStatus;
  spaceId?: string | null;
}

/** Matches vault-core/src/bulk/duplicates.rs DuplicateGroup */
export interface VaultDuplicateGroup {
  kind: "email" | "secret" | "password" | string;
  keyMasked: string;
  accountIds: string[];
  diffs: string[];
}

/** Matches vault-core/src/models/audit.rs AuditLogEntry */
export interface VaultAuditLog {
  id: string;
  eventType: string;
  targetId?: string | null;
  ipHash?: string | null;
  userAgent?: string | null;
  metaJson: string;
  createdAt: number;
}

/** Matches vault-core/src/models/audit.rs SnapshotSummary */
export interface VaultSnapshot {
  id: string;
  label: string;
  storage: "d1" | "r2" | string;
  accountCount: number;
  sizeBytes: number;
  createdAt: number;
}

/** Matches vault-core/src/models/settings.rs SecurityPrefs */
export interface VaultSecurityPrefs {
  autoLockMinutes: number;
  clipboardClearSeconds: number;
  privacyBlurDefault: boolean;
  theme: string;
  viewMode: string;
}

/** Matches vault-core/src/models/settings.rs TelegramConfig */
export interface VaultTelegramConfig {
  enabled: boolean;
  botToken: string;
  chatId: string;
  notifyLoginOk: boolean;
  notifyLoginFail: boolean;
  notifyBackup: boolean;
}

/** Matches vault-core/src/models/settings.rs SettingsOverview */
export interface VaultSettingsOverview {
  prefs: VaultSecurityPrefs;
  duressConfigured: boolean;
  telegramEnabled: boolean;
  telegramTokenConfigured: boolean;
  telegramChatIdMasked: string;
  telegramNotifyLoginOk: boolean;
  telegramNotifyLoginFail: boolean;
  telegramNotifyBackup: boolean;
  r2Configured: boolean;
}

/** Matches vault-core/src/models/share.rs ShareCreateRequest */
export interface VaultShareCreateRequest {
  accountId: string;
  ttlMinutes: number;
  maxViews: number;
  includePassword: boolean;
  includeSecret: boolean;
  includeBackupCodes: boolean;
}

/** Matches vault-core/src/models/share.rs ShareCreateResponse */
export interface VaultShareCreateResponse {
  id: string;
  token: string;
  expiresAt: number;
  maxViews: number;
}

/** Matches vault-core/src/models/share.rs SharePayload */
export interface VaultSharePayload {
  email: string;
  serviceType: string;
  password?: string | null;
  secret?: string | null;
  backupCodes: string[];
  note: string;
}

/** Matches vault-core/src/models/auth.rs BulkActionKind (#[serde(tag = "type", rename_all = "snake_case")]) */
export type VaultBulkActionKind =
  | { type: "set_status"; status: VaultAccountStatus | string }
  | { type: "add_tag"; tag: string }
  | { type: "remove_tag"; tag: string }
  | { type: "move_space"; space_id: string | null }
  | { type: "pin"; pinned: boolean }
  | { type: "mark_checked" }
  | { type: "soft_delete" }
  | { type: "restore" }
  | { type: "hard_delete" };

/** Matches vault-core/src/migration/google_auth.rs MigratedOtpEntry */
export interface VaultMigratedOtpEntry {
  name: string;
  issuer: string;
  secret: string;
  otp: VaultOtpConfig;
}

export const DEFAULT_OTP_CONFIG: VaultOtpConfig = {
  algorithm: "SHA1",
  digits: 6,
  period: 30,
  isHotp: false,
  counter: 0,
  issuer: "",
};

export const DEFAULT_SECURITY_PREFS: VaultSecurityPrefs = {
  autoLockMinutes: 5,
  clipboardClearSeconds: 45,
  privacyBlurDefault: false,
  theme: "dark",
  viewMode: "grid",
};

export const SERVICE_TYPE_LABELS: Record<VaultServiceType, string> = {
  google: "Google",
  roblox: "Roblox",
  discord: "Discord",
  github: "GitHub",
  facebook: "Facebook",
  steam: "Steam",
  bank: "Ngân hàng",
  custom: "Khác",
};

export const ACCOUNT_STATUS_META: Record<
  VaultAccountStatus,
  { label: string; tone: "success" | "warning" | "error" }
> = {
  live: { label: "Live", tone: "success" },
  check: { label: "Check", tone: "warning" },
  die: { label: "Die", tone: "error" },
};
