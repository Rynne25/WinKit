import { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  Check,
  ChevronDown,
  Cloud,
  Eye,
  EyeOff,
  HardDrive,
  HelpCircle,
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
import type { VaultMode } from "../../types/vault";

export type { VaultMode };

interface VaultLoginCardProps {
  defaultApiUrl: string;
  hasCookie?: boolean;
  hasLocalVault?: boolean;
  defaultMode?: VaultMode;
  submitting: boolean;
  error: string | null;
  onSubmit: (
    apiUrl: string,
    pin: string,
    remember: boolean,
    mode?: VaultMode
  ) => Promise<void>;
  onUrlSaved?: (configuredUrl: string) => void;
  onOpenConsumeShare?: () => void;
}

export function VaultLoginCard({
  defaultApiUrl,
  hasCookie = false,
  hasLocalVault = false,
  defaultMode,
  submitting,
  error,
  onSubmit,
  onUrlSaved,
  onOpenConsumeShare,
}: VaultLoginCardProps) {
  const reduceMotion = useReducedMotion();
  const initialMode: VaultMode =
    defaultMode ?? (defaultApiUrl.trim().length > 0 ? "remote" : "local");

  const [mode, setMode] = useState<VaultMode>(initialMode);
  const [apiUrl, setApiUrl] = useState(defaultApiUrl);
  const [savedUrl, setSavedUrl] = useState(defaultApiUrl);
  const [pin, setPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [remember, setRemember] = useState(false);
  const [showPin, setShowPin] = useState(false);
  const [showConfirmPin, setShowConfirmPin] = useState(false);
  const [savingUrl, setSavingUrl] = useState(false);
  const [urlSavedNotice, setUrlSavedNotice] = useState(false);
  const [showSelfHostGuide, setShowSelfHostGuide] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (defaultApiUrl && !apiUrl) {
      setApiUrl(defaultApiUrl);
    }
    setSavedUrl(defaultApiUrl);
  }, [defaultApiUrl]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (defaultMode) {
      setMode(defaultMode);
    }
  }, [defaultMode]);

  const handleModeSwitch = (next: VaultMode) => {
    if (next === mode) return;
    setMode(next);
    setLocalError(null);
    setPin("");
    setConfirmPin("");
  };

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

    if (mode === "local") {
      if (!hasLocalVault) {
        if (pin.trim().length < 4) {
          setLocalError("Mã PIN phải có ít nhất 4 ký tự.");
          return;
        }
        if (pin !== confirmPin) {
          setLocalError("Mã PIN xác nhận không khớp.");
          return;
        }
      } else if (pin.trim().length === 0) {
        setLocalError("Vui lòng nhập mã PIN để mở khóa Kho Cục Bộ.");
        return;
      }
      await onSubmit("", pin, remember, "local");
      return;
    }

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
    await onSubmit(trimmedUrl.replace(/\/+$/, ""), pin, remember, "remote");
  };

  const isLocal = mode === "local";
  const isCreatingLocal = isLocal && !hasLocalVault;

  return (
    <div className="flex items-center justify-center min-h-[68vh] px-4 py-8">
      <motion.div
        initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 12, scale: 0.98 }}
        animate={reduceMotion ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.24, ease: [0.23, 1, 0.32, 1] }}
        className="w-full max-w-[480px]"
      >
        <GlassCard className="p-7 space-y-5" spotlight>
          {/* Segmented Mode Switcher */}
          <div
            role="tablist"
            aria-label="Chế độ lưu trữ 2FA Vault"
            className="grid grid-cols-2 p-1 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-subtle)]"
          >
            {(
              [
                { id: "local" as const, label: "Kho Cục Bộ (Offline)", icon: HardDrive },
                { id: "remote" as const, label: "Cloud Worker", icon: Cloud },
              ] as const
            ).map((opt) => {
              const Icon = opt.icon;
              const active = mode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => handleModeSwitch(opt.id)}
                  disabled={submitting}
                  className={`relative flex items-center justify-center gap-1.5 h-8 px-3 rounded-[var(--radius-sm)] text-[12.5px] font-medium transition-colors cursor-pointer ${
                    active
                      ? "text-[var(--text-primary)]"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {active ? (
                    <motion.span
                      layoutId="vault-login-mode-pill"
                      transition={
                        reduceMotion
                          ? { duration: 0 }
                          : { type: "spring", stiffness: 460, damping: 34 }
                      }
                      className="absolute inset-0 rounded-[var(--radius-sm)] bg-[var(--surface-elevated)] border border-[var(--border-strong)] shadow-sm"
                    />
                  ) : null}
                  <Icon className="relative z-10 h-3.5 w-3.5 shrink-0" strokeWidth={1.8} />
                  <span className="relative z-10 truncate">{opt.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-start gap-3.5">
            <div className="h-11 w-11 rounded-[var(--radius-md)] flex items-center justify-center shrink-0 border border-[var(--border-strong)] bg-[var(--surface-subtle)] text-[var(--text-primary)]">
              <ShieldCheck className="h-5 w-5" strokeWidth={1.85} aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <h1 className="text-[20px] font-semibold tracking-tight leading-snug text-[var(--text-primary)]">
                {isLocal
                  ? isCreatingLocal
                    ? "Tạo Kho 2FA Cục Bộ"
                    : "Mở khóa Kho Cục Bộ"
                  : "Mở khóa 2FA Vault"}
              </h1>
              <p className="text-[13px] text-[var(--text-secondary)]">
                {isLocal
                  ? "Mã hóa AES-256-GCM & PBKDF2 ngay trên Windows — không cần máy chủ."
                  : "Kết nối tới Cloud Worker để đồng bộ mã 2FA và tài khoản mã hóa."}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isLocal ? (
              <StatusBadge
                tone={hasLocalVault ? "success" : "neutral"}
                label={
                  hasLocalVault
                    ? "Kho cục bộ: Đã khởi tạo trên máy"
                    : "Kho cục bộ: Sẵn sàng tạo mới"
                }
              />
            ) : (
              <>
                {savedUrl ? (
                  <StatusBadge tone="success" label="Đã lưu URL máy chủ" />
                ) : (
                  <StatusBadge tone="neutral" label="Chưa cấu hình URL" />
                )}
                {hasCookie ? <StatusBadge tone="warning" label="Phiên đang lưu tạm" /> : null}
              </>
            )}
          </div>

          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            {!isLocal ? (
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
            ) : null}

            <div className="space-y-1.5">
              <label
                htmlFor="vault-pin"
                className="flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--text-secondary)]"
              >
                <KeyRound className="h-3.5 w-3.5 text-[var(--text-tertiary)]" strokeWidth={1.75} />
                <span>
                  {isCreatingLocal ? "Tạo mã PIN chính (tối thiểu 4 ký tự)" : "Mã PIN truy cập"}
                </span>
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
                  placeholder={isCreatingLocal ? "Nhập mã PIN mới..." : "Nhập mã PIN..."}
                  className="glass-input !pr-10"
                  autoComplete={isCreatingLocal ? "new-password" : "current-password"}
                  autoFocus
                  disabled={submitting}
                />
                <button
                  type="button"
                  onClick={() => setShowPin((prev) => !prev)}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex h-7 w-7 items-center justify-center rounded-[6px] text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-subtle-hover)] cursor-pointer"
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

            {isCreatingLocal ? (
              <div className="space-y-1.5">
                <label
                  htmlFor="vault-pin-confirm"
                  className="flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--text-secondary)]"
                >
                  <KeyRound className="h-3.5 w-3.5 text-[var(--text-tertiary)]" strokeWidth={1.75} />
                  <span>Xác nhận mã PIN</span>
                </label>
                <div className="relative">
                  <input
                    id="vault-pin-confirm"
                    type={showConfirmPin ? "text" : "password"}
                    value={confirmPin}
                    onChange={(e) => {
                      setConfirmPin(e.target.value);
                      if (localError) setLocalError(null);
                    }}
                    placeholder="Nhập lại mã PIN..."
                    className="glass-input !pr-10"
                    autoComplete="new-password"
                    disabled={submitting}
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPin((prev) => !prev)}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex h-7 w-7 items-center justify-center rounded-[6px] text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-subtle-hover)] cursor-pointer"
                    aria-label={showConfirmPin ? "Ẩn mã PIN xác nhận" : "Hiện mã PIN xác nhận"}
                    tabIndex={-1}
                  >
                    {showConfirmPin ? (
                      <EyeOff className="h-4 w-4" strokeWidth={1.75} />
                    ) : (
                      <Eye className="h-4 w-4" strokeWidth={1.75} />
                    )}
                  </button>
                </div>
              </div>
            ) : null}

            {(!isLocal || hasLocalVault) ? (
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
                    {isLocal
                      ? "Giữ khóa mở phiên cục bộ qua Windows DPAPI. Không bao giờ lưu mã PIN thô."
                      : "Lưu cookie phiên an toàn bằng DPAPI cục bộ. Không bao giờ lưu mã PIN."}
                  </div>
                </div>
              </label>
            ) : null}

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
              <span>
                {submitting
                  ? isCreatingLocal
                    ? "Đang khởi tạo kho..."
                    : "Đang xác thực..."
                  : isCreatingLocal
                    ? "Tạo Kho 2FA Cục Bộ"
                    : isLocal
                      ? "Mở khóa Kho Cục Bộ"
                      : "Mở khóa Vault"}
              </span>
            </button>

            {!isLocal ? (
              <div className="space-y-2.5 pt-1">
                {onOpenConsumeShare ? (
                  <div className="flex justify-center">
                    <button
                      type="button"
                      onClick={onOpenConsumeShare}
                      className="btn-ghost !h-8 !px-3 text-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    >
                      Mở liên kết chia sẻ 1 lần…
                    </button>
                  </div>
                ) : null}

                <div className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setShowSelfHostGuide((v) => !v)}
                    aria-expanded={showSelfHostGuide}
                    className="w-full flex items-center justify-between gap-2 px-3 py-2 text-left text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-1.5">
                      <HelpCircle className="h-3.5 w-3.5 text-[var(--text-tertiary)] shrink-0" />
                      <span>Hướng dẫn tự host Cloud Worker (miễn phí)</span>
                    </span>
                    <ChevronDown
                      className={`h-3.5 w-3.5 text-[var(--text-tertiary)] transition-transform duration-200 ${
                        showSelfHostGuide ? "rotate-180" : ""
                      }`}
                    />
                  </button>
                  <AnimatePresence initial={false}>
                    {showSelfHostGuide ? (
                      <motion.div
                        initial={reduceMotion ? { opacity: 0 } : { opacity: 0, height: 0 }}
                        animate={reduceMotion ? { opacity: 1 } : { opacity: 1, height: "auto" }}
                        exit={reduceMotion ? { opacity: 0 } : { opacity: 0, height: 0 }}
                        transition={{ duration: 0.18, ease: [0.23, 1, 0.32, 1] }}
                        className="overflow-hidden border-t border-[var(--border-subtle)]"
                      >
                        <div className="px-3 py-2.5 space-y-1.5 text-[11.5px] leading-relaxed text-[var(--text-secondary)]">
                          <p>
                            Nếu bạn muốn đồng bộ đa thiết bị, mã nguồn backend nằm sẵn tại{" "}
                            <code className="font-mono px-1 py-0.5 rounded bg-[var(--surface-card)] border border-[var(--border-subtle)] text-[var(--text-primary)]">
                              packages/vault
                            </code>{" "}
                            (chạy miễn phí trên Cloudflare Workers + D1).
                          </p>
                          <ol className="list-decimal pl-4 space-y-1 text-[var(--text-tertiary)]">
                            <li>
                              Sao chép <code className="font-mono text-[var(--text-secondary)]">wrangler.example.jsonc</code> thành{" "}
                              <code className="font-mono text-[var(--text-secondary)]">wrangler.jsonc</code> và tạo database D1 riêng.
                            </li>
                            <li>
                              Áp dụng schema trong <code className="font-mono text-[var(--text-secondary)]">packages/vault/migrations</code> rồi deploy với Wrangler.
                            </li>
                            <li>
                              Dán URL <code className="font-mono text-[var(--text-secondary)]">*.workers.dev</code> của bạn vào ô phía trên để kết nối.
                            </li>
                          </ol>
                        </div>
                      </motion.div>
                    ) : null}
                  </AnimatePresence>
                </div>
              </div>
            ) : null}
          </form>
        </GlassCard>
      </motion.div>
    </div>
  );
}
