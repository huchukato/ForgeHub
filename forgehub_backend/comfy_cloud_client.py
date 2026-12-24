"""Async HTTP client for Comfy Cloud (https://cloud.comfy.org).

Ported from IVIAI (Marcos Monteiro, BSL 1.1 — used with permission): auth,
user/balance, workflow userdata CRUD, asset upload/delete, job
submit/status/cancel and SSE event streaming with progress mapping.
"""

import json
import time
import urllib.parse
from pathlib import Path
from typing import Any

import aiohttp

from forgehub_backend.config import SETTINGS

COMFY_CLOUD_DEFAULT_URL = "https://cloud.comfy.org"


class ComfyCloudClient:
    """Async client wrapping Comfy API v2 (jobs/assets) and v1 Cloud API (user/userdata/object_info)."""

    def __init__(
        self,
        api_key: str | None = None,
        base_url: str | None = None,
        timeout_s: float = 120.0,
    ):
        self.api_key = (api_key if api_key is not None else SETTINGS.comfy_cloud_api_key).strip()
        raw_url = (base_url if base_url is not None else SETTINGS.comfy_cloud_base_url).strip()
        self.base_url = (raw_url or COMFY_CLOUD_DEFAULT_URL).rstrip("/")
        self._timeout_s = timeout_s
        self._session: aiohttp.ClientSession | None = None
        self._object_info_cache: dict[str, Any] | None = None
        self._object_info_ts: float = 0.0

    def auth_headers(self) -> dict[str, str]:
        if not self.api_key:
            raise RuntimeError("Comfy Cloud API key is not set")
        return {
            "X-API-Key": self.api_key,
            "Authorization": f"Bearer {self.api_key}",
        }

    def asset_content_url(self, asset_id: str) -> str:
        encoded = urllib.parse.quote(asset_id, safe="")
        return f"{self.base_url}/api/v2/assets/{encoded}/content"

    async def _session_or_new(self) -> aiohttp.ClientSession:
        headers = self.auth_headers()
        if self._session is None or self._session.closed:
            self._session = aiohttp.ClientSession(
                timeout=aiohttp.ClientTimeout(total=self._timeout_s),
                headers=headers,
            )
        return self._session

    async def close(self) -> None:
        if self._session and not self._session.closed:
            await self._session.close()
            self._session = None

    async def _request(self, method: str, path: str, **kwargs: Any) -> Any:
        session = await self._session_or_new()
        url = f"{self.base_url}{path}"
        async with session.request(method, url, **kwargs) as response:
            body = await response.text()
            if not response.ok:
                raise RuntimeError(f"Comfy Cloud {response.status}: {body[:500]}")
            if not body:
                return {}
            try:
                return json.loads(body)
            except json.JSONDecodeError as exc:
                raise RuntimeError(f"Comfy Cloud returned non-JSON response: {body[:500]}") from exc

    async def get_user(self) -> dict[str, Any]:
        """Authenticated user & subscription info (GET /api/user)."""
        data = await self._request("GET", "/api/user")
        return data if isinstance(data, dict) else {"raw": data}

    async def get_balance(self) -> dict[str, Any]:
        """Best-effort Comfy.org credit balance lookup; falls back to a portal URL."""
        portal_url = "https://platform.comfy.org"
        headers = self.auth_headers()
        timeout = aiohttp.ClientTimeout(total=10)
        comfy_credits_per_usd = 211.0

        def _extract_balance(payload: Any) -> dict[str, Any] | None:
            if not isinstance(payload, dict):
                return None
            for key in (
                "effective_balance_cents",
                "effective_balance_micros",
                "amount_cents",
                "amount_micros",
            ):
                val = payload.get(key)
                if isinstance(val, (int, float)) and not isinstance(val, bool):
                    usd = round(float(val) / 100.0, 2)
                    credits = int(round((float(val) / 100.0) * comfy_credits_per_usd))
                    pending_raw = payload.get("pending_charges_cents")
                    pending_credits = (
                        int(round((float(pending_raw) / 100.0) * comfy_credits_per_usd))
                        if isinstance(pending_raw, (int, float)) and not isinstance(pending_raw, bool)
                        else None
                    )
                    return {
                        "available": True,
                        "credits": credits,
                        "usd": usd,
                        "pending_credits": pending_credits,
                        "portal_url": portal_url,
                    }
            for key in ("credits", "credit_balance", "balance", "amount"):
                val = payload.get(key)
                if isinstance(val, (int, float)) and not isinstance(val, bool):
                    return {
                        "available": True,
                        "credits": int(round(float(val))),
                        "usd": None,
                        "pending_credits": None,
                        "portal_url": portal_url,
                    }
            return None

        async with aiohttp.ClientSession(timeout=timeout, headers=headers) as session:
            try:
                async with session.get("https://api.comfy.org/customers/balance") as resp:
                    if resp.ok:
                        data = await resp.json(content_type=None)
                        extracted = _extract_balance(data)
                        if extracted is not None:
                            return extracted
            except Exception:
                pass

        try:
            user_data = await self.get_user()
            extracted = _extract_balance(user_data)
            if extracted is not None:
                return extracted
        except Exception:
            pass

        return {
            "available": False,
            "credits": None,
            "usd": None,
            "pending_credits": None,
            "portal_url": portal_url,
            "reason": "api_unavailable",
        }

    async def get_object_info(
        self,
        force_refresh: bool = False,
        cache_ttl_s: float = 3600.0,
    ) -> dict[str, Any]:
        """ComfyUI node definitions (GET /api/object_info) with memory + disk cache."""
        now = time.time()
        if (
            not force_refresh
            and self._object_info_cache is not None
            and (now - self._object_info_ts) < cache_ttl_s
        ):
            return self._object_info_cache

        cache_path = SETTINGS.storage_dir / "cache" / "comfy_object_info.json"
        if not force_refresh and cache_path.is_file():
            try:
                age = now - cache_path.stat().st_mtime
                if age < cache_ttl_s:
                    cached = json.loads(cache_path.read_text(encoding="utf-8"))
                    if isinstance(cached, dict):
                        self._object_info_cache = cached
                        self._object_info_ts = now
                        return cached
            except Exception:
                pass

        data = await self._request("GET", "/api/object_info")
        if not isinstance(data, dict):
            raise RuntimeError("Comfy Cloud /api/object_info did not return a JSON object")
        self._object_info_cache = data
        self._object_info_ts = now
        try:
            cache_path.parent.mkdir(parents=True, exist_ok=True)
            cache_path.write_text(json.dumps(data), encoding="utf-8")
        except Exception:
            pass
        return data

    async def list_workflows(
        self,
        directory: str = "workflows/",
        recurse: bool = True,
        full_info: bool = True,
    ) -> list[Any]:
        """List user workflow files from Comfy Cloud (GET /api/userdata)."""
        params = {
            "dir": directory,
            "recurse": "true" if recurse else "false",
            "full_info": "true" if full_info else "false",
        }
        qs = urllib.parse.urlencode(params)
        try:
            data = await self._request("GET", f"/api/userdata?{qs}")
        except RuntimeError as exc:
            if "Comfy Cloud 404" in str(exc):
                return []
            raise
        return data if isinstance(data, list) else []

    @staticmethod
    def _wf_path(file_path: str) -> str:
        return file_path if "/" in file_path else f"workflows/{file_path}"

    async def download_workflow(self, file_path: str) -> dict[str, Any]:
        """Download a workflow JSON file from user data (GET /api/userdata/{file})."""
        encoded = urllib.parse.quote(self._wf_path(file_path), safe="")
        data = await self._request("GET", f"/api/userdata/{encoded}")
        if not isinstance(data, dict):
            raise RuntimeError(f"Workflow {file_path} did not return a JSON object")
        return data

    async def upload_workflow(
        self,
        file_path: str,
        workflow: dict[str, Any],
        overwrite: bool = True,
    ) -> dict[str, Any]:
        """Upload or update a workflow JSON file in user data (POST /api/userdata/{file})."""
        encoded = urllib.parse.quote(self._wf_path(file_path), safe="")
        qs = urllib.parse.urlencode({"overwrite": "true" if overwrite else "false"})
        data = await self._request(
            "POST",
            f"/api/userdata/{encoded}?{qs}",
            json=workflow,
        )
        return data if isinstance(data, dict) else {"result": data}

    async def delete_workflow(self, file_path: str) -> None:
        """Delete a workflow file from user data (DELETE /api/userdata/{file})."""
        encoded = urllib.parse.quote(self._wf_path(file_path), safe="")
        await self._request("DELETE", f"/api/userdata/{encoded}")

    async def upload_asset(
        self,
        data: bytes,
        filename: str,
        content_type: str = "application/octet-stream",
    ) -> dict[str, Any]:
        """Upload an input media asset (POST /api/v2/assets).

        Comfy API v2 streams multipart uploads and requires `content_type` and
        `file_path` to be sent *before* `file` (which must be the last part).
        """
        safe_path = Path(filename).name.lstrip(".") or "upload.bin"
        clean_ct = (content_type or "application/octet-stream").strip() or "application/octet-stream"
        form = aiohttp.FormData()
        form.add_field("content_type", clean_ct)
        form.add_field("file_path", safe_path)
        form.add_field("file", data, filename=safe_path, content_type=clean_ct)
        resp = await self._request("POST", "/api/v2/assets", data=form)
        return resp if isinstance(resp, dict) else {"result": resp}

    async def delete_asset(self, asset_id: str) -> bool:
        """Delete a remote asset record (DELETE /api/v2/assets/{id}).

        Returns True when deleted or already absent (404), False if asset_id is empty.
        """
        aid = (asset_id or "").strip()
        if not aid:
            return False
        session = await self._session_or_new()
        encoded = urllib.parse.quote(aid, safe="")
        url = f"{self.base_url}/api/v2/assets/{encoded}"
        async with session.request("DELETE", url) as response:
            if response.ok or response.status == 404:
                return True
            body = await response.text()
            raise RuntimeError(f"Comfy Cloud DELETE asset {response.status}: {body[:500]}")

    async def submit_job(
        self,
        prompt_graph: dict[str, Any],
        idempotency_key: str | None = None,
        extra_data: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        """Submit an API-format workflow graph for execution (POST /api/v2/jobs)."""
        headers: dict[str, str] = {}
        if idempotency_key:
            headers["Idempotency-Key"] = idempotency_key
        body: dict[str, Any] = {"workflow": prompt_graph}
        if extra_data:
            body["extra_data"] = extra_data
        resp = await self._request(
            "POST",
            "/api/v2/jobs",
            json=body,
            headers=headers or None,
        )
        if not isinstance(resp, dict):
            raise RuntimeError("Comfy Cloud /api/v2/jobs did not return a JSON object")
        return resp

    async def get_job_status(self, job_id: str) -> dict[str, Any]:
        """Job execution status and outputs (GET /api/v2/jobs/{id})."""
        encoded = urllib.parse.quote(job_id, safe="")
        resp = await self._request("GET", f"/api/v2/jobs/{encoded}")
        if not isinstance(resp, dict):
            raise RuntimeError(f"Comfy Cloud /api/v2/jobs/{job_id} did not return a JSON object")
        return resp

    async def cancel_job(self, job_id: str) -> dict[str, Any]:
        """Cancel a queued or running job (POST /api/v2/jobs/{id}/cancel)."""
        encoded = urllib.parse.quote(job_id, safe="")
        resp = await self._request("POST", f"/api/v2/jobs/{encoded}/cancel")
        return resp if isinstance(resp, dict) else {"result": resp}

    async def stream_job_events(self, job_id: str):
        """Yield (event_type, data_dict) from GET /api/v2/jobs/{id}/events (SSE)."""
        encoded = urllib.parse.quote(job_id, safe="")
        headers = {**self.auth_headers(), "Accept": "text/event-stream"}
        async with aiohttp.ClientSession(
            timeout=aiohttp.ClientTimeout(total=None, sock_read=60),
            headers=headers,
        ) as sess:
            async with sess.get(f"{self.base_url}/api/v2/jobs/{encoded}/events") as resp:
                if not resp.ok:
                    return
                ev_type = ""
                while not resp.content.at_eof():
                    raw_line = await resp.content.readline()
                    if not raw_line:
                        break
                    line = raw_line.decode("utf-8", errors="replace").rstrip("\r\n")
                    if not line:
                        ev_type = ""
                    elif line.startswith("event:"):
                        ev_type = line[6:].strip()
                    elif line.startswith("data:"):
                        try:
                            data = json.loads(line[5:].strip())
                            if isinstance(data, dict):
                                yield (ev_type or str(data.get("type") or ""), data)
                        except Exception:
                            pass

    @staticmethod
    def map_sse_event_to_progress(
        event_type: str,
        data: dict[str, Any],
        *,
        preview_seq: int | None = None,
    ) -> dict[str, Any] | None:
        """Map a Comfy Cloud API v2 SSE event to the unified JobProgress contract."""
        if not isinstance(data, dict):
            return None
        if event_type == "preview":
            raw_b64 = (
                data.get("data_base64")
                or data.get("b64")
                or data.get("image")
                or data.get("data")
            )
            if isinstance(raw_b64, str) and "," in raw_b64 and raw_b64.lstrip().startswith("data:"):
                raw_b64 = raw_b64.split(",", 1)[1]
            url_val = data.get("url")
            if not (isinstance(raw_b64, str) and raw_b64) and not (isinstance(url_val, str) and url_val):
                return None
            mime_type = str(data.get("content_type") or data.get("mime_type") or "image/jpeg")
            mt_low = mime_type.lower()
            media_type = "video" if ("video/" in mt_low or "mp4" in mt_low or "webm" in mt_low) else "image"
            node_raw = data.get("node_id") if data.get("node_id") not in (None, "") else data.get("node")
            return {
                "_preserve_progress": True,
                "stage": "sampling",
                "node_id": str(node_raw) if node_raw not in (None, "") else None,
                "node_type": data.get("node_type"),
                "updated_at": time.time(),
                "preview": {
                    "seq": int(data.get("seq") or preview_seq or 1),
                    "media_type": media_type,
                    "mime_type": mime_type,
                    "b64": raw_b64 if isinstance(raw_b64, str) and raw_b64 else None,
                    "url": url_val if isinstance(url_val, str) and url_val else None,
                    "updated_at": time.time(),
                },
            }
        if event_type in ("progress", "executing", "execution_start"):
            # Comfy Cloud API v2 uses {value: 0..1, step, steps, current_node, nodes_done, nodes_total};
            # legacy WS-style events use {value, max, node}. Support both seamlessly.
            raw_step = data.get("step")
            raw_steps = data.get("steps") if data.get("steps") is not None else data.get("total_steps")
            raw_val = data.get("value")
            raw_max = data.get("max")

            step: int | None = None
            total_steps: int | None = None
            pct: int | None = None

            if isinstance(raw_step, (int, float)) and isinstance(raw_steps, (int, float)) and raw_steps > 0:
                step = int(raw_step)
                total_steps = int(raw_steps)
                pct = min(100, max(0, round((step / total_steps) * 100)))
            elif isinstance(raw_val, (int, float)) and isinstance(raw_max, (int, float)) and raw_max > 0:
                step = int(raw_val)
                total_steps = int(raw_max)
                pct = min(100, max(0, round((step / total_steps) * 100)))
            elif isinstance(raw_val, (int, float)) and 0.0 <= float(raw_val) <= 1.0:
                pct = min(100, max(0, round(float(raw_val) * 100)))

            node_raw = (
                data.get("current_node")
                if data.get("current_node") not in (None, "")
                else (data.get("node") if data.get("node") not in (None, "") else data.get("node_id"))
            )
            node_id = str(node_raw) if node_raw not in (None, "") else None
            node_type = data.get("node_type")
            nodes_done = int(data["nodes_done"]) if isinstance(data.get("nodes_done"), (int, float)) else None
            nodes_total = int(data["nodes_total"]) if isinstance(data.get("nodes_total"), (int, float)) else None

            default_msg: str | None = None
            if step is not None and total_steps is not None:
                default_msg = f"{node_type} · {step}/{total_steps}" if node_type else f"{step}/{total_steps}"
            elif node_type:
                default_msg = str(node_type)
            elif node_id:
                default_msg = f"Node {node_id}"

            return {
                "stage": "sampling" if event_type == "progress" else "executing",
                "node_id": node_id,
                "node_type": node_type,
                "step": step,
                "total_steps": total_steps,
                "progress_pct": pct,
                "nodes_done": nodes_done,
                "nodes_total": nodes_total,
                "message": data.get("message") or default_msg,
                "updated_at": time.time(),
            }
        return None
