import { Film, ImageOff, Music, Play } from "lucide-react";
import { useEffect, useState } from "react";
import type { OutputFile } from "../api";

export function isVideoFile(name: string): boolean {
  return /\.(mp4|webm|mov)$/i.test(name);
}

export function isAudioFile(name: string): boolean {
  return /\.(mp3|wav|m4a|ogg|flac|aac)$/i.test(name);
}

interface Props {
  output: OutputFile;
  compact?: boolean;
  showPlayOverlay?: boolean;
  imgClassName?: string;
}

type Stage = "thumb" | "fallback" | "icon";

export default function OutputThumb({
  output,
  compact = false,
  showPlayOverlay = false,
  imgClassName = "h-full w-full object-cover",
}: Props) {
  const video = isVideoFile(output.filename);
  const audio = isAudioFile(output.filename);
  const [stage, setStage] = useState<Stage>(() => (output.thumb ? "thumb" : "fallback"));

  useEffect(() => {
    setStage(output.thumb ? "thumb" : "fallback");
  }, [output.thumb, output.url]);

  if (audio) {
    if (compact) {
      return (
        <span className="flex h-full w-full items-center justify-center text-muted">
          <Music size={14} />
        </span>
      );
    }
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-1 px-1.5 text-muted">
        <Music size={18} />
        <span className="w-full truncate text-center text-[8px] text-faint">{output.filename}</span>
      </div>
    );
  }

  if (video) {
    return (
      <>
        {stage === "thumb" && output.thumb ? (
          <img
            src={output.thumb}
            alt={output.filename}
            loading="lazy"
            className={imgClassName}
            onError={() => setStage("fallback")}
          />
        ) : stage === "fallback" ? (
          <video
            src={output.url}
            muted
            playsInline
            preload="metadata"
            className={imgClassName}
            onError={() => setStage("icon")}
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-muted">
            <Film size={compact ? 14 : 20} />
          </div>
        )}
        {stage !== "icon" && showPlayOverlay && (
          <span className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <span className="rounded-full bg-black/60 p-2 text-text backdrop-blur-sm">
              <Play size={14} />
            </span>
          </span>
        )}
        {stage !== "icon" && compact && (
          <span className="pointer-events-none absolute bottom-1 right-1 flex items-center justify-center rounded-full bg-black/70 p-0.5 text-white/90">
            <Play size={8} fill="currentColor" />
          </span>
        )}
      </>
    );
  }

  if (stage === "thumb" && output.thumb) {
    return (
      <img
        src={output.thumb}
        alt={output.filename}
        loading="lazy"
        className={imgClassName}
        onError={() => setStage("fallback")}
      />
    );
  }

  if (stage === "fallback") {
    return (
      <img
        src={output.url}
        alt={output.filename}
        loading="lazy"
        className={imgClassName}
        onError={() => setStage("icon")}
      />
    );
  }

  return (
    <div className="flex h-full w-full items-center justify-center text-muted">
      <ImageOff size={compact ? 14 : 18} />
    </div>
  );
}
