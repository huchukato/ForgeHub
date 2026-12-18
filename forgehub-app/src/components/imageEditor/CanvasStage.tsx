import { useEffect, useMemo, useRef } from "react";
import type { ImageEditor } from "./useImageEditor";
import type { Layer } from "./types";

interface Props {
  editor: ImageEditor;
}

export default function CanvasStage({ editor }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sizeRef = useRef({ w: 0, h: 0 });
  const drawing = useRef(false);
  const cursorRef = useRef<HTMLDivElement>(null);
  const {
    doc, layers, activeId, tool, brush, textSize, zoom, pan, version, tempRef, strokeOpacityRef,
    textDraft, setTextDraft, commitText, cropRect, applyCrop, cancelCrop,
    onPointerDown, onPointerMove, onPointerUp, setPan, setZoom, setSpace, layerBounds,
    transformBox, startTransform, moveTransform, applyTransform,
    layerRenderCanvas, selPreview, selPath, selMask, selMaskRev,
  } = editor;
  const selTintRef = useRef<HTMLCanvasElement | null>(null);
  const selRimRef = useRef<{ rev: number; c: HTMLCanvasElement } | null>(null);
  const textAreaRef = useRef<HTMLTextAreaElement>(null);
  const active = useMemo(() => layers.find((l) => l.id === activeId) ?? null, [layers, activeId]);
  const moveBox = useMemo(
    () => (tool === "move" && active && !textDraft ? transformBox ?? layerBounds(active) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tool, active, layerBounds, version, textDraft, transformBox],
  );
  const beginHandle = (e: React.PointerEvent, handle: number) => {
    const box = moveBox;
    if (!box || !wrapRef.current) return;
    e.preventDefault();
    e.stopPropagation();
    startTransform();
    const start = box;
    const onMove = (ev: PointerEvent) => {
      const r = wrapRef.current!.getBoundingClientRect();
      moveTransform(handle, start, { x: (ev.clientX - r.left - pan.x) / zoom, y: (ev.clientY - r.top - pan.y) / zoom }, ev.shiftKey);
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      applyTransform();
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  useEffect(() => {
    if (textDraft) {
      const id = setTimeout(() => textAreaRef.current?.focus(), 30);
      return () => clearTimeout(id);
    }
  }, [textDraft]);

  const render = () => {
    const canvas = canvasRef.current;
    const d = doc;
    if (!canvas || !d) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const { w: cw, h: ch } = sizeRef.current;
    ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
    ctx.clearRect(0, 0, cw, ch);
    ctx.save();
    ctx.translate(pan.x, pan.y);
    ctx.scale(zoom, zoom);

    // checkerboard under the document
    const tile = 8;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, d.w, d.h);
    ctx.clip();
    ctx.fillStyle = "#31313a";
    ctx.fillRect(0, 0, d.w, d.h);
    ctx.fillStyle = "#3d3d47";
    for (let y = 0; y < d.h; y += tile * 2) {
      for (let x = 0; x < d.w; x += tile * 2) {
        ctx.fillRect(x, y, tile, tile);
        ctx.fillRect(x + tile, y + tile, tile, tile);
      }
    }
    ctx.restore();

    ctx.strokeStyle = "rgba(255,255,255,0.18)";
    ctx.lineWidth = 1 / zoom;
    ctx.strokeRect(0, 0, d.w, d.h);

    const drawLayer = (l: Layer) => {
      if (!l.visible) return;
      ctx.globalAlpha = l.opacity;
      ctx.globalCompositeOperation = l.blend;
      ctx.drawImage(layerRenderCanvas(l), 0, 0);
    };
    for (const l of layers) drawLayer(l);
    const temp = tempRef.current;
    if (temp) {
      ctx.globalAlpha = strokeOpacityRef.current;
      ctx.globalCompositeOperation = "source-over";
      ctx.drawImage(temp, 0, 0);
    }
    const sm = selMask.current;
    if (sm && selMaskRev.current > 0) {
      if (brush.selView === "ants") {
        // marching-ants outline: rim = mask minus its 2px erosion, filled with a
        // checkerboard pattern (cached per mask revision)
        let rim = selRimRef.current;
        if (!rim || rim.rev !== selMaskRev.current || rim.c.width !== sm.width || rim.c.height !== sm.height) {
          const eroded = document.createElement("canvas");
          eroded.width = sm.width;
          eroded.height = sm.height;
          const ec = eroded.getContext("2d")!;
          ec.drawImage(sm, 0, 0);
          ec.globalCompositeOperation = "destination-in";
          ec.drawImage(sm, 2, 0); ec.drawImage(sm, -2, 0);
          ec.drawImage(sm, 0, 2); ec.drawImage(sm, 0, -2);
          const c = document.createElement("canvas");
          c.width = sm.width;
          c.height = sm.height;
          const rc = c.getContext("2d")!;
          rc.drawImage(sm, 0, 0);
          rc.globalCompositeOperation = "destination-out";
          rc.drawImage(eroded, 0, 0);
          const tile = document.createElement("canvas");
          tile.width = tile.height = 12;
          const tc2 = tile.getContext("2d")!;
          tc2.fillStyle = "#fff"; tc2.fillRect(0, 0, 12, 12);
          tc2.fillStyle = "#000"; tc2.fillRect(0, 0, 6, 6); tc2.fillRect(6, 6, 6, 6);
          const pat = rc.createPattern(tile, "repeat")!;
          rc.globalCompositeOperation = "source-in";
          rc.fillStyle = pat;
          rc.fillRect(0, 0, c.width, c.height);
          rim = { rev: selMaskRev.current, c };
          selRimRef.current = rim;
        }
        ctx.drawImage(rim.c, 0, 0);
      } else {
        let tint = selTintRef.current;
        if (!tint || tint.width !== sm.width || tint.height !== sm.height) {
          tint = document.createElement("canvas");
          tint.width = sm.width;
          tint.height = sm.height;
          selTintRef.current = tint;
        }
        const tc = tint.getContext("2d");
        if (tc) {
          tc.globalCompositeOperation = "source-over";
          tc.clearRect(0, 0, tint.width, tint.height);
          tc.drawImage(sm, 0, 0);
          tc.globalCompositeOperation = "source-in";
          tc.fillStyle = "#ff3b30";
          tc.fillRect(0, 0, tint.width, tint.height);
          ctx.globalAlpha = 0.4;
          ctx.globalCompositeOperation = "source-over";
          ctx.drawImage(tint, 0, 0);
          ctx.globalAlpha = 1;
        }
      }
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    ctx.restore();
  };

  // keep the display canvas sized to its container
  const renderRef = useRef<() => void>(() => {});
  renderRef.current = render;
  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;
    const ro = new ResizeObserver(() => {
      const r = wrap.getBoundingClientRect();
      sizeRef.current = { w: r.width, h: r.height };
      canvas.width = Math.max(1, Math.round(r.width * devicePixelRatio));
      canvas.height = Math.max(1, Math.round(r.height * devicePixelRatio));
      canvas.style.width = `${r.width}px`;
      canvas.style.height = `${r.height}px`;
      renderRef.current();
    });
    ro.observe(wrap);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    render();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layers, version, zoom, pan, doc, activeId]);

  const toDoc = (e: React.PointerEvent): { x: number; y: number } => {
    const rect = canvasRef.current!.getBoundingClientRect();
    return { x: (e.clientX - rect.left - pan.x) / zoom, y: (e.clientY - rect.top - pan.y) / zoom };
  };

  const onWheel = (e: React.WheelEvent) => {
    if (!doc) return;
    e.preventDefault();
    const rect = canvasRef.current!.getBoundingClientRect();
    const cx = e.clientX - rect.left;
    const cy = e.clientY - rect.top;
    const factor = Math.exp(-e.deltaY * 0.0015);
    const nz = Math.max(0.05, Math.min(16, zoom * factor));
    setPan({ x: cx - ((cx - pan.x) * nz) / zoom, y: cy - ((cy - pan.y) * nz) / zoom });
    setZoom(nz);
  };

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (e.code === "Space") setSpace(true);
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === "Space") setSpace(false);
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, [setSpace]);

  const cursorClass =
    tool === "eyedropper" ? "cursor-crosshair" : tool === "fill" ? "cursor-pointer" : "cursor-crosshair";

  return (
    <div
      ref={wrapRef}
      className={`relative h-full min-w-0 flex-1 overflow-hidden rounded-xl border border-border bg-[#1b1b21] ${cursorClass}`}
      onWheel={onWheel}
    >
      <canvas
        ref={canvasRef}
        className="absolute inset-0 touch-none"
        onPointerDown={(e) => {
          if (!doc) return;
          try {
            (e.target as Element).setPointerCapture?.(e.pointerId);
          } catch {
            /* pointer already inactive — keep going */
          }
          drawing.current = true;
          onPointerDown(toDoc(e), e.nativeEvent, { x: e.clientX, y: e.clientY });
        }}
        onPointerMove={(e) => {
          const p = toDoc(e);
          const cur = cursorRef.current;
          if (cur && (tool === "brush" || tool === "pencil" || tool === "eraser" || tool === "smudge")) {
            const r = Math.max(2, brush.size * zoom);
            cur.style.width = `${r}px`;
            cur.style.height = `${r}px`;
            cur.style.transform = `translate(${e.clientX - rectLeft(e)}px, ${e.clientY - rectTop(e)}px)`;
            cur.style.display = "block";
          } else if (cur) {
            cur.style.display = "none";
          }
          if (drawing.current) onPointerMove(p, { x: e.clientX, y: e.clientY });
        }}
        onPointerUp={() => {
          drawing.current = false;
          onPointerUp();
        }}
        onPointerLeave={() => {
          if (drawing.current) {
            drawing.current = false;
            onPointerUp();
          }
        }}
      />
      <div
        ref={cursorRef}
        className="pointer-events-none absolute left-0 top-0 hidden rounded-full border border-white/80 mix-blend-difference"
        style={{ boxShadow: "0 0 0 1px rgba(0,0,0,0.6)" }}
      />
      {textDraft && (
        <div
          className="absolute z-10"
          style={{ left: textDraft.x * zoom + pan.x, top: textDraft.y * zoom + pan.y }}
        >
          <textarea
            ref={textAreaRef}
            value={textDraft.value}
            onChange={(e) => setTextDraft({ ...textDraft, value: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                commitText();
              }
              if (e.key === "Escape") setTextDraft(null);
            }}
            placeholder="Type…"
            className="min-w-48 resize rounded-lg border-2 border-accent/70 bg-panel/95 p-2 text-text shadow-lg outline-none"
            style={{
              color: brush.color,
              fontSize: Math.max(12, textSize * zoom),
              fontFamily: brush.fontFamily,
              fontWeight: brush.textStyle.includes("bold") ? 700 : 400,
              fontStyle: brush.textStyle.includes("italic") ? "italic" : "normal",
              textAlign: brush.textAlign,
              lineHeight: 1.2,
            }}
            rows={3}
          />
          <div className="mt-1 text-[9px] text-muted">Enter = apply · Esc = cancel</div>
        </div>
      )}
      {selPreview && (
        <div
          className="pointer-events-none absolute z-10 border border-dashed border-white/80 bg-accent/10"
          style={{
            left: selPreview.x * zoom + pan.x,
            top: selPreview.y * zoom + pan.y,
            width: selPreview.w * zoom,
            height: selPreview.h * zoom,
          }}
        />
      )}
      {selPath && selPath.length > 1 && doc && (
        <svg
          className="pointer-events-none absolute z-10"
          style={{ left: pan.x, top: pan.y, width: doc.w * zoom, height: doc.h * zoom, overflow: "visible" }}
        >
          <polyline
            points={selPath.map((p) => `${p.x * zoom},${p.y * zoom}`).join(" ")}
            fill="rgba(124,92,255,0.15)"
            stroke="rgba(255,255,255,0.9)"
            strokeWidth={1.2}
            strokeDasharray="4 3"
          />
        </svg>
      )}
      {moveBox && (
        <div
          className="pointer-events-none absolute z-10 border border-accent/80"
          style={{
            left: moveBox.x * zoom + pan.x,
            top: moveBox.y * zoom + pan.y,
            width: moveBox.w * zoom,
            height: moveBox.h * zoom,
          }}
        >
          {(["nwse-resize", "ns-resize", "nesw-resize", "ew-resize", "ew-resize", "nesw-resize", "ns-resize", "nwse-resize"] as const).map((cursor, i) => (
            <span
              key={i}
              onPointerDown={(e) => beginHandle(e, i)}
              className="pointer-events-auto absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-[1px] border border-accent/80 bg-panel"
              style={{
                left: `${[0, 50, 100, 0, 100, 0, 50, 100][i]}%`,
                top: `${[0, 0, 0, 50, 50, 100, 100, 100][i]}%`,
                cursor,
              }}
            />
          ))}
        </div>
      )}
      {tool === "crop" && cropRect && (
        <div
          className="absolute z-10 flex gap-1"
          style={{
            left: (cropRect.x + cropRect.w) * zoom + pan.x - 84,
            top: (cropRect.y + cropRect.h) * zoom + pan.y + 6,
          }}
        >
          <button
            onClick={applyCrop}
            className="rounded-lg bg-accent px-3 py-1 text-[11px] font-semibold text-white shadow hover:bg-accent-hover"
          >
            ✓ Crop
          </button>
          <button
            onClick={cancelCrop}
            className="rounded-lg border border-border bg-panel px-3 py-1 text-[11px] text-muted shadow hover:text-text"
          >
            ✕
          </button>
        </div>
      )}
    </div>
  );
}

function rectLeft(e: React.PointerEvent) {
  return (e.currentTarget as Element).getBoundingClientRect().left;
}
function rectTop(e: React.PointerEvent) {
  return (e.currentTarget as Element).getBoundingClientRect().top;
}
