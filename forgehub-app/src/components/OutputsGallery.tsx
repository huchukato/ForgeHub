import { Brush, Check, ChevronLeft, ChevronRight, Download, Eye, EyeOff, FileArchive, Film, ImageDown, Images, ListChecks, Loader2, Music, Music2, Scissors, Share2, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ForgeHubClient, ForgehubBridge, OutputFile } from "../api";
import { format, useT } from "../i18n";
import OutputLightbox from "./OutputLightbox";
import OutputThumb, { isAudioFile, isVideoFile } from "./OutputThumb";
import ShareMenu, { shareBridge } from "./ShareMenu";

export type GalleryPaginationMode = "continuous" | "paged";
export const GALLERY_PAGE_SIZES = [40, 100, 200, 500] as const;

interface Props {
  client: ForgeHubClient;
  open: boolean;
  onClose: () => void;
  paginationMode?: GalleryPaginationMode;
  pageSize?: number;
  refreshToken?: number;
  mediaHidden?: boolean;
  onToggleMediaHidden?: () => void;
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

function kindOf(o: OutputFile) {
  return isVideoFile(o.filename) ? "video" : isAudioFile(o.filename) ? "audio" : "image";
}

function fmtSize(bytes?: number) {
  if (!bytes) return "";
  return bytes >= 1 << 20 ? `${(bytes / (1 << 20)).toFixed(1)} MB` : `${(bytes / 1024).toFixed(0)} KB`;
}

function keyOf(o: OutputFile) {
  return `${o.subfolder}/${o.filename}`;
}

export default function OutputsGallery({
  client,
  open,
  onClose,
  paginationMode = "continuous",
  pageSize = 100,
  refreshToken = 0,
  mediaHidden = false,
  onToggleMediaHidden,
  canReference,
  referenceKinds,
  onUseAsInput,
  onDelete,
  onChanged,
  editorSourceKeys,
  onAddVideosToEditor,
  onEditVideos,
  onUseAudioInEditor,
  onRestoreEditorProject,
  onEditImage,
}: Props) {
  const t = useT();
  const [filter, setFilter] = useState<"all" | "image" | "video" | "audio">("all");
  const [items, setItems] = useState<OutputFile[]>([]);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [lightbox, setLightbox] = useState<OutputFile | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [batchDeleting, setBatchDeleting] = useState(false);
  const [batchDownloading, setBatchDownloading] = useState(false);
  const [batchError, setBatchError] = useState("");
  const [share, setShare] = useState<{ o: OutputFile; anchor: DOMRect } | null>(null);
  const bridge = shareBridge() as ForgehubBridge | undefined;

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const reqIdRef = useRef(0);

  // Reset page when filter, pagination mode, or page size changes.
  useEffect(() => {
    setPage(0);
    setSelected(new Set());
  }, [filter, paginationMode, pageSize]);

  const fetchPage = useCallback(
    async (targetPage: number, append: boolean) => {
      const reqId = ++reqIdRef.current;
      if (append) setLoadingMore(true);
      else setLoading(true);
      try {
        const offset = targetPage * pageSize;
        const res = await client.listOutputsPage({
          limit: pageSize,
          offset,
          kind: filter,
        });
        if (reqId !== reqIdRef.current) return;

        // If deletions emptied a paged tail page, bounce back to the last non-empty page.
        if (!append && paginationMode === "paged" && targetPage > 0 && res.outputs.length === 0 && res.total > 0) {
          const lastPage = Math.max(0, Math.ceil(res.total / pageSize) - 1);
          setPage(lastPage);
          return;
        }

        setTotal(res.total);
        setHasMore(res.has_more);
        if (append) {
          setItems((prev) => {
            const seen = new Set(prev.map(keyOf));
            return [...prev, ...res.outputs.filter((o) => !seen.has(keyOf(o)))];
          });
        } else {
          setItems(res.outputs);
        }
      } catch {
        /* ignore transient errors */
      } finally {
        if (reqId === reqIdRef.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [client, filter, pageSize, paginationMode]
  );

  useEffect(() => {
    if (!open) return;
    void fetchPage(paginationMode === "paged" ? page : 0, false);
  }, [open, filter, paginationMode, pageSize, page, refreshToken, fetchPage]);

  if (!open) return null;

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const currentPage = Math.min(page, totalPages - 1);
  const rangeStart = total === 0 ? 0 : paginationMode === "paged" ? currentPage * pageSize + 1 : 1;
  const rangeEnd = paginationMode === "paged" ? currentPage * pageSize + items.length : items.length;
  const remaining = Math.max(0, total - items.length);

  async function handleLoadMore() {
    if (loadingMore || !hasMore) return;
    const reqId = ++reqIdRef.current;
    setLoadingMore(true);
    try {
      const res = await client.listOutputsPage({
        limit: pageSize,
        offset: items.length,
        kind: filter,
      });
      if (reqId !== reqIdRef.current) return;
      setTotal(res.total);
      setHasMore(res.has_more);
      setItems((prev) => {
        const seen = new Set(prev.map(keyOf));
        return [...prev, ...res.outputs.filter((o) => !seen.has(keyOf(o)))];
      });
    } catch {
      /* ignore */
    } finally {
      if (reqId === reqIdRef.current) setLoadingMore(false);
    }
  }

  function goToPage(nextPage: number) {
    const clamped = Math.max(0, Math.min(nextPage, totalPages - 1));
    if (clamped === page) return;
    setSelected(new Set());
    setPage(clamped);
    scrollRef.current?.scrollTo({ top: 0 });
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

  async function remove(e: React.MouseEvent, o: OutputFile) {
    e.stopPropagation();
    if (!window.confirm(`Delete ${o.filename}?`)) return;
    setDeleting(o.filename);
    try {
      await onDelete?.(o);
      if (lightbox?.filename === o.filename) setLightbox(null);
      setItems((prev) => prev.filter((item) => keyOf(item) !== keyOf(o)));
      setTotal((n) => Math.max(0, n - 1));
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
      prev.size === items.length ? new Set() : new Set(items.map(keyOf)),
    );
  }

  async function downloadSelected(asZip: boolean) {
    const targets = items.filter((o) => selected.has(keyOf(o)));
    if (!targets.length) return;
    setBatchError("");
    setBatchDownloading(true);
    try {
      if (!asZip) {
        if (bridge?.downloadFiles) {
          const res = await bridge.downloadFiles(
            targets.map((o) => ({ name: o.filename, path: o.path, url: o.url })),
          );
          if (!res) throw new Error("download failed");
          if (!res.ok && !res.canceled) throw new Error(res.error || "download failed");
        } else {
          for (const o of targets) {
            const a = document.createElement("a");
            a.href = o.url;
            a.download = o.filename;
            document.body.appendChild(a);
            a.click();
            a.remove();
            await new Promise((r) => setTimeout(r, 300));
          }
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
    const targets = items.filter((o) => selected.has(keyOf(o)));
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
      await fetchPage(paginationMode === "paged" ? currentPage : 0, false);
    } finally {
      setBatchDeleting(false);
    }
  }

  return (
    <div className="flex w-[400px] shrink-0 flex-col border-l border-border bg-bg-elev/70 backdrop-blur-md">
      <div className="flex items-center justify-between border-b border-border px-4 py-3">
        <div className="flex items-center gap-2 text-[13px] font-semibold tracking-tight">
          <Images size={14} className="text-accent" /> {t.outputsTitle}
          <span
            className="rounded-md border border-border bg-panel px-1.5 text-[10px] tabular-nums text-muted"
            title={total > 0 ? `${rangeStart}–${rangeEnd} / ${total}` : "0"}
          >
            {total > items.length ? `${rangeStart}–${rangeEnd}/${total}` : total}
          </span>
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
      <div ref={scrollRef} className="flex-1 overflow-y-auto p-3">
      {mediaHidden && items.length > 0 && (
        <div className="mb-3 flex items-center justify-between gap-2 rounded-lg border border-border bg-panel/60 px-3 py-2 text-[11px] text-muted">
          <span className="flex items-center gap-1.5">
            <EyeOff size={13} className="text-accent" />
            {t.outputsHiddenNotice}
          </span>
          {onToggleMediaHidden && (
            <button
              onClick={onToggleMediaHidden}
              className="flex items-center gap-1 rounded-md border border-border px-2 py-1 text-[10px] font-medium text-text transition-colors hover:border-accent/50 hover:text-accent"
            >
              <Eye size={11} />
              {t.showOutputs}
            </button>
          )}
        </div>
      )}

      {loading && items.length === 0 && (
        <div className="flex items-center justify-center gap-2 py-12 text-[12px] text-muted">
          <Loader2 size={14} className="animate-spin" />
          {t.loadingMore}
        </div>
      )}

      {!loading && items.length === 0 && (
        <div className="rounded-xl border border-dashed border-border-strong bg-panel/40 p-6 text-center text-[12px] text-faint">
          {t.outputsEmptyLib}
        </div>
      )}

      <div className={`grid grid-cols-2 gap-2 ${loading ? "opacity-60 transition-opacity" : ""}`}>
        {items.map((o) => {
          const isSel = selected.has(keyOf(o));
          const isVid = isVideoFile(o.filename);
          const isAud = isAudioFile(o.filename);
          const inEditor = isVid && Boolean(editorSourceKeys?.has(keyOf(o)));
          return (
          <div
            key={keyOf(o)}
            className={`group relative aspect-video overflow-hidden rounded-lg border bg-bg transition-all duration-150 ${
              isSel
                ? "border-accent ring-1 ring-accent shadow-[0_0_14px_rgb(124_92_255/0.25)]"
                : "border-border hover:border-border-strong hover:shadow-[var(--shadow-panel)]"
            }`}
          >
            <button
              onClick={() => (selecting ? toggleSelect(o) : !mediaHidden && setLightbox(o))}
              draggable={Boolean(o.path && bridge?.startDrag) && !mediaHidden}
              onDragStart={(e) => {
                if (!o.path || !bridge?.startDrag) return;
                e.preventDefault();
                bridge.startDrag(o.path);
              }}
              className={`block h-full w-full ${mediaHidden && !selecting ? "cursor-default" : ""}`}
            >
              {mediaHidden ? (
                <div className="flex h-full w-full flex-col items-center justify-center gap-1 px-2 text-muted">
                  <EyeOff size={16} className="text-faint" />
                  <span className="w-full truncate text-center font-mono text-[9px] text-faint">{o.filename}</span>
                </div>
              ) : (
                <OutputThumb
                  output={o}
                  showPlayOverlay={!selecting}
                  imgClassName="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                />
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
                {canReference && (referenceKinds ? !!referenceKinds[kindOf(o)] : !isVideoFile(o.filename)) && (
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

      {/* Continuous mode: load more button */}
      {paginationMode === "continuous" && hasMore && (
        <div className="mt-3 flex justify-center">
          <button
            type="button"
            disabled={loadingMore}
            onClick={() => void handleLoadMore()}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-border bg-panel px-3 py-2 text-[11px] font-semibold text-muted transition-colors hover:border-accent/60 hover:bg-panel-hover hover:text-text disabled:opacity-50"
          >
            {loadingMore && <Loader2 size={12} className="animate-spin" />}
            {loadingMore ? t.loadingMore : format(t.loadMore, remaining)}
          </button>
        </div>
      )}
      </div>

      {/* Paged mode: page navigation bar */}
      {paginationMode === "paged" && total > pageSize && (
        <div className="flex items-center justify-between gap-2 border-t border-border bg-panel/60 px-4 py-2 text-[11px] text-muted">
          <button
            type="button"
            disabled={currentPage <= 0 || loading}
            onClick={() => goToPage(currentPage - 1)}
            className="flex items-center gap-1 rounded-md border border-border px-2 py-1 font-medium transition-colors hover:border-border-strong hover:text-text disabled:opacity-40"
          >
            <ChevronLeft size={12} />
            {t.prevPage}
          </button>
          <span className="font-mono text-[10px] tabular-nums">
            {format(t.pageOf, currentPage + 1, totalPages)}
          </span>
          <button
            type="button"
            disabled={currentPage >= totalPages - 1 || loading}
            onClick={() => goToPage(currentPage + 1)}
            className="flex items-center gap-1 rounded-md border border-border px-2 py-1 font-medium transition-colors hover:border-border-strong hover:text-text disabled:opacity-40"
          >
            {t.nextPage}
            <ChevronRight size={12} />
          </button>
        </div>
      )}

      {selecting && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-panel/60 px-4 py-2.5">
          <button
            onClick={toggleSelectAll}
            title={selected.size === items.length && items.length > 0 ? t.deselectAll : t.selectAll}
            className="flex items-center rounded-lg border border-border p-1.5 text-muted transition-colors hover:border-accent/50 hover:text-text"
          >
            <ListChecks size={12} />
          </button>
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-medium tabular-nums text-muted">{selected.size}</span>
            {onAddVideosToEditor && items.some((o) => selected.has(keyOf(o)) && !isAudioFile(o.filename)) && (
              <button
                onClick={() => onAddVideosToEditor(items.filter((o) => selected.has(keyOf(o)) && !isAudioFile(o.filename)))}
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
        output={mediaHidden ? null : lightbox}
        outputs={items}
        onClose={() => setLightbox(null)}
        onNavigate={setLightbox}
        canReference={canReference}
        referenceKinds={referenceKinds}
        onUseAsInput={onUseAsInput}
        onDelete={onDelete}
        onChanged={() => {
          onChanged?.();
          void fetchPage(paginationMode === "paged" ? currentPage : 0, false);
        }}
        onEditVideo={onEditVideos ? (o) => onEditVideos([o]) : undefined}
        onUseAudioInEditor={onUseAudioInEditor}
        onRestoreEditorProject={onRestoreEditorProject}
        onEditImage={onEditImage}
      />

      {share && <ShareMenu output={share.o} anchor={share.anchor} onClose={() => setShare(null)} />}
    </div>
  );
}
