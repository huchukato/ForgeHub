import clsx from "clsx";
import {
  FileAudio,
  Loader2,
  Music,
  Repeat,
  Upload,
  Volume2,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { ForgeHubClient, OutputFile } from "../../api";
import { isAudioFile } from "../OutputThumb";
import { useT } from "../../i18n";
import {
  clamp,
  createAudioTrackFromOutput,
  createAudioTrackFromUpload,
  type EditorAudioTrack,
  formatTimecode,
} from "./types";

interface Props {
  client: ForgeHubClient;
  audioTrack: EditorAudioTrack | null;
  onChange: (next: EditorAudioTrack | null) => void;
  disabledByFormat?: boolean;
}

const DUCK_PRESETS = [
  { val: 0, label: "0%" },
  { val: 0.35, label: "35%" },
  { val: 1, label: "100%" },
] as const;

export default function AudioTrackPanel({
  client,
  audioTrack,
  onChange,
  disabledByFormat = false,
}: Props) {
  const t = useT();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [loadingAudioList, setLoadingAudioList] = useState(false);
  const [audioItems, setAudioItems] = useState<OutputFile[]>([]);
  const [uploading, setUploading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    if (!pickerOpen) return;
    let cancelled = false;
    setLoadingAudioList(true);
    setErrorMsg("");
    client
      .listOutputs()
      .then((items) => {
        if (!cancelled)
          setAudioItems(
            items
              .filter((o) => isAudioFile(o.filename))
              .sort((a, b) => (b.mtime ?? 0) - (a.mtime ?? 0))
              .slice(0, 60)
          );
      })
      .catch((err) => {
        if (!cancelled) setErrorMsg(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (!cancelled) setLoadingAudioList(false);
      });
    return () => {
      cancelled = true;
    };
  }, [pickerOpen, client]);

  useEffect(() => {
    if (!pickerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPickerOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pickerOpen]);

  async function selectFromLibrary(item: OutputFile) {
    setPickerOpen(false);
    let dur = item.duration_s && item.duration_s > 0 ? item.duration_s : 0;
    if (dur <= 0) {
      try {
        const res = await client.probeVideos([
          { filename: item.filename, subfolder: item.subfolder || "", file_type: "output" },
        ]);
        const probed = res.items?.[0];
        if (probed && !probed.error && probed.duration_s > 0) {
          dur = probed.duration_s;
        }
      } catch {
        /* ignore */
      }
    }
    onChange(createAudioTrackFromOutput(item, dur));
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || uploading) return;
    setUploading(true);
    setErrorMsg("");
    try {
      const up = await client.uploadImage(file);
      let dur = 0;
      try {
        const probed = await client.probeVideos([
          { filename: up.filename, subfolder: "", file_type: "input" },
        ]);
        const first = probed.items?.[0];
        if (first && !first.error && first.duration_s > 0) {
          dur = first.duration_s;
        }
      } catch {
        /* ignore */
      }
      onChange(createAudioTrackFromUpload(up.filename, client.abs(up.url), dur));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setUploading(false);
    }
  }

  const updateTrack = (patch: Partial<EditorAudioTrack>) => {
    if (!audioTrack) return;
    onChange({ ...audioTrack, ...patch });
  };

  return (
    <div
      className={clsx(
        "border-t border-border bg-bg-elev/70 px-4 py-2.5",
        disabledByFormat && "opacity-60"
      )}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="audio/*,.mp3,.wav,.ogg,.flac,.m4a,.aac"
        onChange={(e) => void handleFileUpload(e)}
        className="hidden"
      />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Music size={13} className="shrink-0 text-accent" />
          <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted">
            {t.editorAudioTrackTitle}
          </span>
          {audioTrack && (
            <>
              <span
                className="max-w-[200px] truncate rounded border border-accent/40 bg-accent/15 px-2 py-0.5 font-mono text-[10.5px] text-accent-hover"
                title={audioTrack.filename}
              >
                {audioTrack.filename}
              </span>
              {audioTrack.durationS > 0 && (
                <span className="font-mono text-[10px] tabular-nums text-faint">
                  {formatTimecode(audioTrack.durationS)}
                </span>
              )}
            </>
          )}
          {disabledByFormat && (
            <span className="rounded border border-amber-400/40 bg-amber-400/10 px-2 py-0.5 text-[10px] text-amber-200">
              {t.editorAudioDisabledGifHint}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={uploading}
            onClick={() => setPickerOpen(true)}
            className="inline-flex items-center gap-1 rounded-lg border border-border bg-panel px-2.5 py-1 text-[10.5px] font-medium text-text transition-colors hover:border-accent/50 hover:text-accent-hover disabled:opacity-50"
          >
            <FileAudio size={12} />
            <span>{t.editorAudioPickOutputs}</span>
          </button>
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1 rounded-lg border border-border bg-panel px-2.5 py-1 text-[10.5px] font-medium text-text transition-colors hover:border-accent/50 hover:text-accent-hover disabled:opacity-50"
          >
            {uploading ? <Loader2 size={12} className="animate-spin" /> : <Upload size={12} />}
            <span>{t.editorAudioUpload}</span>
          </button>
          {audioTrack && (
            <button
              type="button"
              onClick={() => onChange(null)}
              title={t.delete}
              className="rounded-lg border border-border bg-panel p-1 text-muted transition-colors hover:border-danger/50 hover:text-danger"
            >
              <X size={12} />
            </button>
          )}
        </div>
      </div>

      {errorMsg && (
        <div className="mt-1.5 text-[10.5px] text-danger">{errorMsg}</div>
      )}

      {audioTrack && (
        <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-border bg-panel/60 px-3 py-2 text-[10.5px]">
          {/* Audio Volume */}
          <div className="flex items-center gap-2">
            <Volume2 size={12} className="text-accent" />
            <span className="text-muted">{t.editorVolumeLabel}</span>
            <input
              type="range"
              min={0}
              max={2}
              step={0.05}
              value={audioTrack.volume}
              onChange={(e) => updateTrack({ volume: clamp(Number(e.target.value), 0, 2) })}
              className="h-1.5 w-24 cursor-pointer accent-[var(--color-accent)]"
            />
            <span className="w-9 font-mono text-[10px] tabular-nums text-accent-hover">
              {Math.round(audioTrack.volume * 100)}%
            </span>
          </div>

          {/* Original Video Audio Ducking */}
          <div className="flex items-center gap-1.5">
            <span className="text-muted">{t.editorAudioDuckingLabel}:</span>
            <div className="flex items-center gap-1">
              {DUCK_PRESETS.map((p) => (
                <button
                  key={p.val}
                  type="button"
                  onClick={() => updateTrack({ duckVideoAudio: p.val })}
                  className={clsx(
                    "rounded border px-1.5 py-0.5 font-mono text-[9.5px] transition-colors",
                    Math.abs(audioTrack.duckVideoAudio - p.val) < 0.03
                      ? "border-accent bg-accent/25 text-accent-hover"
                      : "border-border bg-bg-elev text-muted hover:text-text"
                  )}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={audioTrack.duckVideoAudio}
              onChange={(e) =>
                updateTrack({ duckVideoAudio: clamp(Number(e.target.value), 0, 1) })
              }
              className="h-1.5 w-16 cursor-pointer accent-[var(--color-accent)]"
            />
          </div>

          {/* Start Offset */}
          <label className="flex items-center gap-1.5 text-muted">
            <span>{t.editorAudioOffsetLabel}:</span>
            <input
              type="number"
              min={0}
              step={0.1}
              value={Number(audioTrack.startOffsetS.toFixed(2))}
              onChange={(e) =>
                updateTrack({ startOffsetS: Math.max(0, Number(e.target.value) || 0) })
              }
              className="w-16 rounded border border-border bg-bg-elev px-1.5 py-0.5 font-mono text-[10.5px] text-text outline-none focus:border-accent/60"
            />
          </label>

          {/* Trim In / Out */}
          {audioTrack.durationS > 0 && (
            <div className="flex items-center gap-1.5 text-muted">
              <span>{t.editorTrimIn}:</span>
              <input
                type="number"
                min={0}
                max={Math.max(0, (audioTrack.trimEndS ?? audioTrack.durationS) - 0.1)}
                step={0.1}
                value={Number(audioTrack.trimStartS.toFixed(1))}
                onChange={(e) =>
                  updateTrack({
                    trimStartS: clamp(
                      Number(e.target.value) || 0,
                      0,
                      Math.max(0, (audioTrack.trimEndS ?? audioTrack.durationS) - 0.1)
                    ),
                  })
                }
                className="w-14 rounded border border-border bg-bg-elev px-1.5 py-0.5 font-mono text-[10.5px] text-text outline-none focus:border-accent/60"
              />
              <span>{t.editorTrimOut}:</span>
              <input
                type="number"
                min={audioTrack.trimStartS + 0.1}
                max={audioTrack.durationS}
                step={0.1}
                value={Number((audioTrack.trimEndS ?? audioTrack.durationS).toFixed(1))}
                onChange={(e) =>
                  updateTrack({
                    trimEndS: clamp(
                      Number(e.target.value) || audioTrack.durationS,
                      audioTrack.trimStartS + 0.1,
                      audioTrack.durationS
                    ),
                  })
                }
                className="w-14 rounded border border-border bg-bg-elev px-1.5 py-0.5 font-mono text-[10.5px] text-text outline-none focus:border-accent/60"
              />
            </div>
          )}

          {/* Loop */}
          <label className="flex cursor-pointer items-center gap-1.5 text-muted hover:text-text">
            <input
              type="checkbox"
              checked={audioTrack.loop}
              onChange={(e) => updateTrack({ loop: e.target.checked })}
              className="accent-[var(--color-accent)]"
            />
            <Repeat size={11} />
            <span>{t.editorAudioLoopLabel}</span>
          </label>

          {/* Fade In / Out */}
          <div className="flex items-center gap-2 text-muted">
            <span>{t.editorFadeInLabel}:</span>
            <input
              type="number"
              min={0}
              max={10}
              step={0.1}
              value={Number(audioTrack.fadeInS.toFixed(1))}
              onChange={(e) => updateTrack({ fadeInS: clamp(Number(e.target.value) || 0, 0, 10) })}
              className="w-14 rounded border border-border bg-bg-elev px-1.5 py-0.5 font-mono text-[10.5px] text-text outline-none focus:border-accent/60"
            />
            <span>{t.editorFadeOutLabel}:</span>
            <input
              type="number"
              min={0}
              max={10}
              step={0.1}
              value={Number(audioTrack.fadeOutS.toFixed(1))}
              onChange={(e) =>
                updateTrack({ fadeOutS: clamp(Number(e.target.value) || 0, 0, 10) })
              }
              className="w-14 rounded border border-border bg-bg-elev px-1.5 py-0.5 font-mono text-[10.5px] text-text outline-none focus:border-accent/60"
            />
          </div>
        </div>
      )}

      {pickerOpen &&
        createPortal(
          <div
            onClick={() => setPickerOpen(false)}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="flex max-h-[75vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-border-strong bg-panel shadow-[var(--shadow-pop)]"
            >
              <div className="flex items-center justify-between border-b border-border px-4 py-3">
                <div className="flex items-center gap-2 text-[13px] font-bold text-text">
                  <FileAudio size={15} className="text-accent" />
                  <span>{t.editorAudioPickOutputs}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setPickerOpen(false)}
                  className="rounded-md p-1 text-muted hover:text-text"
                >
                  <X size={15} />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
                {loadingAudioList ? (
                  <div className="flex items-center justify-center gap-2 py-8 text-[12px] text-muted">
                    <Loader2 size={15} className="animate-spin text-accent" />
                    <span>Loading…</span>
                  </div>
                ) : audioItems.length === 0 ? (
                  <div className="py-8 text-center text-[12px] text-faint">
                    {t.editorAudioNoFiles}
                  </div>
                ) : (
                  audioItems.map((it) => (
                    <button
                      key={`${it.subfolder}/${it.filename}`}
                      type="button"
                      onClick={() => void selectFromLibrary(it)}
                      className="flex w-full items-center justify-between gap-3 rounded-xl border border-border bg-bg-elev/70 px-3 py-2 text-left transition-colors hover:border-accent/60 hover:bg-panel-hover"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-mono text-[11.5px] font-medium text-text">
                          {it.filename}
                        </div>
                        {it.subfolder && (
                          <div className="truncate text-[10px] text-faint">{it.subfolder}</div>
                        )}
                      </div>
                      {it.duration_s && it.duration_s > 0 && (
                        <span className="shrink-0 rounded border border-border bg-panel px-2 py-0.5 font-mono text-[10px] tabular-nums text-accent-hover">
                          {formatTimecode(it.duration_s)}
                        </span>
                      )}
                    </button>
                  ))
                )}
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
