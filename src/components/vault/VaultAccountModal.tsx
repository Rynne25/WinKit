import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  Link2,
  Loader2,
  Plus,
  RefreshCw,
  Shield,
  Trash2,
  X,
} from "lucide-react";
import { vaultClient } from "../../services/vaultClient";
import {
  DEFAULT_OTP_CONFIG,
  SERVICE_TYPE_LABELS,
  type VaultAccount,
  type VaultAccountStatus,
  type VaultAccountUpsert,
  type VaultAppPassword,
  type VaultBackupCode,
  type VaultCustomField,
  type VaultOtpAlgorithm,
  type VaultOtpConfig,
  type VaultServiceType,
  type VaultSpace,
} from "../../types/vault";

interface VaultAccountModalProps {
  open: boolean;
  editing: VaultAccount | null;
  spaces: VaultSpace[];
  defaultSpaceId?: string | null;
  onClose: () => void;
  onSave: (id: string | null, payload: VaultAccountUpsert) => Promise<void>;
}

const SERVICE_TYPES = Object.keys(SERVICE_TYPE_LABELS) as VaultServiceType[];
const OTP_ALGORITHMS: VaultOtpAlgorithm[] = ["SHA1", "SHA256", "SHA512"];

function detectService(issuer: string): VaultServiceType {
  const lower = issuer.toLowerCase();
  if (lower.includes("google")) return "google";
  if (lower.includes("github")) return "github";
  if (lower.includes("discord")) return "discord";
  if (lower.includes("roblox")) return "roblox";
  if (lower.includes("facebook") || lower.includes("meta")) return "facebook";
  if (lower.includes("steam")) return "steam";
  if (lower.includes("bank")) return "bank";
  return "custom";
}

export function VaultAccountModal({
  open,
  editing,
  spaces,
  defaultSpaceId = null,
  onClose,
  onSave,
}: VaultAccountModalProps) {
  const reduceMotion = useReducedMotion();

  // Primary fields
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [secret, setSecret] = useState("");
  const [serviceType, setServiceType] = useState<VaultServiceType>("google");
  const [status, setStatus] = useState<VaultAccountStatus>("live");
  const [spaceId, setSpaceId] = useState<string>("");
  const [tagsRaw, setTagsRaw] = useState("");
  const [pinned, setPinned] = useState(false);
  const [note, setNote] = useState("");

  // Recovery & metadata fields
  const [recoveryEmail, setRecoveryEmail] = useState("");
  const [recoveryPhone, setRecoveryPhone] = useState("");
  const [birthDate, setBirthDate] = useState("");
  const [createdHint, setCreatedHint] = useState("");
  const [source, setSource] = useState("");
  const [proxyHint, setProxyHint] = useState("");

  // Structured lists
  const [backupCodes, setBackupCodes] = useState<VaultBackupCode[]>([]);
  const [newBackupInput, setNewBackupInput] = useState("");
  const [appPasswords, setAppPasswords] = useState<VaultAppPassword[]>([]);
  const [customFields, setCustomFields] = useState<VaultCustomField[]>([]);

  // OTP config
  const [otp, setOtp] = useState<VaultOtpConfig>({ ...DEFAULT_OTP_CONFIG });

  // Sections
  const [showOtpauth, setShowOtpauth] = useState(false);
  const [otpauthInput, setOtpauthInput] = useState("");
  const [showMeta, setShowMeta] = useState(false);
  const [showOtpAdvanced, setShowOtpAdvanced] = useState(false);

  const [generatingPw, setGeneratingPw] = useState(false);
  const [parsingUri, setParsingUri] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setInfo(null);
    setShowOtpauth(false);
    setOtpauthInput("");
    setNewBackupInput("");
    setShowPassword(false);
    if (editing) {
      setEmail(editing.email);
      setPassword(editing.password);
      setSecret(editing.secret);
      setServiceType(editing.serviceType);
      setStatus(editing.status);
      setSpaceId(editing.spaceId ?? "");
      setTagsRaw(editing.tags.join(", "));
      setPinned(editing.pinned);
      setNote(editing.note);
      setRecoveryEmail(editing.recoveryEmail);
      setRecoveryPhone(editing.recoveryPhone);
      setBirthDate(editing.birthDate);
      setCreatedHint(editing.createdHint);
      setSource(editing.source);
      setProxyHint(editing.proxyHint);
      setBackupCodes(editing.backupCodes.map((b) => ({ ...b })));
      setAppPasswords(editing.appPasswords.map((p) => ({ ...p })));
      setCustomFields(editing.customFields.map((c) => ({ ...c })));
      setOtp({ ...editing.otp });
      setShowMeta(
        Boolean(
          editing.recoveryEmail ||
            editing.recoveryPhone ||
            editing.birthDate ||
            editing.createdHint ||
            editing.source ||
            editing.proxyHint ||
            editing.appPasswords.length ||
            editing.customFields.length
        )
      );
      setShowOtpAdvanced(
        editing.otp.algorithm !== "SHA1" ||
          editing.otp.digits !== 6 ||
          editing.otp.period !== 30 ||
          editing.otp.isHotp ||
          Boolean(editing.otp.issuer)
      );
    } else {
      setEmail("");
      setPassword("");
      setSecret("");
      setServiceType("google");
      setStatus("live");
      setSpaceId(defaultSpaceId ?? "");
      setTagsRaw("");
      setPinned(false);
      setNote("");
      setRecoveryEmail("");
      setRecoveryPhone("");
      setBirthDate("");
      setCreatedHint("");
      setSource("");
      setProxyHint("");
      setBackupCodes([]);
      setAppPasswords([]);
      setCustomFields([]);
      setOtp({ ...DEFAULT_OTP_CONFIG });
      setShowMeta(false);
      setShowOtpAdvanced(false);
    }
  }, [open, editing, defaultSpaceId]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !saving) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, saving, onClose]);

  const handleGeneratePassword = async () => {
    setGeneratingPw(true);
    setError(null);
    try {
      const res = await vaultClient.generatePassword({
        length: 20,
        upper: true,
        lower: true,
        digits: true,
        symbols: true,
        excludeAmbiguous: true,
      });
      setPassword(res.password);
      setShowPassword(true);
      setInfo(`Đã tạo mật khẩu mạnh (điểm: ${res.strength}/100).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể tạo mật khẩu.");
    } finally {
      setGeneratingPw(false);
    }
  };

  const handleParseOtpauth = async () => {
    const trimmed = otpauthInput.trim();
    if (!trimmed) {
      setError("Vui lòng dán chuỗi otpauth:// trước.");
      return;
    }
    setParsingUri(true);
    setError(null);
    setInfo(null);
    try {
      const parsed = await vaultClient.parseOtpauth(trimmed);
      if (parsed.email) setEmail(parsed.email);
      if (parsed.secret) setSecret(parsed.secret);
      setOtp(parsed.otp);
      if (parsed.issuer) setServiceType(detectService(parsed.issuer));
      setShowOtpAdvanced(true);
      setInfo("Đã tự động điền từ URI otpauth://.");
      setShowOtpauth(false);
      setOtpauthInput("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "URI otpauth:// không hợp lệ.");
    } finally {
      setParsingUri(false);
    }
  };

  const handleAddBackupCodes = () => {
    const lines = newBackupInput
      .split(/[\r\n,;\s]+/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return;
    setBackupCodes((prev) => {
      const seen = new Set(prev.map((b) => b.code));
      const next = [...prev];
      for (const code of lines) {
        if (!seen.has(code)) {
          seen.add(code);
          next.push({ code, used: false });
        }
      }
      return next;
    });
    setNewBackupInput("");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setError("Email / tên đăng nhập không được để trống.");
      return;
    }
    const tags = tagsRaw
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);

    const payload: VaultAccountUpsert = {
      email: trimmedEmail,
      password,
      secret: secret.trim(),
      note: note.trim(),
      backupCodes: backupCodes.filter((b) => b.code.trim().length > 0),
      recoveryEmail: recoveryEmail.trim(),
      recoveryPhone: recoveryPhone.trim(),
      birthDate: birthDate.trim(),
      createdHint: createdHint.trim(),
      source: source.trim(),
      proxyHint: proxyHint.trim(),
      appPasswords: appPasswords.filter((a) => a.label.trim() || a.password.trim()),
      customFields: customFields.filter((c) => c.label.trim() || c.value.trim()),
      otp: {
        ...otp,
        digits: otp.digits === 8 ? 8 : 6,
        period: otp.period === 60 ? 60 : Math.max(10, otp.period || 30),
        counter: Math.max(0, Number(otp.counter) || 0),
        issuer: otp.issuer.trim(),
      },
      pinned,
      status,
      tags,
      spaceId: spaceId ? spaceId : null,
      serviceType,
      isDecoy: editing?.isDecoy ?? false,
    };

    setSaving(true);
    try {
      await onSave(editing?.id ?? null, payload);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể lưu tài khoản.");
    } finally {
      setSaving(false);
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
          aria-labelledby="vault-account-modal-title"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={() => !saving && onClose()}
            className="absolute inset-0"
            style={{ backgroundColor: "var(--scrim)" }}
          />

          <motion.form
            onSubmit={(e) => void handleSubmit(e)}
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: 10 }}
            animate={reduceMotion ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.97, y: 8 }}
            transition={
              reduceMotion ? { duration: 0.14 } : { type: "spring", bounce: 0, duration: 0.28 }
            }
            className="relative w-full max-w-[680px] max-h-[86vh] glass-modal flex flex-col overflow-hidden"
          >
            {/* Fixed Header */}
            <div className="flex items-center justify-between gap-3 px-6 py-4 border-b border-[var(--border-subtle)] shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="h-9 w-9 rounded-[var(--radius-sm)] flex items-center justify-center bg-[var(--surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-primary)]">
                  <Shield className="h-4.5 w-4.5" strokeWidth={1.8} />
                </div>
                <div>
                  <h2 id="vault-account-modal-title" className="text-[16px] font-semibold">
                    {editing ? "Chỉnh sửa tài khoản" : "Thêm tài khoản 2FA"}
                  </h2>
                  <p className="text-[12px] text-[var(--text-tertiary)]">
                    Đầy đủ trường mã hóa tương thích 100% với Vault Worker.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowOtpauth((prev) => !prev)}
                  className="btn-secondary !h-8 !px-2.5 text-[12px]"
                >
                  <Link2 className="h-3.5 w-3.5" />
                  <span>Dán otpauth://</span>
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  disabled={saving}
                  className="btn-ghost !h-8 !w-8 !p-0"
                  aria-label="Đóng"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 min-h-0 overflow-y-auto px-6 py-4 space-y-4">
              {showOtpauth ? (
                <div className="rounded-[var(--radius-sm)] p-3 border border-[var(--border-subtle)] bg-[var(--surface-subtle)] space-y-2">
                  <label className="text-[12px] font-medium text-[var(--text-secondary)]">
                    Dán URI otpauth://totp/... để tự điền
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={otpauthInput}
                      onChange={(e) => setOtpauthInput(e.target.value)}
                      placeholder="otpauth://totp/Issuer:email@example.com?secret=..."
                      className="glass-input flex-1 !h-9 text-[12.5px] font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => void handleParseOtpauth()}
                      disabled={parsingUri}
                      className="btn-primary !h-9 shrink-0"
                    >
                      {parsingUri ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                      <span>Phân tích</span>
                    </button>
                  </div>
                </div>
              ) : null}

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
              {info ? (
                <div
                  className="rounded-[var(--radius-sm)] p-2.5 text-[12.5px]"
                  style={{
                    backgroundColor: "var(--status-success-bg)",
                    border: "1px solid var(--status-success-border)",
                    color: "var(--status-success-fg)",
                  }}
                >
                  {info}
                </div>
              ) : null}

              {/* Core Credentials */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="space-y-1">
                  <label className="text-[12px] font-medium text-[var(--text-secondary)]">
                    Email / Tên đăng nhập *
                  </label>
                  <input
                    type="text"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="user@example.com"
                    className="glass-input"
                    required
                  />
                </div>
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label className="text-[12px] font-medium text-[var(--text-secondary)]">
                      Mật khẩu
                    </label>
                    <button
                      type="button"
                      onClick={() => void handleGeneratePassword()}
                      disabled={generatingPw}
                      className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    >
                      {generatingPw ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <RefreshCw className="h-3 w-3" />
                      )}
                      <span>Tạo mật khẩu</span>
                    </button>
                  </div>
                  <div className="relative">
                    <input
                      type={showPassword ? "text" : "password"}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Để trống nếu không lưu..."
                      className="glass-input !pr-9 font-mono text-[13px]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((p) => !p)}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 h-6 w-6 flex items-center justify-center rounded text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
                      aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                    >
                      {showPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[12px] font-medium text-[var(--text-secondary)]">
                  Khóa bí mật 2FA (Base32)
                </label>
                <input
                  type="text"
                  value={secret}
                  onChange={(e) => setSecret(e.target.value)}
                  placeholder="JBSWY3DPEHPK3PXP..."
                  className="glass-input font-mono text-[13px]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div className="space-y-1">
                  <label className="text-[12px] font-medium text-[var(--text-secondary)]">
                    Dịch vụ
                  </label>
                  <select
                    value={serviceType}
                    onChange={(e) => setServiceType(e.target.value as VaultServiceType)}
                    className="glass-input"
                  >
                    {SERVICE_TYPES.map((st) => (
                      <option key={st} value={st} className="bg-[var(--surface-elevated)] text-[var(--text-primary)]">
                        {SERVICE_TYPE_LABELS[st]}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-[12px] font-medium text-[var(--text-secondary)]">
                    Trạng thái
                  </label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as VaultAccountStatus)}
                    className="glass-input"
                  >
                    <option value="live" className="bg-[var(--surface-elevated)] text-[var(--text-primary)]">Live</option>
                    <option value="check" className="bg-[var(--surface-elevated)] text-[var(--text-primary)]">Check</option>
                    <option value="die" className="bg-[var(--surface-elevated)] text-[var(--text-primary)]">Die</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-[12px] font-medium text-[var(--text-secondary)]">
                    Không gian (Space)
                  </label>
                  <select
                    value={spaceId}
                    onChange={(e) => setSpaceId(e.target.value)}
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

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 items-end">
                <div className="space-y-1">
                  <label className="text-[12px] font-medium text-[var(--text-secondary)]">
                    Nhãn (cách nhau bởi dấu phẩy)
                  </label>
                  <input
                    type="text"
                    value={tagsRaw}
                    onChange={(e) => setTagsRaw(e.target.value)}
                    placeholder="dev, primary, work"
                    className="glass-input"
                  />
                </div>
                <label className="flex items-center gap-2.5 h-9 px-3 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={pinned}
                    onChange={(e) => setPinned(e.target.checked)}
                    className="h-4 w-4 accent-[var(--accent-bg)]"
                  />
                  <span className="text-[13px] text-[var(--text-primary)]">Ghim lên đầu danh sách</span>
                </label>
              </div>

              {/* Backup Codes with per-line used toggle */}
              <div className="space-y-2 rounded-[var(--radius-sm)] p-3 border border-[var(--border-subtle)] bg-[var(--surface-subtle)]">
                <div className="flex items-center justify-between">
                  <label className="text-[12.5px] font-medium text-[var(--text-primary)]">
                    Mã dự phòng ({backupCodes.filter((b) => !b.used).length}/{backupCodes.length} còn lại)
                  </label>
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newBackupInput}
                    onChange={(e) => setNewBackupInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        handleAddBackupCodes();
                      }
                    }}
                    placeholder="Nhập 1 hoặc nhiều mã (cách nhau dấu cách/phẩy)..."
                    className="glass-input flex-1 !h-8 text-[12.5px] font-mono"
                  />
                  <button
                    type="button"
                    onClick={handleAddBackupCodes}
                    className="btn-secondary !h-8 !px-3 shrink-0"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Thêm</span>
                  </button>
                </div>
                {backupCodes.length > 0 ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-[130px] overflow-y-auto pr-1">
                    {backupCodes.map((item, idx) => (
                      <div
                        key={`${item.code}-${idx}`}
                        className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[var(--radius-sm)] bg-[var(--surface-card)] border border-[var(--border-subtle)]"
                      >
                        <label className="flex items-center gap-2 min-w-0 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={item.used}
                            onChange={(e) =>
                              setBackupCodes((prev) =>
                                prev.map((b, i) => (i === idx ? { ...b, used: e.target.checked } : b))
                              )
                            }
                            className="h-3.5 w-3.5 accent-[var(--accent-bg)]"
                          />
                          <span
                            className={`font-mono text-[12px] truncate ${
                              item.used ? "line-through text-[var(--text-tertiary)]" : "text-[var(--text-primary)]"
                            }`}
                          >
                            {item.code}
                          </span>
                        </label>
                        <button
                          type="button"
                          onClick={() => setBackupCodes((prev) => prev.filter((_, i) => i !== idx))}
                          className="text-[var(--text-tertiary)] hover:text-[var(--status-error-fg)] shrink-0"
                          aria-label="Xóa mã dự phòng"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>

              {/* Note */}
              <div className="space-y-1">
                <label className="text-[12px] font-medium text-[var(--text-secondary)]">
                  Ghi chú
                </label>
                <textarea
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  rows={2}
                  placeholder="Thông tin bổ sung (tối đa 2000 ký tự)..."
                  className="glass-input !h-auto py-2 resize-y text-[13px]"
                />
              </div>

              {/* Collapsible Recovery / App Passwords / Custom Fields */}
              <div className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowMeta((p) => !p)}
                  className="w-full flex items-center justify-between px-3.5 py-2.5 text-[12.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--surface-subtle-hover)]"
                >
                  <span>Khôi phục, metadata, mật khẩu ứng dụng & trường tùy chỉnh</span>
                  {showMeta ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                </button>
                {showMeta ? (
                  <div className="px-3.5 pb-3.5 pt-1 space-y-3 border-t border-[var(--border-subtle)]">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label className="text-[11.5px] text-[var(--text-secondary)]">Email khôi phục</label>
                        <input
                          type="email"
                          value={recoveryEmail}
                          onChange={(e) => setRecoveryEmail(e.target.value)}
                          placeholder="recovery@example.com"
                          className="glass-input !h-8 text-[12.5px]"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[11.5px] text-[var(--text-secondary)]">SĐT khôi phục</label>
                        <input
                          type="text"
                          value={recoveryPhone}
                          onChange={(e) => setRecoveryPhone(e.target.value)}
                          placeholder="+84..."
                          className="glass-input !h-8 text-[12.5px]"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[11.5px] text-[var(--text-secondary)]">Ngày sinh</label>
                        <input
                          type="text"
                          value={birthDate}
                          onChange={(e) => setBirthDate(e.target.value)}
                          placeholder="YYYY-MM-DD"
                          className="glass-input !h-8 text-[12.5px]"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[11.5px] text-[var(--text-secondary)]">Gợi ý ngày tạo / vùng</label>
                        <input
                          type="text"
                          value={createdHint}
                          onChange={(e) => setCreatedHint(e.target.value)}
                          placeholder="2021 · VN"
                          className="glass-input !h-8 text-[12.5px]"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[11.5px] text-[var(--text-secondary)]">Nguồn</label>
                        <input
                          type="text"
                          value={source}
                          onChange={(e) => setSource(e.target.value)}
                          placeholder="Tự tạo / mua..."
                          className="glass-input !h-8 text-[12.5px]"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[11.5px] text-[var(--text-secondary)]">Gợi ý Proxy</label>
                        <input
                          type="text"
                          value={proxyHint}
                          onChange={(e) => setProxyHint(e.target.value)}
                          placeholder="US / SG / Direct"
                          className="glass-input !h-8 text-[12.5px]"
                        />
                      </div>
                    </div>

                    {/* App passwords */}
                    <div className="space-y-2 pt-1">
                      <div className="flex items-center justify-between">
                        <span className="text-[12px] font-medium text-[var(--text-secondary)]">
                          Mật khẩu ứng dụng ({appPasswords.length})
                        </span>
                        <button
                          type="button"
                          onClick={() => setAppPasswords((p) => [...p, { label: "", password: "" }])}
                          className="btn-ghost !h-7 !px-2 text-[11.5px]"
                        >
                          <Plus className="h-3.5 w-3.5" /> Thêm
                        </button>
                      </div>
                      {appPasswords.map((ap, idx) => (
                        <div key={idx} className="flex items-center gap-2">
                          <input
                            type="text"
                            value={ap.label}
                            onChange={(e) =>
                              setAppPasswords((p) =>
                                p.map((item, i) => (i === idx ? { ...item, label: e.target.value } : item))
                              )
                            }
                            placeholder="Tên app (IMAP, CLI...)"
                            className="glass-input !h-8 text-[12px] flex-1"
                          />
                          <input
                            type="text"
                            value={ap.password}
                            onChange={(e) =>
                              setAppPasswords((p) =>
                                p.map((item, i) => (i === idx ? { ...item, password: e.target.value } : item))
                              )
                            }
                            placeholder="Mật khẩu ứng dụng"
                            className="glass-input !h-8 text-[12px] font-mono flex-1"
                          />
                          <button
                            type="button"
                            onClick={() => setAppPasswords((p) => p.filter((_, i) => i !== idx))}
                            className="btn-ghost !h-8 !w-8 !p-0 text-[var(--text-tertiary)] hover:text-[var(--status-error-fg)]"
                            aria-label="Xóa mật khẩu ứng dụng"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>

                    {/* Custom fields */}
                    <div className="space-y-2 pt-1">
                      <div className="flex items-center justify-between">
                        <span className="text-[12px] font-medium text-[var(--text-secondary)]">
                          Trường tùy chỉnh ({customFields.length})
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setCustomFields((p) => [...p, { label: "", value: "", secret: true }])
                          }
                          className="btn-ghost !h-7 !px-2 text-[11.5px]"
                        >
                          <Plus className="h-3.5 w-3.5" /> Thêm
                        </button>
                      </div>
                      {customFields.map((cf, idx) => (
                        <div key={idx} className="flex items-center gap-2">
                          <input
                            type="text"
                            value={cf.label}
                            onChange={(e) =>
                              setCustomFields((p) =>
                                p.map((item, i) => (i === idx ? { ...item, label: e.target.value } : item))
                              )
                            }
                            placeholder="Tên trường"
                            className="glass-input !h-8 text-[12px] w-[140px] shrink-0"
                          />
                          <input
                            type="text"
                            value={cf.value}
                            onChange={(e) =>
                              setCustomFields((p) =>
                                p.map((item, i) => (i === idx ? { ...item, value: e.target.value } : item))
                              )
                            }
                            placeholder="Giá trị"
                            className="glass-input !h-8 text-[12px] font-mono flex-1"
                          />
                          <label className="flex items-center gap-1 text-[11px] text-[var(--text-secondary)] shrink-0 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={cf.secret}
                              onChange={(e) =>
                                setCustomFields((p) =>
                                  p.map((item, i) =>
                                    i === idx ? { ...item, secret: e.target.checked } : item
                                  )
                                )
                              }
                              className="h-3.5 w-3.5 accent-[var(--accent-bg)]"
                            />
                            Ẩn
                          </label>
                          <button
                            type="button"
                            onClick={() => setCustomFields((p) => p.filter((_, i) => i !== idx))}
                            className="btn-ghost !h-8 !w-8 !p-0 text-[var(--text-tertiary)] hover:text-[var(--status-error-fg)]"
                            aria-label="Xóa trường tùy chỉnh"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>

              {/* Collapsible OTP Config */}
              <div className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowOtpAdvanced((p) => !p)}
                  className="w-full flex items-center justify-between px-3.5 py-2.5 text-[12.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--surface-subtle-hover)]"
                >
                  <span>Cấu hình OTP nâng cao ({otp.algorithm} · {otp.digits} số · {otp.period}s)</span>
                  {showOtpAdvanced ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                </button>
                {showOtpAdvanced ? (
                  <div className="px-3.5 pb-3.5 pt-2 grid grid-cols-2 sm:grid-cols-4 gap-3 border-t border-[var(--border-subtle)]">
                    <div className="space-y-1">
                      <label className="text-[11.5px] text-[var(--text-secondary)]">Thuật toán</label>
                      <select
                        value={otp.algorithm}
                        onChange={(e) =>
                          setOtp((p) => ({ ...p, algorithm: e.target.value as VaultOtpAlgorithm }))
                        }
                        className="glass-input !h-8 text-[12px]"
                      >
                        {OTP_ALGORITHMS.map((a) => (
                          <option key={a} value={a} className="bg-[var(--surface-elevated)] text-[var(--text-primary)]">
                            {a}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11.5px] text-[var(--text-secondary)]">Số chữ số</label>
                      <select
                        value={otp.digits}
                        onChange={(e) => setOtp((p) => ({ ...p, digits: Number(e.target.value) }))}
                        className="glass-input !h-8 text-[12px]"
                      >
                        <option value={6} className="bg-[var(--surface-elevated)] text-[var(--text-primary)]">6 chữ số</option>
                        <option value={8} className="bg-[var(--surface-elevated)] text-[var(--text-primary)]">8 chữ số</option>
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11.5px] text-[var(--text-secondary)]">Chu kỳ (giây)</label>
                      <select
                        value={otp.period}
                        onChange={(e) => setOtp((p) => ({ ...p, period: Number(e.target.value) }))}
                        className="glass-input !h-8 text-[12px]"
                      >
                        <option value={30} className="bg-[var(--surface-elevated)] text-[var(--text-primary)]">30 giây</option>
                        <option value={60} className="bg-[var(--surface-elevated)] text-[var(--text-primary)]">60 giây</option>
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11.5px] text-[var(--text-secondary)]">Issuer</label>
                      <input
                        type="text"
                        value={otp.issuer}
                        onChange={(e) => setOtp((p) => ({ ...p, issuer: e.target.value }))}
                        placeholder="Google"
                        className="glass-input !h-8 text-[12px]"
                      />
                    </div>
                    <label className="flex items-center gap-2 col-span-2 text-[12px] text-[var(--text-primary)] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={otp.isHotp}
                        onChange={(e) => setOtp((p) => ({ ...p, isHotp: e.target.checked }))}
                        className="h-3.5 w-3.5 accent-[var(--accent-bg)]"
                      />
                      Dùng HOTP (theo bộ đếm)
                    </label>
                    {otp.isHotp ? (
                      <div className="space-y-1 col-span-2">
                        <label className="text-[11.5px] text-[var(--text-secondary)]">Bộ đếm (counter)</label>
                        <input
                          type="number"
                          min={0}
                          value={otp.counter}
                          onChange={(e) => setOtp((p) => ({ ...p, counter: Number(e.target.value) || 0 }))}
                          className="glass-input !h-8 text-[12px] font-mono"
                        />
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </div>

            {/* Fixed Footer */}
            <div className="flex items-center justify-end gap-2 px-6 py-3.5 border-t border-[var(--border-subtle)] shrink-0">
              <button
                type="button"
                onClick={onClose}
                disabled={saving}
                className="btn-secondary"
              >
                Hủy
              </button>
              <button type="submit" disabled={saving} className="btn-primary">
                {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                <span>{saving ? "Đang lưu..." : editing ? "Cập nhật" : "Thêm tài khoản"}</span>
              </button>
            </div>
          </motion.form>
        </div>
      ) : null}
    </AnimatePresence>,
    document.body
  );
}
