import { useCallback, useState } from "react";
import { tauriClient } from "../services/tauriClient";
import type { CatalogBundle } from "../types/contracts";

export function useCatalog() {
  const [catalog, setCatalog] = useState<CatalogBundle | null>(null);
  const [installedApps, setInstalledApps] = useState<Record<string, boolean>>({});
  const [tweakStates, setTweakStates] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusLoading, setStatusLoading] = useState(false);

  const refreshStatuses = useCallback(async (bundle: CatalogBundle) => {
    setStatusLoading(true);
    try {
      const [appsMap, tweaksMap] = await Promise.allSettled([
        tauriClient.getInstalledAppsStatus(bundle.apps),
        tauriClient.getTweakStates(bundle.tweaks),
      ]);
      if (appsMap.status === "fulfilled") {
        setInstalledApps(appsMap.value);
      }
      if (tweaksMap.status === "fulfilled") {
        setTweakStates(tweaksMap.value);
      }
    } finally {
      setStatusLoading(false);
    }
  }, []);

  const loadCatalog = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const bundle = await tauriClient.fetchCatalog();
      setCatalog(bundle);
      void refreshStatuses(bundle);
      return bundle;
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Không thể tải danh mục trực tuyến. Vui lòng kiểm tra kết nối mạng."
      );
      return null;
    } finally {
      setLoading(false);
    }
  }, [refreshStatuses]);

  return {
    catalog,
    installedApps,
    tweakStates,
    loading,
    statusLoading,
    error,
    loadCatalog,
    refreshStatuses,
    setInstalledApps,
    setTweakStates,
  };
}
