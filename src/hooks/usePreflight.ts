import { useCallback, useEffect, useState } from "react";
import { tauriClient } from "../services/tauriClient";
import type { ActionResult, AppConfig, PreflightReport } from "../types/contracts";

export function usePreflight() {
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [report, setReport] = useState<PreflightReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [installingWinget, setInstallingWinget] = useState(false);
  const [wingetActionMessage, setWingetActionMessage] = useState<ActionResult | null>(null);

  const runCheck = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [cfg, pre] = await Promise.all([
        tauriClient.getConfig(),
        tauriClient.checkPreflight(),
      ]);
      setConfig(cfg);
      setReport(pre);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể kiểm tra môi trường hệ thống.");
    } finally {
      setLoading(false);
    }
  }, []);

  const triggerInstallWinget = useCallback(async () => {
    setInstallingWinget(true);
    setWingetActionMessage(null);
    try {
      const res = await tauriClient.installWinget();
      setWingetActionMessage(res);
      if (res.success) {
        await runCheck();
      }
    } catch (err) {
      setWingetActionMessage({
        success: false,
        message: err instanceof Error ? err.message : "Không thể tự động cài đặt Winget.",
      });
    } finally {
      setInstallingWinget(false);
    }
  }, [runCheck]);

  useEffect(() => {
    void runCheck();
  }, [runCheck]);

  return {
    config,
    report,
    loading,
    error,
    installingWinget,
    wingetActionMessage,
    recheck: runCheck,
    installWinget: triggerInstallWinget,
  };
}
