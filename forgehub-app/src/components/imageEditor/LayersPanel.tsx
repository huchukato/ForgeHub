import { useEffect, useRef, useState } from "react";
import { ArrowDown, ChevronDown, Copy, Eye, EyeOff, Layers, Loader2, Plus, Sparkles, Trash2, Wand2 } from "lucide-react";
import clsx from "clsx";
import { BLEND_MODES, canvasThumb, type BlendMode } from "./types";
import { FX_PRESETS, isFxNeutral, type FxAdjust } from "./fxEngine";
import type { ImageEditor } from "./useImageEditor";
import { useT } from "../../i18n";

const FX_SLIDERS: Array<{ key: keyof FxAdjust; label: string; min: number; max: number }> = [
  { key: "exposure", label: "Exposure", min: -100, max: 100 },
  { key: "brightness", label: "Brightness", min: -100, max: 100 },
  { key: "contrast", label: "Contrast", min: -100, max: 100 },
  { key: "highlights", label: "Highlights", min: -100, max: 100 },
  { key: "shadows", label: "Shadows", min: -100, max: 100 },
  { key: "whites", label: "Whites", min: -100, max: 100 },
  { key: "blacks", label: "Blacks", min: -100, max: 100 },
  { key: "temperature", label: "Temperature", min: -100, max: 100 },
  { key: "tint", label: "Tint", min: -100, max: 100 },
  { key: "saturation", label: "Saturation", min: -100, max: 100 },
  { key: "vibrance", label: "Vibrance", min: -100, max: 100 },
  { key: "hue", label: "Hue", min: -180, max: 180 },
  { key: "sharpness", label: "Sharpness", min: 0, max: 100 },
  { key: "clarity", label: "Clarity", min: -100, max: 100 },
  { key: "grain", label: "Grain", min: 0, max: 100 },
  { key: "vignette", label: "Vignette", min: 0, max: 100 },
  { key: "fade", label: "Fade", min: 0, max: 100 },
];

interface Props {
  editor: ImageEditor;
  onRemoveBg?: (layerId: string, model: string) => Promise<void>;
}

export default function LayersPanel({ editor, onRemoveBg }: Props) {
  const { layers, activeId, setActiveId, updateLayer, reorderLayer, addEmptyLayer, duplicateLayer, removeLayer, mergeDown, flatten, version, startEditText, setLayerFx, setLayerFxAmt, applyFxPreset } = editor;
  const t = useT();
  const [fxOpen, setFxOpen] = useState(false);
  const [dragId, setDragId] = useState<string | null>(null);
  const [bgBusy, setBgBusy] = useState(false);
  const [bgModel, setBgModel] = useState("birefnet-general-lite");
  const active = layers.find((l) => l.id === activeId) ?? null;

  const removeBg = async (model: string) => {
    if (!activeId || !onRemoveBg || bgBusy) return;
    setBgBusy(true);
    try {
      await onRemoveBg(activeId, model);
    } finally {
      setBgBusy(false);
    }
  };

  return (
    <div className="flex w-60 shrink-0 flex-col border-l border-border bg-panel/60">
      <div className="flex items-center justify-between border-b border-border px-3 py-2">
        <span className="flex items-center gap-1.5 text-[12px] font-semibold text-text">
          <Layers size={13} className="text-accent-hover" /> {t.ieLayers}
        </span>
        <div className="flex items-center gap-0.5">
          <IconBtn title={t.ieLayerNew} onClick={addEmptyLayer}><Plus size={13} /></IconBtn>
          <IconBtn title={t.ieLayerDuplicate} onClick={() => activeId && duplicateLayer(activeId)} disabled={!activeId}><Copy size={13} /></IconBtn>
          <IconBtn title={t.ieLayerMerge} onClick={() => activeId && mergeDown(activeId)} disabled={!activeId || layers.findIndex((l) => l.id === activeId) < 1}><ArrowDown size={13} /></IconBtn>
          <IconBtn title={t.ieLayerFlatten} onClick={flatten} disabled={layers.length < 2}><Layers size={13} /></IconBtn>
          <IconBtn title={t.ieLayerDelete} onClick={() => activeId && removeLayer(activeId)} disabled={!activeId || layers.length <= 1}><Trash2 size={13} /></IconBtn>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {[...layers].reverse().map((l) => (
          <div
            key={l.id}
            draggable
            onDragStart={() => setDragId(l.id)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={() => {
              if (!dragId || dragId === l.id) return;
              const toIndex = layers.findIndex((x) => x.id === l.id);
              reorderLayer(dragId, toIndex);
              setDragId(null);
            }}
            onClick={() => setActiveId(l.id)}
            onDoubleClick={() => l.text && startEditText(l.id)}
            title={l.text ? t.ieEditTextHint : undefined}
            className={clsx(
              "mb-1 flex cursor-pointer items-center gap-2 rounded-lg border p-1.5 transition-colors",
              l.id === activeId
                ? "border-accent/50 bg-accent/10"
                : "border-transparent hover:border-border hover:bg-panel-hover",
            )}
          >
            <button
              onClick={(e) => { e.stopPropagation(); updateLayer(l.id, { visible: !l.visible }); }}
              title={l.visible ? t.ieHide : t.ieShow}
              className="text-muted hover:text-text"
            >
              {l.visible ? <Eye size={13} /> : <EyeOff size={13} className="text-faint" />}
            </button>
            <Thumb layer={l} version={version} />
            <span className="min-w-0 flex-1 truncate text-[11px] text-text">{l.name}</span>
          </div>
        ))}
      </div>

      {active && (
        <div className="space-y-2 border-t border-border p-3">
          {onRemoveBg && (
            <div className="flex gap-1.5">
              <select
                value={bgModel}
                onChange={(e) => setBgModel(e.target.value)}
                disabled={bgBusy}
                title={bgModel === "u2net" ? t.ieRemoveBgFastHint : t.ieRemoveBgQualityHint}
                className="w-24 shrink-0 rounded-lg border border-border bg-panel px-1.5 py-1.5 text-[10px] text-text outline-none focus:border-accent/50 disabled:opacity-50"
              >
                <option value="u2net">{t.ieRemoveBgOptFast}</option>
                <option value="birefnet-general-lite">{t.ieRemoveBgOptQuality}</option>
              </select>
              <button
                onClick={() => removeBg(bgModel)}
                disabled={bgBusy}
                className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-accent/40 bg-accent/10 px-2 py-1.5 text-[10px] font-medium text-accent transition-colors hover:bg-accent/20 disabled:opacity-50"
              >
                {bgBusy ? <Loader2 size={11} className="animate-spin" /> : <Wand2 size={11} />}
                {bgBusy ? t.ieRemoveBgBusy : t.ieRemoveBg}
              </button>
            </div>
          )}
          <label className="block">
            <span className="text-[9px] uppercase tracking-wide text-faint">{t.ieOpacity}</span>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(active.opacity * 100)}
              onChange={(e) => updateLayer(active.id, { opacity: Number(e.target.value) / 100 })}
              className="h-1 w-full accent-[#7c5cff]"
            />
          </label>
          <label className="block">
            <span className="text-[9px] uppercase tracking-wide text-faint">{t.ieBlend}</span>
            <select
              value={active.blend}
              onChange={(e) => updateLayer(active.id, { blend: e.target.value as BlendMode })}
              className="mt-0.5 w-full rounded-lg border border-border bg-neutral-900 px-2 py-1 text-[11px] text-text outline-none"
            >
              {BLEND_MODES.map((m) => (
                <option key={m.id} value={m.id}>{m.label}</option>
              ))}
            </select>
          </label>
          <div className="rounded-lg border border-border/60">
            <button
              onClick={() => setFxOpen((v) => !v)}
              className="flex w-full items-center gap-1.5 px-2 py-1.5 text-[11px] font-medium text-muted hover:text-text"
            >
              <Sparkles size={12} className={isFxNeutral(active.fx, active.fxAmt ?? 1) ? "text-faint" : "text-accent-hover"} />
              <span className="flex-1 text-left">FX</span>
              {!isFxNeutral(active.fx, active.fxAmt ?? 1) && <span className="h-1.5 w-1.5 rounded-full bg-accent" />}
              <ChevronDown size={12} className={clsx("transition-transform", fxOpen && "rotate-180")} />
            </button>
            {fxOpen && (
              <div className="space-y-1.5 border-t border-border/40 px-2 py-2">
                <div className="flex items-center gap-1.5">
                  <select
                    value=""
                    onChange={(e) => { if (e.target.value) applyFxPreset(active.id, e.target.value); }}
                    className="min-w-0 flex-1 rounded-lg border border-border bg-neutral-900 px-1.5 py-0.5 text-[11px] text-text outline-none"
                  >
                    <option value="">{t.ieFxPreset}</option>
                    {Object.keys(FX_PRESETS).map((p) => (
                      <option key={p} value={p}>{p}</option>
                    ))}
                  </select>
                  <button
                    onClick={() => setLayerFx(active.id, null)}
                    className="rounded-md border border-border px-2 py-0.5 text-[10px] text-muted hover:text-text"
                  >
                    Reset
                  </button>
                </div>
                <label className="block">
                  <span className="text-[9px] uppercase tracking-wide text-faint">{t.ieFxAmount}</span>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={Math.round((active.fxAmt ?? 1) * 100)}
                      onChange={(e) => setLayerFxAmt(active.id, Number(e.target.value) / 100)}
                      className="h-1 w-full accent-[#7c5cff]"
                    />
                    <span className="w-7 text-right font-mono text-[9px] text-muted">{Math.round((active.fxAmt ?? 1) * 100)}</span>
                  </div>
                </label>
                {FX_SLIDERS.map((s) => (
                  <label key={s.key} className="block">
                    <span className="text-[9px] uppercase tracking-wide text-faint">{s.label}</span>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="range"
                        min={s.min}
                        max={s.max}
                        value={active.fx?.[s.key] ?? 0}
                        onChange={(e) => setLayerFx(active.id, { [s.key]: Number(e.target.value) })}
                        className="h-1 w-full accent-[#7c5cff]"
                      />
                      <span className="w-7 text-right font-mono text-[9px] text-muted">{active.fx?.[s.key] ?? 0}</span>
                    </div>
                  </label>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function IconBtn({
  title, onClick, disabled, children,
}: {
  title: string;
  onClick: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      title={title}
      disabled={disabled}
      className="flex h-6 w-6 items-center justify-center rounded-md text-muted transition-colors hover:bg-panel-hover hover:text-text disabled:opacity-30"
    >
      {children}
    </button>
  );
}

function Thumb({ layer, version }: { layer: { id: string; canvas: HTMLCanvasElement; visible: boolean }; version: number }) {
  const ref = useRef<HTMLImageElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.src = canvasThumb(layer.canvas, 64);
  }, [layer, version]);
  return (
    <img
      ref={ref}
      alt=""
      className="h-8 w-8 shrink-0 rounded border border-border object-contain"
      style={{ backgroundColor: "#2a2a31" }}
    />
  );
}
