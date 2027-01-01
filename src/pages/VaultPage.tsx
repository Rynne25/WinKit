import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  Archive,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  FolderPlus,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  Pencil,
  Pin,
  Plus,
  QrCode,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { vaultClient } from "../services/vaultClient";
import {
  ACCOUNT_STATUS_META,
  SERVICE_TYPE_LABELS,
  type VaultAccount,
  type VaultAccountStatus,
  type VaultAccountUpsert,
  type VaultSessionStatus,
  type VaultSpace,
  type VaultTotpCode,
} from "../types/vault";
import { GlassCard } from "../components/GlassCard";
import { SearchBar } from "../components/SearchBar";
import { StatusBadge } from "../components/StatusBadge";
import { VaultLoginCard } from "../components/vault/VaultLoginCard";
import { VaultAccountModal } from "../components/vault/VaultAccountModal";
import { VaultQrModal } from "../components/vault/VaultQrModal";
import { VaultArchiveModal } from "../components/vault/VaultArchiveModal";

interface VaultPageProps {
  defaultApiUrl: string;
}

const CLIPBOARD_CLEAR_SECONDS = 45;
const SPACE_COLORS = ["#3b82f6", "#10b981", "#f59e0b", "#ef4444", "#8b5cf6", "#64748b"];

function CountdownRing({
  remaining,
  period,
}: {
  remaining: number;
  period: number;
}) {
  const safePeriod = period > 0 ? period : 30;
  const clamped = Math.max(0, Math.min(safePeriod, remaining));
  const r = 13;
  const circ = 2 * Math.PI * r;
  const offset = circ * (1 - clamped / safePeriod);
  const urgent = clamped <= 5;
  const strokeColor = urgent ? "var(--status-error-dot)" : "var(--text-primary)";

  return (
    <div className="relative h-8 w-8 shrink-0 flex items-center justify-center">
      <svg className="h-8 w-8 -rotate-90" viewBox="0 0 32 32" aria-hidden="true">
        <circle
          cx="16"
          cy="16"
          r={r}
          fill="none"
          stroke="var(--border-strong)"
          strokeWidth="2.5"
        />
        <circle
          cx="16"
          cy="16"
          r={r}
          fill="none"
          stroke={strokeColor}
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeDasharray={circ}
          strokeDashoffset={offset}
          style={{ transition: "stroke-dashoffset 0.25s linear, stroke 0.2s ease" }}
        />
      </svg>
      <span
        className="absolute text-[10px] font-semibold tabular-nums"
        style={{ color: urgent ? "var(--status-error-fg)" : "var(--text-secondary)" }}
      >
        {clamped}
      </span>
    </div>
  );
}

export function VaultPage({ defaultApiUrl }: VaultPageProps) {
  const reduceMotion = useReducedMotion();

  const [initializing, setInitializing] = useState(true);
  const [session, setSession] = useState<VaultSessionStatus | null>(null);
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [accounts, setAccounts] = useState<VaultAccount[]>([]);
  const [spaces, setSpaces] = useState<VaultSpace[]>([]);
  const [totps, setTotps] = useState<Record<string, VaultTotpCode>>({});
  const [loadingData, setLoadingData] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);

  // Filters
  const [showTrash, setShowTrash] = useState(false);
  const [selectedSpaceId, setSelectedSpaceId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<"all" | VaultAccountStatus>("all");
  const [tagFilter, setTagFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");

  // UI overlays & transient feedback
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<VaultAccount | null>(null);
  const [qrAccount, setQrAccount] = useState<VaultAccount | null>(null);
  const [archiveModalOpen, setArchiveModalOpen] = useState(false);
  const [revealedPasswords, setRevealedPasswords] = useState<Set<string>>(new Set());
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Space creator popover
  const [addingSpace, setAddingSpace] = useState(false);
  const [newSpaceName, setNewSpaceName] = useState("");
  const [newSpaceColor, setNewSpaceColor] = useState(SPACE_COLORS[0]);
  const [savingSpace, setSavingSpace] = useState(false);

  // Clipboard auto-clear timer
  const [clipCountdown, setClipCountdown] = useState<number>(0);
  const clipSecretRef = useRef<string | null>(null);
  const clipIntervalRef = useRef<number | null>(null);

  // Auto-lock timer
  const lastActivityRef = useRef<number>(Date.now());
  const autoLockSeconds = session?.autoLockSeconds || 300;

  const showToast = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 2600);
    return () => window.clearTimeout(t);
  }, [toast]);

  const stopClipboardTimer = useCallback(() => {
    if (clipIntervalRef.current !== null) {
      window.clearInterval(clipIntervalRef.current);
      clipIntervalRef.current = null;
    }
    clipSecretRef.current = null;
    setClipCountdown(0);
  }, []);

  const clearClipboardIfMatch = useCallback(async () => {
    const expected = clipSecretRef.current;
    stopClipboardTimer();
    if (!expected) return;
    try {
      const current = await navigator.clipboard.readText();
      if (current === expected) {
        await navigator.clipboard.writeText("");
      }
    } catch {
      try {
        await navigator.clipboard.writeText("");
      } catch {
        // WebView denied clipboard write; ignore silently.
      }
    }
  }, [stopClipboardTimer]);

  const copyToClipboard = useCallback(
    async (value: string, label: string, sensitive = false, feedbackKey?: string) => {
      if (!value) {
        showToast(`Chưa có dữ liệu ${label}.`);
        return;
      }
      try {
        await navigator.clipboard.writeText(value);
      } catch {
        showToast(`Không thể sao chép ${label}.`);
        return;
      }
      if (feedbackKey) {
        setCopiedId(feedbackKey);
        window.setTimeout(() => setCopiedId((prev) => (prev === feedbackKey ? null : prev)), 1500);
      }
      if (sensitive) {
        stopClipboardTimer();
        clipSecretRef.current = value;
        setClipCountdown(CLIPBOARD_CLEAR_SECONDS);
        clipIntervalRef.current = window.setInterval(() => {
          setClipCountdown((prev) => {
            if (prev <= 1) {
              void clearClipboardIfMatch();
              return 0;
            }
            return prev - 1;
          });
        }, 1000);
        showToast(`Đã sao chép ${label} (tự xóa sau ${CLIPBOARD_CLEAR_SECONDS}s).`);
      } else {
        showToast(`Đã sao chép ${label}.`);
      }
    },
    [clearClipboardIfMatch, showToast, stopClipboardTimer]
  );

  useEffect(() => {
    return () => {
      if (clipIntervalRef.current !== null) {
        window.clearInterval(clipIntervalRef.current);
      }
    };
  }, []);

  // Load session on mount
  useEffect(() => {
    let cancelled = false;
    setInitializing(true);
    void vaultClient
      .tryRestoreSession()
      .then((res) => {
        if (!cancelled) {
          setSession(res);
          lastActivityRef.current = Date.now();
        }
      })
      .catch(() => {
        if (!cancelled) {
          void vaultClient
            .getStatus()
            .then((s) => {
              if (!cancelled) setSession(s);
            })
            .catch(() => {});
        }
      })
      .finally(() => {
        if (!cancelled) setInitializing(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const loadData = useCallback(async (trashMode: boolean) => {
    setLoadingData(true);
    setDataError(null);
    try {
      const [listRes, spaceList] = await Promise.all([
        vaultClient.listAccounts(trashMode),
        vaultClient.listSpaces(),
      ]);
      setAccounts(listRes.accounts);
      setSpaces(spaceList);
    } catch (err) {
      setDataError(err instanceof Error ? err.message : "Không thể tải dữ liệu 2FA Vault.");
    } finally {
      setLoadingData(false);
    }
  }, []);

  useEffect(() => {
    if (session?.authenticated) {
      void loadData(showTrash);
    } else {
      setAccounts([]);
      setTotps({});
    }
  }, [session?.authenticated, showTrash, loadData]);

  // Real-time 1-second TOTP refresh loop
  useEffect(() => {
    if (!session?.authenticated || showTrash) return;
    const withSecret = accounts
      .filter((a) => a.secret.trim().length > 0)
      .map((a) => ({ id: a.id, secret: a.secret, otp: a.otp }));
    if (withSecret.length === 0) {
      setTotps({});
      return;
    }

    let cancelled = false;
    const tick = () => {
      void vaultClient
        .refreshTotps(withSecret)
        .then((res) => {
          if (!cancelled) setTotps(res);
        })
        .catch(() => {});
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [session?.authenticated, showTrash, accounts]);

  const handleLock = useCallback(
    async (forgetRemembered: boolean, reason?: string) => {
      stopClipboardTimer();
      setRevealedPasswords(new Set());
      setAccountModalOpen(false);
      setQrAccount(null);
      setArchiveModalOpen(false);
      try {
        const next = await vaultClient.logout(forgetRemembered);
        setSession(next);
      } catch {
        setSession((prev) =>
          prev
            ? { ...prev, authenticated: false, remembered: forgetRemembered ? false : prev.remembered }
            : null
        );
      }
      if (reason) {
        setAuthError(reason);
      }
    },
    [stopClipboardTimer]
  );

  // Auto-lock inactivity monitor
  useEffect(() => {
    if (!session?.authenticated) return;
    lastActivityRef.current = Date.now();
    const check = window.setInterval(() => {
      const idleMs = Date.now() - lastActivityRef.current;
      if (idleMs >= autoLockSeconds * 1000) {
        void handleLock(true, `Vault đã tự động khóa sau ${Math.round(autoLockSeconds / 60)} phút không hoạt động.`);
      }
    }, 5000);
    return () => window.clearInterval(check);
  }, [session?.authenticated, autoLockSeconds, handleLock]);

  const bumpActivity = useCallback(() => {
    lastActivityRef.current = Date.now();
  }, []);

  const handleLogin = async (apiUrl: string, pin: string, remember: boolean) => {
    setAuthSubmitting(true);
    setAuthError(null);
    try {
      const res = await vaultClient.login(apiUrl, pin, remember);
      setSession(res);
      lastActivityRef.current = Date.now();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Đăng nhập thất bại. Vui lòng kiểm tra URL và mã PIN.");
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleSaveAccount = async (id: string | null, payload: VaultAccountUpsert) => {
    if (id) {
      await vaultClient.updateAccount(id, payload);
      showToast("Đã cập nhật tài khoản.");
    } else {
      await vaultClient.createAccount(payload);
      showToast("Đã thêm tài khoản mới.");
    }
    await loadData(showTrash);
  };

  const handleTogglePin = async (acc: VaultAccount) => {
    try {
      await vaultClient.updateAccount(acc.id, {
        email: acc.email,
        password: acc.password,
        secret: acc.secret,
        note: acc.note,
        backupCodes: acc.backupCodes,
        recoveryEmail: acc.recoveryEmail,
        recoveryPhone: acc.recoveryPhone,
        birthDate: acc.birthDate,
        createdHint: acc.createdHint,
        source: acc.source,
        proxyHint: acc.proxyHint,
        appPasswords: acc.appPasswords,
        customFields: acc.customFields,
        otp: acc.otp,
        pinned: !acc.pinned,
        status: acc.status,
        tags: acc.tags,
        spaceId: acc.spaceId ?? null,
        serviceType: acc.serviceType,
      });
      await loadData(showTrash);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Không thể cập nhật trạng thái ghim.");
    }
  };

  const handleMarkChecked = async (acc: VaultAccount) => {
    try {
      await vaultClient.markChecked(acc.id);
      showToast(`Đã đánh dấu kiểm tra: ${acc.email}`);
      await loadData(showTrash);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Không thể đánh dấu kiểm tra.");
    }
  };

  const handleDelete = async (acc: VaultAccount, hard: boolean) => {
    try {
      await vaultClient.deleteAccount(acc.id, hard);
      showToast(hard ? "Đã xóa vĩnh viễn tài khoản." : "Đã chuyển tài khoản vào Thùng rác.");
      await loadData(showTrash);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Không thể xóa tài khoản.");
    }
  };

  const handleRestore = async (acc: VaultAccount) => {
    try {
      await vaultClient.restoreAccount(acc.id);
      showToast("Đã khôi phục tài khoản.");
      await loadData(showTrash);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Không thể khôi phục tài khoản.");
    }
  };

  const handleCreateSpace = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newSpaceName.trim();
    if (!name) return;
    setSavingSpace(true);
    try {
      await vaultClient.createSpace({
        name,
        icon: "folder",
        color: newSpaceColor,
        sortOrder: spaces.length,
      });
      setNewSpaceName("");
      setAddingSpace(false);
      await loadData(showTrash);
      showToast(`Đã tạo không gian "${name}".`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Không thể tạo không gian mới.");
    } finally {
      setSavingSpace(false);
    }
  };

  const handleDeleteSpace = async (space: VaultSpace) => {
    try {
      await vaultClient.deleteSpace(space.id);
      if (selectedSpaceId === space.id) setSelectedSpaceId(null);
      await loadData(showTrash);
      showToast(`Đã xóa không gian "${space.name}".`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Không thể xóa không gian.");
    }
  };

  const togglePasswordVisible = (id: string) => {
    setRevealedPasswords((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const allTags = useMemo(() => {
    const set = new Set<string>();
    for (const acc of accounts) {
      for (const tag of acc.tags) {
        if (tag.trim()) set.add(tag.trim());
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [accounts]);

  const spaceAccountCounts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const acc of accounts) {
      if (acc.spaceId) {
        map[acc.spaceId] = (map[acc.spaceId] ?? 0) + 1;
      }
    }
    return map;
  }, [accounts]);

  const filteredAccounts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return accounts
      .filter((acc) => {
        if (!showTrash && selectedSpaceId && acc.spaceId !== selectedSpaceId) return false;
        if (statusFilter !== "all" && acc.status !== statusFilter) return false;
        if (tagFilter !== "all" && !acc.tags.includes(tagFilter)) return false;
        if (!q) return true;
        return (
          acc.email.toLowerCase().includes(q) ||
          acc.note.toLowerCase().includes(q) ||
          acc.tags.some((t) => t.toLowerCase().includes(q)) ||
          SERVICE_TYPE_LABELS[acc.serviceType].toLowerCase().includes(q)
        );
      })
      .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt);
  }, [accounts, showTrash, selectedSpaceId, statusFilter, tagFilter, searchQuery]);

  if (initializing) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-3 text-[var(--text-secondary)]">
        <Loader2 className="h-6 w-6 animate-spin" strokeWidth={1.75} />
        <span className="text-[13.5px]">Đang kiểm tra phiên 2FA Vault...</span>
      </div>
    );
  }

  if (!session?.authenticated) {
    return (
      <VaultLoginCard
        defaultApiUrl={session?.configuredUrl || defaultApiUrl || ""}
        submitting={authSubmitting}
        error={authError}
        onSubmit={handleLogin}
      />
    );
  }

  return (
    <div
      className="space-y-5 pb-12"
      onMouseMove={bumpActivity}
      onKeyDown={bumpActivity}
      onClick={bumpActivity}
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <h1
              className="font-semibold tracking-tight"
              style={{ fontSize: "var(--text-page-title)" }}
            >
              2FA Vault
            </h1>
            {session.isDecoy ? (
              <StatusBadge tone="warning" label="Phiên phụ" />
            ) : (
              <StatusBadge tone="success" label="Đã mở khóa" />
            )}
            {clipCountdown > 0 ? (
              <span
                className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11.5px] font-medium tabular-nums"
                style={{
                  color: "var(--status-warning-fg)",
                  backgroundColor: "var(--status-warning-bg)",
                  border: "1px solid var(--status-warning-border)",
                }}
              >
                <KeyRound className="h-3 w-3" />
                Xóa clipboard: {clipCountdown}s
              </span>
            ) : null}
          </div>
          <p className="text-[13.5px] text-[var(--text-secondary)]">
            {accounts.length} tài khoản {showTrash ? "trong thùng rác" : "đang hoạt động"} · Tự động khóa sau {Math.round(autoLockSeconds / 60)} phút không hoạt động
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="btn-secondary"
            onClick={() => void loadData(showTrash)}
            disabled={loadingData}
            title="Làm mới dữ liệu"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingData ? "animate-spin" : ""}`} />
            <span>Làm mới</span>
          </button>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => setArchiveModalOpen(true)}
          >
            <Archive className="h-3.5 w-3.5" />
            <span>Sao lưu / Nhập</span>
          </button>
          <button
            type="button"
            className="btn-primary"
            onClick={() => {
              setEditingAccount(null);
              setAccountModalOpen(true);
            }}
          >
            <Plus className="h-4 w-4" strokeWidth={2} />
            <span>Thêm tài khoản</span>
          </button>
          <button
            type="button"
            className="btn-ghost"
            onClick={() => void handleLock(true)}
            title="Khóa vault và yêu cầu nhập lại PIN"
          >
            <Lock className="h-3.5 w-3.5" />
            <span>Khóa vault</span>
          </button>
          <button
            type="button"
            className="btn-ghost"
            onClick={() => void handleLock(true)}
            title="Đăng xuất và quên phiên đã ghi nhớ"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Đăng xuất</span>
          </button>
        </div>
      </div>

      {/* Spaces & Trash Filter Row */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => {
            setShowTrash(false);
            setSelectedSpaceId(null);
          }}
          className={`filter-pill ${!showTrash && selectedSpaceId === null ? "filter-pill--active" : ""}`}
        >
          <span>Tất cả</span>
        </button>

        {spaces.map((sp) => {
          const isEmpty = (spaceAccountCounts[sp.id] ?? 0) === 0;
          const active = !showTrash && selectedSpaceId === sp.id;
          return (
            <span key={sp.id} className="inline-flex items-center">
              <button
                type="button"
                onClick={() => {
                  setShowTrash(false);
                  setSelectedSpaceId(sp.id);
                }}
                className={`filter-pill ${active ? "filter-pill--active" : ""}`}
              >
                <span
                  aria-hidden="true"
                  className="h-2 w-2 rounded-full shrink-0"
                  style={{ backgroundColor: sp.color || "#6366f1" }}
                />
                <span>{sp.name}</span>
                {isEmpty && !active ? (
                  <span
                    role="button"
                    tabIndex={0}
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleDeleteSpace(sp);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.stopPropagation();
                        void handleDeleteSpace(sp);
                      }
                    }}
                    className="ml-0.5 p-0.5 rounded-full hover:bg-[var(--surface-subtle-hover)] text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
                    title="Xóa không gian trống"
                    aria-label={`Xóa không gian ${sp.name}`}
                  >
                    <X className="h-3 w-3" />
                  </span>
                ) : null}
              </button>
            </span>
          );
        })}

        <button
          type="button"
          onClick={() => {
            setShowTrash(true);
            setSelectedSpaceId(null);
          }}
          className={`filter-pill ${showTrash ? "filter-pill--active" : ""}`}
        >
          <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
          <span>Thùng rác</span>
        </button>

        {addingSpace ? (
          <form onSubmit={(e) => void handleCreateSpace(e)} className="inline-flex items-center gap-1.5">
            <input
              type="text"
              value={newSpaceName}
              onChange={(e) => setNewSpaceName(e.target.value)}
              placeholder="Tên không gian..."
              className="glass-input !h-8 !w-36 !text-[12.5px]"
              autoFocus
            />
            <div className="flex items-center gap-1">
              {SPACE_COLORS.slice(0, 4).map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setNewSpaceColor(c)}
                  className={`h-4 w-4 rounded-full border ${
                    newSpaceColor === c ? "border-[var(--text-primary)] scale-110" : "border-transparent opacity-70"
                  }`}
                  style={{ backgroundColor: c }}
                  aria-label={`Chọn màu ${c}`}
                />
              ))}
            </div>
            <button type="submit" disabled={savingSpace} className="btn-primary !h-8 !px-2.5 !text-[12px]">
              Lưu
            </button>
            <button
              type="button"
              onClick={() => {
                setAddingSpace(false);
                setNewSpaceName("");
              }}
              className="btn-ghost !h-8 !w-8 !p-0"
              aria-label="Hủy tạo không gian"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </form>
        ) : (
          <button
            type="button"
            onClick={() => setAddingSpace(true)}
            className="filter-pill"
            title="Thêm không gian mới"
          >
            <FolderPlus className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span>Thêm Space</span>
          </button>
        )}
      </div>

      {/* Search + Status + Tag Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SearchBar
          value={searchQuery}
          onChange={setSearchQuery}
          placeholder="Tìm email, ghi chú, tag..."
          className="max-w-md"
        />

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1">
            {(["all", "live", "check", "die"] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`filter-pill !h-8 !text-[12.5px] ${
                  statusFilter === st ? "filter-pill--active" : ""
                }`}
              >
                {st === "all" ? "Tất cả trạng thái" : ACCOUNT_STATUS_META[st].label}
              </button>
            ))}
          </div>

          {allTags.length > 0 ? (
            <select
              value={tagFilter}
              onChange={(e) => setTagFilter(e.target.value)}
              className="glass-input !h-8 !w-auto min-w-[130px] !text-[12.5px]"
              aria-label="Lọc theo nhãn"
            >
              <option value="all" className="bg-[var(--surface-sheet)] text-[var(--text-primary)]">
                Mọi nhãn
              </option>
              {allTags.map((tag) => (
                <option key={tag} value={tag} className="bg-[var(--surface-sheet)] text-[var(--text-primary)]">
                  #{tag}
                </option>
              ))}
            </select>
          ) : null}
        </div>
      </div>

      {dataError ? (
        <div
          role="alert"
          className="rounded-[var(--radius-md)] p-3.5 text-[13px] flex items-center gap-2.5"
          style={{
            backgroundColor: "var(--status-error-bg)",
            border: "1px solid var(--status-error-border)",
            color: "var(--status-error-fg)",
          }}
        >
          <ShieldAlert className="h-4 w-4 shrink-0" />
          <span>{dataError}</span>
        </div>
      ) : null}

      {/* Account Grid */}
      {loadingData && accounts.length === 0 ? (
        <div className="flex items-center justify-center py-16 text-[var(--text-secondary)] gap-2.5">
          <Loader2 className="h-5 w-5 animate-spin" />
          <span className="text-[13.5px]">Đang tải danh sách tài khoản...</span>
        </div>
      ) : filteredAccounts.length === 0 ? (
        <GlassCard className="py-14 px-6 flex flex-col items-center justify-center text-center space-y-3">
          <div className="h-11 w-11 rounded-[var(--radius-md)] flex items-center justify-center bg-[var(--surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-tertiary)]">
            <ShieldCheck className="h-5 w-5" strokeWidth={1.75} />
          </div>
          <div className="space-y-1">
            <div className="text-[15px] font-semibold">
              {showTrash ? "Thùng rác trống" : "Chưa có tài khoản nào khớp bộ lọc"}
            </div>
            <p className="text-[13px] text-[var(--text-secondary)]">
              {showTrash
                ? "Các tài khoản đã xóa tạm thời sẽ hiển thị tại đây."
                : "Thử xóa từ khóa tìm kiếm hoặc nhấn Thêm tài khoản để bắt đầu."}
            </p>
          </div>
        </GlassCard>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
          {filteredAccounts.map((acc) => {
            const totp = totps[acc.id];
            const statusMeta = ACCOUNT_STATUS_META[acc.status];
            const isPwRevealed = revealedPasswords.has(acc.id);
            const spaceObj = spaces.find((s) => s.id === acc.spaceId);

            return (
              <GlassCard
                key={acc.id}
                className="p-4 flex flex-col gap-3.5"
                interactive
                spotlight
              >
                {/* Top row: service + status + pin */}
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[11.5px] font-semibold uppercase tracking-wide text-[var(--text-tertiary)]">
                        {SERVICE_TYPE_LABELS[acc.serviceType]}
                      </span>
                      <StatusBadge tone={statusMeta.tone} label={statusMeta.label} />
                      {spaceObj ? (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10.5px] bg-[var(--surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">
                          <span
                            className="h-1.5 w-1.5 rounded-full"
                            style={{ backgroundColor: spaceObj.color }}
                          />
                          {spaceObj.name}
                        </span>
                      ) : null}
                    </div>
                    <div className="flex items-center gap-1.5 min-w-0">
                      <button
                        type="button"
                        onClick={() => void copyToClipboard(acc.email, "email", false, `email-${acc.id}`)}
                        className="text-[14.5px] font-semibold text-[var(--text-primary)] truncate hover:underline text-left"
                        title="Nhấn để sao chép email"
                      >
                        {acc.email}
                      </button>
                      {copiedId === `email-${acc.id}` ? (
                        <Check className="h-3.5 w-3.5 shrink-0" style={{ color: "var(--status-success-dot)" }} />
                      ) : null}
                    </div>
                  </div>

                  {!showTrash ? (
                    <button
                      type="button"
                      onClick={() => void handleTogglePin(acc)}
                      className={`btn-ghost !h-7 !w-7 !p-0 shrink-0 ${
                        acc.pinned ? "!text-[var(--text-primary)]" : "!text-[var(--text-tertiary)]"
                      }`}
                      title={acc.pinned ? "Bỏ ghim" : "Ghim lên đầu"}
                      aria-label={acc.pinned ? "Bỏ ghim" : "Ghim lên đầu"}
                    >
                      <Pin className="h-3.5 w-3.5" fill={acc.pinned ? "currentColor" : "none"} />
                    </button>
                  ) : null}
                </div>

                {/* Live TOTP block */}
                {!showTrash && acc.secret.trim() ? (
                  <button
                    type="button"
                    onClick={() =>
                      totp
                        ? void copyToClipboard(totp.code, "mã 2FA", true, `totp-${acc.id}`)
                        : undefined
                    }
                    className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] hover:bg-[var(--surface-subtle-hover)] hover:border-[var(--border-strong)] transition-colors text-left"
                    title="Nhấn để sao chép mã 2FA"
                  >
                    <div className="space-y-0.5">
                      <div className="text-[11px] text-[var(--text-tertiary)] flex items-center gap-1">
                        <span>Mã TOTP</span>
                        {copiedId === `totp-${acc.id}` ? (
                          <span style={{ color: "var(--status-success-fg)" }}>· Đã chép</span>
                        ) : null}
                      </div>
                      <div className="font-mono text-[22px] font-semibold tracking-[0.12em] leading-none tabular-nums text-[var(--text-primary)]">
                        {totp ? totp.formatted : "--- ---"}
                      </div>
                    </div>
                    {totp ? (
                      <CountdownRing remaining={totp.remainingSeconds} period={totp.period} />
                    ) : null}
                  </button>
                ) : null}

                {/* Password row */}
                {acc.password ? (
                  <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-card)]">
                    <span className="font-mono text-[12.5px] truncate text-[var(--text-secondary)]">
                      {isPwRevealed ? acc.password : "••••••••••••"}
                    </span>
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => togglePasswordVisible(acc.id)}
                        className="btn-ghost !h-6 !w-6 !p-0"
                        title={isPwRevealed ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                        aria-label={isPwRevealed ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                      >
                        {isPwRevealed ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => void copyToClipboard(acc.password, "mật khẩu", true, `pw-${acc.id}`)}
                        className="btn-ghost !h-6 !w-6 !p-0"
                        title="Sao chép mật khẩu"
                        aria-label="Sao chép mật khẩu"
                      >
                        {copiedId === `pw-${acc.id}` ? (
                          <Check className="h-3.5 w-3.5" style={{ color: "var(--status-success-dot)" }} />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>
                  </div>
                ) : null}

                {/* Note & tags */}
                {acc.note ? (
                  <p className="text-[12.5px] text-[var(--text-secondary)] line-clamp-2">
                    {acc.note}
                  </p>
                ) : null}

                {acc.tags.length > 0 ? (
                  <div className="flex flex-wrap gap-1">
                    {acc.tags.map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setTagFilter(t)}
                        className="px-2 py-0.5 rounded-full text-[11px] bg-[var(--surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
                      >
                        #{t}
                      </button>
                    ))}
                  </div>
                ) : null}

                {/* Action Footer */}
                <div className="flex items-center justify-between gap-1 pt-2 mt-auto border-t border-[var(--border-subtle)]">
                  {showTrash ? (
                    <>
                      <button
                        type="button"
                        className="btn-ghost !h-7 !text-[12px]"
                        onClick={() => void handleRestore(acc)}
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>Khôi phục</span>
                      </button>
                      <button
                        type="button"
                        className="btn-ghost !h-7 !text-[12px]"
                        style={{ color: "var(--status-error-fg)" }}
                        onClick={() => void handleDelete(acc, true)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Xóa vĩnh viễn</span>
                      </button>
                    </>
                  ) : (
                    <>
                      <div className="flex items-center gap-0.5">
                        {acc.secret.trim() ? (
                          <button
                            type="button"
                            className="btn-ghost !h-7 !w-7 !p-0"
                            onClick={() => setQrAccount(acc)}
                            title="Xem mã QR 2FA"
                            aria-label="Xem mã QR 2FA"
                          >
                            <QrCode className="h-3.5 w-3.5" />
                          </button>
                        ) : null}
                        {acc.backupCodes.length > 0 ? (
                          <button
                            type="button"
                            className="btn-ghost !h-7 !px-1.5 !text-[11.5px]"
                            onClick={() =>
                              void copyToClipboard(
                                acc.backupCodes.map((b) => b.code).join("\n"),
                                "mã dự phòng",
                                true
                              )
                            }
                            title="Sao chép mã dự phòng"
                          >
                            <Copy className="h-3 w-3" />
                            <span className="tabular-nums">{acc.backupCodes.length}</span>
                          </button>
                        ) : null}
                        <button
                          type="button"
                          className="btn-ghost !h-7 !w-7 !p-0"
                          onClick={() => void handleMarkChecked(acc)}
                          title="Đánh dấu đã kiểm tra"
                          aria-label="Đánh dấu đã kiểm tra"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          className="btn-ghost !h-7 !w-7 !p-0"
                          onClick={() => {
                            setEditingAccount(acc);
                            setAccountModalOpen(true);
                          }}
                          title="Chỉnh sửa"
                          aria-label="Chỉnh sửa"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          className="btn-ghost !h-7 !w-7 !p-0 hover:!text-[var(--status-error-fg)]"
                          onClick={() => void handleDelete(acc, false)}
                          title="Chuyển vào Thùng rác"
                          aria-label="Chuyển vào Thùng rác"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </>
                  )}
                </div>
              </GlassCard>
            );
          })}
        </div>
      )}

      {/* Floating toast */}
      <AnimatePresence>
        {toast ? (
          <motion.div
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 12 }}
            animate={reduceMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 8 }}
            transition={{ duration: 0.18 }}
            className="fixed bottom-5 right-5 z-40 px-3.5 py-2 rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[12.5px] font-medium text-[var(--text-primary)] shadow-[var(--shadow-elevated)]"
            style={{ backdropFilter: "var(--glass-blur-overlay)" }}
          >
            {toast}
          </motion.div>
        ) : null}
      </AnimatePresence>

      <VaultAccountModal
        open={accountModalOpen}
        editing={editingAccount}
        spaces={spaces}
        defaultSpaceId={selectedSpaceId}
        onClose={() => {
          setAccountModalOpen(false);
          setEditingAccount(null);
        }}
        onSave={handleSaveAccount}
      />

      <VaultQrModal
        account={qrAccount}
        onClose={() => setQrAccount(null)}
        onCopySecret={(val, label) => void copyToClipboard(val, label, true)}
      />

      <VaultArchiveModal
        open={archiveModalOpen}
        onClose={() => setArchiveModalOpen(false)}
        onImported={() => loadData(showTrash)}
      />
    </div>
  );
}
