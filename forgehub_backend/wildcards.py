"""TagForge-style wildcard expansion for ForgeHub prompts.

Vendored from ComfyUI-TagForge (py/wildcards.py) with the ComfyUI-specific
dependencies removed — wildcard directories come from FORGEHUB_WILDCARD_DIRS
(colon-separated) instead of folder_paths.

Supports: __key__ wildcards, {a|b} option groups, {n::opt|m::opt} weights,
{min-max$$sep$$opts} multi-select ranges, N#__key__ quantifiers, nested YAML
wildcard trees (pmp/act/amzn -> __pmp/act/amzn__) and plain .txt lists.
"""

import fnmatch
import math
import os
import re
import threading
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
import yaml

from forgehub_backend.config import SETTINGS


def _split_wildcard_dirs(raw: str) -> List[str]:
    text = (raw or "").strip()
    if not text:
        return []
    if os.name == "nt":
        if ";" in text:
            return [p.strip() for p in text.split(";") if p.strip()]
        if ":" in text and not re.match(r"^[A-Za-z]:[/\\]", text):
            return [p.strip() for p in text.split(":") if p.strip()]
        return [text]
    return [p.strip() for p in text.split(":") if p.strip()]


def _has_explicit_wildcard_override() -> bool:
    if os.getenv("FORGEHUB_WILDCARD_DIRS"):
        return True
    bundled = getattr(SETTINGS, "_bundled_wildcard_dirs", SETTINGS.wildcard_dirs)
    return SETTINGS.wildcard_dirs != bundled


def get_user_wildcards_dir() -> Path:
    if _has_explicit_wildcard_override():
        dirs = _split_wildcard_dirs(SETTINGS.wildcard_dirs)
        if dirs:
            return Path(dirs[0]).expanduser().resolve()
    return SETTINGS.user_wildcards_dir.expanduser().resolve()


def get_wildcard_sources() -> List[Tuple[str, Path]]:
    raw_sources: List[Tuple[str, Path]] = []
    if _has_explicit_wildcard_override():
        for directory in _split_wildcard_dirs(SETTINGS.wildcard_dirs):
            raw_sources.append(("user", Path(directory)))
    else:
        user_dir = SETTINGS.user_wildcards_dir
        if user_dir.is_dir():
            raw_sources.append(("user", user_dir))
        synced = SETTINGS.synced_wildcards_dir
        if (synced / ".garage-manifest").exists() and any(
            f.is_file() and f.name != ".garage-manifest" for f in synced.rglob("*")
        ):
            raw_sources.append(("garage", synced))
        else:
            for directory in _split_wildcard_dirs(SETTINGS.wildcard_dirs):
                raw_sources.append(("bundled", Path(directory)))

    result: List[Tuple[str, Path]] = []
    seen = set()
    for source, directory in raw_sources:
        resolved = directory.expanduser().resolve()
        key = str(resolved)
        if key not in seen and resolved.is_dir():
            seen.add(key)
            result.append((source, resolved))
    return result


def get_wildcard_dirs() -> List[str]:
    return [str(path) for _, path in get_wildcard_sources()]


class WildcardLoader:
    _wildcards: Dict[str, List[str]] = {}
    _available: Dict[str, Path] = {}
    _meta: Dict[str, Dict[str, Any]] = {}
    _base_values: Dict[str, List[str]] = {}
    _base_files: Dict[str, Path] = {}
    _loaded: set = set()
    _dirs: List[str] = []
    _on_demand = False
    _lock = threading.RLock()
    _stamp: float = -1.0
    _last_check: float = 0.0
    CACHE_LIMIT_BYTES = 50 * 1024 * 1024

    QUANTIFIER_RE = re.compile(r"(?P<quantifier>\d+)#__(?P<keyword>[\w.\-+/*\\]+?)__", re.IGNORECASE)
    OPTION_RE = re.compile(r"(?<!\\)\{((?:[^{}]|(?<=\\)[{}])*?)(?<!\\)\}")
    WILDCARD_RE = re.compile(r"__([\w.\-+/*\\]+?)__")
    RANGE_RE = re.compile(r"^(?:(\d+)(?:-(\d*))?|-(\d+))$")

    @classmethod
    def load(cls, force: bool = False):
        with cls._lock:
            sources = get_wildcard_sources()
            current_dirs = [str(path) for _, path in sources]
            if not force and (cls._available or cls._wildcards):
                # Re-check file mtimes at most every 2s so new/edited wildcard
                # files in the watched dirs are picked up without a restart.
                now = time.monotonic()
                if now - cls._last_check > 2.0:
                    cls._last_check = now
                    force = current_dirs != cls._dirs or cls._dirs_stamp(sources) > cls._stamp
                if not force:
                    return
            cls.unload()
            cls._dirs = current_dirs
            cls._on_demand = cls._calculate_size(cls._dirs, cls.CACHE_LIMIT_BYTES) >= cls.CACHE_LIMIT_BYTES
            for source, directory in sources:
                cls._scan_directory(directory, source=source)
            cls._stamp = cls._dirs_stamp(sources)
            if not cls._on_demand:
                for key in list(cls._available):
                    cls._load_key(key)

    @classmethod
    def _dirs_stamp(cls, sources: Optional[List[Tuple[str, Path]]] = None) -> float:
        stamp = 0.0
        for _, directory in (sources if sources is not None else get_wildcard_sources()):
            for root, _, filenames in os.walk(directory, followlinks=True):
                for filename in filenames:
                    try:
                        stamp = max(stamp, (Path(root) / filename).stat().st_mtime)
                    except OSError:
                        pass
        return stamp

    @classmethod
    def refresh(cls):
        cls.load(force=True)

    @classmethod
    def unload(cls):
        with cls._lock:
            cls._wildcards = {}
            cls._available = {}
            cls._meta = {}
            cls._base_values = {}
            cls._base_files = {}
            cls._loaded = set()
            cls._dirs = []
            cls._on_demand = False
            cls._stamp = -1.0
            cls._last_check = 0.0

    @classmethod
    def get_wildcards_list(cls) -> List[str]:
        cls.load()
        with cls._lock:
            return [f"__{key}__" for key in sorted(set(cls._available) | set(cls._wildcards))]

    @classmethod
    def get_entry_meta(cls, keyword: str) -> Optional[Dict[str, Any]]:
        cls.load()
        key = cls._key_normalize(keyword)
        with cls._lock:
            meta = cls._meta.get(key)
            if meta is None:
                return None
            out = dict(meta)
            values = cls._load_key(key)
            out["count"] = len(values) if values is not None else 0
            if out.get("overridden") and out.get("base_count") is None:
                base_vals = cls.get_base_values(key)
                out["base_count"] = len(base_vals) if base_vals is not None else 0
            return out

    @classmethod
    def get_all_entries_meta(cls) -> Dict[str, Dict[str, Any]]:
        cls.load()
        with cls._lock:
            out: Dict[str, Dict[str, Any]] = {}
            for key in sorted(set(cls._available) | set(cls._wildcards)):
                meta = dict(cls._meta.get(key) or {})
                values = cls._load_key(key)
                meta["count"] = len(values) if values is not None else 0
                if meta.get("overridden") and meta.get("base_count") is None:
                    base_vals = cls.get_base_values(key)
                    meta["base_count"] = len(base_vals) if base_vals is not None else 0
                out[key] = meta
            return out

    @classmethod
    def get_base_values(cls, keyword: str) -> Optional[List[str]]:
        cls.load()
        key = cls._key_normalize(keyword)
        with cls._lock:
            if key in cls._base_values:
                return list(cls._base_values[key])
            base_file = cls._base_files.get(key)
            if base_file is not None and base_file.is_file():
                vals = cls._read_text_file(base_file)
                cls._base_values[key] = vals
                return list(vals)
            return None

    @classmethod
    def get_wildcard_value(cls, keyword: str) -> Optional[List[str]]:
        cls.load()
        key = cls._key_normalize(keyword)
        with cls._lock:
            value = cls._load_key(key)
            if value is not None:
                return value
            matches = cls._matching_keys(key)
            if not matches:
                return None
            options = []
            for matched_key in matches:
                options.extend(cls._load_key(matched_key) or [])
            return options or None

    @classmethod
    def process(cls, text: str, seed: Optional[int] = None,
                usage: Optional[Dict[str, Dict[str, int]]] = None,
                downvote_factor: float = 1.0) -> str:
        if not text:
            return ""
        cls.load()
        text = cls._remove_comments(text)
        random_gen = np.random.default_rng(seed)
        for _ in range(100):
            original = text
            text = cls.QUANTIFIER_RE.sub(
                lambda match: " ".join(f"__{match.group('keyword')}__" for _ in range(int(match.group('quantifier')))),
                text,
            )
            while True:
                text, count = cls.OPTION_RE.subn(
                    lambda match: cls._process_option_group(match, random_gen, usage, downvote_factor), text
                )
                if not count:
                    break
            text, wildcard_count = cls._replace_wildcards(text, random_gen, usage, downvote_factor)
            if not wildcard_count and text == original:
                break
        return text.replace(r"\{", "{").replace(r"\}", "}")

    @classmethod
    def _scan_directory(cls, directory: Path, source: str = "bundled"):
        for root, dirnames, filenames in os.walk(directory, followlinks=True):
            dirnames.sort()
            for filename in sorted(filenames):
                file_path = Path(root) / filename
                suffix = file_path.suffix.lower()
                if suffix not in {".txt", ".yaml", ".yml"}:
                    continue
                rel_file = file_path.relative_to(directory).as_posix()
                key = cls._key_normalize(str(file_path.relative_to(directory).with_suffix("")))
                if suffix == ".txt":
                    if key not in cls._available and key not in cls._wildcards:
                        cls._available[key] = file_path
                        cls._meta[key] = {
                            "source": source,
                            "file": str(file_path),
                            "rel_file": rel_file,
                            "format": "txt",
                            "readonly": source != "user",
                            "overridden": False,
                            "base_source": None,
                            "base_file": None,
                            "base_count": None,
                        }
                    else:
                        cls._record_override_base(key, source=source, file_path=file_path, base_file=file_path)
                else:
                    cls._load_yaml_file(file_path, source=source, rel_file=rel_file)

    @classmethod
    def _record_override_base(
        cls,
        key: str,
        *,
        source: str,
        file_path: Path,
        base_values: Optional[List[str]] = None,
        base_file: Optional[Path] = None,
    ):
        existing_meta = cls._meta.get(key)
        if existing_meta and existing_meta.get("source") == "user" and source != "user" and not existing_meta.get("overridden"):
            existing_meta["overridden"] = True
            existing_meta["base_source"] = source
            existing_meta["base_file"] = str(file_path)
            if base_values is not None:
                cls._base_values[key] = list(base_values)
                existing_meta["base_count"] = len(base_values)
            elif base_file is not None:
                cls._base_files[key] = base_file

    @classmethod
    def _load_key(cls, key: str) -> Optional[List[str]]:
        if key in cls._wildcards:
            return cls._wildcards[key]
        file_path = cls._available.get(key)
        if file_path is None:
            return None
        values = cls._read_text_file(file_path)
        cls._wildcards[key] = values
        cls._loaded.add(key)
        return values

    @classmethod
    def _load_yaml_file(cls, file_path: Path, source: str = "bundled", rel_file: str = ""):
        data = cls._read_yaml_file(file_path)
        if data is not None:
            cls._parse_yaml_data(data, source=source, file_path=file_path, rel_file=rel_file or file_path.name)

    @classmethod
    def _parse_yaml_data(cls, data: Any, prefix: str = "", source: str = "bundled",
                         file_path: Optional[Path] = None, rel_file: str = ""):
        if isinstance(data, dict):
            for key, value in data.items():
                cls._parse_yaml_data(
                    value,
                    f"{prefix}/{key}" if prefix else str(key),
                    source=source,
                    file_path=file_path,
                    rel_file=rel_file,
                )
        elif isinstance(data, list) and prefix:
            key = cls._key_normalize(prefix)
            values = [str(item) for item in data]
            if key not in cls._wildcards and key not in cls._available:
                cls._wildcards[key] = values
                cls._loaded.add(key)
                cls._meta[key] = {
                    "source": source,
                    "file": str(file_path) if file_path else "",
                    "rel_file": rel_file,
                    "format": "yaml",
                    "readonly": source != "user",
                    "overridden": False,
                    "base_source": None,
                    "base_file": None,
                    "base_count": None,
                }
            elif file_path is not None:
                cls._record_override_base(key, source=source, file_path=file_path, base_values=values)
        elif isinstance(data, (str, int, float)) and prefix:
            key = cls._key_normalize(prefix)
            values = [str(data)]
            if key not in cls._wildcards and key not in cls._available:
                cls._wildcards[key] = values
                cls._loaded.add(key)
                cls._meta[key] = {
                    "source": source,
                    "file": str(file_path) if file_path else "",
                    "rel_file": rel_file,
                    "format": "yaml",
                    "readonly": source != "user",
                    "overridden": False,
                    "base_source": None,
                    "base_file": None,
                    "base_count": None,
                }
            elif file_path is not None:
                cls._record_override_base(key, source=source, file_path=file_path, base_values=values)

    @staticmethod
    def _read_text_file(file_path: Path) -> List[str]:
        for encoding in ("utf-8", "ISO-8859-1"):
            try:
                lines = file_path.read_text(encoding=encoding).splitlines()
                return [line.strip() for line in lines if line.strip() and not line.strip().startswith("#")]
            except UnicodeDecodeError:
                continue
        return []

    @staticmethod
    def _read_yaml_file(file_path: Path) -> Any:
        for encoding in ("utf-8", "ISO-8859-1"):
            try:
                return yaml.safe_load(file_path.read_text(encoding=encoding))
            except UnicodeDecodeError:
                continue
            except yaml.YAMLError as error:
                print(f"Failed to read YAML file {file_path}: {error}")
                return None
        return None

    @staticmethod
    def _calculate_size(directories: List[str], limit: int) -> int:
        total = 0
        for directory in directories:
            for root, _, filenames in os.walk(directory, followlinks=True):
                for filename in filenames:
                    if Path(filename).suffix.lower() in {".txt", ".yaml", ".yml"}:
                        try:
                            total += (Path(root) / filename).stat().st_size
                        except OSError:
                            pass
                        if total >= limit:
                            return total
        return total

    @classmethod
    def _matching_keys(cls, pattern: str) -> List[str]:
        keys = sorted(set(cls._available) | set(cls._wildcards))
        if "*" in pattern:
            return [key for key in keys if fnmatch.fnmatchcase(key, pattern)]
        if "/" not in pattern:
            return [key for key in keys if key == pattern or key.endswith(f"/{pattern}") or
                    key.startswith(f"{pattern}/") or f"/{pattern}/" in key]
        return [key for key in keys if key.startswith(f"{pattern}/")]

    @classmethod
    def _replace_wildcards(cls, text: str, random_gen: np.random.Generator,
                           usage: Optional[Dict[str, Dict[str, int]]], factor: float) -> Tuple[str, int]:
        replacements = 0
        for match in list(cls.WILDCARD_RE.finditer(text)):
            raw = match.group(0)
            key = cls._key_normalize(match.group(1))
            options = cls.get_wildcard_value(key)
            if not options:
                continue
            replacement = cls._choose(options, key, random_gen, usage, factor)
            text = text.replace(raw, replacement, 1)
            replacements += 1
        return text, replacements

    @classmethod
    def _process_option_group(cls, match: re.Match, random_gen: np.random.Generator,
                              usage: Optional[Dict[str, Dict[str, int]]], factor: float) -> str:
        options = match.group(1).split("|")
        select_range = None
        separator = " "
        parts = options[0].split("$$")
        if len(parts) in (2, 3):
            select_range = cls._parse_range(parts[0].strip())
            if select_range is not None:
                separator = parts[1] if len(parts) == 3 else " "
                source = parts[-1]
                wildcard_matches = cls.WILDCARD_RE.findall(source)
                if len(options) == 1 and wildcard_matches:
                    options = []
                    for wildcard in wildcard_matches:
                        options.extend(cls.get_wildcard_value(wildcard) or [])
                else:
                    options[0] = source
        if not options:
            return ""
        count = 1 if select_range is None else cls._select_count(select_range, len(options), random_gen)
        if count <= 0:
            return ""
        selected = cls._choose_many(options, "__options__", count, random_gen, usage, factor)
        return separator.join(selected)

    @classmethod
    def _choose(cls, options: List[str], key: str, random_gen: np.random.Generator,
                usage: Optional[Dict[str, Dict[str, int]]], factor: float) -> str:
        return cls._choose_many(options, key, 1, random_gen, usage, factor)[0]

    @classmethod
    def _choose_many(cls, options: List[str], key: str, count: int, random_gen: np.random.Generator,
                     usage: Optional[Dict[str, Dict[str, int]]], factor: float) -> List[str]:
        weights, clean = cls._parse_probabilities(options)
        if usage is not None and factor < 1.0:
            counts = usage.get(key, {})
            weights = [weight * factor ** counts.get(value.strip(), 0) for weight, value in zip(weights, clean)]
        total = sum(weights)
        probabilities = None if total <= 0 else np.asarray(weights, dtype=float) / total
        count = min(count, len(clean))
        indices = np.atleast_1d(random_gen.choice(len(clean), size=count, replace=False, p=probabilities))
        selected = [clean[int(index)] for index in indices]
        if usage is not None:
            bucket = usage.setdefault(key, {})
            for value in selected:
                normalized = value.strip()
                bucket[normalized] = bucket.get(normalized, 0) + 1
        return selected

    @classmethod
    def _parse_probabilities(cls, options: List[str]) -> Tuple[List[float], List[str]]:
        weights = []
        clean = []
        for option in options:
            value = str(option)
            parts = value.split("::", 1)
            if len(parts) == 2 and cls._is_numeric(parts[0].strip()):
                weight = max(0.0, float(parts[0].strip()))
                value = parts[1]
            else:
                weight = 1.0
            weights.append(weight)
            clean.append(value)
        if weights and sum(weights) <= 0:
            weights = [1.0] * len(weights)
        return weights, clean

    @classmethod
    def _parse_range(cls, value: str) -> Optional[Tuple[int, int]]:
        match = cls.RANGE_RE.fullmatch(value)
        if not match:
            return None
        if match.group(3) is not None:
            return 1, int(match.group(3))
        minimum = int(match.group(1))
        maximum = int(match.group(2)) if match.group(2) else minimum
        return minimum, maximum

    @staticmethod
    def _select_count(select_range: Tuple[int, int], option_count: int,
                      random_gen: np.random.Generator) -> int:
        low, high = sorted(select_range)
        low = min(max(0, low), option_count)
        high = min(max(0, high), option_count)
        if low >= high:
            return low
        return int(random_gen.integers(low, high + 1))

    @staticmethod
    def _key_normalize(text: str) -> str:
        return text.replace("\\", "/").replace(" ", "-").lower()

    @staticmethod
    def _is_numeric(text: str) -> bool:
        try:
            return math.isfinite(float(text))
        except ValueError:
            return False

    @staticmethod
    def _remove_comments(text: str) -> str:
        return "\n".join(line for line in text.splitlines() if not line.lstrip().startswith("#"))
