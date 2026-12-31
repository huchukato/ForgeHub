export interface WorkflowParam {
  key: string;
  label?: string;
  type?: string; // text | int | float | select | images | video
  target?: string; // "job" | "node:<id>:<widget>"
  options?: string[];
  min?: number;
  max?: number;
  step?: number;
  default?: unknown;
  wildcard_prefix?: string;
  parent?: string;
  filtered_by?: string;
  segmented?: boolean;
}

export interface Workflow {
  id: string;
  name: string;
  category: string;
  description: string;
  tags: string[];
  parameters: WorkflowParam[];
  outputs: string[];
  handler?: string;
  public_endpoint?: boolean;
  endpoint_name?: string;
  requires_endpoint?: boolean;
  provider?: string;
  price_hint?: string;
  added_in?: string;
  hub_url?: string;
  loras?: boolean;
  lora_default?: { name: string; weight: number }[];
  checkpoints?: boolean;
  diffusion_models?: boolean;
  hide_outputs?: boolean;
}

export interface HubUpdate {
  workflow_id: string;
  workflow_name: string;
  endpoint_id: string;
  endpoint_name: string;
  current_version: string;
  latest_version: string;
  repo: string;
  hub_url: string;
}

export interface UpdateInfo {
  upToDate?: boolean;
  error?: string;
  current?: string;
  latest?: string;
  releaseUrl?: string;
  downloadUrl?: string;
  zipUrl?: string;
  newApp?: string;
  auto?: boolean;
  notes?: string;
}

export interface ForgehubBridge {
  backendUrl?: string;
  platform?: string;
  checkForUpdates?: () => Promise<UpdateInfo>;
  downloadUpdate?: (zipUrl?: string) => Promise<{ ok: boolean; newApp?: string; error?: string }>;
  installUpdate?: (newApp?: string) => Promise<void>;
  onUpdateEvent?: (cb: (e: { type: string; percent?: number; error?: string }) => void) => () => void;
  openExternal?: (url: string) => void;
  startDrag?: (path: string) => void;
  copyImageToClipboard?: (path: string) => Promise<boolean>;
  revealPath?: (path: string) => void;
  getPathForFile?: (file: File) => string;
  pickBook?: () => Promise<string>;
  zipBuild?: (name: string, files: Array<{ name: string; path?: string; url?: string }>) =>
    Promise<{ ok: boolean; path?: string; canceled?: boolean; error?: string }>;
  downloadFiles?: (files: Array<{ name: string; path?: string; url?: string }>) =>
    Promise<{ ok: boolean; path?: string; count?: number; canceled?: boolean; error?: string }>;
}

export interface ChatChoice {
  label: string;
  send: string;
}

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  thinking?: string;
  choices?: ChatChoice[];
  error?: boolean;
}

export interface ChatOptions {
  backend?: string;
  model?: string;
  max_tokens?: number;
  temperature?: number;
  thinking?: boolean;
}

export interface ChatResult {
  thinking: string;
  message: string;
  actions: Array<Record<string, unknown>>;
  choices?: ChatChoice[];
}

export type WildcardSource = "user" | "garage" | "bundled";

export interface WildcardTreeEntry {
  key: string;
  token: string;
  source: WildcardSource;
  overridden: boolean;
  readonly: boolean;
  file: string;
  rel_file: string;
  format: "yaml" | "txt" | string;
  count: number;
  base_source?: WildcardSource | null;
  base_count?: number | null;
}

export interface WildcardTreeCounts {
  total: number;
  user: number;
  overrides: number;
  garage: number;
  bundled: number;
}

export interface WildcardTreeResponse {
  entries: WildcardTreeEntry[];
  counts: WildcardTreeCounts;
  user_dir: string;
}

export interface WildcardItem {
  text: string;
  weight: number;
  raw?: string;
}

export interface WildcardUsedBy {
  wildcards: string[];
  workflows: Array<{ id: string; name: string; field: string }>;
}

export interface WildcardEntryDetail {
  key: string;
  token: string;
  source: WildcardSource;
  overridden: boolean;
  readonly: boolean;
  file: string;
  rel_file: string;
  format: "yaml" | "txt" | string;
  items: WildcardItem[];
  base_source?: WildcardSource | null;
  base_items?: WildcardItem[] | null;
  used_by: WildcardUsedBy;
}

export interface WildcardFileResponse {
  path: string;
  rel_path: string;
  source: WildcardSource;
  readonly: boolean;
  format: "yaml" | "txt" | string;
  content: string;
}

export interface WildcardValidateResponse {
  valid: boolean;
  errors: string[];
  warnings: string[];
  keys: string[];
  duplicate_count: number;
}

export interface WildcardPreviewSample {
  seed: number;
  text: string;
  unresolved: string[];
}

export interface WildcardPreviewResponse {
  samples: WildcardPreviewSample[];
  has_unresolved: boolean;
}

export interface WildcardImportResponse {
  imported: string[];
  skipped: string[];
  renamed: Record<string, string>;
  errors: string[];
}

export interface WildcardExportResponse {
  filename: string;
  mime: string;
  content: string;
}

export interface WildcardAiGenerateResponse {
  items: WildcardItem[];
  raw_count: number;
}

export interface ExecuteResult {
  prompt_id: string;
  status: string;
}

export interface OutputFile {
  filename: string;
  subfolder: string;
  type: string;
  url: string;
  path?: string; // absolute path on the backend host — enables native share actions on desktop
  remote_url?: string; // original PE URL — reusable as chained input (~7d expiry)
  cost_usd?: number; // billed cost of the job that produced this file, when known
  thumb?: string;
  size?: number;
  mtime?: number;
  is_favorite?: boolean;
  media_type?: string;
  workflow_id?: string;
  workflow_name?: string;
  has_editor_project?: boolean;
  duration_s?: number | null;
  width?: number | null;
  height?: number | null;
  has_audio?: boolean | null;
}

export interface OutputListResponse {
  outputs: OutputFile[];
  total: number;
  limit: number;
  offset: number;
  has_more: boolean;
}

export interface LibraryItem extends OutputFile {
  media_type: "image" | "video" | "audio" | "file" | string;
  is_favorite: boolean;
  workflow_id: string;
  workflow_name: string;
  prompt_snippet?: string;
  meta_source?: string;
}

export interface OutputMetaEntry {
  filename: string;
  subfolder: string;
  workflow: string;
  prompt: string;
  prompt_expanded?: string;
  parameters: Record<string, unknown>;
  texts: Record<string, string>;
  created: string;
}

export interface RunpodEndpoint {
  id: string;
  name: string;
  gpus: string;
  workers?: number;
}

export interface RunpodVolume {
  id: string;
  name: string;
  size?: number;
  dataCenter: string;
}

export interface ForgeHubSettings {
  runpod_endpoint_id: string;
  runpod_api_key_set: boolean;
  chat_llm_url: string;
  chat_llm_model: string;
  chat_llm_key_set: boolean;
  civitai_api_key_set: boolean;
  hf_api_key_set: boolean;
  runpod_s3_access_id_set: boolean;
  runpod_s3_access_secret_set: boolean;
  runpod_s3_bucket: string;
  runpod_s3_datacenter: string;
  comfy_cloud_api_key_set: boolean;
  comfy_cloud_base_url: string;
  comfy_cloud_remote_cleanup: string;
  modal_workers?: Record<string, string>;
  modal_token_set?: boolean;
}

export interface CloudBalance {
  available: boolean;
  credits: number | null;
  usd: number | null;
  portal_url: string;
  reason?: string;
}

export interface CloudTestResult {
  ok: boolean;
  error?: string;
  user?: Record<string, unknown>;
  balance?: CloudBalance;
}

export interface ExecutionStatus {
  prompt_id: string;
  status: string;
  outputs: OutputFile[];
  texts?: Record<string, string>;
  error?: string;
  remote_status?: string;
  elapsed_ms?: number;
  cost_usd?: number | null;
  progress?: { pct: number; stage?: string; step?: number; of?: number; done?: number; total?: number; preview?: { seq: number; media_type?: string; mime_type?: string; b64?: string | null; url?: string | null } | null } | null;
}

export class ForgeHubClient {
  // Empty baseUrl = same-origin relative URLs (GUI served by the backend itself).
  private baseUrl: string;

  constructor(baseUrl: string = "") {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
  }

  // Media URLs come back relative ("/outputs/...") — absolutize them so they
  // also work when the UI is loaded from file:// in the packaged app.
  abs(url: string): string {
    return url.startsWith("/") ? `${this.baseUrl}${url}` : url;
  }

  private absOutputs(outputs: OutputFile[] | undefined): OutputFile[] {
    return (outputs ?? []).map((o) => {
      const qs = o.subfolder ? `?subfolder=${encodeURIComponent(o.subfolder)}` : "";
      const fallbackThumb =
        o.type === "output" && /\.(mp4|webm|mov|png|jpg|jpeg|webp|gif)$/i.test(o.filename)
          ? `/outputs/${encodeURIComponent(o.filename)}/thumb${qs}`
          : undefined;
      const rawThumb = o.thumb || fallbackThumb;
      return {
        ...o,
        url: this.abs(o.url),
        thumb: rawThumb ? this.abs(rawThumb) : undefined,
      };
    });
  }

  private async request<T>(path: string, init?: RequestInit): Promise<T> {
    const response = await fetch(`${this.baseUrl}${path}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        ...init?.headers,
      },
    });
    if (!response.ok) {
      const text = await response.text();
      throw new Error(`${response.status}: ${text}`);
    }
    return response.json() as Promise<T>;
  }

  async getConfig() {
    return this.request<{
      workflow_dir: string;
      chat_enabled?: boolean;
    }>("/config");
  }

  async getSettings(): Promise<ForgeHubSettings> {
    return this.request<ForgeHubSettings>("/settings");
  }

  async saveSettings(
    body: Partial<ForgeHubSettings> & {
      runpod_api_key?: string;
      chat_llm_key?: string;
      civitai_api_key?: string;
      hf_api_key?: string;
      runpod_s3_access_id?: string;
      runpod_s3_access_secret?: string;
      comfy_cloud_api_key?: string;
      modal_workers?: Record<string, string>;
      modal_token?: string;
    }
  ): Promise<ForgeHubSettings> {
    return this.request<ForgeHubSettings>("/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  }

  async testComfyCloud(body: { api_key?: string; base_url?: string } = {}): Promise<CloudTestResult> {
    return this.request<CloudTestResult>("/settings/comfy-cloud/test", {
      method: "POST",
      body: JSON.stringify(body),
    });
  }

  async listCloudWorkflows(directory = "workflows/"): Promise<{ workflows: Array<Record<string, unknown>> }> {
    return this.request(`/comfy-cloud/workflows?directory=${encodeURIComponent(directory)}`);
  }

  async importCloudWorkflow(filePath: string): Promise<{ status: string; workflow_id: string }> {
    return this.request("/comfy-cloud/workflows/import", {
      method: "POST",
      body: JSON.stringify({ file_path: filePath }),
    });
  }

  async loraOp<T = Record<string, unknown>>(
    workflowId: string,
    payload: { op: string } & Record<string, unknown>
  ): Promise<T> {
    return this.request<T>("/runpod/loras", {
      method: "POST",
      body: JSON.stringify({ workflow_id: workflowId, ...payload }),
    });
  }

  async ckptOp<T = Record<string, unknown>>(
    workflowId: string,
    payload: { op: string } & Record<string, unknown>
  ): Promise<T> {
    return this.request<T>("/runpod/checkpoints", {
      method: "POST",
      body: JSON.stringify({ workflow_id: workflowId, ...payload }),
    });
  }

  async dmOp<T = Record<string, unknown>>(
    workflowId: string,
    payload: { op: string } & Record<string, unknown>
  ): Promise<T> {
    return this.request<T>("/runpod/diffusion-models", {
      method: "POST",
      body: JSON.stringify({ workflow_id: workflowId, ...payload }),
    });
  }

  async directorOp<T = Record<string, unknown>>(
    workflowId: string,
    payload: { op: string } & Record<string, unknown>
  ): Promise<T> {
    return this.request<T>("/runpod/director", {
      method: "POST",
      body: JSON.stringify({ workflow_id: workflowId, ...payload }),
    });
  }

  async getRunpodEndpoints(apiKey?: string): Promise<RunpodEndpoint[]> {
    const qs = apiKey ? `?api_key=${encodeURIComponent(apiKey)}` : "";
    const data = await this.request<{ endpoints: RunpodEndpoint[] }>(`/runpod/endpoints${qs}`);
    return data.endpoints;
  }

  async getRunpodVolumes(apiKey?: string): Promise<RunpodVolume[]> {
    const qs = apiKey ? `?api_key=${encodeURIComponent(apiKey)}` : "";
    const data = await this.request<{ volumes: RunpodVolume[] }>(`/runpod/network-volumes${qs}`);
    return data.volumes;
  }

  async getHubUpdates(): Promise<HubUpdate[]> {
    const data = await this.request<{ updates: HubUpdate[] }>("/runpod/hub-updates");
    return data.updates;
  }

  async updateEndpoint(workflowId: string): Promise<{ endpoint_id: string; version: string; notice: string }> {
    return this.request("/runpod/update-endpoint", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ workflow_id: workflowId }),
    });
  }

  async listWildcards(): Promise<string[]> {
    const data = await this.request<{ wildcards: string[] }>("/wildcards");
    return data.wildcards;
  }
  async listWildcardValues(key: string): Promise<string[]> {
    const data = await this.request<{ values: string[] }>(`/wildcards/values?key=${encodeURIComponent(key)}`);
    return data.values;
  }

  async getWildcardTree(params: {
    q?: string;
    search_content?: boolean;
    source?: "all" | "user" | "overrides" | "garage" | "bundled";
    prefix?: string;
  } = {}): Promise<WildcardTreeResponse> {
    const sp = new URLSearchParams();
    if (params.q) sp.set("q", params.q);
    if (params.search_content) sp.set("search_content", "true");
    if (params.source && params.source !== "all") sp.set("source", params.source);
    if (params.prefix) sp.set("prefix", params.prefix);
    const qs = sp.toString() ? `?${sp.toString()}` : "";
    return this.request<WildcardTreeResponse>(`/wildcards/tree${qs}`);
  }

  async getWildcardEntry(key: string): Promise<WildcardEntryDetail> {
    return this.request<WildcardEntryDetail>(`/wildcards/entry?key=${encodeURIComponent(key)}`);
  }

  async saveWildcardEntry(payload: {
    key: string;
    items: Array<{ text: string; weight: number }>;
    target_file?: string;
  }): Promise<WildcardEntryDetail> {
    return this.request<WildcardEntryDetail>("/wildcards/entry", {
      method: "PUT",
      body: JSON.stringify(payload),
    });
  }

  async deleteWildcardEntry(key: string): Promise<{ deleted: string; restored_base: boolean }> {
    return this.request<{ deleted: string; restored_base: boolean }>(
      `/wildcards/entry?key=${encodeURIComponent(key)}`,
      { method: "DELETE" },
    );
  }

  async forkWildcardEntry(source_key: string, target_key?: string): Promise<WildcardEntryDetail> {
    return this.request<WildcardEntryDetail>("/wildcards/entry/fork", {
      method: "POST",
      body: JSON.stringify({ source_key, target_key: target_key || null }),
    });
  }

  async renameWildcardEntry(old_key: string, new_key: string): Promise<{ entry: WildcardEntryDetail; used_by_old: WildcardUsedBy }> {
    return this.request<{ entry: WildcardEntryDetail; used_by_old: WildcardUsedBy }>("/wildcards/entry/rename", {
      method: "POST",
      body: JSON.stringify({ old_key, new_key }),
    });
  }

  async getWildcardFile(params: { key?: string; rel_path?: string }): Promise<WildcardFileResponse> {
    const sp = new URLSearchParams();
    if (params.key) sp.set("key", params.key);
    if (params.rel_path) sp.set("rel_path", params.rel_path);
    return this.request<WildcardFileResponse>(`/wildcards/file?${sp.toString()}`);
  }

  async saveWildcardFile(rel_path: string, content: string): Promise<{ rel_path: string; keys: string[]; warnings: string[] }> {
    return this.request<{ rel_path: string; keys: string[]; warnings: string[] }>("/wildcards/file", {
      method: "PUT",
      body: JSON.stringify({ rel_path, content }),
    });
  }

  async validateWildcards(payload: {
    mode: "yaml" | "txt" | "items";
    content?: string;
    items?: Array<{ text: string; weight: number }>;
    key?: string;
  }): Promise<WildcardValidateResponse> {
    return this.request<WildcardValidateResponse>("/wildcards/validate", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  }

  async previewWildcards(template: string, count = 5, seed?: number | null): Promise<WildcardPreviewResponse> {
    return this.request<WildcardPreviewResponse>("/wildcards/preview", {
      method: "POST",
      body: JSON.stringify({ template, count, seed: seed ?? null }),
    });
  }

  async importWildcards(payload: {
    filename: string;
    content: string;
    target_namespace?: string;
    conflict?: "skip" | "overwrite" | "rename";
    apply_namespace_to_yaml?: boolean;
  }): Promise<WildcardImportResponse> {
    return this.request<WildcardImportResponse>("/wildcards/import", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  }

  async exportWildcards(
    scope: "key" | "namespace" | "user_all",
    key = "",
    fmt: "yaml" | "txt" = "yaml",
  ): Promise<WildcardExportResponse> {
    const sp = new URLSearchParams({ scope, fmt });
    if (key) sp.set("key", key);
    return this.request<WildcardExportResponse>(`/wildcards/export?${sp.toString()}`);
  }

  async aiGenerateWildcards(payload: {
    instruction: string;
    key?: string;
    existing_items?: string[];
    count?: number;
    use_syntax?: boolean;
    model?: string;
  }): Promise<WildcardAiGenerateResponse> {
    return this.request<WildcardAiGenerateResponse>("/wildcards/ai-generate", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  }


  async listOutputsPage(opts: {
    limit?: number;
    offset?: number;
    kind?: "all" | "image" | "video" | "audio";
  } = {}): Promise<OutputListResponse> {
    const sp = new URLSearchParams();
    if (opts.limit !== undefined) sp.set("limit", String(opts.limit));
    if (opts.offset !== undefined) sp.set("offset", String(opts.offset));
    if (opts.kind && opts.kind !== "all") sp.set("kind", opts.kind);
    const qs = sp.toString() ? `?${sp.toString()}` : "";
    const data = await this.request<OutputListResponse>(`/outputs${qs}`);
    const outputs = this.absOutputs(data.outputs);
    const total = typeof data.total === "number" ? data.total : outputs.length;
    const limit = typeof data.limit === "number" ? data.limit : (opts.limit ?? 200);
    const offset = typeof data.offset === "number" ? data.offset : (opts.offset ?? 0);
    const has_more = typeof data.has_more === "boolean" ? data.has_more : (offset + outputs.length) < total;
    return { outputs, total, limit, offset, has_more };
  }

  async listOutputs(limit = 200): Promise<OutputFile[]> {
    const data = await this.listOutputsPage({ limit, offset: 0 });
    return data.outputs;
  }

  async listOutputMeta(limit = 30): Promise<OutputMetaEntry[]> {
    const data = await this.request<{ entries: OutputMetaEntry[] }>(`/outputs/meta?limit=${limit}`);
    return data.entries;
  }

  async deleteOutput(o: OutputFile): Promise<void> {
    const qs = o.subfolder ? `?subfolder=${encodeURIComponent(o.subfolder)}` : "";
    await this.request(`/outputs/${encodeURIComponent(o.filename)}${qs}`, { method: "DELETE" });
  }

  async listWorkflows(): Promise<Workflow[]> {
    const data = await this.request<{ workflows: Workflow[] }>("/workflows");
    return data.workflows;
  }

  async getChatModels(): Promise<{ hf: string[]; gguf: string[] }> {
    return this.request<{ hf: string[]; gguf: string[] }>("/chat/models");
  }

  async getProviderModels(url: string): Promise<string[]> {
    const data = await this.request<{ models: string[] }>(
      `/chat/provider-models?url=${encodeURIComponent(url)}`
    );
    return data.models;
  }

  async getWorkflowRaw(id: string): Promise<Record<string, unknown>> {
    return this.request<Record<string, unknown>>(`/workflows/${id}/raw`);
  }

  async setWorkflowModelDefault(id: string, key: string, value: string): Promise<{ updated: number }> {
    return this.request(`/workflows/${id}/model-default`, {
      method: "POST",
      body: JSON.stringify({ key, value }),
    });
  }

  async chat(
    messages: ChatMessage[],
    options: ChatOptions = {},
    workflowId?: string,
    images: string[] = []
  ): Promise<ChatResult> {
    return this.request<ChatResult>("/chat", {
      method: "POST",
      body: JSON.stringify({
        backend: options.backend || "gguf",
        model: options.model || "",
        messages,
        workflow_id: workflowId,
        images,
        options: {
          max_tokens: options.max_tokens ?? 4096,
          temperature: options.temperature ?? 0.2,
          thinking: options.thinking ?? false,
        },
      }),
    });
  }

  async executeActions(
    workflowId: string,
    actions: Array<Record<string, unknown>>
  ): Promise<{ status: string; prompt_id?: string; outputs?: OutputFile[]; error?: string }> {
    const data = await this.request<{
      status: string;
      prompt_id?: string;
      outputs?: OutputFile[];
      error?: string;
    }>("/chat/actions", {
      method: "POST",
      body: JSON.stringify({ workflow_id: workflowId, actions }),
    });
    return { ...data, outputs: this.absOutputs(data.outputs) };
  }

  async executeWorkflow(
    workflowId: string,
    parameters: Record<string, unknown> = {},
    images: string[] = [],
    video?: string,
    preferProvider = ""
  ): Promise<ExecuteResult> {
    return this.request<ExecuteResult>("/execute", {
      method: "POST",
      body: JSON.stringify({
        workflow_id: workflowId,
        parameters,
        images,
        video: video ?? null,
        prefer_provider: preferProvider,
      }),
    });
  }

  async getExecutionStatus(
    promptId: string,
    clientId?: string
  ): Promise<ExecutionStatus> {
    const params = clientId ? `?client_id=${encodeURIComponent(clientId)}` : "";
    const data = await this.request<ExecutionStatus>(`/execute/${promptId}/status${params}`);
    return { ...data, outputs: this.absOutputs(data.outputs) };
  }

  async cancelExecution(promptId: string): Promise<void> {
    await this.request(`/execute/${promptId}/cancel`, { method: "POST" });
  }

  async uploadImage(file: File): Promise<{ filename: string; url: string }> {
    const form = new FormData();
    form.append("file", file);
    const response = await fetch(`${this.baseUrl}/upload`, {
      method: "POST",
      body: form,
    });
    if (!response.ok) {
      const text = await response.text();
      throw new Error(`${response.status}: ${text}`);
    }
    const data = (await response.json()) as { filename: string; url: string };
    return { ...data, url: this.abs(data.url) };
  }

  async saveOutputImage(blob: Blob, name: string): Promise<OutputFile> {
    const form = new FormData();
    form.append("file", blob, name);
    const response = await fetch(`${this.baseUrl}/outputs/save`, { method: "POST", body: form });
    if (!response.ok) {
      const text = await response.text();
      throw new Error(`${response.status}: ${text}`);
    }
    const data = (await response.json()) as { filename: string; url: string; path?: string };
    return {
      filename: data.filename,
      subfolder: "",
      type: "output",
      url: this.abs(data.url),
      path: data.path,
    };
  }

  async removeBackground(blob: Blob, model = "u2net"): Promise<Blob> {
    const form = new FormData();
    form.append("file", blob, "layer.png");
    const response = await fetch(`${this.baseUrl}/removebg?model=${encodeURIComponent(model)}`, { method: "POST", body: form });
    if (!response.ok) {
      const text = await response.text();
      throw new Error(`${response.status}: ${text}`);
    }
    return response.blob();
  }

  async probeVideos(
    items: Array<{ filename: string; subfolder?: string; file_type?: "output" | "input" }>
  ): Promise<VideoProbeResponse> {
    return this.request<VideoProbeResponse>("/video-editor/probe", {
      method: "POST",
      body: JSON.stringify({
        items: items.map((it) => ({
          filename: it.filename,
          subfolder: it.subfolder || "",
          file_type: it.file_type || "output",
        })),
      }),
    });
  }

  async startVideoRender(req: VideoRenderRequest): Promise<VideoRenderStatus> {
    const data = await this.request<VideoRenderStatus>("/video-editor/render", {
      method: "POST",
      body: JSON.stringify(req),
    });
    return this.absRenderStatus(data);
  }

  async getVideoRenderStatus(renderId: string): Promise<VideoRenderStatus> {
    const data = await this.request<VideoRenderStatus>(
      `/video-editor/jobs/${encodeURIComponent(renderId)}`
    );
    return this.absRenderStatus(data);
  }

  async cancelVideoRender(renderId: string): Promise<VideoRenderStatus> {
    const data = await this.request<VideoRenderStatus>(
      `/video-editor/jobs/${encodeURIComponent(renderId)}/cancel`,
      { method: "POST" }
    );
    return this.absRenderStatus(data);
  }

  private absRenderStatus(status: VideoRenderStatus): VideoRenderStatus {
    return {
      ...status,
      output: status.output ? this.absOutputItem(status.output) : null,
      download_url: status.download_url ? this.abs(status.download_url) : null,
      project_download_url: status.project_download_url
        ? this.abs(status.project_download_url)
        : null,
    };
  }

  private absOutputItem<T extends OutputFile>(o: T): T {
    const qs = o.subfolder ? `?subfolder=${encodeURIComponent(o.subfolder)}` : "";
    const fallbackThumb =
      o.type === "output" && /\.(mp4|webm|mov|png|jpg|jpeg|webp|gif)$/i.test(o.filename)
        ? `/outputs/${encodeURIComponent(o.filename)}/thumb${qs}`
        : undefined;
    const rawThumb = o.thumb || fallbackThumb;
    return {
      ...o,
      url: this.abs(o.url),
      thumb: rawThumb ? this.abs(rawThumb) : undefined,
    };
  }

  private absProjectSummary(summary: EditorProjectSummary): EditorProjectSummary {
    return {
      ...summary,
      thumbnail: summary.thumbnail ? this.abs(summary.thumbnail) : null,
    };
  }

  private absProjectLoad(res: EditorProjectLoadResponse): EditorProjectLoadResponse {
    return {
      ...res,
      resolved_sources: this.absOutputs(res.resolved_sources),
    };
  }

  async listEditorProjects(): Promise<EditorProjectListResponse> {
    const data = await this.request<EditorProjectListResponse>("/video-editor/projects");
    return {
      autosave: data.autosave ? this.absProjectSummary(data.autosave) : null,
      drafts: (data.drafts ?? []).map((d) => this.absProjectSummary(d)),
      output_projects: (data.output_projects ?? []).map((o) => this.absProjectSummary(o)),
    };
  }

  async saveEditorProject(
    name: string,
    project: EditorProjectPayload,
    projectId?: string | null
  ): Promise<EditorProjectSummary> {
    const data = await this.request<EditorProjectSummary>("/video-editor/projects", {
      method: "POST",
      body: JSON.stringify({
        project_id: projectId ?? null,
        name,
        project,
      }),
    });
    return this.absProjectSummary(data);
  }

  async saveEditorAutosave(project: EditorProjectPayload): Promise<EditorProjectSummary> {
    const data = await this.request<EditorProjectSummary>("/video-editor/autosave", {
      method: "PUT",
      body: JSON.stringify(project),
    });
    return this.absProjectSummary(data);
  }

  async clearEditorAutosave(): Promise<void> {
    await this.request("/video-editor/autosave", { method: "DELETE" });
  }

  async loadEditorProject(projectId: string): Promise<EditorProjectLoadResponse> {
    const data = await this.request<EditorProjectLoadResponse>(
      `/video-editor/projects/${encodeURIComponent(projectId)}`
    );
    return this.absProjectLoad(data);
  }

  async deleteEditorProject(projectId: string): Promise<void> {
    await this.request(`/video-editor/projects/${encodeURIComponent(projectId)}`, {
      method: "DELETE",
    });
  }

  async loadEditorProjectFromOutput(
    o: Pick<OutputFile, "filename" | "subfolder">
  ): Promise<EditorProjectLoadResponse> {
    const sp = new URLSearchParams({ filename: o.filename });
    if (o.subfolder) sp.set("subfolder", o.subfolder);
    const data = await this.request<EditorProjectLoadResponse>(
      `/video-editor/projects/from-output?${sp.toString()}`
    );
    return this.absProjectLoad(data);
  }

  async importEditorProject(
    rawProject: Record<string, unknown>
  ): Promise<EditorProjectLoadResponse> {
    const data = await this.request<EditorProjectLoadResponse>("/video-editor/projects/import", {
      method: "POST",
      body: JSON.stringify({ project: rawProject }),
    });
    return this.absProjectLoad(data);
  }

  outputProjectDownloadUrl(o: Pick<OutputFile, "filename" | "subfolder">): string {
    const sp = new URLSearchParams({ filename: o.filename });
    if (o.subfolder) sp.set("subfolder", o.subfolder);
    return this.abs(`/video-editor/projects/from-output/download?${sp.toString()}`);
  }

  getVideoFilmstripUrl(o: Pick<OutputFile, "filename" | "subfolder">, frames = 10): string {
    const sp = new URLSearchParams({
      filename: o.filename,
      frames: String(frames),
    });
    if (o.subfolder) sp.set("subfolder", o.subfolder);
    return this.abs(`/video-editor/filmstrip?${sp.toString()}`);
  }

  async extractVideoFrame(req: VideoExtractFrameRequest): Promise<VideoExtractFrameResponse> {
    const res = await this.request<VideoExtractFrameResponse>("/video-editor/extract-frame", {
      method: "POST",
      body: JSON.stringify(req),
    });
    return {
      ...res,
      url: this.abs(res.url),
      download_url: this.abs(res.download_url),
      output: res.output ? this.absOutputItem(res.output) : null,
    };
  }

  async getVideoEditorCapabilities(): Promise<EditorCapabilitiesResponse> {
    return this.request<EditorCapabilitiesResponse>("/video-editor/capabilities");
  }
}


export interface VideoProbeItem {
  filename: string;
  subfolder: string;
  file_type?: "output" | "input";
  media_type?: "video" | "image" | "audio";
  duration_s: number;
  width: number;
  height: number;
  fps: number;
  video_codec: string;
  has_audio: boolean;
  audio_codec: string;
  sample_rate: number;
  size_bytes: number;
  error?: string | null;
}

export interface VideoProbeResponse {
  items: VideoProbeItem[];
}

export type SegmentDirection = "normal" | "reverse" | "boomerang";
export type TransitionType =
  | "none"
  | "fade"
  | "fadeblack"
  | "wipeleft"
  | "wiperight"
  | "slideleft"
  | "dissolve";
export type SegmentMediaKind = "video" | "image";
export type KenBurnsEffect = "none" | "zoom_in" | "zoom_out" | "pan_left" | "pan_right";
export type TextOverlayPosition = "top" | "center" | "bottom";
export type EditorOutputFormat = "mp4" | "webm" | "gif" | "webp";
export type HwAccelMode = "auto" | "cpu" | "nvenc" | "amf" | "qsv" | "vaapi";

export interface VideoTextOverlayPayload {
  text: string;
  position: TextOverlayPosition;
  font_size: number;
  color: string;
  bg_opacity: number;
}

export interface EditorAudioTrackPayload {
  filename: string;
  subfolder: string;
  file_type?: "output" | "input";
  start_offset_s: number;
  trim_start_s: number;
  trim_end_s?: number | null;
  volume: number;
  loop: boolean;
  fade_in_s: number;
  fade_out_s: number;
  duck_video_audio: number;
}

export interface EditorCapabilitiesResponse {
  hw_encoders: string[];
  default_hw: string;
  formats: string[];
}

export interface VideoTransitionPayload {
  type: TransitionType;
  duration_s: number;
}

export interface VideoEditSegmentPayload {
  filename: string;
  subfolder: string;
  media_kind?: SegmentMediaKind;
  start_s: number;
  end_s?: number | null;
  mute?: boolean;
  speed?: number;
  direction?: SegmentDirection;
  volume?: number;
  fade_in_s?: number;
  fade_out_s?: number;
  ken_burns?: KenBurnsEffect;
  text_overlay?: VideoTextOverlayPayload | null;
  transition_out?: VideoTransitionPayload | null;
}

export interface EditorVideoRef {
  filename: string;
  subfolder: string;
  file_type?: "output" | "input";
}

export interface EditorTrimDraftPayload {
  in_s: number;
  out_s: number;
  mute: boolean;
}

export interface EditorExportSettingsPayload {
  output_filename: string;
  save_to_outputs: boolean;
  subfolder: string;
  mode: "reencode" | "copy";
  format: EditorOutputFormat;
  quality: "high" | "balanced" | "compact";
  resolution: "auto" | "first" | "1080p" | "720p";
  fit_mode: "contain" | "cover";
  include_audio: boolean;
  hw_accel?: HwAccelMode;
}

export interface EditorProjectPayload {
  app?: string;
  type?: string;
  schema_version?: number;
  project_name: string;
  saved_at?: string;
  rendered_output?: EditorVideoRef | null;
  active_source?: EditorVideoRef | null;
  sources: EditorVideoRef[];
  trim_drafts: Record<string, EditorTrimDraftPayload>;
  segments: VideoEditSegmentPayload[];
  audio_track?: EditorAudioTrackPayload | null;
  export_settings: EditorExportSettingsPayload;
}

export interface EditorProjectSummary {
  project_id: string;
  name: string;
  source_kind: "autosave" | "draft" | "output_file";
  thumbnail?: string | null;
  segment_count: number;
  total_duration_s: number;
  updated_at: number;
  created_at: number;
  output_filename?: string | null;
  output_subfolder: string;
  project_filename?: string | null;
  missing_count: number;
}

export interface EditorProjectListResponse {
  autosave: EditorProjectSummary | null;
  drafts: EditorProjectSummary[];
  output_projects: EditorProjectSummary[];
}

export interface EditorProjectLoadResponse {
  project_id?: string | null;
  name: string;
  source_kind: "autosave" | "draft" | "output_file" | "imported";
  project: EditorProjectPayload;
  resolved_sources: OutputFile[];
  missing_files: EditorVideoRef[];
}

export interface VideoRenderRequest {
  segments: VideoEditSegmentPayload[];
  output_filename?: string;
  save_to_outputs?: boolean;
  subfolder?: string;
  mode?: "reencode" | "copy";
  format?: EditorOutputFormat;
  quality?: "high" | "balanced" | "compact";
  resolution?: "auto" | "first" | "1080p" | "720p";
  fit_mode?: "contain" | "cover";
  include_audio?: boolean;
  hw_accel?: HwAccelMode;
  audio_track?: EditorAudioTrackPayload | null;
  project?: EditorProjectPayload | null;
}

export interface VideoRenderStatus {
  render_id: string;
  status: "queued" | "running" | "success" | "error" | "cancelled";
  progress: number;
  elapsed_ms: number;
  total_duration_s: number;
  output_filename: string;
  subfolder: string;
  save_to_outputs: boolean;
  output?: LibraryItem | null;
  download_url?: string | null;
  project_filename?: string | null;
  project_download_url?: string | null;
  notice?: string | null;
  error?: string | null;
}

export interface VideoExtractFrameRequest {
  filename: string;
  subfolder?: string;
  time_s: number;
  save_to_outputs?: boolean;
  output_subfolder?: string;
  output_filename?: string;
}

export interface VideoExtractFrameResponse {
  filename: string;
  subfolder: string;
  width: number;
  height: number;
  time_s: number;
  save_to_outputs: boolean;
  url: string;
  download_url: string;
  output?: LibraryItem | null;
}
