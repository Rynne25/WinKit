import { useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { Eye, EyeOff, KeyRound, Loader2, Lock, Server, ShieldCheck } from "lucide-react";
import { GlassCard } from "../GlassCard";

interface VaultLoginCardProps {
  defaultApiUrl: string;
  submitting: boolean;
  error: string | null;
  onSubmit: (apiUrl: string, pin: string, remember: boolean) => Promise<void>;
}

export function VaultLoginCard({
  defaultApiUrl,
  submitting,
  error,
  onSubmit,
}: VaultLoginCardProps) {
  const reduceMotion = useReducedMotion();
  const [apiUrl, setApiUrl] = useState(defaultApiUrl);
  const [pin, setPin] = useState("");
  const [remember, setRemember] = useState(false);
  const [showPin, setShowPin] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const displayError = localError || error;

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
        className="w-full max-w-[440px]"
      >
        <GlassCard className="p-7 space-y-6" spotlight>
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

          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor="vault-api-url"
                className="flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--text-secondary)]"
              >
                <Server className="h-3.5 w-3.5 text-[var(--text-tertiary)]" strokeWidth={1.75} />
                <span>Địa chỉ API Worker</span>
              </label>
              <input
                id="vault-api-url"
                type="url"
                value={apiUrl}
                onChange={(e) => {
                  setApiUrl(e.target.value);
                  if (localError) setLocalError(null);
                }}
                placeholder="https://your-worker.workers.dev"
                className="glass-input"
                autoComplete="url"
                disabled={submitting}
              />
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
                  Chỉ bật trên máy tính cá nhân an toàn. Khóa tự động sau 5 phút không thao tác.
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
          </form>
        </GlassCard>
      </motion.div>
    </div>
  );
}
