import {
  AlignCenter, AlignLeft, AlignRight, Brush, Circle, CircleDashed, Crop, Droplets, Eraser, Expand, Lasso, Loader2, Minus, MousePointer2, PaintBucket, Pencil, Pipette, Square, SquareDashed, Type,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import clsx from "clsx";
import { FONT_FAMILIES, type EditorTool } from "./types";
import type { ImageEditor } from "./useImageEditor";
import { useT } from "../../i18n";

interface Props {
  editor: ImageEditor;
}

export default function ToolsPanel({ editor }: Props) {
  const { tool, setTool, brush, setBrush } = editor;
  const t = useT();

  const tools: Array<{ id: EditorTool; icon: React.ReactNode; label: string }> = [
    { id: "move", icon: <MousePointer2 size={15} />, label: t.ieToolMove },
    { id: "brush", icon: <Brush size={15} />, label: t.ieToolBrush },
    { id: "pencil", icon: <Pencil size={15} />, label: t.ieToolPencil },
    { id: "eraser", icon: <Eraser size={15} />, label: t.ieToolEraser },
    { id: "smudge", icon: <Droplets size={15} />, label: t.ieToolSmudge },
    { id: "fill", icon: <PaintBucket size={15} />, label: t.ieToolFill },
    { id: "eyedropper", icon: <Pipette size={15} />, label: t.ieToolEyedropper },
    { id: "text", icon: <Type size={15} />, label: t.ieToolText },
    { id: "crop", icon: <Crop size={15} />, label: t.ieToolCrop },
    { id: "outpaint", icon: <Expand size={15} />, label: t.ieToolOutpaint },
  ];

  const SELECT_TOOLS: ToolItem[] = [
    { id: "select", icon: <SquareDashed size={15} />, label: t.ieToolSelect },
    { id: "lasso", icon: <Lasso size={15} />, label: t.ieToolLasso },
    { id: "selectbrush", icon: <CircleDashed size={15} />, label: t.ieToolSelBrush },
  ];
  const SHAPE_TOOLS: ToolItem[] = [
    { id: "rect", icon: <Square size={15} />, label: t.ieToolRect },
    { id: "ellipse", icon: <Circle size={15} />, label: t.ieToolEllipse },
    { id: "line", icon: <Minus size={15} />, label: t.ieToolLine },
  ];

  const renderToolButton = (tl: ToolItem) => (
    <button
      key={tl.id}
      onClick={() => setTool(tl.id)}
      title={tl.label}
      aria-label={tl.label}
      className={clsx(
        "flex h-9 w-9 items-center justify-center rounded-lg transition-colors",
        tool === tl.id
          ? "bg-accent/20 text-accent-hover ring-1 ring-accent/50"
          : "text-muted hover:bg-panel-hover hover:text-text",
      )}
    >
      {tl.icon}
    </button>
  );

  return (
    <div className="flex w-12 shrink-0 flex-col items-center gap-1 border-r border-border bg-panel/60 py-2">
      {tools.slice(0, 1).map(renderToolButton)}
      <ToolGroup items={SELECT_TOOLS} tool={tool} setTool={setTool} defaultId="select" />
      {tools.slice(1, 7).map(renderToolButton)}
      <ToolGroup items={SHAPE_TOOLS} tool={tool} setTool={setTool} defaultId="rect" />
      {tools.slice(7).map(renderToolButton)}
      <div className="mt-1 h-px w-7 bg-border" />
      <input
        type="color"
        value={brush.color}
        onChange={(e) => setBrush((b) => ({ ...b, color: e.target.value }))}
        title={t.ieColor}
        aria-label={t.ieColor}
        className="h-7 w-7 cursor-pointer rounded-lg border border-border bg-transparent p-0.5"
      />
    </div>
  );
}

const SEL_CLS = "rounded-lg border border-border bg-neutral-900 px-2 py-0.5 text-[11px] text-text outline-none";

interface ToolItem {
  id: EditorTool;
  icon: React.ReactNode;
  label: string;
}

function ToolGroup({
  items, tool, setTool, defaultId,
}: {
  items: ToolItem[];
  tool: EditorTool;
  setTool: (t: EditorTool) => void;
  defaultId: EditorTool;
}) {
  const [sel, setSel] = useState<EditorTool>(defaultId);
  const [open, setOpen] = useState(false);
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const held = useRef(false);
  const isActive = items.some((i) => i.id === tool);
  const activeId = isActive ? tool : sel;
  const meta = items.find((i) => i.id === activeId)!;

  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  }, [open]);

  return (
    <div className="relative">
      <button
        onPointerDown={(e) => {
          e.stopPropagation();
          held.current = false;
          holdTimer.current = setTimeout(() => { held.current = true; setOpen(true); }, 350);
        }}
        onPointerUp={() => {
          if (holdTimer.current) { clearTimeout(holdTimer.current); holdTimer.current = null; }
          if (held.current) return;
          if (open) setOpen(false);
          else setTool(activeId);
        }}
        onPointerLeave={() => {
          if (holdTimer.current) { clearTimeout(holdTimer.current); holdTimer.current = null; }
        }}
        onContextMenu={(e) => { e.preventDefault(); setOpen(true); }}
        title={meta.label}
        aria-label={meta.label}
        className={clsx(
          "relative flex h-9 w-9 items-center justify-center rounded-lg transition-colors",
          isActive
            ? "bg-accent/20 text-accent-hover ring-1 ring-accent/50"
            : "text-muted hover:bg-panel-hover hover:text-text",
        )}
      >
        {meta.icon}
        <span className="absolute bottom-1 right-1 h-0 w-0 border-b-4 border-l-4 border-b-current border-l-transparent opacity-60" />
      </button>
      {open && (
        <div className="absolute left-full top-1/2 z-20 ml-1.5 flex -translate-y-1/2 gap-0.5 rounded-lg border border-border bg-panel p-1 shadow-lg">
          {items.map((s) => (
            <button
              key={s.id}
              onPointerDown={(e) => {
                e.stopPropagation();
                setSel(s.id);
                setTool(s.id);
                setOpen(false);
              }}
              title={s.label}
              aria-label={s.label}
              className={clsx(
                "flex h-8 w-8 items-center justify-center rounded-md",
                activeId === s.id ? "bg-accent/20 text-accent-hover" : "text-muted hover:bg-panel-hover hover:text-text",
              )}
            >
              {s.icon}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export interface GenActions {
  fill: (prompt: string) => void;
  expand: (size: { w: number; h: number }, prompt: string | null) => void;
  busy: boolean;
}

export function OptionsBar({ editor, gen }: { editor: ImageEditor; gen?: GenActions }) {
  const { tool, brush, setBrush, cropRect, setCropRect, applyCrop, cancelCrop, selection, setSelection, doc } = editor;
  const t = useT();
  const [fillPrompt, setFillPrompt] = useState("");
  const [target, setTarget] = useState({ w: 0, h: 0 });
  useEffect(() => {
    if (doc) setTarget((p) => (p.w === 0 && p.h === 0 ? { w: doc.w, h: doc.h } : p));
  }, [doc]);
  const canExpand = !!doc && target.w >= doc.w && target.h >= doc.h && (target.w > doc.w || target.h > doc.h);
  const canFill = !!doc && target.w >= doc.w && target.h >= doc.h;
  const paintTools: EditorTool[] = ["brush", "pencil", "eraser", "smudge", "rect", "ellipse", "line"];
  const NAMES: Record<EditorTool, string> = {
    brush: t.ieToolBrush, pencil: t.ieToolPencil, eraser: t.ieToolEraser, smudge: t.ieToolSmudge,
    fill: t.ieToolFill, eyedropper: t.ieToolEyedropper, rect: t.ieToolRect, ellipse: t.ieToolEllipse,
    line: t.ieToolLine, text: t.ieToolText, crop: t.ieToolCrop, move: t.ieToolMove,
    select: t.ieToolSelect, lasso: t.ieToolLasso, selectbrush: t.ieToolSelBrush, outpaint: t.ieToolOutpaint,
  };
  const textStyles = [
    { id: "normal", label: t.ieStyleRegular },
    { id: "bold", label: t.ieStyleBold },
    { id: "italic", label: t.ieStyleItalic },
    { id: "bold italic", label: t.ieStyleBoldItalic },
  ];
  const ratios = [
    { id: 0, label: t.ieRatioFree },
    { id: 1, label: "1:1" },
    { id: 4 / 3, label: "4:3" },
    { id: 3 / 2, label: "3:2" },
    { id: 16 / 9, label: "16:9" },
    { id: 9 / 16, label: "9:16" },
  ];

  return (
    <div className="flex items-center gap-3 border-b border-border bg-panel/40 px-3 py-1.5">
      <span className="shrink-0 rounded-md bg-surface px-2 py-0.5 text-[10px] font-medium text-muted">{NAMES[tool]}</span>
      <div className="h-5 w-px shrink-0 bg-border" />
      {(tool === "select" || tool === "lasso" || tool === "selectbrush") && (
        <>
          {selection ? (
            <>
              <Num label="W" value={selection.w} onChange={(w) => setSelection({ ...selection, w: Math.max(1, Math.round(w)) })} />
              <Num label="H" value={selection.h} onChange={(h) => setSelection({ ...selection, h: Math.max(1, Math.round(h)) })} />
            </>
          ) : (
            <span className="text-[10px] text-faint">{t.ieSelectHint}</span>
          )}
          <div className="flex shrink-0 overflow-hidden rounded-md border border-border text-[10px]">
            <button
              onClick={() => setBrush((b) => ({ ...b, selView: "mask" }))}
              className={brush.selView === "mask" ? "bg-accent px-2 py-0.5 font-medium text-white" : "px-2 py-0.5 text-muted hover:text-text"}
            >
              {t.ieSelViewMask}
            </button>
            <button
              onClick={() => setBrush((b) => ({ ...b, selView: "ants" }))}
              className={brush.selView === "ants" ? "bg-accent px-2 py-0.5 font-medium text-white" : "px-2 py-0.5 text-muted hover:text-text"}
            >
              {t.ieSelViewAnts}
            </button>
          </div>
          {tool === "selectbrush" && (
            <Option label={t.ieSize} value={brush.size}>
              <input
                type="range"
                min={4}
                max={300}
                value={brush.size}
                onChange={(e) => setBrush((b) => ({ ...b, size: Number(e.target.value) }))}
                className="h-1 w-28 accent-[#7c5cff]"
              />
            </Option>
          )}
          {gen && selection && (
            <>
              <input
                type="text"
                value={fillPrompt}
                onChange={(e) => setFillPrompt(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") gen.fill(fillPrompt.trim()); }}
                placeholder={t.ieGenFillPrompt}
                className="w-44 rounded-lg border border-border bg-neutral-900 px-2 py-0.5 text-[11px] text-text outline-none placeholder:text-faint"
              />
              <button
                onClick={() => gen.fill(fillPrompt.trim())}
                disabled={gen.busy}
                className="flex items-center gap-1 rounded-lg bg-accent px-3 py-1 text-[11px] font-semibold text-white hover:bg-accent-hover disabled:opacity-40"
              >
                {gen.busy && <Loader2 size={11} className="animate-spin" />}
                {t.ieGenFill}
              </button>
              <span className="text-[10px] text-faint">{t.ieGenWorker}</span>
            </>
          )}
          {selection && (
            <button
              onClick={() => setSelection(null)}
              className="rounded-lg border border-border px-2.5 py-1 text-[11px] text-muted hover:bg-panel-hover hover:text-text"
            >
              {t.ieDeselect}
            </button>
          )}
        </>
      )}
      {tool === "outpaint" && (
        <>
          <Num label="W" value={target.w} onChange={(w) => setTarget((p) => ({ ...p, w: Math.max(1, Math.round(w)) }))} />
          <Num label="H" value={target.h} onChange={(h) => setTarget((p) => ({ ...p, h: Math.max(1, Math.round(h)) }))} />
          {gen && (
            <input
              type="text"
              value={fillPrompt}
              onChange={(e) => setFillPrompt(e.target.value)}
              placeholder={t.ieGenFillPrompt}
              className="w-40 rounded-lg border border-border bg-neutral-900 px-2 py-0.5 text-[11px] text-text outline-none placeholder:text-faint"
            />
          )}
          <button
            onClick={() => gen?.expand(target, null)}
            disabled={gen?.busy || !canExpand}
            title={t.ieExpandHint}
            className="rounded-lg border border-border px-3 py-1 text-[11px] text-muted hover:bg-panel-hover hover:text-text disabled:opacity-40"
          >
            {t.ieExpand}
          </button>
          {gen && (
            <button
              onClick={() => gen.expand(target, fillPrompt.trim())}
              disabled={gen.busy || !canFill}
              title={t.ieExpandGenHint}
              className="flex items-center gap-1 rounded-lg bg-accent px-3 py-1 text-[11px] font-semibold text-white hover:bg-accent-hover disabled:opacity-40"
            >
              {gen.busy && <Loader2 size={11} className="animate-spin" />}
              {t.ieExpandGen}
            </button>
          )}
          {gen && <span className="text-[10px] text-faint">{t.ieGenWorker}</span>}
        </>
      )}
      {tool === "move" && (
        <Check label={t.ieAutoSelect} checked={brush.moveAuto} onChange={(v) => setBrush((b) => ({ ...b, moveAuto: v }))} />
      )}
      {tool === "eyedropper" && (
        <label className="flex items-center gap-1.5">
          <span className="text-[9px] uppercase tracking-wide text-faint">{t.ieSample}</span>
          <select
            value={brush.sampleSize}
            onChange={(e) => setBrush((b) => ({ ...b, sampleSize: Number(e.target.value) }))}
            className={SEL_CLS}
          >
            {[1, 3, 5].map((n) => (
              <option key={n} value={n}>{n === 1 ? "1 px" : `${n}×${n} px`}</option>
            ))}
          </select>
        </label>
      )}
      {tool === "crop" && (
        <>
          <label className="flex items-center gap-1.5">
            <span className="text-[9px] uppercase tracking-wide text-faint">{t.ieRatio}</span>
            <select
              value={brush.cropRatio}
              onChange={(e) => {
                const v = Number(e.target.value);
                setBrush((b) => ({ ...b, cropRatio: v }));
                if (cropRect && v > 0) setCropRect({ ...cropRect, h: Math.max(1, Math.round(cropRect.w / v)) });
              }}
              className={SEL_CLS}
            >
              {ratios.map((r) => (
                <option key={r.id} value={r.id}>{r.label}</option>
              ))}
            </select>
          </label>
          {cropRect && (
            <>
              <Num
                label="W"
                value={cropRect.w}
                onChange={(w) => {
                  const nw = Math.max(1, Math.round(w));
                  setCropRect({ ...cropRect, w: nw, ...(brush.cropRatio > 0 ? { h: Math.max(1, Math.round(nw / brush.cropRatio)) } : {}) });
                }}
              />
              <Num label="H" value={cropRect.h} onChange={(h) => setCropRect({ ...cropRect, h: Math.max(1, Math.round(h)) })} />
            </>
          )}
          <div className="flex items-center gap-2">
            <button
              onClick={applyCrop}
              disabled={!cropRect}
              className="rounded-lg bg-accent px-3 py-1 text-[11px] font-semibold text-white hover:bg-accent-hover disabled:opacity-40"
            >
              {t.ieCropApply}
            </button>
            <button
              onClick={cancelCrop}
              disabled={!cropRect}
              className="rounded-lg border border-border px-3 py-1 text-[11px] text-muted hover:bg-panel-hover hover:text-text disabled:opacity-40"
            >
              {t.cancel}
            </button>
          </div>
        </>
      )}
      {tool === "text" && (
        <>
          <Option label={t.ieFont}>
            <FontSelect brush={brush} setBrush={setBrush} />
          </Option>
          <select
            value={brush.textStyle}
            onChange={(e) => setBrush((b) => ({ ...b, textStyle: e.target.value }))}
            className={SEL_CLS}
            title={t.ieStyle}
          >
            {textStyles.map((s) => (
              <option key={s.id} value={s.id}>{s.label}</option>
            ))}
          </select>
        </>
      )}
      {paintTools.includes(tool) && (
        <>
          <Option label={t.ieSize} value={brush.size}>
            <input
              type="range"
              min={1}
              max={400}
              value={brush.size}
              onChange={(e) => setBrush((b) => ({ ...b, size: Number(e.target.value) }))}
              className="h-1 w-28 accent-[#7c5cff]"
            />
          </Option>
          {tool !== "pencil" && (
            <Option label={t.ieHardness} value={Math.round(brush.hardness * 100)}>
              <input
                type="range"
                min={0}
                max={100}
                value={Math.round(brush.hardness * 100)}
                onChange={(e) => setBrush((b) => ({ ...b, hardness: Number(e.target.value) / 100 }))}
                className="h-1 w-24 accent-[#7c5cff]"
              />
            </Option>
          )}
          <Option label={t.ieOpacity} value={Math.round(brush.opacity * 100)}>
            <input
              type="range"
              min={1}
              max={100}
              value={Math.round(brush.opacity * 100)}
              onChange={(e) => setBrush((b) => ({ ...b, opacity: Number(e.target.value) / 100 }))}
              className="h-1 w-24 accent-[#7c5cff]"
            />
          </Option>
          {tool === "smudge" && (
            <Option label={t.ieStrength} value={Math.round(brush.strength * 100)}>
              <input
                type="range"
                min={5}
                max={100}
                value={Math.round(brush.strength * 100)}
                onChange={(e) => setBrush((b) => ({ ...b, strength: Number(e.target.value) / 100 }))}
                className="h-1 w-24 accent-[#7c5cff]"
              />
            </Option>
          )}
          {(tool === "rect" || tool === "ellipse") && (
            <Check label={t.ieOutline} checked={brush.shapeOutline} onChange={(v) => setBrush((b) => ({ ...b, shapeOutline: v }))} />
          )}
        </>
      )}
      {tool === "fill" && (
        <>
          <Option label={t.ieTolerance} value={brush.tolerance}>
            <input
              type="range"
              min={0}
              max={255}
              value={brush.tolerance}
              onChange={(e) => setBrush((b) => ({ ...b, tolerance: Number(e.target.value) }))}
              className="h-1 w-28 accent-[#7c5cff]"
            />
          </Option>
          <Check label={t.ieContiguous} checked={brush.contiguous} onChange={(v) => setBrush((b) => ({ ...b, contiguous: v }))} />
        </>
      )}
      {tool === "text" && (
        <>
          <Option label={t.ieSize} value={editor.textSize}>
            <input
              type="range"
              min={8}
              max={400}
              value={editor.textSize}
              onChange={(e) => editor.setTextSize(Number(e.target.value))}
              className="h-1 w-28 accent-[#7c5cff]"
            />
          </Option>
          <input
            type="color"
            value={brush.color}
            onChange={(e) => setBrush((b) => ({ ...b, color: e.target.value }))}
            title={t.ieColor}
            aria-label={t.ieColor}
            className="h-6 w-7 shrink-0 cursor-pointer rounded-lg border border-border bg-transparent p-0.5"
          />
          <div className="flex items-center gap-0.5" title={t.ieAlign}>
            {([["left", AlignLeft], ["center", AlignCenter], ["right", AlignRight]] as const).map(([a, Icon]) => (
              <button
                key={a}
                onClick={() => setBrush((b) => ({ ...b, textAlign: a }))}
                aria-label={`${t.ieAlign}: ${a}`}
                className={clsx(
                  "rounded-md p-1.5",
                  brush.textAlign === a ? "bg-accent/20 text-accent-hover" : "text-muted hover:text-text",
                )}
              >
                <Icon size={14} />
              </button>
            ))}
          </div>
        </>
      )}
      <span className="ml-auto text-[10px] text-faint">Space+drag = pan · wheel = zoom</span>
    </div>
  );
}

function FontSelect({
  brush, setBrush,
}: {
  brush: ImageEditor["brush"];
  setBrush: ImageEditor["setBrush"];
}) {
  const [sysFonts, setSysFonts] = useState<string[] | null>(null);
  const [loading, setLoading] = useState(false);

  const loadSystem = async () => {
    setLoading(true);
    try {
      const fonts = await (window as unknown as { queryLocalFonts: () => Promise<Array<{ family: string }>> }).queryLocalFonts();
      const families = [...new Set(fonts.map((f) => f.family))].sort((a, b) => a.localeCompare(b));
      setSysFonts(families);
      const current = families.find((f) => brush.fontFamily.startsWith(f));
      if (current) setBrush((b) => ({ ...b, fontFamily: current }));
      else setBrush((b) => ({ ...b, fontFamily: families[0] }));
    } catch {
      /* keep curated list */
    } finally {
      setLoading(false);
    }
  };

  const options: Array<{ id: string; label: string }> = sysFonts
    ? sysFonts.map((f) => ({ id: f, label: f }))
    : FONT_FAMILIES.map((f) => ({ id: f.id, label: f.label }));
  return (
    <div className="flex items-center gap-1">
      <select
        value={brush.fontFamily}
        onChange={(e) => {
          if (e.target.value === "__load_system") loadSystem();
          else setBrush((b) => ({ ...b, fontFamily: e.target.value }));
        }}
        className="max-w-40 rounded-lg border border-border bg-neutral-900 px-2 py-0.5 text-[11px] text-text outline-none"
      >
        {options.map((f) => (
          <option key={f.id} value={f.id}>{f.label}</option>
        ))}
        {!sysFonts && <option value="__load_system">{loading ? "Loading…" : "Load system fonts…"}</option>}
      </select>
    </div>
  );
}

function Option({
  label, value, children,
}: {
  label: string;
  value?: number;
  children: React.ReactNode;
}) {
  return (
    <label className="flex items-center gap-2" title={label}>
      <span className="text-[9px] uppercase tracking-wide text-faint">{label}</span>
      {children}
      {value !== undefined && <span className="w-7 font-mono text-[9px] text-muted">{value}</span>}
    </label>
  );
}

function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex shrink-0 cursor-pointer items-center gap-1.5 text-[11px] text-muted hover:text-text">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="accent-[#7c5cff]" />
      {label}
    </label>
  );
}

function Num({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <label className="flex items-center gap-1">
      <span className="text-[9px] uppercase tracking-wide text-faint">{label}</span>
      <input
        type="number"
        value={value}
        onChange={(e) => onChange(Number(e.target.value) || 0)}
        className="w-14 rounded-lg border border-border bg-neutral-900 px-1.5 py-0.5 font-mono text-[11px] text-text outline-none"
      />
    </label>
  );
}
