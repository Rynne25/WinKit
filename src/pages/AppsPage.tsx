import { useMemo, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  Check,
  Code2,
  Compass,
  Download,
  FileText,
  Film,
  Gamepad2,
  Loader2,
  Package,
  PackageOpen,
  Wrench,
} from "lucide-react";
import type { AppItem } from "../types/contracts";
import { GlassCard } from "../components/GlassCard";
import { SearchBar } from "../components/SearchBar";
import { StatusBadge } from "../components/StatusBadge";
import { EmptyState } from "../components/EmptyState";

interface AppsPageProps {
  apps: AppItem[];
  installedMap: Record<string, boolean>;
  selectedIds: Set<string>;
  onToggleSelect: (id: string) => void;
  onSelectMany: (ids: string[]) => void;
  onClearSelection: () => void;
  onInstallSelected: (items: AppItem[]) => Promise<void>;
  installing: boolean;
  wingetAvailable: boolean;
}

const ALL_CATEGORY = "Tất cả";

const CATEGORY_ICONS: Record<string, typeof Package> = {
  "Trình duyệt": Compass,
  "Văn phòng": FileText,
  "Lập trình": Code2,
  "Đa phương tiện": Film,
  "Giải trí": Gamepad2,
  "Tiện ích": Wrench,
};

function shortPhrase(text: string): string {
  return text.split(/[.,;]/)[0]?.trim() ?? text.trim();
}

function monogram(name: string): string {
  const parts = name.replace(/[^\p{L}\p{N}\s]/gu, "").trim().split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return name.slice(0, 2).toUpperCase();
}

export function AppsPage({
  apps,
  installedMap,
  selectedIds,
  onToggleSelect,
  onSelectMany,
  onClearSelection,
  onInstallSelected,
  installing,
  wingetAvailable,
}: AppsPageProps) {
  const reduceMotion = useReducedMotion();
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState(ALL_CATEGORY);

  const categories = useMemo(() => {
    const uniq = Array.from(new Set(apps.map((a) => a.category)));
    return [ALL_CATEGORY, ...uniq];
  }, [apps]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return apps.filter((app) => {
      const catMatch = category === ALL_CATEGORY || app.category === category;
      if (!catMatch) return false;
      if (!q) return true;
      return (
        app.name.toLowerCase().includes(q) ||
        app.summary.toLowerCase().includes(q) ||
        app.category.toLowerCase().includes(q)
      );
    });
  }, [apps, category, search]);

  const selectedItems = useMemo(
    () => apps.filter((a) => selectedIds.has(a.id)),
    [apps, selectedIds]
  );

  const installedCount = useMemo(
    () => apps.filter((a) => installedMap[a.id]).length,
    [apps, installedMap]
  );

  const handleSelectVisible = () => {
    onSelectMany(filtered.filter((a) => !installedMap[a.id]).map((a) => a.id));
  };

  return (
    <div className="space-y-4 max-w-6xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <h1 className="text-[22px] font-semibold tracking-tight">Phần mềm</h1>
          <span className="text-[11.5px] tabular-nums px-2 py-0.5 rounded-full bg-[var(--surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">
            {installedCount}/{apps.length}
          </span>
        </div>

        <SearchBar
          value={search}
          onChange={setSearch}
          placeholder="Tìm phần mềm..."
          className="max-w-[260px]"
        />
      </div>

      {!wingetAvailable ? (
        <div
          className="rounded-lg px-3.5 py-2 text-[12.5px]"
          style={{
            backgroundColor: "var(--status-warning-bg)",
            border: "1px solid var(--status-warning-border)",
            color: "var(--status-warning-fg)",
          }}
        >
          Chưa phát hiện Winget. Cài Winget trước khi tự động tải.
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1" role="tablist" aria-label="Nhóm phần mềm">
          {categories.map((cat) => {
            const active = category === cat;
            return (
              <button
                key={cat}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setCategory(cat)}
                className={`filter-pill relative overflow-hidden !border-transparent ${
                  active ? "!bg-transparent !text-[var(--accent-fg)]" : ""
                }`}
              >
                {active ? (
                  <motion.span
                    layoutId="apps-filter-pill"
                    aria-hidden="true"
                    transition={
                      reduceMotion
                        ? { duration: 0.01 }
                        : { type: "spring", stiffness: 540, damping: 38, mass: 0.75 }
                    }
                    className="pointer-events-none absolute inset-0 rounded-[var(--radius-pill)] bg-[var(--accent-bg)]"
                  />
                ) : null}
                <span className="relative z-10">{cat}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1 shrink-0 ml-auto">
          <button
            type="button"
            className="btn-ghost !h-7 !text-[12px]"
            onClick={handleSelectVisible}
            disabled={filtered.length === 0}
          >
            Chọn chưa cài
          </button>
          {selectedIds.size > 0 ? (
            <button
              type="button"
              className="btn-ghost !h-7 !text-[12px]"
              onClick={onClearSelection}
            >
              Bỏ chọn
            </button>
          ) : null}
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={PackageOpen}
          title="Không có kết quả"
          description="Thử từ khóa khác hoặc đặt lại bộ lọc."
          action={
            <button
              type="button"
              className="btn-secondary !h-8 !text-[12.5px]"
              onClick={() => {
                setSearch("");
                setCategory(ALL_CATEGORY);
              }}
            >
              Đặt lại
            </button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {filtered.map((app) => {
            const selected = selectedIds.has(app.id);
            const installed = Boolean(installedMap[app.id]);
            const CatIcon = CATEGORY_ICONS[app.category] || Package;

            return (
              <GlassCard
                key={app.id}
                interactive
                selected={selected}
                role="checkbox"
                aria-checked={selected}
                tabIndex={0}
                onClick={() => onToggleSelect(app.id)}
                onKeyDown={(e) => {
                  if (e.key === " " || e.key === "Enter") {
                    e.preventDefault();
                    onToggleSelect(app.id);
                  }
                }}
                className="p-3.5 flex items-center gap-3 select-none"
              >
                <span
                  aria-hidden="true"
                  className="h-9 w-9 rounded-lg flex items-center justify-center shrink-0 text-[12px] font-semibold tracking-tight bg-[var(--surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
                >
                  {monogram(app.name)}
                </span>

                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="text-[13.5px] font-semibold truncate">{app.name}</span>
                  </div>
                  <div
                    className="text-[11.5px] text-[var(--text-secondary)] truncate"
                    title={app.summary}
                  >
                    {shortPhrase(app.summary)}
                  </div>
                  <div className="flex items-center gap-2 pt-0.5">
                    <span className="inline-flex items-center gap-1 text-[10.5px] text-[var(--text-tertiary)]">
                      <CatIcon className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                      {app.category}
                    </span>
                    {installed ? (
                      <StatusBadge tone="success" label="Đã cài" className="!py-0 !px-1.5 !text-[10.5px]" />
                    ) : null}
                  </div>
                </div>

                <span
                  aria-hidden="true"
                  className="h-5 w-5 rounded-[6px] flex items-center justify-center shrink-0 transition-[background-color,border-color] duration-150"
                  style={{
                    backgroundColor: selected ? "var(--accent-bg)" : "transparent",
                    border: `1px solid ${selected ? "var(--accent-bg)" : "var(--border-strong)"}`,
                    color: "var(--accent-fg)",
                  }}
                >
                  {selected ? <Check className="h-3 w-3" strokeWidth={2.5} /> : null}
                </span>
              </GlassCard>
            );
          })}
        </div>
      )}

      <AnimatePresence>
        {selectedItems.length > 0 ? (
          <motion.div
            key="apps-action-bar"
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 14 }}
            animate={reduceMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 12 }}
            transition={{ duration: 0.18, ease: [0.23, 1, 0.32, 1] }}
            className="sticky bottom-3 z-20 flex justify-center pointer-events-none"
          >
            <div className="pointer-events-auto glass-sheet rounded-xl px-3.5 py-2 flex items-center gap-3.5">
              <span className="text-[12.5px] font-medium tabular-nums">
                Đã chọn {selectedItems.length}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  className="btn-ghost !h-7.5 !text-[12px]"
                  onClick={onClearSelection}
                  disabled={installing}
                >
                  Hủy
                </button>
                <button
                  type="button"
                  className="btn-primary !h-7.5 !text-[12px]"
                  onClick={() => void onInstallSelected(selectedItems)}
                  disabled={installing || !wingetAvailable}
                >
                  {installing ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Download className="h-3.5 w-3.5" strokeWidth={1.75} />
                  )}
                  <span>{installing ? "Đang cài..." : "Cài đặt"}</span>
                </button>
              </div>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
