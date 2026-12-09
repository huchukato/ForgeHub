"""JSON-backed persistence for Video Editor projects (.fhproj drafts + autosave).

Mirrors the JobStore editor-project API surface: save/list/get/delete.
Records live as individual JSON files under storage_dir/editor-projects/.
"""

from __future__ import annotations

import json
import threading
import time
import uuid
from pathlib import Path
from typing import Any

from forgehub_backend.config import SETTINGS
from forgehub_backend.files import thumb_url

_lock = threading.Lock()


def _projects_dir() -> Path:
    d = SETTINGS.storage_dir / "editor-projects"
    d.mkdir(parents=True, exist_ok=True)
    return d


def _path_for(project_id: str) -> Path:
    safe = "".join(c for c in project_id if c.isalnum() or c in "_-") or "proj"
    return _projects_dir() / f"{safe}.json"


def _normalize_subfolder(subfolder: str | None) -> str:
    return (subfolder or "").replace("\\", "/").strip("/")


def _summary(rec: dict[str, Any]) -> dict[str, Any]:
    t_file = str(rec.get("thumbnail_filename") or "")
    t_sub = _normalize_subfolder(str(rec.get("thumbnail_subfolder") or ""))
    return {
        "project_id": str(rec["project_id"]),
        "name": str(rec["name"]),
        "source_kind": "autosave" if rec.get("is_autosave") else "draft",
        "thumbnail": thumb_url(t_file, t_sub) if t_file else None,
        "segment_count": int(rec.get("segment_count") or 0),
        "total_duration_s": float(rec.get("total_duration_s") or 0.0),
        "updated_at": float(rec.get("updated_at") or 0.0),
        "created_at": float(rec.get("created_at") or 0.0),
        "output_filename": None,
        "output_subfolder": "",
        "project_filename": None,
        "missing_count": 0,
    }


def _load(project_id: str) -> dict[str, Any] | None:
    p = _path_for(project_id)
    if not p.is_file():
        return None
    try:
        return json.loads(p.read_text(encoding="utf-8"))
    except Exception:
        return None


def _write(rec: dict[str, Any]) -> None:
    _path_for(rec["project_id"]).write_text(
        json.dumps(rec, ensure_ascii=False, indent=2), encoding="utf-8"
    )


class EditorProjectStore:
    AUTOSAVE_PROJECT_ID = "__autosave__"

    def save_editor_project(
        self,
        *,
        name: str,
        project: dict[str, Any],
        project_id: str | None = None,
        is_autosave: bool = False,
        thumbnail_filename: str = "",
        thumbnail_subfolder: str = "",
        segment_count: int = 0,
        total_duration_s: float = 0.0,
    ) -> dict[str, Any]:
        clean_name = (name or "").strip()
        if is_autosave:
            pid = self.AUTOSAVE_PROJECT_ID
            clean_name = clean_name or "Autosave"
        else:
            if not clean_name:
                raise ValueError("Project name is required")
            pid = (project_id or "").strip() or f"proj_{uuid.uuid4().hex[:12]}"
            if pid == self.AUTOSAVE_PROJECT_ID:
                pid = f"proj_{uuid.uuid4().hex[:12]}"

        with _lock:
            existing = _load(pid)
            now = time.time()
            rec = {
                "project_id": pid,
                "name": clean_name[:120],
                "is_autosave": bool(is_autosave),
                "project": project,
                "thumbnail_filename": str(thumbnail_filename or ""),
                "thumbnail_subfolder": _normalize_subfolder(thumbnail_subfolder),
                "segment_count": int(segment_count),
                "total_duration_s": float(total_duration_s),
                "created_at": float(existing["created_at"]) if existing else now,
                "updated_at": now,
            }
            _write(rec)
            return _summary(rec)

    def list_editor_projects(self) -> tuple[dict[str, Any] | None, list[dict[str, Any]]]:
        autosave: dict[str, Any] | None = None
        drafts: list[dict[str, Any]] = []
        for p in sorted(_projects_dir().glob("*.json"), key=lambda f: f.stat().st_mtime, reverse=True):
            try:
                rec = json.loads(p.read_text(encoding="utf-8"))
            except Exception:
                continue
            summary = _summary(rec)
            if rec.get("is_autosave"):
                autosave = summary
            else:
                drafts.append(summary)
        return autosave, drafts

    def get_editor_project(self, project_id: str) -> dict[str, Any] | None:
        pid = (project_id or "").strip()
        if not pid:
            return None
        rec = _load(pid)
        if rec is None:
            return None
        summary = _summary(rec)
        summary["project"] = rec.get("project") or {}
        return summary

    def delete_editor_project(self, project_id: str) -> bool:
        pid = (project_id or "").strip()
        if not pid:
            return False
        p = _path_for(pid)
        if not p.is_file():
            return False
        try:
            p.unlink()
            return True
        except OSError:
            return False


EDITOR_PROJECTS = EditorProjectStore()
