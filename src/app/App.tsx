import { useCallback, useEffect, useState } from "react";
import { AnimatePresence, MotionConfig, motion, useReducedMotion } from "framer-motion";
import { Loader2 } from "lucide-react";
import { isPreviewMode, isTauriRuntime, tauriClient } from "../services/tauriClient";
import { usePreflight } from "../hooks/usePreflight";
import { useCatalog } from "../hooks/useCatalog";
import { useJobStream } from "../hooks/useJobStream";
import { useSelection } from "../hooks/useSelection";
import { useHistory } from "../hooks/useHistory";
import { useHardware } from "../hooks/useHardware";
import { useActionRunner, useCustomPresets } from "../hooks/useActionRunner";
import type { NavPageId, PresetItem, TweakItem } from "../types/contracts";
import { TitleBar } from "../components/TitleBar";
import { Sidebar } from "../components/Sidebar";
import { PreflightGate } from "../components/PreflightGate";
import { ProgressDrawer } from "../components/ProgressDrawer";
import { RestorePointModal } from "../components/RestorePointModal";
import { OverviewPage } from "../pages/OverviewPage";
import { AppsPage } from "../pages/AppsPage";
import { TweaksPage } from "../pages/TweaksPage";
import { RuntimesPage } from "../pages/RuntimesPage";
import { ToolsPage } from "../pages/ToolsPage";
import { PresetsPage } from "../pages/PresetsPage";
import { VaultPage } from "../pages/VaultPage";
import { HistoryPage } from "../pages/HistoryPage";

export function App() {
  const reduceMotion = useReducedMotion();
  const inTauri = isTauriRuntime();

  const preflight = usePreflight();
  const catalogState = useCatalog();
  const jobs = useJobStream();
  const historyState = useHistory();
  const hardwareState = useHardware();
  const { customPresets, saveCustomPreset, deleteCustomPreset } = useCustomPresets();

  const appSel = useSelection();
  const tweakSel = useSelection();
  const runtimeSel = useSelection();

  const runner = useActionRunner({
    jobs,
    catalog: catalogState.catalog,
    refreshStatuses: catalogState.refreshStatuses,
    loadHistory: historyState.loadHistory,
    clearApps: appSel.clear,
    clearTweaks: tweakSel.clear,
    clearRuntimes: runtimeSel.clear,
  });

  const [activePage, setActivePage] = useState<NavPageId>(() => {
    try {
      const saved = window.localStorage.getItem("winkit_active_page_v1");
      const validPages: NavPageId[] = [
        "overview",
        "apps",
        "tweaks",
        "runtimes",
        "tools",
        "presets",
        "vault",
        "history",
      ];
      if (saved && validPages.includes(saved as NavPageId)) {
        return saved as NavPageId;
      }
    } catch {
      // Ignore storage access errors in restricted webview contexts.
    }
    return "overview";
  });
  const [allowWithoutWinget, setAllowWithoutWinget] = useState(false);
  const [pendingTweaks, setPendingTweaks] = useState<TweakItem[] | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem("winkit_active_page_v1", activePage);
    } catch {
      // Ignore storage errors.
    }
  }, [activePage]);

  useEffect(() => {
    if (jobs.items.length === 0 && jobs.open) {
      jobs.closeDrawer();
    }
    // Intentionally triggers only on tab change so manual bubble/sidebar clicks when empty still open the popup.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activePage]);

  const handleToggleJobsPopup = useCallback(() => {
    if (jobs.open && !jobs.collapsed) {
      jobs.toggleCollapsed();
    } else {
      jobs.expandDrawer();
    }
  }, [jobs.open, jobs.collapsed, jobs.toggleCollapsed, jobs.expandDrawer]);

  // Preview mode URL params (?page=...&drawer=1&modal=1) are compiled out in production builds.
  useEffect(() => {
    if (!isPreviewMode()) return;
    void import("../services/previewBridge").then(({ previewBridge, getPreviewJobSeed }) => {
      const params = previewBridge.getParams();
      const validPages: NavPageId[] = [
        "overview",
        "apps",
        "tweaks",
        "runtimes",
        "tools",
        "presets",
        "vault",
        "history",
      ];
      if (params.page && validPages.includes(params.page as NavPageId)) {
        setActivePage(params.page as NavPageId);
      }
      if (params.drawer) {
        const seed = getPreviewJobSeed();
        for (const ev of seed) {
          jobs.pushManualEvent(ev);
        }
        jobs.expandDrawer();
      }
      if (params.modal && catalogState.catalog) {
        setPendingTweaks(catalogState.catalog.tweaks.slice(0, 3));
      }
    });
  }, [catalogState.catalog, jobs.expandDrawer]);

  useEffect(() => {
    if (
      preflight.report &&
      preflight.report.osSupported &&
      preflight.report.catalogReachable &&
      !catalogState.catalog &&
      !catalogState.loading &&
      !catalogState.error
    ) {
      void catalogState.loadCatalog();
      void hardwareState.loadHardware();
      void historyState.loadHistory();
    }
  }, [
    preflight.report,
    catalogState.catalog,
    catalogState.loading,
    catalogState.error,
    catalogState.loadCatalog,
    hardwareState.loadHardware,
    historyState.loadHistory,
  ]);

  const handleRetryPreflight = useCallback(() => {
    setAllowWithoutWinget(false);
    void preflight.recheck().then(() => {
      void catalogState.loadCatalog();
    });
  }, [preflight.recheck, catalogState.loadCatalog]);

  const handleRefreshAll = useCallback(() => {
    void catalogState.loadCatalog();
    void hardwareState.loadHardware();
    void historyState.loadHistory();
  }, [catalogState.loadCatalog, hardwareState.loadHardware, historyState.loadHistory]);

  const handleApplyPreset = useCallback(
    (preset: PresetItem) => {
      appSel.replace(preset.appIds);
      tweakSel.replace(preset.tweakIds);
      runtimeSel.replace(preset.runtimeIds);
      setActivePage("apps");
    },
    [appSel.replace, tweakSel.replace, runtimeSel.replace]
  );

  const handleConfirmTweaks = useCallback(
    (createRestorePoint: boolean) => {
      if (!pendingTweaks) return;
      const batch = pendingTweaks;
      setPendingTweaks(null);
      void runner.applyTweaks(batch, createRestorePoint);
    },
    [pendingTweaks, runner.applyTweaks]
  );

  const handleExportPreset = useCallback(async (preset: PresetItem) => {
    const res = await tauriClient.exportPreset(preset);
    if (!res.success) {
      throw new Error(res.message);
    }
    return res.path ? `${res.message} (${res.path})` : res.message;
  }, []);

  const handleImportPreset = useCallback(async (rawJson: string) => {
    return tauriClient.importPreset(rawJson);
  }, []);

  const gatePassed =
    Boolean(preflight.report?.osSupported && preflight.report?.catalogReachable) &&
    (Boolean(preflight.report?.wingetInstalled) || allowWithoutWinget) &&
    !catalogState.error;

  const installedAppsCount = Object.values(catalogState.installedApps).filter(Boolean).length;
  const appliedTweaksCount = Object.values(catalogState.tweakStates).filter(Boolean).length;

  return (
    <MotionConfig reducedMotion="user">
      <div className={`winkit-shell ${inTauri ? "winkit-shell--native" : ""}`}>
        <TitleBar
          appName={preflight.config?.appName || "WinKit"}
          version={preflight.config?.version}
        />

        {!gatePassed ? (
          <PreflightGate
            report={preflight.report}
            loading={preflight.loading}
            error={preflight.error}
            catalogError={catalogState.error}
            catalogLoading={catalogState.loading}
            installingWinget={preflight.installingWinget}
            wingetActionMessage={preflight.wingetActionMessage}
            onRetry={handleRetryPreflight}
            onInstallWinget={() => void preflight.installWinget()}
            onContinueLimited={() => setAllowWithoutWinget(true)}
          />
        ) : !catalogState.catalog ? (
          <div className="flex-1 flex flex-col items-center justify-center gap-3 text-[var(--text-secondary)]">
            <Loader2 className="h-6 w-6 animate-spin" strokeWidth={1.75} />
            <span className="text-[13.5px]">Đang tải danh mục trực tuyến...</span>
          </div>
        ) : (
          <div className="winkit-body">
            <Sidebar
              activePage={activePage}
              onSelectPage={setActivePage}
              runningJobsCount={jobs.runningCount}
              errorJobsCount={jobs.errorCount}
              totalJobsCount={jobs.items.length}
              jobsOpen={jobs.open && !jobs.collapsed}
              onOpenJobs={handleToggleJobsPopup}
              catalogVersion={catalogState.catalog.manifest.version}
            />

            <main className="winkit-main">
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={activePage}
                  initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 10 }}
                  animate={reduceMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
                  exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -6 }}
                  transition={{ duration: 0.22, ease: [0.23, 1, 0.32, 1] }}
                >
                  {activePage === "overview" ? (
                    <OverviewPage
                      report={preflight.report}
                      catalog={catalogState.catalog}
                      hardware={hardwareState.hardware}
                      hardwareLoading={hardwareState.loading}
                      installedAppsCount={installedAppsCount}
                      appliedTweaksCount={appliedTweaksCount}
                      installedAppsMap={catalogState.installedApps}
                      historyEntries={historyState.entries}
                      onRefreshAll={handleRefreshAll}
                      onNavigate={setActivePage}
                      onApplyPreset={handleApplyPreset}
                    />
                  ) : null}

                  {activePage === "apps" ? (
                    <AppsPage
                      apps={catalogState.catalog.apps}
                      installedMap={catalogState.installedApps}
                      selectedIds={appSel.selectedIds}
                      onToggleSelect={appSel.toggle}
                      onSelectMany={appSel.selectMany}
                      onClearSelection={appSel.clear}
                      onInstallSelected={runner.installApps}
                      installing={runner.busyAction === "apps"}
                      wingetAvailable={Boolean(preflight.report?.wingetInstalled)}
                    />
                  ) : null}

                  {activePage === "tweaks" ? (
                    <TweaksPage
                      tweaks={catalogState.catalog.tweaks}
                      appliedMap={catalogState.tweakStates}
                      selectedIds={tweakSel.selectedIds}
                      onToggleSelect={tweakSel.toggle}
                      onSelectSafe={tweakSel.selectMany}
                      onClearSelection={tweakSel.clear}
                      onRequestApply={(items) => setPendingTweaks(items)}
                      onRevertTweak={runner.revertTweak}
                      applying={runner.busyAction === "tweaks"}
                    />
                  ) : null}

                  {activePage === "runtimes" ? (
                    <RuntimesPage
                      runtimes={catalogState.catalog.runtimes}
                      hardware={hardwareState.hardware}
                      hardwareLoading={hardwareState.loading}
                      hardwareError={hardwareState.error}
                      selectedIds={runtimeSel.selectedIds}
                      onToggleSelect={runtimeSel.toggle}
                      onClearSelection={runtimeSel.clear}
                      onRefreshHardware={() => void hardwareState.loadHardware()}
                      onInstallRuntimes={runner.installRuntimes}
                      installing={runner.busyAction === "runtimes"}
                      wingetAvailable={Boolean(preflight.report?.wingetInstalled)}
                    />
                  ) : null}

                  {activePage === "tools" ? (
                    <ToolsPage
                      tools={catalogState.catalog.tools}
                      onRunTool={runner.runTool}
                    />
                  ) : null}

                  {activePage === "presets" ? (
                    <PresetsPage
                      builtInPresets={catalogState.catalog.presets}
                      customPresets={customPresets}
                      currentAppIds={Array.from(appSel.selectedIds)}
                      currentTweakIds={Array.from(tweakSel.selectedIds)}
                      currentRuntimeIds={Array.from(runtimeSel.selectedIds)}
                      onApplyPreset={handleApplyPreset}
                      onSaveCustomPreset={saveCustomPreset}
                      onDeleteCustomPreset={deleteCustomPreset}
                      onExportPreset={handleExportPreset}
                      onImportPreset={handleImportPreset}
                    />
                  ) : null}

                  {activePage === "vault" ? (
                    <VaultPage
                      defaultApiUrl={preflight.config?.vaultApiUrl ?? ""}
                    />
                  ) : null}

                  {activePage === "history" ? (
                    <HistoryPage
                      entries={historyState.entries}
                      tweaks={catalogState.catalog.tweaks}
                      loading={historyState.loading}
                      error={historyState.error}
                      onRefresh={() => void historyState.loadHistory()}
                      onRevertTweak={runner.revertTweak}
                      onCreateRestorePoint={runner.createRestorePoint}
                    />
                  ) : null}
                </motion.div>
              </AnimatePresence>
            </main>

            <ProgressDrawer
              items={jobs.items}
              open={jobs.open}
              collapsed={jobs.collapsed}
              onToggleCollapsed={jobs.toggleCollapsed}
              onOpenBubble={jobs.expandDrawer}
              onClearCompleted={jobs.clearCompleted}
              onClose={jobs.closeDrawer}
              modalOpen={pendingTweaks !== null}
            />
          </div>
        )}

        <RestorePointModal
          open={pendingTweaks !== null}
          count={pendingTweaks?.length ?? 0}
          hasCaution={Boolean(pendingTweaks?.some((t) => t.risk === "caution"))}
          submitting={runner.busyAction === "tweaks"}
          onCancel={() => setPendingTweaks(null)}
          onConfirm={(createRp) => void handleConfirmTweaks(createRp)}
        />
      </div>
    </MotionConfig>
  );
}
