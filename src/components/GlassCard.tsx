import type { HTMLAttributes, PointerEvent, ReactNode } from "react";

interface GlassCardProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
  interactive?: boolean;
  selected?: boolean;
  spotlight?: boolean;
  className?: string;
}

export function GlassCard({
  children,
  interactive = false,
  selected = false,
  spotlight = true,
  className = "",
  onPointerMove,
  onPointerLeave,
  ...rest
}: GlassCardProps) {
  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (spotlight && event.pointerType === "mouse") {
      const el = event.currentTarget;
      const rect = el.getBoundingClientRect();
      el.style.setProperty("--mx", `${event.clientX - rect.left}px`);
      el.style.setProperty("--my", `${event.clientY - rect.top}px`);
    }
    onPointerMove?.(event);
  };

  const handlePointerLeave = (event: PointerEvent<HTMLDivElement>) => {
    if (spotlight && event.pointerType === "mouse") {
      const el = event.currentTarget;
      el.style.removeProperty("--mx");
      el.style.removeProperty("--my");
    }
    onPointerLeave?.(event);
  };

  const classes = [
    "glass-card",
    spotlight ? "glass-card--spotlight" : "",
    interactive ? "glass-card--interactive" : "",
    selected ? "glass-card--selected" : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div
      className={classes}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      {...rest}
    >
      {children}
    </div>
  );
}
