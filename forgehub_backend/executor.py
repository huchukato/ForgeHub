"""Workflow execution against a RunPod serverless endpoint (/run + /status)."""

# Serverless $/hr by RunPod GPU pool label (api.runpod.io catalog, Dec 2026).
# Only pools we actually deploy on — extend as needed.
GPU_HOURLY_USD = {
    "AMPERE_16": 0.58,
    "AMPERE_24": 0.75,
    "AMPERE_48": 1.22,
    "AMPERE_80": 2.99,
    "ADA_24": 1.34,
    "ADA_32_PRO": 1.89,
    "ADA_48_PRO": 1.89,
    "ADA_80_PRO": 5.89,
    "BLACKWELL_32": 1.15,
    "BLACKWELL_96": 3.69,
    "BLACKWELL_180": 12.19,
    "BLACKWELL_288": 13.99,
    "HOPPER_141": 6.99,
}

import asyncio
import base64
import copy
import datetime
import json
import mimetypes
import re
import urllib.parse
import uuid
from typing import Any

from forgehub_backend.config import SETTINGS
from forgehub_backend.files import read_output_meta, read_uploaded_b64, read_uploaded_bytes, save_output_b64, save_output_url, thumb_url, write_output_meta
from forgehub_backend.models import ExecutionStatus, OutputFile
from forgehub_backend.runpod_client import RunPodClient
from forgehub_backend.comfy_cloud_client import COMFY_CLOUD_DEFAULT_URL, ComfyCloudClient


def _apply_parameters(workflow: dict[str, Any], parameters: dict[str, Any]) -> dict[str, Any]:
    workflow = copy.deepcopy(workflow)
    for key, value in parameters.items():
        if ":" in key:
            node_id, widget = key.rsplit(":", 1)
        else:
            parts = key.split(".", 1)
            if len(parts) != 2:
                continue
            node_id, widget = parts
        node = workflow.get(node_id)
        if not isinstance(node, dict):
            continue
        inputs = node.setdefault("inputs", {})
        if "." in widget:
            state_key, inner = widget.split(".", 1)
            raw = inputs.get(state_key)
            try:
                state = json.loads(raw) if isinstance(raw, str) else None
            except (ValueError, TypeError):
                state = None
            if isinstance(state, dict):
                state[inner] = value
                inputs[state_key] = json.dumps(state, separators=(",", ":"))
            continue
        inputs[widget] = value
    return workflow


_CLOUD_SEED_MAX = 2**50


def _pin_seeds(prompt: dict[str, Any], seed: int | None) -> None:
    """Cloud jobs have no worker-side seed handling — bake it into the graph.
    seed None → randomize every seed input (form's "random")."""
    import random as _r
    for node in prompt.values():
        inputs = node.get("inputs") if isinstance(node, dict) else None
        if not isinstance(inputs, dict):
            continue
        for key in ("seed", "noise_seed"):
            if isinstance(inputs.get(key), (int, float)) and not isinstance(inputs[key], bool):
                inputs[key] = seed if seed is not None else _r.randrange(_CLOUD_SEED_MAX)


def _bypass_nodes(prompt: dict[str, Any], node_ids: list[str]) -> dict[str, Any]:
    """Physically remove bypassed-group nodes and rewire consumers.

    ComfyUI ignores "mode" in API format — the UI strips bypassed nodes
    itself before submitting. We do the same: each removed node forwards its
    `pipe` input (or first link input) so surviving downstream links keep a
    live source. Chains of adjacent dead nodes resolve transitively."""
    prompt = copy.deepcopy(prompt)
    dead = {str(n) for n in node_ids}
    through: dict[str, Any] = {}
    for nid in dead:
        inputs = (prompt.get(nid) or {}).get("inputs") or {}
        src = inputs.get("pipe")
        if not isinstance(src, list):
            src = next((v for v in inputs.values() if isinstance(v, list)), None)
        through[nid] = src
    for nid in dead:
        prompt.pop(nid, None)
    for node in prompt.values():
        inputs = node.get("inputs")
        if not isinstance(inputs, dict):
            continue
        for key, val in list(inputs.items()):
            if not (isinstance(val, list) and val and str(val[0]) in dead):
                continue
            out_idx = val[1] if len(val) > 1 else 0
            seen = set()
            while isinstance(val, list) and val and str(val[0]) in dead and str(val[0]) not in seen:
                seen.add(str(val[0]))
                val = through.get(str(val[0]))
            if val is None:
                del inputs[key]
            else:
                inputs[key] = [val[0], out_idx]
    return prompt


def _as_b64(value: str) -> str:
    """Pass through data:/base64 payloads; resolve stored upload filenames."""
    if value.startswith("data:"):
        return value.split(",", 1)[1]
    try:
        base64.b64decode(value, validate=True)
        if len(value) > 256:
            return value
    except Exception:
        pass
    try:
        return read_uploaded_b64(value)
    except FileNotFoundError:
        return value


_RUNPOD_BODY_LIMIT = 9 * 1024 * 1024  # /run rejects bodies over 10MiB
_MEDIA_CHUNK = 6 * 1024 * 1024        # raw bytes per media_put chunk


async def _upload_media_chunks(client: RunPodClient, name: str, raw: bytes) -> None:
    """Ship one file to the endpoint's shared volume as offset-written chunks."""
    jids = []
    for off in range(0, len(raw), _MEDIA_CHUNK):
        piece = base64.b64encode(raw[off:off + _MEDIA_CHUNK]).decode()
        jids.append(await client.run({"op": "media_put", "name": name, "offset": off, "data": piece}))
    for jid in jids:
        st = await client.wait_for_completion(jid, timeout=600, poll_interval=2)
        if st.get("status") != "COMPLETED":
            raise RuntimeError(f"media upload chunk failed ({st.get('status')}): {st.get('error') or 'no result'}")


async def _offload_large_media(client: RunPodClient, payload: dict[str, Any]) -> list[str]:
    """When the job body would exceed RunPod's 10MiB cap, move big base64 media
    onto the endpoint's shared volume and reference them as vol:<name>."""
    if len(json.dumps(payload).encode()) <= _RUNPOD_BODY_LIMIT:
        return []
    names: list[str] = []
    for key in ("images", "image", "video", "audio"):
        val = payload.get(key)
        items = val if isinstance(val, list) else ([val] if val else [])
        out: list[str] = []
        for i, item in enumerate(items):
            if not isinstance(item, str) or item.startswith(("http://", "https://", "vol:")) or len(item) < _MEDIA_CHUNK:
                out.append(item)
                continue
            try:
                raw = base64.b64decode(item, validate=True)
            except Exception:
                out.append(item)
                continue
            ext = {"video": ".mp4", "audio": ".wav"}.get(key, ".png")
            name = f"fh-{uuid.uuid4().hex[:10]}-{key}-{i}{ext}"
            await _upload_media_chunks(client, name, raw)
            names.append(name)
            out.append(f"vol:{name}")
        payload[key] = out if isinstance(val, list) else (out[0] if out else val)
    return names


def _resolve_media_bytes(value: str, default_name: str) -> tuple[bytes, str, str]:
    """Resolve a data URI, stored upload filename, or raw base64 string into (bytes, filename, mime)."""
    if value.startswith("data:"):
        header, b64_data = value.split(",", 1)
        mime = header[5:].split(";", 1)[0].strip() or "application/octet-stream"
        ext = mimetypes.guess_extension(mime) or ""
        fname = default_name if "." in default_name else f"{default_name}{ext}"
        return base64.b64decode(b64_data), fname, mime
    try:
        data, fname = read_uploaded_bytes(value)
        mime = mimetypes.guess_type(fname)[0] or "application/octet-stream"
        return data, fname, mime
    except FileNotFoundError:
        pass
    try:
        raw = base64.b64decode(value, validate=True)
        if len(value) > 256:
            mime = mimetypes.guess_type(default_name)[0] or "application/octet-stream"
            return raw, default_name, mime
    except Exception:
        pass
    raise FileNotFoundError(f"Upload not found or invalid media payload: {value[:64]}")


def _build_comfy_asset_ref(resp: dict[str, Any], fallback_name: str) -> Any:
    """Build a Comfy API v2 `core/ASSET` reference object from an upload response."""
    aid = str(resp.get("id") or "").strip()
    if not aid:
        return str(resp.get("name") or resp.get("filename") or fallback_name)
    info: dict[str, Any] = {"id": aid}
    if resp.get("hash"):
        info["hash"] = str(resp["hash"])
    fpath = str(resp.get("file_path") or resp.get("name") or resp.get("filename") or fallback_name).strip()
    if fpath:
        info["file_path"] = fpath
    return {"__type": "core/ASSET", "info": info}


def _connected_node_ids(prompt: dict[str, Any]) -> set[str]:
    """Node ids reachable from any output node by walking input links upstream."""
    sources: dict[str, set[str]] = {}
    outputs: set[str] = set()
    for nid, node in prompt.items():
        if not isinstance(node, dict):
            continue
        ct = str(node.get("class_type", ""))
        if ct.endswith(("Save", "Combine", "Output")) or "Save" in ct or "Combine" in ct or "Preview" in ct:
            outputs.add(str(nid))
        srcs = {str(v[0]) for v in (node.get("inputs") or {}).values()
                if isinstance(v, list) and v}
        sources[str(nid)] = srcs
    seen: set[str] = set()
    stack = list(outputs)
    while stack:
        nid = stack.pop()
        if nid in seen:
            continue
        seen.add(nid)
        stack.extend(sources.get(nid, ()))
    return seen


def _prune_nodes(prompt: dict[str, Any], node_ids: list[str]) -> dict[str, Any]:
    """Remove nodes by id and unlink them from downstream consumers, cascading
    to consumers whose inputs dict becomes empty."""
    prompt = copy.deepcopy(prompt)
    dead = {str(n) for n in node_ids if str(n) in prompt}
    while dead:
        for nid in dead:
            prompt.pop(nid, None)
        emptied: set[str] = set()
        for nid, node in prompt.items():
            if not isinstance(node, dict):
                continue
            inputs = node.get("inputs")
            if not isinstance(inputs, dict):
                continue
            for key in [k for k, v in inputs.items()
                        if isinstance(v, list) and v and str(v[0]) in dead]:
                del inputs[key]
            if not inputs:
                emptied.add(str(nid))
        dead = emptied
    return prompt


async def _upload_and_patch_comfy_cloud_media(
    client: ComfyCloudClient,
    prompt: dict[str, Any],
    payload: dict[str, Any],
    *,
    uploaded_asset_ids: list[str] | None = None,
) -> dict[str, Any]:
    """Upload input media via Comfy Cloud /api/v2/assets and patch loader nodes in the graph.

    Media bindings come from the job's ``media_targets`` map
    ({"images": ["<node_id>:<widget>"], ...}); kinds without targets fall back
    to the sequential loader walk (legacy behavior).
    """
    patched = copy.deepcopy(prompt)
    upload_cache: dict[tuple[str, str], Any] = {}
    default_names = {"images": "image.png", "video": "video.mp4", "audio": "audio.wav"}

    async def _upload_once(kind: str, item: str, fallback_name: str | None = None) -> Any:
        cache_key = (kind, item)
        if cache_key in upload_cache:
            return upload_cache[cache_key]
        data, fname, mime = _resolve_media_bytes(item, fallback_name or default_names.get(kind, "upload.bin"))
        resp = await client.upload_asset(data, fname, mime)
        if uploaded_asset_ids is not None and isinstance(resp, dict) and resp.get("id"):
            aid = str(resp["id"]).strip()
            if aid and aid not in uploaded_asset_ids:
                uploaded_asset_ids.append(aid)
        ref = _build_comfy_asset_ref(resp, fname)
        upload_cache[cache_key] = ref
        return ref

    targets = payload.get("media_targets") or {}
    patched_node_ids: set[str] = set()
    unbound: dict[str, list[str]] = {"images": [], "video": [], "audio": []}

    for kind in ("images", "video", "audio"):
        raw = payload.get(kind)
        values = [v for v in (raw if isinstance(raw, list) else [raw]) if isinstance(v, str) and v]
        want = [t for t in targets.get(kind) or [] if isinstance(t, str) and ":" in t]
        if want:
            for (target, val) in zip(want, values):
                nid, _, widget = target.rpartition(":")
                node = patched.get(nid)
                if node is not None and widget:
                    ref = await _upload_once(kind, val)
                    node.setdefault("inputs", {})[widget] = ref
                    patched_node_ids.add(nid)
                else:
                    unbound[kind].append(val)
            if len(values) > len(want):
                unbound[kind].extend(values[len(want):])
        else:
            unbound[kind] = values

    # Sequential fallback for unbound media (skip already-patched and orphan nodes)
    connected_ids = _connected_node_ids(patched)
    if unbound["images"]:
        img_refs = [await _upload_once("images", item, f"image_{i}.png") for i, item in enumerate(unbound["images"])]
        img_idx = 0
        for nid, node in patched.items():
            if nid in patched_node_ids or nid not in connected_ids or not isinstance(node, dict):
                continue
            ct = str(node.get("class_type") or "")
            if "LoadImage" in ct and img_idx < len(img_refs):
                node.setdefault("inputs", {})["image"] = img_refs[img_idx]
                patched_node_ids.add(nid)
                img_idx += 1

    if unbound["video"]:
        vid_refs = [await _upload_once("video", item, f"video_{i}.mp4") for i, item in enumerate(unbound["video"])]
        vid_idx = 0
        for nid, node in patched.items():
            if nid in patched_node_ids or not isinstance(node, dict):
                continue
            ct = str(node.get("class_type") or "")
            if "LoadVideo" in ct:
                widget = "file" if ct == "LoadVideo" else "video"
                ref = vid_refs[min(vid_idx, len(vid_refs) - 1)]
                node.setdefault("inputs", {})[widget] = ref
                patched_node_ids.add(nid)
                if vid_idx + 1 < len(vid_refs):
                    vid_idx += 1

    if unbound["audio"]:
        aud_refs = [await _upload_once("audio", item, f"audio_{i}.wav") for i, item in enumerate(unbound["audio"])]
        aud_idx = 0
        for nid, node in patched.items():
            if nid in patched_node_ids or not isinstance(node, dict):
                continue
            ct = str(node.get("class_type") or "")
            if "LoadAudio" in ct:
                ref = aud_refs[min(aud_idx, len(aud_refs) - 1)]
                node.setdefault("inputs", {})["audio"] = ref
                patched_node_ids.add(nid)
                if aud_idx + 1 < len(aud_refs):
                    aud_idx += 1

    # Prune orphaned LoadImage nodes (no downstream consumer) and, when the job
    # asks for it, any remaining unfed loader nodes.
    prune_all_unfed = bool(payload.get("prune_unfed_loaders"))
    extra_prune = [
        nid for nid, node in patched.items()
        if isinstance(node, dict)
        and any(tag in str(node.get("class_type") or "") for tag in ("LoadImage", "LoadVideo", "LoadAudio"))
        and nid not in patched_node_ids
        and (prune_all_unfed or nid not in connected_ids)
    ]
    if extra_prune:
        patched = _prune_nodes(patched, extra_prune)

    return patched


def _parse_ts_ms(val: Any) -> int | None:
    """Parse a Unix timestamp (seconds or milliseconds) or ISO-8601 string into epoch milliseconds."""
    if val is None or isinstance(val, bool):
        return None
    if isinstance(val, (int, float)):
        if val <= 0:
            return None
        return int(val * 1000) if val < 1e11 else int(val)
    if isinstance(val, str):
        s = val.strip()
        if not s:
            return None
        try:
            num = float(s)
            if num > 0:
                return int(num * 1000) if num < 1e11 else int(num)
        except ValueError:
            pass
        try:
            parsed = datetime.datetime.fromisoformat(s.replace("Z", "+00:00"))
            if parsed.tzinfo is None:
                parsed = parsed.replace(tzinfo=datetime.timezone.utc)
            return int(parsed.timestamp() * 1000)
        except ValueError:
            return None
    return None


def _normalize_comfy_cloud_status(raw: dict[str, Any], client: ComfyCloudClient) -> dict[str, Any]:
    """Normalize Comfy API v2 job status payload to RunPod-compatible structure."""
    status_raw = str(raw.get("status") or "").strip().lower()
    if status_raw in ("waiting_to_dispatch", "pending", "queued"):
        mapped = "IN_QUEUE"
    elif status_raw in ("in_progress", "running", "canceling"):
        mapped = "IN_PROGRESS"
    elif status_raw in ("completed", "success", "succeeded"):
        mapped = "COMPLETED"
    elif status_raw in ("cancelled", "canceled"):
        mapped = "CANCELLED"
    else:
        mapped = "FAILED"

    raw_err = raw.get("error_message") or raw.get("error")
    if isinstance(raw_err, dict):
        err_msg = raw_err.get("message") or json.dumps(raw_err)
    else:
        err_msg = raw_err
    out_list: list[dict[str, Any]] = []
    texts: dict[str, str] = {}

    if mapped == "COMPLETED":
        raw_outputs = raw.get("outputs")
        auth_headers = client.auth_headers() if client.api_key else None

        def _append_file_entry(entry: dict[str, Any], idx: int) -> None:
            aid = str(entry.get("asset_id") or entry.get("id") or "").strip()
            direct_url = entry.get("download_url") or entry.get("url")
            if isinstance(direct_url, str) and direct_url.startswith("/"):
                url = f"{client.base_url}{direct_url}"
            else:
                url = str(direct_url) if direct_url else (client.asset_content_url(aid) if aid else "")
            if not url:
                return
            kind = str(entry.get("kind") or entry.get("type") or "").lower()
            default_ext = ".mp4" if kind == "video" else (".mp3" if kind == "audio" else ".png")
            fname = str(entry.get("filename") or entry.get("name") or f"{aid or f'output_{idx}'}{default_ext}")
            out_item: dict[str, Any] = {"filename": fname, "url": url}
            if aid:
                out_item["asset_id"] = aid
            if auth_headers and url.startswith(client.base_url):
                out_item["headers"] = auth_headers
            out_list.append(out_item)

        if isinstance(raw_outputs, list):
            for idx, item in enumerate(raw_outputs):
                if not isinstance(item, dict):
                    continue
                kind = str(item.get("kind") or "").lower()
                if kind == "text" or ("text" in item and not item.get("url") and not item.get("download_url") and not item.get("asset_id") and not item.get("id")):
                    label = str(item.get("label") or item.get("name") or f"Text {idx + 1}")
                    texts[label] = str(item.get("text") or item.get("value") or "")
                else:
                    _append_file_entry(item, idx)
        elif isinstance(raw_outputs, dict):
            idx = 0
            for node_out in raw_outputs.values():
                if not isinstance(node_out, dict):
                    continue
                for media_key in ("images", "videos", "gifs", "audio"):
                    for entry in node_out.get(media_key) or []:
                        if isinstance(entry, dict):
                            _append_file_entry(entry, idx)
                            idx += 1

    create_ms = _parse_ts_ms(raw.get("create_time") or raw.get("created_at"))
    start_ms = _parse_ts_ms(raw.get("execution_start_time") or raw.get("started_at"))
    end_ms = _parse_ts_ms(
        raw.get("execution_end_time") or raw.get("completed_at") or raw.get("finished_at")
    )
    now_ms = int(datetime.datetime.now().timestamp() * 1000)

    delay_time: int | None = None
    exec_time: int | None = None
    if create_ms is not None:
        if start_ms is not None:
            delay_time = max(0, start_ms - create_ms)
            if end_ms is not None:
                exec_time = max(0, end_ms - start_ms)
            elif mapped == "IN_PROGRESS":
                exec_time = max(0, now_ms - start_ms)
        elif mapped == "IN_QUEUE":
            delay_time = max(0, now_ms - create_ms)
        elif end_ms is not None and mapped in ("CANCELLED", "FAILED"):
            delay_time = max(0, end_ms - create_ms)
            exec_time = 0

    normalized: dict[str, Any] = {
        "id": raw.get("id") or raw.get("job_id"),
        "status": mapped,
        "error": err_msg,
        "output": {"outputs": out_list, "texts": texts},
    }
    if delay_time is not None:
        normalized["delayTime"] = delay_time
    if exec_time is not None:
        normalized["executionTime"] = exec_time
    return normalized


class RunPodServerlessBackend:
    """Executes against a RunPod serverless endpoint (/run + /status).

    Workflows may pin a RunPod endpoint via their meta ("endpoint_id") — each
    endpoint gets a cached client, and jobs remember which endpoint they were
    queued on so /status polls hit the right one."""

    def __init__(self, client: RunPodClient | None = None):
        self.client = client or RunPodClient()
        self._clients: dict[str, RunPodClient] = {}
        self._job_endpoints: dict[str, str] = {}
        self._job_gpu_rate: dict[str, float] = {}
        self._endpoint_rates: dict[str, float] = {}
        self._job_meta: dict[str, dict[str, Any]] = {}
        self._done: dict[str, ExecutionStatus] = {}
        self._job_provider: dict[str, str] = {}
        self._comfy_clients: dict[str, ComfyCloudClient] = {}
        self._job_assets: dict[str, list[str]] = {}
        self._job_uploads: dict[str, list[str]] = {}
        self._sse_tasks: dict[str, asyncio.Task] = {}
        self._sse_progress: dict[str, dict[str, Any]] = {}

    def _client_for(self, endpoint_id: str | None) -> RunPodClient:
        if not endpoint_id or endpoint_id == SETTINGS.runpod_endpoint_id:
            return self.client
        if endpoint_id.startswith("http"):
            client = self._clients.get(endpoint_id)
            if client is None:
                client = self._clients[endpoint_id] = RunPodClient(
                    base_url=endpoint_id,
                    api_key=SETTINGS.modal_token or "none",
                    attach_s3=False)
            return client
        client = self._clients.get(endpoint_id)
        if client is None:
            client = self._clients[endpoint_id] = RunPodClient(endpoint_id=endpoint_id)
        return client

    def _comfy_client_for(self, base_url: str | None) -> ComfyCloudClient:
        resolved = (base_url or SETTINGS.comfy_cloud_base_url or COMFY_CLOUD_DEFAULT_URL).strip().rstrip("/")
        client = self._comfy_clients.get(resolved)
        if client is None or client.api_key != SETTINGS.comfy_cloud_api_key:
            client = self._comfy_clients[resolved] = ComfyCloudClient(
                api_key=SETTINGS.comfy_cloud_api_key,
                base_url=resolved,
            )
        return client

    def _start_cloud_sse(self, job_id: str, base_url: str) -> None:
        if job_id in self._sse_tasks:
            return
        self._sse_tasks[job_id] = asyncio.create_task(
            self._listen_cloud_sse(job_id, self._comfy_client_for(base_url)))

    async def _listen_cloud_sse(self, job_id: str, cc: ComfyCloudClient) -> None:
        try:
            async for ev_type, data in cc.stream_job_events(job_id):
                mapped = ComfyCloudClient.map_sse_event_to_progress(ev_type, data)
                if not mapped:
                    continue
                prev = self._sse_progress.get(job_id) or {}
                if mapped.get("_preserve_progress") and prev:
                    merged = dict(prev)
                    mapped = {k: v for k, v in mapped.items() if k != "_preserve_progress"}
                    merged.update(mapped)
                    mapped = merged
                self._sse_progress[job_id] = mapped
        except Exception as exc:
            print(f"[executor] cloud SSE ended for {job_id}: {exc}", flush=True)

    def _cloud_progress(self, job_id: str) -> dict[str, Any] | None:
        p = self._sse_progress.get(job_id)
        if not p:
            return None
        out: dict[str, Any] = {"stage": p.get("stage") or "running"}
        if p.get("progress_pct") is not None:
            out["pct"] = p["progress_pct"]
        if p.get("step") is not None:
            out["step"] = p["step"]
            out["of"] = p.get("total_steps")
        if p.get("nodes_done") is not None:
            out["done"] = p["nodes_done"]
            out["total"] = p.get("nodes_total")
        if p.get("message"):
            out["message"] = p["message"]
        if p.get("preview"):
            out["preview"] = p["preview"]
        return out

    async def _cleanup_cloud_assets(self, job_id: str, mode: str, completed_ok: bool) -> None:
        asset_ids = self._job_assets.pop(job_id, [])
        if not asset_ids or mode == "off":
            return
        if mode == "outputs" and not completed_ok:
            return
        cc = self._comfy_client_for(self._job_endpoints.get(job_id))
        for aid in asset_ids:
            try:
                await cc.delete_asset(aid)
            except Exception as exc:
                print(f"[executor] asset cleanup failed for {aid}: {exc}", flush=True)

    async def queue(self, workflow: dict[str, Any], parameters: dict[str, Any],
                    job_input: dict[str, Any] | None = None, client_id: str | None = None,
                    job_meta: dict[str, Any] | None = None,
                    public_endpoint: bool = False,
                    provider: str = "runpod") -> str:
        payload = dict(job_input or {})
        endpoint_id = payload.pop("endpoint_id", "")
        graph_params = {k: v for k, v in parameters.items() if ":" in k}
        for key, value in parameters.items():
            if ":" not in key:
                payload[key] = value
        if provider == "comfy_cloud":
            # Comfy Cloud: patch the graph locally, upload media as assets, submit.
            patched = _apply_parameters(workflow, graph_params)
            bypass_ids = payload.pop("bypass_nodes", None)
            if bypass_ids:
                patched = _bypass_nodes(patched, bypass_ids)
            seed = payload.pop("seed", None)
            if isinstance(seed, bool) or not isinstance(seed, (int, float)):
                seed = None
            _pin_seeds(patched, int(seed) if seed is not None else None)
            base_url = (endpoint_id or SETTINGS.comfy_cloud_base_url or COMFY_CLOUD_DEFAULT_URL).strip().rstrip("/")
            cc = self._comfy_client_for(base_url)
            uploaded_asset_ids: list[str] = []
            patched = await _upload_and_patch_comfy_cloud_media(
                cc, patched, payload, uploaded_asset_ids=uploaded_asset_ids)
            resp = await cc.submit_job(patched, idempotency_key=f"fh-{uuid.uuid4().hex}")
            job_id = str(resp.get("id") or resp.get("job_id") or "")
            if not job_id:
                raise RuntimeError(f"Comfy Cloud /api/v2/jobs did not return a job id: {resp}")
            self._job_endpoints[job_id] = base_url
            self._job_provider[job_id] = "comfy_cloud"
            self._job_assets[job_id] = uploaded_asset_ids
            if job_meta:
                self._job_meta[job_id] = job_meta
            self._start_cloud_sse(job_id, base_url)
            return job_id
        if public_endpoint:
            # Public Endpoints take the declared input fields only — no graph,
            # no bypass groups, no empty optional fields.
            payload.pop("bypass_nodes", None)
            for internal_key in ("workflow", "job_name"):
                payload.pop(internal_key, None)
            payload = {k: v for k, v in payload.items() if v is not None and v != ""}
        else:
            # Ship the full API-format graph inside the job — the handler runs its
            # standard patch pass (media upload, unet/lora needles, config presets)
            # on it, so the worker needs no baked workflow templates.
            patched = _apply_parameters(workflow, graph_params)
            bypass_ids = payload.pop("bypass_nodes", None)
            if bypass_ids:
                patched = _bypass_nodes(patched, bypass_ids)
            if patched:
                payload["prompt_graph"] = patched
            # Re-send node params raw: the worker re-applies them AFTER its
            # preset pass, so user values beat baked/preset ones (e.g. MMH3
            # config presets rewrite sampler/steps by class_type).
            if graph_params:
                payload["params"] = {**(payload.get("params") or {}), **graph_params}
        for media_key in ("images", "image", "video", "audio", "last_image",
                          "reference_images", "reference_videos", "reference_audio"):
            if payload.get(media_key):
                v = payload[media_key]
                payload[media_key] = [_as_b64(x) for x in v] if isinstance(v, list) else _as_b64(v)
        for ref_key in ("reference_images", "reference_videos", "reference_audio"):
            if ref_key in payload and not isinstance(payload[ref_key], list):
                payload[ref_key] = [payload[ref_key]]
        client = self._client_for(endpoint_id)
        uploads: list[str] = []
        if not public_endpoint:
            # Over the 10MiB body cap the media travel to the volume first
            # (media_put chunks), then the job references them as vol:<name>.
            uploads = await _offload_large_media(client, payload)
        job_id = await client.run(payload)
        self._job_endpoints[job_id] = endpoint_id
        if uploads:
            self._job_uploads[job_id] = uploads
        if job_meta:
            self._job_meta[job_id] = job_meta
        return job_id

    async def _rate_for(self, endpoint_id: str | None) -> float | None:
        """Serverless $/hr for the endpoint's GPU — cached per endpoint."""
        if not endpoint_id:
            return None
        if endpoint_id in self._endpoint_rates:
            return self._endpoint_rates[endpoint_id]
        try:
            from forgehub_backend.runpod_client import list_endpoints
            for ep in await list_endpoints():
                pools = [g.strip() for g in str(ep.get("gpus") or "").split(",") if g.strip()]
                self._endpoint_rates[ep["id"]] = next(
                    (GPU_HOURLY_USD[g] for g in pools if g in GPU_HOURLY_USD), 0.0) or None
        except Exception:
            self._endpoint_rates[endpoint_id] = None
        return self._endpoint_rates.get(endpoint_id)

    def _cost(self, job_id: str, elapsed_ms: int) -> float | None:
        rate = self._job_gpu_rate.get(job_id)
        return round(elapsed_ms / 3_600_000 * rate, 4) if rate else None

    def _schedule_upload_cleanup(self, job_id: str) -> None:
        names = self._job_uploads.pop(job_id, None)
        if names:
            asyncio.create_task(self._delete_uploads(job_id, names))

    async def _delete_uploads(self, job_id: str, names: list[str]) -> None:
        client = self._client_for(self._job_endpoints.get(job_id))
        for name in names:
            try:
                jid = await client.run({"op": "media_delete", "name": name})
                await client.wait_for_completion(jid, timeout=60, poll_interval=2)
            except Exception:
                pass  # best effort — the volume TTL sweeps strays anyway

    async def _cloud_status(self, job_id: str) -> ExecutionStatus:
        cc = self._comfy_client_for(self._job_endpoints.get(job_id))
        raw = await cc.get_job_status(job_id)
        result = _normalize_comfy_cloud_status(raw, cc)
        state = result.get("status", "")
        progress = self._cloud_progress(job_id)
        if state in ("IN_QUEUE", "IN_PROGRESS"):
            elapsed = max(int(result.get("delayTime") or 0), 0) + int(result.get("executionTime") or 0)
            return ExecutionStatus(
                prompt_id=job_id,
                status="running",
                remote_status=state,
                elapsed_ms=elapsed,
                progress=progress,
            )
        if state == "CANCELLED":
            await self._cleanup_cloud_assets(job_id, SETTINGS.comfy_cloud_remote_cleanup, False)
            self._done[job_id] = ExecutionStatus(prompt_id=job_id, status="cancelled")
            return self._done[job_id]
        if state != "COMPLETED":
            await self._cleanup_cloud_assets(job_id, SETTINGS.comfy_cloud_remote_cleanup, False)
            self._done[job_id] = ExecutionStatus(
                prompt_id=job_id,
                status="error",
                error=result.get("error") or f"Comfy Cloud job {state.lower()}",
            )
            return self._done[job_id]
        job_out = result.get("output") or {}
        texts: dict[str, str] = {}
        raw_texts = [(k, str(v).strip()) for k, v in (job_out.get("texts") or {}).items() if str(v).strip()]
        for k, sv in raw_texts:
            if any(sv != other and sv in other for _, other in raw_texts):
                continue
            if sv not in {t for t in texts.values()}:
                texts[k] = sv
        job_meta = self._job_meta.pop(job_id, {}) or {}
        meta = {
            "app": "forgehub",
            "workflow": job_meta.get("workflow", ""),
            "created": datetime.datetime.now().isoformat(timespec="seconds"),
            "parameters": job_meta.get("parameters", {}),
            "texts": texts,
            "provider": "comfy_cloud",
        }
        expanded_job = (job_meta.get("parameters_expanded") or {}).get("prompt")
        if isinstance(expanded_job, str) and expanded_job.strip():
            meta["prompt_expanded"] = expanded_job
        outputs: list[OutputFile] = []
        saved_paths = []
        download_errors = []
        seg_mode = job_meta.get("workflow") == "audiobook-tts"
        stamp = datetime.datetime.now().strftime("%m%d-%H%M%S")
        for index, item in enumerate(job_out.get("outputs", [])):
            filename = item.get("filename", "output.bin")
            if re.fullmatch(r"(?:result|output)[_-]?\d*\.\w+", filename):
                filename = "%s-%s_%d.%s" % (job_meta.get("workflow") or "cloud", stamp, index,
                                            filename.rsplit(".", 1)[-1])
            try:
                if item.get("url"):
                    saved = await asyncio.to_thread(
                        save_output_url, filename, item["url"], item.get("headers"))
                else:
                    saved = save_output_b64(filename, item.get("b64", ""), root="segments" if seg_mode else "outputs")
            except Exception as exc:
                print(f"[executor] output download failed for {filename}: {exc}", flush=True)
                download_errors.append(f"{filename}: {exc}")
                continue
            try:
                write_output_meta(saved, meta)
            except Exception:
                pass
            saved_paths.append(saved)
            stat = saved.stat()
            outputs.append(OutputFile(
                filename=saved.name,
                subfolder="",
                type="output",
                url=f"/{'segments' if seg_mode else 'outputs'}/{urllib.parse.quote(saved.name)}",
                remote_url=item.get("url"),
                thumb=thumb_url(saved.name),
                size=stat.st_size,
                mtime=stat.st_mtime,
            ))
        if download_errors and not outputs:
            await self._cleanup_cloud_assets(job_id, SETTINGS.comfy_cloud_remote_cleanup, False)
            return ExecutionStatus(
                prompt_id=job_id, status="error",
                error="Job completed but output download failed — " + "; ".join(download_errors),
            )
        for saved in saved_paths:
            expanded = (read_output_meta(saved) or {}).get("prompt_expanded")
            if isinstance(expanded, str) and expanded.strip() \
                    and not any(expanded.strip() in t or t in expanded.strip() for t in texts.values()):
                texts["Expanded prompt"] = expanded
                break
        await self._cleanup_cloud_assets(job_id, SETTINGS.comfy_cloud_remote_cleanup, True)
        task = self._sse_tasks.pop(job_id, None)
        if task and not task.done():
            task.cancel()
        self._done[job_id] = ExecutionStatus(
                prompt_id=job_id, status="success", outputs=outputs, texts=texts)
        return self._done[job_id]

    async def status(self, job_id: str) -> ExecutionStatus:
        if job_id in self._done:
            return self._done[job_id]
        if self._job_provider.get(job_id) == "comfy_cloud":
            return await self._cloud_status(job_id)
        if job_id not in self._job_gpu_rate:
            rate = await self._rate_for(self._job_endpoints.get(job_id))
            if rate:
                self._job_gpu_rate[job_id] = rate
        result = await self._client_for(self._job_endpoints.get(job_id)).status(job_id)
        state = result.get("status", "")
        if state not in ("IN_QUEUE", "IN_PROGRESS"):
            self._schedule_upload_cleanup(job_id)
        if state in ("IN_QUEUE", "IN_PROGRESS"):
            # delayTime goes negative on warm workers (a job that skips the queue), and would eat the execution time.
            elapsed = max(int(result.get("delayTime") or 0), 0) + int(result.get("executionTime") or 0)
            out = result.get("output")
            return ExecutionStatus(
                prompt_id=job_id,
                status="running",
                remote_status=state,
                elapsed_ms=elapsed,
                cost_usd=self._cost(job_id, elapsed),
                progress=out if isinstance(out, dict) and "pct" in out else None,
            )
        if state == "CANCELLED":
            self._done[job_id] = ExecutionStatus(prompt_id=job_id, status="cancelled")
            return self._done[job_id]
        if state != "COMPLETED":
            self._done[job_id] = ExecutionStatus(
                prompt_id=job_id,
                status="error",
                error=result.get("error") or f"RunPod job {state.lower()}",
            )
            return self._done[job_id]
        job_out = result.get("output") or {}
        if not job_out.get("outputs"):
            # Public Endpoint output shapes: output.result is an image/video URL
            # (or base64 when enable_base64_output), TTS models return
            # output.audio_url. output.cost is USD when present.
            results = job_out.get("result")
            if results is None:
                results = [v for k, v in job_out.items()
                           if k.endswith("_url") and isinstance(v, str)]
            if isinstance(results, str):
                results = [results]
            if not isinstance(results, (list, tuple)):
                results = []
            job_out = dict(job_out)
            job_out["outputs"] = [
                {"filename": f"{k[:-4]}-{job_id[:8]}.mp3", "b64": v}
                for k, v in job_out.items()
                if k.endswith("_b64") and isinstance(v, str)
            ] + [
                {"filename": urllib.parse.urlparse(v).path.rsplit("/", 1)[-1] or "output.png", "url": v}
                if isinstance(v, str) and v.startswith("http")
                else {"filename": "output.png", "b64": v}
                for v in results
            ]
        texts: dict[str, str] = {}
        raw_texts = [(k, str(v).strip()) for k, v in (job_out.get("texts") or {}).items() if str(v).strip()]
        for k, sv in raw_texts:
            if any(sv != other and sv in other for _, other in raw_texts):
                continue
            if sv not in {t for t in texts.values()}:
                texts[k] = sv
        job_meta = self._job_meta.pop(job_id, {}) or {}
        meta = {
            "app": "forgehub",
            "workflow": job_meta.get("workflow", ""),
            "created": result.get("completedTime") or "",
            "parameters": job_meta.get("parameters", {}),
            "texts": texts,
        }
        expanded_job = (job_meta.get("parameters_expanded") or {}).get("prompt")
        if isinstance(expanded_job, str) and expanded_job.strip():
            meta["prompt_expanded"] = expanded_job
        cost = job_out.get("cost") if isinstance(job_out.get("cost"), (int, float)) else self._cost(
            job_id, max(int(result.get("delayTime") or 0), 0) + int(result.get("executionTime") or 0))
        if cost is not None:
            meta["cost_usd"] = cost
        outputs: list[OutputFile] = []
        saved_paths = []
        download_errors = []
        seg_mode = job_meta.get("workflow") == "audiobook-tts"
        stamp = datetime.datetime.now().strftime("%m%d-%H%M%S")
        for index, item in enumerate(job_out.get("outputs", [])):
            filename = item.get("filename", "output.bin")
            if re.fullmatch(r"(?:result|output)[_-]?\d*\.\w+", filename):
                # Public Endpoints ship generic result_N URLs; name files like our handlers do.
                filename = "%s-%s_%d.%s" % (job_meta.get("workflow") or "cloud", stamp, index,
                                            filename.rsplit(".", 1)[-1])
            try:
                if item.get("url"):
                    saved = await asyncio.to_thread(save_output_url, filename, item["url"])
                else:
                    saved = save_output_b64(filename, item.get("b64", ""), root="segments" if seg_mode else "outputs")
            except Exception as exc:
                print(f"[executor] output download failed for {filename}: {exc}", flush=True)
                download_errors.append(f"{filename}: {exc}")
                continue
            try:
                write_output_meta(saved, meta)
            except Exception:
                pass
            saved_paths.append(saved)
            stat = saved.stat()
            outputs.append(OutputFile(
                filename=saved.name,
                subfolder="",
                type="output",
                url=f"/{'segments' if seg_mode else 'outputs'}/{urllib.parse.quote(saved.name)}",
                remote_url=item.get("url"),
                thumb=thumb_url(saved.name),
                size=stat.st_size,
                mtime=stat.st_mtime,
                cost_usd=cost,
            ))
        if download_errors and not outputs:
            return ExecutionStatus(
                prompt_id=job_id, status="error",
                error="Job completed but output download failed — " + "; ".join(download_errors),
            )
        for saved in saved_paths:
            expanded = (read_output_meta(saved) or {}).get("prompt_expanded")
            if isinstance(expanded, str) and expanded.strip() \
                    and not any(expanded.strip() in t or t in expanded.strip() for t in texts.values()):
                texts["Expanded prompt"] = expanded
                break
        self._done[job_id] = ExecutionStatus(
                prompt_id=job_id, status="success", outputs=outputs, texts=texts, cost_usd=cost)
        return self._done[job_id]

    async def cancel(self, job_id: str) -> None:
        if self._job_provider.get(job_id) == "comfy_cloud":
            cc = self._comfy_client_for(self._job_endpoints.get(job_id))
            await cc.cancel_job(job_id)
            return
        await self._client_for(self._job_endpoints.get(job_id)).cancel(job_id)


def get_backend():
    return RunPodServerlessBackend()
