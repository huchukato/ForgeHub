"""Pydantic models for ForgeHub API."""

from typing import Any, Literal

from pydantic import BaseModel, Field


class WorkflowParameter(BaseModel):
    key: str
    label: str = ""
    type: str = "text"  # text | int | float | select | images | video
    target: str = "job"  # "job" | "node:<id>:<widget>" | "prompt" (appended to prompt)
    options: list[str] = Field(default_factory=list)
    max: int | None = None
    default: Any = None


class WorkflowMeta(BaseModel):
    id: str
    name: str
    category: str = "other"
    description: str = ""
    tags: list[str] = Field(default_factory=list)
    parameters: list[dict[str, Any]] = Field(default_factory=list)
    outputs: list[str] = Field(default_factory=list)
    format: str = "api"
    handler: str = ""
    remote_file: str = ""
    endpoint_id: str = ""  # optional RunPod endpoint override (multi-image setups)
    endpoint_name: str = ""  # name pattern resolved to a live endpoint id at submit time
    modal_endpoint: str = ""  # named Modal worker (Settings → modal_workers) that can serve this workflow
    requires_endpoint: bool = False  # set when meta declares endpoint_id (even empty): hidden until configured
    public_endpoint: bool = False  # RunPod Public Endpoint (no ComfyUI graph; output is output.result)
    provider: str = "runpod"  # "runpod" | "comfy_cloud" — execution backend for this workflow
    comfy_cloud_url: str = ""  # per-workflow cloud override (multi-account setups)
    price_hint: str = ""  # static per-use price shown in UI (PEs bill fixed prices, not GPU time)
    added_in: str = ""  # app version that introduced this workflow — drives the NEW badge
    hub_url: str = ""  # RunPod Hub page to deploy the required worker from
    order: int | None = None  # sort weight inside the sidebar group (lower first)
    bypass_groups: dict[str, list[str]] = Field(default_factory=dict)  # group name → node ids removed when enable_<name>="off"
    loras: bool = False  # workflow supports the LoRA panel (worker exposes lora_* ops)
    lora_default: list[dict[str, Any]] = Field(default_factory=list)  # LoRA picks pre-selected in the panel: [{"name": ..., "weight": 1.0}]
    checkpoints: bool = False  # workflow supports the checkpoint picker (worker exposes ckpt_* ops)
    diffusion_models: bool = False  # workflow supports the diffusion-model picker (worker exposes dm_* ops)
    hide_outputs: bool = False  # recipe UI owns the canvas — outputs sidebar hidden (media still land in Library)
    prune_unfed_loaders: bool = False  # worker drops LoadImage/Video/Audio nodes the job's uploads didn't feed


class WorkflowListResponse(BaseModel):
    workflows: list[WorkflowMeta]


class ChatMessage(BaseModel):
    role: str
    content: str


class ChatRequest(BaseModel):
    backend: str = "gguf"
    model: str = ""
    messages: list[ChatMessage]
    workflow_id: str | None = None
    images: list[str] = Field(default_factory=list)
    options: dict[str, Any] = Field(default_factory=dict)


class ChatChoice(BaseModel):
    label: str
    send: str


class ChatResponse(BaseModel):
    thinking: str = ""
    message: str = ""
    actions: list[dict[str, Any]] = Field(default_factory=list)
    choices: list[ChatChoice] = Field(default_factory=list)


class ExecuteRequest(BaseModel):
    workflow_id: str
    parameters: dict[str, Any] = Field(default_factory=dict)
    images: list[str] = Field(default_factory=list)
    video: str | None = None
    extra_data: dict[str, Any] = Field(default_factory=dict)
    client_id: str | None = None
    prefer_provider: str = ""  # "modal" — toolbar backend switch; meta provider stays authoritative


class ExecuteResponse(BaseModel):
    prompt_id: str
    status: str


class OutputFile(BaseModel):
    filename: str
    subfolder: str
    type: str
    url: str
    remote_url: str | None = None  # original Public Endpoint URL (chaining inputs; expires ~7d)
    cost_usd: float | None = None  # billed cost of the job that produced this file, when known
    thumb: str | None = None
    size: int | None = None
    mtime: float | None = None
    is_favorite: bool = False
    media_type: str | None = None
    workflow_id: str | None = None
    workflow_name: str | None = None
    has_editor_project: bool = False


class LibraryItem(OutputFile):
    media_type: str = "image"
    is_favorite: bool = False
    workflow_id: str = ""
    workflow_name: str = ""
    prompt_snippet: str = ""
    meta_source: str = "none"


class ExecutionStatus(BaseModel):
    prompt_id: str
    status: str
    outputs: list[OutputFile] = Field(default_factory=list)
    texts: dict[str, str] = Field(default_factory=dict)  # node_id → ShowText content (prompt trace)
    error: str | None = None
    remote_status: str | None = None
    elapsed_ms: int | None = None
    cost_usd: float | None = None
    progress: dict | None = None  # live worker progress: {pct, stage, step, of, done, total}


class BookSegment(BaseModel):
    index: int
    chapter_index: int
    chapter_title: str
    text: str
    chars: int


class BookChapter(BaseModel):
    title: str
    text: str


class BookParseResponse(BaseModel):
    title: str
    chapters: list[BookChapter]
    segments: list[BookSegment]


class M4BSegment(BaseModel):
    filename: str
    chapter_title: str


class M4BRequest(BaseModel):
    book_title: str = "Audiobook"
    segments: list[M4BSegment]


class WildcardItemPayload(BaseModel):
    text: str
    weight: float = 1.0


class WildcardEntrySaveRequest(BaseModel):
    key: str
    items: list[WildcardItemPayload] = Field(default_factory=list)
    target_file: str | None = None


class WildcardForkRequest(BaseModel):
    source_key: str
    target_key: str | None = None


class WildcardRenameRequest(BaseModel):
    old_key: str
    new_key: str


class WildcardFileSaveRequest(BaseModel):
    rel_path: str
    content: str


class WildcardValidateRequest(BaseModel):
    mode: Literal["yaml", "txt", "items"]
    content: str | None = None
    items: list[WildcardItemPayload] | None = None
    key: str | None = None


class WildcardPreviewRequest(BaseModel):
    template: str
    count: int = 5
    seed: int | None = None


class WildcardImportRequest(BaseModel):
    filename: str
    content: str
    target_namespace: str = "custom"
    conflict: Literal["skip", "overwrite", "rename"] = "rename"
    apply_namespace_to_yaml: bool = False


class WildcardAiGenerateRequest(BaseModel):
    instruction: str
    key: str = ""
    existing_items: list[str] = Field(default_factory=list)
    count: int = 10
    use_syntax: bool = False
    model: str = ""
class VideoRef(BaseModel):
    filename: str
    subfolder: str = ""
    file_type: Literal["output", "input"] = "output"


class VideoProbeRequest(BaseModel):
    items: list[VideoRef] = Field(default_factory=list)


class VideoProbeItem(BaseModel):
    filename: str
    subfolder: str = ""
    file_type: Literal["output", "input"] = "output"
    media_type: Literal["video", "image", "audio"] = "video"
    duration_s: float = 0.0
    width: int = 0
    height: int = 0
    fps: float = 0.0
    video_codec: str = ""
    has_audio: bool = False
    audio_codec: str = ""
    sample_rate: int = 0
    size_bytes: int = 0
    error: str | None = None


class VideoProbeResponse(BaseModel):
    items: list[VideoProbeItem] = Field(default_factory=list)


class VideoTransition(BaseModel):
    type: Literal["none", "fade", "fadeblack", "wipeleft", "wiperight", "slideleft", "dissolve"] = "none"
    duration_s: float = Field(default=0.5, ge=0.0, le=5.0)


SegmentDirection = Literal["normal", "reverse", "boomerang"]
TransitionType = Literal["none", "fade", "fadeblack", "wipeleft", "wiperight", "slideleft", "dissolve"]
SegmentMediaKind = Literal["video", "image"]
KenBurnsEffect = Literal["none", "zoom_in", "zoom_out", "pan_left", "pan_right"]
TextOverlayPosition = Literal["top", "center", "bottom"]
EditorOutputFormat = Literal["mp4", "webm", "gif", "webp"]
HwAccelMode = Literal["auto", "cpu", "nvenc", "amf", "qsv", "vaapi"]


class VideoTextOverlay(BaseModel):
    text: str = ""
    position: TextOverlayPosition = "bottom"
    font_size: int = Field(default=36, ge=14, le=120)
    color: str = "#ffffff"
    bg_opacity: float = Field(default=0.55, ge=0.0, le=1.0)


class EditorAudioTrack(BaseModel):
    filename: str
    subfolder: str = ""
    file_type: Literal["output", "input"] = "output"
    start_offset_s: float = Field(default=0.0, ge=0.0)
    trim_start_s: float = Field(default=0.0, ge=0.0)
    trim_end_s: float | None = None
    volume: float = Field(default=0.8, ge=0.0, le=2.0)
    loop: bool = False
    fade_in_s: float = Field(default=0.0, ge=0.0, le=15.0)
    fade_out_s: float = Field(default=0.0, ge=0.0, le=15.0)
    duck_video_audio: float = Field(default=0.35, ge=0.0, le=1.0)


class EditorCapabilitiesResponse(BaseModel):
    hw_encoders: list[str] = Field(default_factory=list)
    default_hw: str = "cpu"
    formats: list[str] = Field(default_factory=lambda: ["mp4", "webm", "gif", "webp"])


class VideoEditSegment(BaseModel):
    filename: str
    subfolder: str = ""
    media_kind: SegmentMediaKind = "video"
    start_s: float = 0.0
    end_s: float | None = None
    mute: bool = False
    speed: float = Field(default=1.0, ge=0.25, le=4.0)
    direction: SegmentDirection = "normal"
    volume: float = Field(default=1.0, ge=0.0, le=2.0)
    fade_in_s: float = Field(default=0.0, ge=0.0, le=10.0)
    fade_out_s: float = Field(default=0.0, ge=0.0, le=10.0)
    ken_burns: KenBurnsEffect = "none"
    text_overlay: VideoTextOverlay | None = None
    transition_out: VideoTransition | None = None


class EditorTrimDraftPayload(BaseModel):
    in_s: float = 0.0
    out_s: float = 0.0
    mute: bool = False


class EditorExportSettingsPayload(BaseModel):
    output_filename: str = ""
    save_to_outputs: bool = True
    subfolder: str = "edited"
    mode: Literal["reencode", "copy"] = "reencode"
    format: EditorOutputFormat = "mp4"
    quality: Literal["high", "balanced", "compact"] = "balanced"
    resolution: Literal["auto", "first", "1080p", "720p"] = "auto"
    fit_mode: Literal["contain", "cover"] = "contain"
    include_audio: bool = True
    hw_accel: HwAccelMode = "auto"


class EditorProjectPayload(BaseModel):
    app: str = "forgehub"
    type: str = "video_editor_project"
    schema_version: int = 1
    project_name: str = ""
    saved_at: str = ""
    rendered_output: VideoRef | None = None
    active_source: VideoRef | None = None
    sources: list[VideoRef] = Field(default_factory=list)
    trim_drafts: dict[str, EditorTrimDraftPayload] = Field(default_factory=dict)
    segments: list[VideoEditSegment] = Field(default_factory=list)
    audio_track: EditorAudioTrack | None = None
    export_settings: EditorExportSettingsPayload = Field(default_factory=EditorExportSettingsPayload)


class EditorProjectSaveRequest(BaseModel):
    project_id: str | None = None
    name: str
    project: EditorProjectPayload


class EditorProjectImportRequest(BaseModel):
    project: dict[str, Any]


class EditorProjectSummary(BaseModel):
    project_id: str
    name: str
    source_kind: Literal["autosave", "draft", "output_file"]
    thumbnail: str | None = None
    segment_count: int = 0
    total_duration_s: float = 0.0
    updated_at: float = 0.0
    created_at: float = 0.0
    output_filename: str | None = None
    output_subfolder: str = ""
    project_filename: str | None = None
    missing_count: int = 0


class EditorProjectListResponse(BaseModel):
    autosave: EditorProjectSummary | None = None
    drafts: list[EditorProjectSummary] = Field(default_factory=list)
    output_projects: list[EditorProjectSummary] = Field(default_factory=list)


class EditorProjectLoadResponse(BaseModel):
    project_id: str | None = None
    name: str = ""
    source_kind: Literal["autosave", "draft", "output_file", "imported"] = "imported"
    project: EditorProjectPayload
    resolved_sources: list[OutputFile] = Field(default_factory=list)
    missing_files: list[VideoRef] = Field(default_factory=list)


class VideoRenderRequest(BaseModel):
    segments: list[VideoEditSegment] = Field(default_factory=list)
    output_filename: str = ""
    save_to_outputs: bool = True
    subfolder: str = "edited"
    mode: Literal["reencode", "copy"] = "reencode"
    format: EditorOutputFormat = "mp4"
    quality: Literal["high", "balanced", "compact"] = "balanced"
    resolution: Literal["auto", "first", "1080p", "720p"] = "auto"
    fit_mode: Literal["contain", "cover"] = "contain"
    include_audio: bool = True
    hw_accel: HwAccelMode = "auto"
    audio_track: EditorAudioTrack | None = None
    project: EditorProjectPayload | None = None


class VideoRenderStatus(BaseModel):
    render_id: str
    status: Literal["queued", "running", "success", "error", "cancelled"]
    progress: float = 0.0
    elapsed_ms: int = 0
    total_duration_s: float = 0.0
    output_filename: str = ""
    subfolder: str = ""
    save_to_outputs: bool = True
    output: LibraryItem | None = None
    download_url: str | None = None
    project_filename: str | None = None
    project_download_url: str | None = None
    notice: str | None = None
    error: str | None = None


class VideoExtractFrameRequest(BaseModel):
    filename: str
    subfolder: str = ""
    time_s: float = Field(default=0.0, ge=0.0)
    save_to_outputs: bool = True
    output_subfolder: str = "frames"
    output_filename: str = ""


class VideoExtractFrameResponse(BaseModel):
    filename: str
    subfolder: str = ""
    width: int = 0
    height: int = 0
    time_s: float = 0.0
    save_to_outputs: bool = True
    url: str
    download_url: str
    output: LibraryItem | None = None


