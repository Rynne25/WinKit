import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Check, Copy, Loader2, QrCode, X } from "lucide-react";
import { vaultClient } from "../../services/vaultClient";
import type { VaultAccount, VaultQrResult } from "../../types/vault";

interface VaultQrModalProps {
  account: VaultAccount | null;
  onClose: () => void;
  onCopySecret: (value: string, label: string) => void;
}

export function VaultQrModal({ account, onClose, onCopySecret }: VaultQrModalProps) {
  const reduceMotion = useReducedMotion();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<VaultQrResult | null>(null);
  const [copiedField, setCopiedField] = useState<"uri" | "secret" | null>(null);

  useEffect(() => {
    if (!account) {
      setData(null);
      setError(null);
      setCopiedField(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    setData(null);
    void vaultClient
      .getAccountQr(account.id)
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Không thể tạo mã QR cho tài khoản này.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [account]);

  useEffect(() => {
    if (!account) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [account, onClose]);

  const handleCopy = (kind: "uri" | "secret", value: string) => {
    onCopySecret(value, kind === "uri" ? "URI otpauth" : "khóa secret");
    setCopiedField(kind);
    window.setTimeout(() => setCopiedField(null), 1600);
  };

  if (typeof document === "undefined") return null;

  return createPortal(
    <AnimatePresence>
      {account ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="vault-qr-title"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={onClose}
            className="absolute inset-0"
            style={{ backgroundColor: "var(--scrim)" }}
          />

          <motion.div
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: 8 }}
            animate={reduceMotion ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.97, y: 6 }}
            transition={
              reduceMotion ? { duration: 0.14 } : { type: "spring", bounce: 0, duration: 0.28 }
            }
            className="relative w-full max-w-[420px] glass-modal p-6 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="h-9 w-9 rounded-[var(--radius-sm)] flex items-center justify-center shrink-0 bg-[var(--surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-primary)]">
                  <QrCode className="h-4.5 w-4.5" strokeWidth={1.8} />
                </div>
                <div className="min-w-0">
                  <h2 id="vault-qr-title" className="text-[15.5px] font-semibold truncate">
                    Mã QR 2FA
                  </h2>
                  <p className="text-[12.5px] text-[var(--text-secondary)] truncate">
                    {account.email}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="btn-ghost !h-7 !w-7 !p-0 -mr-1 -mt-1"
                aria-label="Đóng hộp thoại mã QR"
              >
                <X className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </div>

            <div className="flex flex-col items-center justify-center min-h-[240px] rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-4">
              {loading ? (
                <div className="flex flex-col items-center gap-2 text-[var(--text-secondary)]">
                  <Loader2 className="h-6 w-6 animate-spin" strokeWidth={1.75} />
                  <span className="text-[12.5px]">Đang tạo mã QR...</span>
                </div>
              ) : error ? (
                <div
                  className="w-full rounded-[var(--radius-sm)] p-3 text-[12.5px] text-center"
                  style={{
                    backgroundColor: "var(--status-error-bg)",
                    border: "1px solid var(--status-error-border)",
                    color: "var(--status-error-fg)",
                  }}
                >
                  {error}
                </div>
              ) : data ? (
                <div className="space-y-3 w-full flex flex-col items-center">
                  <div className="bg-white p-3 rounded-[var(--radius-md)] shadow-sm">
                    <img
                      src={`data:image/svg+xml;utf8,${encodeURIComponent(data.svg)}`}
                      alt={`Mã QR xác thực cho ${account.email}`}
                      className="w-[200px] h-[200px] block"
                    />
                  </div>
                  <div className="w-full text-center space-y-1">
                    <div className="text-[11.5px] text-[var(--text-tertiary)]">
                      Khóa bí mật (Base32)
                    </div>
                    <div className="font-mono text-[12px] break-all px-2.5 py-1.5 rounded-[var(--radius-sm)] bg-[var(--surface-card)] border border-[var(--border-subtle)] text-[var(--text-primary)]">
                      {data.cleanSecret}
                    </div>
                  </div>
                </div>
              ) : null}
            </div>

            {data ? (
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => handleCopy("secret", data.cleanSecret)}
                >
                  {copiedField === "secret" ? (
                    <Check className="h-3.5 w-3.5" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  <span>{copiedField === "secret" ? "Đã chép khóa" : "Chép secret"}</span>
                </button>
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => handleCopy("uri", data.uri)}
                >
                  {copiedField === "uri" ? (
                    <Check className="h-3.5 w-3.5" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  <span>{copiedField === "uri" ? "Đã chép URI" : "Chép otpauth://"}</span>
                </button>
              </div>
            ) : (
              <div className="flex justify-end">
                <button type="button" className="btn-secondary" onClick={onClose}>
                  Đóng
                </button>
              </div>
            )}
          </motion.div>
        </div>
      ) : null}
    </AnimatePresence>,
    document.body
  );
}
