"""File handling for uploads and output retrieval."""

import base64
import hashlib
import hmac
import io
import json
import os
import re
import shutil
import struct
import subprocess
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
import zlib
from pathlib import Path

from PIL import Image

from forgehub_backend.config import SETTINGS


def _safe_filename(name: str) -> str:
    base = re.sub(r"[^a-zA-Z0-9_\.\-]", "_", name)
    return base.strip("_") or "file"


def save_uploaded_image(data: str, original_name: str = "upload.png") -> str:
    """Save a base64-encoded image to ComfyUI input folder and return filename."""
    if data.startswith("data:"):
        data = data.split(",", 1)[1]
    image_bytes = base64.b64decode(data)
    image = Image.open(io.BytesIO(image_bytes))
    if image.mode in ("RGBA", "P"):
        image = image.convert("RGB")
    elif image.mode != "RGB":
        image = image.convert("RGB")

    max_size = SETTINGS.max_image_pixels
    if max(image.width, image.height) > max_size:
        ratio = max_size / max(image.width, image.height)
        new_size = (int(image.width * ratio), int(image.height * ratio))
        image = image.resize(new_size, Image.Resampling.LANCZOS)

    filename = f"forgehub_{uuid.uuid4().hex[:12]}_{_safe_filename(original_name)}"
    if not filename.lower().endswith((".jpg", ".jpeg")):
        filename = f"{filename.rsplit('.', 1)[0]}.jpg"

    target_dir = _output_base("input")
    target_dir.mkdir(parents=True, exist_ok=True)
    image.save(target_dir / filename, "JPEG", quality=85)
    return filename


def _output_base(type_: str) -> Path:
    return (SETTINGS.storage_dir / ("uploads" if type_ == "input" else "outputs")).resolve()


_STORE_LOCK = threading.Lock()


def _output_dir(subfolder: str = "") -> Path:
    base = (SETTINGS.storage_dir / "outputs").resolve()
    target_dir = (base / subfolder).resolve() if subfolder else base
    if target_dir != base and base not in target_dir.parents:
        raise ValueError(f"Subfolder escapes storage directory: {subfolder}")
    target_dir.mkdir(parents=True, exist_ok=True)
    return target_dir


def _new_temp_output(target_dir: Path, filename: str) -> Path:
    safe = _safe_filename(filename)
    return target_dir / f".tmp_{uuid.uuid4().hex[:12]}_{safe}"


def _commit_temp_file(tmp_path: Path, target_dir: Path, filename: str) -> Path:
    """Atomically promote a completed temp file to a unique destination name."""
    base = _safe_filename(filename)
    resolved_dir = target_dir.resolve()
    stem = Path(base).stem
    suffix = Path(base).suffix
    with _STORE_LOCK:
        counter = 0
        while True:
            name = base if counter == 0 else f"{stem}_{counter}{suffix}"
            candidate = (resolved_dir / name).resolve()
            if resolved_dir not in candidate.parents and candidate != resolved_dir:
                raise ValueError(f"Path escapes storage directory: {filename}")
            if not candidate.exists():
                try:
                    os.link(tmp_path, candidate)
                    tmp_path.unlink(missing_ok=True)
                    return candidate
                except FileExistsError:
                    counter += 1
                    continue
                except OSError:
                    os.replace(tmp_path, candidate)
                    return candidate
            counter += 1


def _finalize_temp_output(tmp_path: Path, target_dir: Path, filename: str, meta: dict | None = None) -> Path:
    """Optionally embed metadata while hidden, commit atomically, and write sidecar if needed."""
    payload: str | None = None
    embedded = False
    ext = Path(_safe_filename(filename)).suffix.lower()
    if meta is not None:
        payload = json.dumps(meta, ensure_ascii=False)
        try:
            if ext == ".png":
                embedded = _embed_png(tmp_path, payload)
            elif ext in _EMBEDDABLE_CONTAINER:
                embedded = _embed_container(tmp_path, payload)
        except Exception:
            embedded = False
    final_path = _commit_temp_file(tmp_path, target_dir, filename)
    if payload is not None and (not embedded or ext in _EMBEDDABLE_CONTAINER):
        try:
            (final_path.parent / f"{final_path.name}{_META_SUFFIX}").write_text(payload, encoding="utf-8")
        except Exception:
            pass
    return final_path


def cleanup_stale_temps() -> int:
    """Remove orphaned hidden temp files left behind by an interrupted download or remux."""
    base = SETTINGS.storage_dir / "outputs"
    if not base.is_dir():
        return 0
    removed = 0
    for p in base.rglob("*"):
        if not p.is_file():
            continue
        if p.name.startswith(".tmp_") or ".embed_tmp" in p.name:
            try:
                p.unlink()
                removed += 1
            except OSError:
                pass
    return removed


def prepare_temp_output(filename: str, subfolder: str = "") -> tuple[Path, Path]:
    """Create the output subfolder if needed and return (target_dir, hidden_tmp_path)."""
    target_dir = _output_dir(subfolder)
    return target_dir, _new_temp_output(target_dir, filename)


def finalize_output_file(
    tmp_path: Path,
    filename: str,
    subfolder: str = "",
    meta: dict | None = None,
) -> Path:
    """Embed metadata while hidden, commit atomically, and write sidecar if needed."""
    target_dir = _output_dir(subfolder)
    return _finalize_temp_output(tmp_path, target_dir, filename, meta=meta)


def _store_output(filename: str, data: bytes, subfolder: str = "", root: str = "outputs") -> Path:
    target_dir = SETTINGS.storage_dir / root / subfolder if subfolder else SETTINGS.storage_dir / root
    target_dir.mkdir(parents=True, exist_ok=True)
    base = _safe_filename(filename)
    target = (target_dir / base).resolve()
    # Avoid overwriting earlier outputs that share the same ComfyUI filename.
    if target.exists():
        stem = Path(base).stem
        suffix = Path(base).suffix
        counter = 1
        while True:
            target = (target_dir / f"{stem}_{counter}{suffix}").resolve()
            if not target.exists():
                break
            counter += 1
    if target_dir.resolve() not in target.parents and target != target_dir.resolve():
        raise ValueError(f"Path escapes storage directory: {filename}")
    target.write_bytes(data)
    return target


def save_output_b64(filename: str, b64: str, subfolder: str = "", root: str = "outputs") -> Path:
    """Decode a base64 payload from a serverless job and store it locally."""
    return _store_output(filename, base64.b64decode(b64), subfolder, root)


def _sigv4_get(url: str, access_id: str, secret: str, region: str) -> bytes:
    """Signed S3 GET — RunPod's S3-compatible API does not support presigned
    URLs, so the handler's URL only carries host+bucket+key and we sign here."""
    import datetime
    u = urllib.parse.urlparse(url)
    host, path = u.netloc, u.path
    now = datetime.datetime.now(datetime.timezone.utc)
    amz_date, datestamp = now.strftime("%Y%m%dT%H%M%SZ"), now.strftime("%Y%m%d")
    payload_hash = hashlib.sha256(b"").hexdigest()
    headers = {"host": host, "x-amz-date": amz_date, "x-amz-content-sha256": payload_hash}
    signed = ";".join(sorted(headers))
    canon = f"GET\n{path}\n\n{''.join(f'{k}:{headers[k]}\n' for k in sorted(headers))}\n{signed}\n{payload_hash}"
    scope = f"{datestamp}/{region}/s3/aws4_request"
    sts = f"AWS4-HMAC-SHA256\n{amz_date}\n{scope}\n{hashlib.sha256(canon.encode()).hexdigest()}"
    def _hmac(k, m):
        return hmac.new(k, m.encode(), hashlib.sha256).digest()
    sk = _hmac(_hmac(_hmac(_hmac(("AWS4" + secret).encode(), datestamp), region), "s3"), "aws4_request")
    sig = hmac.new(sk, sts.encode(), hashlib.sha256).hexdigest()
    auth = f"AWS4-HMAC-SHA256 Credential={access_id}/{scope}, SignedHeaders={signed}, Signature={sig}"
    req = urllib.request.Request(url.split("?")[0], headers={
        "Authorization": auth, "x-amz-date": amz_date,
        "x-amz-content-sha256": payload_hash, "User-Agent": "forgehub"})
    with urllib.request.urlopen(req, timeout=600) as resp:
        return resp.read()


def save_output_url(filename: str, url: str, headers: dict | None = None) -> Path:
    """Download an output URL (S3 offload, cloud assets) and store it."""
    host = urllib.parse.urlparse(url).netloc
    s3_host = urllib.parse.urlparse(SETTINGS.runpod_s3_endpoint or "https://x").netloc
    use_sigv4 = s3_host and host == s3_host and SETTINGS.runpod_s3_access_id
    req_headers = {"User-Agent": "forgehub", **(headers or {})}

    def _fetch() -> bytes:
        if use_sigv4:
            region = SETTINGS.runpod_s3_region or SETTINGS.runpod_s3_datacenter.lower() or "us-east-1"
            return _sigv4_get(url, SETTINGS.runpod_s3_access_id, SETTINGS.runpod_s3_access_secret, region)
        req = urllib.request.Request(url, headers=req_headers)
        with urllib.request.urlopen(req, timeout=600) as resp:
            return resp.read()

    last_exc = None
    for attempt in range(3):
        try:
            return _store_output(filename, _fetch())
        except urllib.error.HTTPError as exc:
            if exc.code < 500:
                raise
            last_exc = exc
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            last_exc = exc
        time.sleep(2 * (attempt + 1))
    raise last_exc


# --- Generation metadata embedded in output files -----------------------------
# The raw request parameters (prompt still containing __wildcards__), workflow
# id and the ShowText trace (expanded prompt, final QwenVL prompt) are embedded
# so the files themselves are the prompt history.

META_KEYWORD = "forgehub"
_EMBEDDABLE_CONTAINER = (".mp4", ".mov", ".webm", ".mkv", ".mp3", ".wav", ".flac", ".ogg", ".m4a")
_META_SUFFIX = ".meta.json"
PROJECT_SUFFIX = ".fhproj.json"


def is_sidecar_filename(name: str) -> bool:
    return name.endswith((_META_SUFFIX, PROJECT_SUFFIX))


def project_path_for(video_path: Path) -> Path:
    return video_path.parent / f"{video_path.stem}{PROJECT_SUFFIX}"


def find_project_path_for(video_path: Path) -> Path | None:
    stem_cand = project_path_for(video_path)
    if stem_cand.is_file():
        return stem_cand
    full_cand = video_path.parent / f"{video_path.name}{PROJECT_SUFFIX}"
    if full_cand.is_file():
        return full_cand
    return None


def _png_text_chunk(keyword: str, text: str) -> bytes:
    data = keyword.encode("latin-1") + b"\x00" + text.encode("utf-8")
    return struct.pack(">I", len(data)) + b"tEXt" + data + struct.pack(">I", zlib.crc32(b"tEXt" + data))


def _embed_png(path: Path, payload: str) -> bool:
    raw = path.read_bytes()
    if not raw.startswith(b"\x89PNG\r\n\x1a\n") or len(raw) < 12:
        return False
    # Insert the new tEXt chunk just before the trailing IEND (12 bytes).
    path.write_bytes(raw[:-12] + _png_text_chunk(META_KEYWORD, payload) + raw[-12:])
    return True


def _ffmpeg_bin() -> str:
    """Locate ffmpeg: PATH first (dev), then common install paths (Electron apps
    get a minimal PATH), then the imageio-ffmpeg bundled binary."""
    exe = shutil.which("ffmpeg")
    if exe:
        return exe
    for cand in ("/opt/homebrew/bin/ffmpeg", "/usr/local/bin/ffmpeg", "/usr/bin/ffmpeg"):
        if Path(cand).is_file():
            return cand
    try:
        import imageio_ffmpeg
        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        return "ffmpeg"


def _embed_container(path: Path, payload: str) -> bool:
    tmp = path.with_name(f"{path.stem}.embed_tmp{path.suffix}")
    # mp4/mov drop unknown metadata keys unless they go into the udta atom.
    mov_tags = ["-movflags", "use_metadata_tags"] if path.suffix.lower() in (".mp4", ".mov", ".m4a") else []
    try:
        r = subprocess.run(
            [_ffmpeg_bin(), "-y", "-i", str(path), "-map", "0", "-c", "copy",
             *mov_tags, "-metadata", f"{META_KEYWORD}={payload}", str(tmp)],
            capture_output=True, timeout=180,
        )
        if r.returncode != 0:
            tmp.unlink(missing_ok=True)
            return False
        tmp.replace(path)
        return True
    except Exception:
        tmp.unlink(missing_ok=True)
        return False


def _read_png_meta(path: Path) -> dict | None:
    try:
        data = path.read_bytes()
        if not data.startswith(b"\x89PNG\r\n\x1a\n"):
            return None
        off = 8
        while off + 8 <= len(data):
            length = struct.unpack(">I", data[off:off + 4])[0]
            ctype = data[off + 4:off + 8]
            if ctype == b"tEXt":
                body = data[off + 8:off + 8 + length]
                kw, _, val = body.partition(b"\x00")
                if kw.decode("latin-1", errors="replace") == META_KEYWORD:
                    return json.loads(val.decode("utf-8"))
            off += 12 + length
            if ctype == b"IEND":
                break
    except Exception:
        return None
    return None


def _ffprobe_bin() -> str:
    exe = shutil.which("ffprobe")
    if exe:
        return exe
    for cand in ("/opt/homebrew/bin/ffprobe", "/usr/local/bin/ffprobe", "/usr/bin/ffprobe"):
        if Path(cand).is_file():
            return cand
    ff = _ffmpeg_bin()
    sib = str(Path(ff).with_name("ffprobe"))
    return sib if Path(sib).is_file() else "ffprobe"


def _read_container_meta(path: Path) -> dict | None:
    try:
        r = subprocess.run(
            [_ffprobe_bin(), "-v", "quiet", "-show_entries", "format_tags",
             "-of", "json", str(path)],
            capture_output=True, timeout=15,
        )
        tags = json.loads(r.stdout).get("format", {}).get("tags", {})
        for key, val in tags.items():
            if key.lower() == META_KEYWORD:
                return json.loads(val)
    except Exception:
        return None
    return None


def write_output_meta(path: Path, meta: dict) -> None:
    """Embed generation metadata in the output file; sidecar as fallback."""
    payload = json.dumps(meta, ensure_ascii=False)
    ext = path.suffix.lower()
    ok = False
    try:
        if ext == ".png":
            ok = _embed_png(path, payload)
        elif ext in _EMBEDDABLE_CONTAINER:
            ok = _embed_container(path, payload)
    except Exception:
        ok = False
    if not ok or ext in _EMBEDDABLE_CONTAINER:
        (path.parent / f"{path.name}{_META_SUFFIX}").write_text(payload, encoding="utf-8")


def _read_comfy_prompt(path: Path) -> dict | None:
    """Extract the ComfyUI API-prompt JSON embedded by the save node."""
    try:
        data = path.read_bytes()
    except Exception:
        return None
    ext = path.suffix.lower()
    decoder = json.JSONDecoder()
    if ext in (".jpg", ".jpeg"):
        i = data.find(b"Prompt:{")
        if i < 0:
            return None
        try:
            obj, _ = decoder.raw_decode(data[i + 7:].decode("utf-8", "replace"))
            return obj
        except Exception:
            return None
    if ext == ".png":
        if not data.startswith(b"\x89PNG\r\n\x1a\n"):
            return None
        off = 8
        try:
            while off + 8 <= len(data):
                length = struct.unpack(">I", data[off:off + 4])[0]
                ctype = data[off + 4:off + 8]
                if ctype == b"tEXt":
                    body = data[off + 8:off + 8 + length]
                    kw, _, val = body.partition(b"\x00")
                    if kw.decode("latin-1", errors="replace") == "prompt":
                        obj, _ = decoder.raw_decode(val.decode("utf-8"))
                        return obj
                off += 12 + length
                if ctype == b"IEND":
                    break
        except Exception:
            return None
    return None


_PRESET_POSITIVE = {
    "Pony": "score_9, score_8_up, score_7_up",
    "Illustrious": "masterwork, masterpiece, best quality, detailed, high detail, very aesthetic",
    "Anima": "masterpiece, best quality, score_7",
}


def _expanded_prompt(prompt_json: dict) -> str:
    """The resolved text the sampler actually consumed (wildcards expanded
    plus the model-preset prefix WildcardProcessor adds at run time —
    populated_text stores only the expansion)."""
    texts = []
    for node in prompt_json.values():
        if not isinstance(node, dict):
            continue
        inputs = node.get("inputs") or {}
        val = inputs.get("populated_text")
        if not (isinstance(val, str) and val.strip()):
            continue
        prefix = _PRESET_POSITIVE.get(inputs.get("base_model") or "", "")
        val = val.lstrip()
        if prefix and not val.startswith(prefix):
            val = f"{prefix}, {val}"
        texts.append(val)
    return "\n\n".join(texts)


def read_output_meta(path: Path) -> dict | None:
    """Read embedded/sidecar metadata for an output file."""
    ext = path.suffix.lower()
    meta = None
    if ext == ".png":
        meta = _read_png_meta(path)
    elif ext in _EMBEDDABLE_CONTAINER:
        meta = _read_container_meta(path)
    if meta is None:
        sidecar = path.parent / f"{path.name}{_META_SUFFIX}"
        if sidecar.is_file():
            try:
                meta = json.loads(sidecar.read_text(encoding="utf-8"))
            except Exception:
                meta = None
    if ext in (".jpg", ".jpeg", ".png"):
        pj = _read_comfy_prompt(path)
        expanded = _expanded_prompt(pj) if pj else ""
        if expanded:
            meta = meta or {"app": "forgehub", "parameters": {}, "texts": {}}
            meta["prompt_expanded"] = expanded
    return meta


def save_uploaded_b64(data: str, original_name: str = "upload.png") -> str:
    """Store an upload under storage/uploads and return the filename."""
    if data.startswith("data:"):
        data = data.split(",", 1)[1]
    raw = base64.b64decode(data)
    filename = f"forgehub_{uuid.uuid4().hex[:12]}_{_safe_filename(original_name)}"
    target_dir = SETTINGS.storage_dir / "uploads"
    target_dir.mkdir(parents=True, exist_ok=True)
    (target_dir / filename).write_bytes(raw)
    return filename


def read_uploaded_b64(filename: str) -> str:
    """Return an upload from storage as base64 (to embed in a serverless job)."""
    path = (SETTINGS.storage_dir / "uploads" / _safe_filename(filename)).resolve()
    if not path.is_file():
        raise FileNotFoundError(f"Upload not found: {filename}")
    return base64.b64encode(path.read_bytes()).decode("ascii")


def read_uploaded_bytes(filename: str) -> tuple[bytes, str]:
    """Return an upload from storage as raw (bytes, original filename)."""
    safe = _safe_filename(filename)
    path = (SETTINGS.storage_dir / "uploads" / safe).resolve()
    if not path.is_file():
        raise FileNotFoundError(f"Upload not found: {filename}")
    return path.read_bytes(), safe


def output_path(filename: str, subfolder: str = "", type_: str = "output") -> Path:
    base = _output_base(type_)
    path = base
    if subfolder:
        path = path / subfolder
    path = (path / filename).resolve()
    if path != base and base not in path.parents:
        raise FileNotFoundError(f"Path escapes base directory: {filename}")
    return path


def read_output_file(filename: str, subfolder: str = "", type_: str = "output") -> bytes:
    path = output_path(filename, subfolder, type_)
    if not path.is_file():
        raise FileNotFoundError(f"Output not found: {filename}")
    return path.read_bytes()


def delete_output_file(filename: str, subfolder: str = "") -> None:
    path = output_path(filename, subfolder, "output")
    if not path.is_file():
        raise FileNotFoundError(f"Output not found: {filename}")
    path.unlink()
    (path.parent / f"{path.name}{_META_SUFFIX}").unlink(missing_ok=True)
    thumb_dir = SETTINGS.storage_dir / "thumbs"
    if thumb_dir.is_dir():
        for t in thumb_dir.glob(f"{_thumb_name(path)}_*.jpg"):
            t.unlink(missing_ok=True)


VIDEO_THUMB_EXTS = (".mp4", ".webm", ".mov")
IMAGE_THUMB_EXTS = (".png", ".jpg", ".jpeg", ".webp", ".gif")
THUMB_EXTS = VIDEO_THUMB_EXTS + IMAGE_THUMB_EXTS


def supports_thumbnail(filename: str) -> bool:
    return Path(filename).suffix.lower() in THUMB_EXTS


def thumb_url(filename: str, subfolder: str = "") -> str | None:
    if not supports_thumbnail(filename):
        return None
    qs = f"?subfolder={urllib.parse.quote(subfolder)}" if subfolder else ""
    return f"/outputs/{urllib.parse.quote(filename)}/thumb{qs}"


def _thumb_name(path: Path) -> str:
    return hashlib.sha1(str(path).encode()).hexdigest()[:10]


def _thumb_key(path: Path, mtime: int | None = None) -> str:
    mt = path.stat().st_mtime_ns if mtime is None else mtime
    return hashlib.sha1(f"{path}:{mt}".encode()).hexdigest()[:16]


def _extract_video_frame(path: Path, target: Path) -> bool:
    """Extract a single scaled JPEG frame via ffmpeg; retries at 0s for short videos."""
    ff = _ffmpeg_bin()
    for seek in ("0.5", "0"):
        target.unlink(missing_ok=True)
        cmd = [ff, "-y", "-ss", seek, "-i", str(path),
               "-frames:v", "1", "-vf", "scale=480:-2", "-q:v", "5", str(target)]
        r = subprocess.run(cmd, capture_output=True, timeout=30)
        if r.returncode == 0 and target.is_file() and target.stat().st_size > 0:
            return True
    return False


def thumbnail_path(filename: str, subfolder: str = "") -> Path | None:
    """Return (and lazily generate) a cached JPEG thumbnail for an output."""
    path = output_path(filename, subfolder, "output")
    if not path.is_file():
        raise FileNotFoundError(f"Output not found: {filename}")
    ext = path.suffix.lower()
    is_video = ext in VIDEO_THUMB_EXTS
    is_image = ext in IMAGE_THUMB_EXTS
    if not (is_video or is_image):
        return None
    thumb_dir = SETTINGS.storage_dir / "thumbs"
    thumb_dir.mkdir(parents=True, exist_ok=True)
    thumb = thumb_dir / f"{_thumb_name(path)}_{_thumb_key(path)}.jpg"
    if thumb.is_file() and thumb.stat().st_size > 0:
        return thumb
    # Unique temp file per call avoids collisions when left + right panels
    # request the same uncached thumbnail concurrently.
    tmp = thumb.with_name(f"{thumb.stem}.{uuid.uuid4().hex[:8]}.tmp.jpg")
    try:
        if is_video:
            if not _extract_video_frame(path, tmp):
                tmp.unlink(missing_ok=True)
                return None
        else:
            with Image.open(path) as img:
                img.thumbnail((480, 480))
                img.convert("RGB").save(tmp, "JPEG", quality=80)
        if not tmp.is_file() or tmp.stat().st_size == 0:
            tmp.unlink(missing_ok=True)
            return None
        try:
            tmp.replace(thumb)
        except OSError:
            # Another concurrent request may have written & locked thumb on Windows.
            tmp.unlink(missing_ok=True)
            if thumb.is_file() and thumb.stat().st_size > 0:
                return thumb
            return None
        return thumb
    except Exception:
        tmp.unlink(missing_ok=True)
        return None
