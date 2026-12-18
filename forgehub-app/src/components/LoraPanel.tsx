import { ChevronDown, ChevronRight, RefreshCw, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import type { ForgeHubClient } from "../api";
import { Button, Label, TextInput } from "./ui";

export interface LoraPick {
  name: string;
  weight: number;
}

interface LoraEntry {
  name: string;
  size: number;
}

const fmtSize = (b: number) =>
  b > 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${(b / 1e6).toFixed(0)} MB`;

export default function LoraPanel({
  client,
  workflowId,
  value,
  onChange,
  onError,
}: {
  client: ForgeHubClient;
  workflowId: string;
  value: LoraPick[];
  onChange: (v: LoraPick[]) => void;
  onError: (msg: string) => void;
}) {
  const [files, setFiles] = useState<LoraEntry[] | null>(null);
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState("");
  const [open, setOpen] = useState(false);

  const refresh = useCallback(async () => {
    setBusy("list");
    try {
      const res = await client.loraOp<{ loras?: LoraEntry[] }>(workflowId, { op: "lora_list" });
      setFiles(res.loras ?? []);
    } catch (e) {
      onError(String(e));
    } finally {
      setBusy("");
    }
  }, [client, workflowId, onError]);

  useEffect(() => {
    if (open && files === null && !busy) void refresh();
  }, [open, files, busy, refresh]);

  const toggle = (name: string) =>
    onChange(
      value.some((l) => l.name === name)
        ? value.filter((l) => l.name !== name)
        : [...value, { name, weight: 1 }],
    );

  const setWeight = (name: string, w: number) =>
    onChange(value.map((l) => (l.name === name ? { ...l, weight: w } : l)));

  const download = async (u: string) => {
    if (!u.trim()) return;
    setBusy("download");
    try {
      await client.loraOp(workflowId, { op: "lora_download", url: u.trim() });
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
      await client.loraOp(workflowId, { op: "lora_delete", name });
      onChange(value.filter((l) => l.name !== name));
      await refresh();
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
          <Label>{`LoRA${files ? ` (${files.length} on volume)` : ""}`}</Label>
        </button>
        {open && (
          <Button variant="ghost" onClick={() => void refresh()} disabled={!!busy} title="Refresh list">
            <RefreshCw size={13} className={busy === "list" ? "animate-spin" : ""} />
          </Button>
        )}
      </div>

      {!open ? (
        <p className="truncate text-[11px] text-muted" title={value.map((l) => l.name).join(", ")}>
          {value.length ? (
            <>Selected: <span className="text-text">{value.map((l) => l.name).join(", ")}</span></>
          ) : (
            "None"
          )}
        </p>
      ) : files === null ? (
        <p className="text-[11px] text-muted">Loading…</p>
      ) : (
        <>
          {files.length === 0 ? (
            <p className="text-[11px] text-muted">No LoRAs on the volume yet — add one below.</p>
          ) : (
            <div className="space-y-1.5">
              {files.map((f) => {
                const sel = value.find((l) => l.name === f.name);
                return (
                  <div
                    key={f.name}
                    onClick={() => toggle(f.name)}
                    className={`flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1.5 transition-colors ${
                      sel ? "border-accent/50 bg-accent/8" : "border-border bg-bg-elev/40"
                    }`}
                  >
                    <span className={`h-2 w-2 shrink-0 rounded-full ${sel ? "bg-accent" : "bg-border"}`} />
                    <span className="min-w-0 flex-1 truncate text-[12px] text-text" title={f.name}>
                      {f.name}
                    </span>
                    <span className="shrink-0 text-[10px] text-muted">{fmtSize(f.size)}</span>
                    {sel && (
                      <input
                        type="number"
                        min={0}
                        max={2}
                        step={0.05}
                        value={sel.weight}
                        onChange={(e) => setWeight(f.name, Number(e.target.value))}
                        onClick={(e) => e.stopPropagation()}
                        title="LoRA weight"
                        className="w-14 rounded-md border border-border bg-panel px-1.5 py-0.5 text-[11px] text-text"
                      />
                    )}
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); void remove(f.name); }}
                      disabled={!!busy}
                      title="Delete from volume"
                      className="shrink-0 text-muted transition-colors hover:text-red-400 disabled:opacity-40"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                );
              })}
            </div>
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
