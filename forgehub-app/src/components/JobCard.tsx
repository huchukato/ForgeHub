import { Loader2 } from "lucide-react";

// ComfyUI node class → human stage label for live progress.
const STAGE_LABELS: Record<string, string> = {
  SamplerCustomAdvanced: "sampling",
  KSampler: "sampling",
  KSamplerSelect: "sampling",
  LTXVLatentUpsampler: "latent upscale",
  MiniMaxH3LatentUpscaleWithModel: "latent upscale",
  LatentUpscaleModelLoader: "latent upscale",
  UpscalerTensorrt: "upscale",
  ImageUpscaleWithModel: "upscale",
  AutoRifeTensorrt: "interpolation",
  RIFE_VFI: "interpolation",
  VAEDecode: "decode",
  VAEDecodeTiled: "decode",
  LTXVAudioVAEDecode: "audio decode",
  VAEEncode: "encode",
  LTXVPreprocess: "preprocess",
  QwenVL_Unified: "enhance",
  CLIPTextEncode: "encode prompt",
  UNETLoader: "load model",
  CheckpointLoaderSimple: "load model",
  VAELoader: "load model",
  CLIPLoader: "load model",
  VHS_VideoCombine: "encode video",
  CreateVideo: "encode video",
  PixaromaSaveVideo: "encode video",
  SaveImage: "save",
};

export const stageLabel = (cls?: string) => (cls ? STAGE_LABELS[cls] ?? cls : "running");

export interface JobProgress {
  pct: number;
  stage?: string;
}

interface Props {
  remoteState: string;
  elapsedS: number;
  progress?: JobProgress | null;
}

export default function JobCard({ remoteState, elapsedS, progress }: Props) {
  const inProgress = remoteState === "IN_PROGRESS";
  const pct = inProgress && progress ? Math.min(100, progress.pct) : null;
  return (
    <div className="rounded-xl border border-border bg-panel p-4">
      <div className="flex items-center gap-2 text-[13px] font-medium">
        <Loader2 size={14} className="animate-spin text-accent" />
        {inProgress ? `Generating — ${elapsedS}s` : `Queued / cold start — ${elapsedS}s`}
      </div>
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-bg">
        <div
          className="h-full rounded-full bg-accent transition-[width] duration-[2000ms] ease-linear"
          style={{
            width: pct != null ? `${pct}%` : inProgress ? `${Math.min(95, (elapsedS / 180) * 100)}%` : "8%",
            animation: pct != null ? "none" : inProgress ? "none" : "fh-pulse 1.6s ease-in-out infinite",
          }}
        />
      </div>
      <div className="mt-2 text-[11px] text-muted">
        {pct != null
          ? `${stageLabel(progress?.stage)} — ${pct}%`
          : inProgress
            ? "Worker active (bar estimates ~3 min)"
            : "Waiting for worker — first boot can take minutes"}
      </div>
    </div>
  );
}
