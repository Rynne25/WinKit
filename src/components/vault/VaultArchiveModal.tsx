import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Check, Copy, Download, FileUp, Loader2, Upload, X } from "lucide-react";
import { vaultClient } from "../../services/vaultClient";
import type { VaultExportFormat, VaultSpace } from "../../types/vault";

interface VaultArchiveModalProps {
  open: boolean;
  initialTab?: TabId;
  spaces?: VaultSpace[];
  selectedIds?: string[];
  onClose: () => void;
  onImported: () => Promise<void>;
  onToast?: (msg: string) => void;
}

type TabId = "import" | "export";

const EXPORT_FORMATS: { id: VaultExportFormat; label: string; ext: string }[] = [
  { id: "txt", label: "TXT Template", ext: "txt" },
  { id: "csv", label: "CSV", ext: "csv" },
  { id: "json", label: "JSON", ext: "json" },
  { id: "migration", label: "GA Migration", ext: "txt" },
  { id: "encrypted", label: ".vault.enc", ext: "vault.enc" },
];

function detectImportKind(raw: string): "encrypted" | "migration" | "otpauth" | "bulk" | "empty" {
  const trimmed = raw.trim();
  if (!trimmed) return "empty";
  if (trimmed.startsWith("otpauth-migration://")) return "migration";
  if (trimmed.startsWith("{") && trimmed.includes("cipher")) return "encrypted";
  if (trimmed.startsWith("{") && trimmed.includes("accounts")) return "encrypted";
  const lines = trimmed.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length > 0 && lines.every((l) => l.startsWith("otpauth://"))) return "otpauth";
  return "bulk";
}

const IMPORT_KIND_LABELS: Record<ReturnType<typeof detectImportKind>, string> = {
  empty: "Chưa có dữ liệu",
  encrypted: "Bản sao lưu mã hóa (.vault.enc)",
  migration: "Google Authenticator Migration",
  otpauth: "Danh sách otpauth:// URI",
  bulk: "Danh sách văn bản (email|pass|secret|...)",
};

export function VaultArchiveModal({
  open,
  initialTab = "import",
  spaces = [],
  selectedIds = [],
  onClose,
  onImported,
  onToast,
}: VaultArchiveModalProps) {
  const reduceMotion = useReducedMotion();
  const [tab, setTab] = useState<TabId>(initialTab);

  // Import state
  const [importText, setImportText] = useState("");
  const [importPass, setImportPass] = useState("");
  const [importTagsRaw, setImportTagsRaw] = useState("");
  const [importSpaceId, setImportSpaceId] = useState("");
  const [replaceAll, setReplaceAll] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importMessage, setImportMessage] = useState<string | null>(null);

  // Export state
  const [exportFormat, setExportFormat] = useState<VaultExportFormat>("txt");
  const [template, setTemplate] = useState("{email}|{password}|{secret}");
  const [exportPass, setExportPass] = useState("");
  const [exportPassConfirm, setExportPassConfirm] = useState("");
  const [onlySelected, setOnlySelected] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportPreview, setExportPreview] = useState("");
  const [copiedPreview, setCopiedPreview] = useState(false);
  const [exportMessage, setExportMessage] = useState<string | null>(null);

  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
    setError(null);
    setImportMessage(null);
    setExportMessage(null);
    setOnlySelected(selectedIds.length > 0);
  }, [open, initialTab, selectedIds.length]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const detectedKind = detectImportKind(importText);

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setImportMessage(null);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setImportText(reader.result);
      }
    };
    reader.readAsText(file, "utf-8");
  };

  const handleImport = async () => {
    setError(null);
    setImportMessage(null);
    const trimmed = importText.trim();
    if (!trimmed) {
      setError("Vui lòng dán dữ liệu hoặc chọn tệp cần nhập.");
      return;
    }

    setImporting(true);
    try {
      if (detectedKind === "encrypted") {
        if (importPass.length < 6) {
          setError("Mật khẩu giải mã .vault.enc phải có ít nhất 6 ký tự.");
          return;
        }
        const dec = await vaultClient.decryptArchive(trimmed, importPass);
        const res = await vaultClient.importAccounts(dec.accounts);
        setImportMessage(
          `Đã nhập ${res.imported} tài khoản từ tệp mã hóa${res.failed > 0 ? ` (${res.failed} lỗi)` : ""}.`
        );
        setImportPass("");
      } else {
        const tags = importTagsRaw
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean);
        const res = await vaultClient.importBulk(
          trimmed,
          tags,
          importSpaceId || null,
          replaceAll
        );
        setImportMessage(`Đã nhập thành công ${res.imported} tài khoản.`);
      }
      setImportText("");
      setReplaceAll(false);
      await onImported();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Nhập dữ liệu thất bại.");
    } finally {
      setImporting(false);
    }
  };

  const handleExport = async () => {
    setError(null);
    setExportMessage(null);
    setExportPreview("");
    if (exportFormat === "encrypted") {
      if (exportPass.length < 6) {
        setError("Mật khẩu mã hóa phải có ít nhất 6 ký tự.");
        return;
      }
      if (exportPass !== exportPassConfirm) {
        setError("Xác nhận mật khẩu không khớp.");
        return;
      }
    }
    setExporting(true);
    try {
      const ids = onlySelected && selectedIds.length > 0 ? selectedIds : undefined;
      const res = await vaultClient.exportData(
        exportFormat,
        exportFormat === "txt" ? template : undefined,
        exportFormat === "encrypted" ? exportPass : undefined,
        ids
      );
      setExportPreview(res.content);
      setExportMessage(`Đã tạo dữ liệu xuất định dạng ${exportFormat.toUpperCase()}.`);
      if (exportFormat === "encrypted") {
        setExportPass("");
        setExportPassConfirm("");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể xuất dữ liệu.");
    } finally {
      setExporting(false);
    }
  };

  const handleDownloadExport = () => {
    if (!exportPreview) return;
    const meta = EXPORT_FORMATS.find((f) => f.id === exportFormat);
    const stamp = new Date().toISOString().slice(0, 10);
    const filename = `winkit-vault-${stamp}.${meta?.ext ?? "txt"}`;
    const blob = new Blob([exportPreview], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    onToast?.(`Đã tải xuống ${filename}`);
  };

  const handleCopyExport = async () => {
    if (!exportPreview) return;
    try {
      await navigator.clipboard.writeText(exportPreview);
      setCopiedPreview(true);
      onToast?.("Đã chép dữ liệu xuất vào clipboard.");
      window.setTimeout(() => setCopiedPreview(false), 1600);
    } catch {
      setError("Không thể truy cập clipboard.");
    }
  };

  if (typeof document === "undefined") return null;

  return createPortal(
    <AnimatePresence>
      {open ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="vault-archive-title"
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
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: 10 }}
            animate={reduceMotion ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.97, y: 8 }}
            transition={
              reduceMotion ? { duration: 0.14 } : { type: "spring", bounce: 0, duration: 0.28 }
            }
            className="relative w-full max-w-[660px] max-h-[86vh] glass-modal flex flex-col overflow-hidden"
          >
            {/* Header */}
            <div className="flex items-center justify-between gap-3 px-6 py-4 border-b border-[var(--border-subtle)] shrink-0">
              <div>
                <h2 id="vault-archive-title" className="text-[16px] font-semibold">
                  Nhập / Xuất & Sao lưu
                </h2>
                <p className="text-[12px] text-[var(--text-tertiary)]">
                  Hỗ trợ bulk text, otpauth://, Google Authenticator migration và .vault.enc.
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="btn-ghost !h-8 !w-8 !p-0"
                aria-label="Đóng"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Tabs */}
            <div className="flex items-center gap-2 px-6 pt-3.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setTab("import");
                  setError(null);
                }}
                className={`filter-pill ${tab === "import" ? "filter-pill--active" : ""}`}
              >
                <Upload className="h-3.5 w-3.5" />
                <span>Nhập dữ liệu</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab("export");
                  setError(null);
                }}
                className={`filter-pill ${tab === "export" ? "filter-pill--active" : ""}`}
              >
                <Download className="h-3.5 w-3.5" />
                <span>Xuất dữ liệu</span>
              </button>
            </div>

            {/* Scrollable content */}
            <div className="flex-1 min-h-0 overflow-y-auto px-6 py-4 space-y-4">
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

              {tab === "import" ? (
                <div className="space-y-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[12px] text-[var(--text-secondary)]">
                      Tự nhận diện:{" "}
                      <strong className="text-[var(--text-primary)]">
                        {IMPORT_KIND_LABELS[detectedKind]}
                      </strong>
                    </span>
                    <label className="btn-secondary !h-8 !px-3 cursor-pointer text-[12px]">
                      <FileUp className="h-3.5 w-3.5" />
                      <span>Chọn tệp</span>
                      <input
                        type="file"
                        accept=".enc,.json,.txt,.csv"
                        onChange={handleFileUpload}
                        className="sr-only"
                      />
                    </label>
                  </div>

                  <textarea
                    value={importText}
                    onChange={(e) => {
                      setImportText(e.target.value);
                      if (importMessage) setImportMessage(null);
                    }}
                    rows={7}
                    placeholder={
                      "email|password|secret|recovery_email|note\n" +
                      "hoặc mỗi dòng otpauth://totp/...\n" +
                      "hoặc otpauth-migration://offline?data=...\n" +
                      "hoặc nội dung tệp .vault.enc"
                    }
                    className="glass-input !h-auto py-2.5 font-mono text-[12px] resize-y"
                  />

                  {detectedKind === "encrypted" ? (
                    <div className="space-y-1">
                      <label className="text-[12px] font-medium text-[var(--text-secondary)]">
                        Mật khẩu giải mã .vault.enc
                      </label>
                      <input
                        type="password"
                        value={importPass}
                        onChange={(e) => setImportPass(e.target.value)}
                        placeholder="Nhập mật khẩu giải mã (tối thiểu 6 ký tự)..."
                        className="glass-input"
                      />
                    </div>
                  ) : (
                    <>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <label className="text-[12px] font-medium text-[var(--text-secondary)]">
                            Gắn nhãn mặc định
                          </label>
                          <input
                            type="text"
                            value={importTagsRaw}
                            onChange={(e) => setImportTagsRaw(e.target.value)}
                            placeholder="bulk, imported"
                            className="glass-input"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[12px] font-medium text-[var(--text-secondary)]">
                            Gắn vào Space
                          </label>
                          <select
                            value={importSpaceId}
                            onChange={(e) => setImportSpaceId(e.target.value)}
                            className="glass-input"
                          >
                            <option value="" className="bg-[var(--surface-elevated)] text-[var(--text-primary)]">Không phân nhóm</option>
                            {spaces.map((sp) => (
                              <option key={sp.id} value={sp.id} className="bg-[var(--surface-elevated)] text-[var(--text-primary)]">
                                {sp.name}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <label className="flex items-start gap-2.5 p-3 rounded-[var(--radius-sm)] border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={replaceAll}
                          onChange={(e) => setReplaceAll(e.target.checked)}
                          className="mt-0.5 h-4 w-4 accent-[var(--accent-bg)]"
                        />
                        <div className="text-[12.5px] text-[var(--status-warning-fg)]">
                          <strong>Thay thế toàn bộ</strong> (tự động chụp snapshot trước rồi chuyển
                          tài khoản cũ vào thùng rác)
                        </div>
                      </label>
                    </>
                  )}

                  {importMessage ? (
                    <div
                      className="rounded-[var(--radius-sm)] p-2.5 text-[12.5px]"
                      style={{
                        backgroundColor: "var(--status-success-bg)",
                        border: "1px solid var(--status-success-border)",
                        color: "var(--status-success-fg)",
                      }}
                    >
                      {importMessage}
                    </div>
                  ) : null}
                </div>
              ) : (
                <div className="space-y-3.5">
                  <div className="flex flex-wrap gap-1.5">
                    {EXPORT_FORMATS.map((fmt) => (
                      <button
                        key={fmt.id}
                        type="button"
                        onClick={() => {
                          setExportFormat(fmt.id);
                          setExportPreview("");
                          setExportMessage(null);
                          setError(null);
                        }}
                        className={`filter-pill ${exportFormat === fmt.id ? "filter-pill--active" : ""}`}
                      >
                        {fmt.label}
                      </button>
                    ))}
                  </div>

                  {exportFormat === "txt" ? (
                    <div className="space-y-1">
                      <label className="text-[12px] font-medium text-[var(--text-secondary)]">
                        Mẫu định dạng dòng
                      </label>
                      <input
                        type="text"
                        value={template}
                        onChange={(e) => setTemplate(e.target.value)}
                        className="glass-input font-mono text-[12.5px]"
                        placeholder="{email}|{password}|{secret}"
                      />
                      <p className="text-[11px] text-[var(--text-tertiary)]">
                        Biến hỗ trợ: {"{email}"}, {"{password}"}, {"{secret}"}, {"{recovery_email}"}, {"{recovery_phone}"}, {"{note}"}, {"{service}"}, {"{status}"}, {"{tags}"}
                      </p>
                    </div>
                  ) : null}

                  {exportFormat === "encrypted" ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label className="text-[12px] font-medium text-[var(--text-secondary)]">
                          Mật khẩu mã hóa (tối thiểu 6 ký tự)
                        </label>
                        <input
                          type="password"
                          value={exportPass}
                          onChange={(e) => setExportPass(e.target.value)}
                          className="glass-input"
                          placeholder="Nhập mật khẩu..."
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[12px] font-medium text-[var(--text-secondary)]">
                          Xác nhận mật khẩu
                        </label>
                        <input
                          type="password"
                          value={exportPassConfirm}
                          onChange={(e) => setExportPassConfirm(e.target.value)}
                          className="glass-input"
                          placeholder="Nhập lại mật khẩu..."
                        />
                      </div>
                    </div>
                  ) : null}

                  {selectedIds.length > 0 ? (
                    <label className="flex items-center gap-2 text-[12.5px] text-[var(--text-primary)] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={onlySelected}
                        onChange={(e) => setOnlySelected(e.target.checked)}
                        className="h-4 w-4 accent-[var(--accent-bg)]"
                      />
                      Chỉ xuất {selectedIds.length} tài khoản đang chọn
                    </label>
                  ) : null}

                  {exportMessage ? (
                    <div
                      className="rounded-[var(--radius-sm)] p-2.5 text-[12.5px]"
                      style={{
                        backgroundColor: "var(--status-success-bg)",
                        border: "1px solid var(--status-success-border)",
                        color: "var(--status-success-fg)",
                      }}
                    >
                      {exportMessage}
                    </div>
                  ) : null}

                  {exportPreview ? (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[12px] text-[var(--text-secondary)]">
                          Xem trước ({exportPreview.length.toLocaleString("vi-VN")} ký tự)
                        </span>
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleCopyExport()}
                            className="btn-secondary !h-7 !px-2.5 text-[12px]"
                          >
                            {copiedPreview ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                            <span>{copiedPreview ? "Đã chép" : "Chép"}</span>
                          </button>
                          <button
                            type="button"
                            onClick={handleDownloadExport}
                            className="btn-primary !h-7 !px-2.5 text-[12px]"
                          >
                            <Download className="h-3.5 w-3.5" />
                            <span>Tải xuống</span>
                          </button>
                        </div>
                      </div>
                      <textarea
                        readOnly
                        value={exportPreview}
                        rows={7}
                        className="glass-input !h-auto py-2 font-mono text-[11.5px] resize-y"
                      />
                    </div>
                  ) : null}
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="flex items-center justify-end gap-2 px-6 py-3.5 border-t border-[var(--border-subtle)] shrink-0">
              <button type="button" onClick={onClose} className="btn-secondary">
                Đóng
              </button>
              {tab === "import" ? (
                <button
                  type="button"
                  onClick={() => void handleImport()}
                  disabled={importing || detectedKind === "empty"}
                  className="btn-primary"
                >
                  {importing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                  <span>{importing ? "Đang nhập..." : "Bắt đầu nhập"}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleExport()}
                  disabled={exporting}
                  className="btn-primary"
                >
                  {exporting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                  <span>{exporting ? "Đang xuất..." : "Tạo bản xuất"}</span>
                </button>
              )}
            </div>
          </motion.div>
        </div>
      ) : null}
    </AnimatePresence>,
    document.body
  );
}
