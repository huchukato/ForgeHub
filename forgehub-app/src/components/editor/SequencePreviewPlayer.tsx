import clsx from "clsx";
import {
  AlertTriangle,
  Blend,
  Pause,
  Play,
  Repeat,
  ScissorsLineDashed,
  SkipBack,
  StepBack,
  StepForward,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { KenBurnsEffect, OutputFile } from "../../api";
import { format, useT } from "../../i18n";
import FrameCaptureMenu, { type FrameCaptureAction } from "./FrameCaptureMenu";
import {
  clamp,
  computeSequenceTimeline,
  type EditorAudioTrack,
  formatTimecode,
  type TimelineSegment,
} from "./types";

interface Props {
  segments: TimelineSegment[];
  includeAudio: boolean;
  fitMode: "contain" | "cover";
  active: boolean;
  autoPlayOnMount?: boolean;
  jumpRequest?: { index: number; seq: number } | null;
  audioTrack?: EditorAudioTrack | null;
  audioTrackEnabled?: boolean;
  onActiveSegmentChange?: (index: number) => void;
  onSplitSegment?: (segId: string, splitLocalTimeS: number) => void;
  onCaptureFrame?: (target: { source: OutputFile; timeS: number }, action: FrameCaptureAction) => void;
  capturingFrame?: boolean;
  canUseImageInWorkflow?: boolean;
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

function resetDeckVisuals(wrap: HTMLDivElement | null, isActive: boolean) {
  if (!wrap) return;
  wrap.style.opacity = isActive ? "1" : "0";
  wrap.style.clipPath = "";
  wrap.style.transform = "";
  wrap.style.zIndex = isActive ? "2" : "1";
  wrap.style.pointerEvents = isActive ? "auto" : "none";
}

function applyKenBurnsCss(img: HTMLImageElement | null, kb: KenBurnsEffect, progress: number) {
  if (!img) return;
  const p = clamp(progress, 0, 1);
  switch (kb) {
    case "zoom_in":
      img.style.transform = `scale(${(1 + 0.15 * p).toFixed(4)})`;
      break;
    case "zoom_out":
      img.style.transform = `scale(${(1.15 - 0.15 * p).toFixed(4)})`;
      break;
    case "pan_left":
      img.style.transform = `scale(1.15) translateX(${(4 - 8 * p).toFixed(3)}%)`;
      break;
    case "pan_right":
      img.style.transform = `scale(1.15) translateX(${(-4 + 8 * p).toFixed(3)}%)`;
      break;
    default:
      img.style.transform = "";
  }
}

function computeFadeAlpha(elapsed: number, effDur: number, fadeInS: number, fadeOutS: number): number {
  const maxFade = effDur * 0.5;
  const fi = fadeInS > 0.01 ? Math.min(fadeInS, maxFade) : 0;
  const fo = fadeOutS > 0.01 ? Math.min(fadeOutS, maxFade) : 0;
  let alpha = 1;
  if (fi > 0 && elapsed < fi) {
    alpha = Math.min(alpha, clamp(elapsed / fi, 0, 1));
  }
  if (fo > 0 && elapsed > effDur - fo) {
    alpha = Math.min(alpha, clamp((effDur - elapsed) / fo, 0, 1));
  }
  return alpha;
}

export default function SequencePreviewPlayer({
  segments,
  includeAudio,
  fitMode,
  active,
  autoPlayOnMount = false,
  jumpRequest = null,
  audioTrack = null,
  audioTrackEnabled = true,
  onActiveSegmentChange,
  onSplitSegment,
  onCaptureFrame,
  capturingFrame = false,
  canUseImageInWorkflow = false,
}: Props) {
  const t = useT();
  const deck0WrapRef = useRef<HTMLDivElement | null>(null);
  const deck1WrapRef = useRef<HTMLDivElement | null>(null);
  const deck0Ref = useRef<HTMLVideoElement | null>(null);
  const deck1Ref = useRef<HTMLVideoElement | null>(null);
  const img0Ref = useRef<HTMLImageElement | null>(null);
  const img1Ref = useRef<HTMLImageElement | null>(null);
  const extAudioRef = useRef<HTMLAudioElement | null>(null);
  const scrubTrackRef = useRef<HTMLDivElement | null>(null);

  const [segIndex, setSegIndex] = useState(0);
  const [activeDeck, setActiveDeck] = useState<0 | 1>(0);
  const activeDeckRef = useRef<0 | 1>(0);

  const [playing, setPlaying] = useState(false);
  const [loopSequence, setLoopSequence] = useState(false);
  const [previewMuted, setPreviewMuted] = useState(false);
  const [globalTime, setGlobalTime] = useState(0);
  const [localTime, setLocalTime] = useState(() => segments[0]?.startS ?? 0);
  const [scrubbing, setScrubbing] = useState(false);

  const pendingSeekRef = useRef<[number | null, number | null]>([null, null]);
  const wantPlayingRef = useRef(false);
  const lastJumpSeqRef = useRef<number>(-1);
  const initializedRef = useRef(false);
  const boomerangPassRef = useRef<0 | 1>(0);
  const standbyStartedRef = useRef(false);
  const imgElapsedRef = useRef<number>(0);
  const lastTickMsRef = useRef<number>(0);

  const { offsets, totalDuration } = useMemo(
    () => computeSequenceTimeline(segments),
    [segments]
  );

  const totalEffSum = useMemo(
    () => offsets.reduce((acc, o) => acc + o.effDur, 0),
    [offsets]
  );

  const safeIndex = segments.length > 0 ? clamp(segIndex, 0, segments.length - 1) : 0;
  const curSeg = segments[safeIndex] ?? null;
  const nextSeg = segments[safeIndex + 1] ?? null;
  const curOffset = offsets[safeIndex] ?? {
    rawDur: 0,
    effDur: 0,
    startGlobal: 0,
    endGlobal: 0,
    transOutType: "none" as const,
    transOutDur: 0,
  };

  const getDeckEl = useCallback(
    (deck: 0 | 1): HTMLVideoElement | null => (deck === 0 ? deck0Ref.current : deck1Ref.current),
    []
  );
  const getWrapEl = useCallback(
    (deck: 0 | 1): HTMLDivElement | null => (deck === 0 ? deck0WrapRef.current : deck1WrapRef.current),
    []
  );
  const getImgEl = useCallback(
    (deck: 0 | 1): HTMLImageElement | null => (deck === 0 ? img0Ref.current : img1Ref.current),
    []
  );

  const effectiveAudioTrack = audioTrackEnabled ? audioTrack : null;

  const segBaseVol = useCallback(
    (seg: TimelineSegment | null) => {
      if (!seg || seg.mediaKind === "image" || previewMuted || !includeAudio || seg.mute) return 0;
      const duck = effectiveAudioTrack ? clamp(effectiveAudioTrack.duckVideoAudio ?? 1, 0, 1) : 1;
      return clamp((seg.volume ?? 1) * duck, 0, 1);
    },
    [previewMuted, includeAudio, effectiveAudioTrack]
  );

  const syncExternalAudio = useCallback(
    (gTime: number, shouldPlay: boolean) => {
      const aEl = extAudioRef.current;
      if (!aEl || !effectiveAudioTrack || previewMuted || !includeAudio) {
        if (aEl && !aEl.paused) aEl.pause();
        return;
      }
      const trimStart = Math.max(0, effectiveAudioTrack.trimStartS || 0);
      const rawEnd =
        effectiveAudioTrack.trimEndS !== null && effectiveAudioTrack.trimEndS > trimStart
          ? effectiveAudioTrack.trimEndS
          : effectiveAudioTrack.durationS > trimStart
          ? effectiveAudioTrack.durationS
          : Number.isFinite(aEl.duration) && aEl.duration > trimStart
          ? aEl.duration
          : 0;
      const span = rawEnd > trimStart ? rawEnd - trimStart : 0;
      const offset = Math.max(0, effectiveAudioTrack.startOffsetS || 0);
      const relT = gTime - offset;
      const avail = Math.max(0.05, totalDuration - offset);
      const extEffDur = effectiveAudioTrack.loop ? avail : span > 0 ? Math.min(span, avail) : avail;

      if (relT < 0 || (!effectiveAudioTrack.loop && span > 0 && relT >= span)) {
        if (!aEl.paused) aEl.pause();
        return;
      }

      const targetAudTime =
        span > 0
          ? trimStart + (effectiveAudioTrack.loop ? relT % span : relT)
          : trimStart + relT;

      const fadeAlpha = computeFadeAlpha(
        relT,
        extEffDur,
        effectiveAudioTrack.fadeInS,
        effectiveAudioTrack.fadeOutS
      );
      const vol = clamp((effectiveAudioTrack.volume ?? 0.8) * fadeAlpha, 0, 1);
      aEl.muted = vol <= 0;
      aEl.volume = vol;

      if (aEl.readyState >= 1 && Math.abs(aEl.currentTime - targetAudTime) > 0.28) {
        aEl.currentTime = targetAudTime;
      }
      if (shouldPlay) {
        if (aEl.paused) {
          void aEl.play().catch(() => {});
        }
      } else if (!aEl.paused) {
        aEl.pause();
      }
    },
    [effectiveAudioTrack, previewMuted, includeAudio, totalDuration]
  );

  useEffect(() => {
    activeDeckRef.current = activeDeck;
  }, [activeDeck]);

  useEffect(() => {
    if (safeIndex !== segIndex) {
      setSegIndex(safeIndex);
    }
  }, [safeIndex, segIndex]);

  useEffect(() => {
    onActiveSegmentChange?.(safeIndex);
  }, [safeIndex, onActiveSegmentChange]);

  // Keep active deck audio + playbackRate synced with effects
  useEffect(() => {
    const v = getDeckEl(activeDeck);
    if (!v || !curSeg || curSeg.mediaKind === "image") return;
    const vol = segBaseVol(curSeg);
    v.muted = vol <= 0;
    v.volume = vol;
    v.playbackRate = clamp(curSeg.speed || 1, 0.25, 4);
  }, [activeDeck, curSeg, getDeckEl, segBaseVol]);

  // Preload & pre-seek standby deck whenever nextSeg or activeDeck updates
  useEffect(() => {
    const standbyIdx: 0 | 1 = activeDeck === 0 ? 1 : 0;
    const standby = getDeckEl(standbyIdx);
    standbyStartedRef.current = false;
    resetDeckVisuals(getWrapEl(activeDeck), true);
    resetDeckVisuals(getWrapEl(standbyIdx), false);
    if (nextSeg && nextSeg.mediaKind === "image") {
      applyKenBurnsCss(getImgEl(standbyIdx), nextSeg.kenBurns, 0);
    }

    if (!standby || !nextSeg || nextSeg.mediaKind === "image") {
      pendingSeekRef.current[standbyIdx] = null;
      if (standby && !standby.paused) standby.pause();
      return;
    }

    if (!standby.paused) standby.pause();
    const nVol = segBaseVol(nextSeg);
    standby.muted = nVol <= 0;
    standby.volume = nVol;
    standby.playbackRate = clamp(nextSeg.speed || 1, 0.25, 4);

    if (standby.readyState >= 1) {
      pendingSeekRef.current[standbyIdx] = null;
      if (Math.abs(standby.currentTime - nextSeg.startS) > 0.03) {
        standby.currentTime = nextSeg.startS;
      }
    } else {
      pendingSeekRef.current[standbyIdx] = nextSeg.startS;
    }
  }, [activeDeck, nextSeg, getDeckEl, getWrapEl, getImgEl, segBaseVol]);

  // Pause both decks & external audio immediately when leaving sequence preview or editor mode
  useEffect(() => {
    if (!active) {
      wantPlayingRef.current = false;
      standbyStartedRef.current = false;
      deck0Ref.current?.pause();
      deck1Ref.current?.pause();
      extAudioRef.current?.pause();
      setPlaying(false);
    }
  }, [active]);

  const jumpToSegmentLocal = useCallback(
    (
      targetIdx: number,
      targetLocalTime: number,
      shouldPlay: boolean,
      targetBoomerangPass: 0 | 1 = 0
    ) => {
      if (segments.length === 0) return;
      const clampedIdx = clamp(targetIdx, 0, segments.length - 1);
      const targetSeg = segments[clampedIdx];
      const targetOff = offsets[clampedIdx];

      const aDeck = activeDeckRef.current;
      const sDeck: 0 | 1 = aDeck === 0 ? 1 : 0;
      const activeEl = getDeckEl(aDeck);
      const standbyEl = getDeckEl(sDeck);
      const activeWrap = getWrapEl(aDeck);
      const standbyWrap = getWrapEl(sDeck);

      if (standbyEl && !standbyEl.paused) standbyEl.pause();
      standbyStartedRef.current = false;
      boomerangPassRef.current = targetBoomerangPass;
      resetDeckVisuals(activeWrap, true);
      resetDeckVisuals(standbyWrap, false);
      wantPlayingRef.current = shouldPlay;

      if (targetSeg.mediaKind === "image") {
        if (activeEl && !activeEl.paused) activeEl.pause();
        pendingSeekRef.current[aDeck] = null;
        const clampedImgLocal = clamp(targetLocalTime, 0, targetOff.effDur);
        imgElapsedRef.current = clampedImgLocal;
        lastTickMsRef.current = performance.now();
        applyKenBurnsCss(
          getImgEl(aDeck),
          targetSeg.kenBurns,
          targetOff.effDur > 0 ? clampedImgLocal / targetOff.effDur : 0
        );
        const gTime = targetOff.startGlobal + clampedImgLocal;
        setGlobalTime(gTime);
        setLocalTime(clampedImgLocal);
        setSegIndex(clampedIdx);
        setPlaying(shouldPlay);
        syncExternalAudio(gTime, shouldPlay);
        return;
      }

      const clampedLocal = clamp(targetLocalTime, targetSeg.startS, targetSeg.endS);
      const passOffset =
        targetSeg.direction === "boomerang" && targetBoomerangPass === 1 ? targetOff.rawDur : 0;
      const elapsedEff =
        (clampedLocal - targetSeg.startS + passOffset) / clamp(targetSeg.speed || 1, 0.25, 4);
      const targetGlobal = targetOff.startGlobal + clamp(elapsedEff, 0, targetOff.effDur);

      const sameSource = curSeg && curSeg.mediaKind !== "image" && targetSeg.source.url === curSeg.source.url;
      setGlobalTime(targetGlobal);
      setLocalTime(clampedLocal);
      syncExternalAudio(targetGlobal, shouldPlay);

      if (sameSource && activeEl && activeEl.readyState >= 1) {
        pendingSeekRef.current[aDeck] = null;
        activeEl.currentTime = clampedLocal;
        activeEl.playbackRate = clamp(targetSeg.speed || 1, 0.25, 4);
        const vol = segBaseVol(targetSeg);
        activeEl.muted = vol <= 0;
        activeEl.volume = vol;
        setSegIndex(clampedIdx);
        if (shouldPlay) {
          void activeEl.play().catch(() => {});
        } else {
          activeEl.pause();
        }
      } else {
        pendingSeekRef.current[aDeck] = clampedLocal;
        setSegIndex(clampedIdx);
      }
    },
    [segments, offsets, curSeg, getDeckEl, getWrapEl, getImgEl, segBaseVol, syncExternalAudio]
  );

  // Initialize start position on first mount (and optional autoplay)
  useEffect(() => {
    if (initializedRef.current || segments.length === 0) return;
    initializedRef.current = true;
    boomerangPassRef.current = 0;
    imgElapsedRef.current = 0;
    lastTickMsRef.current = performance.now();
    if (segments[0].mediaKind === "image") {
      pendingSeekRef.current[activeDeckRef.current] = null;
      wantPlayingRef.current = autoPlayOnMount;
      setPlaying(autoPlayOnMount);
      syncExternalAudio(0, autoPlayOnMount);
    } else {
      pendingSeekRef.current[activeDeckRef.current] = segments[0].startS;
      wantPlayingRef.current = autoPlayOnMount;
    }
    setGlobalTime(0);
  }, [segments, autoPlayOnMount, syncExternalAudio]);

  // Handle explicit jump requests from timeline cards
  useEffect(() => {
    if (!jumpRequest || jumpRequest.seq === lastJumpSeqRef.current) return;
    lastJumpSeqRef.current = jumpRequest.seq;
    const idx = clamp(jumpRequest.index, 0, Math.max(0, segments.length - 1));
    const seg = segments[idx];
    if (seg) {
      jumpToSegmentLocal(idx, seg.mediaKind === "image" ? 0 : seg.startS, true, 0);
    }
  }, [jumpRequest, segments, jumpToSegmentLocal]);

  const togglePlay = useCallback(() => {
    if (!curSeg) return;
    if (curSeg.mediaKind === "image") {
      if (playing) {
        wantPlayingRef.current = false;
        setPlaying(false);
        extAudioRef.current?.pause();
      } else {
        if (safeIndex === segments.length - 1 && imgElapsedRef.current >= curOffset.effDur - 0.04) {
          jumpToSegmentLocal(0, segments[0].mediaKind === "image" ? 0 : segments[0].startS, true, 0);
          return;
        }
        wantPlayingRef.current = true;
        lastTickMsRef.current = performance.now();
        setPlaying(true);
        syncExternalAudio(curOffset.startGlobal + imgElapsedRef.current, true);
      }
      return;
    }

    const v = getDeckEl(activeDeckRef.current);
    if (!v) return;
    if (v.paused || v.ended) {
      const isAtEnd =
        safeIndex === segments.length - 1 &&
        v.currentTime >= curSeg.endS - 0.04 &&
        (curSeg.direction !== "boomerang" || boomerangPassRef.current === 1);
      if (isAtEnd) {
        jumpToSegmentLocal(0, segments[0].mediaKind === "image" ? 0 : segments[0].startS, true, 0);
        return;
      }
      if (v.currentTime < curSeg.startS || v.currentTime >= curSeg.endS - 0.03) {
        v.currentTime = curSeg.startS;
      }
      v.playbackRate = clamp(curSeg.speed || 1, 0.25, 4);
      wantPlayingRef.current = true;
      void v.play().catch(() => {});
      syncExternalAudio(globalTime, true);
    } else {
      wantPlayingRef.current = false;
      v.pause();
      const sEl = getDeckEl(activeDeckRef.current === 0 ? 1 : 0);
      if (sEl && !sEl.paused) sEl.pause();
      extAudioRef.current?.pause();
    }
  }, [curSeg, curOffset, playing, safeIndex, segments, getDeckEl, jumpToSegmentLocal, syncExternalAudio, globalTime]);

  // High-precision Dual-Deck rAF playback loop (video, static images + Ken Burns, transitions, external audio)
  useEffect(() => {
    if (!active || !playing || !curSeg) return;
    lastTickMsRef.current = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const aDeck = activeDeckRef.current;
      const sDeck: 0 | 1 = aDeck === 0 ? 1 : 0;
      const v = getDeckEl(aDeck);
      const standby = getDeckEl(sDeck);
      const activeWrap = getWrapEl(aDeck);
      const standbyWrap = getWrapEl(sDeck);
      if (!activeWrap) return;

      const isImageSeg = curSeg.mediaKind === "image";
      let elapsedEff = 0;
      let tLocal = 0;
      let atEndOfRaw = false;

      if (isImageSeg) {
        const dt = clamp((now - lastTickMsRef.current) / 1000, 0, 0.1);
        lastTickMsRef.current = now;
        imgElapsedRef.current = clamp(imgElapsedRef.current + dt, 0, curOffset.effDur);
        elapsedEff = imgElapsedRef.current;
        tLocal = elapsedEff;
        applyKenBurnsCss(
          getImgEl(aDeck),
          curSeg.kenBurns,
          curOffset.effDur > 0 ? elapsedEff / curOffset.effDur : 0
        );
        atEndOfRaw = elapsedEff >= curOffset.effDur - 0.02;
      } else {
        if (!v) return;
        const spd = clamp(curSeg.speed || 1, 0.25, 4);
        if (Math.abs(v.playbackRate - spd) > 0.01) {
          v.playbackRate = spd;
        }
        tLocal = v.currentTime;

        if (
          curSeg.direction === "boomerang" &&
          boomerangPassRef.current === 0 &&
          tLocal >= curSeg.endS - 0.025
        ) {
          boomerangPassRef.current = 1;
          v.currentTime = curSeg.startS;
          rafId = window.requestAnimationFrame(tick);
          return;
        }

        const rawDone =
          (curSeg.direction === "boomerang" && boomerangPassRef.current === 1 ? curOffset.rawDur : 0) +
          clamp(tLocal - curSeg.startS, 0, curOffset.rawDur);
        elapsedEff = clamp(rawDone / spd, 0, curOffset.effDur);
        atEndOfRaw = tLocal >= curSeg.endS - 0.025 || v.ended;
      }

      const curGlobal = curOffset.startGlobal + elapsedEff;
      setLocalTime(tLocal);
      setGlobalTime(curGlobal);
      syncExternalAudio(curGlobal, true);

      const fadeAlpha = computeFadeAlpha(
        elapsedEff,
        curOffset.effDur,
        curSeg.fadeInS,
        curSeg.fadeOutS
      );
      const outBaseVol = segBaseVol(curSeg);

      // Transition overlap handling
      const transDur = curOffset.transOutDur;
      const transType = curOffset.transOutType;
      const remaining = curOffset.effDur - elapsedEff;
      const inTransition =
        nextSeg !== null &&
        standbyWrap !== null &&
        transType !== "none" &&
        transDur >= 0.05 &&
        remaining <= transDur;

      if (inTransition && standbyWrap && nextSeg) {
        const p = clamp(1 - remaining / transDur, 0, 1);
        if (nextSeg.mediaKind === "image") {
          applyKenBurnsCss(getImgEl(sDeck), nextSeg.kenBurns, 0);
        } else if (standby) {
          const nextVol = segBaseVol(nextSeg);
          if (!standbyStartedRef.current) {
            standbyStartedRef.current = true;
            standby.playbackRate = clamp(nextSeg.speed || 1, 0.25, 4);
            if (Math.abs(standby.currentTime - nextSeg.startS) > 0.05 && standby.readyState >= 1) {
              standby.currentTime = nextSeg.startS;
            }
            standby.muted = nextVol * p <= 0;
            standby.volume = clamp(nextVol * p, 0, 1);
            if (standby.paused) {
              void standby.play().catch(() => {});
            }
          } else {
            standby.muted = nextVol * p <= 0;
            standby.volume = clamp(nextVol * p, 0, 1);
          }
        }

        if (!isImageSeg && v) {
          v.muted = outBaseVol * fadeAlpha * (1 - p) <= 0;
          v.volume = clamp(outBaseVol * fadeAlpha * (1 - p), 0, 1);
        }

        // Apply visual CSS transition cleanly to deck wrappers
        standbyWrap.style.zIndex = "2";
        activeWrap.style.zIndex = "1";
        standbyWrap.style.pointerEvents = "none";
        activeWrap.style.pointerEvents = "auto";
        if (transType === "fadeblack") {
          activeWrap.style.opacity = String(clamp(1 - p * 2, 0, 1) * fadeAlpha);
          standbyWrap.style.opacity = String(clamp(p * 2 - 1, 0, 1));
          activeWrap.style.clipPath = "";
          standbyWrap.style.clipPath = "";
          activeWrap.style.transform = "";
          standbyWrap.style.transform = "";
        } else if (transType === "wipeleft") {
          activeWrap.style.opacity = String(fadeAlpha);
          standbyWrap.style.opacity = "1";
          standbyWrap.style.clipPath = `inset(0 0 0 ${(1 - p) * 100}%)`;
          activeWrap.style.clipPath = "";
          activeWrap.style.transform = "";
          standbyWrap.style.transform = "";
        } else if (transType === "wiperight") {
          activeWrap.style.opacity = String(fadeAlpha);
          standbyWrap.style.opacity = "1";
          standbyWrap.style.clipPath = `inset(0 ${(1 - p) * 100}% 0 0)`;
          activeWrap.style.clipPath = "";
          activeWrap.style.transform = "";
          standbyWrap.style.transform = "";
        } else if (transType === "slideleft") {
          activeWrap.style.opacity = String(fadeAlpha);
          standbyWrap.style.opacity = "1";
          activeWrap.style.transform = `translateX(${-p * 100}%)`;
          standbyWrap.style.transform = `translateX(${(1 - p) * 100}%)`;
          activeWrap.style.clipPath = "";
          standbyWrap.style.clipPath = "";
        } else {
          activeWrap.style.opacity = String(fadeAlpha);
          standbyWrap.style.opacity = String(p);
          activeWrap.style.clipPath = "";
          standbyWrap.style.clipPath = "";
          activeWrap.style.transform = "";
          standbyWrap.style.transform = "";
        }
      } else {
        activeWrap.style.opacity = String(fadeAlpha);
        activeWrap.style.clipPath = "";
        activeWrap.style.transform = "";
        activeWrap.style.zIndex = "2";
        if (!isImageSeg && v) {
          v.muted = outBaseVol * fadeAlpha <= 0;
          v.volume = clamp(outBaseVol * fadeAlpha, 0, 1);
        }
      }

      const finishedSegment =
        isImageSeg
          ? atEndOfRaw
          : atEndOfRaw && (curSeg.direction !== "boomerang" || boomerangPassRef.current === 1);

      if (finishedSegment) {
        if (safeIndex + 1 < segments.length && nextSeg) {
          const promotedDeck = sDeck;
          if (v && !v.paused) v.pause();
          resetDeckVisuals(activeWrap, false);
          resetDeckVisuals(standbyWrap, true);
          boomerangPassRef.current = 0;
          imgElapsedRef.current = 0;
          lastTickMsRef.current = performance.now();
          activeDeckRef.current = promotedDeck;
          setActiveDeck(promotedDeck);
          setSegIndex(safeIndex + 1);

          if (nextSeg.mediaKind !== "image" && standby) {
            standby.playbackRate = clamp(nextSeg.speed || 1, 0.25, 4);
            const nextVol = segBaseVol(nextSeg);
            standby.muted = nextVol <= 0;
            standby.volume = nextVol;
            if (!standbyStartedRef.current && standby.readyState >= 1) {
              if (Math.abs(standby.currentTime - nextSeg.startS) > 0.05) {
                standby.currentTime = nextSeg.startS;
              }
            }
            if (standby.paused) {
              void standby.play().catch(() => {});
            }
          }
          standbyStartedRef.current = false;
          return;
        }
        if (loopSequence && segments.length > 0) {
          jumpToSegmentLocal(0, segments[0].mediaKind === "image" ? 0 : segments[0].startS, true, 0);
          return;
        }
        wantPlayingRef.current = false;
        if (v && !v.paused) {
          v.pause();
          v.currentTime = curSeg.endS;
        }
        extAudioRef.current?.pause();
        setPlaying(false);
        setGlobalTime(totalDuration);
        return;
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [
    active,
    playing,
    curSeg,
    nextSeg,
    curOffset,
    safeIndex,
    segments,
    loopSequence,
    totalDuration,
    getDeckEl,
    getWrapEl,
    getImgEl,
    segBaseVol,
    jumpToSegmentLocal,
    syncExternalAudio,
  ]);

  // Spacebar shortcut for play/pause when Sequence Preview is active
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (isEditableTarget(e.target)) return;
      if (e.key === " ") {
        e.preventDefault();
        togglePlay();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, togglePlay]);

  function handleDeckReady(deckIdx: 0 | 1, v: HTMLVideoElement) {
    const pending = pendingSeekRef.current[deckIdx];
    const isAct = deckIdx === activeDeckRef.current;
    const targetSeg = isAct ? curSeg : nextSeg;
    if (!targetSeg || targetSeg.mediaKind === "image") return;
    const vol = segBaseVol(targetSeg);
    v.muted = vol <= 0;
    v.volume = vol;
    v.playbackRate = clamp(targetSeg.speed || 1, 0.25, 4);
    if (pending !== null) {
      pendingSeekRef.current[deckIdx] = null;
      if (Math.abs(v.currentTime - pending) > 0.02) {
        v.currentTime = pending;
      }
    }
    if (isAct && wantPlayingRef.current && v.paused) {
      void v.play().catch(() => {});
    }
  }

  function scrubToClientX(clientX: number) {
    const el = scrubTrackRef.current;
    if (!el || totalDuration <= 0 || segments.length === 0) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = clamp((clientX - rect.left) / rect.width, 0, 1);
    const targetGlobal = ratio * totalDuration;

    let targetIdx = segments.length - 1;
    for (let i = 0; i < offsets.length; i++) {
      if (targetGlobal <= offsets[i].endGlobal || i === offsets.length - 1) {
        targetIdx = i;
        break;
      }
    }
    const seg = segments[targetIdx];
    const off = offsets[targetIdx];
    const elapsedEff = clamp(targetGlobal - off.startGlobal, 0, off.effDur);
    if (seg.mediaKind === "image") {
      jumpToSegmentLocal(targetIdx, elapsedEff, wantPlayingRef.current || playing, 0);
      return;
    }

    const rawElapsed = elapsedEff * clamp(seg.speed || 1, 0.25, 4);
    let pass: 0 | 1 = 0;
    let localTime = seg.startS + rawElapsed;
    if (seg.direction === "boomerang" && rawElapsed > off.rawDur) {
      pass = 1;
      localTime = seg.startS + (rawElapsed - off.rawDur);
    }

    jumpToSegmentLocal(targetIdx, localTime, wantPlayingRef.current || playing, pass);
  }

  if (!curSeg) return null;

  const playheadPct = totalDuration > 0 ? clamp((globalTime / totalDuration) * 100, 0, 100) : 0;
  const deck0Seg = activeDeck === 0 ? curSeg : nextSeg;
  const deck1Seg = activeDeck === 1 ? curSeg : nextSeg;
  const activeText = curSeg.textOverlay?.text.trim() ? curSeg.textOverlay : null;

  return (
    <div className="flex flex-col gap-3 p-4">
      {effectiveAudioTrack && (
        <audio ref={extAudioRef} src={effectiveAudioTrack.url} preload="auto" className="hidden" />
      )}

      {/* Dual-Deck Stage */}
      <div className="relative flex aspect-video max-h-[42vh] w-full items-center justify-center overflow-hidden rounded-xl border border-border bg-black">
        <div ref={deck0WrapRef} onClick={togglePlay} className="absolute inset-0 cursor-pointer overflow-hidden">
          {deck0Seg?.mediaKind === "image" && (
            <img
              ref={img0Ref}
              src={deck0Seg.source.url}
              alt=""
              draggable={false}
              className={clsx(
                "h-full w-full select-none transition-none",
                fitMode === "cover" ? "object-cover" : "object-contain"
              )}
            />
          )}
          <video
            ref={deck0Ref}
            src={deck0Seg?.mediaKind === "image" ? undefined : deck0Seg?.source.url}
            preload="auto"
            playsInline
            onLoadedMetadata={(e) => handleDeckReady(0, e.currentTarget)}
            onCanPlay={(e) => {
              if (
                pendingSeekRef.current[0] !== null ||
                (activeDeck === 0 && wantPlayingRef.current && e.currentTarget.paused)
              ) {
                handleDeckReady(0, e.currentTarget);
              }
            }}
            onPlay={() => {
              if (activeDeckRef.current === 0) setPlaying(true);
            }}
            onPause={() => {
              if (activeDeckRef.current === 0 && !wantPlayingRef.current) {
                setPlaying(false);
              }
            }}
            className={clsx(
              "h-full w-full",
              deck0Seg?.mediaKind === "image" && "hidden",
              fitMode === "cover" ? "object-cover" : "object-contain"
            )}
          />
        </div>

        <div ref={deck1WrapRef} onClick={togglePlay} className="absolute inset-0 cursor-pointer overflow-hidden">
          {deck1Seg?.mediaKind === "image" && (
            <img
              ref={img1Ref}
              src={deck1Seg.source.url}
              alt=""
              draggable={false}
              className={clsx(
                "h-full w-full select-none transition-none",
                fitMode === "cover" ? "object-cover" : "object-contain"
              )}
            />
          )}
          <video
            ref={deck1Ref}
            src={deck1Seg?.mediaKind === "image" ? undefined : deck1Seg?.source.url}
            preload="auto"
            playsInline
            onLoadedMetadata={(e) => handleDeckReady(1, e.currentTarget)}
            onCanPlay={(e) => {
              if (
                pendingSeekRef.current[1] !== null ||
                (activeDeck === 1 && wantPlayingRef.current && e.currentTarget.paused)
              ) {
                handleDeckReady(1, e.currentTarget);
              }
            }}
            onPlay={() => {
              if (activeDeckRef.current === 1) setPlaying(true);
            }}
            onPause={() => {
              if (activeDeckRef.current === 1 && !wantPlayingRef.current) {
                setPlaying(false);
              }
            }}
            className={clsx(
              "h-full w-full",
              deck1Seg?.mediaKind === "image" && "hidden",
              fitMode === "cover" ? "object-cover" : "object-contain"
            )}
          />
        </div>

        {/* Live Text / Caption Overlay Preview */}
        {activeText && (
          <div
            className={clsx(
              "pointer-events-none absolute inset-x-4 z-10 flex justify-center",
              activeText.position === "top"
                ? "top-8"
                : activeText.position === "center"
                ? "top-1/2 -translate-y-1/2"
                : "bottom-4"
            )}
          >
            <div
              style={{
                color: activeText.color || "#ffffff",
                backgroundColor: `rgba(0, 0, 0, ${clamp(activeText.bgOpacity ?? 0.55, 0, 1)})`,
                fontSize: `${Math.max(12, Math.round((activeText.fontSize || 36) * 0.45))}px`,
              }}
              className="max-w-[90%] whitespace-pre-wrap rounded-md px-3 py-1 text-center font-semibold leading-snug shadow-sm"
            >
              {activeText.text}
            </div>
          </div>
        )}

        {/* Active segment overlay badge */}
        <div className="pointer-events-none absolute left-3 top-3 z-10 flex items-center gap-2 rounded-lg border border-white/15 bg-black/70 px-2.5 py-1 text-[10.5px] text-white backdrop-blur-sm">
          <span className="font-semibold text-accent-hover">
            {format(t.editorSequenceSegmentCounter, safeIndex + 1, segments.length)}
          </span>
          <span className="max-w-[220px] truncate font-mono text-white/85">
            {curSeg.source.filename}
          </span>
          {curSeg.mediaKind === "image" && (
            <span className="rounded bg-purple-500/40 px-1.5 py-0.5 font-mono text-[9.5px] text-white">
              {t.editorImageBadge}
            </span>
          )}
          {Math.abs(curSeg.speed - 1) > 0.01 && (
            <span className="rounded bg-accent/40 px-1.5 py-0.5 font-mono text-[9.5px] text-white">
              {curSeg.speed.toFixed(2)}x
            </span>
          )}
        </div>

        {/* Non-blocking notices for browser preview approximations */}
        {(curSeg.direction !== "normal" || (!previewMuted && includeAudio && !curSeg.mute && curSeg.volume > 1.02)) && (
          <div className="pointer-events-none absolute right-3 top-3 z-10 flex flex-col items-end gap-1">
            {curSeg.direction !== "normal" && (
              <div className="inline-flex items-center gap-1 rounded-lg border border-amber-400/40 bg-black/75 px-2 py-0.5 text-[10px] text-amber-200 backdrop-blur-sm">
                <AlertTriangle size={11} />
                <span>{t.editorPreviewReverseNotice}</span>
              </div>
            )}
            {!previewMuted && includeAudio && !curSeg.mute && curSeg.volume > 1.02 && (
              <div className="inline-flex items-center gap-1 rounded-lg border border-sky-400/40 bg-black/75 px-2 py-0.5 text-[10px] text-sky-200 backdrop-blur-sm">
                <span>
                  {Math.round(curSeg.volume * 100)}% — {t.editorPreviewVolBoostNotice}
                </span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Unified Multi-Segment Scrub Bar */}
      <div className="select-none space-y-1.5">
        <div
          ref={scrubTrackRef}
          onPointerDown={(e) => {
            e.preventDefault();
            e.currentTarget.setPointerCapture?.(e.pointerId);
            setScrubbing(true);
            scrubToClientX(e.clientX);
          }}
          onPointerMove={(e) => {
            if (!scrubbing) return;
            scrubToClientX(e.clientX);
          }}
          onPointerUp={(e) => {
            if (!scrubbing) return;
            try {
              e.currentTarget.releasePointerCapture?.(e.pointerId);
            } catch {
              /* ignore */
            }
            setScrubbing(false);
          }}
          onPointerCancel={() => setScrubbing(false)}
          className="relative flex h-9 cursor-pointer touch-none overflow-hidden rounded-lg border border-border bg-bg-elev/90"
        >
          {segments.map((seg, idx) => {
            const pct =
              totalEffSum > 0 ? (offsets[idx].effDur / totalEffSum) * 100 : 100 / segments.length;
            const isCur = idx === safeIndex;
            const hasTr = offsets[idx].transOutDur >= 0.05;
            return (
              <div
                key={seg.id}
                style={{ width: `${pct}%` }}
                className={clsx(
                  "relative flex h-full items-center justify-center border-r border-border/80 px-1 font-mono text-[10px] last:border-r-0",
                  isCur
                    ? "bg-accent/25 text-accent-hover"
                    : idx % 2 === 0
                    ? "bg-panel/70 text-faint"
                    : "bg-bg-elev/70 text-faint"
                )}
              >
                <span className="truncate font-semibold">#{idx + 1}</span>
                {hasTr && (
                  <span
                    title={offsets[idx].transOutType}
                    className="absolute right-0 top-0 bottom-0 flex w-3 items-center justify-center bg-accent/35 text-accent-hover"
                  >
                    <Blend size={8} />
                  </span>
                )}
              </div>
            );
          })}

          {/* Global playhead needle */}
          <div
            style={{ left: `${playheadPct}%` }}
            className="pointer-events-none absolute inset-y-0 z-10 w-0.5 -translate-x-1/2 bg-white shadow-[0_0_8px_rgba(255,255,255,0.9)]"
          >
            <div className="mx-auto -mt-1 h-2.5 w-2.5 -translate-x-[4px] rotate-45 rounded-[2px] bg-white" />
          </div>
        </div>

        <div className="flex items-center justify-between font-mono text-[10px] tabular-nums text-faint">
          <span>00:00.00</span>
          <span className="text-muted">
            {formatTimecode(globalTime)} / {formatTimecode(totalDuration)}
          </span>
          <span>{formatTimecode(totalDuration)}</span>
        </div>
      </div>

      {/* Sequence Transport Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-panel/70 px-3 py-2.5">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() =>
              jumpToSegmentLocal(0, segments[0].mediaKind === "image" ? 0 : segments[0].startS, playing, 0)
            }
            title={t.editorSequenceRestart}
            className="rounded-lg border border-border bg-bg-elev p-1.5 text-muted transition-colors hover:border-accent/50 hover:text-text"
          >
            <SkipBack size={14} />
          </button>
          <button
            type="button"
            disabled={safeIndex === 0}
            onClick={() => {
              const prevIdx = Math.max(0, safeIndex - 1);
              const prevSeg = segments[prevIdx];
              jumpToSegmentLocal(prevIdx, prevSeg.mediaKind === "image" ? 0 : prevSeg.startS, playing, 0);
            }}
            title={t.editorSequencePrev}
            className="rounded-lg border border-border bg-bg-elev p-1.5 text-muted transition-colors hover:border-accent/50 hover:text-text disabled:opacity-35"
          >
            <StepBack size={14} />
          </button>
          <button
            type="button"
            onClick={togglePlay}
            className="inline-flex items-center gap-1.5 rounded-lg border border-accent/60 bg-accent/20 px-3.5 py-1.5 text-[11px] font-semibold text-accent-hover transition-colors hover:bg-accent/30"
          >
            {playing ? <Pause size={13} /> : <Play size={13} />}
            <span>{playing ? "Pause" : "Play"}</span>
          </button>
          <button
            type="button"
            disabled={safeIndex >= segments.length - 1}
            onClick={() => {
              const nextIdx = Math.min(segments.length - 1, safeIndex + 1);
              const ns = segments[nextIdx];
              jumpToSegmentLocal(nextIdx, ns.mediaKind === "image" ? 0 : ns.startS, playing, 0);
            }}
            title={t.editorSequenceNext}
            className="rounded-lg border border-border bg-bg-elev p-1.5 text-muted transition-colors hover:border-accent/50 hover:text-text disabled:opacity-35"
          >
            <StepForward size={14} />
          </button>

          <button
            type="button"
            onClick={() => setLoopSequence((v) => !v)}
            aria-pressed={loopSequence}
            title={t.editorSequenceLoop}
            className={clsx(
              "ml-1 inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-colors",
              loopSequence
                ? "border-accent/60 bg-accent/18 text-accent-hover"
                : "border-border bg-bg-elev text-muted hover:text-text"
            )}
          >
            <Repeat size={12} />
            <span className="hidden sm:inline">{t.editorSequenceLoop}</span>
          </button>

          <button
            type="button"
            onClick={() => setPreviewMuted((v) => !v)}
            aria-pressed={previewMuted}
            title={t.editorMuteSegment}
            className={clsx(
              "rounded-lg border p-1.5 transition-colors",
              previewMuted
                ? "border-amber-400/60 bg-amber-400/15 text-amber-300"
                : "border-border bg-bg-elev text-muted hover:text-text"
            )}
          >
            {previewMuted ? <VolumeX size={14} /> : <Volume2 size={14} />}
          </button>

          {onSplitSegment && curSeg.mediaKind !== "image" && (
            <button
              type="button"
              disabled={!(localTime > curSeg.startS + 0.1 && localTime < curSeg.endS - 0.1)}
              onClick={() => {
                const v = getDeckEl(activeDeckRef.current);
                if (v && !v.paused) {
                  wantPlayingRef.current = false;
                  v.pause();
                }
                extAudioRef.current?.pause();
                const live = clamp(
                  v?.currentTime ?? localTime,
                  curSeg.startS,
                  curSeg.endS
                );
                if (live > curSeg.startS + 0.1 && live < curSeg.endS - 0.1) {
                  onSplitSegment(curSeg.id, Number(live.toFixed(3)));
                }
              }}
              title={t.editorSplitHint}
              className="inline-flex items-center gap-1 rounded-lg border border-border bg-bg-elev px-2.5 py-1.5 text-[11px] font-medium text-muted transition-colors hover:border-accent/50 hover:text-text disabled:opacity-35"
            >
              <ScissorsLineDashed size={12} />
              <span className="hidden sm:inline">{t.editorSplitAtPlayhead}</span>
            </button>
          )}

          {onCaptureFrame && curSeg.mediaKind !== "image" && (
            <FrameCaptureMenu
              busy={capturingFrame}
              canUseInWorkflow={canUseImageInWorkflow}
              onCapture={(action) => {
                const v = getDeckEl(activeDeckRef.current);
                if (v && !v.paused) {
                  wantPlayingRef.current = false;
                  v.pause();
                }
                extAudioRef.current?.pause();
                const live = clamp(
                  v?.currentTime ?? localTime,
                  curSeg.startS,
                  curSeg.endS
                );
                onCaptureFrame(
                  { source: curSeg.source, timeS: Number(live.toFixed(3)) },
                  action
                );
              }}
            />
          )}
        </div>

        <div className="flex items-center gap-2 font-mono text-[10.5px] text-muted">
          <span>
            {format(t.editorSequenceSegmentCounter, safeIndex + 1, segments.length)}
          </span>
          <span className="rounded border border-border bg-bg px-2 py-0.5 tabular-nums">
            {formatTimecode(globalTime)} / {formatTimecode(totalDuration)}
          </span>
        </div>
      </div>
    </div>
  );
}
