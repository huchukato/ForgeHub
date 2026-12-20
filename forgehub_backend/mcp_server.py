"""ForgeHub MCP server — exposes workflows, jobs and outputs to MCP clients.

Mounted inside the main FastAPI app at /mcp (Streamable HTTP transport).
Tools call the route handlers directly, so behaviour — wildcard expansion,
splits/casts, seed normalisation, endpoint resolution — stays identical to
the app. Local file paths are accepted for image inputs: the server is on
the user's machine, so it reads and uploads them."""

import base64
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException
from mcp.server.fastmcp import FastMCP

from forgehub_backend.files import save_uploaded_b64, save_uploaded_image
from forgehub_backend.models import ExecuteRequest

# Inner route lives at "/" so `app.mount("/mcp", ...)` serves POST /mcp directly.
mcp = FastMCP("forgehub", json_response=True, streamable_http_path="/")

_IMAGE_SUFFIXES = {".png", ".jpg", ".jpeg", ".webp", ".gif"}


def mount_mcp(app: FastAPI) -> None:
    """Mount the Streamable-HTTP MCP app at /mcp. The parent lifespan must
    keep `mcp.session_manager.run()` alive while serving."""
    app.mount("/mcp", mcp.streamable_http_app())


async def _call(fn: Any, *args: Any, **kwargs: Any) -> Any:
    """Invoke a route handler; surface HTTPException detail as the tool error."""
    try:
        return await fn(*args, **kwargs)
    except HTTPException as exc:
        raise RuntimeError(str(exc.detail)) from exc


@mcp.tool()
async def list_workflows() -> list[dict[str, Any]]:
    """List every recipe (workflow) ForgeHub can run, with its id, name and section."""
    from forgehub_backend import main as m
    res = await _call(m.list_workflows)
    return [w.model_dump(exclude={"parameters", "bypass_groups"}) for w in res.workflows]


@mcp.tool()
async def get_workflow(workflow_id: str) -> dict[str, Any]:
    """Get a workflow's full meta — including its parameter schema (keys, labels,
    types, defaults, required, options) needed to build a submit_job call."""
    from forgehub_backend import main as m
    return (await _call(m.get_workflow, workflow_id)).model_dump()


@mcp.tool()
async def submit_job(
    workflow_id: str,
    parameters: dict[str, Any] | None = None,
    images: list[str] | None = None,
    image_paths: list[str] | None = None,
    extra_data: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Queue a job for a workflow on its RunPod endpoint and return its prompt_id.

    `parameters` keys come from the workflow's meta (e.g. `9:prompt`, `image_size`,
    `seed` — a negative seed means random). `images` accepts previously uploaded
    filenames, base64 strings or data-URLs; `image_paths` accepts absolute local
    file paths — they are uploaded and passed as the job's image input. Use
    job_status with the returned prompt_id to poll for the result."""
    from forgehub_backend import main as m

    filenames = list(images or [])
    for raw in image_paths or []:
        p = Path(raw).expanduser()
        if not p.is_file():
            raise RuntimeError(f"File not found: {raw}")
        b64 = base64.b64encode(p.read_bytes()).decode("ascii")
        if p.suffix.lower() in _IMAGE_SUFFIXES:
            filenames.append(save_uploaded_image(b64, p.name))
        else:
            filenames.append(save_uploaded_b64(b64, p.name))

    res = await _call(m.execute, ExecuteRequest(
        workflow_id=workflow_id,
        parameters=parameters or {},
        images=filenames,
        extra_data=extra_data or {},
    ))
    return res.model_dump()


@mcp.tool()
async def job_status(prompt_id: str) -> dict[str, Any]:
    """Poll a job's status — returns status (running/success/error), produced
    outputs with download URLs, ShowText traces and billed cost when known."""
    from forgehub_backend import main as m
    return (await _call(m.execution_status, prompt_id)).model_dump()


@mcp.tool()
async def cancel_job(prompt_id: str) -> dict[str, Any]:
    """Cancel a queued or running job."""
    from forgehub_backend import main as m
    return await _call(m.cancel_execution, prompt_id)


@mcp.tool()
async def list_outputs(limit: int = 30) -> list[dict[str, Any]]:
    """List recently produced output files (newest first) with filename,
    local path, size and download URL — the paths are readable locally."""
    from forgehub_backend import main as m
    res = await _call(m.list_outputs)
    return [
        {k: item[k] for k in ("filename", "subfolder", "type", "url", "path", "size", "mtime") if k in item}
        for item in res.get("outputs", [])[:limit]
    ]


@mcp.tool()
async def list_endpoints() -> list[dict[str, Any]]:
    """List the account's RunPod serverless endpoints (id, name, image) —
    workflows resolve their endpoint by name."""
    from forgehub_backend import main as m
    res = await _call(m.runpod_endpoints)
    return [
        {k: e.get(k) for k in ("id", "name", "image")}
        for e in res.get("endpoints", [])
    ]


@mcp.tool()
async def hub_updates() -> dict[str, Any]:
    """List deployed endpoints whose image is older than the Hub's latest release
    — when a job fails for a missing feature, update the endpoint first."""
    from forgehub_backend import main as m
    return await _call(m.runpod_hub_updates)


@mcp.tool()
async def list_wildcards() -> list[str]:
    """List wildcard keys usable in prompt templates as `__key__` or inside
    `{a|b}` dynamic groups — expanded backend-side on submit_job."""
    from forgehub_backend import main as m
    res = await _call(m.list_wildcards)
    return res.get("wildcards", [])


@mcp.tool()
async def wildcard_values(key: str) -> list[str]:
    """Return the options of one wildcard key (e.g. `mmh3/action`)."""
    from forgehub_backend import main as m
    res = await _call(m.wildcard_values, key=key)
    return res.get("values", [])


@mcp.tool()
async def expand_wildcard(template: str, count: int = 4, seed: int | None = None) -> dict[str, Any]:
    """Preview a prompt template's expansion — returns `count` sample
    expansions of `__key__` wildcards and `{a|b}` groups, same engine the
    backend applies before queuing a job."""
    from forgehub_backend import main as m
    from forgehub_backend.models import WildcardPreviewRequest
    return await _call(m.preview_wildcards, WildcardPreviewRequest(template=template, count=count, seed=seed))


_REVIEW_PROMPT = (
    "You are a strict QA reviewer for AI-generated images. Judge the attached "
    "image: anatomy and pose coherence, hands and faces, artifacts, prompt "
    "adherence, composition. Reply with a single JSON object — no preamble — "
    'whose "message" field contains a JSON-encoded verdict string with keys '
    '{"approved": bool, "score": int (1-10), "issues": ["short issue", ...], '
    '"revised_prompt": "improved English prompt fixing the issues, empty if '
    'approved"}. Score 8 or above means approved.'
)


def _parse_verdict(message: str) -> dict[str, Any]:
    import json
    text = message.strip()
    first, last = text.find("{"), text.rfind("}")
    if first >= 0 and last > first:
        try:
            data = json.loads(text[first:last + 1])
            if isinstance(data, dict):
                return {
                    "approved": bool(data.get("approved")),
                    "score": data.get("score"),
                    "issues": list(data.get("issues") or []),
                    "revised_prompt": str(data.get("revised_prompt") or ""),
                }
        except json.JSONDecodeError:
            pass
    return {"approved": None, "score": None, "issues": [], "revised_prompt": ""}


@mcp.tool()
async def review_output(
    filename: str = "",
    workflow_id: str = "",
    focus: str = "",
    model: str = "",
) -> dict[str, Any]:
    """Vision QA on a produced output — the Forge worker's QwenVL (chat op)
    reviews the image and returns a verdict: approved, score (1-10), issues[],
    revised_prompt (ready to re-submit when not approved). Pass `filename`
    from list_outputs (default: newest output); `workflow_id` chooses which
    endpoint answers (default: the configured Forge endpoint); `focus` narrows
    the review (e.g. 'hands', 'prompt adherence')."""
    import os
    from forgehub_backend import main as m
    from forgehub_backend.chat_proxy import CHAT_PROXY
    res = await _call(m.list_outputs)
    items = res.get("outputs", [])
    item = next((i for i in items if i.get("filename") == filename), None) if filename else (items[0] if items else None)
    if not item:
        raise RuntimeError(f"output '{filename or 'latest'}' not found")
    path = item.get("path")
    if not path or not os.path.isfile(path):
        raise RuntimeError(f"output '{item.get('filename')}' has no readable local path")
    if Path(path).suffix.lower() not in _IMAGE_SUFFIXES:
        raise RuntimeError(f"output '{item.get('filename')}' is not an image")
    img_b64 = base64.b64encode(Path(path).read_bytes()).decode()
    prompt = _REVIEW_PROMPT + (f"\nFocus especially on: {focus}." if focus else "")
    out = await CHAT_PROXY._worker_op({
        "op": "chat",
        "backend": "gguf",
        "model": model or "Qwen3.5-9B-Heretic-Forge-GGUF",
        "messages": [{"role": "user", "content": prompt}],
        "images": [img_b64],
        "options": {"temperature": 0.2},
    }, workflow_id)
    message = str(out.get("message") or "")
    verdict = _parse_verdict(message)
    verdict["filename"] = item.get("filename")
    verdict["thinking"] = out.get("thinking") or ""
    verdict["raw_message"] = message
    return verdict


@mcp.tool()
async def runpod_op(workflow_id: str, op: str, payload: dict[str, Any] | None = None) -> dict[str, Any]:
    """Run a worker-side op on the workflow's endpoint and wait for the result:
    lora_list/lora_repo/lora_download/lora_delete, ckpt_*/dm_* equivalents, or the
    NG Director ops director_plan (CPU-only plan preview) and director_ai
    (analyzes reference images and writes a shots plan)."""
    from forgehub_backend import main as m
    body = {"workflow_id": workflow_id, "op": op, **(payload or {})}
    return await _call(m.runpod_loras, body)
