import clsx from "clsx";
import {
  ArrowLeft,
  ArrowRight,
  Blend,
  Copy,
  GripVertical,
  Play,
  Scissors,
  SlidersHorizontal,
  Trash2,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { TransitionType } from "../../api";
import { format, useT } from "../../i18n";
import OutputThumb from "../OutputThumb";
import {
  clamp,
  formatTimecode,
  getClampedTransitionOut,
  getSegmentEffectiveDuration,
  segmentHasEffects,
  type SegmentTransition,
  type TimelineSegment,
  TRANSITION_TYPES,
} from "./types";

interface Props {
  segments: TimelineSegment[];
  totalDuration: number;
  editingSegmentId: string | null;
  selectedSegmentId: string | null;
  playingSegmentIndex: number | null;
  previewMode: "clip" | "sequence";
  onPreviewSequence: () => void;
  onSelectSegment: (seg: TimelineSegment, idx: number) => void;
  onEditSegmentCut: (seg: TimelineSegment) => void;
  onInspectSegmentEffects: (seg: TimelineSegment) => void;
  onReorderSegments: (fromIdx: number, insertBeforeIdx: number) => void;
  onMoveSegment: (idx: number, delta: -1 | 1) => void;
  onToggleMute: (segId: string) => void;
  onUpdateTransition: (segId: string, next: SegmentTransition, opts?: { recordUndo?: boolean }) => void;
  onApplyTransitionToAll: (next: SegmentTransition) => void;
  onBeginUndoBatch: () => void;
  onDuplicateSegment: (idx: number) => void;
  onRemoveSegment: (segId: string) => void;
  onClearTimeline: () => void;
}

interface ActiveDragState {
  fromIdx: number;
  segment: TimelineSegment;
  x: number;
  y: number;
  insertBeforeIdx: number;
}

interface TransitionPopoverState {
  segId: string;
  anchorRect: DOMRect;
}

const TRANSITION_DURATIONS = [0.3, 0.5, 0.8, 1.0, 1.5] as const;

export default function TimelineTrack({
  segments,
  totalDuration,
  editingSegmentId,
  selectedSegmentId,
  playingSegmentIndex,
  previewMode,
  onPreviewSequence,
  onSelectSegment,
  onEditSegmentCut,
  onInspectSegmentEffects,
  onReorderSegments,
  onMoveSegment,
  onToggleMute,
  onUpdateTransition,
  onApplyTransitionToAll,
  onBeginUndoBatch,
  onDuplicateSegment,
  onRemoveSegment,
  onClearTimeline,
}: Props) {
  const t = useT();
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const suppressClickRef = useRef(false);
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const [dragState, setDragState] = useState<ActiveDragState | null>(null);
  const [transPopover, setTransPopover] = useState<TransitionPopoverState | null>(null);

  useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
    };
  }, []);

  useEffect(() => {
    if (!transPopover) return;
    const onDocDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (popoverRef.current?.contains(target)) return;
      if (target?.closest("[data-transition-btn]")) return;
      setTransPopover(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setTransPopover(null);
    };
    window.addEventListener("mousedown", onDocDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDocDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [transPopover]);

  const transitionLabel = (type: TransitionType): string => {
    switch (type) {
      case "fade":
        return t.editorTransFade;
      case "fadeblack":
        return t.editorTransFadeBlack;
      case "wipeleft":
        return t.editorTransWipeLeft;
      case "wiperight":
        return t.editorTransWipeRight;
      case "slideleft":
        return t.editorTransSlideLeft;
      case "dissolve":
        return t.editorTransDissolve;
      default:
        return t.editorTransNone;
    }
  };

  const computeInsertIndex = useCallback(
    (clientX: number): number => {
      const container = scrollRef.current;
      if (!container) return segments.length;
      const cards = Array.from(container.querySelectorAll<HTMLElement>("[data-segment-card]"));
      for (let i = 0; i < cards.length; i++) {
        const rect = cards[i].getBoundingClientRect();
        if (clientX < rect.left + rect.width / 2) {
          return i;
        }
      }
      return cards.length;
    },
    [segments.length]
  );

  const handleCardPointerDown = useCallback(
    (seg: TimelineSegment, fromIdx: number, e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0 || segments.length < 2) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest("[data-no-drag='true']")) return;

      dragCleanupRef.current?.();

      const startX = e.clientX;
      const startY = e.clientY;
      let dragging = false;
      let latestInsertIdx = fromIdx;

      const finish = (cancelled: boolean) => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onCancel);
        window.removeEventListener("keydown", onKeyDown);
        dragCleanupRef.current = null;

        if (dragging) {
          if (
            !cancelled &&
            latestInsertIdx !== fromIdx &&
            latestInsertIdx !== fromIdx + 1
          ) {
            onReorderSegments(fromIdx, latestInsertIdx);
          }
          window.setTimeout(() => {
            suppressClickRef.current = false;
          }, 0);
        }
        setDragState(null);
      };

      const onMove = (ev: PointerEvent) => {
        const dx = ev.clientX - startX;
        const dy = ev.clientY - startY;
        if (!dragging) {
          if (Math.hypot(dx, dy) < 6) return;
          dragging = true;
          suppressClickRef.current = true;
        }

        const container = scrollRef.current;
        if (container) {
          const rect = container.getBoundingClientRect();
          if (ev.clientX < rect.left + 48) {
            container.scrollLeft -= 14;
          } else if (ev.clientX > rect.right - 48) {
            container.scrollLeft += 14;
          }
        }

        latestInsertIdx = computeInsertIndex(ev.clientX);
        setDragState({
          fromIdx,
          segment: seg,
          x: ev.clientX,
          y: ev.clientY,
          insertBeforeIdx: latestInsertIdx,
        });
      };

      const onUp = () => finish(false);
      const onCancel = () => finish(true);
      const onKeyDown = (ev: KeyboardEvent) => {
        if (ev.key === "Escape" && dragging) {
          ev.preventDefault();
          finish(true);
        }
      };

      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onCancel);
      window.addEventListener("keydown", onKeyDown);
      dragCleanupRef.current = () => finish(true);
    },
    [segments.length, computeInsertIndex, onReorderSegments]
  );

  const showInsertBarAt = (slot: number) =>
    dragState !== null &&
    dragState.insertBeforeIdx === slot &&
    slot !== dragState.fromIdx &&
    slot !== dragState.fromIdx + 1;

  return (
    <div className="mt-auto border-t border-border bg-bg-elev/60 p-4">
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">
            {t.editorTimelineTitle}
          </span>
          <span className="rounded-md border border-border bg-panel px-2 py-0.5 font-mono text-[10px] tabular-nums text-muted">
            {format(
              t.editorTimelineTotal,
              segments.length,
              formatTimecode(totalDuration)
            )}
          </span>
          {segments.length >= 2 && (
            <span className="hidden text-[10px] text-faint sm:inline">
              · {t.editorDragToReorder}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {segments.length > 0 && (
            <button
              type="button"
              onClick={onPreviewSequence}
              className={clsx(
                "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors",
                previewMode === "sequence"
                  ? "border-accent bg-accent/25 text-accent-hover shadow-[0_0_12px_rgb(124_92_255/0.25)]"
                  : "border-accent/50 bg-accent/15 text-accent-hover hover:bg-accent/25"
              )}
            >
              <Play size={11} className="fill-current" />
              {t.editorPreviewSequenceBtn}
            </button>
          )}
          {segments.length > 0 && (
            <button
              type="button"
              onClick={onClearTimeline}
              className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-[10px] font-medium text-muted transition-colors hover:border-danger/50 hover:text-danger"
            >
              <Trash2 size={11} />
              {t.editorClearTimeline}
            </button>
          )}
        </div>
      </div>

      {segments.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-panel/35 px-4 py-6 text-center text-[11px] text-faint">
          {t.editorTimelineEmpty}
        </div>
      ) : (
        <div
          ref={scrollRef}
          className="flex gap-1.5 overflow-x-auto px-1 pb-2 pt-0.5 select-none"
        >
          {segments.map((seg, idx) => {
            const effDur = getSegmentEffectiveDuration(seg);
            const isEditing = previewMode === "clip" && editingSegmentId === seg.id;
            const isSelected = selectedSegmentId === seg.id;
            const hasFx = segmentHasEffects(seg);
            const isPlayingSeq = previewMode === "sequence" && playingSegmentIndex === idx;
            const isDraggingThis = dragState?.fromIdx === idx;
            const isLast = idx === segments.length - 1;
            const nextSeg = segments[idx + 1];
            const clampedTr = getClampedTransitionOut(seg, nextSeg);

            return (
              <div key={seg.id} className="relative flex shrink-0 items-stretch gap-1.5">
                {showInsertBarAt(idx) && (
                  <div className="pointer-events-none absolute -left-1.5 bottom-1 top-1 z-20 w-1 rounded-full bg-accent shadow-[0_0_12px_rgb(124_92_255/0.95)]" />
                )}

                <div
                  data-segment-card={seg.id}
                  onPointerDown={(e) => handleCardPointerDown(seg, idx, e)}
                  className={clsx(
                    "flex w-[222px] shrink-0 flex-col overflow-hidden rounded-xl border bg-panel transition-all",
                    segments.length >= 2 && "cursor-grab active:cursor-grabbing",
                    isDraggingThis
                      ? "border-dashed border-accent/60 opacity-35"
                      : isPlayingSeq
                      ? "border-accent ring-2 ring-accent/60 shadow-[0_0_16px_rgb(124_92_255/0.35)]"
                      : isSelected
                      ? "border-accent/80 ring-1 ring-accent/45"
                      : isEditing
                      ? "border-emerald-400/70 ring-1 ring-emerald-400/50"
                      : "border-border hover:border-border-strong"
                  )}
                >
                  <button
                    type="button"
                    draggable={false}
                    onClick={() => {
                      if (suppressClickRef.current) return;
                      onSelectSegment(seg, idx);
                    }}
                    className="relative flex items-center gap-2 p-2 text-left transition-colors hover:bg-panel-hover"
                  >
                    <span className="absolute left-1.5 top-1.5 z-10 inline-flex items-center gap-0.5 rounded bg-black/75 px-1.5 py-0.5 font-mono text-[9px] font-bold text-white">
                      {segments.length >= 2 && (
                        <GripVertical size={9} className="text-white/75" />
                      )}
                      #{idx + 1}
                    </span>
                    <div className="h-12 w-16 shrink-0 overflow-hidden rounded-md border border-border bg-bg">
                      <OutputThumb
                        output={seg.source}
                        compact
                        showPlayOverlay={false}
                        imgClassName="pointer-events-none h-full w-full select-none object-cover"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-mono text-[10.5px] font-medium text-text">
                        {seg.source.filename}
                      </div>
                      <div className="mt-1 font-mono text-[10px] tabular-nums text-accent-hover">
                        {formatTimecode(seg.startS)} → {formatTimecode(seg.endS)}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1 font-mono text-[9.5px] tabular-nums text-faint">
                        <span>{effDur.toFixed(2)}s</span>
                        {seg.mediaKind === "image" && (
                          <span className="rounded bg-purple-500/20 px-1 text-[9px] font-semibold text-purple-300">
                            {t.editorImageBadge}
                          </span>
                        )}
                        {seg.mediaKind === "image" && seg.kenBurns !== "none" && (
                          <span className="rounded bg-accent/20 px-1 text-[9px] text-accent-hover">
                            KB
                          </span>
                        )}
                        {Math.abs(seg.speed - 1) > 0.01 && (
                          <span className="rounded bg-accent/20 px-1 text-[9px] text-accent-hover">
                            {Number(seg.speed.toFixed(2))}x
                          </span>
                        )}
                        {seg.direction === "reverse" && (
                          <span className="rounded bg-amber-500/20 px-1 text-[9px] text-amber-300">
                            ↺
                          </span>
                        )}
                        {seg.direction === "boomerang" && (
                          <span className="rounded bg-amber-500/20 px-1 text-[9px] text-amber-300">
                            ⇄
                          </span>
                        )}
                        {Math.abs(seg.volume - 1) > 0.01 && !seg.mute && (
                          <span className="rounded bg-sky-500/20 px-1 text-[9px] text-sky-300">
                            {Math.round(seg.volume * 100)}%
                          </span>
                        )}
                        {(seg.fadeInS > 0.01 || seg.fadeOutS > 0.01) && (
                          <span className="rounded bg-emerald-500/20 px-1 text-[9px] text-emerald-300">
                            {t.editorBadgeFade}
                          </span>
                        )}
                        {seg.textOverlay && seg.textOverlay.text.trim() && (
                          <span className="rounded bg-yellow-500/20 px-1 text-[9px] font-semibold text-yellow-200">
                            T
                          </span>
                        )}
                      </div>
                    </div>
                  </button>

                  <div
                    data-no-drag="true"
                    className="flex items-center justify-between border-t border-border/70 bg-bg-elev/60 px-1.5 py-1"
                  >
                    <div className="flex items-center gap-0.5">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => onMoveSegment(idx, -1)}
                        title={t.editorMoveLeft}
                        className="rounded p-1 text-muted hover:text-text disabled:opacity-30"
                      >
                        <ArrowLeft size={11} />
                      </button>
                      <button
                        type="button"
                        disabled={idx === segments.length - 1}
                        onClick={() => onMoveSegment(idx, 1)}
                        title={t.editorMoveRight}
                        className="rounded p-1 text-muted hover:text-text disabled:opacity-30"
                      >
                        <ArrowRight size={11} />
                      </button>
                      <button
                        type="button"
                        onClick={() => onEditSegmentCut(seg)}
                        title={t.editorEditSegmentCut}
                        className="rounded p-1 text-muted hover:text-accent-hover"
                      >
                        <Scissors size={11} />
                      </button>
                      <button
                        type="button"
                        onClick={() => onInspectSegmentEffects(seg)}
                        title={t.editorEffectsBtn}
                        className={clsx(
                          "rounded p-1 transition-colors",
                          isSelected || hasFx
                            ? "text-accent-hover"
                            : "text-muted hover:text-text"
                        )}
                      >
                        <SlidersHorizontal size={11} />
                      </button>
                      {seg.mediaKind !== "image" && (
                        <button
                          type="button"
                          onClick={() => onToggleMute(seg.id)}
                          title={t.editorMuteSegment}
                          className={clsx(
                            "rounded p-1 transition-colors",
                            seg.mute ? "text-amber-300" : "text-muted hover:text-text"
                          )}
                        >
                          {seg.mute ? <VolumeX size={11} /> : <Volume2 size={11} />}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onDuplicateSegment(idx)}
                        title={t.editorDuplicateSegment}
                        className="rounded p-1 text-muted hover:text-text"
                      >
                        <Copy size={11} />
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => onRemoveSegment(seg.id)}
                      title={t.delete}
                      className="rounded p-1 text-muted hover:text-danger"
                    >
                      <Trash2 size={11} />
                    </button>
                  </div>
                </div>

                {!isLast && (
                  <div data-no-drag="true" className="flex items-center justify-center">
                    <button
                      type="button"
                      data-transition-btn={seg.id}
                      onClick={(e) => {
                        const rect = e.currentTarget.getBoundingClientRect();
                        setTransPopover((cur) =>
                          cur?.segId === seg.id ? null : { segId: seg.id, anchorRect: rect }
                        );
                      }}
                      title={
                        clampedTr.type !== "none"
                          ? `${transitionLabel(clampedTr.type)} (${clampedTr.durationS.toFixed(1)}s)`
                          : t.editorTransitionLabel
                      }
                      className={clsx(
                        "flex h-14 min-w-[30px] flex-col items-center justify-center gap-0.5 rounded-lg border px-1 text-[9px] font-medium transition-colors",
                        clampedTr.type !== "none"
                          ? "border-accent/60 bg-accent/20 text-accent-hover shadow-[0_0_10px_rgb(124_92_255/0.22)] hover:bg-accent/30"
                          : "border-dashed border-border bg-panel/45 text-faint hover:border-accent/50 hover:text-text"
                      )}
                    >
                      <Blend size={11} />
                      {clampedTr.type !== "none" && (
                        <span className="font-mono text-[8.5px] tabular-nums">
                          {clampedTr.durationS.toFixed(1)}s
                        </span>
                      )}
                    </button>
                  </div>
                )}

                {isLast && showInsertBarAt(segments.length) && (
                  <div className="pointer-events-none absolute -right-1.5 bottom-1 top-1 z-20 w-1 rounded-full bg-accent shadow-[0_0_12px_rgb(124_92_255/0.95)]" />
                )}
              </div>
            );
          })}
        </div>
      )}

      {transPopover &&
        (() => {
          const segIdx = segments.findIndex((s) => s.id === transPopover.segId);
          const seg = segIdx >= 0 ? segments[segIdx] : null;
          const rightSeg = segIdx >= 0 ? segments[segIdx + 1] : undefined;
          if (!seg || !rightSeg) return null;

          const clamped = getClampedTransitionOut(seg, rightSeg);
          const popWidth = 264;
          const popHeight = 276;
          const left = clamp(
            transPopover.anchorRect.left + transPopover.anchorRect.width / 2 - popWidth / 2,
            12,
            Math.max(12, window.innerWidth - popWidth - 12)
          );
          const top = Math.max(12, transPopover.anchorRect.top - popHeight - 8);
          const curType = seg.transitionOut?.type || "none";
          const curDur = seg.transitionOut?.durationS ?? 0.5;

          return createPortal(
            <div
              ref={popoverRef}
              style={{ left, top, width: popWidth }}
              className="fixed z-50 rounded-xl border border-border-strong bg-panel/95 p-3 shadow-[var(--shadow-pop)] backdrop-blur-md"
            >
              <div className="mb-2 flex items-center justify-between text-[11px] font-semibold text-text">
                <span className="inline-flex items-center gap-1.5">
                  <Blend size={12} className="text-accent" />
                  {t.editorTransitionLabel} #{segIdx + 1} → #{segIdx + 2}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-1">
                {TRANSITION_TYPES.map((tt) => (
                  <button
                    key={tt}
                    type="button"
                    onClick={() =>
                      onUpdateTransition(
                        seg.id,
                        { type: tt, durationS: curDur > 0 ? curDur : 0.5 },
                        { recordUndo: true }
                      )
                    }
                    className={clsx(
                      "rounded-md border px-2 py-1 text-left text-[10.5px] font-medium transition-colors",
                      curType === tt
                        ? "border-accent bg-accent/25 text-accent-hover"
                        : "border-border bg-bg-elev text-muted hover:text-text"
                    )}
                  >
                    {transitionLabel(tt)}
                  </button>
                ))}
              </div>

              {curType !== "none" && (
                <div className="mt-2.5 border-t border-border/70 pt-2">
                  <div className="mb-1 flex items-center justify-between text-[10px] text-muted">
                    <span>{t.editorTransitionDuration}</span>
                    <span className="font-mono text-accent-hover">{curDur.toFixed(1)}s</span>
                  </div>
                  <div className="mb-1.5 flex flex-wrap gap-1">
                    {TRANSITION_DURATIONS.map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() =>
                          onUpdateTransition(
                            seg.id,
                            { type: curType, durationS: d },
                            { recordUndo: true }
                          )
                        }
                        className={clsx(
                          "rounded border px-1.5 py-0.5 font-mono text-[9.5px]",
                          Math.abs(curDur - d) < 0.05
                            ? "border-accent bg-accent/25 text-accent-hover"
                            : "border-border bg-bg-elev text-muted hover:text-text"
                        )}
                      >
                        {d}s
                      </button>
                    ))}
                  </div>
                  <input
                    type="range"
                    min={0.1}
                    max={2}
                    step={0.1}
                    value={clamp(curDur, 0.1, 2)}
                    onPointerDown={onBeginUndoBatch}
                    onChange={(e) =>
                      onUpdateTransition(
                        seg.id,
                        { type: curType, durationS: Number(e.target.value) },
                        { recordUndo: false }
                      )
                    }
                    className="h-1.5 w-full cursor-pointer accent-[var(--color-accent)]"
                  />
                  {clamped.type !== "none" && clamped.durationS + 0.02 < curDur && (
                    <div className="mt-1 text-[9.5px] text-amber-300">
                      {format(t.editorTransitionClamped, clamped.durationS.toFixed(2))}
                    </div>
                  )}
                </div>
              )}

              {segments.length >= 2 && (
                <button
                  type="button"
                  onClick={() => {
                    onApplyTransitionToAll({
                      type: curType,
                      durationS: curType === "none" ? 0.5 : curDur,
                    });
                    setTransPopover(null);
                  }}
                  className="mt-2.5 w-full rounded-lg border border-border bg-bg-elev py-1.5 text-[10.5px] font-semibold text-muted transition-colors hover:border-accent/50 hover:text-text"
                >
                  {t.editorApplyTransitionAll}
                </button>
              )}
            </div>,
            document.body
          );
        })()}

      {dragState &&
        createPortal(
          <div
            style={{
              left: dragState.x + 12,
              top: dragState.y - 18,
            }}
            className="pointer-events-none fixed z-50 flex w-[190px] items-center gap-2 rounded-xl border border-accent bg-panel/95 p-2 shadow-[var(--shadow-pop)] backdrop-blur-md"
          >
            <div className="h-9 w-12 shrink-0 overflow-hidden rounded border border-border bg-bg">
              <OutputThumb
                output={dragState.segment.source}
                compact
                showPlayOverlay={false}
                imgClassName="h-full w-full object-cover"
              />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1 text-[10px] font-bold text-accent-hover">
                <span>#{dragState.fromIdx + 1}</span>
                <span className="truncate font-mono font-normal text-text">
                  {dragState.segment.source.filename}
                </span>
              </div>
              <div className="font-mono text-[9.5px] tabular-nums text-muted">
                {formatTimecode(dragState.segment.startS)} →{" "}
                {formatTimecode(dragState.segment.endS)}
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
