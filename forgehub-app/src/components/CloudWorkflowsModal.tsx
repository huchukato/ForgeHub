import { Cloud, Download, X } from "lucide-react";
import { useEffect, useState } from "react";
import type { ForgeHubClient } from "../api";
import { Button } from "./ui";
import { useT } from "../i18n";

interface Props {
  client: ForgeHubClient;
  open: boolean;
  onClose: () => void;
  onImported: () => void;
}

interface CloudWf {
  path?: string;
  name?: string;
  size?: number;
  modified?: string;
}

export default function CloudWorkflowsModal({ client, open, onClose, onImported }: Props) {
  const t = useT();
  const [items, setItems] = useState<CloudWf[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [imported, setImported] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState("");

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    setError("");
    setImported(new Set());
    client.listCloudWorkflows()
      .then((r) => setItems((r.workflows || []) as CloudWf[]))
      .catch((e) => setError(String(e).replace(/^Error:\s*/, "").slice(0, 200)))
      .finally(() => setLoading(false));
  }, [open, client]);

  if (!open) return null;

  const doImport = async (wf: CloudWf) => {
    if (!wf.path) return;
    setBusy(wf.path);
    try {
      await client.importCloudWorkflow(wf.path);
      setImported((prev) => new Set(prev).add(wf.path!));
      onImported();
    } catch (e) {
      setError(String(e).replace(/^Error:\s*/, "").slice(0, 200));
    } finally {
      setBusy("");
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-6" onClick={onClose}>
      <div
        className="flex max-h-[70vh] w-full max-w-lg flex-col rounded-2xl border border-border bg-panel shadow-[var(--shadow-pop)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 border-b border-border px-4 py-3 text-[13px] font-semibold">
          <Cloud size={14} className="text-cloud" />
          {t.cloudImportTitle}
          <button className="ml-auto text-faint hover:text-text" onClick={onClose}><X size={14} /></button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          {loading && <div className="px-2 py-6 text-center text-[12px] text-muted">{t.loadingWorkflows}</div>}
          {!loading && error && <div className="rounded-lg bg-danger/10 px-3 py-2 text-[12px] text-danger">{error}</div>}
          {!loading && !error && items.length === 0 && (
            <div className="px-2 py-6 text-center text-[12px] text-muted">{t.cloudImportEmpty}</div>
          )}
          {items.map((wf) => {
            const path = wf.path || wf.name || "";
            const done = imported.has(path);
            return (
              <div key={path} className="mb-1 flex items-center gap-2 rounded-lg px-3 py-2 text-[12px] hover:bg-panel-hover">
                <span className="truncate">{path}</span>
                <Button
                  variant="ghost"
                  className="ml-auto shrink-0"
                  disabled={done || busy === path}
                  onClick={() => doImport(wf)}
                >
                  {done ? t.cloudImportDone : busy === path ? "…" : (<><Download size={11} /> {t.cloudImportBtn}</>)}
                </Button>
              </div>
            );
          })}
        </div>
        <div className="border-t border-border px-4 py-2 text-[10px] text-faint">{t.cloudImportHint}</div>
      </div>
    </div>
  );
}
