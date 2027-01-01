import { ChevronRight, Film, History, ImagePlus, Music, Smartphone, Sparkles, Tv, X } from "lucide-react";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import type { ForgeHubClient, OutputMetaEntry, WorkflowParam } from "../api";
import LoraPanel, { type LoraPick } from "./LoraPanel";
import CheckpointPanel from "./CheckpointPanel";
import { Card, Label, Select, TextArea, TextInput, Toggle } from "./ui";
import WildcardTextArea from "./WildcardTextArea";
import ShotsTimeline from "./ShotsTimeline";
import { Translations, useT } from "../i18n";

const SEC_TITLES: Record<string, keyof Translations> = {
  "Prompt": "secPrompt",
  "Enhancer (Qwen Forge)": "secEnhancer",
  "Generation": "secGeneration",
  "Post-processing": "secPost",
  "Parameters": "secParameters",
};

// Aspect-ratio → size presets for the `image_size` param (Pixaroma-style picker).
const SIZE_PRESETS: Record<string, string[]> = {
  "16:9": ["1344x768", "1536x864", "1920x1088", "2048x1152"],
  "4:3": ["1152x864", "1440x1088", "2048x1536"],
  "1:1": ["1024x1024", "1152x1152", "1344x1344", "2048x2048"],
  "3:4": ["864x1152", "1088x1440", "1536x2048"],
  "9:16": ["768x1344", "864x1536", "1088x1920", "1152x2048"],
  "2:3": ["768x1152", "832x1248", "1344x2016"],
  "3:2": ["1152x768", "1248x832", "2016x1344"],
  "21:9": ["1536x640", "2016x864", "2528x1088"],
};

// MiniMax resolution node: [w, h, tier] per aspect ratio (ComfyUI-PerfectVideoResolution).
// Tiers above Native are upscaler territory — H3's trained envelope ends at the
// Native budget, so the picker offers only what the model renders well directly.
const VIDEO_PRESETS: Record<string, [number, number, string][]> = {
  "1:1": [[512,512,"Fast Draft"],[640,640,"Preview"],[768,768,"High Detail"],[1024,1024,"Native"]],
  "3:4": [[448,576,"Fast Draft"],[576,736,"Preview"],[672,896,"High Detail"],[864,1184,"Native"]],
  "4:3": [[576,448,"Fast Draft"],[736,576,"Preview"],[896,672,"High Detail"],[1184,864,"Native"]],
  "9:16": [[384,672,"Fast Draft"],[480,864,"Preview"],[576,1024,"High Detail"],[768,1344,"Native"]],
  "16:9": [[672,384,"Fast Draft"],[864,480,"Preview"],[1024,576,"High Detail"],[1344,768,"Native"]],
  "21:9": [[768,320,"Fast Draft"],[992,416,"Preview"],[1184,512,"High Detail"],[1536,672,"Native"]],
};

const videoLabel = (row: [number, number, string]) => `${row[2]} — ${row[0]}×${row[1]}`;
const videoTier = (v: string) =>
  (VIDEO_PRESETS["1:1"].map((r) => r[2]).find((t) => v.includes(t)) || "Native");

function ratioOf(size: string): string | null {
  for (const [ratio, sizes] of Object.entries(SIZE_PRESETS)) {
    if (sizes.includes(size)) return ratio;
  }
  return null;
}

// Orientation filters: narrow the tile grid to portrait or landscape ratios.
const ORIENT_PRESETS: { label: keyof Translations; icon: React.ReactNode; match: (w: number, h: number) => boolean }[] = [
  { label: "sizePortrait", icon: <Smartphone size={11} />, match: (w, h) => h > w },
  { label: "sizeLandscape", icon: <Tv size={11} />, match: (w, h) => w > h },
];

function SizePicker({ value, onChange, options, maxPixels }: { value: string; onChange: (v: string) => void; options?: string[]; maxPixels?: number }) {
  const t = useT();
  // Meta-driven when the options carry "WxH (ratio)" tags: the grid tiles and the
  // size chips come from the meta, and an "auto…" option renders as the first tile
  // (the model derives the canvas — no size chips for it). Untagged option lists
  // fall back to the built-in SIZE_PRESETS (the qwen21 image sizes).
  const autoOpt = (options ?? []).find((o) => /^auto/i.test(o.trim()));
  const tagged = (options ?? []).filter((o) => /^\d+x\d+\s*\(/.test(o));
  const useMeta = tagged.length > 0;
  const groups: Record<string, string[]> = {};
  if (useMeta) {
    for (const o of tagged) {
      const m = o.match(/^(\d+)x(\d+)\s*\((.+)\)\s*$/);
      if (m) (groups[m[3]] ??= []).push(o);
    }
  }
  const presets: Record<string, string[]> = {};
  for (const [r, sizes] of Object.entries(useMeta ? groups : SIZE_PRESETS)) {
    const filtered = maxPixels
      ? sizes.filter((s) => {
          const m = /^(\d+)x(\d+)/.exec(s);
          return !m || +m[1] * +m[2] <= maxPixels;
        })
      : sizes;
    if (filtered.length) presets[r] = filtered;
  }
  const isAuto = !!autoOpt && value.trim().toLowerCase().startsWith("auto");
  const active = isAuto ? "__auto__" : (useMeta
    ? (tagged.find((o) => o === value)?.match(/\((.+)\)/)?.[1] ?? Object.keys(groups)[0])
    : (ratioOf(value) ?? "1:1"));
  const [orient, setOrient] = useState<number | null>(null);
  const orientMatch = orient !== null ? ORIENT_PRESETS[orient].match : null;
  const ratioFits = (r: string) => {
    const [w, h] = r.split(":").map(Number);
    return !orientMatch || orientMatch(w, h);
  };
  const visibleRatios = Object.keys(presets).filter(ratioFits);
  useEffect(() => {
    if (!maxPixels) return;
    const allowed = Object.values(presets).flat();
    if (allowed.length && !allowed.includes(value)) onChange(allowed[0]);
  }); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div>
      <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
        {ORIENT_PRESETS.map((s, i) => {
          const allowed = Object.keys(presets).filter((r) => {
            const [w, h] = r.split(":").map(Number);
            return s.match(w, h);
          });
          const on = orient === i;
          return (
            <button
              key={s.label}
              type="button"
              disabled={!allowed.length}
              onClick={() => {
                setOrient(on ? null : i);
                if (!on && !isAuto && !allowed.includes(active)) onChange(presets[allowed[0]][0]);
              }}
              className={`flex items-center gap-1 rounded-md border px-2 py-0.5 text-[9px] font-semibold transition-colors disabled:opacity-40 ${
                on
                  ? "border-accent/60 bg-accent/10 text-accent"
                  : "border-border bg-bg-elev text-muted hover:border-accent/50 hover:text-accent"
              }`}
            >
              {s.icon}
              {t[s.label] as string}
            </button>
          );
        })}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {autoOpt && (
          <button
            type="button"
            onClick={() => onChange(autoOpt)}
            className={`flex w-16 flex-col items-center gap-1 rounded-lg border px-1 py-2 transition-all duration-150 ${
              isAuto
                ? "border-accent/60 bg-accent/10 text-accent shadow-[0_0_12px_rgb(124_92_255/0.15)]"
                : "border-border bg-bg-elev text-muted hover:border-border-strong hover:bg-panel-hover hover:text-text"
            }`}
          >
            <Sparkles size={14} className="text-current" />
            <span className="text-[10px] font-semibold">Auto</span>
          </button>
        )}
        {visibleRatios.map((ratio) => {
          const [rw, rh] = ratio.split(":").map(Number);
          const sel = ratio === active;
          return (
            <button
              key={ratio}
              type="button"
              onClick={() => onChange(useMeta ? presets[ratio][0] : SIZE_PRESETS[ratio][0])}
              className={`flex w-16 flex-col items-center gap-1 rounded-lg border px-1 py-2 transition-all duration-150 ${
                sel
                  ? "border-accent/60 bg-accent/10 text-accent shadow-[0_0_12px_rgb(124_92_255/0.15)]"
                  : "border-border bg-bg-elev text-muted hover:border-border-strong hover:bg-panel-hover hover:text-text"
              }`}
            >
              <span
                className="rounded-sm border border-current"
                style={{ width: Math.min(22, 10 + (rw / rh) * 10), height: Math.min(22, 10 + (rh / rw) * 10) }}
              />
              <span className="text-[10px] font-semibold">{ratio}</span>
            </button>
          );
        })}
      </div>
      {!isAuto && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {presets[active].map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => onChange(s)}
              className={`rounded-md border px-2 py-1 font-mono text-[11px] transition-all duration-150 ${
                s === value
                  ? "border-accent/60 bg-accent/10 text-accent"
                  : "border-border bg-bg-elev text-muted hover:border-border-strong hover:bg-panel-hover hover:text-text"
              }`}
            >
              {s.replace("x", "×")}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// Param keys grouped into sections — everything else falls to "Parameters".
const SECTIONS: Array<{ title: string; keys: string[] }> = [
  { title: "Prompt", keys: ["prompt", "style", "camera_tag", "images", "video", "global_prompt", "subject_description", "82:base_model", "7:description", "9:idea", "9:shots"] },
  { title: "Enhancer (Qwen Forge)", keys: ["enhance", "vl_preset"] },
  { title: "Generation", keys: ["seconds", "config", "seed", "9:project_seconds", "steps", "sampler_name", "scheduler", "live_preview"] },
  { title: "Post-processing", keys: ["post_processing", "upscale", "upscale_model", "upscale_target", "rife"] },
];

// A select whose only options are on/off is really a boolean toggle.
const isOnOffSelect = (p: WorkflowParam) =>
  p.type === "select" &&
  (p.options ?? []).length === 2 &&
  new Set(p.options).size === 2 &&
  (p.options ?? []).every((o) => o === "on" || o === "off");

// Anything rendered as a switch — on/off selects and bools — pairs two per row.
const isToggle = (p: WorkflowParam) => isOnOffSelect(p) || p.type === "bool";

// Numeric and plain-select params pack two per row; everything else gets a full row.
const isCompact = (p: WorkflowParam) => p.type === "int" || p.type === "float" || p.type === "select";

interface Props {
  client: ForgeHubClient;
  parameters: WorkflowParam[];
  values: Record<string, unknown>;
  setValue: (key: string, value: unknown) => void;
  imageSlots: Record<string, string[]>;
  setImageSlots: React.Dispatch<React.SetStateAction<Record<string, string[]>>>;
  onError: (msg: string) => void;
  // ShowText trace of the last finished job ("Wildcards expanded", "Final prompt").
  jobTexts?: Record<string, string>;
  pins: Record<string, string[]>;
  onPinChange: (key: string, pinned: string[]) => void;
  onOpenPromptAssist?: () => void;
  workflowId?: string;
  lorasEnabled?: boolean;
  ckptEnabled?: boolean;
  dmEnabled?: boolean;
  onDirectorJob?: (id: string, active: boolean) => void;
  lastSeed?: number | null;
}

export default function RecipeForm({ client, parameters: rawParams, values, setValue, imageSlots, setImageSlots, onError, jobTexts = {}, pins, onPinChange, onOpenPromptAssist, workflowId, lorasEnabled, ckptEnabled, dmEnabled, onDirectorJob, lastSeed = null }: Props) {
  const parameters = useMemo(() => rawParams.filter((p) => p && typeof p.key === "string"), [rawParams]);
  const t = useT();
  const fileRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const [historyOpen, setHistoryOpen] = useState(false);
  const [history, setHistory] = useState<OutputMetaEntry[] | null>(null);
  const [dragKey, setDragKey] = useState<string | null>(null);

  const toggleHistory = async () => {
    setHistoryOpen((o) => !o);
    if (history === null) {
      try {
        setHistory(await client.listOutputMeta(20));
      } catch {
        setHistory([]);
      }
    }
  };

  // Video resolution fields ("*:aspect_ratio" + "*:resolution") stay in sync:
  // changing the ratio rewrites the label with the same tier at the new size.
  const aspectKey = parameters.find((p) => p.key.endsWith(":aspect_ratio"))?.key;
  const resKey = parameters.find((p) => p.key.endsWith(":resolution"))?.key;
  const aspect = aspectKey ? String(values[aspectKey] ?? "") : "";
  const resRows = aspectKey && resKey ? VIDEO_PRESETS[aspect] : undefined;

  useEffect(() => {
    if (!resRows || !resKey) return;
    const label = videoLabel(resRows.find((r) => r[2] === videoTier(String(values[resKey] ?? ""))) ?? resRows[3]);
    if (values[resKey] !== label) setValue(resKey, label);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aspect]);

  // Generic filtered_by: the named param's value ("WxH" dims or "NMP" tier)
  // sets a pixel budget; options reading as "NMP" above it are hidden.
  const filteredOptions = (p: WorkflowParam): string[] => {
    const opts = p.options || [];
    if (!p.filtered_by) return opts;
    const src = String(values[p.filtered_by] ?? "");
    const d = /(\d+)\s*x\s*(\d+)/.exec(src);
    const m = /([\d.]+)\s*MP/i.exec(src);
    const maxPx = d ? +d[1] * +d[2] * 1.3 : m ? parseFloat(m[1]) * 1.3e6 : null;
    if (maxPx === null) return opts;
    const kept = opts.filter((o) => {
      const om = /([\d.]+)\s*MP/i.exec(o);
      return !om || parseFloat(om[1]) * 1e6 <= maxPx;
    });
    return kept.length ? kept : opts;
  };

  useEffect(() => {
    for (const p of parameters) {
      if (p.type !== "select" || !p.filtered_by) continue;
      const opts = filteredOptions(p);
      const cur = String(values[p.key] ?? "");
      if (cur && !opts.includes(cur)) setValue(p.key, opts[opts.length - 1]);
    }
  }); // eslint-disable-line react-hooks/exhaustive-deps

  const upload = async (param: WorkflowParam, file: File) => {
    try {
      const res = await client.uploadImage(file);
      const max = param.max ?? 1;
      setImageSlots((prev) => ({
        ...prev,
        [param.key]: [...(prev[param.key] ?? []), res.filename].slice(-max),
      }));
    } catch (e) {
      onError(String(e));
    }
  };

  const uploadMedia = async (param: WorkflowParam, file: File) => {
    try {
      const res = await client.uploadImage(file);
      setValue(param.key, res.filename);
    } catch (e) {
      onError(String(e));
    }
  };

  const dropProps = (key: string, accept: (f: File) => boolean, onFiles: (files: File[]) => void) => ({
    onDragOver: (e: React.DragEvent) => {
      if (e.dataTransfer.types.includes("Files")) {
        e.preventDefault();
        setDragKey(key);
      }
    },
    onDragLeave: () => setDragKey((k) => (k === key ? null : k)),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      setDragKey(null);
      const files = [...e.dataTransfer.files].filter(accept);
      if (files.length) onFiles(files);
    },
  });
  const dropActive = (key: string) => dragKey === key;
  const dropRing = (key: string) =>
    dropActive(key) ? "ring-2 ring-accent/60 bg-accent/5" : "";

  const renderField = (p: WorkflowParam) => {
    const v = values[p.key];
    if (p.type === "images") {
      const files = imageSlots[p.key] ?? [];
      const max = p.max ?? 1;
      const contextParams = parameters.filter((q) => q.key === "context_names" || q.key === "context_descriptions");
      return (
        <>
        <div className="flex flex-col gap-2">
        <div
          className={`flex flex-wrap gap-2 rounded-lg p-1 transition-all duration-150 ${dropRing(p.key)}`}
          {...dropProps(p.key, (f) => f.type.startsWith("image/"), (dropped) => {
            for (const f of dropped) upload(p, f);
          })}
        >
          {files.map((f, i) => (
            <div key={i} className="group relative">
              <img
                src={f.startsWith("http") ? f : client.abs(`/outputs/${f}?type=input`)}
                alt={f}
                title={f}
                className="h-36 w-auto max-w-60 rounded-lg border border-border object-cover shadow-[var(--shadow-panel)]"
              />
              <button
                onClick={() => setImageSlots((prev) => ({ ...prev, [p.key]: files.filter((_, j) => j !== i) }))}
                className="absolute -right-1.5 -top-1.5 rounded-full bg-danger p-0.5 text-white opacity-0 shadow-md transition-opacity group-hover:opacity-100"
              >
                <X size={10} />
              </button>
            </div>
          ))}
          {files.length < max && (
            <>
              <input
                ref={(el) => { fileRefs.current[p.key] = el; }}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) upload(p, f);
                  e.target.value = "";
                }}
              />
              <button
                onClick={() => fileRefs.current[p.key]?.click()}
                className="flex h-36 w-36 items-center justify-center rounded-lg border border-dashed border-border-strong bg-bg-elev/50 text-muted transition-all duration-150 hover:border-accent/60 hover:bg-accent/5 hover:text-accent hover:shadow-[0_0_12px_rgb(124_92_255/0.12)]"
              >
                <ImagePlus size={24} />
              </button>
            </>
          )}
        </div>
        {contextParams.map((q) => (
          <div key={q.key}>
            <Label>{q.label || q.key}</Label>
            {renderField(q)}
          </div>
        ))}
        </div>
        </>
      );
    }
    if (p.type === "bool") {
      return <Toggle checked={v !== false} onChange={(nv) => setValue(p.key, nv)} />;
    }
    if (p.key === "image_size") {
      const mp = (() => {
        const fb = p.filtered_by ? String(values[p.filtered_by] ?? "") : "";
        const m = /([\d.]+)\s*MP/i.exec(fb);
        return m ? parseFloat(m[1]) * 1.3e6 : undefined;
      })();
      return <SizePicker value={String(v ?? "1024x1024")} options={p.options} maxPixels={mp} onChange={(nv) => setValue(p.key, nv)} />;
    }
    if (p.key.endsWith(":resolution") && resRows) {
      const opts = resRows.map(videoLabel);
      const current = opts.find((o) => o.startsWith(videoTier(String(v ?? ""))));
      return (
        <Select value={current ?? String(v ?? "")} onChange={(e) => setValue(p.key, e.target.value)}>
          {opts.map((o) => <option key={o} value={o}>{o}</option>)}
        </Select>
      );
    }
    if (isOnOffSelect(p)) {
      return <Toggle checked={v === "on"} onChange={(nv) => setValue(p.key, nv ? "on" : "off")} />;
    }
    if (p.type === "select" && p.segmented) {
      const many = (p.options || []).length > 3;
      return (
        <div className="flex overflow-hidden rounded-full border border-border">
          {(p.options || []).map((o, i) => {
            const sel = String(v ?? "") === o;
            return (
              <button
                key={o}
                type="button"
                onClick={() => setValue(p.key, o)}
                className={`min-w-0 flex-1 ${many ? "px-1.5 py-1.5 text-[11px] leading-tight" : "px-3 py-2 text-[12px]"} font-semibold uppercase tracking-wide transition-colors ${
                  sel ? "bg-accent text-white" : "bg-bg-elev text-muted hover:text-text"
                } ${i > 0 ? "border-l border-border" : ""}`}
              >
                {o.replace(/\s+-\s+.*$/, "")}
              </button>
            );
          })}
        </div>
      );
    }
    if (p.type === "select") {
      const scaleHint = (() => {
        if (!p.key.endsWith(":scale_by")) return null;
        const s = parseFloat(String(v ?? ""));
        const m = /^(\d+)x(\d+)/.exec(String(values["image_size"] ?? ""));
        return Number.isFinite(s) && m ? `→ ${Math.round(+m[1] * s)}×${Math.round(+m[2] * s)} final` : null;
      })();
      return (
        <>
        <Select value={String(v ?? "")} onChange={(e) => setValue(p.key, e.target.value)}>
          {filteredOptions(p).map((o) => {
            const tag = /^\[[^\]]*\]\s*-\s*/.test(o) ? o.replace(/\s-\s.*$/, "") : o;
            return <option key={o} value={o} title={o}>{tag}</option>;
          })}
        </Select>
        {scaleHint && <div className="mt-1 text-[11px] text-muted">{scaleHint}</div>}
        </>
      );
    }
    if (p.type === "int" || p.type === "float") {
      if (p.key === "seed") {
        const fixed = typeof v === "number" && v >= 0;
        return (
          <div className="flex items-center gap-2">
            <div className="flex shrink-0 gap-1">
              {(["random", "fixed"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setValue(p.key, mode === "fixed" ? (fixed ? v : (lastSeed ?? 0)) : -1)}
                  className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-all duration-150 ${
                    fixed === (mode === "fixed")
                      ? "border-accent/60 bg-accent/10 text-accent"
                      : "border-border bg-bg-elev text-muted hover:border-border-strong hover:text-text"
                  }`}
                >
                  {mode === "random" ? "Random" : "Fixed"}
                </button>
              ))}
            </div>
            {fixed && (
              <TextInput
                type="number"
                value={String(v)}
                onChange={(e) => setValue(p.key, Math.max(0, parseInt(e.target.value || "0", 10)))}
              />
            )}
          </div>
        );
      }
      const num = (
        <TextInput
          type="number"
          value={v === undefined || v === null ? "" : String(v)}
          onChange={(e) => setValue(p.key, p.type === "int" ? parseInt(e.target.value || "0", 10) : parseFloat(e.target.value || "0"))}
          className="[-moz-appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
        />
      );
      if (p.type === "float" && p.min !== undefined && p.max !== undefined) {
        return (
          <div className="flex items-center gap-2">
            <input
              type="range"
              min={p.min}
              max={p.max}
              step={p.step ?? 0.05}
              value={Number(v ?? p.min)}
              onChange={(e) => setValue(p.key, parseFloat(e.target.value))}
              className="w-full accent-accent"
            />
            <div className="w-16 shrink-0">{num}</div>
          </div>
        );
      }
      return num;
    }
    if (p.type === "video") {
      const fname = String(v ?? "");
      const videoSrc = fname
        ? (fname.startsWith("http") ? fname : client.abs(`/outputs/${fname}?type=input`))
        : "";
      return (
        <div
          className={`flex items-center gap-2 rounded-lg p-1 transition-all duration-150 ${dropRing(p.key)}`}
          {...dropProps(p.key, (f) => f.type.startsWith("video/"), (dropped) => {
            if (dropped[0]) uploadMedia(p, dropped[0]);
          })}
        >
          {videoSrc && (
            <video
              src={videoSrc}
              muted
              playsInline
              preload="metadata"
              className="h-36 w-auto max-w-60 rounded-lg border border-border object-cover shadow-[var(--shadow-panel)]"
            />
          )}
          <TextInput
            value={fname}
            onChange={(e) => setValue(p.key, e.target.value)}
            placeholder="https://… (o carica un file)"
          />
          <input
            ref={(el) => { fileRefs.current[p.key] = el; }}
            type="file"
            accept="video/*"
            className="hidden"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) uploadMedia(p, f);
            }}
          />
          <button
            onClick={() => fileRefs.current[p.key]?.click()}
            className="flex shrink-0 items-center gap-1.5 rounded-lg border border-dashed border-border-strong bg-bg-elev/50 px-3 py-1.5 text-xs text-muted transition-all duration-150 hover:border-accent/60 hover:text-accent"
          >
            <Film size={14} /> {fname ? t.changeVideo : t.uploadVideo}
          </button>
        </div>
      );
    }
    if (p.type === "audio") {
      const fname = String(v ?? "");
      return (
        <div
          className={`flex items-center gap-2 rounded-lg p-1 transition-all duration-150 ${dropRing(p.key)}`}
          {...dropProps(p.key, (f) => f.type.startsWith("audio/"), (dropped) => {
            if (dropped[0]) uploadMedia(p, dropped[0]);
          })}
        >
          <TextInput
            value={fname}
            onChange={(e) => setValue(p.key, e.target.value)}
            placeholder="https://… (o carica un file)"
          />
          <input
            ref={(el) => { fileRefs.current[p.key] = el; }}
            type="file"
            accept="audio/*"
            className="hidden"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) uploadMedia(p, f);
            }}
          />
          <button
            onClick={() => fileRefs.current[p.key]?.click()}
            className="flex shrink-0 items-center gap-1.5 rounded-lg border border-dashed border-border-strong bg-bg-elev/50 px-3 py-1.5 text-xs text-muted transition-all duration-150 hover:border-accent/60 hover:text-accent"
          >
            <Music size={14} /> {fname ? t.changeAudio : t.uploadAudio}
          </button>
        </div>
      );
    }
    if (p.type === "timeline") {
      return (
        <ShotsTimeline
          client={client}
          workflowId={workflowId}
          value={String(v ?? "")}
          onChange={(nv) => setValue(p.key, nv)}
          values={values}
          setValue={setValue}
          imageFiles={imageSlots["images"] ?? []}
          onError={onError}
          onDirectorJob={onDirectorJob}
        />
      );
    }
    // text — fields opting into wildcards get the autocomplete textarea
    if (p.key === "prompt" || p.wildcard_prefix) {
      return <WildcardTextArea client={client} value={String(v ?? "")} presetPrefix={p.wildcard_prefix} onChange={(nv) => setValue(p.key, nv)} pins={pins} onPinChange={onPinChange} />;
    }
    return p.type === "textarea" || p.key === "text" || String(v ?? "").length > 60 ? (
      <TextArea value={String(v ?? "")} onChange={(e) => setValue(p.key, e.target.value)} />
    ) : (
      <TextInput value={String(v ?? "")} onChange={(e) => setValue(p.key, e.target.value)} />
    );
  };

  const sections = SECTIONS.map((s) => ({
    ...s,
    params: parameters.filter((p) =>
      s.keys.includes(p.key) ||
      (s.title === "Prompt" && p.key.endsWith(":mode")) ||
      (s.title === "Enhancer (Qwen Forge)" && p.key.endsWith(":style_tag")) ||
      (s.title === "Generation" && [":steps", ":sampler_name", ":scheduler", ":cfg", "cfg", ":denoise"].some((w) => p.key.endsWith(w))))
      .sort((a, b) => Number(a.key === "live_preview") - Number(b.key === "live_preview")),
  })).filter((s) => s.params.length > 0);
  const sectioned = new Set(sections.flatMap((s) => s.params.map((p) => p.key)));
  const rest = parameters.filter((p) => !sectioned.has(p.key));
  const hasGeneration = sections.some((s) => s.title === "Generation");

  // Model pickers sit right after Generation — the base model is chosen
  // before tweaking parameters, not at the bottom of the form.
  const modelPanels = workflowId ? (
    <>
      {ckptEnabled && (
        <Card>
          <div className="mb-3 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">
            <span className="h-3 w-[3px] rounded-full bg-gradient-to-b from-accent to-magenta" />
            Checkpoint
          </div>
          <CheckpointPanel
            client={client}
            workflowId={workflowId}
            value={(values.checkpoint as string) ?? ""}
            onChange={(v) => setValue("checkpoint", v)}
            onError={onError}
          />
        </Card>
      )}
      {dmEnabled && (
        <Card>
          <div className="mb-3 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">
            <span className="h-3 w-[3px] rounded-full bg-gradient-to-b from-accent to-magenta" />
            Diffusion model
          </div>
          <CheckpointPanel
            client={client}
            workflowId={workflowId}
            value={(values.diffusion_model as string) ?? ""}
            onChange={(v) => setValue("diffusion_model", v)}
            onError={onError}
            title="Diffusion model"
            opPrefix="dm"
            listKey="diffusion_models"
            emptyLabel="No diffusion models on the volume yet — add one below."
          />
        </Card>
      )}
      {lorasEnabled && (
        <Card>
          <div className="mb-3 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">
            <span className="h-3 w-[3px] rounded-full bg-gradient-to-b from-accent to-magenta" />
            LoRA
          </div>
          <LoraPanel
            client={client}
            workflowId={workflowId}
            value={(values.loras as LoraPick[]) ?? []}
            onChange={(v) => setValue("loras", v)}
            onError={onError}
          />
        </Card>
      )}
    </>
  ) : null;

  // Tuning params declared with "parent": "<key>" appear only while the parent
  // has an active value ("on"/true for toggles, anything but ""/"off"/"none"
  // for selects), in a compact two-column panel under the parent row.
  const childPanel = (parentKey: string) => {
    const kids = parameters.filter((p) => p.parent === parentKey);
    const pv = values[parentKey];
    const active = pv === true || (typeof pv === "string" && pv !== "" && pv !== "off" && pv !== "none");
    if (!kids.length || !active) return null;
    return (
      <div className="grid grid-cols-2 gap-3 rounded-lg border border-border/60 bg-bg-elev/30 p-3">
        {kids.map((k) => (
          <div key={k.key} className={isCompact(k) ? "" : "col-span-2"}>
            <Label>{k.label || k.key}</Label>
            {renderField(k)}
          </div>
        ))}
      </div>
    );
  };

  const renderRows = (params: WorkflowParam[]) => {
    const hasKids = (q: WorkflowParam) => parameters.some((k) => k.parent === q.key);
    const hasImages = parameters.some((q) => q.type === "images");
    const rows: React.ReactNode[] = [];
    for (let i = 0; i < params.length; i++) {
      const p = params[i];
      if (p.parent) continue; // shown inside its parent's childPanel
      if (hasImages && (p.key === "context_names" || p.key === "context_descriptions")) continue; // rendered under the image slots
      if (isToggle(p)) {
        const toggles = [p];
        if (!hasKids(p)) {
          while (i + 1 < params.length && isToggle(params[i + 1]) && !hasKids(params[i + 1]) && toggles.length < 2) {
            toggles.push(params[++i]);
          }
        }
        rows.push(
          <div key={p.key} className={`grid gap-3 ${toggles.length > 1 ? "grid-cols-2" : ""}`}>
            {toggles.map((t) => (
              <div key={t.key} className="flex items-center justify-between gap-3 rounded-lg border border-border bg-bg-elev/40 px-3 py-2.5">
                <span className="text-[12px] text-muted leading-tight">{t.label || t.key}</span>
                {renderField(t)}
              </div>
            ))}
          </div>,
        );
        for (const t of toggles) {
          const panel = childPanel(t.key);
          if (panel) rows.push(panel);
        }
        continue;
      }
      if (isCompact(p)) {
        const group = [p];
        while (i + 1 < params.length && !params[i + 1].parent && !isToggle(params[i + 1]) && isCompact(params[i + 1]) && group.length < 2) {
          group.push(params[++i]);
        }
        rows.push(
          <div key={p.key} className={`grid gap-3 ${group.length > 1 ? "grid-cols-2" : ""}`}>
            {group.map((g) => (
              <div key={g.key}>
                <Label>{g.label || g.key}</Label>
                {renderField(g)}
              </div>
            ))}
          </div>,
        );
        for (const g of group) {
          const panel = childPanel(g.key);
          if (panel) rows.push(panel);
        }
        continue;
      }
      rows.push(
        <div key={p.key}>
          <Label>{p.label || p.key}</Label>
          {renderField(p)}
        </div>,
      );
      {
        const panel = childPanel(p.key);
        if (panel) rows.push(panel);
      }
    }
    return rows;
  };

  return (
    <div className="space-y-4">
      {sections.map((s) => (
        <Fragment key={s.title}>
        <Card>
          <div className="mb-3 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">
            <span className="h-3 w-[3px] rounded-full bg-gradient-to-b from-accent to-magenta" />
            {SEC_TITLES[s.title] ? String(t[SEC_TITLES[s.title]]) : s.title}
            {s.title.startsWith("Enhancer") && values.enhance !== false && (
              <span className="rounded-md border border-accent/40 bg-accent/15 px-2 py-0.5 text-[9px] normal-case tracking-normal text-accent-hover">
                {t.enhancerBadge}
              </span>
            )}
            {s.title === "Prompt" && (
              <span className="relative ml-auto flex items-center gap-1.5">
                {onOpenPromptAssist && parameters.some((p) => p.key === "prompt") && (
                  <button
                    type="button"
                    onClick={onOpenPromptAssist}
                    title={t.promptAssist}
                    className="flex items-center gap-1 rounded-md border border-accent/40 bg-accent/10 px-2 py-1 text-[10px] font-medium normal-case tracking-normal text-accent transition-colors hover:bg-accent/20"
                  >
                    <Sparkles size={11} />
                    {t.promptAssistBtn}
                  </button>
                )}
                <button
                  onClick={toggleHistory}
                  title={t.promptTrace}
                  className={`flex items-center gap-1 rounded-md border px-2 py-1 text-[10px] font-medium normal-case tracking-normal transition-colors ${
                    historyOpen
                      ? "border-accent/60 bg-accent/15 text-accent"
                      : "border-border text-muted hover:border-border-strong hover:text-text"
                  }`}
                >
                  <History size={11} />
                  {t.history}
                </button>
                {historyOpen && (
                  <>
                    <button className="fixed inset-0 z-20 cursor-default" onClick={() => setHistoryOpen(false)} />
                    <div className="absolute right-0 top-full z-30 mt-1.5 max-h-80 w-96 overflow-y-auto rounded-xl border border-border bg-panel p-1.5 shadow-[var(--shadow-panel)]">
                      {history === null ? (
                        <div className="px-3 py-4 text-center text-[11px] text-muted">{t.historyLoading}</div>
                      ) : history.length === 0 ? (
                        <div className="px-3 py-4 text-center text-[11px] text-muted">{t.historyEmpty}</div>
                      ) : (
                        history.map((e, i) => (
                          <button
                            key={`${e.subfolder}/${e.filename}-${i}`}
                            onClick={() => { setValue("prompt", e.prompt); setHistoryOpen(false); }}
                            title={e.prompt || e.filename}
                            className="block w-full rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-panel-hover"
                          >
                            <div className="line-clamp-2 text-[11px] leading-snug text-text">{e.prompt_expanded || e.prompt || t.noPrompt}</div>
                            {e.prompt_expanded && e.prompt_expanded !== e.prompt && (
                              <div className="mt-0.5 line-clamp-1 text-[10px] leading-snug text-faint">{e.prompt}</div>
                            )}
                            <div className="mt-1 flex items-center gap-2 text-[9px] text-faint">
                              <span className="truncate">{e.workflow}</span>
                              <span className="ml-auto shrink-0 truncate">{e.filename}</span>
                            </div>
                          </button>
                        ))
                      )}
                    </div>
                  </>
                )}
              </span>
            )}
          </div>
          <div className="space-y-3">{renderRows(s.params)}</div>
          {s.title.startsWith("Enhancer") && (workflowId === "qwen21-edit" || workflowId === "qwen21-turbo") && (
            <p className="mt-2 text-[10px] leading-relaxed text-faint">{t.enhancerHint}</p>
          )}
          {s.title === "Prompt" && (
            <div className="mt-3 space-y-2 border-t border-border/60 pt-3">
              {Object.keys(jobTexts).length === 0 ? (
                <details className="group rounded-lg border border-border/60 bg-bg-elev/40">
                  <summary className="flex cursor-pointer select-none items-center gap-2 px-3 py-2 text-[12px] font-medium text-faint transition-colors hover:text-muted">
                    <ChevronRight size={12} className="transition-transform group-open:rotate-90" />
                    {t.promptTrace}
                    <span className="ml-auto text-[9px] uppercase tracking-wide">{t.traceFills}</span>
                  </summary>
                  <div className="border-t border-border/60 px-3 py-2 text-[11px] italic text-faint">
                    {t.traceBody}
                  </div>
                </details>
              ) : (
                Object.entries(jobTexts).map(([label, text]) => (
                  <details key={label} className="group rounded-lg border border-border bg-bg-elev transition-colors open:border-border-strong">
                    <summary className="flex cursor-pointer select-none items-center gap-2 px-3 py-2 text-[12px] font-medium text-muted transition-colors hover:text-text">
                      <ChevronRight size={12} className="transition-transform group-open:rotate-90" />
                      {label}
                    </summary>
                    <pre className="max-h-48 overflow-y-auto whitespace-pre-wrap break-words border-t border-border px-3 py-2 font-mono text-[11px] leading-relaxed text-text/80">
                      {text}
                    </pre>
                  </details>
                ))
              )}
            </div>
          )}
        </Card>
        {s.title === "Generation" && modelPanels}
        </Fragment>
      ))}
      {rest.length > 0 && (
        <Card>
          <div className="mb-3 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">
            <span className="h-3 w-[3px] rounded-full bg-gradient-to-b from-accent to-magenta" />
            {t.secParameters}
          </div>
          <div className="space-y-3">{renderRows(rest)}</div>
        </Card>
      )}
      {!hasGeneration && modelPanels}
      {parameters.length === 0 && (
        <div className="rounded-xl border border-dashed border-border p-8 text-center text-[12px] text-muted">
          {t.noParams}
        </div>
      )}
    </div>
  );
}
