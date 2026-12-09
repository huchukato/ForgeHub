import {
  Camera,
  ChevronDown,
  Copy,
  Download,
  ImageDown,
  Loader2,
  Sparkles,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useT } from "../../i18n";
import { clamp } from "./types";

export type FrameCaptureAction = "save" | "workflow" | "copy" | "download";

interface Props {
  disabled?: boolean;
  busy?: boolean;
  canUseInWorkflow?: boolean;
  onCapture: (action: FrameCaptureAction) => void;
}

export default function FrameCaptureMenu({
  disabled = false,
  busy = false,
  canUseInWorkflow = false,
  onCapture,
}: Props) {
  const t = useT();
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [anchorRect, setAnchorRect] = useState<DOMRect | null>(null);

  useEffect(() => {
    if (!anchorRect) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (menuRef.current?.contains(target) || btnRef.current?.contains(target)) {
        return;
      }
      setAnchorRect(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setAnchorRect(null);
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [anchorRect]);

  const handleSelect = (action: FrameCaptureAction) => {
    setAnchorRect(null);
    onCapture(action);
  };

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        disabled={disabled || busy}
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          setAnchorRect((cur) => (cur ? null : rect));
        }}
        title={t.editorCaptureFrame}
        className="inline-flex items-center gap-1 rounded-lg border border-border bg-bg-elev px-2.5 py-1.5 text-[11px] font-medium text-muted transition-colors hover:border-accent/50 hover:text-text disabled:opacity-40"
      >
        {busy ? <Loader2 size={12} className="animate-spin text-accent" /> : <Camera size={12} />}
        <span className="hidden sm:inline">{t.editorCaptureFrame}</span>
        <ChevronDown size={11} className="opacity-70" />
      </button>

      {anchorRect &&
        createPortal(
          <div
            ref={menuRef}
            style={{
              left: clamp(anchorRect.left, 12, Math.max(12, window.innerWidth - 246)),
              top:
                anchorRect.bottom + 172 > window.innerHeight
                  ? Math.max(12, anchorRect.top - 168)
                  : anchorRect.bottom + 6,
              width: 234,
            }}
            className="fixed z-50 rounded-xl border border-border-strong bg-panel/95 p-1.5 shadow-[var(--shadow-pop)] backdrop-blur-md"
          >
            <button
              type="button"
              onClick={() => handleSelect("save")}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11.5px] font-medium text-text transition-colors hover:bg-panel-hover"
            >
              <ImageDown size={13} className="shrink-0 text-accent" />
              <span className="truncate">{t.editorCaptureSaveFrames}</span>
            </button>

            <button
              type="button"
              disabled={!canUseInWorkflow}
              onClick={() => handleSelect("workflow")}
              title={!canUseInWorkflow ? t.editorWorkflowNoImageSlot : t.editorCaptureUseWorkflow}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11.5px] font-medium text-text transition-colors hover:bg-panel-hover disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Sparkles size={13} className="shrink-0 text-emerald-400" />
              <div className="min-w-0 flex-1">
                <div className="truncate">{t.editorCaptureUseWorkflow}</div>
                {!canUseInWorkflow && (
                  <div className="truncate text-[9.5px] text-faint">
                    {t.editorWorkflowNoImageSlot}
                  </div>
                )}
              </div>
            </button>

            <button
              type="button"
              onClick={() => handleSelect("copy")}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11.5px] font-medium text-text transition-colors hover:bg-panel-hover"
            >
              <Copy size={13} className="shrink-0 text-sky-400" />
              <span className="truncate">{t.editorCaptureCopy}</span>
            </button>

            <button
              type="button"
              onClick={() => handleSelect("download")}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11.5px] font-medium text-text transition-colors hover:bg-panel-hover"
            >
              <Download size={13} className="shrink-0 text-muted" />
              <span className="truncate">{t.editorCaptureDownload}</span>
            </button>
          </div>,
          document.body
        )}
    </>
  );
}
