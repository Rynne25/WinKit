import { useState } from "react";
import type { AppItem } from "../types/contracts";

interface AppIconProps {
  app: AppItem;
  size?: "sm" | "md";
}

function makeMonogram(name: string): string {
  const words = name.trim().split(/\s+/);
  if (words.length >= 2) {
    return `${words[0][0] ?? ""}${words[1][0] ?? ""}`.toUpperCase();
  }
  return name.slice(0, 2).toUpperCase();
}

export function AppIcon({ app, size = "md" }: AppIconProps) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const src = app.iconUrl && app.iconUrl !== failedUrl ? app.iconUrl : null;
  const boxClass = size === "sm" ? "h-8 w-8 rounded-[9px]" : "h-10 w-10 rounded-[11px]";
  const imgClass = size === "sm" ? "h-5 w-5" : "h-6 w-6";

  return (
    <span
      className={`${boxClass} flex items-center justify-center shrink-0 overflow-hidden text-[11px] font-semibold tracking-wide`}
      style={{
        backgroundColor: "var(--surface-subtle)",
        border: "1px solid var(--border-subtle)",
        color: "var(--text-primary)",
        boxShadow: "inset 0 1px 0 var(--border-specular)",
      }}
      aria-hidden="true"
    >
      {src ? (
        <img
          src={src}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          className={`${imgClass} object-contain select-none pointer-events-none`}
          onError={() => setFailedUrl(src)}
        />
      ) : (
        makeMonogram(app.name)
      )}
    </span>
  );
}
