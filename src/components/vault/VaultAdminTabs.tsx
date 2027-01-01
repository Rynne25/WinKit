import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Copy,
  Edit3,
  Layers,
  Loader2,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Trash2,
} from "lucide-react";
import { GlassCard } from "../GlassCard";
import { SearchBar } from "../SearchBar";
import { StatusBadge, type BadgeTone } from "../StatusBadge";
import { EmptyState } from "../EmptyState";
import { vaultClient } from "../../services/vaultClient";
import type {
  VaultAccount,
  VaultAuditLog,
  VaultDuplicateGroup,
  VaultHealthIssue,
  VaultHealthReport,
} from "../../types/vault";
import { ACCOUNT_STATUS_META, SERVICE_TYPE_LABELS } from "../../types/vault";

/* -------------------------------------------------------------------------- */
/* Helpers                                                                    */
/* -------------------------------------------------------------------------- */

function formatViTime(ts?: number | null): string {
  if (!ts) return "Chưa rõ";
  const ms = ts > 1_000_000_000_000 ? ts : ts * 1000;
  return new Date(ms).toLocaleString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function daysRemainingInTrash(deletedAt?: number | null): number {
  if (!deletedAt) return 30;
  const ms = deletedAt > 1_000_000_000_000 ? deletedAt : deletedAt * 1000;
  const elapsedDays = (Date.now() - ms) / (86400 * 1000);
  return Math.max(0, Math.ceil(30 - elapsedDays));
}

function severityTone(severity: string): BadgeTone {
  if (severity === "high") return "error";
  if (severity === "medium") return "warning";
  return "neutral";
}

function severityLabel(severity: string): string {
  if (severity === "high") return "Cao";
  if (severity === "medium") return "Trung bình";
  return "Thấp";
}

const ISSUE_CODE_LABELS: Record<string, string> = {
  missing_2fa: "Thiếu 2FA",
  missing_password: "Thiếu mật khẩu",
  weak_password: "Mật khẩu yếu",
  reused_password: "Dùng lại mật khẩu",
  missing_backup: "Thiếu mã dự phòng",
  low_backup: "Ít mã dự phòng",
  stale_check: "Lâu chưa kiểm tra",
  missing_recovery: "Thiếu email/SĐT khôi phục",
  duplicate: "Trùng lặp",
};

function issueCodeLabel(code: string): string {
  return ISSUE_CODE_LABELS[code] || code.replace(/_/g, " ");
}

type AuditCategory = "all" | "auth" | "account" | "backup" | "security";

function auditCategory(eventType: string): Exclude<AuditCategory, "all"> {
  const ev = eventType.toLowerCase();
  if (
    ev === "login_ok" ||
    ev === "login_fail" ||
    ev === "login_decoy" ||
    ev === "logout" ||
    ev === "pin_changed" ||
    ev === "pin_change_fail" ||
    ev === "duress_pin_updated"
  ) {
    return "auth";
  }
  if (ev.startsWith("account_") || ev.startsWith("bulk_")) {
    return "account";
  }
  if (ev === "bulk_import" || ev === "export" || ev.includes("snapshot")) {
    return "backup";
  }
  return "security";
}

function auditEventMeta(eventType: string): { label: string; tone: BadgeTone } {
  const ev = eventType.toLowerCase();
  const labels: Record<string, string> = {
    login_ok: "Đăng nhập thành công",
    login_fail: "Sai mã PIN",
    login_decoy: "Đăng nhập PIN giả",
    logout: "Đăng xuất",
    account_create: "Thêm tài khoản",
    account_created: "Thêm tài khoản",
    account_update: "Cập nhật tài khoản",
    account_updated: "Cập nhật tài khoản",
    account_trash: "Chuyển thùng rác",
    account_deleted: "Chuyển thùng rác",
    account_restore: "Khôi phục tài khoản",
    account_restored: "Khôi phục tài khoản",
    account_hard_delete: "Xóa vĩnh viễn",
    bulk_action: "Thao tác hàng loạt",
    bulk_import: "Nhập hàng loạt",
    export: "Xuất dữ liệu",
    pin_changed: "Đổi mã PIN",
    pin_change_fail: "Đổi PIN thất bại",
    duress_pin_updated: "Cập nhật PIN giả",
    telegram_config_updated: "Cập nhật Telegram",
    share_created: "Tạo link chia sẻ",
    snapshot_created: "Chụp bản sao lưu",
    prefs_updated: "Lưu tùy chọn bảo mật",
  };
  const label = labels[ev] || eventType;
  if (ev.includes("fail") || ev.includes("delete") || ev.includes("hard") || ev.includes("error")) {
    return { label, tone: "error" };
  }
  if (ev.includes("login_decoy") || ev.includes("trash") || ev.includes("duress")) {
    return { label, tone: "warning" };
  }
  if (ev.includes("login") || ev.includes("create") || ev.includes("restore") || ev.includes("snapshot")) {
    return { label, tone: "success" };
  }
  if (ev.includes("pin") || ev.includes("export") || ev.includes("share") || ev.includes("import")) {
    return { label, tone: "warning" };
  }
  return { label, tone: "neutral" };
}

function formatAuditMeta(metaJson: string): string {
  if (!metaJson || metaJson === "{}") return "—";
  try {
    const parsed = JSON.parse(metaJson) as Record<string, unknown>;
    const entries = Object.entries(parsed);
    if (entries.length === 0) return "—";
    const keyLabels: Record<string, string> = {
      remember: "Ghi nhớ phiên",
      imported: "Đã nhập",
      failed: "Lỗi",
      format: "Định dạng",
      count: "Số lượng",
      enabled: "Trạng thái",
      configured: "Cấu hình",
      status: "Trạng thái",
      email: "Email",
      notifyLoginOk: "Báo ĐN thành công",
      notifyLoginFail: "Báo ĐN sai PIN",
      notifyBackup: "Báo sao lưu",
    };
    return entries
      .map(([k, v]) => {
        const lbl = keyLabels[k] || k;
        const val =
          typeof v === "boolean"
            ? v
              ? "Bật"
              : "Tắt"
            : typeof v === "object"
            ? JSON.stringify(v)
            : String(v);
        return `${lbl}: ${val}`;
      })
      .join(" · ");
  } catch {
    return metaJson;
  }
}

/* -------------------------------------------------------------------------- */
/* 1. VaultHealthTab                                                          */
/* -------------------------------------------------------------------------- */

export interface VaultHealthTabProps {
  accounts: VaultAccount[];
  isDecoy: boolean;
  onEditAccount: (account: VaultAccount) => void;
  onMarkChecked: (account: VaultAccount) => Promise<void>;
  onReportChange?: (issueCount: number) => void;
  onToast: (message: string) => void;
}

type HealthFilterKey =
  | "all"
  | "missing_2fa"
  | "weak_password"
  | "reused_password"
  | "stale_check"
  | "backup"
  | "missing_password"
  | "missing_recovery";

type SeverityFilterKey = "all" | "high" | "medium" | "low";

const ISSUE_GROUP_DESCRIPTIONS: Record<string, string> = {
  missing_recovery:
    "Khuyên bổ sung email phụ hoặc số điện thoại khôi phục cho các tài khoản này.",
  missing_backup:
    "Nên tạo bộ mã dự phòng (backup codes) phòng khi mất thiết bị 2FA.",
  low_backup:
    "Các tài khoản này chỉ còn rất ít mã dự phòng chưa dùng, nên tạo mới bổ sung.",
  weak_password:
    "Mật khẩu hiện tại ngắn hoặc đơn giản — nên đổi sang >= 12 ký tự đủ chữ hoa/thường/số/ký tự.",
  reused_password:
    "Dùng chung mật khẩu làm tăng rủi ro dây chuyền — nên tạo mật khẩu riêng từng tài khoản.",
  stale_check:
    "Đã lâu chưa xác minh lại tình trạng đăng nhập; nhấn vào tài khoản để rà soát.",
  missing_2fa:
    "Chưa gắn khóa bí mật TOTP/HOTP cho tài khoản này.",
  missing_password:
    "Chưa lưu mật khẩu đăng nhập trong Vault.",
};

export function VaultHealthTab({
  accounts,
  isDecoy,
  onEditAccount,
  onMarkChecked,
  onReportChange,
  onToast,
}: VaultHealthTabProps) {
  const [report, setReport] = useState<VaultHealthReport | null>(null);
  const [dupCount, setDupCount] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<HealthFilterKey>("all");
  const [severityFilter, setSeverityFilter] = useState<SeverityFilterKey>("all");
  const [groupedView, setGroupedView] = useState<boolean>(true);
  const [search, setSearch] = useState<string>("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const accountMap = useMemo(() => {
    const map = new Map<string, VaultAccount>();
    for (const acc of accounts) map.set(acc.id, acc);
    return map;
  }, [accounts]);

  const loadReport = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [rep, dups] = await Promise.all([
        vaultClient.getHealthReport(),
        vaultClient.getDuplicates().catch(() => ({ groups: [] as VaultDuplicateGroup[] })),
      ]);
      setReport(rep);
      setDupCount(dups.groups.length);
      onReportChange?.(rep.issues.length);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể tải báo cáo sức khỏe vault.");
    } finally {
      setLoading(false);
    }
  }, [onReportChange]);

  useEffect(() => {
    void loadReport();
  }, [loadReport, accounts.length]);

  const staleCount = useMemo(() => {
    const cutoff = Date.now() - 30 * 86400 * 1000;
    return accounts.filter((a) => {
      if (a.deletedAt != null) return false;
      if (!a.lastCheckedAt) return true;
      const ms = a.lastCheckedAt > 1_000_000_000_000 ? a.lastCheckedAt : a.lastCheckedAt * 1000;
      return ms < cutoff;
    }).length;
  }, [accounts]);

  const combinedIssues = useMemo<VaultHealthIssue[]>(() => {
    const base = report?.issues ?? [];
    const seenStale = new Set(base.filter((i) => i.code === "stale_check").map((i) => i.accountId));
    const cutoff = Date.now() - 30 * 86400 * 1000;
    const extras: VaultHealthIssue[] = [];
    for (const acc of accounts) {
      if (acc.deletedAt != null || seenStale.has(acc.id)) continue;
      const lastMs = acc.lastCheckedAt
        ? acc.lastCheckedAt > 1_000_000_000_000
          ? acc.lastCheckedAt
          : acc.lastCheckedAt * 1000
        : 0;
      if (!lastMs || lastMs < cutoff) {
        extras.push({
          accountId: acc.id,
          email: acc.email,
          severity: "low",
          code: "stale_check",
          message: !lastMs
            ? "Chưa từng đánh dấu kiểm tra."
            : "Hơn 30 ngày chưa kiểm tra lại.",
        });
      }
    }
    return [...base, ...extras];
  }, [report, accounts]);

  const severityCounts = useMemo(() => {
    let high = 0;
    let medium = 0;
    let low = 0;
    for (const iss of combinedIssues) {
      if (iss.severity === "high") high += 1;
      else if (iss.severity === "medium") medium += 1;
      else low += 1;
    }
    return { high, medium, low };
  }, [combinedIssues]);

  const missingRecoveryCount = useMemo(
    () => combinedIssues.filter((i) => i.code === "missing_recovery").length,
    [combinedIssues]
  );

  const filteredIssues = useMemo(() => {
    const q = search.trim().toLowerCase();
    return combinedIssues.filter((issue) => {
      if (severityFilter !== "all" && issue.severity !== severityFilter) {
        return false;
      }
      if (filter === "backup") {
        if (issue.code !== "missing_backup" && issue.code !== "low_backup") return false;
      } else if (filter !== "all" && issue.code !== filter) {
        return false;
      }
      if (!q) return true;
      return (
        issue.email.toLowerCase().includes(q) ||
        issue.message.toLowerCase().includes(q) ||
        issueCodeLabel(issue.code).toLowerCase().includes(q)
      );
    });
  }, [combinedIssues, filter, severityFilter, search]);

  const groupedIssues = useMemo(() => {
    const map = new Map<string, { code: string; severity: string; items: VaultHealthIssue[] }>();
    for (const iss of filteredIssues) {
      const existing = map.get(iss.code);
      if (existing) {
        existing.items.push(iss);
      } else {
        map.set(iss.code, { code: iss.code, severity: iss.severity, items: [iss] });
      }
    }
    return Array.from(map.values());
  }, [filteredIssues]);

  const score = report?.score ?? 100;
  const scoreTone: BadgeTone = score >= 80 ? "success" : score >= 50 ? "warning" : "error";
  const ringRadius = 38;
  const ringCirc = 2 * Math.PI * ringRadius;
  const ringOffset = ringCirc * (1 - Math.max(0, Math.min(100, score)) / 100);
  const ringColor =
    score >= 80
      ? "var(--status-success-dot)"
      : score >= 50
        ? "var(--status-warning-dot)"
        : "var(--status-error-dot)";

  const handleMark = async (issue: VaultHealthIssue) => {
    const acc = accountMap.get(issue.accountId);
    if (!acc) return;
    setBusyId(acc.id);
    try {
      await onMarkChecked(acc);
      await loadReport();
      onToast(`Đã đánh dấu kiểm tra ${acc.email}.`);
    } finally {
      setBusyId(null);
    }
  };

  if (isDecoy) {
    return (
      <EmptyState
        icon={ShieldAlert}
        title="Báo cáo sức khỏe tạm ẩn"
        description="Vault đang mở ở chế độ giả (Decoy). Không có dữ liệu bảo mật nào để phân tích."
      />
    );
  }

  const breakdownItems: Array<{
    key: HealthFilterKey | "duplicates";
    label: string;
    count: number;
    tone: BadgeTone;
    clickable: boolean;
  }> = [
    {
      key: "missing_2fa",
      label: "Thiếu 2FA",
      count: report?.missing2fa ?? 0,
      tone: (report?.missing2fa ?? 0) > 0 ? "error" : "success",
      clickable: true,
    },
    {
      key: "weak_password",
      label: "Mật khẩu yếu / ngắn",
      count: report?.weakPassword ?? 0,
      tone: (report?.weakPassword ?? 0) > 0 ? "warning" : "success",
      clickable: true,
    },
    {
      key: "reused_password",
      label: "Dùng lại mật khẩu",
      count: report?.reusedPassword ?? 0,
      tone: (report?.reusedPassword ?? 0) > 0 ? "error" : "success",
      clickable: true,
    },
    {
      key: "missing_password",
      label: "Thiếu mật khẩu",
      count: report?.missingPassword ?? 0,
      tone: (report?.missingPassword ?? 0) > 0 ? "warning" : "success",
      clickable: true,
    },
    {
      key: "backup",
      label: "Ít mã dự phòng",
      count: (report?.missingBackup ?? 0) + (report?.lowBackup ?? 0),
      tone: (report?.missingBackup ?? 0) + (report?.lowBackup ?? 0) > 0 ? "warning" : "success",
      clickable: true,
    },
    {
      key: "stale_check",
      label: "Lâu chưa kiểm tra",
      count: staleCount,
      tone: staleCount > 0 ? "neutral" : "success",
      clickable: true,
    },
    {
      key: "missing_recovery",
      label: "Thiếu khôi phục",
      count: missingRecoveryCount,
      tone: missingRecoveryCount > 0 ? "warning" : "success",
      clickable: true,
    },
    {
      key: "duplicates",
      label: "Nhóm trùng lặp",
      count: dupCount,
      tone: dupCount > 0 ? "warning" : "success",
      clickable: false,
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[17px] font-semibold">Sức khỏe bảo mật Vault</h2>
          <p className="text-[12.5px] text-[var(--text-secondary)]">
            Phát hiện tài khoản thiếu 2FA, mật khẩu yếu/trùng, mã dự phòng thấp hoặc lâu chưa rà soát.
          </p>
        </div>
        <button
          type="button"
          className="btn-secondary"
          onClick={() => void loadReport()}
          disabled={loading}
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          <span>Làm mới</span>
        </button>
      </div>

      {error ? (
        <div
          className="rounded-[var(--radius-md)] p-3.5 text-[13px]"
          style={{
            backgroundColor: "var(--status-error-bg)",
            border: "1px solid var(--status-error-border)",
            color: "var(--status-error-fg)",
          }}
        >
          {error}
        </div>
      ) : null}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Score card */}
        <GlassCard className="lg:col-span-4 p-5 flex items-center gap-5">
          <div className="relative h-[96px] w-[96px] shrink-0 flex items-center justify-center">
            <svg viewBox="0 0 96 96" className="h-full w-full -rotate-90">
              <circle
                cx="48"
                cy="48"
                r={ringRadius}
                fill="none"
                stroke="var(--border-subtle)"
                strokeWidth="8"
              />
              <circle
                cx="48"
                cy="48"
                r={ringRadius}
                fill="none"
                stroke={ringColor}
                strokeWidth="8"
                strokeLinecap="round"
                strokeDasharray={ringCirc}
                strokeDashoffset={ringOffset}
                style={{ transition: "stroke-dashoffset 0.45s var(--ease-out)" }}
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-[24px] font-semibold tabular-nums leading-none">
                {loading && !report ? "—" : score}
              </span>
              <span className="text-[11px] text-[var(--text-tertiary)]">/ 100</span>
            </div>
          </div>
          <div className="space-y-1.5 min-w-0">
            <StatusBadge
              tone={scoreTone}
              label={
                score >= 80
                  ? "An toàn tốt"
                  : score >= 50
                    ? "Cần cải thiện"
                    : "Rủi ro cao"
              }
            />
            <div className="text-[13.5px] font-medium">
              {report?.totalAccounts ?? accounts.filter((a) => a.deletedAt == null).length} tài khoản đang hoạt động
            </div>
            <p className="text-[12px] text-[var(--text-secondary)]">
              {combinedIssues.length} cảnh báo cần chú ý trong lần quét mới nhất.
            </p>
          </div>
        </GlassCard>

        {/* Breakdown grid */}
        <GlassCard className="lg:col-span-8 p-4">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
            {breakdownItems.map((item) => {
              const isSelected = item.clickable && filter === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  disabled={!item.clickable}
                  onClick={() => {
                    if (!item.clickable) return;
                    setFilter((prev) => (prev === item.key ? "all" : (item.key as HealthFilterKey)));
                  }}
                  className={`text-left rounded-[var(--radius-sm)] p-3 border transition-colors ${
                    isSelected
                      ? "bg-[var(--surface-card-active)] border-[var(--border-strong)]"
                      : "bg-[var(--surface-subtle)] border-[var(--border-subtle)] hover:bg-[var(--surface-subtle-hover)]"
                  } ${!item.clickable ? "cursor-default opacity-90" : ""}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[20px] font-semibold tabular-nums leading-tight">
                      {item.count}
                    </span>
                    <StatusBadge
                      tone={item.tone}
                      label={item.count === 0 ? "Ổn" : "Cần xem"}
                      withDot={true}
                    />
                  </div>
                  <div className="mt-1.5 text-[12px] text-[var(--text-secondary)] truncate">
                    {item.label}
                  </div>
                </button>
              );
            })}
          </div>
        </GlassCard>
      </div>

      {/* Filter bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              ["all", "Tất cả"],
              ["missing_2fa", "Thiếu 2FA"],
              ["weak_password", "MK yếu"],
              ["reused_password", "MK trùng"],
              ["backup", "Mã dự phòng"],
              ["missing_recovery", "Thiếu khôi phục"],
              ["stale_check", "Chưa kiểm tra"],
            ] as Array<[HealthFilterKey, string]>
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={`filter-pill ${filter === key ? "filter-pill--active" : ""}`}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1">
            {(
              [
                ["all", `Mức độ (${combinedIssues.length})`],
                ...(severityCounts.high > 0
                  ? ([["high", `Cao (${severityCounts.high})`]] as Array<[SeverityFilterKey, string]>)
                  : []),
                ...(severityCounts.medium > 0
                  ? ([["medium", `TB (${severityCounts.medium})`]] as Array<[SeverityFilterKey, string]>)
                  : []),
                ...(severityCounts.low > 0
                  ? ([["low", `Thấp (${severityCounts.low})`]] as Array<[SeverityFilterKey, string]>)
                  : []),
              ] as Array<[SeverityFilterKey, string]>
            ).map(([sevKey, sevLabel]) => (
              <button
                key={sevKey}
                type="button"
                onClick={() => setSeverityFilter(sevKey)}
                className={`filter-pill ${severityFilter === sevKey ? "filter-pill--active" : ""}`}
              >
                {sevLabel}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setGroupedView((g) => !g)}
            className={`btn-secondary !h-8 !px-2.5 text-[12px] ${
              groupedView ? "!border-[var(--border-strong)]" : ""
            }`}
            title="Chuyển giữa chế độ nhóm theo loại cảnh báo và liệt kê từng dòng"
          >
            <Layers className="h-3.5 w-3.5" />
            <span>{groupedView ? "Nhóm theo loại" : "Liệt kê lẻ"}</span>
          </button>
          <SearchBar
            value={search}
            onChange={setSearch}
            placeholder="Lọc theo email hoặc vấn đề..."
            className="max-w-xs"
          />
        </div>
      </div>

      {/* Issue list */}
      {loading && !report ? (
        <GlassCard className="p-8 flex items-center justify-center gap-2 text-[var(--text-secondary)]">
          <Loader2 className="h-4.5 w-4.5 animate-spin" />
          <span className="text-[13px]">Đang phân tích bảo mật vault...</span>
        </GlassCard>
      ) : filteredIssues.length === 0 ? (
        <EmptyState
          icon={ShieldCheck}
          title={
            filter === "all" && severityFilter === "all" && !search
              ? "Vault rất khỏe mạnh!"
              : "Không tìm thấy vấn đề phù hợp"
          }
          description={
            filter === "all" && severityFilter === "all" && !search
              ? "Không phát hiện rủi ro bảo mật nào với các bộ lọc hiện tại."
              : "Thử chuyển bộ lọc về Tất cả hoặc xóa từ khóa tìm kiếm."
          }
        />
      ) : groupedView ? (
        <div className="space-y-3">
          {groupedIssues.map((grp) => (
            <GlassCard key={grp.code} spotlight={false} className="p-4 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2 pb-2.5 border-b border-[var(--border-subtle)]">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[14px] font-semibold">{issueCodeLabel(grp.code)}</span>
                    <StatusBadge
                      tone={severityTone(grp.severity)}
                      label={severityLabel(grp.severity)}
                    />
                    <StatusBadge
                      tone="neutral"
                      label={`${grp.items.length} tài khoản`}
                      withDot={false}
                    />
                  </div>
                  <p className="text-[12px] text-[var(--text-secondary)]">
                    {ISSUE_GROUP_DESCRIPTIONS[grp.code] || grp.items[0]?.message}
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {grp.items.map((issue, idx) => {
                  const acc = accountMap.get(issue.accountId);
                  return (
                    <div
                      key={`${issue.accountId}-${idx}`}
                      className="flex items-center justify-between gap-2 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-3 py-2"
                    >
                      <div className="min-w-0">
                        <div className="text-[13px] font-medium truncate">{issue.email}</div>
                        <div className="text-[11.5px] text-[var(--text-tertiary)] truncate">
                          {issue.message}
                        </div>
                      </div>
                      {acc ? (
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            className="btn-ghost !h-7 !px-2 text-[11.5px]"
                            disabled={busyId === acc.id}
                            onClick={() => void handleMark(issue)}
                            title="Đánh dấu đã kiểm tra"
                          >
                            {busyId === acc.id ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <CheckCircle2 className="h-3 w-3" />
                            )}
                          </button>
                          <button
                            type="button"
                            className="btn-secondary !h-7 !px-2.5 text-[11.5px]"
                            onClick={() => onEditAccount(acc)}
                          >
                            Sửa
                          </button>
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </GlassCard>
          ))}
        </div>
      ) : (
        <div className="space-y-2">
          {filteredIssues.map((issue, idx) => {
            const acc = accountMap.get(issue.accountId);
            return (
              <GlassCard
                key={`${issue.accountId}-${issue.code}-${idx}`}
                spotlight={false}
                className="p-3.5 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="flex items-start gap-3 min-w-0 flex-1">
                  <div className="h-8 w-8 rounded-[var(--radius-sm)] shrink-0 flex items-center justify-center bg-[var(--surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">
                    <AlertTriangle className="h-4 w-4" strokeWidth={1.75} />
                  </div>
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[13.5px] font-medium truncate max-w-[300px]">
                        {issue.email}
                      </span>
                      <StatusBadge
                        tone={severityTone(issue.severity)}
                        label={severityLabel(issue.severity)}
                      />
                      <StatusBadge tone="neutral" label={issueCodeLabel(issue.code)} withDot={false} />
                    </div>
                    <p className="text-[12.5px] text-[var(--text-secondary)]">{issue.message}</p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {acc ? (
                    <>
                      <button
                        type="button"
                        className="btn-ghost !h-8"
                        disabled={busyId === acc.id}
                        onClick={() => void handleMark(issue)}
                        title="Đánh dấu đã kiểm tra"
                      >
                        {busyId === acc.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        )}
                        <span>Đã kiểm tra</span>
                      </button>
                      <button
                        type="button"
                        className="btn-secondary !h-8 !px-3"
                        onClick={() => onEditAccount(acc)}
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        <span>Sửa</span>
                      </button>
                    </>
                  ) : null}
                </div>
              </GlassCard>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 2. VaultDuplicatesTab                                                      */
/* -------------------------------------------------------------------------- */

export interface VaultDuplicatesTabProps {
  accounts: VaultAccount[];
  isDecoy: boolean;
  onEditAccount: (account: VaultAccount) => void;
  onMarkChecked: (account: VaultAccount) => Promise<void>;
  onSoftDelete: (account: VaultAccount) => Promise<void>;
  onCountChange?: (groupCount: number) => void;
  onToast: (message: string) => void;
}

const DUP_KIND_META: Record<string, { label: string; tone: BadgeTone }> = {
  email: { label: "Trùng Email", tone: "warning" },
  secret: { label: "Trùng Secret 2FA", tone: "error" },
  password: { label: "Trùng Mật khẩu", tone: "error" },
};

export function VaultDuplicatesTab({
  accounts,
  isDecoy,
  onEditAccount,
  onMarkChecked,
  onSoftDelete,
  onCountChange,
  onToast,
}: VaultDuplicatesTabProps) {
  const [groups, setGroups] = useState<VaultDuplicateGroup[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const accountMap = useMemo(() => {
    const map = new Map<string, VaultAccount>();
    for (const acc of accounts) map.set(acc.id, acc);
    return map;
  }, [accounts]);

  const loadDuplicates = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await vaultClient.getDuplicates();
      setGroups(res.groups);
      onCountChange?.(res.groups.length);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể quét tài khoản trùng lặp.");
    } finally {
      setLoading(false);
    }
  }, [onCountChange]);

  useEffect(() => {
    void loadDuplicates();
  }, [loadDuplicates, accounts.length]);

  const handleAction = async (
    key: string,
    fn: () => Promise<void>,
    toastMsg: string
  ) => {
    setBusyKey(key);
    try {
      await fn();
      await loadDuplicates();
      onToast(toastMsg);
    } finally {
      setBusyKey(null);
    }
  };

  if (isDecoy) {
    return (
      <EmptyState
        icon={Layers}
        title="Không có nhóm trùng lặp"
        description="Vault đang mở ở chế độ giả (Decoy)."
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[17px] font-semibold">Tài khoản trùng lặp</h2>
          <p className="text-[12.5px] text-[var(--text-secondary)]">
            So sánh cạnh nhau các nhóm trùng email, khóa secret 2FA hoặc mật khẩu để hợp nhất hoặc dọn dẹp.
          </p>
        </div>
        <button
          type="button"
          className="btn-secondary"
          onClick={() => void loadDuplicates()}
          disabled={loading}
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          <span>Làm mới</span>
        </button>
      </div>

      {error ? (
        <div
          className="rounded-[var(--radius-md)] p-3.5 text-[13px]"
          style={{
            backgroundColor: "var(--status-error-bg)",
            border: "1px solid var(--status-error-border)",
            color: "var(--status-error-fg)",
          }}
        >
          {error}
        </div>
      ) : null}

      {loading && groups.length === 0 ? (
        <GlassCard className="p-8 flex items-center justify-center gap-2 text-[var(--text-secondary)]">
          <Loader2 className="h-4.5 w-4.5 animate-spin" />
          <span className="text-[13px]">Đang đối chiếu các bản ghi...</span>
        </GlassCard>
      ) : groups.length === 0 ? (
        <EmptyState
          icon={CheckCircle2}
          title="Không phát hiện bản ghi trùng lặp"
          description="Mọi email, mật khẩu và khóa 2FA hiện tại đều duy nhất trong vault."
        />
      ) : (
        <div className="space-y-4">
          {/* Summary stat tiles (mirroring vault-web DuplicatesPage) */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <GlassCard spotlight={false} className="p-3.5">
              <div className="text-[20px] font-semibold tabular-nums text-[var(--status-warning-fg)]">
                {groups.length}
              </div>
              <div className="text-[12px] text-[var(--text-secondary)]">Tổng nhóm trùng</div>
            </GlassCard>
            <GlassCard spotlight={false} className="p-3.5">
              <div className="text-[20px] font-semibold tabular-nums">
                {groups.filter((g) => g.kind === "email").length}
              </div>
              <div className="text-[12px] text-[var(--text-secondary)]">Trùng Email</div>
            </GlassCard>
            <GlassCard spotlight={false} className="p-3.5">
              <div className="text-[20px] font-semibold tabular-nums">
                {groups.filter((g) => g.kind === "2fa" || g.kind === "secret").length}
              </div>
              <div className="text-[12px] text-[var(--text-secondary)]">Trùng Secret 2FA</div>
            </GlassCard>
            <GlassCard spotlight={false} className="p-3.5">
              <div className="text-[20px] font-semibold tabular-nums">
                {groups.filter((g) => g.kind === "password").length}
              </div>
              <div className="text-[12px] text-[var(--text-secondary)]">Trùng Mật khẩu</div>
            </GlassCard>
          </div>
          {groups.map((group, gIdx) => {
            const meta = DUP_KIND_META[group.kind] ?? {
              label: `Trùng (${group.kind})`,
              tone: "neutral" as BadgeTone,
            };
            const members = group.accountIds
              .map((id) => accountMap.get(id))
              .filter((x): x is VaultAccount => Boolean(x));

            const hasServiceDiff =
              new Set(members.map((m) => m.otp.issuer || m.serviceType)).size > 1;
            const hasStatusDiff = new Set(members.map((m) => m.status)).size > 1;
            const hasSecretDiff = new Set(members.map((m) => m.cleanSecret)).size > 1;
            const hasPassDiff = new Set(members.map((m) => m.password)).size > 1;
            const hasNoteDiff = new Set(members.map((m) => m.note)).size > 1;

            return (
              <GlassCard
                key={`${group.kind}-${group.keyMasked}-${gIdx}`}
                spotlight={false}
                className="p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[var(--border-subtle)]">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge tone={meta.tone} label={meta.label} />
                    <span className="font-mono text-[12.5px] text-[var(--text-primary)] px-2 py-0.5 rounded bg-[var(--surface-subtle)] border border-[var(--border-subtle)]">
                      {group.keyMasked}
                    </span>
                    <span className="text-[12px] text-[var(--text-tertiary)] tabular-nums">
                      {members.length || group.accountIds.length} bản ghi
                    </span>
                  </div>
                  {group.diffs.length > 0 ? (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {group.diffs.map((d) => (
                        <StatusBadge
                          key={d}
                          tone="warning"
                          label={`Khác: ${d}`}
                          withDot={false}
                        />
                      ))}
                    </div>
                  ) : null}
                </div>

                {members.length === 0 ? (
                  <div className="text-[12.5px] text-[var(--text-tertiary)]">
                    Một số bản ghi thuộc nhóm này không có trong danh sách đang hoạt động.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                    {members.map((acc) => {
                      const stMeta = ACCOUNT_STATUS_META[acc.status];
                      const diffPill = (
                        <span
                          className="inline-flex items-center px-1.5 py-[1px] rounded text-[10px] font-medium shrink-0"
                          style={{
                            backgroundColor: "var(--status-warning-bg)",
                            color: "var(--status-warning-fg)",
                            border: "1px solid var(--status-warning-border)",
                          }}
                        >
                          Khác biệt
                        </span>
                      );

                      return (
                        <div
                          key={acc.id}
                          className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-3.5 flex flex-col gap-3"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-[13.5px] font-semibold text-[var(--text-primary)] truncate">
                                {acc.email}
                              </div>
                              <div className="text-[11.5px] text-[var(--text-tertiary)] tabular-nums mt-0.5">
                                Cập nhật: {formatViTime(acc.updatedAt)}
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {hasStatusDiff ? diffPill : null}
                              <StatusBadge tone={stMeta.tone} label={stMeta.label} />
                            </div>
                          </div>

                          <div className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-2 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 py-2.5 text-[12px]">
                            <div className="flex items-center gap-1.5 text-[var(--text-tertiary)]">
                              <span>Dịch vụ</span>
                              {hasServiceDiff ? diffPill : null}
                            </div>
                            <div className="text-right font-medium text-[var(--text-primary)] truncate">
                              {acc.otp.issuer || SERVICE_TYPE_LABELS[acc.serviceType]}
                            </div>

                            <div className="flex items-center gap-1.5 text-[var(--text-tertiary)]">
                              <span>Mật khẩu</span>
                              {hasPassDiff ? diffPill : null}
                            </div>
                            <div className="text-right font-mono text-[var(--text-primary)] truncate tabular-nums">
                              {acc.password ? `•••• (${acc.password.length} ký tự)` : "Trống"}
                            </div>

                            <div className="flex items-center gap-1.5 text-[var(--text-tertiary)]">
                              <span>Secret 2FA</span>
                              {hasSecretDiff ? diffPill : null}
                            </div>
                            <div className="text-right font-mono text-[var(--text-primary)] truncate">
                              {acc.cleanSecret
                                ? `••••${acc.cleanSecret.slice(-4)}`
                                : "Không có"}
                            </div>

                            <div className="flex items-center gap-1.5 text-[var(--text-tertiary)]">
                              <span>Ghi chú</span>
                              {hasNoteDiff ? diffPill : null}
                            </div>
                            <div className="text-right text-[var(--text-secondary)] truncate">
                              {acc.note || "—"}
                            </div>
                          </div>

                          <div className="flex items-center justify-end gap-1.5 pt-1.5 border-t border-[var(--border-subtle)] mt-auto">
                            <button
                              type="button"
                              className="btn-ghost !h-7 !px-2 !text-[12px]"
                              disabled={busyKey === `chk-${acc.id}`}
                              onClick={() =>
                                void handleAction(
                                  `chk-${acc.id}`,
                                  () => onMarkChecked(acc),
                                  `Đã đánh dấu kiểm tra ${acc.email}.`
                                )
                              }
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              <span>Kiểm tra</span>
                            </button>
                            <button
                              type="button"
                              className="btn-ghost !h-7 !px-2 !text-[12px]"
                              onClick={() => onEditAccount(acc)}
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                              <span>Sửa</span>
                            </button>
                            <button
                              type="button"
                              className="btn-ghost !h-7 !px-2 !text-[12px]"
                              style={{ color: "var(--status-error-fg)" }}
                              disabled={busyKey === `del-${acc.id}`}
                              onClick={() =>
                                void handleAction(
                                  `del-${acc.id}`,
                                  () => onSoftDelete(acc),
                                  `Đã chuyển ${acc.email} vào thùng rác.`
                                )
                              }
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              <span>Xóa</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </GlassCard>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 3. VaultTrashTab                                                           */
/* -------------------------------------------------------------------------- */

export interface VaultTrashTabProps {
  accounts: VaultAccount[];
  loading: boolean;
  isDecoy: boolean;
  onRefresh: () => Promise<void>;
  onRestore: (id: string) => Promise<void>;
  onHardDelete: (id: string) => Promise<void>;
  onBulkRestore: (ids: string[]) => Promise<void>;
  onBulkHardDelete: (ids: string[]) => Promise<void>;
  onToast: (message: string) => void;
}

export function VaultTrashTab({
  accounts,
  loading,
  isDecoy,
  onRefresh,
  onRestore,
  onHardDelete,
  onBulkRestore,
  onBulkHardDelete,
  onToast,
}: VaultTrashTabProps) {
  const [search, setSearch] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [confirmHardIds, setConfirmHardIds] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return accounts;
    return accounts.filter(
      (a) =>
        a.email.toLowerCase().includes(q) ||
        a.note.toLowerCase().includes(q) ||
        a.tags.some((t) => t.toLowerCase().includes(q)) ||
        SERVICE_TYPE_LABELS[a.serviceType].toLowerCase().includes(q)
    );
  }, [accounts, search]);

  useEffect(() => {
    setSelectedIds((prev) => {
      const valid = new Set(accounts.map((a) => a.id));
      const next = new Set<string>();
      for (const id of prev) {
        if (valid.has(id)) next.add(id);
      }
      return next.size === prev.size ? prev : next;
    });
  }, [accounts]);

  const toggleOne = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAll = () => {
    if (selectedIds.size === filtered.length && filtered.length > 0) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filtered.map((a) => a.id)));
    }
  };

  const handleRestoreOne = async (id: string) => {
    setBusy(true);
    try {
      await onRestore(id);
      onToast("Đã khôi phục tài khoản.");
    } finally {
      setBusy(false);
    }
  };

  const handleBulkRestore = async () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    setBusy(true);
    try {
      await onBulkRestore(ids);
      setSelectedIds(new Set());
      onToast(`Đã khôi phục ${ids.length} tài khoản.`);
    } finally {
      setBusy(false);
    }
  };

  const executeHardDelete = async () => {
    if (!confirmHardIds || confirmHardIds.length === 0) return;
    setBusy(true);
    try {
      if (confirmHardIds.length === 1) {
        await onHardDelete(confirmHardIds[0]);
      } else {
        await onBulkHardDelete(confirmHardIds);
      }
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const id of confirmHardIds) next.delete(id);
        return next;
      });
      onToast(`Đã xóa vĩnh viễn ${confirmHardIds.length} tài khoản.`);
      setConfirmHardIds(null);
    } finally {
      setBusy(false);
    }
  };

  if (isDecoy) {
    return (
      <EmptyState
        icon={Trash2}
        title="Thùng rác trống"
        description="Vault đang mở ở chế độ giả (Decoy)."
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[17px] font-semibold">Thùng rác</h2>
          <p className="text-[12.5px] text-[var(--text-secondary)]">
            Các tài khoản đã xóa mềm được giữ lại tối đa <strong>30 ngày</strong> trước khi có thể dọn sạch vĩnh viễn.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="btn-secondary"
            onClick={() => void onRefresh()}
            disabled={loading || busy}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>Làm mới</span>
          </button>
          {accounts.length > 0 ? (
            <>
              <button
                type="button"
                className="btn-secondary"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await onBulkRestore(accounts.map((a) => a.id));
                    onToast(`Đã khôi phục tất cả ${accounts.length} tài khoản.`);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Khôi phục tất cả</span>
              </button>
              <button
                type="button"
                className="btn-secondary"
                style={{
                  color: "var(--status-error-fg)",
                  borderColor: "var(--status-error-border)",
                  backgroundColor: "var(--status-error-bg)",
                }}
                disabled={busy}
                onClick={() => setConfirmHardIds(accounts.map((a) => a.id))}
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Dọn sạch</span>
              </button>
            </>
          ) : null}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-wrap">
          <SearchBar
            value={search}
            onChange={setSearch}
            placeholder="Tìm trong thùng rác..."
            className="max-w-xs"
          />
          {filtered.length > 0 ? (
            <button type="button" className="btn-ghost" onClick={toggleAll}>
              {selectedIds.size === filtered.length && filtered.length > 0
                ? "Bỏ chọn tất cả"
                : `Chọn tất cả (${filtered.length})`}
            </button>
          ) : null}
        </div>

        {selectedIds.size > 0 ? (
          <div className="flex items-center gap-2">
            <StatusBadge tone="neutral" label={`Đã chọn ${selectedIds.size}`} withDot={false} />
            <button
              type="button"
              className="btn-secondary !h-8 !px-3"
              disabled={busy}
              onClick={() => void handleBulkRestore()}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Khôi phục ({selectedIds.size})</span>
            </button>
            <button
              type="button"
              className="btn-secondary !h-8 !px-3"
              style={{
                color: "var(--status-error-fg)",
                borderColor: "var(--status-error-border)",
                backgroundColor: "var(--status-error-bg)",
              }}
              disabled={busy}
              onClick={() => setConfirmHardIds(Array.from(selectedIds))}
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Xóa vĩnh viễn</span>
            </button>
          </div>
        ) : null}
      </div>

      {/* Inline hard-delete confirmation banner */}
      {confirmHardIds ? (
        <GlassCard
          spotlight={false}
          className="p-4 flex flex-wrap items-center justify-between gap-3"
          style={{
            borderColor: "var(--status-error-border)",
            backgroundColor: "var(--status-error-bg)",
          }}
        >
          <div className="flex items-center gap-2.5 text-[13px]" style={{ color: "var(--status-error-fg)" }}>
            <AlertTriangle className="h-4.5 w-4.5 shrink-0" />
            <span>
              Bạn chắc chắn muốn <strong>xóa vĩnh viễn {confirmHardIds.length} tài khoản</strong>? Hành động này không thể hoàn tác.
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="btn-secondary !h-8 !px-3"
              disabled={busy}
              onClick={() => setConfirmHardIds(null)}
            >
              Hủy
            </button>
            <button
              type="button"
              className="btn-secondary !h-8 !px-3"
              style={{
                backgroundColor: "var(--status-error-bg)",
                color: "var(--status-error-fg)",
                borderColor: "var(--status-error-border)",
              }}
              disabled={busy}
              onClick={() => void executeHardDelete()}
            >
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
              <span>Xác nhận xóa vĩnh viễn</span>
            </button>
          </div>
        </GlassCard>
      ) : null}

      {loading && accounts.length === 0 ? (
        <GlassCard className="p-8 flex items-center justify-center gap-2 text-[var(--text-secondary)]">
          <Loader2 className="h-4.5 w-4.5 animate-spin" />
          <span className="text-[13px]">Đang tải thùng rác...</span>
        </GlassCard>
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={Trash2}
          title={search ? "Không tìm thấy bản ghi khớp" : "Thùng rác đang trống"}
          description={
            search
              ? "Thử xóa từ khóa tìm kiếm."
              : "Các tài khoản bạn xóa mềm sẽ xuất hiện ở đây trong 30 ngày."
          }
        />
      ) : (
        <div className="space-y-2">
          {filtered.map((acc) => {
            const selected = selectedIds.has(acc.id);
            const daysLeft = daysRemainingInTrash(acc.deletedAt);
            return (
              <GlassCard
                key={acc.id}
                spotlight={false}
                selected={selected}
                className="p-3.5 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <input
                    type="checkbox"
                    checked={selected}
                    onChange={() => toggleOne(acc.id)}
                    className="h-4 w-4 rounded accent-[var(--accent-bg)] shrink-0 cursor-pointer"
                    aria-label={`Chọn ${acc.email}`}
                  />
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[13.5px] font-medium truncate max-w-[300px]">
                        {acc.email}
                      </span>
                      <StatusBadge
                        tone="neutral"
                        label={SERVICE_TYPE_LABELS[acc.serviceType]}
                        withDot={false}
                      />
                      <StatusBadge
                        tone={daysLeft <= 5 ? "error" : "warning"}
                        label={`Còn ${daysLeft} ngày`}
                      />
                    </div>
                    <div className="text-[12px] text-[var(--text-tertiary)] flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3 w-3" />
                        Đã xóa: {formatViTime(acc.deletedAt)}
                      </span>
                      {acc.note ? <span className="truncate max-w-[280px]">· {acc.note}</span> : null}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    className="btn-secondary !h-8 !px-3"
                    disabled={busy}
                    onClick={() => void handleRestoreOne(acc.id)}
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Khôi phục</span>
                  </button>
                  <button
                    type="button"
                    className="btn-ghost !h-8 !px-2.5"
                    style={{ color: "var(--status-error-fg)" }}
                    disabled={busy}
                    onClick={() => setConfirmHardIds([acc.id])}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Xóa vĩnh viễn</span>
                  </button>
                </div>
              </GlassCard>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 4. VaultAuditTab                                                           */
/* -------------------------------------------------------------------------- */

export interface VaultAuditTabProps {
  accounts: VaultAccount[];
  isDecoy: boolean;
  onToast: (message: string) => void;
}

export function VaultAuditTab({ accounts, isDecoy, onToast }: VaultAuditTabProps) {
  const [logs, setLogs] = useState<VaultAuditLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<AuditCategory>("all");
  const [actionFilter, setActionFilter] = useState("all");

  const accountEmailMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const acc of accounts) map.set(acc.id, acc.email);
    return map;
  }, [accounts]);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await vaultClient.getAudit();
      setLogs(res.logs.slice(0, 100));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể tải nhật ký hoạt động.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  const categoryCounts = useMemo(() => {
    const counts = { auth: 0, account: 0, backup: 0, security: 0 };
    for (const l of logs) counts[auditCategory(l.eventType)] += 1;
    return counts;
  }, [logs]);

  const actionTypes = useMemo(() => {
    return Array.from(new Set(logs.map((l) => l.eventType))).sort();
  }, [logs]);

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((log) => {
      if (categoryFilter !== "all" && auditCategory(log.eventType) !== categoryFilter) {
        return false;
      }
      if (actionFilter !== "all" && log.eventType !== actionFilter) return false;
      if (!q) return true;
      const targetEmail = log.targetId ? accountEmailMap.get(log.targetId) ?? "" : "";
      const translated = auditEventMeta(log.eventType).label.toLowerCase();
      return (
        log.eventType.toLowerCase().includes(q) ||
        translated.includes(q) ||
        (log.targetId ?? "").toLowerCase().includes(q) ||
        targetEmail.toLowerCase().includes(q) ||
        log.metaJson.toLowerCase().includes(q)
      );
    });
  }, [logs, categoryFilter, actionFilter, search, accountEmailMap]);

  if (isDecoy) {
    return (
      <EmptyState
        icon={Activity}
        title="Nhật ký trống"
        description="Vault đang mở ở chế độ giả (Decoy)."
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[17px] font-semibold">Nhật ký hoạt động (Audit Log)</h2>
          <p className="text-[12.5px] text-[var(--text-secondary)]">
            Hiển thị tối đa 100 sự kiện bảo mật và thao tác dữ liệu gần nhất.
          </p>
        </div>
        <button
          type="button"
          className="btn-secondary"
          onClick={() => void loadLogs()}
          disabled={loading}
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          <span>Làm mới</span>
        </button>
      </div>

      {error ? (
        <div
          className="rounded-[var(--radius-md)] p-3.5 text-[13px]"
          style={{
            backgroundColor: "var(--status-error-bg)",
            border: "1px solid var(--status-error-border)",
            color: "var(--status-error-fg)",
          }}
        >
          {error}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              ["all", `Tất cả (${logs.length})`],
              ["auth", `Đăng nhập (${categoryCounts.auth})`],
              ["account", `Tài khoản (${categoryCounts.account})`],
              ["backup", `Sao lưu (${categoryCounts.backup})`],
              ["security", `Bảo mật (${categoryCounts.security})`],
            ] as Array<[AuditCategory, string]>
          ).map(([catKey, catLabel]) => (
            <button
              key={catKey}
              type="button"
              onClick={() => setCategoryFilter(catKey)}
              className={`filter-pill ${categoryFilter === catKey ? "filter-pill--active" : ""}`}
            >
              {catLabel}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SearchBar
            value={search}
            onChange={setSearch}
            placeholder="Tìm theo sự kiện, ID hoặc email..."
            className="max-w-xs"
          />
          <select
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            className="glass-input !w-auto min-w-[180px]"
            aria-label="Lọc theo loại hành động"
          >
            <option value="all">Tất cả hành động ({logs.length})</option>
            {actionTypes.map((type) => (
              <option key={type} value={type}>
                {auditEventMeta(type).label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {loading && logs.length === 0 ? (
        <GlassCard className="p-8 flex items-center justify-center gap-2 text-[var(--text-secondary)]">
          <Loader2 className="h-4.5 w-4.5 animate-spin" />
          <span className="text-[13px]">Đang tải nhật ký...</span>
        </GlassCard>
      ) : filteredLogs.length === 0 ? (
        <EmptyState
          icon={ShieldOff}
          title="Không có bản ghi nhật ký"
          description="Thử thay đổi bộ lọc hoặc nhấn Làm mới."
        />
      ) : (
        <GlassCard spotlight={false} className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-[13px]">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] text-[11.5px] uppercase tracking-wider text-[var(--text-tertiary)]">
                <th className="py-2.5 px-4 font-medium">Thời gian</th>
                <th className="py-2.5 px-3 font-medium">Hành động</th>
                <th className="py-2.5 px-3 font-medium">Tài khoản / Tham chiếu</th>
                <th className="py-2.5 px-4 font-medium">Chi tiết</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {filteredLogs.map((log) => {
                const meta = auditEventMeta(log.eventType);
                const refEmail = log.targetId ? accountEmailMap.get(log.targetId) : undefined;
                const refLabel = refEmail
                  ? `${refEmail}`
                  : log.targetId || "—";
                return (
                  <tr
                    key={log.id}
                    className="hover:bg-[var(--surface-subtle)] transition-colors"
                  >
                    <td className="py-2.5 px-4 whitespace-nowrap tabular-nums text-[var(--text-secondary)]">
                      {formatViTime(log.createdAt)}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <StatusBadge tone={meta.tone} label={meta.label} />
                    </td>
                    <td className="py-2.5 px-3 max-w-[240px]">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className="truncate font-mono text-[12px] text-[var(--text-primary)]"
                          title={log.targetId ?? ""}
                        >
                          {refLabel}
                        </span>
                        {log.targetId ? (
                          <button
                            type="button"
                            className="btn-ghost !h-6 !w-6 !p-0 shrink-0"
                            title="Chép ID tham chiếu"
                            onClick={() => {
                              void navigator.clipboard.writeText(log.targetId ?? "");
                              onToast("Đã chép ID tham chiếu.");
                            }}
                          >
                            <Copy className="h-3 w-3" />
                          </button>
                        ) : null}
                      </div>
                    </td>
                    <td className="py-2.5 px-4 text-[12px] text-[var(--text-secondary)] max-w-[360px] truncate" title={formatAuditMeta(log.metaJson)}>
                      {formatAuditMeta(log.metaJson)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </GlassCard>
      )}
    </div>
  );
}

