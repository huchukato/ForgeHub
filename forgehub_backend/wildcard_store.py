"""Storage, validation, preview, import/export, and AI generation for ForgeHub wildcards."""

from __future__ import annotations

import fnmatch
import json
import os
import re
import secrets
import uuid
from pathlib import Path
from typing import Any, Literal

import yaml

from forgehub_backend.wildcards import WildcardLoader, get_user_wildcards_dir
from forgehub_backend.workflow_catalog import WorkflowCatalog

_ALLOWED_EXTS = {".yaml", ".yml", ".txt"}
_KEY_RE = re.compile(r"^[a-z0-9._-]+(/[a-z0-9._-]+)*$")
_MAX_KEY_DEPTH = 8
_MAX_PREVIEW_COUNT = 20
_MAX_AI_COUNT = 30


class _LiteralSafeDumper(yaml.SafeDumper):
    """YAML SafeDumper that renders multiline strings as literal '|' blocks."""


def _str_representer(dumper: yaml.SafeDumper, data: str) -> yaml.ScalarNode:
    style = "|" if "\n" in data else None
    return dumper.represent_scalar("tag:yaml.org,2002:str", data, style=style)


_LiteralSafeDumper.add_representer(str, _str_representer)


def _dump_yaml(data: Any) -> str:
    return yaml.dump(
        data,
        Dumper=_LiteralSafeDumper,
        allow_unicode=True,
        sort_keys=False,
        width=1000,
        default_flow_style=False,
    )


def normalize_key(raw: str) -> str:
    """Normalize and validate a wildcard key (no leading/trailing underscores)."""
    cleaned = (raw or "").strip().strip("_").strip()
    cleaned = WildcardLoader._key_normalize(cleaned)
    if not cleaned:
        raise ValueError("Wildcard key cannot be empty")
    if ".." in cleaned.split("/"):
        raise ValueError("Wildcard key cannot contain '..'")
    if cleaned.startswith("/") or cleaned.endswith("/") or "//" in cleaned:
        raise ValueError(f"Invalid wildcard key '{raw}'")
    parts = cleaned.split("/")
    if len(parts) > _MAX_KEY_DEPTH:
        raise ValueError(f"Wildcard key exceeds max depth ({_MAX_KEY_DEPTH})")
    if not _KEY_RE.fullmatch(cleaned):
        raise ValueError(
            "Wildcard key may only contain letters, numbers, '.', '_', '-', and '/' separators"
        )
    return cleaned


def _resolve_user_path(rel_path: str) -> Path:
    """Resolve a relative path safely inside the user wildcards directory."""
    raw = (rel_path or "").strip().replace("\\", "/").lstrip("/")
    if not raw or raw.startswith("/") or ".." in Path(raw).parts:
        raise ValueError(f"Invalid wildcard file path: '{rel_path}'")
    root = get_user_wildcards_dir().resolve()
    target = (root / raw).resolve()
    if not target.is_relative_to(root):
        raise ValueError("Path escapes user wildcards directory")
    if target.suffix.lower() not in _ALLOWED_EXTS:
        raise ValueError("Only .yaml, .yml, and .txt wildcard files are allowed")
    return target


def _atomic_write(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f".{path.name}.{uuid.uuid4().hex[:8]}.tmp")
    try:
        tmp.write_text(text, encoding="utf-8")
        os.replace(tmp, path)
    finally:
        tmp.unlink(missing_ok=True)


def _prune_empty_dirs(start: Path, stop_at: Path) -> None:
    cur = start
    stop_resolved = stop_at.resolve()
    while cur.resolve() != stop_resolved and cur.resolve().is_relative_to(stop_resolved):
        try:
            if cur.is_dir() and not any(cur.iterdir()):
                cur.rmdir()
                cur = cur.parent
            else:
                break
        except OSError:
            break


def parse_weighted_item(raw: str) -> dict[str, Any]:
    """Split an optional 'weight::text' entry into structured fields."""
    text = str(raw)
    parts = text.split("::", 1)
    if len(parts) == 2 and WildcardLoader._is_numeric(parts[0].strip()):
        weight = max(0.0, float(parts[0].strip()))
        return {"text": parts[1], "weight": weight, "raw": text}
    return {"text": text, "weight": 1.0, "raw": text}


def format_weighted_item(text: str, weight: float = 1.0) -> str:
    """Format a structured item back into TagForge wildcard syntax."""
    w = max(0.0, float(weight if weight is not None else 1.0))
    if abs(w - 1.0) < 1e-9:
        return text
    w_str = str(int(w)) if abs(w - round(w)) < 1e-9 else f"{w:g}"
    return f"{w_str}::{text}"


def _default_yaml_rel_for_key(key: str) -> str:
    parts = key.split("/")
    if len(parts) >= 3:
        return f"{parts[0]}/{parts[1]}.yaml"
    if len(parts) == 2:
        return f"{parts[0]}.yaml"
    return "custom.yaml"


def _find_child_key(mapping: dict[str, Any], segment: str) -> Any:
    if segment in mapping:
        return segment
    for k in mapping:
        if WildcardLoader._key_normalize(str(k)) == segment:
            return k
    return None


def _set_nested_yaml_key(data: Any, parts: list[str], values: list[str]) -> dict[str, Any]:
    if data is None:
        root: dict[str, Any] = {}
    elif isinstance(data, dict):
        root = dict(data)
    else:
        raise ValueError("Target YAML file root must be a mapping")

    cur: dict[str, Any] = root
    for seg in parts[:-1]:
        existing = _find_child_key(cur, seg)
        if existing is None:
            nxt: dict[str, Any] = {}
            cur[seg] = nxt
            cur = nxt
        else:
            val = cur[existing]
            if not isinstance(val, dict):
                raise ValueError(f"Cannot nest under '{seg}': already a list or value")
            cur = val

    leaf_existing = _find_child_key(cur, parts[-1])
    leaf_key = leaf_existing if leaf_existing is not None else parts[-1]
    cur[leaf_key] = values
    return root


def _delete_nested_yaml_key(data: Any, parts: list[str]) -> tuple[dict[str, Any] | None, bool]:
    if not isinstance(data, dict):
        return None, False

    def _del(node: dict[str, Any], idx: int) -> bool:
        seg = parts[idx]
        actual = _find_child_key(node, seg)
        if actual is None:
            return False
        if idx == len(parts) - 1:
            del node[actual]
            return True
        child = node[actual]
        if not isinstance(child, dict):
            return False
        removed = _del(child, idx + 1)
        if removed and len(child) == 0:
            del node[actual]
        return removed

    removed = _del(data, 0)
    return (data if data else None), removed


def _extract_yaml_keys(data: Any, prefix: str = "") -> dict[str, list[str]]:
    out: dict[str, list[str]] = {}
    if isinstance(data, dict):
        for k, v in data.items():
            nxt = f"{prefix}/{k}" if prefix else str(k)
            out.update(_extract_yaml_keys(v, nxt))
    elif isinstance(data, list) and prefix:
        out[WildcardLoader._key_normalize(prefix)] = [str(x) for x in data]
    elif isinstance(data, (str, int, float)) and prefix:
        out[WildcardLoader._key_normalize(prefix)] = [str(data)]
    return out


def _pattern_matches_key(pattern: str, target_key: str) -> bool:
    pat = WildcardLoader._key_normalize(pattern)
    if pat == target_key:
        return True
    if "*" in pat:
        return fnmatch.fnmatchcase(target_key, pat)
    if "/" not in pat:
        return (
            target_key == pat
            or target_key.endswith(f"/{pat}")
            or target_key.startswith(f"{pat}/")
            or f"/{pat}/" in target_key
        )
    return target_key.startswith(f"{pat}/")


def find_references(key: str, catalog: WorkflowCatalog | None = None) -> dict[str, Any]:
    """Find wildcards and workflow parameters that reference the given key."""
    norm = normalize_key(key)
    WildcardLoader.load()

    ref_wildcards: list[str] = []
    with WildcardLoader._lock:
        all_keys = sorted(set(WildcardLoader._available) | set(WildcardLoader._wildcards))
        for src_key in all_keys:
            if src_key == norm:
                continue
            vals = WildcardLoader._load_key(src_key) or []
            for item in vals:
                tokens = WildcardLoader.WILDCARD_RE.findall(item)
                if any(_pattern_matches_key(tok, norm) for tok in tokens):
                    ref_wildcards.append(src_key)
                    break

    ref_workflows: list[dict[str, str]] = []
    seen_wf: set[tuple[str, str]] = set()
    wf_catalog = catalog or WorkflowCatalog()
    for meta in wf_catalog.list_workflows():
        for param in meta.parameters:
            if not isinstance(param, dict):
                continue
            pkey = str(param.get("key") or "")
            wp = str(param.get("wildcard_prefix") or "").strip("/")
            if wp:
                wp_norm = WildcardLoader._key_normalize(wp)
                if norm == wp_norm or norm.startswith(f"{wp_norm}/"):
                    pair = (meta.id, pkey)
                    if pair not in seen_wf:
                        seen_wf.add(pair)
                        ref_workflows.append({"id": meta.id, "name": meta.name, "field": pkey})
            texts_to_scan: list[str] = []
            if isinstance(param.get("default"), str):
                texts_to_scan.append(param["default"])
            if isinstance(param.get("options"), list):
                texts_to_scan.extend(str(o) for o in param["options"])
            for txt in texts_to_scan:
                tokens = WildcardLoader.WILDCARD_RE.findall(txt)
                if any(_pattern_matches_key(tok, norm) for tok in tokens):
                    pair = (meta.id, pkey)
                    if pair not in seen_wf:
                        seen_wf.add(pair)
                        ref_workflows.append({"id": meta.id, "name": meta.name, "field": pkey})
                    break

    return {"wildcards": ref_wildcards, "workflows": ref_workflows}


def get_tree(
    query: str = "",
    search_content: bool = False,
    source: str = "all",
    prefix: str = "",
) -> dict[str, Any]:
    """List all wildcard keys with source/override metadata and summary counts."""
    entries_meta = WildcardLoader.get_all_entries_meta()
    q = (query or "").strip().lower()
    pref = WildcardLoader._key_normalize((prefix or "").strip().strip("_").lstrip("/"))

    counts = {"total": len(entries_meta), "user": 0, "overrides": 0, "garage": 0, "bundled": 0}
    entries: list[dict[str, Any]] = []

    for key, meta in entries_meta.items():
        src = meta.get("source", "bundled")
        overridden = bool(meta.get("overridden"))
        if src == "user":
            counts["user"] += 1
        elif src == "garage":
            counts["garage"] += 1
        else:
            counts["bundled"] += 1
        if overridden:
            counts["overrides"] += 1

        if source == "user" and src != "user":
            continue
        if source == "overrides" and not overridden:
            continue
        if source == "garage" and src != "garage":
            continue
        if source == "bundled" and src != "bundled":
            continue

        if pref:
            pref_clean = pref.rstrip("/")
            if not (key == pref_clean or key.startswith(f"{pref_clean}/")):
                continue

        if q:
            key_hit = q in key.lower()
            content_hit = False
            if not key_hit and search_content:
                vals = WildcardLoader.get_wildcard_value(key) or []
                content_hit = any(q in v.lower() for v in vals)
            if not key_hit and not content_hit:
                continue

        entries.append({
            "key": key,
            "token": f"__{key}__",
            "source": src,
            "overridden": overridden,
            "readonly": bool(meta.get("readonly", True)),
            "file": meta.get("file", ""),
            "rel_file": meta.get("rel_file", ""),
            "format": meta.get("format", "yaml"),
            "count": int(meta.get("count", 0)),
            "base_source": meta.get("base_source"),
            "base_count": meta.get("base_count"),
        })

    return {
        "entries": entries,
        "counts": counts,
        "user_dir": str(get_user_wildcards_dir()),
    }


def get_entry(key: str) -> dict[str, Any]:
    """Return full details and structured items for a single wildcard key."""
    norm = normalize_key(key)
    meta = WildcardLoader.get_entry_meta(norm)
    if meta is None:
        raise KeyError(f"Wildcard key '{norm}' not found")
    values = WildcardLoader.get_wildcard_value(norm) or []
    base_vals = WildcardLoader.get_base_values(norm) if meta.get("overridden") else None
    return {
        "key": norm,
        "token": f"__{norm}__",
        "source": meta.get("source", "bundled"),
        "overridden": bool(meta.get("overridden")),
        "readonly": bool(meta.get("readonly", True)),
        "file": meta.get("file", ""),
        "rel_file": meta.get("rel_file", ""),
        "format": meta.get("format", "yaml"),
        "items": [parse_weighted_item(v) for v in values],
        "base_source": meta.get("base_source"),
        "base_items": [parse_weighted_item(v) for v in base_vals] if base_vals is not None else None,
        "used_by": find_references(norm),
    }


def _clean_items_payload(items: list[dict[str, Any]]) -> list[str]:
    formatted: list[str] = []
    for item in items:
        text = str(item.get("text") if isinstance(item, dict) else getattr(item, "text", ""))
        weight = item.get("weight", 1.0) if isinstance(item, dict) else getattr(item, "weight", 1.0)
        if not text.strip():
            continue
        formatted.append(format_weighted_item(text.strip("\r"), float(weight)))
    if not formatted:
        raise ValueError("Wildcard must contain at least one non-empty item")
    return formatted


def save_entry(
    key: str,
    items: list[dict[str, Any]],
    target_file: str | None = None,
) -> dict[str, Any]:
    """Create or update a user wildcard key in wildcards-user/."""
    norm = normalize_key(key)
    formatted = _clean_items_payload(items)
    meta = WildcardLoader.get_entry_meta(norm)
    user_root = get_user_wildcards_dir().resolve()

    if meta is not None and meta.get("source") == "user" and not target_file:
        dest = Path(meta["file"]).resolve()
        if not dest.is_relative_to(user_root):
            raise PermissionError("Cannot modify read-only wildcard file")
        fmt = meta.get("format", "yaml")
    else:
        rel = target_file or _default_yaml_rel_for_key(norm)
        dest = _resolve_user_path(rel)
        fmt = "txt" if dest.suffix.lower() == ".txt" else "yaml"

    if fmt == "txt":
        _atomic_write(dest, "\n".join(formatted) + "\n")
    else:
        existing_data: Any = None
        if dest.is_file():
            existing_data = WildcardLoader._read_yaml_file(dest)
        updated = _set_nested_yaml_key(existing_data, norm.split("/"), formatted)
        _atomic_write(dest, _dump_yaml(updated))

    WildcardLoader.refresh()
    return get_entry(norm)


def delete_entry(key: str) -> dict[str, Any]:
    """Delete a user wildcard key (restoring any underlying Garage/bundled key)."""
    norm = normalize_key(key)
    meta = WildcardLoader.get_entry_meta(norm)
    if meta is None:
        raise KeyError(f"Wildcard key '{norm}' not found")
    if meta.get("source") != "user":
        raise PermissionError("Only user wildcards and overrides can be deleted")

    user_root = get_user_wildcards_dir().resolve()
    file_path = Path(meta["file"]).resolve()
    if not file_path.is_relative_to(user_root):
        raise PermissionError("Cannot delete files outside the user wildcards directory")

    if meta.get("format") == "txt":
        file_path.unlink(missing_ok=True)
        _prune_empty_dirs(file_path.parent, user_root)
    else:
        data = WildcardLoader._read_yaml_file(file_path) if file_path.is_file() else None
        remaining, removed = _delete_nested_yaml_key(data, norm.split("/"))
        if not removed:
            raise KeyError(f"Key '{norm}' was not found inside {file_path.name}")
        if remaining is None:
            file_path.unlink(missing_ok=True)
            _prune_empty_dirs(file_path.parent, user_root)
        else:
            _atomic_write(file_path, _dump_yaml(remaining))

    WildcardLoader.refresh()
    restored = WildcardLoader.get_entry_meta(norm) is not None
    return {"deleted": norm, "restored_base": restored}


def fork_entry(source_key: str, target_key: str | None = None) -> dict[str, Any]:
    """Clone a wildcard into wildcards-user/ (as an Override when target_key is omitted)."""
    src = normalize_key(source_key)
    meta = WildcardLoader.get_entry_meta(src)
    if meta is None:
        raise KeyError(f"Source wildcard '{src}' not found")
    values = WildcardLoader.get_wildcard_value(src)
    if values is None:
        raise KeyError(f"Source wildcard '{src}' has no values")

    dest_key = normalize_key(target_key) if target_key else src
    if dest_key != src and WildcardLoader.get_entry_meta(dest_key) is not None:
        existing_dest = WildcardLoader.get_entry_meta(dest_key)
        if existing_dest and existing_dest.get("source") == "user":
            raise ValueError(f"Target key '{dest_key}' already exists")

    items = [parse_weighted_item(v) for v in values]
    return save_entry(dest_key, items)


def rename_entry(old_key: str, new_key: str) -> dict[str, Any]:
    """Rename a user wildcard key and report any references to the old key."""
    src = normalize_key(old_key)
    dst = normalize_key(new_key)
    if src == dst:
        return {"entry": get_entry(src), "used_by_old": find_references(src)}

    src_meta = WildcardLoader.get_entry_meta(src)
    if src_meta is None:
        raise KeyError(f"Wildcard key '{src}' not found")
    if src_meta.get("source") != "user":
        raise PermissionError("Only user wildcards can be renamed")

    dst_meta = WildcardLoader.get_entry_meta(dst)
    if dst_meta is not None and dst_meta.get("source") == "user":
        raise ValueError(f"Destination key '{dst}' already exists")

    used_by_old = find_references(src)
    values = WildcardLoader.get_wildcard_value(src) or []
    items = [parse_weighted_item(v) for v in values]
    save_entry(dst, items)
    delete_entry(src)
    return {"entry": get_entry(dst), "used_by_old": used_by_old}


def read_raw_file(key: str = "", rel_path: str = "") -> dict[str, Any]:
    """Read raw YAML/TXT content for a key or relative user file path."""
    if key:
        norm = normalize_key(key)
        meta = WildcardLoader.get_entry_meta(norm)
        if meta is None:
            raise KeyError(f"Wildcard key '{norm}' not found")
        file_path = Path(meta["file"])
        return {
            "path": str(file_path),
            "rel_path": meta.get("rel_file") or file_path.name,
            "source": meta.get("source", "bundled"),
            "readonly": bool(meta.get("readonly", True)),
            "format": meta.get("format", "yaml"),
            "content": file_path.read_text(encoding="utf-8", errors="replace"),
        }

    if not rel_path:
        raise ValueError("Provide either 'key' or 'rel_path'")
    target = _resolve_user_path(rel_path)
    if not target.is_file():
        raise FileNotFoundError(f"User wildcard file '{rel_path}' not found")
    return {
        "path": str(target),
        "rel_path": target.relative_to(get_user_wildcards_dir().resolve()).as_posix(),
        "source": "user",
        "readonly": False,
        "format": "txt" if target.suffix.lower() == ".txt" else "yaml",
        "content": target.read_text(encoding="utf-8", errors="replace"),
    }


def write_raw_file(rel_path: str, content: str) -> dict[str, Any]:
    """Validate and atomically save a raw YAML/TXT file inside wildcards-user/."""
    target = _resolve_user_path(rel_path)
    fmt: Literal["yaml", "txt"] = "txt" if target.suffix.lower() == ".txt" else "yaml"
    validation = validate_content(mode=fmt, content=content, key=target.stem if fmt == "txt" else None)
    if not validation["valid"]:
        raise ValueError("; ".join(validation["errors"]))

    _atomic_write(target, content)
    WildcardLoader.refresh()
    return {
        "rel_path": target.relative_to(get_user_wildcards_dir().resolve()).as_posix(),
        "keys": validation["keys"],
        "warnings": validation["warnings"],
    }


def _has_unbalanced_braces(text: str) -> bool:
    cleaned = text.replace("\\\\", "").replace(r"\{", "").replace(r"\}", "")
    depth = 0
    for ch in cleaned:
        if ch == "{":
            depth += 1
        elif ch == "}":
            depth -= 1
            if depth < 0:
                return True
    return depth != 0


def _detect_cycle(start_key: str, graph: dict[str, list[str]], max_depth: int = 20) -> list[str] | None:
    def _dfs(node: str, trail: list[str]) -> list[str] | None:
        if len(trail) > max_depth:
            return None
        for nxt in graph.get(node, []):
            if nxt == start_key or nxt in trail:
                return [*trail, nxt]
            hit = _dfs(nxt, [*trail, nxt])
            if hit:
                return hit
        return None

    return _dfs(start_key, [start_key])


def validate_content(
    mode: Literal["yaml", "txt", "items"],
    content: str | None = None,
    items: list[dict[str, Any]] | None = None,
    key: str | None = None,
) -> dict[str, Any]:
    """Validate YAML/TXT syntax, balanced braces, missing references, cycles, and duplicates."""
    errors: list[str] = []
    warnings: list[str] = []
    key_map: dict[str, list[str]] = {}

    if mode == "yaml":
        try:
            parsed = yaml.safe_load(content or "")
        except yaml.YAMLError as exc:
            mark = getattr(exc, "problem_mark", None)
            loc = f" (line {mark.line + 1}, col {mark.column + 1})" if mark else ""
            errors.append(f"Invalid YAML syntax{loc}: {getattr(exc, 'problem', exc)}")
            return {"valid": False, "errors": errors, "warnings": warnings, "keys": [], "duplicate_count": 0}
        if parsed is None:
            errors.append("YAML file is empty")
            return {"valid": False, "errors": errors, "warnings": warnings, "keys": [], "duplicate_count": 0}
        if not isinstance(parsed, dict):
            errors.append("YAML root must be a mapping (key: [items])")
            return {"valid": False, "errors": errors, "warnings": warnings, "keys": [], "duplicate_count": 0}
        key_map = _extract_yaml_keys(parsed)
        if not key_map:
            errors.append("No wildcard lists or values found in YAML")
    elif mode == "txt":
        lines = [
            ln.strip()
            for ln in (content or "").splitlines()
            if ln.strip() and not ln.strip().startswith("#")
        ]
        if not lines:
            errors.append("TXT file has no non-empty entries")
        norm_key = normalize_key(key or "custom")
        key_map = {norm_key: lines}
    else:
        vals = []
        for it in (items or []):
            t = str(it.get("text") if isinstance(it, dict) else getattr(it, "text", ""))
            w = it.get("weight", 1.0) if isinstance(it, dict) else getattr(it, "weight", 1.0)
            if t.strip():
                vals.append(format_weighted_item(t.strip("\r"), float(w)))
        if not vals:
            errors.append("Wildcard must contain at least one non-empty item")
        norm_key = normalize_key(key) if key else "__draft__"
        key_map = {norm_key: vals}

    WildcardLoader.load()
    with WildcardLoader._lock:
        known_keys = sorted(set(WildcardLoader._available) | set(WildcardLoader._wildcards) | set(key_map))
        ref_graph: dict[str, list[str]] = {}
        for k in known_keys:
            vals_k = key_map[k] if k in key_map else (WildcardLoader._load_key(k) or [])
            refs: list[str] = []
            for v in vals_k:
                for tok in WildcardLoader.WILDCARD_RE.findall(v):
                    pat = WildcardLoader._key_normalize(tok)
                    for cand in known_keys:
                        if _pattern_matches_key(pat, cand):
                            refs.append(cand)
            ref_graph[k] = refs

    duplicate_count = 0
    for k, vals in key_map.items():
        seen_vals: set[str] = set()
        for idx, val in enumerate(vals, start=1):
            norm_val = val.strip()
            if norm_val in seen_vals:
                duplicate_count += 1
            seen_vals.add(norm_val)
            if _has_unbalanced_braces(val):
                warnings.append(f"[{k} #{idx}] Unbalanced '{{' / '}}' braces")
            for tok in WildcardLoader.WILDCARD_RE.findall(val):
                if not any(_pattern_matches_key(tok, cand) for cand in known_keys):
                    warnings.append(f"[{k} #{idx}] Unresolved wildcard __{tok}__")
        cycle = _detect_cycle(k, ref_graph)
        if cycle:
            warnings.append(f"Recursive cycle detected: {' -> '.join(cycle)}")

    return {
        "valid": len(errors) == 0,
        "errors": errors,
        "warnings": warnings,
        "keys": sorted(key_map.keys()),
        "duplicate_count": duplicate_count,
    }


def preview_expansion(
    template: str,
    count: int = 5,
    seed: int | None = None,
) -> dict[str, Any]:
    """Expand a wildcard template N times without running a job."""
    n = max(1, min(_MAX_PREVIEW_COUNT, int(count or 5)))
    samples: list[dict[str, Any]] = []
    has_unresolved = False

    for i in range(n):
        sample_seed = (int(seed) + i) if seed is not None else secrets.randbits(62)
        text = WildcardLoader.process(template, seed=sample_seed)
        unresolved = sorted(set(WildcardLoader.WILDCARD_RE.findall(text)))
        if unresolved:
            has_unresolved = True
        samples.append({
            "seed": sample_seed,
            "text": text,
            "unresolved": unresolved,
        })

    return {"samples": samples, "has_unresolved": has_unresolved}


def _unique_key_name(base_key: str) -> str:
    idx = 2
    while True:
        cand = f"{base_key}_{idx}"
        if WildcardLoader.get_entry_meta(cand) is None:
            return cand
        idx += 1


def import_wildcards(
    filename: str,
    content: str,
    target_namespace: str = "custom",
    conflict: Literal["skip", "overwrite", "rename"] = "rename",
    apply_namespace_to_yaml: bool = False,
) -> dict[str, Any]:
    """Import a .yaml/.yml or .txt wildcard file into wildcards-user/."""
    suffix = Path(filename or "import.txt").suffix.lower()
    if suffix not in _ALLOWED_EXTS:
        raise ValueError("Unsupported file format (expected .yaml, .yml, or .txt)")

    ns = normalize_key(target_namespace or "custom")
    imported: list[str] = []
    skipped: list[str] = []
    renamed: dict[str, str] = {}
    errors: list[str] = []

    extracted: dict[str, list[str]] = {}
    if suffix == ".txt":
        stem = normalize_key(Path(filename).stem or "imported").replace("/", "-")
        lines = [ln.strip() for ln in (content or "").splitlines() if ln.strip() and not ln.strip().startswith("#")]
        if not lines:
            raise ValueError("TXT file contains no non-empty entries")
        extracted[f"{ns}/{stem}"] = lines
    else:
        try:
            parsed = yaml.safe_load(content or "")
        except yaml.YAMLError as exc:
            raise ValueError(f"Invalid YAML syntax: {exc}") from exc
        raw_map = _extract_yaml_keys(parsed)
        if not raw_map:
            raise ValueError("No wildcard lists found in YAML file")
        for k, vals in raw_map.items():
            full_k = f"{ns}/{k}" if apply_namespace_to_yaml else k
            extracted[normalize_key(full_k)] = vals

    for orig_key, vals in extracted.items():
        if not vals:
            continue
        dest_key = orig_key
        existing = WildcardLoader.get_entry_meta(dest_key)
        if existing is not None:
            if conflict == "skip":
                skipped.append(orig_key)
                continue
            if conflict == "rename":
                dest_key = _unique_key_name(orig_key)
                renamed[orig_key] = dest_key
        try:
            items = [parse_weighted_item(v) for v in vals]
            save_entry(dest_key, items)
            imported.append(dest_key)
        except Exception as exc:
            errors.append(f"{orig_key}: {exc}")

    return {"imported": imported, "skipped": skipped, "renamed": renamed, "errors": errors}


def export_wildcards(
    scope: Literal["key", "namespace", "user_all"] = "user_all",
    key: str = "",
    fmt: Literal["yaml", "txt"] = "yaml",
) -> dict[str, str]:
    """Export a key, namespace, or all user wildcards as YAML or TXT."""
    entries_meta = WildcardLoader.get_all_entries_meta()

    if scope == "key":
        norm = normalize_key(key)
        if norm not in entries_meta:
            raise KeyError(f"Wildcard key '{norm}' not found")
        vals = WildcardLoader.get_wildcard_value(norm) or []
        safe_stem = norm.replace("/", "_")
        if fmt == "txt":
            return {
                "filename": f"{safe_stem}.txt",
                "mime": "text/plain; charset=utf-8",
                "content": "\n".join(vals) + ("\n" if vals else ""),
            }
        tree = _set_nested_yaml_key({}, norm.split("/"), vals)
        return {
            "filename": f"{safe_stem}.yaml",
            "mime": "application/yaml; charset=utf-8",
            "content": _dump_yaml(tree),
        }

    selected_keys: list[str] = []
    if scope == "namespace":
        ns = normalize_key(key)
        selected_keys = [
            k for k in entries_meta
            if k == ns or k.startswith(f"{ns}/")
        ]
        filename = f"{ns.replace('/', '_')}.yaml"
    else:
        selected_keys = [
            k for k, m in entries_meta.items()
            if m.get("source") == "user"
        ]
        filename = "forgehub-user-wildcards.yaml"

    if not selected_keys:
        raise ValueError("No matching wildcards found to export")

    if fmt == "txt":
        lines: list[str] = []
        for k in sorted(selected_keys):
            lines.append(f"# __{k}__")
            lines.extend(WildcardLoader.get_wildcard_value(k) or [])
            lines.append("")
        return {
            "filename": filename.rsplit(".", 1)[0] + ".txt",
            "mime": "text/plain; charset=utf-8",
            "content": "\n".join(lines),
        }

    tree_out: dict[str, Any] = {}
    for k in sorted(selected_keys):
        vals = WildcardLoader.get_wildcard_value(k) or []
        tree_out = _set_nested_yaml_key(tree_out, k.split("/"), vals)
    return {
        "filename": filename,
        "mime": "application/yaml; charset=utf-8",
        "content": _dump_yaml(tree_out),
    }


def _parse_ai_json_list(raw: str) -> list[str]:
    text = (raw or "").strip()
    if text.startswith("```"):
        text = re.sub(r"^```[a-zA-Z0-9_-]*\s*", "", text)
        text = re.sub(r"\s*```$", "", text)
    # Try direct JSON array or extract first [...] block
    for candidate in (text,):
        try:
            data = json.loads(candidate)
            if isinstance(data, list):
                return [str(x).strip() for x in data if str(x).strip()]
        except json.JSONDecodeError:
            pass
    match = re.search(r"\[[\s\S]*\]", text)
    if match:
        try:
            data = json.loads(match.group(0))
            if isinstance(data, list):
                return [str(x).strip() for x in data if str(x).strip()]
        except json.JSONDecodeError:
            pass
    # Fallback: strip bullet/number prefixes line by line
    lines: list[str] = []
    for ln in text.splitlines():
        cleaned = re.sub(r"^\s*(?:[-*]|\d+[.)])\s*", "", ln).strip().strip('"').strip("'")
        if cleaned:
            lines.append(cleaned)
    return lines


async def ai_generate_items(
    chat_proxy: Any,
    instruction: str,
    *,
    key: str = "",
    existing_items: list[str] | None = None,
    count: int = 10,
    use_syntax: bool = False,
    model: str = "",
) -> dict[str, Any]:
    """Generate new wildcard entries using the configured Prompt Assist LLM."""
    goal = (instruction or "").strip()
    if not goal:
        raise ValueError("Instruction is required")

    n = max(1, min(_MAX_AI_COUNT, int(count or 10)))
    existing = [str(x).strip() for x in (existing_items or []) if str(x).strip()]
    sample_existing = existing[:15]
    existing_norm = {x.lower() for x in existing}

    syntax_rule = (
        "You may use TagForge inline variation syntax like {option A|option B} or {|optional suffix} where natural."
        if use_syntax
        else "Write clean standalone prompt entries without {a|b} syntax unless specifically requested."
    )
    system_prompt = (
        "You generate prompt wildcard list entries for ForgeHub (ComfyUI TagForge format).\n"
        "Return ONLY a valid JSON array of strings, with no explanation, no numbering, and no markdown prose.\n"
        f"{syntax_rule}\n"
        "Match the language, granularity, and tone of the examples if provided, and avoid repeating existing entries."
    )
    user_parts = [f"Generate {n} distinct wildcard entries for: {goal}"]
    if key:
        user_parts.append(f"Target wildcard key: __{key}__")
    if sample_existing:
        user_parts.append("Existing entries (match style, do NOT repeat):\n" + "\n".join(f"- {s}" for s in sample_existing))

    content, _, _ = await chat_proxy.complete_llm(
        messages=[
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": "\n\n".join(user_parts)},
        ],
        model=model,
        temperature=0.8,
    )
    parsed = _parse_ai_json_list(content)
    deduped: list[dict[str, Any]] = []
    seen_new: set[str] = set()
    for entry in parsed:
        low = entry.lower()
        if low in existing_norm or low in seen_new:
            continue
        seen_new.add(low)
        deduped.append({"text": entry, "weight": 1.0})

    return {"items": deduped[:n], "raw_count": len(parsed)}
