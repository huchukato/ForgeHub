import clsx from "clsx";
import {
  AlertTriangle,
  ArrowRightToLine,
  Check,
  CheckCircle2,
  Clock,
  Cpu,
  Download,
  FileDown,
  FileUp,
  Film,
  FolderOpen,
  FolderUp,
  History,
  Image as ImageIcon,
  Loader2,
  Move,
  Pause,
  Play,
  Plus,
  Redo2,
  Repeat,
  RotateCcw,
  Save,
  Scissors,
  ScissorsLineDashed,
  Settings,
  SkipBack,
  SkipForward,
  Sparkles,
  StepBack,
  StepForward,
  Undo2,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import {
  Dispatch,
  SetStateAction,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import type {
  EditorCapabilitiesResponse,
  EditorOutputFormat,
  EditorProjectLoadResponse,
  EditorProjectSummary,
  ForgeHubClient,
  HwAccelMode,
  KenBurnsEffect,
  OutputFile,
  VideoProbeItem,
  VideoRenderStatus,
} from "../../api";
import { format, useT } from "../../i18n";
import { copyImageToClipboard } from "../../utils/mediaFormat";
import ModeSwitcher, { type AppMode } from "../ModeSwitcher";
import OutputThumb, { isVideoFile } from "../OutputThumb";
import AudioTrackPanel from "./AudioTrackPanel";
import FrameCaptureMenu, { type FrameCaptureAction } from "./FrameCaptureMenu";
import OpenProjectModal from "./OpenProjectModal";
import SegmentEffectsPanel from "./SegmentEffectsPanel";
import SequencePreviewPlayer from "./SequencePreviewPlayer";
import TimelineTrack from "./TimelineTrack";
import TrimRangeBar from "./TrimRangeBar";
import {
  audioTrackToPayload,
  buildEditorProjectPayload,
  clamp,
  clipKey,
  computeSequenceTimeline,
  createDefaultSegmentEffects,
  type EditorAudioTrack,
  type EditorExportSettings,
  type EditorProbeMap,
  formatTimecode,
  isImageFilename,
  KEN_BURNS_OPTIONS,
  makeSegmentId,
  MIN_TRIM_GAP_S,
  parseTimecode,
  type SegmentTransition,
  type TimelineSegment,
  type TrimDraft,
} from "./types";

interface Props {
  mode: AppMode;
  onModeChange: (mode: AppMode) => void;
  client: ForgeHubClient;
  endpointId: string;
  sources: OutputFile[];
  setSources: Dispatch<SetStateAction<OutputFile[]>>;
  activeKey: string | null;
  setActiveKey: Dispatch<SetStateAction<string | null>>;
  segments: TimelineSegment[];
  setSegments: Dispatch<SetStateAction<TimelineSegment[]>>;
  audioTrack: EditorAudioTrack | null;
  setAudioTrack: Dispatch<SetStateAction<EditorAudioTrack | null>>;
  trimDrafts: Record<string, TrimDraft>;
  setTrimDrafts: Dispatch<SetStateAction<Record<string, TrimDraft>>>;
  exportSettings: EditorExportSettings;
  setExportSettings: Dispatch<SetStateAction<EditorExportSettings>>;
  activeProjectId: string | null;
  setActiveProjectId: Dispatch<SetStateAction<string | null>>;
  activeProjectName: string;
  setActiveProjectName: Dispatch<SetStateAction<string>>;
  autosaveSummary: EditorProjectSummary | null;
  missingFilesNotice: string[];
  onDismissMissingFiles: () => void;
  onRequestRestoreProject: (loaded: EditorProjectLoadResponse) => void;
  activeJobsCount?: number;
  historyOpen?: boolean;
  onToggleHistory?: () => void;
  settingsOpen?: boolean;
  onOpenSettings?: () => void;
  activeJobsBar?: React.ReactNode;
  onOutputsChanged: () => void;
  onOpenExport?: (items: OutputFile[]) => void;
  onRevealInFolder?: (o: OutputFile) => void;
  onViewInOutputs?: (subfolder: string) => void;
  canUseImageInWorkflow?: boolean;
  canUseVideoInWorkflow?: boolean;
  onUseFileAsInput?: (file: File) => Promise<void>;
  onNotify?: (msg: string) => void;
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

export default function VideoEditorView({
  mode,
  onModeChange,
  client,
  endpointId,
  sources,
  setSources,
  activeKey,
  setActiveKey,
  segments,
  setSegments,
  audioTrack,
  setAudioTrack,
  trimDrafts,
  setTrimDrafts,
  exportSettings,
  setExportSettings,
  activeProjectId,
  setActiveProjectId,
  activeProjectName,
  setActiveProjectName,
  autosaveSummary,
  missingFilesNotice,
  onDismissMissingFiles,
  onRequestRestoreProject,
  activeJobsCount = 0,
  historyOpen = false,
  onToggleHistory,
  settingsOpen = false,
  onOpenSettings,
  activeJobsBar,
  onOutputsChanged,
  onOpenExport,
  onRevealInFolder,
  onViewInOutputs,
  canUseImageInWorkflow = false,
  canUseVideoInWorkflow = false,
  onUseFileAsInput,
  onNotify,
}: Props) {
  const t = useT();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const [probes, setProbes] = useState<EditorProbeMap>({});
  const [probingKeys, setProbingKeys] = useState<Set<string>>(new Set());
  const [editingSegmentId, setEditingSegmentId] = useState<string | null>(null);
  const [selectedSegmentId, setSelectedSegmentId] = useState<string | null>(null);

  const segmentsRef = useRef<TimelineSegment[]>(segments);
  segmentsRef.current = segments;
  const undoStackRef = useRef<TimelineSegment[][]>([]);
  const redoStackRef = useRef<TimelineSegment[][]>([]);
  const pendingBatchBaseRef = useRef<TimelineSegment[] | null>(null);
  const [historyCounts, setHistoryCounts] = useState({ undo: 0, redo: 0 });

  const [currentTime, setCurrentTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [playSelectionOnly, setPlaySelectionOnly] = useState(false);
  const [videoDurationFallback, setVideoDurationFallback] = useState(0);

  const [inInput, setInInput] = useState("00:00.00");
  const [outInput, setOutInput] = useState("00:00.00");

  const [downloadAfterRender, setDownloadAfterRender] = useState(false);
  const [renderStatus, setRenderStatus] = useState<VideoRenderStatus | null>(null);
  const [renderError, setRenderError] = useState("");
  const [startingRender, setStartingRender] = useState(false);

  const [previewMode, setPreviewMode] = useState<"clip" | "sequence">("clip");
  const [sequencePlayingIdx, setSequencePlayingIdx] = useState(0);
  const [sequenceAutoPlay, setSequenceAutoPlay] = useState(false);
  const [sequenceJumpReq, setSequenceJumpReq] = useState<{ index: number; seq: number } | null>(null);
  const seqJumpCounterRef = useRef(0);

  const [openProjectModal, setOpenProjectModal] = useState(false);
  const [savePopoverOpen, setSavePopoverOpen] = useState(false);
  const [saveNameInput, setSaveNameInput] = useState("");
  const [savingProject, setSavingProject] = useState(false);
  const [projectNotice, setProjectNotice] = useState("");
  const [projectError, setProjectError] = useState("");
  const [loadingAutosave, setLoadingAutosave] = useState(false);
  const [capturingFrame, setCapturingFrame] = useState(false);
  const [sendingRenderedToWorkflow, setSendingRenderedToWorkflow] = useState(false);

  const [capabilities, setCapabilities] = useState<EditorCapabilitiesResponse | null>(null);
  const [mediaPickerOpen, setMediaPickerOpen] = useState(false);
  const [mediaFilter, setMediaFilter] = useState<"all" | "video" | "image">("all");
  const [loadingMediaList, setLoadingMediaList] = useState(false);
  const [libraryMedia, setLibraryMedia] = useState<OutputFile[]>([]);
  const [imageCardDur, setImageCardDur] = useState(3);
  const [imageCardKb, setImageCardKb] = useState<KenBurnsEffect>("none");

  const pendingAutoDownloadRef = useRef(false);

  const updateExport = useCallback(
    (patch: Partial<EditorExportSettings>) => {
      setExportSettings((prev) => ({ ...prev, ...patch }));
    },
    [setExportSettings]
  );

  const mutateSegments = useCallback(
    (
      updater: TimelineSegment[] | ((prev: TimelineSegment[]) => TimelineSegment[]),
      recordUndo = true
    ) => {
      const prev = segmentsRef.current;
      const next = typeof updater === "function" ? updater(prev) : updater;
      if (next === prev) return;
      if (recordUndo) {
        pendingBatchBaseRef.current = null;
        undoStackRef.current = [...undoStackRef.current.slice(-29), prev];
        redoStackRef.current = [];
        setHistoryCounts({ undo: undoStackRef.current.length, redo: 0 });
      } else if (pendingBatchBaseRef.current !== null) {
        undoStackRef.current = [
          ...undoStackRef.current.slice(-29),
          pendingBatchBaseRef.current,
        ];
        redoStackRef.current = [];
        pendingBatchBaseRef.current = null;
        setHistoryCounts({ undo: undoStackRef.current.length, redo: 0 });
      }
      segmentsRef.current = next;
      setSegments(next);
    },
    [setSegments]
  );

  const beginUndoBatch = useCallback(() => {
    pendingBatchBaseRef.current = segmentsRef.current;
  }, []);

  const handleUndo = useCallback(() => {
    if (undoStackRef.current.length === 0) return;
    pendingBatchBaseRef.current = null;
    const prevSnapshot = undoStackRef.current[undoStackRef.current.length - 1];
    undoStackRef.current = undoStackRef.current.slice(0, -1);
    redoStackRef.current = [...redoStackRef.current.slice(-29), segmentsRef.current];
    setHistoryCounts({
      undo: undoStackRef.current.length,
      redo: redoStackRef.current.length,
    });
    segmentsRef.current = prevSnapshot;
    setSegments(prevSnapshot);
  }, [setSegments]);

  const handleRedo = useCallback(() => {
    if (redoStackRef.current.length === 0) return;
    pendingBatchBaseRef.current = null;
    const nextSnapshot = redoStackRef.current[redoStackRef.current.length - 1];
    redoStackRef.current = redoStackRef.current.slice(0, -1);
    undoStackRef.current = [...undoStackRef.current.slice(-29), segmentsRef.current];
    setHistoryCounts({
      undo: undoStackRef.current.length,
      redo: redoStackRef.current.length,
    });
    segmentsRef.current = nextSnapshot;
    setSegments(nextSnapshot);
  }, [setSegments]);

  const activeSource = useMemo(() => {
    if (sources.length === 0) return null;
    if (activeKey) {
      const found = sources.find((s) => clipKey(s) === activeKey);
      if (found) return found;
    }
    return sources[0];
  }, [sources, activeKey]);

  const resolvedActiveKey = activeSource ? clipKey(activeSource) : null;
  const isActiveImage = Boolean(activeSource && isImageFilename(activeSource.filename));
  const activeProbe: VideoProbeItem | null = resolvedActiveKey
    ? probes[resolvedActiveKey] ?? null
    : null;

  useEffect(() => {
    if (mode !== "editor" || capabilities !== null) return;
    client
      .getVideoEditorCapabilities()
      .then((res) => setCapabilities(res))
      .catch(() => {});
  }, [mode, client, capabilities]);

  useEffect(() => {
    if (!mediaPickerOpen) return;
    let cancelled = false;
    setLoadingMediaList(true);
    client
      .listOutputs()
      .then((items) => {
        if (!cancelled)
          setLibraryMedia(
            items
              .filter((o) => isVideoFile(o.filename) || isImageFilename(o.filename))
              .sort((a, b) => (b.mtime ?? 0) - (a.mtime ?? 0))
              .slice(0, 90)
          );
      })
      .catch(() => {
        if (!cancelled) setLibraryMedia([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingMediaList(false);
      });
    return () => {
      cancelled = true;
    };
  }, [mediaPickerOpen, client]);

  useEffect(() => {
    if (!mediaPickerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMediaPickerOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mediaPickerOpen]);

  const activeDuration = useMemo(() => {
    if (activeProbe && activeProbe.duration_s > 0) return activeProbe.duration_s;
    return videoDurationFallback > 0 ? videoDurationFallback : 0;
  }, [activeProbe, videoDurationFallback]);

  const activeDraft: TrimDraft = useMemo(() => {
    if (resolvedActiveKey && trimDrafts[resolvedActiveKey]) {
      return trimDrafts[resolvedActiveKey];
    }
    return { inS: 0, outS: activeDuration > 0 ? activeDuration : 0, mute: false };
  }, [resolvedActiveKey, trimDrafts, activeDuration]);

  // Probe any newly added source videos
  useEffect(() => {
    const missing = sources.filter((s) => {
      const k = clipKey(s);
      return !probes[k] && !probingKeys.has(k);
    });
    if (missing.length === 0) return;

    const missingKeys = missing.map(clipKey);
    setProbingKeys((prev) => {
      const next = new Set(prev);
      for (const k of missingKeys) next.add(k);
      return next;
    });

    client
      .probeVideos(missing)
      .then((res) => {
        setProbes((prev) => {
          const next = { ...prev };
          for (const item of res.items) {
            next[clipKey(item)] = item;
          }
          return next;
        });
        setTrimDrafts((prev) => {
          const next = { ...prev };
          for (const item of res.items) {
            const k = clipKey(item);
            if (!next[k] && item.duration_s > 0) {
              next[k] = { inS: 0, outS: item.duration_s, mute: false };
            }
          }
          return next;
        });
      })
      .catch((err) => {
        const msg = err instanceof Error ? err.message : String(err);
        setProbes((prev) => {
          const next = { ...prev };
          for (const s of missing) {
            next[clipKey(s)] = {
              filename: s.filename,
              subfolder: s.subfolder || "",
              duration_s: 0,
              width: 0,
              height: 0,
              fps: 0,
              video_codec: "",
              has_audio: false,
              audio_codec: "",
              sample_rate: 0,
              size_bytes: s.size || 0,
              error: msg,
            };
          }
          return next;
        });
      })
      .finally(() => {
        setProbingKeys((prev) => {
          const next = new Set(prev);
          for (const k of missingKeys) next.delete(k);
          return next;
        });
      });
  }, [client, sources, probes, probingKeys]);

  // Keep timecode text boxes synced with active draft
  useEffect(() => {
    setInInput(formatTimecode(activeDraft.inS));
    setOutInput(formatTimecode(activeDraft.outS));
  }, [resolvedActiveKey, activeDraft.inS, activeDraft.outS]);

  // Reset player state when switching active source
  useEffect(() => {
    setPlaying(false);
    setCurrentTime(0);
    setVideoDurationFallback(0);
  }, [resolvedActiveKey]);

  // Poll render status while job is queued/running
  useEffect(() => {
    if (!renderStatus) return;
    if (renderStatus.status !== "queued" && renderStatus.status !== "running") return;

    const timer = window.setInterval(() => {
      client
        .getVideoRenderStatus(renderStatus.render_id)
        .then((next) => {
          setRenderStatus(next);
          if (next.status === "success") {
            if (next.save_to_outputs) {
              onOutputsChanged();
            }
            if (pendingAutoDownloadRef.current && next.download_url) {
              pendingAutoDownloadRef.current = false;
              triggerFileDownload(next.download_url, next.output_filename);
            }
          } else if (next.status === "error" || next.status === "cancelled") {
            pendingAutoDownloadRef.current = false;
          }
        })
        .catch(() => {
          /* retry on next tick */
        });
    }, 400);

    return () => window.clearInterval(timer);
  }, [client, renderStatus, onOutputsChanged]);

  function triggerFileDownload(url: string, filename: string) {
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  const updateActiveDraft = useCallback(
    (patch: Partial<TrimDraft>) => {
      if (!resolvedActiveKey) return;
      setTrimDrafts((prev) => {
        const cur = prev[resolvedActiveKey] ?? {
          inS: 0,
          outS: activeDuration > 0 ? activeDuration : 0,
          mute: false,
        };
        return {
          ...prev,
          [resolvedActiveKey]: { ...cur, ...patch },
        };
      });
    },
    [resolvedActiveKey, activeDuration]
  );

  const seekTo = useCallback((tSec: number) => {
    const v = videoRef.current;
    const target = activeDuration > 0 ? clamp(tSec, 0, activeDuration) : Math.max(0, tSec);
    setCurrentTime(target);
    if (v) {
      v.currentTime = target;
    }
  }, [activeDuration]);

  const togglePlay = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused || v.ended) {
      if (playSelectionOnly && activeDuration > 0) {
        if (v.currentTime < activeDraft.inS || v.currentTime >= activeDraft.outS - 0.03) {
          v.currentTime = activeDraft.inS;
        }
      }
      void v.play().catch(() => {});
    } else {
      v.pause();
    }
  }, [playSelectionOnly, activeDuration, activeDraft.inS, activeDraft.outS]);

  const stepFrame = useCallback(
    (dir: -1 | 1) => {
      const v = videoRef.current;
      if (v && !v.paused) v.pause();
      const fps = activeProbe && activeProbe.fps > 0 ? activeProbe.fps : 30;
      const delta = (1 / fps) * dir;
      const cur = v ? v.currentTime : currentTime;
      seekTo(cur + delta);
    },
    [activeProbe, currentTime, seekTo]
  );

  const setInToCurrent = useCallback(() => {
    if (activeDuration <= 0) return;
    const tNow = videoRef.current ? videoRef.current.currentTime : currentTime;
    const nextIn = clamp(tNow, 0, Math.max(0, activeDraft.outS - MIN_TRIM_GAP_S));
    updateActiveDraft({ inS: Number(nextIn.toFixed(3)) });
  }, [activeDuration, activeDraft.outS, currentTime, updateActiveDraft]);

  const setOutToCurrent = useCallback(() => {
    if (activeDuration <= 0) return;
    const tNow = videoRef.current ? videoRef.current.currentTime : currentTime;
    const nextOut = clamp(
      tNow,
      Math.min(activeDuration, activeDraft.inS + MIN_TRIM_GAP_S),
      activeDuration
    );
    updateActiveDraft({ outS: Number(nextOut.toFixed(3)) });
  }, [activeDuration, activeDraft.inS, currentTime, updateActiveDraft]);

  const resetTrim = useCallback(() => {
    if (activeDuration <= 0) return;
    updateActiveDraft({ inS: 0, outS: activeDuration, mute: false });
    seekTo(0);
  }, [activeDuration, updateActiveDraft, seekTo]);

  const jumpToLastFrame = useCallback(() => {
    if (activeDuration <= 0) return;
    const v = videoRef.current;
    if (v && !v.paused) v.pause();
    const fps = clamp(activeProbe && activeProbe.fps > 0 ? activeProbe.fps : 24, 10, 60);
    seekTo(Math.max(0, activeDuration - 1 / fps));
  }, [activeDuration, activeProbe, seekTo]);

  // Fall back to clip trim mode if sequence becomes empty
  useEffect(() => {
    if (segments.length === 0 && previewMode === "sequence") {
      setPreviewMode("clip");
      setSequenceAutoPlay(false);
    }
  }, [segments.length, previewMode]);

  // Close Segment Inspector drawer on Esc
  useEffect(() => {
    if (
      mode !== "editor" ||
      !selectedSegmentId ||
      openProjectModal ||
      mediaPickerOpen ||
      savePopoverOpen
    ) {
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setSelectedSegmentId(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mode, selectedSegmentId, openProjectModal, mediaPickerOpen, savePopoverOpen]);

  // Undo/Redo keyboard shortcuts anywhere inside Editor mode
  useEffect(() => {
    if (mode !== "editor") return;
    const onKey = (e: KeyboardEvent) => {
      if (isEditableTarget(e.target)) return;
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === "z" && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if ((k === "z" && e.shiftKey) || k === "y") {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mode, handleUndo, handleRedo]);

  // Keyboard shortcuts while in Clip Trim mode
  useEffect(() => {
    if (mode !== "editor" || previewMode !== "clip" || !activeSource) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (isEditableTarget(e.target)) return;
      if (e.key === " ") {
        e.preventDefault();
        togglePlay();
      } else if (e.key === "i" || e.key === "I") {
        e.preventDefault();
        setInToCurrent();
      } else if (e.key === "o" || e.key === "O") {
        e.preventDefault();
        setOutToCurrent();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        stepFrame(-1);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        stepFrame(1);
      } else if (e.key === "End") {
        e.preventDefault();
        jumpToLastFrame();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mode, previewMode, activeSource, togglePlay, setInToCurrent, setOutToCurrent, stepFrame, jumpToLastFrame]);

  function commitInInput() {
    if (activeDuration <= 0) return;
    const parsed = parseTimecode(inInput);
    if (parsed === null) {
      setInInput(formatTimecode(activeDraft.inS));
      return;
    }
    const clamped = clamp(parsed, 0, Math.max(0, activeDraft.outS - MIN_TRIM_GAP_S));
    updateActiveDraft({ inS: Number(clamped.toFixed(3)) });
    seekTo(clamped);
  }

  function commitOutInput() {
    if (activeDuration <= 0) return;
    const parsed = parseTimecode(outInput);
    if (parsed === null) {
      setOutInput(formatTimecode(activeDraft.outS));
      return;
    }
    const clamped = clamp(
      parsed,
      Math.min(activeDuration, activeDraft.inS + MIN_TRIM_GAP_S),
      activeDuration
    );
    updateActiveDraft({ outS: Number(clamped.toFixed(3)) });
    seekTo(clamped);
  }

  function addCutToTimeline(fullClip = false) {
    if (!activeSource || !resolvedActiveKey || activeDuration <= 0) return;
    const startS = fullClip ? 0 : clamp(activeDraft.inS, 0, Math.max(0, activeDuration - MIN_TRIM_GAP_S));
    const endS = fullClip
      ? activeDuration
      : clamp(activeDraft.outS, Math.min(activeDuration, startS + MIN_TRIM_GAP_S), activeDuration);

    if (editingSegmentId && !fullClip) {
      mutateSegments((prev) =>
        prev.map((seg) =>
          seg.id === editingSegmentId
            ? {
                ...seg,
                sourceKey: resolvedActiveKey,
                source: activeSource,
                startS,
                endS,
                mute: activeDraft.mute,
              }
            : seg
        )
      );
      setEditingSegmentId(null);
      return;
    }

    const newSeg: TimelineSegment = {
      id: makeSegmentId(),
      sourceKey: resolvedActiveKey,
      source: activeSource,
      mediaKind: "video",
      startS,
      endS,
      mute: fullClip ? false : activeDraft.mute,
      ...createDefaultSegmentEffects(),
    };
    mutateSegments((prev) => [...prev, newSeg]);
    setSelectedSegmentId(newSeg.id);
  }

  function addImageCardToTimeline() {
    if (!activeSource || !resolvedActiveKey) return;
    const dur = clamp(Number(imageCardDur) || 3, 0.5, 30);
    if (editingSegmentId) {
      mutateSegments((prev) =>
        prev.map((seg) =>
          seg.id === editingSegmentId
            ? {
                ...seg,
                sourceKey: resolvedActiveKey,
                source: activeSource,
                mediaKind: "image",
                startS: 0,
                endS: dur,
                mute: true,
                kenBurns: imageCardKb,
              }
            : seg
        )
      );
      setEditingSegmentId(null);
      return;
    }
    const newSeg: TimelineSegment = {
      id: makeSegmentId(),
      sourceKey: resolvedActiveKey,
      source: activeSource,
      mediaKind: "image",
      startS: 0,
      endS: dur,
      mute: true,
      ...createDefaultSegmentEffects(),
      kenBurns: imageCardKb,
    };
    mutateSegments((prev) => [...prev, newSeg]);
    setSelectedSegmentId(newSeg.id);
  }

  function addMediaFromLibrary(item: OutputFile) {
    setMediaPickerOpen(false);
    const k = clipKey(item);
    setSources((prev) => (prev.some((s) => clipKey(s) === k) ? prev : [...prev, item]));
    setActiveKey(k);
    setPreviewMode("clip");
    setEditingSegmentId(null);
  }

  function addAllSourcesToTimeline() {
    const ready: TimelineSegment[] = [];
    for (const s of sources) {
      const k = clipKey(s);
      const isImg = isImageFilename(s.filename);
      const p = probes[k];
      if (!isImg && (!p || p.error || p.duration_s <= 0)) continue;
      ready.push({
        id: makeSegmentId(),
        sourceKey: k,
        source: s,
        mediaKind: isImg ? "image" : "video",
        startS: 0,
        endS: isImg ? 3 : p!.duration_s,
        mute: isImg,
        ...createDefaultSegmentEffects(),
      });
    }
    if (ready.length > 0) {
      mutateSegments((prev) => [...prev, ...ready]);
      setSelectedSegmentId(ready[0].id);
    }
  }

  function removeSource(k: string) {
    setSources((prev) => {
      const next = prev.filter((s) => clipKey(s) !== k);
      if (resolvedActiveKey === k) {
        setActiveKey(next[0] ? clipKey(next[0]) : null);
        setEditingSegmentId(null);
      }
      return next;
    });
  }

  function loadSegmentForEdit(seg: TimelineSegment) {
    setPreviewMode("clip");
    setEditingSegmentId(seg.id);
    setActiveKey(seg.sourceKey);
    if (seg.mediaKind === "image") {
      setImageCardDur(clamp(seg.endS - seg.startS, 0.5, 30));
      setImageCardKb(seg.kenBurns || "none");
      return;
    }
    setTrimDrafts((prev) => ({
      ...prev,
      [seg.sourceKey]: {
        inS: seg.startS,
        outS: seg.endS,
        mute: seg.mute,
      },
    }));
    window.setTimeout(() => {
      seekTo(seg.startS);
    }, 30);
  }

  function enterSequencePreview(startAtIdx?: number) {
    if (segments.length === 0) return;
    if (videoRef.current && !videoRef.current.paused) {
      videoRef.current.pause();
    }
    setSequenceAutoPlay(true);
    setPreviewMode("sequence");
    if (typeof startAtIdx === "number") {
      seqJumpCounterRef.current += 1;
      setSequenceJumpReq({ index: startAtIdx, seq: seqJumpCounterRef.current });
    }
  }

  function moveSegment(idx: number, delta: -1 | 1) {
    const target = idx + delta;
    if (target < 0 || target >= segments.length) return;
    mutateSegments((prev) => {
      const copy = [...prev];
      const [moved] = copy.splice(idx, 1);
      copy.splice(target, 0, moved);
      return copy;
    });
  }

  function duplicateSegment(idx: number) {
    const seg = segments[idx];
    if (!seg) return;
    const dup: TimelineSegment = {
      ...seg,
      id: makeSegmentId(),
      transitionOut: { ...seg.transitionOut },
    };
    mutateSegments((prev) => {
      const copy = [...prev];
      copy.splice(idx + 1, 0, dup);
      return copy;
    });
    setSelectedSegmentId(dup.id);
  }

  function removeSegment(segId: string) {
    mutateSegments((prev) => prev.filter((s) => s.id !== segId));
    if (editingSegmentId === segId) setEditingSegmentId(null);
    if (selectedSegmentId === segId) setSelectedSegmentId(null);
  }

  const reorderSegments = useCallback(
    (fromIdx: number, insertBeforeIdx: number) => {
      mutateSegments((prev) => {
        if (fromIdx < 0 || fromIdx >= prev.length) return prev;
        const copy = [...prev];
        const [moved] = copy.splice(fromIdx, 1);
        const target = insertBeforeIdx > fromIdx ? insertBeforeIdx - 1 : insertBeforeIdx;
        copy.splice(clamp(target, 0, copy.length), 0, moved);
        return copy;
      });
    },
    [mutateSegments]
  );

  const updateSegmentEffects = useCallback(
    (
      segId: string,
      patch: Partial<
        Pick<
          TimelineSegment,
          | "endS"
          | "speed"
          | "direction"
          | "volume"
          | "mute"
          | "fadeInS"
          | "fadeOutS"
          | "kenBurns"
          | "textOverlay"
        >
      >,
      opts?: { recordUndo?: boolean }
    ) => {
      mutateSegments(
        (prev) => prev.map((it) => (it.id === segId ? { ...it, ...patch } : it)),
        opts?.recordUndo ?? true
      );
    },
    [mutateSegments]
  );

  const updateSegmentTransition = useCallback(
    (segId: string, next: SegmentTransition, opts?: { recordUndo?: boolean }) => {
      mutateSegments(
        (prev) => prev.map((it) => (it.id === segId ? { ...it, transitionOut: next } : it)),
        opts?.recordUndo ?? true
      );
    },
    [mutateSegments]
  );

  const applyTransitionToAll = useCallback(
    (next: SegmentTransition) => {
      mutateSegments((prev) =>
        prev.map((it, idx) =>
          idx < prev.length - 1 ? { ...it, transitionOut: { ...next } } : it
        )
      );
    },
    [mutateSegments]
  );

  const selectedSegmentIndex = useMemo(
    () => (selectedSegmentId ? segments.findIndex((s) => s.id === selectedSegmentId) : -1),
    [segments, selectedSegmentId]
  );
  const selectedSegment = selectedSegmentIndex >= 0 ? segments[selectedSegmentIndex] : null;
  const lastDrawerSegRef = useRef<{ seg: TimelineSegment; idx: number } | null>(null);
  if (selectedSegment) {
    lastDrawerSegRef.current = { seg: selectedSegment, idx: selectedSegmentIndex };
  } else if (segments.length === 0) {
    lastDrawerSegRef.current = null;
  }
  const drawerData = selectedSegment
    ? { seg: selectedSegment, idx: selectedSegmentIndex }
    : lastDrawerSegRef.current;

  const totalTimelineDuration = useMemo(
    () => computeSequenceTimeline(segments).totalDuration,
    [segments]
  );

  const isRendering =
    startingRender ||
    renderStatus?.status === "queued" ||
    renderStatus?.status === "running";

  const canExport =
    segments.length > 0 &&
    !isRendering &&
    (exportSettings.save_to_outputs || downloadAfterRender);

  async function startRender() {
    if (!canExport) return;
    setStartingRender(true);
    setRenderError("");
    pendingAutoDownloadRef.current = downloadAfterRender;
    try {
      const snapshot = buildEditorProjectPayload({
        projectName: activeProjectName || exportSettings.output_filename,
        sources,
        activeKey,
        trimDrafts,
        segments,
        audioTrack,
        exportSettings,
      });
      const status = await client.startVideoRender({
        segments: segments.map((s) => ({
          filename: s.source.filename,
          subfolder: s.source.subfolder || "",
          media_kind: s.mediaKind,
          start_s: s.startS,
          end_s: s.endS,
          mute: s.mute,
          speed: s.speed,
          direction: s.direction,
          volume: s.volume,
          fade_in_s: s.fadeInS,
          fade_out_s: s.fadeOutS,
          ken_burns: s.kenBurns,
          text_overlay:
            s.textOverlay && s.textOverlay.text.trim()
              ? {
                  text: s.textOverlay.text,
                  position: s.textOverlay.position,
                  font_size: s.textOverlay.fontSize,
                  color: s.textOverlay.color,
                  bg_opacity: s.textOverlay.bgOpacity,
                }
              : null,
          transition_out: {
            type: s.transitionOut.type,
            duration_s: s.transitionOut.durationS,
          },
        })),
        output_filename: exportSettings.output_filename.trim(),
        save_to_outputs: exportSettings.save_to_outputs,
        subfolder: exportSettings.save_to_outputs ? exportSettings.subfolder.trim() : "",
        mode: exportSettings.mode,
        format: exportSettings.format,
        quality: exportSettings.quality,
        resolution: exportSettings.resolution,
        fit_mode: exportSettings.fit_mode,
        include_audio: exportSettings.include_audio,
        hw_accel: exportSettings.hw_accel || "auto",
        audio_track: audioTrackToPayload(audioTrack),
        project: snapshot,
      });
      setRenderStatus(status);
    } catch (err) {
      pendingAutoDownloadRef.current = false;
      setRenderError(err instanceof Error ? err.message : String(err));
    } finally {
      setStartingRender(false);
    }
  }

  async function saveDraftProject() {
    const clean = saveNameInput.trim();
    if (!clean || savingProject) return;
    setSavingProject(true);
    setProjectError("");
    try {
      const payload = buildEditorProjectPayload({
        projectName: clean,
        sources,
        activeKey,
        trimDrafts,
        segments,
        audioTrack,
        exportSettings,
      });
      const saved = await client.saveEditorProject(clean, payload, activeProjectId);
      setActiveProjectId(saved.project_id);
      setActiveProjectName(saved.name);
      setSavePopoverOpen(false);
      setProjectNotice(t.editorProjectSaved);
      window.setTimeout(() => setProjectNotice(""), 2400);
    } catch (err) {
      setProjectError(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingProject(false);
    }
  }

  function exportProjectFile() {
    const payload = buildEditorProjectPayload({
      projectName: activeProjectName || exportSettings.output_filename || "video_project",
      sources,
      activeKey,
      trimDrafts,
      segments,
      audioTrack,
      exportSettings,
    });
    const baseName = (payload.project_name || "video_project").replace(/[^a-zA-Z0-9_.-]/g, "_");
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${baseName}.fhproj.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  async function handleImportProjectFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setProjectError("");
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error(t.editorImportInvalidFile);
      }
      const loaded = await client.importEditorProject(parsed as Record<string, unknown>);
      onRequestRestoreProject(loaded);
    } catch (err) {
      setProjectError(err instanceof Error ? err.message : t.editorImportInvalidFile);
    }
  }

  async function restoreAutosave() {
    if (!autosaveSummary || loadingAutosave) return;
    setLoadingAutosave(true);
    setProjectError("");
    try {
      const loaded = await client.loadEditorProject(autosaveSummary.project_id);
      onRequestRestoreProject(loaded);
    } catch (err) {
      setProjectError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingAutosave(false);
    }
  }

  async function cancelRender() {
    if (!renderStatus) return;
    pendingAutoDownloadRef.current = false;
    try {
      const next = await client.cancelVideoRender(renderStatus.render_id);
      setRenderStatus(next);
    } catch {
      /* ignore */
    }
  }

  const handleCaptureFrame = useCallback(
    async (target: { source: OutputFile; timeS: number }, action: FrameCaptureAction) => {
      if (capturingFrame) return;
      setCapturingFrame(true);
      setProjectError("");
      try {
        const res = await client.extractVideoFrame({
          filename: target.source.filename,
          subfolder: target.source.subfolder || "",
          time_s: Math.max(0, target.timeS),
          save_to_outputs: action === "save",
          output_subfolder: "frames",
        });

        if (action === "save") {
          onOutputsChanged();
          const savedPath = res.subfolder ? `${res.subfolder}/${res.filename}` : res.filename;
          const msg = format(t.editorFrameSavedToast, savedPath);
          if (onNotify) {
            onNotify(msg);
          } else {
            setProjectNotice(msg);
            window.setTimeout(() => setProjectNotice(""), 2600);
          }
        } else if (action === "download") {
          const a = document.createElement("a");
          a.href = res.download_url;
          a.download = res.filename;
          document.body.appendChild(a);
          a.click();
          a.remove();
        } else if (action === "copy") {
          const ok = await copyImageToClipboard(res.url);
          const msg = ok ? t.editorFrameCopiedToast : t.editorFrameCopyFailed;
          if (onNotify) {
            onNotify(msg);
          } else if (ok) {
            setProjectNotice(msg);
            window.setTimeout(() => setProjectNotice(""), 2400);
          } else {
            setProjectError(msg);
          }
        } else if (action === "workflow") {
          if (!canUseImageInWorkflow || !onUseFileAsInput) {
            const msg = t.editorWorkflowNoImageSlot;
            if (onNotify) onNotify(msg);
            else setProjectError(msg);
            return;
          }
          const resp = await fetch(res.url);
          if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
          const blob = await resp.blob();
          const file = new File([blob], res.filename, { type: "image/png" });
          await onUseFileAsInput(file);
        }
      } catch (err) {
        setProjectError(err instanceof Error ? err.message : String(err));
      } finally {
        setCapturingFrame(false);
      }
    },
    [capturingFrame, client, onOutputsChanged, onNotify, canUseImageInWorkflow, onUseFileAsInput, t]
  );

  const splitSegmentAt = useCallback(
    (segId: string, splitLocalTimeS: number) => {
      const target = segmentsRef.current.find((s) => s.id === segId);
      if (!target) return;
      if (!(splitLocalTimeS > target.startS + 0.1 && splitLocalTimeS < target.endS - 0.1)) {
        return;
      }
      const left: TimelineSegment = {
        ...target,
        endS: Number(splitLocalTimeS.toFixed(3)),
        fadeOutS: 0,
        transitionOut: { type: "none", durationS: 0.5 },
      };
      const right: TimelineSegment = {
        ...target,
        id: makeSegmentId(),
        startS: Number(splitLocalTimeS.toFixed(3)),
        fadeInS: 0,
        transitionOut: { ...target.transitionOut },
      };
      mutateSegments((prev) => {
        const idx = prev.findIndex((s) => s.id === segId);
        if (idx < 0) return prev;
        const copy = [...prev];
        copy.splice(idx, 1, left, right);
        return copy;
      });
      if (editingSegmentId === segId) setEditingSegmentId(null);
      setSelectedSegmentId(right.id);
      onNotify?.(format(t.editorSplitToast, formatTimecode(splitLocalTimeS)));
    },
    [mutateSegments, editingSegmentId, onNotify, t.editorSplitToast]
  );

  const splitCurrentTrimAtPlayhead = useCallback(() => {
    if (!activeSource || !resolvedActiveKey || activeDuration <= 0) return;
    const tSplit = Number((videoRef.current?.currentTime ?? currentTime).toFixed(3));
    if (editingSegmentId) {
      splitSegmentAt(editingSegmentId, tSplit);
      return;
    }
    if (!(tSplit > activeDraft.inS + 0.1 && tSplit < activeDraft.outS - 0.1)) return;
    const baseEffects = createDefaultSegmentEffects();
    const newSeg: TimelineSegment = {
      id: makeSegmentId(),
      sourceKey: resolvedActiveKey,
      source: activeSource,
      mediaKind: "video",
      startS: Number(activeDraft.inS.toFixed(3)),
      endS: tSplit,
      mute: activeDraft.mute,
      ...baseEffects,
    };
    const right: TimelineSegment = {
      id: makeSegmentId(),
      sourceKey: resolvedActiveKey,
      source: activeSource,
      mediaKind: "video",
      startS: tSplit,
      endS: Number(activeDraft.outS.toFixed(3)),
      mute: activeDraft.mute,
      ...createDefaultSegmentEffects(),
    };
    mutateSegments((prev) => [...prev, newSeg, right]);
    setSelectedSegmentId(right.id);
    onNotify?.(format(t.editorSplitToast, formatTimecode(tSplit)));
  }, [
    activeSource,
    resolvedActiveKey,
    activeDuration,
    currentTime,
    editingSegmentId,
    splitSegmentAt,
    activeDraft,
    mutateSegments,
    onNotify,
    t.editorSplitToast,
  ]);

  const sendRenderedVideoToWorkflow = useCallback(async () => {
    if (!renderStatus?.download_url || !onUseFileAsInput || sendingRenderedToWorkflow) return;
    setSendingRenderedToWorkflow(true);
    setProjectError("");
    try {
      const resp = await fetch(renderStatus.download_url);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const blob = await resp.blob();
      const mime = renderStatus.output_filename.toLowerCase().endsWith(".webm")
        ? "video/webm"
        : "video/mp4";
      const file = new File([blob], renderStatus.output_filename, { type: mime });
      await onUseFileAsInput(file);
    } catch (err) {
      setProjectError(err instanceof Error ? err.message : String(err));
    } finally {
      setSendingRenderedToWorkflow(false);
    }
  }, [renderStatus, onUseFileAsInput, sendingRenderedToWorkflow]);

  const activeFilmstripUrl = useMemo(
    () => (activeSource ? client.getVideoFilmstripUrl(activeSource, 10) : null),
    [client, activeSource]
  );

  const editingSegment = useMemo(
    () => (editingSegmentId ? segments.find((s) => s.id === editingSegmentId) ?? null : null),
    [editingSegmentId, segments]
  );

  const previewOverlaySegment = useMemo(() => {
    if (selectedSegment && resolvedActiveKey && selectedSegment.sourceKey === resolvedActiveKey) {
      return selectedSegment;
    }
    return editingSegment;
  }, [selectedSegment, resolvedActiveKey, editingSegment]);

  const canSplitClip = useMemo(() => {
    if (!activeSource || activeDuration <= 0) return false;
    if (editingSegment) {
      return currentTime > editingSegment.startS + 0.1 && currentTime < editingSegment.endS - 0.1;
    }
    return currentTime > activeDraft.inS + 0.1 && currentTime < activeDraft.outS - 0.1;
  }, [activeSource, activeDuration, editingSegment, currentTime, activeDraft]);

  const selectionDuration = Math.max(0, activeDraft.outS - activeDraft.inS);

  return (
    <div className="flex min-w-0 flex-1 overflow-hidden">
      {/* Left Sidebar: ModeSwitcher + Selected Source Clips */}
      <aside className="flex w-[290px] shrink-0 flex-col border-r border-border bg-bg-elev/70">
        <div className="border-b border-border px-4 py-4">
          <ModeSwitcher
            mode={mode}
            onChange={onModeChange}
            editorCount={sources.length}
          />
        </div>

        <div className="flex items-center justify-between gap-1.5 border-b border-border/70 px-4 py-2.5">
          <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">
            {t.editorSources} ({sources.length})
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setMediaPickerOpen(true)}
              title={t.editorAddFromOutputs}
              className="inline-flex items-center gap-1 rounded-md border border-accent/50 bg-accent/15 px-2 py-1 text-[10px] font-semibold text-accent-hover transition-colors hover:bg-accent/25"
            >
              <Plus size={11} />
              {t.editorAddFromOutputs}
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-2 overflow-y-auto p-3">
          {sources.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border px-3 py-6 text-center text-[11px] text-faint">
              {t.editorEmptyHint}
            </div>
          ) : (
            sources.map((s) => {
              const k = clipKey(s);
              const isAct = resolvedActiveKey === k;
              const p = probes[k];
              const isProbing = probingKeys.has(k);
              return (
                <div
                  key={k}
                  className={clsx(
                    "group relative flex items-center gap-2.5 rounded-xl border p-2 transition-all",
                    isAct
                      ? "border-accent bg-accent/12 ring-1 ring-accent/45"
                      : "border-border bg-panel/70 hover:border-border-strong"
                  )}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setPreviewMode("clip");
                      setEditingSegmentId(null);
                      setActiveKey(k);
                    }}
                    className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                  >
                    <div className="relative h-12 w-16 shrink-0 overflow-hidden rounded-lg border border-border bg-bg">
                      <OutputThumb output={s} compact showPlayOverlay={false} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-mono text-[11px] font-medium text-text" title={s.filename}>
                        {s.filename}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-1 text-[10px] text-muted">
                        {isProbing && !p && s.duration_s && s.duration_s > 0 && (
                          <span className="rounded bg-bg-elev px-1 py-0.5 font-mono tabular-nums">
                            {formatTimecode(s.duration_s)}
                          </span>
                        )}
                        {isProbing && (
                          <span className="inline-flex items-center gap-1 text-accent-hover">
                            <Loader2 size={10} className="animate-spin" />
                            …
                          </span>
                        )}
                        {p && !p.error && (
                          <>
                            <span className="rounded bg-bg-elev px-1 py-0.5 font-mono tabular-nums">
                              {formatTimecode(p.duration_s)}
                            </span>
                            <span className="rounded bg-bg-elev px-1 py-0.5 font-mono tabular-nums">
                              {p.width}×{p.height}
                            </span>
                            {!p.has_audio && (
                              <span className="rounded bg-bg-elev px-1 py-0.5 text-faint">
                                {t.editorNoAudioTrack}
                              </span>
                            )}
                          </>
                        )}
                        {p?.error && (
                          <span className="truncate text-danger" title={p.error}>
                            {p.error}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => removeSource(k)}
                    title={t.editorRemoveSource}
                    className="shrink-0 rounded-md p-1 text-faint opacity-0 transition-opacity hover:bg-panel-hover hover:text-danger group-hover:opacity-100 focus-visible:opacity-100"
                  >
                    <X size={12} />
                  </button>
                </div>
              );
            })
          )}
        </div>

        <div className="space-y-2 border-t border-border px-4 py-3">
          {sources.length > 0 && (
            <button
              type="button"
              onClick={addAllSourcesToTimeline}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-border bg-panel px-3 py-2 text-[11px] font-semibold text-text transition-colors hover:border-accent/50 hover:text-accent-hover"
            >
              <Plus size={12} />
              {t.editorAddAllFull}
            </button>
          )}
          <div className="flex items-center gap-2 rounded-lg border border-border bg-panel px-3 py-2 text-[11px]">
            <span
              className={clsx(
                "h-1.5 w-1.5 shrink-0 rounded-full",
                endpointId
                  ? "bg-success shadow-[0_0_8px_rgb(52_211_153/0.6)]"
                  : "bg-danger shadow-[0_0_8px_rgb(255_92_108/0.6)]"
              )}
            />
            <span className="shrink-0 text-faint">endpoint</span>
            <span className="truncate font-mono text-muted">{endpointId || "not set"}</span>
          </div>
        </div>
      </aside>

      {/* Main Workspace */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="relative flex flex-wrap items-center justify-between gap-3 border-b border-border bg-panel/70 px-5 py-3 backdrop-blur-md">
          <div className="flex min-w-0 items-center gap-2.5">
            <Scissors size={16} className="shrink-0 text-accent" />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="truncate text-[14px] font-bold text-text">
                  {activeSource ? activeSource.filename : t.editorTitle}
                </span>
                {activeProjectName && (
                  <span className="hidden rounded-md border border-accent/35 bg-accent/10 px-2 py-0.5 text-[10px] font-medium text-accent-hover sm:inline">
                    {activeProjectName}
                  </span>
                )}
              </div>
              {activeProbe && !activeProbe.error && (
                <div className="mt-0.5 flex flex-wrap items-center gap-2 font-mono text-[10px] text-muted">
                  <span>{activeProbe.width}×{activeProbe.height}</span>
                  {activeProbe.fps > 0 && <span>{activeProbe.fps} fps</span>}
                  <span>{activeProbe.video_codec}</span>
                  <span>
                    {activeProbe.has_audio ? `audio: ${activeProbe.audio_codec}` : t.editorNoAudioTrack}
                  </span>
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {projectNotice && (
              <span className="inline-flex items-center gap-1 rounded-lg border border-emerald-400/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-medium text-emerald-300">
                <Check size={12} />
                {projectNotice}
              </span>
            )}
            <div className="mr-1 inline-flex items-center gap-0.5 rounded-lg border border-border bg-panel p-0.5">
              <button
                type="button"
                disabled={historyCounts.undo === 0}
                onClick={handleUndo}
                title={t.editorUndo}
                className="rounded-md p-1.5 text-muted transition-colors hover:bg-panel-hover hover:text-text disabled:opacity-35"
              >
                <Undo2 size={13} />
              </button>
              <button
                type="button"
                disabled={historyCounts.redo === 0}
                onClick={handleRedo}
                title={t.editorRedo}
                className="rounded-md p-1.5 text-muted transition-colors hover:bg-panel-hover hover:text-text disabled:opacity-35"
              >
                <Redo2 size={13} />
              </button>
            </div>
            <input
              ref={importInputRef}
              type="file"
              accept=".json,.fhproj.json,application/json"
              onChange={(e) => void handleImportProjectFile(e)}
              className="hidden"
            />
            <button
              type="button"
              disabled={sources.length === 0 && segments.length === 0}
              onClick={() => {
                setSaveNameInput(
                  activeProjectName || exportSettings.output_filename || "video_project"
                );
                setSavePopoverOpen((v) => !v);
              }}
              title={t.editorSaveProjectTitle}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-panel px-2.5 py-1.5 text-[11px] font-semibold text-text transition-colors hover:border-accent/50 hover:text-accent-hover disabled:opacity-40"
            >
              <Save size={13} />
              <span className="hidden md:inline">{t.editorSaveProject}</span>
            </button>
            <button
              type="button"
              onClick={() => setOpenProjectModal(true)}
              title={t.editorOpenProject}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-panel px-2.5 py-1.5 text-[11px] font-semibold text-text transition-colors hover:border-accent/50 hover:text-accent-hover"
            >
              <FolderOpen size={13} />
              <span className="hidden md:inline">{t.editorOpenProject}</span>
            </button>
            <button
              type="button"
              disabled={sources.length === 0 && segments.length === 0}
              onClick={exportProjectFile}
              title={t.editorExportProjectTip}
              className="inline-flex items-center gap-1 rounded-lg border border-border bg-panel px-2.5 py-1.5 text-[11px] font-medium text-muted transition-colors hover:border-accent/50 hover:text-text disabled:opacity-40"
            >
              <FileDown size={13} />
              <span className="hidden xl:inline">{t.editorExportProjectFile}</span>
            </button>
            <button
              type="button"
              onClick={() => importInputRef.current?.click()}
              title={t.editorImportProjectTip}
              className="inline-flex items-center gap-1 rounded-lg border border-border bg-panel px-2.5 py-1.5 text-[11px] font-medium text-muted transition-colors hover:border-accent/50 hover:text-text"
            >
              <FileUp size={13} />
              <span className="hidden xl:inline">{t.editorImportProjectFile}</span>
            </button>

            {onToggleHistory && (
              <button
                type="button"
                onClick={onToggleHistory}
                title={t.jobsHistory}
                aria-pressed={historyOpen}
                className={clsx(
                  "relative rounded-lg border p-2.5 transition-all duration-150",
                  historyOpen
                    ? "border-accent/60 bg-accent/10 text-accent shadow-[0_0_14px_rgb(124_92_255/0.18)]"
                    : "border-border bg-panel text-muted hover:border-border-strong hover:bg-panel-hover hover:text-text"
                )}
              >
                <History size={17} />
                {activeJobsCount > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 font-mono text-[9px] font-bold text-white">
                    {activeJobsCount}
                  </span>
                )}
              </button>
            )}
            {onOpenSettings && (
              <button
                type="button"
                onClick={onOpenSettings}
                title={t.settings}
                aria-pressed={settingsOpen}
                className={clsx(
                  "rounded-lg border p-2.5 transition-all duration-150",
                  settingsOpen
                    ? "border-accent/60 bg-accent/10 text-accent shadow-[0_0_14px_rgb(124_92_255/0.18)]"
                    : "border-border bg-panel text-muted hover:border-border-strong hover:bg-panel-hover hover:text-text"
                )}
              >
                <Settings size={17} />
              </button>
            )}
          </div>
        </header>

        {savePopoverOpen && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void saveDraftProject();
            }}
            className="flex flex-wrap items-center gap-2 border-b border-border bg-bg-elev/90 px-5 py-2.5"
          >
            <span className="text-[11px] font-semibold text-muted">{t.editorSaveProjectTitle}:</span>
            <input
              type="text"
              autoFocus
              value={saveNameInput}
              disabled={savingProject}
              onChange={(e) => setSaveNameInput(e.target.value)}
              placeholder={t.editorProjectNamePlaceholder}
              className="min-w-[220px] flex-1 max-w-sm rounded-lg border border-accent/50 bg-panel px-2.5 py-1 text-[12px] text-text outline-none"
            />
            <button
              type="submit"
              disabled={!saveNameInput.trim() || savingProject}
              className="inline-flex items-center gap-1 rounded-lg border border-accent/60 bg-accent/20 px-3 py-1 text-[11px] font-semibold text-accent-hover hover:bg-accent/30 disabled:opacity-40"
            >
              {savingProject ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />}
              {t.editorSaveProject}
            </button>
            <button
              type="button"
              onClick={() => setSavePopoverOpen(false)}
              className="rounded-lg border border-border px-2.5 py-1 text-[11px] text-muted hover:text-text"
            >
              {t.cancel}
            </button>
          </form>
        )}

        {projectError && (
          <div className="flex items-center justify-between gap-2 border-b border-danger/40 bg-danger/10 px-5 py-2 text-[11.5px] text-danger">
            <span>{projectError}</span>
            <button type="button" onClick={() => setProjectError("")} className="rounded p-0.5 hover:bg-danger/20">
              <X size={13} />
            </button>
          </div>
        )}

        {missingFilesNotice.length > 0 && (
          <div className="flex items-center justify-between gap-2 border-b border-amber-400/40 bg-amber-400/10 px-5 py-2 text-[11.5px] text-amber-200">
            <span className="flex items-center gap-2">
              <AlertTriangle size={14} className="shrink-0" />
              <span>{format(t.editorProjectsMissingWarning, missingFilesNotice.join(", "))}</span>
            </span>
            <button
              type="button"
              onClick={onDismissMissingFiles}
              className="rounded p-0.5 hover:bg-amber-400/20"
            >
              <X size={13} />
            </button>
          </div>
        )}

        {activeJobsBar}

        <div className="flex min-h-0 flex-1 overflow-hidden">
          {/* Center: Preview + Trim + Timeline */}
          <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
            {!activeSource && segments.length === 0 ? (
              <div className="flex flex-1 items-center justify-center p-8">
                <div className="max-w-md rounded-2xl border border-dashed border-border-strong bg-panel/45 p-8 text-center">
                  <Film size={32} className="mx-auto mb-3 text-accent/80" />
                  <div className="text-[15px] font-semibold text-text">{t.editorEmptyTitle}</div>
                  <p className="mt-1.5 text-[12px] leading-relaxed text-muted">{t.editorEmptyHint}</p>
                  <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => setMediaPickerOpen(true)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-accent/60 bg-accent/20 px-4 py-2 text-[12px] font-semibold text-accent-hover transition-colors hover:bg-accent/30"
                    >
                      <Plus size={14} />
                      {t.editorGoToOutputs}
                    </button>
                    <button
                      type="button"
                      onClick={() => setOpenProjectModal(true)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-panel px-4 py-2 text-[12px] font-semibold text-text transition-colors hover:border-accent/50 hover:text-accent-hover"
                    >
                      <FolderOpen size={14} />
                      {t.editorOpenProject}
                    </button>
                  </div>

                  {autosaveSummary && (
                    <div className="mt-5 rounded-xl border border-accent/40 bg-accent/10 p-3 text-left text-[11px]">
                      <div className="text-text">
                        {format(
                          t.editorAutosaveBanner,
                          autosaveSummary.segment_count,
                          formatTimecode(autosaveSummary.total_duration_s)
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={loadingAutosave}
                        onClick={() => void restoreAutosave()}
                        className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-accent/60 bg-accent/20 px-3 py-1 text-[11px] font-semibold text-accent-hover transition-colors hover:bg-accent/30 disabled:opacity-50"
                      >
                        {loadingAutosave ? <Loader2 size={12} className="animate-spin" /> : <History size={12} />}
                        {t.editorAutosaveRestored}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
                {/* Preview Mode Switcher Pill */}
                <div className="flex items-center justify-between border-b border-border/60 bg-bg-elev/40 px-4 py-2">
                  <div className="inline-flex items-center gap-1 rounded-lg border border-border bg-panel p-0.5">
                    <button
                      type="button"
                      onClick={() => setPreviewMode("clip")}
                      className={clsx(
                        "inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-[11px] font-semibold transition-colors",
                        previewMode === "clip"
                          ? "bg-accent/20 text-accent-hover ring-1 ring-accent/40"
                          : "text-muted hover:text-text"
                      )}
                    >
                      <Scissors size={12} />
                      {t.editorModeTrimClip}
                    </button>
                    <button
                      type="button"
                      disabled={segments.length === 0}
                      onClick={() => enterSequencePreview()}
                      className={clsx(
                        "inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-[11px] font-semibold transition-colors disabled:opacity-40",
                        previewMode === "sequence"
                          ? "bg-accent/20 text-accent-hover ring-1 ring-accent/40"
                          : "text-muted hover:text-text"
                      )}
                    >
                      <Play size={12} className={previewMode === "sequence" ? "fill-current" : ""} />
                      {t.editorModeSequencePreview}
                      {segments.length > 0 && (
                        <span className="rounded bg-bg-elev px-1.5 py-0.2 font-mono text-[10px] tabular-nums">
                          {segments.length}
                        </span>
                      )}
                    </button>
                  </div>
                </div>

                {previewMode === "sequence" && segments.length > 0 ? (
                  <SequencePreviewPlayer
                    segments={segments}
                    includeAudio={exportSettings.include_audio}
                    fitMode={exportSettings.fit_mode}
                    active={mode === "editor" && previewMode === "sequence"}
                    autoPlayOnMount={sequenceAutoPlay}
                    jumpRequest={sequenceJumpReq}
                    audioTrack={audioTrack}
                    audioTrackEnabled={
                      exportSettings.format !== "gif" && exportSettings.format !== "webp"
                    }
                    onActiveSegmentChange={setSequencePlayingIdx}
                    onSplitSegment={splitSegmentAt}
                    onCaptureFrame={(target, action) => void handleCaptureFrame(target, action)}
                    capturingFrame={capturingFrame}
                    canUseImageInWorkflow={canUseImageInWorkflow}
                  />
                ) : activeSource && isActiveImage ? (
                  /* Static Image Card Preview & Controls */
                  <div className="flex flex-col gap-3 p-4">
                    <div className="relative flex aspect-video max-h-[42vh] w-full items-center justify-center overflow-hidden rounded-xl border border-border bg-black/80">
                      <img
                        src={activeSource.url}
                        alt={activeSource.filename}
                        className="max-h-full max-w-full object-contain"
                      />
                      {previewOverlaySegment?.textOverlay?.text.trim() && (
                        <div
                          className={clsx(
                            "pointer-events-none absolute inset-x-4 z-10 flex justify-center",
                            previewOverlaySegment.textOverlay.position === "top"
                              ? "top-4"
                              : previewOverlaySegment.textOverlay.position === "center"
                              ? "top-1/2 -translate-y-1/2"
                              : "bottom-4"
                          )}
                        >
                          <div
                            style={{
                              color: previewOverlaySegment.textOverlay.color || "#ffffff",
                              backgroundColor: `rgba(0, 0, 0, ${clamp(
                                previewOverlaySegment.textOverlay.bgOpacity ?? 0.55,
                                0,
                                1
                              )})`,
                              fontSize: `${Math.max(
                                12,
                                Math.round((previewOverlaySegment.textOverlay.fontSize || 36) * 0.45)
                              )}px`,
                            }}
                            className="max-w-[90%] whitespace-pre-wrap rounded-md px-3 py-1 text-center font-semibold"
                          >
                            {previewOverlaySegment.textOverlay.text}
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-border bg-panel/70 px-3 py-2.5 text-[11px]">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase text-faint">
                          <Clock size={12} className="text-accent" />
                          {t.editorImageDurationLabel}
                        </span>
                        {[1.5, 2, 3, 5, 8].map((d) => (
                          <button
                            key={d}
                            type="button"
                            onClick={() => setImageCardDur(d)}
                            className={clsx(
                              "rounded-md border px-2 py-1 font-mono text-[10.5px]",
                              Math.abs(imageCardDur - d) < 0.05
                                ? "border-accent bg-accent/25 text-accent-hover"
                                : "border-border bg-bg-elev text-muted hover:text-text"
                            )}
                          >
                            {d}s
                          </button>
                        ))}
                        <input
                          type="number"
                          min={0.5}
                          max={30}
                          step={0.5}
                          value={imageCardDur}
                          onChange={(e) =>
                            setImageCardDur(clamp(Number(e.target.value) || 3, 0.5, 30))
                          }
                          className="w-16 rounded-md border border-border bg-bg-elev px-2 py-1 text-center font-mono text-[11px] text-text outline-none focus:border-accent/60"
                        />
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase text-faint">
                          <Move size={12} className="text-accent" />
                          {t.editorKenBurnsLabel}
                        </span>
                        {KEN_BURNS_OPTIONS.map((kb) => (
                          <button
                            key={kb}
                            type="button"
                            onClick={() => setImageCardKb(kb)}
                            className={clsx(
                              "rounded-md border px-2 py-1 text-[10.5px] font-medium",
                              imageCardKb === kb
                                ? "border-accent bg-accent/25 text-accent-hover"
                                : "border-border bg-bg-elev text-muted hover:text-text"
                            )}
                          >
                            {kb === "zoom_in"
                              ? t.editorKbZoomIn
                              : kb === "zoom_out"
                              ? t.editorKbZoomOut
                              : kb === "pan_left"
                              ? t.editorKbPanLeft
                              : kb === "pan_right"
                              ? t.editorKbPanRight
                              : t.editorKbNone}
                          </button>
                        ))}
                      </div>

                      <div className="flex items-center gap-1.5">
                        {editingSegmentId ? (
                          <>
                            <button
                              type="button"
                              onClick={addImageCardToTimeline}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-400/60 bg-emerald-500/20 px-3 py-1.5 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/30"
                            >
                              <Scissors size={12} />
                              {t.editorUpdateSegment}
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingSegmentId(null)}
                              className="rounded-lg border border-border px-2.5 py-1.5 text-[11px] text-muted hover:text-text"
                            >
                              {t.editorCancelEditSegment}
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={addImageCardToTimeline}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-accent/60 bg-accent/20 px-3 py-1.5 text-[11px] font-semibold text-accent-hover hover:bg-accent/30"
                          >
                            <ImageIcon size={12} />
                            {t.editorAddImageToTimeline}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ) : activeSource ? (
                  /* Preview & Trim Section */
                  <div className="flex flex-col gap-3 p-4">
                  <div className="relative flex items-center justify-center overflow-hidden rounded-xl border border-border bg-black/80">
                    <video
                      ref={videoRef}
                      key={resolvedActiveKey}
                      src={activeSource.url}
                      poster={activeSource.thumb}
                      preload="auto"
                      playsInline
                      muted={activeDraft.mute}
                      onLoadedMetadata={(e) => {
                        const d = e.currentTarget.duration;
                        if (Number.isFinite(d) && d > 0) {
                          setVideoDurationFallback(d);
                          if (resolvedActiveKey) {
                            setTrimDrafts((prev) =>
                              prev[resolvedActiveKey]
                                ? prev
                                : {
                                    ...prev,
                                    [resolvedActiveKey]: { inS: 0, outS: d, mute: false },
                                  }
                            );
                          }
                        }
                      }}
                      onTimeUpdate={(e) => {
                        const v = e.currentTarget;
                        const tCur = v.currentTime;
                        setCurrentTime(tCur);
                        if (playSelectionOnly && !v.paused && activeDuration > 0) {
                          if (tCur >= activeDraft.outS) {
                            v.currentTime = activeDraft.inS;
                          }
                        }
                      }}
                      onPlay={() => setPlaying(true)}
                      onPause={() => setPlaying(false)}
                      onEnded={() => setPlaying(false)}
                      onClick={togglePlay}
                      className="max-h-[42vh] w-full cursor-pointer object-contain"
                    />
                    {previewOverlaySegment?.textOverlay?.text.trim() && (
                      <div
                        className={clsx(
                          "pointer-events-none absolute inset-x-4 z-10 flex justify-center",
                          previewOverlaySegment.textOverlay.position === "top"
                            ? "top-4"
                            : previewOverlaySegment.textOverlay.position === "center"
                            ? "top-1/2 -translate-y-1/2"
                            : "bottom-4"
                        )}
                      >
                        <div
                          style={{
                            color: previewOverlaySegment.textOverlay.color || "#ffffff",
                            backgroundColor: `rgba(0, 0, 0, ${clamp(
                              previewOverlaySegment.textOverlay.bgOpacity ?? 0.55,
                              0,
                              1
                            )})`,
                            fontSize: `${Math.max(
                              12,
                              Math.round((previewOverlaySegment.textOverlay.fontSize || 36) * 0.45)
                            )}px`,
                          }}
                          className="max-w-[90%] whitespace-pre-wrap rounded-md px-3 py-1 text-center font-semibold"
                        >
                          {previewOverlaySegment.textOverlay.text}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Trim Range Slider */}
                  <TrimRangeBar
                    duration={activeDuration}
                    inTime={activeDraft.inS}
                    outTime={activeDraft.outS}
                    currentTime={currentTime}
                    filmstripUrl={activeFilmstripUrl}
                    disabled={activeDuration <= 0}
                    onChangeIn={(nextIn) => updateActiveDraft({ inS: Number(nextIn.toFixed(3)) })}
                    onChangeOut={(nextOut) => updateActiveDraft({ outS: Number(nextOut.toFixed(3)) })}
                    onSeek={seekTo}
                  />

                  {/* Transport + Trim Buttons */}
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-panel/70 px-3 py-2.5">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => seekTo(activeDraft.inS)}
                        title={t.editorTrimIn}
                        className="rounded-lg border border-border bg-bg-elev p-1.5 text-muted transition-colors hover:border-accent/50 hover:text-text"
                      >
                        <SkipBack size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() => stepFrame(-1)}
                        title={t.editorStepBack}
                        className="rounded-lg border border-border bg-bg-elev p-1.5 text-muted transition-colors hover:border-accent/50 hover:text-text"
                      >
                        <StepBack size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={togglePlay}
                        className="inline-flex items-center gap-1 rounded-lg border border-accent/60 bg-accent/20 px-3 py-1.5 text-[11px] font-semibold text-accent-hover transition-colors hover:bg-accent/30"
                      >
                        {playing ? <Pause size={13} /> : <Play size={13} />}
                        <span>{playing ? "Pause" : "Play"}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => stepFrame(1)}
                        title={t.editorStepForward}
                        className="rounded-lg border border-border bg-bg-elev p-1.5 text-muted transition-colors hover:border-accent/50 hover:text-text"
                      >
                        <StepForward size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() => seekTo(activeDraft.outS)}
                        title={t.editorTrimOut}
                        className="rounded-lg border border-border bg-bg-elev p-1.5 text-muted transition-colors hover:border-accent/50 hover:text-text"
                      >
                        <SkipForward size={14} />
                      </button>
                      <button
                        type="button"
                        disabled={activeDuration <= 0}
                        onClick={jumpToLastFrame}
                        title={t.editorJumpLastFrame}
                        className="rounded-lg border border-border bg-bg-elev p-1.5 text-muted transition-colors hover:border-accent/50 hover:text-text disabled:opacity-40"
                      >
                        <ArrowRightToLine size={14} />
                      </button>

                      <FrameCaptureMenu
                        disabled={activeDuration <= 0}
                        busy={capturingFrame}
                        canUseInWorkflow={canUseImageInWorkflow}
                        onCapture={(action) => {
                          if (!activeSource) return;
                          const v = videoRef.current;
                          if (v && !v.paused) v.pause();
                          const tNow = v ? v.currentTime : currentTime;
                          void handleCaptureFrame({ source: activeSource, timeS: tNow }, action);
                        }}
                      />

                      <button
                        type="button"
                        disabled={!canSplitClip}
                        onClick={splitCurrentTrimAtPlayhead}
                        title={t.editorSplitHint}
                        className="inline-flex items-center gap-1 rounded-lg border border-border bg-bg-elev px-2 py-1.5 text-[11px] font-medium text-muted transition-colors hover:border-accent/50 hover:text-text disabled:opacity-35"
                      >
                        <ScissorsLineDashed size={12} />
                        <span className="hidden sm:inline">{t.editorSplitAtPlayhead}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setPlaySelectionOnly((p) => !p)}
                        aria-pressed={playSelectionOnly}
                        title={t.editorPlaySelection}
                        className={clsx(
                          "ml-1 inline-flex items-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-medium transition-colors",
                          playSelectionOnly
                            ? "border-accent/60 bg-accent/18 text-accent-hover"
                            : "border-border bg-bg-elev text-muted hover:text-text"
                        )}
                      >
                        <Repeat size={12} />
                        <span className="hidden sm:inline">{t.editorPlaySelection}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => updateActiveDraft({ mute: !activeDraft.mute })}
                        aria-pressed={activeDraft.mute}
                        title={t.editorMuteSegment}
                        className={clsx(
                          "rounded-lg border p-1.5 transition-colors",
                          activeDraft.mute
                            ? "border-amber-400/60 bg-amber-400/15 text-amber-300"
                            : "border-border bg-bg-elev text-muted hover:text-text"
                        )}
                      >
                        {activeDraft.mute ? <VolumeX size={14} /> : <Volume2 size={14} />}
                      </button>
                    </div>

                    {/* Numeric In / Out + Set In / Set Out */}
                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      <div className="flex items-center gap-1">
                        <span className="text-[10px] font-semibold uppercase text-faint">
                          {t.editorTrimIn}
                        </span>
                        <input
                          type="text"
                          value={inInput}
                          onChange={(e) => setInInput(e.target.value)}
                          onBlur={commitInInput}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.currentTarget.blur();
                            }
                          }}
                          className="w-20 rounded-md border border-border bg-bg-elev px-2 py-1 text-center font-mono text-[11px] text-text outline-none focus:border-accent/60"
                        />
                        <button
                          type="button"
                          onClick={setInToCurrent}
                          title={t.editorSetIn}
                          className="rounded-md border border-border bg-bg-elev px-2 py-1 text-[10px] font-medium text-muted transition-colors hover:border-accent/50 hover:text-text"
                        >
                          {t.editorSetIn}
                        </button>
                      </div>

                      <div className="flex items-center gap-1">
                        <span className="text-[10px] font-semibold uppercase text-faint">
                          {t.editorTrimOut}
                        </span>
                        <input
                          type="text"
                          value={outInput}
                          onChange={(e) => setOutInput(e.target.value)}
                          onBlur={commitOutInput}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.currentTarget.blur();
                            }
                          }}
                          className="w-20 rounded-md border border-border bg-bg-elev px-2 py-1 text-center font-mono text-[11px] text-text outline-none focus:border-accent/60"
                        />
                        <button
                          type="button"
                          onClick={setOutToCurrent}
                          title={t.editorSetOut}
                          className="rounded-md border border-border bg-bg-elev px-2 py-1 text-[10px] font-medium text-muted transition-colors hover:border-accent/50 hover:text-text"
                        >
                          {t.editorSetOut}
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={resetTrim}
                        title={t.editorResetTrim}
                        className="rounded-md border border-border bg-bg-elev p-1.5 text-muted transition-colors hover:border-accent/50 hover:text-text"
                      >
                        <RotateCcw size={12} />
                      </button>

                      <span className="rounded-md border border-border bg-bg px-2 py-1 font-mono text-[10px] tabular-nums text-muted">
                        {t.editorSelectedDuration}: {formatTimecode(selectionDuration)}
                      </span>
                    </div>

                    {/* Add to Timeline Buttons */}
                    <div className="flex items-center gap-1.5">
                      {editingSegmentId ? (
                        <>
                          <button
                            type="button"
                            onClick={() => addCutToTimeline(false)}
                            disabled={activeDuration <= 0}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-400/60 bg-emerald-500/20 px-3 py-1.5 text-[11px] font-semibold text-emerald-300 transition-colors hover:bg-emerald-500/30 disabled:opacity-40"
                          >
                            <Scissors size={12} />
                            {t.editorUpdateSegment}
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingSegmentId(null)}
                            className="rounded-lg border border-border px-2.5 py-1.5 text-[11px] text-muted hover:text-text"
                          >
                            {t.editorCancelEditSegment}
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => addCutToTimeline(false)}
                            disabled={activeDuration <= 0}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-accent/60 bg-accent/20 px-3 py-1.5 text-[11px] font-semibold text-accent-hover transition-colors hover:bg-accent/30 disabled:opacity-40"
                          >
                            <Scissors size={12} />
                            {t.editorAddCutToTimeline}
                          </button>
                          <button
                            type="button"
                            onClick={() => addCutToTimeline(true)}
                            disabled={activeDuration <= 0}
                            className="inline-flex items-center gap-1 rounded-lg border border-border bg-bg-elev px-2.5 py-1.5 text-[11px] font-medium text-muted transition-colors hover:border-accent/50 hover:text-text disabled:opacity-40"
                          >
                            <Plus size={12} />
                            {t.editorAddFullToTimeline}
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                  </div>
                ) : null}

                {/* Bottom Timeline Sequence */}
                <TimelineTrack
                  segments={segments}
                  totalDuration={totalTimelineDuration}
                  editingSegmentId={editingSegmentId}
                  selectedSegmentId={selectedSegmentId}
                  playingSegmentIndex={previewMode === "sequence" ? sequencePlayingIdx : null}
                  previewMode={previewMode}
                  onPreviewSequence={() => enterSequencePreview(0)}
                  onSelectSegment={(seg, idx) => {
                    setSelectedSegmentId(seg.id);
                    if (previewMode === "sequence") {
                      enterSequencePreview(idx);
                    } else {
                      loadSegmentForEdit(seg);
                    }
                  }}
                  onEditSegmentCut={loadSegmentForEdit}
                  onInspectSegmentEffects={(seg) =>
                    setSelectedSegmentId((cur) => (cur === seg.id ? null : seg.id))
                  }
                  onReorderSegments={reorderSegments}
                  onMoveSegment={moveSegment}
                  onToggleMute={(segId) =>
                    mutateSegments((prev) =>
                      prev.map((it) => (it.id === segId ? { ...it, mute: !it.mute } : it))
                    )
                  }
                  onUpdateTransition={updateSegmentTransition}
                  onApplyTransitionToAll={applyTransitionToAll}
                  onBeginUndoBatch={beginUndoBatch}
                  onDuplicateSegment={duplicateSegment}
                  onRemoveSegment={removeSegment}
                  onClearTimeline={() => {
                    mutateSegments([]);
                    setEditingSegmentId(null);
                    setSelectedSegmentId(null);
                  }}
                />

                <AudioTrackPanel
                  client={client}
                  audioTrack={audioTrack}
                  onChange={setAudioTrack}
                  disabledByFormat={
                    exportSettings.format === "gif" || exportSettings.format === "webp"
                  }
                />
              </div>
            )}
          </div>

          {/* Right Column: Export + Sliding Segment Effects & Caption Drawer */}
          <div className="relative flex w-[340px] shrink-0 overflow-hidden border-l border-border bg-bg-elev/60">
            <aside
              aria-hidden={Boolean(selectedSegment)}
              className="flex h-full w-full flex-col overflow-y-auto p-4"
            >
            <div className="mb-3 flex items-center gap-2 text-[13px] font-bold text-text">
              <Download size={15} className="text-accent" />
              <span>{t.editorExportTitle}</span>
            </div>

            <div className="space-y-3.5 text-[11.5px]">
              <div>
                <label className="mb-1 block text-[10px] font-semibold uppercase tracking-[0.08em] text-faint">
                  {t.editorFilename}
                </label>
                <div className="flex items-center gap-1">
                  <input
                    type="text"
                    value={exportSettings.output_filename}
                    disabled={isRendering}
                    onChange={(e) => updateExport({ output_filename: e.target.value })}
                    className="min-w-0 flex-1 rounded-lg border border-border bg-panel px-2.5 py-1.5 font-mono text-[11px] text-text outline-none focus:border-accent/60 disabled:opacity-50"
                  />
                  <span className="rounded-md border border-border bg-bg px-2 py-1.5 font-mono text-[10px] text-muted">
                    .{exportSettings.format}
                  </span>
                </div>
              </div>

              {/* Destination options */}
              <div className="space-y-2 rounded-xl border border-border bg-panel/60 p-3">
                <label className="flex cursor-pointer items-center gap-2 text-text">
                  <input
                    type="checkbox"
                    checked={exportSettings.save_to_outputs}
                    disabled={isRendering}
                    onChange={(e) => updateExport({ save_to_outputs: e.target.checked })}
                    className="accent-[var(--color-accent)]"
                  />
                  <span>{t.editorSaveToOutputs}</span>
                </label>

                {exportSettings.save_to_outputs && (
                  <div className="pl-5">
                    <label className="mb-1 block text-[10px] font-medium text-muted">
                      {t.editorSubfolder}
                    </label>
                    <input
                      type="text"
                      value={exportSettings.subfolder}
                      disabled={isRendering}
                      placeholder="edited"
                      onChange={(e) => updateExport({ subfolder: e.target.value })}
                      className="w-full rounded-md border border-border bg-bg-elev px-2 py-1 font-mono text-[11px] text-text outline-none focus:border-accent/60 disabled:opacity-50"
                    />
                  </div>
                )}

                <label className="flex cursor-pointer items-center gap-2 border-t border-border/60 pt-2 text-text">
                  <input
                    type="checkbox"
                    checked={downloadAfterRender}
                    disabled={isRendering}
                    onChange={(e) => setDownloadAfterRender(e.target.checked)}
                    className="accent-[var(--color-accent)]"
                  />
                  <span>{t.editorDownloadFile}</span>
                </label>

                {!exportSettings.save_to_outputs && !downloadAfterRender && (
                  <div className="text-[10px] text-amber-300">{t.editorDestinationRequired}</div>
                )}
              </div>

              {/* Encoding options */}
              <div className="space-y-2.5 rounded-xl border border-border bg-panel/60 p-3">
                <div>
                  <label className="mb-1 block text-[10px] font-semibold uppercase tracking-[0.08em] text-faint">
                    {t.editorModeLabel}
                  </label>
                  <select
                    value={exportSettings.mode}
                    disabled={
                      isRendering ||
                      exportSettings.format === "gif" ||
                      exportSettings.format === "webp"
                    }
                    onChange={(e) => updateExport({ mode: e.target.value as "reencode" | "copy" })}
                    className="w-full rounded-lg border border-border bg-bg-elev px-2.5 py-1.5 text-[11px] text-text outline-none focus:border-accent/60 disabled:opacity-45"
                  >
                    <option value="reencode">{t.editorModeReencode}</option>
                    <option value="copy">{t.editorModeCopy}</option>
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1 block text-[10px] font-semibold uppercase tracking-[0.08em] text-faint">
                      {t.editorFormatLabel}
                    </label>
                    <select
                      value={exportSettings.format}
                      disabled={isRendering}
                      onChange={(e) =>
                        updateExport({ format: e.target.value as EditorOutputFormat })
                      }
                      className="w-full rounded-lg border border-border bg-bg-elev px-2 py-1.5 text-[11px] text-text outline-none focus:border-accent/60"
                    >
                      <option value="mp4">MP4 (H.264)</option>
                      <option value="webm">WebM (VP9)</option>
                      <option value="gif">GIF (Animated)</option>
                      <option value="webp">WebP (Animated)</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[10px] font-semibold uppercase tracking-[0.08em] text-faint">
                      {t.editorQualityLabel}
                    </label>
                    <select
                      value={exportSettings.quality}
                      disabled={isRendering || exportSettings.mode === "copy"}
                      onChange={(e) =>
                        updateExport({ quality: e.target.value as "high" | "balanced" | "compact" })
                      }
                      className="w-full rounded-lg border border-border bg-bg-elev px-2 py-1.5 text-[11px] text-text outline-none focus:border-accent/60 disabled:opacity-45"
                    >
                      <option value="high">{t.editorQualityHigh}</option>
                      <option value="balanced">{t.editorQualityBalanced}</option>
                      <option value="compact">{t.editorQualityCompact}</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1 block text-[10px] font-semibold uppercase tracking-[0.08em] text-faint">
                      {t.editorResolutionLabel}
                    </label>
                    <select
                      value={exportSettings.resolution}
                      disabled={isRendering || exportSettings.mode === "copy"}
                      onChange={(e) =>
                        updateExport({
                          resolution: e.target.value as "auto" | "first" | "1080p" | "720p",
                        })
                      }
                      className="w-full rounded-lg border border-border bg-bg-elev px-2 py-1.5 text-[11px] text-text outline-none focus:border-accent/60 disabled:opacity-45"
                    >
                      <option value="auto">{t.editorResolutionAuto}</option>
                      <option value="first">{t.editorResolutionFirst}</option>
                      <option value="1080p">1080p</option>
                      <option value="720p">720p</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[10px] font-semibold uppercase tracking-[0.08em] text-faint">
                      {t.editorFitLabel}
                    </label>
                    <select
                      value={exportSettings.fit_mode}
                      disabled={isRendering || exportSettings.mode === "copy"}
                      onChange={(e) => updateExport({ fit_mode: e.target.value as "contain" | "cover" })}
                      className="w-full rounded-lg border border-border bg-bg-elev px-2 py-1.5 text-[11px] text-text outline-none focus:border-accent/60 disabled:opacity-45"
                    >
                      <option value="contain">{t.editorFitContain}</option>
                      <option value="cover">{t.editorFitCover}</option>
                    </select>
                  </div>
                </div>

                <label className="flex cursor-pointer items-center gap-2 pt-1 text-text">
                  <input
                    type="checkbox"
                    checked={
                      exportSettings.format === "gif" || exportSettings.format === "webp"
                        ? false
                        : exportSettings.include_audio
                    }
                    disabled={
                      isRendering ||
                      exportSettings.format === "gif" ||
                      exportSettings.format === "webp"
                    }
                    onChange={(e) => updateExport({ include_audio: e.target.checked })}
                    className="accent-[var(--color-accent)]"
                  />
                  <span>{t.editorIncludeAudio}</span>
                </label>

                {(exportSettings.format === "gif" || exportSettings.format === "webp") && (
                  <div className="text-[10px] text-muted">{t.editorAnimatedNoAudioHint}</div>
                )}

                {exportSettings.format === "mp4" && exportSettings.mode === "reencode" && (
                  <div>
                    <label className="mb-1 flex items-center gap-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-faint">
                      <Cpu size={10} />
                      <span>{t.editorHwAccelLabel}</span>
                    </label>
                    <select
                      value={exportSettings.hw_accel || "auto"}
                      disabled={isRendering}
                      onChange={(e) => updateExport({ hw_accel: e.target.value as HwAccelMode })}
                      className="w-full rounded-lg border border-border bg-bg-elev px-2 py-1.5 text-[11px] text-text outline-none focus:border-accent/60"
                    >
                      <option value="auto">{t.editorHwAuto}</option>
                      <option value="cpu">{t.editorHwCpu}</option>
                      {(capabilities?.hw_encoders ?? []).map((enc) => (
                        <option key={enc} value={enc}>
                          GPU: {enc.toUpperCase()}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {/* Action Button */}
              {isRendering ? (
                <div className="space-y-2 rounded-xl border border-accent/40 bg-accent/10 p-3">
                  <div className="flex items-center justify-between text-[11px] font-medium text-accent-hover">
                    <span className="inline-flex items-center gap-1.5">
                      <Loader2 size={13} className="animate-spin" />
                      {t.editorRendering}
                    </span>
                    <span className="font-mono tabular-nums">
                      {Math.round((renderStatus?.progress ?? 0) * 100)}%
                    </span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-bg">
                    <div
                      style={{ width: `${Math.round((renderStatus?.progress ?? 0) * 100)}%` }}
                      className="h-full rounded-full bg-gradient-to-r from-accent to-accent-hover transition-all duration-200"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => void cancelRender()}
                    className="w-full rounded-lg border border-danger/40 bg-danger/15 py-1.5 text-[11px] font-semibold text-danger transition-colors hover:bg-danger/25"
                  >
                    {t.cancel}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={!canExport}
                  onClick={() => void startRender()}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-b from-accent-hover to-accent px-4 py-2.5 text-[12.5px] font-bold text-white shadow-[0_1px_0_rgb(255_255_255/0.18)_inset,0_4px_18px_rgb(124_92_255/0.35)] transition-all hover:brightness-110 disabled:cursor-default disabled:opacity-45 disabled:shadow-none"
                >
                  <Scissors size={14} />
                  {t.editorExportBtn}
                </button>
              )}

              {renderError && (
                <div className="rounded-xl border border-danger/40 bg-danger/10 p-3 text-[11px] text-danger">
                  {renderError}
                </div>
              )}

              {renderStatus?.notice && (
                <div className="flex items-start gap-2 rounded-xl border border-amber-400/40 bg-amber-400/10 p-2.5 text-[10.5px] text-amber-200">
                  <AlertTriangle size={13} className="mt-0.5 shrink-0" />
                  <span>{renderStatus.notice}</span>
                </div>
              )}

              {renderStatus?.status === "error" && renderStatus.error && (
                <div className="rounded-xl border border-danger/40 bg-danger/10 p-3 text-[11px] text-danger">
                  {renderStatus.error}
                </div>
              )}

              {renderStatus?.status === "cancelled" && (
                <div className="rounded-xl border border-border bg-panel p-2.5 text-[11px] text-muted">
                  {t.editorRenderCancelled}
                </div>
              )}

              {renderStatus?.status === "success" && (
                <div className="space-y-2.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-[11px] text-emerald-200">
                  <div className="flex items-center gap-1.5 font-semibold text-emerald-300">
                    <CheckCircle2 size={14} />
                    <span>{t.editorRenderDone}</span>
                  </div>
                  <div className="truncate font-mono text-[10.5px] text-emerald-100/90">
                    {renderStatus.subfolder
                      ? `${renderStatus.subfolder}/${renderStatus.output_filename}`
                      : renderStatus.output_filename}
                  </div>
                  {renderStatus.project_filename && (
                    <div className="truncate font-mono text-[10px] text-emerald-200/80">
                      {format(t.editorProjectFileSavedHint, renderStatus.project_filename)}
                    </div>
                  )}
                  <div className="flex flex-wrap gap-1.5 pt-0.5">
                    {renderStatus.download_url && (
                      <a
                        href={renderStatus.download_url}
                        download={renderStatus.output_filename}
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-400/40 bg-emerald-500/20 px-2.5 py-1 text-[10.5px] font-semibold text-emerald-100 transition-colors hover:bg-emerald-500/30"
                      >
                        <Download size={11} />
                        {t.download}
                      </a>
                    )}
                    {renderStatus.project_download_url && (
                      <a
                        href={renderStatus.project_download_url}
                        download={renderStatus.project_filename || undefined}
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-400/40 bg-emerald-500/15 px-2.5 py-1 text-[10.5px] font-medium text-emerald-100 transition-colors hover:bg-emerald-500/25"
                      >
                        <FileDown size={11} />
                        {t.editorDownloadProjectFile}
                      </a>
                    )}
                    {renderStatus.output && onViewInOutputs && (
                      <button
                        type="button"
                        onClick={() => onViewInOutputs(renderStatus.subfolder)}
                        className="inline-flex items-center gap-1 rounded-lg border border-border bg-panel px-2.5 py-1 text-[10.5px] font-medium text-text transition-colors hover:border-accent/50"
                      >
                        <Film size={11} />
                        {t.editorOpenInOutputs}
                      </button>
                    )}
                    {renderStatus.output && onOpenExport && (
                      <button
                        type="button"
                        onClick={() => onOpenExport([renderStatus.output!])}
                        className="inline-flex items-center gap-1 rounded-lg border border-border bg-panel px-2.5 py-1 text-[10.5px] font-medium text-text transition-colors hover:border-accent/50"
                      >
                        <FolderUp size={11} />
                        {t.editorExportToFolder}
                      </button>
                    )}
                    {renderStatus.output && onRevealInFolder && (
                      <button
                        type="button"
                        onClick={() => onRevealInFolder(renderStatus.output!)}
                        className="inline-flex items-center gap-1 rounded-lg border border-border bg-panel px-2.5 py-1 text-[10.5px] font-medium text-text transition-colors hover:border-accent/50"
                      >
                        <FolderOpen size={11} />
                        {t.editorRevealFile}
                      </button>
                    )}
                    {canUseVideoInWorkflow && onUseFileAsInput && renderStatus.download_url && (
                      <button
                        type="button"
                        disabled={sendingRenderedToWorkflow}
                        onClick={() => void sendRenderedVideoToWorkflow()}
                        className="inline-flex items-center gap-1 rounded-lg border border-accent/60 bg-accent/20 px-2.5 py-1 text-[10.5px] font-semibold text-accent-hover transition-colors hover:bg-accent/30 disabled:opacity-50"
                      >
                        {sendingRenderedToWorkflow ? (
                          <Loader2 size={11} className="animate-spin" />
                        ) : (
                          <Sparkles size={11} />
                        )}
                        {t.editorUseVideoInWorkflow}
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </aside>

            {/* Sliding Vertical Inspector Drawer over Export */}
            <div
              aria-hidden={!selectedSegment}
              className={clsx(
                "absolute inset-0 z-20 flex flex-col bg-bg-elev shadow-[-12px_0_32px_rgba(0,0,0,0.45)] transition-transform duration-200 ease-out",
                selectedSegment
                  ? "translate-x-0 pointer-events-auto"
                  : "translate-x-full pointer-events-none"
              )}
            >
              {drawerData && (
                <SegmentEffectsPanel
                  segment={drawerData.seg}
                  segmentIndex={drawerData.idx}
                  onBeginBatch={beginUndoBatch}
                  onUpdate={updateSegmentEffects}
                  onClose={() => setSelectedSegmentId(null)}
                />
              )}
            </div>
          </div>
        </div>
      </div>
      <OpenProjectModal
        open={openProjectModal}
        client={client}
        onClose={() => setOpenProjectModal(false)}
        onLoaded={(loaded) => onRequestRestoreProject(loaded)}
      />

      {mediaPickerOpen &&
        createPortal(
          <div
            onClick={() => setMediaPickerOpen(false)}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="flex max-h-[80vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-border-strong bg-panel shadow-[var(--shadow-pop)]"
            >
              <div className="flex items-center justify-between border-b border-border px-4 py-3">
                <div className="flex items-center gap-2 text-[13px] font-bold text-text">
                  <Film size={15} className="text-accent" />
                  <span>{t.editorAddFromOutputs}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setMediaPickerOpen(false)}
                  className="rounded-md p-1 text-muted hover:text-text"
                >
                  <X size={15} />
                </button>
              </div>
              <div className="flex items-center gap-1.5 border-b border-border px-4 py-2">
                {(
                  [
                    ["all", t.editorMediaFilterAll],
                    ["video", t.editorMediaFilterVideos],
                    ["image", t.editorMediaFilterImages],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setMediaFilter(id)}
                    className={`rounded-md border px-2 py-1 text-[10px] font-semibold transition-colors ${
                      mediaFilter === id
                        ? "border-accent/60 bg-accent/15 text-accent"
                        : "border-border text-muted hover:border-border-strong hover:text-text"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="flex-1 overflow-y-auto p-3">
                {loadingMediaList ? (
                  <div className="flex items-center justify-center gap-2 py-10 text-[12px] text-muted">
                    <Loader2 size={16} className="animate-spin text-accent" />
                    <span>Loading…</span>
                  </div>
                ) : (
                  (() => {
                    const items = libraryMedia.filter((o) =>
                      mediaFilter === "all" ? true : mediaFilter === "video" ? isVideoFile(o.filename) : isImageFilename(o.filename)
                    );
                    if (items.length === 0) {
                      return (
                        <div className="py-10 text-center text-[12px] text-faint">
                          {t.editorNoImagesFound}
                        </div>
                      );
                    }
                    return (
                      <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4">
                        {items.map((m) => (
                          <button
                            key={`${m.subfolder}/${m.filename}`}
                            type="button"
                            onClick={() => addMediaFromLibrary(m)}
                            className="group overflow-hidden rounded-xl border border-border bg-bg-elev/70 text-left transition-colors hover:border-accent/60"
                          >
                            <div className="aspect-video overflow-hidden bg-bg">
                              <OutputThumb
                                output={m}
                                compact
                                showPlayOverlay={isVideoFile(m.filename)}
                                imgClassName="h-full w-full object-cover transition-transform group-hover:scale-105"
                              />
                            </div>
                            <div className="truncate px-2 py-1 font-mono text-[10px] text-text">
                              {m.filename}
                            </div>
                          </button>
                        ))}
                      </div>
                    );
                  })()
                )}
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
