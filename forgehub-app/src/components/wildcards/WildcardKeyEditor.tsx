import clsx from "clsx";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  Code2,
  Copy,
  Edit3,
  FilePlus2,
  ListChecks,
  PauseCircle,
  PlayCircle,
  Plus,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type {
  ForgeHubClient,
  WildcardEntryDetail,
  WildcardItem,
  WildcardValidateResponse,
} from "../../api";
import { format, useT } from "../../i18n";
import { Badge, Button, TextInput } from "../ui";
import WildcardAiGenerator from "./WildcardAiGenerator";

const PAGE_SIZE = 100;

const SNIPPETS = [
  { label: "{a|b}", insert: "{option1|option2}" },
  { label: "{|opt}", insert: "{|, optional}" },
  { label: "{1-2$$, $$}", insert: "{1-2$$, $$opt1|opt2|opt3}" },
  { label: "2#__key__", insert: "2#__" },
];

interface Props {
  client: ForgeHubClient;
  entry: WildcardEntryDetail | null;
  allTokens: string[];
  isDraftNew?: boolean;
  onDirtyChange: (dirty: boolean) => void;
  onSaved: (entry: WildcardEntryDetail) => void;
  onDeleted: (key: string, restoredBase: boolean) => void;
  onRenamed: (entry: WildcardEntryDetail) => void;
  onForked: (entry: WildcardEntryDetail) => void;
  onInsertInPrompt?: (token: string) => void;
  onOpenLlmSettings?: () => void;
}

export default function WildcardKeyEditor({
  client,
  entry,
  allTokens,
  isDraftNew = false,
  onDirtyChange,
  onSaved,
  onDeleted,
  onRenamed,
  onForked,
  onInsertInPrompt,
  onOpenLlmSettings,
}: Props) {
  const t = useT();
  const [mode, setMode] = useState<"visual" | "code">("visual");
  const [items, setItems] = useState<WildcardItem[]>([]);
  const [savedSnapshot, setSavedSnapshot] = useState("");
  const [itemFilter, setItemFilter] = useState("");
  const [page, setPage] = useState(0);

  const [codeContent, setCodeContent] = useState("");
  const [codeRelPath, setCodeRelPath] = useState("");
  const [codeSnapshot, setCodeSnapshot] = useState("");
  const [codeFormat, setCodeFormat] = useState<"yaml" | "txt">("yaml");
  const [codeLoading, setCodeLoading] = useState(false);

  const [validation, setValidation] = useState<WildcardValidateResponse | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedToast, setSavedToast] = useState(false);
  const [copiedToken, setCopiedToken] = useState(false);

  const [showPaste, setShowPaste] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [showAi, setShowAi] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState("");

  // Track focused item index & caret for snippet / __ autocomplete insertion
  const [focusedIdx, setFocusedIdx] = useState<number | null>(null);
  const [acHits, setAcHits] = useState<string[]>([]);
  const [acAnchor, setAcAnchor] = useState<{ idx: number; start: number; end: number } | null>(null);
  const inputRefs = useRef<Record<number, HTMLInputElement | HTMLTextAreaElement | null>>({});

  useEffect(() => {
    if (!entry) {
      setItems([]);
      setSavedSnapshot("");
      setCodeContent("");
      setCodeSnapshot("");
      onDirtyChange(false);
      return;
    }
    const initial = entry.items.map((it) => ({ text: it.text, weight: it.weight ?? 1 }));
    setItems(initial);
    setSavedSnapshot(isDraftNew ? "__NEW_DRAFT__" : JSON.stringify(initial));
    setItemFilter("");
    setPage(0);
    setMode("visual");
    setValidation(null);
    setError(null);
    setShowPaste(false);
    setShowAi(false);
    setRenaming(false);
    setRenameValue(entry.key);
    setAcHits([]);
    setAcAnchor(null);
  }, [entry?.key, entry?.source, isDraftNew]);

  const visualDirty = Boolean(entry) && JSON.stringify(items) !== savedSnapshot;
  const codeDirty = Boolean(entry && mode === "code" && !entry.readonly) && codeContent !== codeSnapshot;
  const isDirty = mode === "visual" ? visualDirty : codeDirty;

  useEffect(() => {
    onDirtyChange(isDirty);
  }, [isDirty, onDirtyChange]);

  // Load raw file when switching to Code mode
  useEffect(() => {
    if (!entry || mode !== "code" || isDraftNew) return;
    let cancelled = false;
    setCodeLoading(true);
    setError(null);
    client
      .getWildcardFile({ key: entry.key })
      .then((res) => {
        if (cancelled) return;
        setCodeContent(res.content);
        setCodeSnapshot(res.content);
        setCodeRelPath(res.rel_path);
        setCodeFormat(res.format === "txt" ? "txt" : "yaml");
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (!cancelled) setCodeLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [client, entry?.key, entry?.source, mode, isDraftNew]);

  // Debounced validation
  useEffect(() => {
    if (!entry || entry.readonly) {
      setValidation(null);
      return;
    }
    const timer = window.setTimeout(() => {
      if (mode === "visual") {
        if (!items.some((i) => i.text.trim())) {
          setValidation(null);
          return;
        }
        client
          .validateWildcards({ mode: "items", items, key: entry.key })
          .then(setValidation)
          .catch(() => {});
      } else if (codeContent.trim()) {
        client
          .validateWildcards({ mode: codeFormat, content: codeContent, key: entry.key })
          .then(setValidation)
          .catch(() => {});
      }
    }, 350);
    return () => window.clearTimeout(timer);
  }, [client, entry?.key, entry?.readonly, mode, items, codeContent, codeFormat]);

  const filteredIndices = useMemo(() => {
    const q = itemFilter.trim().toLowerCase();
    const out: number[] = [];
    for (let i = 0; i < items.length; i += 1) {
      if (!q || items[i].text.toLowerCase().includes(q)) out.push(i);
    }
    return out;
  }, [items, itemFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredIndices.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const pageIndices = filteredIndices.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);

  if (!entry) {
    return (
      <div className="flex flex-1 items-center justify-center p-8 text-center text-[13px] text-faint">
        {t.wildcardsNoSelection}
      </div>
    );
  }

  const readonly = entry.readonly && !isDraftNew;

  const updateItemText = (idx: number, nextText: string, cursorPos?: number | null) => {
    setItems((prev) => prev.map((it, i) => (i === idx ? { ...it, text: nextText } : it)));
    const cursor = cursorPos ?? nextText.length;
    const before = nextText.slice(0, cursor);
    const m = before.match(/__([\w.\-/\\]*)$/);
    if (m) {
      const q = m[1].toLowerCase();
      const hits = allTokens
        .filter((tok) => !q || tok.toLowerCase().includes(q))
        .slice(0, 8);
      setAcHits(hits);
      setAcAnchor({ idx, start: cursor - m[0].length, end: cursor });
    } else {
      setAcHits([]);
      setAcAnchor(null);
    }
  };

  const acceptAutocomplete = (tok: string) => {
    if (!acAnchor) return;
    const { idx, start, end } = acAnchor;
    const cur = items[idx]?.text ?? "";
    const next = cur.slice(0, start) + tok + cur.slice(end);
    setItems((prev) => prev.map((it, i) => (i === idx ? { ...it, text: next } : it)));
    setAcHits([]);
    setAcAnchor(null);
    requestAnimationFrame(() => {
      const el = inputRefs.current[idx];
      if (el) {
        el.focus();
        el.setSelectionRange(start + tok.length, start + tok.length);
      }
    });
  };

  const insertSnippet = (snippet: string) => {
    if (readonly) return;
    const idx = focusedIdx !== null && focusedIdx < items.length ? focusedIdx : items.length - 1;
    if (idx < 0) {
      setItems([{ text: snippet, weight: 1.0 }]);
      setFocusedIdx(0);
      return;
    }
    const el = inputRefs.current[idx];
    const cur = items[idx].text;
    const start = el?.selectionStart ?? cur.length;
    const end = el?.selectionEnd ?? cur.length;
    const next = cur.slice(0, start) + snippet + cur.slice(end);
    setItems((prev) => prev.map((it, i) => (i === idx ? { ...it, text: next } : it)));
    requestAnimationFrame(() => {
      const targetEl = inputRefs.current[idx];
      if (targetEl) {
        targetEl.focus();
        targetEl.setSelectionRange(start + snippet.length, start + snippet.length);
      }
    });
  };

  const handleSaveVisual = async () => {
    if (readonly) return;
    setSaving(true);
    setError(null);
    try {
      const saved = await client.saveWildcardEntry({ key: entry.key, items });
      setSavedSnapshot(JSON.stringify(saved.items.map((it) => ({ text: it.text, weight: it.weight ?? 1 }))));
      setSavedToast(true);
      window.setTimeout(() => setSavedToast(false), 1800);
      onSaved(saved);
    } catch (err) {
      setError(err instanceof Error ? err.message.replace(/^\d+:\s*/, "") : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleSaveCode = async () => {
    if (readonly || !codeRelPath) return;
    setSaving(true);
    setError(null);
    try {
      await client.saveWildcardFile(codeRelPath, codeContent);
      setCodeSnapshot(codeContent);
      const refreshed = await client.getWildcardEntry(entry.key);
      setSavedToast(true);
      window.setTimeout(() => setSavedToast(false), 1800);
      onSaved(refreshed);
    } catch (err) {
      setError(err instanceof Error ? err.message.replace(/^\d+:\s*/, "") : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleFork = async (asClone: boolean) => {
    setError(null);
    let targetKey: string | undefined;
    if (asClone) {
      const suggested = entry.key.startsWith("custom/") ? `${entry.key}_copy` : `custom/${entry.key}`;
      const chosen = window.prompt(t.wildcardsKeyLabel, suggested);
      if (!chosen || !chosen.trim()) return;
      targetKey = chosen.trim();
    }
    try {
      const forked = await client.forkWildcardEntry(entry.key, targetKey);
      onForked(forked);
    } catch (err) {
      setError(err instanceof Error ? err.message.replace(/^\d+:\s*/, "") : String(err));
    }
  };

  const handleDelete = async () => {
    const msg = entry.overridden
      ? format(t.wildcardsConfirmRestore, entry.key)
      : format(t.wildcardsConfirmDelete, entry.key);
    if (!window.confirm(msg)) return;
    try {
      const res = await client.deleteWildcardEntry(entry.key);
      onDeleted(entry.key, res.restored_base);
    } catch (err) {
      setError(err instanceof Error ? err.message.replace(/^\d+:\s*/, "") : String(err));
    }
  };

  const handleRename = async () => {
    const nextKey = renameValue.trim();
    if (!nextKey || nextKey === entry.key) {
      setRenaming(false);
      return;
    }
    try {
      const res = await client.renameWildcardEntry(entry.key, nextKey);
      setRenaming(false);
      onRenamed(res.entry);
    } catch (err) {
      setError(err instanceof Error ? err.message.replace(/^\d+:\s*/, "") : String(err));
    }
  };

  const handleDeduplicate = () => {
    const seen = new Set<string>();
    const deduped: WildcardItem[] = [];
    for (const it of items) {
      const norm = it.text.trim();
      if (!norm || seen.has(norm)) continue;
      seen.add(norm);
      deduped.push(it);
    }
    setItems(deduped);
  };

  const handleSort = () => {
    setItems((prev) => [...prev].sort((a, b) => a.text.localeCompare(b.text)));
  };

  return (
    <div
      className="flex min-w-[300px] flex-1 flex-col bg-panel/30"
      onKeyDown={(e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
          e.preventDefault();
          if (!readonly) {
            if (mode === "visual") void handleSaveVisual();
            else void handleSaveCode();
          }
        }
      }}
    >
      {/* Top header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-panel/70 px-4 py-3">
        <div className="min-w-0 flex-1">
          {renaming ? (
            <div className="flex items-center gap-1.5">
              <TextInput
                value={renameValue}
                onChange={(e) => setRenameValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void handleRename();
                  if (e.key === "Escape") setRenaming(false);
                }}
                className="max-w-xs !py-1 font-mono !text-[12px]"
              />
              <Button type="button" onClick={() => void handleRename()} className="!px-2.5 !py-1 !text-[11px]">
                OK
              </Button>
              <Button type="button" variant="ghost" onClick={() => setRenaming(false)} className="!px-2 !py-1 !text-[11px]">
                {t.cancel}
              </Button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <span className="truncate font-mono text-[13.5px] font-bold text-text">{entry.token}</span>
              {isDraftNew ? (
                <Badge tone="accent">{t.wildcardsNew}</Badge>
              ) : entry.overridden ? (
                <Badge tone="warning">Override</Badge>
              ) : entry.source === "user" ? (
                <Badge tone="accent">{t.wildcardsFilterCustom}</Badge>
              ) : (
                <Badge tone="muted">{entry.source}</Badge>
              )}
              <span className="truncate font-mono text-[11px] text-faint">{entry.rel_file}</span>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {onInsertInPrompt && (
            <Button
              type="button"
              variant="primary"
              onClick={() => onInsertInPrompt(entry.token)}
              className="!px-2.5 !py-1.5 !text-[11.5px]"
            >
              {t.wildcardsInsertPrompt}
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              void navigator.clipboard.writeText(entry.token);
              setCopiedToken(true);
              window.setTimeout(() => setCopiedToken(false), 1200);
            }}
            className="flex items-center gap-1 !px-2.5 !py-1.5 !text-[11.5px]"
          >
            {copiedToken ? <Check size={12} className="text-success" /> : <Copy size={12} />}
            {copiedToken ? t.wildcardsTokenCopied : t.wildcardsCopyToken}
          </Button>
          {readonly ? (
            <>
              <Button
                type="button"
                variant="primary"
                onClick={() => void handleFork(false)}
                className="flex items-center gap-1 !px-2.5 !py-1.5 !text-[11.5px]"
              >
                <Edit3 size={12} />
                {t.wildcardsCustomizeOverride}
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => void handleFork(true)}
                className="flex items-center gap-1 !px-2.5 !py-1.5 !text-[11.5px]"
              >
                <FilePlus2 size={12} />
                {t.wildcardsCloneCustom}
              </Button>
            </>
          ) : !isDraftNew && (
            <>
              <Button
                type="button"
                variant="ghost"
                onClick={() => void handleFork(true)}
                className="flex items-center gap-1 !px-2.5 !py-1.5 !text-[11.5px]"
              >
                <FilePlus2 size={12} />
                {t.wildcardsCloneCustom}
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setRenameValue(entry.key);
                  setRenaming(true);
                }}
                className="!px-2.5 !py-1.5 !text-[11.5px]"
              >
                {t.wildcardsRename}
              </Button>
              <Button
                type="button"
                variant="danger"
                onClick={() => void handleDelete()}
                className="flex items-center gap-1 !px-2.5 !py-1.5 !text-[11.5px]"
              >
                {entry.overridden ? <RotateCcw size={12} /> : <Trash2 size={12} />}
                {entry.overridden ? t.wildcardsRestoreDefault : t.wildcardsDelete}
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Notices */}
      {readonly && (
        <div className="border-b border-border bg-bg-elev/80 px-4 py-2 text-[11.5px] text-muted">
          {t.wildcardsGarageNotice}
        </div>
      )}
      {entry.overridden && !isDraftNew && (
        <div className="border-b border-warning/30 bg-warning/10 px-4 py-1.5 text-[11.5px] text-warning">
          {format(t.wildcardsOverrideNotice, entry.base_items?.length ?? 0)}
        </div>
      )}

      {/* Mode Switcher + Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2">
        <div className="inline-flex rounded-lg border border-border bg-bg-elev p-0.5">
          <button
            type="button"
            onClick={() => setMode("visual")}
            className={clsx(
              "flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11.5px] font-semibold transition-colors",
              mode === "visual" ? "bg-accent/20 text-accent-hover" : "text-muted hover:text-text",
            )}
          >
            <ListChecks size={12} />
            {t.wildcardsModeVisual}
            <span className="font-mono text-[10px] opacity-75">({items.length})</span>
          </button>
          <button
            type="button"
            disabled={isDraftNew}
            onClick={() => setMode("code")}
            className={clsx(
              "flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11.5px] font-semibold transition-colors disabled:opacity-40",
              mode === "code" ? "bg-accent/20 text-accent-hover" : "text-muted hover:text-text",
            )}
          >
            <Code2 size={12} />
            {t.wildcardsModeCode}
          </button>
        </div>

        {mode === "visual" && !readonly && (
          <div className="flex flex-wrap items-center gap-1.5">
            {SNIPPETS.map((sn) => (
              <button
                key={sn.label}
                type="button"
                onClick={() => insertSnippet(sn.insert)}
                className="rounded border border-border bg-bg-elev px-2 py-0.5 font-mono text-[10.5px] text-muted transition-colors hover:border-accent/50 hover:text-text"
              >
                {sn.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                setItems((prev) => [...prev, { text: "", weight: 1.0 }]);
                setPage(Math.max(0, Math.ceil((items.length + 1) / PAGE_SIZE) - 1));
                setFocusedIdx(items.length);
              }}
              className="flex items-center gap-1 rounded-md border border-border bg-panel px-2 py-1 text-[11px] font-medium text-text hover:border-border-strong"
            >
              <Plus size={12} />
              {t.wildcardsAddItem}
            </button>
            <button
              type="button"
              onClick={() => setShowPaste((v) => !v)}
              className="rounded-md border border-border bg-panel px-2 py-1 text-[11px] text-muted hover:text-text"
            >
              {t.wildcardsPasteList}
            </button>
            <button
              type="button"
              onClick={handleDeduplicate}
              className="rounded-md border border-border bg-panel px-2 py-1 text-[11px] text-muted hover:text-text"
            >
              {t.wildcardsDeduplicate}
            </button>
            <button
              type="button"
              onClick={handleSort}
              className="rounded-md border border-border bg-panel px-2 py-1 text-[11px] text-muted hover:text-text"
            >
              {t.wildcardsSortAZ}
            </button>
            <button
              type="button"
              onClick={() => setShowAi((v) => !v)}
              className={clsx(
                "flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors",
                showAi
                  ? "border-accent/60 bg-accent/20 text-accent-hover"
                  : "border-accent/30 bg-accent/10 text-accent-hover hover:bg-accent/20",
              )}
            >
              <Sparkles size={12} />
              {t.wildcardsAiGenerate}
            </button>
          </div>
        )}
      </div>

      {/* Main editor body */}
      <div className="flex-1 space-y-3 overflow-y-auto p-4">
        {showAi && !readonly && mode === "visual" && (
          <WildcardAiGenerator
            client={client}
            wildcardKey={entry.key}
            existingItems={items.map((i) => i.text)}
            onAddItems={(newItems) => setItems((prev) => [...prev, ...newItems])}
            onClose={() => setShowAi(false)}
            onOpenLlmSettings={onOpenLlmSettings}
          />
        )}

        {showPaste && !readonly && mode === "visual" && (
          <div className="space-y-2 rounded-xl border border-border bg-bg-elev p-3">
            <textarea
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder={t.wildcardsPastePlaceholder}
              rows={4}
              className="w-full rounded-lg border border-border bg-panel p-2 text-[12px] text-text outline-none focus:border-accent/60"
            />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setShowPaste(false)} className="!px-3 !py-1 !text-[11px]">
                {t.cancel}
              </Button>
              <Button
                type="button"
                onClick={() => {
                  const lines = pasteText
                    .split(/\r?\n/)
                    .map((s) => s.trim())
                    .filter((s) => s && !s.startsWith("#"));
                  if (lines.length) {
                    setItems((prev) => [...prev, ...lines.map((text) => ({ text, weight: 1.0 }))]);
                  }
                  setPasteText("");
                  setShowPaste(false);
                }}
                className="!px-3 !py-1 !text-[11px]"
              >
                {t.wildcardsPasteApply}
              </Button>
            </div>
          </div>
        )}

        {mode === "visual" ? (
          <>
            {items.length > 15 && (
              <div className="flex items-center justify-between gap-2">
                <TextInput
                  value={itemFilter}
                  onChange={(e) => {
                    setItemFilter(e.target.value);
                    setPage(0);
                  }}
                  placeholder={t.wildcardsFilterItems}
                  className="max-w-xs !py-1 !text-[12px]"
                />
                {totalPages > 1 && (
                  <div className="flex items-center gap-1.5 text-[11px] text-muted">
                    <button
                      type="button"
                      disabled={safePage <= 0}
                      onClick={() => setPage((p) => Math.max(0, p - 1))}
                      className="rounded border border-border bg-panel px-2 py-0.5 disabled:opacity-40"
                    >
                      ‹
                    </button>
                    <span className="font-mono">
                      {safePage + 1}/{totalPages} ({filteredIndices.length})
                    </span>
                    <button
                      type="button"
                      disabled={safePage >= totalPages - 1}
                      onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                      className="rounded border border-border bg-panel px-2 py-0.5 disabled:opacity-40"
                    >
                      ›
                    </button>
                  </div>
                )}
              </div>
            )}

            <div className="space-y-1.5">
              {pageIndices.map((idx) => {
                const it = items[idx];
                const isPaused = it.weight === 0;
                const isMultiline = it.text.includes("\n") || it.text.length > 140;
                const showAc = acAnchor?.idx === idx && acHits.length > 0 && !readonly;

                return (
                  <div
                    key={idx}
                    className={clsx(
                      "group relative flex items-start gap-1.5 rounded-lg border border-border bg-panel/80 p-1.5 transition-colors",
                      isPaused && "opacity-55",
                      !readonly && "focus-within:border-accent/60",
                    )}
                  >
                    <span className="mt-1.5 w-7 shrink-0 text-right font-mono text-[10px] text-faint">
                      {idx + 1}.
                    </span>

                    <div className="flex shrink-0 items-center gap-0.5 rounded-md border border-border bg-bg-elev px-1 py-0.5">
                      <input
                        type="number"
                        step="0.5"
                        min="0"
                        disabled={readonly}
                        value={it.weight}
                        onChange={(e) => {
                          const w = Math.max(0, parseFloat(e.target.value || "0") || 0);
                          setItems((prev) => prev.map((row, i) => (i === idx ? { ...row, weight: w } : row)));
                        }}
                        title="Weight (N::)"
                        className="w-10 bg-transparent text-right font-mono text-[11px] text-text outline-none disabled:opacity-60"
                      />
                      <span className="font-mono text-[10px] text-faint">x</span>
                      {!readonly && (
                        <button
                          type="button"
                          onClick={() =>
                            setItems((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, weight: row.weight === 0 ? 1 : 0 } : row)),
                            )
                          }
                          title={isPaused ? "Resume (1x)" : "Pause (0x)"}
                          className="ml-0.5 text-faint hover:text-accent"
                        >
                          {isPaused ? <PlayCircle size={12} /> : <PauseCircle size={12} />}
                        </button>
                      )}
                    </div>

                    <div className="relative min-w-0 flex-1">
                      {isMultiline ? (
                        <textarea
                          ref={(el) => { inputRefs.current[idx] = el; }}
                          readOnly={readonly}
                          value={it.text}
                          rows={Math.min(8, Math.max(2, it.text.split("\n").length))}
                          onFocus={() => setFocusedIdx(idx)}
                          onChange={(e) => updateItemText(idx, e.target.value, e.target.selectionStart)}
                          onBlur={() => window.setTimeout(() => { if (acAnchor?.idx === idx) setAcHits([]); }, 140)}
                          className="w-full resize-y rounded bg-transparent px-1.5 py-1 text-[12.5px] leading-relaxed text-text outline-none"
                        />
                      ) : (
                        <input
                          ref={(el) => { inputRefs.current[idx] = el; }}
                          type="text"
                          readOnly={readonly}
                          value={it.text}
                          onFocus={() => setFocusedIdx(idx)}
                          onChange={(e) => updateItemText(idx, e.target.value, e.target.selectionStart)}
                          onBlur={() => window.setTimeout(() => { if (acAnchor?.idx === idx) setAcHits([]); }, 140)}
                          className="w-full rounded bg-transparent px-1.5 py-1 text-[12.5px] text-text outline-none"
                        />
                      )}

                      {showAc && (
                        <div className="absolute left-0 top-full z-30 mt-1 max-h-44 w-full overflow-y-auto rounded-lg border border-border-strong bg-panel p-1 shadow-xl">
                          {acHits.map((tok) => (
                            <button
                              key={tok}
                              type="button"
                              onMouseDown={(e) => {
                                e.preventDefault();
                                acceptAutocomplete(tok);
                              }}
                              className="block w-full truncate rounded px-2 py-1 text-left font-mono text-[11.5px] text-text/90 hover:bg-accent/20 hover:text-accent-hover"
                            >
                              {tok}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    {!readonly && (
                      <div className="flex shrink-0 items-center gap-0.5 pt-1 opacity-60 transition-opacity group-hover:opacity-100">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() =>
                            setItems((prev) => {
                              const copy = [...prev];
                              [copy[idx - 1], copy[idx]] = [copy[idx], copy[idx - 1]];
                              return copy;
                            })
                          }
                          className="rounded p-1 text-muted hover:bg-panel-hover hover:text-text disabled:opacity-25"
                        >
                          <ArrowUp size={12} />
                        </button>
                        <button
                          type="button"
                          disabled={idx === items.length - 1}
                          onClick={() =>
                            setItems((prev) => {
                              const copy = [...prev];
                              [copy[idx + 1], copy[idx]] = [copy[idx], copy[idx + 1]];
                              return copy;
                            })
                          }
                          className="rounded p-1 text-muted hover:bg-panel-hover hover:text-text disabled:opacity-25"
                        >
                          <ArrowDown size={12} />
                        </button>
                        <button
                          type="button"
                          disabled={items.length <= 1}
                          onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                          className="rounded p-1 text-muted hover:bg-danger/15 hover:text-danger disabled:opacity-25"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        ) : (
          <div className="flex h-full flex-col gap-2">
            {codeLoading ? (
              <div className="p-4 text-[12px] text-muted">Loading…</div>
            ) : (
              <textarea
                readOnly={readonly}
                value={codeContent}
                onChange={(e) => setCodeContent(e.target.value)}
                spellCheck={false}
                className="min-h-[380px] flex-1 resize-none rounded-xl border border-border bg-bg-elev p-3 font-mono text-[12px] leading-relaxed text-text outline-none focus:border-accent/60"
              />
            )}
          </div>
        )}

        {/* Validation feedback */}
        {validation && (validation.errors.length > 0 || validation.warnings.length > 0) && (
          <div className="space-y-1 rounded-xl border border-warning/30 bg-warning/10 p-2.5 text-[11.5px]">
            {validation.errors.map((err, i) => (
              <div key={`e-${i}`} className="flex items-start gap-1.5 text-danger">
                <AlertTriangle size={13} className="mt-0.5 shrink-0" />
                <span>{err}</span>
              </div>
            ))}
            {validation.warnings.slice(0, 6).map((w, i) => (
              <div key={`w-${i}`} className="flex items-start gap-1.5 text-warning">
                <AlertTriangle size={13} className="mt-0.5 shrink-0" />
                <span>{w}</span>
              </div>
            ))}
          </div>
        )}

        {error && (
          <div className="rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-[12px] text-danger">
            {error}
          </div>
        )}
      </div>

      {/* Save footer */}
      {!readonly && (
        <div className="flex items-center justify-between border-t border-border bg-panel/70 px-4 py-2.5">
          <div className="text-[11.5px]">
            {savedToast ? (
              <span className="flex items-center gap-1 text-success">
                <Check size={13} /> {t.wildcardsSaved}
              </span>
            ) : isDirty ? (
              <span className="text-warning">{t.wildcardsUnsaved}</span>
            ) : (
              <span className="text-faint">{items.length} items</span>
            )}
          </div>
          <div className="flex items-center gap-2">
            {isDirty && !isDraftNew && (
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  if (mode === "visual") {
                    setItems(entry.items.map((it) => ({ text: it.text, weight: it.weight ?? 1 })));
                  } else {
                    setCodeContent(codeSnapshot);
                  }
                }}
                className="!px-3 !py-1.5 !text-[12px]"
              >
                {t.wildcardsDiscard}
              </Button>
            )}
            <Button
              type="button"
              disabled={saving || (mode === "code" && validation?.valid === false) || (!isDirty && !isDraftNew)}
              onClick={() => (mode === "visual" ? void handleSaveVisual() : void handleSaveCode())}
              className="flex items-center gap-1.5 !px-3.5 !py-1.5 !text-[12px]"
            >
              <Save size={13} />
              {t.wildcardsSave}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
