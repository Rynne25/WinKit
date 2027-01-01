import type { ReactNode } from "react";
import type { VaultAccount, VaultServiceType } from "../../types/vault";

export interface VaultServiceMeta {
  label: string;
  color: string;
  softBg: string;
  border: string;
}

export const SERVICE_META: Record<VaultServiceType, VaultServiceMeta> = {
  google: {
    label: "Google",
    color: "#EA4335",
    softBg: "rgba(66, 133, 244, 0.14)",
    border: "rgba(66, 133, 244, 0.28)",
  },
  roblox: {
    label: "Roblox",
    color: "#38BDF8",
    softBg: "rgba(56, 189, 248, 0.14)",
    border: "rgba(56, 189, 248, 0.28)",
  },
  discord: {
    label: "Discord",
    color: "#818CF8",
    softBg: "rgba(99, 102, 241, 0.16)",
    border: "rgba(129, 140, 248, 0.30)",
  },
  github: {
    label: "GitHub",
    color: "#E2E8F0",
    softBg: "rgba(148, 163, 184, 0.15)",
    border: "rgba(148, 163, 184, 0.28)",
  },
  facebook: {
    label: "Facebook",
    color: "#60A5FA",
    softBg: "rgba(59, 130, 246, 0.15)",
    border: "rgba(96, 165, 250, 0.28)",
  },
  steam: {
    label: "Steam",
    color: "#38BDF8",
    softBg: "rgba(14, 165, 233, 0.14)",
    border: "rgba(56, 189, 248, 0.28)",
  },
  bank: {
    label: "Ngân hàng",
    color: "#34D399",
    softBg: "rgba(16, 185, 129, 0.14)",
    border: "rgba(52, 211, 153, 0.28)",
  },
  custom: {
    label: "Khác",
    color: "#C084FC",
    softBg: "rgba(168, 85, 247, 0.14)",
    border: "rgba(192, 132, 252, 0.28)",
  },
};

export function hasSessionCookie(acc: Pick<VaultAccount, "note" | "customFields">): boolean {
  if (/cookie/i.test(acc.note || "")) return true;
  if (Array.isArray(acc.customFields)) {
    return acc.customFields.some(
      (f) => /cookie/i.test(f.label || "") && Boolean((f.value || "").trim())
    );
  }
  return false;
}

function renderServiceIcon(service: VaultServiceType, iconClass: string): ReactNode {
  switch (service) {
    case "google":
      return (
        <svg viewBox="0 0 24 24" className={iconClass} fill="currentColor" aria-hidden="true">
          <path d="M21.35 11.1h-9.17v2.98h5.34c-.23 1.49-1.74 4.37-5.34 4.37-3.21 0-5.83-2.66-5.83-5.95s2.62-5.95 5.83-5.95c1.83 0 3.05.78 3.75 1.45l2.56-2.47C16.84 3.98 14.72 3 12.18 3 7.1 3 3 7.1 3 12.5S7.1 22 12.18 22c7.04 0 8.82-4.94 8.82-7.5 0-.5-.05-.88-.12-1.4z" />
        </svg>
      );
    case "roblox":
      return (
        <svg viewBox="0 0 24 24" className={iconClass} fill="currentColor" aria-hidden="true">
          <path d="M5.7 3.1 20.9 7.1 18.3 20.9 3.1 16.9 5.7 3.1Zm4.9 6.5-.9 4.5 4.5.9.9-4.5-4.5-.9Z" />
        </svg>
      );
    case "discord":
      return (
        <svg viewBox="0 0 24 24" className={iconClass} fill="currentColor" aria-hidden="true">
          <path d="M19.27 5.33A16.7 16.7 0 0 0 15.1 4a11.7 11.7 0 0 0-.53 1.1 15.4 15.4 0 0 0-5.14 0A11.7 11.7 0 0 0 8.9 4a16.7 16.7 0 0 0-4.18 1.33C2.08 9.3 1.36 13.17 1.72 16.98a16.8 16.8 0 0 0 5.1 2.6c.41-.57.78-1.17 1.09-1.8-.6-.23-1.17-.51-1.71-.84.14-.11.28-.22.41-.34 3.3 1.54 6.88 1.54 10.14 0 .14.12.27.23.41.34-.54.33-1.11.61-1.71.84.31.63.68 1.23 1.09 1.8a16.8 16.8 0 0 0 5.1-2.6c.43-4.42-.73-8.25-2.37-11.65ZM8.68 14.63c-.98 0-1.79-.91-1.79-2.02 0-1.11.79-2.02 1.79-2.02 1 0 1.8.91 1.79 2.02 0 1.11-.79 2.02-1.79 2.02Zm6.64 0c-.98 0-1.79-.91-1.79-2.02 0-1.11.79-2.02 1.79-2.02 1 0 1.8.91 1.79 2.02 0 1.11-.79 2.02-1.79 2.02Z" />
        </svg>
      );
    case "github":
      return (
        <svg viewBox="0 0 24 24" className={iconClass} fill="currentColor" aria-hidden="true">
          <path d="M12 2C6.48 2 2 6.58 2 12.23c0 4.52 2.87 8.35 6.84 9.7.5.09.68-.22.68-.49 0-.24-.01-1.05-.01-1.91-2.78.62-3.37-1.21-3.37-1.21-.45-1.18-1.11-1.5-1.11-1.5-.91-.64.07-.62.07-.62 1 .07 1.53 1.06 1.53 1.06.89 1.57 2.34 1.12 2.91.85.09-.66.35-1.12.63-1.37-2.22-.26-4.56-1.14-4.56-5.07 0-1.12.39-2.03 1.03-2.75-.1-.26-.45-1.31.1-2.72 0 0 .84-.28 2.75 1.05A9.3 9.3 0 0 1 12 6.8c.85 0 1.71.12 2.51.35 1.91-1.33 2.75-1.05 2.75-1.05.55 1.41.2 2.46.1 2.72.64.72 1.03 1.63 1.03 2.75 0 3.94-2.34 4.81-4.57 5.06.36.32.68.94.68 1.9 0 1.37-.01 2.48-.01 2.82 0 .27.18.59.69.49A10.26 10.26 0 0 0 22 12.23C22 6.58 17.52 2 12 2Z" />
        </svg>
      );
    case "facebook":
      return (
        <svg viewBox="0 0 24 24" className={iconClass} fill="currentColor" aria-hidden="true">
          <path d="M13.5 21v-7.8h2.6l.4-3h-3V8.3c0-.87.24-1.46 1.48-1.46H16.6V4.15c-.28-.04-1.24-.12-2.36-.12-2.34 0-3.94 1.43-3.94 4.05v2.12H7.7v3h2.6V21h3.2Z" />
        </svg>
      );
    case "steam":
      return (
        <svg viewBox="0 0 24 24" className={iconClass} fill="currentColor" aria-hidden="true">
          <path d="M12 2a10 10 0 0 0-9.84 8.21l5.28 2.18a2.84 2.84 0 0 1 1.61-.5c.09 0 .18.01.27.02l2.37-3.44v-.05a3.76 3.76 0 1 1 3.76 3.76h-.09l-3.39 2.42a2.85 2.85 0 0 1-5.65.43L2.6 13.48A10 10 0 1 0 12 2Zm3.45 8.18a2.26 2.26 0 1 0 0-4.52 2.26 2.26 0 0 0 0 4.52Zm-6.4 6.23a1.94 1.94 0 0 0 1.07-3.55l-.9-.37a1.47 1.47 0 0 1 1.37 2.57 1.47 1.47 0 0 1-1.99-.55l-.89-.37a1.94 1.94 0 0 0 1.34 2.27Z" />
        </svg>
      );
    case "bank":
      return (
        <svg
          viewBox="0 0 24 24"
          className={iconClass}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M3 10h18M5 10v8M10 10v8M14 10v8M19 10v8M2 20h20M12 3 2 8h20L12 3Z" />
        </svg>
      );
    case "custom":
    default:
      return (
        <svg
          viewBox="0 0 24 24"
          className={iconClass}
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <circle cx="8.5" cy="14.5" r="3.5" />
          <path d="M11 12l8-8M16 7l2 2M18.5 4.5l2 2" />
        </svg>
      );
  }
}

export interface VaultServiceBadgeProps {
  service: VaultServiceType;
  size?: "sm" | "md";
}

export function VaultServiceBadge({ service, size = "md" }: VaultServiceBadgeProps) {
  const meta = SERVICE_META[service] ?? SERVICE_META.custom;
  const boxClass =
    size === "sm"
      ? "h-6 w-6 rounded-[7px]"
      : "h-8 w-8 rounded-[9px]";
  const iconClass = size === "sm" ? "h-3.5 w-3.5" : "h-[17px] w-[17px]";

  return (
    <span
      className={`vault-svc-badge vault-svc-badge--${service} ${boxClass} inline-flex shrink-0 items-center justify-center`}
      title={meta.label}
      aria-label={meta.label}
    >
      {renderServiceIcon(service, iconClass)}
    </span>
  );
}
