import { Braces, Plus, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import type {
  ForgeHubClient,
  WildcardEntryDetail,
  WildcardTreeCounts,
  WildcardTreeEntry,
} from "../../api";
import { useT } from "../../i18n";
import { Button, Label, TextInput } from "../ui";
import ImportExportWildcardsModal from "./ImportExportWildcardsModal";
import WildcardKeyEditor from "./WildcardKeyEditor";
import WildcardPreviewPanel from "./WildcardPreviewPanel";
import WildcardTreeSidebar, { TreeSourceFilter } from "./WildcardTreeSidebar";

interface Props {
  client: ForgeHubClient;
  open: boolean;
  onClose: () => void;
  inline?: boolean;
  initialPrefix?: string;
  initialDraftText?: string;
  onInsertInPrompt?: (token: string) => void;
  onChanged: () => void;
  onOpenLlmSettings?: () => void;
}

const EMPTY_COUNTS: WildcardTreeCounts = {
  total: 0,
  user: 0,
  overrides: 0,
  garage: 0,
  bundled: 0,
};

export default function WildcardManagerModal({
  client,
  open,
  onClose,
  inline = false,
  initialPrefix = "",
  initialDraftText = "",
  onInsertInPrompt,
  onChanged,
  onOpenLlmSettings,
}: Props) {
  const t = useT();
  const [entries, setEntries] = useState<WildcardTreeEntry[]>([]);
  const [counts, setCounts] = useState<WildcardTreeCounts>(EMPTY_COUNTS);
  const [query, setQuery] = useState("");
  const [searchContent, setSearchContent] = useState(false);
  const [sourceFilter, setSourceFilter] = useState<TreeSourceFilter>("all");
  const [workflowFilterActive, setWorkflowFilterActive] = useState(false);

  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [selectedEntry, setSelectedEntry] = useState<WildcardEntryDetail | null>(null);
  const [isDraftNew, setIsDraftNew] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [previewTick, setPreviewTick] = useState(0);

  const [showNewForm, setShowNewForm] = useState(false);
  const [newKeyInput, setNewKeyInput] = useState("");
  const [newKeySeedText, setNewKeySeedText] = useState("");
  const [importExportTab, setImportExportTab] = useState<"import" | "export" | null>(null);
  const [fullCatalog, setFullCatalog] = useState<string[]>([]);

  useEffect(() => {
    if (!open) return;
    client.listWildcards().then(setFullCatalog).catch(() => {});
  }, [client, open, previewTick]);

  const loadTree = useCallback(async () => {
    try {
      const res = await client.getWildcardTree({
        q: query,
        search_content: searchContent,
        source: sourceFilter,
        prefix: workflowFilterActive ? initialPrefix : "",
      });
      setEntries(res.entries);
      setCounts(res.counts);
      return res.entries;
    } catch {
      return [];
    }
  }, [client, query, searchContent, sourceFilter, workflowFilterActive, initialPrefix]);

  // Reset filters/initial state on open
  useEffect(() => {
    if (!open) return;
    setWorkflowFilterActive(Boolean(initialPrefix));
    setDirty(false);
    if (initialDraftText.trim()) {
      const cleanPrefix = initialPrefix ? initialPrefix.replace(/\/+$/, "") : "custom";
      setNewKeyInput(`${cleanPrefix}/my_wildcard`);
      setNewKeySeedText(initialDraftText.trim());
      setShowNewForm(true);
    } else {
      setShowNewForm(false);
      setNewKeySeedText("");
    }
  }, [open, initialPrefix, initialDraftText]);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      void loadTree().then((list) => {
        if (!selectedKey && list.length > 0 && !isDraftNew) {
          setSelectedKey(list[0].key);
        }
      });
    }, 120);
    return () => window.clearTimeout(timer);
  }, [open, loadTree]);

  useEffect(() => {
    if (!open || !selectedKey || isDraftNew) return;
    let cancelled = false;
    client
      .getWildcardEntry(selectedKey)
      .then((detail) => {
        if (!cancelled) setSelectedEntry(detail);
      })
      .catch(() => {
        if (!cancelled) setSelectedEntry(null);
      });
    return () => {
      cancelled = true;
    };
  }, [client, open, selectedKey, isDraftNew, previewTick]);

  const requestClose = useCallback(() => {
    if (dirty && !window.confirm(t.wildcardsConfirmDiscard)) return;
    onClose();
  }, [dirty, onClose, t.wildcardsConfirmDiscard]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !importExportTab && !showNewForm) {
        requestClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, importExportTab, showNewForm, requestClose]);

  if (!open) return null;

  const selectKeyGuarded = (key: string) => {
    if (key === selectedKey && !isDraftNew) return;
    if (dirty && !window.confirm(t.wildcardsConfirmDiscard)) return;
    setIsDraftNew(false);
    setDirty(false);
    setSelectedKey(key);
  };

  const startCreateDraft = (rawKey: string, seedText = "") => {
    const clean = rawKey
      .trim()
      .replace(/^_+|_+$/g, "")
      .replace(/\\/g, "/")
      .replace(/\s+/g, "-")
      .toLowerCase();
    if (!clean) return;
    const seedLines = seedText
      ? seedText.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)
      : ["new option 1"];
    setIsDraftNew(true);
    setSelectedKey(clean);
    setSelectedEntry({
      key: clean,
      token: `__${clean}__`,
      source: "user",
      overridden: false,
      readonly: false,
      file: "",
      rel_file: "custom.yaml",
      format: "yaml",
      items: seedLines.map((text) => ({ text, weight: 1.0 })),
      used_by: { wildcards: [], workflows: [] },
    });
    setShowNewForm(false);
    setNewKeySeedText("");
  };

  const allTokens = fullCatalog.length > 0 ? fullCatalog : entries.map((e) => e.token);

  return (
    <div className={inline ? "flex h-full w-full flex-col" : "fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"}>
      <div className={inline ? "flex min-h-0 flex-1 flex-col overflow-hidden bg-bg" : "flex h-[86vh] w-full max-w-[1380px] flex-col overflow-hidden rounded-2xl border border-border-strong bg-bg shadow-[var(--shadow-pop)]"}>
        {/* Modal Header */}
        <header className="flex items-center justify-between border-b border-border bg-panel/85 px-5 py-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent/15 text-accent">
              <Braces size={16} />
            </div>
            <div>
              <h2 className="text-[14.5px] font-bold tracking-tight text-text">{t.wildcardsManager}</h2>
              <div className="text-[11px] text-faint">
                {counts.total} total · {counts.user} custom · {counts.overrides} overrides · {counts.garage} garage
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={requestClose}
            aria-label={t.close}
            className="rounded-lg border border-border bg-panel p-1.5 text-muted transition-colors hover:border-border-strong hover:text-text"
          >
            <X size={16} />
          </button>
        </header>

        {/* 3-Pane Body */}
        <div className="flex min-h-0 min-w-0 flex-1 overflow-x-auto">
          <WildcardTreeSidebar
            entries={entries}
            counts={counts}
            selectedKey={selectedKey}
            onSelect={selectKeyGuarded}
            query={query}
            onQueryChange={setQuery}
            searchContent={searchContent}
            onSearchContentChange={setSearchContent}
            sourceFilter={sourceFilter}
            onSourceFilterChange={setSourceFilter}
            workflowPrefix={initialPrefix}
            workflowFilterActive={workflowFilterActive}
            onWorkflowFilterChange={setWorkflowFilterActive}
            onNewClick={() => {
              if (dirty && !window.confirm(t.wildcardsConfirmDiscard)) return;
              const base = workflowFilterActive && initialPrefix ? initialPrefix.replace(/\/+$/, "") : "custom";
              setNewKeyInput(`${base}/new_wildcard`);
              setNewKeySeedText("");
              setShowNewForm(true);
            }}
            onImportClick={() => setImportExportTab("import")}
            onExportClick={() => setImportExportTab("export")}
          />

          <WildcardKeyEditor
            client={client}
            entry={selectedEntry}
            allTokens={allTokens}
            isDraftNew={isDraftNew}
            onDirtyChange={setDirty}
            onSaved={(saved) => {
              setIsDraftNew(false);
              setSelectedKey(saved.key);
              setSelectedEntry(saved);
              setPreviewTick((n) => n + 1);
              void loadTree();
              onChanged();
            }}
            onDeleted={(key, restoredBase) => {
              setDirty(false);
              setIsDraftNew(false);
              if (restoredBase) {
                setPreviewTick((n) => n + 1);
              } else {
                setSelectedKey(null);
                setSelectedEntry(null);
              }
              void loadTree().then((list) => {
                if (!restoredBase && list.length > 0) {
                  setSelectedKey(list[0].key);
                } else if (restoredBase) {
                  setSelectedKey(key);
                }
              });
              onChanged();
            }}
            onRenamed={(renamed) => {
              setDirty(false);
              setIsDraftNew(false);
              setSelectedKey(renamed.key);
              setSelectedEntry(renamed);
              setPreviewTick((n) => n + 1);
              void loadTree();
              onChanged();
            }}
            onForked={(forked) => {
              setDirty(false);
              setIsDraftNew(false);
              setSelectedKey(forked.key);
              setSelectedEntry(forked);
              setPreviewTick((n) => n + 1);
              void loadTree();
              onChanged();
            }}
            onInsertInPrompt={onInsertInPrompt}
            onOpenLlmSettings={onOpenLlmSettings}
          />

          <WildcardPreviewPanel
            client={client}
            entry={selectedEntry}
            dirty={dirty}
            refreshTick={previewTick}
            onSelectKey={selectKeyGuarded}
          />
        </div>
      </div>

      {/* New Wildcard inline modal */}
      {showNewForm && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-border-strong bg-panel p-5 shadow-[var(--shadow-pop)]">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2 text-[14px] font-bold text-text">
                <Plus size={15} className="text-accent" />
                {t.wildcardsCreateTitle}
              </div>
              <button type="button" onClick={() => setShowNewForm(false)} className="text-muted hover:text-text">
                <X size={15} />
              </button>
            </div>
            <Label>{t.wildcardsKeyLabel}</Label>
            <TextInput
              autoFocus
              value={newKeyInput}
              onChange={(e) => setNewKeyInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") startCreateDraft(newKeyInput, newKeySeedText);
              }}
              className="font-mono !text-[12.5px]"
            />
            {newKeySeedText && (
              <div className="mt-2 rounded-lg border border-border bg-bg-elev p-2 text-[11.5px] text-muted">
                {newKeySeedText}
              </div>
            )}
            <div className="mt-4 flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setShowNewForm(false)}>
                {t.cancel}
              </Button>
              <Button
                type="button"
                disabled={!newKeyInput.trim()}
                onClick={() => startCreateDraft(newKeyInput, newKeySeedText)}
              >
                {t.wildcardsCreateBtn}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Import / Export modal */}
      {importExportTab && (
        <ImportExportWildcardsModal
          client={client}
          initialTab={importExportTab}
          selectedKey={selectedKey}
          hasCustomEntries={counts.user > 0}
          onClose={() => setImportExportTab(null)}
          onImported={(keys) => {
            setIsDraftNew(false);
            if (keys.length > 0) setSelectedKey(keys[0]);
            setPreviewTick((n) => n + 1);
            void loadTree();
            onChanged();
          }}
        />
      )}
    </div>
  );
}
