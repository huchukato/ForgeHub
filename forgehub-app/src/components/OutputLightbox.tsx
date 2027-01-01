import { Brush, Camera, ChevronLeft, ChevronRight, Download, Film, ImageDown, Music, Music2, Scissors, Share2, SkipForward, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { ForgehubBridge, OutputFile } from "../api";
import { useT } from "../i18n";
import ShareMenu, { shareBridge } from "./ShareMenu";

interface Props {
  output: OutputFile | null;
  outputs: OutputFile[];
  onClose: () => void;
  onNavigate: (o: OutputFile) => void;
  canReference?: boolean;
  referenceKinds?: { image?: boolean; audio?: boolean; video?: boolean };
  onUseAsInput?: (file: File, remoteUrl?: string) => Promise<void>;
  onDelete?: (o: OutputFile) => Promise<void>;
  onChanged?: () => void;
  onEditVideo?: (o: OutputFile) => void;
  onUseAudioInEditor?: (o: OutputFile) => void;
  onRestoreEditorProject?: (o: OutputFile) => void | Promise<void>;
  onEditImage?: (o: OutputFile) => void;
}

function kindOf(name: string): "image" | "video" | "audio" {
  return isVideo(name) ? "video" : isAudio(name) ? "audio" : "image";
}

function isVideo(name: string) {
  return /\.(mp4|webm|mov)$/i.test(name);
}

function isAudio(name: string) {
  return /\.(mp3|wav|m4a|ogg|flac|aac)$/i.test(name);
}

function keyOf(o: OutputFile) {
  return `${o.subfolder}/${o.filename}`;
}

// Seek and resolve only once OUR seek has actually landed on the target time —
// a pending earlier seek (e.g. autoPlay initial seek) can also fire "seeked".
function seekVideo(v: HTMLVideoElement, target: number): Promise<void> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      v.removeEventListener("seeked", onSeeked);
      resolve();
    };
    const onSeeked = () => {
      if (!v.seeking && Math.abs(v.currentTime - target) < 0.25) finish();
    };
    const timer = setTimeout(finish, 8000);
    v.addEventListener("seeked", onSeeked);
    v.currentTime = target;
    if (!v.seeking && Math.abs(v.currentTime - target) < 0.25) finish();
  });
}

// Wait for the seeked frame to be presented — bounded: on a paused video
// requestVideoFrameCallback may never fire, so cap at 250ms.
function nextPresentedFrame(v: HTMLVideoElement): Promise<void> {
  const rvfc = (v as HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => void })
    .requestVideoFrameCallback;
  const wait = rvfc
    ? new Promise<void>((r) => rvfc.call(v, () => r()))
    : new Promise<void>((r) => setTimeout(r, 120));
  return Promise.race([wait, new Promise<void>((r) => setTimeout(r, 250))]).then(() => {});
}

export default function OutputLightbox({ output, outputs, onClose, onNavigate, canReference, referenceKinds, onUseAsInput, onDelete, onChanged, onEditVideo, onUseAudioInEditor, onRestoreEditorProject, onEditImage }: Props) {
  const t = useT();
  const [capturing, setCapturing] = useState<"current" | "last" | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [shareAnchor, setShareAnchor] = useState<DOMRect | null>(null);
  const shareBr = shareBridge() as ForgehubBridge | undefined;
  const [dims, setDims] = useState<{ w: number; h: number } | null>(null);
  const [cost, setCost] = useState<number | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const imgWrapRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ sx: number; sy: number; px: number; py: number; moved: boolean } | null>(null);
  const suppressClickRef = useRef(false);

  useEffect(() => setDims(null), [output]);
  useEffect(() => { setZoom(1); setPan({ x: 0, y: 0 }); }, [output]);

  // Fresh job outputs carry cost_usd; older files lazily read the metadata embedded at completion.
  useEffect(() => {
    setCost(output?.cost_usd ?? null);
    if (!output || output.cost_usd != null) return;
    let live = true;
    fetch(`${output.url}/meta`).then((r) => (r.ok ? r.json() : null))
      .then((m) => { if (live && m && typeof m.cost_usd === "number") setCost(m.cost_usd); })
      .catch(() => {});
    return () => { live = false; };
  }, [output]);

  const lbIdx = output ? outputs.findIndex((o) => keyOf(o) === keyOf(output)) : -1;

  function step(delta: number) {
    if (!output || outputs.length < 2) return;
    const idx = outputs.findIndex((o) => keyOf(o) === keyOf(output));
    if (idx === -1) return;
    onNavigate(outputs[(idx + delta + outputs.length) % outputs.length]);
  }

  useEffect(() => {
    if (!output) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowLeft") step(-1);
      else if (e.key === "ArrowRight") step(1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [output, outputs]);

  // transform-origin is 0 0: the scaled image spans [pan, pan + size*zoom], so
  // valid pan keeps it covering the container.
  function clampPan(z: number, p: { x: number; y: number }) {
    const el = imgWrapRef.current;
    if (!el) return { x: 0, y: 0 };
    const r = el.getBoundingClientRect();
    return {
      x: Math.min(0, Math.max(r.width - r.width * z, p.x)),
      y: Math.min(0, Math.max(r.height - r.height * z, p.y)),
    };
  }

  function zoomAt(clientX: number, clientY: number, target: number) {
    const el = imgWrapRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const cx = clientX - r.left, cy = clientY - r.top;
    const z2 = Math.min(10, Math.max(1, target));
    const p = {
      x: cx - ((cx - pan.x) / zoom) * z2,
      y: cy - ((cy - pan.y) / zoom) * z2,
    };
    setZoom(z2);
    setPan(z2 === 1 ? { x: 0, y: 0 } : clampPan(z2, p));
  }

  function onImgClick(e: React.MouseEvent<HTMLImageElement>) {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    if (zoom > 1) {
      setZoom(1);
      setPan({ x: 0, y: 0 });
      return;
    }
    const img = e.currentTarget;
    const ratio = img.naturalWidth && img.clientWidth ? img.naturalWidth / img.clientWidth : 2;
    zoomAt(e.clientX, e.clientY, Math.min(6, Math.max(1.5, ratio)));
  }

  const isImg = output !== null && !isVideo(output.filename) && !isAudio(output.filename);

  useEffect(() => {
    const el = imgWrapRef.current;
    if (!el || !isImg) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      zoomAt(e.clientX, e.clientY, zoom * (e.deltaY < 0 ? 1.2 : 1 / 1.2));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [isImg, zoom, pan]);

  function onImgPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (zoom <= 1) return;
    dragRef.current = { sx: e.clientX, sy: e.clientY, px: pan.x, py: pan.y, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function onImgPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const d = dragRef.current;
    if (!d) return;
    const dx = e.clientX - d.sx, dy = e.clientY - d.sy;
    if (Math.abs(dx) + Math.abs(dy) > 4) d.moved = true;
    if (d.moved) setPan(clampPan(zoom, { x: d.px + dx, y: d.py + dy }));
  }

  function onImgPointerUp() {
    if (dragRef.current?.moved) suppressClickRef.current = true;
    dragRef.current = null;
  }

  async function useAsInput(e: React.MouseEvent | null, o: OutputFile) {
    e?.stopPropagation();
    try {
      const blob = await (await fetch(o.url)).blob();
      await onUseAsInput?.(new File([blob], o.filename, { type: blob.type }), o.remote_url ?? undefined);
    } catch {
      /* parent surfaces errors */
    }
  }

  async function remove() {
    if (!output || !onDelete) return;
    if (!window.confirm(`Delete ${output.filename}?`)) return;
    setDeleting(true);
    try {
      await onDelete(output);
      // Land on a neighbour so a cleanup pass doesn't reopen the viewer each time
      if (outputs.length > 1 && lbIdx >= 0) {
        onNavigate(outputs[(lbIdx + 1) % outputs.length]);
      } else {
        onClose();
      }
      onChanged?.();
    } catch {
      /* parent surfaces errors */
    } finally {
      setDeleting(false);
    }
  }

  async function captureFrame(position: "current" | "last") {
    const v = videoRef.current;
    if (!v || !output) return;
    setCapturing(position);
    try {
      if (position === "last") {
        if (!Number.isFinite(v.duration) || v.duration <= 0) return;
        const lastTime = Math.max(0, v.duration - 1 / 30);
        // A seek on a paused video may never settle in this engine — keep
        // playback running until the target lands, then freeze and capture.
        await v.play().catch(() => {});
        await seekVideo(v, lastTime);
        v.pause();
        await nextPresentedFrame(v);
      } else {
        v.pause();
      }
      const canvas = document.createElement("canvas");
      canvas.width = v.videoWidth;
      canvas.height = v.videoHeight;
      canvas.getContext("2d")?.drawImage(v, 0, 0);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.92));
      if (blob) {
        const suffix = position === "last" ? "_last-frame.jpg" : "_frame.jpg";
        await onUseAsInput?.(new File([blob], output.filename.replace(/\.\w+$/, suffix), { type: "image/jpeg" }));
      }
    } finally {
      setCapturing(null);
    }
  }

  if (!output) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-8 backdrop-blur-sm"
      onClick={onClose}
      style={{ animation: "fh-fade-up .18s ease-out" }}
    >
      <button className="absolute right-5 top-5 rounded-full border border-border bg-panel/80 p-2 text-muted backdrop-blur-md transition-colors hover:border-border-strong hover:text-text">
        <X size={18} />
      </button>
      {outputs.length > 1 && (
        <>
          <button
            onClick={(e) => { e.stopPropagation(); step(-1); }}
            className="absolute left-4 top-1/2 -translate-y-1/2 rounded-full border border-border bg-panel/80 p-2 text-muted backdrop-blur-md transition-all hover:border-accent/50 hover:text-text"
            title={t.previous}
          >
            <ChevronLeft size={20} />
          </button>
          <button
            onClick={(e) => { e.stopPropagation(); step(1); }}
            className="absolute right-4 top-1/2 -translate-y-1/2 rounded-full border border-border bg-panel/80 p-2 text-muted backdrop-blur-md transition-all hover:border-accent/50 hover:text-text"
            title={t.next}
          >
            <ChevronRight size={20} />
          </button>
        </>
      )}
      <div onClick={(e) => e.stopPropagation()} className="max-h-full max-w-4xl">
        {isVideo(output.filename) ? (
          <video ref={videoRef} src={output.url} controls autoPlay onLoadedMetadata={(e) => setDims({ w: e.currentTarget.videoWidth, h: e.currentTarget.videoHeight })} className="max-h-[80vh] rounded-xl ring-1 ring-border-strong shadow-[var(--shadow-pop)]" />
        ) : isAudio(output.filename) ? (
          <div className="flex w-[min(70vw,560px)] flex-col items-center gap-4 rounded-xl border border-border bg-panel/90 px-6 py-8 shadow-[var(--shadow-pop)]">
            <Music size={40} className="text-accent" />
            <audio src={output.url} controls autoPlay className="w-full" />
          </div>
        ) : (
          <div
            ref={imgWrapRef}
            className="w-fit max-w-full overflow-hidden rounded-xl ring-1 ring-border-strong shadow-[var(--shadow-pop)]"
            style={{ touchAction: "none" }}
            onPointerDown={onImgPointerDown}
            onPointerMove={onImgPointerMove}
            onPointerUp={onImgPointerUp}
            onPointerCancel={onImgPointerUp}
          >
            <img
              src={output.url}
              alt={output.filename}
              onLoad={(e) => setDims({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
              onClick={onImgClick}
              draggable={false}
              className="block max-h-[80vh]"
              style={{
                transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                transformOrigin: "0 0",
                cursor: zoom > 1 ? "grab" : "zoom-in",
              }}
            />
          </div>
        )}
        <div className="mx-auto mt-3 flex w-fit max-w-full flex-col overflow-hidden rounded-xl border border-border bg-panel/90 text-[12px] text-muted shadow-[var(--shadow-pop)] backdrop-blur-md">
          <div className="flex items-center justify-center gap-2 border-b border-border px-3 py-1.5">
            {lbIdx >= 0 && outputs.length > 1 && (
              <span className="rounded-md border border-border bg-bg-elev px-1.5 py-0.5 text-[10px] tabular-nums text-faint">{lbIdx + 1}/{outputs.length}</span>
            )}
            <span className="max-w-72 truncate font-mono text-[11px]">{output.filename}</span>
            {dims && (
              <span className="rounded-md border border-border bg-bg-elev px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-muted">{dims.w}×{dims.h}</span>
            )}
            {cost != null && (
              <span className="rounded-md border border-border bg-bg-elev px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-muted">~${cost.toFixed(3)}</span>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 px-3 py-2">
          {canReference && isVideo(output.filename) && (
            <>
              <button
                onClick={() => captureFrame("current")}
                disabled={capturing !== null}
                className="flex items-center gap-2 rounded-lg border border-accent/40 bg-accent/10 px-3 py-2 font-medium text-accent transition-colors hover:bg-accent/20 hover:shadow-[0_0_12px_rgb(124_92_255/0.2)] disabled:opacity-50"
              >
                <Camera size={15} />
                {capturing === "current" ? t.capturing : t.setCurrentFrame}
              </button>
              <button
                onClick={() => captureFrame("last")}
                disabled={capturing !== null}
                className="flex items-center gap-2 rounded-lg border border-accent/40 bg-accent/10 px-3 py-2 font-medium text-accent transition-colors hover:bg-accent/20 hover:shadow-[0_0_12px_rgb(124_92_255/0.2)] disabled:opacity-50"
              >
                <SkipForward size={15} />
                {capturing === "last" ? t.capturing : t.setLastFrame}
              </button>
            </>
          )}
          {canReference && (referenceKinds ? !!referenceKinds[kindOf(output.filename)] : !isVideo(output.filename)) && (
            <button
              onClick={() => useAsInput(null, output)}
              className="flex items-center gap-2 rounded-lg border border-accent/40 bg-accent/10 px-3 py-2 font-medium text-accent transition-colors hover:bg-accent/20 hover:shadow-[0_0_12px_rgb(124_92_255/0.2)]"
            >
              <ImageDown size={15} />
              {t.useAsRef}
            </button>
          )}
          {onEditVideo && isVideo(output.filename) && (
            <button
              type="button"
              onClick={() => onEditVideo(output)}
              title={t.libraryEditVideo}
              className="flex items-center gap-2 rounded-lg border border-accent/50 bg-accent/15 px-3 py-2 font-medium text-accent-hover transition-colors hover:bg-accent/25"
            >
              <Scissors size={15} />
            </button>
          )}
          {onEditImage && kindOf(output.filename) === "image" && (
            <button
              type="button"
              onClick={() => onEditImage(output)}
              title={t.ieEdit}
              className="flex items-center gap-2 rounded-lg border border-accent/50 bg-accent/15 px-3 py-2 font-medium text-accent-hover transition-colors hover:bg-accent/25"
            >
              <Brush size={15} />
            </button>
          )}
          {onUseAudioInEditor && isAudio(output.filename) && (
            <button
              type="button"
              onClick={() => onUseAudioInEditor(output)}
              title={t.ctxUseAudioInEditor}
              className="flex items-center gap-2 rounded-lg border border-accent/50 bg-accent/15 px-3 py-2 font-medium text-accent-hover transition-colors hover:bg-accent/25"
            >
              <Music2 size={15} />
            </button>
          )}
          {onRestoreEditorProject && output.has_editor_project && (
            <button
              type="button"
              onClick={() => void onRestoreEditorProject(output)}
              title={t.cardEditableProject}
              className="flex items-center gap-2 rounded-lg border border-accent/50 bg-accent/15 px-3 py-2 font-medium text-accent-hover transition-colors hover:bg-accent/25"
            >
              <Film size={15} />
              {t.editorRestoreFromMeta}
            </button>
          )}
          {output.path && shareBr?.startDrag && (
            <button
              type="button"
              onClick={(e) => setShareAnchor(e.currentTarget.getBoundingClientRect())}
              title={t.shareTip}
              className="flex items-center gap-2 rounded-lg border border-border bg-bg-elev px-3 py-2 font-medium text-text transition-colors hover:border-accent/50 hover:text-accent"
            >
              <Share2 size={15} />
              {t.share}
            </button>
          )}
          <a
            href={output.url}
            download={output.filename}
            className="flex items-center gap-2 rounded-lg border border-border bg-bg-elev px-3 py-2 font-medium text-text transition-colors hover:border-accent/50 hover:text-accent"
          >
            <Download size={15} />
            Download
          </a>
          {onDelete && (
            <button
              onClick={remove}
              disabled={deleting}
              className="flex items-center gap-2 rounded-lg border border-danger/40 bg-danger/15 px-3 py-2 font-medium text-danger transition-colors hover:bg-danger/25 disabled:opacity-40"
            >
              <Trash2 size={15} />
              {t.delete}
            </button>
          )}
          </div>
        </div>
        {shareAnchor && <ShareMenu output={output} anchor={shareAnchor} onClose={() => setShareAnchor(null)} />}
      </div>
    </div>,
    document.body,
  );
}
