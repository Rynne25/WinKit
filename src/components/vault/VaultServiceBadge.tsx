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
    softBg: "rgba(66,133,244,0.14)",
    border: "rgba(66,133,244,0.28)",
  },
  github: {
    label: "GitHub",
    color: "#e2e8f0",
    softBg: "rgba(148,163,184,0.14)",
    border: "rgba(148,163,184,0.26)",
  },
  roblox: {
    label: "Roblox",
    color: "#38bdf8",
    softBg: "rgba(56,189,248,0.14)",
    border: "rgba(56,189,248,0.28)",
  },
  discord: {
    label: "Discord",
    color: "#818cf8",
    softBg: "rgba(99,102,241,0.16)",
    border: "rgba(129,140,248,0.32)",
  },
  facebook: {
    label: "Facebook",
    color: "#60a5fa",
    softBg: "rgba(59,130,246,0.15)",
    border: "rgba(96,165,250,0.30)",
  },
  steam: {
    label: "Steam",
    color: "#7dd3fc",
    softBg: "rgba(14,165,233,0.15)",
    border: "rgba(56,189,248,0.28)",
  },
  bank: {
    label: "Ngân hàng",
    color: "#34d399",
    softBg: "rgba(16,185,129,0.15)",
    border: "rgba(52,211,153,0.30)",
  },
  custom: {
    label: "Khác",
    color: "#c084fc",
    softBg: "rgba(168,85,247,0.15)",
    border: "rgba(192,132,252,0.30)",
  },
};

export function hasSessionCookie(account: VaultAccount): boolean {
  return (
    account.customFields.some(
      (f) => f.label === "session_state" && f.value.trim().length > 0
    ) ||
    account.note.includes("⚡Cookie") ||
    account.note.includes("⚡ Cookie")
  );
}

function renderServiceIcon(service: VaultServiceType, iconClass: string): ReactNode {
  switch (service) {
    case "google":
      return (
        <svg viewBox="0 0 24 24" className={iconClass} aria-hidden="true">
          <path
            fill="#EA4335"
            d="M12 10.2v3.9h5.4c-.2 1.2-1.5 3.6-5.4 3.6-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.7 3.1 14.6 2 12 2 6.5 2 2 6.5 2 12s4.5 10 10 10c5.8 0 9.6-4.1 9.6-9.8 0-.7-.1-1.2-.2-1.8H12z"
          />
          <path
            fill="#34A853"
            d="M3.2 7.3l3.2 2.3C7.3 7.4 9.5 6 12 6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.7 3.1 14.6 2 12 2 8.1 2 4.8 4.2 3.2 7.3z"
          />
          <path
            fill="#FBBC05"
            d="M12 22c2.6 0 4.8-.9 6.4-2.4l-3-2.4c-.8.6-1.9 1-3.4 1-2.6 0-4.8-1.7-5.6-4.1l-3.3 2.5C4.8 19.8 8.1 22 12 22z"
          />
          <path
            fill="#4285F4"
            d="M21.6 12.2c0-.7-.1-1.2-.2-1.8H12v3.9h5.4c-.3 1.3-1.1 2.4-2 3l3 2.4c1.8-1.6 3.2-4.1 3.2-7.5z"
          />
        </svg>
      );
    case "github":
      return (
        <svg viewBox="0 0 24 24" className={iconClass} aria-hidden="true">
          <path
            fill="currentColor"
            d="M12 2C6.48 2 2 6.58 2 12.23c0 4.52 2.87 8.35 6.84 9.7.5.09.68-.22.68-.49 0-.24-.01-.88-.01-1.73-2.78.62-3.37-1.37-3.37-1.37-.45-1.18-1.11-1.5-1.11-1.5-.91-.64.07-.63.07-.63 1 .07 1.53 1.06 1.53 1.06.9 1.57 2.35 1.12 2.92.86.09-.67.35-1.12.64-1.38-2.22-.26-4.56-1.14-4.56-5.06 0-1.12.39-2.03 1.03-2.75-.1-.26-.45-1.3.1-2.71 0 0 .84-.27 2.75 1.05A9.3 9.3 0 0 1 12 6.84c.85 0 1.71.12 2.5.34 1.91-1.32 2.75-1.05 2.75-1.05.55 1.41.2 2.45.1 2.71.64.72 1.03 1.63 1.03 2.75 0 3.93-2.34 4.8-4.57 5.05.36.32.68.94.68 1.9 0 1.37-.01 2.48-.01 2.82 0 .27.18.59.69.49A10.24 10.24 0 0 0 22 12.23C22 6.58 17.52 2 12 2z"
          />
        </svg>
      );
    case "roblox":
      return (
        <svg viewBox="0 0 24 24" className={iconClass} aria-hidden="true">
          <path
            fill="currentColor"
            fillRule="evenodd"
            transform="rotate(-14 12 12)"
            d="M4.5 4.5h15v15h-15zM9.8 9.8v4.4h4.4V9.8z"
          />
        </svg>
      );
    case "discord":
      return (
        <svg viewBox="0 0 24 24" className={iconClass} aria-hidden="true">
          <path
            fill="currentColor"
            d="M19.3 6.2a15.3 15.3 0 0 0-3.8-1.2l-.2.4a10.4 10.4 0 0 1 3.3 1.7 12.2 12.2 0 0 0-4.3-1.4 12 12 0 0 0-4.6 0A12.2 12.2 0 0 0 5.4 7.1a10.4 10.4 0 0 1 3.3-1.7l-.2-.4a15.3 15.3 0 0 0-3.8 1.2C2.3 9.8 1.6 13.3 2 16.8a15.5 15.5 0 0 0 4.7 2.4l1-1.6a9.6 9.6 0 0 1-1.6-.8l.4-.3a11 11 0 0 0 11 0l.4.3a9.6 9.6 0 0 1-1.6.8l1 1.6a15.5 15.5 0 0 0 4.7-2.4c.4-4-.7-7.5-2.7-10.6zM9.2 14.6c-.9 0-1.6-.8-1.6-1.8s.7-1.8 1.6-1.8 1.6.8 1.6 1.8-.7 1.8-1.6 1.8zm5.6 0c-.9 0-1.6-.8-1.6-1.8s.7-1.8 1.6-1.8 1.6.8 1.6 1.8-.7 1.8-1.6 1.8z"
          />
        </svg>
      );
    case "facebook":
      return (
        <svg viewBox="0 0 24 24" className={iconClass} aria-hidden="true">
          <path
            fill="currentColor"
            d="M13.5 22v-8.3h2.8l.4-3.2h-3.2V8.4c0-.9.3-1.6 1.6-1.6h1.7V4c-.3 0-1.3-.1-2.5-.1-2.5 0-4.2 1.5-4.2 4.3v2.3H7.3v3.2h2.8V22h3.4z"
          />
        </svg>
      );
    case "steam":
      return (
        <svg viewBox="0 0 24 24" className={iconClass} aria-hidden="true">
          <path
            fill="currentColor"
            d="M12 2a10 10 0 0 0-9.9 8.6l5.4 2.2a3.3 3.3 0 0 1 1.8-.5l2.5-3.6a4.4 4.4 0 1 1 4.4 4.4h-.1l-3.6 2.6a3.3 3.3 0 0 1-6.5.9l-3.8-1.6A10 10 0 1 0 12 2zm3.7 7.1a2.6 2.6 0 1 0 0-5.2 2.6 2.6 0 0 0 0 5.2zm-7.1 7.6a2.1 2.1 0 1 0 4.2 0 2.1 2.1 0 0 0-4.2 0z"
          />
        </svg>
      );
    case "bank":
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
          <path d="M3 10h18M5 10v8M10 10v8M14 10v8M19 10v8M2 20h20M12 3l9 5H3z" />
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
      style={{
        backgroundColor: meta.softBg,
        border: `1px solid ${meta.border}`,
        color: meta.color,
      }}
    >
      {renderServiceIcon(service, iconClass)}
    </span>
  );
}
