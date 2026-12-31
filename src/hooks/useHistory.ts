import { useCallback, useState } from "react";
import { tauriClient } from "../services/tauriClient";
import type { HistoryEntry } from "../types/contracts";

export function useHistory() {
  const [entries, setEntries] = useState<HistoryEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadHistory = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await tauriClient.getHistory();
      setEntries(list);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Không thể đọc lịch sử thao tác đã lưu."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  return {
    entries,
    loading,
    error,
    loadHistory,
  };
}
