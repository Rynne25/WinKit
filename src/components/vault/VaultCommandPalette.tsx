import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  Activity,
  Archive,
  Copy,
  Database,
  Edit3,
  Eye,
  EyeOff,
  HeartPulse,
  KeyRound,
  Layers,
  Link2,
  Lock,
  Mail,
  Plus,
  QrCode,
  Search,
  Settings,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import type { VaultAccount, VaultSubTab, VaultTotpCode } from "../../types/vault";
import { SERVICE_TYPE_LABELS } from "../../types/vault";

export interface VaultCommandPaletteProps {
  open: boolean;
  onClose: () => void;
  accounts: VaultAccount[];
  totps: Record<string, VaultTotpCode>;
  privacyBlur: boolean;
  onNavigateTab: (tab: VaultSubTab) => void;
  onCopySecret: (value: string, label: string) => void;
  onOpenQr: (account: VaultAccount) => void;
  onEditAccount: (account: VaultAccount) => void;
  onAddAccount: () => void;
  onTogglePrivacyBlur: () => void;
  onOpenArchive: () => void;
  onOpenConsumeShare?: () => void;
  onLockVault: () => void;
  onCreateSnapshot: () => Promise<void>;
}

interface PaletteItem {
  id: string;
  section: "Tài khoản" | "Điều hướng" | "Hành động nhanh";
  title: string;
  subtitle: string;
  keywords: string;
  icon: typeof Search;
  badge?: string;
  run: () => void | Promise<void>;
  secondary?: Array<{ label: string; icon: typeof Copy; run: () => void }>;
}

function fuzzyMatch(query: string, target: string): boolean {
  if (!query) return true;
  const q = query.toLowerCase();
  const t = target.toLowerCase();
  if (t.includes(q)) return true;
  let qi = 0;
  for (let ti = 0; ti < t.length && qi < q.length; ti++) {
    if (t[ti] === q[qi]) qi++;
  }
  return qi === q.length;
}

export function VaultCommandPalette({
  open,
  onClose,
  accounts,
  totps,
  privacyBlur,
  onNavigateTab,
  onCopySecret,
  onOpenQr,
  onEditAccount,
  onAddAccount,
  onTogglePrivacyBlur,
  onOpenArchive,
  onOpenConsumeShare,
  onLockVault,
  onCreateSnapshot,
}: VaultCommandPaletteProps) {
  const reduceMotion = useReducedMotion();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setActiveIndex(0);
    const t = window.setTimeout(() => inputRef.current?.focus(), 30);
    return () => window.clearTimeout(t);
  }, [open]);

  const allItems = useMemo<PaletteItem[]>(() => {
    const actions: PaletteItem[] = [
      {
        id: "act-add",
        section: "Hành động nhanh",
        title: "Thêm tài khoản mới",
        subtitle: "Mở hộp thoại tạo tài khoản 2FA",
        keywords: "them add new account tao tai khoan",
        icon: Plus,
        run: () => {
          onClose();
          onAddAccount();
        },
      },
      {
        id: "act-blur",
        section: "Hành động nhanh",
        title: privacyBlur ? "Tắt Privacy Blur" : "Bật Privacy Blur",
        subtitle: privacyBlur
          ? "Hiện lại mật khẩu, secret và mã TOTP"
          : "Làm mờ thông tin nhạy cảm trên màn hình",
        keywords: "privacy blur an hien lam mo",
        icon: privacyBlur ? Eye : EyeOff,
        run: () => {
          onTogglePrivacyBlur();
          onClose();
        },
      },
      {
        id: "act-archive",
        section: "Hành động nhanh",
        title: "Sao lưu / Nhập dữ liệu",
        subtitle: "Xuất/nhập .vault.enc, CSV, TXT, otpauth-migration",
        keywords: "sao luu nhap xuat backup export import archive",
        icon: Archive,
        run: () => {
          onClose();
          onOpenArchive();
        },
      },
      {
        id: "act-snapshot",
        section: "Hành động nhanh",
        title: "Tạo Snapshot ngay",
        subtitle: "Chụp bản sao lưu nhanh D1 / R2 trên Worker",
        keywords: "snapshot backup chup ban sao luu",
        icon: Database,
        run: () => {
          onClose();
          void onCreateSnapshot();
        },
      },
      {
        id: "act-lock",
        section: "Hành động nhanh",
        title: "Khóa vault",
        subtitle: "Xóa phiên trong bộ nhớ và yêu cầu PIN lại",
        keywords: "khoa lock logout thoat",
        icon: Lock,
        run: () => {
          onClose();
          onLockVault();
        },
      },
      ...(onOpenConsumeShare
        ? [
            {
              id: "act-consume-share",
              section: "Hành động nhanh" as const,
              title: "Mở liên kết chia sẻ 1 lần",
              subtitle: "Giải mã và đọc payload từ URL hoặc token tự hủy",
              keywords: "share lien ket chia se tu huy consume",
              icon: Link2,
              run: () => {
                onClose();
                onOpenConsumeShare();
              },
            },
          ]
        : []),
    ];

    const nav: PaletteItem[] = [
      {
        id: "nav-vault",
        section: "Điều hướng",
        title: "Kho tài khoản",
        subtitle: "Danh sách tài khoản và mã TOTP thời gian thực",
        keywords: "kho vault accounts totp",
        icon: ShieldCheck,
        run: () => {
          onNavigateTab("vault");
          onClose();
        },
      },
      {
        id: "nav-health",
        section: "Điều hướng",
        title: "Sức khỏe bảo mật",
        subtitle: "Điểm số và cảnh báo yếu/trùng/thiếu 2FA",
        keywords: "suc khoe health bao mat",
        icon: HeartPulse,
        run: () => {
          onNavigateTab("health");
          onClose();
        },
      },
      {
        id: "nav-duplicates",
        section: "Điều hướng",
        title: "Trùng lặp",
        subtitle: "So sánh các tài khoản trùng email, secret hoặc mật khẩu",
        keywords: "trung lap duplicates",
        icon: Layers,
        run: () => {
          onNavigateTab("duplicates");
          onClose();
        },
      },
      {
        id: "nav-trash",
        section: "Điều hướng",
        title: "Thùng rác",
        subtitle: "Khôi phục hoặc xóa vĩnh viễn tài khoản đã xóa mềm",
        keywords: "thung rac trash delete khoi phuc",
        icon: Trash2,
        run: () => {
          onNavigateTab("trash");
          onClose();
        },
      },
      {
        id: "nav-audit",
        section: "Điều hướng",
        title: "Nhật ký hoạt động",
        subtitle: "Xem 100 sự kiện audit gần nhất",
        keywords: "nhat ky audit log lich su",
        icon: Activity,
        run: () => {
          onNavigateTab("audit");
          onClose();
        },
      },
      {
        id: "nav-settings",
        section: "Điều hướng",
        title: "Cài đặt Vault",
        subtitle: "URL Worker, đổi PIN, duress, Telegram, snapshots, Spaces",
        keywords: "cai dat settings cau hinh pin telegram spaces",
        icon: Settings,
        run: () => {
          onNavigateTab("settings");
          onClose();
        },
      },
    ];

    const accItems: PaletteItem[] = accounts
      .filter((a) => a.deletedAt == null)
      .map((acc) => {
        const totp = totps[acc.id] ?? acc.totp ?? null;
        const secondary: PaletteItem["secondary"] = [
          {
            label: "Email",
            icon: Mail,
            run: () => {
              onCopySecret(acc.email, "email");
              onClose();
            },
          },
        ];
        if (acc.password) {
          secondary.push({
            label: "MK",
            icon: KeyRound,
            run: () => {
              onCopySecret(acc.password, "mật khẩu");
              onClose();
            },
          });
        }
        if (acc.cleanSecret) {
          secondary.push({
            label: "QR",
            icon: QrCode,
            run: () => {
              onClose();
              onOpenQr(acc);
            },
          });
        }
        secondary.push({
          label: "Sửa",
          icon: Edit3,
          run: () => {
            onClose();
            onEditAccount(acc);
          },
        });

        return {
          id: `acc-${acc.id}`,
          section: "Tài khoản",
          title: acc.email,
          subtitle: `${acc.otp.issuer || SERVICE_TYPE_LABELS[acc.serviceType]}${
            acc.tags.length > 0 ? ` · ${acc.tags.map((t) => `#${t}`).join(" ")}` : ""
          }`,
          keywords: `${acc.email} ${acc.note} ${acc.otp.issuer} ${acc.serviceType} ${acc.tags.join(" ")}`,
          icon: KeyRound,
          badge: totp ? (privacyBlur ? "••• •••" : totp.formatted) : undefined,
          run: () => {
            if (totp?.code) {
              onCopySecret(totp.code, "mã TOTP");
            } else {
              onCopySecret(acc.email, "email");
            }
            onClose();
          },
          secondary,
        };
      });

    return [...accItems, ...actions, ...nav];
  }, [
    accounts,
    totps,
    privacyBlur,
    onClose,
    onCopySecret,
    onOpenQr,
    onEditAccount,
    onAddAccount,
    onTogglePrivacyBlur,
    onOpenArchive,
    onLockVault,
    onCreateSnapshot,
    onNavigateTab,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim();
    const matched = allItems.filter(
      (item) => fuzzyMatch(q, item.title) || fuzzyMatch(q, item.subtitle) || fuzzyMatch(q, item.keywords)
    );
    return q ? matched.slice(0, 40) : matched.slice(0, 28);
  }, [allItems, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveIndex((prev) => (filtered.length > 0 ? (prev + 1) % filtered.length : 0));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIndex((prev) =>
          filtered.length > 0 ? (prev - 1 + filtered.length) % filtered.length : 0
        );
      } else if (e.key === "Enter") {
        e.preventDefault();
        const item = filtered[activeIndex];
        if (item) void item.run();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, filtered, activeIndex, onClose]);

  if (typeof document === "undefined") return <></>;

  return createPortal(
    <AnimatePresence>
      {open ? (
        <div
          className="fixed inset-0 z-[70] flex items-start justify-center pt-[10vh] px-4"
          role="dialog"
          aria-modal="true"
          aria-label="Bảng lệnh nhanh Ctrl+K"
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
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.97, y: -8 }}
            animate={reduceMotion ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.97, y: -6 }}
            transition={
              reduceMotion ? { duration: 0.12 } : { type: "spring", bounce: 0, duration: 0.24 }
            }
            className="relative w-full max-w-[640px] glass-modal overflow-hidden flex flex-col max-h-[76vh]"
          >
            <div className="flex items-center gap-2.5 px-4 py-3 border-b border-[var(--border-subtle)]">
              <Search className="h-4.5 w-4.5 text-[var(--text-tertiary)] shrink-0" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Tìm tài khoản, chép TOTP/email, chuyển tab hoặc chạy lệnh..."
                className="w-full bg-transparent text-[14px] outline-none placeholder:text-[var(--text-tertiary)]"
              />
              <button
                type="button"
                onClick={onClose}
                className="btn-ghost !h-7 !w-7 !p-0 shrink-0"
                aria-label="Đóng bảng lệnh"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="overflow-y-auto p-2 space-y-1 flex-1">
              {filtered.length === 0 ? (
                <div className="py-10 text-center text-[13px] text-[var(--text-tertiary)]">
                  Không tìm thấy kết quả phù hợp với &ldquo;{query}&rdquo;.
                </div>
              ) : (
                filtered.map((item, idx) => {
                  const Icon = item.icon;
                  const active = idx === activeIndex;
                  const showHeader = idx === 0 || filtered[idx - 1].section !== item.section;
                  return (
                    <div key={item.id}>
                      {showHeader ? (
                        <div className="px-2.5 pt-2 pb-1 text-[11px] font-medium uppercase tracking-wider text-[var(--text-tertiary)]">
                          {item.section}
                        </div>
                      ) : null}
                      <div
                        onMouseEnter={() => setActiveIndex(idx)}
                        onClick={() => void item.run()}
                        className={`flex items-center justify-between gap-2 px-3 py-2 rounded-[var(--radius-sm)] cursor-pointer transition-colors ${
                          active
                            ? "bg-[var(--accent-soft)] text-[var(--text-primary)]"
                            : "hover:bg-[var(--surface-subtle)]"
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="h-7 w-7 rounded-[6px] shrink-0 flex items-center justify-center bg-[var(--surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">
                            <Icon className="h-3.5 w-3.5" strokeWidth={1.75} />
                          </div>
                          <div className="min-w-0">
                            <div className="text-[13px] font-medium truncate">{item.title}</div>
                            <div className="text-[11.5px] text-[var(--text-tertiary)] truncate">
                              {item.subtitle}
                            </div>
                          </div>
                        </div>

                        <div
                          className="flex items-center gap-1 shrink-0"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {item.badge ? (
                            <button
                              type="button"
                              onClick={() => void item.run()}
                              className="px-2 py-0.5 rounded bg-[var(--surface-card)] border border-[var(--border-subtle)] font-mono text-[12px] font-semibold tabular-nums mr-1"
                              title="Chép mã TOTP"
                            >
                              {item.badge}
                            </button>
                          ) : null}
                          {item.secondary?.map((sec) => {
                            const SIcon = sec.icon;
                            return (
                              <button
                                key={sec.label}
                                type="button"
                                onClick={sec.run}
                                className="btn-ghost !h-6 !px-1.5 !text-[11px]"
                                title={sec.label}
                              >
                                <SIcon className="h-3 w-3" />
                                <span className="hidden sm:inline">{sec.label}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="px-4 py-2 border-t border-[var(--border-subtle)] bg-[var(--surface-subtle)] flex items-center justify-between text-[11.5px] text-[var(--text-tertiary)]">
              <span>↑↓ Di chuyển · Enter Thực thi · Esc Đóng</span>
              <span>Ctrl+K</span>
            </div>
          </motion.div>
        </div>
      ) : null}
    </AnimatePresence>,
    document.body
  );
}
