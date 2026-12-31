import { useMemo, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Check, Loader2, RotateCw, SlidersHorizontal } from "lucide-react";
import type { TweakItem, TweakRisk } from "../types/contracts";
import { GlassCard } from "../components/GlassCard";
import { SearchBar } from "../components/SearchBar";
import { StatusBadge, type BadgeTone } from "../components/StatusBadge";
import { EmptyState } from "../components/EmptyState";

interface TweaksPageProps {
  tweaks: TweakItem[];
  appliedMap: Record<string, boolean>;
  selectedIds: Set<string>;
  onToggleSelect: (id: string) => void;
  onSelectSafe: (ids: string[]) => void;
  onClearSelection: () => void;
  onRequestApply: (items: TweakItem[]) => void;
  applying: boolean;
}

const ALL_CATEGORY = "Tất cả";

const RISK_META: Record<TweakRisk, { tone: BadgeTone; label: string; dot: string }> = {
  safe: { tone: "success", label: "An toàn", dot: "var(--status-success-dot)" },
  advanced: { tone: "warning", label: "Nâng cao", dot: "var(--status-warning-dot)" },
  caution: { tone: "error", label: "Thận trọng", dot: "var(--status-error-dot)" },
};

function shortCue(text: string): string {
  return text.split(/[.,;]/)[0]?.trim() ?? text.trim();
}

// Beginner-friendly view: strictly exposes name, short cue, category, risk dot, and reboot icon only.
export function TweaksPage({
  tweaks,
  appliedMap,
  selectedIds,
  onToggleSelect,
  onSelectSafe,
  onClearSelection,
  onRequestApply,
  applying,
}: TweaksPageProps) {
  const reduceMotion = useReducedMotion();
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState(ALL_CATEGORY);

  const categories = useMemo(() => {
    const uniq = Array.from(new Set(tweaks.map((t) => t.category)));
    return [ALL_CATEGORY, ...uniq];
  }, [tweaks]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tweaks.filter((tweak) => {
      const catMatch = category === ALL_CATEGORY || tweak.category === category;
      if (!catMatch) return false;
      if (!q) return true;
      return (
        tweak.name.toLowerCase().includes(q) ||
        tweak.summary.toLowerCase().includes(q) ||
        tweak.category.toLowerCase().includes(q)
      );
    });
  }, [tweaks, category, search]);

  const selectedItems = useMemo(
    () => tweaks.filter((t) => selectedIds.has(t.id)),
    [tweaks, selectedIds]
  );

  const appliedCount = useMemo(
    () => tweaks.filter((t) => appliedMap[t.id]).length,
    [tweaks, appliedMap]
  );

  const handleSelectSafeVisible = () => {
    const safeIds = filtered
      .filter((t) => t.risk === "safe" && !appliedMap[t.id])
      .map((t) => t.id);
    onSelectSafe(safeIds);
  };

  return (
    <div className="w-full max-w-[1680px] mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <h1 className="text-[28px] leading-tight font-semibold tracking-tight">Tối ưu</h1>
          <span className="text-[12.5px] font-medium tabular-nums px-2.5 py-0.5 rounded-full bg-[var(--surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">
            Bật {appliedCount}/{tweaks.length}
          </span>
        </div>

        <SearchBar
          value={search}
          onChange={setSearch}
          placeholder="Tìm mục tối ưu..."
          className="w-full sm:w-72"
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1" role="tablist" aria-label="Nhóm tối ưu">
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
                    layoutId="tweaks-filter-pill"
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
            onClick={handleSelectSafeVisible}
          >
            Chọn an toàn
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
          icon={SlidersHorizontal}
          title="Không có kết quả"
          description="Thử từ khóa khác hoặc chọn nhóm khác."
        />
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-3 items-stretch">
          {filtered.map((tweak) => {
            const selected = selectedIds.has(tweak.id);
            const applied = Boolean(appliedMap[tweak.id]);
            const riskMeta = RISK_META[tweak.risk];

            return (
              <GlassCard
                key={tweak.id}
                interactive
                selected={selected}
                role="checkbox"
                aria-checked={selected}
                tabIndex={0}
                onClick={() => onToggleSelect(tweak.id)}
                onKeyDown={(e) => {
                  if (e.key === " " || e.key === "Enter") {
                    e.preventDefault();
                    onToggleSelect(tweak.id);
                  }
                }}
                className="h-full px-4 py-3.5 flex items-center justify-between gap-3.5 select-none"
              >
                <div className="flex items-center gap-3.5 min-w-0 flex-1">
                  <span
                    aria-hidden="true"
                    className="h-[22px] w-10 rounded-full flex items-center p-[2px] shrink-0 transition-[background-color,border-color] duration-150"
                    style={{
                      backgroundColor: selected ? "var(--accent-bg)" : "var(--surface-subtle)",
                      border: `1px solid ${selected ? "var(--accent-bg)" : "var(--border-strong)"}`,
                    }}
                  >
                    <span
                      className="h-4 w-4 rounded-full flex items-center justify-center transition-transform duration-150"
                      style={{
                        backgroundColor: selected ? "var(--accent-fg)" : "var(--text-tertiary)",
                        color: "var(--accent-bg)",
                        transform: selected ? "translateX(18px)" : "translateX(0px)",
                      }}
                    >
                      {selected ? <Check className="h-2.5 w-2.5" strokeWidth={3} /> : null}
                    </span>
                  </span>

                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-[15px] font-semibold truncate">{tweak.name}</span>
                      {applied ? (
                        <StatusBadge tone="success" label="Đang bật" className="!py-0 !px-2 !text-[11px]" />
                      ) : null}
                    </div>
                    <div
                      className="text-[12.5px] leading-snug text-[var(--text-secondary)] line-clamp-2"
                      title={tweak.summary}
                    >
                      {shortCue(tweak.summary)}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {tweak.rebootRequired ? (
                    <span
                      title="Cần khởi động lại"
                      aria-label="Cần khởi động lại"
                      className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-[var(--surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-tertiary)]"
                    >
                      <RotateCw className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </span>
                  ) : null}
                  <span
                    className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11.5px] font-medium bg-[var(--surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-secondary)]"
                  >
                    <span
                      aria-hidden="true"
                      className="h-1.5 w-1.5 rounded-full"
                      style={{ backgroundColor: riskMeta.dot }}
                    />
                    {riskMeta.label}
                  </span>
                </div>
              </GlassCard>
            );
          })}
        </div>
      )}

      <AnimatePresence>
        {selectedItems.length > 0 ? (
          <motion.div
            key="tweaks-action-bar"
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
                  disabled={applying}
                >
                  Hủy
                </button>
                <button
                  type="button"
                  className="btn-primary !h-7.5 !text-[12px]"
                  onClick={() => onRequestApply(selectedItems)}
                  disabled={applying}
                >
                  {applying ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                  <span>{applying ? "Đang áp dụng..." : "Áp dụng"}</span>
                </button>
              </div>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
