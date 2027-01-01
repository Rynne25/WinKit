import { useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Download, FileUp, Loader2, Upload, X } from "lucide-react";
import { vaultClient } from "../../services/vaultClient";
import type { VaultAccountUpsert, VaultServiceType } from "../../types/vault";

interface VaultArchiveModalProps {
  open: boolean;
  onClose: () => void;
  onImported: () => Promise<void>;
}

type TabId = "export" | "import";
type ImportSource = "archive" | "otpauth";

function detectServiceFromIssuer(issuer: string): VaultServiceType {
  const s = issuer.toLowerCase();
  if (s.includes("google")) return "google";
  if (s.includes("github")) return "github";
  if (s.includes("discord")) return "discord";
  if (s.includes("roblox")) return "roblox";
  if (s.includes("facebook") || s.includes("meta")) return "facebook";
  if (s.includes("steam")) return "steam";
  if (s.includes("bank")) return "bank";
  return "custom";
}

export function VaultArchiveModal({ open, onClose, onImported }: VaultArchiveModalProps) {
  const reduceMotion = useReducedMotion();
  const [tab, setTab] = useState<TabId>("export");

  // Export state
  const [exportPass, setExportPass] = useState("");
  const [exportPassConfirm, setExportPassConfirm] = useState("");
  const [includeTrash, setIncludeTrash] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportMessage, setExportMessage] = useState<string | null>(null);

  // Import state
  const [importSource, setImportSource] = useState<ImportSource>("archive");
  const [archiveJson, setArchiveJson] = useState("");
  const [importPass, setImportPass] = useState("");
  const [otpauthText, setOtpauthText] = useState("");
  const [previewAccounts, setPreviewAccounts] = useState<VaultAccountUpsert[] | null>(null);
  const [decrypting, setDecrypting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importMessage, setImportMessage] = useState<string | null>(null);

  const [error, setError] = useState<string | null>(null);

  const resetMessages = () => {
    setError(null);
    setExportMessage(null);
    setImportMessage(null);
  };

  const handleExport = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    if (exportPass.length < 6) {
      setError("Mật khẩu mã hóa phải có ít nhất 6 ký tự.");
      return;
    }
    if (exportPass !== exportPassConfirm) {
      setError("Xác nhận mật khẩu không khớp.");
      return;
    }
    setExporting(true);
    try {
      const res = await vaultClient.exportArchive(exportPass, includeTrash);
      const blob = new Blob([res.json], { type: "application/json;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const stamp = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `winkit-backup-${stamp}.vault.enc`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setExportMessage(`Đã xuất thành công ${res.count} tài khoản ra tệp mã hóa .vault.enc.`);
      setExportPass("");
      setExportPassConfirm("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể xuất tệp lưu trữ.");
    } finally {
      setExporting(false);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    resetMessages();
    setPreviewAccounts(null);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setArchiveJson(reader.result);
      }
    };
    reader.readAsText(file, "utf-8");
  };

  const handleDecryptPreview = async () => {
    resetMessages();
    setPreviewAccounts(null);
    if (!archiveJson.trim()) {
      setError("Vui lòng chọn tệp hoặc dán nội dung JSON .vault.enc.");
      return;
    }
    if (importPass.length < 6) {
      setError("Mật khẩu giải mã phải có ít nhất 6 ký tự.");
      return;
    }
    setDecrypting(true);
    try {
      const res = await vaultClient.decryptArchive(archiveJson.trim(), importPass);
      setPreviewAccounts(res.accounts);
      setImportMessage(`Giải mã hợp lệ: sẵn sàng nhập ${res.accounts.length} tài khoản.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể giải mã tệp lưu trữ.");
    } finally {
      setDecrypting(false);
    }
  };

  const handleParseOtpauthLines = async () => {
    resetMessages();
    setPreviewAccounts(null);
    const lines = otpauthText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.startsWith("otpauth://"));
    if (lines.length === 0) {
      setError("Không tìm thấy dòng URI otpauth:// hợp lệ nào.");
      return;
    }
    setDecrypting(true);
    try {
      const parsedList: VaultAccountUpsert[] = [];
      for (const line of lines) {
        const parsed = await vaultClient.parseOtpauth(line);
        parsedList.push({
          email: parsed.email,
          secret: parsed.secret,
          otp: parsed.otp,
          serviceType: detectServiceFromIssuer(parsed.issuer),
          status: "live",
        });
      }
      setPreviewAccounts(parsedList);
      setImportMessage(`Đã phân tích ${parsedList.length} URI otpauth:// sẵn sàng nhập.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Có lỗi khi phân tích URI otpauth://.");
    } finally {
      setDecrypting(false);
    }
  };

  const handleCommitImport = async () => {
    if (!previewAccounts || previewAccounts.length === 0) return;
    resetMessages();
    setImporting(true);
    try {
      const res = await vaultClient.importAccounts(previewAccounts);
      await onImported();
      setPreviewAccounts(null);
      setArchiveJson("");
      setImportPass("");
      setOtpauthText("");
      const errSuffix = res.failed > 0 ? ` (${res.failed} lỗi: ${res.errors.slice(0, 2).join("; ")})` : "";
      setImportMessage(`Đã nhập thành công ${res.imported} tài khoản.${errSuffix}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể nhập danh sách tài khoản.");
    } finally {
      setImporting(false);
    }
  };

  return (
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
            onClick={exporting || importing ? undefined : onClose}
            className="absolute inset-0"
            style={{ backgroundColor: "var(--scrim)" }}
          />

          <motion.div
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: 10 }}
            animate={reduceMotion ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.97, y: 6 }}
            transition={
              reduceMotion ? { duration: 0.14 } : { type: "spring", bounce: 0, duration: 0.3 }
            }
            className="relative w-full max-w-[560px] max-h-[86vh] flex flex-col glass-modal overflow-hidden"
          >
            <div className="flex items-center justify-between gap-3 px-6 py-4 border-b border-[var(--border-subtle)] shrink-0">
              <h2 id="vault-archive-title" className="text-[16px] font-semibold">
                Sao lưu & Nhập dữ liệu Vault
              </h2>
              <button
                type="button"
                onClick={onClose}
                disabled={exporting || importing}
                className="btn-ghost !h-8 !w-8 !p-0"
                aria-label="Đóng hộp thoại"
              >
                <X className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </div>

            <div className="flex items-center gap-2 px-6 pt-4 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setTab("export");
                  resetMessages();
                }}
                className={`filter-pill ${tab === "export" ? "filter-pill--active" : ""}`}
              >
                <Download className="h-3.5 w-3.5" strokeWidth={1.8} />
                <span>Xuất .vault.enc</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab("import");
                  resetMessages();
                }}
                className={`filter-pill ${tab === "import" ? "filter-pill--active" : ""}`}
              >
                <Upload className="h-3.5 w-3.5" strokeWidth={1.8} />
                <span>Nhập .vault.enc / otpauth://</span>
              </button>
            </div>

            <div className="overflow-y-auto px-6 py-4 space-y-4">
              {error ? (
                <div
                  role="alert"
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

              {tab === "export" ? (
                <form onSubmit={(e) => void handleExport(e)} className="space-y-4">
                  <p className="text-[13px] text-[var(--text-secondary)]">
                    Toàn bộ bản sao lưu sẽ được mã hóa bằng mật khẩu bảo vệ trước khi tải về dưới dạng tệp <span className="font-mono text-[12.5px]">.vault.enc</span>.
                  </p>

                  <div className="space-y-1.5">
                    <label className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                      Mật khẩu mã hóa (tối thiểu 6 ký tự)
                    </label>
                    <input
                      type="password"
                      value={exportPass}
                      onChange={(e) => setExportPass(e.target.value)}
                      placeholder="Nhập mật khẩu bảo vệ tệp..."
                      className="glass-input"
                      autoComplete="new-password"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                      Nhập lại mật khẩu mã hóa
                    </label>
                    <input
                      type="password"
                      value={exportPassConfirm}
                      onChange={(e) => setExportPassConfirm(e.target.value)}
                      placeholder="Xác nhận lại mật khẩu..."
                      className="glass-input"
                      autoComplete="new-password"
                    />
                  </div>

                  <label className="flex items-center gap-2.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={includeTrash}
                      onChange={(e) => setIncludeTrash(e.target.checked)}
                      className="h-4 w-4 accent-[var(--accent-bg)]"
                    />
                    <span className="text-[13px] text-[var(--text-secondary)]">
                      Bao gồm cả tài khoản trong Thùng rác
                    </span>
                  </label>

                  {exportMessage ? (
                    <div
                      className="rounded-[var(--radius-sm)] p-3 text-[12.5px]"
                      style={{
                        backgroundColor: "var(--status-success-bg)",
                        border: "1px solid var(--status-success-border)",
                        color: "var(--status-success-fg)",
                      }}
                    >
                      {exportMessage}
                    </div>
                  ) : null}

                  <div className="flex justify-end gap-2 pt-1">
                    <button type="button" className="btn-secondary" onClick={onClose}>
                      Đóng
                    </button>
                    <button type="submit" className="btn-primary" disabled={exporting}>
                      {exporting ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Download className="h-3.5 w-3.5" />
                      )}
                      <span>{exporting ? "Đang mã hóa..." : "Xuất tệp sao lưu"}</span>
                    </button>
                  </div>
                </form>
              ) : (
                <div className="space-y-4">
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setImportSource("archive");
                        setPreviewAccounts(null);
                        resetMessages();
                      }}
                      className={`btn-secondary !h-8 !text-[12.5px] ${
                        importSource === "archive"
                          ? "!border-[var(--border-strong)] !bg-[var(--accent-soft)]"
                          : ""
                      }`}
                    >
                      Tệp .vault.enc
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setImportSource("otpauth");
                        setPreviewAccounts(null);
                        resetMessages();
                      }}
                      className={`btn-secondary !h-8 !text-[12.5px] ${
                        importSource === "otpauth"
                          ? "!border-[var(--border-strong)] !bg-[var(--accent-soft)]"
                          : ""
                      }`}
                    >
                      Danh sách otpauth://
                    </button>
                  </div>

                  {importSource === "archive" ? (
                    <div className="space-y-3">
                      <label className="flex items-center justify-center gap-2 h-11 rounded-[var(--radius-sm)] border border-dashed border-[var(--border-strong)] bg-[var(--surface-subtle)] hover:bg-[var(--surface-subtle-hover)] cursor-pointer text-[13px] text-[var(--text-secondary)]">
                        <FileUp className="h-4 w-4" strokeWidth={1.75} />
                        <span>Chọn tệp .vault.enc hoặc .json</span>
                        <input
                          type="file"
                          accept=".enc,.json,application/json"
                          onChange={handleFileUpload}
                          className="sr-only"
                        />
                      </label>

                      <textarea
                        value={archiveJson}
                        onChange={(e) => {
                          setArchiveJson(e.target.value);
                          setPreviewAccounts(null);
                        }}
                        rows={4}
                        placeholder="Hoặc dán trực tiếp nội dung tệp .vault.enc vào đây..."
                        className="glass-input !h-auto py-2 font-mono !text-[12px] resize-y"
                      />

                      <div className="flex gap-2">
                        <input
                          type="password"
                          value={importPass}
                          onChange={(e) => setImportPass(e.target.value)}
                          placeholder="Mật khẩu giải mã (tối thiểu 6 ký tự)"
                          className="glass-input"
                        />
                        <button
                          type="button"
                          onClick={() => void handleDecryptPreview()}
                          disabled={decrypting}
                          className="btn-secondary shrink-0"
                        >
                          {decrypting ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <span>Giải mã xem trước</span>
                          )}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <textarea
                        value={otpauthText}
                        onChange={(e) => {
                          setOtpauthText(e.target.value);
                          setPreviewAccounts(null);
                        }}
                        rows={5}
                        placeholder={"Dán mỗi dòng một URI:\notpauth://totp/Google:user@example.com?secret=..."}
                        className="glass-input !h-auto py-2 font-mono !text-[12px] resize-y"
                      />
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={() => void handleParseOtpauthLines()}
                          disabled={decrypting}
                          className="btn-secondary"
                        >
                          {decrypting ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <span>Phân tích danh sách</span>
                          )}
                        </button>
                      </div>
                    </div>
                  )}

                  {importMessage ? (
                    <div
                      className="rounded-[var(--radius-sm)] p-3 text-[12.5px]"
                      style={{
                        backgroundColor: "var(--status-success-bg)",
                        border: "1px solid var(--status-success-border)",
                        color: "var(--status-success-fg)",
                      }}
                    >
                      {importMessage}
                    </div>
                  ) : null}

                  <div className="flex justify-end gap-2 pt-1">
                    <button type="button" className="btn-secondary" onClick={onClose}>
                      Đóng
                    </button>
                    <button
                      type="button"
                      className="btn-primary"
                      disabled={!previewAccounts || previewAccounts.length === 0 || importing}
                      onClick={() => void handleCommitImport()}
                    >
                      {importing ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Upload className="h-3.5 w-3.5" />
                      )}
                      <span>
                        {importing
                          ? "Đang nhập..."
                          : previewAccounts
                            ? `Nhập ${previewAccounts.length} tài khoản`
                            : "Xác nhận nhập"}
                      </span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </motion.div>
        </div>
      ) : null}
    </AnimatePresence>
  );
}
