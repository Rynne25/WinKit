import { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Link2, Loader2, RefreshCw, Shield, X } from "lucide-react";
import { vaultClient } from "../../services/vaultClient";
import {
  DEFAULT_OTP_CONFIG,
  SERVICE_TYPE_LABELS,
  type VaultAccount,
  type VaultAccountStatus,
  type VaultAccountUpsert,
  type VaultBackupCode,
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

function parseBackupLines(raw: string, existing: VaultBackupCode[]): VaultBackupCode[] {
  const usedMap = new Map<string, boolean>();
  for (const item of existing) {
    usedMap.set(item.code.trim(), item.used);
  }
  const seen = new Set<string>();
  const result: VaultBackupCode[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const code = line.trim();
    if (!code || seen.has(code)) continue;
    seen.add(code);
    result.push({ code, used: usedMap.get(code) ?? false });
  }
  return result;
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
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [secret, setSecret] = useState("");
  const [serviceType, setServiceType] = useState<VaultServiceType>("custom");
  const [status, setStatus] = useState<VaultAccountStatus>("live");
  const [spaceId, setSpaceId] = useState<string>("");
  const [tagsRaw, setTagsRaw] = useState("");
  const [note, setNote] = useState("");
  const [recoveryEmail, setRecoveryEmail] = useState("");
  const [backupRaw, setBackupRaw] = useState("");
  const [pinned, setPinned] = useState(false);
  const [otp, setOtp] = useState<VaultOtpConfig>({ ...DEFAULT_OTP_CONFIG });
  const [otpauthInput, setOtpauthInput] = useState("");
  const [showOtpauth, setShowOtpauth] = useState(false);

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
    if (editing) {
      setEmail(editing.email);
      setPassword(editing.password);
      setSecret(editing.secret);
      setServiceType(editing.serviceType);
      setStatus(editing.status);
      setSpaceId(editing.spaceId ?? "");
      setTagsRaw(editing.tags.join(", "));
      setNote(editing.note);
      setRecoveryEmail(editing.recoveryEmail);
      setBackupRaw(editing.backupCodes.map((b) => b.code).join("\n"));
      setPinned(editing.pinned);
      setOtp({ ...editing.otp });
    } else {
      setEmail("");
      setPassword("");
      setSecret("");
      setServiceType("google");
      setStatus("live");
      setSpaceId(defaultSpaceId ?? "");
      setTagsRaw("");
      setNote("");
      setRecoveryEmail("");
      setBackupRaw("");
      setPinned(false);
      setOtp({ ...DEFAULT_OTP_CONFIG });
    }
  }, [open, editing, defaultSpaceId]);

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
      setInfo(`Đã tạo mật khẩu mạnh (điểm: ${res.strength}).`);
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
      const lowerIssuer = (parsed.issuer || "").toLowerCase();
      if (lowerIssuer.includes("google")) setServiceType("google");
      else if (lowerIssuer.includes("github")) setServiceType("github");
      else if (lowerIssuer.includes("discord")) setServiceType("discord");
      else if (lowerIssuer.includes("roblox")) setServiceType("roblox");
      else if (lowerIssuer.includes("facebook") || lowerIssuer.includes("meta")) setServiceType("facebook");
      else if (lowerIssuer.includes("steam")) setServiceType("steam");
      setShowOtpauth(false);
      setOtpauthInput("");
      setInfo("Đã điền tự động thông tin từ URI otpauth://.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể phân tích chuỗi otpauth://.");
    } finally {
      setParsingUri(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setError("Vui lòng nhập email hoặc tên tài khoản.");
      return;
    }
    const tags = tagsRaw
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);
    const backupCodes = parseBackupLines(backupRaw, editing?.backupCodes ?? []);

    const payload: VaultAccountUpsert = {
      email: trimmedEmail,
      password,
      secret: secret.trim(),
      note: note.trim(),
      recoveryEmail: recoveryEmail.trim(),
      backupCodes,
      otp: {
        ...otp,
        issuer: otp.issuer.trim() || SERVICE_TYPE_LABELS[serviceType],
      },
      pinned,
      status,
      tags,
      spaceId: spaceId ? spaceId : null,
      serviceType,
    };

    setSaving(true);
    try {
      await onSave(editing ? editing.id : null, payload);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể lưu tài khoản.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <AnimatePresence>
      {open ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="vault-acc-modal-title"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={saving ? undefined : onClose}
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
            className="relative w-full max-w-[600px] max-h-[88vh] flex flex-col glass-modal overflow-hidden"
          >
            <div className="flex items-center justify-between gap-3 px-6 py-4 border-b border-[var(--border-subtle)] shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="h-8 w-8 rounded-[var(--radius-sm)] flex items-center justify-center bg-[var(--surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-primary)]">
                  <Shield className="h-4 w-4" strokeWidth={1.85} />
                </div>
                <h2 id="vault-acc-modal-title" className="text-[16px] font-semibold">
                  {editing ? "Chỉnh sửa tài khoản" : "Thêm tài khoản 2FA"}
                </h2>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowOtpauth((v) => !v)}
                  className="btn-secondary !h-8 !px-2.5 !text-[12.5px]"
                >
                  <Link2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                  <span>Dán otpauth://</span>
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  disabled={saving}
                  className="btn-ghost !h-8 !w-8 !p-0"
                  aria-label="Đóng hộp thoại"
                >
                  <X className="h-4 w-4" strokeWidth={1.75} />
                </button>
              </div>
            </div>

            <form
              id="vault-account-form"
              onSubmit={(e) => void handleSubmit(e)}
              className="overflow-y-auto px-6 py-5 space-y-4"
            >
              {showOtpauth ? (
                <div className="p-3.5 rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--surface-subtle)] space-y-2.5">
                  <label className="text-[12.5px] font-medium text-[var(--text-secondary)] block">
                    Dán URI otpauth://totp/... để tự động điền
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={otpauthInput}
                      onChange={(e) => setOtpauthInput(e.target.value)}
                      placeholder="otpauth://totp/Issuer:email@example.com?secret=..."
                      className="glass-input font-mono !text-[12.5px]"
                    />
                    <button
                      type="button"
                      onClick={() => void handleParseOtpauth()}
                      disabled={parsingUri}
                      className="btn-primary shrink-0"
                    >
                      {parsingUri ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <span>Phân tích</span>
                      )}
                    </button>
                  </div>
                </div>
              ) : null}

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

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="space-y-1.5 sm:col-span-2">
                  <label className="text-[12.5px] font-medium text-[var(--text-secondary)]">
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

                <div className="space-y-1.5 sm:col-span-2">
                  <label className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                    Mật khẩu
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Nhập hoặc tạo mật khẩu ngẫu nhiên..."
                      className="glass-input font-mono !text-[13px]"
                    />
                    <button
                      type="button"
                      onClick={() => void handleGeneratePassword()}
                      disabled={generatingPw}
                      className="btn-secondary shrink-0"
                      title="Tạo mật khẩu mạnh"
                    >
                      {generatingPw ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.75} />
                      )}
                      <span>Tạo mật khẩu</span>
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <label className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                    Khóa 2FA (Base32 secret)
                  </label>
                  <input
                    type="text"
                    value={secret}
                    onChange={(e) => setSecret(e.target.value)}
                    placeholder="JBSWY3DPEHPK3PXP"
                    className="glass-input font-mono !text-[13px] uppercase"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                    Dịch vụ
                  </label>
                  <select
                    value={serviceType}
                    onChange={(e) => setServiceType(e.target.value as VaultServiceType)}
                    className="glass-input"
                  >
                    {SERVICE_TYPES.map((st) => (
                      <option key={st} value={st} className="bg-[var(--surface-sheet)] text-[var(--text-primary)]">
                        {SERVICE_TYPE_LABELS[st]}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                    Trạng thái
                  </label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as VaultAccountStatus)}
                    className="glass-input"
                  >
                    <option value="live" className="bg-[var(--surface-sheet)] text-[var(--text-primary)]">Live</option>
                    <option value="check" className="bg-[var(--surface-sheet)] text-[var(--text-primary)]">Check</option>
                    <option value="die" className="bg-[var(--surface-sheet)] text-[var(--text-primary)]">Die</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                    Không gian (Space)
                  </label>
                  <select
                    value={spaceId}
                    onChange={(e) => setSpaceId(e.target.value)}
                    className="glass-input"
                  >
                    <option value="" className="bg-[var(--surface-sheet)] text-[var(--text-primary)]">
                      Không phân loại
                    </option>
                    {spaces.map((sp) => (
                      <option key={sp.id} value={sp.id} className="bg-[var(--surface-sheet)] text-[var(--text-primary)]">
                        {sp.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                    Nhãn (cách nhau bởi dấu phẩy)
                  </label>
                  <input
                    type="text"
                    value={tagsRaw}
                    onChange={(e) => setTagsRaw(e.target.value)}
                    placeholder="dev, work, backup"
                    className="glass-input"
                  />
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <label className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                    Email khôi phục
                  </label>
                  <input
                    type="text"
                    value={recoveryEmail}
                    onChange={(e) => setRecoveryEmail(e.target.value)}
                    placeholder="recovery@example.com"
                    className="glass-input"
                  />
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <label className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                    Mã dự phòng (mỗi mã một dòng)
                  </label>
                  <textarea
                    value={backupRaw}
                    onChange={(e) => setBackupRaw(e.target.value)}
                    rows={3}
                    placeholder={"1234-5678\n8765-4321"}
                    className="glass-input !h-auto py-2 font-mono !text-[12.5px] resize-y"
                  />
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <label className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                    Ghi chú
                  </label>
                  <textarea
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    rows={2}
                    placeholder="Ghi chú nội bộ..."
                    className="glass-input !h-auto py-2 resize-y"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2.5 cursor-pointer select-none pt-1">
                <input
                  type="checkbox"
                  checked={pinned}
                  onChange={(e) => setPinned(e.target.checked)}
                  className="h-4 w-4 accent-[var(--accent-bg)]"
                />
                <span className="text-[13px] text-[var(--text-secondary)]">
                  Ghim tài khoản này lên đầu danh sách
                </span>
              </label>
            </form>

            <div className="flex items-center justify-end gap-2 px-6 py-3.5 border-t border-[var(--border-subtle)] shrink-0">
              <button
                type="button"
                className="btn-secondary"
                onClick={onClose}
                disabled={saving}
              >
                Hủy
              </button>
              <button
                type="submit"
                form="vault-account-form"
                className="btn-primary"
                disabled={saving}
              >
                {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                <span>{saving ? "Đang lưu..." : editing ? "Cập nhật" : "Thêm tài khoản"}</span>
              </button>
            </div>
          </motion.div>
        </div>
      ) : null}
    </AnimatePresence>
  );
}
