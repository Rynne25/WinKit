import { useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ShieldCheck, X, Loader2 } from "lucide-react";

interface RestorePointModalProps {
  open: boolean;
  count: number;
  hasCaution: boolean;
  submitting: boolean;
  onCancel: () => void;
  onConfirm: (createRestorePoint: boolean) => void;
}

export function RestorePointModal({
  open,
  count,
  hasCaution,
  submitting,
  onCancel,
  onConfirm,
}: RestorePointModalProps) {
  const [createRestorePoint, setCreateRestorePoint] = useState(true);
  const reduceMotion = useReducedMotion();

  const content = (
    <AnimatePresence>
      {open ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="restore-modal-title"
        >
          <motion.div
            key="scrim"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={submitting ? undefined : onCancel}
            className="absolute inset-0"
            style={{ backgroundColor: "var(--scrim)" }}
          />

          <motion.div
            key="modal"
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.95, y: 8 }}
            animate={reduceMotion ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: 6 }}
            transition={
              reduceMotion
                ? { duration: 0.15 }
                : { type: "spring", bounce: 0, duration: 0.32 }
            }
            className="relative w-full max-w-[440px] glass-modal p-6 space-y-5"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="h-9 w-9 rounded-lg flex items-center justify-center shrink-0 bg-[var(--surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-primary)]">
                  <ShieldCheck className="h-5 w-5" strokeWidth={1.75} />
                </div>
                <div className="space-y-1">
                  <h2
                    id="restore-modal-title"
                    className="text-[16px] font-semibold leading-snug"
                  >
                    Xác nhận áp dụng {count} mục tối ưu
                  </h2>
                  <p className="text-[13px] text-[var(--text-secondary)]">
                    Mọi thay đổi đều được lưu lại trạng thái trước đó để bạn có thể hoàn tác bất cứ lúc nào.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onCancel}
                disabled={submitting}
                className="btn-ghost !h-7 !w-7 !p-0 -mr-1 -mt-1"
                aria-label="Đóng hộp thoại"
              >
                <X className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </div>

            {hasCaution ? (
              <div
                className="rounded-lg p-3 text-[12.5px]"
                style={{
                  backgroundColor: "var(--status-warning-bg)",
                  border: "1px solid var(--status-warning-border)",
                  color: "var(--status-warning-fg)",
                }}
              >
                Lựa chọn hiện tại có mục cần thận trọng. Nên tạo điểm khôi phục hệ thống trước khi tiếp tục.
              </div>
            ) : null}

            <label className="flex items-start gap-3 p-3.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-subtle)] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={createRestorePoint}
                onChange={(e) => setCreateRestorePoint(e.target.checked)}
                disabled={submitting}
                className="mt-0.5 h-4 w-4 accent-[var(--accent-bg)]"
              />
              <div className="space-y-0.5">
                <div className="text-[13px] font-medium text-[var(--text-primary)]">
                  Tự động tạo Điểm khôi phục hệ thống trước
                </div>
                <div className="text-[12px] text-[var(--text-secondary)]">
                  Khuyến nghị bật để có thể đưa Windows về trạng thái an toàn nếu cần thiết.
                </div>
              </div>
            </label>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                className="btn-secondary"
                onClick={onCancel}
                disabled={submitting}
              >
                Hủy
              </button>
              <button
                type="button"
                className="btn-primary"
                onClick={() => onConfirm(createRestorePoint)}
                disabled={submitting}
              >
                {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                <span>{submitting ? "Đang áp dụng..." : "Bắt đầu áp dụng"}</span>
              </button>
            </div>
          </motion.div>
        </div>
      ) : null}
    </AnimatePresence>
  );

  if (typeof document === "undefined") {
    return null;
  }

  return createPortal(content, document.body);
}
