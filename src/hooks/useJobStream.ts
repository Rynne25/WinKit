import { useCallback, useEffect, useState } from "react";
import { tauriClient } from "../services/tauriClient";
import type { JobProgressEvent } from "../types/contracts";

export interface TrackedJobItem extends JobProgressEvent {
  updatedAt: number;
}

export function useJobStream() {
  const [items, setItems] = useState<TrackedJobItem[]>([]);
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let active = true;

    tauriClient
      .listenJobProgress((event) => {
        if (!active) return;
        setOpen(true);
        setItems((prev) => {
          const idx = prev.findIndex(
            (i) => i.jobId === event.jobId && i.itemId === event.itemId
          );
          const nextItem: TrackedJobItem = { ...event, updatedAt: Date.now() };
          if (idx === -1) {
            return [...prev, nextItem];
          }
          const copy = prev.slice();
          copy[idx] = nextItem;
          return copy;
        });
      })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => {
        // Event listener errors only surface outside Tauri runtime.
      });

    return () => {
      active = false;
      if (unlisten) unlisten();
    };
  }, []);

  const clearCompleted = useCallback(() => {
    setItems((prev) => prev.filter((i) => i.status === "running" || i.status === "pending"));
  }, []);

  const closeDrawer = useCallback(() => {
    setOpen(false);
  }, []);

  const toggleCollapsed = useCallback(() => {
    setCollapsed((v) => !v);
  }, []);

  const expandDrawer = useCallback(() => {
    setOpen(true);
    setCollapsed(false);
  }, []);

  const pushManualEvent = useCallback((event: JobProgressEvent) => {
    setOpen(true);
    setCollapsed(false);
    setItems((prev) => {
      const idx = prev.findIndex(
        (i) => i.jobId === event.jobId && i.itemId === event.itemId
      );
      const nextItem: TrackedJobItem = { ...event, updatedAt: Date.now() };
      if (idx === -1) return [...prev, nextItem];
      const copy = prev.slice();
      copy[idx] = nextItem;
      return copy;
    });
  }, []);

  const runningCount = items.filter(
    (i) => i.status === "running" || i.status === "pending"
  ).length;
  const errorCount = items.filter((i) => i.status === "error").length;

  return {
    items,
    open,
    collapsed,
    runningCount,
    errorCount,
    clearCompleted,
    closeDrawer,
    toggleCollapsed,
    expandDrawer,
    pushManualEvent,
  };
}
