import { Check, FolderOpen, Image, Share2 } from "lucide-react";
import { useState } from "react";
import { createPortal } from "react-dom";
import type { ForgehubBridge, OutputFile } from "../api";
import { useT } from "../i18n";

const X_INTENT =
  "https://x.com/intent/post?text=" +
  encodeURIComponent("Made with ForgeHub") +
  "&url=" +
  encodeURIComponent("https://github.com/huchukato/ForgeHub/releases/latest");

export function shareBridge(): ForgehubBridge | undefined {
  return (window as { forgehub?: ForgehubBridge }).forgehub;
}

interface Props {
  output: OutputFile;
  anchor: DOMRect;
  onClose: () => void;
}

export default function ShareMenu({ output, anchor, onClose }: Props) {
  const t = useT();
  const bridge = shareBridge();
  const [msg, setMsg] = useState<string | null>(null);
  const isImage = /\.(png|jpe?g|webp|gif)$/i.test(output.filename);
  if (!output.path || !bridge) return null;
  const pasteKey = bridge.platform === "darwin" ? "⌘V" : "Ctrl+V";

  async function copyImage(): Promise<boolean> {
    if (!output.path || !(await bridge?.copyImageToClipboard?.(output.path))) return false;
    return true;
  }

  function flashPasteHint() {
    setMsg(t.sharePasteHint.replace("{key}", pasteKey));
    setTimeout(onClose, 2000);
  }

  async function onCopy() {
    if (await copyImage()) flashPasteHint();
    else onClose();
  }

  async function postOnX() {
    const copied = isImage && (await copyImage());
    bridge?.openExternal?.(X_INTENT);
    if (copied) flashPasteHint();
    else onClose();
  }

  const item =
    "flex w-full items-center gap-2 px-3 py-1.5 text-left text-[11px] text-text transition-colors hover:bg-accent/15 hover:text-accent";

  return createPortal(
    <>
      <div className="fixed inset-0 z-[90]" onClick={onClose} onContextMenu={onClose} />
      <div
        style={{ right: window.innerWidth - anchor.right, bottom: window.innerHeight - anchor.top + 6 }}
        className="fixed z-[91] min-w-[150px] overflow-hidden rounded-lg border border-border bg-panel py-1 shadow-[var(--shadow-pop)]"
      >
        {msg ? (
          <div className="flex items-center gap-2 px-3 py-1.5 text-[11px] text-accent">
            <Check size={12} />
            {msg}
          </div>
        ) : (
          <>
            {isImage && bridge.copyImageToClipboard && (
              <button type="button" className={item} onClick={() => void onCopy()}>
                <Image size={12} />
                {t.shareCopyImage}
              </button>
            )}
            {bridge.openExternal && (
              <button type="button" className={item} onClick={() => void postOnX()}>
                <Share2 size={12} />
                {t.sharePostX}
              </button>
            )}
            {bridge.revealPath && (
              <button type="button" className={item} onClick={() => { bridge.revealPath?.(output.path!); onClose(); }}>
                <FolderOpen size={12} />
                {t.shareShowInFolder}
              </button>
            )}
          </>
        )}
      </div>
    </>,
    document.body,
  );
}
