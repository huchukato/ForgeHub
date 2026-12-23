import { useCallback, useEffect, useRef, useState } from "react";
import {
  FolderOpen, Redo2, Save, Undo2, ZoomIn, ZoomOut, Maximize, FilePlus2, Loader2, Images, X, Link2, Unlink2,
} from "lucide-react";
import type { OutputFile } from "../../api";
import ModeSwitcher, { type AppMode } from "../ModeSwitcher";
import { useT } from "../../i18n";
import { useImageEditor } from "./useImageEditor";
import CanvasStage from "./CanvasStage";
import ToolsPanel, { OptionsBar } from "./ToolsPanel";
import LayersPanel from "./LayersPanel";
import JobCard, { JobProgress } from "../JobCard";
import { MAX_CANVAS } from "./types";

interface Props {
  mode: AppMode;
  onModeChange: (mode: AppMode) => void;
  seed: OutputFile | null;
  onSeedConsumed: () => void;
  onSave: (blob: Blob, name: string) => Promise<void>;
  onRemoveBg: (blob: Blob, model: string) => Promise<Blob>;
  onGenerate?: (blob: Blob, prompt: string, size: string, auto?: boolean, onState?: (remote: string, progress?: JobProgress | null) => void) => Promise<Blob>;
  onListOutputs: () => Promise<OutputFile[]>;
  onOutputsChanged: () => void;
  onNotify: (msg: string) => void;
}

const QWEN_SIZES = [
  "1024x1024", "1152x1152", "1344x1344", "2048x2048", "1344x768", "1536x864", "1920x1088", "2048x1152",
  "1152x864", "1440x1088", "2048x1536", "768x1344", "864x1536", "1088x1920", "1152x2048", "864x1152",
  "1088x1440", "1536x2048", "768x1152", "832x1248", "1344x2016", "1152x768", "1248x832", "2016x1344",
  "1536x640", "2016x864", "2528x1088", "640x1536", "1280x720", "720x1280",
];

function pickImageSize(w: number, h: number): string {
  const ar = w / Math.max(1, h);
  let best = "1024x1024";
  let bestD = Infinity;
  for (const s of QWEN_SIZES) {
    const [sw, sh] = s.split("x").map(Number);
    const d = Math.abs(Math.log(sw / sh / ar));
    if (d < bestD) { bestD = d; best = s; }
  }
  return best;
}

function featherCanvas(src: CanvasImageSource & { width: number; height: number }, w: number, h: number, f: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  const ctx = c.getContext("2d")!;
  ctx.drawImage(src, 0, 0, c.width, c.height);
  ctx.globalCompositeOperation = "destination-out";
  const edges: Array<[CanvasGradient, number, number, number, number]> = [
    [ctx.createLinearGradient(0, 0, f, 0), 0, 0, f, c.height],
    [ctx.createLinearGradient(c.width, 0, c.width - f, 0), c.width - f, 0, f, c.height],
    [ctx.createLinearGradient(0, 0, 0, f), 0, 0, c.width, f],
    [ctx.createLinearGradient(0, c.height, 0, c.height - f), 0, c.height - f, c.width, f],
  ];
  for (const [g, x, y, gw, gh] of edges) {
    g.addColorStop(0, "rgba(0,0,0,1)");
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.fillRect(x, y, gw, gh);
  }
  ctx.globalCompositeOperation = "source-over";
  return c;
}

export default function ImageEditorView({ mode, onModeChange, seed, onSeedConsumed, onSave, onRemoveBg, onGenerate, onListOutputs, onOutputsChanged, onNotify }: Props) {
  const t = useT();
  const editor = useImageEditor();
  const { doc, hasDoc, fileName, canUndo, canRedo, zoom, newCanvas, undo, redo, setBrush, setTool, flattenBlob } = editor;
  const rootRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [seedDone, setSeedDone] = useState<OutputFile | null>(null);
  const [browse, setBrowse] = useState<"loading" | OutputFile[] | null>(null);
  const [resizeDlg, setResizeDlg] = useState<{ w: number; h: number; lock: boolean } | null>(null);

  const openBrowse = () => {
    setBrowse("loading");
    onListOutputs()
      .then((outs) => setBrowse(outs.filter((o) => o.media_type === "image" || /\.(png|jpe?g|webp|gif)$/i.test(o.filename))))
      .catch(() => setBrowse(null));
  };

  const pickOutput = async (o: OutputFile) => {
    setBrowse(null);
    try {
      const r = await fetch(o.url);
      if (!r.ok) throw new Error(String(r.status));
      loadFile(await r.blob(), o.filename.replace(/\.[^.]+$/, ""), hasDoc);
    } catch {
      onNotify(t.ieLoadError);
    }
  };

  const loadFile = useCallback(
    async (file: File | Blob, name: string | null, asLayer: boolean) => {
      setBusy(true);
      try {
        const bmp = await createImageBitmap(file);
        editor.openImage(bmp, name, asLayer);
        requestAnimationFrame(() => {
          const el = stageRef.current;
          if (el) editor.fitZoom(el.clientWidth, el.clientHeight);
        });
      } catch {
        onNotify(t.ieLoadError);
      } finally {
        setBusy(false);
      }
    },
    [editor, onNotify, t.ieLoadError],
  );

  // seed from the outputs gallery
  useEffect(() => {
    if (!seed || seedDone === seed) return;
    setSeedDone(seed);
    setBusy(true);
    fetch(seed.url)
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(String(r.status)))))
      .then((b) => loadFile(b, seed.filename.replace(/\.[^.]+$/, ""), false))
      .catch(() => onNotify(t.ieLoadError))
      .finally(() => {
        setBusy(false);
        onSeedConsumed();
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seed]);

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const files = Array.from(e.dataTransfer.files).filter((f) => f.type.startsWith("image/"));
    files.forEach((f, i) => loadFile(f, f.name.replace(/\.[^.]+$/, ""), i > 0 || hasDoc));
  };

  const save = async () => {
    setSaving(true);
    try {
      const blob = await flattenBlob();
      if (!blob) return;
      const base = (fileName ?? "canvas").replace(/[^\w\-.]+/g, "_");
      await onSave(blob, `${base}-edited-${Date.now().toString(36)}.png`);
      onOutputsChanged();
      onNotify(t.ieSaved);
    } catch {
      onNotify(t.ieSaveError);
    } finally {
      setSaving(false);
    }
  };

  // keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        e.shiftKey ? redo() : undo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        redo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d") {
        e.preventDefault();
        editor.setSelection(null);
        return;
      }
      if (e.ctrlKey || e.metaKey) return;
      const map: Record<string, string> = { b: "brush", p: "pencil", e: "eraser", s: "smudge", g: "fill", i: "eyedropper", r: "rect", o: "ellipse", l: "line", t: "text", c: "crop", v: "move", m: "select" };
      const k = e.key.toLowerCase();
      if (map[k]) setTool(map[k] as never);
      if (k === "escape") editor.setSelection(null);
      if (k === "[") setBrush((b) => ({ ...b, size: Math.max(1, Math.round(b.size * 0.8)) }));
      if (k === "]") setBrush((b) => ({ ...b, size: Math.min(400, Math.round(b.size * 1.25) + 1) }));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [redo, undo, setTool, setBrush, editor]);

  const fit = () => {
    const el = stageRef.current;
    if (el && doc) editor.fitZoom(el.clientWidth, el.clientHeight);
  };

  const handleRemoveBg = async (layerId: string, model: string) => {
    const blob = await editor.layerBlob(layerId);
    if (!blob) return;
    const result = await onRemoveBg(blob, model);
    await editor.replaceLayerFromBlob(layerId, result);
  };

  const [genBusy, setGenBusy] = useState(false);
  const [genJob, setGenJob] = useState<{ remote: string; startedAt: number; progress?: JobProgress | null } | null>(null);
  const [, setGenTick] = useState(0);
  useEffect(() => {
    if (!genJob) return;
    const i = window.setInterval(() => setGenTick((x) => x + 1), 1000);
    return () => window.clearInterval(i);
  }, [genJob]);
  const genState = (remote: string, progress?: JobProgress | null) => setGenJob((j) => (j ? { ...j, remote, progress } : j));
  const genStart = () => setGenJob({ remote: "IN_QUEUE", startedAt: Date.now() });

  const canvasToBlob = (c: HTMLCanvasElement): Promise<Blob> =>
    new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("blob failed"))), "image/png"));

  const genFill = async (prompt: string) => {
    const sel = editor.selection;
    const d = editor.doc;
    if (!sel || !d || !onGenerate) return;
    setGenBusy(true);
    genStart();
    try {
      const flat = await editor.flattenBlob();
      if (!flat) return;
      const bmp = await createImageBitmap(flat);
      const m = Math.round(Math.max(sel.w, sel.h) * 0.25);
      const cx = Math.max(0, sel.x - m);
      const cy = Math.max(0, sel.y - m);
      const cw = Math.min(d.w - cx, sel.w + m + (sel.x - cx));
      const ch = Math.min(d.h - cy, sel.h + m + (sel.y - cy));
      const crop = document.createElement("canvas");
      crop.width = cw;
      crop.height = ch;
      crop.getContext("2d")!.drawImage(bmp, cx, cy, cw, ch, 0, 0, cw, ch);
      const auto = !prompt.trim();
      const out = await onGenerate(
        await canvasToBlob(crop),
        auto ? "fill the selected area seamlessly matching the surroundings" : prompt,
        pickImageSize(cw, ch),
        auto,
        genState,
      );
      const obmp = await createImageBitmap(out);
      const feather = Math.max(4, Math.round(Math.min(cw, ch) * 0.05));
      const res = featherCanvas(obmp, cw, ch, feather);
      const mask = editor.selMask.current;
      if (mask) {
        const rctx = res.getContext("2d")!;
        rctx.globalCompositeOperation = "destination-in";
        rctx.filter = "blur(4px)";
        rctx.drawImage(mask, -cx, -cy);
        rctx.filter = "none";
        rctx.globalCompositeOperation = "source-over";
      }
      editor.insertImageLayer(res, "Fill", cx, cy, cw, ch);
      onNotify(t.ieGenFillDone);
    } catch (err) {
      onNotify(`${t.ieGenFillFailed}: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setGenBusy(false);
      setGenJob(null);
    }
  };

  const outpaint = async (size: { w: number; h: number }, prompt: string | null) => {
    const d = editor.doc;
    if (!d || size.w < d.w || size.h < d.h) return;
    if (prompt === null && size.w === d.w && size.h === d.h) return;
    const pads = {
      l: Math.floor((size.w - d.w) / 2),
      t: Math.floor((size.h - d.h) / 2),
      r: size.w - d.w - Math.floor((size.w - d.w) / 2),
      b: size.h - d.h - Math.floor((size.h - d.h) / 2),
    };
    if (prompt === null) {
      editor.resizeCanvas(pads.l, pads.t, pads.r, pads.b);
      return;
    }
    if (!onGenerate) return;
    setGenBusy(true);
    genStart();
    try {
      const flat = await editor.flattenBlob();
      if (!flat) return;
      const bmp = await createImageBitmap(flat);
      const nw = d.w + pads.l + pads.r;
      const nh = d.h + pads.t + pads.b;
      const send = document.createElement("canvas");
      send.width = nw;
      send.height = nh;
      const sctx = send.getContext("2d")!;
      sctx.fillStyle = "#808080";
      sctx.fillRect(0, 0, nw, nh);
      sctx.drawImage(bmp, pads.l, pads.t);
      const auto = !prompt.trim();
      const out = await onGenerate(
        await canvasToBlob(send),
        auto ? "extend the scene seamlessly" : prompt,
        pickImageSize(nw, nh),
        auto,
        genState,
      );
      const obmp = await createImageBitmap(out);
      const rendered = document.createElement("canvas");
      rendered.width = nw;
      rendered.height = nh;
      rendered.getContext("2d")!.drawImage(obmp, 0, 0, nw, nh);
      if (nw !== d.w || nh !== d.h) editor.resizeCanvas(pads.l, pads.t, pads.r, pads.b);
      editor.insertImageLayer(rendered, "Outpaint", 0, 0, nw, nh);
      onNotify(t.ieGenFillDone);
    } catch (err) {
      onNotify(`${t.ieGenFillFailed}: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setGenBusy(false);
      setGenJob(null);
    }
  };

  const TopBtn = ({
    onClick, title, disabled, children,
  }: {
    onClick: () => void;
    title: string;
    disabled?: boolean;
    children: React.ReactNode;
  }) => (
    <button
      onClick={onClick}
      title={title}
      disabled={disabled}
      className="flex h-7 w-7 items-center justify-center rounded-lg text-muted transition-colors hover:bg-panel-hover hover:text-text disabled:opacity-30"
    >
      {children}
    </button>
  );

  return (
    <div
      ref={rootRef}
      className="flex h-full w-full flex-1 flex-col bg-bg-elev/40"
      onDragOver={(e) => e.preventDefault()}
      onDrop={onDrop}
    >
      <div className="flex items-center justify-between border-b border-border px-3 py-2">
        <div className="flex items-center gap-3">
          <ModeSwitcher mode={mode} onChange={onModeChange} />
          <TopBtn onClick={() => fileInput.current?.click()} title={t.ieOpenImage}>
            <FolderOpen size={14} />
          </TopBtn>
          <TopBtn onClick={openBrowse} title={t.ieBrowseOutputs}>
            <Images size={14} />
          </TopBtn>
          <TopBtn onClick={() => newCanvas(1024, 1024)} title={t.ieNewCanvas}>
            <FilePlus2 size={14} />
          </TopBtn>
          <span className="mx-1 h-4 w-px bg-border" />
          <TopBtn onClick={undo} title={`${t.ieUndo} (Ctrl+Z)`} disabled={!canUndo}>
            <Undo2 size={14} />
          </TopBtn>
          <TopBtn onClick={redo} title={`${t.ieRedo} (Ctrl+Shift+Z)`} disabled={!canRedo}>
            <Redo2 size={14} />
          </TopBtn>
        </div>
        <div className="flex items-center gap-2 text-[11px] text-muted">
          {doc && (
            <button
              onClick={() => setResizeDlg({ w: doc.w, h: doc.h, lock: true })}
              title={t.ieResizeImage}
              className="rounded px-1 font-mono text-[10px] text-faint hover:bg-panel-hover hover:text-text"
            >
              {doc.w}×{doc.h}
            </button>
          )}
          {fileName && <span className="max-w-40 truncate">{fileName}</span>}
        </div>
        <div className="flex items-center gap-1">
          <TopBtn onClick={() => editor.setZoom(Math.max(0.05, zoom / 1.25))} title={t.ieZoomOut}>
            <ZoomOut size={14} />
          </TopBtn>
          <span className="w-10 text-center font-mono text-[10px] text-muted">{Math.round(zoom * 100)}%</span>
          <TopBtn onClick={() => editor.setZoom(Math.min(16, zoom * 1.25))} title={t.ieZoomIn}>
            <ZoomIn size={14} />
          </TopBtn>
          <TopBtn onClick={fit} title={t.ieFit}>
            <Maximize size={14} />
          </TopBtn>
          <span className="mx-1 h-4 w-px bg-border" />
          <button
            onClick={save}
            disabled={!hasDoc || saving}
            className="flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-[11px] font-semibold text-white transition-colors hover:bg-accent-hover disabled:opacity-40"
          >
            {saving ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />}
            {t.ieSaveOutputs}
          </button>
        </div>
      </div>

      {hasDoc && <OptionsBar editor={editor} gen={onGenerate ? { fill: genFill, expand: outpaint, busy: genBusy } : undefined} />}

      <div className="flex min-h-0 flex-1">
        {hasDoc && <ToolsPanel editor={editor} />}
        <div ref={stageRef} className="relative flex min-w-0 flex-1 items-center justify-center p-4">
          {hasDoc ? (
            <CanvasStage editor={editor} />
          ) : (
            <div
              className="flex h-full w-full cursor-pointer flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border text-center"
              onClick={() => fileInput.current?.click()}
            >
              {busy ? (
                <Loader2 size={22} className="animate-spin text-accent-hover" />
              ) : (
                <>
                  <FolderOpen size={26} className="text-faint" />
                  <p className="text-xs text-muted">{t.ieDropHint}</p>
                  <p className="text-[10px] text-faint">{t.ieMaxSize} {MAX_CANVAS}px</p>
                  <button
                    onClick={(e) => { e.stopPropagation(); openBrowse(); }}
                    className="mt-1 flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-[11px] text-muted hover:bg-panel-hover hover:text-text"
                  >
                    <Images size={12} />
                    {t.ieBrowseOutputs}
                  </button>
                </>
              )}
            </div>
          )}
          {genJob && (
            <div className="absolute left-1/2 top-4 z-10 w-72 -translate-x-1/2">
              <JobCard remoteState={genJob.remote} elapsedS={Math.floor((Date.now() - genJob.startedAt) / 1000)} progress={genJob.progress} />
            </div>
          )}
          {busy && hasDoc && (
            <div className="absolute inset-0 flex items-center justify-center bg-black/40">
              <Loader2 size={22} className="animate-spin text-accent-hover" />
            </div>
          )}
        </div>
        {hasDoc && <LayersPanel editor={editor} onRemoveBg={handleRemoveBg} />}
      </div>

      {browse !== null && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60" onClick={() => setBrowse(null)}>
          <div
            className="flex max-h-[70vh] w-[560px] flex-col rounded-xl border border-border bg-panel p-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <span className="text-[13px] font-medium">{t.ieBrowseOutputs}</span>
              <button onClick={() => setBrowse(null)} className="text-muted hover:text-text"><X size={15} /></button>
            </div>
            {browse === "loading" ? (
              <div className="flex h-40 items-center justify-center"><Loader2 size={20} className="animate-spin text-accent-hover" /></div>
            ) : browse.length === 0 ? (
              <div className="flex h-40 items-center justify-center text-[12px] text-faint">{t.ieNoOutputs}</div>
            ) : (
              <div className="grid grid-cols-4 gap-2 overflow-y-auto">
                {browse.map((o) => (
                  <button
                    key={o.filename + (o.subfolder ?? "")}
                    onClick={() => pickOutput(o)}
                    className="group relative h-28 overflow-hidden rounded-lg border border-border bg-bg hover:border-accent"
                    title={o.filename}
                  >
                    <img src={o.thumb ?? o.url} alt={o.filename} className="h-full w-full object-cover" loading="lazy" />
                    <span className="absolute inset-x-0 bottom-0 truncate bg-black/60 px-1 py-0.5 text-[9px] text-white/90 opacity-0 transition-opacity group-hover:opacity-100">
                      {o.filename}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {resizeDlg && doc && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60" onClick={() => setResizeDlg(null)}>
          <div className="w-72 rounded-xl border border-border bg-panel p-4" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between">
              <span className="text-[13px] font-medium">{t.ieResizeImage}</span>
              <button onClick={() => setResizeDlg(null)} className="text-muted hover:text-text"><X size={15} /></button>
            </div>
            <div className="flex items-center gap-2">
              <label className="flex flex-1 items-center gap-1.5">
                <span className="text-[9px] uppercase tracking-wide text-faint">W</span>
                <input
                  type="number" min={1} max={MAX_CANVAS} value={resizeDlg.w}
                  onChange={(e) => {
                    const w = Math.max(1, Math.round(Number(e.target.value) || 1));
                    setResizeDlg((r) => r && { ...r, w, h: r.lock ? Math.max(1, Math.round(w / (doc.w / doc.h))) : r.h });
                  }}
                  className="w-full rounded-lg border border-border bg-bg px-2 py-1 font-mono text-[11px] text-text outline-none focus:border-accent"
                />
              </label>
              <button
                onClick={() => setResizeDlg((r) => r && { ...r, lock: !r.lock })}
                title={t.ieAspectLock}
                className={`rounded-lg border p-1.5 ${resizeDlg.lock ? "border-accent text-accent" : "border-border text-faint hover:text-muted"}`}
              >
                {resizeDlg.lock ? <Link2 size={12} /> : <Unlink2 size={12} />}
              </button>
              <label className="flex flex-1 items-center gap-1.5">
                <span className="text-[9px] uppercase tracking-wide text-faint">H</span>
                <input
                  type="number" min={1} max={MAX_CANVAS} value={resizeDlg.h}
                  onChange={(e) => {
                    const h = Math.max(1, Math.round(Number(e.target.value) || 1));
                    setResizeDlg((r) => r && { ...r, h, w: r.lock ? Math.max(1, Math.round(h * (doc.w / doc.h))) : r.w });
                  }}
                  className="w-full rounded-lg border border-border bg-bg px-2 py-1 font-mono text-[11px] text-text outline-none focus:border-accent"
                />
              </label>
            </div>
            <div className="mt-2 flex items-center gap-1">
              <span className="text-[9px] uppercase tracking-wide text-faint">{t.ieLongSide}</span>
              {[768, 1024, 1536, 2048].map((px) => (
                <button
                  key={px}
                  onClick={() => {
                    const s = px / Math.max(doc.w, doc.h);
                    setResizeDlg((r) => r && { ...r, w: Math.round(doc.w * s), h: Math.round(doc.h * s) });
                  }}
                  className="rounded border border-border px-1.5 py-0.5 font-mono text-[10px] text-muted hover:border-accent hover:text-text"
                >
                  {px}
                </button>
              ))}
            </div>
            <div className="mt-3 flex justify-end gap-2">
              <button
                onClick={() => setResizeDlg(null)}
                className="rounded-lg border border-border px-3 py-1 text-[11px] text-muted hover:bg-panel-hover hover:text-text"
              >
                {t.cancel}
              </button>
              <button
                onClick={() => { if (editor.resizeImage(resizeDlg.w, resizeDlg.h)) setResizeDlg(null); }}
                disabled={resizeDlg.w === doc.w && resizeDlg.h === doc.h}
                className="rounded-lg bg-accent px-3 py-1 text-[11px] font-semibold text-white hover:bg-accent-hover disabled:opacity-40"
              >
                {t.ieResizeApply}
              </button>
            </div>
          </div>
        </div>
      )}

      <input
        ref={fileInput}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          files.forEach((f, i) => loadFile(f, f.name.replace(/\.[^.]+$/, ""), i > 0 || hasDoc));
          e.target.value = "";
        }}
      />
    </div>
  );
}
