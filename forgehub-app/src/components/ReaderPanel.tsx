import { useCallback, useEffect, useRef, useState } from "react";
import { BookOpen, Loader2, Pause, Play, Save, SkipBack, SkipForward, Square } from "lucide-react";
import type { ForgeHubClient } from "../api";
import { useT } from "../i18n";

interface BookSegment {
  index: number;
  chapter_index: number;
  chapter_title: string;
  text: string;
  chars: number;
}

interface Book {
  title: string;
  segments: BookSegment[];
}

type SegState = "idle" | "generating" | "ready" | "error";

const WORKFLOW_ID = "audiobook-tts";
const VOICES = [
  "narratore",
  "francesco_pannofino",
  "riccardo_ricobello",
  "alba_rohrwacher",
  "gianandrea_muie",
  "michele_maggiore",
  "gigi_proietti",
];

const VOICES_URL =
  "https://huggingface.co/api/models/huchukato/garage/tree/main/voices/chatterbox";

const KOKORO_VOICES: [string, string][] = [
  ["im_nicola", "Nicola · IT"],
  ["if_sara", "Sara · IT"],
  ["am_adam", "Adam · EN"],
  ["af_heart", "Heart · EN"],
  ["af_nova", "Nova · EN"],
  ["bm_george", "George · EN-GB"],
  ["bf_emma", "Emma · EN-GB"],
];

const LANGUAGES = ["it", "en", "es", "fr", "de", "pt", "ru", "ja", "zh", "ko"];

const pretty = (slug: string) =>
  slug.split("_").map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w)).join(" ");

interface SegStatus {
  state: SegState;
  filename?: string;
  url?: string;
}

export default function ReaderPanel({
  client,
  onError,
}: {
  client: ForgeHubClient;
  onError: (e: string) => void;
}) {
  const t = useT();
  const [book, setBook] = useState<Book | null>(null);
  const [parsing, setParsing] = useState(false);
  const [voices, setVoices] = useState(VOICES);
  const [engine, setEngine] = useState("qwen3");
  const [voice, setVoice] = useState(VOICES[0]);
  const [language, setLanguage] = useState("it");
  const [speed, setSpeed] = useState(0.9);
  const [designInstruct, setDesignInstruct] = useState("");
  const [cloneUrl, setCloneUrl] = useState("");
  const [statuses, setStatuses] = useState<Record<number, SegStatus>>({});
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(-1);
  const [m4bUrl, setM4bUrl] = useState("");
  const [prog, setProg] = useState(0);
  const [dur, setDur] = useState(0);
  const [paused, setPaused] = useState(false);
  const [stitching, setStitching] = useState(false);
  const audioRef = useRef<HTMLAudioElement>(null);
  const stopRef = useRef(true);
  const runId = useRef(0);
  const playResolve = useRef<(() => void) | null>(null);
  const doneFiles = useRef(new Map<number, string>());
  const jobs = useRef(new Map<number, Promise<string>>());
  const promptIds = useRef(new Map<number, string>());

  useEffect(() => {
    fetch(VOICES_URL)
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then((entries: { path: string }[]) => {
        const names = entries
          .map((e) => e.path.split("/").pop() ?? "")
          .filter((n) => n.endsWith(".wav"))
          .map((n) => n.slice(0, -4));
        if (!names.length) return;
        names.sort();
        const i = names.indexOf(VOICES[0]);
        if (i > 0) names.unshift(names.splice(i, 1)[0]);
        setVoices(names);
      })
      .catch(() => {});
  }, []);

  const segState = (i: number): SegState => statuses[i]?.state ?? "idle";

  const parseBook = useCallback(
    async (input: File | string) => {
      setParsing(true);
      onError("");
      try {
        // In the Electron app we get the real filesystem path — the backend
        // parses it in place (this also handles uncompressed epub folders,
        // which Apple Books exports as "<title>.epub" directories).
        const localPath =
          typeof input === "string"
            ? input
            : (window as { forgehub?: { getPathForFile?: (f: File) => string } })
                .forgehub?.getPathForFile?.(input);
        let response: Response;
        if (localPath) {
          response = await fetch(
            client.abs(`/books/parse?path=${encodeURIComponent(localPath)}`),
            { method: "POST" },
          );
        } else {
          const form = new FormData();
          form.append("file", input as File);
          response = await fetch(client.abs("/books/parse"), {
            method: "POST",
            body: form,
          });
        }
        if (!response.ok) throw new Error(`${response.status}: ${await response.text()}`);
        const data = (await response.json()) as Book;
        setBook({ title: data.title, segments: data.segments });
        setStatuses({});
        doneFiles.current.clear();
        jobs.current.clear();
        setCurrent(-1);
        setM4bUrl("");
      } catch (e) {
        onError(String(e));
      } finally {
        setParsing(false);
      }
    },
    [client, onError],
  );

  const ensure = useCallback(
    (i: number, seg: BookSegment): Promise<string> => {
      const done = doneFiles.current.get(i);
      if (done) return Promise.resolve(done);
      const running = jobs.current.get(i);
      if (running) return running;
      const job = (async (): Promise<string> => {
        setStatuses((s) => ({ ...s, [i]: { state: "generating" } }));
        let promptId = "";
        try {
          const res = await client.executeWorkflow(WORKFLOW_ID, {
            text: seg.text,
            engine,
            voice,
            design_instruct: engine === "qwen3" ? designInstruct.trim() || undefined : undefined,
            clone_url: engine === "qwen3" ? cloneUrl.trim() || undefined : undefined,
            language,
            speed,
          });
          promptId = res.prompt_id;
          promptIds.current.set(i, promptId);
          for (;;) {
            await new Promise((r) => setTimeout(r, 2000));
            if (promptIds.current.get(i) !== promptId) return ""; // cancelled client-side
            const status = await client.getExecutionStatus(promptId);
            if (status.status === "success") {
              const out = status.outputs?.[0];
              const filename = out?.filename ?? "";
              const url = out?.url ?? "";
              doneFiles.current.set(i, url);
              promptIds.current.delete(i);
              setStatuses((s) => ({ ...s, [i]: { state: "ready", filename, url } }));
              return url;
            }
            if (status.status === "error" || status.status === "cancelled") {
              throw new Error(status.error || "generation failed");
            }
          }
        } catch (e) {
          if (promptIds.current.get(i) === promptId) {
            setStatuses((s) => ({ ...s, [i]: { state: "error" } }));
          }
          jobs.current.delete(i);
          promptIds.current.delete(i);
          throw e;
        }
      })();
      jobs.current.set(i, job);
      return job;
    },
    [client, voice, engine, language, speed, designInstruct, cloneUrl],
  );

  const playFile = useCallback(
    (url: string) =>
      new Promise<void>((resolve) => {
        const audio = audioRef.current;
        if (!audio) return resolve();
        const done = () => {
          if (playResolve.current === done) playResolve.current = null;
          resolve();
        };
        playResolve.current = done;
        audio.src = client.abs(url);
        audio.onended = done;
        audio.onerror = done;
        audio.play().catch(done);
      }),
    [client],
  );

  const startReading = useCallback(
    async (from: number) => {
      if (!book) return;
      const my = ++runId.current;
      const alive = () => !stopRef.current && runId.current === my;
      stopRef.current = false;
      setPlaying(true);
      let idx = from;
      while (alive() && idx < book.segments.length) {
        let filename: string;
        try {
          filename = await ensure(idx, book.segments[idx]);
        } catch (e) {
          onError(String(e));
          break;
        }
        if (!alive()) break;
        // Look-ahead: start the next segment while this one plays
        if (idx + 1 < book.segments.length) {
          ensure(idx + 1, book.segments[idx + 1]).catch((e) => onError(String(e)));
        }
        setCurrent(idx);
        await playFile(filename);
        idx += 1;
      }
      if (runId.current === my) {
        setPlaying(false);
        stopRef.current = true;
      }
    },
    [book, ensure, playFile, onError],
  );

  const cancelGenerating = useCallback(
    (except?: number) => {
      for (const [idx, pid] of promptIds.current) {
        if (idx === except) continue;
        promptIds.current.delete(idx);
        jobs.current.delete(idx);
        client.cancelExecution(pid).catch(() => {});
        setStatuses((s) => (s[idx]?.state === "generating" ? { ...s, [idx]: { state: "idle" } } : s));
      }
    },
    [client],
  );

  const stopReading = useCallback((cancel = true) => {
    runId.current += 1;
    stopRef.current = true;
    setPlaying(false);
    audioRef.current?.pause();
    playResolve.current?.();
    playResolve.current = null;
    if (cancel) cancelGenerating();
  }, [cancelGenerating]);

  const jumpTo = useCallback(
    (i: number) => {
      stopReading(false);
      cancelGenerating(i);
      setTimeout(() => startReading(i), 80);
    },
    [stopReading, cancelGenerating, startReading],
  );

  const togglePause = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) {
      setPaused(false);
      audio.play().catch(() => {});
    } else {
      setPaused(true);
      audio.pause();
    }
  }, []);

  const fmt = (s: number) => {
    if (!isFinite(s)) return "0:00";
    const m = Math.floor(s / 60);
    return `${m}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
  };

  const saveM4b = useCallback(async () => {
    if (!book) return;
    const ready = book.segments.filter((s) => segState(s.index) === "ready" && statuses[s.index]?.filename);
    if (!ready.length) return;
    setStitching(true);
    onError("");
    try {
      const response = await fetch(client.abs("/books/m4b"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          book_title: book.title,
          segments: ready.map((s) => ({
            filename: statuses[s.index]!.filename,
            chapter_title: s.chapter_title,
          })),
        }),
      });
      if (!response.ok) throw new Error(`${response.status}: ${await response.text()}`);
      const data = (await response.json()) as { url: string };
      setM4bUrl(client.abs(data.url));
    } catch (e) {
      onError(String(e));
    } finally {
      setStitching(false);
    }
  }, [book, statuses, client, onError]);

  const readyCount = book ? book.segments.filter((s) => segState(s.index) === "ready").length : 0;
  const genCount = book ? book.segments.filter((s) => segState(s.index) === "generating").length : 0;

  return (
    <div className="space-y-4">
      <audio
        ref={audioRef}
        className="hidden"
        onTimeUpdate={(e) => setProg(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => setDur(e.currentTarget.duration)}
        onPlay={() => setPaused(false)}
      />

      {!book && (
        <label
          className="flex cursor-pointer flex-col items-center gap-3 rounded-xl border border-dashed border-muted/40 bg-panel/40 px-6 py-14 text-center transition-colors hover:border-accent/60"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const f = e.dataTransfer.files?.[0];
            if (f) parseBook(f);
          }}
          onClick={async (e) => {
            const pickBook = (window as { forgehub?: { pickBook?: () => Promise<string> } })
              .forgehub?.pickBook;
            if (!pickBook) return; // browser: let the hidden input open
            e.preventDefault();
            const p = await pickBook();
            if (p) parseBook(p);
          }}
        >
          {parsing ? (
            <Loader2 className="animate-spin text-accent" size={28} />
          ) : (
            <BookOpen size={28} className="text-accent" />
          )}
          <span className="text-[13px] text-muted">{parsing ? t.readerParsing : t.readerDrop}</span>
          <span className="text-[11px] text-faint">EPUB · PDF · {t.readerFolder}</span>
          <input
            type="file"
            accept=".epub,.pdf"
            className="hidden"
            onChange={(e) => e.target.files?.[0] && parseBook(e.target.files[0])}
          />
        </label>
      )}

      {book && (
        <>
          <div className="rounded-xl border border-border bg-panel/60 px-4 py-3">
            <div className="flex items-center justify-between">
              <div className="min-w-0">
                <div className="truncate text-[14px] font-semibold text-text">{book.title}</div>
                <div className="text-[11px] text-faint">
                  {book.segments.length} {t.readerSegments} · {readyCount} {t.readerReady}
                  {genCount > 0 && ` · ${genCount} ${t.readerGenerating}`}
                </div>
              </div>
              <button
                className="rounded-lg border border-border px-3 py-1.5 text-[11px] text-muted hover:text-text"
                onClick={() => { setBook(null); stopReading(); }}
              >
                {t.readerChange}
              </button>
            </div>
            {(readyCount > 0 || genCount > 0) && (
              <div className="mt-2 h-1 overflow-hidden rounded-full bg-muted/20">
                <div
                  className="h-full rounded-full bg-accent transition-[width]"
                  style={{ width: `${(readyCount / book.segments.length) * 100}%` }}
                />
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-end gap-3 rounded-xl border border-border bg-panel/60 px-4 py-3">
            <label className="flex flex-col gap-1 text-[11px] text-faint">
              {t.readerEngine}
              <select
                className="rounded-lg border border-border bg-panel px-3 py-2 text-[12px] text-text"
                value={engine}
                onChange={(e) => {
                  const eng = e.target.value;
                  setEngine(eng);
                  setVoice(eng === "kokoro" ? KOKORO_VOICES[0][0] : voices[0]);
                }}
              >
                <option value="qwen3">Qwen3-TTS</option>
                <option value="kokoro">Kokoro-82M</option>
              </select>
            </label>
            <label className="flex flex-col gap-1 text-[11px] text-faint">
              {t.readerVoice}
              <select
                className="rounded-lg border border-border bg-panel px-3 py-2 text-[12px] text-text"
                value={voice}
                onChange={(e) => setVoice(e.target.value)}
              >
                {engine === "kokoro"
                  ? KOKORO_VOICES.map(([id, l]) => <option key={id} value={id}>{l}</option>)
                  : voices.map((v) => <option key={v} value={v}>{pretty(v)}</option>)}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-[11px] text-faint">
              {t.readerLanguage}
              <select
                className="rounded-lg border border-border bg-panel px-3 py-2 text-[12px] text-text"
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
              >
                {LANGUAGES.map((l) => <option key={l} value={l}>{l}</option>)}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-[11px] text-faint">
              {t.readerSpeed}
              <input
                type="number" min={0.5} max={2} step={0.1}
                className="w-20 rounded-lg border border-border bg-panel px-3 py-2 text-[12px] text-text"
                value={speed}
                onChange={(e) => setSpeed(parseFloat(e.target.value) || 1)}
              />
            </label>
            {engine === "qwen3" && (
              <>
                <label className="flex flex-1 min-w-[180px] flex-col gap-1 text-[11px] text-faint">
                  Descrivi la voce (opzionale)
                  <input
                    type="text"
                    placeholder="es. narratore maschile baritonale, calmo e lento"
                    className="rounded-lg border border-border bg-panel px-3 py-2 text-[12px] text-text"
                    value={designInstruct}
                    onChange={(e) => setDesignInstruct(e.target.value)}
                  />
                </label>
                <label className="flex flex-1 min-w-[180px] flex-col gap-1 text-[11px] text-faint">
                  Voice clone URL (opzionale)
                  <input
                    type="text"
                    placeholder="https://... — reference audio, sovrascrive voice"
                    className="rounded-lg border border-border bg-panel px-3 py-2 text-[12px] text-text"
                    value={cloneUrl}
                    onChange={(e) => setCloneUrl(e.target.value)}
                  />
                </label>
              </>
            )}
            <div className="ml-auto flex gap-2">
              {playing ? (
                <button className="flex items-center gap-2 rounded-lg border border-danger/50 px-4 py-2 text-[12px] text-danger" onClick={() => stopReading()}>
                  <Pause size={14} /> {t.readerPause}
                </button>
              ) : (
                <button
                  className="flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-[12px] font-semibold text-white disabled:opacity-50"
                  disabled={current >= book.segments.length - 1 && current >= 0 && !readyCount}
                  onClick={() => startReading(current >= 0 ? current : 0)}
                >
                  <Play size={14} /> {t.readerPlay}
                </button>
              )}
              <button
                className="flex items-center gap-2 rounded-lg border border-border px-4 py-2 text-[12px] text-muted hover:text-text disabled:opacity-40"
                disabled={!readyCount || stitching}
                onClick={saveM4b}
              >
                {stitching ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />} M4B
              </button>
            </div>
          </div>

          {current >= 0 && book.segments[current] && (
            <div className="flex items-center gap-3 rounded-xl border border-border bg-panel/60 px-4 py-2.5">
              <button
                className="text-muted hover:text-text disabled:opacity-30"
                disabled={current <= 0}
                onClick={() => jumpTo(current - 1)}
              >
                <SkipBack size={15} />
              </button>
              <button
                className="flex h-7 w-7 items-center justify-center rounded-full bg-accent text-white hover:opacity-90"
                onClick={togglePause}
              >
                {paused ? <Play size={13} className="ml-0.5" /> : <Pause size={13} />}
              </button>
              <button
                className="text-muted hover:text-text disabled:opacity-30"
                disabled={current >= book.segments.length - 1}
                onClick={() => jumpTo(current + 1)}
              >
                <SkipForward size={15} />
              </button>
              <div
                className="group relative h-1.5 flex-1 cursor-pointer rounded-full bg-muted/20"
                onClick={(e) => {
                  const audio = audioRef.current;
                  if (!audio || !dur) return;
                  const r = e.currentTarget.getBoundingClientRect();
                  audio.currentTime = ((e.clientX - r.left) / r.width) * dur;
                }}
              >
                <div
                  className="h-full rounded-full bg-accent transition-[width]"
                  style={{ width: `${dur ? Math.min(100, (prog / dur) * 100) : 0}%` }}
                />
              </div>
              <span className="w-20 shrink-0 text-right font-mono text-[11px] text-faint">
                {fmt(prog)} / {fmt(dur)}
              </span>
              <span className="hidden max-w-[220px] truncate text-[11px] text-muted lg:block">
                {book.segments[current].chapter_title}
              </span>
            </div>
          )}

          <div className="max-h-[420px] space-y-1 overflow-y-auto rounded-xl border border-border bg-panel/40 p-2">
            {book.segments.map((seg) => {
              const st = segState(seg.index);
              const isCurrent = seg.index === current;
              return (
                <button
                  key={seg.index}
                  onClick={() => jumpTo(seg.index)}
                  className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-[12px] transition-colors ${
                    isCurrent ? "bg-accent/15 text-text" : "text-muted hover:bg-panel hover:text-text"
                  }`}
                >
                  <span className="w-8 shrink-0 text-right text-[10px] text-faint">{seg.index + 1}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12px]">{seg.text.slice(0, 90)}…</span>
                    <span className="block truncate text-[10px] text-faint">{seg.chapter_title}</span>
                  </span>
                  <span className="w-16 shrink-0 text-right text-[10px] text-faint">{seg.chars} ch</span>
                  <span className="w-5 shrink-0">
                    {st === "ready" && "✓"}
                    {st === "generating" && <Loader2 size={13} className="animate-spin text-accent" />}
                    {st === "error" && <Square size={11} className="text-danger" />}
                  </span>
                </button>
              );
            })}
          </div>

          {m4bUrl && (
            <a
              href={m4bUrl}
              download
              className="flex items-center justify-center rounded-xl border border-accent/50 bg-accent/10 px-4 py-3 text-[13px] font-semibold text-accent"
            >
              ⬇ {book.title}.m4b — {t.readerDownload}
            </a>
          )}
        </>
      )}
    </div>
  );
}
