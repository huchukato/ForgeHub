import { Check, Loader2, Sparkles, X } from "lucide-react";
import { useState } from "react";
import type { ForgeHubClient, WildcardItem } from "../../api";
import { format, useT } from "../../i18n";
import { Button, Select, TextInput } from "../ui";

interface Props {
  client: ForgeHubClient;
  wildcardKey: string;
  existingItems: string[];
  onAddItems: (items: WildcardItem[]) => void;
  onClose: () => void;
  onOpenLlmSettings?: () => void;
}

export default function WildcardAiGenerator({
  client,
  wildcardKey,
  existingItems,
  onAddItems,
  onClose,
  onOpenLlmSettings,
}: Props) {
  const t = useT();
  const [instruction, setInstruction] = useState("");
  const [count, setCount] = useState(10);
  const [useSyntax, setUseSyntax] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needsLlm, setNeedsLlm] = useState(false);
  const [suggestions, setSuggestions] = useState<Array<{ text: string; checked: boolean }>>([]);

  const runGenerate = async () => {
    if (!instruction.trim()) return;
    setLoading(true);
    setError(null);
    setNeedsLlm(false);
    try {
      const res = await client.aiGenerateWildcards({
        instruction: instruction.trim(),
        key: wildcardKey,
        existing_items: existingItems,
        count,
        use_syntax: useSyntax,
      });
      setSuggestions(res.items.map((it) => ({ text: it.text, checked: true })));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.startsWith("503:")) {
        setNeedsLlm(true);
      } else {
        setError(msg.replace(/^\d+:\s*/, ""));
      }
    } finally {
      setLoading(false);
    }
  };

  const selectedCount = suggestions.filter((s) => s.checked).length;

  return (
    <div className="rounded-xl border border-accent/40 bg-accent/5 p-3">
      <div className="mb-2 flex items-center justify-between">
        <div className="flex items-center gap-1.5 text-[12px] font-semibold text-accent-hover">
          <Sparkles size={13} />
          {t.wildcardsAiTitle}
        </div>
        <button type="button" onClick={onClose} className="rounded p-1 text-muted hover:text-text">
          <X size={13} />
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <TextInput
          value={instruction}
          onChange={(e) => setInstruction(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !loading) void runGenerate();
          }}
          placeholder={t.wildcardsAiPromptPlaceholder}
          className="min-w-[240px] flex-1 !py-1.5 !text-[12px]"
        />
        <div className="w-24">
          <Select
            value={String(count)}
            onChange={(e) => setCount(Number(e.target.value))}
            aria-label={t.wildcardsAiCount}
            className="!py-1.5 !text-[12px]"
          >
            {[5, 10, 15, 20].map((n) => (
              <option key={n} value={n}>{n}</option>
            ))}
          </Select>
        </div>
        <Button
          type="button"
          onClick={() => void runGenerate()}
          disabled={loading || !instruction.trim()}
          className="!px-3 !py-1.5 !text-[12px]"
        >
          {loading ? <Loader2 size={13} className="animate-spin" /> : t.wildcardsAiRun}
        </Button>
      </div>

      <label className="mt-2 inline-flex cursor-pointer items-center gap-2 text-[11px] text-muted hover:text-text">
        <input
          type="checkbox"
          checked={useSyntax}
          onChange={(e) => setUseSyntax(e.target.checked)}
          className="h-3.5 w-3.5 rounded border-border-strong bg-panel accent-accent"
        />
        {t.wildcardsAiUseSyntax}
      </label>

      {needsLlm && (
        <div className="mt-2.5 flex items-center justify-between gap-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-[11.5px] text-warning">
          <span>{t.wildcardsAiNeedLlm}</span>
          {onOpenLlmSettings && (
            <button
              type="button"
              onClick={onOpenLlmSettings}
              className="shrink-0 rounded-md border border-warning/50 bg-warning/15 px-2.5 py-1 text-[11px] font-semibold hover:bg-warning/25"
            >
              {t.wildcardsAiOpenSettings}
            </button>
          )}
        </div>
      )}

      {error && (
        <div className="mt-2 rounded-lg border border-danger/30 bg-danger/10 px-3 py-1.5 text-[11.5px] text-danger">
          {error}
        </div>
      )}

      {suggestions.length > 0 && (
        <div className="mt-3 space-y-1.5">
          <div className="max-h-44 space-y-1 overflow-y-auto pr-1">
            {suggestions.map((s, idx) => (
              <label
                key={idx}
                className="flex cursor-pointer items-start gap-2 rounded-lg border border-border bg-panel px-2.5 py-1.5 text-[12px] hover:border-border-strong"
              >
                <input
                  type="checkbox"
                  checked={s.checked}
                  onChange={(e) =>
                    setSuggestions((prev) =>
                      prev.map((it, i) => (i === idx ? { ...it, checked: e.target.checked } : it)),
                    )
                  }
                  className="mt-0.5 h-3.5 w-3.5 rounded border-border-strong accent-accent"
                />
                <span className="flex-1 text-text/90">{s.text}</span>
              </label>
            ))}
          </div>
          <div className="flex items-center justify-between pt-1">
            <div className="flex gap-2 text-[11px]">
              <button
                type="button"
                onClick={() => setSuggestions((prev) => prev.map((it) => ({ ...it, checked: true })))}
                className="text-muted hover:text-text"
              >
                All
              </button>
              <button
                type="button"
                onClick={() => setSuggestions((prev) => prev.map((it) => ({ ...it, checked: false })))}
                className="text-muted hover:text-text"
              >
                None
              </button>
            </div>
            <Button
              type="button"
              disabled={selectedCount === 0}
              onClick={() => {
                onAddItems(
                  suggestions
                    .filter((s) => s.checked)
                    .map((s) => ({ text: s.text, weight: 1.0 })),
                );
                setSuggestions([]);
                onClose();
              }}
              className="flex items-center gap-1.5 !px-3 !py-1 !text-[11.5px]"
            >
              <Check size={12} />
              {format(t.wildcardsAiAddSelected, selectedCount)}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
