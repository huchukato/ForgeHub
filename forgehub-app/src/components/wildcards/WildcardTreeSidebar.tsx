import clsx from "clsx";
import {
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Download,
  FileText,
  Folder,
  FolderOpen,
  Plus,
  Search,
  Upload,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { WildcardTreeCounts, WildcardTreeEntry } from "../../api";
import { useT } from "../../i18n";

export type TreeSourceFilter = "all" | "user" | "overrides" | "garage";

interface TreeNode {
  name: string;
  path: string;
  children: Map<string, TreeNode>;
  entry?: WildcardTreeEntry;
  totalLeaves: number;
}

interface Props {
  entries: WildcardTreeEntry[];
  counts: WildcardTreeCounts;
  selectedKey: string | null;
  onSelect: (key: string) => void;
  query: string;
  onQueryChange: (q: string) => void;
  searchContent: boolean;
  onSearchContentChange: (v: boolean) => void;
  sourceFilter: TreeSourceFilter;
  onSourceFilterChange: (f: TreeSourceFilter) => void;
  workflowPrefix?: string;
  workflowFilterActive: boolean;
  onWorkflowFilterChange: (v: boolean) => void;
  onNewClick: () => void;
  onImportClick: () => void;
  onExportClick: () => void;
}

function buildTree(entries: WildcardTreeEntry[]): TreeNode {
  const root: TreeNode = { name: "", path: "", children: new Map(), totalLeaves: 0 };
  for (const e of entries) {
    const parts = e.key.split("/");
    let cur = root;
    cur.totalLeaves += 1;
    let acc = "";
    for (let i = 0; i < parts.length; i += 1) {
      const part = parts[i];
      acc = acc ? `${acc}/${part}` : part;
      let child = cur.children.get(part);
      if (!child) {
        child = { name: part, path: acc, children: new Map(), totalLeaves: 0 };
        cur.children.set(part, child);
      }
      child.totalLeaves += 1;
      if (i === parts.length - 1) {
        child.entry = e;
      }
      cur = child;
    }
  }
  return root;
}

function collectFolderPaths(node: TreeNode): string[] {
  const paths: string[] = [];
  for (const child of node.children.values()) {
    if (child.children.size > 0) {
      paths.push(child.path);
      paths.push(...collectFolderPaths(child));
    }
  }
  return paths;
}

function ancestorPaths(key: string): string[] {
  const parts = key.split("/");
  const paths: string[] = [];
  let acc = "";
  for (let i = 0; i < parts.length - 1; i += 1) {
    acc = acc ? `${acc}/${parts[i]}` : parts[i];
    paths.push(acc);
  }
  return paths;
}

export default function WildcardTreeSidebar({
  entries,
  counts,
  selectedKey,
  onSelect,
  query,
  onQueryChange,
  searchContent,
  onSearchContentChange,
  sourceFilter,
  onSourceFilterChange,
  workflowPrefix,
  workflowFilterActive,
  onWorkflowFilterChange,
  onNewClick,
  onImportClick,
  onExportClick,
}: Props) {
  const t = useT();
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(["mmh3", "pmp", "qwen21", "ltx", "custom"]));
  const expandedRef = useRef(expanded);
  expandedRef.current = expanded;

  const tree = useMemo(() => buildTree(entries), [entries]);
  const allFolderPaths = useMemo(() => collectFolderPaths(tree), [tree]);

  const trimmedQuery = query.trim();
  const wasSearchingRef = useRef(false);
  const preSearchExpandedRef = useRef<Set<string> | null>(null);
  const pendingWorkflowExpandRef = useRef(workflowFilterActive);

  // Reveal newly selected key's ancestors without reopening collapsed branches later.
  useEffect(() => {
    if (!selectedKey) return;
    const parents = ancestorPaths(selectedKey);
    if (parents.length === 0) return;
    setExpanded((prev) => {
      const next = new Set(prev);
      for (const p of parents) next.add(p);
      return next;
    });
  }, [selectedKey]);

  // Save/restore expansion state when entering or leaving text search.
  useEffect(() => {
    if (trimmedQuery && !wasSearchingRef.current) {
      wasSearchingRef.current = true;
      preSearchExpandedRef.current = new Set(expandedRef.current);
    } else if (!trimmedQuery && wasSearchingRef.current) {
      wasSearchingRef.current = false;
      const restored = new Set(preSearchExpandedRef.current ?? []);
      preSearchExpandedRef.current = null;
      if (selectedKey) {
        for (const p of ancestorPaths(selectedKey)) restored.add(p);
      }
      setExpanded(restored);
    }
  }, [trimmedQuery, selectedKey]);

  // Auto-expand every matching branch while a search query is active.
  useEffect(() => {
    if (!trimmedQuery) return;
    setExpanded(new Set(allFolderPaths));
  }, [trimmedQuery, allFolderPaths]);

  // Mark workflow filter for a one-shot expand so user can collapse nodes freely afterwards.
  useEffect(() => {
    if (workflowFilterActive) {
      pendingWorkflowExpandRef.current = true;
    }
  }, [workflowFilterActive, workflowPrefix]);

  useEffect(() => {
    if (!workflowFilterActive || !pendingWorkflowExpandRef.current || allFolderPaths.length === 0) return;
    pendingWorkflowExpandRef.current = false;
    setExpanded((prev) => new Set([...prev, ...allFolderPaths]));
  }, [workflowFilterActive, allFolderPaths]);

  const setFolderExpanded = (path: string, open: boolean) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (open) next.add(path);
      else next.delete(path);
      return next;
    });
  };

  const toggleFolder = (path: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const hasFolders = allFolderPaths.length > 0;
  const allExpanded = hasFolders && allFolderPaths.every((p) => expanded.has(p));
  const anyExpanded = allFolderPaths.some((p) => expanded.has(p));

  const renderNode = (node: TreeNode, depth: number): React.ReactNode => {
    const children = Array.from(node.children.values()).sort((a, b) => {
      const aFolder = a.children.size > 0 && !a.entry;
      const bFolder = b.children.size > 0 && !b.entry;
      if (aFolder !== bFolder) return aFolder ? -1 : 1;
      return a.name.localeCompare(b.name);
    });

    return children.map((child) => {
      const isFolder = child.children.size > 0;
      const isOpen = expanded.has(child.path);
      const entry = child.entry;
      const isSelected = Boolean(entry && entry.key === selectedKey);

      return (
        <div key={child.path}>
          {isFolder && !entry ? (
            <button
              type="button"
              aria-expanded={isOpen}
              title={t.wildcardsFolderToggleHint}
              onClick={(e) => {
                // Single click (detail=1) and keyboard Enter/Space (detail=0) toggle immediately;
                // fast double-click ignores detail=2 so it toggles once cleanly.
                if (e.detail <= 1) toggleFolder(child.path);
              }}
              onKeyDown={(e) => {
                if (e.key === "ArrowRight" && !isOpen) {
                  e.preventDefault();
                  setFolderExpanded(child.path, true);
                } else if (e.key === "ArrowLeft" && isOpen) {
                  e.preventDefault();
                  setFolderExpanded(child.path, false);
                }
              }}
              style={{ paddingLeft: `${8 + depth * 12}px` }}
              className="flex w-full select-none items-center gap-1.5 rounded-md py-1 pr-2 text-left text-[12px] text-muted transition-colors hover:bg-panel-hover hover:text-text"
            >
              {isOpen ? <ChevronDown size={12} className="shrink-0 text-faint" /> : <ChevronRight size={12} className="shrink-0 text-faint" />}
              {isOpen ? <FolderOpen size={13} className="shrink-0 text-accent/80" /> : <Folder size={13} className="shrink-0 text-faint" />}
              <span className="min-w-0 flex-1 truncate font-mono text-[11.5px]">{child.name}</span>
              <span className="rounded bg-bg-elev px-1.5 py-0.2 font-mono text-[10px] text-faint">
                {child.totalLeaves}
              </span>
            </button>
          ) : (
            <div className="flex items-center">
              {isFolder && (
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (e.detail <= 1) toggleFolder(child.path);
                  }}
                  style={{ marginLeft: `${4 + depth * 12}px` }}
                  className="rounded p-0.5 text-faint hover:text-text"
                  aria-label="Toggle folder"
                >
                  {isOpen ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
                </button>
              )}
              <button
                type="button"
                onClick={() => entry && onSelect(entry.key)}
                onDoubleClick={() => {
                  if (isFolder) toggleFolder(child.path);
                }}
                style={{ paddingLeft: isFolder ? "4px" : `${22 + depth * 12}px` }}
                className={clsx(
                  "flex min-w-0 flex-1 select-none items-center gap-1.5 rounded-md py-1 pr-2 text-left text-[12px] transition-colors",
                  isSelected
                    ? "bg-accent/18 text-accent-hover ring-1 ring-accent/40"
                    : "text-text/85 hover:bg-panel-hover hover:text-text",
                )}
              >
                <FileText size={12} className={clsx("shrink-0", entry?.source === "user" ? "text-accent" : "text-faint")} />
                <span className="min-w-0 flex-1 truncate font-mono text-[11.5px]">{child.name}</span>
                {entry?.overridden && (
                  <span className="rounded bg-amber-500/15 px-1 font-mono text-[9px] font-semibold uppercase text-amber-300">
                    OV
                  </span>
                )}
                {!entry?.overridden && entry?.source === "user" && (
                  <span className="rounded bg-accent/15 px-1 font-mono text-[9px] font-semibold uppercase text-accent-hover">
                    USR
                  </span>
                )}
                {entry && (
                  <span className="font-mono text-[10px] text-faint">{entry.count}</span>
                )}
              </button>
            </div>
          )}
          {isFolder && isOpen && renderNode(child, depth + 1)}
        </div>
      );
    });
  };

  const filterChips: Array<{ id: TreeSourceFilter; label: string; count: number }> = [
    { id: "all", label: t.wildcardsFilterAll, count: counts.total },
    { id: "user", label: t.wildcardsFilterCustom, count: counts.user },
    { id: "overrides", label: t.wildcardsFilterOverrides, count: counts.overrides },
    { id: "garage", label: t.wildcardsFilterGarage, count: counts.garage },
  ];

  return (
    <aside className="flex w-[290px] min-w-[220px] shrink flex-col border-r border-border bg-bg-elev/60">
      <div className="space-y-2.5 border-b border-border p-3">
        <div className="relative">
          <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-faint" />
          <input
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            placeholder={t.wildcardsSearchPlaceholder}
            className="w-full rounded-lg border border-border bg-panel py-1.5 pl-8 pr-2.5 text-[12px] text-text outline-none transition-all placeholder:text-faint hover:border-border-strong focus:border-accent/70"
          />
        </div>
        <label className="flex cursor-pointer items-center gap-2 text-[11px] text-muted hover:text-text">
          <input
            type="checkbox"
            checked={searchContent}
            onChange={(e) => onSearchContentChange(e.target.checked)}
            className="h-3.5 w-3.5 rounded border-border-strong bg-panel accent-accent"
          />
          <span>{t.wildcardsSearchContent}</span>
        </label>
        <div className="flex flex-wrap gap-1">
          {filterChips.map((chip) => (
            <button
              key={chip.id}
              type="button"
              onClick={() => onSourceFilterChange(chip.id)}
              className={clsx(
                "flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10.5px] font-medium transition-colors",
                sourceFilter === chip.id
                  ? "border-accent/60 bg-accent/15 text-accent-hover"
                  : "border-border bg-panel text-muted hover:border-border-strong hover:text-text",
              )}
            >
              <span>{chip.label}</span>
              <span className="font-mono text-[9.5px] opacity-80">{chip.count}</span>
            </button>
          ))}
          {workflowPrefix && (
            <button
              type="button"
              onClick={() => onWorkflowFilterChange(!workflowFilterActive)}
              className={clsx(
                "flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10.5px] font-medium transition-colors",
                workflowFilterActive
                  ? "border-accent/60 bg-accent/15 text-accent-hover"
                  : "border-border bg-panel text-muted hover:border-border-strong hover:text-text",
              )}
            >
              {t.wildcardsFilterWorkflow}: <span className="font-mono">{workflowPrefix}</span>
            </button>
          )}
        </div>
      </div>

      <div className="flex items-center justify-between gap-1.5 border-b border-border/70 px-3 py-1.5">
        <button
          type="button"
          disabled={!hasFolders || allExpanded}
          onClick={() => setExpanded(new Set(allFolderPaths))}
          title={t.wildcardsExpandAll}
          className="flex flex-1 items-center justify-center gap-1 rounded-md border border-border bg-panel px-2 py-1 text-[10.5px] font-medium text-muted transition-colors hover:border-border-strong hover:text-text disabled:cursor-default disabled:opacity-40"
        >
          <ChevronsUpDown size={12} />
          <span>{t.wildcardsExpandAll}</span>
        </button>
        <button
          type="button"
          disabled={!anyExpanded}
          onClick={() => setExpanded(new Set())}
          title={t.wildcardsCollapseAll}
          className="flex flex-1 items-center justify-center gap-1 rounded-md border border-border bg-panel px-2 py-1 text-[10.5px] font-medium text-muted transition-colors hover:border-border-strong hover:text-text disabled:cursor-default disabled:opacity-40"
        >
          <ChevronsDownUp size={12} />
          <span>{t.wildcardsCollapseAll}</span>
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-2">
        {entries.length === 0 ? (
          <div className="px-2 py-6 text-center text-[11.5px] text-faint">—</div>
        ) : (
          renderNode(tree, 0)
        )}
      </div>

      <div className="flex items-center gap-1.5 border-t border-border p-2.5">
        <button
          type="button"
          onClick={onNewClick}
          className="flex flex-1 items-center justify-center gap-1 rounded-lg bg-accent/20 px-2.5 py-1.5 text-[11.5px] font-semibold text-accent-hover ring-1 ring-accent/40 transition-colors hover:bg-accent/30"
        >
          <Plus size={13} />
          {t.wildcardsNew}
        </button>
        <button
          type="button"
          onClick={onImportClick}
          title={t.wildcardsImport}
          className="flex items-center gap-1 rounded-lg border border-border bg-panel px-2.5 py-1.5 text-[11.5px] text-muted transition-colors hover:border-border-strong hover:text-text"
        >
          <Upload size={12} />
          {t.wildcardsImport}
        </button>
        <button
          type="button"
          onClick={onExportClick}
          title={t.wildcardsExport}
          className="flex items-center gap-1 rounded-lg border border-border bg-panel px-2.5 py-1.5 text-[11.5px] text-muted transition-colors hover:border-border-strong hover:text-text"
        >
          <Download size={12} />
          {t.wildcardsExport}
        </button>
      </div>
    </aside>
  );
}
