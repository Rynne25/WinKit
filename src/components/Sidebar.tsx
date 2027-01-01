import { motion, useReducedMotion } from "framer-motion";
import {
  LayoutDashboard,
  Package,
  SlidersHorizontal,
  Cpu,
  Wrench,
  Layers,
  ShieldCheck,
  History,
  Activity,
} from "lucide-react";
import type { NavPageId } from "../types/contracts";

interface SidebarProps {
  activePage: NavPageId;
  onSelectPage: (page: NavPageId) => void;
  runningJobsCount: number;
  errorJobsCount?: number;
  totalJobsCount?: number;
  jobsOpen?: boolean;
  onOpenJobs: () => void;
  catalogVersion?: string;
}

const NAV_ITEMS: { id: NavPageId; label: string; icon: typeof LayoutDashboard }[] = [
  { id: "overview", label: "Tổng quan", icon: LayoutDashboard },
  { id: "apps", label: "Phần mềm", icon: Package },
  { id: "tweaks", label: "Tối ưu", icon: SlidersHorizontal },
  { id: "runtimes", label: "Runtime & Driver", icon: Cpu },
  { id: "tools", label: "Công cụ", icon: Wrench },
  { id: "presets", label: "Preset", icon: Layers },
  { id: "vault", label: "2FA Vault", icon: ShieldCheck },
  { id: "history", label: "Lịch sử", icon: History },
];

export function Sidebar({
  activePage,
  onSelectPage,
  runningJobsCount,
  errorJobsCount = 0,
  totalJobsCount = 0,
  jobsOpen = false,
  onOpenJobs,
  catalogVersion,
}: SidebarProps) {
  const reduceMotion = useReducedMotion();

  return (
    <aside className="winkit-sidebar" aria-label="Điều hướng chính">
      <nav className="flex flex-col gap-0.5 flex-1">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activePage === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectPage(item.id)}
              className={`nav-item relative overflow-hidden ${active ? "nav-item--active !bg-transparent !border-transparent" : ""}`}
              aria-current={active ? "page" : undefined}
            >
              {active ? (
                <motion.span
                  layoutId="sidebar-active-pill"
                  aria-hidden="true"
                  transition={
                    reduceMotion
                      ? { duration: 0.01 }
                      : { type: "spring", stiffness: 520, damping: 38, mass: 0.8 }
                  }
                  className="pointer-events-none absolute inset-0 rounded-[var(--radius-sm)] border border-[var(--border-strong)]"
                  style={{
                    background: "var(--accent-soft)",
                    boxShadow: "inset 0 1px 0 var(--border-specular)",
                  }}
                />
              ) : null}
              <Icon
                className={`relative z-10 h-4 w-4 shrink-0 transition-transform duration-150 ${
                  active ? "text-[var(--text-primary)] scale-[1.04]" : "text-[var(--text-tertiary)]"
                }`}
                strokeWidth={active ? 2.1 : 1.75}
                aria-hidden="true"
              />
              <span className="relative z-10 truncate">{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="pt-2.5 mt-2.5 border-t border-[var(--border-subtle)] flex flex-col gap-1.5">
        <button
          type="button"
          onClick={onOpenJobs}
          className={`nav-item justify-between ${jobsOpen ? "nav-item--active" : ""}`}
          title={jobsOpen ? "Thu gọn hộp tiến trình" : "Mở hộp tiến trình"}
          aria-expanded={jobsOpen}
        >
          <span className="flex items-center gap-2.5 min-w-0">
            <Activity
              className={`h-4 w-4 shrink-0 ${
                runningJobsCount > 0 || jobsOpen ? "text-[var(--text-primary)]" : "text-[var(--text-tertiary)]"
              }`}
              strokeWidth={runningJobsCount > 0 || jobsOpen ? 2 : 1.75}
              aria-hidden="true"
            />
            <span className="truncate">Tiến trình</span>
          </span>
          {runningJobsCount > 0 ? (
            <span className="tabular-nums text-[11px] font-semibold px-1.5 py-0.5 rounded-full bg-[var(--accent-bg)] text-[var(--accent-fg)]">
              {runningJobsCount}
            </span>
          ) : errorJobsCount > 0 ? (
            <span
              className="tabular-nums text-[11px] font-semibold px-1.5 py-0.5 rounded-full"
              style={{
                backgroundColor: "var(--status-error-bg)",
                color: "var(--status-error-fg)",
              }}
            >
              {errorJobsCount}
            </span>
          ) : totalJobsCount > 0 ? (
            <span className="tabular-nums text-[11px] font-medium px-1.5 py-0.5 rounded-full bg-[var(--surface-subtle)] text-[var(--text-secondary)]">
              {totalJobsCount}
            </span>
          ) : null}
        </button>

        {catalogVersion ? (
          <div className="px-2.5 py-0.5 text-[11px] text-[var(--text-tertiary)] flex items-center justify-between">
            <span>Danh mục</span>
            <span className="tabular-nums">v{catalogVersion}</span>
          </div>
        ) : null}
      </div>
    </aside>
  );
}
