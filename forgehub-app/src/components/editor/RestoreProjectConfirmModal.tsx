import { AlertTriangle, ListPlus, Replace, Scissors, X } from "lucide-react";
import { useEffect } from "react";
import { createPortal } from "react-dom";
import type { EditorProjectLoadResponse } from "../../api";
import { format, useT } from "../../i18n";
import { formatTimecode } from "./types";

interface Props {
  pending: EditorProjectLoadResponse | null;
  onConfirm: (strategy: "replace" | "append") => void;
  onCancel: () => void;
}

export default function RestoreProjectConfirmModal({ pending, onConfirm, onCancel }: Props) {
  const t = useT();

  useEffect(() => {
    if (!pending) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onCancel();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [pending, onCancel]);

  if (!pending) return null;

  const segCount = pending.project.segments.length;
  const totalDur = pending.project.segments.reduce((acc, s) => {
    const end = typeof s.end_s === "number" ? s.end_s : s.start_s;
    return acc + Math.max(0, end - s.start_s);
  }, 0);

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onClick={onCancel}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{ animation: "fh-fade-up .15s ease-out" }}
        className="w-full max-w-md rounded-2xl border border-border-strong bg-panel p-5 shadow-[var(--shadow-pop)]"
      >
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-[14px] font-bold text-text">
            <Scissors size={16} className="text-accent" />
            <span>{t.editorConfirmRestoreTitle}</span>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="rounded-md p-1 text-muted hover:bg-panel-hover hover:text-text"
          >
            <X size={15} />
          </button>
        </div>

        <p className="text-[12px] leading-relaxed text-muted">
          {format(
            t.editorConfirmRestoreBody,
            pending.name,
            segCount,
            formatTimecode(totalDur)
          )}
        </p>

        {pending.missing_files.length > 0 && (
          <div className="mt-3 flex items-start gap-2 rounded-xl border border-amber-400/40 bg-amber-400/10 p-2.5 text-[11px] text-amber-200">
            <AlertTriangle size={14} className="mt-0.5 shrink-0" />
            <span>
              {format(
                t.editorProjectsMissingWarning,
                pending.missing_files
                  .map((m) => (m.subfolder ? `${m.subfolder}/${m.filename}` : m.filename))
                  .join(", ")
              )}
            </span>
          </div>
        )}

        <div className="mt-5 flex flex-col gap-2">
          <button
            type="button"
            onClick={() => onConfirm("replace")}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-accent/60 bg-accent/20 px-3.5 py-2 text-[12px] font-semibold text-accent-hover transition-colors hover:bg-accent/30"
          >
            <Replace size={14} />
            {t.editorConfirmReplace}
          </button>
          <button
            type="button"
            onClick={() => onConfirm("append")}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-emerald-400/50 bg-emerald-500/15 px-3.5 py-2 text-[12px] font-semibold text-emerald-300 transition-colors hover:bg-emerald-500/25"
          >
            <ListPlus size={14} />
            {t.editorConfirmAppend}
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="w-full rounded-xl border border-border px-3.5 py-1.5 text-[11.5px] font-medium text-muted transition-colors hover:border-border-strong hover:text-text"
          >
            {t.cancel}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
