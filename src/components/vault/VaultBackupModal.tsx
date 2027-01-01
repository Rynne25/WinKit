import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Check, Copy, Loader2, RotateCcw, X } from "lucide-react";
import { vaultClient } from "../../services/vaultClient";
import type { VaultAccount, VaultBackupCode } from "../../types/vault";
import { VaultServiceBadge } from "./VaultServiceBadge";

export interface VaultBackupModalProps {
  account: VaultAccount | null;
  isDecoy?: boolean;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
  onCopy: (text: string, label: string, sensitive?: boolean) => Promise<void> | void;
  onToast: (message: string) => void;
}

function isAsciiDigit(ch: string): boolean {
  return ch >= "0" && ch <= "9";
}

function isAsciiAlnum(ch: string): boolean {
  return (
    isAsciiDigit(ch) ||
    (ch >= "a" && ch <= "z") ||
    (ch >= "A" && ch <= "Z")
  );
}

function isWhitespace(ch: string): boolean {
  return ch === " " || ch === "\t" || ch === "\n" || ch === "\r" || ch === "\f" || ch === "\v";
}

function trimEdges(input: string, pred: (ch: string) => boolean): string {
  let start = 0;
  let end = input.length;
  while (start < end && pred(input[start])) start += 1;
  while (end > start && pred(input[end - 1])) end -= 1;
  return input.slice(start, end);
}

/**
 * Matches vault-core `sanitize_backup_codes`:
 * - Only ASCII alnum, `-`, and space allowed
 * - Must contain at least 1 digit
 * - 8-digit numeric codes formatted as `XXXX XXXX`
 * - Otherwise 6..=32 alnum chars, whitespace stripped, edge `-` trimmed
 * - Deduplicated (case-insensitive for alphanumeric) and capped at 32 codes
 */
function sanitizeBackupCodes(raw: VaultBackupCode[]): VaultBackupCode[] {
  const out: VaultBackupCode[] = [];
  const seen = new Set<string>();

  for (const item of raw) {
    const trimmed = trimEdges(item.code.trim(), (c) => c === "-").trim();
    if (!trimmed) continue;

    let allAllowed = true;
    let alnum = "";
    let hasDigit = false;
    let allDigits = true;

    for (const ch of trimmed) {
      if (!isAsciiAlnum(ch) && ch !== "-" && ch !== " ") {
        allAllowed = false;
        break;
      }
      if (isAsciiAlnum(ch)) {
        alnum += ch;
        if (isAsciiDigit(ch)) {
          hasDigit = true;
        } else {
          allDigits = false;
        }
      }
    }

    if (!allAllowed || !hasDigit) continue;

    let key = "";
    let formatted = "";

    if (alnum.length === 8 && allDigits) {
      key = alnum;
      formatted = `${alnum.slice(0, 4)} ${alnum.slice(4)}`;
    } else if (alnum.length >= 6 && alnum.length <= 32) {
      const compact = Array.from(trimmed)
        .filter((ch) => !isWhitespace(ch))
        .join("");
      const normalized = trimEdges(compact, (c) => c === "-");
      if (!normalized) continue;
      key = alnum.toLowerCase();
      formatted = normalized;
    } else {
      continue;
    }

    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ code: formatted, used: item.used });
    if (out.length >= 32) break;
  }

  return out;
}

/**
 * Matches vault-core `parse_backup_codes_text`.
 * Supports Google 8-digit (`3318 4109`) and GitHub/Discord alphanumeric (`511c0-4b3bf`).
 */
function parseBackupCodesText(text: string): VaultBackupCode[] {
  const items: VaultBackupCode[] = [];
  const isBulletOrDash = (c: string) =>
    c === "-" || c === "*" || c === "•" || c === "·";

  for (const line of text.split(/\r?\n/)) {
    let trimmed = line.trim();
    while (trimmed.length > 0 && isBulletOrDash(trimmed[0])) {
      trimmed = trimmed.slice(1).trimStart();
    }
    if (!trimmed) continue;

    let digitsOnlyLine = true;
    for (const ch of trimmed) {
      if (!isAsciiDigit(ch) && ch !== " " && ch !== "-") {
        digitsOnlyLine = false;
        break;
      }
    }

    if (digitsOnlyLine) {
      let digits = "";
      for (const ch of trimmed) {
        if (isAsciiDigit(ch)) {
          digits += ch;
          if (digits.length === 8) {
            items.push({
              code: `${digits.slice(0, 4)} ${digits.slice(4)}`,
              used: false,
            });
            digits = "";
          }
        } else if (ch !== " " && ch !== "-" && digits.length > 0) {
          digits = "";
        }
      }
    } else {
      for (const token of trimmed.split(/[\s,;]+/)) {
        const cleanTok = trimEdges(token, isBulletOrDash).trim();
        if (cleanTok) {
          items.push({ code: cleanTok, used: false });
        }
      }
    }
  }

  return sanitizeBackupCodes(items);
}

export function VaultBackupModal({
  account,
  isDecoy = false,
  onClose,
  onSaved,
  onCopy,
  onToast,
}: VaultBackupModalProps) {
  const reduceMotion = useReducedMotion();
  const [codes, setCodes] = useState<VaultBackupCode[]>([]);
  const [newText, setNewText] = useState("");
  const [saving, setSaving] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    if (!account) {
      setCodes([]);
      setNewText("");
      setCopiedKey(null);
      return;
    }
    setCodes(account.backupCodes.map((b) => ({ ...b })));
    setNewText("");
    setCopiedKey(null);
  }, [account]);

  useEffect(() => {
    if (!account) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [account, onClose]);

  const unusedCount = useMemo(
    () => codes.filter((b) => !b.used).length,
    [codes]
  );

  const parsedPreviewCount = useMemo(
    () => (newText.trim() ? parseBackupCodesText(newText).length : 0),
    [newText]
  );

  const flashCopied = (key: string) => {
    setCopiedKey(key);
    window.setTimeout(() => {
      setCopiedKey((prev) => (prev === key ? null : prev));
    }, 1500);
  };

  const persistCodes = async (next: VaultBackupCode[], successMsg?: string) => {
    if (!account || isDecoy) return;
    const prev = codes;
    setCodes(next);
    setSaving(true);
    try {
      await vaultClient.updateAccount(account.id, {
        email: account.email,
        backupCodes: next,
      });
      await onSaved();
      if (successMsg) onToast(successMsg);
    } catch (err) {
      setCodes(prev);
      onToast(
        err instanceof Error ? err.message : "Không thể lưu mã dự phòng."
      );
    } finally {
      setSaving(false);
    }
  };

  const handleToggleUsed = (idx: number) => {
    if (!account || isDecoy) return;
    const next = codes.map((item, i) =>
      i === idx ? { ...item, used: !item.used } : item
    );
    void persistCodes(next);
  };

  const handleCopyCode = async (item: VaultBackupCode, idx: number) => {
    const clean = item.code.replace(/\s+/g, "");
    await onCopy(clean, item.code, true);
    flashCopied(`code-${idx}`);
  };

  const handleCopyUnused = async () => {
    const txt = codes
      .filter((b) => !b.used)
      .map((b) => b.code)
      .join("\n");
    if (!txt) {
      onToast("Không còn mã khả dụng");
      return;
    }
    await onCopy(txt, "tất cả mã chưa dùng", true);
    flashCopied("all-unused");
  };

  const handleSaveNew = async () => {
    if (!account || isDecoy) return;
    const parsed = parseBackupCodesText(newText);
    if (parsed.length === 0) {
      onToast(
        "Không tìm thấy mã dự phòng hợp lệ (ít nhất 6 ký tự chữ/số, ví dụ 3318 4109 hoặc 511c0-4b3bf)"
      );
      return;
    }
    const prev = codes;
    setCodes(parsed);
    setSaving(true);
    try {
      await vaultClient.updateAccount(account.id, {
        email: account.email,
        backupCodes: parsed,
      });
      setNewText("");
      await onSaved();
      onToast(`Đã cập nhật ${parsed.length} mã dự phòng`);
    } catch (err) {
      setCodes(prev);
      onToast(
        err instanceof Error ? err.message : "Không thể cập nhật mã dự phòng."
      );
    } finally {
      setSaving(false);
    }
  };

  if (typeof document === "undefined") return null;

  return createPortal(
    <AnimatePresence>
      {account ? (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="vault-backup-title"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            onClick={onClose}
            className="absolute inset-0"
            style={{ backgroundColor: "var(--scrim)" }}
          />

          <motion.div
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: 10 }}
            animate={reduceMotion ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.97, y: 6 }}
            transition={
              reduceMotion
                ? { duration: 0.12 }
                : { type: "spring", stiffness: 420, damping: 32 }
            }
            onClick={(e) => e.stopPropagation()}
            className="relative w-full max-w-[540px] max-h-[86vh] flex flex-col glass-modal overflow-hidden"
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-3 px-6 pt-5 pb-4 border-b border-[var(--border-subtle)] shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <VaultServiceBadge service={account.serviceType} size="md" />
                <div className="min-w-0">
                  <h2 id="vault-backup-title" className="text-[16px] font-semibold leading-tight">
                    Mã dự phòng
                  </h2>
                  <p className="text-[12.5px] text-[var(--text-secondary)] truncate mt-0.5">
                    {account.email}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="btn-ghost !h-7 !w-7 !p-0 -mr-1 -mt-0.5 shrink-0"
                aria-label="Đóng hộp thoại mã dự phòng"
              >
                <X className="h-4 w-4" strokeWidth={1.8} />
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
              {/* Summary & Copy All */}
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <span
                  className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] font-medium tabular-nums"
                  style={
                    unusedCount > 0
                      ? {
                          backgroundColor: "rgba(56,189,248,0.14)",
                          border: "1px solid rgba(56,189,248,0.3)",
                          color: "var(--text-primary)",
                        }
                      : {
                          backgroundColor: "var(--status-warning-bg)",
                          border: "1px solid var(--status-warning-border)",
                          color: "var(--status-warning-fg)",
                        }
                  }
                >
                  {unusedCount}/{codes.length} mã khả dụng
                </span>

                <button
                  type="button"
                  onClick={() => void handleCopyUnused()}
                  disabled={unusedCount === 0}
                  className="btn-primary !h-8 !px-3 !text-[12.5px]"
                >
                  {copiedKey === "all-unused" ? (
                    <Check className="h-3.5 w-3.5" strokeWidth={2} />
                  ) : (
                    <Copy className="h-3.5 w-3.5" strokeWidth={1.8} />
                  )}
                  <span>
                    {copiedKey === "all-unused"
                      ? "Đã chép tất cả"
                      : "Chép tất cả chưa dùng"}
                  </span>
                </button>
              </div>

              {/* Code Grid */}
              {codes.length === 0 ? (
                <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-4 py-6 text-center text-[13px] text-[var(--text-secondary)]">
                  Chưa có mã dự phòng nào cho tài khoản này. Dán bộ mã mới bên dưới để lưu.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {codes.map((item, idx) => {
                    const isCopied = copiedKey === `code-${idx}`;
                    return (
                      <div
                        key={`${idx}-${item.code}`}
                        role="button"
                        tabIndex={0}
                        onClick={() => void handleCopyCode(item, idx)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            void handleCopyCode(item, idx);
                          }
                        }}
                        title="Nhấn để chép mã dự phòng"
                        className={`vault-backup-chip flex items-center justify-between gap-2 rounded-[var(--radius-sm)] border px-3 py-2 cursor-pointer transition-colors ${
                          item.used
                            ? "opacity-55 border-[var(--border-subtle)] bg-[var(--surface-subtle)]"
                            : "border-[var(--border-subtle)] bg-[var(--surface-card)] hover:border-[var(--border-strong)] hover:bg-[var(--surface-card-hover)]"
                        }`}
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className={`font-mono text-[13px] font-medium tabular-nums truncate ${
                              item.used ? "line-through text-[var(--text-tertiary)]" : "text-[var(--text-primary)]"
                            }`}
                          >
                            {item.code}
                          </span>
                          {isCopied ? (
                            <Check
                              className="h-3.5 w-3.5 shrink-0 text-emerald-400"
                              strokeWidth={2.2}
                            />
                          ) : null}
                        </div>

                        <button
                          type="button"
                          disabled={isDecoy || saving}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleToggleUsed(idx);
                          }}
                          className={`inline-flex items-center gap-1 rounded-[7px] border px-2 py-1 text-[11.5px] font-medium shrink-0 transition-colors ${
                            item.used
                              ? "border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-primary)] hover:border-[var(--border-strong)]"
                              : "border-[var(--border-subtle)] bg-[var(--surface-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)]"
                          }`}
                        >
                          {item.used ? (
                            <>
                              <RotateCcw className="h-3 w-3" strokeWidth={1.8} />
                              <span>Khôi phục</span>
                            </>
                          ) : (
                            <span>Đã dùng</span>
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Paste fresh codes */}
              <div className="space-y-1.5 pt-1">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="vault-backup-textarea"
                    className="text-[12.5px] font-medium text-[var(--text-secondary)]"
                  >
                    Dán bộ mã dự phòng mới (8 số Google hoặc mã chữ-số GitHub/Discord)
                  </label>
                  {newText.trim().length > 0 ? (
                    <span className="text-[11.5px] tabular-nums text-[var(--text-tertiary)] shrink-0">
                      {parsedPreviewCount} mã hợp lệ
                    </span>
                  ) : null}
                </div>
                <textarea
                  id="vault-backup-textarea"
                  rows={3}
                  disabled={isDecoy}
                  value={newText}
                  onChange={(e) => setNewText(e.target.value)}
                  placeholder={"3318 4109\n511c0-4b3bf\nc7070-bfea0"}
                  className="glass-input !h-auto py-2.5 font-mono text-[12.5px] leading-relaxed resize-y"
                />
                {isDecoy ? (
                  <p className="text-[11.5px] text-[var(--text-tertiary)]">
                    Chế độ giả chỉ cho phép xem và chép mã, không lưu thay đổi.
                  </p>
                ) : null}
              </div>
            </div>

            {/* Footer */}
            <div className="flex items-center justify-end gap-2 px-6 py-3.5 border-t border-[var(--border-subtle)] shrink-0">
              <button
                type="button"
                disabled={isDecoy || saving || !newText.trim()}
                onClick={() => void handleSaveNew()}
                className="btn-primary !h-8.5 !px-3.5 !text-[13px]"
              >
                {saving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : null}
                <span>Cập nhật mã</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                className="btn-secondary !h-8.5 !px-3.5 !text-[13px]"
              >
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
