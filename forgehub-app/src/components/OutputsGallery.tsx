import { Brush, Check, Download, FileArchive, Film, ImageDown, Images, ListChecks, Music, Music2, Play, Scissors, Share2, Trash2, X } from "lucide-react";
import { useState } from "react";
import type { ForgehubBridge, OutputFile } from "../api";
import { useT } from "../i18n";
import OutputLightbox from "./OutputLightbox";
import ShareMenu, { shareBridge } from "./ShareMenu";

interface Props {
  outputs: OutputFile[];
  open: boolean;
  onClose: () => void;
  canReference?: boolean;
  referenceKinds?: { image?: boolean; audio?: boolean; video?: boolean };
  onUseAsInput?: (file: File, remoteUrl?: string) => Promise<void>;
  onDelete?: (o: OutputFile) => Promise<void>;
  onChanged?: () => void;
  editorSourceKeys?: Set<string>;
  onAddVideosToEditor?: (videos: OutputFile[]) => void;
  onEditVideos?: (videos: OutputFile[]) => void;
  onUseAudioInEditor?: (audio: OutputFile) => void;
  onRestoreEditorProject?: (o: OutputFile) => void;
  onEditImage?: (o: OutputFile) => void;
}

function isVideo(name: string) {
  return /\.(mp4|webm|mov)$/i.test(name);
}

function isAudio(name: string) {
  return /\.(mp3|wav|m4a|ogg|flac|aac)$/i.test(name);
}

function kindOf(o: OutputFile) {
  return isVideo(o.filename) ? "video" : isAudio(o.filename) ? "audio" : "image";
}

function fmtSize(bytes?: number) {
  if (!bytes) return "";
  return bytes >= 1 << 20 ? `${(bytes / (1 << 20)).toFixed(1)} MB` : `${(bytes / 1024).toFixed(0)} KB`;
}

function keyOf(o: OutputFile) {
  return `${o.subfolder}/${o.filename}`;
}

export default function OutputsGallery({ outputs, open, onClose, canReference, referenceKinds, onUseAsInput, onDelete, onChanged, editorSourceKeys, onAddVideosToEditor, onEditVideos, onUseAudioInEditor, onRestoreEditorProject, onEditImage }: Props) {
  const t = useT();
  const [filter, setFilter] = useState<"all" | "image" | "video" | "audio">("all");
  const [lightbox, setLightbox] = useState<OutputFile | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [batchDeleting, setBatchDeleting] = useState(false);
  const [batchDownloading, setBatchDownloading] = useState(false);
  const [batchError, setBatchError] = useState("");
  const [share, setShare] = useState<{ o: OutputFile; anchor: DOMRect } | null>(null);
  const bridge = shareBridge() as ForgehubBridge | undefined;

  const visible = filter === "all" ? outputs : outputs.filter((o) => kindOf(o) === filter);

  if (!open) return null;

  async function useAsInput(e: React.MouseEvent | null, o: OutputFile) {
    e?.stopPropagation();
    try {
      const blob = await (await fetch(o.url)).blob();
      await onUseAsInput?.(new File([blob], o.filename, { type: blob.type }), o.remote_url ?? undefined);
    } catch {
      /* parent surfaces errors */
    }
  }

  async function remove(e: React.MouseEvent, o: OutputFile) {
    e.stopPropagation();
    if (!window.confirm(`Delete ${o.filename}?`)) return;
    setDeleting(o.filename);
    try {
      await onDelete?.(o);
      if (lightbox?.filename === o.filename) setLightbox(null);
      onChanged?.();
    } catch {
      /* ignore */
    } finally {
      setDeleting(null);
    }
  }

  function toggleSelect(o: OutputFile) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(keyOf(o))) next.delete(keyOf(o));
      else next.add(keyOf(o));
      return next;
    });
  }

  function exitSelect() {
    setSelecting(false);
    setSelected(new Set());
  }

  function toggleSelectAll() {
    setSelected((prev) =>
      prev.size === outputs.length ? new Set() : new Set(outputs.map(keyOf)),
    );
  }

  async function downloadSelected(asZip: boolean) {
    const targets = outputs.filter((o) => selected.has(keyOf(o)));
    if (!targets.length) return;
    setBatchError("");
    setBatchDownloading(true);
    try {
      if (!asZip) {
        for (const o of targets) {
          const a = document.createElement("a");
          a.href = o.url;
          a.download = o.filename;
          document.body.appendChild(a);
          a.click();
          a.remove();
          await new Promise((r) => setTimeout(r, 300));
        }
      } else {
        const res = await bridge?.zipBuild?.(
          `forgehub-outputs-${new Date().toISOString().slice(0, 10)}.zip`,
          targets.map((o) => ({ name: o.filename, path: o.path, url: o.url })),
        );
        if (!res) throw new Error("zip download is available in the desktop app only");
        if (!res.ok && !res.canceled) throw new Error(res.error || "zip failed");
      }
    } catch (e) {
      setBatchError(e instanceof Error ? e.message : String(e));
    } finally {
      setBatchDownloading(false);
    }
  }

  async function removeSelected() {
    const targets = outputs.filter((o) => selected.has(keyOf(o)));
    if (!targets.length) return;
    if (!window.confirm(`Delete ${targets.length} output${targets.length > 1 ? "s" : ""}?`)) return;
    setBatchDeleting(true);
    try {
      for (const o of targets) {
        try {
          await onDelete?.(o);
          if (lightbox?.filename === o.filename) setLightbox(null);
        } catch {
          /* keep going */
        }
      }
      onChanged?.();
      exitSelect();
    } finally {
      setBatchDeleting(false);
    }
  }

  return (
    <div className="flex w-[400px] shrink-0 flex-col border-l border-border bg-bg-elev/70 backdrop-blur-md">
      <div className="flex items-center justify-between border-b border-border px-4 py-3">
        <div className="flex items-center gap-2 text-[13px] font-semibold tracking-tight">
          <Images size={14} className="text-accent" /> {t.outputsTitle}
          <span className="rounded-md border border-border bg-panel px-1.5 text-[10px] tabular-nums text-muted">{visible.length}</span>
          <span className="ml-1 flex items-center gap-0.5 rounded-md border border-border bg-bg-elev/60 p-1">
            {([["all", Images], ["image", ImageDown], ["video", Film], ["audio", Music]] as const).map(([k, Icon]) => (
              <button
                key={k}
                onClick={() => setFilter(k)}
                title={t[`filter_${k}`]}
                className={`rounded-md px-2 py-1.5 transition-colors ${filter === k ? "bg-accent/15 text-accent" : "text-muted hover:text-text"}`}
              >
                <Icon size={14} />
              </button>
            ))}
          </span>
        </div>
        <div className="flex items-center gap-1">
          <button
            onClick={() => (selecting ? exitSelect() : setSelecting(true))}
            title={selecting ? t.exitSelection : t.selectMultiple}
            className={`rounded-md p-1.5 transition-all duration-150 ${
              selecting ? "bg-accent/15 text-accent" : "text-muted hover:bg-panel-hover hover:text-text"
            }`}
          >
            <ListChecks size={15} />
          </button>
          <button onClick={onClose} className="rounded-md p-1.5 text-muted transition-colors hover:bg-panel-hover hover:text-text"><X size={15} /></button>
        </div>
      </div>
      <div className="flex-1 overflow-y-auto p-3">
      {outputs.length === 0 && (
        <div className="rounded-xl border border-dashed border-border-strong bg-panel/40 p-6 text-center text-[12px] text-faint">
          {t.outputsEmptyLib}
        </div>
      )}
      <div className="grid grid-cols-2 gap-2">
        {visible.map((o, i) => {
          const isSel = selected.has(keyOf(o));
          const isVid = isVideo(o.filename);
          const isAud = isAudio(o.filename);
          const inEditor = isVid && Boolean(editorSourceKeys?.has(keyOf(o)));
          return (
          <div
            key={`${o.filename}-${i}`}
            className={`group relative aspect-video overflow-hidden rounded-lg border bg-bg transition-all duration-150 ${
              isSel
                ? "border-accent ring-1 ring-accent shadow-[0_0_14px_rgb(124_92_255/0.25)]"
                : "border-border hover:border-border-strong hover:shadow-[var(--shadow-panel)]"
            }`}
          >
            <button
              onClick={() => (selecting ? toggleSelect(o) : setLightbox(o))}
              draggable={Boolean(o.path && bridge?.startDrag)}
              onDragStart={(e) => {
                if (!o.path || !bridge?.startDrag) return;
                e.preventDefault();
                bridge.startDrag(o.path);
              }}
              className="block h-full w-full"
            >
              {o.thumb ? (
                <img src={o.thumb} alt={o.filename} className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]" loading="lazy" />
              ) : isVideo(o.filename) ? (
                <div className="flex h-full w-full items-center justify-center text-muted">
                  <Film size={20} />
                </div>
              ) : isAudio(o.filename) ? (
                <div className="flex h-full w-full flex-col items-center justify-center gap-1 px-1.5 text-muted">
                  <Music size={18} />
                  <span className="w-full truncate text-center text-[8px] text-faint">{o.filename}</span>
                </div>
              ) : (
                <img src={o.url} alt={o.filename} className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]" loading="lazy" />
              )}
              {isVideo(o.filename) && !selecting && (
                <span className="absolute inset-0 flex items-center justify-center">
                  <span className="rounded-full bg-black/60 p-2 text-text backdrop-blur-sm">
                    <Play size={14} />
                  </span>
                </span>
              )}
            </button>
            {selecting && (
              <span
                className={`absolute left-1.5 top-1.5 flex h-4 w-4 items-center justify-center rounded-full border transition-colors ${
                  isSel ? "border-accent bg-accent text-white shadow-[0_0_8px_rgb(124_92_255/0.5)]" : "border-white/60 bg-black/50"
                }`}
              >
                {isSel && <Check size={10} />}
              </span>
            )}
            {!selecting && inEditor && (
              <span
                title={t.cardAlreadyInEditor}
                className="pointer-events-none absolute bottom-1.5 left-1.5 z-10 inline-flex items-center gap-1 rounded bg-black/75 px-1.5 py-0.5 text-[8px] font-semibold text-accent-hover backdrop-blur-sm transition-opacity duration-150 group-hover:opacity-0"
              >
                <Scissors size={8} />
                <span>{t.cardInEditor}</span>
              </span>
            )}
            {!selecting && (
            <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between gap-1 bg-gradient-to-t from-black/85 via-black/40 to-transparent px-1.5 pb-1 pt-5 opacity-0 transition-opacity duration-150 group-hover:opacity-100">
              <span className="truncate text-[9px] text-white/80">
                {fmtSize(o.size)}
              </span>
              <span className="flex gap-1">
                {isVid && (onAddVideosToEditor || onEditVideos) && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      if (onAddVideosToEditor) onAddVideosToEditor([o]);
                      else onEditVideos?.([o]);
                    }}
                    className={`pointer-events-auto rounded-md p-1 backdrop-blur-sm transition-colors ${
                      inEditor
                        ? "bg-accent/80 text-white hover:bg-accent"
                        : "bg-black/60 text-white/80 hover:text-accent"
                    }`}
                    title={inEditor ? t.cardAlreadyInEditor : t.cardAddToEditor}
                  >
                    {inEditor ? <Check size={11} /> : <Scissors size={11} />}
                  </button>
                )}
                {isVid && o.has_editor_project && onRestoreEditorProject && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      void onRestoreEditorProject(o);
                    }}
                    className="pointer-events-auto rounded-md bg-black/60 p-1 text-white/80 backdrop-blur-sm transition-colors hover:text-accent"
                    title={t.editorRestoreFromMeta}
                  >
                    <Film size={11} />
                  </button>
                )}
                {isAud && onUseAudioInEditor && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onUseAudioInEditor(o);
                    }}
                    className="pointer-events-auto rounded-md bg-black/60 p-1 text-white/80 backdrop-blur-sm transition-colors hover:text-accent"
                    title={t.ctxUseAudioInEditor}
                  >
                    <Music2 size={11} />
                  </button>
                )}
                {canReference && (referenceKinds ? !!referenceKinds[kindOf(o)] : !isVideo(o.filename)) && (
                  <button
                    onClick={(e) => useAsInput(e, o)}
                    className="pointer-events-auto rounded-md bg-black/60 p-1 text-white/80 backdrop-blur-sm transition-colors hover:text-accent"
                    title={t.useAsInput}
                  >
                    <ImageDown size={11} />
                  </button>
                )}
                {!isVid && !isAud && onEditImage && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onEditImage(o);
                    }}
                    className="pointer-events-auto rounded-md bg-black/60 p-1 text-white/80 backdrop-blur-sm transition-colors hover:text-accent"
                    title={t.ieEdit}
                  >
                    <Brush size={11} />
                  </button>
                )}
                {o.path && bridge?.startDrag && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setShare({ o, anchor: e.currentTarget.getBoundingClientRect() });
                    }}
                    className="pointer-events-auto rounded-md bg-black/60 p-1 text-white/80 backdrop-blur-sm transition-colors hover:text-accent"
                    title={t.shareTip}
                  >
                    <Share2 size={11} />
                  </button>
                )}
                <a
                  href={o.url}
                  download={o.filename}
                  onClick={(e) => e.stopPropagation()}
                  className="pointer-events-auto rounded-md bg-black/60 p-1 text-white/80 backdrop-blur-sm transition-colors hover:text-white"
                  title={t.download}
                >
                  <Download size={11} />
                </a>
                <button
                  onClick={(e) => remove(e, o)}
                  disabled={deleting === o.filename}
                  className="pointer-events-auto rounded-md bg-black/60 p-1 text-white/80 backdrop-blur-sm transition-colors hover:text-danger"
                  title={t.delete}
                >
                  <Trash2 size={11} />
                </button>
              </span>
            </div>
            )}
          </div>
          );
        })}
      </div>
      </div>

      {selecting && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-panel/60 px-4 py-2.5">
          <button
            onClick={toggleSelectAll}
            title={selected.size === outputs.length ? t.deselectAll : t.selectAll}
            className="flex items-center rounded-lg border border-border p-1.5 text-muted transition-colors hover:border-accent/50 hover:text-text"
          >
            <ListChecks size={12} />
          </button>
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-medium tabular-nums text-muted">{selected.size}</span>
            {onAddVideosToEditor && outputs.some((o) => selected.has(keyOf(o)) && !isAudio(o.filename)) && (
              <button
                onClick={() => onAddVideosToEditor(outputs.filter((o) => selected.has(keyOf(o)) && !isAudio(o.filename)))}
                className="flex items-center rounded-lg border border-accent/40 bg-accent/15 p-1.5 text-accent transition-colors hover:bg-accent/25"
                title={t.cardAddToEditor}
              >
                <Scissors size={12} />
              </button>
            )}
            <button
              onClick={() => downloadSelected(false)}
              disabled={selected.size === 0 || batchDownloading}
              title={t.download}
              className="flex items-center rounded-lg border border-accent/40 bg-accent/15 p-1.5 text-accent transition-colors hover:bg-accent/25 disabled:opacity-40"
            >
              <Download size={12} />
            </button>
            <button
              onClick={() => downloadSelected(true)}
              disabled={selected.size === 0 || batchDownloading}
              title={t.downloadZip}
              className="flex items-center rounded-lg border border-accent/40 bg-accent/15 p-1.5 text-accent transition-colors hover:bg-accent/25 disabled:opacity-40"
            >
              <FileArchive size={12} />
            </button>
            <button
              onClick={exitSelect}
              title={t.cancel}
              className="flex items-center rounded-lg border border-border p-1.5 text-muted transition-colors hover:border-border-strong hover:text-text"
            >
              <X size={12} />
            </button>
            {batchError && (
              <span className="min-w-0 shrink truncate text-[11px] text-red-400" title={batchError}>
                {batchError.length > 60 ? `${batchError.slice(0, 60)}…` : batchError}
              </span>
            )}
            <button
              onClick={removeSelected}
              disabled={selected.size === 0 || batchDeleting}
              title={t.delete}
              className="flex items-center rounded-lg border border-danger/40 bg-danger/15 p-1.5 text-danger transition-colors hover:bg-danger/25 disabled:opacity-40"
            >
              <Trash2 size={12} />
            </button>
          </div>
        </div>
      )}

      <OutputLightbox
        output={lightbox}
        outputs={outputs}
        onClose={() => setLightbox(null)}
        onNavigate={setLightbox}
        canReference={canReference}
        onUseAsInput={onUseAsInput}
        onDelete={onDelete}
        onChanged={onChanged}
        onEditVideo={onEditVideos ? (o) => onEditVideos([o]) : undefined}
        onUseAudioInEditor={onUseAudioInEditor}
        onRestoreEditorProject={onRestoreEditorProject}
        onEditImage={onEditImage}
      />

      {share && <ShareMenu output={share.o} anchor={share.anchor} onClose={() => setShare(null)} />}
    </div>
  );
}
