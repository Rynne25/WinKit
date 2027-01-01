import { invoke } from "@tauri-apps/api/core";
import { previewBridge } from "./previewBridge";
import { isPreviewMode, isTauriRuntime } from "./tauriClient";
import type {
  VaultAccount,
  VaultAccountStatus,
  VaultAccountUpsert,
  VaultAuditLog,
  VaultBulkActionKind,
  VaultBulkActionResult,
  VaultBulkImportResult,
  VaultDuplicateGroup,
  VaultExportDataResult,
  VaultExportFormat,
  VaultExportResult,
  VaultHealthIssue,
  VaultHealthReport,
  VaultImportResult,
  VaultListAccountsResult,
  VaultMigratedOtpEntry,
  VaultMode,
  VaultOtpConfig,
  VaultParsedOtpauth,
  VaultPasswordOptions,
  VaultQrResult,
  VaultSecurityPrefs,
  VaultServiceType,
  VaultSessionStatus,
  VaultSettingsOverview,
  VaultShareCreateRequest,
  VaultShareCreateResponse,
  VaultSharePayload,
  VaultSnapshot,
  VaultSpace,
  VaultSpaceInput,
  VaultTelegramConfig,
  VaultTotpCode,
  VaultTotpRefreshItem,
  VaultVersionEntry,
} from "../types/vault";
import { DEFAULT_OTP_CONFIG, DEFAULT_SECURITY_PREFS } from "../types/vault";

function formatInvokeError(err: unknown): string {
  if (typeof err === "string" && err.trim().length > 0) {
    return err;
  }
  if (err instanceof Error && err.message.trim().length > 0) {
    return err.message;
  }
  return "Không thể kết nối tới dịch vụ 2FA Vault.";
}

async function callVaultCommand<T>(
  command: string,
  args?: Record<string, unknown>
): Promise<T> {
  if (!isTauriRuntime()) {
    throw new Error(
      "Ứng dụng cần chạy trong cửa sổ desktop WinKit để truy cập 2FA Vault."
    );
  }
  try {
    return await invoke<T>(command, args);
  } catch (err) {
    throw new Error(formatInvokeError(err));
  }
}

/* -------------------------------------------------------------------------- */
/* Preview-mode in-memory mock bridge (compiled out when MODE !== "preview")  */
/* -------------------------------------------------------------------------- */

interface MockShareRecord {
  id: string;
  token: string;
  expiresAt: number;
  maxViews: number;
  views: number;
  payload: VaultSharePayload;
}

interface MockState {
  mode: VaultMode;
  hasLocalVault: boolean;
  configuredUrl: string;
  activeUrl: string;
  authenticated: boolean;
  isDecoy: boolean;
  remembered: boolean;
  hasCookie: boolean;
  sessionExpiresAt: number | null;
  accounts: VaultAccount[];
  spaces: VaultSpace[];
  versions: Record<string, VaultVersionEntry[]>;
  audit: VaultAuditLog[];
  snapshots: VaultSnapshot[];
  shares: Record<string, MockShareRecord>;
  settings: VaultSettingsOverview;
  telegramToken: string;
  telegramChatId: string;
  duressPin: string;
  primaryPin: string;
}

const MOCK_NOW_MS = Date.now();
const MOCK_NOW_SEC = Math.floor(MOCK_NOW_MS / 1000);

function createMockState(): MockState {
  const accounts: VaultAccount[] = [
    {
      id: "acc-1",
      email: "dev.primary@example.com",
      password: "Demo!Password92",
      secret: "JBSWY3DPEHPK3PXP",
      cleanSecret: "JBSWY3DPEHPK3PXP",
      strippedChars: "",
      note: "Tài khoản GitHub chính (chế độ preview) ⚡Cookie",
      backupCodes: [
        { code: "1234-5678", used: false },
        { code: "8765-4321", used: true },
        { code: "4455-6677", used: false },
      ],
      recoveryEmail: "recovery@example.com",
      recoveryPhone: "+84901234567",
      birthDate: "1998-05-12",
      createdHint: "2021 · VN",
      source: "Tự tạo",
      proxyHint: "Direct",
      appPasswords: [{ label: "CLI Token", password: "ghp_preview_token_xxxx" }],
      customFields: [
        { label: "Workspace", value: "WinKit Studio", secret: false },
        { label: "session_state", value: "preview-cookie-present", secret: true },
      ],
      otp: { ...DEFAULT_OTP_CONFIG, issuer: "GitHub" },
      pinned: true,
      status: "live",
      tags: ["dev", "primary"],
      spaceId: "sp-work",
      serviceType: "github",
      isDecoy: false,
      lastCheckedAt: MOCK_NOW_MS - 3600 * 1000,
      deletedAt: null,
      duplicateCount: 0,
      createdAt: MOCK_NOW_MS - 86400 * 15 * 1000,
      updatedAt: MOCK_NOW_MS - 3600 * 1000,
      totp: null,
    },
    {
      id: "acc-2",
      email: "mail.demo@example.com",
      password: "weak",
      secret: "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ",
      cleanSecret: "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ",
      strippedChars: "",
      note: "Email chính preview",
      backupCodes: [],
      recoveryEmail: "",
      recoveryPhone: "",
      birthDate: "",
      createdHint: "",
      source: "Nhập tay",
      proxyHint: "",
      appPasswords: [],
      customFields: [],
      otp: { ...DEFAULT_OTP_CONFIG, issuer: "Google" },
      pinned: false,
      status: "check",
      tags: ["mail"],
      spaceId: "sp-personal",
      serviceType: "google",
      isDecoy: false,
      lastCheckedAt: MOCK_NOW_MS - 40 * 86400 * 1000,
      deletedAt: null,
      duplicateCount: 1,
      createdAt: MOCK_NOW_MS - 86400 * 10 * 1000,
      updatedAt: MOCK_NOW_MS - 7200 * 1000,
      totp: null,
    },
    {
      id: "acc-3",
      email: "mail.demo@example.com",
      password: "weak",
      secret: "MFRGGZDFMZTWQ2LK",
      cleanSecret: "MFRGGZDFMZTWQ2LK",
      strippedChars: "",
      note: "Tài khoản Discord dùng chung email preview",
      backupCodes: [{ code: "1122-3344", used: false }],
      recoveryEmail: "",
      recoveryPhone: "",
      birthDate: "",
      createdHint: "",
      source: "Bulk",
      proxyHint: "",
      appPasswords: [],
      customFields: [],
      otp: { ...DEFAULT_OTP_CONFIG, issuer: "Discord" },
      pinned: false,
      status: "live",
      tags: ["social", "mail"],
      spaceId: "sp-personal",
      serviceType: "discord",
      isDecoy: false,
      lastCheckedAt: null,
      deletedAt: null,
      duplicateCount: 1,
      createdAt: MOCK_NOW_MS - 86400 * 6 * 1000,
      updatedAt: MOCK_NOW_MS - 86400 * 1000,
      totp: null,
    },
    {
      id: "acc-4",
      email: "old.archive@example.com",
      password: "",
      secret: "",
      cleanSecret: "",
      strippedChars: "",
      note: "Tài khoản mẫu trong thùng rác",
      backupCodes: [],
      recoveryEmail: "",
      recoveryPhone: "",
      birthDate: "",
      createdHint: "",
      source: "",
      proxyHint: "",
      appPasswords: [],
      customFields: [],
      otp: { ...DEFAULT_OTP_CONFIG, issuer: "Steam" },
      pinned: false,
      status: "die",
      tags: ["old"],
      spaceId: null,
      serviceType: "steam",
      isDecoy: false,
      lastCheckedAt: null,
      deletedAt: MOCK_NOW_MS - 86400 * 2 * 1000,
      duplicateCount: 0,
      createdAt: MOCK_NOW_MS - 86400 * 30 * 1000,
      updatedAt: MOCK_NOW_MS - 86400 * 2 * 1000,
      totp: null,
    },
  ];

  const previewDefaults = previewBridge.getVaultPreviewDefaults();

  return {
    mode: previewDefaults.mode,
    hasLocalVault: previewDefaults.hasLocalVault,
    configuredUrl: "https://preview-vault.example.workers.dev",
    activeUrl: "",
    authenticated: false,
    isDecoy: false,
    remembered: false,
    hasCookie: false,
    sessionExpiresAt: null,
    primaryPin: "1234",
    duressPin: "",
    telegramToken: "",
    telegramChatId: "",
    spaces: [
      { id: "sp-work", name: "Công việc", icon: "briefcase", color: "#3b82f6", sortOrder: 0, createdAt: MOCK_NOW_SEC - 86400 },
      { id: "sp-personal", name: "Cá nhân", icon: "user", color: "#10b981", sortOrder: 1, createdAt: MOCK_NOW_SEC - 43200 },
    ],
    accounts,
    versions: {
      "acc-1": [
        {
          id: "ver-1",
          accountId: "acc-1",
          reason: "update",
          status: "live",
          tags: ["dev"],
          createdAt: MOCK_NOW_MS - 86400 * 3 * 1000,
          payload: {
            email: "dev.primary@example.com",
            password: "OldDemo!Password80",
            secret: "JBSWY3DPEHPK3PXP",
            note: "Bản trước khi thêm nhãn primary",
            backupCodes: [{ code: "1234-5678", used: false }],
            recoveryEmail: "recovery@example.com",
            recoveryPhone: "",
            birthDate: "1998-05-12",
            createdHint: "2021 · VN",
            source: "Tự tạo",
            proxyHint: "",
            appPasswords: [],
            customFields: [],
            otp: { ...DEFAULT_OTP_CONFIG, issuer: "GitHub" },
          },
        },
      ],
    },
    audit: [
      {
        id: "aud-1",
        eventType: "login_ok",
        targetId: null,
        ipHash: "a1b2c3d4",
        userAgent: "WinKit Preview",
        metaJson: '{"remember":true}',
        createdAt: MOCK_NOW_MS - 1800 * 1000,
      },
      {
        id: "aud-2",
        eventType: "account_create",
        targetId: "acc-1",
        ipHash: "a1b2c3d4",
        userAgent: "WinKit Preview",
        metaJson: "{}",
        createdAt: MOCK_NOW_MS - 86400 * 1000,
      },
      {
        id: "aud-3",
        eventType: "export",
        targetId: null,
        ipHash: "a1b2c3d4",
        userAgent: "WinKit Preview",
        metaJson: '{"format":"encrypted","count":3}',
        createdAt: MOCK_NOW_MS - 3600 * 3 * 1000,
      },
    ],
    snapshots: [
      {
        id: "snap-1",
        label: "manual-snapshot",
        storage: "d1",
        accountCount: 3,
        sizeBytes: 4280,
        createdAt: MOCK_NOW_MS - 86400 * 1000,
      },
    ],
    shares: {},
    settings: {
      prefs: { ...DEFAULT_SECURITY_PREFS },
      duressConfigured: false,
      telegramEnabled: false,
      telegramTokenConfigured: false,
      telegramChatIdMasked: "",
      telegramNotifyLoginOk: true,
      telegramNotifyLoginFail: true,
      telegramNotifyBackup: true,
      r2Configured: false,
    },
  };
}

let mockState: MockState | null = null;
function getMock(): MockState {
  if (!mockState) mockState = createMockState();
  return mockState;
}

function pushMockAudit(eventType: string, targetId: string | null = null, meta: Record<string, unknown> = {}) {
  getMock().audit.unshift({
    id: `aud-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    eventType,
    targetId,
    ipHash: "preview0",
    userAgent: "WinKit Preview",
    metaJson: JSON.stringify(meta),
    createdAt: Date.now(),
  });
}

function mockStatus(): VaultSessionStatus {
  const s = getMock();
  return {
    configuredUrl: s.configuredUrl,
    activeUrl: s.activeUrl,
    authenticated: s.authenticated,
    isDecoy: s.isDecoy,
    remembered: s.remembered,
    serverTime: Date.now(),
    autoLockSeconds: Math.max(60, (s.settings.prefs.autoLockMinutes || 5) * 60),
    hasCookie: s.hasCookie,
    sessionExpiresAt: s.sessionExpiresAt,
    mode: s.mode,
    hasLocalVault: s.hasLocalVault,
  };
}

function computePseudoTotp(id: string, period: number, digits: number, nowSec: number): VaultTotpCode {
  const p = period > 0 ? period : 30;
  const d = digits >= 6 && digits <= 8 ? digits : 6;
  const counter = Math.floor(nowSec / p);
  const remaining = p - (nowSec % p);
  let hash = 2166136261;
  const seed = `${id}:${counter}`;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const mod = Math.pow(10, d);
  const raw = (Math.abs(hash) % mod).toString().padStart(d, "0");
  const formatted = d === 6 ? `${raw.slice(0, 3)} ${raw.slice(3)}` : d === 8 ? `${raw.slice(0, 4)} ${raw.slice(4)}` : raw;
  return { code: raw, formatted, remainingSeconds: remaining, period: p };
}

function buildMockQrSvg(uri: string): string {
  const safe = uri.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 220" width="220" height="220"><rect width="220" height="220" fill="#ffffff" rx="12"/><rect x="20" y="20" width="60" height="60" fill="#111216"/><rect x="30" y="30" width="40" height="40" fill="#ffffff"/><rect x="40" y="40" width="20" height="20" fill="#111216"/><rect x="140" y="20" width="60" height="60" fill="#111216"/><rect x="150" y="30" width="40" height="40" fill="#ffffff"/><rect x="160" y="40" width="20" height="20" fill="#111216"/><rect x="20" y="140" width="60" height="60" fill="#111216"/><rect x="30" y="150" width="40" height="40" fill="#ffffff"/><rect x="40" y="160" width="20" height="20" fill="#111216"/><text x="110" y="118" text-anchor="middle" font-family="monospace" font-size="11" fill="#111216">PREVIEW QR</text><title>${safe}</title></svg>`;
}

function parseMockOtpauth(uri: string): VaultParsedOtpauth {
  const trimmed = uri.trim();
  if (!trimmed.startsWith("otpauth://")) {
    throw new Error("URI không hợp lệ (phải bắt đầu bằng otpauth://).");
  }
  const url = new URL(trimmed);
  const rawLabel = decodeURIComponent(url.pathname.replace(/^\/+/, ""));
  const [labelIssuer, labelEmail] = rawLabel.includes(":")
    ? rawLabel.split(":", 2)
    : ["", rawLabel];
  const secret = (url.searchParams.get("secret") || "").replace(/\s+/g, "").toUpperCase();
  if (!secret) {
    throw new Error("Thiếu tham số secret trong otpauth:// URI.");
  }
  const issuer = url.searchParams.get("issuer") || labelIssuer || "";
  const algoRaw = (url.searchParams.get("algorithm") || "SHA1").toUpperCase();
  const algorithm = algoRaw === "SHA256" || algoRaw === "SHA512" ? algoRaw : "SHA1";
  const digits = Number(url.searchParams.get("digits") || 6) || 6;
  const period = Number(url.searchParams.get("period") || 30) || 30;
  const isHotp = url.hostname.toLowerCase() === "hotp";
  const counter = Number(url.searchParams.get("counter") || 0) || 0;
  return {
    email: labelEmail || rawLabel || "unknown@example.com",
    issuer,
    secret,
    otp: { algorithm, digits, period, isHotp, counter, issuer },
  };
}

function upsertToAccount(id: string, input: VaultAccountUpsert, existing?: VaultAccount): VaultAccount {
  const now = Date.now();
  const rawSecret = input.secret ?? existing?.secret ?? "";
  const cleanSecret = rawSecret.replace(/\s+/g, "").toUpperCase();
  return {
    id,
    email: input.email,
    password: input.password ?? existing?.password ?? "",
    secret: rawSecret,
    cleanSecret,
    strippedChars: "",
    note: input.note ?? existing?.note ?? "",
    backupCodes: input.backupCodes ?? existing?.backupCodes ?? [],
    recoveryEmail: input.recoveryEmail ?? existing?.recoveryEmail ?? "",
    recoveryPhone: input.recoveryPhone ?? existing?.recoveryPhone ?? "",
    birthDate: input.birthDate ?? existing?.birthDate ?? "",
    createdHint: input.createdHint ?? existing?.createdHint ?? "",
    source: input.source ?? existing?.source ?? "",
    proxyHint: input.proxyHint ?? existing?.proxyHint ?? "",
    appPasswords: input.appPasswords ?? existing?.appPasswords ?? [],
    customFields: input.customFields ?? existing?.customFields ?? [],
    otp: input.otp ?? existing?.otp ?? { ...DEFAULT_OTP_CONFIG },
    pinned: input.pinned ?? existing?.pinned ?? false,
    status: input.status ?? existing?.status ?? "live",
    tags: input.tags ?? existing?.tags ?? [],
    spaceId: input.spaceId === undefined ? existing?.spaceId ?? null : input.spaceId,
    serviceType: input.serviceType ?? existing?.serviceType ?? "custom",
    isDecoy: input.isDecoy ?? existing?.isDecoy ?? false,
    lastCheckedAt: existing?.lastCheckedAt ?? null,
    deletedAt: existing?.deletedAt ?? null,
    duplicateCount: 0,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    totp: null,
  };
}

function computeMockHealth(accounts: VaultAccount[]): VaultHealthReport {
  const active = accounts.filter((a) => a.deletedAt == null);
  const passCounts = new Map<string, number>();
  for (const a of active) {
    if (a.password) passCounts.set(a.password, (passCounts.get(a.password) ?? 0) + 1);
  }
  const issues: VaultHealthIssue[] = [];
  let missingPassword = 0;
  let missing2fa = 0;
  let missingBackup = 0;
  let lowBackup = 0;
  let weakPassword = 0;
  let reusedPassword = 0;
  let missingRecovery = 0;
  const staleCutoff = Date.now() - 30 * 86400 * 1000;

  for (const a of active) {
    if (!a.password) {
      missingPassword++;
      issues.push({ accountId: a.id, email: a.email, severity: "high", code: "missing_password", message: "Chưa lưu mật khẩu" });
    } else {
      if (a.password.length < 10) {
        weakPassword++;
        issues.push({ accountId: a.id, email: a.email, severity: "medium", code: "weak_password", message: "Mật khẩu yếu (nên >= 12 ký tự, đủ hoa/thường/số/ký tự đặc biệt)" });
      }
      if ((passCounts.get(a.password) ?? 0) > 1) {
        reusedPassword++;
        issues.push({ accountId: a.id, email: a.email, severity: "medium", code: "reused_password", message: "Mật khẩu dùng trùng với tài khoản khác" });
      }
    }
    if (!a.cleanSecret) {
      missing2fa++;
      issues.push({ accountId: a.id, email: a.email, severity: "high", code: "missing_2fa", message: "Thiếu mã 2FA TOTP" });
    }
    const unused = a.backupCodes.filter((b) => !b.used).length;
    if (a.backupCodes.length === 0) missingBackup++;
    else if (unused <= 3) {
      lowBackup++;
      issues.push({ accountId: a.id, email: a.email, severity: "low", code: "low_backup", message: `Chỉ còn ${unused} mã dự phòng chưa dùng` });
    }
    if (!a.recoveryEmail && !a.recoveryPhone) {
      missingRecovery++;
      issues.push({ accountId: a.id, email: a.email, severity: "low", code: "missing_recovery", message: "Chưa bổ sung email/SĐT khôi phục" });
    }
    if (a.lastCheckedAt && a.lastCheckedAt < staleCutoff) {
      issues.push({ accountId: a.id, email: a.email, severity: "low", code: "stale_check", message: "Quá 30 ngày chưa kiểm tra đăng nhập" });
    }
  }
  const penalty = active.length
    ? Math.min(95, Math.floor((missingPassword * 15 + missing2fa * 15 + weakPassword * 6 + reusedPassword * 4 + missingBackup * 4 + lowBackup * 3 + missingRecovery * 3) / active.length))
    : 0;
  return {
    score: Math.max(0, 100 - penalty),
    totalAccounts: active.length,
    missingPassword,
    missing2fa,
    missingBackup,
    lowBackup,
    weakPassword,
    reusedPassword,
    issues,
  };
}

function maskTail(val: string): string {
  return val.length <= 4 ? "****" : `••••${val.slice(-4)}`;
}

function computeMockDuplicates(accounts: VaultAccount[]): VaultDuplicateGroup[] {
  const active = accounts.filter((a) => a.deletedAt == null);
  const byEmail = new Map<string, VaultAccount[]>();
  const bySecret = new Map<string, VaultAccount[]>();
  const byPass = new Map<string, VaultAccount[]>();
  for (const a of active) {
    const em = a.email.trim().toLowerCase();
    if (em) byEmail.set(em, [...(byEmail.get(em) ?? []), a]);
    if (a.cleanSecret) bySecret.set(a.cleanSecret, [...(bySecret.get(a.cleanSecret) ?? []), a]);
    if (a.password) byPass.set(a.password, [...(byPass.get(a.password) ?? []), a]);
  }
  const groups: VaultDuplicateGroup[] = [];
  for (const [email, list] of byEmail) {
    if (list.length > 1) {
      const diffs: string[] = [];
      const svcs = Array.from(new Set(list.map((x) => x.otp.issuer || x.serviceType)));
      if (svcs.length > 1) diffs.push(`khác dịch vụ (${svcs.join(" vs ")})`);
      if (new Set(list.map((x) => x.cleanSecret)).size > 1) diffs.push("khác mã 2FA");
      if (new Set(list.map((x) => x.password)).size > 1) diffs.push("khác mật khẩu");
      if (!diffs.length) diffs.push("trùng hoàn toàn");
      groups.push({ kind: "email", keyMasked: email, accountIds: list.map((x) => x.id), diffs });
    }
  }
  for (const [secret, list] of bySecret) {
    if (list.length > 1) {
      groups.push({ kind: "secret", keyMasked: maskTail(secret), accountIds: list.map((x) => x.id), diffs: ["dùng chung mã 2FA"] });
    }
  }
  for (const [pass, list] of byPass) {
    if (list.length > 1) {
      groups.push({ kind: "password", keyMasked: `${pass.length} ký tự (${maskTail(pass)})`, accountIds: list.map((x) => x.id), diffs: ["dùng lại mật khẩu"] });
    }
  }
  return groups;
}

function renderTemplateLine(acc: VaultAccount, tpl: string): string {
  const effective = tpl.trim() || "{email}|{password}|{secret}";
  return effective
    .replace(/\{email\}/g, acc.email)
    .replace(/\{password\}/g, acc.password)
    .replace(/\{secret\}/g, acc.cleanSecret || acc.secret)
    .replace(/\{recovery_email\}/g, acc.recoveryEmail)
    .replace(/\{recovery_phone\}/g, acc.recoveryPhone)
    .replace(/\{note\}/g, acc.note.replace(/\r?\n/g, " "))
    .replace(/\{service\}/g, acc.serviceType)
    .replace(/\{status\}/g, acc.status)
    .replace(/\{tags\}/g, acc.tags.join(","));
}

/* -------------------------------------------------------------------------- */
/* Public client API (42 IPC commands)                                        */
/* -------------------------------------------------------------------------- */

export const vaultClient = {
  // --- 1..21 Existing Commands ---
  getStatus: async (): Promise<VaultSessionStatus> => {
    if (isPreviewMode()) return mockStatus();
    return callVaultCommand<VaultSessionStatus>("vault_get_status");
  },

  tryRestoreSession: async (): Promise<VaultSessionStatus> => {
    if (isPreviewMode()) return mockStatus();
    return callVaultCommand<VaultSessionStatus>("vault_try_restore_session");
  },

  login: async (
    apiUrl: string,
    pin: string,
    remember: boolean,
    mode?: VaultMode
  ): Promise<VaultSessionStatus> => {
    if (isPreviewMode()) {
      const s = getMock();
      const targetMode: VaultMode = mode ?? (apiUrl.trim() ? "remote" : "local");
      if (targetMode === "local") {
        if (pin.trim().length === 0) {
          throw new Error("Vui lòng nhập mã PIN để mở khóa 2FA Vault.");
        }
        if (!s.hasLocalVault) {
          if (pin.length < 4) {
            throw new Error("Mã PIN Local Vault tối thiểu 4 ký tự.");
          }
          s.primaryPin = pin;
          s.hasLocalVault = true;
          s.isDecoy = false;
        } else {
          const isDecoy = Boolean(s.duressPin && pin === s.duressPin);
          const isPrimary = pin === s.primaryPin;
          if (!isPrimary && !isDecoy) {
            throw new Error("Mã PIN không chính xác.");
          }
          s.isDecoy = isDecoy;
        }
        s.mode = "local";
        s.activeUrl = "";
        s.authenticated = true;
        s.remembered = remember && !s.isDecoy;
        s.hasCookie = false;
        s.sessionExpiresAt = null;
        pushMockAudit("login_ok", null, { mode: "local", remember, decoy: s.isDecoy });
        return mockStatus();
      }

      const url = apiUrl.trim().replace(/\/+$/, "");
      if (!url) throw new Error("Vui lòng nhập URL API Worker.");
      const isDecoy = Boolean(s.duressPin && pin === s.duressPin);
      if (!isDecoy && pin.trim().length === 0) throw new Error("Mã PIN không hợp lệ.");
      s.mode = "remote";
      s.configuredUrl = url;
      s.activeUrl = url;
      s.authenticated = true;
      s.isDecoy = isDecoy;
      s.remembered = remember && !isDecoy;
      s.hasCookie = true;
      s.sessionExpiresAt = Date.now() + 24 * 3600 * 1000;
      pushMockAudit("login_ok", null, { mode: "remote", remember, decoy: isDecoy });
      return mockStatus();
    }
    return callVaultCommand<VaultSessionStatus>("vault_login", {
      apiUrl,
      pin,
      remember,
      mode,
    });
  },

  logout: async (forgetRemembered: boolean): Promise<VaultSessionStatus> => {
    if (isPreviewMode()) {
      const s = getMock();
      s.authenticated = false;
      s.isDecoy = false;
      s.hasCookie = false;
      s.sessionExpiresAt = null;
      if (forgetRemembered) s.remembered = false;
      return mockStatus();
    }
    return callVaultCommand<VaultSessionStatus>("vault_logout", { forgetRemembered });
  },

  listAccounts: async (trash = false): Promise<VaultListAccountsResult> => {
    if (isPreviewMode()) {
      const s = getMock();
      const filtered = s.accounts.filter((a) => {
        if (s.isDecoy) return a.isDecoy && a.deletedAt == null;
        return trash ? a.deletedAt != null : a.deletedAt == null;
      });
      return { accounts: filtered.map((a) => ({ ...a })), isDecoy: s.isDecoy, serverTime: Date.now() };
    }
    return callVaultCommand<VaultListAccountsResult>("vault_list_accounts", { trash });
  },

  refreshTotps: async (
    items: VaultTotpRefreshItem[],
    unixSeconds?: number
  ): Promise<Record<string, VaultTotpCode>> => {
    if (isPreviewMode()) {
      const nowSec = unixSeconds ?? Math.floor(Date.now() / 1000);
      const out: Record<string, VaultTotpCode> = {};
      for (const item of items) {
        if (!item.secret.trim()) continue;
        out[item.id] = computePseudoTotp(item.id, item.otp.period, item.otp.digits, nowSec);
      }
      return out;
    }
    return callVaultCommand<Record<string, VaultTotpCode>>("vault_refresh_totps", {
      items,
      unixSeconds,
    });
  },

  createAccount: async (account: VaultAccountUpsert): Promise<{ ok: boolean; id: string }> => {
    if (isPreviewMode()) {
      const s = getMock();
      const id = `acc-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
      s.accounts.unshift(upsertToAccount(id, account));
      pushMockAudit("account_create", id);
      return { ok: true, id };
    }
    return callVaultCommand<{ ok: boolean; id: string }>("vault_create_account", { account });
  },

  updateAccount: async (
    id: string,
    account: VaultAccountUpsert
  ): Promise<{ ok: boolean; id: string }> => {
    if (isPreviewMode()) {
      const s = getMock();
      const idx = s.accounts.findIndex((a) => a.id === id);
      if (idx === -1) throw new Error("Không tìm thấy tài khoản.");
      const prev = s.accounts[idx];
      s.versions[id] = [
        {
          id: `ver-${Date.now()}`,
          accountId: id,
          reason: "update",
          status: prev.status,
          tags: [...prev.tags],
          createdAt: Date.now(),
          payload: {
            email: prev.email,
            password: prev.password,
            secret: prev.secret,
            note: prev.note,
            backupCodes: prev.backupCodes.map((b) => ({ ...b })),
            recoveryEmail: prev.recoveryEmail,
            recoveryPhone: prev.recoveryPhone,
            birthDate: prev.birthDate,
            createdHint: prev.createdHint,
            source: prev.source,
            proxyHint: prev.proxyHint,
            appPasswords: prev.appPasswords.map((p) => ({ ...p })),
            customFields: prev.customFields.map((c) => ({ ...c })),
            otp: { ...prev.otp },
          },
        },
        ...(s.versions[id] ?? []),
      ].slice(0, 20);
      s.accounts[idx] = upsertToAccount(id, account, prev);
      return { ok: true, id };
    }
    return callVaultCommand<{ ok: boolean; id: string }>("vault_update_account", { id, account });
  },

  deleteAccount: async (id: string, hard = false): Promise<{ ok: boolean }> => {
    if (isPreviewMode()) {
      const s = getMock();
      if (hard) {
        s.accounts = s.accounts.filter((a) => a.id !== id);
        pushMockAudit("account_hard_delete", id);
      } else {
        const target = s.accounts.find((a) => a.id === id);
        if (target) target.deletedAt = Date.now();
        pushMockAudit("account_trash", id);
      }
      return { ok: true };
    }
    return callVaultCommand<{ ok: boolean }>("vault_delete_account", { id, hard });
  },

  restoreAccount: async (id: string): Promise<{ ok: boolean }> => {
    if (isPreviewMode()) {
      const target = getMock().accounts.find((a) => a.id === id);
      if (target) target.deletedAt = null;
      return { ok: true };
    }
    return callVaultCommand<{ ok: boolean }>("vault_restore_account", { id });
  },

  markChecked: async (id: string): Promise<{ ok: boolean; lastCheckedAt: number }> => {
    if (isPreviewMode()) {
      const now = Date.now();
      const target = getMock().accounts.find((a) => a.id === id);
      if (target) target.lastCheckedAt = now;
      return { ok: true, lastCheckedAt: now };
    }
    return callVaultCommand<{ ok: boolean; lastCheckedAt: number }>("vault_mark_checked", { id });
  },

  getAccountQr: async (id: string): Promise<VaultQrResult> => {
    if (isPreviewMode()) {
      const acc = getMock().accounts.find((a) => a.id === id);
      if (!acc) throw new Error("Không tìm thấy tài khoản.");
      if (!acc.cleanSecret) throw new Error("Tài khoản chưa có mã secret 2FA.");
      const issuer = encodeURIComponent(acc.otp.issuer || acc.serviceType);
      const label = encodeURIComponent(acc.email);
      const uri = `otpauth://totp/${issuer}:${label}?secret=${acc.cleanSecret}&issuer=${issuer}&algorithm=${acc.otp.algorithm}&digits=${acc.otp.digits}&period=${acc.otp.period}`;
      return { svg: buildMockQrSvg(uri), uri, cleanSecret: acc.cleanSecret };
    }
    return callVaultCommand<VaultQrResult>("vault_get_account_qr", { id });
  },

  listSpaces: async (): Promise<VaultSpace[]> => {
    if (isPreviewMode()) return getMock().spaces.map((sp) => ({ ...sp }));
    return callVaultCommand<VaultSpace[]>("vault_list_spaces");
  },

  createSpace: async (input: VaultSpaceInput): Promise<VaultSpace> => {
    if (isPreviewMode()) {
      const space: VaultSpace = {
        id: `sp-${Date.now()}`,
        name: input.name,
        icon: input.icon || "folder",
        color: input.color || "#6366f1",
        sortOrder: input.sortOrder,
        createdAt: Math.floor(Date.now() / 1000),
      };
      getMock().spaces.push(space);
      return space;
    }
    return callVaultCommand<VaultSpace>("vault_create_space", { input });
  },

  deleteSpace: async (id: string): Promise<{ ok: boolean }> => {
    if (isPreviewMode()) {
      const s = getMock();
      s.spaces = s.spaces.filter((sp) => sp.id !== id);
      s.accounts = s.accounts.map((a) => (a.spaceId === id ? { ...a, spaceId: null } : a));
      return { ok: true };
    }
    return callVaultCommand<{ ok: boolean }>("vault_delete_space", { id });
  },

  generatePassword: async (
    opts: VaultPasswordOptions
  ): Promise<{ password: string; strength: number }> => {
    if (isPreviewMode()) {
      const upper = opts.excludeAmbiguous ? "ABCDEFGHJKLMNPQRSTUVWXYZ" : "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
      const lower = opts.excludeAmbiguous ? "abcdefghijkmnpqrstuvwxyz" : "abcdefghijklmnopqrstuvwxyz";
      const digits = opts.excludeAmbiguous ? "23456789" : "0123456789";
      const symbols = "!@#$%^&*()-_=+[]{}";
      let pool = "";
      if (opts.upper) pool += upper;
      if (opts.lower) pool += lower;
      if (opts.digits) pool += digits;
      if (opts.symbols) pool += symbols;
      if (!pool) pool = lower + digits;
      const len = Math.max(8, Math.min(64, opts.length));
      const buf = new Uint32Array(len);
      crypto.getRandomValues(buf);
      let password = "";
      for (let i = 0; i < len; i++) {
        password += pool[buf[i] % pool.length];
      }
      return { password, strength: Math.min(100, Math.round(len * 5)) };
    }
    return callVaultCommand<{ password: string; strength: number }>("vault_generate_password", {
      opts,
    });
  },

  parseOtpauth: async (uri: string): Promise<VaultParsedOtpauth> => {
    if (isPreviewMode()) return parseMockOtpauth(uri);
    return callVaultCommand<VaultParsedOtpauth>("vault_parse_otpauth", { uri });
  },

  buildOtpauthUri: async (
    email: string,
    secret: string,
    serviceType: VaultServiceType,
    otp: VaultOtpConfig
  ): Promise<{ uri: string }> => {
    if (isPreviewMode()) {
      const issuer = encodeURIComponent(otp.issuer || serviceType);
      const label = encodeURIComponent(email);
      const clean = secret.replace(/\s+/g, "").toUpperCase();
      return {
        uri: `otpauth://totp/${issuer}:${label}?secret=${clean}&issuer=${issuer}&algorithm=${otp.algorithm}&digits=${otp.digits}&period=${otp.period}`,
      };
    }
    return callVaultCommand<{ uri: string }>("vault_build_otpauth_uri", {
      email,
      secret,
      serviceType,
      otp,
    });
  },

  exportArchive: async (
    passphrase: string,
    includeTrash: boolean
  ): Promise<VaultExportResult> => {
    if (isPreviewMode()) {
      const s = getMock();
      const rows = s.accounts.filter((a) => includeTrash || a.deletedAt == null);
      const payload = {
        format: "winkit-vault-preview-v1",
        encrypted: false,
        passphraseLength: passphrase.length,
        accounts: rows,
      };
      return { json: JSON.stringify(payload, null, 2), count: rows.length };
    }
    return callVaultCommand<VaultExportResult>("vault_export_archive", {
      passphrase,
      includeTrash,
    });
  },

  decryptArchive: async (
    archiveJson: string,
    passphrase: string
  ): Promise<{ accounts: VaultAccountUpsert[] }> => {
    if (isPreviewMode()) {
      if (passphrase.trim().length < 6) {
        throw new Error("Mật khẩu giải mã phải có ít nhất 6 ký tự.");
      }
      const parsed = JSON.parse(archiveJson) as { accounts?: VaultAccountUpsert[] } | VaultAccountUpsert[];
      const accounts = Array.isArray(parsed) ? parsed : parsed.accounts;
      if (!Array.isArray(accounts)) {
        throw new Error("Tệp lưu trữ không đúng định dạng.");
      }
      return { accounts };
    }
    return callVaultCommand<{ accounts: VaultAccountUpsert[] }>("vault_decrypt_archive", {
      archiveJson,
      passphrase,
    });
  },

  importAccounts: async (accounts: VaultAccountUpsert[]): Promise<VaultImportResult> => {
    if (isPreviewMode()) {
      const s = getMock();
      let imported = 0;
      const errors: string[] = [];
      for (const acc of accounts) {
        if (!acc.email?.trim()) {
          errors.push("Bỏ qua 1 bản ghi thiếu email.");
          continue;
        }
        s.accounts.unshift(
          upsertToAccount(`acc-${Date.now()}-${Math.floor(Math.random() * 10000)}`, acc)
        );
        imported++;
      }
      pushMockAudit("bulk_import", null, { imported });
      return { imported, failed: errors.length, errors };
    }
    return callVaultCommand<VaultImportResult>("vault_import_accounts", { accounts });
  },

  // --- 22..42 New v2 Commands ---
  saveApiUrl: async (apiUrl: string): Promise<{ ok: boolean; configuredUrl: string }> => {
    if (isPreviewMode()) {
      const trimmed = apiUrl.trim().replace(/\/+$/, "");
      if (trimmed && !/^https?:\/\//i.test(trimmed)) {
        throw new Error("URL API phải bắt đầu bằng https:// hoặc http://.");
      }
      getMock().configuredUrl = trimmed;
      return { ok: true, configuredUrl: trimmed };
    }
    return callVaultCommand<{ ok: boolean; configuredUrl: string }>("vault_save_api_url", {
      apiUrl,
    });
  },

  changePin: async (currentPin: string, newPin: string): Promise<{ ok: boolean }> => {
    if (isPreviewMode()) {
      if (!currentPin.trim()) throw new Error("Vui lòng nhập mã PIN hiện tại.");
      if (newPin.trim().length < 4) throw new Error("Mã PIN mới tối thiểu 4 ký tự.");
      getMock().primaryPin = newPin.trim();
      pushMockAudit("pin_changed");
      return { ok: true };
    }
    return callVaultCommand<{ ok: boolean }>("vault_change_pin", { currentPin, newPin });
  },

  getAccountVersions: async (id: string): Promise<{ versions: VaultVersionEntry[] }> => {
    if (isPreviewMode()) {
      return { versions: (getMock().versions[id] ?? []).map((v) => ({ ...v })) };
    }
    return callVaultCommand<{ versions: VaultVersionEntry[] }>("vault_get_account_versions", { id });
  },

  importBulk: async (
    text: string,
    tags: string[],
    spaceId: string | null,
    replaceAll: boolean
  ): Promise<VaultBulkImportResult> => {
    if (isPreviewMode()) {
      const s = getMock();
      const trimmed = text.trim();
      if (!trimmed) throw new Error("Danh sách import trống.");
      if (replaceAll) {
        const now = Date.now();
        s.snapshots.unshift({
          id: `snap-${now}`,
          label: "auto-before-import-replace",
          storage: "d1",
          accountCount: s.accounts.filter((a) => a.deletedAt == null).length,
          sizeBytes: 3800,
          createdAt: now,
        });
        for (const a of s.accounts) {
          if (a.deletedAt == null) a.deletedAt = now;
        }
      }
      let imported = 0;
      if (trimmed.startsWith("otpauth-migration://")) {
        s.accounts.unshift(
          upsertToAccount(`acc-${Date.now()}-mig`, {
            email: "migrated@example.com",
            secret: "JBSWY3DPEHPK3PXP",
            tags,
            spaceId,
            serviceType: "google",
            status: "live",
          })
        );
        imported = 1;
      } else {
        for (const rawLine of trimmed.split(/\r?\n/)) {
          const line = rawLine.trim();
          if (!line) continue;
          if (line.startsWith("otpauth://")) {
            const parsed = parseMockOtpauth(line);
            s.accounts.unshift(
              upsertToAccount(`acc-${Date.now()}-${imported}`, {
                email: parsed.email,
                secret: parsed.secret,
                otp: parsed.otp,
                tags,
                spaceId,
                serviceType: "custom",
                status: "live",
              })
            );
            imported++;
            continue;
          }
          const parts = line.split(/[|:\t,;]/).map((p) => p.trim());
          if (!parts[0]) continue;
          s.accounts.unshift(
            upsertToAccount(`acc-${Date.now()}-${imported}`, {
              email: parts[0],
              password: parts[1] ?? "",
              secret: parts[2] ?? "",
              recoveryEmail: parts[3] ?? "",
              note: parts[4] ?? "",
              tags,
              spaceId,
              serviceType: parts[0].includes("gmail") ? "google" : "custom",
              status: "live",
            })
          );
          imported++;
        }
      }
      pushMockAudit("bulk_import", null, { imported });
      return { ok: true, imported };
    }
    return callVaultCommand<VaultBulkImportResult>("vault_import_bulk", {
      text,
      tags,
      spaceId,
      replaceAll,
    });
  },

  bulkAction: async (
    ids: string[],
    action: VaultBulkActionKind
  ): Promise<VaultBulkActionResult> => {
    if (isPreviewMode()) {
      const s = getMock();
      const now = Date.now();
      let affected = 0;
      const idSet = new Set(ids);
      if (action.type === "hard_delete") {
        const before = s.accounts.length;
        s.accounts = s.accounts.filter((a) => !idSet.has(a.id));
        affected = before - s.accounts.length;
      } else {
        for (const a of s.accounts) {
          if (!idSet.has(a.id)) continue;
          affected++;
          switch (action.type) {
            case "soft_delete":
              a.deletedAt = now;
              break;
            case "restore":
              a.deletedAt = null;
              break;
            case "mark_checked":
              a.lastCheckedAt = now;
              break;
            case "set_status":
              a.status = (action.status as VaultAccountStatus) || "live";
              break;
            case "add_tag":
              if (action.tag.trim() && !a.tags.some((t) => t.toLowerCase() === action.tag.trim().toLowerCase())) {
                a.tags = [...a.tags, action.tag.trim()];
              }
              break;
            case "remove_tag":
              a.tags = a.tags.filter((t) => t.toLowerCase() !== action.tag.trim().toLowerCase());
              break;
            case "move_space":
              a.spaceId = action.space_id;
              break;
            case "pin":
              a.pinned = action.pinned;
              break;
          }
          a.updatedAt = now;
        }
      }
      return { ok: true, affected };
    }
    return callVaultCommand<VaultBulkActionResult>("vault_bulk_action", { ids, action });
  },

  exportData: async (
    format: VaultExportFormat,
    template?: string,
    passphrase?: string,
    ids?: string[]
  ): Promise<VaultExportDataResult> => {
    if (isPreviewMode()) {
      let rows = getMock().accounts.filter((a) => a.deletedAt == null);
      if (ids && ids.length > 0) {
        const idSet = new Set(ids);
        rows = rows.filter((a) => idSet.has(a.id));
      }
      let content = "";
      if (format === "csv") {
        content = [
          "email,password,secret,recoveryEmail,status,service,tags,note",
          ...rows.map((a) =>
            [a.email, a.password, a.cleanSecret, a.recoveryEmail, a.status, a.serviceType, a.tags.join(";"), a.note.replace(/\r?\n/g, " ")]
              .map((v) => `"${(v || "").replace(/"/g, '""')}"`)
              .join(",")
          ),
        ].join("\n");
      } else if (format === "json") {
        content = JSON.stringify(rows, null, 2);
      } else if (format === "migration") {
        const payload = btoa(unescape(encodeURIComponent(JSON.stringify(rows.map((a) => ({ email: a.email, secret: a.cleanSecret }))))));
        content = `otpauth-migration://offline?data=${encodeURIComponent(payload)}`;
      } else if (format === "encrypted") {
        if (!passphrase || passphrase.length < 6) {
          throw new Error("Mật khẩu mã hóa phải có ít nhất 6 ký tự.");
        }
        content = JSON.stringify({ format: "winkit-vault-preview-v1", encrypted: false, accounts: rows }, null, 2);
      } else {
        content = rows.map((a) => renderTemplateLine(a, template || "{email}|{password}|{secret}")).join("\n");
      }
      pushMockAudit("export", null, { format, count: rows.length });
      return { ok: true, format, content };
    }
    return callVaultCommand<VaultExportDataResult>("vault_export_data", {
      format,
      template,
      passphrase,
      ids,
    });
  },

  getHealthReport: async (): Promise<VaultHealthReport> => {
    if (isPreviewMode()) return computeMockHealth(getMock().accounts);
    return callVaultCommand<VaultHealthReport>("vault_get_health_report");
  },

  getDuplicates: async (): Promise<{ groups: VaultDuplicateGroup[] }> => {
    if (isPreviewMode()) return { groups: computeMockDuplicates(getMock().accounts) };
    return callVaultCommand<{ groups: VaultDuplicateGroup[] }>("vault_get_duplicates");
  },

  getAudit: async (): Promise<{ logs: VaultAuditLog[] }> => {
    if (isPreviewMode()) return { logs: getMock().audit.map((l) => ({ ...l })) };
    return callVaultCommand<{ logs: VaultAuditLog[] }>("vault_get_audit");
  },

  listSnapshots: async (): Promise<{ snapshots: VaultSnapshot[] }> => {
    if (isPreviewMode()) return { snapshots: getMock().snapshots.map((s) => ({ ...s })) };
    return callVaultCommand<{ snapshots: VaultSnapshot[] }>("vault_list_snapshots");
  },

  createSnapshot: async (): Promise<{ ok: boolean; snapshot: VaultSnapshot }> => {
    if (isPreviewMode()) {
      const s = getMock();
      const activeCount = s.accounts.filter((a) => a.deletedAt == null).length;
      const snapshot: VaultSnapshot = {
        id: `snap-${Date.now()}`,
        label: s.mode === "local" ? "manual" : "manual-snapshot",
        storage: s.mode === "local" ? "local" : s.settings.r2Configured ? "r2" : "d1",
        accountCount: activeCount,
        sizeBytes: 1200 + activeCount * 960,
        createdAt: Date.now(),
      };
      s.snapshots.unshift(snapshot);
      pushMockAudit("snapshot_create", snapshot.id, { count: activeCount });
      return { ok: true, snapshot };
    }
    return callVaultCommand<{ ok: boolean; snapshot: VaultSnapshot }>("vault_create_snapshot");
  },

  deleteSnapshot: async (id: string): Promise<{ ok: boolean }> => {
    if (isPreviewMode()) {
      const s = getMock();
      s.snapshots = s.snapshots.filter((sn) => sn.id !== id);
      return { ok: true };
    }
    return callVaultCommand<{ ok: boolean }>("vault_delete_snapshot", { id });
  },

  createShare: async (input: VaultShareCreateRequest): Promise<VaultShareCreateResponse> => {
    if (isPreviewMode()) {
      const s = getMock();
      if (s.mode === "local") {
        throw new Error(
          "Tính năng tạo liên kết chia sẻ một lần chỉ khả dụng ở chế độ Cloud Worker (Remote)."
        );
      }
      const acc = s.accounts.find((a) => a.id === input.accountId);
      if (!acc) throw new Error("Không tìm thấy tài khoản.");
      const token = `shr_${Math.random().toString(36).slice(2, 12)}${Math.random().toString(36).slice(2, 8)}`;
      const id = `share-${Date.now()}`;
      const expiresAt = Date.now() + Math.max(1, Math.min(1440, input.ttlMinutes)) * 60 * 1000;
      const maxViews = Math.max(1, Math.min(5, input.maxViews));
      s.shares[token] = {
        id,
        token,
        expiresAt,
        maxViews,
        views: 0,
        payload: {
          email: acc.email,
          serviceType: acc.serviceType,
          password: input.includePassword ? acc.password : null,
          secret: input.includeSecret ? acc.cleanSecret : null,
          backupCodes: input.includeBackupCodes
            ? acc.backupCodes.filter((b) => !b.used).map((b) => b.code)
            : [],
          note: acc.note,
        },
      };
      pushMockAudit("share_created", input.accountId);
      return { id, token, expiresAt, maxViews };
    }
    return callVaultCommand<VaultShareCreateResponse>("vault_create_share", { input });
  },

  consumeShare: async (token: string): Promise<{ ok: boolean; payload: VaultSharePayload }> => {
    if (isPreviewMode()) {
      const s = getMock();
      if (s.mode === "local" && !s.configuredUrl.trim()) {
        throw new Error(
          "Tính năng mở liên kết chia sẻ yêu cầu cấu hình URL Cloud Worker (Remote)."
        );
      }
      const rec = s.shares[token];
      if (!rec) throw new Error("Liên kết chia sẻ không tồn tại hoặc đã hết hạn.");
      if (rec.expiresAt < Date.now() || rec.views >= rec.maxViews) {
        delete getMock().shares[token];
        throw new Error("Liên kết chia sẻ đã hết lượt xem hoặc hết hạn.");
      }
      rec.views += 1;
      const payload = { ...rec.payload };
      if (rec.views >= rec.maxViews) delete getMock().shares[token];
      return { ok: true, payload };
    }
    return callVaultCommand<{ ok: boolean; payload: VaultSharePayload }>("vault_consume_share", {
      token,
    });
  },

  getSettings: async (): Promise<VaultSettingsOverview> => {
    if (isPreviewMode()) {
      const st = getMock().settings;
      return { ...st, prefs: { ...st.prefs } };
    }
    return callVaultCommand<VaultSettingsOverview>("vault_get_settings");
  },

  updatePrefs: async (
    prefs: VaultSecurityPrefs
  ): Promise<{ ok: boolean; prefs: VaultSecurityPrefs }> => {
    if (isPreviewMode()) {
      const clamped: VaultSecurityPrefs = {
        ...prefs,
        autoLockMinutes: Math.max(1, Math.min(120, prefs.autoLockMinutes)),
        clipboardClearSeconds: Math.max(10, Math.min(300, prefs.clipboardClearSeconds)),
      };
      getMock().settings.prefs = clamped;
      return { ok: true, prefs: { ...clamped } };
    }
    return callVaultCommand<{ ok: boolean; prefs: VaultSecurityPrefs }>("vault_update_prefs", {
      prefs,
    });
  },

  updateDuress: async (pin: string): Promise<{ ok: boolean; configured: boolean }> => {
    if (isPreviewMode()) {
      const trimmed = pin.trim();
      if (trimmed && trimmed.length < 4) throw new Error("Duress PIN tối thiểu 4 ký tự.");
      const s = getMock();
      s.duressPin = trimmed;
      s.settings.duressConfigured = Boolean(trimmed);
      pushMockAudit("duress_pin_updated");
      return { ok: true, configured: Boolean(trimmed) };
    }
    return callVaultCommand<{ ok: boolean; configured: boolean }>("vault_update_duress", { pin });
  },

  updateTelegram: async (
    config: VaultTelegramConfig
  ): Promise<{ ok: boolean; enabled: boolean; tokenConfigured: boolean; chatIdMasked: string }> => {
    if (isPreviewMode()) {
      const s = getMock();
      if (s.mode === "local") {
        throw new Error(
          "Tính năng thông báo Telegram Bot chỉ khả dụng ở chế độ Cloud Worker (Remote)."
        );
      }
      if (config.botToken.trim()) s.telegramToken = config.botToken.trim();
      if (config.chatId.trim()) s.telegramChatId = config.chatId.trim();
      s.settings.telegramEnabled = config.enabled;
      s.settings.telegramTokenConfigured = Boolean(s.telegramToken);
      s.settings.telegramChatIdMasked = s.telegramChatId
        ? maskTail(s.telegramChatId)
        : "";
      s.settings.telegramNotifyLoginOk = config.notifyLoginOk;
      s.settings.telegramNotifyLoginFail = config.notifyLoginFail;
      s.settings.telegramNotifyBackup = config.notifyBackup;
      pushMockAudit("telegram_config_updated");
      return {
        ok: true,
        enabled: config.enabled,
        tokenConfigured: s.settings.telegramTokenConfigured,
        chatIdMasked: s.settings.telegramChatIdMasked,
      };
    }
    return callVaultCommand<{
      ok: boolean;
      enabled: boolean;
      tokenConfigured: boolean;
      chatIdMasked: string;
    }>("vault_update_telegram", { config });
  },

  testTelegram: async (): Promise<{ ok: boolean }> => {
    if (isPreviewMode()) {
      const s = getMock();
      if (s.mode === "local") {
        throw new Error(
          "Tính năng thông báo Telegram Bot chỉ khả dụng ở chế độ Cloud Worker (Remote)."
        );
      }
      if (!s.telegramToken || !s.telegramChatId) {
        throw new Error("Chưa cấu hình Bot Token hoặc Chat ID Telegram.");
      }
      return { ok: true };
    }
    return callVaultCommand<{ ok: boolean }>("vault_test_telegram");
  },

  decodeMigration: async (uri: string): Promise<VaultMigratedOtpEntry[]> => {
    if (isPreviewMode()) {
      if (!uri.trim().startsWith("otpauth-migration://offline?")) {
        throw new Error("URI phải bắt đầu bằng otpauth-migration://offline?");
      }
      return [
        {
          name: "migrated.demo@example.com",
          issuer: "Google",
          secret: "JBSWY3DPEHPK3PXP",
          otp: { ...DEFAULT_OTP_CONFIG, issuer: "Google" },
        },
      ];
    }
    return callVaultCommand<VaultMigratedOtpEntry[]>("vault_decode_migration", { uri });
  },

  encodeMigration: async (entries: VaultMigratedOtpEntry[]): Promise<{ uri: string }> => {
    if (isPreviewMode()) {
      const payload = btoa(unescape(encodeURIComponent(JSON.stringify(entries))));
      return { uri: `otpauth-migration://offline?data=${encodeURIComponent(payload)}` };
    }
    return callVaultCommand<{ uri: string }>("vault_encode_migration", { entries });
  },
};
