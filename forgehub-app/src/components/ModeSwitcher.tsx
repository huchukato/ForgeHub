import clsx from "clsx";
import { Braces, Layers, Scissors } from "lucide-react";
import { useT } from "../i18n";

export type AppMode = "workflows" | "wildcards" | "editor";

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
        className="mt-3.5 grid grid-cols-3 gap-1 rounded-xl border border-border bg-panel/80 p-1"
      >
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={mode === tab.id}
            onClick={() => onChange(tab.id)}
            className={clsx(
              "flex items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-[11.5px] font-semibold transition-all duration-150",
              mode === tab.id
                ? "bg-accent/18 text-text ring-1 ring-accent/50 shadow-[0_0_12px_rgb(124_92_255/0.18)]"
                : "text-muted hover:bg-panel-hover hover:text-text",
            )}
          >
            <span className={mode === tab.id ? "shrink-0 text-accent-hover" : "shrink-0"}>{tab.icon}</span>
            <span className="truncate">{tab.label}</span>
            {tab.id === "editor" &&
              typeof editorCount === "number" &&
              editorCount > 0 &&
              mode !== "editor" && (
                <span className="rounded bg-accent/25 px-1 font-mono text-[9px] font-bold text-accent-hover">
                  {editorCount}
                </span>
              )}
          </button>
        ))}
      </div>
    </div>
  );
}
