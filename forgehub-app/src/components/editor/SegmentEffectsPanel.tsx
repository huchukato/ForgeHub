import clsx from "clsx";
import {
  ArrowLeftRight,
  Clock,
  Download,
  Gauge,
  Move,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Type,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import type {
  KenBurnsEffect,
  SegmentDirection,
  TextOverlayPosition,
} from "../../api";
import { format, useT } from "../../i18n";
import {
  clamp,
  createDefaultTextOverlay,
  formatTimecode,
  getSegmentEffectiveDuration,
  KEN_BURNS_OPTIONS,
  MAX_REVERSE_RAW_DURATION_S,
  segmentHasEffects,
  type SegmentTextOverlay,
  TEXT_COLOR_SWATCHES,
  type TimelineSegment,
} from "./types";

interface Props {
  segment: TimelineSegment;
  segmentIndex: number;
  onBeginBatch: () => void;
  onUpdate: (
    segId: string,
    patch: Partial<
      Pick<
        TimelineSegment,
        | "endS"
        | "speed"
        | "direction"
        | "volume"
        | "mute"
        | "fadeInS"
        | "fadeOutS"
        | "kenBurns"
        | "textOverlay"
      >
    >,
    opts?: { recordUndo?: boolean }
  ) => void;
  onClose: () => void;
}

const INSPECTOR_SPEED_PRESETS = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;
const IMAGE_DUR_PRESETS = [1.5, 2, 3, 5, 8] as const;
const FADE_PRESETS = [0, 0.3, 0.5, 1.0] as const;

export default function SegmentEffectsPanel({
  segment,
  segmentIndex,
  onBeginBatch,
  onUpdate,
  onClose,
}: Props) {
  const t = useT();
  const rawDur = Math.max(0.05, segment.endS - segment.startS);
  const effDur = getSegmentEffectiveDuration(segment);
  const reverseBlocked = rawDur > MAX_REVERSE_RAW_DURATION_S;
  const maxFade = Math.max(0.1, Number((effDur * 0.5).toFixed(2)));
  const hasAny = segmentHasEffects(segment);

  const directions: Array<{ id: SegmentDirection; label: string }> = [
    { id: "normal", label: t.editorDirNormal },
    { id: "reverse", label: t.editorDirReverse },
    { id: "boomerang", label: t.editorDirBoomerang },
  ];

  const kbLabel = (kb: KenBurnsEffect): string => {
    switch (kb) {
      case "zoom_in":
        return t.editorKbZoomIn;
      case "zoom_out":
        return t.editorKbZoomOut;
      case "pan_left":
        return t.editorKbPanLeft;
      case "pan_right":
        return t.editorKbPanRight;
      default:
        return t.editorKbNone;
    }
  };

  const curText: SegmentTextOverlay = segment.textOverlay ?? createDefaultTextOverlay();
  const patchText = (
    patch: Partial<SegmentTextOverlay>,
    opts?: { recordUndo?: boolean }
  ) => {
    const next: SegmentTextOverlay = { ...curText, ...patch };
    onUpdate(segment.id, { textOverlay: next }, opts);
  };
  const isImage = segment.mediaKind === "image";

  return (
    <div className="flex h-full flex-col bg-bg-elev">
      {/* Sticky Drawer Header */}
      <div className="shrink-0 border-b border-border bg-panel/90 px-3.5 py-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <SlidersHorizontal size={13} className="shrink-0 text-accent" />
            <span className="truncate text-[12px] font-bold text-text">
              {format(t.editorSegmentEffectsTitle, segmentIndex + 1)}
            </span>
            <span className="shrink-0 rounded border border-border bg-bg-elev px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-accent-hover">
              {Math.abs(effDur - rawDur) > 0.02
                ? `${rawDur.toFixed(1)}s → ${effDur.toFixed(1)}s`
                : `${effDur.toFixed(2)}s`}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {hasAny && (
              <button
                type="button"
                onClick={() =>
                  onUpdate(
                    segment.id,
                    {
                      speed: 1,
                      direction: "normal",
                      volume: 1,
                      fadeInS: 0,
                      fadeOutS: 0,
                      kenBurns: "none",
                      textOverlay: null,
                    },
                    { recordUndo: true }
                  )
                }
                title={t.editorResetEffects}
                className="inline-flex items-center gap-1 rounded-md border border-border bg-bg-elev px-2 py-1 text-[10px] font-medium text-muted transition-colors hover:border-accent/50 hover:text-text"
              >
                <RotateCcw size={10} />
                <span>{t.editorResetEffects}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              title={`${t.close} (Esc)`}
              aria-label={t.close}
              className="rounded-md border border-border bg-bg-elev p-1 text-muted transition-colors hover:border-border-strong hover:text-text"
            >
              <X size={13} />
            </button>
          </div>
        </div>

        <div className="mt-1.5 flex items-center justify-between gap-2 text-[10px]">
          <span
            title={segment.source.filename}
            className="min-w-0 truncate font-mono text-muted"
          >
            {segment.source.filename}
          </span>
          <span className="shrink-0 rounded border border-border/80 bg-bg/80 px-1.5 py-0.5 font-mono tabular-nums text-faint">
            {isImage
              ? "IMG"
              : `${formatTimecode(segment.startS)} – ${formatTimecode(segment.endS)}`}
          </span>
        </div>
      </div>

      {/* Scrollable Vertical Body */}
      <div className="flex-1 space-y-3 overflow-y-auto p-3.5">
        {isImage ? (
          <>
            {/* Image Card Duration */}
            <div className="rounded-xl border border-border bg-panel/60 p-2.5">
              <div className="mb-1.5 flex items-center justify-between text-[10.5px]">
                <span className="inline-flex items-center gap-1 font-semibold uppercase tracking-[0.06em] text-muted">
                  <Clock size={11} className="text-accent" />
                  {t.editorImageDurationLabel}
                </span>
                <span className="rounded border border-border bg-bg-elev px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-accent-hover">
                  {rawDur.toFixed(1)}s
                </span>
              </div>
              <div className="mb-2 flex flex-wrap gap-1">
                {IMAGE_DUR_PRESETS.map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => onUpdate(segment.id, { endS: d }, { recordUndo: true })}
                    className={clsx(
                      "rounded-md border px-2 py-0.5 font-mono text-[10px] transition-colors",
                      Math.abs(rawDur - d) < 0.05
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
                min={0.5}
                max={30}
                step={0.5}
                value={clamp(rawDur, 0.5, 30)}
                onPointerDown={onBeginBatch}
                onChange={(e) =>
                  onUpdate(
                    segment.id,
                    { endS: clamp(Number(e.target.value), 0.5, 30) },
                    { recordUndo: false }
                  )
                }
                className="h-1.5 w-full cursor-pointer accent-[var(--color-accent)]"
              />
            </div>

            {/* Ken Burns Motion */}
            <div className="rounded-xl border border-border bg-panel/60 p-2.5">
              <div className="mb-1.5 flex items-center justify-between text-[10.5px]">
                <span className="inline-flex items-center gap-1 font-semibold uppercase tracking-[0.06em] text-muted">
                  <Move size={11} className="text-accent" />
                  {t.editorKenBurnsLabel}
                </span>
              </div>
              <div className="flex flex-wrap gap-1">
                {KEN_BURNS_OPTIONS.map((kb) => (
                  <button
                    key={kb}
                    type="button"
                    onClick={() => onUpdate(segment.id, { kenBurns: kb }, { recordUndo: true })}
                    className={clsx(
                      "rounded-lg border px-2.5 py-1 text-[10.5px] font-medium transition-colors",
                      segment.kenBurns === kb
                        ? "border-accent bg-accent/25 text-accent-hover"
                        : "border-border bg-bg-elev text-muted hover:text-text"
                    )}
                  >
                    {kbLabel(kb)}
                  </button>
                ))}
              </div>
            </div>
          </>
        ) : (
          <>
            {/* Speed */}
            <div className="rounded-xl border border-border bg-panel/60 p-2.5">
              <div className="mb-1.5 flex items-center justify-between text-[10.5px]">
                <span className="inline-flex items-center gap-1 font-semibold uppercase tracking-[0.06em] text-muted">
                  <Gauge size={11} className="text-accent" />
                  {t.editorSpeedLabel}
                </span>
                <button
                  type="button"
                  onClick={() => onUpdate(segment.id, { speed: 1 }, { recordUndo: true })}
                  title="1.00x"
                  className="rounded border border-border bg-bg-elev px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-accent-hover hover:border-accent/50"
                >
                  {segment.speed.toFixed(2)}x
                </button>
              </div>
              <div className="mb-2 flex flex-wrap gap-1">
                {INSPECTOR_SPEED_PRESETS.map((spd) => {
                  const active = Math.abs(segment.speed - spd) < 0.01;
                  return (
                    <button
                      key={spd}
                      type="button"
                      onClick={() => onUpdate(segment.id, { speed: spd }, { recordUndo: true })}
                      className={clsx(
                        "rounded-md border px-1.5 py-0.5 font-mono text-[10px] transition-colors",
                        active
                          ? "border-accent bg-accent/25 text-accent-hover"
                          : "border-border bg-bg-elev text-muted hover:text-text"
                      )}
                    >
                      {spd}x
                    </button>
                  );
                })}
              </div>
              <input
                type="range"
                min={0.25}
                max={4}
                step={0.05}
                value={segment.speed}
                onPointerDown={onBeginBatch}
                onChange={(e) =>
                  onUpdate(
                    segment.id,
                    { speed: clamp(Number(e.target.value), 0.25, 4) },
                    { recordUndo: false }
                  )
                }
                className="h-1.5 w-full cursor-pointer accent-[var(--color-accent)]"
              />
            </div>

            {/* Direction */}
            <div className="rounded-xl border border-border bg-panel/60 p-2.5">
              <div className="mb-1.5 flex items-center justify-between text-[10.5px]">
                <span className="inline-flex items-center gap-1 font-semibold uppercase tracking-[0.06em] text-muted">
                  <ArrowLeftRight size={11} className="text-accent" />
                  {t.editorDirectionLabel}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1">
                {directions.map((d) => {
                  const disabled = reverseBlocked && d.id !== "normal";
                  const active = segment.direction === d.id;
                  return (
                    <button
                      key={d.id}
                      type="button"
                      disabled={disabled}
                      onClick={() =>
                        onUpdate(segment.id, { direction: d.id }, { recordUndo: true })
                      }
                      className={clsx(
                        "rounded-lg border px-2 py-1.5 text-[10.5px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40",
                        active
                          ? "border-accent bg-accent/25 text-accent-hover"
                          : "border-border bg-bg-elev text-muted hover:text-text"
                      )}
                    >
                      {d.label}
                    </button>
                  );
                })}
              </div>
              {reverseBlocked && (
                <div className="mt-1.5 text-[10px] text-amber-300">
                  {format(t.editorReverseLimitHint, MAX_REVERSE_RAW_DURATION_S)}
                </div>
              )}
            </div>

            {/* Volume */}
            <div className="rounded-xl border border-border bg-panel/60 p-2.5">
              <div className="mb-1.5 flex items-center justify-between text-[10.5px]">
                <span className="inline-flex items-center gap-1 font-semibold uppercase tracking-[0.06em] text-muted">
                  {segment.mute ? (
                    <VolumeX size={11} className="text-amber-300" />
                  ) : (
                    <Volume2 size={11} className="text-accent" />
                  )}
                  {t.editorVolumeLabel}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      onUpdate(segment.id, { mute: !segment.mute }, { recordUndo: true })
                    }
                    title={t.editorMuteSegment}
                    className={clsx(
                      "rounded border px-1.5 py-0.5 text-[10px] transition-colors",
                      segment.mute
                        ? "border-amber-400/60 bg-amber-400/15 text-amber-300"
                        : "border-border bg-bg-elev text-muted hover:text-text"
                    )}
                  >
                    {segment.mute ? <VolumeX size={10} /> : <Volume2 size={10} />}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdate(segment.id, { volume: 1, mute: false }, { recordUndo: true })
                    }
                    title="100%"
                    className="rounded border border-border bg-bg-elev px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-accent-hover hover:border-accent/50"
                  >
                    {Math.round(segment.volume * 100)}%
                  </button>
                </div>
              </div>
              <input
                type="range"
                min={0}
                max={2}
                step={0.05}
                disabled={segment.mute}
                value={segment.volume}
                onPointerDown={onBeginBatch}
                onChange={(e) =>
                  onUpdate(
                    segment.id,
                    { volume: clamp(Number(e.target.value), 0, 2) },
                    { recordUndo: false }
                  )
                }
                className="mt-1 h-1.5 w-full cursor-pointer accent-[var(--color-accent)] disabled:opacity-40"
              />
              <div className="mt-1 flex justify-between font-mono text-[9.5px] text-faint">
                <span>0%</span>
                <span>100%</span>
                <span>200%</span>
              </div>
            </div>
          </>
        )}

        {/* Fade In / Out */}
        <div className="rounded-xl border border-border bg-panel/60 p-2.5">
          <div className="mb-1.5 flex items-center justify-between text-[10.5px]">
            <span className="inline-flex items-center gap-1 font-semibold uppercase tracking-[0.06em] text-muted">
              <Sparkles size={11} className="text-accent" />
              {t.editorFadeInLabel} / {t.editorFadeOutLabel}
            </span>
            <span className="font-mono text-[9.5px] text-faint">max {maxFade.toFixed(2)}s</span>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <div className="mb-1 flex items-center justify-between text-[10px] text-muted">
                <span>{t.editorFadeInLabel}</span>
                <span className="font-mono text-text">
                  {Math.min(segment.fadeInS, maxFade).toFixed(1)}s
                </span>
              </div>
              <div className="mb-1 flex flex-wrap gap-0.5">
                {FADE_PRESETS.map((val) => {
                  const clampedVal = clamp(val, 0, maxFade);
                  const active = Math.abs(segment.fadeInS - clampedVal) < 0.05;
                  return (
                    <button
                      key={val}
                      type="button"
                      disabled={val > 0 && maxFade < 0.1}
                      onClick={() =>
                        onUpdate(segment.id, { fadeInS: clampedVal }, { recordUndo: true })
                      }
                      className={clsx(
                        "rounded border px-1 py-0.5 font-mono text-[9.5px] disabled:opacity-35",
                        active
                          ? "border-accent bg-accent/25 text-accent-hover"
                          : "border-border bg-bg-elev text-muted hover:text-text"
                      )}
                    >
                      {val}s
                    </button>
                  );
                })}
              </div>
              <input
                type="range"
                min={0}
                max={Math.min(5, maxFade)}
                step={0.1}
                value={Math.min(segment.fadeInS, maxFade)}
                onPointerDown={onBeginBatch}
                onChange={(e) =>
                  onUpdate(
                    segment.id,
                    { fadeInS: clamp(Number(e.target.value), 0, maxFade) },
                    { recordUndo: false }
                  )
                }
                className="h-1 w-full cursor-pointer accent-[var(--color-accent)]"
              />
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between text-[10px] text-muted">
                <span>{t.editorFadeOutLabel}</span>
                <span className="font-mono text-text">
                  {Math.min(segment.fadeOutS, maxFade).toFixed(1)}s
                </span>
              </div>
              <div className="mb-1 flex flex-wrap gap-0.5">
                {FADE_PRESETS.map((val) => {
                  const clampedVal = clamp(val, 0, maxFade);
                  const active = Math.abs(segment.fadeOutS - clampedVal) < 0.05;
                  return (
                    <button
                      key={val}
                      type="button"
                      disabled={val > 0 && maxFade < 0.1}
                      onClick={() =>
                        onUpdate(segment.id, { fadeOutS: clampedVal }, { recordUndo: true })
                      }
                      className={clsx(
                        "rounded border px-1 py-0.5 font-mono text-[9.5px] disabled:opacity-35",
                        active
                          ? "border-accent bg-accent/25 text-accent-hover"
                          : "border-border bg-bg-elev text-muted hover:text-text"
                      )}
                    >
                      {val}s
                    </button>
                  );
                })}
              </div>
              <input
                type="range"
                min={0}
                max={Math.min(5, maxFade)}
                step={0.1}
                value={Math.min(segment.fadeOutS, maxFade)}
                onPointerDown={onBeginBatch}
                onChange={(e) =>
                  onUpdate(
                    segment.id,
                    { fadeOutS: clamp(Number(e.target.value), 0, maxFade) },
                    { recordUndo: false }
                  )
                }
                className="h-1 w-full cursor-pointer accent-[var(--color-accent)]"
              />
            </div>
          </div>
        </div>

        {/* Text / Caption Overlay Card (vertical stack) */}
        <div className="space-y-2.5 rounded-xl border border-border bg-panel/60 p-2.5 text-[10.5px]">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1 font-semibold uppercase tracking-[0.06em] text-muted">
              <Type size={11} className="text-accent" />
              {t.editorTextOverlayLabel}
            </span>
            {curText.text.trim().length > 0 && (
              <button
                type="button"
                onClick={() =>
                  onUpdate(segment.id, { textOverlay: null }, { recordUndo: true })
                }
                title={t.editorTextClear}
                className="inline-flex items-center gap-1 rounded border border-border bg-bg-elev px-1.5 py-0.5 text-[9.5px] text-muted transition-colors hover:border-danger/50 hover:text-danger"
              >
                <X size={10} />
                <span>{t.editorTextClear}</span>
              </button>
            )}
          </div>

          <textarea
            rows={2}
            value={curText.text}
            placeholder={t.editorTextPlaceholder}
            onFocus={onBeginBatch}
            onChange={(e) => patchText({ text: e.target.value }, { recordUndo: false })}
            className="w-full resize-none rounded-lg border border-border bg-bg-elev px-2.5 py-1.5 text-[11px] leading-snug text-text outline-none focus:border-accent/60"
          />

          <div className="grid grid-cols-3 gap-1">
            {(
              [
                { id: "top", label: t.editorTextTop },
                { id: "center", label: t.editorTextCenter },
                { id: "bottom", label: t.editorTextBottom },
              ] as Array<{ id: TextOverlayPosition; label: string }>
            ).map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => patchText({ position: p.id }, { recordUndo: true })}
                className={clsx(
                  "rounded-md border px-2 py-1 text-[10px] font-medium transition-colors",
                  curText.position === p.id
                    ? "border-accent bg-accent/25 text-accent-hover"
                    : "border-border bg-bg-elev text-muted hover:text-text"
                )}
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 text-muted">
            <span className="w-14 shrink-0 text-[10px]">{t.editorTextSize}</span>
            <input
              type="range"
              min={16}
              max={96}
              step={2}
              value={curText.fontSize}
              onPointerDown={onBeginBatch}
              onChange={(e) =>
                patchText({ fontSize: Number(e.target.value) }, { recordUndo: false })
              }
              className="h-1.5 flex-1 cursor-pointer accent-[var(--color-accent)]"
            />
            <span className="w-9 text-right font-mono text-[10px] tabular-nums text-text">
              {curText.fontSize}px
            </span>
          </div>

          <div className="flex items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {TEXT_COLOR_SWATCHES.map((col) => (
                <button
                  key={col}
                  type="button"
                  onClick={() => patchText({ color: col }, { recordUndo: true })}
                  style={{ backgroundColor: col }}
                  title={col}
                  className={clsx(
                    "h-4 w-4 rounded-full border transition-transform",
                    curText.color.toLowerCase() === col
                      ? "scale-110 border-accent ring-1 ring-accent"
                      : "border-white/30 hover:scale-105"
                  )}
                />
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2 text-muted">
            <span className="w-14 shrink-0 text-[10px]">{t.editorTextBoxOpacity}</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={curText.bgOpacity}
              onPointerDown={onBeginBatch}
              onChange={(e) =>
                patchText({ bgOpacity: Number(e.target.value) }, { recordUndo: false })
              }
              className="h-1.5 flex-1 cursor-pointer accent-[var(--color-accent)]"
            />
            <span className="w-9 text-right font-mono text-[10px] tabular-nums text-text">
              {Math.round(curText.bgOpacity * 100)}%
            </span>
          </div>
        </div>
      </div>

      {/* Sticky Drawer Footer: quick return to Export */}
      <div className="shrink-0 border-t border-border bg-panel/80 px-3.5 py-2.5">
        <button
          type="button"
          onClick={onClose}
          className="flex w-full items-center justify-between rounded-lg border border-border bg-bg-elev px-3 py-1.5 text-[11px] font-medium text-text transition-colors hover:border-accent/50 hover:text-accent-hover"
        >
          <span className="inline-flex items-center gap-1.5">
            <Download size={12} className="text-accent" />
            <span>{t.editorExportTitle}</span>
          </span>
          <kbd className="rounded border border-border bg-panel px-1.5 py-0.5 font-mono text-[9.5px] text-faint">
            Esc
          </kbd>
        </button>
      </div>
    </div>
  );
}
