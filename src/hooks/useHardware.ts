import { useCallback, useState } from "react";
import { tauriClient } from "../services/tauriClient";
import type { HardwareInfo } from "../types/contracts";

export function useHardware() {
  const [hardware, setHardware] = useState<HardwareInfo | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadHardware = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const info = await tauriClient.getDetectedHardware();
      setHardware(info);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Không thể tự động nhận diện thông tin phần cứng."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  return {
    hardware,
    loading,
    error,
    loadHardware,
  };
}
