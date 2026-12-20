import { useMemo, useState } from "react";
import { Eye, Plus, Sparkles, Trash2 } from "lucide-react";
import type { ForgeHubClient } from "../api";
import { Button, TextArea, TextInput } from "./ui";

export interface NgShot {
  id: string;
  start: number;
  end: number;
  text: string;
  media?: unknown[];
  spoken?: unknown[];
  locked_fields?: string[];
  effect?: string;
}

const SHOT_FORMAT = "h3-director-shots";

function parseTime(token: string): number {
  const t = token.replace(/s$/, "");
  if (t.includes(":")) {
    const [m, s] = t.split(":", 2);
    return parseInt(m, 10) * 60 + parseFloat(s);
  }
  return parseFloat(t);
}

export function parseShotsDoc(value: string): { shots: NgShot[]; rest: Record<string, unknown> } {
  const t = (value || "").trim();
  if (!t) return { shots: [], rest: {} };
  if (t.startsWith("{")) {
    try {
      const d = JSON.parse(t);
      return { shots: Array.isArray(d.shots) ? d.shots : [], rest: d };
    } catch {
      return { shots: [], rest: {} };
    }
  }
  const shots: NgShot[] = [];
  const re = /^\s*((?:\d+:)?\d+(?:\.\d+)?)s?\s*(?:-|–|—|to)\s*((?:\d+:)?\d+(?:\.\d+)?)s?\s*:?\s*(.*)$/;
  let cur: NgShot | null = null;
  for (const line of t.split("\n")) {
    const m = line.match(re);
    if (m) {
      cur = { id: crypto.randomUUID(), start: parseTime(m[1]), end: parseTime(m[2]), text: m[3].trim(), media: [], spoken: [], locked_fields: [] };
      shots.push(cur);
    } else if (cur) {
      cur.text += "\n" + line;
    }
  }
  return { shots, rest: {} };
}

function writeShotsDoc(shots: NgShot[], rest: Record<string, unknown>): string {
  const doc: Record<string, unknown> = { ...rest, format: SHOT_FORMAT, schema_version: 1, shots };
  if (!shots.length && !String(doc.look ?? "").trim()) return "";
  return JSON.stringify(doc);
}

interface Props {
  client: ForgeHubClient;
  workflowId?: string;
  value: string;
  onChange: (v: string) => void;
  values: Record<string, unknown>;
  setValue: (key: string, v: unknown) => void;
  imageFiles: string[];
  onError: (msg: string) => void;
  onDirectorJob?: (id: string, active: boolean) => void;
}

export default function ShotsTimeline({ client, workflowId, value, onChange, values, setValue, imageFiles, onError, onDirectorJob }: Props) {
  const [selected, setSelected] = useState<number | null>(null);
  const [busy, setBusy] = useState<"" | "ai" | "plan">("");
  const [notes, setNotes] = useState<string[]>([]);
  const [rawOpen, setRawOpen] = useState(false);
  const [prompts, setPrompts] = useState<{ index: number; prompt: string; mode?: string; source?: string }[]>([]);
  const [chunks, setChunks] = useState<{ index: number; start_s: number; end_s: number }[]>([]);

  const secs = Math.max(1, Number(values["9:project_seconds"]) || 20);
  const { shots, rest } = useMemo(() => parseShotsDoc(value), [value]);
  const sorted = useMemo(() => [...shots].sort((a, b) => a.start - b.start), [shots]);

  const commit = (next: NgShot[]) => onChange(writeShotsDoc(next.sort((a, b) => a.start - b.start), rest));

  const update = (i: number, patch: Partial<NgShot>) => {
    const next = shots.map((s, j) => (j === i ? { ...s, ...patch } : s));
    commit(next);
  };

  const addShot = () => {
    const last = sorted.length ? Math.max(...sorted.map((s) => s.end)) : 0;
    commit([...shots, { id: crypto.randomUUID(), start: last, end: Math.min(last + 5, secs), text: "", media: [], spoken: [], locked_fields: [] }]);
    setSelected(shots.length);
  };

  const removeShot = (i: number) => {
    commit(shots.filter((_, j) => j !== i));
    setSelected(null);
  };

  const sizeMatch = /(\d+)x(\d+)/.exec(String(values["image_size"] ?? ""));

  const makePrompt = async () => {
    if (!workflowId) return;
    setBusy("ai");
    setNotes([]);
    const jobId = `director-ai-${Date.now()}`;
    onDirectorJob?.(jobId, true);
    try {
      const lines = (v: unknown) => String(v ?? "").split("\n").map((s) => s.trim()).filter(Boolean);
      const out = await client.directorOp<{ suggestion?: Record<string, unknown>; descriptions?: Record<string, string>; error?: string }>(workflowId, {
        op: "director_ai",
        images: imageFiles,
        context_names: lines(values["context_names"]),
        context_descriptions: lines(values["context_descriptions"]),
        idea: String(values["9:idea"] ?? ""),
        project_seconds: secs,
        width: sizeMatch ? parseInt(sizeMatch[1], 10) : 768,
        height: sizeMatch ? parseInt(sizeMatch[2], 10) : 1344,
        direction: String(values["direction"] ?? "auto"),
        speech: String(values["speech"] ?? "none"),
        language: String(values["language"] ?? "English"),
        preset: String(values["preset"] ?? ""),
      });
      if (out.error) throw new Error(out.error);
      const s = out.suggestion ?? {};
      const notes: string[] = [];
      let appliedDoc: string | null = null;
      if (typeof s.shots === "string" && s.shots.trim()) {
        let doc = s.shots;
        if (typeof s.look === "string" && s.look.trim()) {
          const { shots: sh, rest: r } = parseShotsDoc(doc);
          if (sh.length) doc = writeShotsDoc(sh, { ...r, look: s.look });
        }
        onChange(doc);
        appliedDoc = doc;
      } else if (Array.isArray(s.shots) && s.shots.length) {
        appliedDoc = writeShotsDoc(s.shots as NgShot[], typeof s.look === "string" && s.look.trim() ? { look: s.look } : {});
        onChange(appliedDoc);
      }
      if (typeof s.soundscape === "string" && s.soundscape) { setValue("9:soundscape", s.soundscape); notes.push("soundscape filled"); }
      if (typeof s.music === "string" && s.music) { setValue("9:music", s.music); notes.push("music filled"); }
      const descs = out.descriptions ?? {};
      let filledDescs: string[] | undefined;
      if (Object.keys(descs).length && !lines(values["context_descriptions"]).length) {
        const names = lines(values["context_names"]);
        filledDescs = imageFiles.map((_, i) => descs[names[i] ?? `ref${i + 1}`] ?? "");
        setValue("context_descriptions", filledDescs.join("\n"));
        notes.push("references analyzed");
      }
      if (Array.isArray(s.unknown_mentions) && s.unknown_mentions.length) notes.push(`unknown @mentions: ${(s.unknown_mentions as string[]).join(", ")}`);
      if (Array.isArray(s.unseen_pictures) && s.unseen_pictures.length) notes.push(`unseen pictures: ${(s.unseen_pictures as string[]).join(", ")}`);
      setNotes(notes.length ? notes : ["Plan applied."]);
      setSelected(null);
      try {
        await requestPlan({
          shots: appliedDoc ?? value,
          descriptions: filledDescs,
          soundscape: typeof s.soundscape === "string" && s.soundscape ? s.soundscape : undefined,
          music: typeof s.music === "string" && s.music ? s.music : undefined,
        });
      } catch { /* compiled prompts are a nicety — ignore */ }
    } catch (e) {
      onError(String(e));
    } finally {
      setBusy("");
      onDirectorJob?.(jobId, false);
    }
  };

  const requestPlan = async (p: { shots: string; descriptions?: string[]; soundscape?: string; music?: string }) => {
    const lines = (v: unknown) => String(v ?? "").split("\n").map((s: string) => s.trim()).filter(Boolean);
    const out = await client.directorOp<{
      shots?: { index: number; start_s: number; end_s: number; text: string }[];
      chunks?: { index: number; start_s: number; end_s: number }[];
      prompts?: { index: number; prompt: string; mode?: string; source?: string }[];
      issues?: { code: string; text: string; ref: string }[];
      error?: string;
    }>(workflowId!, {
      op: "director_plan",
      idea: String(values["9:idea"] ?? ""),
      shots: p.shots,
      context_names: lines(values["context_names"]),
      context_descriptions: p.descriptions ?? lines(values["context_descriptions"]),
      soundscape: p.soundscape ?? String(values["9:soundscape"] ?? ""),
      music: p.music ?? String(values["9:music"] ?? ""),
      project_seconds: secs,
      width: sizeMatch ? parseInt(sizeMatch[1], 10) : 768,
      height: sizeMatch ? parseInt(sizeMatch[2], 10) : 1344,
    });
    if (out.error) throw new Error(out.error);
    setChunks(out.chunks ?? []);
    setPrompts(out.prompts ?? []);
    return out;
  };

  const previewPlan = async () => {
    if (!workflowId) return;
    setBusy("plan");
    setNotes([]);
    const jobId = `director-plan-${Date.now()}`;
    onDirectorJob?.(jobId, true);
    try {
      const out = await requestPlan({ shots: value });
      const lines: string[] = [];
      if (out.chunks) lines.push(`${out.chunks.length} render part${out.chunks.length === 1 ? "" : "s"}: ${out.chunks.map((c) => `${c.start_s}–${c.end_s}s`).join(", ")}`);
      for (const i of out.issues ?? []) lines.push(`${i.code}${i.ref ? ` (${i.ref})` : ""}: ${i.text}`);
      setNotes(lines.length ? lines : ["Plan OK."]);
    } catch (e) {
      onError(String(e));
    } finally {
      setBusy("");
      onDirectorJob?.(jobId, false);
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={makePrompt} disabled={busy !== "" || !workflowId} title="AI plans the shots from the idea, pictures and duration — like the NG panel's Make H3 prompt">
          <Sparkles size={13} className="mr-1 inline" />
          {busy === "ai" ? "AI working…" : "Make H3 prompt"}
        </Button>
        <Button variant="ghost" onClick={previewPlan} disabled={busy !== "" || !workflowId} title="Preview the resolved shots and render parts (no AI, no render)">
          <Eye size={13} className="mr-1 inline" />
          {busy === "plan" ? "Checking…" : "Preview plan"}
        </Button>
        <Button variant="ghost" onClick={addShot} disabled={busy !== ""}>
          <Plus size={13} className="mr-1 inline" /> Add shot
        </Button>
        {shots.length > 0 && (
          <Button variant="ghost" onClick={() => { commit([]); setSelected(null); }} disabled={busy !== ""}>Clear</Button>
        )}
      </div>

      <TextInput
        value={String(rest.look ?? "")}
        onChange={(e) => onChange(writeShotsDoc(shots, { ...rest, look: e.target.value }))}
        placeholder="Look — the visual style every shot shares (the AI fills it, or write it)"
      />

      {(!value.trim().startsWith("{") || rawOpen) ? (
        <TextArea
          value={value}
          onChange={(e) => onChange(e.target.value)}
          rows={5}
          placeholder={"One shot per line — start-end: what happens\n0-8: @ref1 walks through the neon market\n8-16: close-up on her face\n(empty = a single shot covering the whole video from the idea)"}
        />
      ) : (
        <button onClick={() => setRawOpen(true)} className="self-start text-[11px] text-muted hover:text-text">
          ▸ Show raw shots JSON
        </button>
      )}

      {sorted.length > 0 && (
        <div className="flex w-full overflow-hidden rounded-lg border border-border">
          {sorted.map((s, i) => {
            const w = Math.max(3, ((s.end - s.start) / secs) * 100);
            const orig = shots.indexOf(s);
            return (
              <button
                key={s.id}
                onClick={() => setSelected(orig === selected ? null : orig)}
                className={`h-12 min-w-0 border-r border-border px-1 text-left text-[10px] leading-tight transition-colors last:border-r-0 ${
                  orig === selected ? "bg-accent/25 text-text" : "bg-bg-elev/60 text-muted hover:bg-accent/10 hover:text-text"
                }`}
                style={{ width: `${w}%` }}
                title={`${s.start}s–${s.end}s — ${s.text}`}
              >
                <div className="truncate font-semibold">#{i + 1} · {s.start}–{s.end}s</div>
                <div className="truncate">{s.text}</div>
              </button>
            );
          })}
        </div>
      )}

      {selected !== null && shots[selected] && (
        <div className="flex flex-col gap-2 rounded-lg border border-border bg-bg-elev/40 p-3">
          <div className="flex items-center gap-2 text-xs text-muted">
            <span>Shot {selected + 1}</span>
            <TextInput
              type="number" step="0.5" min="0" value={String(shots[selected].start)}
              onChange={(e) => update(selected, { start: parseFloat(e.target.value || "0") })}
              className="w-20" title="start (s)"
            />
            <span>–</span>
            <TextInput
              type="number" step="0.5" min="0" value={String(shots[selected].end)}
              onChange={(e) => update(selected, { end: parseFloat(e.target.value || "0") })}
              className="w-20" title="end (s)"
            />
            <span>s</span>
            <button onClick={() => removeShot(selected)} className="ml-auto rounded p-1 text-danger hover:bg-danger/10" title="Delete shot">
              <Trash2 size={14} />
            </button>
          </div>
          <TextArea
            value={shots[selected].text}
            onChange={(e) => update(selected, { text: e.target.value })}
            rows={3}
            placeholder="Shot prompt — what happens, camera, subject action…"
          />
        </div>
      )}

      {sorted.length === 0 && (
        <p className="text-[11px] text-muted">
          Empty = a single shot covering the whole project from the idea. Press Make H3 prompt for an AI-planned multi-shot timeline, or add shots by hand.
        </p>
      )}

      {prompts.length > 0 && (
        <div className="flex flex-col gap-1">
          {prompts.map((p) => {
            const c = chunks[p.index];
            return (
              <details key={p.index} className="rounded-lg border border-border bg-bg-elev/40 px-3 py-2">
                <summary className="cursor-pointer text-[11px] font-semibold text-muted">
                  Render part {p.index + 1}{c ? ` · ${c.start_s}–${c.end_s}s` : ""} — final MMH3 prompt{p.source && p.source !== "compiled" ? ` (${p.source})` : ""}
                </summary>
                <pre className="mt-2 whitespace-pre-wrap text-[11px] leading-relaxed text-text">{p.prompt}</pre>
              </details>
            );
          })}
        </div>
      )}

      {notes.length > 0 && (
        <ul className="list-inside list-disc text-[11px] text-muted">
          {notes.map((n, i) => <li key={i}>{n}</li>)}
        </ul>
      )}
    </div>
  );
}
