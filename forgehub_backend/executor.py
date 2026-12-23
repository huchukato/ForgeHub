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
import re
import urllib.parse
from typing import Any

from forgehub_backend.config import SETTINGS
from forgehub_backend.files import read_output_meta, read_uploaded_b64, save_output_b64, save_output_url, thumb_url, write_output_meta
from forgehub_backend.models import ExecutionStatus, OutputFile
from forgehub_backend.runpod_client import RunPodClient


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

    def _client_for(self, endpoint_id: str | None) -> RunPodClient:
        if not endpoint_id or endpoint_id == SETTINGS.runpod_endpoint_id:
            return self.client
        client = self._clients.get(endpoint_id)
        if client is None:
            client = self._clients[endpoint_id] = RunPodClient(endpoint_id=endpoint_id)
        return client

    async def queue(self, workflow: dict[str, Any], parameters: dict[str, Any],
                    job_input: dict[str, Any] | None = None, client_id: str | None = None,
                    job_meta: dict[str, Any] | None = None,
                    public_endpoint: bool = False) -> str:
        payload = dict(job_input or {})
        endpoint_id = payload.pop("endpoint_id", "")
        graph_params = {k: v for k, v in parameters.items() if ":" in k}
        for key, value in parameters.items():
            if ":" not in key:
                payload[key] = value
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
        for media_key in ("images", "image", "video", "audio"):
            if payload.get(media_key):
                v = payload[media_key]
                payload[media_key] = [_as_b64(x) for x in v] if isinstance(v, list) else _as_b64(v)
        job_id = await self._client_for(endpoint_id).run(payload)
        self._job_endpoints[job_id] = endpoint_id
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

    async def status(self, job_id: str) -> ExecutionStatus:
        if job_id not in self._job_gpu_rate:
            rate = await self._rate_for(self._job_endpoints.get(job_id))
            if rate:
                self._job_gpu_rate[job_id] = rate
        result = await self._client_for(self._job_endpoints.get(job_id)).status(job_id)
        state = result.get("status", "")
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
            return ExecutionStatus(prompt_id=job_id, status="cancelled")
        if state != "COMPLETED":
            return ExecutionStatus(
                prompt_id=job_id,
                status="error",
                error=result.get("error") or f"RunPod job {state.lower()}",
            )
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
        return ExecutionStatus(
                prompt_id=job_id, status="success", outputs=outputs, texts=texts, cost_usd=cost)

    async def cancel(self, job_id: str) -> None:
        await self._client_for(self._job_endpoints.get(job_id)).cancel(job_id)


def get_backend():
    return RunPodServerlessBackend()
