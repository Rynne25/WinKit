import { useCallback, useState } from "react";

export function useSelection(initialIds: string[] = []) {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set(initialIds));

  const toggle = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }, []);

  const selectMany = useCallback((ids: string[]) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const id of ids) {
        next.add(id);
      }
      return next;
    });
  }, []);

  const deselectMany = useCallback((ids: string[]) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const id of ids) {
        next.delete(id);
      }
      return next;
    });
  }, []);

  const replace = useCallback((ids: string[]) => {
    setSelectedIds(new Set(ids));
  }, []);

  const clear = useCallback(() => {
    setSelectedIds(new Set());
  }, []);

  const has = useCallback((id: string) => selectedIds.has(id), [selectedIds]);

  return {
    selectedIds,
    count: selectedIds.size,
    has,
    toggle,
    selectMany,
    deselectMany,
    replace,
    clear,
  };
}
