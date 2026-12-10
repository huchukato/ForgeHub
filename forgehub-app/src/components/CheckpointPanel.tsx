import { ChevronLeft, Folder, FolderOpen, RefreshCw, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import type { ForgeHubClient } from "../api";
import { Button, Label, TextInput } from "./ui";

interface CkptEntry {
  name: string;
  size: number;
}

interface RepoItem {
  type: string;
  path: string;
  size?: number;
}

const fmtSize = (b: number) =>
  b > 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${(b / 1e6).toFixed(0)} MB`;

export default function CheckpointPanel({
  client,
  workflowId,
  value,
  onChange,
  onError,
}: {
  client: ForgeHubClient;
  workflowId: string;
  value: string;
  onChange: (v: string) => void;
  onError: (msg: string) => void;
}) {
  const [files, setFiles] = useState<CkptEntry[] | null>(null);
  const [repoItems, setRepoItems] = useState<RepoItem[] | null>(null);
  const [repoPath, setRepoPath] = useState("checkpoints");
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState("");

  const refresh = useCallback(async () => {
    setBusy("list");
    try {
      const res = await client.ckptOp<{ checkpoints?: CkptEntry[] }>(workflowId, { op: "ckpt_list" });
      setFiles(res.checkpoints ?? []);
    } catch (e) {
      onError(String(e));
    } finally {
      setBusy("");
    }
  }, [client, workflowId, onError]);

  useEffect(() => {
    if (files === null && !busy) void refresh();
  }, [files, busy, refresh]);

  const download = async (u: string) => {
    if (!u.trim()) return;
    setBusy("download");
    try {
      await client.ckptOp(workflowId, { op: "ckpt_download", url: u.trim() });
      setUrl("");
      setRepoItems(null);
      await refresh();
    } catch (e) {
      onError(String(e));
    } finally {
      setBusy("");
    }
  };

  const browseRepo = async (path: string) => {
    setBusy("repo");
    try {
      const res = await client.ckptOp<{ items?: RepoItem[] }>(workflowId, { op: "ckpt_repo", path });
      const items = res.items ?? [];
      setRepoItems(items);
      setRepoPath(path);
    } catch (e) {
      onError(String(e));
    } finally {
      setBusy("");
    }
  };

  const remove = async (name: string) => {
    setBusy(`del:${name}`);
    try {
      await client.ckptOp(workflowId, { op: "ckpt_delete", name });
      if (value === name) onChange("");
      await refresh();
    } catch (e) {
      onError(String(e));
    } finally {
      setBusy("");
    }
  };

  const dirs = (repoItems ?? []).filter((i) => i.type === "directory" || i.type === "dir");
  const repoFiles = (repoItems ?? []).filter((i) => i.type === "file");

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <Label>{`Checkpoint${files ? ` (${files.length} on volume)` : ""}`}</Label>
        <div className="flex items-center gap-1.5">
          <Button variant="ghost" onClick={() => void browseRepo("checkpoints")} disabled={!!busy} title="Browse huchukato/garage checkpoints">
            <FolderOpen size={13} />
          </Button>
          <Button variant="ghost" onClick={() => void refresh()} disabled={!!busy} title="Refresh list">
            <RefreshCw size={13} className={busy === "list" ? "animate-spin" : ""} />
          </Button>
        </div>
      </div>

      {files === null ? (
        <p className="text-[11px] text-muted">Loading…</p>
      ) : files.length === 0 ? (
        <p className="text-[11px] text-muted">No checkpoints on the volume yet — add one below.</p>
      ) : (
        <div className="space-y-1.5">
          {files.map((f) => {
            const sel = value === f.name;
            return (
              <button
                key={f.name}
                type="button"
                onClick={() => onChange(sel ? "" : f.name)}
                className={`flex w-full items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left transition-colors ${
                  sel ? "border-accent/50 bg-accent/8" : "border-border bg-bg-elev/40"
                }`}
              >
                <span className={`h-2 w-2 shrink-0 rounded-full ${sel ? "bg-accent" : "bg-border"}`} />
                <span className="min-w-0 flex-1 truncate text-[12px] text-text" title={f.name}>
                  {f.name}
                </span>
                <span className="shrink-0 text-[10px] text-muted">{fmtSize(f.size)}</span>
                <span
                  role="button"
                  tabIndex={-1}
                  onClick={(e) => {
                    e.stopPropagation();
                    void remove(f.name);
                  }}
                  title="Delete from volume"
                  className={`shrink-0 text-muted transition-colors hover:text-red-400 ${busy ? "opacity-40" : ""}`}
                >
                  <Trash2 size={12} />
                </span>
              </button>
            );
          })}
        </div>
      )}
      {value && <p className="text-[10px] text-muted">Selected: {value} — overrides the workflow default.</p>}

      <div className="flex gap-2">
        <TextInput
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="HuggingFace URL or repo/file id…"
          onKeyDown={(e) => e.key === "Enter" && void download(url)}
        />
        <Button onClick={() => void download(url)} disabled={!!busy || !url.trim()}>
          {busy === "download" ? "…" : "Add"}
        </Button>
      </div>

      {repoItems && (
        <div className="max-h-44 space-y-1 overflow-y-auto rounded-lg border border-border bg-bg-elev/30 p-2">
          {repoPath !== "checkpoints" && (
            <button
              type="button"
              disabled={!!busy}
              onClick={() => void browseRepo(repoPath.split("/").slice(0, -1).join("/") || "checkpoints")}
              className="flex w-full items-center gap-1.5 rounded px-1.5 py-1 text-left text-[11px] text-muted transition-colors hover:bg-panel-hover"
            >
              <ChevronLeft size={11} /> {repoPath}
            </button>
          )}
          {dirs.map((i) => (
            <button
              key={i.path}
              type="button"
              disabled={!!busy}
              onClick={() => void browseRepo(i.path)}
              className="flex w-full items-center gap-1.5 rounded px-1.5 py-1 text-left text-[11px] text-text transition-colors hover:bg-panel-hover"
            >
              <Folder size={11} className="shrink-0 text-muted" />
              <span className="truncate">{i.path.split("/").pop()}</span>
            </button>
          ))}
          {repoFiles.map((i) => (
            <button
              key={i.path}
              type="button"
              disabled={!!busy}
              onClick={() => void download(`https://huggingface.co/huchukato/garage/resolve/main/${i.path}`)}
              title={`Download ${i.path}`}
              className="flex w-full items-center justify-between gap-2 rounded px-1.5 py-1 text-left text-[11px] text-text transition-colors hover:bg-panel-hover"
            >
              <span className="truncate">{i.path.split("/").pop()}</span>
              <span className="shrink-0 text-muted">{i.size ? fmtSize(i.size) : ""}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
