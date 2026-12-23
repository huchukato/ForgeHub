import { useCallback, useMemo, useRef, useState } from "react";
import {
  BrushSettings,
  DEFAULT_BRUSH,
  EditorTool,
  Layer,
  TextInfo,
  MAX_CANVAS,
  makeLayerCanvas,
} from "./types";
import { applyFx, fxSeed, isFxNeutral, FX_PRESETS, type FxAdjust } from "./fxEngine";

export interface DocPoint {
  x: number;
  y: number;
}

interface HistoryEntry {
  layerId: string;
  canvas: HTMLCanvasElement;
}

let seq = 0;
const uid = () => `l${++seq}-${Date.now().toString(36)}`;

function copyCanvas(src: HTMLCanvasElement): HTMLCanvasElement {
  const c = makeLayerCanvas(src.width, src.height);
  c.getContext("2d")?.drawImage(src, 0, 0);
  return c;
}

function clampDoc(w: number, h: number) {
  const scale = Math.min(1, MAX_CANVAS / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * scale)), h: Math.max(1, Math.round(h * scale)) };
}

export function useImageEditor() {
  const [doc, setDoc] = useState<{ w: number; h: number } | null>(null);
  const [layers, setLayers] = useState<Layer[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [tool, setTool] = useState<EditorTool>("brush");
  const [brush, setBrush] = useState<BrushSettings>(DEFAULT_BRUSH);
  const [textSize, setTextSize] = useState(64);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [version, setVersion] = useState(0);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [fileName, setFileName] = useState<string | null>(null);
  const [textDraft, setTextDraft] = useState<{ x: number; y: number; value: string } | null>(null);
  const [cropRect, setCropRect] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const cropRectRef = useRef<{ x: number; y: number; w: number; h: number } | null>(null);
  cropRectRef.current = cropRect;
  const [selection, setSelState] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const selectionRef = useRef<{ x: number; y: number; w: number; h: number } | null>(null);
  selectionRef.current = selection;
  const [selPreview, setSelPreview] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [selPath, setSelPath] = useState<DocPoint[] | null>(null);
  const selMaskRef = useRef<HTMLCanvasElement | null>(null);
  const maskRev = useRef(0);
  const selMode = useRef<"replace" | "add" | "subtract">("replace");
  const lassoPts = useRef<DocPoint[]>([]);

  const undoStack = useRef<HistoryEntry[]>([]);
  const redoStack = useRef<HistoryEntry[]>([]);
  const layersRef = useRef<Layer[]>([]);
  layersRef.current = layers;
  const docRef = useRef(doc);
  docRef.current = doc;
  const activeRef = useRef(activeId);
  activeRef.current = activeId;

  // stroke state
  const tempRef = useRef<HTMLCanvasElement | null>(null);
  const strokeOpacityRef = useRef(1);
  const drawingRef = useRef(false);
  const lastPt = useRef<DocPoint | null>(null);
  const shapeStart = useRef<DocPoint | null>(null);
  const smudgeBuf = useRef<HTMLCanvasElement | null>(null);
  const moveBuf = useRef<HTMLCanvasElement | null>(null);
  const moveTargetId = useRef<string | null>(null);
  const moveStart = useRef<DocPoint | null>(null);
  const spaceRef = useRef(false);
  const panStart = useRef<{ sx: number; sy: number; px: number; py: number } | null>(null);

  const bump = useCallback(() => setVersion((v) => v + 1), []);

  const historyCap = useCallback(() => {
    const d = docRef.current;
    if (!d) return 30;
    const bytes = d.w * d.h * 4;
    return Math.max(6, Math.min(30, Math.floor(600e6 / bytes)));
  }, []);

  const syncHistoryFlags = useCallback(() => {
    setCanUndo(undoStack.current.length > 0);
    setCanRedo(redoStack.current.length > 0);
  }, []);

  const snapshot = useCallback(
    (layerId: string) => {
      const layer = layersRef.current.find((l) => l.id === layerId);
      if (!layer) return;
      layer.rev = (layer.rev ?? 0) + 1;
      undoStack.current.push({ layerId, canvas: copyCanvas(layer.canvas) });
      while (undoStack.current.length > historyCap()) undoStack.current.shift();
      redoStack.current = [];
      syncHistoryFlags();
    },
    [historyCap, syncHistoryFlags],
  );

  const activeLayer = useCallback(() => layersRef.current.find((l) => l.id === activeRef.current) ?? null, []);

  // ---------- selection (mask-based: rect / lasso / brush) ----------

  const ensureSelMask = useCallback(() => {
    const d = docRef.current;
    if (!d) return null;
    if (!selMaskRef.current || selMaskRef.current.width !== d.w || selMaskRef.current.height !== d.h) {
      selMaskRef.current = makeLayerCanvas(d.w, d.h);
      maskRev.current++;
    }
    return selMaskRef.current;
  }, []);

  const maskBounds = (mask: HTMLCanvasElement): { x: number; y: number; w: number; h: number } | null => {
    const w = mask.width, h = mask.height;
    const data = mask.getContext("2d")?.getImageData(0, 0, w, h).data;
    if (!data) return null;
    let minX = w, minY = h, maxX = -1, maxY = -1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3] > 0) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
    return maxX < 0 ? null : { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
  };

  const setSelection = useCallback(
    (r: { x: number; y: number; w: number; h: number } | null) => {
      const mask = selMaskRef.current ?? ensureSelMask();
      if (!r) {
        if (mask) mask.getContext("2d")?.clearRect(0, 0, mask.width, mask.height);
        maskRev.current++;
        setSelState(null);
        return;
      }
      if (!mask) return;
      const mctx = mask.getContext("2d");
      if (!mctx) return;
      mctx.clearRect(0, 0, mask.width, mask.height);
      mctx.fillStyle = "#fff";
      mctx.fillRect(r.x, r.y, r.w, r.h);
      maskRev.current++;
      setSelState(r);
    },
    [ensureSelMask],
  );

  const maskStroke = useCallback(
    (from: DocPoint, to: DocPoint, erase: boolean) => {
      const mask = selMaskRef.current;
      const mctx = mask?.getContext("2d");
      if (!mask || !mctx) return;
      mctx.globalCompositeOperation = erase ? "destination-out" : "source-over";
      mctx.fillStyle = "#fff";
      const size = Math.max(4, brush.size);
      const dist = Math.hypot(to.x - from.x, to.y - from.y);
      const step = Math.max(1, size / 4);
      const n = Math.max(1, Math.ceil(dist / step));
      for (let i = 0; i <= n; i++) {
        mctx.beginPath();
        mctx.arc(from.x + ((to.x - from.x) * i) / n, from.y + ((to.y - from.y) * i) / n, size / 2, 0, Math.PI * 2);
        mctx.fill();
      }
      mctx.globalCompositeOperation = "source-over";
      maskRev.current++;
    },
    [brush.size],
  );

  // ---------- layer FX (non-destructive, cached) ----------

  const layerRenderCanvas = useCallback((layer: Layer): HTMLCanvasElement => {
    const amt = layer.fxAmt ?? 1;
    if (!layer.fx || isFxNeutral(layer.fx, amt)) return layer.canvas;
    const key = `${layer.rev ?? 0}|${amt}|${JSON.stringify(layer.fx)}|${layer.canvas.width}x${layer.canvas.height}`;
    if (layer.fxSrc === layer.canvas && layer.fxKey === key && layer.fxCache) return layer.fxCache;
    const c =
      layer.fxCache && layer.fxCache.width === layer.canvas.width && layer.fxCache.height === layer.canvas.height
        ? layer.fxCache
        : (layer.fxCache = makeLayerCanvas(layer.canvas.width, layer.canvas.height));
    const ctx = c.getContext("2d");
    if (!ctx) return layer.canvas;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.drawImage(layer.canvas, 0, 0);
    const id = ctx.getImageData(0, 0, c.width, c.height);
    applyFx(id.data, c.width, c.height, layer.fx, amt, fxSeed(layer.id));
    ctx.putImageData(id, 0, 0);
    layer.fxSrc = layer.canvas;
    layer.fxKey = key;
    return c;
  }, []);

  const setLayerFx = useCallback(
    (id: string, patch: Partial<FxAdjust> | null) => {
      const layer = layersRef.current.find((l) => l.id === id);
      if (!layer) return;
      const fx = patch === null ? undefined : { ...layer.fx, ...patch };
      layersRef.current = layersRef.current.map((l) => (l.id === id ? { ...l, fx } : l));
      setLayers(layersRef.current);
      bump();
    },
    [bump],
  );

  const setLayerFxAmt = useCallback(
    (id: string, amt: number) => {
      const layer = layersRef.current.find((l) => l.id === id);
      if (!layer) return;
      layersRef.current = layersRef.current.map((l) => (l.id === id ? { ...l, fxAmt: amt } : l));
      setLayers(layersRef.current);
      bump();
    },
    [bump],
  );

  const applyFxPreset = useCallback(
    (id: string, name: string) => {
      const layer = layersRef.current.find((l) => l.id === id);
      if (!layer) return;
      const fx = { ...(FX_PRESETS[name] ?? {}) };
      layersRef.current = layersRef.current.map((l) => (l.id === id ? { ...l, fx } : l));
      setLayers(layersRef.current);
      bump();
    },
    [bump],
  );

  const ensureTemp = useCallback(() => {
    const d = docRef.current;
    if (!d) return null;
    if (!tempRef.current || tempRef.current.width !== d.w || tempRef.current.height !== d.h) {
      tempRef.current = makeLayerCanvas(d.w, d.h);
    }
    return tempRef.current;
  }, []);

  // ---------- document / layers ----------

  const openImage = useCallback(
    (img: HTMLImageElement | ImageBitmap, name: string | null, asLayer = false) => {
      const iw = "width" in img ? img.width : 0;
      const ih = "height" in img ? img.height : 0;
      const target = asLayer && docRef.current ? docRef.current : clampDoc(iw, ih);
      const w = target.w;
      const h = target.h;
      const canvas = makeLayerCanvas(w, h);
      const scale = Math.min(1, w / iw, h / ih);
      const dw = Math.round(iw * scale);
      const dh = Math.round(ih * scale);
      canvas.getContext("2d")?.drawImage(img, Math.round((w - dw) / 2), Math.round((h - dh) / 2), dw, dh);
      const layer: Layer = { id: uid(), name: name ?? "Layer", canvas, visible: true, opacity: 1, blend: "source-over" };
      if (!asLayer || !docRef.current) {
        setDoc({ w, h });
        setLayers([layer]);
        setActiveId(layer.id);
        setFileName(name);
        undoStack.current = [];
        redoStack.current = [];
        syncHistoryFlags();
        setZoom(1);
        setPan({ x: 0, y: 0 });
      } else {
        setLayers((prev) => [...prev, layer]);
        setActiveId(layer.id);
      }
      bump();
    },
    [bump, syncHistoryFlags],
  );

  const newCanvas = useCallback(
    (w: number, h: number) => {
      const c = clampDoc(w, h);
      const canvas = makeLayerCanvas(c.w, c.h);
      const layer: Layer = { id: uid(), name: "Background", canvas, visible: true, opacity: 1, blend: "source-over" };
      setDoc({ w: c.w, h: c.h });
      setLayers([layer]);
      setActiveId(layer.id);
      setFileName(null);
      undoStack.current = [];
      redoStack.current = [];
      syncHistoryFlags();
      setZoom(1);
      setPan({ x: 0, y: 0 });
      bump();
    },
    [bump, syncHistoryFlags],
  );

  const addEmptyLayer = useCallback(() => {
    const d = docRef.current;
    if (!d) return;
    const layer: Layer = {
      id: uid(),
      name: `Layer ${layersRef.current.length + 1}`,
      canvas: makeLayerCanvas(d.w, d.h),
      visible: true,
      opacity: 1,
      blend: "source-over",
    };
    setLayers((prev) => [...prev, layer]);
    setActiveId(layer.id);
    bump();
  }, [bump]);

  const duplicateLayer = useCallback(
    (id: string) => {
      const idx = layersRef.current.findIndex((l) => l.id === id);
      if (idx < 0) return;
      const src = layersRef.current[idx];
      const copy: Layer = { ...src, id: uid(), name: `${src.name} copy`, canvas: copyCanvas(src.canvas) };
      setLayers((prev) => [...prev.slice(0, idx + 1), copy, ...prev.slice(idx + 1)]);
      setActiveId(copy.id);
      bump();
    },
    [bump],
  );

  const removeLayer = useCallback(
    (id: string) => {
      setLayers((prev) => {
        if (prev.length <= 1) return prev;
        const next = prev.filter((l) => l.id !== id);
        if (activeRef.current === id) setActiveId(next[next.length - 1].id);
        return next;
      });
      bump();
    },
    [bump],
  );

  const updateLayer = useCallback(
    (id: string, patch: Partial<Pick<Layer, "name" | "visible" | "opacity" | "blend">>) => {
      setLayers((prev) => prev.map((l) => (l.id === id ? { ...l, ...patch } : l)));
      bump();
    },
    [bump],
  );

  const reorderLayer = useCallback(
    (id: string, toIndex: number) => {
      setLayers((prev) => {
        const from = prev.findIndex((l) => l.id === id);
        if (from < 0) return prev;
        const next = [...prev];
        const [item] = next.splice(from, 1);
        next.splice(Math.max(0, Math.min(next.length, toIndex)), 0, item);
        return next;
      });
      bump();
    },
    [bump],
  );

  const mergeDown = useCallback(
    (id: string) => {
      const idx = layersRef.current.findIndex((l) => l.id === id);
      if (idx <= 0) return;
      const top = layersRef.current[idx];
      const bottom = layersRef.current[idx - 1];
      const ctx = bottom.canvas.getContext("2d");
      if (!ctx) return;
      snapshot(bottom.id);
      ctx.globalAlpha = top.opacity;
      ctx.globalCompositeOperation = top.blend;
      ctx.drawImage(layerRenderCanvas(top), 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
      setLayers((prev) => prev.filter((l) => l.id !== top.id));
      setActiveId(bottom.id);
      bump();
    },
    [bump, snapshot, layerRenderCanvas],
  );

  const flatten = useCallback(() => {
    const d = docRef.current;
    if (!d) return;
    const flat = makeLayerCanvas(d.w, d.h);
    const ctx = flat.getContext("2d");
    if (!ctx) return;
    for (const l of layersRef.current) {
      if (!l.visible) continue;
      ctx.globalAlpha = l.opacity;
      ctx.globalCompositeOperation = l.blend;
      ctx.drawImage(layerRenderCanvas(l), 0, 0);
    }
    setLayers((prev) => [{ ...prev[0], canvas: flat, name: "Background", opacity: 1, blend: "source-over" }]);
    setActiveId(prev0(layersRef.current[0]?.id));
    bump();
    function prev0(id: string | undefined) {
      return id ?? null;
    }
  }, [bump, layerRenderCanvas]);

  const flattenBlob = useCallback(async (): Promise<Blob | null> => {
    const d = docRef.current;
    if (!d) return null;
    const flat = makeLayerCanvas(d.w, d.h);
    const ctx = flat.getContext("2d");
    if (!ctx) return null;
    for (const l of layersRef.current) {
      if (!l.visible) continue;
      ctx.globalAlpha = l.opacity;
      ctx.globalCompositeOperation = l.blend;
      ctx.drawImage(layerRenderCanvas(l), 0, 0);
    }
    return new Promise((resolve) => flat.toBlob((b) => resolve(b), "image/png"));
  }, [layerRenderCanvas]);

  // ---------- history ----------

  const undo = useCallback(() => {
    const entry = undoStack.current.pop();
    if (!entry) return;
    const layer = layersRef.current.find((l) => l.id === entry.layerId);
    if (layer) {
      redoStack.current.push({ layerId: entry.layerId, canvas: copyCanvas(layer.canvas) });
      const ctx = layer.canvas.getContext("2d");
      ctx?.clearRect(0, 0, layer.canvas.width, layer.canvas.height);
      ctx?.drawImage(entry.canvas, 0, 0);
      layer.rev = (layer.rev ?? 0) + 1;
    }
    syncHistoryFlags();
    bump();
  }, [bump, syncHistoryFlags]);

  const redo = useCallback(() => {
    const entry = redoStack.current.pop();
    if (!entry) return;
    const layer = layersRef.current.find((l) => l.id === entry.layerId);
    if (layer) {
      undoStack.current.push({ layerId: entry.layerId, canvas: copyCanvas(layer.canvas) });
      const ctx = layer.canvas.getContext("2d");
      ctx?.clearRect(0, 0, layer.canvas.width, layer.canvas.height);
      ctx?.drawImage(entry.canvas, 0, 0);
      layer.rev = (layer.rev ?? 0) + 1;
    }
    syncHistoryFlags();
    bump();
  }, [bump, syncHistoryFlags]);

  // ---------- painting ----------

  const stampBrush = useCallback(
    (ctx: CanvasRenderingContext2D, x: number, y: number, sizeOverride?: number, hard = false) => {
      const r = Math.max(0.5, (sizeOverride ?? brush.size) / 2);
      if (hard || brush.hardness >= 0.99) {
        ctx.fillStyle = brush.color;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // soft brush: low per-stamp alpha so the stroke builds up gradually and
        // the edge stays fuzzy even where stamps overlap (Photoshop flow-like)
        const g = ctx.createRadialGradient(x, y, Math.max(0.01, r * brush.hardness), x, y, r);
        const n = parseInt(brush.color.slice(1), 16);
        const rgba = (a: number) => `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
        g.addColorStop(0, rgba(0.45));
        g.addColorStop(1, rgba(0));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    },
    [brush],
  );

  const strokeLine = useCallback(
    (ctx: CanvasRenderingContext2D, from: DocPoint, to: DocPoint, sizeOverride?: number, hard = false) => {
      const dist = Math.hypot(to.x - from.x, to.y - from.y);
      const step = Math.max(1, (sizeOverride ?? brush.size) / 4);
      const n = Math.max(1, Math.ceil(dist / step));
      for (let i = 1; i <= n; i++) {
        stampBrush(ctx, from.x + ((to.x - from.x) * i) / n, from.y + ((to.y - from.y) * i) / n, sizeOverride, hard);
      }
    },
    [brush.size, stampBrush],
  );

  const pickColorAt = useCallback(
    (x: number, y: number, sample = 1): string | null => {
      const d = docRef.current;
      if (!d) return null;
      const n = Math.max(1, Math.min(9, Math.round(sample)));
      const r = Math.floor(n / 2);
      const scratch = makeLayerCanvas(n, n);
      const ctx = scratch.getContext("2d");
      if (!ctx) return null;
      for (const l of layersRef.current) {
        if (!l.visible) continue;
        ctx.globalAlpha = l.opacity;
        ctx.globalCompositeOperation = l.blend;
        ctx.drawImage(layerRenderCanvas(l), -x + r, -y + r);
      }
      const px = ctx.getImageData(0, 0, n, n).data;
      if (n === 1) {
        return `#${[px[0], px[1], px[2]].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
      }
      let sa = 0;
      let sr = 0;
      let sg = 0;
      let sb = 0;
      for (let i = 0; i < px.length; i += 4) {
        const a = px[i + 3];
        sa += a;
        sr += px[i] * a;
        sg += px[i + 1] * a;
        sb += px[i + 2] * a;
      }
      if (!sa) return null;
      const f = (v: number) => Math.round(v / sa).toString(16).padStart(2, "0");
      return `#${f(sr)}${f(sg)}${f(sb)}`;
    },
    [layerRenderCanvas],
  );

  const layerBounds = useCallback((l: Layer): { x: number; y: number; w: number; h: number } | null => {
    if (l.text) {
      const ctx = l.canvas.getContext("2d");
      if (!ctx) return null;
      ctx.font = `${l.text.style && l.text.style !== "normal" ? `${l.text.style} ` : ""}${l.text.size}px ${l.text.font}`;
      const lines = l.text.value.split("\n");
      const widest = Math.max(...lines.map((line) => ctx.measureText(line).width), 1);
      const bx = l.text.align === "center" ? l.text.x - widest / 2 : l.text.align === "right" ? l.text.x - widest : l.text.x;
      return { x: bx - 6, y: l.text.y - 6, w: widest + 12, h: lines.length * l.text.size * 1.2 + 12 };
    }
    const T = 256;
    const s = Math.min(1, T / Math.max(l.canvas.width, l.canvas.height));
    const tw = Math.max(1, Math.round(l.canvas.width * s));
    const th = Math.max(1, Math.round(l.canvas.height * s));
    const thumb = makeLayerCanvas(tw, th);
    const tctx = thumb.getContext("2d");
    if (!tctx) return null;
    tctx.drawImage(l.canvas, 0, 0, tw, th);
    const data = tctx.getImageData(0, 0, tw, th).data;
    let x0 = tw;
    let y0 = th;
    let x1 = -1;
    let y1 = -1;
    for (let y = 0; y < th; y++) {
      for (let x = 0; x < tw; x++) {
        if (data[(y * tw + x) * 4 + 3] > 8) {
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
      }
    }
    if (x1 < 0) return null;
    const k = 1 / s;
    return { x: Math.round(x0 * k), y: Math.round(y0 * k), w: Math.round((x1 - x0 + 1) * k), h: Math.round((y1 - y0 + 1) * k) };
  }, []);

  // ---------- move-tool transform (resize via handles) ----------

  const transformLayerId = useRef<string | null>(null);
  const transformOrig = useRef<HTMLCanvasElement | null>(null);
  const transformFrom = useRef<{ x: number; y: number; w: number; h: number } | null>(null);
  const transformBoxRef = useRef<{ x: number; y: number; w: number; h: number } | null>(null);
  const [transformBox, setTransformBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null);

  const startTransform = useCallback(() => {
    const layer = activeLayer();
    if (!layer || transformLayerId.current) return;
    const b = layerBounds(layer);
    if (!b) return;
    snapshot(layer.id);
    transformLayerId.current = layer.id;
    transformOrig.current = copyCanvas(layer.canvas);
    transformFrom.current = b;
    layer.visible = false;
    transformBoxRef.current = b;
    setTransformBox(b);
    const temp = ensureTemp();
    const tctx = temp?.getContext("2d");
    if (tctx && temp) {
      tctx.clearRect(0, 0, temp.width, temp.height);
      tctx.drawImage(transformOrig.current, b.x, b.y, b.w, b.h);
    }
    bump();
  }, [activeLayer, bump, ensureTemp, layerBounds, snapshot]);

  const moveTransform = useCallback(
    (handle: number, start: { x: number; y: number; w: number; h: number }, p: DocPoint, keepRatio = false) => {
      const oc = transformOrig.current;
      const temp = ensureTemp();
      const tctx = temp?.getContext("2d");
      if (!oc || !tctx || !temp) return;
      const MIN = 8;
      const fx = start.x + start.w;
      const fy = start.y + start.h;
      let { x, y, w, h } = start;
      switch (handle) {
        case 0: x = Math.min(p.x, fx - MIN); y = Math.min(p.y, fy - MIN); w = fx - x; h = fy - y; break; // NW
        case 1: y = Math.min(p.y, fy - MIN); h = fy - y; break; // N
        case 2: w = Math.max(MIN, p.x - start.x); y = Math.min(p.y, fy - MIN); h = fy - y; break; // NE
        case 3: x = Math.min(p.x, fx - MIN); w = fx - x; break; // W
        case 4: w = Math.max(MIN, p.x - start.x); break; // E
        case 5: x = Math.min(p.x, fx - MIN); w = fx - x; h = Math.max(MIN, p.y - start.y); break; // SW
        case 6: h = Math.max(MIN, p.y - start.y); break; // S
        case 7: w = Math.max(MIN, p.x - start.x); h = Math.max(MIN, p.y - start.y); break; // SE
      }
      if (keepRatio && (handle === 0 || handle === 2 || handle === 5 || handle === 7)) {
        const s = Math.max(w / start.w, h / start.h);
        w = Math.max(MIN, start.w * s);
        h = Math.max(MIN, start.h * s);
        if (handle === 0 || handle === 5) x = fx - w;
        if (handle === 0 || handle === 2) y = fy - h;
      }
      const nb = { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
      transformBoxRef.current = nb;
      setTransformBox(nb);
      tctx.clearRect(0, 0, temp.width, temp.height);
      tctx.drawImage(oc, start.x, start.y, start.w, start.h, nb.x, nb.y, nb.w, nb.h);
      bump();
    },
    [bump, ensureTemp],
  );

  const applyTransform = useCallback(() => {
    const id = transformLayerId.current;
    const layer = id ? layersRef.current.find((l) => l.id === id) : null;
    const oc = transformOrig.current;
    const b = transformBoxRef.current;
    if (layer && oc && b) {
      const f = transformFrom.current ?? b;
      const ctx = layer.canvas.getContext("2d");
      ctx?.clearRect(0, 0, layer.canvas.width, layer.canvas.height);
      ctx?.drawImage(oc, f.x, f.y, f.w, f.h, b.x, b.y, b.w, b.h);
      if (layer.text) {
        // resizing rasterizes the layer — drop editable text metadata
        const raster: Layer = { ...layer, text: undefined };
        layersRef.current = layersRef.current.map((l) => (l.id === layer.id ? raster : l));
        setLayers(layersRef.current);
        raster.visible = true;
      } else {
        layer.visible = true;
      }
    }
    transformLayerId.current = null;
    transformOrig.current = null;
    transformFrom.current = null;
    transformBoxRef.current = null;
    setTransformBox(null);
    const temp = tempRef.current;
    temp?.getContext("2d")?.clearRect(0, 0, temp.width, temp.height);
    bump();
  }, [bump]);

  const floodFill = useCallback(
    (x: number, y: number) => {
      const layer = activeLayer();
      if (!layer) return;
      const ctx = layer.canvas.getContext("2d");
      if (!ctx) return;
      const w = layer.canvas.width;
      const h = layer.canvas.height;
      x = Math.round(x);
      y = Math.round(y);
      if (x < 0 || y < 0 || x >= w || y >= h) return;
      const img = ctx.getImageData(0, 0, w, h);
      const px = img.data;
      const at = (ix: number, iy: number) => (iy * w + ix) * 4;
      const start = at(x, y);
      const target = [px[start], px[start + 1], px[start + 2], px[start + 3]];
      const hex = brush.color.replace("#", "");
      const fill = [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16), 255];
      const tol = brush.tolerance;
      const match = (i: number) =>
        Math.abs(px[i] - target[0]) <= tol &&
        Math.abs(px[i + 1] - target[1]) <= tol &&
        Math.abs(px[i + 2] - target[2]) <= tol &&
        Math.abs(px[i + 3] - target[3]) <= tol;
      if (match(start) && target.every((v, i) => v === fill[i])) return;
      if (!brush.contiguous) {
        for (let i = 0; i < px.length; i += 4) {
          if (!match(i)) continue;
          px[i] = fill[0];
          px[i + 1] = fill[1];
          px[i + 2] = fill[2];
          px[i + 3] = fill[3];
        }
        ctx.putImageData(img, 0, 0);
        bump();
        return;
      }
      const stack = [[x, y]];
      const seen = new Uint8Array(w * h);
      while (stack.length) {
        const [cx, cy] = stack.pop() as [number, number];
        let left = cx;
        let right = cx;
        const row = cy * w;
        while (left > 0 && !seen[row + left - 1] && match((row + left - 1) * 4)) left--;
        while (right < w - 1 && !seen[row + right + 1] && match((row + right + 1) * 4)) right++;
        for (let i = left; i <= right; i++) {
          const idx = row + i;
          if (seen[idx]) continue;
          seen[idx] = 1;
          const p = idx * 4;
          px[p] = fill[0];
          px[p + 1] = fill[1];
          px[p + 2] = fill[2];
          px[p + 3] = fill[3];
          if (cy > 0 && !seen[idx - w] && match((idx - w) * 4)) stack.push([i, cy - 1]);
          if (cy < h - 1 && !seen[idx + w] && match((idx + w) * 4)) stack.push([i, cy + 1]);
        }
      }
      ctx.putImageData(img, 0, 0);
      bump();
    },
    [activeLayer, brush.color, brush.tolerance, brush.contiguous, bump],
  );

  const onPointerDown = useCallback(
    (p: DocPoint, e: PointerEvent, screen: { x: number; y: number }) => {
      const d = docRef.current;
      if (!d) return;
      if (spaceRef.current || e.button === 1) {
        panStart.current = { sx: screen.x, sy: screen.y, px: pan.x, py: pan.y };
        return;
      }
      const layer = activeLayer();
      if (!layer) return;
      const ctx = layer.canvas.getContext("2d");
      if (!ctx) return;

      if (layer.text && (tool === "brush" || tool === "pencil" || tool === "eraser" || tool === "smudge" || tool === "fill")) {
        // painting on a text layer rasterizes it — pixels stay, text is no longer editable
        const raster: Layer = { ...layer, text: undefined };
        layersRef.current = layersRef.current.map((l) => (l.id === layer.id ? raster : l));
        setLayers(layersRef.current);
      }

      if (tool === "select" || tool === "lasso" || tool === "selectbrush") {
        const mask = ensureSelMask();
        if (!mask) return;
        selMode.current = e.shiftKey ? "add" : e.altKey ? "subtract" : "replace";
        if (selMode.current === "replace") {
          mask.getContext("2d")?.clearRect(0, 0, mask.width, mask.height);
          maskRev.current++;
        }
        drawingRef.current = true;
        shapeStart.current = p;
        lastPt.current = p;
        if (tool === "lasso") {
          lassoPts.current = [p];
          setSelPath([p]);
        } else if (tool === "selectbrush") {
          maskStroke(p, p, selMode.current === "subtract");
        } else {
          setSelPreview({ x: Math.round(p.x), y: Math.round(p.y), w: 1, h: 1 });
        }
        bump();
        return;
      }
      if (tool === "eyedropper") {
        const c = pickColorAt(Math.round(p.x), Math.round(p.y), brush.sampleSize);
        if (c) setBrush((b) => ({ ...b, color: c }));
        return;
      }
      if (tool === "fill") {
        snapshot(layer.id);
        floodFill(p.x, p.y);
        return;
      }
      if (tool === "smudge") {
        snapshot(layer.id);
        drawingRef.current = true;
        const r = Math.max(2, brush.size);
        const buf = makeLayerCanvas(r, r);
        buf.getContext("2d")?.drawImage(layer.canvas, Math.round(p.x - r / 2), Math.round(p.y - r / 2), r, r, 0, 0, r, r);
        smudgeBuf.current = buf;
        lastPt.current = p;
        return;
      }
      if (tool === "rect" || tool === "ellipse" || tool === "line" || tool === "crop") {
        let target = layer;
        if (tool !== "crop") {
          // Photopea-style: every shape goes on its own fresh layer
          const shapeLayer: Layer = {
            id: uid(),
            name: `Shape ${layersRef.current.length + 1}`,
            canvas: makeLayerCanvas(d.w, d.h),
            visible: true,
            opacity: 1,
            blend: "source-over",
          };
          layersRef.current = [...layersRef.current, shapeLayer];
          activeRef.current = shapeLayer.id;
          setLayers(layersRef.current);
          setActiveId(shapeLayer.id);
          target = shapeLayer;
        }
        snapshot(target.id);
        drawingRef.current = true;
        shapeStart.current = p;
        lastPt.current = p;
        return;
      }
      if (tool === "text") {
        setTextDraft({ x: Math.round(p.x), y: Math.round(p.y), value: "" });
        return;
      }
      if (tool === "move") {
        // hit-test: topmost visible layer under the cursor (text layers use their bbox)
        let hitId: string | null = null;
        const hx = Math.round(p.x);
        const hy = Math.round(p.y);
        if (brush.moveAuto) {
          for (let i = layersRef.current.length - 1; i >= 0; i--) {
            const l = layersRef.current[i];
            if (!l.visible) continue;
            if (l.text) {
              const ctx = l.canvas.getContext("2d");
              if (!ctx) continue;
              ctx.font = `${l.text.style && l.text.style !== "normal" ? `${l.text.style} ` : ""}${l.text.size}px ${l.text.font}`;
              const lines = l.text.value.split("\n");
              const widest = Math.max(...lines.map((line) => ctx.measureText(line).width), 1);
              const bx = l.text.align === "center" ? l.text.x - widest / 2 : l.text.align === "right" ? l.text.x - widest : l.text.x;
              const bw = widest + 12;
              const bh = lines.length * l.text.size * 1.2 + 12;
              if (hx >= bx - 6 && hy >= l.text.y - 6 && hx <= bx + bw && hy <= l.text.y + bh) {
                hitId = l.id;
                break;
              }
              continue;
            }
            if (hx < 0 || hy < 0 || hx >= l.canvas.width || hy >= l.canvas.height) continue;
            const a = l.canvas.getContext("2d")?.getImageData(hx, hy, 1, 1).data[3] ?? 0;
            if (a > 8) { hitId = l.id; break; }
          }
        }
        const targetId = hitId ?? activeRef.current;
        const target = targetId ? layersRef.current.find((l) => l.id === targetId) : null;
        if (!target) return;
        if (targetId !== activeRef.current) setActiveId(targetId);
        moveTargetId.current = target.id;
        snapshot(target.id);
        drawingRef.current = true;
        moveBuf.current = copyCanvas(target.canvas);
        moveStart.current = p;
        return;
      }
      // brush / pencil / eraser
      snapshot(layer.id);
      drawingRef.current = true;
      lastPt.current = p;
      if (tool === "eraser") {
        ctx.globalCompositeOperation = "destination-out";
        ctx.globalAlpha = brush.opacity;
        stampBrush(ctx, p.x, p.y);
        ctx.globalCompositeOperation = "source-over";
        ctx.globalAlpha = 1;
        bump();
        return;
      }
      const temp = ensureTemp();
      if (!temp) return;
      temp.getContext("2d")?.clearRect(0, 0, temp.width, temp.height);
      const tctx = temp.getContext("2d");
      if (!tctx) return;
      strokeOpacityRef.current = brush.opacity;
      tctx.save();
      stampBrush(tctx, p.x, p.y, undefined, tool === "pencil");
      tctx.restore();
      bump();
    },
    [activeLayer, brush, bump, ensureTemp, ensureSelMask, floodFill, maskStroke, pan, pickColorAt, snapshot, stampBrush, tool],
  );

  const onPointerMove = useCallback(
    (p: DocPoint, screen: { x: number; y: number }) => {
      if (panStart.current) {
        const s = panStart.current;
        setPan({ x: s.px + (screen.x - s.sx), y: s.py + (screen.y - s.sy) });
        return;
      }
      if (!drawingRef.current) return;
      const layer = activeLayer();
      if (!layer) return;
      const ctx = layer.canvas.getContext("2d");
      if (!ctx) return;
      const from = lastPt.current ?? p;

      if (tool === "smudge") {
        const buf = smudgeBuf.current;
        if (!buf) return;
        const r = buf.width;
        ctx.globalAlpha = brush.strength;
        ctx.drawImage(buf, Math.round(p.x - r / 2), Math.round(p.y - r / 2));
        ctx.globalAlpha = 1;
        buf.getContext("2d")?.clearRect(0, 0, r, r);
        buf.getContext("2d")?.drawImage(layer.canvas, Math.round(p.x - r / 2), Math.round(p.y - r / 2), r, r, 0, 0, r, r);
        lastPt.current = p;
        bump();
        return;
      }
      if (tool === "eraser") {
        ctx.globalCompositeOperation = "destination-out";
        ctx.globalAlpha = brush.opacity;
        strokeLine(ctx, from, p);
        ctx.globalCompositeOperation = "source-over";
        ctx.globalAlpha = 1;
        lastPt.current = p;
        bump();
        return;
      }
      if (tool === "select") {
        const s = shapeStart.current ?? p;
        setSelPreview({
          x: Math.round(Math.min(s.x, p.x)),
          y: Math.round(Math.min(s.y, p.y)),
          w: Math.round(Math.abs(p.x - s.x)),
          h: Math.round(Math.abs(p.y - s.y)),
        });
        lastPt.current = p;
        bump();
        return;
      }
      if (tool === "lasso") {
        lassoPts.current.push(p);
        setSelPath([...lassoPts.current]);
        lastPt.current = p;
        bump();
        return;
      }
      if (tool === "selectbrush") {
        maskStroke(lastPt.current ?? p, p, selMode.current === "subtract");
        lastPt.current = p;
        bump();
        return;
      }
      if (tool === "rect" || tool === "ellipse" || tool === "line" || tool === "crop") {
        const temp = ensureTemp();
        const tctx = temp?.getContext("2d");
        if (!temp || !tctx) return;
        tctx.clearRect(0, 0, temp.width, temp.height);
        const s = shapeStart.current ?? p;
        const x = Math.min(s.x, p.x);
        const y = Math.min(s.y, p.y);
        const w = Math.abs(p.x - s.x);
        let h = Math.abs(p.y - s.y);
        if (tool === "crop" && brush.cropRatio > 0) h = Math.round(w / brush.cropRatio);
        if (tool === "crop") {
          tctx.strokeStyle = "rgba(124,92,255,0.9)";
          tctx.lineWidth = 2 / (zoom || 1);
          tctx.setLineDash([6 / (zoom || 1), 4 / (zoom || 1)]);
          tctx.strokeRect(x, y, w, h);
          tctx.setLineDash([]);
        } else {
          tctx.strokeStyle = brush.color;
          tctx.fillStyle = brush.color;
          tctx.lineWidth = Math.max(1, brush.size / 3);
          if (tool === "line") {
            tctx.beginPath();
            tctx.moveTo(s.x, s.y);
            tctx.lineTo(p.x, p.y);
            tctx.stroke();
          } else {
            tctx.beginPath();
            if (tool === "rect") tctx.rect(x, y, w, h);
            else tctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
            if (brush.shapeOutline) tctx.stroke();
            else tctx.fill();
          }
        }
        if (tool === "crop") setCropRect({ x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) });
        lastPt.current = p;
        bump();
        return;
      }
      if (tool === "move") {
        const buf = moveBuf.current;
        const target = moveTargetId.current ? layersRef.current.find((l) => l.id === moveTargetId.current) : null;
        if (!buf || !target) return;
        const tctx = target.canvas.getContext("2d");
        if (!tctx) return;
        const dx = Math.round(p.x - (moveStart.current?.x ?? p.x));
        const dy = Math.round(p.y - (moveStart.current?.y ?? p.y));
        tctx.clearRect(0, 0, target.canvas.width, target.canvas.height);
        tctx.drawImage(buf, dx, dy);
        lastPt.current = p;
        bump();
        return;
      }
      // brush / pencil via temp canvas
      const temp = ensureTemp();
      const tctx = temp?.getContext("2d");
      if (!tctx) return;
      strokeLine(tctx, from, p, undefined, tool === "pencil");
      lastPt.current = p;
      bump();
    },
    [activeLayer, brush.opacity, brush.size, brush.strength, brush.color, bump, ensureTemp, maskStroke, strokeLine, tool],
  );

  const onPointerUp = useCallback(() => {
    panStart.current = null;
    if (!drawingRef.current) return;
    drawingRef.current = false;
    if (tool === "select" || tool === "lasso" || tool === "selectbrush") {
      const mask = selMaskRef.current;
      const mctx = mask?.getContext("2d");
      if (mask && mctx) {
        if (tool === "select" && selPreview) {
          mctx.globalCompositeOperation = selMode.current === "subtract" ? "destination-out" : "source-over";
          mctx.fillStyle = "#fff";
          mctx.fillRect(selPreview.x, selPreview.y, selPreview.w, selPreview.h);
        } else if (tool === "lasso" && lassoPts.current.length > 2) {
          mctx.globalCompositeOperation = selMode.current === "subtract" ? "destination-out" : "source-over";
          mctx.fillStyle = "#fff";
          mctx.beginPath();
          mctx.moveTo(lassoPts.current[0].x, lassoPts.current[0].y);
          for (const q of lassoPts.current) mctx.lineTo(q.x, q.y);
          mctx.closePath();
          mctx.fill();
        }
        mctx.globalCompositeOperation = "source-over";
        maskRev.current++;
        setSelState(maskBounds(mask));
      }
      setSelPreview(null);
      setSelPath(null);
      lassoPts.current = [];
      shapeStart.current = null;
      lastPt.current = null;
      bump();
      return;
    }
    const layer = activeLayer();
    const temp = tempRef.current;
    if (layer && temp && (tool === "brush" || tool === "pencil" || tool === "rect" || tool === "ellipse" || tool === "line")) {
      const ctx = layer.canvas.getContext("2d");
      if (ctx) {
        ctx.globalAlpha = strokeOpacityRef.current;
        ctx.drawImage(temp, 0, 0);
        ctx.globalAlpha = 1;
      }
      temp.getContext("2d")?.clearRect(0, 0, temp.width, temp.height);
    }
    if (tool === "crop") {
      const tctx = temp?.getContext("2d");
      const r = cropRectRef.current;
      if (tctx && temp && r && r.w > 4 && r.h > 4) {
        // keep the crop visible: dim everything outside the rect
        tctx.clearRect(0, 0, temp.width, temp.height);
        tctx.fillStyle = "rgba(0,0,0,0.45)";
        tctx.fillRect(0, 0, temp.width, temp.height);
        tctx.globalCompositeOperation = "destination-out";
        tctx.fillRect(r.x, r.y, r.w, r.h);
        tctx.globalCompositeOperation = "source-over";
        tctx.strokeStyle = "rgba(124,92,255,0.95)";
        tctx.lineWidth = 2 / (zoom || 1);
        tctx.setLineDash([6 / (zoom || 1), 4 / (zoom || 1)]);
        tctx.strokeRect(r.x, r.y, r.w, r.h);
        tctx.setLineDash([]);
      } else {
        setCropRect(null);
      }
    }
    moveBuf.current = null;
    if (tool === "move" && moveTargetId.current && moveStart.current) {
      const target = layersRef.current.find((l) => l.id === moveTargetId.current);
      if (target?.text) {
        const dx = Math.round(lastPt.current!.x - moveStart.current.x);
        const dy = Math.round(lastPt.current!.y - moveStart.current.y);
        if (dx || dy) {
          const info = { ...target.text, x: target.text.x + dx, y: target.text.y + dy };
          setLayers((prev) => prev.map((l) => (l.id === target.id ? { ...l, text: info } : l)));
        }
      }
    }
    moveTargetId.current = null;
    moveStart.current = null;
    shapeStart.current = null;
    lastPt.current = null;
    smudgeBuf.current = null;
    bump();
  }, [activeLayer, bump, selPreview, tool]);

  const setSpace = useCallback((down: boolean) => {
    spaceRef.current = down;
  }, []);

  const editingTextLayer = useRef<string | null>(null);

  const renderTextLayer = useCallback((layer: Layer, info: TextInfo) => {
    const ctx = layer.canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, layer.canvas.width, layer.canvas.height);
    ctx.fillStyle = info.color;
    ctx.font = `${info.style && info.style !== "normal" ? `${info.style} ` : ""}${info.size}px ${info.font}`;
    ctx.textAlign = info.align ?? "left";
    ctx.textBaseline = "top";
    info.value.split("\n").forEach((line, i) => {
      ctx.fillText(line, info.x, info.y + i * info.size * 1.2);
    });
  }, []);

  const startEditText = useCallback(
    (layerId: string) => {
      const layer = layersRef.current.find((l) => l.id === layerId);
      if (!layer?.text) return;
      editingTextLayer.current = layerId;
      setActiveId(layerId);
      setTool("text");
      setBrush((b) => ({ ...b, color: layer.text!.color, fontFamily: layer.text!.font, textStyle: layer.text!.style ?? "normal", textAlign: layer.text!.align ?? "left" }));
      setTextSize(layer.text!.size);
      setTextDraft({ x: layer.text.x, y: layer.text.y, value: layer.text.value });
    },
    [],
  );

  const commitText = useCallback(() => {
    const draft = textDraft;
    if (!draft || !draft.value.trim()) {
      setTextDraft(null);
      editingTextLayer.current = null;
      return;
    }
    const info: TextInfo = {
      value: draft.value,
      x: Math.round(draft.x),
      y: Math.round(draft.y),
      size: textSize,
      font: brush.fontFamily,
      color: brush.color,
      style: brush.textStyle,
      align: brush.textAlign,
    };
    const editingId = editingTextLayer.current;
    const existing = editingId ? layersRef.current.find((l) => l.id === editingId) : null;
    if (existing) {
      snapshot(existing.id);
      renderTextLayer(existing, info);
      setLayers((prev) => prev.map((l) => (l.id === existing.id ? { ...l, text: info } : l)));
      editingTextLayer.current = null;
      setTextDraft(null);
      bump();
      return;
    }
    const d = docRef.current;
    if (!d) return;
    const canvas = makeLayerCanvas(d.w, d.h);
    const layer: Layer = { id: uid(), name: `Text: ${draft.value.slice(0, 16)}`, canvas, visible: true, opacity: 1, blend: "source-over", text: info };
    renderTextLayer(layer, info);
    setLayers((prev) => [...prev, layer]);
    setActiveId(layer.id);
    setTextDraft(null);
    bump();
  }, [brush, bump, renderTextLayer, snapshot, textDraft, textSize]);

  const applyCrop = useCallback(() => {
    const r = cropRect;
    const d = docRef.current;
    if (!r || !d) return;
    const w = Math.max(1, Math.min(d.w - r.x, r.w));
    const h = Math.max(1, Math.min(d.h - r.y, r.h));
    setLayers((prev) =>
      prev.map((l) => {
        const c = makeLayerCanvas(w, h);
        c.getContext("2d")?.drawImage(l.canvas, -r.x, -r.y);
        return { ...l, canvas: c };
      }),
    );
    setDoc({ w, h });
    setCropRect(null);
    undoStack.current = [];
    redoStack.current = [];
    syncHistoryFlags();
    bump();
  }, [bump, cropRect, syncHistoryFlags]);

  const cancelCrop = useCallback(() => {
    setCropRect(null);
    const temp = tempRef.current;
    temp?.getContext("2d")?.clearRect(0, 0, temp.width, temp.height);
    bump();
  }, [bump]);

  const fitZoom = useCallback(
    (vw: number, vh: number) => {
      const d = docRef.current;
      if (!d) return;
      const z = Math.min((vw - 48) / d.w, (vh - 48) / d.h, 1);
      setZoom(Math.max(0.05, z));
      setPan({ x: (vw - d.w * Math.max(0.05, z)) / 2, y: (vh - d.h * Math.max(0.05, z)) / 2 });
    },
    [],
  );

  const replaceLayerFromBlob = useCallback(
    async (id: string, blob: Blob) => {
      const bmp = await createImageBitmap(blob);
      const layer = layersRef.current.find((l) => l.id === id);
      if (!layer) return;
      snapshot(id);
      const ctx = layer.canvas.getContext("2d");
      if (!ctx) return;
      ctx.clearRect(0, 0, layer.canvas.width, layer.canvas.height);
      const scale = Math.min(1, layer.canvas.width / bmp.width, layer.canvas.height / bmp.height);
      const dw = Math.round(bmp.width * scale);
      const dh = Math.round(bmp.height * scale);
      ctx.drawImage(bmp, Math.round((layer.canvas.width - dw) / 2), Math.round((layer.canvas.height - dh) / 2), dw, dh);
      bump();
    },
    [bump, snapshot],
  );

  const insertImageLayer = useCallback(
    (img: CanvasImageSource & { width: number; height: number }, name: string, x = 0, y = 0, w?: number, h?: number, index?: number): Layer | null => {
      const d = docRef.current;
      if (!d) return null;
      const canvas = makeLayerCanvas(d.w, d.h);
      canvas
        .getContext("2d")
        ?.drawImage(img, Math.round(x), Math.round(y), Math.round(w ?? img.width), Math.round(h ?? img.height));
      const layer: Layer = { id: uid(), name, canvas, visible: true, opacity: 1, blend: "source-over" };
      const at = index == null ? layersRef.current.length : Math.max(0, Math.min(index, layersRef.current.length));
      layersRef.current = [...layersRef.current.slice(0, at), layer, ...layersRef.current.slice(at)];
      setLayers(layersRef.current);
      setActiveId(layer.id);
      bump();
      return layer;
    },
    [bump],
  );

  const resizeCanvas = useCallback(
    (l: number, t: number, r: number, b: number): boolean => {
      const d = docRef.current;
      if (!d) return false;
      const nw = d.w + l + r;
      const nh = d.h + t + b;
      if (nw < 1 || nh < 1 || nw > MAX_CANVAS || nh > MAX_CANVAS) return false;
      const resized = layersRef.current.map((layer) => {
        const c = makeLayerCanvas(nw, nh);
        c.getContext("2d")?.drawImage(layer.canvas, l, t);
        const nl: Layer = { ...layer, canvas: c, fxSrc: undefined, fxKey: undefined };
        if (nl.text) nl.text = { ...nl.text, x: nl.text.x + l, y: nl.text.y + t };
        return nl;
      });
      layersRef.current = resized;
      setLayers(resized);
      setDoc({ w: nw, h: nh });
      tempRef.current = null;
      selMaskRef.current = null;
      setCropRect(null);
      setSelection(null);
      undoStack.current = [];
      redoStack.current = [];
      syncHistoryFlags();
      bump();
      return true;
    },
    [bump, syncHistoryFlags],
  );

  const resizeImage = useCallback(
    (nw: number, nh: number): boolean => {
      const d = docRef.current;
      if (!d) return false;
      nw = Math.round(nw); nh = Math.round(nh);
      if (nw < 1 || nh < 1 || nw > MAX_CANVAS || nh > MAX_CANVAS) return false;
      const sx = nw / d.w, sy = nh / d.h, fs = (sx + sy) / 2;
      const resized = layersRef.current.map((layer) => {
        const c = makeLayerCanvas(nw, nh);
        c.getContext("2d")?.drawImage(layer.canvas, 0, 0, nw, nh);
        const nl: Layer = { ...layer, canvas: c, fxSrc: undefined, fxKey: undefined };
        if (nl.text) nl.text = { ...nl.text, x: nl.text.x * sx, y: nl.text.y * sy, size: Math.max(1, Math.round(nl.text.size * fs)) };
        return nl;
      });
      layersRef.current = resized;
      setLayers(resized);
      setDoc({ w: nw, h: nh });
      tempRef.current = null;
      selMaskRef.current = null;
      setCropRect(null);
      setSelection(null);
      undoStack.current = [];
      redoStack.current = [];
      syncHistoryFlags();
      bump();
      return true;
    },
    [bump, syncHistoryFlags],
  );

  const layerBlob = useCallback(
    (id: string): Promise<Blob | null> => {
      const layer = layersRef.current.find((l) => l.id === id);
      if (!layer) return Promise.resolve(null);
      return new Promise((resolve) => layer.canvas.toBlob((b) => resolve(b), "image/png"));
    },
    [],
  );

  const hasDoc = doc !== null;
  const active = useMemo(() => layers.find((l) => l.id === activeId) ?? null, [layers, activeId]);

  return {
    doc, layers, activeId, active, hasDoc, fileName,
    tool, brush, textSize, setTextSize, zoom, pan, version, canUndo, canRedo,
    textDraft, setTextDraft, commitText, startEditText, cropRect, setCropRect, applyCrop, cancelCrop,
    tempRef, strokeOpacityRef,
    setTool, setBrush, setZoom, setPan, setActiveId, setFileName,
    openImage, newCanvas, addEmptyLayer, duplicateLayer, removeLayer, updateLayer, reorderLayer, mergeDown, flatten,
    flattenBlob, undo, redo, onPointerDown, onPointerMove, onPointerUp, setSpace, fitZoom, layerBounds,
    transformBox, startTransform, moveTransform, applyTransform,
    replaceLayerFromBlob, layerBlob, hasContent: layers.length > 0,
    selection, setSelection, layerRenderCanvas, setLayerFx, setLayerFxAmt, applyFxPreset,
    insertImageLayer, resizeCanvas, resizeImage, selPreview, selPath, selMask: selMaskRef, selMaskRev: maskRev,
  };
}

export type ImageEditor = ReturnType<typeof useImageEditor>;
