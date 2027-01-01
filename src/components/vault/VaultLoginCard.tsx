import { useEffect, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import {
  Check,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Save,
  Server,
  ShieldCheck,
} from "lucide-react";
import { GlassCard } from "../GlassCard";
import { StatusBadge } from "../StatusBadge";
import { vaultClient } from "../../services/vaultClient";

interface VaultLoginCardProps {
  defaultApiUrl: string;
  hasCookie?: boolean;
  submitting: boolean;
  error: string | null;
  onSubmit: (apiUrl: string, pin: string, remember: boolean) => Promise<void>;
  onUrlSaved?: (configuredUrl: string) => void;
  onOpenConsumeShare?: () => void;
}

export function VaultLoginCard({
  defaultApiUrl,
  hasCookie = false,
  submitting,
  error,
  onSubmit,
  onUrlSaved,
  onOpenConsumeShare,
}: VaultLoginCardProps) {
  const reduceMotion = useReducedMotion();
  const [apiUrl, setApiUrl] = useState(defaultApiUrl);
  const [savedUrl, setSavedUrl] = useState(defaultApiUrl);
  const [pin, setPin] = useState("");
  const [remember, setRemember] = useState(false);
  const [showPin, setShowPin] = useState(false);
  const [savingUrl, setSavingUrl] = useState(false);
  const [urlSavedNotice, setUrlSavedNotice] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (defaultApiUrl && !apiUrl) {
      setApiUrl(defaultApiUrl);
    }
    setSavedUrl(defaultApiUrl);
  }, [defaultApiUrl]); // eslint-disable-line react-hooks/exhaustive-deps

  const displayError = localError || error;
  const urlDirty = apiUrl.trim().replace(/\/+$/, "") !== savedUrl.trim().replace(/\/+$/, "");

  const handleSaveUrl = async () => {
    setLocalError(null);
    setUrlSavedNotice(false);
    const trimmed = apiUrl.trim().replace(/\/+$/, "");
    if (trimmed && !/^https?:\/\//i.test(trimmed)) {
      setLocalError("URL API phải bắt đầu bằng https:// hoặc http://.");
      return;
    }
    setSavingUrl(true);
    try {
      const res = await vaultClient.saveApiUrl(trimmed);
      setApiUrl(res.configuredUrl);
      setSavedUrl(res.configuredUrl);
      onUrlSaved?.(res.configuredUrl);
      setUrlSavedNotice(true);
      window.setTimeout(() => setUrlSavedNotice(false), 2200);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : "Không thể lưu URL API.");
    } finally {
      setSavingUrl(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    const trimmedUrl = apiUrl.trim();
    if (!trimmedUrl) {
      setLocalError("Vui lòng nhập URL máy chủ API Worker của bạn.");
      return;
    }
    if (!/^https?:\/\//i.test(trimmedUrl)) {
      setLocalError("URL API phải bắt đầu bằng https:// hoặc http://.");
      return;
    }
    if (pin.trim().length === 0) {
      setLocalError("Vui lòng nhập mã PIN để mở khóa Vault.");
      return;
    }
    await onSubmit(trimmedUrl.replace(/\/+$/, ""), pin, remember);
  };

  return (
    <div className="flex items-center justify-center min-h-[68vh] px-4 py-8">
      <motion.div
        initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 12, scale: 0.98 }}
        animate={reduceMotion ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.24, ease: [0.23, 1, 0.32, 1] }}
        className="w-full max-w-[460px]"
      >
        <GlassCard className="p-7 space-y-6" spotlight>
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3.5">
              <div className="h-11 w-11 rounded-[var(--radius-md)] flex items-center justify-center shrink-0 border border-[var(--border-strong)] bg-[var(--surface-subtle)] text-[var(--text-primary)]">
                <ShieldCheck className="h-5 w-5" strokeWidth={1.85} aria-hidden="true" />
              </div>
              <div className="space-y-1">
                <h1 className="text-[20px] font-semibold tracking-tight leading-snug">
                  Mở khóa 2FA Vault
                </h1>
                <p className="text-[13px] text-[var(--text-secondary)]">
                  Kết nối tới Worker lưu trữ mã xác thực hai bước và thông tin tài khoản mã hóa.
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {savedUrl ? (
              <StatusBadge tone="success" label="Đã lưu URL máy chủ" />
            ) : (
              <StatusBadge tone="neutral" label="Chưa cấu hình URL" />
            )}
            {hasCookie ? <StatusBadge tone="warning" label="Phiên đang lưu tạm" /> : null}
          </div>

          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="vault-api-url"
                  className="flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--text-secondary)]"
                >
                  <Server className="h-3.5 w-3.5 text-[var(--text-tertiary)]" strokeWidth={1.75} />
                  <span>Địa chỉ API Worker</span>
                </label>
                {urlSavedNotice ? (
                  <span className="inline-flex items-center gap-1 text-[11.5px] text-[var(--status-success-fg)]">
                    <Check className="h-3 w-3" /> Đã lưu URL
                  </span>
                ) : null}
              </div>
              <div className="flex items-center gap-2">
                <input
                  id="vault-api-url"
                  type="url"
                  value={apiUrl}
                  onChange={(e) => {
                    setApiUrl(e.target.value);
                    if (localError) setLocalError(null);
                  }}
                  placeholder="https://your-worker.workers.dev"
                  className="glass-input flex-1"
                  autoComplete="url"
                  disabled={submitting || savingUrl}
                />
                <button
                  type="button"
                  onClick={() => void handleSaveUrl()}
                  disabled={submitting || savingUrl || !urlDirty}
                  className="btn-secondary !h-9 !px-3 shrink-0 disabled:opacity-50"
                  title="Lưu URL API vào cài đặt cục bộ"
                >
                  {savingUrl ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Save className="h-3.5 w-3.5" strokeWidth={1.8} />
                  )}
                  <span className="text-[12.5px]">Lưu</span>
                </button>
              </div>
              {savedUrl ? (
                <div className="text-[11.5px] text-[var(--text-tertiary)] truncate">
                  Đang dùng: <span className="font-mono text-[var(--text-secondary)]">{savedUrl}</span>
                </div>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="vault-pin"
                className="flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--text-secondary)]"
              >
                <KeyRound className="h-3.5 w-3.5 text-[var(--text-tertiary)]" strokeWidth={1.75} />
                <span>Mã PIN truy cập</span>
              </label>
              <div className="relative">
                <input
                  id="vault-pin"
                  type={showPin ? "text" : "password"}
                  value={pin}
                  onChange={(e) => {
                    setPin(e.target.value);
                    if (localError) setLocalError(null);
                  }}
                  placeholder="Nhập mã PIN..."
                  className="glass-input !pr-10"
                  autoComplete="current-password"
                  autoFocus
                  disabled={submitting}
                />
                <button
                  type="button"
                  onClick={() => setShowPin((prev) => !prev)}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex h-7 w-7 items-center justify-center rounded-[6px] text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-subtle-hover)]"
                  aria-label={showPin ? "Ẩn mã PIN" : "Hiện mã PIN"}
                  tabIndex={-1}
                >
                  {showPin ? (
                    <EyeOff className="h-4 w-4" strokeWidth={1.75} />
                  ) : (
                    <Eye className="h-4 w-4" strokeWidth={1.75} />
                  )}
                </button>
              </div>
            </div>

            <label className="flex items-start gap-2.5 p-3 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={remember}
                onChange={(e) => setRemember(e.target.checked)}
                disabled={submitting}
                className="mt-0.5 h-4 w-4 accent-[var(--accent-bg)]"
              />
              <div className="space-y-0.5">
                <div className="text-[13px] font-medium text-[var(--text-primary)]">
                  Ghi nhớ phiên (Windows Credential Manager)
                </div>
                <div className="text-[11.5px] text-[var(--text-tertiary)]">
                  Lưu cookie phiên an toàn bằng DPAPI cục bộ. Không bao giờ lưu mã PIN.
                </div>
              </div>
            </label>

            {displayError ? (
              <div
                role="alert"
                className="rounded-[var(--radius-sm)] p-3 text-[12.5px] leading-snug"
                style={{
                  backgroundColor: "var(--status-error-bg)",
                  border: "1px solid var(--status-error-border)",
                  color: "var(--status-error-fg)",
                }}
              >
                {displayError}
              </div>
            ) : null}

            <button
              type="submit"
              disabled={submitting}
              className="btn-primary w-full !h-10"
            >
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin" strokeWidth={2} />
              ) : (
                <Lock className="h-4 w-4" strokeWidth={1.85} />
              )}
              <span>{submitting ? "Đang xác thực..." : "Mở khóa Vault"}</span>
            </button>

            {onOpenConsumeShare ? (
              <div className="pt-1 flex justify-center">
                <button
                  type="button"
                  onClick={onOpenConsumeShare}
                  className="btn-ghost !h-8 !px-3 text-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  Mở liên kết chia sẻ 1 lần…
                </button>
              </div>
            ) : null}
          </form>
        </GlassCard>
      </motion.div>
    </div>
  );
}
