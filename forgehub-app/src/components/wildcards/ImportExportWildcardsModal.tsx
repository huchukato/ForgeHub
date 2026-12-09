import clsx from "clsx";
import { Download, Upload, X } from "lucide-react";
import { useState } from "react";
import type { ForgeHubClient, WildcardImportResponse } from "../../api";
import { useT } from "../../i18n";
import { Button, Label, Select, TextArea, TextInput } from "../ui";

interface Props {
  client: ForgeHubClient;
  initialTab: "import" | "export";
  selectedKey: string | null;
  hasCustomEntries: boolean;
  onClose: () => void;
  onImported: (keys: string[]) => void;
}

export default function ImportExportWildcardsModal({
  client,
  initialTab,
  selectedKey,
  hasCustomEntries,
  onClose,
  onImported,
}: Props) {
  const t = useT();
  const [tab, setTab] = useState<"import" | "export">(initialTab);

  // Import state
  const [filename, setFilename] = useState("custom.yaml");
  const [content, setContent] = useState("");
  const [namespace, setNamespace] = useState("custom");
  const [conflict, setConflict] = useState<"rename" | "skip" | "overwrite">("rename");
  const [prefixYaml, setPrefixYaml] = useState(false);
  const [importRes, setImportRes] = useState<WildcardImportResponse | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Export state
  const [scope, setScope] = useState<"user_all" | "key">(
    !hasCustomEntries && selectedKey ? "key" : "user_all",
  );
  const [fmt, setFmt] = useState<"yaml" | "txt">("yaml");
  const [exportError, setExportError] = useState<string | null>(null);

  const handleFilePick = async (file: File) => {
    setFilename(file.name);
    const text = await file.text();
    setContent(text);
    setImportRes(null);
    setImportError(null);
  };

  const runImport = async () => {
    if (!content.trim()) return;
    setBusy(true);
    setImportError(null);
    try {
      const res = await client.importWildcards({
        filename,
        content,
        target_namespace: namespace.trim() || "custom",
        conflict,
        apply_namespace_to_yaml: prefixYaml,
      });
      setImportRes(res);
      if (res.imported.length > 0) {
        onImported(res.imported);
      }
    } catch (err) {
      setImportError(err instanceof Error ? err.message.replace(/^\d+:\s*/, "") : String(err));
    } finally {
      setBusy(false);
    }
  };

  const runExport = async () => {
    setBusy(true);
    setExportError(null);
    try {
      const res = await client.exportWildcards(
        scope,
        scope === "key" ? selectedKey || "" : "",
        fmt,
      );
      const blob = new Blob([res.content], { type: res.mime });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = res.filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onClose();
    } catch (err) {
      setExportError(err instanceof Error ? err.message.replace(/^\d+:\s*/, "") : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-2xl border border-border-strong bg-panel shadow-[var(--shadow-pop)]">
        <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
          <div className="text-[14px] font-bold text-text">{t.wildcardsImportTitle}</div>
          <button type="button" onClick={onClose} className="rounded p-1 text-muted hover:text-text">
            <X size={16} />
          </button>
        </div>

        <div className="flex gap-1 border-b border-border px-5 py-2">
          {(["import", "export"] as const).map((id) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={clsx(
                "flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12px] font-semibold transition-colors",
                tab === id ? "bg-accent/20 text-accent-hover" : "text-muted hover:text-text",
              )}
            >
              {id === "import" ? <Upload size={13} /> : <Download size={13} />}
              {id === "import" ? t.wildcardsImport : t.wildcardsExport}
            </button>
          ))}
        </div>

        {tab === "import" ? (
          <div className="space-y-3 p-5">
            <div className="flex items-center gap-2">
              <label className="cursor-pointer rounded-lg border border-dashed border-border-strong bg-bg-elev px-3 py-1.5 text-[12px] text-muted hover:border-accent/60 hover:text-text">
                {t.wildcardsImportChooseFile}
                <input
                  type="file"
                  accept=".yaml,.yml,.txt"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    if (f) void handleFilePick(f);
                  }}
                />
              </label>
              <span className="truncate font-mono text-[11.5px] text-faint">{filename}</span>
            </div>

            <TextArea
              value={content}
              onChange={(e) => setContent(e.target.value)}
              rows={6}
              placeholder="YAML or TXT content…"
              className="font-mono !text-[11.5px]"
            />

            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>{t.wildcardsImportNamespace}</Label>
                <TextInput value={namespace} onChange={(e) => setNamespace(e.target.value)} className="!text-[12px]" />
              </div>
              <div>
                <Label>{t.wildcardsImportConflict}</Label>
                <Select
                  value={conflict}
                  onChange={(e) => setConflict(e.target.value as "rename" | "skip" | "overwrite")}
                  className="!text-[12px]"
                >
                  <option value="rename">{t.wildcardsConflictRename}</option>
                  <option value="skip">{t.wildcardsConflictSkip}</option>
                  <option value="overwrite">{t.wildcardsConflictOverwrite}</option>
                </Select>
              </div>
            </div>

            <label className="flex cursor-pointer items-center gap-2 text-[11.5px] text-muted">
              <input
                type="checkbox"
                checked={prefixYaml}
                onChange={(e) => setPrefixYaml(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-border-strong accent-accent"
              />
              {t.wildcardsImportPrefixYaml}
            </label>

            {importError && (
              <div className="rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-[12px] text-danger">
                {importError}
              </div>
            )}
            {importRes && (
              <div className="rounded-lg border border-success/30 bg-success/10 px-3 py-2 text-[11.5px] text-success">
                Imported: {importRes.imported.length} · Skipped: {importRes.skipped.length} · Renamed:{" "}
                {Object.keys(importRes.renamed).length}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <Button type="button" variant="ghost" onClick={onClose}>
                {t.close}
              </Button>
              <Button type="button" disabled={busy || !content.trim()} onClick={() => void runImport()}>
                {t.wildcardsImportRun}
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-3 p-5">
            <div>
              <Label>{t.wildcardsExportScope}</Label>
              <Select
                value={scope}
                onChange={(e) => setScope(e.target.value as "user_all" | "key")}
                className="!text-[12px]"
              >
                <option value="user_all" disabled={!hasCustomEntries}>
                  {t.wildcardsExportAllUser}
                </option>
                <option value="key" disabled={!selectedKey}>
                  {t.wildcardsExportSelectedKey}{selectedKey ? ` (__${selectedKey}__)` : ""}
                </option>
              </Select>
            </div>
            <div>
              <Label>{t.wildcardsExportFormat}</Label>
              <Select value={fmt} onChange={(e) => setFmt(e.target.value as "yaml" | "txt")} className="!text-[12px]">
                <option value="yaml">YAML (.yaml)</option>
                <option value="txt">Text (.txt)</option>
              </Select>
            </div>
            {exportError && (
              <div className="rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-[12px] text-danger">
                {exportError}
              </div>
            )}
            <div className="flex justify-end gap-2 pt-1">
              <Button type="button" variant="ghost" onClick={onClose}>
                {t.close}
              </Button>
              <Button type="button" disabled={busy} onClick={() => void runExport()}>
                {t.wildcardsExportDownload}
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
