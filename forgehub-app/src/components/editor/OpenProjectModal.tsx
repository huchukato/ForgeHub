import clsx from "clsx";
import {
  AlertTriangle,
  Clock,
  FileUp,
  Film,
  FolderOpen,
  History,
  Loader2,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type {
  EditorProjectListResponse,
  EditorProjectLoadResponse,
  EditorProjectSummary,
  ForgeHubClient,
} from "../../api";
import { format, useT } from "../../i18n";
import { formatTimecode } from "./types";

interface Props {
  open: boolean;
  client: ForgeHubClient;
  onClose: () => void;
  onLoaded: (loaded: EditorProjectLoadResponse) => void;
}

function fmtDate(ts: number): string {
  if (!ts) return "";
  try {
    return new Date(ts * 1000).toLocaleString(undefined, {
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

export default function OpenProjectModal({ open, client, onClose, onLoaded }: Props) {
  const t = useT();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [tab, setTab] = useState<"drafts" | "outputs">("drafts");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [data, setData] = useState<EditorProjectListResponse>({
    autosave: null,
    drafts: [],
    output_projects: [],
  });

  const refreshList = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await client.listEditorProjects();
      setData(res);
      if (res.drafts.length === 0 && !res.autosave && res.output_projects.length > 0) {
        setTab("outputs");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [client]);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    void refreshList();
  }, [open, refreshList]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busyId) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, busyId, onClose]);

  const filteredDrafts = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return data.drafts;
    return data.drafts.filter((d) => d.name.toLowerCase().includes(q));
  }, [data.drafts, query]);

  const filteredOutputs = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return data.output_projects;
    return data.output_projects.filter((o) =>
      `${o.name} ${o.output_subfolder} ${o.output_filename || ""} ${o.project_filename || ""}`
        .toLowerCase()
        .includes(q)
    );
  }, [data.output_projects, query]);

  if (!open) return null;

  async function openSummary(item: EditorProjectSummary) {
    if (busyId) return;
    setBusyId(item.project_id);
    setError("");
    try {
      let loaded: EditorProjectLoadResponse;
      if (item.source_kind === "output_file") {
        if (!item.output_filename) {
          throw new Error("Missing output video reference for project");
        }
        loaded = await client.loadEditorProjectFromOutput({
          filename: item.output_filename,
          subfolder: item.output_subfolder || "",
        });
      } else {
        loaded = await client.loadEditorProject(item.project_id);
      }
      onClose();
      onLoaded(loaded);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  }

  async function deleteDraft(item: EditorProjectSummary, e: React.MouseEvent) {
    e.stopPropagation();
    if (busyId) return;
    if (!window.confirm(format(t.editorProjectDeleteConfirm, item.name))) return;
    setBusyId(item.project_id);
    setError("");
    try {
      await client.deleteEditorProject(item.project_id);
      await refreshList();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  }

  async function handleImportFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setBusyId("__import__");
    setError("");
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error(t.editorImportInvalidFile);
      }
      const loaded = await client.importEditorProject(parsed as Record<string, unknown>);
      onClose();
      onLoaded(loaded);
    } catch (err) {
      setError(err instanceof Error ? err.message : t.editorImportInvalidFile);
    } finally {
      setBusyId(null);
    }
  }

  const activeList = tab === "drafts" ? filteredDrafts : filteredOutputs;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onClick={() => {
        if (!busyId) onClose();
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{ animation: "fh-fade-up .15s ease-out" }}
        className="flex max-h-[84vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-border-strong bg-panel shadow-[var(--shadow-pop)]"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b border-border px-5 py-3.5">
          <div className="flex items-center gap-2 text-[14px] font-bold text-text">
            <FolderOpen size={16} className="text-accent" />
            <span>{t.editorOpenProject}</span>
          </div>
          <div className="flex items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,.fhproj.json,application/json"
              onChange={(e) => void handleImportFile(e)}
              className="hidden"
            />
            <button
              type="button"
              disabled={busyId !== null}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-accent/50 bg-accent/15 px-3 py-1.5 text-[11px] font-semibold text-accent-hover transition-colors hover:bg-accent/25 disabled:opacity-40"
            >
              <FileUp size={12} />
              {t.editorImportProjectFile}
            </button>
            <button
              type="button"
              disabled={busyId !== null}
              onClick={onClose}
              className="rounded-md p-1 text-muted hover:bg-panel-hover hover:text-text disabled:opacity-40"
            >
              <X size={15} />
            </button>
          </div>
        </div>

        {/* Autosave highlight */}
        {data.autosave && (
          <div className="border-b border-border bg-accent/8 px-5 py-2.5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <History size={15} className="shrink-0 text-accent-hover" />
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-[11.5px] font-semibold text-text">
                    <span>{t.editorProjectsAutosaveLabel}</span>
                    <span className="truncate font-mono text-[10.5px] font-normal text-muted">
                      {data.autosave.name}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 font-mono text-[10px] text-faint">
                    <span>
                      {data.autosave.segment_count} seg · {formatTimecode(data.autosave.total_duration_s)}
                    </span>
                    <span>· {fmtDate(data.autosave.updated_at)}</span>
                  </div>
                </div>
              </div>
              <button
                type="button"
                disabled={busyId !== null}
                onClick={() => void openSummary(data.autosave!)}
                className="shrink-0 rounded-lg border border-accent/60 bg-accent/20 px-3 py-1 text-[11px] font-semibold text-accent-hover transition-colors hover:bg-accent/30 disabled:opacity-40"
              >
                {busyId === data.autosave.project_id ? "…" : t.editorAutosaveRestored}
              </button>
            </div>
          </div>
        )}

        {/* Tabs & Search */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 bg-bg-elev/40 px-5 py-2.5">
          <div className="inline-flex rounded-lg border border-border bg-panel p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => setTab("drafts")}
              className={clsx(
                "rounded-md px-3 py-1 font-semibold transition-colors",
                tab === "drafts"
                  ? "bg-accent/20 text-accent-hover"
                  : "text-muted hover:text-text"
              )}
            >
              {format(t.editorProjectsTabDrafts, data.drafts.length)}
            </button>
            <button
              type="button"
              onClick={() => setTab("outputs")}
              className={clsx(
                "rounded-md px-3 py-1 font-semibold transition-colors",
                tab === "outputs"
                  ? "bg-accent/20 text-accent-hover"
                  : "text-muted hover:text-text"
              )}
            >
              {format(t.editorProjectsTabOutputs, data.output_projects.length)}
            </button>
          </div>

          <div className="relative min-w-[180px] flex-1 max-w-xs">
            <Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-faint" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t.jobsSearch}
              className="w-full rounded-lg border border-border bg-bg-elev py-1 pl-8 pr-2.5 text-[11.5px] text-text outline-none placeholder:text-faint focus:border-accent/60"
            />
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-2 overflow-y-auto p-4">
          {error && (
            <div className="rounded-xl border border-danger/40 bg-danger/10 px-3 py-2 text-[11.5px] text-danger">
              {error}
            </div>
          )}

          {loading ? (
            <div className="flex items-center justify-center gap-2 py-12 text-[12px] text-muted">
              <Loader2 size={15} className="animate-spin text-accent" />
              {t.loadingMore}
            </div>
          ) : activeList.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border bg-bg-elev/35 px-4 py-10 text-center text-[12px] text-faint">
              {tab === "drafts" ? t.editorProjectsEmptyDrafts : t.editorProjectsEmptyOutputs}
            </div>
          ) : (
            activeList.map((item) => (
              <div
                key={item.project_id}
                onClick={() => void openSummary(item)}
                className="group flex cursor-pointer items-center gap-3 rounded-xl border border-border bg-bg-elev/60 p-2.5 transition-colors hover:border-accent/50 hover:bg-panel-hover"
              >
                <div className="flex h-12 w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border bg-bg">
                  {item.thumbnail ? (
                    <img
                      src={item.thumbnail}
                      alt={item.name}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <Film size={18} className="text-faint" />
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-[12.5px] font-semibold text-text">
                      {item.name}
                    </span>
                    {item.output_subfolder && (
                      <span className="shrink-0 rounded bg-panel px-1.5 py-0.5 font-mono text-[9.5px] text-muted">
                        {item.output_subfolder}
                      </span>
                    )}
                    {item.missing_count > 0 && (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded bg-amber-400/15 px-1.5 py-0.5 text-[9.5px] font-medium text-amber-300">
                        <AlertTriangle size={10} />
                        {format(t.editorProjectsMissingBadge, item.missing_count)}
                      </span>
                    )}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-2 font-mono text-[10px] text-muted">
                    <span>
                      {item.segment_count} seg · {formatTimecode(item.total_duration_s)}
                    </span>
                    <span className="inline-flex items-center gap-1 text-faint">
                      <Clock size={10} />
                      {fmtDate(item.updated_at)}
                    </span>
                    {item.project_filename && (
                      <span className="truncate text-faint">{item.project_filename}</span>
                    )}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  {item.source_kind === "draft" && (
                    <button
                      type="button"
                      disabled={busyId !== null}
                      onClick={(e) => void deleteDraft(item, e)}
                      title={t.delete}
                      className="rounded-lg border border-border p-1.5 text-muted transition-colors hover:border-danger/50 hover:text-danger disabled:opacity-40"
                    >
                      <Trash2 size={12} />
                    </button>
                  )}
                  <span className="rounded-lg border border-accent/50 bg-accent/15 px-2.5 py-1 text-[11px] font-semibold text-accent-hover">
                    {busyId === item.project_id ? "…" : t.editorOpenProject}
                  </span>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
