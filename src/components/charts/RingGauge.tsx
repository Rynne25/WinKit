import { useId } from "react";
import { motion, useReducedMotion } from "framer-motion";

export type RingGaugeTone = "neutral" | "success" | "warning" | "error";

interface RingGaugeProps {
  /** Percentage value from 0 to 100 */
  value: number;
  /** Main value displayed inside the ring (defaults to rounded percentage) */
  displayValue?: string;
  /** Short muted sub-label inside or beneath the value */
  unit?: string;
  /** Concise title shown below or beside the ring */
  label: string;
  /** Optional compact count badge line (e.g. "12/20") */
  meta?: string;
  /** Diameter in pixels */
  size?: number;
  /** Stroke thickness in pixels */
  strokeWidth?: number;
  /** Monochrome silver/white or semantic status dot color */
  tone?: RingGaugeTone;
  /** Optional subtle silver inner halo ring */
  innerGlow?: boolean;
  /** Compact inline layout or centered stack */
  variant?: "hero" | "compact";
  className?: string;
}

const EASE_OUT = [0.23, 1, 0.32, 1] as const;

const TONE_COLOR: Record<RingGaugeTone, string> = {
  neutral: "var(--text-primary)",
  success: "var(--status-success-dot)",
  warning: "var(--status-warning-dot)",
  error: "var(--status-error-dot)",
};

const TONE_GLOW: Record<RingGaugeTone, string> = {
  neutral: "var(--border-specular)",
  success: "var(--status-success-border)",
  warning: "var(--status-warning-border)",
  error: "var(--status-error-border)",
};

export function RingGauge({
  value,
  displayValue,
  unit,
  label,
  meta,
  size = 112,
  strokeWidth = 8,
  tone = "neutral",
  innerGlow = true,
  variant = "compact",
  className = "",
}: RingGaugeProps) {
  const reduceMotion = useReducedMotion();
  const glowId = useId();
  const clamped = Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : 0;

  const radius = (size - strokeWidth) / 2;
  const innerRadius = Math.max(4, radius - strokeWidth * 0.95);
  const center = size / 2;
  const circumference = 2 * Math.PI * radius;
  const targetOffset = circumference * (1 - clamped / 100);

  const strokeColor = TONE_COLOR[tone];
  const centerText = displayValue ?? `${Math.round(clamped)}`;
  const isHero = variant === "hero";

  return (
    <div
      className={`flex flex-col items-center justify-center gap-2.5 ${className}`}
      role="img"
      aria-label={`${label}: ${centerText}${unit ?? ""}`}
    >
      <div
        className="relative flex items-center justify-center shrink-0"
        style={{ width: size, height: size }}
      >
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          className="block -rotate-90"
          aria-hidden="true"
        >
          {innerGlow ? (
            <defs>
              <filter id={glowId} x="-35%" y="-35%" width="170%" height="170%">
                <feGaussianBlur stdDeviation={isHero ? 2.8 : 1.8} result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>
          ) : null}

          {innerGlow ? (
            <circle
              cx={center}
              cy={center}
              r={innerRadius}
              fill="none"
              stroke="var(--border-subtle)"
              strokeWidth={1}
              opacity={0.7}
            />
          ) : null}

          {/* Background track */}
          <circle
            cx={center}
            cy={center}
            r={radius}
            fill="none"
            stroke="var(--surface-subtle-hover)"
            strokeWidth={strokeWidth}
          />

          {/* Subtle progress arc */}
          <motion.circle
            cx={center}
            cy={center}
            r={radius}
            fill="none"
            stroke={strokeColor}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={circumference}
            initial={
              reduceMotion
                ? { strokeDashoffset: targetOffset }
                : { strokeDashoffset: circumference }
            }
            animate={{ strokeDashoffset: targetOffset }}
            transition={
              reduceMotion
                ? { duration: 0 }
                : { duration: isHero ? 0.78 : 0.62, ease: EASE_OUT }
            }
            filter={innerGlow && clamped > 0 ? `url(#${glowId})` : undefined}
          />
        </svg>

        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          <div className="flex items-baseline justify-center gap-0.5 tabular-nums">
            <span
              className={
                isHero
                  ? "text-[34px] font-semibold leading-none tracking-[-0.03em] text-[var(--text-primary)]"
                  : "text-[22px] font-semibold leading-none tracking-[-0.02em] text-[var(--text-primary)]"
              }
            >
              {centerText}
            </span>
            {unit ? (
              <span
                className={
                  isHero
                    ? "text-[13px] font-medium text-[var(--text-tertiary)]"
                    : "text-[11px] font-medium text-[var(--text-tertiary)]"
                }
              >
                {unit}
              </span>
            ) : null}
          </div>
          {meta && isHero ? (
            <span
              className="mt-1.5 inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium tabular-nums"
              style={{
                color: "var(--text-secondary)",
                backgroundColor: "var(--surface-subtle)",
                border: `1px solid ${TONE_GLOW[tone]}`,
              }}
            >
              {meta}
            </span>
          ) : null}
        </div>
      </div>

      <div className="flex flex-col items-center gap-0.5 text-center min-w-0">
        <span
          className={
            isHero
              ? "text-[13.5px] font-semibold text-[var(--text-primary)] truncate"
              : "text-[12.5px] font-medium text-[var(--text-secondary)] truncate"
          }
        >
          {label}
        </span>
        {meta && !isHero ? (
          <span className="text-[11.5px] text-[var(--text-tertiary)] tabular-nums">
            {meta}
          </span>
        ) : null}
      </div>
    </div>
  );
}
