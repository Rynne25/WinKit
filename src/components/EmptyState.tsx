import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { GlassCard } from "./GlassCard";

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description: string;
  action?: ReactNode;
}

export function EmptyState({ icon: Icon, title, description, action }: EmptyStateProps) {
  return (
    <GlassCard className="p-8 flex flex-col items-center justify-center text-center gap-3">
      <div className="h-10 w-10 rounded-xl flex items-center justify-center bg-[var(--surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">
        <Icon className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
      </div>
      <div className="max-w-md space-y-1">
        <h3 className="text-[15px] font-semibold">{title}</h3>
        <p className="text-[13px] text-[var(--text-secondary)]">{description}</p>
      </div>
      {action ? <div className="mt-1">{action}</div> : null}
    </GlassCard>
  );
}
