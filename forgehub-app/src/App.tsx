import { Check, Download, Expand, ExternalLink, Eye, EyeOff, Images, MessageSquare, Music, Play, Repeat, Scissors, Settings, Square, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ForgeHubClient, ForgehubBridge, HubUpdate, OutputFile, UpdateInfo, Workflow } from "./api";
import { withReferral } from "./utils/hubUrl";
import type { EditorProjectLoadResponse, EditorProjectSummary } from "./api";
import ChatDrawer from "./components/ChatDrawer";
import OnboardingWizard from "./components/OnboardingWizard";
import OutputsGallery, { GALLERY_PAGE_SIZES, GalleryPaginationMode } from "./components/OutputsGallery";
import OutputLightbox from "./components/OutputLightbox";
import OutputThumb, { isVideoFile } from "./components/OutputThumb";
import RecipeForm from "./components/RecipeForm";
import ReaderPanel from "./components/ReaderPanel";
import SettingsDialog from "./components/SettingsDialog";
import Sidebar from "./components/Sidebar";
import type { AppMode } from "./components/ModeSwitcher";
import WildcardManagerModal from "./components/wildcards/WildcardManagerModal";
import VideoEditorView from "./components/editor/VideoEditorView";
import ImageEditorView from "./components/imageEditor/ImageEditorView";
import { stageLabel } from "./components/JobCard";
import RestoreProjectConfirmModal from "./components/editor/RestoreProjectConfirmModal";
import { isAudioFile } from "./components/OutputThumb";
import {
  buildEditorProjectPayload,
  clipKey,
  clamp,
  createDefaultExportSettings,
  createDefaultSegmentEffects,
  isImageFilename,
  makeSegmentId,
  type EditorAudioTrack,
  type EditorExportSettings,
  type TimelineSegment,
  type TrimDraft,
} from "./components/editor/types";
import { LangContext, Language, format, getStoredLang, storeLang, useT } from "./i18n";
import pkg from "../package.json";

const APP_VERSION = pkg.version;
// Highlights shown in the "what's new" banner — edit per release.
const RELEASE_NOTES: string[] = [
  "Outputs: multi-file download now saves every selected output via one folder picker",
  "LTX-2.5 API workflows resynced with the exported node set",
];

const PROVIDERS = [
  { id: "runpod", label: "RunPod", path: "M142.424,17.888c-12.094,-6.954 -26.994,-6.954 -39.088,0l-61.976,35.635c-12.095,6.954 -19.548,19.808 -19.548,33.722l0,71.27c0,13.914 7.453,26.767 19.548,33.721l61.976,35.635c12.094,6.954 26.994,6.954 39.088,0l61.976,-35.635c12.095,-6.954 19.548,-19.808 19.548,-33.721l0,-71.27c0,-13.914 -7.453,-26.767 -19.548,-33.722l-61.976,-35.635Zm-30.012,15.674c6.478,-3.724 14.459,-3.724 20.936,0l32.14,18.48c4.734,2.722 4.732,9.522 -0.003,12.242l-0.009,0.006l-34.437,20.223l-0.004,0.002c-5.383,3.091 -12.013,3.089 -17.395,-0.006l-28.555,-16.419c-4.34,-2.495 -9.892,-1.016 -12.4,3.311c-2.511,4.33 -1.019,9.865 3.324,12.363l28.555,16.419c10.933,6.286 24.486,7.334 35.545,0.981l51.68,-29.642c1.746,-1.003 3.727,-1.239 5.298,-0.423c3.501,1.818 5.648,4.199 6.938,6.907c1.302,2.733 1.763,5.871 1.763,9.238l0,71.27c0,7.443 -3.987,14.323 -10.464,18.048l-32.373,18.614c-4.743,2.727 -10.657,-0.687 -10.657,-6.12l0,-37.721c0,-6.187 3.315,-11.906 8.699,-15.002l28.55,-16.415c4.343,-2.497 5.835,-8.032 3.324,-12.363c-2.509,-4.328 -8.061,-5.806 -12.401,-3.311l-28.549,16.415c-11.002,6.326 -17.782,18.019 -17.782,30.676l0,56.752c0,2.36 -1.132,4.53 -3.091,5.561c-4.083,2.149 -7.266,2.577 -10.099,2.125c-2.886,-0.46 -5.523,-1.846 -8.532,-3.576l-61.976,-35.635c-6.477,-3.724 -10.464,-10.604 -10.464,-18.048l0,-36.936c0,-5.435 5.915,-8.849 10.659,-6.119l34.071,19.456c5.381,3.097 8.692,8.814 8.692,14.999l0,32.837c0,5.002 4.07,9.048 9.08,9.048c5.01,0 9.08,-4.046 9.08,-9.048l0,-32.837c0,-12.652 -6.775,-24.341 -17.771,-30.67l-50.789,-29.078c-1.98,-1.139 -3.278,-3.09 -3.267,-5.199c0.02,-3.671 0.813,-6.537 2.482,-8.994c1.682,-2.477 4.321,-4.636 8.208,-6.766l0.01,-0.006l61.986,-35.641Z" },
  { id: "modal", label: "Modal", path: "M240.209,140.748c0.072,0.12 0.109,0.256 0.109,0.396c0,0.421 -0.345,0.768 -0.767,0.77l-44.569,0c-0.545,0.001 -1.051,-0.287 -1.329,-0.756l-45.508,-77.993c-0.069,-0.118 -0.105,-0.252 -0.105,-0.389c0,-0.422 0.347,-0.77 0.769,-0.77l39.615,-0c2.134,-0 4.121,1.113 5.236,2.933l46.547,75.81Zm-120.526,-41.827c0.069,0.118 0.105,0.252 0.105,0.389c0,0.422 -0.347,0.77 -0.769,0.77l-42.166,0c-0.546,-0.001 -1.053,-0.292 -1.329,-0.763l-21.129,-36.152c-0.069,-0.118 -0.105,-0.252 -0.105,-0.389c0,-0.422 0.347,-0.77 0.769,-0.77l39.968,-0c1.908,0.003 3.677,1.018 4.643,2.664l20.012,34.251Zm-114.032,47.975c-1.115,-1.91 -1.115,-4.28 0,-6.19l44.159,-75.682c0.141,-0.232 0.393,-0.374 0.664,-0.374c0.271,0 0.523,0.142 0.664,0.374l17.666,30.301l3.364,5.872c0.272,0.474 0.272,1.059 0,1.533l-7.943,13.737l-37.453,64.383c-0.138,0.235 -0.391,0.38 -0.664,0.38c-0.273,0 -0.526,-0.145 -0.664,-0.38l-19.793,-33.955Zm69.959,33.806c-1.101,1.887 -3.129,3.052 -5.314,3.053l-39.509,0c-0.422,-0 -0.769,-0.348 -0.769,-0.77c0,-0.137 0.036,-0.271 0.105,-0.389l45.508,-77.993c0.278,-0.468 0.784,-0.756 1.329,-0.756l42.173,0c0.421,0.003 0.765,0.35 0.765,0.77c0,0.134 -0.035,0.265 -0.101,0.382l-44.187,75.704Zm47.48,-76.806c-0.695,-1.195 -0.695,-2.677 0,-3.872l20.45,-34.993c0.138,-0.235 0.391,-0.38 0.664,-0.38c0.273,0 0.526,0.145 0.664,0.38l45.409,78.106c0.275,0.479 0.275,1.069 0,1.548l-21.009,36.159c-0.138,0.235 -0.391,0.38 -0.664,0.38c-0.273,0 -0.526,-0.145 -0.664,-0.38l-44.851,-76.947Zm94.953,77.025c-1.127,1.755 -3.073,2.822 -5.159,2.827l-39.714,0c-0.42,-0.004 -0.762,-0.351 -0.762,-0.77c0,-0.137 0.036,-0.271 0.105,-0.389l21.129,-36.152c0.275,-0.473 0.782,-0.764 1.329,-0.763l44.519,0c0.001,-0 0.002,-0 0.002,-0c0.423,0 0.77,0.348 0.77,0.77c0,0.148 -0.043,0.293 -0.123,0.417l-22.097,34.061Z" },
  { id: "comfy_cloud", label: "Cloud", path: "M66.037,225.486c-4.956,0 -8.952,-1.806 -11.561,-5.218c-2.679,-3.507 -3.377,-8.411 -1.92,-13.437l5.863,-20.198c0.468,-1.608 0.143,-3.346 -0.873,-4.677c-1.028,-1.338 -2.623,-2.122 -4.31,-2.12l-16.865,0c-4.956,0 -8.952,-1.806 -11.561,-5.218c-2.679,-3.516 -3.377,-8.411 -1.92,-13.437l20.155,-69.076l2.225,-7.591c2.993,-10.296 13.89,-18.672 24.308,-18.672l20.181,0c2.408,0 4.528,-1.571 5.191,-3.856l6.666,-22.973c2.993,-10.296 13.89,-18.663 24.317,-18.663l43.145,-0.07l31.585,0c4.956,0 8.961,1.797 11.561,5.209c2.679,3.507 3.377,8.411 1.92,13.437l-9.03,31.113c-2.993,10.278 -13.899,18.645 -24.317,18.645l-43.241,0.087l-20.172,0c-2.382,-0.007 -4.5,1.565 -5.183,3.848l-16.822,57.62c-0.471,1.61 -0.146,3.352 0.873,4.685c1.03,1.335 2.618,2.12 4.319,2.12l28.574,-0.052l31.497,0c4.956,0 8.952,1.797 11.561,5.218c2.679,3.507 3.377,8.411 1.92,13.437l-9.039,31.105c-2.984,10.287 -13.89,18.654 -24.308,18.654l-43.25,0.087l-31.497,0l0.009,-0.009Z" },
];

export default function App() {
  const [lang, setLangState] = useState<Language>(getStoredLang);
  const setLang = (l: Language) => {
    setLangState(l);
    storeLang(l);
  };
  const t = useT();

  const [backendUrl] = useState(
    () =>
      // Inside Electron the bundled backend is authoritative — a stale
      // localStorage override (e.g. an old remote URL) must not win.
      (window as { forgehub?: { backendUrl?: string } }).forgehub?.backendUrl ??
      localStorage.getItem("forgehub.backend") ??
      ""
  );
  const client = useMemo(() => new ForgeHubClient(backendUrl), [backendUrl]);

  const [workflows, setWorkflows] = useState<Workflow[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [endpointId, setEndpointId] = useState("");
  const [error, setError] = useState("");

  const [values, setValues] = useState<Record<string, unknown>>({});
  const [imageSlots, setImageSlots] = useState<Record<string, string[]>>({});
  // Wildcard pins: key (no __) → pinned option rows. At execute the token is
  // resolved client-side to a random pick among pins instead of any option.
  const [pins, setPins] = useState<Record<string, string[]>>(() => {
    try { return JSON.parse(localStorage.getItem("fh_wildcard_pins") ?? "{}"); } catch { return {}; }
  });
  const setPin = (key: string, pinned: string[]) =>
    setPins((prev) => {
      const next = { ...prev };
      if (pinned.length) next[key] = pinned; else delete next[key];
      return next;
    });
  useEffect(() => {
    try { localStorage.setItem("fh_wildcard_pins", JSON.stringify(pins)); } catch { /* quota */ }
  }, [pins]);

  const [jobs, setJobs] = useState<Record<string, { state: string; startedAt: number; progress?: { pct: number; stage?: string; preview?: { seq: number; media_type?: string; mime_type?: string; b64?: string | null; url?: string | null } | null } | null; cost?: number | null }>>({});
  const pollers = useRef<Record<string, number>>({});
  const batchRef = useRef<{ queue: { params: Record<string, unknown>; images: string[]; video?: string }[]; maxInFlight: number } | null>(null);
  const inFlightRef = useRef(0);
  const [batchCount, setBatchCount] = useState(1);
  const [batchOpen, setBatchOpen] = useState(false);
  const [hubUpdates, setHubUpdates] = useState<Record<string, HubUpdate>>({});
  const [batchQueue, setBatchQueue] = useState({ q: 0, f: 0 });
  const [updatingEndpoint, setUpdatingEndpoint] = useState(false);
  const [appMode, setAppMode] = useState<AppMode>("workflows");
  const appModeRef = useRef(appMode);
  appModeRef.current = appMode;
  const [imageEditorSeed, setImageEditorSeed] = useState<OutputFile | null>(null);

  const openInImageEditor = useCallback((o: OutputFile) => {
    setImageEditorSeed(o);
    setAppMode("image");
  }, []);

  const [editorSources, setEditorSources] = useState<OutputFile[]>([]);
  const [editorActiveKey, setEditorActiveKey] = useState<string | null>(null);
  const [editorSegments, setEditorSegments] = useState<TimelineSegment[]>([]);
  const [editorAudioTrack, setEditorAudioTrack] = useState<EditorAudioTrack | null>(null);
  const [editorTrimDrafts, setEditorTrimDrafts] = useState<Record<string, TrimDraft>>({});
  const [editorExportSettings, setEditorExportSettings] = useState<EditorExportSettings>(
    createDefaultExportSettings
  );
  const [editorActiveProjectId, setEditorActiveProjectId] = useState<string | null>(null);
  const [editorActiveProjectName, setEditorActiveProjectName] = useState("");
  const [editorAutosaveSummary, setEditorAutosaveSummary] = useState<EditorProjectSummary | null>(null);
  const [editorMissingFilesNotice, setEditorMissingFilesNotice] = useState<string[]>([]);
  const [pendingRestoreProject, setPendingRestoreProject] = useState<EditorProjectLoadResponse | null>(null);
  const [uiToast, setUiToast] = useState<{ message: string; showOpenEditor?: boolean } | null>(null);
  const uiToastTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);
  const [now, setNow] = useState(Date.now());

  const [outputs, setOutputs] = useState<OutputFile[]>([]);
  const [outputsTotal, setOutputsTotal] = useState(0);
  const [outputsRefreshToken, setOutputsRefreshToken] = useState(0);
  const [galleryMode, setGalleryModeState] = useState<GalleryPaginationMode>(() => {
    try {
      return localStorage.getItem("forgehub.outputsPaginationMode") === "paged" ? "paged" : "continuous";
    } catch {
      return "continuous";
    }
  });
  const [galleryPageSize, setGalleryPageSizeState] = useState<number>(() => {
    try {
      const raw = Number(localStorage.getItem("forgehub.outputsPageSize"));
      return (GALLERY_PAGE_SIZES as readonly number[]).includes(raw) ? raw : 100;
    } catch {
      return 100;
    }
  });
  const setGalleryMode = useCallback((mode: GalleryPaginationMode) => {
    setGalleryModeState(mode);
    try {
      localStorage.setItem("forgehub.outputsPaginationMode", mode);
    } catch {
      /* ignore */
    }
  }, []);
  const setGalleryPageSize = useCallback((size: number) => {
    setGalleryPageSizeState(size);
    try {
      localStorage.setItem("forgehub.outputsPageSize", String(size));
    } catch {
      /* ignore */
    }
  }, []);
  const refreshHeroOutputs = useCallback(async () => {
    try {
      const res = await client.listOutputsPage({ limit: 50, offset: 0 });
      if (!mountedRef.current) return;
      setOutputs(res.outputs);
      setOutputsTotal(res.total);
    } catch {
      /* ignore */
    }
  }, [client]);
  const [jobTexts, setJobTexts] = useState<Record<string, string>>({});
  const [previewKey, setPreviewKey] = useState<string | null>(null);
  const [heroDims, setHeroDims] = useState<{ w: number; h: number } | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [preferProvider, setPreferProvider] = useState(() => localStorage.getItem("forgehub.provider") || "runpod");
  const [onboarding, setOnboarding] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [outputsHidden, setOutputsHidden] = useState<boolean>(() => {
    try {
      return localStorage.getItem("forgehub.outputsHidden") === "1";
    } catch {
      return false;
    }
  });
  const [mediaHidden, setMediaHidden] = useState<boolean>(() => {
    try {
      return localStorage.getItem("forgehub.mediaHidden") === "1";
    } catch {
      return false;
    }
  });
  const [heroLightbox, setHeroLightbox] = useState<OutputFile | null>(null);

  const toggleOutputsHidden = () => {
    setOutputsHidden((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("forgehub.outputsHidden", next ? "1" : "0");
      } catch {
        /* ignore */
      }
      if (next) {
        setHeroLightbox(null);
      }
      return next;
    });
  };
  const toggleMediaHidden = () => {
    setMediaHidden((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("forgehub.mediaHidden", next ? "1" : "0");
      } catch {
        /* ignore */
      }
      return next;
    });
  };
  const [update, setUpdate] = useState<(UpdateInfo & { phase?: "ready" | "downloading" | "done"; percent?: number; err?: string }) | null>(null);
  const [endpointNames, setEndpointNames] = useState<string[] | null>(null);
  const [whatsNew, setWhatsNew] = useState<string[]>([]);

  const workflow = workflows.find((w) => w.id === selectedId) || null;

  const missingEndpoint = workflow && !workflow.public_endpoint && workflow.endpoint_name
    && endpointNames !== null
    && !endpointNames.some((e) => e.toLowerCase().includes(workflow.endpoint_name!.toLowerCase()))
    ? workflow.endpoint_name
    : null;

  // Hero preview dimensions — reset when the shown output changes so a stale
  // size never flashes on the next image/video.
  const heroKey = previewKey ?? (outputs[0] ? `${outputs[0].subfolder}/${outputs[0].filename}` : "");
  useEffect(() => setHeroDims(null), [heroKey]);

  const bridge = (window as { forgehub?: ForgehubBridge }).forgehub;
  useEffect(() => {
    bridge?.checkForUpdates?.()
      .then((i) => { if (!i.upToDate && !i.error) setUpdate({ ...i, phase: "ready" }); })
      .catch(() => {});
    bridge?.onUpdateEvent?.((e) => {
      if (e.type === "progress") setUpdate((u) => u && { ...u, phase: "downloading", percent: e.percent });
      else if (e.type === "downloaded") setUpdate((u) => u && { ...u, phase: "done" });
      else if (e.type === "error") setUpdate((u) => u && { ...u, phase: u.phase === "done" ? "done" : "ready", err: e.error });
    });
  }, []);

  // Filenames already accounted for — used to spot outputs from jobs
  // submitted outside the app (MCP/API), which have no local poller.
  const knownOutputs = useRef<Set<string>>(new Set());

  // Native OS notification + dock bounce.
  const notifyDone = (body: string) => {
    try {
      const api = (window as { forgehub?: { notify?: (title: string, body: string) => void; bounceDock?: () => void } }).forgehub;
      if (!document.hasFocus()) {
        if (api?.notify) api.notify("ForgeHub", body);
        else if (typeof Notification !== "undefined" && Notification.permission !== "denied") {
          if (Notification.permission === "granted") new Notification("ForgeHub", { body });
          else void Notification.requestPermission().then((p) => {
            if (p === "granted") new Notification("ForgeHub", { body });
          });
        }
      }
      api?.bounceDock?.();
    } catch {
      /* non-electron / notifications unavailable */
    }
  };

  const fmtElapsed = (s: number) => {
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    return h
      ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`
      : `${m}:${String(sec).padStart(2, "0")}`;
  };

  // Bootstrap: workflows + settings + output history
  useEffect(() => {
    (async () => {
      try {
        const list = await client.listWorkflows();
        setWorkflows(list);
        setSelectedId((prev) => prev || list[0]?.id || "");
        const newNames = list.filter((w) => w.added_in === APP_VERSION).map((w) => w.name);
        const seenKey = `forgehub-whatsnew-${APP_VERSION}`;
        const notes = [...RELEASE_NOTES, ...newNames];
        if (notes.length && !localStorage.getItem(seenKey)) {
          setWhatsNew(notes);
          localStorage.setItem(seenKey, "1");
        }
      } catch (e) {
        setError(`Backend non raggiungibile: ${e}`);
      }
      client.getSettings().then((s) => {
        setEndpointId(s.runpod_endpoint_id);
        const wizardKey = `fh-wizard-${APP_VERSION}`;
        if (!s.runpod_api_key_set && localStorage.getItem(wizardKey) !== "1") setOnboarding(true);
        else {
          client.getRunpodEndpoints()
            .then((eps) => setEndpointNames(eps.map((e) => e.name)))
            .catch(() => setEndpointNames(null));
        }
      }).catch(() => {});
      // Backend may still be starting up (electron cold start): retry listOutputs briefly.
      (async () => {
        for (let i = 0; i < 6; i++) {
          try {
            const res = await client.listOutputsPage({ limit: 50, offset: 0 });
            setOutputs(res.outputs);
            setOutputsTotal(res.total);
            res.outputs.forEach((o) => knownOutputs.current.add(o.filename));
            return;
          } catch {
            await new Promise((r) => window.setTimeout(r, 1000));
          }
        }
      })();
    })();

    // Watch for outputs produced by externally-submitted jobs (MCP/API) —
    // they finish server-side with no local poller to pick them up.
    const outputsTimer = window.setInterval(async () => {
      try {
        const res = await client.listOutputsPage({ limit: 50, offset: 0 });
        const fresh = res.outputs.filter((o) => !knownOutputs.current.has(o.filename));
        if (!fresh.length) return;
        fresh.forEach((o) => knownOutputs.current.add(o.filename));
        setOutputs((prev) => [...fresh, ...prev.filter((o) => !fresh.some((f) => f.filename === o.filename))]);
        setOutputsTotal(res.total);
        setOutputsRefreshToken((n) => n + 1);
        setPreviewKey(null);
        notifyDone(fresh.length === 1 ? fresh[0].filename : `${fresh.length} new outputs`);
      } catch {
        /* backend unreachable — retry next tick */
      }
    }, 15000);

    // Worker updates from the Hub — on start and every 10 minutes.
    const refreshHubUpdates = () => {
      client.getHubUpdates()
        .then((updates) => setHubUpdates(Object.fromEntries(updates.map((u) => [u.workflow_id, u]))))
        .catch(() => {});
    };
    refreshHubUpdates();
    const hubTimer = window.setInterval(refreshHubUpdates, 10 * 60 * 1000);
    return () => {
      Object.values(pollers.current).forEach(window.clearInterval);
      window.clearInterval(hubTimer);
      window.clearInterval(outputsTimer);
    };
  }, [client]);

  // On workflow switch: reset form to declared defaults.
  useEffect(() => {
    const defaults: Record<string, unknown> = {};
    for (const p of workflow?.parameters || []) {
      if (p.default !== undefined && p.default !== null) defaults[p.key] = p.default;
    }
    setValues(defaults);
    setImageSlots({});
    setError("");
  }, [selectedId]);

  const setValue = (key: string, value: unknown) =>
    setValues((prev) => ({ ...prev, [key]: value }));

  const imageParam = (workflow?.parameters || []).find((p) => p.type === "images");
  const audioParam = (workflow?.parameters || []).find((p) => p.type === "audio");
  const videoParam = (workflow?.parameters || []).find((p) => p.type === "video");

  const showUiToast = (message: string, showOpenEditor = false) => {
    if (uiToastTimerRef.current !== null) {
      window.clearTimeout(uiToastTimerRef.current);
    }
    setUiToast({ message, showOpenEditor });
    uiToastTimerRef.current = window.setTimeout(() => {
      setUiToast(null);
      uiToastTimerRef.current = null;
    }, 4500);
  };

  const useAsInput = async (file: File, remoteUrl?: string) => {
    const kind = file.type.startsWith("audio/") ? "audio" : file.type.startsWith("video/") ? "video" : "image";
    try {
      const target = kind === "audio" ? audioParam : kind === "video" ? videoParam : imageParam;
      if (!target) {
        showUiToast(t.editorNoWorkflowInputSlot, false);
        return;
      }
      if (remoteUrl && (kind !== "image" || workflow?.public_endpoint)) {
        if (kind === "image") {
          setImageSlots((prev) => ({
            ...prev,
            [target.key]: [...(prev[target.key] ?? []), remoteUrl].slice(-(target.max ?? 1)),
          }));
        } else {
          setValue(target.key, remoteUrl);
        }
        if (appModeRef.current === "editor") {
          setHeroLightbox(null);
          setAppMode("workflows");
        }
        return;
      }
      const res = await client.uploadImage(file);
      if (kind === "image") {
        setImageSlots((prev) => ({
          ...prev,
          [target.key]: [...(prev[target.key] ?? []), res.filename].slice(-(target.max ?? 1)),
        }));
      } else {
        setValue(target.key, res.filename);
      }
      if (appModeRef.current === "editor") {
        setHeroLightbox(null);
        setAppMode("workflows");
      }
    } catch (e) {
      setError(String(e));
    }
  };

  const editorSourceKeys = useMemo(
    () => new Set(editorSources.map(clipKey)),
    [editorSources]
  );

  const addVideosToEditor = (videos: OutputFile[], opts?: { switchToEditor?: boolean }) => {
    const accepted = videos.filter((v) => !isAudioFile(v.filename));
    if (accepted.length === 0) return;
    const existing = new Set(editorSources.map(clipKey));
    const newCount = accepted.filter((v) => !existing.has(clipKey(v))).length;
    setEditorSources((prev) => {
      const prevSet = new Set(prev.map(clipKey));
      const added = accepted.filter((v) => !prevSet.has(clipKey(v)));
      return added.length > 0 ? [...prev, ...added] : prev;
    });
    if (opts?.switchToEditor) {
      setEditorActiveKey(clipKey(accepted[0]));
      setGalleryOpen(false);
      setHeroLightbox(null);
      setAppMode("editor");
    } else {
      setEditorActiveKey((prev) => prev ?? clipKey(accepted[0]));
      showUiToast(
        newCount > 0 ? format(t.editorAddedToast, newCount) : t.cardAlreadyInEditor,
        true
      );
    }
  };

  const openVideosInEditor = (videos: OutputFile[]) =>
    addVideosToEditor(videos, { switchToEditor: true });

  const useAudioInEditor = async (audio: OutputFile) => {
    let dur = audio.duration_s && audio.duration_s > 0 ? audio.duration_s : 0;
    if (dur <= 0) {
      try {
        const res = await client.probeVideos([
          { filename: audio.filename, subfolder: audio.subfolder || "", file_type: "output" },
        ]);
        const first = res.items?.[0];
        if (first && !first.error && first.duration_s > 0) dur = first.duration_s;
      } catch {
        /* ignore */
      }
    }
    setEditorAudioTrack({
      filename: audio.filename,
      subfolder: audio.subfolder || "",
      fileType: "output",
      url: audio.url,
      durationS: dur,
      startOffsetS: 0,
      trimStartS: 0,
      trimEndS: dur > 0 ? dur : null,
      volume: 0.8,
      loop: false,
      fadeInS: 0.3,
      fadeOutS: 0.5,
      duckVideoAudio: 0.35,
    });
    showUiToast(format(t.editorAudioAddedToast, audio.filename), true);
  };

  const applyRestoredEditorProject = (
    loaded: EditorProjectLoadResponse,
    strategy: "replace" | "append"
  ) => {
    const resolvedMap = new Map<string, OutputFile>();
    for (const src of loaded.resolved_sources) {
      resolvedMap.set(clipKey(src), src);
    }

    const nextSegs: TimelineSegment[] = [];
    const defaults = createDefaultSegmentEffects();
    for (const s of loaded.project.segments) {
      const k = clipKey({ filename: s.filename, subfolder: s.subfolder || "" });
      const src = resolvedMap.get(k);
      if (!src) continue;
      const startS = Math.max(0, Number(s.start_s || 0));
      const endS =
        typeof s.end_s === "number" && s.end_s > startS ? Number(s.end_s) : startS + 0.05;
      const dir =
        s.direction === "reverse" || s.direction === "boomerang" ? s.direction : "normal";
      const tr = s.transition_out;
      const mKind =
        s.media_kind === "image" || isImageFilename(s.filename) ? "image" : "video";
      const kb =
        s.ken_burns === "zoom_in" ||
        s.ken_burns === "zoom_out" ||
        s.ken_burns === "pan_left" ||
        s.ken_burns === "pan_right"
          ? s.ken_burns
          : "none";
      const txtOv =
        s.text_overlay && typeof s.text_overlay.text === "string" && s.text_overlay.text.trim()
          ? {
              text: s.text_overlay.text,
              position:
                s.text_overlay.position === "top" || s.text_overlay.position === "center"
                  ? s.text_overlay.position
                  : ("bottom" as const),
              fontSize:
                typeof s.text_overlay.font_size === "number"
                  ? clamp(s.text_overlay.font_size, 14, 120)
                  : 36,
              color: s.text_overlay.color || "#ffffff",
              bgOpacity:
                typeof s.text_overlay.bg_opacity === "number"
                  ? clamp(s.text_overlay.bg_opacity, 0, 1)
                  : 0.55,
            }
          : null;
      nextSegs.push({
        id: makeSegmentId(),
        sourceKey: k,
        source: src,
        mediaKind: mKind,
        startS,
        endS,
        mute: Boolean(s.mute),
        speed:
          typeof s.speed === "number" && Number.isFinite(s.speed)
            ? clamp(s.speed, 0.25, 4)
            : defaults.speed,
        direction: dir,
        volume:
          typeof s.volume === "number" && Number.isFinite(s.volume)
            ? clamp(s.volume, 0, 2)
            : defaults.volume,
        fadeInS:
          typeof s.fade_in_s === "number" && Number.isFinite(s.fade_in_s)
            ? Math.max(0, s.fade_in_s)
            : defaults.fadeInS,
        fadeOutS:
          typeof s.fade_out_s === "number" && Number.isFinite(s.fade_out_s)
            ? Math.max(0, s.fade_out_s)
            : defaults.fadeOutS,
        kenBurns: kb,
        textOverlay: txtOv,
        transitionOut:
          tr && tr.type
            ? {
                type: tr.type,
                durationS:
                  typeof tr.duration_s === "number" && Number.isFinite(tr.duration_s)
                    ? clamp(tr.duration_s, 0, 5)
                    : 0.5,
              }
            : { ...defaults.transitionOut },
      });
    }

    const restoredAudioRaw = loaded.project.audio_track;
    const restoredAudio: EditorAudioTrack | null =
      restoredAudioRaw && restoredAudioRaw.filename
        ? {
            filename: restoredAudioRaw.filename,
            subfolder: restoredAudioRaw.subfolder || "",
            fileType: restoredAudioRaw.file_type === "input" ? "input" : "output",
            url: client.abs(
              restoredAudioRaw.file_type === "input"
                ? `/outputs/${encodeURIComponent(restoredAudioRaw.filename)}?type=input`
                : `/outputs/${encodeURIComponent(restoredAudioRaw.filename)}${
                    restoredAudioRaw.subfolder
                      ? `?subfolder=${encodeURIComponent(restoredAudioRaw.subfolder)}`
                      : ""
                  }`
            ),
            durationS:
              restoredAudioRaw.trim_end_s && restoredAudioRaw.trim_end_s > 0
                ? restoredAudioRaw.trim_end_s
                : 0,
            startOffsetS: Math.max(0, Number(restoredAudioRaw.start_offset_s || 0)),
            trimStartS: Math.max(0, Number(restoredAudioRaw.trim_start_s || 0)),
            trimEndS:
              typeof restoredAudioRaw.trim_end_s === "number"
                ? restoredAudioRaw.trim_end_s
                : null,
            volume: clamp(Number(restoredAudioRaw.volume ?? 0.8), 0, 2),
            loop: Boolean(restoredAudioRaw.loop),
            fadeInS: Math.max(0, Number(restoredAudioRaw.fade_in_s || 0)),
            fadeOutS: Math.max(0, Number(restoredAudioRaw.fade_out_s || 0)),
            duckVideoAudio: clamp(Number(restoredAudioRaw.duck_video_audio ?? 0.35), 0, 1),
          }
        : null;

    const importedDrafts: Record<string, TrimDraft> = {};
    for (const [k, d] of Object.entries(loaded.project.trim_drafts || {})) {
      importedDrafts[k] = {
        inS: Math.max(0, Number(d.in_s || 0)),
        outS: Math.max(0, Number(d.out_s || 0)),
        mute: Boolean(d.mute),
      };
    }

    if (strategy === "replace") {
      setEditorSources(loaded.resolved_sources);
      setEditorSegments(nextSegs);
      setEditorAudioTrack(restoredAudio);
      setEditorTrimDrafts(importedDrafts);
      const actKey = loaded.project.active_source
        ? clipKey(loaded.project.active_source)
        : null;
      setEditorActiveKey(
        actKey && resolvedMap.has(actKey)
          ? actKey
          : loaded.resolved_sources[0]
          ? clipKey(loaded.resolved_sources[0])
          : null
      );
      setEditorExportSettings({
        ...createDefaultExportSettings(),
        ...(loaded.project.export_settings || {}),
      });
      setEditorActiveProjectId(loaded.source_kind === "draft" ? loaded.project_id ?? null : null);
      setEditorActiveProjectName(loaded.name || loaded.project.project_name || "");
    } else {
      setEditorSources((prev) => {
        const existing = new Set(prev.map(clipKey));
        return [...prev, ...loaded.resolved_sources.filter((s) => !existing.has(clipKey(s)))];
      });
      setEditorSegments((prev) => [...prev, ...nextSegs]);
      setEditorTrimDrafts((prev) => ({ ...importedDrafts, ...prev }));
      setEditorActiveKey((prev) =>
        prev || (loaded.resolved_sources[0] ? clipKey(loaded.resolved_sources[0]) : null)
      );
    }

    setEditorMissingFilesNotice(
      loaded.missing_files.map((m) => (m.subfolder ? `${m.subfolder}/${m.filename}` : m.filename))
    );
    setPendingRestoreProject(null);
    setGalleryOpen(false);
    setHeroLightbox(null);
    setAppMode("editor");
  };

  const requestRestoreEditorProject = (loaded: EditorProjectLoadResponse) => {
    if (editorSources.length === 0 && editorSegments.length === 0) {
      applyRestoredEditorProject(loaded, "replace");
      return;
    }
    setPendingRestoreProject(loaded);
  };

  const restoreProjectFromOutput = async (o: OutputFile) => {
    try {
      const loaded = await client.loadEditorProjectFromOutput(o);
      requestRestoreEditorProject(loaded);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const jobsActive = Object.keys(jobs).length > 0;

  // Local wall-clock ticker — RunPod's delayTime/executionTime are unreliable
  // for UX purposes, so elapsed time is measured from submission.
  useEffect(() => {
    if (!jobsActive) return;
    setNow(Date.now());
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [jobsActive]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    client
      .listEditorProjects()
      .then((res) => {
        if (active) setEditorAutosaveSummary(res.autosave ?? null);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [client]);

  useEffect(() => {
    if (editorSources.length === 0 && editorSegments.length === 0) return;
    const timer = window.setTimeout(() => {
      const payload = buildEditorProjectPayload({
        projectName:
          editorActiveProjectName || editorExportSettings.output_filename || "Autosave",
        sources: editorSources,
        activeKey: editorActiveKey,
        trimDrafts: editorTrimDrafts,
        segments: editorSegments,
        audioTrack: editorAudioTrack,
        exportSettings: editorExportSettings,
      });
      client
        .saveEditorAutosave(payload)
        .then((summary) => {
          if (mountedRef.current) setEditorAutosaveSummary(summary);
        })
        .catch(() => {});
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [
    client,
    editorSources,
    editorActiveKey,
    editorTrimDrafts,
    editorSegments,
    editorAudioTrack,
    editorExportSettings,
    editorActiveProjectName,
  ]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey) {
        if (e.key === "1") {
          e.preventDefault();
          setAppMode("workflows");
        } else if (e.key === "2") {
          e.preventDefault();
          setAppMode("wildcards");
        } else if (e.key === "3") {
          e.preventDefault();
          setAppMode("editor");
        } else if (e.key === "4") {
          e.preventDefault();
          setAppMode("image");
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const maybeSubmitNext = () => {
    const b = batchRef.current;
    if (!b || !workflow) return;
    while (b.queue.length > 0 && inFlightRef.current < b.maxInFlight) {
      void submitBatchJob(b.queue.shift()!);
    }
    setBatchQueue({ q: b.queue.length, f: inFlightRef.current });
    if (!b.queue.length && inFlightRef.current === 0) batchRef.current = null;
  };

  const submitBatchJob = async (item: { params: Record<string, unknown>; images: string[]; video?: string }) => {
    if (!workflow) return;
    inFlightRef.current += 1;
    try {
      const res = await client.executeWorkflow(workflow.id, item.params, item.images, item.video, preferProvider);
      startPolling(res.prompt_id, () => { inFlightRef.current = Math.max(0, inFlightRef.current - 1); maybeSubmitNext(); });
    } catch (e) {
      inFlightRef.current = Math.max(0, inFlightRef.current - 1);
      setError(String(e));
      batchRef.current = null;
    }
  };

  const setDirectorJob = (id: string, active: boolean) =>
    setJobs((prev) => {
      if (active) return { ...prev, [id]: { state: "IN_PROGRESS", startedAt: Date.now() } };
      const { [id]: _drop, ...rest } = prev;
      return rest;
    });

  const startPolling = (jobId: string, onDone?: () => void) => {
    setJobs((prev) => ({ ...prev, [jobId]: { state: "IN_QUEUE", startedAt: Date.now() } }));
    pollers.current[jobId] = window.setInterval(async () => {
      try {
        const st = await client.getExecutionStatus(jobId);
        if (st.status === "running") {
          setJobs((prev) =>
            prev[jobId] ? { ...prev, [jobId]: { ...prev[jobId], state: st.remote_status ?? "RUNNING", progress: st.progress, cost: st.cost_usd } } : prev,
          );
          return;
        }
        window.clearInterval(pollers.current[jobId]);
        if (st.status === "success") {
          setJobs((prev) =>
            prev[jobId] ? { ...prev, [jobId]: { ...prev[jobId], state: "DONE", cost: st.cost_usd ?? prev[jobId].cost, progress: { pct: 100 } } } : prev,
          );
          window.setTimeout(() => {
            setJobs((prev) => { const { [jobId]: _, ...rest } = prev; return rest; });
          }, 5000);
          st.outputs.forEach((o) => knownOutputs.current.add(o.filename));
          setOutputs((prev) => [...st.outputs.filter((o) => !prev.some((p) => p.filename === o.filename)), ...prev]);
          setOutputsTotal((n) => n + st.outputs.length);
          setOutputsRefreshToken((n) => n + 1);
          setPreviewKey(null); // follow the freshest output
          if (st.texts && Object.keys(st.texts).length) setJobTexts(st.texts);
          notifyDone(st.outputs.map((o) => o.filename).slice(0, 3).join(", ") || "job done");
        } else {
          setJobs((prev) => { const { [jobId]: _, ...rest } = prev; return rest; });
          if (st.status !== "cancelled") {
            setError(st.error || "Esecuzione fallita");
          }
        }
        onDone?.();
      } catch (e) {
        window.clearInterval(pollers.current[jobId]);
        setJobs((prev) => { const { [jobId]: _, ...rest } = prev; return rest; });
        setError(String(e));
        onDone?.();
      }
    }, 4000);
  };

  const PRESETS_NEEDING_IMG2 = new Set([
  "faceswap", "headswap", "eyeswap", "hairswap", "makeupswap", "outfitswap",
  "multiref", "poseswap", "expressionswap", "backgroundswap",
]);

function presetInPrompt(text: string): string | null {
  const m = text.match(/__qwen21\/([a-z0-9_]+)__/i);
  return m ? m[1].toLowerCase() : null;
}

const stopJobs = async () => {
    batchRef.current = null;
    const ids = Object.keys(jobs);
    if (!ids.length) return;
    for (const jobId of ids) {
      window.clearInterval(pollers.current[jobId]);
      delete pollers.current[jobId];
    }
    setJobs({});
    await Promise.all(ids.map((id) => client.cancelExecution(id).catch(() => {})));
  };

const applyPins = (text: string) =>
  text.replace(/__([\w.\-/\\]+)__/g, (m, k) => {
    const list = pins[k];
    return list?.length ? list[Math.floor(Math.random() * list.length)] : m;
  });

const execute = async () => {
    if (!workflow) return;
    setError("");
    setJobTexts({});
    try {
      const params: Record<string, unknown> = {};
      const images: string[] = [];
      let video: string | undefined;
      for (const p of workflow.parameters || []) {
        const v = values[p.key];
        if (p.type === "images") {
          images.push(...(imageSlots[p.key] ?? []));
        } else if (p.type === "video") {
          video = String(v ?? "") || undefined;
        } else if (v !== undefined) {
          params[p.key] = typeof v === "string" ? applyPins(v) : v;
        }
      }
      const loras = values.loras;
      if (Array.isArray(loras) && loras.length) params.loras = loras;
      const ckpt = values.checkpoint;
      if (typeof ckpt === "string" && ckpt) params.checkpoint = ckpt;
      const dm = values.diffusion_model;
      if (typeof dm === "string" && dm) params.diffusion_model = dm;
      const preset = presetInPrompt(String(params.prompt ?? ""));
      if (preset && PRESETS_NEEDING_IMG2.has(preset) && images.length < 2) {
        throw new Error(`Il preset "${preset}" richiede 2 immagini (carica anche image2).`);
      }
      const count = Math.min(500, Math.max(1, Math.floor(batchCount)));
      if (count > 1) {
        if (count > 10 && !window.confirm(format(t.batchConfirm, count))) return;
        if (!batchRef.current) batchRef.current = { queue: [], maxInFlight: 8 };
        for (let i = 0; i < count; i++) batchRef.current.queue.push({ params, images, video });
        setBatchQueue({ q: batchRef.current.queue.length, f: inFlightRef.current });
        maybeSubmitNext();
        return;
      }
      const res = await client.executeWorkflow(workflow.id, params, images, video, preferProvider);
      startPolling(res.prompt_id);
    } catch (e) {
      setError(String(e));
    }
  };

  return (
    <LangContext.Provider value={{ lang, setLang }}>
    <div className="flex h-full text-text">
      {appMode === "image" ? (
        <ImageEditorView
          mode={appMode}
          onModeChange={setAppMode}
          seed={imageEditorSeed}
          onSeedConsumed={() => setImageEditorSeed(null)}
          onSave={async (blob, name) => {
            await client.saveOutputImage(blob, name);
          }}
          onRemoveBg={(blob, model) => client.removeBackground(blob, model)}
          onGenerate={async (blob, prompt, size, _auto, onState) => {
            const b64 = await new Promise<string>((res, rej) => {
              const fr = new FileReader();
              fr.onload = () => res(fr.result as string);
              fr.onerror = rej;
              fr.readAsDataURL(blob);
            });
            const { prompt_id } = await client.executeWorkflow("qwen21-turbo", {
              prompt,
              image_size: size,
              seed: -1,
              "526:SaveImageState.format": "png",
              // the workflow only saves through the QwenVL-enhanced branch
              enhance: true,
              vl_preset: "QWEN › Edit",
            }, [b64]);
            const deadline = Date.now() + 8 * 60 * 1000;
            for (;;) {
              await new Promise((r) => setTimeout(r, 2000));
              const st = await client.getExecutionStatus(prompt_id);
              if (st.status === "running") onState?.(st.remote_status ?? "RUNNING", st.progress);
              if (st.status === "success") {
                const img = (st.outputs ?? []).find((o) => o.media_type === "image" || /\.(png|jpe?g|webp)$/i.test(o.filename)) ?? st.outputs?.[0];
                if (!img?.url) throw new Error("no output image");
                const resp = await fetch(img.url);
                if (!resp.ok) throw new Error("output download failed");
                return resp.blob();
              }
              if (st.status === "error" || st.status === "cancelled") throw new Error(st.error || st.status);
              if (Date.now() > deadline) throw new Error("timeout waiting for generation");
            }
          }}
          onListOutputs={() => client.listOutputs()}
          onOutputsChanged={() => client.listOutputs().then(setOutputs).catch(() => {})}
          onNotify={(msg) => showUiToast(msg, false)}
        />
      ) : appMode === "editor" ? (
        <VideoEditorView
          mode={appMode}
          onModeChange={setAppMode}
          client={client}
          endpointId={endpointId}
          sources={editorSources}
          setSources={setEditorSources}
          activeKey={editorActiveKey}
          setActiveKey={setEditorActiveKey}
          segments={editorSegments}
          setSegments={setEditorSegments}
          audioTrack={editorAudioTrack}
          setAudioTrack={setEditorAudioTrack}
          trimDrafts={editorTrimDrafts}
          setTrimDrafts={setEditorTrimDrafts}
          exportSettings={editorExportSettings}
          setExportSettings={setEditorExportSettings}
          activeProjectId={editorActiveProjectId}
          setActiveProjectId={setEditorActiveProjectId}
          activeProjectName={editorActiveProjectName}
          setActiveProjectName={setEditorActiveProjectName}
          autosaveSummary={editorAutosaveSummary}
          missingFilesNotice={editorMissingFilesNotice}
          onDismissMissingFiles={() => setEditorMissingFilesNotice([])}
          onRequestRestoreProject={requestRestoreEditorProject}
          activeJobsCount={Object.keys(jobs).length}
          onOutputsChanged={() => client.listOutputs().then(setOutputs).catch(() => {})}
          canUseImageInWorkflow={!!imageParam}
          canUseVideoInWorkflow={!!videoParam}
          onUseFileAsInput={(file) => useAsInput(file)}
          onNotify={(msg) => showUiToast(msg, false)}
        />
      ) : (
        <>
      <Sidebar
        workflows={workflows}
        selectedId={selectedId}
        onSelect={(id) => { setSelectedId(id); setAppMode("workflows"); }}
        endpointId={endpointId}
        endpointNames={endpointNames}
        mode={appMode}
        onModeChange={setAppMode}
        editorCount={editorSources.length}
        onOpenExternal={(url) => bridge?.openExternal?.(url)}
        hubUpdates={hubUpdates}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Header */}
        <header className="relative z-50 flex items-center justify-between border-b border-border bg-panel/70 px-6 py-3.5 backdrop-blur-md">
          <div className="flex min-w-0 items-center gap-4">
            <div className="flex shrink-0 items-center rounded-lg border border-border bg-bg/60 p-0.5">
              {PROVIDERS.map((p) => (
                <button
                  key={p.id}
                  onClick={() => { setPreferProvider(p.id); localStorage.setItem("forgehub.provider", p.id); }}
                  title={`${p.label} — ${t.providerSwitch}`}
                  className={`rounded-md px-2.5 py-1.5 transition ${preferProvider === p.id ? "bg-accent/25 text-accent" : "text-muted hover:text-text"}`}
                >
                  <svg viewBox="0 0 246 246" fill="currentColor" className="h-[17px] w-[17px]"><path d={p.path} /></svg>
                </button>
              ))}
            </div>
            <div className="min-w-0">
            <div className="truncate text-[15px] font-bold tracking-tight">
              {appMode === "wildcards" ? t.wildcardsManager : workflow ? workflow.name : "Select a workflow"}
            </div>
            {appMode === "workflows" && workflow?.description && (
              <div className="mt-0.5 truncate text-[12px] text-muted">{workflow.description}</div>
            )}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {appMode === "workflows" && ([
              { id: "outputs-visibility", icon: outputsHidden ? <EyeOff size={17} /> : <Eye size={17} />, title: outputsHidden ? t.showOutputs : t.hideOutputs, active: outputsHidden, onClick: toggleOutputsHidden },
              { id: "gallery", icon: <Images size={17} />, title: t.outputsTitle, active: galleryOpen, onClick: () => setGalleryOpen((o) => !o) },
              { id: "chat", icon: <MessageSquare size={17} />, title: t.promptAssist, active: chatOpen, onClick: () => setChatOpen((o) => !o) },
            ]).map((b) => (
              <button
                key={b.id}
                onClick={b.onClick}
                title={b.title}
                aria-label={b.title}
                aria-pressed={b.active}
                className={`relative shrink-0 rounded-lg border p-2.5 transition-all duration-150 ${
                  b.active
                    ? "border-accent/60 bg-accent/10 text-accent shadow-[0_0_14px_rgb(124_92_255/0.18)]"
                    : "border-border bg-panel text-muted hover:border-border-strong hover:bg-panel-hover hover:text-text"
                }`}
              >
                {b.icon}
              </button>
            ))}
            <button
              onClick={() => setSettingsOpen(true)}
              title={t.settings}
              className={`relative shrink-0 rounded-lg border p-2.5 transition-all duration-150 ${
                settingsOpen
                  ? "border-accent/60 bg-accent/10 text-accent shadow-[0_0_14px_rgb(124_92_255/0.18)]"
                  : "border-border bg-panel text-muted hover:border-border-strong hover:bg-panel-hover hover:text-text"
              }`}
            >
              <Settings size={17} />
            </button>
            {appMode === "workflows" && (
              <>
                {workflow?.price_hint && (
                  <span className="rounded-lg border border-border bg-panel px-2.5 py-1.5 text-[11px] tabular-nums text-muted" title="Per-use price (RunPod Public Endpoint)">
                    {workflow.price_hint}
                  </span>
                )}
                <div className="relative">
                  <button
                    onClick={() => setBatchOpen((o) => !o)}
                    title={format(t.batchHint, batchCount)}
                    className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-2 text-[12px] tabular-nums transition-all duration-150 ${
                      batchCount > 1
                        ? "border-accent/50 bg-accent/10 text-accent"
                        : "border-border bg-panel text-muted hover:border-border-strong hover:text-text"
                    }`}
                  >
                    <Repeat size={13} className="shrink-0" />
                    <span>×{batchCount}</span>
                  </button>
                  {batchOpen && (
                    <>
                      <button className="fixed inset-0 z-30 cursor-default" onClick={() => setBatchOpen(false)} />
                      <div className="absolute right-0 top-full z-40 mt-1.5 w-64 rounded-xl border border-border bg-panel p-3 shadow-[var(--shadow-panel)]">
                        <div className="text-[10px] font-semibold uppercase tracking-[0.08em] text-muted">{t.batchTitle}</div>
                        <label className="mt-2.5 block text-[11px] text-muted">{t.batchRepeat}</label>
                        <input
                          type="number" min={1} max={500} value={batchCount}
                          onChange={(e) => setBatchCount(Math.min(500, Math.max(1, Number(e.target.value) || 1)))}
                          className="mt-1 w-full rounded-lg border border-border bg-bg-elev px-2.5 py-1.5 text-[12px] tabular-nums text-text outline-none focus:border-accent/70"
                        />
                        <p className="mt-2.5 text-[10px] leading-relaxed text-faint">{format(t.batchHint, batchCount)}</p>
                        {(batchQueue.q > 0 || batchQueue.f > 0) && (
                          <p className="mt-1.5 text-[10px] font-medium text-accent">{format(t.batchQueue, batchQueue.q, batchQueue.f)}</p>
                        )}
                      </div>
                    </>
                  )}
                </div>
                <button
                  onClick={execute}
                  disabled={!workflow}
                  className="ml-1 flex items-center gap-2 rounded-lg bg-gradient-to-b from-accent-hover to-accent px-5 py-2 text-[13px] font-bold text-white shadow-[0_1px_0_rgb(255_255_255/0.18)_inset,0_4px_18px_rgb(124_92_255/0.35)] transition-all duration-150 hover:shadow-[0_1px_0_rgb(255_255_255/0.25)_inset,0_6px_26px_rgb(124_92_255/0.5)] hover:brightness-110 active:scale-[0.98] disabled:cursor-default disabled:opacity-50 disabled:shadow-none"
                >
                  <Play size={14} />
                  {t.execute}
                </button>
              </>
            )}
          </div>
        </header>

        {/* Update banner — appears when a newer GitHub release exists */}
        {update && (
          <div className="flex items-center justify-between border-b border-border bg-accent/10 px-6 py-2 text-[12px] backdrop-blur-md">
            <span className="flex items-center gap-2 text-accent-hover">
              <span className="h-1.5 w-1.5 rounded-full bg-accent" />
              {format(t.updateAvailable, update.latest)}
            </span>
            <span className="flex items-center gap-2">
              {update.phase === "done" ? (
                <button
                  onClick={() => bridge?.installUpdate?.(update.newApp)}
                  className="rounded-md border border-accent/50 bg-accent/15 px-2.5 py-1 text-[10px] font-semibold text-accent-hover transition-colors hover:bg-accent/25"
                >
                  {t.updateRestart}
                </button>
              ) : update.auto ? (
                update.phase === "downloading" ? (
                  <span className="px-2.5 py-1 text-[10px] font-semibold text-accent-hover">{format(t.updateDownloading, update.percent ?? 0)}</span>
                ) : (
                  <button
                    onClick={async () => {
                      setUpdate({ ...update, phase: "downloading", percent: 0 });
                      const r = await bridge?.downloadUpdate?.(update.zipUrl);
                      setUpdate((u) => u && { ...u, phase: r?.ok ? "done" : "ready", newApp: r?.newApp, err: r?.ok ? undefined : r?.error });
                    }}
                    className="rounded-md border border-accent/50 bg-accent/15 px-2.5 py-1 text-[10px] font-semibold text-accent-hover transition-colors hover:bg-accent/25"
                  >
                    {t.updateDownload}
                  </button>
                )
              ) : (
                <button
                  onClick={() => bridge?.openExternal?.(update.downloadUrl ?? update.releaseUrl ?? "")}
                  className="rounded-md border border-accent/50 bg-accent/15 px-2.5 py-1 text-[10px] font-semibold text-accent-hover transition-colors hover:bg-accent/25"
                >
                  {t.updateDownload}
                </button>
              )}
              {update.err && <span className="text-danger max-w-64 truncate" title={update.err}>{update.err}</span>}
              <button
                onClick={() => bridge?.openExternal?.(update.releaseUrl ?? "")}
                className="rounded-md border border-border px-2.5 py-1 text-[10px] font-medium text-muted transition-colors hover:text-text"
              >
                {t.updateDetails}
              </button>
              <button onClick={() => setUpdate(null)} className="rounded p-1 text-faint transition-colors hover:text-text">
                <X size={12} />
              </button>
            </span>
          </div>
        )}

        {/* Active jobs — pinned under header, visible on any workflow */}
        {Object.keys(jobs).length > 0 && (
          <div className="border-b border-border bg-panel/70 px-6 py-2 backdrop-blur-md">
            <div className="flex items-center justify-between text-[11px] text-muted">
              <span className="flex items-center gap-2">
                <span className="h-1.5 w-1.5 rounded-full bg-accent" style={{ animation: "fh-pulse 1.6s ease-in-out infinite" }} />
                {Object.keys(jobs).length} job{Object.keys(jobs).length > 1 ? "s" : ""} —{" "}
                {Object.values(jobs).some((j) => j.state === "DONE") ? t.jobsDone : Object.values(jobs).some((j) => j.state === "IN_PROGRESS") ? t.jobsGenerating : t.jobsQueued}
                {(() => {
                  const vals = Object.values(jobs);
                  const done = vals.some((j) => j.state === "DONE");
                  const live = vals.map((j) => j.progress).find((x) => x?.pct != null);
                  const cost = vals.map((j) => j.cost).find((c) => c != null);
                  const parts: string[] = [];
                  if (live && !done) parts.push(`${stageLabel(live.stage)} ${live.pct}%`);
                  if (cost != null) parts.push(`${done ? "" : "~"}$${cost.toFixed(3)}`);
                  return parts.length ? ` · ${parts.join(" · ")}` : "";
                })()}
              </span>
              <span className="flex items-center gap-2">
                <span className="tabular-nums">
                  {fmtElapsed(Math.max(...Object.values(jobs).map((j) => Math.floor((now - j.startedAt) / 1000))))}
                </span>
                <button
                  onClick={stopJobs}
                  title={t.stop}
                  className="flex items-center gap-1 rounded-md border border-danger/40 bg-danger/10 px-2 py-1 text-[10px] font-semibold text-danger transition-colors hover:bg-danger/20"
                >
                  <Square size={9} />
                  {t.stop}
                </button>
              </span>
            </div>
            <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-bg">
              {(() => { const p = Object.values(jobs).map((j) => j.progress).find((x) => x?.pct != null); return p ? (
                <div className="h-full rounded-full bg-gradient-to-r from-accent to-magenta transition-[width] duration-500" style={{ width: `${Math.min(100, p.pct)}%` }} />
              ) : (
                <div className="relative h-full w-full">
                  <div
                    className="absolute h-full w-1/3 rounded-full bg-gradient-to-r from-accent to-magenta"
                    style={{ animation: "fh-shimmer 1.8s ease-in-out infinite" }}
                  />
                </div>
              ); })()}
            </div>
          </div>
        )}

        {/* Main */}
        <main className="flex-1 overflow-y-auto p-6">
          <div className="mx-auto flex max-w-[1440px] items-start gap-6">
            {/* Latest output hero + recent filmstrip — fills the left gutter */}
            <aside className={appMode === "wildcards" || workflow?.hide_outputs || outputsHidden ? "hidden" : "sticky top-0 hidden w-[460px] shrink-0 xl:block 2xl:w-[540px]"}>
              <div className="rounded-xl border border-border bg-panel p-3 shadow-[var(--shadow-panel)]">
                <div className="mb-2 flex items-center justify-between px-1">
                  <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">
                    <span className="h-3 w-[3px] rounded-full bg-gradient-to-b from-accent to-magenta" />
                    {t.outputsTitle}
                  </div>
                  <button
                    onClick={() => setGalleryOpen(true)}
                    className="flex items-center gap-1 rounded-md border border-border px-2 py-1 text-[10px] font-medium text-muted transition-colors hover:border-accent/50 hover:text-text"
                  >
                    <Images size={11} />
                    {t.library}
                  </button>
                </div>
                {outputs.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-border py-14 text-center text-[11px] leading-relaxed text-faint whitespace-pre-line">
                    {t.outputsEmpty}
                  </div>
                ) : (
                  <>
                    {(() => {
                      const hero = outputs.find((o) => `${o.subfolder}/${o.filename}` === previewKey) ?? outputs[0];
                      const heroVideo = isVideoFile(hero.filename);
                      const heroAudio = isAudioFile(hero.filename);
                      return (
                        <div className="overflow-hidden rounded-lg border border-border bg-bg">
                          {heroVideo ? (
                            <div className="relative">
                              <video
                                key={heroKey}
                                src={hero.url}
                                poster={hero.thumb}
                                preload="metadata"
                                controls
                                onLoadedMetadata={(e) => setHeroDims({ w: e.currentTarget.videoWidth, h: e.currentTarget.videoHeight })}
                                className="max-h-[68vh] w-full object-contain"
                              />
                              <button
                                onClick={() => setHeroLightbox(hero)}
                                title={hero.filename}
                                className="absolute right-2 top-2 rounded-md bg-black/60 p-1.5 text-white/70 backdrop-blur-sm transition-colors hover:text-white"
                              >
                                <Expand size={13} />
                              </button>
                            </div>
                          ) : heroAudio ? (
                            <div className="relative flex h-40 w-full flex-col items-center justify-center gap-2 text-muted">
                              <Music size={22} />
                              <audio src={hero.url} controls className="w-4/5" />
                              <button
                                onClick={() => setHeroLightbox(hero)}
                                title={hero.filename}
                                className="absolute right-2 top-2 rounded-md bg-black/60 p-1.5 text-white/70 backdrop-blur-sm transition-colors hover:text-white"
                              >
                                <Expand size={13} />
                              </button>
                            </div>
                          ) : (
                            <button onClick={() => setHeroLightbox(hero)} title={hero.filename} className="block w-full cursor-zoom-in">
                              <img src={hero.url} alt={hero.filename} onLoad={(e) => setHeroDims({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })} className="max-h-[68vh] w-full object-contain" />
                            </button>
                          )}
                          <div className="flex items-center gap-2 border-t border-border/60 bg-panel/60 px-2.5 py-1.5">
                            <span className="min-w-0 flex-1 truncate font-mono text-[10px] text-muted">{hero.filename}</span>
                            {heroDims && (
                              <span className="shrink-0 rounded border border-border bg-bg-elev px-1 py-0.5 font-mono text-[10px] tabular-nums text-muted">{heroDims.w}×{heroDims.h}</span>
                            )}
                            <a
                              href={hero.url}
                              download={hero.filename}
                              onClick={(e) => e.stopPropagation()}
                              title={t.download}
                              className="rounded p-1 text-muted transition-colors hover:text-accent"
                            >
                              <Download size={12} />
                            </a>
                          </div>
                        </div>
                      );
                    })()}
                    {outputs.length > 1 && (
                      <div className="mt-2 flex gap-1.5 overflow-x-auto pb-1">
                        {outputs.slice(0, 8).map((o) => {
                          const k = `${o.subfolder}/${o.filename}`;
                          const active = k === (previewKey ?? `${outputs[0].subfolder}/${outputs[0].filename}`);
                          return (
                            <button
                              key={k}
                              onClick={() => setPreviewKey(k)}
                              title={o.filename}
                              className={`relative h-14 w-14 shrink-0 overflow-hidden rounded-md border bg-bg transition-all duration-150 ${
                                active
                                  ? "border-accent ring-1 ring-accent shadow-[0_0_10px_rgb(124_92_255/0.35)]"
                                  : "border-border opacity-70 hover:opacity-100 hover:border-border-strong"
                              }`}
                            >
                              <OutputThumb output={o} compact />
                            </button>
                          );
                        })}
                        {Math.max(outputsTotal, outputs.length) > 8 && (
                          <button
                            onClick={() => setGalleryOpen(true)}
                            title={t.library}
                            className="flex h-14 w-14 shrink-0 items-center justify-center rounded-md border border-dashed border-border text-[10px] font-semibold text-muted transition-colors hover:border-accent/60 hover:text-accent"
                          >
                            +{Math.max(outputsTotal, outputs.length) - 8}
                          </button>
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>
            </aside>

            <div className={`mx-auto w-full min-w-0 space-y-5 ${appMode === "wildcards" ? "" : "max-w-3xl"}`}>
              {error && (
                <div className="rounded-xl border border-danger/40 bg-danger/10 px-4 py-3 text-[13px] text-danger shadow-[var(--shadow-panel)]" style={{ animation: "fh-fade-up .25s ease-out" }}>
                  {error}
                </div>
              )}
              {hubUpdates[workflow?.id ?? ""] && appMode === "workflows" && (
                <div className="flex items-center justify-between gap-3 rounded-xl border border-accent/40 bg-accent/10 px-4 py-3 text-[13px] text-accent shadow-[var(--shadow-panel)]">
                  <span>
                    {format(t.hubUpdateAvailable, hubUpdates[workflow!.id].current_version || "—", hubUpdates[workflow!.id].latest_version)}
                  </span>
                  <span className="flex shrink-0 items-center gap-2">
                    <button
                      onClick={async () => {
                        if (updatingEndpoint) return;
                        if (!window.confirm(format(t.hubUpdateConfirm, hubUpdates[workflow!.id].latest_version))) return;
                        setUpdatingEndpoint(true);
                        setError("");
                        try {
                          const res = await client.updateEndpoint(workflow!.id);
                          setError(res.notice);
                          setHubUpdates((prev) => {
                            const { [workflow!.id]: _, ...rest } = prev;
                            return rest;
                          });
                        } catch (e) {
                          setError(String(e));
                        } finally {
                          setUpdatingEndpoint(false);
                        }
                      }}
                      disabled={updatingEndpoint}
                      className="rounded-lg border border-accent/50 bg-accent/15 px-2.5 py-1.5 text-[11px] font-semibold text-accent hover:bg-accent/25 disabled:opacity-50"
                    >
                      {updatingEndpoint ? "…" : t.hubUpdateBtn}
                    </button>
                    <button
                      onClick={() => bridge?.openExternal?.(withReferral(hubUpdates[workflow!.id].hub_url))}
                      title={t.hubUpdateBtn}
                      className="rounded-lg border border-border px-2.5 py-1.5 text-[11px] font-medium text-muted hover:border-border-strong hover:text-text"
                    >
                      <ExternalLink size={11} />
                    </button>
                  </span>
                </div>
              )}
              {missingEndpoint && (
                <div className="flex items-center justify-between gap-3 rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-[13px] text-warning shadow-[var(--shadow-panel)]">
                  <span>{format(t.endpointMissing, missingEndpoint)}</span>
                  {workflow?.hub_url && (
                    <a href={withReferral(workflow.hub_url)} target="_blank" rel="noreferrer"
                      className="shrink-0 rounded-lg border border-warning/50 bg-warning/15 px-2.5 py-1 text-[11px] font-semibold hover:bg-warning/25">
                      {t.deployFromHub} →
                    </a>
                  )}
                </div>
              )}
              {appMode === "wildcards" ? (
                <WildcardManagerModal
                  client={client}
                  open
                  inline
                  onClose={() => setAppMode("workflows")}
                  onChanged={() => {}}
                  onOpenLlmSettings={() => setSettingsOpen(true)}
                  onInsertInPrompt={(token) => {
                    setValue("prompt", `${String(values.prompt ?? "").trim()} ${token}`.trim());
                    setAppMode("workflows");
                  }}
                />
              ) : workflow && workflow.id === "audiobook-tts" ? (
                <ReaderPanel client={client} onError={setError} />
              ) : workflow && (
                <RecipeForm
                  client={client}
                  workflowId={workflow.id}
                  parameters={workflow.parameters || []}
                  values={values}
                  setValue={setValue}
                  imageSlots={imageSlots}
                  setImageSlots={setImageSlots}
                  onError={setError}
                  jobTexts={jobTexts}
                  pins={pins}
                  onPinChange={setPin}
                  onOpenPromptAssist={() => setChatOpen(true)}
                  lorasEnabled={!!workflow.loras}
                  ckptEnabled={!!workflow.checkpoints}
                  dmEnabled={!!workflow.diffusion_models}
                  onDirectorJob={setDirectorJob}
                />
              )}
              {appMode === "workflows" && !workflow && !error && (
                <div className="py-20 text-center text-[13px] text-muted">{t.loadingWorkflows}</div>
              )}
            </div>
          </div>
        </main>
      </div>
        </>
      )}

      <OutputsGallery
        client={client}
        open={galleryOpen}
        onClose={() => setGalleryOpen(false)}
        paginationMode={galleryMode}
        pageSize={galleryPageSize}
        refreshToken={outputsRefreshToken}
        mediaHidden={mediaHidden}
        onToggleMediaHidden={toggleMediaHidden}
        canReference={!!(imageParam || audioParam || videoParam)}
        referenceKinds={{ image: !!imageParam, audio: !!audioParam, video: !!videoParam }}
        onUseAsInput={useAsInput}
        onDelete={(o) => client.deleteOutput(o)}
        onChanged={() => void refreshHeroOutputs()}
        editorSourceKeys={editorSourceKeys}
        onAddVideosToEditor={(videos) => addVideosToEditor(videos)}
        onEditVideos={openVideosInEditor}
        onUseAudioInEditor={(a) => void useAudioInEditor(a)}
        onRestoreEditorProject={restoreProjectFromOutput}
        onEditImage={openInImageEditor}
      />

      <OutputLightbox
        output={heroLightbox}
        outputs={outputs}
        onClose={() => setHeroLightbox(null)}
        onNavigate={setHeroLightbox}
        canReference={!!(imageParam || audioParam || videoParam)}
        referenceKinds={{ image: !!imageParam, audio: !!audioParam, video: !!videoParam }}
        onUseAsInput={useAsInput}
        onDelete={(o) => client.deleteOutput(o)}
        onChanged={() => {
          void refreshHeroOutputs();
          setOutputsRefreshToken((n) => n + 1);
        }}
        onEditVideo={(o) => openVideosInEditor([o])}
        onUseAudioInEditor={(a) => void useAudioInEditor(a)}
        onRestoreEditorProject={restoreProjectFromOutput}
        onEditImage={openInImageEditor}
      />

      <ChatDrawer
        client={client}
        workflowId={selectedId}
        open={chatOpen}
        onClose={() => setChatOpen(false)}
        onInsertPrompt={
          (workflow?.parameters || []).some((p) => p.key === "prompt")
            ? (text) => setValue("prompt", text)
            : undefined
        }
      />

      <RestoreProjectConfirmModal
        pending={pendingRestoreProject}
        onConfirm={(strategy) => {
          if (pendingRestoreProject) {
            applyRestoredEditorProject(pendingRestoreProject, strategy);
          }
        }}
        onCancel={() => setPendingRestoreProject(null)}
      />

      {uiToast && (
        <div
          style={{ animation: "fh-fade-up .15s ease-out" }}
          className="fixed bottom-5 right-5 z-[80] flex items-center gap-2.5 rounded-xl border border-accent/50 bg-panel/95 px-3.5 py-2 text-[12px] text-text shadow-[var(--shadow-pop)] backdrop-blur-md"
        >
          <Check size={14} className="shrink-0 text-emerald-400" />
          <span>{uiToast.message}</span>
          {uiToast.showOpenEditor && (
            <button
              type="button"
              onClick={() => {
                setUiToast(null);
                setGalleryOpen(false);
                setHeroLightbox(null);
                setAppMode("editor");
              }}
              className="inline-flex items-center gap-1 rounded-md border border-accent/60 bg-accent/20 px-2 py-0.5 text-[11px] font-semibold text-accent-hover transition-colors hover:bg-accent/30"
            >
              <Scissors size={11} />
              <span>{t.editorOpenNow}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setUiToast(null)}
            className="rounded p-0.5 text-muted hover:text-text"
          >
            <X size={12} />
          </button>
        </div>
      )}

      {whatsNew.length > 0 && (
        <div className="fixed bottom-5 left-[305px] z-40 flex max-w-sm items-start gap-2 rounded-xl border border-accent/40 bg-panel/95 px-4 py-3 shadow-[var(--shadow-pop)] backdrop-blur">
          <div className="min-w-0 flex-1">
            <div className="text-[12px] font-semibold text-accent">Novità in v{APP_VERSION}</div>
            <div className="mt-0.5 text-[11px] leading-snug text-muted">{whatsNew.join(" · ")}</div>
          </div>
          <button onClick={() => setWhatsNew([])} className="shrink-0 text-faint hover:text-text">
            <X size={13} />
          </button>
        </div>
      )}

      {onboarding && (
        <OnboardingWizard
          client={client}
          onDone={() => {
            localStorage.setItem(`fh-wizard-${APP_VERSION}`, "1");
            setAppMode("workflows");
            setOnboarding(false);
          }}
        />
      )}

      <SettingsDialog
        client={client}
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        onSaved={(id) => {
          setEndpointId(id);
        }}
        galleryMode={galleryMode}
        onGalleryModeChange={setGalleryMode}
        galleryPageSize={galleryPageSize}
        onGalleryPageSizeChange={setGalleryPageSize}
      />
    </div>
    </LangContext.Provider>
  );
}
