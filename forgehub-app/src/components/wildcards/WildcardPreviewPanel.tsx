import clsx from "clsx";
import { AlertTriangle, Check, Copy, Dices, Link2, RotateCcw } from "lucide-react";
import { useEffect, useState } from "react";
import type {
  ForgeHubClient,
  WildcardEntryDetail,
  WildcardPreviewSample,
} from "../../api";
import { useT } from "../../i18n";
import { Button, Label, Select, TextArea, TextInput } from "../ui";

interface Props {
  client: ForgeHubClient;
  entry: WildcardEntryDetail | null;
  dirty: boolean;
  refreshTick: number;
  onSelectKey: (key: string) => void;
}

export default function WildcardPreviewPanel({
  client,
  entry,
  dirty,
  refreshTick,
  onSelectKey,
}: Props) {
  const t = useT();
  const [template, setTemplate] = useState("");
  const [customEdited, setCustomEdited] = useState(false);
  const [count, setCount] = useState(5);
  const [seedInput, setSeedInput] = useState("");
  const [samples, setSamples] = useState<WildcardPreviewSample[]>([]);
  const [loading, setLoading] = useState(false);
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);

  useEffect(() => {
    if (!entry) return;
    if (!customEdited) {
      setTemplate(entry.token);
    }
  }, [entry?.key, entry?.token, customEdited]);

  const runPreview = async (tmpl: string) => {
    if (!tmpl.trim()) {
      setSamples([]);
      return;
    }
    setLoading(true);
    try {
      const parsedSeed = seedInput.trim() ? Number(seedInput.trim()) : null;
      const res = await client.previewWildcards(
        tmpl,
        count,
        parsedSeed !== null && Number.isFinite(parsedSeed) ? parsedSeed : null,
      );
      setSamples(res.samples);
    } catch {
      setSamples([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!template.trim()) return;
    const timer = window.setTimeout(() => {
      void runPreview(template);
    }, 200);
    return () => window.clearTimeout(timer);
  }, [template, count, refreshTick]);

  return (
    <aside className="flex w-[320px] min-w-[250px] shrink flex-col border-l border-border bg-bg-elev/50">
      <div className="flex items-center justify-between border-b border-border px-3.5 py-3">
        <div className="flex items-center gap-1.5 text-[12.5px] font-bold text-text">
          <Dices size={14} className="text-accent" />
          {t.wildcardsPlaygroundTitle}
        </div>
        {entry && customEdited && (
          <button
            type="button"
            onClick={() => {
              setCustomEdited(false);
              setTemplate(entry.token);
            }}
            title="Reset to selected wildcard"
            className="rounded p-1 text-muted hover:text-text"
          >
            <RotateCcw size={12} />
          </button>
        )}
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto p-3.5">
        <div>
          <Label>{t.wildcardsPlaygroundTemplate}</Label>
          <TextArea
            value={template}
            onChange={(e) => {
              setCustomEdited(true);
              setTemplate(e.target.value);
            }}
            rows={2}
            className="!min-h-[56px] font-mono !text-[11.5px]"
          />
          {dirty && (
            <div className="mt-1 text-[10.5px] text-warning">{t.wildcardsPlaygroundDirtyHint}</div>
          )}
        </div>

        <div className="flex items-end gap-2">
          <div className="w-20">
            <Label>{t.wildcardsPlaygroundCount}</Label>
            <Select
              value={String(count)}
              onChange={(e) => setCount(Number(e.target.value))}
              className="!py-1.5 !text-[12px]"
            >
              {[3, 5, 10, 20].map((n) => (
                <option key={n} value={n}>{n}</option>
              ))}
            </Select>
          </div>
          <div className="flex-1">
            <Label>{t.wildcardsPlaygroundSeed}</Label>
            <TextInput
              value={seedInput}
              onChange={(e) => setSeedInput(e.target.value.replace(/[^\d]/g, ""))}
              placeholder="auto"
              className="!py-1.5 font-mono !text-[12px]"
            />
          </div>
          <Button
            type="button"
            onClick={() => void runPreview(template)}
            disabled={loading || !template.trim()}
            className="flex items-center gap-1 !px-3 !py-1.5 !text-[12px]"
          >
            <Dices size={13} />
            {t.wildcardsPlaygroundReroll}
          </Button>
        </div>

        <div className="space-y-2">
          {samples.map((s, idx) => (
            <div
              key={`${s.seed}-${idx}`}
              className={clsx(
                "group relative rounded-lg border bg-panel p-2.5 text-[12px]",
                s.unresolved.length > 0 ? "border-warning/40" : "border-border",
              )}
            >
              <div className="pr-6 leading-relaxed text-text/90 break-words">{s.text}</div>
              {s.unresolved.length > 0 && (
                <div className="mt-1.5 flex flex-wrap items-center gap-1 text-[10.5px] text-warning">
                  <AlertTriangle size={11} />
                  <span>{t.wildcardsPlaygroundUnresolved}</span>
                  {s.unresolved.map((u) => (
                    <span key={u} className="rounded bg-warning/15 px-1 font-mono">
                      __{u}__
                    </span>
                  ))}
                </div>
              )}
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard.writeText(s.text);
                  setCopiedIdx(idx);
                  window.setTimeout(() => setCopiedIdx(null), 1000);
                }}
                className="absolute right-1.5 top-1.5 rounded p-1 text-faint opacity-0 transition-opacity hover:text-text group-hover:opacity-100"
              >
                {copiedIdx === idx ? <Check size={12} className="text-success" /> : <Copy size={12} />}
              </button>
            </div>
          ))}
        </div>

        {entry && (
          <div className="border-t border-border pt-3">
            <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted">
              <Link2 size={12} />
              {t.wildcardsUsedBy}
            </div>
            {entry.used_by.wildcards.length === 0 && entry.used_by.workflows.length === 0 ? (
              <div className="text-[11.5px] text-faint">{t.wildcardsUsedByNone}</div>
            ) : (
              <div className="space-y-1.5">
                {entry.used_by.wildcards.map((wk) => (
                  <button
                    key={wk}
                    type="button"
                    onClick={() => onSelectKey(wk)}
                    className="block w-full truncate rounded-md border border-border bg-panel px-2 py-1 text-left font-mono text-[11px] text-accent-hover hover:border-accent/50"
                  >
                    __{wk}__
                  </button>
                ))}
                {entry.used_by.workflows.map((wf) => (
                  <div
                    key={`${wf.id}:${wf.field}`}
                    className="flex items-center justify-between rounded-md border border-border bg-panel px-2 py-1 text-[11px] text-muted"
                  >
                    <span className="truncate font-medium text-text/85">{wf.name}</span>
                    <span className="ml-2 shrink-0 font-mono text-[10px] text-faint">{wf.field}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
