import clsx from "clsx";
import { ChevronDown, ChevronRight, Clapperboard, Cloud, Download, Image as ImageIcon, Package, Search, Video, Zap } from "lucide-react";
import { useMemo, useState } from "react";
import type { HubUpdate, Workflow } from "../api";
import { useT } from "../i18n";
import ModeSwitcher, { type AppMode } from "./ModeSwitcher";
import pkg from "../../package.json";

const OUTPUT_ICONS: Record<string, React.ReactNode> = {
  video: <Video size={13} />,
  image: <ImageIcon size={13} />,
  audio: <Clapperboard size={13} />,
};

const APP_VERSION = pkg.version;
const COLLAPSED_KEY = "forgehub-collapsed-groups";
const SEEN_NEW_KEY = "forgehub-seen-new";

function loadSeenNew(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(SEEN_NEW_KEY) || "[]"));
  } catch {
    return new Set();
  }
}

function loadCollapsed(): Set<string> {
  try {
    const v = JSON.parse(localStorage.getItem(COLLAPSED_KEY) || "[]");
    return new Set(Array.isArray(v) ? v : []);
  } catch {
    return new Set();
  }
}

interface Props {
  workflows: Workflow[];
  selectedId: string;
  onSelect: (id: string) => void;
  endpointId: string;
  endpointNames: string[] | null; // live RunPod endpoint names; null = unknown (no API key)
  mode: AppMode;
  onModeChange: (mode: AppMode) => void;
  editorCount?: number;
  onOpenExternal?: (url: string) => void;
  hubUpdates?: Record<string, HubUpdate>;
  onImportCloud?: () => void;
}

export default function Sidebar({ workflows, selectedId, onSelect, endpointId, endpointNames, mode, onModeChange, editorCount, onOpenExternal, hubUpdates }: Props) {
  const t = useT();
  const [query, setQuery] = useState("");
  const [collapsed, setCollapsed] = useState<Set<string>>(loadCollapsed);
  const [seenNew, setSeenNew] = useState<Set<string>>(loadSeenNew);

  const endpointLive = (name: string): boolean | null => {
    if (!endpointNames) return null;
    const n = name.toLowerCase();
    return endpointNames.some((e) => e.toLowerCase().includes(n));
  };

  const handleSelect = (id: string) => {
    if (!seenNew.has(id)) {
      const next = new Set(seenNew);
      next.add(id);
      setSeenNew(next);
      localStorage.setItem(SEEN_NEW_KEY, JSON.stringify([...next]));
    }
    onSelect(id);
  };

  const toggleGroup = (cat: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(cat)) next.delete(cat);
      else next.add(cat);
      localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...next]));
      return next;
    });
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return workflows;
    return workflows.filter((w) =>
      `${w.name} ${w.category} ${(w.tags || []).join(" ")}`.toLowerCase().includes(q),
    );
  }, [workflows, query]);

  const peGroups = useMemo(() => {
    const g: Record<string, Workflow[]> = {};
    for (const w of filtered) if (w.public_endpoint) (g[w.outputs?.[0] || "other"] ||= []).push(w);
    return g;
  }, [filtered]);

  const ccGroups = useMemo(() => {
    const g: Record<string, Workflow[]> = {};
    for (const w of filtered) if (w.provider === "comfy_cloud") (g[w.category || "other"] ||= []).push(w);
    return g;
  }, [filtered]);

  const { epGroups, availGroups } = useMemo(() => {
    const live: Record<string, Workflow[]> = {};
    const avail: Record<string, Workflow[]> = {};
    for (const w of filtered) {
      if (w.public_endpoint || w.provider === "comfy_cloud") continue;
      const notDeployed = w.endpoint_name && endpointNames !== null && endpointLive(w.endpoint_name) === false;
      const g = notDeployed ? avail : live;
      (g[w.category || "other"] ||= []).push(w);
    }
    return { epGroups: live, availGroups: avail };
  }, [filtered, endpointNames]);

  const renderWf = (w: Workflow) => (
    <button
      key={w.id}
      onClick={() => handleSelect(w.id)}
      className={clsx(
        "relative mb-0.5 w-full rounded-lg px-3 py-2 text-left transition-all duration-150",
        w.id === selectedId
          ? "bg-accent/12 text-text shadow-[inset_0_1px_0_rgb(255_255_255/0.04)] ring-1 ring-accent/50"
          : "text-muted hover:bg-panel-hover hover:text-text",
      )}
    >
      {w.id === selectedId && (
        <span className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-full bg-gradient-to-b from-accent-hover to-magenta shadow-[0_0_8px_rgb(124_92_255/0.6)]" />
      )}
      <div className="flex items-center gap-1.5 text-[13px] font-medium leading-tight">
        <span className="truncate">{w.name}</span>
        {w.added_in === APP_VERSION && !seenNew.has(w.id) && (
          <span className="shrink-0 rounded border border-accent/60 bg-accent/15 px-1 text-[9px] font-bold tracking-wide text-accent">
            NEW
          </span>
        )}
        {hubUpdates?.[w.id] && (
          <span
            className="ml-auto inline-flex shrink-0 items-center gap-0.5 rounded border border-accent/60 bg-accent/15 px-1 py-px text-[9px] font-bold tabular-nums text-accent"
            title={hubUpdates[w.id].current_version
              ? `Endpoint ${hubUpdates[w.id].current_version} → ${hubUpdates[w.id].latest_version}`
              : "Worker update available"}
          >
            ↑ {hubUpdates[w.id].latest_version}
          </span>
        )}
      </div>
      <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-faint">
        {w.provider === "comfy_cloud" ? (
          <span className="inline-flex shrink-0 items-center gap-0.5 rounded border border-cloud/40 bg-cloud/10 px-1 py-px text-[9px] font-semibold text-cloud">
            <Cloud size={8} /> Cloud
          </span>
        ) : w.public_endpoint ? (
          <span className="inline-flex shrink-0 items-center gap-0.5 rounded border border-magenta/40 bg-magenta/10 px-1 py-px text-[9px] font-semibold text-magenta">
            <Zap size={8} /> RunPod
          </span>
        ) : w.endpoint_name ? (
          <span
            className={clsx(
              "h-1.5 w-1.5 shrink-0 rounded-full",
              endpointLive(w.endpoint_name) === true && "bg-success shadow-[0_0_6px_rgb(52_211_153/0.6)]",
              endpointLive(w.endpoint_name) === false && "bg-warning shadow-[0_0_6px_rgb(251_191_36/0.6)]",
              endpointLive(w.endpoint_name) === null && "bg-faint",
            )}
            title={
              endpointLive(w.endpoint_name) === true
                ? `endpoint "${w.endpoint_name}" online`
                : endpointLive(w.endpoint_name) === false
                  ? `endpoint "${w.endpoint_name}" non deployato`
                  : `richiede endpoint "${w.endpoint_name}"`
            }
          />
        ) : null}
        {w.description && <span className="line-clamp-1">{w.description}</span>}
      </div>
    </button>
  );

  const renderGroup = (key: string, icon: React.ReactNode, label: string, list: Workflow[]) => (
    <div key={key} className="mb-2">
      <button
        onClick={() => toggleGroup(key)}
        className="flex w-full items-center gap-1.5 rounded-md px-2 py-1 text-[10px] font-semibold uppercase tracking-[0.1em] text-faint transition-colors hover:text-muted"
      >
        {collapsed.has(key) && !query.trim() ? <ChevronRight size={11} /> : <ChevronDown size={11} />}
        {icon}
        {label}
        <span className="ml-auto rounded-md border border-border bg-panel px-1.5 text-[10px] text-muted">
          {list.length}
        </span>
      </button>
      {!(collapsed.has(key) && !query.trim()) && list.map(renderWf)}
    </div>
  );

  return (
    <aside className="flex w-[290px] shrink-0 flex-col border-r border-border bg-bg-elev/70">
      <div className="border-b border-border px-4 py-4">
        <ModeSwitcher mode={mode} onChange={onModeChange} editorCount={editorCount} />
        <div className="relative mt-3">
          <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-faint" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t.searchWorkflows}
            className="w-full rounded-lg border border-border bg-panel py-1.5 pl-8 pr-3 text-[12px] text-text outline-none transition-all placeholder:text-faint hover:border-border-strong focus:border-accent/70 focus:shadow-[var(--shadow-glow)]"
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-2">
        {Object.keys(peGroups).length > 0 && (
          <div className="mb-4">
            <div className="flex items-center gap-1.5 px-2 pb-1 text-[10px] font-bold uppercase tracking-[0.14em] text-muted">
              <Zap size={11} className="text-magenta" />
              RunPod Cloud
              <span className="ml-auto text-faint">{Object.values(peGroups).flat().length}</span>
            </div>
            {["image", "video", "audio", "other"].map((mod) =>
              peGroups[mod]?.length
                ? renderGroup(
                    `pe:${mod}`,
                    OUTPUT_ICONS[mod] ?? <Package size={13} />,
                    (t.categories as Record<string, string>)[mod] ?? mod,
                    peGroups[mod],
                  )
                : null,
            )}
          </div>
        )}

        {Object.keys(ccGroups).length > 0 && (
          <div className="mb-4">
            <div className="flex items-center gap-1.5 px-2 pb-1 text-[10px] font-bold uppercase tracking-[0.14em] text-muted">
              <Cloud size={11} className="text-cloud" />
              Comfy Cloud
              <span className="ml-auto text-faint">{Object.values(ccGroups).flat().length}</span>
            </div>
            {Object.entries(ccGroups).map(([cat, list]) =>
              renderGroup(
                `cc:${cat}`,
                OUTPUT_ICONS[list[0]?.outputs?.[0] || ""] ?? <Cloud size={13} />,
                (t.categories as Record<string, string>)[cat] ?? cat,
                list,
              ),
            )}
          </div>
        )}

        {Object.keys(epGroups).length > 0 && (
          <div>
            <div className="flex items-center gap-1.5 px-2 pb-1 text-[10px] font-bold uppercase tracking-[0.14em] text-muted">
              <Package size={11} className="text-accent" />
              {t.yourEndpoints}
              <span className="ml-auto text-faint">{Object.values(epGroups).flat().length}</span>
            </div>
            {Object.entries(epGroups).map(([cat, list]) =>
              renderGroup(
                `ep:${cat}`,
                OUTPUT_ICONS[list[0]?.outputs?.[0] || ""] ?? <Package size={13} />,
                (t.categories as Record<string, string>)[cat] ?? cat,
                list,
              ),
            )}
          </div>
        )}

        {Object.keys(availGroups).length > 0 && (
          <div className="mt-4">
            <div className="flex items-center gap-1.5 px-2 pb-1 text-[10px] font-bold uppercase tracking-[0.14em] text-muted">
              <Download size={11} className="text-warning" />
              {t.available}
              <span className="ml-auto text-faint">{Object.values(availGroups).flat().length}</span>
            </div>
            {Object.entries(availGroups).map(([cat, list]) =>
              renderGroup(
                `av:${cat}`,
                OUTPUT_ICONS[list[0]?.outputs?.[0] || ""] ?? <Package size={13} />,
                (t.categories as Record<string, string>)[cat] ?? cat,
                list,
              ),
            )}
          </div>
        )}
        {filtered.length === 0 && (
          <div className="px-3 py-8 text-center text-[12px] text-faint">{t.noWorkflows}</div>
        )}
      </div>

      <div className="border-t border-border px-4 py-3">
        <div className="flex items-center gap-1.5">
          <div className="flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-border bg-panel px-3 py-2 text-[11px]">
            <span className={clsx(
              "h-1.5 w-1.5 shrink-0 rounded-full",
              endpointId ? "bg-success shadow-[0_0_8px_rgb(52_211_153/0.6)]" : "bg-danger shadow-[0_0_8px_rgb(255_92_108/0.6)]",
            )} />
            <span className="shrink-0 text-faint">endpoint</span>
            <span className="truncate font-mono text-muted">{endpointId || "not set"}</span>
          </div>
          {onOpenExternal && (
            <>
              <button
                onClick={() => onOpenExternal("https://discord.gg/kFJ26Hvazm")}
                title="ForgeHub Discord"
                className="shrink-0 rounded-lg border border-border bg-panel p-1.5 text-muted transition-all duration-150 hover:border-border-strong hover:bg-panel-hover hover:text-text"
              >
                <img src="./discord.png" alt="ForgeHub Discord" className="h-[14px] w-[14px] object-contain" />
              </button>
              <button
                onClick={() => onOpenExternal("https://ko-fi.com/huchukato")}
                title="Support me on Ko-fi"
                className="shrink-0 rounded-lg border border-border bg-panel p-1.5 text-muted transition-all duration-150 hover:border-border-strong hover:bg-panel-hover hover:text-text"
              >
                <img src="./kofi.png" alt="Support me on Ko-fi" className="h-[14px] w-[14px] object-contain" />
              </button>
            </>
          )}
        </div>
      </div>
    </aside>
  );
}
