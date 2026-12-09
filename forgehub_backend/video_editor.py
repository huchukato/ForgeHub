"""Local FFmpeg-powered video probing, trimming, and joining service."""

from __future__ import annotations

import collections
import hashlib
import json
import re
import shutil
import subprocess
import threading
import time
import urllib.parse
import uuid
from pathlib import Path
from typing import Any, Literal

from PIL import Image

from forgehub_backend.config import SETTINGS
from forgehub_backend.files import (
    PROJECT_SUFFIX,
    VIDEO_THUMB_EXTS,
    _ffmpeg_bin,
    _ffprobe_bin,
    _safe_filename,
    finalize_output_file,
    find_project_path_for,
    output_path,
    prepare_temp_output,
    project_path_for,
    thumb_url,
)
from forgehub_backend.models import (
    EditorAudioTrack,
    EditorCapabilitiesResponse,
    EditorExportSettingsPayload,
    EditorProjectLoadResponse,
    EditorProjectPayload,
    EditorProjectSummary,
    LibraryItem,
    OutputFile,
    VideoEditSegment,
    VideoExtractFrameRequest,
    VideoExtractFrameResponse,
    VideoRef,
    VideoRenderRequest,
    VideoRenderStatus,
    VideoTextOverlay,
)

_RENDER_TTL_SECONDS = 2 * 3600
_QUALITY_CRF_MP4 = {"high": "18", "balanced": "21", "compact": "26"}
_QUALITY_CRF_WEBM = {"high": "24", "balanced": "30", "compact": "35"}
_QUALITY_WEBP = {"high": "85", "balanced": "75", "compact": "60"}
_MIN_SEGMENT_DURATION_S = 0.05
_MIN_TRANSITION_DURATION_S = 0.05
_MAX_REVERSE_RAW_DURATION_S = 30.0
_VALID_TRANSITIONS = {
    "none",
    "fade",
    "fadeblack",
    "wipeleft",
    "wiperight",
    "slideleft",
    "dissolve",
}
_IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".bmp"}
_AUDIO_EXTS = {".mp3", ".wav", ".ogg", ".flac", ".m4a", ".aac"}

_HW_LOCK = threading.Lock()
_HW_CACHE: list[str] | None = None
_HW_CODEC_MAP = {
    "nvenc": "h264_nvenc",
    "amf": "h264_amf",
    "qsv": "h264_qsv",
    "vaapi": "h264_vaapi",
}


def detect_hw_encoders() -> list[str]:
    """Probe and cache working hardware H.264 encoders (nvenc/amf/qsv/vaapi)."""
    global _HW_CACHE
    with _HW_LOCK:
        if _HW_CACHE is not None:
            return list(_HW_CACHE)

    ff = _ffmpeg_bin()
    available: list[str] = []
    try:
        listed = subprocess.run(
            [ff, "-hide_banner", "-encoders"],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=10,
        )
        text = (listed.stdout or "") + "\n" + (listed.stderr or "")
        for short_name, codec_name in _HW_CODEC_MAP.items():
            if not re.search(rf"\b{codec_name}\b", text):
                continue
            try:
                smoke = subprocess.run(
                    [
                        ff,
                        "-y",
                        "-hide_banner",
                        "-loglevel",
                        "error",
                        "-f",
                        "lavfi",
                        "-i",
                        "color=black:s=256x256:r=24:d=0.1",
                        "-frames:v",
                        "1",
                        "-c:v",
                        codec_name,
                        "-f",
                        "null",
                        "-",
                    ],
                    capture_output=True,
                    text=True,
                    timeout=6,
                )
                if smoke.returncode == 0:
                    available.append(short_name)
            except Exception:
                pass
    except Exception:
        pass

    with _HW_LOCK:
        _HW_CACHE = list(available)
    return available


def _find_system_font() -> Path | None:
    candidates = [
        Path("C:/Windows/Fonts/arial.ttf"),
        Path("C:/Windows/Fonts/segoeui.ttf"),
        Path("C:/Windows/Fonts/calibri.ttf"),
        Path("/System/Library/Fonts/Supplemental/Arial.ttf"),
        Path("/Library/Fonts/Arial.ttf"),
        Path("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"),
        Path("/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf"),
    ]
    for p in candidates:
        try:
            if p.is_file():
                return p
        except OSError:
            pass
    return None


def _escape_ff_filter_path(path: Path) -> str:
    return (
        str(path.resolve())
        .replace("\\", "/")
        .replace(":", "\\:")
        .replace("'", "\\'")
    )


def _segment_effective_duration(raw_dur_s: float, speed: float = 1.0, direction: str = "normal") -> float:
    spd = max(0.25, min(4.0, float(speed or 1.0)))
    mult = 2.0 if direction == "boomerang" else 1.0
    return max(_MIN_SEGMENT_DURATION_S, (max(0.0, float(raw_dur_s)) * mult) / spd)


def _clamp_transition_duration(
    requested_s: float,
    t_type: str,
    left_eff_dur: float,
    right_eff_dur: float,
) -> tuple[str, float]:
    if t_type == "none" or t_type not in _VALID_TRANSITIONS or requested_s < _MIN_TRANSITION_DURATION_S:
        return "none", 0.0
    d = min(float(requested_s), left_eff_dur * 0.45, right_eff_dur * 0.45)
    if d < _MIN_TRANSITION_DURATION_S:
        return "none", 0.0
    return t_type, round(d, 4)


def _atempo_filters(speed: float) -> list[str]:
    filters: list[str] = []
    rem = max(0.25, min(4.0, float(speed or 1.0)))
    while rem > 2.0 + 1e-6:
        filters.append("atempo=2.0")
        rem /= 2.0
    while rem < 0.5 - 1e-6:
        filters.append("atempo=0.5")
        rem /= 0.5
    if abs(rem - 1.0) > 1e-4:
        filters.append(f"atempo={rem:.6f}")
    return filters


def _has_real_executable(cmd: str) -> bool:
    if not cmd:
        return False
    p = Path(cmd)
    if p.is_file():
        return True
    return shutil.which(cmd) is not None


def _parse_fps(raw: str | None) -> float:
    if not raw or raw in ("0/0", "N/A"):
        return 0.0
    if "/" in raw:
        parts = raw.split("/", 1)
        try:
            num = float(parts[0])
            den = float(parts[1])
            return round(num / den, 3) if den > 0 else 0.0
        except (ValueError, ZeroDivisionError):
            return 0.0
    try:
        return round(float(raw), 3)
    except ValueError:
        return 0.0


def _probe_with_ffprobe(path: Path) -> dict[str, Any] | None:
    exe = _ffprobe_bin()
    if not _has_real_executable(exe):
        return None
    try:
        proc = subprocess.run(
            [
                exe,
                "-v",
                "quiet",
                "-print_format",
                "json",
                "-show_format",
                "-show_streams",
                str(path),
            ],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=20,
        )
    except Exception:
        return None
    if proc.returncode != 0 or not proc.stdout:
        return None
    try:
        data = json.loads(proc.stdout)
    except Exception:
        return None

    streams = data.get("streams") or []
    fmt = data.get("format") or {}
    v_stream = next((s for s in streams if isinstance(s, dict) and s.get("codec_type") == "video"), None)
    a_stream = next((s for s in streams if isinstance(s, dict) and s.get("codec_type") == "audio"), None)
    if not v_stream:
        return None

    duration_s = 0.0
    for cand in (fmt.get("duration"), v_stream.get("duration")):
        if cand is not None:
            try:
                val = float(cand)
                if val > 0:
                    duration_s = val
                    break
            except (TypeError, ValueError):
                pass

    width = int(v_stream.get("width") or 0)
    height = int(v_stream.get("height") or 0)
    fps = _parse_fps(v_stream.get("avg_frame_rate")) or _parse_fps(v_stream.get("r_frame_rate"))
    video_codec = str(v_stream.get("codec_name") or "")

    has_audio = a_stream is not None
    audio_codec = str(a_stream.get("codec_name") or "") if a_stream else ""
    sample_rate = 0
    if a_stream and a_stream.get("sample_rate"):
        try:
            sample_rate = int(a_stream["sample_rate"])
        except (TypeError, ValueError):
            sample_rate = 0

    return {
        "duration_s": round(duration_s, 3),
        "width": width,
        "height": height,
        "fps": fps,
        "video_codec": video_codec,
        "has_audio": has_audio,
        "audio_codec": audio_codec,
        "sample_rate": sample_rate,
    }


def _probe_with_ffmpeg_stderr(path: Path) -> dict[str, Any] | None:
    """Fallback metadata probe using `ffmpeg -hide_banner -i` (portable builds lack ffprobe)."""
    exe = _ffmpeg_bin()
    try:
        proc = subprocess.run(
            [exe, "-hide_banner", "-i", str(path)],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=20,
        )
    except Exception:
        return None

    text = (proc.stderr or "") + "\n" + (proc.stdout or "")
    if not text.strip():
        return None

    duration_s = 0.0
    dm = re.search(r"Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)", text)
    if dm:
        duration_s = int(dm.group(1)) * 3600 + int(dm.group(2)) * 60 + float(dm.group(3))

    vm = re.search(r"Stream\s+#\d+:\d+.*?Video:\s*(.+)", text)
    if not vm:
        return None
    vline = vm.group(1)

    codec_m = re.match(r"([a-zA-Z0-9_]+)", vline.strip())
    video_codec = codec_m.group(1).lower() if codec_m else ""

    dim_m = re.search(r"(?:^|,\s*)(\d{2,5})x(\d{2,5})(?:\s|,|$|\[)", vline)
    width = int(dim_m.group(1)) if dim_m else 0
    height = int(dim_m.group(2)) if dim_m else 0

    fps_m = re.search(r"(\d+(?:\.\d+)?)\s*(?:fps|tbr)\b", vline)
    fps = round(float(fps_m.group(1)), 3) if fps_m else 0.0

    am = re.search(r"Stream\s+#\d+:\d+.*?Audio:\s*(.+)", text)
    has_audio = am is not None
    audio_codec = ""
    sample_rate = 0
    if am:
        aline = am.group(1)
        ac_m = re.match(r"([a-zA-Z0-9_]+)", aline.strip())
        audio_codec = ac_m.group(1).lower() if ac_m else ""
        sr_m = re.search(r"(\d+)\s*Hz", aline)
        if sr_m:
            sample_rate = int(sr_m.group(1))

    return {
        "duration_s": round(duration_s, 3),
        "width": width,
        "height": height,
        "fps": fps,
        "video_codec": video_codec,
        "has_audio": has_audio,
        "audio_codec": audio_codec,
        "sample_rate": sample_rate,
    }


def _probe_audio_stderr(path: Path) -> dict[str, Any] | None:
    exe = _ffmpeg_bin()
    try:
        proc = subprocess.run(
            [exe, "-hide_banner", "-i", str(path)],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=20,
        )
    except Exception:
        return None

    text = (proc.stderr or "") + "\n" + (proc.stdout or "")
    if not text.strip():
        return None
    am = re.search(r"Stream\s+#\d+:\d+.*?Audio:\s*(.+)", text)
    if not am:
        return None

    duration_s = 0.0
    dm = re.search(r"Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)", text)
    if dm:
        duration_s = int(dm.group(1)) * 3600 + int(dm.group(2)) * 60 + float(dm.group(3))

    aline = am.group(1)
    ac_m = re.match(r"([a-zA-Z0-9_]+)", aline.strip())
    audio_codec = ac_m.group(1).lower() if ac_m else ""
    sample_rate = 0
    sr_m = re.search(r"(\d+)\s*Hz", aline)
    if sr_m:
        sample_rate = int(sr_m.group(1))
    return {
        "duration_s": round(duration_s, 3),
        "has_audio": True,
        "audio_codec": audio_codec,
        "sample_rate": sample_rate,
    }


def probe_audio(
    path: Path,
    *,
    filename: str = "",
    subfolder: str = "",
    file_type: Literal["output", "input"] = "output",
) -> dict[str, Any]:
    fname = filename or path.name
    base_info: dict[str, Any] = {
        "filename": fname,
        "subfolder": subfolder,
        "file_type": file_type,
        "media_type": "audio",
        "duration_s": 0.0,
        "width": 0,
        "height": 0,
        "fps": 0.0,
        "video_codec": "",
        "has_audio": False,
        "audio_codec": "",
        "sample_rate": 0,
        "size_bytes": 0,
        "error": None,
    }
    if not path.is_file():
        base_info["error"] = f"Audio not found: {fname}"
        return base_info
    try:
        base_info["size_bytes"] = int(path.stat().st_size)
    except OSError:
        base_info["size_bytes"] = 0

    parsed = None
    ffp = _ffprobe_bin()
    if _has_real_executable(ffp):
        try:
            proc = subprocess.run(
                [ffp, "-v", "quiet", "-print_format", "json", "-show_format", "-show_streams", str(path)],
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
                timeout=20,
            )
            if proc.returncode == 0 and proc.stdout:
                data = json.loads(proc.stdout)
                a_stream = next(
                    (s for s in (data.get("streams") or []) if isinstance(s, dict) and s.get("codec_type") == "audio"),
                    None,
                )
                if a_stream:
                    dur = 0.0
                    for cand in ((data.get("format") or {}).get("duration"), a_stream.get("duration")):
                        if cand is not None:
                            try:
                                val = float(cand)
                                if val > 0:
                                    dur = val
                                    break
                            except (TypeError, ValueError):
                                pass
                    parsed = {
                        "duration_s": round(dur, 3),
                        "has_audio": True,
                        "audio_codec": str(a_stream.get("codec_name") or ""),
                        "sample_rate": int(a_stream.get("sample_rate") or 0),
                    }
        except Exception:
            parsed = None

    if parsed is None:
        parsed = _probe_audio_stderr(path)
    if not parsed or parsed.get("duration_s", 0.0) <= 0.0:
        base_info["error"] = f"Unable to inspect audio metadata for {fname}"
        return base_info

    base_info.update(parsed)
    return base_info


def probe_video(
    path: Path,
    *,
    filename: str = "",
    subfolder: str = "",
    file_type: Literal["output", "input"] = "output",
) -> dict[str, Any]:
    """Probe technical metadata of a video, image, or audio file."""
    fname = filename or path.name
    ext = path.suffix.lower()
    if ext in _AUDIO_EXTS:
        return probe_audio(path, filename=fname, subfolder=subfolder, file_type=file_type)

    base_info: dict[str, Any] = {
        "filename": fname,
        "subfolder": subfolder,
        "file_type": file_type,
        "media_type": "image" if ext in _IMAGE_EXTS else "video",
        "duration_s": 0.0,
        "width": 0,
        "height": 0,
        "fps": 0.0,
        "video_codec": "",
        "has_audio": False,
        "audio_codec": "",
        "sample_rate": 0,
        "size_bytes": 0,
        "error": None,
    }
    if not path.is_file():
        base_info["error"] = f"Output not found: {fname}"
        return base_info

    try:
        base_info["size_bytes"] = int(path.stat().st_size)
    except OSError:
        base_info["size_bytes"] = 0

    if ext in _IMAGE_EXTS:
        try:
            with Image.open(path) as img:
                w, h = img.size
            base_info["width"] = int(w)
            base_info["height"] = int(h)
            base_info["duration_s"] = 3.0
            base_info["video_codec"] = ext.lstrip(".")
            return base_info
        except Exception:
            base_info["error"] = f"Unable to inspect image metadata for {fname}"
            return base_info

    parsed = _probe_with_ffprobe(path) or _probe_with_ffmpeg_stderr(path)
    if not parsed or parsed.get("width", 0) <= 0 or parsed.get("height", 0) <= 0 or parsed.get("duration_s", 0.0) <= 0.0:
        base_info["error"] = f"Unable to inspect video metadata for {fname}"
        return base_info

    base_info.update(parsed)
    return base_info


def _sanitize_subfolder(raw: str) -> str:
    cleaned = (raw or "").replace("\\", "/").strip().strip("/")
    if not cleaned:
        return ""
    if cleaned.startswith("/") or ":" in cleaned.split("/", 1)[0]:
        raise ValueError("Invalid subfolder path")
    parts: list[str] = []
    for part in cleaned.split("/"):
        seg = part.strip()
        if not seg or seg == ".":
            continue
        if seg == "..":
            raise ValueError("Subfolder cannot contain '..'")
        safe = _safe_filename(seg).strip(".")
        if not safe:
            raise ValueError("Invalid subfolder name")
        parts.append(safe)
    return "/".join(parts)


def _sanitize_output_name(raw: str, fmt: str) -> str:
    cleaned = (raw or "").strip()
    if "/" in cleaned or "\\" in cleaned or ".." in cleaned:
        raise ValueError("Output filename cannot contain path separators")
    ext = f".{fmt}"
    if not cleaned:
        return f"edited_{time.strftime('%Y%m%d_%H%M%S')}{ext}"
    for known in (".mp4", ".webm", ".mov", ".mkv", ".gif", ".webp"):
        if cleaned.lower().endswith(known):
            cleaned = cleaned[: -len(known)]
            break
    stem = _safe_filename(cleaned).strip(".")
    if not stem:
        stem = f"edited_{time.strftime('%Y%m%d_%H%M%S')}"
    return f"{stem}{ext}"


def _even(val: float | int) -> int:
    return max(2, int(round(float(val) / 2.0)) * 2)


def _fit_bounds(src_w: int, src_h: int, max_long: int, max_short: int) -> tuple[int, int]:
    if src_w <= 0 or src_h <= 0:
        return _even(max_long), _even(max_short)
    if src_w > src_h:
        bw, bh = max_long, max_short
    elif src_h > src_w:
        bw, bh = max_short, max_long
    else:
        bw, bh = max_short, max_short
    scale = min(bw / src_w, bh / src_h)
    return _even(src_w * scale), _even(src_h * scale)


def _resolve_target_dimensions(
    probes: list[dict[str, Any]],
    preset: str,
) -> tuple[int, int]:
    w0 = int(probes[0]["width"])
    h0 = int(probes[0]["height"])
    if preset == "first":
        return _even(w0), _even(h0)
    if preset == "1080p":
        return _fit_bounds(w0, h0, 1920, 1080)
    if preset == "720p":
        return _fit_bounds(w0, h0, 1280, 720)
    # "auto": exact if single clip, or max bounding box across clips
    if len(probes) == 1:
        return _even(w0), _even(h0)
    max_w = max(int(p["width"]) for p in probes)
    max_h = max(int(p["height"]) for p in probes)
    return _even(max_w), _even(max_h)


def _check_stream_copy_compatible(
    resolved: list[tuple[VideoEditSegment, Path, dict[str, Any]]],
    req: VideoRenderRequest,
) -> tuple[bool, str | None]:
    if req.format in ("gif", "webp"):
        return False, "Animated GIF/WebP export requires re-encoding."
    if req.audio_track is not None:
        return False, "External audio track requires normalized re-encode."

    for idx, (seg, path, _) in enumerate(resolved):
        has_trans = (
            idx < len(resolved) - 1
            and seg.transition_out is not None
            and seg.transition_out.type != "none"
            and seg.transition_out.duration_s >= _MIN_TRANSITION_DURATION_S
        )
        has_text = bool(seg.text_overlay and seg.text_overlay.text.strip())
        is_img = seg.media_kind == "image" or path.suffix.lower() in _IMAGE_EXTS
        if (
            is_img
            or (seg.ken_burns or "none") != "none"
            or has_text
            or abs(float(seg.speed or 1.0) - 1.0) > 1e-3
            or (seg.direction or "normal") != "normal"
            or abs(float(seg.volume if seg.volume is not None else 1.0) - 1.0) > 1e-3
            or float(seg.fade_in_s or 0.0) > 1e-3
            or float(seg.fade_out_s or 0.0) > 1e-3
            or has_trans
        ):
            return (
                False,
                "Images, captions, speed, reverse/boomerang, volume, fade, audio track, or transitions require normalized re-encode.",
            )

    expected_ext = f".{req.format}"
    if any(path.suffix.lower() != expected_ext for _, path, _ in resolved):
        return False, "Source clips do not all match target container format; using normalized re-encode."

    first_p = resolved[0][2]
    vcodec0 = first_p["video_codec"]
    w0, h0 = first_p["width"], first_p["height"]
    eff_audio0 = bool(req.include_audio and first_p["has_audio"] and not resolved[0][0].mute)
    acodec0 = first_p["audio_codec"] if eff_audio0 else ""

    for seg, _, p in resolved[1:]:
        if p["video_codec"] != vcodec0:
            return False, "Source clips use different video codecs; using normalized re-encode."
        if p["width"] != w0 or p["height"] != h0:
            return False, "Source clips have different resolutions; using normalized re-encode."
        eff_audio = bool(req.include_audio and p["has_audio"] and not seg.mute)
        if eff_audio != eff_audio0:
            return False, "Source clips have mixed audio tracks/mute state; using normalized re-encode."
        if eff_audio and p["audio_codec"] != acodec0:
            return False, "Source clips use different audio codecs; using normalized re-encode."

    return True, None


def _escape_ffconcat_path(path: Path) -> str:
    return str(path.resolve()).replace("\\", "/").replace("'", "'\\''")


def _parse_out_time_us(line: str) -> int | None:
    if line.startswith("out_time_us="):
        val = line.split("=", 1)[1].strip()
        if val and val != "N/A":
            try:
                return max(0, int(val))
            except ValueError:
                return None
    if line.startswith("out_time="):
        val = line.split("=", 1)[1].strip()
        m = re.match(r"(\d+):(\d+):(\d+(?:\.\d+)?)", val)
        if m:
            sec = int(m.group(1)) * 3600 + int(m.group(2)) * 60 + float(m.group(3))
            return max(0, int(sec * 1_000_000))
    return None


def extract_project_stats(project: EditorProjectPayload) -> tuple[int, float, str, str]:
    """Return (segment_count, total_duration_s, thumb_filename, thumb_subfolder)."""
    seg_count = len(project.segments)
    eff_durs: list[float] = []
    for seg in project.segments:
        if seg.end_s is not None and seg.end_s > seg.start_s:
            raw_dur = float(seg.end_s - seg.start_s)
            eff_durs.append(
                _segment_effective_duration(
                    raw_dur,
                    float(seg.speed or 1.0),
                    seg.direction or "normal",
                )
            )
        else:
            eff_durs.append(0.0)

    total_dur = sum(eff_durs)
    for i in range(seg_count - 1):
        tr = project.segments[i].transition_out
        if tr is not None and eff_durs[i] > 0 and eff_durs[i + 1] > 0:
            _, td = _clamp_transition_duration(
                float(tr.duration_s or 0.0),
                tr.type,
                eff_durs[i],
                eff_durs[i + 1],
            )
            total_dur = max(0.0, total_dur - td)

    thumb_fn = ""
    thumb_sub = ""
    if project.segments:
        thumb_fn = project.segments[0].filename
        thumb_sub = (project.segments[0].subfolder or "").replace("\\", "/").strip("/")
    elif project.sources:
        thumb_fn = project.sources[0].filename
        thumb_sub = (project.sources[0].subfolder or "").replace("\\", "/").strip("/")
    return seg_count, round(total_dur, 3), thumb_fn, thumb_sub


def build_project_snapshot(
    req: VideoRenderRequest,
    segment_specs: list[dict[str, Any]],
    *,
    output_filename: str,
    output_subfolder: str,
) -> dict[str, Any]:
    """Build a standalone EditorProjectV1 payload for .fhproj.json persistence."""
    seen_refs: set[tuple[str, str]] = set()
    sources: list[dict[str, str]] = []

    def _add_ref(fname: str, sub: str) -> None:
        norm_sub = (sub or "").replace("\\", "/").strip("/")
        key = (norm_sub, fname)
        if not fname or key in seen_refs:
            return
        seen_refs.add(key)
        sources.append({"filename": fname, "subfolder": norm_sub})

    if req.project and req.project.sources:
        for ref in req.project.sources:
            _add_ref(ref.filename, ref.subfolder)
    for sp in segment_specs:
        _add_ref(sp["filename"], sp["subfolder"])

    trim_drafts: dict[str, dict[str, Any]] = {}
    if req.project and req.project.trim_drafts:
        for k, d in req.project.trim_drafts.items():
            trim_drafts[str(k)] = {
                "in_s": round(float(d.in_s), 3),
                "out_s": round(float(d.out_s), 3),
                "mute": bool(d.mute),
            }

    active_source: dict[str, str] | None = None
    if req.project and req.project.active_source and req.project.active_source.filename:
        active_source = {
            "filename": req.project.active_source.filename,
            "subfolder": (req.project.active_source.subfolder or "").replace("\\", "/").strip("/"),
        }
    elif sources:
        active_source = dict(sources[0])

    segments_list: list[dict[str, Any]] = []
    for sp in segment_specs:
        tr = sp.get("transition_out")
        tr_payload: dict[str, Any] | None = None
        if isinstance(tr, dict) and tr.get("type"):
            tr_payload = {
                "type": str(tr["type"]),
                "duration_s": round(float(tr.get("duration_s", 0.5)), 3),
            }
        elif hasattr(tr, "type"):
            tr_payload = {
                "type": str(tr.type),
                "duration_s": round(float(tr.duration_s), 3),
            }
        txt = sp.get("text_overlay")
        txt_payload: dict[str, Any] | None = None
        if isinstance(txt, dict) and str(txt.get("text") or "").strip():
            txt_payload = {
                "text": str(txt["text"]),
                "position": str(txt.get("position") or "bottom"),
                "font_size": int(txt.get("font_size") or 36),
                "color": str(txt.get("color") or "#ffffff"),
                "bg_opacity": round(float(txt.get("bg_opacity", 0.55)), 2),
            }
        elif hasattr(txt, "text") and str(txt.text or "").strip():
            txt_payload = {
                "text": str(txt.text),
                "position": str(txt.position or "bottom"),
                "font_size": int(txt.font_size or 36),
                "color": str(txt.color or "#ffffff"),
                "bg_opacity": round(float(txt.bg_opacity if txt.bg_opacity is not None else 0.55), 2),
            }
        segments_list.append(
            {
                "filename": sp["filename"],
                "subfolder": sp["subfolder"],
                "media_kind": str(sp.get("media_kind", "video")),
                "start_s": round(float(sp["start_s"]), 3),
                "end_s": round(float(sp["end_s"]), 3),
                "mute": bool(sp["mute"]),
                "speed": round(float(sp.get("speed", 1.0)), 3),
                "direction": str(sp.get("direction", "normal")),
                "volume": round(float(sp.get("volume", 1.0)), 3),
                "fade_in_s": round(float(sp.get("fade_in_s", 0.0)), 3),
                "fade_out_s": round(float(sp.get("fade_out_s", 0.0)), 3),
                "ken_burns": str(sp.get("ken_burns", "none")),
                "text_overlay": txt_payload,
                "transition_out": tr_payload,
            }
        )

    audio_track_payload: dict[str, Any] | None = None
    at = req.audio_track or (req.project.audio_track if req.project else None)
    if at is not None and at.filename:
        audio_track_payload = at.model_dump()

    stem = Path(output_filename).stem
    proj_name = (req.project.project_name if req.project and req.project.project_name else "") or stem
    return {
        "app": "forgehub",
        "type": "video_editor_project",
        "schema_version": 1,
        "project_name": proj_name,
        "saved_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "rendered_output": (
            {"filename": output_filename, "subfolder": output_subfolder}
            if req.save_to_outputs
            else None
        ),
        "active_source": active_source,
        "sources": sources,
        "trim_drafts": trim_drafts,
        "segments": segments_list,
        "audio_track": audio_track_payload,
        "export_settings": {
            "output_filename": stem,
            "save_to_outputs": bool(req.save_to_outputs),
            "subfolder": output_subfolder if req.save_to_outputs else req.subfolder,
            "mode": req.mode,
            "format": req.format,
            "quality": req.quality,
            "resolution": req.resolution,
            "fit_mode": req.fit_mode,
            "include_audio": bool(req.include_audio),
            "hw_accel": req.hw_accel,
        },
    }


def resolve_editor_project(
    raw: dict[str, Any],
    *,
    project_id: str | None = None,
    name: str = "",
    source_kind: Literal["autosave", "draft", "output_file", "imported"] = "imported",
) -> EditorProjectLoadResponse:
    """Validate an EditorProjectV1 payload and resolve all source videos in outputs/."""
    if not isinstance(raw, dict):
        raise ValueError("Invalid project format: expected JSON object")
    if "segments" not in raw and "sources" not in raw:
        raise ValueError("Invalid video editor project: missing 'sources' or 'segments'")

    try:
        parsed = EditorProjectPayload.model_validate(raw)
    except Exception as exc:
        raise ValueError(f"Invalid video editor project schema: {exc}") from exc

    resolved_sources: list[OutputFile] = []
    missing_files: list[VideoRef] = []
    existing_keys: set[tuple[str, str]] = set()
    checked_keys: set[tuple[str, str]] = set()

    def _check_ref(fname: str, sub: str) -> None:
        norm_sub = (sub or "").replace("\\", "/").strip("/")
        key = (norm_sub, fname)
        if not fname or key in checked_keys:
            return
        checked_keys.add(key)
        try:
            p = output_path(fname, norm_sub, "output")
        except (FileNotFoundError, ValueError):
            missing_files.append(VideoRef(filename=fname, subfolder=norm_sub))
            return
        if not p.is_file():
            missing_files.append(VideoRef(filename=fname, subfolder=norm_sub))
            return
        existing_keys.add(key)
        st = p.stat()
        qs = f"?subfolder={urllib.parse.quote(norm_sub)}" if norm_sub else ""
        is_img = p.suffix.lower() in _IMAGE_EXTS
        resolved_sources.append(
            OutputFile(
                filename=fname,
                subfolder=norm_sub,
                type="output",
                url=f"/outputs/{urllib.parse.quote(fname)}{qs}",
                thumb=thumb_url(fname, norm_sub),
                size=int(st.st_size),
                mtime=float(st.st_mtime),
                media_type="image" if is_img else "video",
            )
        )

    for src in parsed.sources:
        _check_ref(src.filename, src.subfolder)
    for seg in parsed.segments:
        _check_ref(seg.filename, seg.subfolder)

    valid_sources = [VideoRef(filename=it.filename, subfolder=it.subfolder) for it in resolved_sources]
    valid_segments: list[VideoEditSegment] = []
    for seg in parsed.segments:
        norm_sub = (seg.subfolder or "").replace("\\", "/").strip("/")
        if (norm_sub, seg.filename) in existing_keys:
            m_kind = (
                "image"
                if (seg.media_kind == "image" or Path(seg.filename).suffix.lower() in _IMAGE_EXTS)
                else "video"
            )
            valid_segments.append(
                VideoEditSegment(
                    filename=seg.filename,
                    subfolder=norm_sub,
                    media_kind=m_kind,
                    start_s=max(0.0, float(seg.start_s)),
                    end_s=float(seg.end_s) if seg.end_s is not None else None,
                    mute=bool(seg.mute),
                    speed=float(seg.speed or 1.0),
                    direction=seg.direction or "normal",
                    volume=float(seg.volume if seg.volume is not None else 1.0),
                    fade_in_s=float(seg.fade_in_s or 0.0),
                    fade_out_s=float(seg.fade_out_s or 0.0),
                    ken_burns=seg.ken_burns or "none",
                    text_overlay=seg.text_overlay,
                    transition_out=seg.transition_out,
                )
            )

    clean_audio_track = parsed.audio_track
    if clean_audio_track is not None and clean_audio_track.filename:
        a_sub = (clean_audio_track.subfolder or "").replace("\\", "/").strip("/")
        a_ftype = clean_audio_track.file_type or "output"
        try:
            a_path = output_path(clean_audio_track.filename, a_sub, a_ftype)
            if not a_path.is_file():
                missing_files.append(
                    VideoRef(filename=clean_audio_track.filename, subfolder=a_sub, file_type=a_ftype)
                )
                clean_audio_track = None
        except (FileNotFoundError, ValueError):
            missing_files.append(
                VideoRef(filename=clean_audio_track.filename, subfolder=a_sub, file_type=a_ftype)
            )
            clean_audio_track = None

    active_source = parsed.active_source
    if active_source is not None:
        a_sub = (active_source.subfolder or "").replace("\\", "/").strip("/")
        if (a_sub, active_source.filename) not in existing_keys:
            active_source = valid_sources[0] if valid_sources else None
    elif valid_sources:
        active_source = valid_sources[0]

    clean_project = EditorProjectPayload(
        app=parsed.app,
        type=parsed.type,
        schema_version=parsed.schema_version,
        project_name=parsed.project_name or name,
        saved_at=parsed.saved_at,
        rendered_output=parsed.rendered_output,
        active_source=active_source,
        sources=valid_sources,
        trim_drafts=parsed.trim_drafts,
        segments=valid_segments,
        audio_track=clean_audio_track,
        export_settings=parsed.export_settings or EditorExportSettingsPayload(),
    )

    resolved_name = name or clean_project.project_name or "Untitled Project"
    return EditorProjectLoadResponse(
        project_id=project_id,
        name=resolved_name,
        source_kind=source_kind,
        project=clean_project,
        resolved_sources=resolved_sources,
        missing_files=missing_files,
    )


def load_project_from_output(filename: str, subfolder: str = "") -> EditorProjectLoadResponse:
    sub = (subfolder or "").replace("\\", "/").strip("/")
    video_path = output_path(filename, sub, "output")
    if not video_path.is_file():
        raise FileNotFoundError(f"Output not found: {filename}")
    proj_path = find_project_path_for(video_path)
    if proj_path is None or not proj_path.is_file():
        raise FileNotFoundError(f"No project file found for '{filename}'")
    try:
        raw = json.loads(proj_path.read_text(encoding="utf-8"))
    except Exception as exc:
        raise ValueError(f"Corrupt project file '{proj_path.name}': {exc}") from exc
    fallback_name = proj_path.name[:-len(PROJECT_SUFFIX)] if proj_path.name.endswith(PROJECT_SUFFIX) else proj_path.stem
    return resolve_editor_project(
        raw,
        project_id=f"out:{sub}/{filename}",
        name=str(raw.get("project_name") or fallback_name) if isinstance(raw, dict) else fallback_name,
        source_kind="output_file",
    )


def list_output_file_projects() -> list[EditorProjectSummary]:
    base = (SETTINGS.storage_dir / "outputs").resolve()
    if not base.is_dir():
        return []

    summaries: list[EditorProjectSummary] = []
    for p in base.rglob(f"*{PROJECT_SUFFIX}"):
        if not p.is_file() or p.name.startswith("."):
            continue
        try:
            raw = json.loads(p.read_text(encoding="utf-8"))
            if not isinstance(raw, dict):
                continue
            parsed = EditorProjectPayload.model_validate(raw)
        except Exception:
            continue

        try:
            rel = p.relative_to(base)
        except ValueError:
            continue
        sub = rel.parent.as_posix() if str(rel.parent) != "." else ""
        stem = p.name[:-len(PROJECT_SUFFIX)] if p.name.endswith(PROJECT_SUFFIX) else p.stem

        out_fname = ""
        out_sub = sub
        if parsed.rendered_output and parsed.rendered_output.filename:
            cand_sub = (parsed.rendered_output.subfolder or "").replace("\\", "/").strip("/")
            try:
                cand_path = output_path(parsed.rendered_output.filename, cand_sub, "output")
                if cand_path.is_file():
                    out_fname = cand_path.name
                    out_sub = cand_sub
            except (FileNotFoundError, ValueError):
                pass

        if not out_fname:
            for ext in (*VIDEO_THUMB_EXTS, ".gif", ".webp"):
                cand = p.parent / f"{stem}{ext}"
                if cand.is_file():
                    out_fname = cand.name
                    out_sub = sub
                    break

        checked: set[tuple[str, str]] = set()
        missing_count = 0
        first_existing_thumb: str | None = None
        for ref in [*parsed.sources, *[VideoRef(filename=s.filename, subfolder=s.subfolder) for s in parsed.segments]]:
            r_sub = (ref.subfolder or "").replace("\\", "/").strip("/")
            k = (r_sub, ref.filename)
            if not ref.filename or k in checked:
                continue
            checked.add(k)
            try:
                rp = output_path(ref.filename, r_sub, "output")
                if not rp.is_file():
                    missing_count += 1
                elif first_existing_thumb is None:
                    first_existing_thumb = thumb_url(ref.filename, r_sub)
            except (FileNotFoundError, ValueError):
                missing_count += 1

        seg_count, total_dur, thumb_fn, thumb_sub = extract_project_stats(parsed)
        t_url = (
            thumb_url(out_fname, out_sub)
            if out_fname
            else (thumb_url(thumb_fn, thumb_sub) if thumb_fn else first_existing_thumb)
        )
        try:
            mtime = float(p.stat().st_mtime)
        except OSError:
            mtime = 0.0

        summaries.append(
            EditorProjectSummary(
                project_id=f"out:{out_sub}/{out_fname or p.name}",
                name=parsed.project_name or stem,
                source_kind="output_file",
                thumbnail=t_url,
                segment_count=seg_count,
                total_duration_s=total_dur,
                updated_at=mtime,
                created_at=mtime,
                output_filename=out_fname or None,
                output_subfolder=out_sub,
                project_filename=p.name,
                missing_count=missing_count,
            )
        )

    summaries.sort(key=lambda s: s.updated_at, reverse=True)
    return summaries


class VideoRenderManager:
    """Tracks asynchronous local FFmpeg trim/join jobs."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._jobs: dict[str, dict[str, Any]] = {}
        self._procs: dict[str, subprocess.Popen[str]] = {}
        self._threads: dict[str, threading.Thread] = {}
        self._frames: dict[str, tuple[Path, str]] = {}

    def register_temp_frame(self, path: Path, filename: str) -> str:
        frame_id = uuid.uuid4().hex[:12]
        with self._lock:
            self._frames[frame_id] = (path, filename)
        return frame_id

    def get_temp_frame(self, frame_id: str) -> tuple[Path, str] | None:
        with self._lock:
            entry = self._frames.get(frame_id)
        if not entry:
            return None
        path, fname = entry
        if not path.is_file():
            with self._lock:
                self._frames.pop(frame_id, None)
            return None
        return path, fname

    def _tmp_renders_dir(self) -> Path:
        d = (SETTINGS.storage_dir / "tmp_renders").resolve()
        d.mkdir(parents=True, exist_ok=True)
        return d

    def cleanup_expired_renders(self, max_age_s: float = _RENDER_TTL_SECONDS) -> int:
        d = (SETTINGS.storage_dir / "tmp_renders").resolve()
        if not d.is_dir():
            return 0
        now = time.time()
        removed = 0
        for p in d.iterdir():
            if not p.is_file():
                continue
            try:
                if (now - p.stat().st_mtime) > max_age_s:
                    p.unlink(missing_ok=True)
                    removed += 1
            except OSError:
                pass
        return removed

    def start_render(
        self,
        req: VideoRenderRequest,
        *,
        store=None,
        workflow_names: dict[str, str] | None = None,
    ) -> VideoRenderStatus:
        if not req.segments:
            raise ValueError("At least one video segment is required")

        clean_sub = _sanitize_subfolder(req.subfolder) if req.save_to_outputs else ""
        safe_name = _sanitize_output_name(req.output_filename, req.format)

        resolved: list[tuple[VideoEditSegment, Path, dict[str, Any]]] = []
        segment_specs: list[dict[str, Any]] = []

        for seg in req.segments:
            sub = (seg.subfolder or "").replace("\\", "/").strip("/")
            src = output_path(seg.filename, sub, "output")
            if not src.is_file():
                raise FileNotFoundError(f"Output not found: {seg.filename}")
            info = probe_video(src, filename=seg.filename, subfolder=sub)
            if info.get("error"):
                raise ValueError(str(info["error"]))

            is_image = seg.media_kind == "image" or src.suffix.lower() in _IMAGE_EXTS
            media_kind = "image" if is_image else "video"
            if is_image:
                start_s = 0.0
                req_dur = float(seg.end_s - (seg.start_s or 0.0)) if seg.end_s is not None else 3.0
                end_s = max(0.2, min(60.0, req_dur))
                raw_dur = end_s
                direction = "normal"
                speed = 1.0
                volume = 0.0
                fade_in_s = max(0.0, float(seg.fade_in_s or 0.0))
                fade_out_s = max(0.0, float(seg.fade_out_s or 0.0))
                eff_dur = raw_dur
                ken_burns = seg.ken_burns or "none"
            else:
                dur_total = float(info["duration_s"])
                start_s = max(0.0, float(seg.start_s or 0.0))
                end_s = dur_total if seg.end_s is None else min(dur_total, float(seg.end_s))
                raw_dur = end_s - start_s
                if raw_dur < _MIN_SEGMENT_DURATION_S:
                    raise ValueError(
                        f"Segment for '{seg.filename}' is too short ({raw_dur:.2f}s); minimum is {_MIN_SEGMENT_DURATION_S:.2f}s"
                    )
                direction = seg.direction or "normal"
                if direction in ("reverse", "boomerang") and raw_dur > _MAX_REVERSE_RAW_DURATION_S:
                    raise ValueError(
                        f"Reverse/Boomerang is limited to segments up to {int(_MAX_REVERSE_RAW_DURATION_S)}s ('{seg.filename}' is {raw_dur:.1f}s)"
                    )
                speed = max(0.25, min(4.0, float(seg.speed or 1.0)))
                volume = max(0.0, min(2.0, float(seg.volume if seg.volume is not None else 1.0)))
                fade_in_s = max(0.0, float(seg.fade_in_s or 0.0))
                fade_out_s = max(0.0, float(seg.fade_out_s or 0.0))
                eff_dur = _segment_effective_duration(raw_dur, speed, direction)
                ken_burns = "none"

            resolved.append((seg, src, info))
            segment_specs.append({
                "filename": seg.filename,
                "subfolder": sub,
                "media_kind": media_kind,
                "path": src,
                "probe": info,
                "start_s": start_s,
                "end_s": end_s,
                "duration_s": raw_dur,
                "eff_duration_s": eff_dur,
                "mute": bool(seg.mute) if not is_image else True,
                "speed": speed,
                "direction": direction,
                "volume": volume,
                "fade_in_s": fade_in_s,
                "fade_out_s": fade_out_s,
                "ken_burns": ken_burns,
                "text_overlay": seg.text_overlay,
                "transition_out": seg.transition_out,
            })

        eff_transitions: list[tuple[str, float]] = []
        for idx in range(len(segment_specs) - 1):
            tr = segment_specs[idx].get("transition_out")
            t_type = tr.type if tr is not None else "none"
            t_req_s = float(tr.duration_s or 0.0) if tr is not None else 0.0
            eff_transitions.append(
                _clamp_transition_duration(
                    t_req_s,
                    t_type,
                    segment_specs[idx]["eff_duration_s"],
                    segment_specs[idx + 1]["eff_duration_s"],
                )
            )
        any_transition = any(d >= _MIN_TRANSITION_DURATION_S and tt != "none" for tt, d in eff_transitions)
        total_duration_s = max(
            _MIN_SEGMENT_DURATION_S,
            sum(sp["eff_duration_s"] for sp in segment_specs) - sum(d for _, d in eff_transitions),
        )

        # Resolve optional external audio track (not used for animated GIF/WebP)
        ext_audio_spec: dict[str, Any] | None = None
        if req.audio_track is not None and req.audio_track.filename and req.format not in ("gif", "webp"):
            at = req.audio_track
            a_sub = (at.subfolder or "").replace("\\", "/").strip("/")
            a_ftype = at.file_type or "output"
            aud_path = output_path(at.filename, a_sub, a_ftype)
            if not aud_path.is_file():
                raise FileNotFoundError(f"Audio track not found: {at.filename}")
            aud_info = probe_audio(aud_path, filename=at.filename, subfolder=a_sub, file_type=a_ftype)
            if aud_info.get("error"):
                raise ValueError(str(aud_info["error"]))
            aud_dur = float(aud_info["duration_s"])
            a_trim_start = max(0.0, min(float(at.trim_start_s or 0.0), max(0.0, aud_dur - 0.1)))
            a_trim_end = aud_dur if at.trim_end_s is None else min(aud_dur, float(at.trim_end_s))
            a_span = max(0.1, a_trim_end - a_trim_start)
            offset_s = min(max(0.0, float(at.start_offset_s or 0.0)), max(0.0, total_duration_s - 0.05))
            avail_dur = max(0.05, total_duration_s - offset_s)
            ext_eff_dur = avail_dur if at.loop else min(a_span, avail_dur)
            ext_audio_spec = {
                "path": aud_path,
                "trim_start_s": a_trim_start,
                "span_s": a_span,
                "offset_s": offset_s,
                "avail_dur_s": avail_dur,
                "eff_dur_s": ext_eff_dur,
                "volume": max(0.0, min(2.0, float(at.volume if at.volume is not None else 0.8))),
                "loop": bool(at.loop),
                "fade_in_s": max(0.0, float(at.fade_in_s or 0.0)),
                "fade_out_s": max(0.0, float(at.fade_out_s or 0.0)),
                "duck_video_audio": max(0.0, min(1.0, float(at.duck_video_audio if at.duck_video_audio is not None else 0.35))),
            }

        effective_mode = req.mode
        notice: str | None = None
        if req.mode == "copy":
            ok_copy, copy_reason = _check_stream_copy_compatible(resolved, req)
            if not ok_copy:
                effective_mode = "reencode"
                notice = copy_reason

        render_id = uuid.uuid4().hex[:12]
        tmp_dir = self._tmp_renders_dir()
        temp_files: list[Path] = []

        if req.save_to_outputs:
            _, out_tmp = prepare_temp_output(safe_name, clean_sub)
        else:
            out_tmp = tmp_dir / f".tmp_{render_id}_{safe_name}"

        ff = _ffmpeg_bin()
        cmd: list[str]
        if req.format in ("gif", "webp"):
            any_video_audio = False
            has_ext_audio = False
            need_video_audio = False
            any_audio = False
        else:
            any_video_audio = bool(
                req.include_audio
                and any(
                    sp["media_kind"] == "video"
                    and sp["probe"]["has_audio"]
                    and not sp["mute"]
                    and sp["volume"] > 0.0
                    for sp in segment_specs
                )
            )
            has_ext_audio = ext_audio_spec is not None and ext_audio_spec["volume"] > 0.001
            need_video_audio = any_video_audio and not (
                has_ext_audio and ext_audio_spec is not None and ext_audio_spec["duck_video_audio"] <= 0.001
            )
            any_audio = need_video_audio or has_ext_audio

        if effective_mode == "copy":
            if len(segment_specs) == 1:
                sp = segment_specs[0]
                cmd = [
                    ff,
                    "-y",
                    "-hide_banner",
                    "-nostats",
                    "-progress",
                    "pipe:1",
                    "-ss",
                    f"{sp['start_s']:.3f}",
                    "-t",
                    f"{sp['duration_s']:.3f}",
                    "-i",
                    str(sp["path"]),
                    "-c",
                    "copy",
                ]
                if not any_audio:
                    cmd.append("-an")
                cmd.extend(["-avoid_negative_ts", "make_zero"])
                if req.format == "mp4":
                    cmd.extend(["-movflags", "+faststart"])
                cmd.append(str(out_tmp))
            else:
                concat_file = tmp_dir / f".concat_{render_id}.txt"
                temp_files.append(concat_file)
                lines = []
                for sp in segment_specs:
                    lines.append(f"file '{_escape_ffconcat_path(sp['path'])}'")
                    lines.append(f"inpoint {sp['start_s']:.3f}")
                    lines.append(f"outpoint {sp['end_s']:.3f}")
                concat_file.write_text("\n".join(lines) + "\n", encoding="utf-8")
                cmd = [
                    ff,
                    "-y",
                    "-hide_banner",
                    "-nostats",
                    "-progress",
                    "pipe:1",
                    "-f",
                    "concat",
                    "-safe",
                    "0",
                    "-i",
                    str(concat_file),
                    "-c",
                    "copy",
                ]
                if not any_audio:
                    cmd.append("-an")
                if req.format == "mp4":
                    cmd.extend(["-movflags", "+faststart"])
                cmd.append(str(out_tmp))
        else:
            target_w, target_h = _resolve_target_dimensions(
                [sp["probe"] for sp in segment_specs],
                req.resolution,
            )
            fps_vals = [float(sp["probe"]["fps"] or 0.0) for sp in segment_specs if float(sp["probe"]["fps"] or 0.0) > 0]
            target_fps = max(12.0, min(60.0, max(fps_vals))) if fps_vals else 30.0
            font_path = _find_system_font()

            cmd = [ff, "-y", "-hide_banner", "-nostats", "-progress", "pipe:1"]
            for sp in segment_specs:
                if sp["media_kind"] == "image":
                    if sp["ken_burns"] != "none":
                        cmd.extend(["-i", str(sp["path"])])
                    else:
                        cmd.extend([
                            "-loop",
                            "1",
                            "-framerate",
                            f"{target_fps:.3f}",
                            "-t",
                            f"{sp['eff_duration_s']:.3f}",
                            "-i",
                            str(sp["path"]),
                        ])
                else:
                    cmd.extend([
                        "-ss",
                        f"{sp['start_s']:.3f}",
                        "-t",
                        f"{sp['duration_s']:.3f}",
                        "-i",
                        str(sp["path"]),
                    ])

            if has_ext_audio and ext_audio_spec is not None:
                cmd.extend([
                    "-ss",
                    f"{ext_audio_spec['trim_start_s']:.3f}",
                    "-t",
                    f"{ext_audio_spec['span_s']:.3f}",
                    "-i",
                    str(ext_audio_spec["path"]),
                ])

            filter_parts: list[str] = []
            concat_inputs: list[str] = []
            for idx, sp in enumerate(segment_specs):
                eff_dur = float(sp["eff_duration_s"])
                speed = float(sp["speed"])
                direction = str(sp["direction"])
                volume = float(sp["volume"])
                fi = min(float(sp["fade_in_s"]), eff_dur * 0.5) if sp["fade_in_s"] > 0.01 else 0.0
                fo = min(float(sp["fade_out_s"]), eff_dur * 0.5) if sp["fade_out_s"] > 0.01 else 0.0

                # Build optional drawtext filter from temp UTF-8 caption file
                drawtext_filter: str | None = None
                txt_ov = sp.get("text_overlay")
                txt_str = (txt_ov.text if txt_ov is not None else "") or ""
                if txt_ov is not None and txt_str.strip():
                    txt_file = tmp_dir / f".txt_{render_id}_{idx}.txt"
                    txt_file.write_text(txt_str.rstrip("\r\n"), encoding="utf-8")
                    temp_files.append(txt_file)
                    fs = max(12, int(round(int(txt_ov.font_size or 36) * target_h / 720.0)))
                    raw_color = str(txt_ov.color or "#ffffff").strip()
                    color = raw_color if re.match(r"^#[0-9a-fA-F]{6}$", raw_color) else "#ffffff"
                    pos = str(txt_ov.position or "bottom")
                    if pos == "top":
                        y_expr = "max(16\\,h*0.06)"
                    elif pos == "center":
                        y_expr = "(h-text_h)/2"
                    else:
                        y_expr = "h-text_h-max(16\\,h*0.06)"
                    bg_op = max(0.0, min(1.0, float(txt_ov.bg_opacity if txt_ov.bg_opacity is not None else 0.55)))
                    font_part = f"fontfile='{_escape_ff_filter_path(font_path)}':" if font_path else ""
                    box_part = f":box=1:boxcolor=black@{bg_op:.2f}:boxborderw=10" if bg_op > 0.01 else ""
                    drawtext_filter = (
                        f"drawtext={font_part}textfile='{_escape_ff_filter_path(txt_file)}':"
                        f"fontsize={fs}:fontcolor={color}:x=(w-text_w)/2:y={y_expr}{box_part}"
                    )

                if sp["media_kind"] == "image" and sp["ken_burns"] != "none":
                    n_frames = max(2, int(round(eff_dur * target_fps)))
                    zw, zh = target_w * 2, target_h * 2
                    if req.fit_mode == "cover":
                        base_img = (
                            f"scale={zw}:{zh}:force_original_aspect_ratio=increase,"
                            f"crop={zw}:{zh},setsar=1"
                        )
                    else:
                        base_img = (
                            f"scale={zw}:{zh}:force_original_aspect_ratio=decrease,"
                            f"pad={zw}:{zh}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1"
                        )
                    kb = sp["ken_burns"]
                    if kb == "zoom_out":
                        zp = (
                            f"zoompan=z='1.15-0.15*on/{n_frames}':x='iw/2-(iw/zoom/2)':"
                            f"y='ih/2-(ih/zoom/2)':d={n_frames}:s={target_w}x{target_h}:fps={target_fps:.3f}"
                        )
                    elif kb == "pan_left":
                        zp = (
                            f"zoompan=z='1.15':x='(iw-iw/zoom)*(1-on/{n_frames})':"
                            f"y='ih/2-(ih/zoom/2)':d={n_frames}:s={target_w}x{target_h}:fps={target_fps:.3f}"
                        )
                    elif kb == "pan_right":
                        zp = (
                            f"zoompan=z='1.15':x='(iw-iw/zoom)*(on/{n_frames})':"
                            f"y='ih/2-(ih/zoom/2)':d={n_frames}:s={target_w}x{target_h}:fps={target_fps:.3f}"
                        )
                    else:
                        zp = (
                            f"zoompan=z='1+0.15*on/{n_frames}':x='iw/2-(iw/zoom/2)':"
                            f"y='ih/2-(ih/zoom/2)':d={n_frames}:s={target_w}x{target_h}:fps={target_fps:.3f}"
                        )
                    v_kb: list[str] = [base_img, zp, "setsar=1", "format=yuv420p", f"fps={target_fps:.3f}"]
                    if drawtext_filter:
                        v_kb.append(drawtext_filter)
                    if fi > 0.0:
                        v_kb.append(f"fade=t=in:st=0:d={fi:.4f}")
                    if fo > 0.0:
                        v_kb.append(f"fade=t=out:st={max(0.0, eff_dur - fo):.4f}:d={fo:.4f}")
                    v_kb.extend(["format=yuv420p", "settb=AVTB"])
                    filter_parts.append(f"[{idx}:v]{','.join(v_kb)}[v{idx}]")
                else:
                    if req.fit_mode == "cover":
                        geom = (
                            f"scale={target_w}:{target_h}:force_original_aspect_ratio=increase,"
                            f"crop={target_w}:{target_h},setsar=1,format=yuv420p"
                        )
                    else:
                        geom = (
                            f"scale={target_w}:{target_h}:force_original_aspect_ratio=decrease,"
                            f"pad={target_w}:{target_h}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,format=yuv420p"
                        )

                    v_post: list[str] = []
                    if abs(speed - 1.0) > 1e-3:
                        v_post.append(f"setpts=(PTS-STARTPTS)/{speed:.6f}")
                    else:
                        v_post.append("setpts=PTS-STARTPTS")
                    v_post.append(f"fps={target_fps:.3f}")
                    if drawtext_filter:
                        v_post.append(drawtext_filter)
                    if fi > 0.0:
                        v_post.append(f"fade=t=in:st=0:d={fi:.4f}")
                    if fo > 0.0:
                        v_post.append(f"fade=t=out:st={max(0.0, eff_dur - fo):.4f}:d={fo:.4f}")
                    v_post.extend(["format=yuv420p", "settb=AVTB"])
                    v_post_str = ",".join(v_post)

                    if direction == "boomerang":
                        filter_parts.append(f"[{idx}:v]{geom},setpts=PTS-STARTPTS[vn{idx}]")
                        filter_parts.append(f"[vn{idx}]split=2[vf{idx}][vr{idx}]")
                        filter_parts.append(f"[vr{idx}]reverse,setpts=PTS-STARTPTS[vrev{idx}]")
                        filter_parts.append(f"[vf{idx}][vrev{idx}]concat=n=2:v=1:a=0[vdir{idx}]")
                        filter_parts.append(f"[vdir{idx}]{v_post_str}[v{idx}]")
                    elif direction == "reverse":
                        filter_parts.append(f"[{idx}:v]{geom},reverse,{v_post_str}[v{idx}]")
                    else:
                        filter_parts.append(f"[{idx}:v]{geom},{v_post_str}[v{idx}]")

                concat_inputs.append(f"[v{idx}]")

                if need_video_audio:
                    if sp["media_kind"] == "video" and sp["probe"]["has_audio"] and not sp["mute"] and volume > 0.0:
                        a_norm = "aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,asetpts=PTS-STARTPTS"
                        a_post: list[str] = []
                        if abs(speed - 1.0) > 1e-3:
                            a_post.extend(_atempo_filters(speed))
                        if abs(volume - 1.0) > 1e-3:
                            a_post.append(f"volume={volume:.4f}")
                        if fi > 0.0:
                            a_post.append(f"afade=t=in:st=0:d={fi:.4f}")
                        if fo > 0.0:
                            a_post.append(f"afade=t=out:st={max(0.0, eff_dur - fo):.4f}:d={fo:.4f}")
                        a_post.extend(["apad", f"atrim=0:{eff_dur:.6f}", "asetpts=PTS-STARTPTS"])
                        a_post_str = ",".join(a_post)

                        if direction == "boomerang":
                            filter_parts.append(f"[{idx}:a]{a_norm}[an{idx}]")
                            filter_parts.append(f"[an{idx}]asplit=2[af{idx}][ar{idx}]")
                            filter_parts.append(f"[ar{idx}]areverse,asetpts=PTS-STARTPTS[arev{idx}]")
                            filter_parts.append(f"[af{idx}][arev{idx}]concat=n=2:v=0:a=1[adir{idx}]")
                            filter_parts.append(f"[adir{idx}]{a_post_str}[a{idx}]")
                        elif direction == "reverse":
                            filter_parts.append(f"[{idx}:a]{a_norm},areverse,{a_post_str}[a{idx}]")
                        else:
                            filter_parts.append(f"[{idx}:a]{a_norm},{a_post_str}[a{idx}]")
                    else:
                        filter_parts.append(
                            f"anullsrc=channel_layout=stereo:sample_rate=48000,"
                            f"atrim=0:{eff_dur:.6f},asetpts=PTS-STARTPTS[a{idx}]"
                        )
                    concat_inputs.append(f"[a{idx}]")

            n_seg = len(segment_specs)
            if n_seg == 1:
                v_map = "[v0]"
                a_map = "[a0]" if need_video_audio else None
            elif not any_transition:
                a_out_tag = "[aout]" if need_video_audio else ""
                filter_parts.append(
                    f"{''.join(concat_inputs)}concat=n={n_seg}:v=1:a={1 if need_video_audio else 0}[vout]{a_out_tag}"
                )
                v_map = "[vout]"
                a_map = "[aout]" if need_video_audio else None
            else:
                cur_v = "[v0]"
                cur_a = "[a0]"
                cur_len = float(segment_specs[0]["eff_duration_s"])
                for i in range(n_seg - 1):
                    out_v = "[vout]" if i == n_seg - 2 else f"[vx{i + 1}]"
                    out_a = "[aout]" if i == n_seg - 2 else f"[ax{i + 1}]"
                    t_type, t_dur = eff_transitions[i]
                    next_dur = float(segment_specs[i + 1]["eff_duration_s"])
                    if t_dur >= _MIN_TRANSITION_DURATION_S and t_type != "none":
                        offset = max(0.0, cur_len - t_dur)
                        filter_parts.append(
                            f"{cur_v}[v{i + 1}]xfade=transition={t_type}:duration={t_dur:.4f}:offset={offset:.4f},fps={target_fps:.3f},settb=AVTB{out_v}"
                        )
                        if need_video_audio:
                            filter_parts.append(
                                f"{cur_a}[a{i + 1}]acrossfade=d={t_dur:.4f}:c1=tri:c2=tri{out_a}"
                            )
                        cur_len = cur_len + next_dur - t_dur
                    else:
                        filter_parts.append(
                            f"{cur_v}[v{i + 1}]concat=n=2:v=1:a=0,fps={target_fps:.3f},settb=AVTB{out_v}"
                        )
                        if need_video_audio:
                            filter_parts.append(
                                f"{cur_a}[a{i + 1}]concat=n=2:v=0:a=1{out_a}"
                            )
                        cur_len = cur_len + next_dur
                    cur_v = out_v
                    cur_a = out_a
                v_map = "[vout]"
                a_map = "[aout]" if need_video_audio else None

            if has_ext_audio and ext_audio_spec is not None:
                ext_idx = len(segment_specs)
                aext_parts = [
                    f"[{ext_idx}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,asetpts=PTS-STARTPTS"
                ]
                if ext_audio_spec["loop"] and ext_audio_spec["span_s"] < ext_audio_spec["avail_dur_s"]:
                    aext_parts.append(
                        f"aloop=loop=-1:size=2147483647,atrim=0:{ext_audio_spec['avail_dur_s']:.6f},asetpts=PTS-STARTPTS"
                    )
                else:
                    aext_parts.append(
                        f"atrim=0:{min(ext_audio_spec['span_s'], ext_audio_spec['avail_dur_s']):.6f},asetpts=PTS-STARTPTS"
                    )
                if abs(ext_audio_spec["volume"] - 1.0) > 1e-3:
                    aext_parts.append(f"volume={ext_audio_spec['volume']:.4f}")
                ext_eff = float(ext_audio_spec["eff_dur_s"])
                efi = min(float(ext_audio_spec["fade_in_s"]), ext_eff * 0.5) if ext_audio_spec["fade_in_s"] > 0.01 else 0.0
                efo = min(float(ext_audio_spec["fade_out_s"]), ext_eff * 0.5) if ext_audio_spec["fade_out_s"] > 0.01 else 0.0
                if efi > 0.0:
                    aext_parts.append(f"afade=t=in:st=0:d={efi:.4f}")
                if efo > 0.0:
                    aext_parts.append(f"afade=t=out:st={max(0.0, ext_eff - efo):.4f}:d={efo:.4f}")
                if ext_audio_spec["offset_s"] > 0.01:
                    delay_ms = int(round(ext_audio_spec["offset_s"] * 1000))
                    aext_parts.append(f"adelay={delay_ms}:all=1")
                aext_parts.extend(["apad", f"atrim=0:{total_duration_s:.6f}", "asetpts=PTS-STARTPTS"])
                filter_parts.append(f"{','.join(aext_parts)}[aext]")

                if need_video_audio and a_map is not None:
                    duck = float(ext_audio_spec["duck_video_audio"])
                    filter_parts.append(f"{a_map}volume={duck:.4f}[avduck]")
                    filter_parts.append(
                        "[avduck][aext]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[amixed]"
                    )
                    a_map = "[amixed]"
                else:
                    a_map = "[aext]"

            if req.format == "gif":
                gif_fps = min(target_fps, 15.0)
                filter_parts.append(
                    f"{v_map}fps={gif_fps:.3f},split[gs0][gs1];"
                    f"[gs0]palettegen=stats_mode=diff[gpal];"
                    f"[gs1][gpal]paletteuse=dither=bayer:bayer_scale=3[vgif]"
                )
                v_map = "[vgif]"
                a_map = None
            elif req.format == "webp":
                webp_fps = min(target_fps, 24.0)
                filter_parts.append(f"{v_map}fps={webp_fps:.3f}[vwebp]")
                v_map = "[vwebp]"
                a_map = None

            cmd.extend(["-filter_complex", ";".join(filter_parts), "-map", v_map])
            if a_map:
                cmd.extend(["-map", a_map])
            else:
                cmd.append("-an")

            if req.format == "gif":
                cmd.extend(["-loop", "0"])
            elif req.format == "webp":
                wq = _QUALITY_WEBP.get(req.quality, "75")
                cmd.extend(["-c:v", "libwebp_anim", "-lossless", "0", "-q:v", wq, "-loop", "0"])
            elif req.format == "webm":
                crf = _QUALITY_CRF_WEBM.get(req.quality, "30")
                cmd.extend(["-c:v", "libvpx-vp9", "-crf", crf, "-b:v", "0", "-row-mt", "1"])
                if a_map:
                    cmd.extend(["-c:a", "libopus", "-b:a", "128k"])
            else:
                crf = _QUALITY_CRF_MP4.get(req.quality, "21")
                hw_list = detect_hw_encoders() if req.hw_accel != "cpu" else []
                chosen_short = "cpu"
                if req.hw_accel == "auto":
                    if hw_list:
                        chosen_short = hw_list[0]
                elif req.hw_accel != "cpu":
                    if req.hw_accel in hw_list:
                        chosen_short = req.hw_accel
                    else:
                        notice = (
                            notice + " " if notice else ""
                        ) + f"Hardware encoder '{req.hw_accel}' unavailable; falling back to CPU (libx264)."

                if chosen_short == "nvenc":
                    cmd.extend(["-c:v", "h264_nvenc", "-preset", "p4", "-cq", crf, "-pix_fmt", "yuv420p"])
                elif chosen_short == "amf":
                    cmd.extend(["-c:v", "h264_amf", "-quality", "balanced", "-qp_i", crf, "-qp_p", crf, "-pix_fmt", "yuv420p"])
                elif chosen_short == "qsv":
                    cmd.extend(["-c:v", "h264_qsv", "-global_quality", crf, "-pix_fmt", "yuv420p"])
                elif chosen_short == "vaapi":
                    cmd.extend(["-c:v", "h264_vaapi", "-qp", crf])
                else:
                    cmd.extend(["-c:v", "libx264", "-preset", "veryfast", "-crf", crf, "-pix_fmt", "yuv420p"])

                cmd.extend(["-movflags", "+faststart"])
                if a_map:
                    cmd.extend(["-c:a", "aac", "-b:a", "192k"])

            cmd.append(str(out_tmp))

        meta = {
            "app": "forgehub",
            "workflow": "video-editor",
            "workflow_name": "Video Editor",
            "created": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            "parameters": {
                "mode": effective_mode,
                "format": req.format,
                "quality": req.quality,
                "resolution": req.resolution,
                "fit_mode": req.fit_mode,
                "include_audio": req.include_audio,
                "hw_accel": req.hw_accel,
                "has_external_audio": ext_audio_spec is not None and req.format not in ("gif", "webp"),
                "segment_count": len(segment_specs),
                "has_transitions": any_transition,
                "total_duration_s": round(total_duration_s, 3),
            },
        }
        project_snapshot = build_project_snapshot(
            req,
            segment_specs,
            output_filename=safe_name,
            output_subfolder=clean_sub,
        )

        started_at = time.time()
        job_state: dict[str, Any] = {
            "render_id": render_id,
            "status": "queued",
            "progress": 0.0,
            "elapsed_ms": 0,
            "total_duration_s": round(total_duration_s, 3),
            "output_filename": safe_name,
            "subfolder": clean_sub,
            "save_to_outputs": bool(req.save_to_outputs),
            "output": None,
            "download_url": None,
            "project_filename": None,
            "project_download_url": None,
            "notice": notice,
            "error": None,
            "cancel_requested": False,
            "download_path": None,
            "project_path": None,
            "started_at": started_at,
        }

        with self._lock:
            self._jobs[render_id] = job_state

        thread = threading.Thread(
            target=self._run_worker,
            args=(
                render_id,
                cmd,
                out_tmp,
                temp_files,
                safe_name,
                clean_sub,
                bool(req.save_to_outputs),
                total_duration_s,
                meta,
                project_snapshot,
                store,
                workflow_names or {},
            ),
            daemon=True,
        )
        with self._lock:
            self._threads[render_id] = thread
        thread.start()

        return self.get_status(render_id)  # type: ignore[return-value]

    def _run_worker(
        self,
        render_id: str,
        cmd: list[str],
        out_tmp: Path,
        temp_files: list[Path],
        safe_name: str,
        clean_sub: str,
        save_to_outputs: bool,
        total_duration_s: float,
        meta: dict[str, Any],
        project_snapshot: dict[str, Any],
        store,
        workflow_names: dict[str, str],
    ) -> None:
        stderr_tail: collections.deque[str] = collections.deque(maxlen=60)
        proc: subprocess.Popen[str] | None = None
        total_us = max(1, int(total_duration_s * 1_000_000))

        def _drain_stderr(pipe) -> None:
            try:
                for line in pipe:
                    stderr_tail.append(line.rstrip())
            except Exception:
                pass

        try:
            with self._lock:
                job = self._jobs.get(render_id)
                if not job or job["cancel_requested"]:
                    if job:
                        job["status"] = "cancelled"
                    return
                job["status"] = "running"

            proc = subprocess.Popen(
                cmd,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
                encoding="utf-8",
                errors="replace",
            )
            with self._lock:
                self._procs[render_id] = proc
                if self._jobs[render_id]["cancel_requested"]:
                    proc.terminate()

            err_thread = threading.Thread(target=_drain_stderr, args=(proc.stderr,), daemon=True)
            err_thread.start()

            if proc.stdout is not None:
                for raw_line in proc.stdout:
                    line = raw_line.strip()
                    out_us = _parse_out_time_us(line)
                    with self._lock:
                        job = self._jobs[render_id]
                        job["elapsed_ms"] = int((time.time() - job["started_at"]) * 1000)
                        if out_us is not None:
                            pct = min(0.99, max(0.0, out_us / total_us))
                            job["progress"] = round(pct, 4)

            ret = proc.wait()
            err_thread.join(timeout=2)

            with self._lock:
                cancelled = bool(self._jobs[render_id]["cancel_requested"])

            if cancelled:
                out_tmp.unlink(missing_ok=True)
                with self._lock:
                    job = self._jobs[render_id]
                    job["status"] = "cancelled"
                    job["elapsed_ms"] = int((time.time() - job["started_at"]) * 1000)
                return

            if ret != 0 or not out_tmp.is_file() or out_tmp.stat().st_size == 0:
                out_tmp.unlink(missing_ok=True)
                tail = "\n".join(stderr_tail).strip()
                msg = tail.splitlines()[-1] if tail else f"FFmpeg exited with code {ret}"
                with self._lock:
                    job = self._jobs[render_id]
                    job["status"] = "error"
                    job["error"] = msg
                    job["elapsed_ms"] = int((time.time() - job["started_at"]) * 1000)
                return

            if save_to_outputs:
                final_path = finalize_output_file(out_tmp, safe_name, clean_sub, meta=meta)
                project_snapshot["rendered_output"] = {
                    "filename": final_path.name,
                    "subfolder": clean_sub,
                }
                if not project_snapshot.get("project_name"):
                    project_snapshot["project_name"] = final_path.stem
                proj_path = project_path_for(final_path)
                proj_path.write_text(
                    json.dumps(project_snapshot, ensure_ascii=False, indent=2),
                    encoding="utf-8",
                )
                if store is not None:
                    try:
                        store.upsert_media_file(final_path.name, clean_sub, workflow_names=workflow_names)
                    except Exception:
                        pass
                st = final_path.stat()
                qs = f"?subfolder={urllib.parse.quote(clean_sub)}" if clean_sub else ""
                dl_qs = f"{qs}&download=true" if qs else "?download=true"
                proj_qs = f"?filename={urllib.parse.quote(final_path.name)}" + (
                    f"&subfolder={urllib.parse.quote(clean_sub)}" if clean_sub else ""
                )
                out_mtype = "image" if final_path.suffix.lower() in (".gif", ".webp") else "video"
                out_item = LibraryItem(
                    filename=final_path.name,
                    subfolder=clean_sub,
                    type="output",
                    url=f"/outputs/{urllib.parse.quote(final_path.name)}{qs}",
                    thumb=thumb_url(final_path.name, clean_sub),
                    size=int(st.st_size),
                    mtime=float(st.st_mtime),
                    media_type=out_mtype,
                    is_favorite=False,
                    workflow_id="video-editor",
                    workflow_name="Video Editor",
                    prompt_snippet="",
                    meta_source="sidecar",
                )
                with self._lock:
                    job = self._jobs[render_id]
                    job["status"] = "success"
                    job["progress"] = 1.0
                    job["elapsed_ms"] = int((time.time() - job["started_at"]) * 1000)
                    job["output_filename"] = final_path.name
                    job["subfolder"] = clean_sub
                    job["output"] = out_item
                    job["download_url"] = f"/outputs/{urllib.parse.quote(final_path.name)}{dl_qs}"
                    job["download_path"] = final_path
                    job["project_filename"] = proj_path.name
                    job["project_download_url"] = f"/video-editor/projects/from-output/download{proj_qs}"
                    job["project_path"] = proj_path
            else:
                final_tmp = self._tmp_renders_dir() / f"{render_id}_{safe_name}"
                out_tmp.replace(final_tmp)
                proj_fname = f"{Path(safe_name).stem}{PROJECT_SUFFIX}"
                proj_tmp = self._tmp_renders_dir() / f"{render_id}_{proj_fname}"
                proj_tmp.write_text(
                    json.dumps(project_snapshot, ensure_ascii=False, indent=2),
                    encoding="utf-8",
                )
                with self._lock:
                    job = self._jobs[render_id]
                    job["status"] = "success"
                    job["progress"] = 1.0
                    job["elapsed_ms"] = int((time.time() - job["started_at"]) * 1000)
                    job["output_filename"] = safe_name
                    job["download_url"] = f"/video-editor/jobs/{render_id}/download"
                    job["download_path"] = final_tmp
                    job["project_filename"] = proj_fname
                    job["project_download_url"] = f"/video-editor/jobs/{render_id}/project"
                    job["project_path"] = proj_tmp
        except Exception as exc:
            out_tmp.unlink(missing_ok=True)
            with self._lock:
                job = self._jobs.get(render_id)
                if job is not None:
                    job["status"] = "cancelled" if job["cancel_requested"] else "error"
                    if not job["cancel_requested"]:
                        job["error"] = str(exc)
                    job["elapsed_ms"] = int((time.time() - job["started_at"]) * 1000)
        finally:
            for tf in temp_files:
                tf.unlink(missing_ok=True)
            with self._lock:
                self._procs.pop(render_id, None)
                self._threads.pop(render_id, None)

    def get_status(self, render_id: str) -> VideoRenderStatus | None:
        with self._lock:
            job = self._jobs.get(render_id)
            if job is None:
                return None
            elapsed = job["elapsed_ms"]
            if job["status"] in ("queued", "running"):
                elapsed = int((time.time() - job["started_at"]) * 1000)
            return VideoRenderStatus(
                render_id=job["render_id"],
                status=job["status"],
                progress=float(job["progress"]),
                elapsed_ms=elapsed,
                total_duration_s=float(job["total_duration_s"]),
                output_filename=job["output_filename"],
                subfolder=job["subfolder"],
                save_to_outputs=bool(job["save_to_outputs"]),
                output=job["output"],
                download_url=job["download_url"],
                project_filename=job.get("project_filename"),
                project_download_url=job.get("project_download_url"),
                notice=job["notice"],
                error=job["error"],
            )

    def cancel(self, render_id: str) -> VideoRenderStatus | None:
        with self._lock:
            job = self._jobs.get(render_id)
            if job is None:
                return None
            if job["status"] in ("success", "error", "cancelled"):
                return self.get_status(render_id)
            job["cancel_requested"] = True
            proc = self._procs.get(render_id)
            if proc is not None:
                try:
                    proc.terminate()
                except Exception:
                    pass
        return self.get_status(render_id)

    def get_download_path(self, render_id: str) -> tuple[Path, str] | None:
        with self._lock:
            job = self._jobs.get(render_id)
            if job is None or job["status"] != "success":
                return None
            p = job.get("download_path")
            fname = job.get("output_filename") or "edited.mp4"
            if isinstance(p, Path) and p.is_file():
                return p, str(fname)
        return None

    def get_project_download_path(self, render_id: str) -> tuple[Path, str] | None:
        with self._lock:
            job = self._jobs.get(render_id)
            if job is None or job["status"] != "success":
                return None
            p = job.get("project_path")
            fname = job.get("project_filename") or f"edited{PROJECT_SUFFIX}"
            if isinstance(p, Path) and p.is_file():
                return p, str(fname)
        return None

    def close(self) -> None:
        with self._lock:
            procs = list(self._procs.values())
            for job in self._jobs.values():
                if job["status"] in ("queued", "running"):
                    job["cancel_requested"] = True
        for proc in procs:
            try:
                proc.terminate()
            except Exception:
                pass


VIDEO_RENDER_MANAGER = VideoRenderManager()


def generate_filmstrip_sprite(
    filename: str,
    subfolder: str = "",
    frames: int = 10,
) -> Path:
    """Generate and cache a horizontal JPEG sprite strip (160x90 tiles) for TrimRangeBar."""
    sub = (subfolder or "").replace("\\", "/").strip("/")
    src = output_path(filename, sub, "output")
    if not src.is_file():
        raise FileNotFoundError(f"Output not found: {filename}")

    n_frames = max(4, min(20, int(frames)))
    st = src.stat()
    cache_dir = (SETTINGS.storage_dir / "thumbs" / "filmstrips").resolve()
    cache_dir.mkdir(parents=True, exist_ok=True)
    key_raw = f"{src.resolve()}|{st.st_mtime_ns}|{st.st_size}|{n_frames}"
    key = hashlib.sha256(key_raw.encode("utf-8")).hexdigest()[:20]
    dest = cache_dir / f"fs_{key}.jpg"
    if dest.is_file() and dest.stat().st_size > 0:
        return dest

    info = probe_video(src, filename=filename, subfolder=sub)
    if info.get("error"):
        raise ValueError(str(info["error"]))

    dur = max(0.05, float(info["duration_s"]))
    sample_fps = n_frames / max(0.05, dur - 0.02)
    ff = _ffmpeg_bin()
    tmp = cache_dir / f".tmp_{uuid.uuid4().hex[:8]}_{key}.jpg"

    try:
        proc = subprocess.run(
            [
                ff,
                "-y",
                "-hide_banner",
                "-loglevel",
                "error",
                "-i",
                str(src),
                "-vf",
                f"fps={sample_fps:.6f},scale=160:90:force_original_aspect_ratio=increase,crop=160:90,tile={n_frames}x1",
                "-frames:v",
                "1",
                "-q:v",
                "4",
                str(tmp),
            ],
            capture_output=True,
            text=True,
            timeout=30,
        )
        if proc.returncode != 0 or not tmp.is_file() or tmp.stat().st_size == 0:
            tmp.unlink(missing_ok=True)
            subprocess.run(
                [
                    ff,
                    "-y",
                    "-hide_banner",
                    "-loglevel",
                    "error",
                    "-ss",
                    "0",
                    "-i",
                    str(src),
                    "-vf",
                    "scale=160:90:force_original_aspect_ratio=increase,crop=160:90",
                    "-frames:v",
                    "1",
                    "-q:v",
                    "4",
                    str(tmp),
                ],
                capture_output=True,
                text=True,
                timeout=15,
            )
        if not tmp.is_file() or tmp.stat().st_size == 0:
            raise RuntimeError(f"Failed to generate filmstrip for '{filename}'")
        tmp.replace(dest)
        return dest
    except Exception:
        tmp.unlink(missing_ok=True)
        raise


def _sanitize_frame_name(raw: str, source_filename: str, time_s: float) -> str:
    cleaned = (raw or "").strip()
    if "/" in cleaned or "\\" in cleaned or ".." in cleaned:
        raise ValueError("Frame filename cannot contain path separators")
    if not cleaned:
        safe_s = max(0.0, float(time_s))
        mins = int(safe_s // 60)
        rem = safe_s - mins * 60
        secs = int(rem)
        ms = int(round((rem - secs) * 1000))
        if ms >= 1000:
            secs += 1
            ms -= 1000
        src_stem = _safe_filename(Path(source_filename).stem).strip(".") or "video"
        return f"{src_stem}_frame_{mins:02d}m{secs:02d}s{ms:03d}.png"
    for known in (".png", ".jpg", ".jpeg", ".webp"):
        if cleaned.lower().endswith(known):
            cleaned = cleaned[: -len(known)]
            break
    stem = _safe_filename(cleaned).strip(".")
    if not stem:
        raise ValueError("Invalid frame filename")
    return f"{stem}.png"


def extract_video_frame(
    req: VideoExtractFrameRequest,
    *,
    store=None,
    workflow_names: dict[str, str] | None = None,
    manager: VideoRenderManager | None = None,
) -> VideoExtractFrameResponse:
    """Extract a lossless PNG frame at req.time_s with EOF seek safety."""
    sub = (req.subfolder or "").replace("\\", "/").strip("/")
    src = output_path(req.filename, sub, "output")
    if not src.is_file():
        raise FileNotFoundError(f"Output not found: {req.filename}")

    info = probe_video(src, filename=req.filename, subfolder=sub)
    if info.get("error"):
        raise ValueError(str(info["error"]))

    dur = max(0.05, float(info["duration_s"]))
    target_t = max(0.0, min(float(req.time_s or 0.0), max(0.0, dur - 0.001)))
    safe_name = _sanitize_frame_name(req.output_filename, req.filename, target_t)

    mgr = manager or VIDEO_RENDER_MANAGER
    clean_sub = _sanitize_subfolder(req.output_subfolder or "frames") if req.save_to_outputs else ""
    if req.save_to_outputs:
        _, tmp_png = prepare_temp_output(safe_name, clean_sub)
    else:
        tmp_png = mgr._tmp_renders_dir() / f".tmp_frame_{uuid.uuid4().hex[:10]}_{safe_name}"

    candidates: list[float] = [target_t]
    if target_t > max(0.0, dur - 0.25):
        for offset in (0.12, 0.30):
            cand = max(0.0, dur - offset)
            if all(abs(cand - c) > 0.01 for c in candidates):
                candidates.append(cand)
    if all(c > 0.01 for c in candidates):
        candidates.append(0.0)

    ff = _ffmpeg_bin()
    extracted = False
    last_err = ""
    try:
        for cand_t in candidates:
            tmp_png.unlink(missing_ok=True)
            proc = subprocess.run(
                [
                    ff,
                    "-y",
                    "-hide_banner",
                    "-loglevel",
                    "error",
                    "-ss",
                    f"{cand_t:.3f}",
                    "-i",
                    str(src),
                    "-frames:v",
                    "1",
                    "-c:v",
                    "png",
                    str(tmp_png),
                ],
                capture_output=True,
                text=True,
                timeout=30,
            )
            if proc.returncode == 0 and tmp_png.is_file() and tmp_png.stat().st_size > 0:
                extracted = True
                target_t = cand_t
                break
            last_err = (proc.stderr or "").strip()

        if not extracted:
            raise RuntimeError(last_err or f"Unable to extract frame from '{req.filename}'")

        with Image.open(tmp_png) as img:
            w, h = img.size

        meta = {
            "app": "forgehub",
            "workflow": "video-editor-frame",
            "workflow_name": "Video Editor Frame",
            "created": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            "parameters": {
                "source_filename": req.filename,
                "source_subfolder": sub,
                "time_s": round(target_t, 3),
            },
        }

        if req.save_to_outputs:
            final_path = finalize_output_file(tmp_png, safe_name, clean_sub, meta=meta)
            out_item: LibraryItem | None = None
            if store is not None:
                try:
                    upserted = store.upsert_media_file(
                        final_path.name,
                        clean_sub,
                        workflow_names=workflow_names or {},
                    )
                    if upserted is not None:
                        out_item = LibraryItem(**upserted)
                except Exception:
                    out_item = None

            qs = f"?subfolder={urllib.parse.quote(clean_sub)}" if clean_sub else ""
            dl_qs = f"{qs}&download=true" if qs else "?download=true"
            if out_item is None:
                st = final_path.stat()
                out_item = LibraryItem(
                    filename=final_path.name,
                    subfolder=clean_sub,
                    type="output",
                    url=f"/outputs/{urllib.parse.quote(final_path.name)}{qs}",
                    thumb=thumb_url(final_path.name, clean_sub),
                    size=int(st.st_size),
                    mtime=float(st.st_mtime),
                    media_type="image",
                    width=int(w),
                    height=int(h),
                    is_favorite=False,
                    workflow_id="video-editor-frame",
                    workflow_name="Video Editor Frame",
                    prompt_snippet="",
                    meta_source="embedded",
                )

            return VideoExtractFrameResponse(
                filename=final_path.name,
                subfolder=clean_sub,
                width=int(w),
                height=int(h),
                time_s=round(target_t, 3),
                save_to_outputs=True,
                url=f"/outputs/{urllib.parse.quote(final_path.name)}{qs}",
                download_url=f"/outputs/{urllib.parse.quote(final_path.name)}{dl_qs}",
                output=out_item,
            )

        final_tmp = mgr._tmp_renders_dir() / f"frame_{uuid.uuid4().hex[:10]}_{safe_name}"
        tmp_png.replace(final_tmp)
        frame_id = mgr.register_temp_frame(final_tmp, safe_name)
        return VideoExtractFrameResponse(
            filename=safe_name,
            subfolder="",
            width=int(w),
            height=int(h),
            time_s=round(target_t, 3),
            save_to_outputs=False,
            url=f"/video-editor/frames/{frame_id}",
            download_url=f"/video-editor/frames/{frame_id}?download=true",
            output=None,
        )
    except Exception:
        tmp_png.unlink(missing_ok=True)
        raise
