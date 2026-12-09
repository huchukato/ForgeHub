import { useEffect, useRef, useState } from "react";
import { clamp, formatTimecode, MIN_TRIM_GAP_S } from "./types";

interface Props {
  duration: number;
  inTime: number;
  outTime: number;
  currentTime: number;
  filmstripUrl?: string | null;
  disabled?: boolean;
  onChangeIn: (nextIn: number) => void;
  onChangeOut: (nextOut: number) => void;
  onSeek: (nextTime: number) => void;
}

type DragTarget = "in" | "out" | "playhead" | null;

export default function TrimRangeBar({
  duration,
  inTime,
  outTime,
  currentTime,
  filmstripUrl = null,
  disabled = false,
  onChangeIn,
  onChangeOut,
  onSeek,
}: Props) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState<DragTarget>(null);
  const [stripError, setStripError] = useState(false);

  useEffect(() => {
    setStripError(false);
  }, [filmstripUrl]);

  const safeDur = duration > 0 ? duration : 1;
  const safeIn = clamp(inTime, 0, Math.max(0, safeDur - MIN_TRIM_GAP_S));
  const safeOut = clamp(outTime, Math.min(safeDur, safeIn + MIN_TRIM_GAP_S), safeDur);
  const safeCur = clamp(currentTime, 0, safeDur);

  const inPct = (safeIn / safeDur) * 100;
  const outPct = (safeOut / safeDur) * 100;
  const curPct = (safeCur / safeDur) * 100;

  function timeFromClientX(clientX: number): number {
    const el = trackRef.current;
    if (!el || duration <= 0) return 0;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return 0;
    const ratio = clamp((clientX - rect.left) / rect.width, 0, 1);
    return ratio * duration;
  }

  function applyDrag(target: Exclude<DragTarget, null>, clientX: number) {
    const t = timeFromClientX(clientX);
    if (target === "in") {
      const next = clamp(t, 0, Math.max(0, safeOut - MIN_TRIM_GAP_S));
      onChangeIn(next);
      onSeek(next);
    } else if (target === "out") {
      const next = clamp(t, Math.min(safeDur, safeIn + MIN_TRIM_GAP_S), safeDur);
      onChangeOut(next);
      onSeek(next);
    } else {
      onSeek(clamp(t, 0, safeDur));
    }
  }

  function startDrag(target: Exclude<DragTarget, null>, e: React.PointerEvent) {
    if (disabled || duration <= 0) return;
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    setDragging(target);
    applyDrag(target, e.clientX);
  }

  function onPointerMove(e: React.PointerEvent) {
    if (!dragging) return;
    applyDrag(dragging, e.clientX);
  }

  function endDrag(e: React.PointerEvent) {
    if (!dragging) return;
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId);
    } catch {
      /* ignore */
    }
    setDragging(null);
  }

  return (
    <div className="select-none space-y-1.5">
      <div
        ref={trackRef}
        onPointerDown={(e) => startDrag("playhead", e)}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        className="relative h-14 cursor-pointer touch-none rounded-lg border border-border bg-bg-elev/90 px-0"
      >
        {/* Inner clipped background layer: filmstrip + curtains + active trim band */}
        <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-lg">
          {filmstripUrl && !stripError && (
            <img
              src={filmstripUrl}
              alt=""
              draggable={false}
              onError={() => setStripError(true)}
              className="h-full w-full select-none object-fill opacity-85"
            />
          )}

          {/* Dimmed outside regions */}
          <div
            style={{ width: `${inPct}%` }}
            className="absolute inset-y-0 left-0 bg-black/68"
          />
          <div
            style={{ left: `${outPct}%`, width: `${Math.max(0, 100 - outPct)}%` }}
            className="absolute inset-y-0 right-0 bg-black/68"
          />

          {/* Active trim window */}
          <div
            style={{ left: `${inPct}%`, width: `${Math.max(0, outPct - inPct)}%` }}
            className="absolute inset-y-0 border-y-2 border-accent bg-accent/12"
          />
        </div>

        {/* Playhead */}
        <div
          style={{ left: `${curPct}%` }}
          className="pointer-events-none absolute inset-y-0 z-10 w-0.5 -translate-x-1/2 bg-white shadow-[0_0_8px_rgba(255,255,255,0.85)]"
        >
          <div className="mx-auto -mt-1 h-2.5 w-2.5 -translate-x-[4px] rotate-45 rounded-[2px] bg-white" />
        </div>

        {/* In handle */}
        <button
          type="button"
          aria-label="Trim start"
          disabled={disabled}
          onPointerDown={(e) => startDrag("in", e)}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          style={{ left: `${inPct}%` }}
          title={`In: ${formatTimecode(safeIn)}`}
          className="absolute inset-y-0 z-20 flex w-3 -translate-x-1/2 cursor-ew-resize items-center justify-center rounded-l-md bg-accent text-white shadow-[0_0_10px_rgb(124_92_255/0.6)] hover:bg-accent-hover focus:outline-none disabled:opacity-40"
        >
          <span className="h-4 w-0.5 rounded-full bg-white/90" />
        </button>

        {/* Out handle */}
        <button
          type="button"
          aria-label="Trim end"
          disabled={disabled}
          onPointerDown={(e) => startDrag("out", e)}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          style={{ left: `${outPct}%` }}
          title={`Out: ${formatTimecode(safeOut)}`}
          className="absolute inset-y-0 z-20 flex w-3 -translate-x-1/2 cursor-ew-resize items-center justify-center rounded-r-md bg-accent text-white shadow-[0_0_10px_rgb(124_92_255/0.6)] hover:bg-accent-hover focus:outline-none disabled:opacity-40"
        >
          <span className="h-4 w-0.5 rounded-full bg-white/90" />
        </button>
      </div>

      <div className="flex items-center justify-between font-mono text-[10px] tabular-nums text-faint">
        <span>00:00.00</span>
        <span className="text-muted">{formatTimecode(safeCur)}</span>
        <span>{formatTimecode(duration)}</span>
      </div>
    </div>
  );
}
