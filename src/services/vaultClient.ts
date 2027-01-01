import { invoke } from "@tauri-apps/api/core";
import { isPreviewMode, isTauriRuntime } from "./tauriClient";
import type {
  VaultAccount,
  VaultAccountUpsert,
  VaultExportResult,
  VaultImportResult,
  VaultListAccountsResult,
  VaultOtpConfig,
  VaultParsedOtpauth,
  VaultPasswordOptions,
  VaultQrResult,
  VaultServiceType,
  VaultSessionStatus,
  VaultSpace,
  VaultSpaceInput,
  VaultTotpCode,
  VaultTotpRefreshItem,
} from "../types/vault";
import { DEFAULT_OTP_CONFIG } from "../types/vault";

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

interface MockState {
  configuredUrl: string;
  activeUrl: string;
  authenticated: boolean;
  isDecoy: boolean;
  remembered: boolean;
  accounts: VaultAccount[];
  spaces: VaultSpace[];
}

const MOCK_NOW = Math.floor(Date.now() / 1000);

function createMockState(): MockState {
  return {
    configuredUrl: "",
    activeUrl: "",
    authenticated: false,
    isDecoy: false,
    remembered: false,
    spaces: [
      { id: "sp-work", name: "Công việc", icon: "briefcase", color: "#3b82f6", sortOrder: 0, createdAt: MOCK_NOW - 86400 },
      { id: "sp-personal", name: "Cá nhân", icon: "user", color: "#10b981", sortOrder: 1, createdAt: MOCK_NOW - 43200 },
    ],
    accounts: [
      {
        id: "acc-1",
        email: "dev@example.com",
        password: "Demo!Password92",
        secret: "JBSWY3DPEHPK3PXP",
        cleanSecret: "JBSWY3DPEHPK3PXP",
        strippedChars: "",
        note: "Tài khoản GitHub demo (chế độ preview)",
        backupCodes: [
          { code: "1234-5678", used: false },
          { code: "8765-4321", used: true },
        ],
        recoveryEmail: "recovery@example.com",
        recoveryPhone: "",
        birthDate: "",
        createdHint: "",
        source: "",
        proxyHint: "",
        appPasswords: [],
        customFields: [],
        otp: { ...DEFAULT_OTP_CONFIG, issuer: "GitHub" },
        pinned: true,
        status: "live",
        tags: ["dev", "primary"],
        spaceId: "sp-work",
        serviceType: "github",
        isDecoy: false,
        lastCheckedAt: MOCK_NOW - 3600,
        deletedAt: null,
        duplicateCount: 0,
        createdAt: MOCK_NOW - 86400 * 5,
        updatedAt: MOCK_NOW - 3600,
        totp: null,
      },
      {
        id: "acc-2",
        email: "mail.demo@example.com",
        password: "Sample#Key4481",
        secret: "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ",
        cleanSecret: "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ",
        strippedChars: "",
        note: "Email chính preview",
        backupCodes: [],
        recoveryEmail: "",
        recoveryPhone: "",
        birthDate: "",
        createdHint: "",
        source: "",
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
        lastCheckedAt: null,
        deletedAt: null,
        duplicateCount: 0,
        createdAt: MOCK_NOW - 86400 * 2,
        updatedAt: MOCK_NOW - 7200,
        totp: null,
      },
    ],
  };
}

let mockState: MockState | null = null;
function getMock(): MockState {
  if (!mockState) mockState = createMockState();
  return mockState;
}

function mockStatus(): VaultSessionStatus {
  const s = getMock();
  return {
    configuredUrl: s.configuredUrl,
    activeUrl: s.activeUrl,
    authenticated: s.authenticated,
    isDecoy: s.isDecoy,
    remembered: s.remembered,
    serverTime: Math.floor(Date.now() / 1000),
    autoLockSeconds: 300,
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
  const now = Math.floor(Date.now() / 1000);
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

/* -------------------------------------------------------------------------- */
/* Public client API                                                          */
/* -------------------------------------------------------------------------- */

export const vaultClient = {
  getStatus: async (): Promise<VaultSessionStatus> => {
    if (isPreviewMode()) return mockStatus();
    return callVaultCommand<VaultSessionStatus>("vault_get_status");
  },

  tryRestoreSession: async (): Promise<VaultSessionStatus> => {
    if (isPreviewMode()) return mockStatus();
    return callVaultCommand<VaultSessionStatus>("vault_try_restore_session");
  },

  login: async (apiUrl: string, pin: string, remember: boolean): Promise<VaultSessionStatus> => {
    if (isPreviewMode()) {
      const url = apiUrl.trim();
      if (!url) throw new Error("Vui lòng nhập URL API Worker.");
      if (pin.trim().length < 4) throw new Error("Mã PIN phải có ít nhất 4 ký tự.");
      const s = getMock();
      s.configuredUrl = url;
      s.activeUrl = url;
      s.authenticated = true;
      s.remembered = remember;
      s.isDecoy = false;
      return mockStatus();
    }
    return callVaultCommand<VaultSessionStatus>("vault_login", { apiUrl, pin, remember });
  },

  logout: async (forgetRemembered: boolean): Promise<VaultSessionStatus> => {
    if (isPreviewMode()) {
      const s = getMock();
      s.authenticated = false;
      if (forgetRemembered) s.remembered = false;
      return mockStatus();
    }
    return callVaultCommand<VaultSessionStatus>("vault_logout", { forgetRemembered });
  },

  listAccounts: async (trash: boolean): Promise<VaultListAccountsResult> => {
    if (isPreviewMode()) {
      const s = getMock();
      const filtered = s.accounts.filter((a) => (trash ? a.deletedAt != null : a.deletedAt == null));
      return {
        accounts: filtered,
        isDecoy: s.isDecoy,
        serverTime: Math.floor(Date.now() / 1000),
      };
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
        if (item.secret.trim()) {
          out[item.id] = computePseudoTotp(item.id, item.otp.period, item.otp.digits, nowSec);
        }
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
      s.accounts[idx] = upsertToAccount(id, account, s.accounts[idx]);
      return { ok: true, id };
    }
    return callVaultCommand<{ ok: boolean; id: string }>("vault_update_account", { id, account });
  },

  deleteAccount: async (id: string, hard: boolean): Promise<{ ok: boolean }> => {
    if (isPreviewMode()) {
      const s = getMock();
      if (hard) {
        s.accounts = s.accounts.filter((a) => a.id !== id);
      } else {
        const target = s.accounts.find((a) => a.id === id);
        if (target) target.deletedAt = Math.floor(Date.now() / 1000);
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
      const now = Math.floor(Date.now() / 1000);
      const target = getMock().accounts.find((a) => a.id === id);
      if (target) target.lastCheckedAt = now;
      return { ok: true, lastCheckedAt: now };
    }
    return callVaultCommand<{ ok: boolean; lastCheckedAt: number }>("vault_mark_checked", { id });
  },

  getAccountQr: async (id: string): Promise<VaultQrResult> => {
    if (isPreviewMode()) {
      const acc = getMock().accounts.find((a) => a.id === id);
      if (!acc || !acc.cleanSecret) {
        throw new Error("Tài khoản chưa có khóa 2FA (secret) để tạo mã QR.");
      }
      const issuer = encodeURIComponent(acc.otp.issuer || acc.serviceType);
      const label = encodeURIComponent(acc.email);
      const uri = `otpauth://totp/${issuer}:${label}?secret=${acc.cleanSecret}&issuer=${issuer}&algorithm=${acc.otp.algorithm}&digits=${acc.otp.digits}&period=${acc.otp.period}`;
      return { svg: buildMockQrSvg(uri), uri, cleanSecret: acc.cleanSecret };
    }
    return callVaultCommand<VaultQrResult>("vault_get_account_qr", { id });
  },

  listSpaces: async (): Promise<VaultSpace[]> => {
    if (isPreviewMode()) return [...getMock().spaces];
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
      const parsed = JSON.parse(archiveJson) as { accounts?: VaultAccountUpsert[] };
      if (!Array.isArray(parsed.accounts)) {
        throw new Error("Tệp lưu trữ không đúng định dạng.");
      }
      return { accounts: parsed.accounts };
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
      return { imported, failed: errors.length, errors };
    }
    return callVaultCommand<VaultImportResult>("vault_import_accounts", { accounts });
  },
};
