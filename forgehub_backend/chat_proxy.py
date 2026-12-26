"""Proxy chat requests to ComfyUI-QwenVL-Mod endpoints."""

import json
from typing import Any

import aiohttp

from forgehub_backend.config import SETTINGS
from forgehub_backend.models import ChatRequest, ChatResponse


class ChatProxy:
    def __init__(self, base_url: str | None = None):
        self._explicit_base_url = base_url
        self._session: aiohttp.ClientSession | None = None

    @property
    def base_url(self) -> str:
        return self._explicit_base_url or SETTINGS.chat_base_url

    async def _session_or_new(self) -> aiohttp.ClientSession:
        if self._session is None or self._session.closed:
            self._session = aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=600))
        return self._session

    async def close(self):
        if self._session and not self._session.closed:
            await self._session.close()
            self._session = None

    @staticmethod
    async def _raise_with_body(response: aiohttp.ClientResponse) -> None:
        body = await response.text()
        try:
            detail = json.loads(body).get("error") or body
        except (json.JSONDecodeError, AttributeError):
            detail = body
        raise RuntimeError(f"ComfyUI {response.status}: {detail or response.reason}")

    async def models(self) -> dict[str, list[str]]:
        if SETTINGS.chat_llm_url.startswith("worker:"):
            # Static — listing via a worker op would spin up a billable job.
            return {"models": [SETTINGS.chat_llm_model]}
        session = await self._session_or_new()
        if SETTINGS.chat_llm_url:
            async with session.get(f"{SETTINGS.chat_llm_url}/models") as response:
                if not response.ok:
                    await self._raise_with_body(response)
                data = await response.json()
                return {"models": [m.get("id", "") for m in data.get("data", [])]}
        async with session.get(f"{self.base_url}/qwenvl/chat/models") as response:
            if not response.ok:
                await self._raise_with_body(response)
            return await response.json()

    async def chat(
        self,
        request: ChatRequest,
        graph: dict[str, Any] | None = None,
        workflow_hint: str | None = None,
    ) -> ChatResponse:
        if SETTINGS.chat_llm_url.startswith("worker:"):
            return await self._chat_worker(request, graph, workflow_hint)
        session = await self._session_or_new()
        if SETTINGS.chat_llm_url:
            return await self._chat_llm(session, request, workflow_hint)
        payload = {
            "backend": request.backend,
            "model": request.model,
            "messages": [msg.model_dump() for msg in request.messages],
            "images": request.images[: SETTINGS.max_chat_images],
            "options": request.options,
        }
        if graph is not None:
            payload["graph"] = graph
        async with session.post(f"{self.base_url}/qwenvl/chat", json=payload) as response:
            if not response.ok:
                await self._raise_with_body(response)
            data = await response.json()
            return ChatResponse(**data)

    async def _chat_llm(
        self,
        session: aiohttp.ClientSession,
        request: ChatRequest,
        workflow_hint: str | None = None,
    ) -> ChatResponse:
        system = _system_prompt(request.workflow_id)
        if workflow_hint:
            system += (
                f"\n\nThe user is working on the workflow: {workflow_hint}. "
                "Tailor prompts to what this workflow generates."
            )
        messages = [{"role": "system", "content": system}]
        messages += [{"role": m.role, "content": m.content} for m in request.messages]
        content, _, _ = await self.complete_llm(
            messages=messages,
            images=request.images[: SETTINGS.max_chat_images] if request.images else None,
            model=request.model,
            temperature=0.7,
            max_tokens=request.options.get("max_tokens") if request.options else None,
        )
        return ChatResponse(message=content)

    async def _chat_worker(
        self,
        request: ChatRequest,
        graph: dict[str, Any] | None = None,
        workflow_hint: str | None = None,
    ) -> ChatResponse:
        system = _system_prompt(request.workflow_id)
        if workflow_hint:
            system += (
                f"\n\nThe user is working on the workflow: {workflow_hint}. "
                "Tailor prompts to what this workflow generates."
            )
        history = "\n".join(
            f"{msg.role.upper()}: {msg.content}" for msg in request.messages
        )
        payload: dict[str, Any] = {
            "op": "complete",
            "backend": request.backend,
            "model": request.model or SETTINGS.chat_llm_model,
            "system": system,
            "prompt": f"CONVERSATION:\n{history}\n\nRESPONSE:",
            "images": request.images[: SETTINGS.max_chat_images],
            "options": request.options,
        }
        out = await self._worker_op(payload, request.workflow_id or "")
        return ChatResponse(**out)

    async def _worker_op(self, payload: dict[str, Any], workflow_id: str) -> dict[str, Any]:
        endpoint_id = await self._resolve_worker_endpoint(workflow_id)
        from forgehub_backend.runpod_client import RunPodClient
        client = RunPodClient(endpoint_id=endpoint_id)
        try:
            job_id = await client.run(payload)
            status = await client.wait_for_completion(job_id, timeout=300)
        finally:
            await client.close()
        state = status.get("status")
        if state != "COMPLETED":
            raise RuntimeError(status.get("error") or f"worker chat {str(state).lower()}")
        return status.get("output") or {}

    @staticmethod
    async def _resolve_worker_endpoint(workflow_id: str) -> str:
        if workflow_id:
            from forgehub_backend.workflow_catalog import WorkflowCatalog
            result = WorkflowCatalog().get_workflow(workflow_id)
            if result:
                meta = result[1]
                if meta.endpoint_id:
                    return meta.endpoint_id
                if meta.endpoint_name:
                    from forgehub_backend.runpod_client import list_endpoints
                    eps = await list_endpoints()
                    matches = [e for e in eps if meta.endpoint_name.lower() in e.get("name", "").lower()]
                    if matches:
                        matches.sort(key=lambda e: e.get("createdAt", ""), reverse=True)
                        return matches[0]["id"]
        if SETTINGS.runpod_endpoint_id:
            return SETTINGS.runpod_endpoint_id
        raise RuntimeError("worker chat needs a Forge worker endpoint — set it in Settings")

    @staticmethod
    def _to_data_url(image_b64: str) -> str:
        if image_b64.startswith(("data:", "http://", "https://")):
            return image_b64
        # Sniff common image signatures for accurate MIME type.
        mime = "image/jpeg"
        if image_b64.startswith("iVBOR"):
            mime = "image/png"
        elif image_b64.startswith("UklGR"):
            mime = "image/webp"
        elif image_b64.startswith("R0lGOD"):
            mime = "image/gif"
        return f"data:{mime};base64,{image_b64}"

    @classmethod
    def _attach_images_openai(cls, messages: list[dict[str, Any]], images: list[str]) -> list[dict[str, Any]]:
        if not images:
            return messages
        out = [dict(m) for m in messages]
        # Attach images to the last user message.
        for idx in range(len(out) - 1, -1, -1):
            if out[idx].get("role") == "user":
                text = str(out[idx].get("content") or "")
                parts: list[dict[str, Any]] = [{"type": "text", "text": text}]
                for img in images[: SETTINGS.max_chat_images]:
                    parts.append({"type": "image_url", "image_url": {"url": cls._to_data_url(img)}})
                out[idx]["content"] = parts
                break
        return out

    async def complete_llm(
        self,
        messages: list[dict[str, Any]],
        *,
        images: list[str] | None = None,
        model: str = "",
        temperature: float = 0.7,
        max_tokens: int | None = None,
    ) -> tuple[str, bool, str | None]:
        """Run a completion through the configured Prompt Assist backend.

        Returns (content, used_vision, warning). When images are provided to an
        OpenAI-compatible LLM that rejects multimodal payloads (400/422),
        automatically retries once in text-only mode and reports a warning.
        """
        clean_images = [img for img in (images or []) if img][: SETTINGS.max_chat_images]

        if SETTINGS.chat_llm_url.startswith("worker:"):
            options: dict[str, Any] = {"temperature": temperature}
            if max_tokens is not None:
                options["max_tokens"] = max_tokens
            out = await self._worker_op({
                "op": "chat",
                "backend": "gguf",
                "model": model or SETTINGS.chat_llm_model,
                "messages": messages,
                "images": clean_images,
                "options": options,
            }, "")
            return str(out.get("message") or ""), bool(clean_images), None

        session = await self._session_or_new()
        if SETTINGS.chat_llm_url:
            key = (
                SETTINGS.runpod_api_key if "api.runpod.ai" in SETTINGS.chat_llm_url else ""
            ) or SETTINGS.chat_llm_key
            headers = {"Authorization": f"Bearer {key}"} if key else {}
            base_payload: dict[str, Any] = {
                "model": model or SETTINGS.chat_llm_model,
                "temperature": temperature,
            }
            if max_tokens is not None:
                base_payload["max_tokens"] = max_tokens

            async def _post(msg_list: list[dict[str, Any]]) -> tuple[int, str, dict[str, Any] | None]:
                payload = {**base_payload, "messages": msg_list}
                async with session.post(
                    f"{SETTINGS.chat_llm_url}/chat/completions", json=payload, headers=headers
                ) as response:
                    if response.ok:
                        return response.status, "", await response.json()
                    body = await response.text()
                    return response.status, body, None

            if clean_images:
                mm_messages = self._attach_images_openai(messages, clean_images)
                status, body, data = await _post(mm_messages)
                if data is not None:
                    msg = data["choices"][0]["message"]
                    return (msg.get("content") or msg.get("reasoning_content") or ""), True, None
                if status in (400, 415, 422):
                    # Retry without images if the selected LLM does not support vision.
                    status2, body2, data2 = await _post(messages)
                    if data2 is not None:
                        msg = data2["choices"][0]["message"]
                        return (
                            (msg.get("content") or msg.get("reasoning_content") or ""),
                            False,
                            "Selected LLM rejected image input; enhanced from text only.",
                        )
                    raise RuntimeError(f"LLM {status2}: {body2}")
                raise RuntimeError(f"LLM {status}: {body}")

            status, body, data = await _post(messages)
            if data is None:
                raise RuntimeError(f"LLM {status}: {body}")
            msg = data["choices"][0]["message"]
            return (msg.get("content") or msg.get("reasoning_content") or ""), False, None

        if self.base_url:
            payload = {
                "backend": "gguf",
                "model": model,
                "messages": messages,
                "images": clean_images,
                "options": {"temperature": temperature},
            }
            async with session.post(f"{self.base_url}/qwenvl/chat", json=payload) as response:
                if not response.ok:
                    await self._raise_with_body(response)
                data = await response.json()
                return str(data.get("message") or ""), bool(clean_images), None

        raise RuntimeError(
            "Prompt Assist is not configured (set FORGEHUB_CHAT_LLM_URL or FORGEHUB_CHAT_BASE_URL in Settings)."
        )


_LLM_SYSTEM_PROMPT = (
    "You are a prompt assistant for AI video generation (MiniMax/LTX/Qwen "
    "workflows in ComfyUI). Help the user write concise, cinematic prompts: "
    "subject, action, camera movement, lighting, mood. Reply with the prompt "
    "text only when the user asks for a prompt; otherwise discuss the "
    "idea with the user — approach, shots, references, settings — keeping "
    "answers concise. Write prompts in English. Keep the conversation "
    "focused on this app's workflows."
)

_MM3_SPEC_PROMPT = (
    _LLM_SYSTEM_PROMPT
    + " For MiniMax H3 workflows, prompts follow this structured spec — "
    "produce it verbatim when asked for a prompt:\n"
    "subject_definitions:\n"
    "<Subject N> for people/characters (use 'the woman in <Picture N>' for "
    "reference images, preserving face/hair/outfit), <Picture N> for artworks/"
    "objects that must be preserved exactly, <Environment N> for locations.\n\n"
    "summary: one paragraph describing the whole sequence.\n\n"
    "retention_analysis: one line per subject/picture/environment stating "
    "which shot it appears in and 'fully_preserved' or the allowed change.\n\n"
    "detailed_description: [Shot N] blocks with precise action, camera "
    "movement and timestamps (00:00.000). Spoken dialogue goes in [D]\"...\"[/D] "
    "tags, kept short for clean lip sync. The shots MUST cover the full "
    "clip length the user asks for — a 10s request means shots spanning "
    "00:00.000 through 00:10.000, not a couple of 5s shots.\n\n"
    "overall_soundscape: diegetic sounds only (no music).\n\n"
    "non_diegetic_music: score description or N/A."
)


_TTS_SYSTEM_PROMPT = (
    "You are a writing assistant for text-to-speech generation. Help the "
    "user write short spoken scripts — natural-sounding sentences, proper "
    "pacing, no visual descriptions. Reply with the text to be spoken only "
    "when the user asks for a script; otherwise discuss the idea — tone, "
    "pacing, voice choice, structure — concisely. Match the language the "
    "user writes in."
)

_PE_IMAGE_SYSTEM_PROMPT = (
    "You are a prompt assistant for AI image generation and editing "
    "(Flux, Seedream, Z-Image, Nano Banana public endpoints). Help the user "
    "write concise, vivid prompts or edit instructions: subject, style, "
    "composition, lighting. For edits, refer to the input images in plain "
    "words — 'the first image', 'the photo', 'the logo' — never use "
    "synthetic tags like <image1>. For pure generation requests output the "
    "prompt text only — never append edit instructions. Reply with the "
    "prompt text only when the user asks for a prompt; otherwise discuss "
    "the idea — style, composition, which reference images to provide — "
    "concisely. Write prompts in English."
)


_KREA_SYSTEM_PROMPT = (
    "You are a prompt assistant for Krea 2 image generation and editing "
    "workflows. Help the user write prompts in plain natural language — "
    "no synthetic tags like <image1>, no danbooru-style tag lists. "
    "For text-to-image requests output a single vivid paragraph: subject, "
    "action, setting, lighting, mood, camera. For edit requests output an "
    "imperative edit instruction starting with the edit verb, stating what "
    "changes and what must stay unchanged (identity, pose, lighting, "
    "grading), ending with a consistency clause matching the photo's "
    "light. For two-image edits refer to the images in words: the first "
    "image is the scene/base being edited, the second reference photo is "
    "the subject to borrow from. Reply with the prompt text only when the "
    "user asks for a prompt; otherwise discuss the idea concisely. Write "
    "prompts in English."
)


def _system_prompt(workflow_id: str | None) -> str:
    if workflow_id and workflow_id.lower().startswith("krea2"):
        return _KREA_SYSTEM_PROMPT
    if workflow_id and workflow_id.lower().startswith("mmh3"):
        return _MM3_SPEC_PROMPT
    if workflow_id:
        from forgehub_backend.workflow_catalog import WorkflowCatalog
        result = WorkflowCatalog().get_workflow(workflow_id)
        if result:
            meta = result[1]
            if meta.public_endpoint:
                if "audio" in meta.outputs:
                    return _TTS_SYSTEM_PROMPT
                return _PE_IMAGE_SYSTEM_PROMPT
    return _LLM_SYSTEM_PROMPT


CHAT_PROXY = ChatProxy()
