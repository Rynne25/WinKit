import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  Check,
  Clock,
  Copy,
  Eye,
  EyeOff,
  History,
  KeyRound,
  Link2,
  Loader2,
  RotateCcw,
  Share2,
  X,
} from "lucide-react";
import { StatusBadge } from "../StatusBadge";
import { vaultClient } from "../../services/vaultClient";
import type {
  VaultAccount,
  VaultShareCreateResponse,
  VaultSharePayload,
  VaultVersionEntry,
} from "../../types/vault";
import { ACCOUNT_STATUS_META } from "../../types/vault";

function formatViDateTime(ts: number): string {
  const ms = ts > 1_000_000_000_000 ? ts : ts * 1000;
  return new Date(ms).toLocaleString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

/* -------------------------------------------------------------------------- */
/* 1. VaultVersionsModal                                                      */
/* -------------------------------------------------------------------------- */

export interface VaultVersionsModalProps {
  account: VaultAccount | null;
  onClose: () => void;
  onRestored: () => Promise<void>;
  onToast: (message: string) => void;
}

export function VaultVersionsModal({
  account,
  onClose,
  onRestored,
  onToast,
}: VaultVersionsModalProps) {
  const reduceMotion = useReducedMotion();
  const [loading, setLoading] = useState(false);
  const [versions, setVersions] = useState<VaultVersionEntry[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [restoringId, setRestoringId] = useState<string | null>(null);

  useEffect(() => {
    if (!account) {
      setVersions([]);
      setError(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    void vaultClient
      .getAccountVersions(account.id)
      .then((res) => {
        if (!cancelled) setVersions(res.versions);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Không thể tải lịch sử phiên bản.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [account]);

  const handleRestore = async (ver: VaultVersionEntry) => {
    if (!account) return;
    setRestoringId(ver.id);
    try {
      await vaultClient.updateAccount(account.id, {
        email: ver.payload.email || account.email,
        password: ver.payload.password,
        secret: ver.payload.secret,
        note: ver.payload.note,
        backupCodes: ver.payload.backupCodes,
        recoveryEmail: ver.payload.recoveryEmail,
        recoveryPhone: ver.payload.recoveryPhone,
        birthDate: ver.payload.birthDate,
        createdHint: ver.payload.createdHint,
        source: ver.payload.source,
        proxyHint: ver.payload.proxyHint,
        appPasswords: ver.payload.appPasswords,
        customFields: ver.payload.customFields,
        otp: ver.payload.otp,
        status: ver.status,
        tags: ver.tags,
        pinned: account.pinned,
        spaceId: account.spaceId ?? null,
        serviceType: account.serviceType,
      });
      await onRestored();
      onToast(`Đã khôi phục phiên bản lúc ${formatViDateTime(ver.createdAt)}.`);
      onClose();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Khôi phục phiên bản thất bại.");
    } finally {
      setRestoringId(null);
    }
  };

  if (typeof document === "undefined") return <></>;

  return createPortal(
    <AnimatePresence>
      {account ? (
        <div
          className="fixed inset-0 z-[65] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="vault-versions-title"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.14 }}
            onClick={onClose}
            className="absolute inset-0"
            style={{ backgroundColor: "var(--scrim)" }}
          />
          <motion.div
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: 8 }}
            animate={reduceMotion ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.97, y: 6 }}
            transition={
              reduceMotion ? { duration: 0.12 } : { type: "spring", bounce: 0, duration: 0.25 }
            }
            className="relative w-full max-w-[600px] max-h-[82vh] glass-modal flex flex-col overflow-hidden"
          >
            <div className="p-5 pb-3.5 border-b border-[var(--border-subtle)] flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="h-9 w-9 rounded-[var(--radius-sm)] shrink-0 flex items-center justify-center bg-[var(--surface-subtle)] border border-[var(--border-subtle)]">
                  <History className="h-4.5 w-4.5" strokeWidth={1.75} />
                </div>
                <div className="min-w-0">
                  <h2 id="vault-versions-title" className="text-[15.5px] font-semibold">
                    Lịch sử phiên bản
                  </h2>
                  <p className="text-[12.5px] text-[var(--text-secondary)] truncate">
                    {account.email}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="btn-ghost !h-7 !w-7 !p-0"
                aria-label="Đóng lịch sử phiên bản"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-3 flex-1">
              {loading ? (
                <div className="py-10 flex items-center justify-center gap-2 text-[var(--text-secondary)]">
                  <Loader2 className="h-4.5 w-4.5 animate-spin" />
                  <span className="text-[13px]">Đang tải lịch sử...</span>
                </div>
              ) : error ? (
                <div
                  className="rounded-[var(--radius-sm)] p-3 text-[13px]"
                  style={{
                    backgroundColor: "var(--status-error-bg)",
                    border: "1px solid var(--status-error-border)",
                    color: "var(--status-error-fg)",
                  }}
                >
                  {error}
                </div>
              ) : versions.length === 0 ? (
                <div className="py-10 text-center text-[13px] text-[var(--text-tertiary)]">
                  Chưa có bản ghi lịch sử nào cho tài khoản này.
                </div>
              ) : (
                versions.map((ver) => {
                  const stMeta = ACCOUNT_STATUS_META[ver.status] ?? {
                    label: ver.status,
                    tone: "neutral" as const,
                  };
                  const diffs: string[] = [];
                  if (ver.payload.email !== account.email) diffs.push("Email");
                  if (ver.payload.password !== account.password) diffs.push("Mật khẩu");
                  if ((ver.payload.secret || "").replace(/\s+/g, "").toUpperCase() !== account.cleanSecret) {
                    diffs.push("Secret 2FA");
                  }
                  if (ver.payload.note !== account.note) diffs.push("Ghi chú");
                  if (ver.status !== account.status) diffs.push("Trạng thái");
                  if (ver.tags.join(",") !== account.tags.join(",")) diffs.push("Nhãn");

                  return (
                    <div
                      key={ver.id}
                      className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-3.5 space-y-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center gap-1 text-[12px] font-medium tabular-nums">
                            <Clock className="h-3.5 w-3.5 text-[var(--text-tertiary)]" />
                            {formatViDateTime(ver.createdAt)}
                          </span>
                          <StatusBadge tone={stMeta.tone} label={stMeta.label} />
                          <StatusBadge
                            tone="neutral"
                            label={ver.reason || "update"}
                            withDot={false}
                          />
                        </div>
                        <button
                          type="button"
                          className="btn-secondary !h-7 !px-2.5 !text-[12px]"
                          disabled={restoringId === ver.id}
                          onClick={() => void handleRestore(ver)}
                        >
                          {restoringId === ver.id ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <RotateCcw className="h-3 w-3" />
                          )}
                          <span>Khôi phục</span>
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[12px]">
                        <div className="truncate">
                          <span className="text-[var(--text-tertiary)]">Email: </span>
                          <span className="font-mono">{ver.payload.email}</span>
                        </div>
                        <div className="truncate">
                          <span className="text-[var(--text-tertiary)]">Mật khẩu: </span>
                          <span className="font-mono">
                            {ver.payload.password
                              ? `•••• (${ver.payload.password.length} ký tự)`
                              : "Trống"}
                          </span>
                        </div>
                        <div className="truncate">
                          <span className="text-[var(--text-tertiary)]">Secret: </span>
                          <span className="font-mono">
                            {ver.payload.secret
                              ? `••••${ver.payload.secret.slice(-4)}`
                              : "Không có"}
                          </span>
                        </div>
                        <div className="truncate">
                          <span className="text-[var(--text-tertiary)]">Ghi chú: </span>
                          <span>{ver.payload.note || "—"}</span>
                        </div>
                      </div>

                      {diffs.length > 0 ? (
                        <div className="flex flex-wrap items-center gap-1.5 pt-1">
                          <span className="text-[11px] text-[var(--text-tertiary)]">
                            Khác bản hiện tại:
                          </span>
                          {diffs.map((d) => (
                            <StatusBadge key={d} tone="warning" label={d} withDot={false} />
                          ))}
                        </div>
                      ) : (
                        <div className="text-[11.5px] text-[var(--text-tertiary)]">
                          Giống hệt các trường chính của bản hiện tại.
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            <div className="px-5 py-3 border-t border-[var(--border-subtle)] flex justify-end">
              <button type="button" className="btn-secondary" onClick={onClose}>
                Đóng
              </button>
            </div>
          </motion.div>
        </div>
      ) : null}
    </AnimatePresence>,
    document.body
  );
}

/* -------------------------------------------------------------------------- */
/* 2. VaultShareModal                                                         */
/* -------------------------------------------------------------------------- */

export interface VaultShareModalProps {
  account: VaultAccount | null;
  activeUrl: string;
  onClose: () => void;
  onCopyText: (value: string, label: string) => void;
  onToast: (message: string) => void;
}

export function VaultShareModal({
  account,
  activeUrl,
  onClose,
  onCopyText,
  onToast,
}: VaultShareModalProps) {
  const reduceMotion = useReducedMotion();
  const [ttlMinutes, setTtlMinutes] = useState(15);
  const [maxViews, setMaxViews] = useState(1);
  const [includePassword, setIncludePassword] = useState(true);
  const [includeSecret, setIncludeSecret] = useState(false);
  const [includeBackupCodes, setIncludeBackupCodes] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<VaultShareCreateResponse | null>(null);
  const [copiedKey, setCopiedKey] = useState<"url" | "token" | null>(null);

  useEffect(() => {
    if (!account) {
      setResult(null);
      setError(null);
      setCopiedKey(null);
    }
  }, [account]);

  const baseUrl = (activeUrl || "").replace(/\/+$/, "");
  const shareUrl = result
    ? `${baseUrl || "https://your-worker.workers.dev"}/#share=${result.token}`
    : "";

  const handleCreate = async () => {
    if (!account) return;
    setCreating(true);
    setError(null);
    try {
      const res = await vaultClient.createShare({
        accountId: account.id,
        ttlMinutes: Math.max(1, Math.min(1440, Math.round(ttlMinutes || 15))),
        maxViews: Math.max(1, Math.min(5, Math.round(maxViews || 1))),
        includePassword,
        includeSecret,
        includeBackupCodes,
      });
      setResult(res);
      onToast("Đã tạo liên kết chia sẻ 1 lần.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể tạo liên kết chia sẻ.");
    } finally {
      setCreating(false);
    }
  };

  const copy = (kind: "url" | "token", val: string) => {
    onCopyText(val, kind === "url" ? "liên kết chia sẻ" : "mã token chia sẻ");
    setCopiedKey(kind);
    window.setTimeout(() => setCopiedKey(null), 1500);
  };

  if (typeof document === "undefined") return <></>;

  return createPortal(
    <AnimatePresence>
      {account ? (
        <div
          className="fixed inset-0 z-[65] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="vault-share-title"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.14 }}
            onClick={onClose}
            className="absolute inset-0"
            style={{ backgroundColor: "var(--scrim)" }}
          />
          <motion.div
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: 8 }}
            animate={reduceMotion ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.97, y: 6 }}
            transition={
              reduceMotion ? { duration: 0.12 } : { type: "spring", bounce: 0, duration: 0.25 }
            }
            className="relative w-full max-w-[480px] glass-modal p-5 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="h-9 w-9 rounded-[var(--radius-sm)] shrink-0 flex items-center justify-center bg-[var(--surface-subtle)] border border-[var(--border-subtle)]">
                  <Share2 className="h-4.5 w-4.5" strokeWidth={1.75} />
                </div>
                <div className="min-w-0">
                  <h2 id="vault-share-title" className="text-[15.5px] font-semibold">
                    Chia sẻ 1 lần (One-Time Share)
                  </h2>
                  <p className="text-[12.5px] text-[var(--text-secondary)] truncate">
                    {account.email}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="btn-ghost !h-7 !w-7 !p-0"
                aria-label="Đóng hộp thoại chia sẻ"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {error ? (
              <div
                className="rounded-[var(--radius-sm)] p-3 text-[12.5px]"
                style={{
                  backgroundColor: "var(--status-error-bg)",
                  border: "1px solid var(--status-error-border)",
                  color: "var(--status-error-fg)",
                }}
              >
                {error}
              </div>
            ) : null}

            {!result ? (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <label className="space-y-1.5">
                    <span className="text-[12px] text-[var(--text-secondary)]">
                      Hết hạn sau (1–1440 phút)
                    </span>
                    <input
                      type="number"
                      min={1}
                      max={1440}
                      value={ttlMinutes}
                      onChange={(e) => setTtlMinutes(Number(e.target.value))}
                      className="glass-input tabular-nums"
                    />
                  </label>
                  <label className="space-y-1.5">
                    <span className="text-[12px] text-[var(--text-secondary)]">
                      Số lượt xem tối đa (1–5)
                    </span>
                    <input
                      type="number"
                      min={1}
                      max={5}
                      value={maxViews}
                      onChange={(e) => setMaxViews(Number(e.target.value))}
                      className="glass-input tabular-nums"
                    />
                  </label>
                </div>

                <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-3.5 space-y-2.5 text-[13px]">
                  <div className="text-[11.5px] font-medium uppercase tracking-wider text-[var(--text-tertiary)]">
                    Dữ liệu đính kèm
                  </div>
                  <label className="flex items-center gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includePassword}
                      onChange={(e) => setIncludePassword(e.target.checked)}
                      className="h-4 w-4 rounded accent-[var(--accent-bg)]"
                    />
                    <span>Bao gồm mật khẩu</span>
                  </label>
                  <label className="flex items-center gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeSecret}
                      onChange={(e) => setIncludeSecret(e.target.checked)}
                      className="h-4 w-4 rounded accent-[var(--accent-bg)]"
                    />
                    <span>Bao gồm khóa Secret 2FA</span>
                  </label>
                  <label className="flex items-center gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeBackupCodes}
                      onChange={(e) => setIncludeBackupCodes(e.target.checked)}
                      className="h-4 w-4 rounded accent-[var(--accent-bg)]"
                    />
                    <span>Bao gồm mã dự phòng chưa dùng</span>
                  </label>
                </div>

                <div className="flex items-center justify-end gap-2">
                  <button type="button" className="btn-secondary" onClick={onClose}>
                    Hủy
                  </button>
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={creating}
                    onClick={() => void handleCreate()}
                  >
                    {creating ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Link2 className="h-3.5 w-3.5" />
                    )}
                    <span>Tạo liên kết</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div
                  className="rounded-[var(--radius-sm)] p-3 text-[12.5px]"
                  style={{
                    backgroundColor: "var(--status-success-bg)",
                    border: "1px solid var(--status-success-border)",
                    color: "var(--status-success-fg)",
                  }}
                >
                  Liên kết tự hủy sau <strong>{result.maxViews} lượt xem</strong> hoặc lúc{" "}
                  <strong>{formatViDateTime(result.expiresAt)}</strong>.
                </div>

                <div className="space-y-1.5">
                  <span className="text-[12px] text-[var(--text-secondary)]">Đường dẫn chia sẻ</span>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      readOnly
                      value={shareUrl}
                      className="glass-input font-mono text-[12px] flex-1"
                    />
                    <button
                      type="button"
                      className="btn-primary shrink-0"
                      onClick={() => copy("url", shareUrl)}
                    >
                      {copiedKey === "url" ? (
                        <Check className="h-3.5 w-3.5" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      <span>{copiedKey === "url" ? "Đã chép" : "Chép URL"}</span>
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <span className="text-[12px] text-[var(--text-secondary)]">Token</span>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      readOnly
                      value={result.token}
                      className="glass-input font-mono text-[12px] flex-1"
                    />
                    <button
                      type="button"
                      className="btn-secondary shrink-0"
                      onClick={() => copy("token", result.token)}
                    >
                      {copiedKey === "token" ? (
                        <Check className="h-3.5 w-3.5" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      <span>{copiedKey === "token" ? "Đã chép" : "Chép"}</span>
                    </button>
                  </div>
                </div>

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    className="btn-ghost"
                    onClick={() => setResult(null)}
                  >
                    Tạo liên kết khác
                  </button>
                  <button type="button" className="btn-secondary" onClick={onClose}>
                    Đóng
                  </button>
                </div>
              </div>
            )}
          </motion.div>
        </div>
      ) : null}
    </AnimatePresence>,
    document.body
  );
}

/* -------------------------------------------------------------------------- */
/* 3. VaultChangePinModal                                                     */
/* -------------------------------------------------------------------------- */

export interface VaultChangePinModalProps {
  open: boolean;
  onClose: () => void;
  onToast: (message: string) => void;
}

export function VaultChangePinModal({ open, onClose, onToast }: VaultChangePinModalProps) {
  const reduceMotion = useReducedMotion();
  const [currentPin, setCurrentPin] = useState("");
  const [newPin, setNewPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [showPins, setShowPins] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  useEffect(() => {
    if (!open) {
      setCurrentPin("");
      setNewPin("");
      setConfirmPin("");
      setError(null);
      setSuccess(false);
      setShowPins(false);
    }
  }, [open]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(false);

    if (!currentPin.trim()) {
      setError("Vui lòng nhập mã PIN hiện tại.");
      return;
    }
    if (newPin.trim().length < 4) {
      setError("Mã PIN mới phải có ít nhất 4 ký tự.");
      return;
    }
    if (newPin !== confirmPin) {
      setError("Xác nhận mã PIN mới không khớp.");
      return;
    }

    setSaving(true);
    try {
      await vaultClient.changePin(currentPin.trim(), newPin.trim());
      setSuccess(true);
      setCurrentPin("");
      setNewPin("");
      setConfirmPin("");
      onToast("Đã đổi mã PIN thành công. Phiên hiện tại vẫn được giữ nguyên.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Đổi mã PIN thất bại.");
    } finally {
      setSaving(false);
    }
  };

  if (typeof document === "undefined") return <></>;

  return createPortal(
    <AnimatePresence>
      {open ? (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="vault-change-pin-title"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.14 }}
            onClick={onClose}
            className="absolute inset-0"
            style={{ backgroundColor: "var(--scrim)" }}
          />
          <motion.form
            onSubmit={(e) => void handleSubmit(e)}
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: 8 }}
            animate={reduceMotion ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.97, y: 6 }}
            transition={
              reduceMotion ? { duration: 0.12 } : { type: "spring", bounce: 0, duration: 0.25 }
            }
            className="relative w-full max-w-[420px] glass-modal p-5 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="h-9 w-9 rounded-[var(--radius-sm)] shrink-0 flex items-center justify-center bg-[var(--surface-subtle)] border border-[var(--border-subtle)]">
                  <KeyRound className="h-4.5 w-4.5" strokeWidth={1.75} />
                </div>
                <div>
                  <h2 id="vault-change-pin-title" className="text-[15.5px] font-semibold">
                    Đổi mã PIN
                  </h2>
                  <p className="text-[12.5px] text-[var(--text-secondary)]">
                    Phiên đăng nhập hiện tại vẫn tiếp tục hoạt động
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="btn-ghost !h-7 !w-7 !p-0"
                aria-label="Đóng hộp thoại đổi PIN"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {error ? (
              <div
                className="rounded-[var(--radius-sm)] p-3 text-[12.5px]"
                style={{
                  backgroundColor: "var(--status-error-bg)",
                  border: "1px solid var(--status-error-border)",
                  color: "var(--status-error-fg)",
                }}
              >
                {error}
              </div>
            ) : null}

            {success ? (
              <div
                className="rounded-[var(--radius-sm)] p-3 text-[12.5px]"
                style={{
                  backgroundColor: "var(--status-success-bg)",
                  border: "1px solid var(--status-success-border)",
                  color: "var(--status-success-fg)",
                }}
              >
                Đã đổi mã PIN thành công và làm mới cookie phiên!
              </div>
            ) : null}

            <div className="space-y-3">
              <label className="block space-y-1">
                <span className="text-[12px] text-[var(--text-secondary)]">Mã PIN hiện tại</span>
                <input
                  type={showPins ? "text" : "password"}
                  value={currentPin}
                  onChange={(e) => setCurrentPin(e.target.value)}
                  className="glass-input"
                  autoComplete="current-password"
                  placeholder="Nhập mã PIN đang dùng"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-[12px] text-[var(--text-secondary)]">
                  Mã PIN mới (tối thiểu 4 ký tự)
                </span>
                <input
                  type={showPins ? "text" : "password"}
                  value={newPin}
                  onChange={(e) => setNewPin(e.target.value)}
                  className="glass-input"
                  autoComplete="new-password"
                  placeholder="Nhập mã PIN mới"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-[12px] text-[var(--text-secondary)]">
                  Xác nhận mã PIN mới
                </span>
                <input
                  type={showPins ? "text" : "password"}
                  value={confirmPin}
                  onChange={(e) => setConfirmPin(e.target.value)}
                  className="glass-input"
                  autoComplete="new-password"
                  placeholder="Nhập lại mã PIN mới"
                />
              </label>

              <button
                type="button"
                onClick={() => setShowPins((s) => !s)}
                className="btn-ghost !h-7 !px-2 !text-[12px]"
              >
                {showPins ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                <span>{showPins ? "Ẩn mã PIN" : "Hiện mã PIN"}</span>
              </button>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button type="button" className="btn-secondary" onClick={onClose}>
                {success ? "Đóng" : "Hủy"}
              </button>
              <button type="submit" className="btn-primary" disabled={saving}>
                {saving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Check className="h-3.5 w-3.5" />
                )}
                <span>Cập nhật PIN</span>
              </button>
            </div>
          </motion.form>
        </div>
      ) : null}
    </AnimatePresence>,
    document.body
  );
}

/* -------------------------------------------------------------------------- */
/* 4. VaultConsumeShareModal (Open & Consume One-Time Share Links)            */
/* -------------------------------------------------------------------------- */

export interface VaultConsumeShareModalProps {
  open: boolean;
  initialToken?: string;
  onClose: () => void;
  onCopyText: (value: string, label: string) => void;
}

function extractShareToken(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  const hashEq = trimmed.match(/#share=([^&\s]+)/i);
  if (hashEq?.[1]) return decodeURIComponent(hashEq[1]);
  const hashSlash = trimmed.match(/#\/share\/([^?\s#]+)/i);
  if (hashSlash?.[1]) return decodeURIComponent(hashSlash[1]);
  const apiPath = trimmed.match(/\/api\/shares\/([^?\s#]+)/i);
  if (apiPath?.[1]) return decodeURIComponent(apiPath[1]);
  return trimmed;
}

export function VaultConsumeShareModal({
  open,
  initialToken = "",
  onClose,
  onCopyText,
}: VaultConsumeShareModalProps) {
  const reduceMotion = useReducedMotion();
  const [tokenInput, setTokenInput] = useState(initialToken);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [payload, setPayload] = useState<VaultSharePayload | null>(null);
  const [revealPassword, setRevealPassword] = useState(false);
  const [revealSecret, setRevealSecret] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTokenInput(initialToken);
    setError(null);
    setPayload(null);
    setRevealPassword(false);
    setRevealSecret(false);
  }, [open, initialToken]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const handleConsume = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const token = extractShareToken(tokenInput);
    if (!token) {
      setError("Vui lòng dán liên kết chia sẻ hoặc token.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await vaultClient.consumeShare(token);
      setPayload(res.payload);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Không thể mở liên kết (có thể đã hết hạn hoặc hết lượt xem)."
      );
    } finally {
      setLoading(false);
    }
  };

  if (typeof document === "undefined") return <></>;

  return createPortal(
    <AnimatePresence>
      {open ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="vault-consume-share-title"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.14 }}
            onClick={onClose}
            className="absolute inset-0"
            style={{ backgroundColor: "var(--scrim)" }}
          />
          <motion.div
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: 8 }}
            animate={reduceMotion ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.97, y: 6 }}
            transition={
              reduceMotion ? { duration: 0.12 } : { type: "spring", bounce: 0, duration: 0.24 }
            }
            className="relative w-full max-w-[520px] glass-modal p-6 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="h-9 w-9 rounded-[var(--radius-sm)] flex items-center justify-center bg-[var(--surface-subtle)] border border-[var(--border-subtle)]">
                  <Link2 className="h-4.5 w-4.5" strokeWidth={1.75} />
                </div>
                <div>
                  <h2 id="vault-consume-share-title" className="text-[16px] font-semibold">
                    Mở liên kết chia sẻ 1 lần
                  </h2>
                  <p className="text-[12.5px] text-[var(--text-secondary)]">
                    Dữ liệu sẽ tự hủy ngay sau khi đạt giới hạn lượt xem.
                  </p>
                </div>
              </div>
              <button
                type="button"
                className="btn-ghost !h-8 !w-8 !p-0"
                onClick={onClose}
                aria-label="Đóng"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {!payload ? (
              <form onSubmit={(e) => void handleConsume(e)} className="space-y-3">
                <label className="block space-y-1.5">
                  <span className="text-[12px] text-[var(--text-secondary)]">
                    URL chia sẻ (#share=... / #/share/...) hoặc Token
                  </span>
                  <input
                    type="text"
                    value={tokenInput}
                    onChange={(e) => setTokenInput(e.target.value)}
                    placeholder="https://.../#share=... hoặc token"
                    className="glass-input font-mono text-[12.5px]"
                    autoFocus
                  />
                </label>

                {error ? (
                  <div
                    role="alert"
                    className="rounded-[var(--radius-sm)] p-2.5 text-[12.5px]"
                    style={{
                      backgroundColor: "var(--status-error-bg)",
                      border: "1px solid var(--status-error-border)",
                      color: "var(--status-error-fg)",
                    }}
                  >
                    {error}
                  </div>
                ) : null}

                <div className="flex justify-end gap-2 pt-1">
                  <button type="button" className="btn-secondary" onClick={onClose}>
                    Đóng
                  </button>
                  <button type="submit" className="btn-primary" disabled={loading}>
                    {loading ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Link2 className="h-3.5 w-3.5" />
                    )}
                    <span>{loading ? "Đang mở..." : "Mở & Giải mã"}</span>
                  </button>
                </div>
              </form>
            ) : (
              <div className="space-y-3">
                <div className="rounded-[var(--radius-sm)] p-3 border border-[var(--border-subtle)] bg-[var(--surface-subtle)] space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12px] text-[var(--text-tertiary)]">
                      Dịch vụ:{" "}
                      <strong className="text-[var(--text-primary)] uppercase">
                        {payload.serviceType}
                      </strong>
                    </span>
                    <StatusBadge tone="warning" label="Đã mở 1 lượt" />
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[11px] text-[var(--text-tertiary)]">Email / ID</div>
                      <div className="text-[13px] font-mono font-medium truncate">
                        {payload.email}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn-secondary !h-7 !px-2.5 text-[11.5px] shrink-0"
                      onClick={() => onCopyText(payload.email, "email")}
                    >
                      <Copy className="h-3 w-3" />
                      <span>Chép</span>
                    </button>
                  </div>

                  {payload.password ? (
                    <div className="flex items-center justify-between gap-2 pt-1 border-t border-[var(--border-subtle)]">
                      <div className="min-w-0">
                        <div className="text-[11px] text-[var(--text-tertiary)]">Mật khẩu</div>
                        <div className="text-[13px] font-mono truncate">
                          {revealPassword ? payload.password : "••••••••••••"}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          className="btn-ghost !h-7 !w-7 !p-0"
                          onClick={() => setRevealPassword((r) => !r)}
                          aria-label={revealPassword ? "Ẩn" : "Hiện"}
                        >
                          {revealPassword ? (
                            <EyeOff className="h-3.5 w-3.5" />
                          ) : (
                            <Eye className="h-3.5 w-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          className="btn-secondary !h-7 !px-2.5 text-[11.5px]"
                          onClick={() => onCopyText(payload.password ?? "", "mật khẩu")}
                        >
                          <Copy className="h-3 w-3" />
                          <span>Chép</span>
                        </button>
                      </div>
                    </div>
                  ) : null}

                  {payload.secret ? (
                    <div className="flex items-center justify-between gap-2 pt-1 border-t border-[var(--border-subtle)]">
                      <div className="min-w-0">
                        <div className="text-[11px] text-[var(--text-tertiary)]">Secret 2FA</div>
                        <div className="text-[12.5px] font-mono truncate">
                          {revealSecret ? payload.secret : "••••••••••••••••"}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          className="btn-ghost !h-7 !w-7 !p-0"
                          onClick={() => setRevealSecret((r) => !r)}
                          aria-label={revealSecret ? "Ẩn" : "Hiện"}
                        >
                          {revealSecret ? (
                            <EyeOff className="h-3.5 w-3.5" />
                          ) : (
                            <Eye className="h-3.5 w-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          className="btn-secondary !h-7 !px-2.5 text-[11.5px]"
                          onClick={() => onCopyText(payload.secret ?? "", "secret 2FA")}
                        >
                          <Copy className="h-3 w-3" />
                          <span>Chép</span>
                        </button>
                      </div>
                    </div>
                  ) : null}

                  {payload.backupCodes.length > 0 ? (
                    <div className="pt-1 border-t border-[var(--border-subtle)] space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] text-[var(--text-tertiary)]">
                          Mã dự phòng ({payload.backupCodes.length})
                        </span>
                        <button
                          type="button"
                          className="btn-secondary !h-6 !px-2 text-[11px]"
                          onClick={() =>
                            onCopyText(payload.backupCodes.join("\n"), "mã dự phòng")
                          }
                        >
                          Chép tất cả
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {payload.backupCodes.map((code, i) => (
                          <button
                            key={`${code}-${i}`}
                            type="button"
                            onClick={() => onCopyText(code, "mã dự phòng")}
                            className="rounded border border-[var(--border-subtle)] bg-[var(--surface-card)] px-2 py-0.5 font-mono text-[11.5px] hover:border-[var(--border-strong)]"
                          >
                            {code}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  {payload.note ? (
                    <div className="pt-1 border-t border-[var(--border-subtle)] text-[12px] text-[var(--text-secondary)]">
                      Ghi chú: {payload.note}
                    </div>
                  ) : null}
                </div>

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    className="btn-ghost"
                    onClick={() => {
                      setPayload(null);
                      setTokenInput("");
                    }}
                  >
                    Mở liên kết khác
                  </button>
                  <button type="button" className="btn-primary" onClick={onClose}>
                    Đóng
                  </button>
                </div>
              </div>
            )}
          </motion.div>
        </div>
      ) : null}
    </AnimatePresence>,
    document.body
  );
}
