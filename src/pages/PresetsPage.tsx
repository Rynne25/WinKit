import { useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Download, Upload, Plus, Layers, Trash2, Check } from "lucide-react";
import type { PresetItem } from "../types/contracts";
import { GlassCard } from "../components/GlassCard";
import { StatusBadge } from "../components/StatusBadge";

interface PresetsPageProps {
  builtInPresets: PresetItem[];
  customPresets: PresetItem[];
  currentAppIds: string[];
  currentTweakIds: string[];
  currentRuntimeIds: string[];
  onApplyPreset: (preset: PresetItem) => void;
  onSaveCustomPreset: (preset: PresetItem) => void;
  onDeleteCustomPreset: (id: string) => void;
  onExportPreset: (preset: PresetItem) => Promise<string>;
  onImportPreset: (rawJson: string) => Promise<PresetItem>;
}

function CountPills({ preset }: { preset: PresetItem }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-[11px] tabular-nums text-[var(--text-secondary)]">
      <span className="px-1.5 py-0.5 rounded-md bg-[var(--surface-subtle)] border border-[var(--border-subtle)]">
        {preset.appIds.length} App
      </span>
      <span className="px-1.5 py-0.5 rounded-md bg-[var(--surface-subtle)] border border-[var(--border-subtle)]">
        {preset.tweakIds.length} Tối ưu
      </span>
      <span className="px-1.5 py-0.5 rounded-md bg-[var(--surface-subtle)] border border-[var(--border-subtle)]">
        {preset.runtimeIds.length} RT
      </span>
    </div>
  );
}

export function PresetsPage({
  builtInPresets,
  customPresets,
  currentAppIds,
  currentTweakIds,
  currentRuntimeIds,
  onApplyPreset,
  onSaveCustomPreset,
  onDeleteCustomPreset,
  onExportPreset,
  onImportPreset,
}: PresetsPageProps) {
  const reduceMotion = useReducedMotion();
  const [newName, setNewName] = useState("");
  const [newSummary, setNewSummary] = useState("");
  const [importText, setImportText] = useState("");
  const [showImport, setShowImport] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const totalCurrent = currentAppIds.length + currentTweakIds.length + currentRuntimeIds.length;

  const handleSaveCurrent = () => {
    const trimmed = newName.trim();
    if (!trimmed) {
      setFeedback({ ok: false, text: "Vui lòng nhập tên preset." });
      return;
    }
    const preset: PresetItem = {
      id: `custom-${Date.now()}`,
      name: trimmed,
      summary: newSummary.trim() || "Preset tùy chỉnh.",
      appIds: [...currentAppIds],
      tweakIds: [...currentTweakIds],
      runtimeIds: [...currentRuntimeIds],
    };
    onSaveCustomPreset(preset);
    setNewName("");
    setNewSummary("");
    setFeedback({ ok: true, text: `Đã lưu "${preset.name}".` });
  };

  const handleExport = async (preset: PresetItem) => {
    try {
      const msg = await onExportPreset(preset);
      setFeedback({ ok: true, text: msg });
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof Error ? err.message : "Không thể xuất JSON.",
      });
    }
  };

  const handleImport = async () => {
    if (!importText.trim()) {
      setFeedback({ ok: false, text: "Hãy dán JSON trước khi nhập." });
      return;
    }
    try {
      const imported = await onImportPreset(importText.trim());
      onSaveCustomPreset(imported);
      setImportText("");
      setShowImport(false);
      setFeedback({ ok: true, text: `Đã nhập "${imported.name}".` });
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof Error ? err.message : "JSON không hợp lệ.",
      });
    }
  };

  return (
    <div className="w-full max-w-[1680px] mx-auto space-y-6">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-[28px] leading-tight font-semibold tracking-tight">Preset</h1>
        <button
          type="button"
          className="btn-secondary shrink-0"
          onClick={() => setShowImport((v) => !v)}
        >
          <Upload className="h-3.5 w-3.5" strokeWidth={1.75} />
          <span>Nhập JSON</span>
        </button>
      </div>

      {feedback ? (
        <div
          className="rounded-lg px-3.5 py-2 text-[12.5px]"
          style={{
            backgroundColor: feedback.ok
              ? "var(--status-success-bg)"
              : "var(--status-error-bg)",
            border: `1px solid ${
              feedback.ok ? "var(--status-success-border)" : "var(--status-error-border)"
            }`,
            color: feedback.ok ? "var(--status-success-fg)" : "var(--status-error-fg)",
          }}
        >
          {feedback.text}
        </div>
      ) : null}

      <AnimatePresence initial={false}>
        {showImport ? (
          <motion.div
            key="preset-import-panel"
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, height: 0 }}
            animate={reduceMotion ? { opacity: 1 } : { opacity: 1, height: "auto" }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, height: 0 }}
            transition={{ duration: 0.18, ease: [0.23, 1, 0.32, 1] }}
            className="overflow-hidden"
          >
            <GlassCard className="p-4 space-y-2.5">
              <div className="text-[13px] font-semibold">Dán nội dung JSON</div>
              <textarea
                value={importText}
                onChange={(e) => setImportText(e.target.value)}
                rows={4}
                placeholder='{"id":"my-preset","name":"Của tôi","summary":"...","appIds":[],"tweakIds":[],"runtimeIds":[]}'
                className="glass-input !h-auto py-2 font-mono text-[12px] resize-y"
              />
              <div className="flex items-center justify-end gap-1.5">
                <button type="button" className="btn-ghost !h-8" onClick={() => setShowImport(false)}>
                  Đóng
                </button>
                <button type="button" className="btn-primary !h-8" onClick={() => void handleImport()}>
                  <Check className="h-3.5 w-3.5" strokeWidth={1.75} />
                  <span>Nhập</span>
                </button>
              </div>
            </GlassCard>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {/* Compact save current selection bar */}
      <GlassCard className="p-3.5 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[13px] font-semibold">Lưu lựa chọn hiện tại</span>
          <span className="text-[11px] text-[var(--text-tertiary)] tabular-nums">
            {currentAppIds.length} App · {currentTweakIds.length} Tối ưu · {currentRuntimeIds.length} RT
          </span>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Tên preset"
            className="glass-input !h-8.5 !text-[12.5px] sm:flex-1"
          />
          <input
            type="text"
            value={newSummary}
            onChange={(e) => setNewSummary(e.target.value)}
            placeholder="Ghi chú ngắn"
            className="glass-input !h-8.5 !text-[12.5px] sm:flex-1"
          />
          <button
            type="button"
            className="btn-primary !h-8.5 !px-3.5 !text-[12.5px] shrink-0"
            onClick={handleSaveCurrent}
            disabled={totalCurrent === 0}
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span>Lưu</span>
          </button>
        </div>
      </GlassCard>

      {/* Built-in presets */}
      <section className="space-y-3">
        <h2 className="text-[15px] font-semibold text-[var(--text-secondary)]">Mặc định</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3.5 items-stretch">
          {builtInPresets.map((preset) => (
            <GlassCard key={preset.id} className="h-full p-4 flex flex-col justify-between gap-3.5">
              <div className="space-y-1.5 min-w-0">
                <div className="flex items-start justify-between gap-2">
                  <div className="text-[15px] font-semibold truncate">{preset.name}</div>
                  <StatusBadge
                    tone="neutral"
                    label="Gốc"
                    withDot={false}
                    className="!py-0 !px-2 !text-[11px] shrink-0"
                  />
                </div>
                {preset.summary ? (
                  <p className="text-[12.5px] leading-snug text-[var(--text-secondary)] line-clamp-2" title={preset.summary}>
                    {preset.summary}
                  </p>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-subtle)]">
                <CountPills preset={preset} />
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    className="btn-ghost !h-8 !w-8 !p-0"
                    onClick={() => void handleExport(preset)}
                    aria-label={`Xuất ${preset.name}`}
                    title="Xuất JSON"
                  >
                    <Download className="h-3.5 w-3.5" strokeWidth={1.75} />
                  </button>
                  <button
                    type="button"
                    className="btn-secondary !h-8 !px-3 !text-[12.5px]"
                    onClick={() => onApplyPreset(preset)}
                  >
                    Áp dụng
                  </button>
                </div>
              </div>
            </GlassCard>
          ))}
        </div>
      </section>

      {/* Custom presets */}
      <section className="space-y-3">
        <h2 className="text-[15px] font-semibold text-[var(--text-secondary)]">Tùy chỉnh</h2>
        {customPresets.length === 0 ? (
          <GlassCard className="p-4 flex items-center gap-2.5 text-[13px] text-[var(--text-tertiary)]">
            <Layers className="h-4 w-4 shrink-0" strokeWidth={1.75} />
            <span>Chưa có preset tùy chỉnh.</span>
          </GlassCard>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3.5 items-stretch">
            {customPresets.map((preset) => (
              <GlassCard key={preset.id} className="h-full p-4 flex flex-col justify-between gap-3.5">
                <div className="space-y-1 min-w-0">
                  <div className="text-[15px] font-semibold truncate">{preset.name}</div>
                  {preset.summary ? (
                    <p className="text-[12.5px] leading-snug text-[var(--text-secondary)] line-clamp-2" title={preset.summary}>
                      {preset.summary}
                    </p>
                  ) : null}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-subtle)]">
                  <CountPills preset={preset} />
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      className="btn-ghost !h-8 !w-8 !p-0"
                      onClick={() => onDeleteCustomPreset(preset.id)}
                      aria-label={`Xóa preset ${preset.name}`}
                      title="Xóa"
                    >
                      <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </button>
                    <button
                      type="button"
                      className="btn-ghost !h-8 !w-8 !p-0"
                      onClick={() => void handleExport(preset)}
                      aria-label={`Xuất ${preset.name}`}
                      title="Xuất JSON"
                    >
                      <Download className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </button>
                    <button
                      type="button"
                      className="btn-secondary !h-8 !px-3 !text-[12.5px]"
                      onClick={() => onApplyPreset(preset)}
                    >
                      Áp dụng
                    </button>
                  </div>
                </div>
              </GlassCard>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
