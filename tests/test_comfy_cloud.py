import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from forgehub_backend.comfy_cloud_client import ComfyCloudClient
from forgehub_backend.executor import (
    _build_comfy_asset_ref,
    _connected_node_ids,
    _normalize_comfy_cloud_status,
    _prune_nodes,
    _upload_and_patch_comfy_cloud_media,
)


def _client():
    return ComfyCloudClient(api_key="test-key", base_url="https://cloud.test")


def test_auth_headers():
    h = _client().auth_headers()
    assert h["X-API-Key"] == "test-key"
    assert h["Authorization"] == "Bearer test-key"


def test_asset_content_url():
    c = _client()
    assert c.asset_content_url("a b") == "https://cloud.test/api/v2/assets/a%20b/content"


def test_map_progress_event():
    out = ComfyCloudClient.map_sse_event_to_progress("progress", {
        "step": 4, "steps": 20, "current_node": "9", "node_type": "KSampler",
    })
    assert out["progress_pct"] == 20
    assert out["step"] == 4 and out["total_steps"] == 20
    assert out["stage"] == "sampling"
    assert out["message"] == "KSampler · 4/20"


def test_map_progress_fractional_value():
    out = ComfyCloudClient.map_sse_event_to_progress("progress", {"value": 0.42})
    assert out["progress_pct"] == 42


def test_map_preview_event():
    out = ComfyCloudClient.map_sse_event_to_progress("preview", {
        "b64": "data:image/jpeg;base64,AAAA", "seq": 3, "mime_type": "image/jpeg",
    })
    assert out["preview"]["b64"] == "AAAA"
    assert out["preview"]["media_type"] == "image"
    assert out["_preserve_progress"] is True


def test_map_unknown_event_returns_none():
    assert ComfyCloudClient.map_sse_event_to_progress("log", {"x": 1}) is None


def _cloud_status(status="completed", outputs=None):
    return {
        "id": "job1",
        "status": status,
        "created_at": "2026-12-24T10:00:00Z",
        "execution_start_time": "2026-12-24T10:00:05Z",
        "execution_end_time": "2026-12-24T10:01:05Z",
        "outputs": outputs if outputs is not None else [],
    }


def test_normalize_completed_with_asset_output():
    cc = _client()
    norm = _normalize_comfy_cloud_status(_cloud_status(outputs=[
        {"asset_id": "a1", "kind": "video", "filename": "clip.mp4"},
    ]), cc)
    assert norm["status"] == "COMPLETED"
    entry = norm["output"]["outputs"][0]
    assert entry["filename"] == "clip.mp4"
    assert entry["url"] == cc.asset_content_url("a1")
    assert entry["headers"]["X-API-Key"] == "test-key"
    assert norm["delayTime"] == 5000 and norm["executionTime"] == 60000


def test_normalize_status_mapping():
    cc = _client()
    assert _normalize_comfy_cloud_status({"status": "queued"}, cc)["status"] == "IN_QUEUE"
    assert _normalize_comfy_cloud_status({"status": "running"}, cc)["status"] == "IN_PROGRESS"
    assert _normalize_comfy_cloud_status({"status": "cancelled"}, cc)["status"] == "CANCELLED"
    failed = _normalize_comfy_cloud_status({"status": "failed", "error_message": "boom"}, cc)
    assert failed["status"] == "FAILED" and failed["error"] == "boom"


def test_normalize_text_outputs():
    cc = _client()
    norm = _normalize_comfy_cloud_status(_cloud_status(outputs=[
        {"kind": "text", "label": "Prompt", "text": "hello"},
    ]), cc)
    assert norm["output"]["texts"] == {"Prompt": "hello"}


def test_build_asset_ref():
    ref = _build_comfy_asset_ref({"id": "a9", "file_path": "img.png"}, "img.png")
    assert ref == {"__type": "core/ASSET", "info": {"id": "a9", "file_path": "img.png"}}


def _graph():
    return {
        "1": {"class_type": "LoadImage", "inputs": {"image": "baked.png"}},
        "2": {"class_type": "LoadImage", "inputs": {"image": "baked2.png"}},
        "3": {"class_type": "SaveImage", "inputs": {"images": ["2", 0]}},
    }


class _FakeCloud:
    def __init__(self):
        self.uploads = []

    async def upload_asset(self, data, filename, content_type="application/octet-stream"):
        self.uploads.append(filename)
        return {"id": f"asset-{len(self.uploads)}", "file_path": filename}


def test_cloud_media_targets_bind_exact_nodes():
    import asyncio
    graph = _graph()
    payload = {"images": ["data:image/png;base64,AAAA", "data:image/png;base64,BBBB"],
               "media_targets": {"images": ["2:image"]}}
    patched = asyncio.run(_upload_and_patch_comfy_cloud_media(_FakeCloud(), graph, payload))
    # target 2:image got the FIRST upload; orphan node 1 is pruned (feeds nothing)
    assert patched["2"]["inputs"]["image"]["__type"] == "core/ASSET"
    assert "1" not in patched


def test_cloud_media_sequential_fallback():
    import asyncio
    graph = _graph()
    payload = {"images": ["data:image/png;base64,AAAA"]}
    patched = asyncio.run(_upload_and_patch_comfy_cloud_media(_FakeCloud(), graph, payload))
    # node 1 is an orphan (nothing consumes it) → pruned; node 2 (feeds Save) gets the upload
    assert patched["2"]["inputs"]["image"]["__type"] == "core/ASSET"
    assert "1" not in patched


def test_cloud_prune_unfed_optin():
    import asyncio
    graph = _graph()
    payload = {"images": ["data:image/png;base64,AAAA"], "prune_unfed_loaders": True}
    patched = asyncio.run(_upload_and_patch_comfy_cloud_media(_FakeCloud(), graph, payload))
    assert "1" not in patched  # unfed loader pruned
    assert "2" in patched and "3" in patched


def test_connected_node_ids():
    graph = _graph()
    assert _connected_node_ids(graph) == {"2", "3"}


def test_prune_nodes_cascades():
    graph = {
        "1": {"class_type": "A", "inputs": {"x": ["2", 0]}},
        "2": {"class_type": "B", "inputs": {"y": 1}},
        "3": {"class_type": "C", "inputs": {"z": ["1", 0]}},
    }
    out = _prune_nodes(graph, ["2"])
    assert "2" not in out and "1" not in out and "3" not in out
