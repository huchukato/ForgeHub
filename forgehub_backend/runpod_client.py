"""Async client for the RunPod serverless HTTP API (/run + /status)."""

import asyncio
import json
from typing import Any

import aiohttp

from forgehub_backend.config import SETTINGS


TERMINAL_STATES = {"COMPLETED", "FAILED", "CANCELLED", "TIMED_OUT"}


async def list_endpoints(api_key: str | None = None) -> list[dict[str, Any]]:
    """List the account's serverless endpoints (REST v1). Lets the UI fill in
    endpoint ids instead of asking the user to copy them from the console."""
    key = api_key or SETTINGS.runpod_api_key
    if not key:
        raise RuntimeError("RunPod API key not set")
    async with aiohttp.ClientSession(
        timeout=aiohttp.ClientTimeout(total=20),
        headers={"Authorization": f"Bearer {key}"},
    ) as session:
        async with session.get("https://api.runpod.io/v2/serverless") as resp:
            body = await resp.text()
            if not resp.ok:
                raise RuntimeError(f"RunPod {resp.status}: {body[:300]}")
            data = json.loads(body)
    items = data if isinstance(data, list) else next(
        (v for v in data.values() if isinstance(v, list)), [])
    return [
        {
            "id": ep.get("id", ""),
            "name": ep.get("name", ""),
            "image": ep.get("image", ""),
            "gpus": ",".join(ep.get("gpu", {}).get("pools") or []),
            "workers": (ep.get("workers") or {}).get("max"),
            "createdAt": ep.get("createdAt", ""),
        }
        for ep in items
    ]


async def list_network_volumes(api_key: str | None = None) -> list[dict[str, Any]]:
    """List the account's network volumes — used to prefill the S3 output
    storage settings (bucket = volume id, datacenter = volume dc)."""
    key = api_key or SETTINGS.runpod_api_key
    if not key:
        raise RuntimeError("RunPod API key not set")
    async with aiohttp.ClientSession(
        timeout=aiohttp.ClientTimeout(total=20),
        headers={"Authorization": f"Bearer {key}"},
    ) as session:
        async with session.get("https://api.runpod.io/v2/network-volumes") as resp:
            body = await resp.text()
            if not resp.ok:
                raise RuntimeError(f"RunPod {resp.status}: {body[:300]}")
            data = json.loads(body)
    items = data.get("networkVolumes") if isinstance(data, dict) else data
    return [
        {
            "id": v.get("id", ""),
            "name": v.get("name", ""),
            "size": v.get("size"),
            "dataCenter": (v.get("dataCenter") or {}).get("id")
                if isinstance(v.get("dataCenter"), dict) else v.get("dataCenter") or "",
        }
        for v in (items or [])
    ]


_HUB_RELEASE_CACHE: dict[str, tuple[float, dict[str, Any] | None]] = {}

_HUB_LISTINGS_QUERY = """
    query {
      listings(input: {}) {
        repoOwner
        repoName
        listedRelease {
          id
          name
          tagName
          createdAt
          build {
            id
            imageName
          }
        }
      }
    }
"""


async def hub_latest_release(repo: str, ttl: float = 300.0) -> dict[str, Any] | None:
    """Currently listed release of a Hub repo ('owner/name') — public catalog, cached 5 min."""
    import time as _time

    now = _time.monotonic()
    cached = _HUB_RELEASE_CACHE.get(repo)
    if cached and now - cached[0] < ttl:
        return cached[1]
    async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=20)) as session:
        async with session.post(
            "https://api.runpod.io/graphql",
            json={"query": _HUB_LISTINGS_QUERY},
        ) as resp:
            body = await resp.text()
            if not resp.ok:
                raise RuntimeError(f"RunPod {resp.status}: {body[:300]}")
            data = json.loads(body)
    listings = (data.get("data") or {}).get("listings") or []
    owner, _, name = repo.partition("/")
    rel = None
    for l in listings:
        if l.get("repoOwner") == owner and l.get("repoName") == name:
            listed = l.get("listedRelease") or {}
            build = listed.get("build") or {}
            rel = {
                "hubReleaseId": listed.get("id"),
                "tagName": listed.get("tagName", ""),
                "imageName": build.get("imageName", ""),
            }
            break
    _HUB_RELEASE_CACHE[repo] = (now, rel)
    return rel


async def update_endpoint_image(endpoint_id: str, image: str, api_key: str | None = None) -> dict[str, Any]:
    """PATCH an endpoint's container image — rolls out as workers cycle."""
    key = api_key or SETTINGS.runpod_api_key
    if not key:
        raise RuntimeError("RunPod API key not set")
    async with aiohttp.ClientSession(
        timeout=aiohttp.ClientTimeout(total=30),
        headers={"Authorization": f"Bearer {key}"},
    ) as session:
        async with session.patch(
            f"https://api.runpod.io/v2/serverless/{endpoint_id}",
            json={"image": image},
        ) as resp:
            body = await resp.text()
            if not resp.ok:
                raise RuntimeError(f"RunPod {resp.status}: {body[:500]}")
            try:
                return json.loads(body)
            except json.JSONDecodeError:
                return {}


class RunPodClient:
    def __init__(
        self,
        endpoint_id: str | None = None,
        api_key: str | None = None,
        base_url: str | None = None,
        attach_s3: bool = True,
    ):
        self.api_key = api_key or SETTINGS.runpod_api_key
        self.attach_s3 = attach_s3
        if base_url:
            self.base_url = base_url.rstrip("/")
        else:
            endpoint_id = endpoint_id or SETTINGS.runpod_endpoint_id
            self.base_url = f"https://api.runpod.ai/v2/{endpoint_id}"
        self._session: aiohttp.ClientSession | None = None

    async def _session_or_new(self) -> aiohttp.ClientSession:
        if self._session is None or self._session.closed:
            self._session = aiohttp.ClientSession(
                timeout=aiohttp.ClientTimeout(total=120),
                headers={"Authorization": f"Bearer {self.api_key}"},
            )
        return self._session

    async def close(self):
        if self._session and not self._session.closed:
            await self._session.close()
            self._session = None

    async def _request(self, method: str, path: str, **kwargs) -> dict[str, Any]:
        session = await self._session_or_new()
        async with session.request(method, f"{self.base_url}{path}", **kwargs) as response:
            body = await response.text()
            if not response.ok:
                raise RuntimeError(f"RunPod {response.status}: {body[:500]}")
            try:
                return json.loads(body)
            except json.JSONDecodeError:
                raise RuntimeError(f"RunPod returned non-JSON response: {body[:500]}")

    async def run(self, job_input: dict[str, Any]) -> str:
        """Queue a job; returns the RunPod job id."""
        body: dict[str, Any] = {"input": job_input}
        if self.attach_s3 and SETTINGS.runpod_s3_endpoint and SETTINGS.runpod_s3_bucket:
            s3 = {
                "accessId": SETTINGS.runpod_s3_access_id,
                "accessSecret": SETTINGS.runpod_s3_access_secret,
                "bucketName": SETTINGS.runpod_s3_bucket,
                "endpointUrl": SETTINGS.runpod_s3_endpoint,
            }
            if SETTINGS.runpod_s3_region:
                s3["region"] = SETTINGS.runpod_s3_region
            body["s3Config"] = s3
        result = await self._request("POST", "/run", json=body)
        job_id = result.get("id")
        if not job_id:
            raise RuntimeError(f"RunPod /run did not return a job id: {result}")
        return job_id

    async def status(self, job_id: str) -> dict[str, Any]:
        return await self._request("GET", f"/status/{job_id}")

    async def cancel(self, job_id: str) -> dict[str, Any]:
        return await self._request("POST", f"/cancel/{job_id}")

    async def wait_for_completion(
        self,
        job_id: str,
        timeout: float | None = None,
        poll_interval: float | None = None,
    ) -> dict[str, Any]:
        """Poll /status until a terminal state; returns the full status payload."""
        timeout = timeout or SETTINGS.runpod_job_timeout
        poll_interval = poll_interval or SETTINGS.runpod_poll_interval
        loop = asyncio.get_event_loop()
        deadline = loop.time() + timeout
        while loop.time() < deadline:
            result = await self.status(job_id)
            state = result.get("status", "")
            if state in TERMINAL_STATES:
                return result
            await asyncio.sleep(poll_interval)
        return {"id": job_id, "status": "TIMED_OUT", "error": f"job exceeded {timeout}s"}
