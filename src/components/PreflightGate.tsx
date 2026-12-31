import { motion, useReducedMotion } from "framer-motion";
import {
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Loader2,
  RefreshCw,
  Download,
  Monitor,
  ShieldCheck,
  Terminal,
  Globe,
} from "lucide-react";
import type { ActionResult, PreflightReport } from "../types/contracts";
import { GlassCard } from "./GlassCard";

interface PreflightGateProps {
  report: PreflightReport | null;
  loading: boolean;
  error: string | null;
  catalogError: string | null;
  catalogLoading: boolean;
  installingWinget: boolean;
  wingetActionMessage: ActionResult | null;
  onRetry: () => void;
  onInstallWinget: () => void;
  onContinueLimited?: () => void;
}

interface CheckRowProps {
  icon: typeof Monitor;
  title: string;
  detail: string;
  state: "ok" | "warn" | "error" | "loading";
  action?: React.ReactNode;
}

function CheckRow({ icon: Icon, title, detail, state, action }: CheckRowProps) {
  return (
    <div className="flex items-start justify-between gap-4 py-3 border-b border-[var(--border-subtle)] last:border-b-0">
      <div className="flex items-start gap-3 min-w-0">
        <div className="h-8 w-8 rounded-lg flex items-center justify-center shrink-0 bg-[var(--surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">
          <Icon className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
        </div>
        <div className="min-w-0 space-y-0.5">
          <div className="text-[13.5px] font-medium text-[var(--text-primary)]">{title}</div>
          <p className="text-[12.5px] text-[var(--text-secondary)] break-words">{detail}</p>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0 pt-0.5">
        {action}
        {state === "ok" ? (
          <CheckCircle2
            className="h-4 w-4"
            style={{ color: "var(--status-success-dot)" }}
            strokeWidth={2}
            aria-label="Đạt"
          />
        ) : state === "warn" ? (
          <AlertTriangle
            className="h-4 w-4"
            style={{ color: "var(--status-warning-dot)" }}
            strokeWidth={2}
            aria-label="Cảnh báo"
          />
        ) : state === "error" ? (
          <XCircle
            className="h-4 w-4"
            style={{ color: "var(--status-error-dot)" }}
            strokeWidth={2}
            aria-label="Lỗi"
          />
        ) : (
          <Loader2
            className="h-4 w-4 animate-spin text-[var(--text-tertiary)]"
            strokeWidth={2}
            aria-label="Đang kiểm tra"
          />
        )}
      </div>
    </div>
  );
}

export function PreflightGate({
  report,
  loading,
  error,
  catalogError,
  catalogLoading,
  installingWinget,
  wingetActionMessage,
  onRetry,
  onInstallWinget,
  onContinueLimited,
}: PreflightGateProps) {
  const reduceMotion = useReducedMotion();

  const osState = loading
    ? "loading"
    : report?.osSupported
      ? "ok"
      : "error";

  const adminState = loading
    ? "loading"
    : report?.isAdmin
      ? "ok"
      : "warn";

  const wingetState = loading
    ? "loading"
    : report?.wingetInstalled
      ? "ok"
      : "warn";

  const catalogState = loading || catalogLoading
    ? "loading"
    : report?.catalogReachable && !catalogError
      ? "ok"
      : "error";

  const canRetry = !loading && !catalogLoading && !installingWinget;
  const onlyWingetMissing =
    Boolean(report && report.osSupported && report.catalogReachable && !report.wingetInstalled && !catalogError);

  return (
    <div className="flex-1 flex items-center justify-center p-6 overflow-y-auto">
      <motion.div
        initial={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: 8 }}
        animate={reduceMotion ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.28, ease: [0.23, 1, 0.32, 1] }}
        className="w-full max-w-[540px]"
      >
        <GlassCard className="p-6 space-y-5">
          <div className="space-y-1.5">
            <h1 className="text-[20px] font-semibold tracking-tight">
              Kiểm tra môi trường trước khi bắt đầu
            </h1>
            <p className="text-[13.5px] text-[var(--text-secondary)]">
              WinKit cần xác nhận phiên bản Windows, quyền quản trị, Winget và kết nối tới danh mục trực tuyến.
            </p>
          </div>

          {error ? (
            <div
              className="rounded-lg p-3.5 text-[13px] space-y-1"
              style={{
                backgroundColor: "var(--status-error-bg)",
                border: "1px solid var(--status-error-border)",
                color: "var(--status-error-fg)",
              }}
            >
              <div className="font-semibold">Không thể khởi tạo kiểm tra</div>
              <p>{error}</p>
            </div>
          ) : (
            <div>
              <CheckRow
                icon={Monitor}
                title="Hệ điều hành Windows"
                state={osState}
                detail={
                  report
                    ? report.osSupported
                      ? `${report.osName} (Bản dựng ${report.osBuild})`
                      : `Không hỗ trợ: ${report.osName} (yêu cầu Windows 10 hoặc Windows 11)`
                    : "Đang đọc thông tin phiên bản Windows..."
                }
              />

              <CheckRow
                icon={ShieldCheck}
                title="Quyền quản trị viên"
                state={adminState}
                detail={
                  report
                    ? report.isAdmin
                      ? "Đang chạy với quyền quản trị đầy đủ."
                      : "Chưa có quyền quản trị. Hãy mở lại WinKit bằng Run as administrator để áp dụng tối ưu và cài đặt."
                    : "Đang kiểm tra quyền thực thi..."
                }
              />

              <CheckRow
                icon={Terminal}
                title="Trình quản lý gói Winget"
                state={wingetState}
                detail={
                  report
                    ? report.wingetInstalled
                      ? `Đã sẵn sàng${report.wingetVersion ? ` (${report.wingetVersion})` : ""}.`
                      : "Chưa tìm thấy Winget trên máy. Bạn có thể tự động cài đặt ngay."
                    : "Đang kiểm tra Winget..."
                }
                action={
                  report && !report.wingetInstalled ? (
                    <button
                      type="button"
                      className="btn-secondary !h-7 !px-2.5 !text-[12px]"
                      onClick={onInstallWinget}
                      disabled={installingWinget}
                    >
                      {installingWinget ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Download className="h-3.5 w-3.5" strokeWidth={1.75} />
                      )}
                      <span>{installingWinget ? "Đang cài..." : "Cài Winget"}</span>
                    </button>
                  ) : null
                }
              />

              <CheckRow
                icon={Globe}
                title="Danh mục trực tuyến"
                state={catalogState}
                detail={
                  catalogError
                    ? catalogError
                    : report
                      ? report.catalogReachable
                        ? "Đã kết nối thành công tới nguồn dữ liệu GitHub."
                        : report.catalogError ||
                          "Không có kết nối tới danh mục trực tuyến. Vui lòng kiểm tra mạng và thử lại."
                      : "Đang kiểm tra kết nối tới danh mục trực tuyến..."
                }
              />
            </div>
          )}

          {wingetActionMessage ? (
            <div
              className="rounded-lg p-3 text-[12.5px]"
              style={{
                backgroundColor: wingetActionMessage.success
                  ? "var(--status-success-bg)"
                  : "var(--status-warning-bg)",
                border: `1px solid ${
                  wingetActionMessage.success
                    ? "var(--status-success-border)"
                    : "var(--status-warning-border)"
                }`,
                color: wingetActionMessage.success
                  ? "var(--status-success-fg)"
                  : "var(--status-warning-fg)",
              }}
            >
              {wingetActionMessage.message}
            </div>
          ) : null}

          <div className="flex items-center justify-end gap-2.5 pt-1">
            {onlyWingetMissing && onContinueLimited ? (
              <button type="button" className="btn-ghost" onClick={onContinueLimited}>
                Tiếp tục xem danh mục
              </button>
            ) : null}
            <button
              type="button"
              className="btn-primary"
              onClick={onRetry}
              disabled={!canRetry}
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loading || catalogLoading ? "animate-spin" : ""}`}
                strokeWidth={1.75}
              />
              <span>Thử lại</span>
            </button>
          </div>
        </GlassCard>
      </motion.div>
    </div>
  );
}
