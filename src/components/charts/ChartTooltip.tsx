import type { ReactNode } from "react";

export interface ChartTooltipItem {
  name?: string | number;
  value?: string | number | ReadonlyArray<string | number>;
  color?: string;
  dataKey?: string | number | ((obj: unknown) => unknown);
  payload?: Record<string, unknown>;
}

interface ChartTooltipProps {
  active?: boolean;
  label?: string | number;
  payload?: ReadonlyArray<ChartTooltipItem>;
  labelFormatter?: (label: string | number | undefined) => ReactNode;
  valueFormatter?: (
    value: string | number,
    name: string,
    item: ChartTooltipItem
  ) => ReactNode;
  footer?: (payload: ReadonlyArray<ChartTooltipItem>) => ReactNode;
}

export function ChartTooltip({
  active,
  label,
  payload,
  labelFormatter,
  valueFormatter,
  footer,
}: ChartTooltipProps) {
  if (!active || !payload || payload.length === 0) {
    return null;
  }

  const headerText = labelFormatter ? labelFormatter(label) : label;

  return (
    <div
      className="min-w-[148px] max-w-[240px] rounded-[10px] px-3 py-2 text-[12px] leading-snug"
      style={{
        background: "var(--surface-elevated)",
        border: "1px solid var(--border-strong)",
        boxShadow:
          "var(--shadow-elevated), inset 0 1px 0 var(--border-specular)",
        backdropFilter: "blur(24px) saturate(165%)",
        WebkitBackdropFilter: "blur(24px) saturate(165%)",
        color: "var(--text-primary)",
      }}
    >
      {headerText !== undefined && headerText !== "" ? (
        <div
          className="mb-1.5 pb-1.5 font-semibold truncate border-b"
          style={{
            borderColor: "var(--border-subtle)",
            color: "var(--text-primary)",
          }}
        >
          {headerText}
        </div>
      ) : null}

      <div className="space-y-1">
        {payload.map((entry, idx) => {
          const rawName = String(entry.name ?? entry.dataKey ?? "Giá trị");
          const rawValue: string | number = Array.isArray(entry.value)
            ? entry.value.join(" - ")
            : typeof entry.value === "number" || typeof entry.value === "string"
              ? entry.value
              : 0;
          const displayValue = valueFormatter
            ? valueFormatter(rawValue, rawName, entry)
            : typeof rawValue === "number"
              ? rawValue.toLocaleString("vi-VN")
              : rawValue;
          const swatchColor =
            entry.color ||
            (typeof entry.payload?.fill === "string"
              ? entry.payload.fill
              : "var(--text-secondary)");

          return (
            <div
              key={`${rawName}-${idx}`}
              className="flex items-center justify-between gap-3"
            >
              <span className="inline-flex items-center gap-1.5 min-w-0 text-[var(--text-secondary)]">
                <span
                  aria-hidden="true"
                  className="h-2 w-2 rounded-full shrink-0"
                  style={{ backgroundColor: swatchColor }}
                />
                <span className="truncate">{rawName}</span>
              </span>
              <span className="font-semibold tabular-nums shrink-0 text-[var(--text-primary)]">
                {displayValue}
              </span>
            </div>
          );
        })}
      </div>

      {footer ? (
        <div
          className="mt-1.5 pt-1.5 text-[11px] tabular-nums border-t text-[var(--text-tertiary)]"
          style={{ borderColor: "var(--border-subtle)" }}
        >
          {footer(payload)}
        </div>
      ) : null}
    </div>
  );
}
