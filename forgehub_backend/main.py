"""FastAPI entry point for ForgeHub backend."""

import asyncio
import base64
import json
import re
import tempfile
import time
import zipfile
from contextlib import asynccontextmanager
from urllib.parse import quote
from pathlib import Path
from typing import Any

import copy

from fastapi import FastAPI, File, HTTPException, Query, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, RedirectResponse, Response
from starlette.background import BackgroundTask
from fastapi.staticfiles import StaticFiles

from forgehub_backend.chat_proxy import CHAT_PROXY
from forgehub_backend.config import SETTINGS
from forgehub_backend.executor import get_backend
from forgehub_backend.files import (
    cleanup_stale_temps,
    delete_output_file,
    find_project_path_for,
    is_sidecar_filename,
    output_path,
    read_output_file,
    save_uploaded_b64,
    save_uploaded_image,
    thumb_url,
    thumbnail_path,
)
from forgehub_backend.models import (
    ChatRequest,
    ChatResponse,
    EditorCapabilitiesResponse,
    EditorProjectImportRequest,
    EditorProjectListResponse,
    EditorProjectLoadResponse,
    EditorProjectPayload,
    EditorProjectSaveRequest,
    EditorProjectSummary,
    ExecuteRequest,
    ExecuteResponse,
    ExecutionStatus,
    M4BRequest,
    VideoExtractFrameRequest,
    VideoExtractFrameResponse,
    VideoProbeItem,
    VideoProbeRequest,
    VideoProbeResponse,
    VideoRenderRequest,
    VideoRenderStatus,
    WildcardAiGenerateRequest,
    WildcardEntrySaveRequest,
    WildcardFileSaveRequest,
    WildcardForkRequest,
    WildcardImportRequest,
    WildcardPreviewRequest,
    WildcardRenameRequest,
    WildcardValidateRequest,
    WorkflowListResponse,
    WorkflowMeta,
)
from forgehub_backend.editor_projects import EDITOR_PROJECTS
from forgehub_backend.mcp_server import mcp, mount_mcp
from forgehub_backend.video_editor import (
    VIDEO_RENDER_MANAGER,
    detect_hw_encoders,
    extract_project_stats,
    extract_video_frame,
    generate_filmstrip_sprite,
    list_output_file_projects,
    load_project_from_output,
    probe_video,
    resolve_editor_project,
)
from forgehub_backend.workflow_catalog import WorkflowCatalog, load_workflow
from forgehub_backend.wildcard_sync import start_wildcard_sync
from forgehub_backend.workflow_sync import start_workflow_sync


def _workflow_names_map(catalog: WorkflowCatalog | None) -> dict[str, str]:
    if catalog is None:
        return {}
    try:
        return {w.id: w.name for w in catalog.list_workflows()}
    except Exception:
        return {}


@asynccontextmanager
async def lifespan(app: FastAPI):
    start_wildcard_sync()
    start_workflow_sync()
    catalog = WorkflowCatalog()
    app.state.catalog = catalog
    app.state.backend = get_backend()
    await asyncio.to_thread(cleanup_stale_temps)
    await asyncio.to_thread(VIDEO_RENDER_MANAGER.cleanup_expired_renders)
    try:
        async with mcp.session_manager.run():
            yield
    finally:
        VIDEO_RENDER_MANAGER.close()
        await CHAT_PROXY.close()
        backend = getattr(app.state, "backend", None)
        client = getattr(backend, "client", None)
        if client is not None and hasattr(client, "close"):
            await client.close()


app = FastAPI(
    title="ForgeHub",
    description="Frontend hub for ComfyUI workflows.",
    version="0.1.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=SETTINGS.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# MCP clients (Devin, Claude, Cursor) drive ForgeHub through the same handlers.
mount_mcp(app)


@app.api_route("/mcp", methods=["GET", "POST", "DELETE"])
async def mcp_slash_redirect():
    # The mounted MCP app serves at "/mcp/" — keep the slash-less form usable.
    return RedirectResponse(url="/mcp/", status_code=308)


def _get_catalog() -> WorkflowCatalog:
    return app.state.catalog


def _looks_like_base64(value: str) -> bool:
    try:
        base64.b64decode(value, validate=True)
        return True
    except Exception:
        return False


def _resolve_chat_images(images: list[str]) -> list[str]:
    """Replace upload filenames with base64 payloads; data:/base64 pass through."""
    resolved = []
    for item in images:
        if item.startswith("data:") or _looks_like_base64(item):
            resolved.append(item)
            continue
        try:
            data = read_output_file(item, "", "input")
        except FileNotFoundError:
            raise HTTPException(status_code=400, detail=f"Image not found: {item}")
        resolved.append(base64.b64encode(data).decode("ascii"))
    return resolved


# Node types that carry no user-editable widgets — skip from the chat graph.
_CHAT_SKIP_TYPES = {"Note", "MarkdownNote", "Reroute", "PrimitiveNode"}

# LiteGraph modes: 0=normal, 2=bypassed, 4=muted.
_CHAT_MODES = {0: None, 2: "bypassed", 4: "muted"}


def _widget_options_from_object_info(
    class_type: str, widget_name: str, object_info: dict[str, Any]
) -> list[str] | None:
    """Return the allowed values for a combo widget, or None."""
    info = object_info.get(class_type)
    if not isinstance(info, dict):
        return None
    input_spec = info.get("input") or {}
    for section in ("required", "optional"):
        entries = input_spec.get(section) or {}
        spec = entries.get(widget_name)
        if spec is None:
            continue
        # spec is [type_or_choices, config?]. Combo specs have a list as first element.
        if isinstance(spec, (list, tuple)) and spec:
            head = spec[0]
            if isinstance(head, (list, tuple)):
                return [str(v) for v in head]
    return None


def _build_chat_graph(
    workflow: dict[str, Any], object_info: dict[str, Any] | None = None
) -> dict[str, Any]:
    """Build a node snapshot for the chat model.

    Handles both UI format (nodes list with widgets_values_named) and API
    format (node_id -> class_type/inputs). Includes combo options from
    object_info when available so the model knows valid widget values.
    """
    object_info = object_info or {}
    graph: dict[str, Any] = {"nodes": []}

    if isinstance(workflow.get("nodes"), list):
        # UI format — each entry has id, type, title, mode, widgets_values_named.
        for node in workflow["nodes"]:
            if not isinstance(node, dict):
                continue
            ntype = str(node.get("type") or "")
            if ntype in _CHAT_SKIP_TYPES:
                continue
            mode = _CHAT_MODES.get(node.get("mode", 0))
            entry: dict[str, Any] = {
                "id": node.get("id"),
                "type": ntype,
            }
            if node.get("title"):
                entry["title"] = node["title"]
            if mode:
                entry["mode"] = mode
            widgets = []
            wvn = node.get("widgets_values_named")
            if isinstance(wvn, dict):
                for k, v in wvn.items():
                    if isinstance(v, (str, int, float, bool)):
                        w: dict[str, Any] = {"name": k, "value": v}
                        options = _widget_options_from_object_info(ntype, k, object_info)
                        if options:
                            w["options"] = {"values": options}
                        widgets.append(w)
            entry["widgets"] = widgets
            graph["nodes"].append(entry)
        return graph

    # API format — keys are node IDs, values have class_type/inputs.
    for node_id, node in workflow.items():
        if not isinstance(node, dict):
            continue
        graph["nodes"].append({
            "id": node_id,
            "type": node.get("class_type", ""),
            "widgets": [
                {"name": k, "value": v}
                for k, v in node.get("inputs", {}).items()
                if isinstance(v, (str, int, float, bool))
            ],
        })
    return graph


@app.get("/health")
async def health():
    return {"status": "ok"}


@app.get("/config")
async def config():
    return {
        "workflow_dir": str(SETTINGS.workflow_dir),
        "max_upload_mb": SETTINGS.max_upload_mb,
        "max_chat_images": SETTINGS.max_chat_images,
        "max_image_pixels": SETTINGS.max_image_pixels,
        "chat_enabled": bool(SETTINGS.chat_llm_url or SETTINGS.chat_base_url),
    }


@app.get("/settings")
async def get_settings():
    return {
        "runpod_endpoint_id": SETTINGS.runpod_endpoint_id,
        "runpod_api_key_set": bool(SETTINGS.runpod_api_key),
        "chat_llm_url": SETTINGS.chat_llm_url,
        "chat_llm_model": SETTINGS.chat_llm_model,
        "chat_llm_key_set": bool(SETTINGS.chat_llm_key),
        "civitai_api_key_set": bool(SETTINGS.civitai_api_key),
        "hf_api_key_set": bool(SETTINGS.hf_api_key),
        "runpod_s3_access_id_set": bool(SETTINGS.runpod_s3_access_id),
        "runpod_s3_access_secret_set": bool(SETTINGS.runpod_s3_access_secret),
        "runpod_s3_bucket": SETTINGS.runpod_s3_bucket,
        "runpod_s3_datacenter": SETTINGS.runpod_s3_datacenter,
        "comfy_cloud_api_key_set": bool(SETTINGS.comfy_cloud_api_key),
        "comfy_cloud_base_url": SETTINGS.comfy_cloud_base_url,
        "comfy_cloud_remote_cleanup": SETTINGS.comfy_cloud_remote_cleanup,
        "modal_workers": SETTINGS.modal_workers,
        "modal_token_set": bool(SETTINGS.modal_token),
    }


@app.post("/settings/comfy-cloud/test")
async def test_comfy_cloud(body: dict | None = None):
    """Verify the Comfy Cloud credentials; returns user info + credit balance."""
    from forgehub_backend.comfy_cloud_client import ComfyCloudClient
    payload = body or {}
    api_key = str(payload.get("api_key") or SETTINGS.comfy_cloud_api_key or "").strip()
    base_url = str(payload.get("base_url") or SETTINGS.comfy_cloud_base_url or "").strip()
    if not api_key:
        return {"ok": False, "error": "No Comfy Cloud API key configured"}
    cc = ComfyCloudClient(api_key=api_key, base_url=base_url or None)
    try:
        user = await cc.get_user()
    except Exception as exc:
        await cc.close()
        return {"ok": False, "error": str(exc)}
    balance = await cc.get_balance()
    await cc.close()
    return {"ok": True, "user": user, "balance": balance}


@app.put("/settings")
async def put_settings(body: dict):
    from forgehub_backend.config import save_overrides
    save_overrides(body)
    # Rebuild the execution backend so the new credentials/endpoint apply
    # without a restart.
    app.state.backend = get_backend()
    return await get_settings()


async def _resolve_endpoint_id(meta) -> str:
    if meta.endpoint_id:
        return meta.endpoint_id
    if not meta.endpoint_name:
        return ""
    from forgehub_backend.runpod_client import list_endpoints
    try:
        eps = await list_endpoints()
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Cannot resolve endpoint '{meta.endpoint_name}': {exc}")
    matches = [e for e in eps if meta.endpoint_name.lower() in e.get("name", "").lower()]
    if not matches:
        hint = f" — deploy it from {meta.hub_url}" if meta.hub_url else " — deploy the worker from the Hub"
        raise HTTPException(status_code=400, detail=f"No RunPod endpoint matching '{meta.endpoint_name}'{hint} or set endpoint_id in meta.json")
    matches.sort(key=lambda e: e.get("createdAt", ""), reverse=True)
    return matches[0]["id"]


@app.get("/runpod/endpoints")
async def runpod_endpoints(api_key: str = ""):
    from forgehub_backend.runpod_client import list_endpoints
    try:
        return {"endpoints": await list_endpoints(api_key or None)}
    except RuntimeError as exc:
        raise HTTPException(status_code=502, detail=str(exc))


@app.get("/runpod/network-volumes")
async def runpod_network_volumes(api_key: str = ""):
    from forgehub_backend.runpod_client import list_network_volumes
    try:
        return {"volumes": await list_network_volumes(api_key or None)}
    except RuntimeError as exc:
        raise HTTPException(status_code=502, detail=str(exc))


def _version_in(name: str) -> str:
    m = re.search(r"v(\d+(?:\.\d+)*)", name or "")
    return f"v{m.group(1)}" if m else ""


@app.get("/runpod/hub-updates")
async def runpod_hub_updates():
    """Deployed endpoints whose image is older than the Hub's listed release."""
    from forgehub_backend.runpod_client import hub_latest_release, list_endpoints

    catalog = _get_catalog()
    try:
        eps = await list_endpoints()
    except RuntimeError as exc:
        raise HTTPException(status_code=502, detail=str(exc))
    updates = []
    for meta in catalog.list_workflows():
        if not meta.hub_url or not meta.endpoint_name:
            continue
        repo = meta.hub_url.rstrip("/").split("/hub/")[-1]
        if "/" not in repo:
            continue
        matches = [e for e in eps if meta.endpoint_name.lower() in e.get("name", "").lower()]
        if not matches:
            continue
        matches.sort(key=lambda e: e.get("createdAt", ""), reverse=True)
        ep = matches[0]
        try:
            rel = await hub_latest_release(repo)
        except RuntimeError:
            continue
        if not rel or not rel.get("imageName"):
            continue
        if ep.get("image") == rel["imageName"]:
            continue
        updates.append({
            "workflow_id": meta.id,
            "workflow_name": meta.name,
            "endpoint_id": ep["id"],
            "endpoint_name": ep.get("name", ""),
            "current_version": _version_in(ep.get("name", "")),
            "latest_version": rel.get("tagName", ""),
            "repo": repo,
            "hub_url": meta.hub_url,
        })
    return {"updates": updates}


@app.post("/runpod/update-endpoint")
async def runpod_update_endpoint(body: dict[str, Any]):
    """Point a deployed endpoint at the Hub's currently listed release image."""
    from forgehub_backend.runpod_client import hub_latest_release, update_endpoint_image

    catalog = _get_catalog()
    result = catalog.get_workflow(str(body.get("workflow_id", "")))
    if result is None:
        raise HTTPException(status_code=404, detail="Workflow not found")
    meta = result[1]
    if not meta.hub_url:
        raise HTTPException(status_code=400, detail="Workflow has no hub_url")
    repo = meta.hub_url.rstrip("/").split("/hub/")[-1]
    if "/" not in repo:
        raise HTTPException(status_code=400, detail=f"Cannot derive Hub repo from {meta.hub_url}")
    rel = await hub_latest_release(repo)
    if not rel or not rel.get("imageName"):
        raise HTTPException(status_code=404, detail=f"No listed release for Hub repo {repo}")
    endpoint_id = await _resolve_endpoint_id(meta)
    await update_endpoint_image(endpoint_id, rel["imageName"])
    return {
        "endpoint_id": endpoint_id,
        "image": rel["imageName"],
        "version": rel.get("tagName", ""),
        "notice": "Update rolling out — workers cycle to the new image; in-flight jobs keep the old one.",
    }


@app.post("/runpod/loras")
@app.post("/runpod/checkpoints")
@app.post("/runpod/diffusion-models")
@app.post("/runpod/director")
async def runpod_loras(body: dict[str, Any]):
    """Run a volume op (lora_*/ckpt_*/dm_*/director_*) as a job on the workflow's
    endpoint and wait for the result."""
    catalog = _get_catalog()
    result = catalog.get_workflow(str(body.get("workflow_id", "")))
    if result is None:
        raise HTTPException(status_code=404, detail="Workflow not found")
    meta = result[1]
    endpoint_id = await _resolve_endpoint_id(meta)
    if not endpoint_id:
        raise HTTPException(status_code=400, detail="Workflow has no RunPod endpoint")
    op = str(body.get("op") or "")
    if op not in {"lora_list", "lora_repo", "lora_download", "lora_delete",
                  "ckpt_list", "ckpt_repo", "ckpt_download", "ckpt_delete",
                  "dm_list", "dm_download", "dm_delete",
                  "director_plan", "director_ai", "chat", "complete"}:
        raise HTTPException(status_code=400, detail=f"Unsupported op '{op}'")
    payload = {k: v for k, v in body.items() if k not in ("workflow_id", "endpoint_id")}
    if op.startswith("director_") and payload.get("images"):
        payload["images"] = _resolve_chat_images(payload["images"])
    if op.endswith("_download"):
        url = str(payload.get("url") or "")
        if "civitai" in url and "token=" not in url and SETTINGS.civitai_api_key:
            payload["url"] = f"{url}{'&' if '?' in url else '?'}token={SETTINGS.civitai_api_key}"
        if "huggingface.co" in url and not payload.get("api_key") and SETTINGS.hf_api_key:
            payload["api_key"] = SETTINGS.hf_api_key
    from forgehub_backend.runpod_client import RunPodClient
    client = RunPodClient(endpoint_id=endpoint_id)
    try:
        job_id = await client.run(payload)
        # director_ai can cold-load the VLM (first call downloads GBs) — same
        # long timeout as downloads.
        status = await client.wait_for_completion(job_id, timeout=560 if op.endswith("_download") or op in ("director_ai", "chat", "complete") else 240)
    finally:
        await client.close()
    state = status.get("status")
    if state != "COMPLETED":
        err = status.get("error") or f"volume op {state.lower()}"
        raise HTTPException(
            status_code=502,
            detail=f"{err} — if the worker image predates this feature, update it from the hub-updates badge",
        )
    return status.get("output") or {}


@app.get("/workflows")
async def list_workflows() -> WorkflowListResponse:
    catalog = _get_catalog()
    return WorkflowListResponse(workflows=catalog.list_workflows())


@app.get("/workflows/{workflow_id}")
async def get_workflow(workflow_id: str) -> WorkflowMeta:
    catalog = _get_catalog()
    result = catalog.get_workflow(workflow_id)
    if result is None:
        raise HTTPException(status_code=404, detail="Workflow not found")
    return result[1]


@app.get("/workflows/{workflow_id}/raw")
async def get_workflow_raw(workflow_id: str):
    catalog = _get_catalog()
    result = catalog.get_workflow(workflow_id)
    if result is None:
        raise HTTPException(status_code=404, detail="Workflow not found")
    return result[0]


@app.post("/workflows/{workflow_id}/model-default")
async def set_workflow_model_default(workflow_id: str, body: dict[str, Any]):
    """Rewrite the baked model filename (ckpt_name / unet_name) inside the
    workflow JSON so the file becomes the workflow default."""
    catalog = _get_catalog()
    path = catalog.get_workflow_path(workflow_id)
    if path is None:
        raise HTTPException(status_code=404, detail="Workflow not found")
    key = str(body.get("key") or "")
    if key not in ("ckpt_name", "unet_name"):
        raise HTTPException(status_code=400, detail="key must be 'ckpt_name' or 'unet_name'")
    value = str(body.get("value") or "").strip()
    if not value:
        raise HTTPException(status_code=400, detail="value required")
    workflow = load_workflow(path)
    updated = 0
    for node in workflow.values():
        if isinstance(node, dict) and isinstance(node.get("inputs"), dict) and key in node["inputs"]:
            node["inputs"][key] = value
            updated += 1
    if not updated:
        raise HTTPException(status_code=422, detail=f"No node input '{key}' found in this workflow")
    path.write_text(json.dumps(workflow, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return {"updated": updated}


def _require_comfy_cloud_client(base_url: str | None = None):
    from forgehub_backend.comfy_cloud_client import ComfyCloudClient
    api_key = (SETTINGS.comfy_cloud_api_key or "").strip()
    if not api_key:
        raise HTTPException(status_code=400, detail="No Comfy Cloud API key configured (Settings)")
    return ComfyCloudClient(api_key=api_key, base_url=base_url or None)


def _cloud_custom_dir() -> Path:
    d = SETTINGS.storage_dir / "workflows-custom" / "comfy-cloud"
    d.mkdir(parents=True, exist_ok=True)
    return d


@app.get("/comfy-cloud/workflows")
async def list_comfy_cloud_workflows(directory: str = "workflows/"):
    """List workflow files saved in the user's Comfy Cloud account."""
    client = _require_comfy_cloud_client()
    try:
        items = await client.list_workflows(directory=directory)
    except Exception as exc:
        await client.close()
        raise HTTPException(status_code=502, detail=f"Comfy Cloud listing failed: {exc}")
    await client.close()
    return {"workflows": items}


_CLOUD_OUTPUT_NODES = {
    "image": ("SaveImage", "PreviewImage", "SaveAnimatedWEBP", "SaveAnimatedPNG", "ImageSave", "easy imageSaver"),
    "video": ("SaveVideo", "VHS_VideoCombine", "SaveWEBM", "CreateVideo", "easy videoCombine"),
    "audio": ("SaveAudio", "AudioSave", "easy audioSave"),
}


def _cloud_wf_modality(workflow: dict) -> str:
    types = []
    if isinstance(workflow.get("nodes"), list):
        types = [str(n.get("type") or "") for n in workflow["nodes"]]
    else:
        types = [str(v.get("class_type") or "") for v in workflow.values() if isinstance(v, dict)]
    for mod, names in _CLOUD_OUTPUT_NODES.items():
        if any(t in names for t in types):
            return mod
    return "other"


@app.post("/comfy-cloud/workflows/import")
async def import_comfy_cloud_workflow(body: dict):
    """Download a workflow JSON from the cloud account into the custom dir."""
    client = _require_comfy_cloud_client()
    file_path = str(body.get("file_path") or "").strip()
    if not file_path:
        raise HTTPException(status_code=400, detail="file_path is required")
    try:
        workflow = await client.download_workflow(file_path)
    except Exception as exc:
        await client.close()
        raise HTTPException(status_code=502, detail=f"Comfy Cloud download failed: {exc}")
    await client.close()
    if not isinstance(workflow, dict):
        raise HTTPException(status_code=502, detail="Downloaded workflow is not a JSON object")
    stem = Path(file_path).stem or "cloud-workflow"
    target_dir = _cloud_custom_dir()
    wf_path = target_dir / f"{stem}.json"
    wf_path.write_text(json.dumps(workflow, indent=2), encoding="utf-8")
    meta_path = target_dir / f"{stem}.meta.json"
    if not meta_path.exists():
        modality = _cloud_wf_modality(workflow)
        meta = {
            "id": stem.lower(),
            "name": stem.replace("_", " ").replace("-", " ").title(),
            "category": modality,
            "outputs": [modality] if modality != "other" else [],
            "description": f"Imported from Comfy Cloud ({file_path})",
            "provider": "comfy_cloud",
        }
        meta_path.write_text(json.dumps(meta, indent=2), encoding="utf-8")
    return {"status": "imported", "workflow_id": stem.lower(), "file": wf_path.name}


@app.delete("/comfy-cloud/workflows/remote")
async def delete_comfy_cloud_remote_workflow(body: dict):
    """Delete a workflow file from the cloud account (local copy untouched)."""
    client = _require_comfy_cloud_client()
    file_path = str(body.get("file_path") or "").strip()
    if not file_path:
        raise HTTPException(status_code=400, detail="file_path is required")
    try:
        await client.delete_workflow(file_path)
    except Exception as exc:
        await client.close()
        raise HTTPException(status_code=502, detail=f"Comfy Cloud delete failed: {exc}")
    await client.close()
    return {"status": "deleted", "file_path": file_path}


def _chat_unavailable() -> bool:
    return not (SETTINGS.chat_base_url or SETTINGS.chat_llm_url)


@app.get("/chat/models")
async def chat_models():
    if _chat_unavailable():
        raise HTTPException(status_code=503, detail="Chat is disabled (set FORGEHUB_CHAT_LLM_URL or FORGEHUB_CHAT_BASE_URL)")
    try:
        return await CHAT_PROXY.models()
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Chat backend unavailable: {exc}")


@app.get("/chat/provider-models")
async def provider_models(url: str):
    """List model ids from an OpenAI-compatible provider (GET {url}/models)."""
    import aiohttp
    base = url.rstrip("/")
    headers = {}
    key = (SETTINGS.runpod_api_key if "api.runpod.ai" in url else "") or SETTINGS.chat_llm_key
    if key:
        headers["Authorization"] = f"Bearer {key}"
    try:
        async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=15)) as s:
            async with s.get(f"{base}/models", headers=headers) as resp:
                if resp.status != 200:
                    raise HTTPException(status_code=resp.status, detail=f"Provider returned {resp.status}: {await resp.text()}")
                data = await resp.json()
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Provider unreachable: {exc}")
    ids = [m.get("id") for m in data.get("data", []) if isinstance(m, dict) and m.get("id")]
    return {"models": sorted(ids)}


@app.post("/chat")
async def chat(request: ChatRequest) -> ChatResponse:
    if _chat_unavailable():
        raise HTTPException(status_code=503, detail="Chat is disabled (set FORGEHUB_CHAT_LLM_URL or FORGEHUB_CHAT_BASE_URL)")
    catalog = _get_catalog()
    graph = None
    wf_hint = None
    if request.workflow_id:
        result = catalog.get_workflow(request.workflow_id)
        if result is None:
            raise HTTPException(status_code=404, detail="Workflow not found")
        workflow, meta = result
        graph = _build_chat_graph(workflow)
        wf_hint = f"{meta.name} — {meta.description}"
    if request.images:
        request = request.model_copy(update={"images": _resolve_chat_images(request.images)})
    try:
        return await CHAT_PROXY.chat(request, graph, wf_hint)
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Chat request failed: {exc}")


@app.post("/upload")
async def upload_image(file: UploadFile = File(...)):
    ct = file.content_type or ""
    if not (ct.startswith("image/") or ct.startswith("video/") or ct.startswith("audio/")):
        raise HTTPException(status_code=400, detail="Only image/video/audio uploads are supported")
    data = await file.read()
    if len(data) > SETTINGS.max_upload_mb * 1024 * 1024:
        raise HTTPException(status_code=413, detail="File too large")
    if ct.startswith("video/") or ct.startswith("audio/"):
        filename = save_uploaded_b64(base64.b64encode(data).decode("ascii"), file.filename or "upload.mp4")
    else:
        b64 = base64.b64encode(data).decode("ascii")
        filename = save_uploaded_image(b64, file.filename or "upload.png")
    return {"filename": filename, "url": f"/outputs/{filename}?type=input"}


@app.post("/books/parse")
async def books_parse(request: Request, path: str | None = None):
    """Parse an EPUB/PDF into chapters and TTS-ready segments.
    Accepts a multipart upload OR ?path= (local absolute path — the desktop app
    passes it directly, which also supports uncompressed epub DIRECTORIES)."""
    from forgehub_backend import books

    src: Path | None = None
    tmp_path: Path | None = None
    if path:
        src = Path(path).expanduser()
        if not src.exists():
            raise HTTPException(status_code=404, detail=f"Path not found: {src}")
        if src.is_dir():
            kind = "epub"
        elif src.suffix.lower() == ".pdf" or src.read_bytes()[:5] == b"%PDF-":
            kind = "pdf"
        else:
            kind = "epub" if zipfile.is_zipfile(src) else ""
        if not kind:
            raise HTTPException(status_code=400, detail="Only .epub and .pdf are supported")
    else:
        form = await request.form()
        file = form.get("file")
        if file is None or not hasattr(file, "read"):
            raise HTTPException(status_code=400, detail="Provide file upload or ?path=")
        data = await file.read()
        if len(data) > SETTINGS.max_upload_mb * 1024 * 1024:
            raise HTTPException(status_code=413, detail="File too large")
        kind = books.detect_book_type(data, file.filename or "book.epub")
        if not kind:
            raise HTTPException(status_code=400, detail="Only .epub and .pdf are supported")
        with tempfile.NamedTemporaryFile(suffix=f".{kind}", delete=False) as tmp:
            tmp.write(data)
            tmp_path = Path(tmp.name)
            src = tmp_path
    try:
        if kind == "epub":
            title, chapters = await asyncio.to_thread(books.parse_epub, src)
        else:
            title, chapters = await asyncio.to_thread(books.parse_pdf, src)
        if not chapters:
            raise HTTPException(status_code=422, detail="No readable chapters found")
        segments = await asyncio.to_thread(books.build_segments, chapters)
        return {"title": title, "chapters": chapters, "segments": segments}
    finally:
        if tmp_path is not None:
            tmp_path.unlink(missing_ok=True)


@app.post("/books/m4b")
async def books_m4b(request: M4BRequest):
    """Stitch already-generated segment audio (in outputs/) into an M4B with chapters."""
    from forgehub_backend import books
    from forgehub_backend.files import _ffmpeg_bin

    if not request.segments:
        raise HTTPException(status_code=400, detail="No segments provided")
    outputs_dir = (SETTINGS.storage_dir / "segments").resolve()
    try:
        path = await asyncio.to_thread(
            books.stitch_m4b,
            [s.filename for s in request.segments],
            [s.chapter_title for s in request.segments],
            request.book_title,
            _ffmpeg_bin(),
            outputs_dir,
        )
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"M4B stitch failed: {exc}")
    return {"filename": path.name, "url": f"/outputs/{quote(path.name)}"}


def _split_parameters(request: ExecuteRequest, meta: WorkflowMeta) -> tuple[dict[str, Any], dict[str, Any]]:
    """Split declared form params: target "job" → job input fields, "node:.."
    or undeclared colon keys → graph patches."""
    job_params: dict[str, Any] = {}
    node_params: dict[str, Any] = {}
    prompt_parts: list[str] = []
    prepend_parts: list[str] = []
    targets = {p.get("key"): p.get("target", "job") for p in meta.parameters if isinstance(p, dict)}
    prepends = {p.get("key") for p in meta.parameters if isinstance(p, dict) and p.get("prepend")}
    for key, value in request.parameters.items():
        target = targets.get(key)
        if target == "ui":
            continue
        if target == "job":
            job_params[key] = value
        elif target == "prompt":
            if str(value) not in ("", "None"):
                (prepend_parts if key in prepends else prompt_parts).append(
                    re.sub(r"^\[[^\]]*\]\s*-\s*", "", str(value))
                )
        elif target and target.startswith("node:"):
            node_params[target[5:]] = value
        elif ":" in key:
            node_params[key] = value
        else:
            job_params[key] = value
    if prepend_parts or prompt_parts:
        parts = [*prepend_parts]
        if job_params.get("prompt"):
            parts.append(str(job_params["prompt"]).strip())
        if prompt_parts:
            parts.append("\n".join(prompt_parts))
        job_params["prompt"] = "\n\n".join(parts)
    return job_params, node_params


def _expand_wildcards(parameters: dict[str, Any]) -> dict[str, Any]:
    """Expand TagForge-style __wildcards__ and {a|b} groups in string params
    before the job leaves ForgeHub — works identically for direct and
    serverless backends."""
    if not SETTINGS.wildcard_dirs:
        return parameters
    import time
    from forgehub_backend.wildcards import WildcardLoader

    def _expand(value: Any) -> Any:
        if isinstance(value, str) and ("__" in value or ("{" in value and "|" in value)):
            return WildcardLoader.process(value, seed=int(time.time() * 1000) % (2**63))
        return value

    expanded = {key: _expand(value) for key, value in parameters.items()}
    # LTX style select rides as its own param but the worker's handler predates
    # _job_style_text — fold it into the prompt here. Scoped by the __ltx/
    # marker so mmh3's handler-side style path is untouched.
    if "__ltx/" in str(parameters.get("style") or ""):
        stxt = re.sub(r"^\[[^\]]*\]\s*-\s*", "", str(expanded.get("style") or "")).strip()
        expanded.pop("style", None)
        if stxt:
            expanded["prompt"] = (stxt + "\n" + str(expanded.get("prompt") or "")).strip()
    return expanded


def _wildcard_op(fn, *args, **kwargs):
    try:
        return fn(*args, **kwargs)
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc))
    except (FileNotFoundError, KeyError) as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.get("/wildcards")
async def list_wildcards():
    from forgehub_backend.wildcards import WildcardLoader, get_wildcard_sources
    if not get_wildcard_sources():
        return {"wildcards": []}
    return {"wildcards": WildcardLoader.get_wildcards_list()}


@app.get("/wildcards/values")
async def wildcard_values(key: str = ""):
    from forgehub_backend.wildcards import WildcardLoader, get_wildcard_sources
    if not get_wildcard_sources():
        return {"values": []}
    key = key.strip().strip("_")
    if not key:
        return {"values": []}
    return {"values": WildcardLoader.get_wildcard_value(key) or []}


@app.get("/wildcards/tree")
async def wildcard_tree(q: str = "", search_content: bool = False, source: str = "all", prefix: str = ""):
    from forgehub_backend import wildcard_store
    return _wildcard_op(wildcard_store.get_tree, query=q, search_content=search_content, source=source, prefix=prefix)


@app.get("/wildcards/entry")
async def wildcard_entry(key: str = ""):
    from forgehub_backend import wildcard_store
    return _wildcard_op(wildcard_store.get_entry, key)


@app.put("/wildcards/entry")
async def save_wildcard_entry(request: WildcardEntrySaveRequest):
    from forgehub_backend import wildcard_store
    return _wildcard_op(wildcard_store.save_entry, request.key, [it.model_dump() for it in request.items], target_file=request.target_file)


@app.delete("/wildcards/entry")
async def delete_wildcard_entry(key: str = ""):
    from forgehub_backend import wildcard_store
    return _wildcard_op(wildcard_store.delete_entry, key)


@app.post("/wildcards/entry/fork")
async def fork_wildcard_entry(request: WildcardForkRequest):
    from forgehub_backend import wildcard_store
    return _wildcard_op(wildcard_store.fork_entry, request.source_key, target_key=request.target_key)


@app.post("/wildcards/entry/rename")
async def rename_wildcard_entry(request: WildcardRenameRequest):
    from forgehub_backend import wildcard_store
    return _wildcard_op(wildcard_store.rename_entry, request.old_key, request.new_key)


@app.get("/wildcards/file")
async def read_wildcard_file(key: str = "", rel_path: str = ""):
    from forgehub_backend import wildcard_store
    return _wildcard_op(wildcard_store.read_raw_file, key=key, rel_path=rel_path)


@app.put("/wildcards/file")
async def write_wildcard_file(request: WildcardFileSaveRequest):
    from forgehub_backend import wildcard_store
    return _wildcard_op(wildcard_store.write_raw_file, request.rel_path, request.content)


@app.post("/wildcards/validate")
async def validate_wildcards(request: WildcardValidateRequest):
    from forgehub_backend import wildcard_store
    items = [it.model_dump() for it in request.items] if request.items is not None else None
    return _wildcard_op(wildcard_store.validate_content, request.mode, content=request.content, items=items, key=request.key)


@app.post("/wildcards/preview")
async def preview_wildcards(request: WildcardPreviewRequest):
    from forgehub_backend import wildcard_store
    return _wildcard_op(wildcard_store.preview_expansion, request.template, count=request.count, seed=request.seed)


@app.post("/wildcards/import")
async def import_wildcards_route(request: WildcardImportRequest):
    from forgehub_backend import wildcard_store
    return _wildcard_op(
        wildcard_store.import_wildcards, request.filename, request.content,
        target_namespace=request.target_namespace, conflict=request.conflict,
        apply_namespace_to_yaml=request.apply_namespace_to_yaml,
    )


@app.get("/wildcards/export")
async def export_wildcards_route(scope: str = "user_all", key: str = "", fmt: str = "yaml"):
    from forgehub_backend import wildcard_store
    if scope not in ("key", "namespace", "user_all"):
        raise HTTPException(status_code=400, detail="Invalid export scope")
    if fmt not in ("yaml", "txt"):
        raise HTTPException(status_code=400, detail="Invalid export format")
    return _wildcard_op(wildcard_store.export_wildcards, scope=scope, key=key, fmt=fmt)


@app.post("/wildcards/ai-generate")
async def ai_generate_wildcards_route(request: WildcardAiGenerateRequest):
    from forgehub_backend import wildcard_store
    if _chat_unavailable():
        raise HTTPException(status_code=503, detail="Prompt Assist is disabled (configure an LLM in Settings → Prompt Assist)")
    try:
        return await wildcard_store.ai_generate_items(
            CHAT_PROXY, request.instruction, key=request.key,
            existing_items=request.existing_items, count=request.count,
            use_syntax=request.use_syntax, model=request.model,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"AI generation failed: {exc}")


@app.post("/execute")
async def execute(request: ExecuteRequest) -> ExecuteResponse:
    # Raw parameters (prompt still carrying __wildcards__) get embedded into the
    # output files as generation metadata — the files are the prompt history.
    raw_parameters = dict(request.parameters or {})
    request = request.model_copy(update={"parameters": _expand_wildcards(request.parameters)})
    catalog = _get_catalog()
    result = catalog.get_workflow(request.workflow_id)
    if result is None:
        raise HTTPException(status_code=404, detail="Workflow not found")
    workflow, meta = result
    if meta.format == "ui":
        raise HTTPException(status_code=422, detail="UI-format workflows are not supported; re-export the workflow in ComfyUI API format.")
    if meta.requires_endpoint and not meta.endpoint_id and not meta.endpoint_name:
        raise HTTPException(status_code=400, detail=f"Workflow '{meta.id}' requires a dedicated RunPod endpoint — set endpoint_id in its meta.json")
    backend = app.state.backend

    job_params, node_params = _split_parameters(request, meta)
    for p in meta.parameters:
        if not isinstance(p, dict):
            continue
        if p.get("splits") and p.get("key") in job_params:
            m = re.match(r"^(\d+)x(\d+)", str(job_params.pop(p["key"])))
            if m:
                job_params.update(dict(zip(p["splits"], (int(g) for g in m.groups()))))
        if p.get("cast") in ("int", "float"):
            caster = {"int": int, "float": float}[p["cast"]]
            for bucket in (job_params, node_params):
                if bucket.get(p.get("key")) is not None:
                    bucket[p["key"]] = caster(bucket[p["key"]])
    bypass = [
        nid for group, ids in meta.bypass_groups.items()
        if str(job_params.pop(f"enable_{group}", "on")).lower() in ("off", "false", "0")
        for nid in ids
    ]
    job_input: dict[str, Any] = {**request.extra_data, **job_params}
    # A negative seed is the form's "random": the workers pin every seed
    # consumer to job["seed"], so it must not reach them — omit instead.
    if isinstance(job_input.get("seed"), (int, float)) and not isinstance(job_input.get("seed"), bool) and job_input["seed"] < 0:
        job_input.pop("seed")
    if bypass:
        job_input["bypass_nodes"] = bypass
    lp = job_input.get("live_preview")
    if isinstance(lp, bool):
        job_input["live_preview"] = {"enabled": lp}
    job_input["workflow"] = meta.remote_file or f"{meta.id}.json"
    job_input["job_name"] = f"{meta.id}-{time.strftime('%m%d-%H%M%S')}"
    endpoint_id = await _resolve_endpoint_id(meta)
    if endpoint_id:
        job_input["endpoint_id"] = endpoint_id
    if request.images:
        images_key = next(
            (p["key"] for p in meta.parameters
             if isinstance(p, dict) and p.get("type") == "images"),
            "images",
        )
        if meta.public_endpoint and images_key != "images":
            job_input[images_key] = (
                request.images[0]
                if next((p.get("max") for p in meta.parameters
                         if isinstance(p, dict) and p.get("key") == images_key), 1) == 1
                else request.images
            )
        else:
            job_input["images"] = request.images
    if request.video:
        job_input["video"] = request.video
    # V2 media bindings: a media param may declare explicit loader targets
    # ("target": "<node_id>:<widget>" or a list of them) — the worker patches
    # those nodes instead of walking loaders in id order.
    media_targets: dict[str, list[str]] = {}
    for p in meta.parameters:
        if not isinstance(p, dict) or p.get("type") not in ("images", "video", "audio"):
            continue
        tgt = p.get("target")
        tgts = [tgt] if isinstance(tgt, str) else (tgt if isinstance(tgt, list) else [])
        binds = [t.removeprefix("node:") for t in tgts
                 if isinstance(t, str) and ":" in t
                 and t not in ("job", "ui", "prompt") and not t.startswith("node:")]
        if binds:
            media_targets.setdefault(str(p["type"]), []).extend(binds)
    if media_targets:
        job_input["media_targets"] = media_targets
    if meta.prune_unfed_loaders:
        job_input["prune_unfed_loaders"] = True

    provider = meta.provider if meta.provider in ("runpod", "comfy_cloud") else "runpod"
    if provider == "runpod" and request.prefer_provider == "modal" and meta.modal_endpoint:
        modal_url = SETTINGS.modal_workers.get(meta.modal_endpoint)
        if modal_url:
            job_input["endpoint_id"] = modal_url
    if provider == "comfy_cloud" and not SETTINGS.comfy_cloud_api_key:
        raise HTTPException(
            status_code=400,
            detail="This workflow runs on Comfy Cloud — set the API key in Settings first")
    try:
        job_id = await backend.queue(
            workflow, node_params, job_input, client_id=request.client_id,
            job_meta={"workflow": meta.id, "parameters": raw_parameters,
                      "parameters_expanded": job_params},
            public_endpoint=meta.public_endpoint,
            provider=provider,
        )
        return ExecuteResponse(prompt_id=job_id, status="queued")
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Execution failed: {exc}")


@app.get("/execute/{prompt_id}/status")
async def execution_status(prompt_id: str, client_id: str | None = None) -> ExecutionStatus:
    try:
        return await app.state.backend.status(prompt_id)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Status check failed: {exc}")


@app.post("/execute/{prompt_id}/cancel")
async def cancel_execution(prompt_id: str):
    backend = app.state.backend
    if not hasattr(backend, "cancel"):
        raise HTTPException(status_code=501, detail="Backend does not support cancellation")
    try:
        await backend.cancel(prompt_id)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Cancel failed: {exc}")
    return {"ok": True}


_VIDEO_EXTS = (".mp4", ".webm", ".mov")
_AUDIO_EXTS = (".mp3", ".wav", ".m4a", ".ogg", ".flac", ".aac")


def _output_kind(name: str) -> str:
    lower = name.lower()
    if lower.endswith(_VIDEO_EXTS):
        return "video"
    if lower.endswith(_AUDIO_EXTS):
        return "audio"
    return "image"


@app.get("/outputs")
async def list_outputs(
    limit: int = 200,
    offset: int = 0,
    kind: str | None = None,
):
    limit = max(1, min(int(limit), SETTINGS.max_outputs_limit))
    offset = max(0, int(offset))
    kind_norm = (kind or "").strip().lower()
    if kind_norm in ("", "all"):
        kind_norm = ""

    base = SETTINGS.storage_dir / "outputs"
    if not base.is_dir():
        return {"outputs": [], "total": 0, "limit": limit, "offset": offset, "has_more": False}

    candidates: list[tuple[Path, Any]] = []
    for p in base.rglob("*"):
        if not p.is_file() or p.name.startswith(".") or is_sidecar_filename(p.name):
            continue
        if kind_norm and _output_kind(p.name) != kind_norm:
            continue
        try:
            candidates.append((p, p.stat()))
        except OSError:
            continue

    candidates.sort(key=lambda pair: pair[1].st_mtime, reverse=True)
    total = len(candidates)
    page = candidates[offset : offset + limit]

    items = []
    for p, stat in page:
        rel = p.relative_to(base)
        sub = rel.parent.as_posix() if str(rel.parent) != "." else ""
        qs = f"?subfolder={quote(sub)}" if sub else ""
        is_vid = p.suffix.lower() in _VIDEO_EXTS
        item = {
            "filename": p.name,
            "subfolder": sub,
            "type": "output",
            "url": f"/outputs/{quote(p.name)}{qs}",
            "path": str(p),
            "size": stat.st_size,
            "mtime": stat.st_mtime,
            "has_editor_project": is_vid and find_project_path_for(p) is not None,
        }
        t_url = thumb_url(p.name, sub)
        if t_url:
            item["thumb"] = t_url
        items.append(item)
    return {
        "outputs": items,
        "total": total,
        "limit": limit,
        "offset": offset,
        "has_more": (offset + len(items)) < total,
    }


@app.post("/outputs/zip")
async def outputs_zip(request: Request):
    """Bundle selected outputs into a single zip — built on disk so large
    videos stream through without loading in memory."""
    body = await request.json()
    files = body.get("files") or []
    base = (SETTINGS.storage_dir / "outputs").resolve()

    def _build() -> str | None:
        tmp = tempfile.NamedTemporaryFile(prefix="fh-outputs-", suffix=".zip", delete=False)
        tmp.close()
        used: set[str] = set()
        try:
            with zipfile.ZipFile(tmp.name, "w", zipfile.ZIP_DEFLATED, allowZip64=True) as zf:
                for f in files[:1000]:
                    fn = str((f or {}).get("filename") or "")
                    sub = str((f or {}).get("subfolder") or "").replace("\\", "/").strip("/")
                    if not fn:
                        continue
                    try:
                        path = output_path(fn, sub, "output")
                    except FileNotFoundError:
                        continue
                    if not path.is_file():
                        continue
                    arc = str(path.relative_to(base)) if base in path.parents else path.name
                    if arc in used:
                        stem, dot, ext = arc.rpartition(".")
                        i = 2
                        while f"{stem}_{i}{dot}{ext}" in used:
                            i += 1
                        arc = f"{stem}_{i}{dot}{ext}"
                    used.add(arc)
                    zf.write(path, arc)
        except Exception:
            Path(tmp.name).unlink(missing_ok=True)
            raise
        if not used:
            Path(tmp.name).unlink(missing_ok=True)
            return None
        return tmp.name

    zip_path = await asyncio.to_thread(_build)
    if zip_path is None:
        raise HTTPException(status_code=404, detail="No matching outputs")
    return FileResponse(
        zip_path,
        media_type="application/zip",
        filename=f"forgehub-outputs-{time.strftime('%Y%m%d-%H%M%S')}.zip",
        background=BackgroundTask(lambda: Path(zip_path).unlink(missing_ok=True)),
    )


@app.post("/outputs/save")
async def outputs_save(file: UploadFile = File(...)):
    """Save an edited image (PNG bytes) straight into the outputs folder."""
    data = await file.read()
    if len(data) > SETTINGS.max_upload_mb * 1024 * 1024:
        raise HTTPException(status_code=413, detail="File too large")
    base = (SETTINGS.storage_dir / "outputs").resolve()
    base.mkdir(parents=True, exist_ok=True)
    original = file.filename or "edited.png"
    stem = re.sub(r"[^a-zA-Z0-9_.\-]", "_", original.rsplit(".", 1)[0]).strip("_") or "edited"
    name = f"{stem}_{time.strftime('%Y%m%d-%H%M%S')}.png"
    target = base / name
    i = 2
    while target.exists():
        target = base / f"{stem}_{time.strftime('%Y%m%d-%H%M%S')}_{i}.png"
        i += 1
    target.write_bytes(data)
    return {"filename": target.name, "url": f"/outputs/{quote(target.name)}", "path": str(target)}


@app.post("/removebg")
async def removebg(file: UploadFile = File(...), model: str = "u2net"):
    """Remove the background of an uploaded image with rembg (local, CPU)."""
    try:
        from rembg import remove, new_session
    except Exception as exc:
        raise HTTPException(status_code=501, detail=f"rembg unavailable: {exc}")
    if model not in _REMBG_MODELS:
        raise HTTPException(status_code=400, detail=f"Unknown rembg model '{model}'")
    data = await file.read()
    if len(data) > SETTINGS.max_upload_mb * 1024 * 1024:
        raise HTTPException(status_code=413, detail="File too large")
    result = await asyncio.to_thread(_run_rembg, data, model)
    return Response(result, media_type="image/png")


_REMBG_MODELS = {"u2net", "birefnet-general-lite"}
_rembg_sessions: dict = {}


def _run_rembg(data: bytes, model: str) -> bytes:
    import io
    from PIL import Image
    from rembg import remove, new_session
    session = _rembg_sessions.get(model)
    if session is None:
        session = _rembg_sessions[model] = new_session(model)
    out = remove(Image.open(io.BytesIO(data)), session=session)
    buf = io.BytesIO()
    out.save(buf, "PNG")
    return buf.getvalue()


@app.get("/outputs/meta")
async def outputs_meta(limit: int = 30):
    """Prompt history — generation metadata read back from the output files."""
    from forgehub_backend.files import read_output_meta
    base = SETTINGS.storage_dir / "outputs"
    if not base.is_dir():
        return {"entries": []}
    entries = []
    for p in sorted(base.rglob("*"), key=lambda x: x.stat().st_mtime, reverse=True):
        if not p.is_file() or p.name.startswith(".") or p.name.endswith(".meta.json"):
            continue
        meta = read_output_meta(p)
        if not meta:
            continue
        rel = p.relative_to(base)
        params = meta.get("parameters") or {}
        entries.append({
            "filename": p.name,
            "subfolder": str(rel.parent) if str(rel.parent) != "." else "",
            "workflow": meta.get("workflow") or "",
            "prompt": str(params.get("prompt") or ""),
            "prompt_expanded": str(meta.get("prompt_expanded") or ""),
            "parameters": params,
            "texts": meta.get("texts") or {},
            "created": meta.get("created") or "",
        })
        if len(entries) >= limit:
            break
    return {"entries": entries}


@app.get("/outputs/{filename}/meta")
async def output_meta(filename: str, subfolder: str = ""):
    from forgehub_backend.files import output_path, read_output_meta
    try:
        path = output_path(filename, subfolder, "output")
    except FileNotFoundError:
        raise HTTPException(status_code=404, detail="Output not found")
    meta = read_output_meta(path)
    if meta is None:
        raise HTTPException(status_code=404, detail="No embedded metadata")
    return meta


@app.get("/outputs/{filename}")
async def output_proxy(request: Request, filename: str, subfolder: str = "", type: str = "output"):
    try:
        data = read_output_file(filename, subfolder, type)
        content_type = "application/octet-stream"
        if filename.lower().endswith((".png", ".jpg", ".jpeg", ".webp", ".gif")):
            content_type = "image/" + filename.split(".")[-1].lower()
        elif filename.lower().endswith((".mp4", ".webm", ".mov")):
            content_type = "video/" + filename.split(".")[-1].lower()
        elif filename.lower().endswith((".mp3", ".wav", ".ogg", ".flac")):
            content_type = "audio/" + filename.split(".")[-1].lower()
        range_header = request.headers.get("range")
        if range_header and range_header.startswith("bytes="):
            import re
            m = re.match(r"bytes=(\d*)-(\d*)", range_header)
            if m:
                start = int(m.group(1)) if m.group(1) else 0
                end = int(m.group(2)) if m.group(2) else len(data) - 1
                end = min(end, len(data) - 1)
                if start <= end:
                    return Response(
                        content=data[start : end + 1],
                        status_code=206,
                        media_type=content_type,
                        headers={
                            "Content-Range": f"bytes {start}-{end}/{len(data)}",
                            "Accept-Ranges": "bytes",
                            "Content-Length": str(end - start + 1),
                        },
                    )
        return Response(content=data, media_type=content_type, headers={"Accept-Ranges": "bytes"})
    except FileNotFoundError:
        raise HTTPException(status_code=404, detail="Output not found")


@app.get("/segments/{filename}")
async def segment_proxy(filename: str):
    path = (SETTINGS.storage_dir / "segments" / filename).resolve()
    if not path.is_file() or path.parent != (SETTINGS.storage_dir / "segments").resolve():
        raise HTTPException(status_code=404, detail="Segment not found")
    return FileResponse(path, media_type="audio/mpeg")


@app.get("/outputs/{filename}/thumb")
async def output_thumb(filename: str, subfolder: str = ""):
    try:
        thumb = await asyncio.to_thread(thumbnail_path, filename, subfolder)
    except FileNotFoundError:
        raise HTTPException(status_code=404, detail="Output not found")
    if thumb is None:
        raise HTTPException(status_code=404, detail="No thumbnail for this file type")
    return Response(content=thumb.read_bytes(), media_type="image/jpeg",
                    headers={"Cache-Control": "private, max-age=3600"})


@app.delete("/outputs/{filename}")
async def delete_output(filename: str, subfolder: str = ""):
    try:
        delete_output_file(filename, subfolder)
    except FileNotFoundError:
        raise HTTPException(status_code=404, detail="Output not found")
    return {"ok": True}


@app.post("/chat/actions")
async def apply_chat_actions(payload: dict[str, Any]):
    """Apply validated actions from chat response to a workflow and optionally execute."""
    workflow_id = payload.get("workflow_id")
    actions = payload.get("actions", [])
    if not workflow_id or not actions:
        raise HTTPException(status_code=400, detail="workflow_id and actions are required")

    catalog = _get_catalog()
    result = catalog.get_workflow(workflow_id)
    if result is None:
        raise HTTPException(status_code=404, detail="Workflow not found")
    workflow, meta = result
    workflow = await _resolve_prompt(workflow, meta)
    workflow = copy.deepcopy(workflow)

    parameters = {}
    should_queue = False
    for action in actions:
        action_type = action.get("type")
        if action_type == "set_widget_value":
            node_id = action.get("node_id")
            widget = action.get("widget")
            value = action.get("value")
            if node_id is not None and widget:
                parameters[f"{node_id}:{widget}"] = value
        elif action_type == "set_node_mode":
            pass
        elif action_type == "queue_workflow":
            should_queue = True

    if not should_queue:
        return {"status": "patched", "parameters": parameters}

    backend = app.state.backend
    job_input = {}
    if SETTINGS.execution_mode == "serverless":
        job_input = {
            "workflow": meta.remote_file or f"{meta.id}.json",
            "job_name": f"{meta.id}-{time.strftime('%m%d-%H%M%S')}",
        }
        ep_id = await _resolve_endpoint_id(meta)
        if ep_id:
            job_input["endpoint_id"] = ep_id
    provider = meta.provider if meta.provider in ("runpod", "comfy_cloud") else "runpod"
    job_id = await backend.queue(workflow, parameters, job_input, provider=provider)
    return {
        "status": "queued",
        "prompt_id": job_id,
        "parameters": parameters,
    }


def _media_mime_type(filename: str) -> str:
    ext = Path(filename).suffix.lower()
    mime_map = {
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".webp": "image/webp",
        ".gif": "image/gif",
        ".mp4": "video/mp4",
        ".webm": "video/webm",
        ".mov": "video/quicktime",
        ".mkv": "video/x-matroska",
        ".mp3": "audio/mpeg",
        ".wav": "audio/wav",
        ".ogg": "audio/ogg",
        ".flac": "audio/flac",
        ".m4a": "audio/mp4",
    }
    return mime_map.get(ext, "application/octet-stream")


@app.get("/video-editor/capabilities")
async def video_editor_capabilities() -> EditorCapabilitiesResponse:
    hw = await asyncio.to_thread(detect_hw_encoders)
    return EditorCapabilitiesResponse(
        hw_encoders=hw,
        default_hw=hw[0] if hw else "cpu",
        formats=["mp4", "webm", "gif", "webp"],
    )


@app.post("/video-editor/probe")
async def video_editor_probe(body: VideoProbeRequest) -> VideoProbeResponse:
    def _probe_all() -> list[VideoProbeItem]:
        results: list[VideoProbeItem] = []
        for item in body.items:
            sub = (item.subfolder or "").replace("\\", "/").strip("/")
            ftype = item.file_type or "output"
            try:
                path = output_path(item.filename, sub, ftype)
            except (FileNotFoundError, ValueError) as exc:
                results.append(
                    VideoProbeItem(
                        filename=item.filename,
                        subfolder=sub,
                        file_type=ftype,
                        error=str(exc),
                    )
                )
                continue
            info = probe_video(path, filename=item.filename, subfolder=sub, file_type=ftype)
            results.append(VideoProbeItem(**info))
        return results

    probed = await asyncio.to_thread(_probe_all)
    return VideoProbeResponse(items=probed)


@app.post("/video-editor/render")
async def video_editor_render(body: VideoRenderRequest) -> VideoRenderStatus:
    wf_names = _workflow_names_map(getattr(app.state, "catalog", None))
    try:
        return await asyncio.to_thread(
            VIDEO_RENDER_MANAGER.start_render,
            body,
            store=None,
            workflow_names=wf_names,
        )
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.get("/video-editor/jobs/{render_id}")
async def video_editor_status(render_id: str) -> VideoRenderStatus:
    status = VIDEO_RENDER_MANAGER.get_status(render_id)
    if status is None:
        raise HTTPException(status_code=404, detail="Render job not found")
    return status


@app.post("/video-editor/jobs/{render_id}/cancel")
async def video_editor_cancel(render_id: str) -> VideoRenderStatus:
    status = VIDEO_RENDER_MANAGER.cancel(render_id)
    if status is None:
        raise HTTPException(status_code=404, detail="Render job not found")
    return status


@app.get("/video-editor/jobs/{render_id}/download")
async def video_editor_download(render_id: str):
    res = VIDEO_RENDER_MANAGER.get_download_path(render_id)
    if res is None:
        raise HTTPException(status_code=404, detail="Rendered file not available")
    path, fname = res
    return FileResponse(
        path=path,
        media_type=_media_mime_type(fname),
        filename=fname,
        content_disposition_type="attachment",
    )


@app.get("/video-editor/jobs/{render_id}/project")
async def video_editor_job_project_download(render_id: str):
    res = VIDEO_RENDER_MANAGER.get_project_download_path(render_id)
    if res is None:
        raise HTTPException(status_code=404, detail="Project file not available")
    path, fname = res
    return FileResponse(
        path=path,
        media_type="application/json",
        filename=fname,
        content_disposition_type="attachment",
    )


@app.get("/video-editor/filmstrip")
async def video_editor_filmstrip(
    filename: str,
    subfolder: str = "",
    frames: int = Query(10, ge=4, le=20),
):
    try:
        sprite = await asyncio.to_thread(
            generate_filmstrip_sprite,
            filename,
            subfolder,
            frames,
        )
    except FileNotFoundError:
        raise HTTPException(status_code=404, detail="Output not found")
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))
    return FileResponse(
        path=sprite,
        media_type="image/jpeg",
        headers={"Cache-Control": "public", "max-age": "86400"},
    )


@app.post("/video-editor/extract-frame")
async def video_editor_extract_frame(body: VideoExtractFrameRequest) -> VideoExtractFrameResponse:
    wf_names = _workflow_names_map(getattr(app.state, "catalog", None))
    try:
        return await asyncio.to_thread(
            extract_video_frame,
            body,
            store=None,
            workflow_names=wf_names,
            manager=VIDEO_RENDER_MANAGER,
        )
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))


@app.get("/video-editor/frames/{frame_id}")
async def video_editor_get_temp_frame(frame_id: str, download: bool = False):
    res = VIDEO_RENDER_MANAGER.get_temp_frame(frame_id)
    if res is None:
        raise HTTPException(status_code=404, detail="Frame not available")
    path, fname = res
    return FileResponse(
        path=path,
        media_type="image/png",
        filename=fname,
        content_disposition_type="attachment" if download else "inline",
    )


@app.get("/video-editor/projects")
async def video_editor_list_projects() -> EditorProjectListResponse:
    autosave_raw, drafts_raw = await asyncio.to_thread(EDITOR_PROJECTS.list_editor_projects)
    output_projects = await asyncio.to_thread(list_output_file_projects)
    return EditorProjectListResponse(
        autosave=EditorProjectSummary(**autosave_raw) if autosave_raw else None,
        drafts=[EditorProjectSummary(**d) for d in drafts_raw],
        output_projects=output_projects,
    )


@app.post("/video-editor/projects")
async def video_editor_save_project(body: EditorProjectSaveRequest) -> EditorProjectSummary:
    seg_count, total_dur, thumb_fn, thumb_sub = extract_project_stats(body.project)
    payload = body.project.model_dump()
    payload["project_name"] = body.name.strip()
    payload["saved_at"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    try:
        saved = await asyncio.to_thread(
            EDITOR_PROJECTS.save_editor_project,
            name=body.name,
            project=payload,
            project_id=body.project_id,
            is_autosave=False,
            thumbnail_filename=thumb_fn,
            thumbnail_subfolder=thumb_sub,
            segment_count=seg_count,
            total_duration_s=total_dur,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    return EditorProjectSummary(**saved)


@app.put("/video-editor/autosave")
async def video_editor_save_autosave(body: EditorProjectPayload) -> EditorProjectSummary:
    seg_count, total_dur, thumb_fn, thumb_sub = extract_project_stats(body)
    payload = body.model_dump()
    payload["saved_at"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    saved = await asyncio.to_thread(
        EDITOR_PROJECTS.save_editor_project,
        name=body.project_name or "Autosave",
        project=payload,
        is_autosave=True,
        thumbnail_filename=thumb_fn,
        thumbnail_subfolder=thumb_sub,
        segment_count=seg_count,
        total_duration_s=total_dur,
    )
    return EditorProjectSummary(**saved)


@app.delete("/video-editor/autosave")
async def video_editor_clear_autosave():
    await asyncio.to_thread(EDITOR_PROJECTS.delete_editor_project, EDITOR_PROJECTS.AUTOSAVE_PROJECT_ID)
    return {"ok": True}


@app.get("/video-editor/projects/from-output")
async def video_editor_load_from_output(
    filename: str,
    subfolder: str = "",
) -> EditorProjectLoadResponse:
    try:
        return await asyncio.to_thread(load_project_from_output, filename, subfolder)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.get("/video-editor/projects/from-output/download")
async def video_editor_download_from_output(filename: str, subfolder: str = ""):
    sub = (subfolder or "").replace("\\", "/").strip("/")
    try:
        video_path = output_path(filename, sub, "output")
    except (FileNotFoundError, ValueError):
        raise HTTPException(status_code=404, detail="Output not found")
    if not video_path.is_file():
        raise HTTPException(status_code=404, detail="Output not found")
    proj_path = find_project_path_for(video_path)
    if proj_path is None or not proj_path.is_file():
        raise HTTPException(status_code=404, detail="No project file found for this video")
    return FileResponse(
        path=proj_path,
        media_type="application/json",
        filename=proj_path.name,
        content_disposition_type="attachment",
    )


@app.post("/video-editor/projects/import")
async def video_editor_import_project(
    body: EditorProjectImportRequest,
) -> EditorProjectLoadResponse:
    try:
        return await asyncio.to_thread(
            resolve_editor_project,
            body.project,
            source_kind="imported",
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.get("/video-editor/projects/{project_id}")
async def video_editor_get_project(project_id: str) -> EditorProjectLoadResponse:
    rec = await asyncio.to_thread(EDITOR_PROJECTS.get_editor_project, project_id)
    if rec is None:
        raise HTTPException(status_code=404, detail="Project not found")
    kind = "autosave" if rec.get("source_kind") == "autosave" else "draft"
    try:
        return await asyncio.to_thread(
            resolve_editor_project,
            rec.get("project") or {},
            project_id=str(rec["project_id"]),
            name=str(rec["name"]),
            source_kind=kind,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.delete("/video-editor/projects/{project_id}")
async def video_editor_delete_project(project_id: str):
    deleted = await asyncio.to_thread(EDITOR_PROJECTS.delete_editor_project, project_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Project not found")
    return {"ok": True}


# Serve the built ForgeHub frontend last, so API routes keep precedence.
_frontend_dir = Path(SETTINGS.frontend_dir) if SETTINGS.frontend_dir else None
if _frontend_dir and _frontend_dir.is_dir() and (_frontend_dir / "index.html").exists():
    app.mount("/", StaticFiles(directory=str(_frontend_dir), html=True), name="frontend")


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("forgehub_backend.main:app", host=SETTINGS.app_host, port=SETTINGS.app_port, log_level=SETTINGS.log_level.lower())
