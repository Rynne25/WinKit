export type VaultAccountStatus = "live" | "check" | "die";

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

export interface VaultImportResult {
  imported: number;
  failed: number;
  errors: string[];
}

export const DEFAULT_OTP_CONFIG: VaultOtpConfig = {
  algorithm: "SHA1",
  digits: 6,
  period: 30,
  isHotp: false,
  counter: 0,
  issuer: "",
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
