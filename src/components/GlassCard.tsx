import { useRef, type HTMLAttributes, type PointerEvent, type ReactNode } from "react";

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
  const rafRef = useRef<number | null>(null);
  const lastRectRef = useRef<DOMRect | null>(null);

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (spotlight && event.pointerType === "mouse") {
      const el = event.currentTarget;
      const clientX = event.clientX;
      const clientY = event.clientY;
      if (rafRef.current === null) {
        rafRef.current = requestAnimationFrame(() => {
          rafRef.current = null;
          const rect = lastRectRef.current ?? el.getBoundingClientRect();
          lastRectRef.current = rect;
          el.style.setProperty("--mx", `${clientX - rect.left}px`);
          el.style.setProperty("--my", `${clientY - rect.top}px`);
        });
      }
    }
    onPointerMove?.(event);
  };

  const handlePointerLeave = (event: PointerEvent<HTMLDivElement>) => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    lastRectRef.current = null;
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
