import { ChevronDown, ChevronRight, RefreshCw, Star, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import type { ForgeHubClient } from "../api";
import { Button, Label, TextInput } from "./ui";

interface CkptEntry {
  name: string;
  size: number;
}

const fmtSize = (b: number) =>
  b > 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${(b / 1e6).toFixed(0)} MB`;

export default function CheckpointPanel({
  client,
  workflowId,
  value,
  onChange,
  onError,
  title = "Checkpoint",
  opPrefix = "ckpt",
  listKey = "checkpoints",
  emptyLabel = "No checkpoints on the volume yet — add one below.",
}: {
  client: ForgeHubClient;
  workflowId: string;
  value: string;
  onChange: (v: string) => void;
  onError: (msg: string) => void;
  title?: string;
  opPrefix?: "ckpt" | "dm";
  listKey?: string;
  emptyLabel?: string;
}) {
  const runOp = opPrefix === "dm" ? client.dmOp.bind(client) : client.ckptOp.bind(client);
  const [files, setFiles] = useState<CkptEntry[] | null>(null);
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState("");
  const [open, setOpen] = useState(false);
  const [wfDefault, setWfDefault] = useState("");

  useEffect(() => {
    let cancelled = false;
    const key = opPrefix === "dm" ? "unet_name" : "ckpt_name";
    void client
      .getWorkflowRaw(workflowId)
      .then((w) => {
        if (cancelled) return;
        for (const node of Object.values(w)) {
          const inputs = (node as { inputs?: Record<string, unknown> }).inputs;
          const v = inputs?.[key];
          if (typeof v === "string" && v) {
            setWfDefault(v);
            return;
          }
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [client, workflowId, opPrefix]);

  const refresh = useCallback(async () => {
    setBusy("list");
    try {
      const res = await runOp<Record<string, CkptEntry[] | undefined>>(workflowId, { op: `${opPrefix}_list` });
      setFiles(res[listKey] ?? []);
    } catch (e) {
      onError(String(e));
    } finally {
      setBusy("");
    }
  }, [workflowId, listKey, runOp, onError]);

  useEffect(() => {
    if (open && files === null && !busy) void refresh();
  }, [open, files, busy, refresh]);

  const download = async (u: string) => {
    if (!u.trim()) return;
    setBusy("download");
    try {
      await runOp(workflowId, { op: `${opPrefix}_download`, url: u.trim() });
      setUrl("");
      await refresh();
    } catch (e) {
      onError(String(e));
    } finally {
      setBusy("");
    }
  };

  const remove = async (name: string) => {
    setBusy(`del:${name}`);
    try {
      await runOp(workflowId, { op: `${opPrefix}_delete`, name });
      if (value === name) onChange("");
      await refresh();
    } catch (e) {
      onError(String(e));
    } finally {
      setBusy("");
    }
  };

  const setDefault = async (name: string) => {
    setBusy(`def:${name}`);
    try {
      await client.setWorkflowModelDefault(
        workflowId,
        opPrefix === "dm" ? "unet_name" : "ckpt_name",
        name
      );
      setWfDefault(name);
    } catch (e) {
      onError(String(e));
    } finally {
      setBusy("");
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setOpen(!open)}
          className="flex items-center gap-1.5 text-left"
          title={open ? "Collapse" : "Expand"}
        >
          {open ? <ChevronDown size={13} className="text-muted" /> : <ChevronRight size={13} className="text-muted" />}
          <Label>{`${title}${files ? ` (${files.length} on volume)` : ""}`}</Label>
        </button>
        {open && (
          <Button variant="ghost" onClick={() => void refresh()} disabled={!!busy} title="Refresh list">
            <RefreshCw size={13} className={busy === "list" ? "animate-spin" : ""} />
          </Button>
        )}
      </div>

      {!open ? (
        <p className="truncate text-[11px] text-muted">
          {value ? (
            <>Selected: <span className="text-text">{value}</span></>
          ) : wfDefault ? (
            <>Default: <span className="text-text">{wfDefault}</span></>
          ) : (
            "Workflow default"
          )}
        </p>
      ) : files === null ? (
        <p className="text-[11px] text-muted">Loading…</p>
      ) : (
        <>
          {files.length === 0 ? (
            <p className="text-[11px] text-muted">{emptyLabel}</p>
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
                        if (!busy && f.name !== wfDefault) void setDefault(f.name);
                      }}
                      title={f.name === wfDefault ? "Workflow default" : "Set as workflow default"}
                      className={`shrink-0 transition-colors ${
                        f.name === wfDefault
                          ? "text-accent"
                          : `text-muted ${busy ? "opacity-40" : "hover:text-accent"}`
                      }`}
                    >
                      <Star size={12} fill={f.name === wfDefault ? "currentColor" : "none"} />
                    </span>
                    <span
                      role="button"
                      tabIndex={-1}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (!busy) void remove(f.name);
                      }}
                      title="Delete from volume"
                      className={`shrink-0 text-muted transition-colors ${busy ? "opacity-40" : "hover:text-red-400"}`}
                    >
                      <Trash2 size={12} />
                    </span>
                  </button>
                );
              })}
            </div>
          )}
          {value && (
            <p className="text-[10px] text-muted">
              Selected: {value} — overrides the workflow default{wfDefault ? ` (${wfDefault})` : ""}.
            </p>
          )}

          <div className="flex gap-2">
            <TextInput
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="HuggingFace / Civitai link or repo/file id…"
              onKeyDown={(e) => e.key === "Enter" && void download(url)}
            />
            <Button onClick={() => void download(url)} disabled={!!busy || !url.trim()}>
              {busy === "download" ? "…" : "Add"}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
