import { useEffect, useState } from "react";
import { Minus, Square, Copy, X } from "lucide-react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { isTauriRuntime } from "../services/tauriClient";

interface TitleBarProps {
  appName: string;
  version?: string;
}

export function TitleBar({ appName, version }: TitleBarProps) {
  const [isMaximized, setIsMaximized] = useState(false);
  const inTauri = isTauriRuntime();

  useEffect(() => {
    if (!inTauri) return;
    const win = getCurrentWindow();
    let mounted = true;
    win.isMaximized().then((m) => {
      if (mounted) setIsMaximized(m);
    });
    const unlistenPromise = win.onResized(async () => {
      const m = await win.isMaximized();
      if (mounted) setIsMaximized(m);
    });
    return () => {
      mounted = false;
      void unlistenPromise.then((u) => u());
    };
  }, [inTauri]);

  const handleMinimize = () => {
    if (!inTauri) return;
    void getCurrentWindow().minimize();
  };

  const handleToggleMaximize = () => {
    if (!inTauri) return;
    void getCurrentWindow().toggleMaximize();
  };

  const handleClose = () => {
    if (!inTauri) return;
    void getCurrentWindow().close();
  };

  return (
    <header
      className="winkit-titlebar"
      style={{ boxShadow: "inset 0 -1px 0 var(--border-subtle)" }}
      data-tauri-drag-region
    >
      <div
        className="flex items-center gap-2 min-w-0 select-none"
        data-tauri-drag-region
      >
        <span
          aria-hidden="true"
          className="inline-flex h-[18px] w-[18px] items-center justify-center rounded-[5px] border border-[var(--border-strong)] bg-[var(--accent-soft)]"
          style={{ boxShadow: "inset 0 1px 0 var(--border-specular)" }}
          data-tauri-drag-region
        >
          <svg
            width="10"
            height="10"
            viewBox="0 0 12 12"
            fill="none"
            className="text-[var(--text-primary)]"
          >
            <rect x="1" y="1" width="4.2" height="4.2" rx="1" fill="currentColor" />
            <rect x="6.8" y="1" width="4.2" height="4.2" rx="1" fill="currentColor" fillOpacity="0.55" />
            <rect x="1" y="6.8" width="4.2" height="4.2" rx="1" fill="currentColor" fillOpacity="0.55" />
            <rect x="6.8" y="6.8" width="4.2" height="4.2" rx="1" fill="currentColor" />
          </svg>
        </span>
        <span
          className="text-[12px] font-semibold tracking-tight text-[var(--text-primary)]"
          data-tauri-drag-region
        >
          {appName}
        </span>
        {version ? (
          <span
            className="text-[10.5px] font-medium px-1.5 py-[1px] rounded-full text-[var(--text-tertiary)] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] tabular-nums"
            data-tauri-drag-region
          >
            v{version}
          </span>
        ) : null}
      </div>

      <div className="flex items-center h-full">
        <button
          type="button"
          onClick={handleMinimize}
          className="winkit-titlebar-btn"
          aria-label="Thu nhỏ"
          title="Thu nhỏ"
        >
          <Minus className="h-3.5 w-3.5" strokeWidth={1.75} />
        </button>
        <button
          type="button"
          onClick={handleToggleMaximize}
          className="winkit-titlebar-btn"
          aria-label={isMaximized ? "Khôi phục kích thước" : "Phóng to"}
          title={isMaximized ? "Khôi phục kích thước" : "Phóng to"}
        >
          {isMaximized ? (
            <Copy className="h-3 w-3" strokeWidth={1.75} />
          ) : (
            <Square className="h-3 w-3" strokeWidth={1.75} />
          )}
        </button>
        <button
          type="button"
          onClick={handleClose}
          className="winkit-titlebar-btn winkit-titlebar-btn--close"
          aria-label="Đóng"
          title="Đóng"
        >
          <X className="h-3.5 w-3.5" strokeWidth={1.75} />
        </button>
      </div>
    </header>
  );
}
