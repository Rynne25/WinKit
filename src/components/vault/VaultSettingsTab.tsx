import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Bell,
  Database,
  FolderPlus,
  Globe,
  HardDrive,
  KeyRound,
  Loader2,
  Plus,
  Save,
  Send,
  Shield,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import { GlassCard } from "../GlassCard";
import { StatusBadge } from "../StatusBadge";
import { vaultClient } from "../../services/vaultClient";
import type {
  VaultMode,
  VaultSecurityPrefs,
  VaultSessionStatus,
  VaultSettingsOverview,
  VaultSnapshot,
  VaultSpace,
} from "../../types/vault";
import { DEFAULT_SECURITY_PREFS } from "../../types/vault";

export interface VaultSettingsTabProps {
  session: VaultSessionStatus;
  mode?: VaultMode;
  spaces: VaultSpace[];
  spaceAccountCounts: Record<string, number>;
  onOpenChangePin: () => void;
  onOpenArchive?: (tab: "import" | "export") => void;
  onSessionUrlUpdated: (configuredUrl: string) => void;
  onPrefsUpdated: (prefs: VaultSecurityPrefs) => void;
  onSpacesChanged: () => Promise<void>;
  onToast: (message: string) => void;
}

const SPACE_COLORS = [
  "#3b82f6",
  "#10b981",
  "#f59e0b",
  "#ef4444",
  "#8b5cf6",
  "#06b6d4",
  "#ec4899",
  "#64748b",
];

const SPACE_ICONS = ["briefcase", "user", "shield", "star", "globe", "folder", "key", "code"];

function formatViDate(ts?: number | null): string {
  if (!ts) return "—";
  const ms = ts > 1_000_000_000_000 ? ts : ts * 1000;
  return new Date(ms).toLocaleString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function VaultSettingsTab({
  session,
  mode,
  spaces,
  spaceAccountCounts,
  onOpenChangePin,
  onOpenArchive,
  onSessionUrlUpdated,
  onPrefsUpdated,
  onSpacesChanged,
  onToast,
}: VaultSettingsTabProps) {
  const effectiveMode = mode ?? session.mode ?? "remote";
  const isLocalMode = effectiveMode === "local";
  const [loading, setLoading] = useState(true);
  const [overview, setOverview] = useState<VaultSettingsOverview | null>(null);
  const [snapshots, setSnapshots] = useState<VaultSnapshot[]>([]);
  const [error, setError] = useState<string | null>(null);

  // Connection URL
  const [apiUrl, setApiUrl] = useState(session.configuredUrl || session.activeUrl || "");
  const [savingUrl, setSavingUrl] = useState(false);

  // Security prefs
  const [prefs, setPrefs] = useState<VaultSecurityPrefs>(DEFAULT_SECURITY_PREFS);
  const [savingPrefs, setSavingPrefs] = useState(false);

  // Duress PIN
  const [duressPin, setDuressPin] = useState("");
  const [savingDuress, setSavingDuress] = useState(false);

  // Telegram
  const [tgEnabled, setTgEnabled] = useState(false);
  const [tgToken, setTgToken] = useState("");
  const [tgChatId, setTgChatId] = useState("");
  const [tgLoginOk, setTgLoginOk] = useState(true);
  const [tgLoginFail, setTgLoginFail] = useState(true);
  const [tgBackup, setTgBackup] = useState(true);
  const [savingTg, setSavingTg] = useState(false);
  const [testingTg, setTestingTg] = useState(false);

  // Snapshots
  const [creatingSnap, setCreatingSnap] = useState(false);
  const [confirmDeleteSnapId, setConfirmDeleteSnapId] = useState<string | null>(null);
  const [deletingSnapId, setDeletingSnapId] = useState<string | null>(null);

  // Spaces CRUD
  const [spaceName, setSpaceName] = useState("");
  const [spaceColor, setSpaceColor] = useState(SPACE_COLORS[0]);
  const [spaceIcon, setSpaceIcon] = useState(SPACE_ICONS[0]);
  const [creatingSpace, setCreatingSpace] = useState(false);
  const [confirmDeleteSpaceId, setConfirmDeleteSpaceId] = useState<string | null>(null);
  const [deletingSpaceId, setDeletingSpaceId] = useState<string | null>(null);

  useEffect(() => {
    setApiUrl(session.configuredUrl || session.activeUrl || "");
  }, [session.configuredUrl, session.activeUrl]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [settingsRes, snapRes] = await Promise.all([
        vaultClient.getSettings(),
        vaultClient.listSnapshots().catch(() => ({ snapshots: [] as VaultSnapshot[] })),
      ]);
      setOverview(settingsRes);
      setPrefs(settingsRes.prefs);
      setTgEnabled(settingsRes.telegramEnabled);
      setTgLoginOk(settingsRes.telegramNotifyLoginOk);
      setTgLoginFail(settingsRes.telegramNotifyLoginFail);
      setTgBackup(settingsRes.telegramNotifyBackup);
      setSnapshots(snapRes.snapshots);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể tải cài đặt vault.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSaveUrl = async () => {
    setSavingUrl(true);
    try {
      const res = await vaultClient.saveApiUrl(apiUrl.trim());
      onSessionUrlUpdated(res.configuredUrl);
      onToast(
        res.configuredUrl
          ? "Đã lưu URL Worker mới."
          : "Đã xóa URL Worker mặc định."
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Không thể lưu URL API.");
    } finally {
      setSavingUrl(false);
    }
  };

  const handleSavePrefs = async () => {
    const autoLockMinutes = Math.max(1, Math.min(120, Math.round(Number(prefs.autoLockMinutes) || 5)));
    const clipboardClearSeconds = Math.max(
      10,
      Math.min(300, Math.round(Number(prefs.clipboardClearSeconds) || 45))
    );
    setSavingPrefs(true);
    try {
      const next: VaultSecurityPrefs = {
        ...prefs,
        autoLockMinutes,
        clipboardClearSeconds,
      };
      const res = await vaultClient.updatePrefs(next);
      setPrefs(res.prefs);
      onPrefsUpdated(res.prefs);
      onToast("Đã cập nhật tùy chọn bảo mật.");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Không thể lưu tùy chọn bảo mật.");
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleSaveDuress = async (clear = false) => {
    const value = clear ? "" : duressPin.trim();
    if (!clear && value.length < 4) {
      onToast("Mã PIN giả (Duress) tối thiểu 4 ký tự.");
      return;
    }
    setSavingDuress(true);
    try {
      const res = await vaultClient.updateDuress(value);
      setOverview((prev) => (prev ? { ...prev, duressConfigured: res.configured } : prev));
      setDuressPin("");
      onToast(res.configured ? "Đã đặt mã PIN giả (Duress)." : "Đã gỡ mã PIN giả.");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Không thể cập nhật PIN giả.");
    } finally {
      setSavingDuress(false);
    }
  };

  const handleSaveTelegram = async () => {
    setSavingTg(true);
    try {
      const res = await vaultClient.updateTelegram({
        enabled: tgEnabled,
        botToken: tgToken.trim(),
        chatId: tgChatId.trim(),
        notifyLoginOk: tgLoginOk,
        notifyLoginFail: tgLoginFail,
        notifyBackup: tgBackup,
      });
      setTgToken("");
      setTgChatId("");
      setOverview((prev) =>
        prev
          ? {
              ...prev,
              telegramEnabled: res.enabled,
              telegramTokenConfigured: res.tokenConfigured,
              telegramChatIdMasked: res.chatIdMasked,
              telegramNotifyLoginOk: tgLoginOk,
              telegramNotifyLoginFail: tgLoginFail,
              telegramNotifyBackup: tgBackup,
            }
          : prev
      );
      onToast("Đã lưu cấu hình cảnh báo Telegram.");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Không thể lưu cấu hình Telegram.");
    } finally {
      setSavingTg(false);
    }
  };

  const handleTestTelegram = async () => {
    setTestingTg(true);
    try {
      await vaultClient.testTelegram();
      onToast("Đã gửi tin nhắn kiểm tra tới Telegram.");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Gửi tin nhắn kiểm tra thất bại.");
    } finally {
      setTestingTg(false);
    }
  };

  const handleCreateSnapshot = async () => {
    setCreatingSnap(true);
    try {
      const res = await vaultClient.createSnapshot();
      setSnapshots((prev) => [res.snapshot, ...prev]);
      onToast(`Đã tạo snapshot (${res.snapshot.accountCount} tài khoản).`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Không thể tạo snapshot.");
    } finally {
      setCreatingSnap(false);
    }
  };

  const handleDeleteSnapshot = async (id: string) => {
    setDeletingSnapId(id);
    try {
      await vaultClient.deleteSnapshot(id);
      setSnapshots((prev) => prev.filter((s) => s.id !== id));
      setConfirmDeleteSnapId(null);
      onToast("Đã xóa snapshot.");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Không thể xóa snapshot.");
    } finally {
      setDeletingSnapId(null);
    }
  };

  const handleCreateSpace = async () => {
    const name = spaceName.trim();
    if (!name) {
      onToast("Vui lòng nhập tên Space.");
      return;
    }
    setCreatingSpace(true);
    try {
      await vaultClient.createSpace({
        name,
        icon: spaceIcon,
        color: spaceColor,
        sortOrder: spaces.length,
      });
      setSpaceName("");
      await onSpacesChanged();
      onToast(`Đã tạo Space "${name}".`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Không thể tạo Space.");
    } finally {
      setCreatingSpace(false);
    }
  };

  const handleDeleteSpace = async (id: string) => {
    setDeletingSpaceId(id);
    try {
      await vaultClient.deleteSpace(id);
      setConfirmDeleteSpaceId(null);
      await onSpacesChanged();
      onToast("Đã xóa Space.");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Không thể xóa Space.");
    } finally {
      setDeletingSpaceId(null);
    }
  };

  if (loading && !overview) {
    return (
      <GlassCard className="p-8 flex items-center justify-center gap-2 text-[var(--text-secondary)]">
        <Loader2 className="h-4.5 w-4.5 animate-spin" />
        <span className="text-[13px]">Đang tải cài đặt...</span>
      </GlassCard>
    );
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-[17px] font-semibold">Cài đặt & Bảo mật Vault</h2>
        <p className="text-[12.5px] text-[var(--text-secondary)]">
          Quản lý kết nối Worker, mã PIN, thời gian tự khóa, Telegram, snapshot D1/R2 và không gian (Spaces).
        </p>
      </div>

      {error ? (
        <div
          className="rounded-[var(--radius-md)] p-3.5 text-[13px]"
          style={{
            backgroundColor: "var(--status-error-bg)",
            border: "1px solid var(--status-error-border)",
            color: "var(--status-error-fg)",
          }}
        >
          {error}
        </div>
      ) : null}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* 1. Connection & Storage Mode */}
        <GlassCard spotlight={false} className="p-5 space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="h-8 w-8 rounded-[var(--radius-sm)] flex items-center justify-center bg-[var(--surface-subtle)] border border-[var(--border-subtle)]">
                {isLocalMode ? (
                  <HardDrive className="h-4 w-4" strokeWidth={1.75} />
                ) : (
                  <Globe className="h-4 w-4" strokeWidth={1.75} />
                )}
              </div>
              <div>
                <h3 className="text-[14.5px] font-semibold">
                  {isLocalMode ? "Kho Cục Bộ (Offline)" : "Kết nối & Bảo mật URL"}
                </h3>
                <p className="text-[12px] text-[var(--text-tertiary)]">
                  {isLocalMode
                    ? "Lưu trữ mã hóa độc lập ngay trên máy Windows"
                    : "Endpoint Cloudflare Worker đang sử dụng"}
                </p>
              </div>
            </div>
            {isLocalMode ? <StatusBadge tone="success" label="AES-256-GCM" /> : null}
          </div>

          {isLocalMode ? (
            <div
              className="rounded-[var(--radius-sm)] p-3 flex items-start gap-2.5 text-[12.5px]"
              style={{
                backgroundColor: "var(--status-success-bg)",
                border: "1px solid var(--status-success-border)",
                color: "var(--status-success-fg)",
              }}
            >
              <Shield className="h-4 w-4 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <div className="font-medium">
                  Đang chạy Kho Cục Bộ (mã hóa AES-256-GCM trên máy)
                </div>
                <div className="text-[11.5px] opacity-90">
                  Dữ liệu được dẫn xuất khóa PBKDF2 từ mã PIN của bạn và lưu tại máy này. Bạn có thể nhập URL Cloud Worker bên dưới nếu muốn chuẩn bị cho đồng bộ đa thiết bị.
                </div>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              <StatusBadge
                tone={session.hasCookie || session.authenticated ? "success" : "warning"}
                label={
                  session.hasCookie || session.authenticated
                    ? "Cookie phiên: Hợp lệ"
                    : "Cookie phiên: Chưa có"
                }
              />
              <StatusBadge
                tone={overview?.r2Configured ? "success" : "neutral"}
                label={overview?.r2Configured ? "R2 Backup: Đã bật" : "R2 Backup: Chưa cấu hình"}
              />
              <StatusBadge
                tone={session.remembered ? "success" : "neutral"}
                label={session.remembered ? "Ghi nhớ: Windows CredMan" : "Ghi nhớ: Tắt"}
              />
            </div>
          )}

          {isLocalMode ? (
            <div className="flex flex-wrap gap-2">
              <StatusBadge
                tone={session.remembered ? "success" : "neutral"}
                label={session.remembered ? "Ghi nhớ: Windows CredMan" : "Ghi nhớ: Tắt"}
              />
              <StatusBadge tone="neutral" label="Không gửi dữ liệu ra ngoài" withDot={false} />
            </div>
          ) : null}

          <div className="space-y-1.5">
            <label className="text-[12px] text-[var(--text-secondary)]">
              {isLocalMode
                ? "URL Cloud Worker (tùy chọn lưu cục bộ để chuyển sang Cloud)"
                : "URL Worker (lưu cục bộ tại máy này)"}
            </label>
            <div className="flex items-center gap-2">
              <input
                type="url"
                value={apiUrl}
                onChange={(e) => setApiUrl(e.target.value)}
                placeholder="https://your-worker.workers.dev"
                className="glass-input flex-1"
              />
              <button
                type="button"
                className="btn-primary shrink-0"
                onClick={() => void handleSaveUrl()}
                disabled={savingUrl}
              >
                {savingUrl ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                <span>Lưu</span>
              </button>
            </div>
            {!isLocalMode && session.activeUrl ? (
              <p className="text-[11.5px] text-[var(--text-tertiary)] truncate">
                Đang kết nối: <span className="font-mono">{session.activeUrl}</span>
              </p>
            ) : null}
          </div>
        </GlassCard>

        {/* 2. Change PIN card */}
        <GlassCard spotlight={false} className="p-5 flex flex-col justify-between gap-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="h-8 w-8 rounded-[var(--radius-sm)] flex items-center justify-center bg-[var(--surface-subtle)] border border-[var(--border-subtle)]">
                <KeyRound className="h-4 w-4" strokeWidth={1.75} />
              </div>
              <div>
                <h3 className="text-[14.5px] font-semibold">Đổi mã PIN chính</h3>
                <p className="text-[12px] text-[var(--text-tertiary)]">
                  Cập nhật PIN đăng nhập vault mà không làm gián đoạn phiên hiện tại
                </p>
              </div>
            </div>
            <StatusBadge tone="success" label="Đang bảo vệ" />
          </div>

          <p className="text-[12.5px] text-[var(--text-secondary)]">
            {mode === "local"
              ? "Khi đổi mã PIN, tệp Kho Cục Bộ AES-256-GCM sẽ được mã hóa lại bằng khóa mới và đồng bộ phiên lưu trên máy."
              : "Khi đổi mã PIN, Worker sẽ làm mới cookie phiên (`session_version`) và đồng bộ lại Windows Credential Manager nếu bạn đang bật ghi nhớ phiên."}
          </p>

          <div className="flex justify-end">
            <button type="button" className="btn-primary" onClick={onOpenChangePin}>
              <KeyRound className="h-3.5 w-3.5" />
              <span>Mở hộp thoại đổi PIN</span>
            </button>
          </div>
        </GlassCard>

        {/* 3. Security Preferences */}
        <GlassCard spotlight={false} className="p-5 space-y-4">
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-[var(--radius-sm)] flex items-center justify-center bg-[var(--surface-subtle)] border border-[var(--border-subtle)]">
              <Shield className="h-4 w-4" strokeWidth={1.75} />
            </div>
            <div>
              <h3 className="text-[14.5px] font-semibold">Tùy chọn bảo mật</h3>
              <p className="text-[12px] text-[var(--text-tertiary)]">
                Thời gian tự khóa & tự xóa clipboard
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex flex-col justify-between gap-1.5 h-full">
              <span className="text-[12px] text-[var(--text-secondary)]">
                Tự khóa (1–120 phút)
              </span>
              <input
                type="number"
                min={1}
                max={120}
                value={prefs.autoLockMinutes}
                onChange={(e) =>
                  setPrefs((p) => ({ ...p, autoLockMinutes: Number(e.target.value) }))
                }
                className="glass-input tabular-nums"
              />
            </label>
            <label className="flex flex-col justify-between gap-1.5 h-full">
              <span className="text-[12px] text-[var(--text-secondary)]">
                Tự xóa clipboard (10–300 giây)
              </span>
              <input
                type="number"
                min={10}
                max={300}
                value={prefs.clipboardClearSeconds}
                onChange={(e) =>
                  setPrefs((p) => ({ ...p, clipboardClearSeconds: Number(e.target.value) }))
                }
                className="glass-input tabular-nums"
              />
            </label>
          </div>

          <label className="flex items-center gap-2.5 text-[13px] cursor-pointer">
            <input
              type="checkbox"
              checked={prefs.privacyBlurDefault}
              onChange={(e) =>
                setPrefs((p) => ({ ...p, privacyBlurDefault: e.target.checked }))
              }
              className="h-4 w-4 rounded accent-[var(--accent-bg)]"
            />
            <span>Bật sẵn chế độ làm mờ (Privacy Blur) khi mở Vault</span>
          </label>

          <div className="space-y-1.5">
            <label className="text-[12px] text-[var(--text-secondary)]">
              Chế độ hiển thị mặc định
            </label>
            <select
              value={prefs.viewMode || "grid"}
              onChange={(e) =>
                setPrefs((p) => ({
                  ...p,
                  viewMode: e.target.value as VaultSecurityPrefs["viewMode"],
                }))
              }
              className="glass-input"
            >
              <option value="grid" className="bg-[var(--surface-elevated)] text-[var(--text-primary)]">
                Lưới (Cards)
              </option>
              <option value="row" className="bg-[var(--surface-elevated)] text-[var(--text-primary)]">
                Hàng ngang (Compact Row)
              </option>
              <option value="table" className="bg-[var(--surface-elevated)] text-[var(--text-primary)]">
                Bảng (Table View)
              </option>
            </select>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              className="btn-primary"
              onClick={() => void handleSavePrefs()}
              disabled={savingPrefs}
            >
              {savingPrefs ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
              <span>Lưu tùy chọn</span>
            </button>
          </div>
        </GlassCard>

        {/* 4. Duress / Decoy PIN */}
        <GlassCard spotlight={false} className="p-5 space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="h-8 w-8 rounded-[var(--radius-sm)] flex items-center justify-center bg-[var(--surface-subtle)] border border-[var(--border-subtle)]">
                <ShieldAlert className="h-4 w-4" strokeWidth={1.75} />
              </div>
              <div>
                <h3 className="text-[14.5px] font-semibold">Mã PIN giả (Duress / Decoy)</h3>
                <p className="text-[12px] text-[var(--text-tertiary)]">
                  Đăng nhập khẩn cấp mở vault trống an toàn
                </p>
              </div>
            </div>
            <StatusBadge
              tone={overview?.duressConfigured ? "warning" : "neutral"}
              label={overview?.duressConfigured ? "Đã cấu hình" : "Chưa bật"}
            />
          </div>

          <div
            className="rounded-[var(--radius-sm)] p-3 flex items-start gap-2 text-[12px]"
            style={{
              backgroundColor: "var(--status-warning-bg)",
              border: "1px solid var(--status-warning-border)",
              color: "var(--status-warning-fg)",
            }}
          >
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>
              Khi nhập mã PIN giả ở màn hình mở khóa, ứng dụng sẽ chỉ hiển thị kho tài khoản trống/an toàn và ẩn toàn bộ dữ liệu thật.
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="password"
              value={duressPin}
              onChange={(e) => setDuressPin(e.target.value)}
              placeholder="Nhập PIN giả mới (tối thiểu 4 ký tự)"
              className="glass-input flex-1 min-w-[180px]"
            />
            <button
              type="button"
              className="btn-primary shrink-0"
              disabled={savingDuress}
              onClick={() => void handleSaveDuress(false)}
            >
              {savingDuress ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
              <span>Đặt PIN giả</span>
            </button>
            {overview?.duressConfigured ? (
              <button
                type="button"
                className="btn-secondary shrink-0"
                disabled={savingDuress}
                onClick={() => void handleSaveDuress(true)}
              >
                Gỡ bỏ
              </button>
            ) : null}
          </div>
        </GlassCard>
      </div>

      {/* 5. Telegram Alerts */}
      <GlassCard spotlight={false} className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-[var(--radius-sm)] flex items-center justify-center bg-[var(--surface-subtle)] border border-[var(--border-subtle)]">
              <Bell className="h-4 w-4" strokeWidth={1.75} />
            </div>
            <div>
              <h3 className="text-[14.5px] font-semibold">Cảnh báo Telegram</h3>
              <p className="text-[12px] text-[var(--text-tertiary)]">
                Nhận thông báo khi đăng nhập, nhập sai PIN hoặc tạo bản sao lưu
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {isLocalMode ? (
              <StatusBadge tone="neutral" label="Khả dụng khi kết nối Cloud Worker" withDot={false} />
            ) : (
              <>
                <StatusBadge
                  tone={overview?.telegramTokenConfigured ? "success" : "neutral"}
                  label={overview?.telegramTokenConfigured ? "Token: Đã lưu" : "Token: Chưa đặt"}
                />
                {overview?.telegramChatIdMasked ? (
                  <StatusBadge
                    tone="neutral"
                    label={`Chat: ${overview.telegramChatIdMasked}`}
                    withDot={false}
                  />
                ) : null}
              </>
            )}
          </div>
        </div>

        {isLocalMode ? (
          <div className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-3.5 py-2.5 text-[12.5px] text-[var(--text-secondary)]">
            Khả dụng khi kết nối Cloud Worker. Kho Cục Bộ chạy hoàn toàn ngoại tuyến nên không gửi thông báo qua Telegram Bot.
          </div>
        ) : null}

        <label className={`flex items-center gap-2.5 text-[13px] font-medium ${isLocalMode ? "opacity-60 cursor-not-allowed" : "cursor-pointer"}`}>
          <input
            type="checkbox"
            checked={tgEnabled}
            disabled={isLocalMode}
            onChange={(e) => setTgEnabled(e.target.checked)}
            className="h-4 w-4 rounded accent-[var(--accent-bg)]"
          />
          <span>Bật gửi cảnh báo qua Bot Telegram</span>
        </label>

        <div className={`grid grid-cols-1 md:grid-cols-2 gap-3 ${isLocalMode ? "opacity-60" : ""}`}>
          <label className="space-y-1.5">
            <span className="text-[12px] text-[var(--text-secondary)]">
              Bot Token (để trống để giữ nguyên token cũ)
            </span>
            <input
              type="password"
              value={tgToken}
              disabled={isLocalMode}
              onChange={(e) => setTgToken(e.target.value)}
              placeholder={overview?.telegramTokenConfigured ? "••••••••••••••••" : "123456:ABC-DEF..."}
              className="glass-input font-mono"
            />
          </label>
          <label className="space-y-1.5">
            <span className="text-[12px] text-[var(--text-secondary)]">
              Chat ID (hiện tại: {overview?.telegramChatIdMasked || "chưa đặt"})
            </span>
            <input
              type="text"
              value={tgChatId}
              disabled={isLocalMode}
              onChange={(e) => setTgChatId(e.target.value)}
              placeholder={overview?.telegramChatIdMasked || "Để trống để giữ nguyên"}
              className="glass-input font-mono"
            />
          </label>
        </div>

        <div className={`flex flex-wrap items-center gap-5 text-[13px] ${isLocalMode ? "opacity-60" : ""}`}>
          <label className={`flex items-center gap-2 ${isLocalMode ? "cursor-not-allowed" : "cursor-pointer"}`}>
            <input
              type="checkbox"
              checked={tgLoginOk}
              disabled={isLocalMode}
              onChange={(e) => setTgLoginOk(e.target.checked)}
              className="h-4 w-4 rounded accent-[var(--accent-bg)]"
            />
            <span>Đăng nhập thành công</span>
          </label>
          <label className={`flex items-center gap-2 ${isLocalMode ? "cursor-not-allowed" : "cursor-pointer"}`}>
            <input
              type="checkbox"
              checked={tgLoginFail}
              disabled={isLocalMode}
              onChange={(e) => setTgLoginFail(e.target.checked)}
              className="h-4 w-4 rounded accent-[var(--accent-bg)]"
            />
            <span>Đăng nhập thất bại</span>
          </label>
          <label className={`flex items-center gap-2 ${isLocalMode ? "cursor-not-allowed" : "cursor-pointer"}`}>
            <input
              type="checkbox"
              checked={tgBackup}
              disabled={isLocalMode}
              onChange={(e) => setTgBackup(e.target.checked)}
              className="h-4 w-4 rounded accent-[var(--accent-bg)]"
            />
            <span>Tạo snapshot / backup</span>
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            className="btn-secondary"
            disabled={isLocalMode || testingTg || !overview?.telegramTokenConfigured}
            onClick={() => void handleTestTelegram()}
          >
            {testingTg ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
            <span>Gửi tin nhắn kiểm tra</span>
          </button>
          <button
            type="button"
            className="btn-primary"
            disabled={isLocalMode || savingTg}
            onClick={() => void handleSaveTelegram()}
          >
            {savingTg ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            <span>Lưu cấu hình Telegram</span>
          </button>
        </div>
      </GlassCard>

      {/* 6. Snapshots (Local / D1 / R2 Backup) */}
      <GlassCard spotlight={false} className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-[var(--radius-sm)] flex items-center justify-center bg-[var(--surface-subtle)] border border-[var(--border-subtle)]">
              <Database className="h-4 w-4" strokeWidth={1.75} />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-[14.5px] font-semibold">
                  {isLocalMode ? "Snapshots (Sao lưu cục bộ)" : "Snapshots (Sao lưu D1 / R2)"}
                </h3>
                {isLocalMode ? (
                  <StatusBadge
                    tone="neutral"
                    label="R2 Cloud: Khả dụng khi kết nối Cloud Worker"
                    withDot={false}
                  />
                ) : null}
              </div>
              <p className="text-[12px] text-[var(--text-tertiary)]">
                {isLocalMode
                  ? "Ảnh chụp nhanh toàn bộ dữ liệu cục bộ để khôi phục trên máy này (R2 cloud khả dụng khi kết nối Cloud Worker)"
                  : "Ảnh chụp nhanh toàn bộ dữ liệu vault để khôi phục khi cần"}
              </p>
            </div>
          </div>
          <button
            type="button"
            className="btn-primary"
            disabled={creatingSnap}
            onClick={() => void handleCreateSnapshot()}
          >
            {creatingSnap ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
            <span>Tạo snapshot ngay</span>
          </button>
        </div>

        {snapshots.length === 0 ? (
          <div className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-4 text-center text-[13px] text-[var(--text-secondary)]">
            Chưa có bản snapshot nào. Nhấn &ldquo;Tạo snapshot ngay&rdquo; để sao lưu.
          </div>
        ) : (
          <div className="space-y-2">
            {snapshots.map((snap) => {
              const isConfirming = confirmDeleteSnapId === snap.id;
              return (
                <div
                  key={snap.id}
                  className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                    <StatusBadge
                      tone={snap.storage.toLowerCase() === "r2" ? "success" : "neutral"}
                      label={snap.storage.toUpperCase()}
                    />
                    <span className="text-[13px] font-medium truncate">
                      {snap.label || snap.id}
                    </span>
                    <span className="text-[12px] text-[var(--text-tertiary)] tabular-nums">
                      {snap.accountCount} TK · {formatBytes(snap.sizeBytes)}
                    </span>
                    <span className="text-[12px] text-[var(--text-tertiary)]">
                      {formatViDate(snap.createdAt)}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {isConfirming ? (
                      <>
                        <button
                          type="button"
                          className="btn-ghost !h-7 !px-2 !text-[12px]"
                          onClick={() => setConfirmDeleteSnapId(null)}
                        >
                          Hủy
                        </button>
                        <button
                          type="button"
                          className="btn-secondary !h-7 !px-2.5 !text-[12px]"
                          style={{
                            backgroundColor: "var(--status-error-bg)",
                            color: "var(--status-error-fg)",
                            borderColor: "var(--status-error-border)",
                          }}
                          disabled={deletingSnapId === snap.id}
                          onClick={() => void handleDeleteSnapshot(snap.id)}
                        >
                          {deletingSnapId === snap.id ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : null}
                          <span>Xác nhận xóa</span>
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="btn-ghost !h-7 !px-2 !text-[12px]"
                        style={{ color: "var(--status-error-fg)" }}
                        onClick={() => setConfirmDeleteSnapId(snap.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Xóa</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </GlassCard>

      {/* 7. Spaces CRUD */}
      <GlassCard spotlight={false} className="p-5 space-y-4">
        <div className="flex items-center gap-2.5">
          <div className="h-8 w-8 rounded-[var(--radius-sm)] flex items-center justify-center bg-[var(--surface-subtle)] border border-[var(--border-subtle)]">
            <FolderPlus className="h-4 w-4" strokeWidth={1.75} />
          </div>
          <div>
            <h3 className="text-[14.5px] font-semibold">Quản lý không gian (Spaces)</h3>
            <p className="text-[12px] text-[var(--text-tertiary)]">
              Phân nhóm tài khoản theo dự án hoặc mục đích sử dụng
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={spaceName}
            onChange={(e) => setSpaceName(e.target.value)}
            placeholder="Tên Space mới..."
            className="glass-input flex-1 min-w-[180px]"
            onKeyDown={(e) => {
              if (e.key === "Enter") void handleCreateSpace();
            }}
          />
          <select
            value={spaceIcon}
            onChange={(e) => setSpaceIcon(e.target.value)}
            className="glass-input !w-auto min-w-[120px]"
            aria-label="Biểu tượng Space"
          >
            {SPACE_ICONS.map((ic) => (
              <option key={ic} value={ic}>
                {ic}
              </option>
            ))}
          </select>
          <div className="flex items-center gap-1.5 px-2 py-1 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-subtle)]">
            {SPACE_COLORS.map((color) => (
              <button
                key={color}
                type="button"
                onClick={() => setSpaceColor(color)}
                className={`h-5 w-5 rounded-full transition-transform ${
                  spaceColor === color
                    ? "scale-110 ring-2 ring-[var(--text-primary)] ring-offset-1 ring-offset-[var(--surface-card)]"
                    : "opacity-75 hover:opacity-100"
                }`}
                style={{ backgroundColor: color }}
                aria-label={`Chọn màu ${color}`}
              />
            ))}
          </div>
          <button
            type="button"
            className="btn-primary shrink-0"
            disabled={creatingSpace || !spaceName.trim()}
            onClick={() => void handleCreateSpace()}
          >
            {creatingSpace ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
            <span>Thêm Space</span>
          </button>
        </div>

        {spaces.length === 0 ? (
          <div className="text-[12.5px] text-[var(--text-tertiary)]">
            Chưa có Space nào được tạo.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {spaces.map((sp) => {
              const count = spaceAccountCounts[sp.id] ?? 0;
              const isConfirming = confirmDeleteSpaceId === sp.id;
              return (
                <div
                  key={sp.id}
                  className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-3 py-2.5 flex items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="h-3 w-3 rounded-full shrink-0"
                      style={{ backgroundColor: sp.color || "#3b82f6" }}
                    />
                    <div className="min-w-0">
                      <div className="text-[13px] font-medium truncate">{sp.name}</div>
                      <div className="text-[11px] text-[var(--text-tertiary)]">
                        {count} tài khoản · {sp.icon}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {isConfirming ? (
                      <>
                        <button
                          type="button"
                          className="btn-ghost !h-7 !px-1.5 !text-[11.5px]"
                          onClick={() => setConfirmDeleteSpaceId(null)}
                        >
                          Hủy
                        </button>
                        <button
                          type="button"
                          className="btn-secondary !h-7 !px-2 !text-[11.5px]"
                          style={{
                            backgroundColor: "var(--status-error-bg)",
                            color: "var(--status-error-fg)",
                            borderColor: "var(--status-error-border)",
                          }}
                          disabled={deletingSpaceId === sp.id}
                          onClick={() => void handleDeleteSpace(sp.id)}
                        >
                          Xóa
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="btn-ghost !h-7 !w-7 !p-0"
                        style={{ color: "var(--status-error-fg)" }}
                        title="Xóa Space"
                        onClick={() => setConfirmDeleteSpaceId(sp.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </GlassCard>

      {/* 8. Quick Import / Export */}
      {onOpenArchive ? (
        <GlassCard spotlight={false} className="p-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-[14.5px] font-semibold">Sao lưu ngoại tuyến & Nhập dữ liệu</h3>
            <p className="text-[12px] text-[var(--text-tertiary)]">
              Xuất file TXT / CSV / JSON / .vault.enc mã hóa hoặc nhập hàng loạt từ clipboard, otpauth:// và Google Authenticator.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              className="btn-secondary"
              onClick={() => onOpenArchive("export")}
            >
              Xuất file
            </button>
            <button
              type="button"
              className="btn-primary"
              onClick={() => onOpenArchive("import")}
            >
              Nhập file
            </button>
          </div>
        </GlassCard>
      ) : null}
    </div>
  );
}
