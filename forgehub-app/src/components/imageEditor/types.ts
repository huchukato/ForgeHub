export type EditorTool =
  | "select"
  | "lasso"
  | "selectbrush"
  | "brush"
  | "pencil"
  | "eraser"
  | "smudge"
  | "fill"
  | "eyedropper"
  | "rect"
  | "ellipse"
  | "line"
  | "text"
  | "crop"
  | "move"
  | "outpaint";

export type BlendMode =
  | "source-over"
  | "multiply"
  | "screen"
  | "overlay"
  | "darken"
  | "lighten"
  | "color-dodge"
  | "color-burn"
  | "hard-light"
  | "soft-light"
  | "difference"
  | "exclusion"
  | "hue"
  | "saturation"
  | "color"
  | "luminosity";

export const BLEND_MODES: Array<{ id: BlendMode; label: string }> = [
  { id: "source-over", label: "Normal" },
  { id: "multiply", label: "Multiply" },
  { id: "screen", label: "Screen" },
  { id: "overlay", label: "Overlay" },
  { id: "darken", label: "Darken" },
  { id: "lighten", label: "Lighten" },
  { id: "color-dodge", label: "Color Dodge" },
  { id: "color-burn", label: "Color Burn" },
  { id: "hard-light", label: "Hard Light" },
  { id: "soft-light", label: "Soft Light" },
  { id: "difference", label: "Difference" },
  { id: "exclusion", label: "Exclusion" },
  { id: "hue", label: "Hue" },
  { id: "saturation", label: "Saturation" },
  { id: "color", label: "Color" },
  { id: "luminosity", label: "Luminosity" },
];

export interface TextInfo {
  value: string;
  x: number;
  y: number;
  size: number;
  font: string;
  color: string;
  style?: string; // css font shorthand prefix, e.g. "bold", "italic", "bold italic"
  align?: "left" | "center" | "right";
}

export interface Layer {
  id: string;
  name: string;
  canvas: HTMLCanvasElement;
  visible: boolean;
  opacity: number; // 0..1
  blend: BlendMode;
  text?: TextInfo; // set when the layer holds editable text
  fx?: Partial<import("./fxEngine").FxAdjust>;
  fxAmt?: number; // 0..1 master amount, default 1
  rev?: number; // bumped on every pixel mutation — invalidates fxCache
  fxSrc?: HTMLCanvasElement;
  fxKey?: string;
  fxCache?: HTMLCanvasElement;
}

export interface BrushSettings {
  size: number; // px
  hardness: number; // 0..1
  opacity: number; // 0..1
  color: string; // hex
  tolerance: number; // fill, 0..255
  strength: number; // smudge, 0..1
  fontFamily: string; // text tool
  textStyle: string; // text tool
  textAlign: "left" | "center" | "right"; // text tool
  sampleSize: number; // eyedropper: 1 | 3 | 5 px
  moveAuto: boolean; // move: hit-test top layer vs active layer
  shapeOutline: boolean; // rect/ellipse: stroke instead of fill
  contiguous: boolean; // fill: flood vs global replace
  cropRatio: number; // crop: 0 = free, else w/h
  selView: "mask" | "ants"; // selection overlay: red alpha mask vs marching-ants outline
}

export const MAX_CANVAS = 4096;

export const FONT_FAMILIES = [
  { id: "system-ui, sans-serif", label: "System" },
  { id: "Arial, sans-serif", label: "Arial" },
  { id: "Georgia, serif", label: "Georgia" },
  { id: "'Courier New', monospace", label: "Courier" },
  { id: "Impact, sans-serif", label: "Impact" },
  { id: "'Comic Sans MS', cursive", label: "Comic" },
];

export const DEFAULT_BRUSH: BrushSettings = {
  size: 24,
  hardness: 0.8,
  opacity: 1,
  color: "#ff3d3d",
  tolerance: 32,
  strength: 0.6,
  fontFamily: "system-ui, sans-serif",
  textStyle: "normal",
  textAlign: "left",
  sampleSize: 1,
  moveAuto: true,
  shapeOutline: false,
  contiguous: true,
  cropRatio: 0,
  selView: "mask",
};

export function makeLayerCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

export function canvasThumb(canvas: HTMLCanvasElement, target = 320): string {
  const scale = Math.min(1, target / Math.max(canvas.width, canvas.height));
  const t = document.createElement("canvas");
  t.width = Math.max(1, Math.round(canvas.width * scale));
  t.height = Math.max(1, Math.round(canvas.height * scale));
  t.getContext("2d")?.drawImage(canvas, 0, 0, t.width, t.height);
  return t.toDataURL("image/png");
}
