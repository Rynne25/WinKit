export type BadgeTone = "success" | "warning" | "error" | "neutral";

interface StatusBadgeProps {
  tone: BadgeTone;
  label: string;
  withDot?: boolean;
  className?: string;
}

const TONE_STYLES: Record<BadgeTone, { fg: string; bg: string; border: string; dot: string }> = {
  success: {
    fg: "var(--status-success-fg)",
    bg: "var(--status-success-bg)",
    border: "var(--status-success-border)",
    dot: "var(--status-success-dot)",
  },
  warning: {
    fg: "var(--status-warning-fg)",
    bg: "var(--status-warning-bg)",
    border: "var(--status-warning-border)",
    dot: "var(--status-warning-dot)",
  },
  error: {
    fg: "var(--status-error-fg)",
    bg: "var(--status-error-bg)",
    border: "var(--status-error-border)",
    dot: "var(--status-error-dot)",
  },
  neutral: {
    fg: "var(--status-neutral-fg)",
    bg: "var(--status-neutral-bg)",
    border: "var(--status-neutral-border)",
    dot: "var(--status-neutral-dot)",
  },
};

export function StatusBadge({
  tone,
  label,
  withDot = true,
  className = "",
}: StatusBadgeProps) {
  const style = TONE_STYLES[tone];
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11.5px] font-medium whitespace-nowrap ${className}`}
      style={{
        color: style.fg,
        backgroundColor: style.bg,
        border: `1px solid ${style.border}`,
      }}
    >
      {withDot ? (
        <span
          aria-hidden="true"
          className="h-1.5 w-1.5 rounded-full shrink-0"
          style={{ backgroundColor: style.dot }}
        />
      ) : null}
      {label}
    </span>
  );
}
