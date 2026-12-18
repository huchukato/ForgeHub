import clsx from "clsx";
import { Braces, Brush, Layers, Scissors } from "lucide-react";
import { useT } from "../i18n";

export type AppMode = "workflows" | "wildcards" | "editor" | "image";

interface Props {
  mode: AppMode;
  onChange: (mode: AppMode) => void;
  editorCount?: number;
}

export default function ModeSwitcher({ mode, onChange, editorCount }: Props) {
  const t = useT();

  const tabs = [
    { id: "workflows" as AppMode, icon: <Layers size={12} />, label: t.modeWorkflows },
    { id: "wildcards" as AppMode, icon: <Braces size={12} />, label: t.modeWildcards },
    { id: "editor" as AppMode, icon: <Scissors size={12} />, label: t.modeEditor },
    { id: "image" as AppMode, icon: <Brush size={12} />, label: t.modeImage },
  ];

  return (
    <div>
      <div className="flex items-center gap-2.5">
        <img
          src="./logo.png"
          alt="ForgeHub"
          className="h-9 w-9 rounded-xl object-cover ring-1 ring-border-strong shadow-[0_0_16px_rgb(124_92_255/0.15)]"
        />
        <div>
          <div className="bg-gradient-to-r from-text to-accent-hover bg-clip-text text-[15px] font-bold tracking-tight text-transparent">
            ForgeHub
          </div>
          <div className="text-[11px] tracking-wide text-faint">{t.tagline}</div>
        </div>
      </div>

      <div
        role="tablist"
        aria-label="Workspace mode"
        className="mt-3.5 grid grid-cols-4 gap-1 rounded-xl border border-border bg-panel/80 p-1"
      >
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={mode === tab.id}
            aria-label={tab.label}
            title={tab.label}
            onClick={() => onChange(tab.id)}
            className={clsx(
              "relative flex items-center justify-center rounded-lg py-1.5 transition-all duration-150",
              mode === tab.id
                ? "bg-accent/18 text-text ring-1 ring-accent/50 shadow-[0_0_12px_rgb(124_92_255/0.18)]"
                : "text-muted hover:bg-panel-hover hover:text-text",
            )}
          >
            <span className={mode === tab.id ? "text-accent-hover" : ""}>{tab.icon}</span>
            {tab.id === "editor" &&
              typeof editorCount === "number" &&
              editorCount > 0 &&
              mode !== "editor" && (
                <span className="absolute right-0.5 top-0.5 rounded bg-accent/25 px-1 font-mono text-[9px] font-bold text-accent-hover">
                  {editorCount}
                </span>
              )}
          </button>
        ))}
      </div>
    </div>
  );
}
