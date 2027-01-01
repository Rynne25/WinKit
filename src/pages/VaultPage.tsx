import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  Archive,
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  CheckSquare,
  ChevronRight,
  Cloud,
  Command,
  Copy,
  CopyCheck,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  FolderPlus,
  HardDrive,
  HeartPulse,
  History,
  KeyRound,
  LayoutGrid,
  List,
  Loader2,
  Lock,
  LogOut,
  MoreHorizontal,
  Pin,
  PinOff,
  Plus,
  QrCode,
  RefreshCw,
  ScrollText,
  Search,
  Settings,
  Share2,
  ShieldAlert,
  ShieldCheck,
  SkipForward,
  Table2,
  Tag,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import { EmptyState } from "../components/EmptyState";
import { StatusBadge } from "../components/StatusBadge";
import { VaultAccountModal } from "../components/vault/VaultAccountModal";
import {
  VaultAuditTab,
  VaultDuplicatesTab,
  VaultHealthTab,
  VaultTrashTab,
} from "../components/vault/VaultAdminTabs";
import { VaultArchiveModal } from "../components/vault/VaultArchiveModal";
import { VaultBackupModal } from "../components/vault/VaultBackupModal";
import { VaultCommandPalette } from "../components/vault/VaultCommandPalette";
import {
  VaultChangePinModal,
  VaultConsumeShareModal,
  VaultShareModal,
  VaultVersionsModal,
} from "../components/vault/VaultExtraModals";
import { VaultLoginCard } from "../components/vault/VaultLoginCard";
import { VaultQrModal } from "../components/vault/VaultQrModal";
import {
  SERVICE_META,
  VaultServiceBadge,
  hasSessionCookie,
} from "../components/vault/VaultServiceBadge";
import { VaultSettingsTab } from "../components/vault/VaultSettingsTab";
import { vaultClient } from "../services/vaultClient";
import { isPreviewMode, isTauriRuntime } from "../services/tauriClient";
import {
  DEFAULT_SECURITY_PREFS,
  type VaultAccount,
  type VaultAccountUpsert,
  type VaultMode,
  type VaultSecurityPrefs,
  type VaultSessionStatus,
  type VaultSpace,
  type VaultSubTab,
  type VaultTotpCode,
  type VaultViewMode,
} from "../types/vault";
import "../styles/vault.css";

interface VaultPageProps {
  defaultApiUrl?: string;
}

type QuickFilterKey =
  | "all"
  | "dup"
  | "nopass"
  | "nobackup"
  | "live"
  | "check"
  | "die";

type SortColumn = "pinned" | "email" | "service" | "backup" | "status";

interface OverflowMenuState {
  accountId: string;
  top: number;
  left: number;
}

const VIEW_MODES: { id: VaultViewMode; label: string; icon: typeof LayoutGrid }[] = [
  { id: "grid", label: "Lưới", icon: LayoutGrid },
  { id: "row", label: "Hàng ngang", icon: List },
  { id: "table", label: "Bảng", icon: Table2 },
];

const SUB_TABS: { id: VaultSubTab; label: string; icon: typeof ShieldCheck }[] = [
  { id: "vault", label: "Kho", icon: ShieldCheck },
  { id: "health", label: "Sức khỏe", icon: HeartPulse },
  { id: "duplicates", label: "Trùng lặp", icon: CopyCheck },
  { id: "trash", label: "Thùng rác", icon: Trash2 },
  { id: "audit", label: "Nhật ký", icon: ScrollText },
  { id: "settings", label: "Cài đặt", icon: Settings },
];

const QUICK_FILTERS: { key: QuickFilterKey; label: string }[] = [
  { key: "all", label: "Tất cả" },
  { key: "dup", label: "Trùng lặp" },
  { key: "nopass", label: "Thiếu mật khẩu" },
  { key: "nobackup", label: "Thiếu dự phòng" },
  { key: "live", label: "Hoạt động" },
  { key: "check", label: "Cần kiểm tra" },
  { key: "die", label: "Lỗi" },
];

const STATUS_BADGE_UI: Record<
  VaultAccount["status"],
  { label: string; dot: string; tone: "success" | "warning" | "error"; pillClass: string }
> = {
  live: {
    label: "Hoạt động",
    dot: "var(--status-success-dot)",
    tone: "success",
    pillClass:
      "bg-[var(--status-success-bg)] text-[var(--status-success-fg)] border-[var(--status-success-border)]",
  },
  check: {
    label: "Cần kiểm tra",
    dot: "var(--status-warning-dot)",
    tone: "warning",
    pillClass:
      "bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)] border-[var(--status-warning-border)]",
  },
  die: {
    label: "Lỗi",
    dot: "var(--status-error-dot)",
    tone: "error",
    pillClass:
      "bg-[var(--status-error-bg)] text-[var(--status-error-fg)] border-[var(--status-error-border)]",
  },
};

const SPACE_COLORS = ["#3b82f6", "#10b981", "#f59e0b", "#ef4444", "#8b5cf6", "#06b6d4"];
const RING_RADIUS = 15;
const RING_CIRC = 2 * Math.PI * RING_RADIUS; // ~94.25
const MINI_RING_RADIUS = 11.5;
const MINI_RING_CIRC = 2 * Math.PI * MINI_RING_RADIUS; // ~72.26

function getServiceMeta(serviceType: VaultAccount["serviceType"]) {
  return SERVICE_META[serviceType] ?? SERVICE_META.custom;
}

function buildTooltipTitle(acc: VaultAccount): string {
  const cleanNote = acc.note?.trim();
  if (!cleanNote) return `${acc.email} — nhấn để chép`;
  const compactNote = cleanNote.length > 180 ? `${cleanNote.slice(0, 180)}…` : cleanNote;
  return `${acc.email}\n${compactNote}`;
}

function formatHostLabel(rawUrl?: string): string {
  const trimmed = (rawUrl || "").trim();
  if (!trimmed) return "Worker";
  try {
    return new URL(trimmed).host || trimmed;
  } catch {
    return trimmed.replace(/^https?:\/\//i, "").split("/")[0] || trimmed;
  }
}

export function VaultPage({ defaultApiUrl = "" }: VaultPageProps) {
  const reduceMotion = useReducedMotion();

  // Auth / session state
  const [initializing, setInitializing] = useState(true);
  const [session, setSession] = useState<VaultSessionStatus | null>(null);
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [prefs, setPrefs] = useState<VaultSecurityPrefs>({ ...DEFAULT_SECURITY_PREFS });

  // Sub-tab & UI state
  const [activeTab, setActiveTab] = useState<VaultSubTab>(() => {
    try {
      const saved = window.localStorage.getItem("winkit_vault_subtab_v1");
      const valid: VaultSubTab[] = [
        "vault",
        "health",
        "duplicates",
        "trash",
        "audit",
        "settings",
      ];
      if (saved && valid.includes(saved as VaultSubTab)) return saved as VaultSubTab;
    } catch {
      // Ignore storage errors.
    }
    return "vault";
  });

  useEffect(() => {
    try {
      window.localStorage.setItem("winkit_vault_subtab_v1", activeTab);
    } catch {
      // Ignore storage errors.
    }
  }, [activeTab]);

  const [viewMode, setViewMode] = useState<VaultViewMode>("grid");
  const [privacyBlur, setPrivacyBlur] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [changePinOpen, setChangePinOpen] = useState(false);

  // Data state
  const [accounts, setAccounts] = useState<VaultAccount[]>([]);
  const [trashAccounts, setTrashAccounts] = useState<VaultAccount[]>([]);
  const [spaces, setSpaces] = useState<VaultSpace[]>([]);
  const [totps, setTotps] = useState<Record<string, VaultTotpCode>>({});
  const [healthIssueCount, setHealthIssueCount] = useState(0);
  const [duplicateGroupCount, setDuplicateGroupCount] = useState(0);
  const [loadingData, setLoadingData] = useState(false);
  const [loadingTrash, setLoadingTrash] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);

  // Filters & sorting
  const [search, setSearch] = useState("");
  const [quickFilter, setQuickFilter] = useState<QuickFilterKey>("all");
  const [spaceFilter, setSpaceFilter] = useState<string>("all");
  const [tagFilter, setTagFilter] = useState<string>("all");
  const [sortCol, setSortCol] = useState<SortColumn>("pinned");
  const [sortAsc, setSortAsc] = useState(false);

  // Per-item UI state
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [copiedTotpId, setCopiedTotpId] = useState<string | null>(null);
  const [copiedPassId, setCopiedPassId] = useState<string | null>(null);
  const [overflowMenu, setOverflowMenu] = useState<OverflowMenuState | null>(null);
  const [headerMenu, setHeaderMenu] = useState<{ top: number; left: number } | null>(null);

  // Selection & bulk actions
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkTagInput, setBulkTagInput] = useState("");
  const [bulkTagOpen, setBulkTagOpen] = useState(false);
  const [bulkSpaceOpen, setBulkSpaceOpen] = useState(false);

  // Queue copy state
  const [queueIds, setQueueIds] = useState<string[]>([]);
  const [queueIndex, setQueueIndex] = useState(0);
  const [queueStep, setQueueStep] = useState<"email" | "password" | "totp">("email");

  // Inline Space create
  const [addingSpace, setAddingSpace] = useState(false);
  const [newSpaceName, setNewSpaceName] = useState("");

  // Modals
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<VaultAccount | null>(null);
  const [qrAccount, setQrAccount] = useState<VaultAccount | null>(null);
  const [backupAccount, setBackupAccount] = useState<VaultAccount | null>(null);
  const [versionsAccount, setVersionsAccount] = useState<VaultAccount | null>(null);
  const [shareAccount, setShareAccount] = useState<VaultAccount | null>(null);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [archiveInitialTab, setArchiveInitialTab] = useState<"import" | "export">("import");
  const [consumeShareOpen, setConsumeShareOpen] = useState(false);

  // Feedback toast + timers
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const clipboardTimerRef = useRef<number | null>(null);
  const copiedTotpTimerRef = useRef<number | null>(null);
  const copiedPassTimerRef = useRef<number | null>(null);
  const lastActivityRef = useRef<number>(Date.now());
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      if (clipboardTimerRef.current) window.clearTimeout(clipboardTimerRef.current);
      if (copiedTotpTimerRef.current) window.clearTimeout(copiedTotpTimerRef.current);
      if (copiedPassTimerRef.current) window.clearTimeout(copiedPassTimerRef.current);
    };
  }, []);

  const copyWithAutoClear = useCallback(
    async (value: string, label: string, sensitive = true) => {
      if (!value) {
        showToast(`Không có ${label} để chép.`);
        return;
      }
      try {
        await navigator.clipboard.writeText(value);
        if (sensitive) {
          const clearSec = Math.max(10, Math.min(300, prefs.clipboardClearSeconds || 45));
          showToast(`Đã chép ${label} (tự xóa sau ${clearSec}s).`);
          if (clipboardTimerRef.current) window.clearTimeout(clipboardTimerRef.current);
          clipboardTimerRef.current = window.setTimeout(() => {
            void navigator.clipboard
              .readText()
              .then((current) => {
                if (current === value) {
                  void navigator.clipboard.writeText("").catch(() => {});
                }
              })
              .catch(() => {});
          }, clearSec * 1000);
        } else {
          showToast(`Đã chép ${label}.`);
        }
      } catch {
        showToast(`Không thể chép ${label} vào clipboard.`);
      }
    },
    [prefs.clipboardClearSeconds, showToast]
  );

  // Initial session restore
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const restored = await vaultClient.tryRestoreSession();
        if (!cancelled) setSession(restored);
      } catch {
        try {
          const st = await vaultClient.getStatus();
          if (!cancelled) setSession(st);
        } catch (err) {
          if (!cancelled) {
            setAuthError(
              err instanceof Error ? err.message : "Không thể khởi tạo 2FA Vault."
            );
          }
        }
      } finally {
        if (!cancelled) setInitializing(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const refreshTrash = useCallback(async () => {
    if (!session?.authenticated || session.isDecoy) {
      setTrashAccounts([]);
      return;
    }
    setLoadingTrash(true);
    try {
      const res = await vaultClient.listAccounts(true);
      setTrashAccounts(res.accounts);
    } catch {
      // Keep existing trash state on transient error.
    } finally {
      setLoadingTrash(false);
    }
  }, [session?.authenticated, session?.isDecoy]);

  const refreshVaultData = useCallback(async () => {
    if (!session?.authenticated) return;
    setLoadingData(true);
    setDataError(null);
    try {
      const [accRes, spaceList] = await Promise.all([
        vaultClient.listAccounts(false),
        vaultClient.listSpaces(),
      ]);
      setAccounts(accRes.accounts);
      setSpaces(spaceList);

      // Sync backupAccount if currently open
      setBackupAccount((prev) =>
        prev ? accRes.accounts.find((a) => a.id === prev.id) ?? null : null
      );

      if (!accRes.isDecoy) {
        void Promise.all([
          vaultClient
            .listAccounts(true)
            .then((r) => setTrashAccounts(r.accounts))
            .catch(() => {}),
          vaultClient
            .getHealthReport()
            .then((h) => setHealthIssueCount(h.issues.length))
            .catch(() => {}),
          vaultClient
            .getDuplicates()
            .then((d) => setDuplicateGroupCount(d.groups.length))
            .catch(() => {}),
          vaultClient
            .getSettings()
            .then((st) => {
              setPrefs(st.prefs);
              setPrivacyBlur((prev) => prev || st.prefs.privacyBlurDefault);
              if (
                st.prefs.viewMode === "grid" ||
                st.prefs.viewMode === "row" ||
                st.prefs.viewMode === "table"
              ) {
                setViewMode(st.prefs.viewMode);
              }
            })
            .catch(() => {}),
        ]);
      } else {
        setTrashAccounts([]);
        setHealthIssueCount(0);
        setDuplicateGroupCount(0);
      }
    } catch (err) {
      setDataError(
        err instanceof Error ? err.message : "Không thể tải danh sách tài khoản."
      );
    } finally {
      setLoadingData(false);
    }
  }, [session?.authenticated]);

  useEffect(() => {
    if (session?.authenticated) {
      void refreshVaultData();
    } else {
      setAccounts([]);
      setTrashAccounts([]);
      setSpaces([]);
      setTotps({});
      setSelectedIds([]);
      setQueueIds([]);
      setCommandOpen(false);
      setOverflowMenu(null);
      setBackupAccount(null);
    }
  }, [session?.authenticated, refreshVaultData]);

  // Live TOTP refresh every 1s
  useEffect(() => {
    if (!session?.authenticated || accounts.length === 0) return;
    const items = accounts
      .filter((a) => Boolean(a.cleanSecret || a.secret))
      .map((a) => ({ id: a.id, secret: a.cleanSecret || a.secret, otp: a.otp }));
    if (items.length === 0) return;

    let cancelled = false;
    const tick = () => {
      void vaultClient
        .refreshTotps(items)
        .then((next) => {
          if (!cancelled) setTotps(next);
        })
        .catch(() => {});
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [session?.authenticated, accounts]);

  // Close overflow / header menus on Escape, scroll, or resize
  useEffect(() => {
    if (!overflowMenu && !headerMenu) return;
    const close = () => {
      setOverflowMenu(null);
      setHeaderMenu(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [overflowMenu, headerMenu]);

  // Auth handlers
  const handleLogin = async (
    apiUrl: string,
    pin: string,
    remember: boolean,
    mode?: VaultMode
  ) => {
    setAuthSubmitting(true);
    setAuthError(null);
    try {
      const next = await vaultClient.login(apiUrl, pin, remember, mode);
      setSession(next);
      lastActivityRef.current = Date.now();
      setActiveTab("vault");
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Đăng nhập thất bại.");
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleLock = useCallback(
    async (forgetRemembered: boolean) => {
      try {
        const next = await vaultClient.logout(forgetRemembered);
        setSession(next);
        setSelectedIds([]);
        setQueueIds([]);
        setCommandOpen(false);
        setOverflowMenu(null);
        setHeaderMenu(null);
        showToast(
          forgetRemembered
            ? "Đã đăng xuất và xóa phiên ghi nhớ."
            : "Đã khóa Vault."
        );
      } catch (err) {
        showToast(err instanceof Error ? err.message : "Không thể khóa Vault.");
      }
    },
    [showToast]
  );

  // Auto-lock timer driven by prefs.autoLockMinutes * 60
  useEffect(() => {
    if (!session?.authenticated) return;
    const lockSeconds = Math.max(
      60,
      prefs.autoLockMinutes ? prefs.autoLockMinutes * 60 : session.autoLockSeconds || 300
    );
    const bump = () => {
      lastActivityRef.current = Date.now();
    };
    window.addEventListener("pointerdown", bump, { passive: true });
    window.addEventListener("keydown", bump, { passive: true });
    const interval = window.setInterval(() => {
      if (Date.now() - lastActivityRef.current >= lockSeconds * 1000) {
        void handleLock(false);
      }
    }, 10_000);
    return () => {
      window.removeEventListener("pointerdown", bump);
      window.removeEventListener("keydown", bump);
      window.clearInterval(interval);
    };
  }, [session?.authenticated, session?.autoLockSeconds, prefs.autoLockMinutes, handleLock]);

  // Global Ctrl+K / Cmd+K shortcut when unlocked
  useEffect(() => {
    if (!session?.authenticated) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCommandOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [session?.authenticated]);

  // Account CRUD handlers
  const handleSaveAccount = async (id: string | null, payload: VaultAccountUpsert) => {
    if (id) {
      await vaultClient.updateAccount(id, payload);
      showToast("Đã cập nhật tài khoản.");
    } else {
      await vaultClient.createAccount(payload);
      showToast("Đã thêm tài khoản mới.");
    }
    await refreshVaultData();
  };

  const handleSoftDelete = async (acc: VaultAccount) => {
    try {
      await vaultClient.deleteAccount(acc.id, false);
      setSelectedIds((prev) => prev.filter((id) => id !== acc.id));
      showToast(`Đã chuyển ${acc.email} vào thùng rác.`);
      await refreshVaultData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Xóa thất bại.");
    }
  };

  const handleMarkChecked = async (acc: VaultAccount) => {
    try {
      await vaultClient.markChecked(acc.id);
      showToast(`Đã đánh dấu kiểm tra ${acc.email}.`);
      await refreshVaultData();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : "Không thể cập nhật trạng thái kiểm tra."
      );
    }
  };

  const handleTogglePin = async (acc: VaultAccount) => {
    try {
      await vaultClient.bulkAction([acc.id], { type: "pin", pinned: !acc.pinned });
      showToast(acc.pinned ? `Đã bỏ ghim ${acc.email}.` : `Đã ghim ${acc.email}.`);
      await refreshVaultData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Không thể đổi trạng thái ghim.");
    }
  };

  // Bulk actions
  const runBulkAction = async (
    action: Parameters<typeof vaultClient.bulkAction>[1],
    label: string
  ) => {
    if (selectedIds.length === 0) return;
    setBulkBusy(true);
    try {
      const res = await vaultClient.bulkAction(selectedIds, action);
      showToast(`${label} (${res.affected} tài khoản).`);
      if (action.type === "soft_delete" || action.type === "hard_delete") {
        setSelectedIds([]);
      }
      setBulkTagOpen(false);
      setBulkSpaceOpen(false);
      setBulkTagInput("");
      await refreshVaultData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Thao tác hàng loạt thất bại.");
    } finally {
      setBulkBusy(false);
    }
  };

  // Space inline add/delete
  const handleCreateSpace = async () => {
    const trimmed = newSpaceName.trim();
    if (!trimmed) return;
    try {
      const color = SPACE_COLORS[spaces.length % SPACE_COLORS.length];
      await vaultClient.createSpace({
        name: trimmed,
        icon: "folder",
        color,
        sortOrder: spaces.length,
      });
      setNewSpaceName("");
      setAddingSpace(false);
      showToast(`Đã tạo Space "${trimmed}".`);
      await refreshVaultData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Không thể tạo Space.");
    }
  };

  const handleDeleteSpace = async (space: VaultSpace) => {
    try {
      await vaultClient.deleteSpace(space.id);
      if (spaceFilter === space.id) setSpaceFilter("all");
      showToast(`Đã xóa Space "${space.name}".`);
      await refreshVaultData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Không thể xóa Space.");
    }
  };

  const handleCreateSnapshot = async () => {
    try {
      const res = await vaultClient.createSnapshot();
      showToast(`Đã tạo snapshot (${res.snapshot.accountCount} tài khoản).`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Không thể tạo snapshot.");
    }
  };

  // Trash tab handlers
  const handleRestoreTrash = async (id: string) => {
    await vaultClient.restoreAccount(id);
    showToast("Đã khôi phục tài khoản.");
    await refreshVaultData();
  };

  const handleHardDeleteTrash = async (id: string) => {
    await vaultClient.deleteAccount(id, true);
    showToast("Đã xóa vĩnh viễn tài khoản.");
    await refreshTrash();
  };

  const handleBulkRestoreTrash = async (ids: string[]) => {
    const res = await vaultClient.bulkAction(ids, { type: "restore" });
    showToast(`Đã khôi phục ${res.affected} tài khoản.`);
    await refreshVaultData();
  };

  const handleBulkHardDeleteTrash = async (ids: string[]) => {
    const res = await vaultClient.bulkAction(ids, { type: "hard_delete" });
    showToast(`Đã xóa vĩnh viễn ${res.affected} tài khoản.`);
    await refreshTrash();
  };

  // Copy helpers with crisp flash states
  const handleCopyTotp = useCallback(
    (acc: VaultAccount) => {
      const t = totps[acc.id];
      if (!t?.code) {
        showToast("Chưa có mã 2FA để chép.");
        return;
      }
      void copyWithAutoClear(t.code, "mã 2FA", true);
      setCopiedTotpId(acc.id);
      if (copiedTotpTimerRef.current) window.clearTimeout(copiedTotpTimerRef.current);
      copiedTotpTimerRef.current = window.setTimeout(() => {
        setCopiedTotpId((cur) => (cur === acc.id ? null : cur));
      }, 1350);
    },
    [totps, copyWithAutoClear, showToast]
  );

  const handleCopyPassword = useCallback(
    (acc: VaultAccount) => {
      if (!acc.password) {
        showToast("Tài khoản chưa có mật khẩu.");
        return;
      }
      void copyWithAutoClear(acc.password, "mật khẩu", true);
      setCopiedPassId(acc.id);
      if (copiedPassTimerRef.current) window.clearTimeout(copiedPassTimerRef.current);
      copiedPassTimerRef.current = window.setTimeout(() => {
        setCopiedPassId((cur) => (cur === acc.id ? null : cur));
      }, 1350);
    },
    [copyWithAutoClear, showToast]
  );

  const handleCopyComboString = useCallback(
    (acc: VaultAccount) => {
      const rawOtp = totps[acc.id]?.code ?? "";
      const combo = `${acc.email}|${acc.password}|${rawOtp}`;
      void copyWithAutoClear(combo, "chuỗi email|pass|2fa", true);
    },
    [totps, copyWithAutoClear]
  );

  const openOverflowMenu = useCallback(
    (e: ReactMouseEvent<HTMLButtonElement>, accountId: string) => {
      e.stopPropagation();
      if (overflowMenu?.accountId === accountId) {
        setOverflowMenu(null);
        return;
      }
      const rect = e.currentTarget.getBoundingClientRect();
      const menuW = 228;
      const estimatedH = 310;
      const pad = 10;
      const left = Math.max(
        pad,
        Math.min(window.innerWidth - menuW - pad, rect.right - menuW)
      );
      const top =
        rect.bottom + 6 + estimatedH > window.innerHeight - pad
          ? Math.max(pad, rect.top - estimatedH - 6)
          : rect.bottom + 6;
      setOverflowMenu({ accountId, top, left });
    },
    [overflowMenu]
  );

  const openHeaderMenu = useCallback(
    (e: ReactMouseEvent<HTMLButtonElement>) => {
      e.stopPropagation();
      if (headerMenu) {
        setHeaderMenu(null);
        return;
      }
      const rect = e.currentTarget.getBoundingClientRect();
      const menuW = 248;
      const estimatedH = 260;
      const pad = 10;
      const left = Math.max(
        pad,
        Math.min(window.innerWidth - menuW - pad, rect.right - menuW)
      );
      const top =
        rect.bottom + 6 + estimatedH > window.innerHeight - pad
          ? Math.max(pad, rect.top - estimatedH - 6)
          : rect.bottom + 6;
      setHeaderMenu({ top, left });
    },
    [headerMenu]
  );

  // Derived data
  const spaceAccountCounts = useMemo(() => {
    const map: Record<string, number> = {};
    let unassigned = 0;
    for (const acc of accounts) {
      if (acc.spaceId) {
        map[acc.spaceId] = (map[acc.spaceId] ?? 0) + 1;
      } else {
        unassigned += 1;
      }
    }
    return { map, unassigned };
  }, [accounts]);

  const spaceMap = useMemo(() => {
    const map: Record<string, VaultSpace> = {};
    for (const sp of spaces) map[sp.id] = sp;
    return map;
  }, [spaces]);

  // Space-scoped accounts (basis for live quick-filter counts, matching vault-web)
  const baseScopedAccounts = useMemo(() => {
    return accounts.filter((a) => {
      if (spaceFilter === "unassigned") return !a.spaceId;
      if (spaceFilter !== "all") return a.spaceId === spaceFilter;
      return true;
    });
  }, [accounts, spaceFilter]);

  const allTags = useMemo(() => {
    const set = new Set<string>();
    for (const acc of baseScopedAccounts) {
      for (const tag of acc.tags) set.add(tag);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, "vi"));
  }, [baseScopedAccounts]);

  const quickCounts = useMemo(() => {
    const c: Record<QuickFilterKey, number> = {
      all: baseScopedAccounts.length,
      dup: 0,
      nopass: 0,
      nobackup: 0,
      live: 0,
      check: 0,
      die: 0,
    };
    for (const a of baseScopedAccounts) {
      if (a.duplicateCount >= 2) c.dup += 1;
      if (!a.password) c.nopass += 1;
      if (a.backupCodes.length === 0) c.nobackup += 1;
      if (a.status === "live") c.live += 1;
      else if (a.status === "check") c.check += 1;
      else if (a.status === "die") c.die += 1;
    }
    return c;
  }, [baseScopedAccounts]);

  const filteredAccounts = useMemo(() => {
    const q = search.trim().toLowerCase();
    const rows = baseScopedAccounts.filter((a) => {
      switch (quickFilter) {
        case "dup":
          if (a.duplicateCount < 2) return false;
          break;
        case "nopass":
          if (a.password) return false;
          break;
        case "nobackup":
          if (a.backupCodes.length > 0) return false;
          break;
        case "live":
        case "check":
        case "die":
          if (a.status !== quickFilter) return false;
          break;
        default:
          break;
      }
      if (tagFilter !== "all" && !a.tags.includes(tagFilter)) return false;
      if (q) {
        const hay = `${a.email} ${a.note} ${a.serviceType} ${getServiceMeta(a.serviceType).label} ${a.otp.issuer} ${a.tags.join(" ")}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    rows.sort((a, b) => {
      if (sortCol === "pinned") {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return b.updatedAt - a.updatedAt;
      }
      let cmp = 0;
      switch (sortCol) {
        case "email":
          cmp = a.email.toLowerCase().localeCompare(b.email.toLowerCase(), "vi");
          break;
        case "service":
          cmp = getServiceMeta(a.serviceType).label.localeCompare(
            getServiceMeta(b.serviceType).label,
            "vi"
          );
          break;
        case "backup": {
          const la = a.backupCodes.filter((x) => !x.used).length;
          const lb = b.backupCodes.filter((x) => !x.used).length;
          cmp = la - lb;
          break;
        }
        case "status":
          cmp = a.status.localeCompare(b.status);
          break;
      }
      if (cmp === 0) {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return a.email.toLowerCase().localeCompare(b.email.toLowerCase(), "vi");
      }
      return sortAsc ? cmp : -cmp;
    });
    return rows;
  }, [baseScopedAccounts, quickFilter, tagFilter, search, sortCol, sortAsc]);

  const toggleSort = (col: Exclude<SortColumn, "pinned">) => {
    if (sortCol === col) {
      if (sortAsc) {
        setSortAsc(false);
      } else {
        setSortCol("pinned");
        setSortAsc(false);
      }
    } else {
      setSortCol(col);
      setSortAsc(true);
    }
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const toggleSelectAllFiltered = () => {
    const filteredIds = filteredAccounts.map((a) => a.id);
    const allSelected =
      filteredIds.length > 0 && filteredIds.every((id) => selectedIds.includes(id));
    if (allSelected) {
      setSelectedIds((prev) => prev.filter((id) => !filteredIds.includes(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...filteredIds])));
    }
  };

  const startQueueCopy = (explicitIds?: string[]) => {
    const targetIds = explicitIds && explicitIds.length > 0 ? explicitIds : selectedIds;
    if (targetIds.length === 0) {
      showToast("Chọn ít nhất 1 tài khoản để chạy Queue Copy.");
      return;
    }
    setQueueIds([...targetIds]);
    setQueueIndex(0);
    setQueueStep("email");
    showToast(`Bắt đầu sao chép hàng đợi (${targetIds.length} tài khoản).`);
  };

  const activeQueueAccount = useMemo(() => {
    const id = queueIds[queueIndex];
    if (!id) return null;
    return accounts.find((a) => a.id === id) ?? null;
  }, [queueIds, queueIndex, accounts]);

  const handleQueueCopyStep = (step: "email" | "password" | "totp") => {
    if (!activeQueueAccount) return;
    if (step === "email") {
      void copyWithAutoClear(activeQueueAccount.email, "email", false);
      setQueueStep("password");
    } else if (step === "password") {
      void copyWithAutoClear(activeQueueAccount.password, "mật khẩu", true);
      setQueueStep("totp");
    } else {
      const code = totps[activeQueueAccount.id]?.code ?? "";
      void copyWithAutoClear(code, "mã 2FA", true);
      if (queueIndex + 1 < queueIds.length) {
        setQueueIndex((i) => i + 1);
        setQueueStep("email");
      } else {
        showToast("Đã hoàn tất hàng đợi sao chép!");
        setQueueIds([]);
      }
    }
  };

  const isRevealed = (id: string) => Boolean(revealedIds[id]);
  const toggleReveal = (id: string) =>
    setRevealedIds((prev) => ({ ...prev, [id]: !prev[id] }));

  const overflowAccount = useMemo(() => {
    if (!overflowMenu) return null;
    return accounts.find((a) => a.id === overflowMenu.accountId) ?? null;
  }, [overflowMenu, accounts]);

  const sessionMode: VaultMode = session?.mode ?? (session?.activeUrl || session?.configuredUrl ? "remote" : "local");
  const hasLocalVaultFlag = Boolean(session?.hasLocalVault);

  // Loading state
  if (initializing) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-3 text-[var(--text-secondary)]">
        <Loader2 className="h-6 w-6 animate-spin" />
        <span className="text-[13.5px]">Đang kiểm tra phiên 2FA Vault...</span>
      </div>
    );
  }

  // Locked / login view
  if (!session?.authenticated) {
    return (
      <>
        <VaultLoginCard
          defaultApiUrl={session?.configuredUrl || defaultApiUrl}
          hasCookie={Boolean(session?.hasCookie)}
          hasLocalVault={hasLocalVaultFlag}
          defaultMode={sessionMode}
          submitting={authSubmitting}
          error={authError}
          onSubmit={handleLogin}
          onUrlSaved={(url) =>
            setSession((prev) => (prev ? { ...prev, configuredUrl: url } : prev))
          }
          onOpenConsumeShare={() => setConsumeShareOpen(true)}
        />
        <VaultConsumeShareModal
          open={consumeShareOpen}
          onClose={() => setConsumeShareOpen(false)}
          onCopyText={(v, l) => void copyWithAutoClear(v, l, true)}
        />
      </>
    );
  }

  const allFilteredSelected =
    filteredAccounts.length > 0 &&
    filteredAccounts.every((a) => selectedIds.includes(a.id));

  const renderTotpHeroTray = (acc: VaultAccount, compact = false) => {
    const t = totps[acc.id];
    const hasSecret = Boolean(acc.cleanSecret || acc.secret);
    const digitsCount = acc.otp.digits || 6;
    const period = Math.max(1, t?.period || acc.otp.period || 30);
    const rem = t?.remainingSeconds ?? 0;
    const ratio = Math.max(0, Math.min(1, rem / period));
    const dashOffset = RING_CIRC * (1 - ratio);
    const isWarn = hasSecret && t && rem <= 10 && rem > 5;
    const isCrit = hasSecret && t && rem <= 5;
    const isCopied = copiedTotpId === acc.id;
    const isBlurred = privacyBlur && !isRevealed(acc.id);

    const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        if (hasSecret) handleCopyTotp(acc);
      }
    };

    return (
      <div
        role="button"
        tabIndex={hasSecret ? 0 : -1}
        onClick={() => hasSecret && handleCopyTotp(acc)}
        onKeyDown={onKeyDown}
        title={hasSecret ? "Nhấn để chép mã 2FA" : "Chưa có mã bí mật 2FA"}
        aria-label={hasSecret ? `Chép mã 2FA cho ${acc.email}` : "Chưa có 2FA"}
        className={`vault-totp-tray ${compact ? "!py-2 !px-2.5" : ""} ${
          isCopied ? "vault-totp-tray--copied" : ""
        } ${!hasSecret ? "!cursor-default opacity-70" : ""}`}
      >
        <div className="min-w-0 flex items-center gap-2.5">
          <span
            className={`vault-totp-digits ${compact ? "text-[18px]" : "text-[22px]"} ${
              isCrit ? "vault-totp-digits--crit" : isWarn ? "vault-totp-digits--warn" : ""
            } ${isBlurred && hasSecret && !isCopied ? "vault-blur-secret" : ""}`}
          >
            {hasSecret ? (t ? t.formatted : "••• •••") : "— — —"}
          </span>
          {isCopied ? (
            <span className="vault-totp-copied-pill">
              <Check className="h-3.5 w-3.5 shrink-0" strokeWidth={2.4} />
              <span>Đã chép</span>
            </span>
          ) : null}
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {hasSecret && !compact && !isCopied ? (
            <span className="vault-totp-meta">
              <span>{digitsCount} số</span>
              <span aria-hidden="true">·</span>
              <span>{period}s</span>
            </span>
          ) : null}

          {hasSecret && t ? (
            <div className="relative h-9 w-9 shrink-0 flex items-center justify-center" aria-hidden="true">
              <svg className="vault-otp-ring h-9 w-9" viewBox="0 0 36 36">
                <circle
                  className="vault-otp-ring-track"
                  cx="18"
                  cy="18"
                  r={RING_RADIUS}
                  strokeWidth="2.6"
                />
                <circle
                  className="vault-otp-ring-progress"
                  cx="18"
                  cy="18"
                  r={RING_RADIUS}
                  strokeWidth="2.6"
                  stroke={
                    isCrit
                      ? "var(--status-error-dot)"
                      : isWarn
                      ? "var(--status-warning-dot)"
                      : "var(--status-success-dot)"
                  }
                  strokeDasharray={RING_CIRC.toFixed(2)}
                  strokeDashoffset={dashOffset.toFixed(2)}
                />
              </svg>
              <span
                className={`absolute inset-0 flex items-center justify-center text-[10.5px] font-mono font-semibold tabular-nums leading-none ${
                  isCrit
                    ? "text-[var(--status-error-fg)]"
                    : isWarn
                    ? "text-[var(--status-warning-fg)]"
                    : "text-[var(--text-secondary)]"
                }`}
              >
                {rem}
              </span>
            </div>
          ) : !hasSecret ? (
            <span className="text-[11px] font-medium text-[var(--text-tertiary)]">
              Chưa có 2FA
            </span>
          ) : null}
        </div>
      </div>
    );
  };

  const renderInlineTableTotp = (acc: VaultAccount) => {
    const t = totps[acc.id];
    const hasSecret = Boolean(acc.cleanSecret || acc.secret);
    if (!hasSecret) {
      return <span className="text-[12px] text-[var(--text-tertiary)]">—</span>;
    }
    const period = Math.max(1, t?.period || acc.otp.period || 30);
    const rem = t?.remainingSeconds ?? 0;
    const ratio = Math.max(0, Math.min(1, rem / period));
    const dashOffset = MINI_RING_CIRC * (1 - ratio);
    const isWarn = t && rem <= 10 && rem > 5;
    const isCrit = t && rem <= 5;
    const isCopied = copiedTotpId === acc.id;
    const isBlurred = privacyBlur && !isRevealed(acc.id);

    return (
      <button
        type="button"
        onClick={() => handleCopyTotp(acc)}
        className="group/ttotp inline-flex items-center gap-2 rounded-[8px] px-2 py-1 -mx-2 hover:bg-[var(--surface-subtle-hover)] transition-colors"
        title="Nhấn để chép mã 2FA"
      >
        {isCopied ? (
          <span className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-emerald-600 dark:text-emerald-400">
            <Check className="h-3.5 w-3.5" strokeWidth={2.4} />
            Đã chép
          </span>
        ) : (
          <span
            className={`font-mono text-[14.5px] font-semibold tracking-[0.06em] tabular-nums whitespace-nowrap ${
              isCrit
                ? "text-rose-600 dark:text-rose-400"
                : isWarn
                ? "text-amber-600 dark:text-amber-400"
                : "text-[var(--text-primary)]"
            } ${isBlurred ? "vault-blur-secret" : ""}`}
          >
            {t ? t.formatted : "••• •••"}
          </span>
        )}
        {t ? (
          <span className="relative h-7 w-7 shrink-0 inline-flex items-center justify-center" aria-hidden="true">
            <svg className="vault-otp-ring h-7 w-7" viewBox="0 0 28 28">
              <circle
                className="vault-otp-ring-track"
                cx="14"
                cy="14"
                r={MINI_RING_RADIUS}
                strokeWidth="2.4"
              />
              <circle
                className="vault-otp-ring-progress"
                cx="14"
                cy="14"
                r={MINI_RING_RADIUS}
                strokeWidth="2.4"
                stroke={
                  isCrit
                    ? "var(--status-error-dot)"
                    : isWarn
                    ? "var(--status-warning-dot)"
                    : "var(--status-success-dot)"
                }
                strokeDasharray={MINI_RING_CIRC.toFixed(2)}
                strokeDashoffset={dashOffset.toFixed(2)}
              />
            </svg>
            <span className="absolute inset-0 flex items-center justify-center text-[9px] font-mono font-semibold tabular-nums leading-none text-[var(--text-secondary)]">
              {rem}
            </span>
          </span>
        ) : null}
      </button>
    );
  };

  const renderPasswordRow = (acc: VaultAccount, compact = false) => {
    const hasPass = Boolean(acc.password);
    if (!hasPass) return null;

    const revealed = isRevealed(acc.id);
    const isCopied = copiedPassId === acc.id;
    const isBlurred = privacyBlur && !revealed;

    return (
      <div
        className={`flex items-center gap-2 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] ${
          compact ? "px-2.5 py-1.5" : "px-2.5 py-1.5"
        }`}
      >
        <KeyRound className="h-3.5 w-3.5 shrink-0 text-[var(--text-tertiary)]" />
        <button
          type="button"
          onClick={() => handleCopyPassword(acc)}
          title="Nhấn để chép mật khẩu"
          className={`flex-1 min-w-0 text-left truncate font-mono text-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer ${
            isBlurred ? "vault-blur-secret" : ""
          }`}
        >
          {revealed ? acc.password : "••••••••••"}
        </button>
        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={() => toggleReveal(acc.id)}
            className="inline-flex h-6 w-6 items-center justify-center rounded-[6px] text-[var(--text-tertiary)] hover:bg-[var(--surface-subtle-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
            title={revealed ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
            aria-label={revealed ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
          >
            {revealed ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => handleCopyPassword(acc)}
            className={`inline-flex h-6 w-6 items-center justify-center rounded-[6px] hover:bg-[var(--surface-subtle-hover)] transition-colors cursor-pointer ${
              isCopied
                ? "text-[var(--status-success-fg)]"
                : "text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
            }`}
            title="Chép mật khẩu"
            aria-label="Chép mật khẩu"
          >
            {isCopied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>
    );
  };

  const renderCardFooter = (acc: VaultAccount) => {
    const unused = acc.backupCodes.filter((b) => !b.used).length;
    const total = acc.backupCodes.length;
    const cookieLive = hasSessionCookie(acc);
    const stMeta = STATUS_BADGE_UI[acc.status];
    const shownTags = acc.tags.slice(0, 2);
    const extraTags = Math.max(0, acc.tags.length - shownTags.length);

    return (
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => setBackupAccount(acc)}
          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
            total > 0 && unused === 0
              ? "border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)] hover:brightness-110"
              : total > 0
              ? "border-[var(--border-strong)] bg-[var(--surface-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-subtle-hover)]"
              : "border-dashed border-[var(--border-subtle)] bg-transparent text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)]"
          }`}
          title="Quản lý & chép mã dự phòng"
        >
          <ShieldCheck className="h-3 w-3 shrink-0" />
          <span className="tabular-nums">
            Dự phòng{total > 0 ? ` (${unused}/${total})` : ""}
          </span>
        </button>

        {cookieLive ? (
          <span
            className="vault-cookie-pill"
            title="Session Cookie còn hiệu lực (Đăng nhập nhanh)"
          >
            <Zap className="h-2.5 w-2.5 fill-current shrink-0" />
            <span>Cookie</span>
          </span>
        ) : null}

        {acc.status !== "live" ? (
          <span
            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-medium whitespace-nowrap ${stMeta.pillClass}`}
          >
            <span
              className="h-1.5 w-1.5 rounded-full shrink-0"
              style={{ backgroundColor: stMeta.dot }}
            />
            {stMeta.label}
          </span>
        ) : null}

        {shownTags.map((tag) => (
          <span
            key={tag}
            className="inline-flex items-center rounded-full border border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-tertiary)] whitespace-nowrap max-w-[110px] truncate"
          >
            #{tag}
          </span>
        ))}
        {extraTags > 0 ? (
          <span
            className="inline-flex items-center rounded-full border border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--text-tertiary)] whitespace-nowrap"
            title={acc.tags.slice(2).map((t) => `#${t}`).join(" ")}
          >
            +{extraTags}
          </span>
        ) : null}
      </div>
    );
  };

  const renderSortIcon = (col: Exclude<SortColumn, "pinned">) => {
    if (sortCol !== col) return null;
    return sortAsc ? (
      <ArrowUp className="h-3 w-3 shrink-0" />
    ) : (
      <ArrowDown className="h-3 w-3 shrink-0" />
    );
  };

  const cardMotion = (idx: number) =>
    reduceMotion
      ? {}
      : {
          initial: { opacity: 0, y: 10 },
          animate: { opacity: 1, y: 0 },
          transition: {
            duration: 0.2,
            ease: [0.23, 1, 0.32, 1] as const,
            delay: Math.min(idx * 0.018, 0.16),
          },
        };

  const isLocalMode = sessionMode === "local";

  return (
    <div className="space-y-4 pb-24">
      {/* Obsidian Vault Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1 basis-[260px] space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-[22px] font-semibold tracking-tight leading-none text-[var(--text-primary)]">
              2FA Vault
            </h1>
            <span
              className="inline-flex items-center gap-1.5 h-6 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-2.5 text-[11.5px] font-medium text-[var(--text-secondary)] max-w-[220px]"
              title={
                isLocalMode
                  ? "Kho lưu trữ ngoại tuyến cục bộ (Local Vault)"
                  : `Cloud Worker: ${session.activeUrl || session.configuredUrl}`
              }
            >
              {isLocalMode ? (
                <>
                  <HardDrive className="h-3 w-3 shrink-0 text-[var(--text-tertiary)]" />
                  <span className="truncate">Cục bộ</span>
                </>
              ) : (
                <>
                  <Cloud className="h-3 w-3 shrink-0 text-[var(--text-tertiary)]" />
                  <span className="truncate">
                    Cloud · {formatHostLabel(session.activeUrl || session.configuredUrl)}
                  </span>
                </>
              )}
            </span>
            {session.isDecoy ? <StatusBadge tone="warning" label="Decoy" /> : null}
            {isPreviewMode() && !isTauriRuntime() ? (
              <StatusBadge tone="neutral" label="Preview" />
            ) : null}
            <span className="text-[12px] font-medium tabular-nums text-[var(--text-tertiary)] whitespace-nowrap">
              {accounts.length} tài khoản
            </span>
          </div>
        </div>

        {/* Clean Consolidated Controls + Portal Overflow */}
        <div className="flex flex-wrap items-center justify-end gap-1.5 min-w-0">
          <button
            type="button"
            onClick={() => setCommandOpen(true)}
            className="btn-secondary !h-8 !px-2.5 text-[12px] whitespace-nowrap"
            title="Mở bảng lệnh (Ctrl+K)"
            aria-label="Mở bảng lệnh (Ctrl+K)"
          >
            <Command className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden sm:inline">Ctrl+K</span>
          </button>
          <button
            type="button"
            onClick={() => setPrivacyBlur((prev) => !prev)}
            className={`btn-secondary !h-8 !px-2.5 text-[12px] whitespace-nowrap ${
              privacyBlur ? "!border-[var(--accent-bg)] !text-[var(--text-primary)]" : ""
            }`}
            title="Làm mờ mật khẩu, secret và mã 2FA"
            aria-label={privacyBlur ? "Tắt làm mờ" : "Làm mờ"}
          >
            {privacyBlur ? (
              <EyeOff className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <Eye className="h-3.5 w-3.5 shrink-0" />
            )}
            <span className="hidden md:inline">{privacyBlur ? "Đang ẩn" : "Làm mờ"}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setArchiveInitialTab(selectedIds.length > 0 ? "export" : "import");
              setArchiveOpen(true);
            }}
            className="btn-secondary !h-8 !px-2.5 text-[12px] whitespace-nowrap"
            title="Sao lưu / Nhập dữ liệu"
          >
            <Archive className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden lg:inline">Sao lưu / Nhập</span>
            <span className="hidden sm:inline lg:hidden">Sao lưu</span>
          </button>
          {!session.isDecoy ? (
            <button
              type="button"
              onClick={() => {
                setEditingAccount(null);
                setAccountModalOpen(true);
              }}
              className="btn-primary !h-8 !px-3 text-[12px] whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden md:inline">Thêm tài khoản</span>
              <span className="md:hidden">Thêm</span>
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => void handleLock(false)}
            className="btn-secondary !h-8 !px-2.5 text-[12px] whitespace-nowrap shrink-0"
            title="Khóa Vault"
            aria-label="Khóa Vault"
          >
            <Lock className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden sm:inline">Khóa</span>
          </button>
          <button
            type="button"
            onClick={openHeaderMenu}
            className={`btn-secondary !h-8 !w-8 !p-0 shrink-0 ${
              headerMenu ? "!bg-[var(--surface-subtle-hover)] !text-[var(--text-primary)]" : ""
            }`}
            title="Thêm thao tác Vault"
            aria-label="Thêm thao tác Vault"
            aria-expanded={Boolean(headerMenu)}
          >
            <MoreHorizontal className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Preview warning banner */}
      {isPreviewMode() && !isTauriRuntime() ? (
        <div className="rounded-[12px] border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-3.5 py-2 text-[12px] text-[var(--status-warning-fg)]">
          Bạn đang mở bản xem trước trình duyệt nên chỉ hiển thị dữ liệu mẫu. Mở ứng dụng desktop WinKit để kết nối tài khoản thật qua Cloudflare Worker.
        </div>
      ) : null}

      {/* Animated Sub-Tab Bar */}
      <div
        role="tablist"
        aria-label="Mục 2FA Vault"
        className="flex items-center gap-1 overflow-x-auto pb-1 border-b border-[var(--border-subtle)]"
      >
        {SUB_TABS.map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          const badge =
            t.id === "health" && healthIssueCount > 0
              ? { count: healthIssueCount, tone: "warn" as const }
              : t.id === "duplicates" && duplicateGroupCount > 0
              ? { count: duplicateGroupCount, tone: "warn" as const }
              : t.id === "trash" && trashAccounts.length > 0
              ? { count: trashAccounts.length, tone: "danger" as const }
              : null;

          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(t.id)}
              className={`relative px-3.5 py-2 text-[13px] font-medium rounded-t-[10px] transition-colors whitespace-nowrap cursor-pointer ${
                active
                  ? "text-[var(--text-primary)]"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              {active ? (
                <motion.span
                  layoutId="vault-subtab-pill"
                  transition={
                    reduceMotion
                      ? { duration: 0 }
                      : { type: "spring", stiffness: 460, damping: 36 }
                  }
                  className="absolute inset-0 rounded-[10px] bg-[var(--accent-bg)] shadow-sm"
                />
              ) : null}
              <span
                className={`relative z-10 inline-flex items-center gap-1.5 whitespace-nowrap ${
                  active ? "text-[var(--accent-fg)]" : ""
                }`}
              >
                <Icon className="h-3.5 w-3.5" strokeWidth={1.85} />
                <span>{t.label}</span>
                {badge ? (
                  <span
                    className={`inline-flex items-center justify-center min-w-[18px] h-[18px] px-1.5 rounded-full text-[10.5px] font-semibold tabular-nums leading-none ${
                      active
                        ? "bg-black/20 text-[var(--accent-fg)]"
                        : badge.tone === "danger"
                        ? "bg-[var(--status-error-bg)] text-[var(--status-error-fg)] border border-[var(--status-error-border)]"
                        : "bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)] border border-[var(--status-warning-border)]"
                    }`}
                  >
                    {badge.count}
                  </span>
                ) : null}
              </span>
            </button>
          );
        })}
      </div>

      {dataError ? (
        <div className="rounded-[14px] border border-[var(--status-error-border)] bg-[var(--status-error-bg)] px-4 py-3 flex items-center gap-2.5 text-[13px] text-[var(--status-error-fg)]">
          <ShieldAlert className="h-4 w-4 shrink-0" />
          <span className="flex-1 min-w-0">{dataError}</span>
          <button
            type="button"
            onClick={() => void refreshVaultData()}
            className="btn-secondary !h-7 !px-2.5 text-[12px]"
          >
            Thử lại
          </button>
        </div>
      ) : null}

      {/* Main Sub-Tab Content */}
      {activeTab === "vault" ? (
        <div className="space-y-4">
          {/* Unified Deck Toolbar */}
          <div className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--surface-card)] p-3.5 space-y-3 shadow-[inset_0_1px_0_var(--border-specular)]">
            {/* Row 1: Search + Select All + Queue Copy + View Switcher */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[180px] basis-[220px]">
                <Search className="pointer-events-none h-4 w-4 text-[var(--text-tertiary)] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Lọc nhanh email, dịch vụ, thẻ, ghi chú..."
                  className="glass-input !h-9 !pl-9 !pr-8 text-[13px] w-full"
                />
                {search ? (
                  <button
                    type="button"
                    onClick={() => setSearch("")}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-tertiary)] hover:text-[var(--text-primary)] p-1"
                    aria-label="Xóa tìm kiếm"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center gap-2 ml-auto shrink-0 max-w-full">
                {filteredAccounts.length > 0 ? (
                  <button
                    type="button"
                    onClick={toggleSelectAllFiltered}
                    className={`btn-secondary !h-9 !px-2.5 text-[12px] whitespace-nowrap ${
                      allFilteredSelected ? "!border-[var(--accent-bg)]" : ""
                    }`}
                  >
                    <Check className="h-3.5 w-3.5" />
                    <span>{allFilteredSelected ? "Bỏ chọn" : "Chọn"}</span>
                  </button>
                ) : null}

                <button
                  type="button"
                  onClick={() =>
                    startQueueCopy(
                      selectedIds.length > 0
                        ? selectedIds
                        : filteredAccounts.map((a) => a.id)
                    )
                  }
                  disabled={filteredAccounts.length === 0 && selectedIds.length === 0}
                  className="btn-secondary !h-9 !px-2.5 text-[12px] whitespace-nowrap"
                  title={
                    selectedIds.length > 0
                      ? `Chép lần lượt ${selectedIds.length} tài khoản đã chọn`
                      : "Chép lần lượt các tài khoản đang hiển thị"
                  }
                >
                  <Copy className="h-3.5 w-3.5" />
                  <span>
                    Queue Copy{selectedIds.length > 0 ? ` (${selectedIds.length})` : ""}
                  </span>
                </button>

                {/* Animated 3-mode view switcher */}
                <div
                  role="group"
                  aria-label="Chế độ hiển thị"
                  className="inline-flex items-center gap-0.5 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-0.5 shrink-0"
                >
                  {VIEW_MODES.map((vm) => {
                    const Icon = vm.icon;
                    const active = viewMode === vm.id;
                    return (
                      <button
                        key={vm.id}
                        type="button"
                        onClick={() => setViewMode(vm.id)}
                        className={`relative h-8 px-2.5 rounded-[8px] text-[12px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                          active
                            ? "text-[var(--text-primary)]"
                            : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        }`}
                        title={vm.label}
                      >
                        {active ? (
                          <motion.span
                            layoutId="vault-view-pill"
                            transition={
                              reduceMotion
                                ? { duration: 0 }
                                : { type: "spring", stiffness: 480, damping: 36 }
                            }
                            className="absolute inset-0 rounded-[8px] bg-[var(--surface-elevated)] border border-[var(--border-subtle)] shadow-sm"
                          />
                        ) : null}
                        <span className="relative z-10 inline-flex items-center gap-1.5">
                          <Icon className="h-3.5 w-3.5" />
                          <span className="hidden sm:inline">{vm.label}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Row 2: Space Chips */}
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setSpaceFilter("all");
                  setTagFilter("all");
                }}
                className={`inline-flex items-center gap-1.5 h-7 rounded-full border px-3 text-[12px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  spaceFilter === "all"
                    ? "bg-[var(--accent-bg)] text-[var(--accent-fg)] border-transparent shadow-sm"
                    : "bg-[var(--surface-subtle)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)]"
                }`}
              >
                <span>Tất cả</span>
                <span className={`tabular-nums text-[11px] ${spaceFilter === "all" ? "opacity-80" : "text-[var(--text-tertiary)]"}`}>
                  {accounts.length}
                </span>
              </button>

              {spaces.map((sp) => (
                <div key={sp.id} className="group/sp relative inline-flex items-center">
                  <button
                    type="button"
                    onClick={() => {
                      setSpaceFilter(sp.id);
                      setTagFilter("all");
                    }}
                    className={`inline-flex items-center gap-1.5 h-7 rounded-full border px-3 text-[12px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      spaceFilter === sp.id
                        ? "bg-[var(--accent-bg)] text-[var(--accent-fg)] border-transparent shadow-sm"
                        : "bg-[var(--surface-subtle)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)]"
                    } ${!session.isDecoy ? "pr-6" : ""}`}
                  >
                    <span
                      className="h-2 w-2 rounded-full shrink-0"
                      style={{ backgroundColor: sp.color || "#3b82f6" }}
                    />
                    <span>{sp.name}</span>
                    <span className={`tabular-nums text-[11px] ${spaceFilter === sp.id ? "opacity-80" : "text-[var(--text-tertiary)]"}`}>
                      {spaceAccountCounts.map[sp.id] ?? 0}
                    </span>
                  </button>
                  {!session.isDecoy ? (
                    <button
                      type="button"
                      onClick={() => void handleDeleteSpace(sp)}
                      title={`Xóa Space "${sp.name}"`}
                      aria-label={`Xóa Space ${sp.name}`}
                      className={`absolute right-1.5 top-1/2 -translate-y-1/2 opacity-0 group-hover/sp:opacity-100 focus:opacity-100 transition-opacity p-0.5 rounded-full cursor-pointer ${
                        spaceFilter === sp.id ? "hover:bg-black/20 text-[var(--accent-fg)]" : "hover:bg-[var(--surface-subtle-hover)] text-[var(--text-tertiary)]"
                      }`}
                    >
                      <X className="h-2.5 w-2.5" />
                    </button>
                  ) : null}
                </div>
              ))}

              {spaces.length > 0 && spaceAccountCounts.unassigned > 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    setSpaceFilter("unassigned");
                    setTagFilter("all");
                  }}
                  className={`inline-flex items-center gap-1.5 h-7 rounded-full border px-3 text-[12px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    spaceFilter === "unassigned"
                      ? "bg-[var(--accent-bg)] text-[var(--accent-fg)] border-transparent shadow-sm"
                      : "bg-[var(--surface-subtle)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)]"
                  }`}
                >
                  <span>Chưa phân nhóm</span>
                  <span className={`tabular-nums text-[11px] ${spaceFilter === "unassigned" ? "opacity-80" : "text-[var(--text-tertiary)]"}`}>
                    {spaceAccountCounts.unassigned}
                  </span>
                </button>
              ) : null}

              {!session.isDecoy ? (
                addingSpace ? (
                  <div className="inline-flex items-center gap-1 ml-1">
                    <input
                      type="text"
                      value={newSpaceName}
                      onChange={(e) => setNewSpaceName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") void handleCreateSpace();
                        if (e.key === "Escape") {
                          setAddingSpace(false);
                          setNewSpaceName("");
                        }
                      }}
                      placeholder="Tên Space..."
                      autoFocus
                      className="glass-input !h-7 !w-36 !px-2.5 text-[12px]"
                    />
                    <button
                      type="button"
                      onClick={() => void handleCreateSpace()}
                      className="btn-primary !h-7 !px-2.5 text-[11.5px]"
                    >
                      Tạo
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAddingSpace(false);
                        setNewSpaceName("");
                      }}
                      className="btn-ghost !h-7 !w-7 !p-0"
                      aria-label="Hủy tạo Space"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setAddingSpace(true)}
                    className="inline-flex items-center gap-1.5 h-7 rounded-full border border-dashed border-[var(--border-strong)] px-3 text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <FolderPlus className="h-3 w-3" />
                    <span>Space mới</span>
                  </button>
                )
              ) : null}
            </div>

            {/* Row 3: ALL 7 Smart Quick Filters + Compact Tag Filter */}
            <div className="flex flex-wrap items-center gap-1.5 pt-2.5 border-t border-[var(--border-subtle)]">
              {QUICK_FILTERS.map((f) => {
                const count = quickCounts[f.key];
                const active = quickFilter === f.key;
                const isDanger = f.key === "die";
                const isWarn =
                  f.key === "dup" ||
                  f.key === "nopass" ||
                  f.key === "nobackup" ||
                  f.key === "check";

                return (
                  <button
                    key={f.key}
                    type="button"
                    onClick={() => setQuickFilter(f.key)}
                    className={`inline-flex items-center gap-1.5 h-6.5 rounded-full border px-2.5 text-[11.5px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? isDanger
                          ? "bg-[var(--status-error-bg)] text-[var(--status-error-fg)] border-[var(--status-error-border)] shadow-sm"
                          : isWarn
                          ? "bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)] border-[var(--status-warning-border)] shadow-sm"
                          : "bg-[var(--accent-soft)] text-[var(--text-primary)] border-[var(--border-strong)] shadow-sm"
                        : "bg-[var(--surface-subtle)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-subtle-hover)]"
                    }`}
                  >
                    <span>{f.label}</span>
                    <span className="tabular-nums text-[10.5px] opacity-80">{count}</span>
                  </button>
                );
              })}

              {allTags.length > 0 ? (
                <div className="ml-auto inline-flex items-center gap-1.5 pl-2">
                  <Tag className="h-3.5 w-3.5 text-[var(--text-tertiary)] shrink-0" />
                  <select
                    value={tagFilter}
                    onChange={(e) => setTagFilter(e.target.value)}
                    aria-label="Lọc theo thẻ"
                    className="glass-input !h-7 !w-auto !py-0 !px-2.5 text-[11.5px] max-w-[160px]"
                  >
                    <option value="all" className="bg-[var(--surface-elevated)]">
                      Mọi thẻ ({allTags.length})
                    </option>
                    {allTags.map((tag) => (
                      <option
                        key={tag}
                        value={tag}
                        className="bg-[var(--surface-elevated)]"
                      >
                        #{tag}
                      </option>
                    ))}
                  </select>
                  {tagFilter !== "all" ? (
                    <button
                      type="button"
                      onClick={() => setTagFilter("all")}
                      className="btn-ghost !h-6 !w-6 !p-0"
                      title="Xóa lọc thẻ"
                      aria-label="Xóa lọc thẻ"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>

          {/* Accounts View */}
          {loadingData && accounts.length === 0 ? (
            <div className="flex items-center justify-center py-16 text-[var(--text-secondary)] gap-2">
              <Loader2 className="h-5 w-5 animate-spin" />
              <span className="text-[13.5px]">Đang tải danh sách tài khoản...</span>
            </div>
          ) : filteredAccounts.length === 0 ? (
            <EmptyState
              icon={ShieldCheck}
              title={
                accounts.length === 0
                  ? "Vault chưa có tài khoản nào"
                  : "Không có tài khoản khớp bộ lọc"
              }
              description={
                accounts.length === 0
                  ? "Nhấn Thêm hoặc Sao lưu / Nhập để thêm tài khoản và mã 2FA đầu tiên."
                  : "Thử thay đổi từ khóa tìm kiếm, Space, bộ lọc nhanh hoặc thẻ."
              }
              action={
                accounts.length === 0 ? (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingAccount(null);
                      setAccountModalOpen(true);
                    }}
                    className="btn-primary !h-9 !px-4 text-[13px]"
                  >
                    <Plus className="h-4 w-4" />
                    <span>Thêm tài khoản</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setSearch("");
                      setQuickFilter("all");
                      setSpaceFilter("all");
                      setTagFilter("all");
                    }}
                    className="btn-secondary !h-9 !px-4 text-[13px]"
                  >
                    Đặt lại bộ lọc
                  </button>
                )
              }
            />
          ) : viewMode === "grid" ? (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
              {filteredAccounts.map((acc, idx) => {
                const selected = selectedIds.includes(acc.id);
                const svcMeta = getServiceMeta(acc.serviceType);
                const statusMeta = STATUS_BADGE_UI[acc.status];
                const menuOpen = overflowMenu?.accountId === acc.id;
                const hasSecret = Boolean(acc.cleanSecret || acc.secret);

                return (
                  <motion.div
                    key={acc.id}
                    {...cardMotion(idx)}
                    style={
                      {
                        "--svc-accent": svcMeta.color,
                        "--svc-border": svcMeta.border,
                      } as CSSProperties
                    }
                    className={`vault-card p-4 flex flex-col gap-3 ${
                      acc.pinned ? "vault-card--pinned" : ""
                    } ${selected ? "vault-card--selected" : ""}`}
                  >
                    {/* Card Header */}
                    <div className="flex items-start gap-2.5 min-w-0">
                      <input
                        type="checkbox"
                        checked={selected}
                        onChange={() => toggleSelect(acc.id)}
                        className="mt-2 h-3.5 w-3.5 shrink-0 rounded accent-[var(--accent-bg)] cursor-pointer"
                        aria-label={`Chọn ${acc.email}`}
                      />
                      <VaultServiceBadge service={acc.serviceType} size="md" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          {acc.pinned ? (
                            <span className="vault-pin-badge" title="Đã ghim lên đầu" aria-label="Đã ghim">
                              <Pin className="h-2.5 w-2.5" />
                            </span>
                          ) : null}
                          <button
                            type="button"
                            onClick={() => void copyWithAutoClear(acc.email, "email", false)}
                            title={buildTooltipTitle(acc)}
                            className="font-semibold text-[13.5px] leading-snug text-[var(--text-primary)] truncate hover:underline text-left"
                          >
                            {acc.email}
                          </button>
                        </div>
                        <div className="flex items-center gap-1.5 mt-0.5 text-[11.5px] text-[var(--text-tertiary)] min-w-0">
                          <span
                            className="h-1.5 w-1.5 rounded-full shrink-0"
                            style={{ backgroundColor: statusMeta.dot }}
                            title={statusMeta.label}
                          />
                          <span className="truncate">{svcMeta.label}</span>
                          {acc.spaceId && spaceMap[acc.spaceId] ? (
                            <span className="inline-flex items-center gap-1 truncate min-w-0">
                              <span aria-hidden="true">·</span>
                              <span
                                className="h-1.5 w-1.5 rounded-full shrink-0"
                                style={{ backgroundColor: spaceMap[acc.spaceId].color }}
                              />
                              <span className="truncate">{spaceMap[acc.spaceId].name}</span>
                            </span>
                          ) : null}
                        </div>
                      </div>

                      <div className="flex items-center gap-0.5 shrink-0">
                        {hasSecret ? (
                          <button
                            type="button"
                            onClick={() => setQrAccount(acc)}
                            title="Xem mã QR 2FA"
                            aria-label={`Xem mã QR 2FA cho ${acc.email}`}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-[7px] text-[var(--text-tertiary)] hover:bg-[var(--surface-subtle-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                          >
                            <QrCode className="h-3.5 w-3.5" />
                          </button>
                        ) : null}
                        {!session.isDecoy ? (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingAccount(acc);
                              setAccountModalOpen(true);
                            }}
                            title="Chỉnh sửa tài khoản"
                            aria-label={`Chỉnh sửa ${acc.email}`}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-[7px] text-[var(--text-tertiary)] hover:bg-[var(--surface-subtle-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                        ) : null}
                        <button
                          type="button"
                          onClick={(e) => openOverflowMenu(e, acc.id)}
                          aria-label={`Mở menu thao tác cho ${acc.email}`}
                          aria-expanded={menuOpen}
                          className={`inline-flex h-7 w-7 items-center justify-center rounded-[7px] hover:bg-[var(--surface-subtle-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer ${
                            menuOpen
                              ? "bg-[var(--surface-subtle-hover)] text-[var(--text-primary)]"
                              : "text-[var(--text-tertiary)]"
                          }`}
                        >
                          <MoreHorizontal className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    {/* TOTP Hero Tray */}
                    {renderTotpHeroTray(acc)}

                    {/* Inline Password Row (collapsed cleanly when empty) */}
                    {renderPasswordRow(acc)}

                    {/* Clean Footer + Single-click Quick Actions */}
                    <div className="mt-auto pt-1 flex flex-wrap items-center justify-between gap-2">
                      {renderCardFooter(acc)}
                      {!session.isDecoy ? (
                        <div className="inline-flex items-center gap-0.5 ml-auto shrink-0">
                          <button
                            type="button"
                            onClick={() => void handleTogglePin(acc)}
                            title={acc.pinned ? "Bỏ ghim" : "Ghim lên đầu"}
                            aria-label={acc.pinned ? "Bỏ ghim" : "Ghim lên đầu"}
                            className={`inline-flex h-6.5 w-6.5 items-center justify-center rounded-[6px] hover:bg-[var(--surface-subtle-hover)] transition-colors cursor-pointer ${
                              acc.pinned
                                ? "text-[var(--status-warning-fg)]"
                                : "text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
                            }`}
                          >
                            {acc.pinned ? (
                              <PinOff className="h-3.5 w-3.5" />
                            ) : (
                              <Pin className="h-3.5 w-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleMarkChecked(acc)}
                            title="Đánh dấu đã kiểm tra"
                            aria-label="Đánh dấu đã kiểm tra"
                            className="inline-flex h-6.5 w-6.5 items-center justify-center rounded-[6px] text-[var(--text-tertiary)] hover:bg-[var(--status-success-bg)] hover:text-[var(--status-success-fg)] transition-colors cursor-pointer"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setVersionsAccount(acc)}
                            title="Lịch sử phiên bản"
                            aria-label="Lịch sử phiên bản"
                            className="inline-flex h-6.5 w-6.5 items-center justify-center rounded-[6px] text-[var(--text-tertiary)] hover:bg-[var(--surface-subtle-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                          >
                            <History className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={isLocalMode}
                            onClick={() => !isLocalMode && setShareAccount(acc)}
                            title={
                              isLocalMode
                                ? "Chia sẻ 1 lần chỉ khả dụng ở chế độ Cloud Worker"
                                : "Chia sẻ 1 lần"
                            }
                            aria-label="Chia sẻ 1 lần"
                            className={`inline-flex h-6.5 w-6.5 items-center justify-center rounded-[6px] transition-colors ${
                              isLocalMode
                                ? "text-[var(--text-tertiary)] opacity-40 cursor-not-allowed"
                                : "text-[var(--text-tertiary)] hover:bg-[var(--surface-subtle-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                            }`}
                          >
                            <Share2 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleSoftDelete(acc)}
                            title="Chuyển vào thùng rác"
                            aria-label="Chuyển vào thùng rác"
                            className="inline-flex h-6.5 w-6.5 items-center justify-center rounded-[6px] text-[var(--text-tertiary)] hover:bg-[var(--status-error-bg)] hover:text-[var(--status-error-fg)] transition-colors cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ) : null}
                    </div>
                  </motion.div>
                );
              })}
            </div>
          ) : viewMode === "row" ? (
            <div className="flex flex-col gap-2.5">
              {filteredAccounts.map((acc, idx) => {
                const selected = selectedIds.includes(acc.id);
                const svcMeta = getServiceMeta(acc.serviceType);
                const statusMeta = STATUS_BADGE_UI[acc.status];
                const menuOpen = overflowMenu?.accountId === acc.id;

                return (
                  <motion.div
                    key={acc.id}
                    {...cardMotion(idx)}
                    style={
                      {
                        "--svc-accent": svcMeta.color,
                        "--svc-border": svcMeta.border,
                      } as CSSProperties
                    }
                    className={`vault-row ${acc.pinned ? "vault-card--pinned" : ""} ${
                      selected ? "vault-card--selected" : ""
                    }`}
                  >
                    {/* Left: identity */}
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <input
                        type="checkbox"
                        checked={selected}
                        onChange={() => toggleSelect(acc.id)}
                        className="h-3.5 w-3.5 shrink-0 rounded accent-[var(--accent-bg)] cursor-pointer"
                        aria-label={`Chọn ${acc.email}`}
                      />
                      <VaultServiceBadge service={acc.serviceType} size="md" />
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          {acc.pinned ? (
                            <span className="vault-pin-badge" title="Đã ghim" aria-label="Đã ghim">
                              <Pin className="h-2.5 w-2.5" />
                            </span>
                          ) : null}
                          <button
                            type="button"
                            onClick={() => void copyWithAutoClear(acc.email, "email", false)}
                            title={buildTooltipTitle(acc)}
                            className="font-semibold text-[13.5px] text-[var(--text-primary)] truncate hover:underline text-left"
                          >
                            {acc.email}
                          </button>
                          <span
                            className="h-1.5 w-1.5 rounded-full shrink-0"
                            style={{ backgroundColor: statusMeta.dot }}
                            title={statusMeta.label}
                          />
                        </div>
                        {renderCardFooter(acc)}
                      </div>
                    </div>

                    {/* Middle: password row (omitted cleanly when empty) */}
                    {acc.password ? (
                      <div className="w-full lg:w-[210px] shrink-0">
                        {renderPasswordRow(acc, true)}
                      </div>
                    ) : null}

                    {/* Right: TOTP hero + overflow menu */}
                    <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto justify-between sm:justify-end">
                      <div className="w-[210px] shrink-0">{renderTotpHeroTray(acc, true)}</div>
                      <button
                        type="button"
                        onClick={(e) => openOverflowMenu(e, acc.id)}
                        aria-label={`Mở menu thao tác cho ${acc.email}`}
                        aria-expanded={menuOpen}
                        className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] hover:bg-[var(--surface-subtle-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer ${
                          menuOpen
                            ? "bg-[var(--surface-subtle-hover)] text-[var(--text-primary)]"
                            : "text-[var(--text-tertiary)]"
                        }`}
                      >
                        <MoreHorizontal className="h-4 w-4" />
                      </button>
                    </div>
                  </motion.div>
                );
              })}
            </div>
          ) : (
            /* Sortable Table View */
            <div className="vault-table-wrap">
              <table className="vault-table">
                <thead>
                  <tr>
                    <th className="w-10 !pl-4 !pr-2">
                      <input
                        type="checkbox"
                        checked={allFilteredSelected}
                        onChange={toggleSelectAllFiltered}
                        className="h-3.5 w-3.5 rounded accent-[var(--accent-bg)] cursor-pointer"
                        aria-label="Chọn tất cả"
                      />
                    </th>
                    <th>
                      <button
                        type="button"
                        onClick={() => toggleSort("email")}
                        className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                      >
                        <span>Email</span>
                        {renderSortIcon("email")}
                      </button>
                    </th>
                    <th>
                      <button
                        type="button"
                        onClick={() => toggleSort("service")}
                        className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                      >
                        <span>Dịch vụ</span>
                        {renderSortIcon("service")}
                      </button>
                    </th>
                    <th>Mã 2FA</th>
                    <th>Mật khẩu</th>
                    <th>
                      <button
                        type="button"
                        onClick={() => toggleSort("backup")}
                        className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                      >
                        <span>Dự phòng</span>
                        {renderSortIcon("backup")}
                      </button>
                    </th>
                    <th>
                      <button
                        type="button"
                        onClick={() => toggleSort("status")}
                        className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                      >
                        <span>Trạng thái</span>
                        {renderSortIcon("status")}
                      </button>
                    </th>
                    <th className="text-right !pr-4">Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredAccounts.map((acc) => {
                    const selected = selectedIds.includes(acc.id);
                    const svcMeta = getServiceMeta(acc.serviceType);
                    const statusMeta = STATUS_BADGE_UI[acc.status];
                    const unused = acc.backupCodes.filter((b) => !b.used).length;
                    const total = acc.backupCodes.length;
                    const cookieLive = hasSessionCookie(acc);
                    const revealed = isRevealed(acc.id);
                    const hasSecret = Boolean(acc.cleanSecret || acc.secret);
                    const menuOpen = overflowMenu?.accountId === acc.id;

                    return (
                      <tr
                        key={acc.id}
                        className={selected ? "is-selected" : ""}
                      >
                        <td className="!pl-4 !pr-2">
                          <input
                            type="checkbox"
                            checked={selected}
                            onChange={() => toggleSelect(acc.id)}
                            className="h-3.5 w-3.5 rounded accent-[var(--accent-bg)] cursor-pointer"
                            aria-label={`Chọn ${acc.email}`}
                          />
                        </td>
                        <td>
                          <div className="flex items-center gap-1.5 min-w-0 max-w-[260px]">
                            {acc.pinned ? (
                              <span className="vault-pin-badge" title="Đã ghim" aria-label="Đã ghim">
                                <Pin className="h-2.5 w-2.5" />
                              </span>
                            ) : null}
                            <button
                              type="button"
                              onClick={() => void copyWithAutoClear(acc.email, "email", false)}
                              title={buildTooltipTitle(acc)}
                              className="font-semibold text-[var(--text-primary)] truncate hover:underline text-left"
                            >
                              {acc.email}
                            </button>
                          </div>
                          {acc.tags.length > 0 ? (
                            <div className="text-[11px] text-[var(--text-tertiary)] truncate max-w-[260px] mt-0.5">
                              {acc.tags
                                .slice(0, 3)
                                .map((t) => `#${t}`)
                                .join(" ")}
                              {acc.tags.length > 3 ? ` +${acc.tags.length - 3}` : ""}
                            </div>
                          ) : null}
                        </td>
                        <td>
                          <div className="flex items-center gap-2 whitespace-nowrap">
                            <VaultServiceBadge service={acc.serviceType} size="sm" />
                            <span className="text-[12.5px]">{svcMeta.label}</span>
                            {cookieLive ? (
                              <span
                                className="vault-cookie-pill"
                                title="Session Cookie còn hiệu lực"
                              >
                                <Zap className="h-2.5 w-2.5 fill-current" />
                                <span>Cookie</span>
                              </span>
                            ) : null}
                          </div>
                        </td>
                        <td>{renderInlineTableTotp(acc)}</td>
                        <td>
                          <div className="inline-flex items-center gap-1 max-w-[170px]">
                            {acc.password ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleCopyPassword(acc)}
                                  className={`font-mono text-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] truncate max-w-[115px] text-left ${
                                    privacyBlur && !revealed ? "vault-blur-secret" : ""
                                  }`}
                                  title="Nhấn để chép mật khẩu"
                                >
                                  {revealed ? acc.password : "••••••••"}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => toggleReveal(acc.id)}
                                  className="inline-flex h-6 w-6 items-center justify-center rounded-[6px] text-[var(--text-tertiary)] hover:bg-[var(--surface-subtle-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                                  aria-label={revealed ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                                >
                                  {revealed ? (
                                    <EyeOff className="h-3.5 w-3.5" />
                                  ) : (
                                    <Eye className="h-3.5 w-3.5" />
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleCopyPassword(acc)}
                                  className={`inline-flex h-6 w-6 items-center justify-center rounded-[6px] hover:bg-[var(--surface-subtle-hover)] transition-colors cursor-pointer ${
                                    copiedPassId === acc.id
                                      ? "text-[var(--status-success-fg)]"
                                      : "text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
                                  }`}
                                  aria-label="Chép mật khẩu"
                                >
                                  {copiedPassId === acc.id ? (
                                    <Check className="h-3.5 w-3.5" />
                                  ) : (
                                    <Copy className="h-3.5 w-3.5" />
                                  )}
                                </button>
                              </>
                            ) : (
                              <span className="text-[12px] text-[var(--text-tertiary)]">—</span>
                            )}
                          </div>
                        </td>
                        <td>
                          <button
                            type="button"
                            onClick={() => setBackupAccount(acc)}
                            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium tabular-nums whitespace-nowrap transition-colors cursor-pointer ${
                              total > 0 && unused === 0
                                ? "border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)] hover:brightness-110"
                                : total > 0
                                ? "border-[var(--border-strong)] bg-[var(--surface-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                                : "border-dashed border-[var(--border-subtle)] bg-transparent text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
                            }`}
                            title="Mở quản lý mã dự phòng"
                          >
                            {total > 0 ? `${unused}/${total}` : "Thêm"}
                          </button>
                        </td>
                        <td>
                          <StatusBadge tone={statusMeta.tone} label={statusMeta.label} />
                        </td>
                        <td className="!pr-4">
                          <div className="flex items-center justify-end gap-0.5">
                            {hasSecret ? (
                              <button
                                type="button"
                                onClick={() => setQrAccount(acc)}
                                className="inline-flex h-7 w-7 items-center justify-center rounded-[7px] text-[var(--text-tertiary)] hover:bg-[var(--surface-subtle-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                                title="Xem mã QR 2FA"
                                aria-label="Xem mã QR 2FA"
                              >
                                <QrCode className="h-3.5 w-3.5" />
                              </button>
                            ) : null}
                            {!session.isDecoy ? (
                              <>
                                <button
                                  type="button"
                                  disabled={isLocalMode}
                                  onClick={() => !isLocalMode && setShareAccount(acc)}
                                  className={`inline-flex h-7 w-7 items-center justify-center rounded-[7px] transition-colors ${
                                    isLocalMode
                                      ? "text-[var(--text-tertiary)] opacity-40 cursor-not-allowed"
                                      : "text-[var(--text-tertiary)] hover:bg-[var(--surface-subtle-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                                  }`}
                                  title={
                                    isLocalMode
                                      ? "Chia sẻ 1 lần chỉ khả dụng ở chế độ Cloud Worker"
                                      : "Chia sẻ 1 lần"
                                  }
                                  aria-label="Chia sẻ 1 lần"
                                >
                                  <Share2 className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingAccount(acc);
                                    setAccountModalOpen(true);
                                  }}
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-[7px] text-[var(--text-tertiary)] hover:bg-[var(--surface-subtle-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                                  title="Chỉnh sửa"
                                  aria-label="Chỉnh sửa"
                                >
                                  <Edit3 className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleSoftDelete(acc)}
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-[7px] text-[var(--text-tertiary)] hover:bg-[var(--status-error-bg)] hover:text-[var(--status-error-fg)] transition-colors cursor-pointer"
                                  title="Chuyển vào thùng rác"
                                  aria-label="Chuyển vào thùng rác"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </>
                            ) : null}
                            <button
                              type="button"
                              onClick={(e) => openOverflowMenu(e, acc.id)}
                              className={`inline-flex h-7 w-7 items-center justify-center rounded-[7px] hover:bg-[var(--surface-subtle-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer ${
                                menuOpen
                                  ? "bg-[var(--surface-subtle-hover)] text-[var(--text-primary)]"
                                  : "text-[var(--text-tertiary)]"
                              }`}
                              title="Thêm thao tác"
                              aria-label="Mở menu thao tác"
                            >
                              <MoreHorizontal className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : activeTab === "health" ? (
        <VaultHealthTab
          accounts={accounts}
          isDecoy={session.isDecoy}
          onEditAccount={(acc) => {
            setEditingAccount(acc);
            setAccountModalOpen(true);
          }}
          onMarkChecked={handleMarkChecked}
          onReportChange={setHealthIssueCount}
          onToast={showToast}
        />
      ) : activeTab === "duplicates" ? (
        <VaultDuplicatesTab
          accounts={accounts}
          isDecoy={session.isDecoy}
          onEditAccount={(acc) => {
            setEditingAccount(acc);
            setAccountModalOpen(true);
          }}
          onMarkChecked={handleMarkChecked}
          onSoftDelete={handleSoftDelete}
          onCountChange={setDuplicateGroupCount}
          onToast={showToast}
        />
      ) : activeTab === "trash" ? (
        <VaultTrashTab
          accounts={trashAccounts}
          loading={loadingTrash}
          isDecoy={session.isDecoy}
          onRefresh={refreshTrash}
          onRestore={handleRestoreTrash}
          onHardDelete={handleHardDeleteTrash}
          onBulkRestore={handleBulkRestoreTrash}
          onBulkHardDelete={handleBulkHardDeleteTrash}
          onToast={showToast}
        />
      ) : activeTab === "audit" ? (
        <VaultAuditTab accounts={accounts} isDecoy={session.isDecoy} onToast={showToast} />
      ) : (
        <VaultSettingsTab
          session={session}
          mode={sessionMode}
          spaces={spaces}
          spaceAccountCounts={spaceAccountCounts.map}
          onOpenChangePin={() => setChangePinOpen(true)}
          onOpenArchive={(tab) => {
            setArchiveInitialTab(tab);
            setArchiveOpen(true);
          }}
          onSessionUrlUpdated={(url) =>
            setSession((prev) => (prev ? { ...prev, configuredUrl: url } : prev))
          }
          onPrefsUpdated={(nextPrefs) => {
            setPrefs(nextPrefs);
            setPrivacyBlur(nextPrefs.privacyBlurDefault);
            if (
              nextPrefs.viewMode === "grid" ||
              nextPrefs.viewMode === "row" ||
              nextPrefs.viewMode === "table"
            ) {
              setViewMode(nextPrefs.viewMode);
            }
          }}
          onSpacesChanged={refreshVaultData}
          onToast={showToast}
        />
      )}

      {/* Header Overflow ⋯ Menu via createPortal */}
      {typeof document !== "undefined"
        ? createPortal(
            <AnimatePresence>
              {headerMenu ? (
                <>
                  <div
                    className="fixed inset-0 z-[55]"
                    onClick={() => setHeaderMenu(null)}
                    aria-hidden="true"
                  />
                  <motion.div
                    role="menu"
                    initial={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: -4 }}
                    animate={reduceMotion ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }}
                    exit={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: -4 }}
                    transition={{ duration: 0.13, ease: [0.23, 1, 0.32, 1] }}
                    style={{ top: headerMenu.top, left: headerMenu.left }}
                    className="fixed z-[56] w-[248px] glass-modal p-1.5 flex flex-col gap-0.5 shadow-2xl"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      disabled={loadingData}
                      className="flex items-center gap-2.5 w-full rounded-[8px] px-2.5 py-2 text-left text-[12.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--surface-subtle-hover)] transition-colors cursor-pointer"
                      onClick={() => {
                        setHeaderMenu(null);
                        void refreshVaultData();
                      }}
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 shrink-0 text-[var(--text-tertiary)] ${
                          loadingData ? "animate-spin" : ""
                        }`}
                      />
                      <span>Làm mới dữ liệu</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      disabled={isLocalMode}
                      title={
                        isLocalMode
                          ? "Liên kết chia sẻ 1 lần chỉ khả dụng ở chế độ Cloud Worker"
                          : undefined
                      }
                      className={`flex items-center gap-2.5 w-full rounded-[8px] px-2.5 py-2 text-left text-[12.5px] font-medium transition-colors ${
                        isLocalMode
                          ? "text-[var(--text-tertiary)] opacity-50 cursor-not-allowed"
                          : "text-[var(--text-primary)] hover:bg-[var(--surface-subtle-hover)] cursor-pointer"
                      }`}
                      onClick={() => {
                        if (isLocalMode) return;
                        setHeaderMenu(null);
                        setConsumeShareOpen(true);
                      }}
                    >
                      <ExternalLink className="h-3.5 w-3.5 shrink-0 text-[var(--text-tertiary)]" />
                      <span>Nhận liên kết chia sẻ 1 lần</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      disabled={filteredAccounts.length === 0}
                      className="flex items-center gap-2.5 w-full rounded-[8px] px-2.5 py-2 text-left text-[12.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--surface-subtle-hover)] transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                      onClick={() => {
                        setHeaderMenu(null);
                        toggleSelectAllFiltered();
                      }}
                    >
                      <CheckSquare className="h-3.5 w-3.5 shrink-0 text-[var(--text-tertiary)]" />
                      <span>
                        {allFilteredSelected ? "Bỏ chọn tất cả" : "Chọn tất cả"}
                      </span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      disabled={filteredAccounts.length === 0 && selectedIds.length === 0}
                      className="flex items-center gap-2.5 w-full rounded-[8px] px-2.5 py-2 text-left text-[12.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--surface-subtle-hover)] transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                      onClick={() => {
                        setHeaderMenu(null);
                        startQueueCopy(
                          selectedIds.length > 0
                            ? selectedIds
                            : filteredAccounts.map((a) => a.id)
                        );
                      }}
                    >
                      <Copy className="h-3.5 w-3.5 shrink-0 text-[var(--text-tertiary)]" />
                      <span>
                        Queue Copy{selectedIds.length > 0 ? ` (${selectedIds.length})` : ""}
                      </span>
                    </button>
                    <div className="my-1 h-px bg-[var(--border-subtle)]" />
                    <button
                      type="button"
                      role="menuitem"
                      className="flex items-center gap-2.5 w-full rounded-[8px] px-2.5 py-2 text-left text-[12.5px] font-medium text-[var(--status-error-fg)] hover:bg-[var(--status-error-bg)] transition-colors cursor-pointer"
                      onClick={() => {
                        setHeaderMenu(null);
                        void handleLock(true);
                      }}
                    >
                      <LogOut className="h-3.5 w-3.5 shrink-0" />
                      <span>Đổi chế độ / Đăng xuất</span>
                    </button>
                  </motion.div>
                </>
              ) : null}
            </AnimatePresence>,
            document.body
          )
        : null}

      {/* Overflow ⋯ Context Menu via createPortal */}
      {typeof document !== "undefined"
        ? createPortal(
            <AnimatePresence>
              {overflowMenu && overflowAccount ? (
                <>
                  <div
                    className="fixed inset-0 z-[55]"
                    onClick={() => setOverflowMenu(null)}
                    aria-hidden="true"
                  />
                  <motion.div
                    role="menu"
                    initial={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: -4 }}
                    animate={reduceMotion ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }}
                    exit={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: -4 }}
                    transition={{ duration: 0.13, ease: [0.23, 1, 0.32, 1] }}
                    style={{ top: overflowMenu.top, left: overflowMenu.left }}
                    className="fixed z-[56] w-[228px] glass-modal p-1.5 flex flex-col gap-0.5 shadow-2xl"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      className="flex items-center gap-2.5 w-full rounded-[8px] px-2.5 py-2 text-left text-[12.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--surface-subtle-hover)] transition-colors cursor-pointer"
                      onClick={() => {
                        handleCopyComboString(overflowAccount);
                        setOverflowMenu(null);
                      }}
                    >
                      <Copy className="h-3.5 w-3.5 shrink-0 text-[var(--text-tertiary)]" />
                      <span>Chép chuỗi email|pass|2fa</span>
                    </button>

                    {overflowAccount.cleanSecret || overflowAccount.secret ? (
                      <button
                        type="button"
                        role="menuitem"
                        className="flex items-center gap-2.5 w-full rounded-[8px] px-2.5 py-2 text-left text-[12.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--surface-subtle-hover)] transition-colors cursor-pointer"
                        onClick={() => {
                          setQrAccount(overflowAccount);
                          setOverflowMenu(null);
                        }}
                      >
                        <QrCode className="h-3.5 w-3.5 shrink-0 text-[var(--text-tertiary)]" />
                        <span>Xem mã QR 2FA</span>
                      </button>
                    ) : null}

                    {!session.isDecoy ? (
                      <>
                        <div className="my-1 h-px bg-[var(--border-subtle)]" />
                        <button
                          type="button"
                          role="menuitem"
                          className="flex items-center gap-2.5 w-full rounded-[8px] px-2.5 py-2 text-left text-[12.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--surface-subtle-hover)] transition-colors cursor-pointer"
                          onClick={() => {
                            setVersionsAccount(overflowAccount);
                            setOverflowMenu(null);
                          }}
                        >
                          <History className="h-3.5 w-3.5 shrink-0 text-[var(--text-tertiary)]" />
                          <span>Lịch sử phiên bản</span>
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          className="flex items-center gap-2.5 w-full rounded-[8px] px-2.5 py-2 text-left text-[12.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--surface-subtle-hover)] transition-colors cursor-pointer"
                          onClick={() => {
                            void handleTogglePin(overflowAccount);
                            setOverflowMenu(null);
                          }}
                        >
                          {overflowAccount.pinned ? (
                            <PinOff className="h-3.5 w-3.5 shrink-0 text-[var(--text-tertiary)]" />
                          ) : (
                            <Pin className="h-3.5 w-3.5 shrink-0 text-[var(--text-tertiary)]" />
                          )}
                          <span>{overflowAccount.pinned ? "Bỏ ghim" : "Ghim lên đầu"}</span>
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          className="flex items-center gap-2.5 w-full rounded-[8px] px-2.5 py-2 text-left text-[12.5px] font-medium text-[var(--status-success-fg)] hover:bg-[var(--status-success-bg)] transition-colors cursor-pointer"
                          onClick={() => {
                            void handleMarkChecked(overflowAccount);
                            setOverflowMenu(null);
                          }}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                          <span>Đánh dấu đã kiểm tra</span>
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          disabled={isLocalMode}
                          className={`flex items-center gap-2.5 w-full rounded-[8px] px-2.5 py-2 text-left text-[12.5px] font-medium transition-colors ${
                            isLocalMode
                              ? "text-[var(--text-tertiary)] opacity-50 cursor-not-allowed"
                              : "text-[var(--text-primary)] hover:bg-[var(--surface-subtle-hover)] cursor-pointer"
                          }`}
                          title={
                            isLocalMode
                              ? "Chia sẻ 1 lần chỉ khả dụng ở chế độ Cloud Worker"
                              : "Chia sẻ 1 lần"
                          }
                          onClick={() => {
                            if (isLocalMode) return;
                            setShareAccount(overflowAccount);
                            setOverflowMenu(null);
                          }}
                        >
                          <Share2 className="h-3.5 w-3.5 shrink-0 text-[var(--text-tertiary)]" />
                          <span>Chia sẻ 1 lần{isLocalMode ? " (Cloud)" : ""}</span>
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          className="flex items-center gap-2.5 w-full rounded-[8px] px-2.5 py-2 text-left text-[12.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--surface-subtle-hover)] transition-colors cursor-pointer"
                          onClick={() => {
                            setEditingAccount(overflowAccount);
                            setAccountModalOpen(true);
                            setOverflowMenu(null);
                          }}
                        >
                          <Edit3 className="h-3.5 w-3.5 shrink-0 text-[var(--text-tertiary)]" />
                          <span>Chỉnh sửa</span>
                        </button>
                        <div className="my-1 h-px bg-[var(--border-subtle)]" />
                        <button
                          type="button"
                          role="menuitem"
                          className="flex items-center gap-2.5 w-full rounded-[8px] px-2.5 py-2 text-left text-[12.5px] font-medium text-[var(--status-error-fg)] hover:bg-[var(--status-error-bg)] transition-colors cursor-pointer"
                          onClick={() => {
                            void handleSoftDelete(overflowAccount);
                            setOverflowMenu(null);
                          }}
                        >
                          <Trash2 className="h-3.5 w-3.5 shrink-0" />
                          <span>Chuyển vào thùng rác</span>
                        </button>
                      </>
                    ) : null}
                  </motion.div>
                </>
              ) : null}
            </AnimatePresence>,
            document.body
          )
        : null}

      {/* Floating Bulk Action Bar via createPortal */}
      {typeof document !== "undefined"
        ? createPortal(
            <AnimatePresence>
              {selectedIds.length > 0 && activeTab === "vault" && !activeQueueAccount ? (
                <motion.div
                  initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 18 }}
                  animate={reduceMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
                  exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 14 }}
                  transition={{ duration: 0.18 }}
                  className="fixed bottom-5 left-1/2 -translate-x-1/2 z-40 max-w-[96vw] glass-modal px-3.5 py-2.5 flex flex-wrap items-center gap-1.5 shadow-2xl"
                >
                  <span className="text-[12.5px] font-semibold pr-2 border-r border-[var(--border-subtle)] whitespace-nowrap">
                    Đã chọn {selectedIds.length}
                  </span>

                  <button
                    type="button"
                    onClick={() => startQueueCopy()}
                    disabled={bulkBusy}
                    className="btn-primary !h-7 !px-2.5 text-[12px]"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    <span>Queue Copy</span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      void runBulkAction(
                        { type: "set_status", status: "live" },
                        "Đã đặt Hoạt động"
                      )
                    }
                    disabled={bulkBusy}
                    className="btn-secondary !h-7 !px-2.5 text-[12px] !text-[var(--status-success-fg)]"
                  >
                    Hoạt động
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void runBulkAction(
                        { type: "set_status", status: "check" },
                        "Đã đặt Cần kiểm tra"
                      )
                    }
                    disabled={bulkBusy}
                    className="btn-secondary !h-7 !px-2.5 text-[12px] !text-[var(--status-warning-fg)]"
                  >
                    Cần kiểm tra
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void runBulkAction({ type: "mark_checked" }, "Đã đánh dấu kiểm tra")
                    }
                    disabled={bulkBusy}
                    className="btn-secondary !h-7 !px-2.5 text-[12px]"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>Đã kiểm tra</span>
                  </button>

                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => {
                        setBulkTagOpen((p) => !p);
                        setBulkSpaceOpen(false);
                      }}
                      className="btn-secondary !h-7 !px-2 text-[12px]"
                      title="Thêm/xóa nhãn"
                    >
                      <Tag className="h-3.5 w-3.5" />
                    </button>
                    {bulkTagOpen ? (
                      <div className="absolute bottom-9 left-0 glass-modal p-2.5 flex items-center gap-1.5 min-w-[230px]">
                        <input
                          type="text"
                          value={bulkTagInput}
                          onChange={(e) => setBulkTagInput(e.target.value)}
                          placeholder="Tên nhãn..."
                          className="glass-input !h-7 text-[12px] flex-1"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            bulkTagInput.trim() &&
                            void runBulkAction(
                              { type: "add_tag", tag: bulkTagInput.trim() },
                              `Đã thêm nhãn #${bulkTagInput.trim()}`
                            )
                          }
                          className="btn-primary !h-7 !px-2 text-[11.5px]"
                        >
                          +
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            bulkTagInput.trim() &&
                            void runBulkAction(
                              { type: "remove_tag", tag: bulkTagInput.trim() },
                              `Đã xóa nhãn #${bulkTagInput.trim()}`
                            )
                          }
                          className="btn-secondary !h-7 !px-2 text-[11.5px]"
                        >
                          −
                        </button>
                      </div>
                    ) : null}
                  </div>

                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => {
                        setBulkSpaceOpen((p) => !p);
                        setBulkTagOpen(false);
                      }}
                      className="btn-secondary !h-7 !px-2.5 text-[12px]"
                    >
                      <span>Chuyển Space</span>
                    </button>
                    {bulkSpaceOpen ? (
                      <div className="absolute bottom-9 left-0 glass-modal p-1.5 flex flex-col gap-0.5 min-w-[160px]">
                        <button
                          type="button"
                          onClick={() =>
                            void runBulkAction(
                              { type: "move_space", space_id: null },
                              "Đã bỏ phân nhóm Space"
                            )
                          }
                          className="btn-ghost !justify-start !h-7 text-[12px]"
                        >
                          Không phân nhóm
                        </button>
                        {spaces.map((sp) => (
                          <button
                            key={sp.id}
                            type="button"
                            onClick={() =>
                              void runBulkAction(
                                { type: "move_space", space_id: sp.id },
                                `Đã chuyển sang ${sp.name}`
                              )
                            }
                            className="btn-ghost !justify-start !h-7 text-[12px]"
                          >
                            {sp.name}
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setArchiveInitialTab("export");
                      setArchiveOpen(true);
                    }}
                    className="btn-secondary !h-7 !px-2.5 text-[12px]"
                    title="Xuất các mục đang chọn"
                  >
                    <Archive className="h-3.5 w-3.5" />
                    <span>Xuất mục chọn</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void runBulkAction({ type: "soft_delete" }, "Đã xóa mềm")}
                    disabled={bulkBusy}
                    className="btn-secondary !h-7 !px-2.5 text-[12px] !text-[var(--status-error-fg)]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Xóa mềm</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedIds([])}
                    className="btn-secondary !h-7 !px-2.5 text-[12px]"
                  >
                    <span>Bỏ chọn</span>
                  </button>
                </motion.div>
              ) : null}
            </AnimatePresence>,
            document.body
          )
        : null}

      {/* Floating Queue Copy Bar via createPortal */}
      {typeof document !== "undefined"
        ? createPortal(
            <AnimatePresence>
              {activeQueueAccount ? (
                <motion.div
                  initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 18 }}
                  animate={reduceMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
                  exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 14 }}
                  transition={{ duration: 0.18 }}
                  className="fixed bottom-5 left-1/2 -translate-x-1/2 z-40 max-w-[95vw] glass-modal px-4 py-2.5 flex flex-wrap items-center gap-2.5 shadow-2xl"
                >
                  <div className="pr-2.5 border-r border-[var(--border-subtle)] min-w-0">
                    <div className="text-[11px] text-[var(--text-tertiary)]">
                      Hàng đợi {queueIndex + 1}/{queueIds.length}
                    </div>
                    <div className="text-[12.5px] font-semibold truncate max-w-[200px]">
                      {activeQueueAccount.email}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleQueueCopyStep("email")}
                    className={
                      queueStep === "email"
                        ? "btn-primary !h-7 !px-2.5 text-[12px]"
                        : "btn-secondary !h-7 !px-2.5 text-[12px]"
                    }
                  >
                    1. Email
                  </button>
                  <ChevronRight className="h-3.5 w-3.5 text-[var(--text-tertiary)]" />
                  <button
                    type="button"
                    onClick={() => handleQueueCopyStep("password")}
                    className={
                      queueStep === "password"
                        ? "btn-primary !h-7 !px-2.5 text-[12px]"
                        : "btn-secondary !h-7 !px-2.5 text-[12px]"
                    }
                  >
                    2. Mật khẩu
                  </button>
                  <ChevronRight className="h-3.5 w-3.5 text-[var(--text-tertiary)]" />
                  <button
                    type="button"
                    onClick={() => handleQueueCopyStep("totp")}
                    className={
                      queueStep === "totp"
                        ? "btn-primary !h-7 !px-2.5 text-[12px]"
                        : "btn-secondary !h-7 !px-2.5 text-[12px]"
                    }
                  >
                    3. TOTP ({totps[activeQueueAccount.id]?.formatted ?? "—"})
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (queueIndex + 1 < queueIds.length) {
                        setQueueIndex((i) => i + 1);
                        setQueueStep("email");
                      } else {
                        setQueueIds([]);
                      }
                    }}
                    className="btn-ghost !h-7 !px-2 text-[12px]"
                    title="Tài khoản kế tiếp"
                  >
                    <SkipForward className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setQueueIds([])}
                    className="btn-ghost !h-7 !w-7 !p-0"
                    aria-label="Đóng hàng đợi"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </motion.div>
              ) : null}
            </AnimatePresence>,
            document.body
          )
        : null}

      {/* Floating Toast via createPortal */}
      {typeof document !== "undefined"
        ? createPortal(
            <AnimatePresence>
              {toast ? (
                <motion.div
                  initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 12 }}
                  animate={reduceMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
                  exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 8 }}
                  transition={{ duration: 0.16 }}
                  className="fixed bottom-5 right-5 z-[60] glass-modal px-4 py-2.5 text-[12.5px] font-medium shadow-xl"
                >
                  {toast}
                </motion.div>
              ) : null}
            </AnimatePresence>,
            document.body
          )
        : null}

      {/* Modals */}
      <VaultAccountModal
        open={accountModalOpen}
        editing={editingAccount}
        spaces={spaces}
        defaultSpaceId={
          spaceFilter !== "all" && spaceFilter !== "unassigned" ? spaceFilter : null
        }
        onClose={() => {
          setAccountModalOpen(false);
          setEditingAccount(null);
        }}
        onSave={handleSaveAccount}
      />
      <VaultBackupModal
        account={backupAccount}
        isDecoy={session.isDecoy}
        onClose={() => setBackupAccount(null)}
        onSaved={refreshVaultData}
        onCopy={copyWithAutoClear}
        onToast={showToast}
      />
      <VaultQrModal
        account={qrAccount}
        onClose={() => setQrAccount(null)}
        onCopySecret={(v, l) => void copyWithAutoClear(v, l, true)}
      />
      <VaultArchiveModal
        open={archiveOpen}
        initialTab={archiveInitialTab}
        spaces={spaces}
        selectedIds={selectedIds}
        onClose={() => setArchiveOpen(false)}
        onImported={refreshVaultData}
        onToast={showToast}
      />
      <VaultCommandPalette
        open={commandOpen}
        onClose={() => setCommandOpen(false)}
        accounts={accounts}
        totps={totps}
        privacyBlur={privacyBlur}
        onNavigateTab={setActiveTab}
        onCopySecret={(v, l) => void copyWithAutoClear(v, l, true)}
        onOpenQr={setQrAccount}
        onEditAccount={(acc) => {
          setEditingAccount(acc);
          setAccountModalOpen(true);
        }}
        onAddAccount={() => {
          setEditingAccount(null);
          setAccountModalOpen(true);
        }}
        onTogglePrivacyBlur={() => setPrivacyBlur((prev) => !prev)}
        onOpenArchive={() => {
          setArchiveInitialTab(selectedIds.length > 0 ? "export" : "import");
          setArchiveOpen(true);
        }}
        onOpenConsumeShare={() => setConsumeShareOpen(true)}
        onLockVault={() => void handleLock(false)}
        onCreateSnapshot={handleCreateSnapshot}
      />
      <VaultVersionsModal
        account={versionsAccount}
        onClose={() => setVersionsAccount(null)}
        onRestored={refreshVaultData}
        onToast={showToast}
      />
      <VaultShareModal
        account={shareAccount}
        activeUrl={session.activeUrl || session.configuredUrl || defaultApiUrl}
        onClose={() => setShareAccount(null)}
        onCopyText={(v, l) => void copyWithAutoClear(v, l, false)}
        onToast={showToast}
      />
      <VaultConsumeShareModal
        open={consumeShareOpen}
        onClose={() => setConsumeShareOpen(false)}
        onCopyText={(v, l) => void copyWithAutoClear(v, l, true)}
      />
      <VaultChangePinModal
        open={changePinOpen}
        onClose={() => setChangePinOpen(false)}
        onToast={showToast}
      />
    </div>
  );
}
