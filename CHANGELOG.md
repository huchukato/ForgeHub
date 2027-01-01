## 0.6.13

- PimpMyAnima recipe: default LoRA pick updated to `pimpmyanimaPMPReforged_v2` @ 0.8 — the meta still pointed at the old `pimpmyanima_v2` filename, so the panel selected a file that no longer exists on the volume and the job failed

## 0.6.12

- RunPod Cloud: new **Seedance 2.5** recipes — *I2V* (start frame + optional last frame → 4-30s, up to 4K, native audio) and *T2V* (prompt + optional image/video/audio references → 4-30s, up to 4K)
- Executor: media params now cover `last_image` and `reference_*` keys — uploads go base64, URLs pass through, scalar `reference_*` are wrapped as arrays per the API contract

## 0.6.11

- Random seeds are now drawn client-side and sent to the worker: switching the seed toggle Random→Fixed shows the actual seed used (reproducible re-rolls), the real seed lands in output metadata, and batch jobs each get a distinct seed
- Lightbox bar reworked into two clean rows — file info (name/resolution/cost) on top, actions below — instead of one wrapping strip

## 0.6.10

- Large media uploads fixed: jobs over RunPod's 10MiB body cap (e.g. source videos for Character Swap) now stage the file to the endpoint's shared volume in chunks (`media_put`) and reference it as `vol:` — no more "exceeded max body size" failures. Auto-cleanup after the job (requires worker v1.4.5)

## 0.6.9

- New MiniMax H3 recipe: **Character Swap** — source video + 1 character ref → swaps the SAM3-masked person via h3-relay windows (keeps the scene, other people and the original soundtrack). Params: SAM3 subject description, resolution tier, mask selection/expansion, swap LoRA strength (requires worker v1.4.4)

## 0.6.8

- LTX 2.5 recipes: the 10Eros v15 LoRA is no longer baked into the workflow — it now comes pre-selected in the LORA panel (lora_default), so strength is editable or the LoRA can be unchecked per job
- Output duplication fix: a completed job could re-download its outputs on a later status poll, stacking identical _1/_2 copies in the library — terminal job results are now cached
- Output download retries: transient S3/Cloudflare failures (5xx, timeouts) retry up to 3 times before failing the job

## 0.6.7

- New "LTX 2.3" category: LTX23-I2VA-T2VA and LTX23-FL2VA recipes (10Eros v1.4 DMD stack) — they run on the LTX 2.5 endpoint, which carries the 2.3 model set since worker v1.2.5
- Recipes can declare `lora_default`: LoRAs now come pre-selected in the panel; PimpMyAnima ships with pimpmyanima_v2 checked
- TagForge positive preset for Anima base model
- Modal provider icon refreshed

## 0.6.6

- Multi-file download in Outputs fixed — the plain download button no longer stops after the first file; it now asks for a folder once and saves every selected output natively

## 0.6.5

- Enhancer renamed to "Qwen Forge" everywhere — section title, badge, trace copy, and all recipe labels/presets (EN/IT/ES)
- MMH3 API workflows re-exported (FL2VA/I2VA/T2VA/Singularity-R2VA): ShowText "QWEN FORGE PROMPT" on the enhancer output, frame-math intact

## 0.6.4

- Provider switch icons now match the header size (17px)
- Workflow fixes: I2VA-T2VA outputs no longer inherit the FL2VA filename pattern; stray `%` dropped from Krea2/Qwen21 counter patterns
- Singularity R2VA: dead Style LoRA parameter removed (the LoRA stack covers injection)

# Changelog

## 0.6.12

- RunPod Cloud: new **Seedance 2.5** recipes — *I2V* (start frame + optional last frame → 4-30s, up to 4K, native audio) and *T2V* (prompt + optional image/video/audio references → 4-30s, up to 4K)
- Executor: media params now cover `last_image` and `reference_*` keys — uploads go base64, URLs pass through, scalar `reference_*` are wrapped as arrays per the API contract

## 0.6.3

- **Modal is a third compute provider** — the toolbar chip now switches `RunPod | Modal | Cloud`; paste your self-hosted Modal worker URL (and optional FORGE_TOKEN) in Settings → Modal and recipes route there per-workflow. Worker images: `huchukato/comfyui-modal-serverless` (mmh3/ltx25/qwen21)
- **LTX-2.5 workflows fixed** — FL2VA and I2VA-T2VA subgraphs no longer hit the frontend autogrow-serialization bug (`'float' object is not iterable` on `ComfyMathExpression`); GUI + API exports resynced

## 0.6.2

- New Pony recipe: PimpMyPony HiRes + Detailer on Forge nodes (ForgeSampler + ForgeHiRes + SAM3 ForgeDetailer) — hires fix and detailer toggles now physically rewire the graph on the worker. Requires endpoint image runpod-qwen21 v1.2.0+.
- Post-processing: the mode selector moved into its own "Post-processing" card (after LoRA, before Parameters); segmented bars with 4+ options shrink and wrap instead of clipping.

All notable changes to ForgeHub are documented here.
Format loosely follows [Keep a Changelog](https://keepachangelog.com/).

## [0.6.1] — 2026-12-26

- **Post-processing is now a single segmented selector** — `Passthrough | Upscale x2 | RIFE 48fps | Upscale + RIFE` on every MMH3 video recipe (T2VA/I2VA/FL2VA/Singularity-R2VA/Director-NG-R2VA), mapping straight onto ForgeEnhance's mode. Replaces the Upscale + RIFE toggle pair
- **Requires endpoint image runpod-minimax-h3 ≥ v1.4.1** — that worker also fixes the extra 24fps output that re-stamped RIFE'd frames (audio-desync'd half-speed video); jobs now yield exactly one correctly-timed file
- Segmented selects render their short label (the `Label - value` convention now splits on buttons too)

## [0.6.0] — 2026-12-26

- **All MiniMax H3 recipes rebuilt on Forge nodes** — every video workflow now runs ForgeEnhance (RelayVSR temporal upscale + RIFE interpolation in one node, mode picked from the recipe toggles), Forge Detailer (SAM3), and prompt enhance on the local Forge GGUF via QwenVL-Mod. Same recipe names, same parameters — the recipe JSONs are drop-in
- **Recipe set realigned** — `MiniMaxH3-Turbo-*` retired (the Forge recipes cover them), Picture-Talk removed, RelayVSR upscale ships as `MiniMaxH3-RelayVSR-Upscale-x2` with `seed`/`live_preview`/`video` only; `format`/`crf` gone (output is PixaromaSaveVideo MP4), `upscale_model`/`upscale_target` removed (ESRGAN options made no sense on RelayVSR)
- **Config select keeps PRISM + TriPRISM** — TriPRISM stays offered since existing serverless volumes already carry it; retired names (10Eros, old Singularity ids) alias onto PRISM
- **Chat fixes** — spec-prompt replies cap raised 1024 → 4096 tokens (10s+ storyboards were getting truncated), multi-paragraph answers no longer collapse to the first paragraph when imported into the prompt field, and the chat system prompt now instructs shots to span the full requested clip length
- ⚠️ **Requires endpoint image runpod-minimax-h3 ≥ v1.4.0** — older worker images patch TRT nodes that no longer exist in these workflows; update the endpoint image before running the new recipes

## [0.5.11] — 2026-12-25

- **Director NG FL2VA slot now defaults to PRISM** — node 28:13 still baked the TriPRISM checkpoint, so the Diffusion model panel showed it as default; now `PRISM_DMAD_PDMD_int8` like the ref2va slot (bonus: ComfyUI loads the shared checkpoint once instead of two)

## [0.5.10] — 2026-12-25

- **Turbo FL2VA/I2VA/T2VA default unet now matches the preset** — the workflows still baked the TriPRISM model while the config default is PRISM DMAD: the Diffusion model panel showed TriPRISM and the job only ran PRISM because the worker preset needle rewrote it. Baked unet is now `PRISM_DMAD_PDMD_int8` like the other video recipes (Director keeps its two distinct models on purpose)

## [0.5.9] — 2026-12-25

- **Fix FL2VA / I2VA workflows for PerfectVideoResolution ≥ 0.1.6** — the node moved its IMAGE outputs to slots 4+ (MASK/resolution_info now occupy 2-3); every saved link into `first_frame`/`last_frame` and the QwenVL image inputs now receives MASK and fails prompt validation. Repointed the links to the new slots
- **Live preview toggle always last in its section** — recipe params render in meta order, so the switch wandered per-workflow; it is now pinned to the bottom of Generation on every recipe

## [0.5.8] — 2026-12-25

- **CharSheet workflow: RMBG input stage** — the reference picture is cut out (PixaromaRemoveBackground + `birefnet_v2_dis5k`) before the orbit, so the model invents the unseen sides from a clean silhouette. Requires endpoint image runpod-minimax-h3 ≥ v1.3.12 (the BiRefNet model ships in the manifest)

## [0.5.7] — 2026-12-24

- **MiniMaxH3-CharSheet workflow** — one picture in, a single H3 REF2VA orbit out: stitched 6-view character sheet plus the turnaround video. Requires endpoint image runpod-minimax-h3 ≥ v1.3.11 (older images lack the CharSheet node and the job fails)
- **Live preview toggle on video workflows** — all LTX 2.5 / MiniMax H3 recipes gain a "Live preview" switch in Generation, default off: on = the worker injects the preview node and streams decode frames to the job card; off = nothing injected, no GPU cycles wasted
- LTX I2VA default preset is now NSFW I2V

## [0.5.6] — 2026-12-24

- **Model picker panels show the baked default** — Checkpoint / Diffusion model panels now display the workflow's default model name when collapsed, instead of a bare "Workflow default" label
- **Set any model as the workflow default** — star a file in the checkpoint/diffusion panel to rewrite the baked model input in the workflow graph; the next run uses it as the default
- Pony workflow: baked default checkpoint is now `pmpReforged` (was `pmpIncaseStyle`)
- Fix: `RELEASE_NOTES` was referenced but never defined — main no longer fails typecheck; the what's-new banner lists per-release highlights from `RELEASE_NOTES` plus newly added workflows

## [0.5.5] — 2026-12-24

- **Comfy Cloud section in the sidebar** — imported cloud workflows get their own "Comfy Cloud" group instead of mixing into your RunPod endpoint workflows
- Fix: importing a cloud workflow actually works now — the download path is prefixed with `workflows/` (listings return relative paths)
- Wizard: S3 step now lists your RunPod network volumes and autofills Volume ID + datacenter; the dialog scrolls on small screens and lands on the workflows view when finished
- The duplicate cloud icon is gone from the sidebar footer (the top-bar button remains)

## [0.5.4] — 2026-12-24

- **Comfy Cloud step in the setup wizard** — the onboarding wizard (shown to everyone on this release) now offers a Comfy Cloud API-key step with a connection test, so the cloud backend is discoverable instead of buried in Settings
- **Cloud button in the top bar** — a cloud icon next to Settings opens the "Import from Comfy Cloud" modal from anywhere
- Fix: importing cloud workflows on a fresh Comfy account no longer errors with 404 — an empty account now shows an empty list

## [0.5.3] — 2026-12-24

- **Live preview** — the job card shows the frame/video while the workflow generates (workers stream throttled preview frames into job progress; runpod-qwen21 1.1.14, runpod-minimax-h3 1.3.8, runpod-ltx-25 1.1.9). Cancel mid-job aborts the run as before

## [0.5.2] — 2026-12-24

- **Comfy Cloud backend** — run workflows on Comfy's own cloud (cloud.comfy.org) as an alternative to RunPod. Settings → Comfy Cloud: API key, connection test with credit balance, uploaded-media cleanup policy. Cloud workflows carry a "Cloud" badge in the sidebar; "Import from Comfy Cloud" pulls workflows saved in your Comfy account straight into the app (port of the IVIAI cloud client by Marcos Monteiro, BSL 1.1, with permission)
- **V2 media bindings** — workflows can bind uploads to exact loader nodes (`media_targets`) instead of the sequential id-order walk; `{{media:images[i]}}/{{media:video}}/{{media:audio}}` placeholders work inside any string widget; optional unfed-loader pruning. Requires the new worker releases (runpod-qwen21 1.1.13, runpod-minimax-h3 1.3.7, runpod-ltx-25 1.1.8) — older workers ignore the new fields and keep working
- Worker `/object_info` preflight — jobs fail fast with a clean message when the graph references nodes or models the worker doesn't have (no more burned GPU-minutes on stale workflows)

## [0.5.1] — 2026-12-23

- Live execution progress — workers open a ComfyUI `/ws` channel per job and forward node/step progress; the jobs bar now shows a real percent plus the running stage (sampling, upscale, interpolation, encode) instead of a shimmer
- Running cost in the jobs bar — live `~$` while generating, and the bar lingers ~5s on completion showing the final job cost
- Image editor (inpaint/outpaint) JobCard uses the same real progress when the worker supports it, with the ~3 min estimate as fallback
- MMH3 workflows: `ref_image_size` selectable (match fast / max fidelity), default `match`
- Image editor: resize image dialog (click the WxH indicator in the top bar) — aspect-locked W/H, long-side presets (768/1024/1536/2048)

## [0.5.0] — 2026-12-23

### Added

- **Paginated outputs gallery** — the outputs drawer now loads from the backend in pages instead of pulling the whole library at once. Two modes in Settings → Outputs gallery: "Continuous list" (a "Load more" button keeps appending) or "Paged" (Prev/Next bar with page X/Y), with selectable page size (40/100/200/500)
- **Hide outputs toggle** — an eye button in the top bar hides the hero/filmstrip panel and masks all gallery media behind filename placeholders (persisted; handy for screen sharing)
- **Richer output metadata** — new job outputs now carry thumbnail, size and mtime immediately (previously they appeared bare until a gallery reload)
- Output thumbnails are now generated off the main event loop, so a cold thumbnail no longer stalls the API

### Fixed

- **Concurrent thumbnail generation** — left and right panels racing for the same uncached thumbnail could corrupt it; temp files are now per-call
- **Test suite** — TestClient instances no longer trigger a second app lifespan startup (the MCP session manager only allows one per process)

## [0.4.11] — 2026-12-23

### Changed

- **Job progress bar shows elapsed time only** — the live ~$ estimate never ticked while the job ran; final cost is still embedded in each output's metadata and shown in the media lightbox

### Fixed

- **Duplicate expanded-prompt cards in job results** — ShowText cards whose text is identical to, or contained in, another card are dropped (the fuller version wins), and the backend no longer adds an "Expanded prompt" card that duplicates one already returned by the workflow
- **LTX 2.5 I2VA-T2VA workflow** — stale scene-specific negative replaced with the generic quality negative (same fix as FL2VA / Loop-ABCBA)

## [0.4.10] — 2026-12-22

### Changed

- **Toolchain refresh** — Vite 8 (Rolldown) + @vitejs/plugin-react 6, Electron 44.13.3, electron-builder 26.18, lucide-react 1.95, Tailwind 4.3.5 and assorted patch updates; clears the open Vite 5 advisories

## [0.4.9] — 2026-12-20

### Added

- **Voice clone URL in the Audiobook reader** — the book panel gets the same clone field as the TTS workflow (`clone_url`, qwen3 only): paste a reference-audio URL and it overrides the roster voice, alongside VoiceDesign's `design_instruct`

### Fixed

- **Audiobook reading no longer stalls after 1–2 segments** — two defects in the play chain: `stopReading` paused the audio element but the in-flight `playFile` promise only resolved on `ended`/`error` (dead loop forever), and `stopRef` was shared across runs so a `jumpTo`/restart resurrected the previous loop — two readers then fought over the same audio element. Each run now carries a `runId` (stale loops exit at the first liveness check) and stop resolves the pending `playFile`

## [0.4.8] — 2026-12-20

### Added

- **Real OS notifications** — job-done alerts now go through Electron's main-process `Notification` (reliable on packaged builds, click the notification to bring ForgeHub forward). The Web-Audio chime is gone — the OS plays its own sound

### Fixed

- **Prompt Assist on the Forge worker actually assists** — the worker lane now calls the new `complete` op (`/qwenvl/complete` on the worker's ComfyUI, a plain system+prompt completion path) and prepends ForgeHub's own system prompts, same as the OpenAI-compatible lane. Before, it hit the ComfyUI copilot endpoint, which echoed your message back instead of expanding it (requires worker images ≥ v1.1.9 / v1.3.5 / v1.1.6)
- `review_output` moved to the same completion lane with a matching response shape — verdicts parse cleanly instead of arriving wrapped in the copilot protocol

## [0.4.7] — 2026-12-20

### Added

- **Prompt Assist on the Forge worker** — new LLM service "Forge Worker · Heretic Forge Qwen (our VL model)": the Qwen3.5-VL abliterated GGUF already on every worker, reached through the new worker `chat` op. It actually *sees* attached reference images (the text-only presets silently dropped them), never refuses, and costs nothing extra on workers you already pay for. Now the default for new installs
- **`review_output` MCP tool** — attach a finished job's output to a `chat` op with a QA-reviewer prompt and get a structured verdict `{approved, issues[], revised_prompt}`: closes the generate → review → retry loop for agents
- **Done notifications** — a macOS Notification (asks permission once, works with muted speakers) plus a dock bounce when a job finishes while the app is unfocused
- **External job watcher** — outputs produced by jobs submitted outside the app (MCP, API, scripts) are picked up automatically every 15s instead of needing a refresh
- Per-recipe `hide_outputs` flag — the Audiobook workflow hides the outputs sidebar and lets the reader own the full canvas (the M4B still lands in Outputs/Library)

### Fixed

- Select option tags with a dash inside the brackets (`[Kokoro EN-GB · …]`) were truncated at the dash, showing `[Kokoro EN` — the ` - value` suffix strip now requires spaces around the separator

## [0.4.6] — 2026-12-20

### Added

- **MCP server at `/mcp`** — ForgeHub is now an [MCP](https://modelcontextprotocol.io) server: any MCP-capable agent (Devin, Claude, Cursor, …) can list workflows and their parameter schemas, submit jobs (with local file-path media upload), poll status, cancel, fetch outputs, manage endpoints and run worker-side ops — same in-process handlers as the app. Point clients at `http://localhost:8484/mcp`; see the README for per-client setup
- Wildcard tools for agents: `list_wildcards`, `wildcard_values`, `expand_wildcard` (preview a template's expansion with the backend's own engine)

## [0.4.5] — 2026-12-20

### Added

- **Compiled prompts after Make H3 prompt** — like the ComfyUI panel, a successful AI plan now also fetches `director_plan` in the background and shows the final render-part MMH3 prompts inline (requires worker v1.3.0+)
- Director Next Gen exposes **steps / sampler / scheduler** in the Generation card (defaults 8 / euler / beta57)

### Changed

- `context_names` / `context_descriptions` / idea are real multiline textareas — "one per line" actually works now
- MMH3 video recipes default to the **beta57** scheduler (PRISM DMAD requirement)

### Fixed

- Reference fields no longer duplicate in the Parameters card when the recipe has images
- `style_tag` required input added to all QwenVL_Unified nodes — v2.14.x validation failures ("Required input is missing") resolved

## [0.4.4] — 2026-12-19

### Added

- **Render-part prompts in Preview plan** — `director_plan` preview now shows the final MiniMax H3 prompt for each render part (collapsible blocks, requires worker v1.3.0), and preview requests send context names/descriptions plus soundscape/music
- Reference `context_names`/`context_descriptions` fields render directly under the image thumbnails

### Changed

- Raw shots JSON hidden behind a toggle in the plan preview — the shot cards are the editor
- Director NG sections regrouped: **Generation** holds duration/steps/sampler/scheduler/seed/model preset, prompt fields stay in Prompt, AI-planning fields (Direction, Speech, Style, Soundscape, Music) in Parameters
- **Speech language** now appears only when Speech is set to dialogue/voiceover/singing (conditional `parent` field support)
- Renamed workflows: *MiniMax H3 Director NG* → **Director Next Gen**, *Make Picture Talk* → **Picture Talk (Audio file)**, *Picture Talk from Typed Words* → **Picture Talk (Typed text)**; removed the legacy Director workflow (workers drop it at next cold boot)

## [0.4.3] — 2026-12-19

### Added

- **MiniMax H3 Director NG recipe** — reference + timeline workflow for long videos (`MiniMaxH3-Director-NG-R2VA`): reference images become `@name` contexts, the **Timeline** field edits the shots document (one `start-end: prompt` per line, or the visual block editor), **Make H3 prompt** calls the new `director_ai` op (analyzes undescribed refs + plans shots/look/soundscape/music via the pack's AI routes), **Preview plan** runs `director_plan` for a shot/chunk preview, and Look / direction / speech / language / style-preset fields mirror the NG panel
- **Multiple references** — up to 15 context images per job (worker clones `NGContextImage` onto the connector's autogrow `context_image.image_N` inputs), with `context_names`/`context_descriptions` per line
- **Output lightbox for audio** — the audio hero result gets the expand button, so an audio output can be sent straight back as the audio input of another recipe (e.g. Speech → Make Picture Talk)
- Splash screen now prints sync progress at every boot, not only the first
- Requires worker image **runpod-minimax-h3 v1.2.6** (NG ops, multi-ref cloning, `taeh3` preview VAE in the model manifest)

### Changed

- `mmh3` wildcard `voice/character` renamed to `voice/persona` (bundled tree)
- MiniMax H3 image recipes (Txt2Img + Edit) moved into their own **MiniMax H3 Image** group

## [0.4.2] — 2026-12-19

### Added

- **MiniMax H3 Picture Talk recipes** — two new talking-video workflows on the MiniMax H3 endpoint:
  - **Make Picture Talk** — a picture + an audio file → lip-synced talking video (H3 AudioSync; duration follows `seconds`, resolution via `longest_side`)
  - **Picture Talk from Typed Words** — a picture + typed text → talking video with a generated voice: `words` / `voice` / `action` / `camera` / `sound` fill the `[TOKEN]` slots of the baked prompt template, and every field accepts `__mmh3/…__` wildcards (expanded app-side before dispatch)
- **Wildcard autocomplete on any field** — recipe parameters declaring `wildcard_prefix` now render the wildcard textarea, not just the main prompt
- Requires worker image **runpod-minimax-h3 v1.2.3** (audio upload + `PixaromaDuration`/`PixaromaLongestSide`/`PixaromaFindReplace` state patching)
- **HuggingFace API key** in Settings — sent automatically with downloads targeting `huggingface.co`, so gated HF models (LoRAs, checkpoints) download straight from the LoRA/Checkpoint panels like Civitai links do

## [0.4.1] — 2026-12-19

### Added

- **Civitai LoRA downloads** — paste a Civitai model link (`civitai.com`/`civitai.red`, model page or `api/download` URL) in the LoRA panel to download straight to the worker's network volume. Gated/NSFW models are supported via a new **Civitai API key** field in Settings — the key stays server-side and is appended to the download URL by the backend, never shipped in workflows or pod env. Requires worker images with ComfyUI-HuggingFace 1.1.5 (qwen21 v1.1.3, ltx-25 v1.1.0, minimax-h3 v1.2.2).

## [0.4.0] — 2026-12-18

### Added

- **Image Editor** — a new fourth mode (`Ctrl+4`): a layered, Photoshop-style image editor
  - **Layers**: add/duplicate/merge/flatten/reorder, blend modes, opacity, thumbnails
  - **Layer FX** — non-destructive adjustments rendered in compositing (Pixaroma engine): 17 sliders (exposure, highlights, shadows, temperature, hue, sharpness, grain, vignette, fade…) + 15 cinematic presets with an Amount control
  - **Tools**: brush/eraser (soft stamps accumulate like flow), shapes flyout (rect/ellipse/line — hold to pick, Photopea-style), text layers, eyedropper, move tool with draggable resize anchors (Shift keeps aspect ratio)
  - **Selections**: rectangle, freehand lasso and selection-brush in one flyout; Shift adds, Alt subtracts; Quick-Mask (red tint) or marching-ants view; `Ctrl+D` deselect
  - **Generative fill** — select an area, describe what to generate (or leave empty and let the QwenVL enhancer write it): the region + context goes to the `qwen21-turbo` worker and the result lands as a new layer masked to the exact selection shape
  - **Outpaint** — set a target resolution, the canvas expands centered and the new ring is generated by the same worker (Expand then Fill, or Fill does both)
  - **Remove background** — local rembg with two models: u2net (fast) or BiRefNet-lite (quality) via a model select + single button
  - **Browse Outputs** — pick any generated image from the outputs gallery as a new document or a new layer
  - Floating job card with live `remote_status` while worker generations run

### Changed

- `forgehub_backend` now bundles `rembg` + `onnxruntime` (PyInstaller) for local background removal; `/removebg` accepts `?model=u2net|birefnet-general-lite` with per-model cached sessions

## [0.3.13] — 2026-12-15

### Fixed

- Multi-select **Download as .zip** never worked: it called a backend endpoint that
  doesn't exist, so nothing happened (no save dialog, no file). The zip is now built
  in the app from the local outputs, with a proper save dialog; duplicate filenames
  are renumbered and failures show inline instead of being swallowed
- Select toolbar no longer overflows horizontally: buttons are icon-only with
  tooltips

### Changed

- **Add to editor** now accepts images as well as videos (audio stays excluded)

## [0.3.12] — 2026-12-13

### Added
- **Kokoro-82M as a second TTS engine** — an Engine select (Qwen3 / Kokoro) on the Audiobook reader panel and both TTS recipes, with 7 preset voices (IT: Nicola, Sara — EN-US: Adam, Heart, Nova — EN-GB: George, Emma). Requires runpod-audiobook v0.1.3.
- **Language select (IT / EN)** in the Audiobook reader panel.
- **Global progress bar** in the reader header while segments generate.

### Changed
- **Voice dropdown shows readable labels** in the reader panel instead of raw slugs.
- **Voice design field only for Qwen3** — hidden when the Kokoro engine is selected.

### Fixed
- **Stop and chapter-jump now cancel in-flight jobs** on the RunPod endpoint — previously they only paused playback while the queued look-ahead segments kept burning GPU.

## [0.3.11] — 2026-12-13

### Fixed
- **TTS workflows rejected with "UI-format" 422** — workflows pinned to a dedicated endpoint (`endpoint_name`/`endpoint_id`, e.g. Qwen3-TTS and Audiobook-TTS) carry an empty workflow placeholder that the catalog misclassified as UI-format; dedicated-endpoint workflows are now exempt from the ComfyUI format check.

## [0.3.10] — 2026-12-13

### Added
- **Text to Speech workflow** — `Qwen3-TTS` category gains a simple write-and-listen recipe on our audiobook endpoint: text, language, voice, speed slider, optional voice design (`design_instruct`) and clone URL.
- **4 English voices** on Qwen3-TTS recipes — british/american, male/female narrators.
- **Voices grouped by language** — Qwen3-TTS voice dropdowns now show `[EN · Name]` / `[IT · Nome]` groups (requires runpod-audiobook v0.1.2).
- **Krea Edit encoder resolution in MP** — `grounding_px` shows 0.3–2MP options filtered by the chosen output size (requires runpod-qwen21 v1.1.2).

### Changed
- **Speed is a slider** on Qwen3-TTS recipes (0.5–2.0, step 0.05).
- **Long text fields are multiline** — `text` params render as a textarea from the start instead of switching after 60 characters.

## [0.3.9] — 2026-12-21

### Added
- **Share outputs** — thumbnails in the Outputs gallery are draggable: drop the file straight into a browser composer (Instagram post/story, X, TikTok, WhatsApp, Telegram, Discord). A Share button on thumbs and in the lightbox opens a menu with Copy image (to clipboard for pasting), Post on X (prefilled "Made with ForgeHub" + link to the latest release), and Show in folder. A paste hint is shown after copying.
- **Orientation filters** — Portrait / Landscape pills above the size picker narrow the aspect-ratio grid to the matching set (computed per workflow).

### Changed
- **LoRA strength is a slider** on MiniMax H3 recipes (0–2, step 0.1).
- Settings/wizard RunPod links point straight to the right console tab (`?tab=api-key` / `?tab=s3-api-key`).

## [0.3.8] — 2026-12-17

### Added
- **Output format pill selector** — jpg/png now a segmented JPG|PNG control on every image recipe (was a dropdown).
- **Float sliders** — params with min/max ranges (denoise, LoRA strengths, bbox threshold) render as slider + numeric input.
- **Size tier picker on Qwen recipes** — 1MP/1.5MP/2MP/4MP selector filters the resolution chips to supported buckets; auto-snaps the current size if out of tier.
- **Krea scale control** — T2I exposes the hires `scale_by` (1/1.25/1.5/2) with a live "→ WxH final" hint; image size chips trimmed to ~1MP training buckets.
- **Krea style tag** — `style_tag` dropdown exposed on Krea 2 T2I (QwenVL enhancer directive, shown when the enhancer is on).

### Changed
- **Denoise joins Sampling** — `:denoise` params (Krea refine, Pony hires/detailer) group with the sampling controls.
- **Wildcard preset moves to Prompt section** on PimpMyPony.
- **Pony form trimmed** — 19 → 13 params (detailer/hires steps, bbox threshold, rescale %, wildcard mode stay at workflow defaults).

### Fixed
- Recipe form card could cut off the last parameters (output format unreachable without scroll on long forms).
- on/off toggles were wrongly packed into the compact two-column row — a toggle with children (e.g. Pony hires fix) lost its sub-params panel.
- Number inputs inside sliders showed native spin arrows covering the digits.
- Size tier picker applied the filter once and never updated — the global preset table was mutated in place, so chips stayed at the first tier's set.

## [0.3.7] — 2026-12-13

### Added
- **Krea 2 recipes** (requires runpod-qwen21 v1.1.0) — `Krea 2 Turbo T2I` (QwenVL enhancer with `KREA › Txt2img` preset + refine pass) and `Krea 2 Turbo Edit` (instruction edit with 1–2 references: scene + subject; baked v2 edit LoRA toggle + strength, `KREA › Edit` enhancer preset, encoder resolution, ref-position controls, `__krea2/edit/*__` wildcards).
- **Prompt Assist for Krea recipes** — dedicated system prompt (natural language, no `<image1>` tags, scene/subject dual-ref convention).

### Changed
- **CFG joins the Sampling section** — `cfg`/`cfg_scale` params now group with steps/sampler/scheduler instead of staying in Parameters.
- **Runpod links carry `skip_onboarding=1`** — new users signing up from the app skip the console setup survey (referral tracking unchanged).

## [0.3.6] — 2026-12-11

### Added
- **Diffusion-model picker on MiniMax H3 recipes** — same panel UX as checkpoints: pick any unet on the volume, download via HF URL, delete. The selection is written on every `unet_name` input after the worker's config preset, so it always wins (requires runpod-minimax-h3 v1.1.20).
- **Sampling section on MiniMax H3 recipes** — steps / sampler / scheduler editable per recipe; defaults match each recipe's effective preset (euler/beta/8 on video, euler/simple/6 on image).

### Changed
- **Node params now beat worker presets** — `params` are re-sent raw to the worker and re-applied after its config preset pass (previously a preset silently overwrote user choices on KSamplerSelect/BasicScheduler nodes).
- **Model panels moved up** — Checkpoint / Diffusion model / LoRA cards now sit right after Generation, before parameters.
- **LoRA panel** — radio-dot row selection matching the checkpoint panel; garage browse removed (garage stays a Discord-members link).
- **Delete robustness** — the checkpoint trash is guarded while a delete is in flight, and workers now treat deleting an absent file as `already_gone` instead of an error (requires qwen21 v1.0.24 / mmh3 v1.1.20 / ltx v1.0.14).

## [0.3.5] — 2026-12-11

### Fixed
- **Pony checkpoint dropdown removed** — the old meta-defined Checkpoint select (static options, pointed at a checkpoint no longer shipped) is gone; the Checkpoint panel is now the single source and lists what's actually on the volume.


## [0.3.4] — 2026-12-10

### Added
- **Checkpoint picker** — the Pony workflow gets a Checkpoint card: select the base model from the network volume (single pick, overrides the workflow default), delete files, add from a HuggingFace URL, or browse `huchukato/garage/checkpoints` (pmp/pony/illustrious folders) with one-click download. Needs the updated runpod-qwen21 worker (v1.0.23).

### Changed
- **Qwen workflows are turbo-only** — "Qwen Image 2.1 Turbo Text to Image" and "Qwen Image 2.1 Turbo Edit" replace the non-turbo T2I/Edit recipes; the non-turbo DiT no longer downloads, slimmer volume provisioning for new users.

## [0.3.3] — 2026-12-10

### Added
- **LoRA panel** — workflows on the Qwen Image 2.1, MiniMax H3 and LTX 2.5 workers get a LoRA card: list the `.safetensors` on the network volume, toggle them per run with a per-LoRA weight, delete files, add from a HuggingFace URL, or browse `huchukato/garage/loras` and download with one click. Selected LoRAs are injected by the worker into the graph as a LoraLoader chain — no loader nodes needed in the workflow.
- Backend `POST /runpod/loras` proxies the workers' `lora_list`/`lora_repo`/`lora_download`/`lora_delete` ops; failures hint to update the worker image when it predates LoRA support.

### Removed
- `bot/` directory — the Discord bot now lives locally and in the ComfyUI-Garage repo.

## [0.3.2] — 2026-12-09

### Added
- **In-app auto-update** — the update banner now downloads and installs the new version directly: electron-updater on Windows and Linux (AppImage), signed zip + self-replace on macOS. Shows progress, then a "Restart to update" action; falls back to the release page when auto-update isn't possible. Releases now ship the update manifests (`latest*.yml`, blockmaps, mac zip).
- **PNG/JPEG output choice** — image workflows with the Pixaroma save node (Qwen Image 2.1 T2I + both Edits, MiniMax H3 Image Txt2Img/Edit, PimpMyPony) get an "Output format" select; the value is patched into the node's `SaveImageState` so the worker saves in the chosen format.
- **Image zoom in the lightbox** — click to zoom to native pixels (anchored at the click point), mouse wheel to zoom in/out, drag to pan; click again resets to fit. Applies both to the gallery viewer and the Outputs hero preview.
- **Video opens the lightbox from Outputs** — the hero preview video gets an ↗ enlarge button (the native controls keep working); the lightbox already played videos.
- **Batch download as zip** — selecting multiple outputs and hitting Download now returns a single `forgehub-outputs-*.zip` (built server-side on disk, streams large videos without loading them in memory); a single selection still downloads the file directly.

### Changed
- **App icons** — refreshed artwork; Windows `icon.ico` added, legacy `icon.iconset` dropped.

## [0.3.1] — 2026-12-09

### Added
- **Random/Fixed seed** — every workflow gets a Seed control in the Generation section: Random (default) omits the seed so workers roll a fresh one per job, Fixed pins every seed consumer so runs are reproducible.
- **Final job cost in the lightbox** — the billed estimate is written into each output's embedded metadata and shown as a `~$X.XXX` chip next to the resolution in the media viewer; older files read it back from their metadata on open.

### Changed
- **Referral links** — the Hub/console links (deploy banner, hub update, onboarding) carry the referral tag.

### Fixed
- **Cost estimate read ~$0** — RunPod's `delayTime` goes negative on warm workers and cancelled the execution time; the estimate now clamps it and tracks the real run.
- **Cloud outputs named `result_N`** — Public Endpoint files used the remote URL basename; they are saved with the shared `workflow-mmdd-hhmmss_i` convention like the other endpoints' outputs.
- **Backend left running after quit** — the bundled backend is a forking binary and only the parent was killed, orphaning the server on :8484; every later launch then reused it and the workflow/wildcard sync never re-ran. The whole process group is now terminated (tree-kill on Windows).

## [0.3.0] — Unreleased

### Added
- **Video Editor** — a full NLE tab on ffmpeg: multi-clip timeline with drag & drop, filmstrip trim bar, per-segment effects (speed, reverse, volume, fades, Ken Burns for image cards), audio track, undo/redo; exports MP4/WebM/GIF/WEBP with optional hardware encoding. Projects save as `.fhproj.json` (structure only — media stays in Outputs) with autosave and restore; rendered videos and captured frames re-inject into the active workflow as inputs.
- **Wildcards Manager** — a full tab for the wildcard library: tree with search (also inside items), visual/YAML editor, live expansion playground with seed, import/export, AI generator via the configured LLM. Garage wildcards are read-only; edits land in a `wildcards-user/` override layer that survives sync updates.
- **Batch execution** — `×N` (1–500) next to Execute submits N copies of the job, each with freshly expanded wildcards; jobs queue client-side and run as workers free up, Stop cancels the ones not yet submitted.
- **Worker updates from the Hub** — when a deployed worker has a newer release on the RunPod Hub, the workflow shows an ↑ chip and a banner; *Update endpoint* repoints the endpoint's image at the Hub release (env, GPUs and volumes untouched) — rollout completes as workers cycle.
- **Prompt Assist upgrades** — the chat drawer is workflow-aware (system prompt adapts: MMH3 structured spec, TTS, image; workflow name + description injected), an ✨ Assist button in the Prompt section opens it, and the empty state invites to write your idea.
- **S3 storage in onboarding** — a new wizard step collects the S3-compatible storage credentials (needed to save large video outputs), with working screenshots.

### Changed
- **Three-mode UI** — Workflows / Wildcards / Editor tabs at the top of the sidebar (`Ctrl+1/2/3`); header cleaned up (feature buttons left, Settings on its own, Discord/Ko-fi moved to the sidebar footer); the batch pill opens a labeled popover.
- **Enhancer is QwenVL-only again** — the LLM enhance path (`enhance_engine`, local rewrite before submit) is removed from UI and backend: the enhancer stays on the worker's uncensored QwenVL-Mod with the NSFW presets; the LLM remains for the Prompt Assist chat and the wildcard AI generator.
- **Gallery → Editor** — video cards get an "add to editor" action (with an in-editor badge), audio cards a "use as audio track" action, videos with a `.fhproj.json` a restore action; same actions in the lightbox.
- **Qwen 2.1 meta** — `model` select (standard/uncensored) on the Qwen workflows.

### Fixed
- **Cost estimate** — the jobs bar cost now resolves GPU rates from RunPod's pool labels (`ADA_24`, `BLACKWELL_96`, …); the previous full-name lookup never matched, so no cost was shown.
- **User data path pinned** — the app keeps using `~/Library/Application Support/forgehub-app` regardless of the productName, so updates never orphan the gallery/settings.
- **Wizard screenshots** — relative paths so they load in the packaged app.
- **Ko-fi badge** — shows "Support me" instead of the page code.

### License
- **BUSL-1.1** — ForgeHub is now source-available: free to use, modify and redistribute for any purpose except offering it to third parties as a paid product or hosted service; each release converts to Apache-2.0 24 months after publication.

## [0.2.15] — Unreleased

### Added
- **Sidebar sections** — workflows now sort into **RunPod Cloud** (Public Endpoints, sub-grouped by image/video/audio), **ForgeHub Workers** (endpoints you deployed — live-status dot per workflow) and **Available** (installable workflows whose worker is not deployed yet, each with a "Deploy from RunPod Hub" banner and link via the new `hub_url` meta field).
- **NEW badge + what's-new toast** — meta `added_in` marks workflows introduced in the running version: NEW chip in the sidebar and a startup toast listing them.
- **Onboarding endpoint status** — the wizard's worker step now shows live ✓/⚠ per worker (incl. the Audiobook worker) after the API key step.
- **Sync status in splash** — the boot screen shows "Syncing workflows & wildcards…" while the startup mirror from GitHub main is running.
- **New icon + header buttons** — refined app icon (full-bleed square artwork, all platforms + favicons) and Discord / Ko-fi buttons in the app header.

### Fixed
- **Audiobook TTS meta** — was wrongly flagged `public_endpoint`, which mislabeled it in the sidebar and would have misrouted submissions; now bound to its own `endpoint_name`.
- **Dead Public Endpoints** — dropped Seedream 4.0 and Z-Image Turbo workflows: both are no longer in RunPod's live PE catalog, so submissions would have failed.

## [0.2.14] — Unreleased

### Added
- **Wildcard pinning** — each option row in the wildcard dropdown has a pin toggle (multi-pin per wildcard, Enter/Tab on a highlighted option pins it too); pinned wildcards show as chips under the textarea and at submit resolve to a random pick among pinned rows only, while unpinned wildcards stay fully random. "Insert as text" remains as a secondary row action.

### Changed
- **Wildcard library resync** — bundled wildcards resynced from ComfyUI-Garage: new `pmp/rndm` hub (`__pmp/rndm/*` char/act/scene recipe wildcards), `blwjobclean` non-cum mirror set, `ltx/` + `qwen21/` folders bundled, `prmpt/imgcmp` split into `camera` + `artstyle`, new `prmpt/eyes`, dropped `prmpt/styles`. Offline Garage fallback list updated to the full 33-file set.

## [0.2.13] — Unreleased

### Added
- **Dynamic voice list** — the Audiobook reader fetches available voices live from the HF voices repo at panel open: new presets (like `gigi_proietti`) appear in the dropdown with no app update.

### Changed
- **Donation link** — header button now points to Ko-fi (`ko-fi.com/huchukato`) instead of Buy Me a Coffee.

## [0.2.12] — Unreleased

### Added
- **Audiobook TTS reader** — new workflow + dedicated panel: load an EPUB or PDF (file, uncompressed folder export, or `?path=`), the book is parsed into ~2-minute segments with chapter detection, each segment is TTS'd with look-ahead queuing and played back in a custom dark player (prev/next segment, seek bar, playlist with per-segment status). One-click **M4B export** with chapter metadata.
- **Qwen3-TTS voices** — the workflow runs our `runpod-audiobook` endpoint (Qwen3-TTS 1.7B): preset voices cloned from reference samples (incl. the `narratore` voice designed by the model itself), voice clone from URL, or a free-text **voice description** ("baritone narrator, slow pace") rendered by the VoiceDesign model. 10 languages.
- **Segment storage** — generated segments live under `storage/segments/` (served at `/segments/` with range support for seeking), keeping the Outputs gallery clean; only the final M4B lands in outputs.

### Fixed
- **Executor audio outputs** — serverless job results carrying `*_b64` audio (e.g. `audio_b64`) were silently dropped; they're now decoded and saved as mp3.
- **PDF text extraction** — hyphenated line breaks ("autostop-\npisti") are rejoined before TTS (700+ broken words in a test book); `pymupdf` replaces the deprecated `fitz` import.
- **Reader robustness** — multipart upload check (starlette `UploadFile` duck-type), PDF title fallback when metadata is too short, native folder picker for Electron drops, per-segment job registry so awaiting one generation no longer spins the whole playlist into the queue, `autoplayPolicy` enabled for read-aloud, EPUB/PDF content sniffing (%PDF magic, zip+container) so oddly-named exports parse anyway.
- **Audiobook card** — shorter subtitle; voice list gained the `narratore` preset (default).

## [0.2.11] — Unreleased

### Added
- **Drag & drop media uploads** — image, video and audio parameters now accept files dropped directly onto the field (multi-file for image slots, MIME-filtered, accent highlight while dragging). Same upload pipeline as the file picker.

### Fixed
- **Qwen enhancer preset names** — the Qwen Image 2.1 T2I/Edit metas referenced stale preset names (`Qwen Image T2I`, `Pony→Natural`, `QWEN › Storyboard` as default) that no longer exist in the node's preset list, failing prompt validation when the enhancer was on. Defaults now use `QWEN › Txt2img` / `QWEN › Edit`.

## [0.2.10] — Unreleased

### Fixed
- **RunPod endpoint lookup** — RunPod retired the REST v1 host (`rest.runpod.io`, NXDOMAIN), so resolving a workflow's endpoint by name failed with a 502. `list_endpoints` now uses the REST v2 `GET /v2/serverless` API.

## [0.2.9] — Unreleased

### Added
- **MiniMax H3 Image endpoints** — `MiniMaxH3 Image - Txt2Img` (T2I) and `MiniMaxH3 Image - Edit` on the MiniMax H3 endpoint: 6-step CFG-1 stills generation/editing with the new `MiniMax › H3-Image T2I` / `H3-Image Edit` QwenVL enhancer presets (strict JSON caption contract), wildcard support and resolution picker up to 16MP native sizes.

### Fixed
- **Workflow startup sync** — filenames with spaces (e.g. `MiniMaxH3 Image - *.json`) were skipped because the raw URL wasn't percent-encoded; same latent fix applied to wildcard sync.
- **macOS DMG icon** — installer window now uses `icons/logo.icns` (same as the app icon) instead of the stale `build/icon.icns`.
- **Quit crash** — `backendStatus` no longer throws "Object has been destroyed" when the backend exits after the window closed.

## [0.2.8] — Unreleased

### Added
- **RelayVSR x2 video upscale** — new `RelayVSR-x2` workflow on both the LTX 2.5 and MiniMax H3 endpoints: feed any clip (`video` upload), get an exact 2x upscale with audio passthrough. Backed by the Comfy-Org RelayVSR x2 diffusion model + Flash VAE, auto-provisioned on the worker volumes.
- **Video/audio as job inputs from the gallery** — the "use as input" button now appears on video and audio outputs when the workflow accepts them (previously images only), and video outputs in the lightbox offer both frame-capture and whole-video reference. The video parameter field shows a preview thumbnail for URLs and uploads.

## [0.2.7] — 2026-11-12

### Added
- **Workflow startup sync** — the packaged app now mirrors `workflows/**` (API workflows + metas) from the ForgeHub repo at every backend start, into the user storage dir; the catalog resolves its directory per call, so the synced copy takes over as soon as it lands. Workflow and meta edits no longer wait for an app release — push and relaunch. The bundled copy stays as the offline fallback (`FORGEHUB_NO_WORKFLOW_SYNC` disables the sync).

### Fixed
- **Pony meta** — the Checkpoint select's default (`pmpSemiRealAnime.safetensors`) was missing the `pimpmypony_` prefix and got rejected by the endpoint's list validation.

## [0.2.6] — 2026-11-11

### Fixed
- **LTX 2.5 workflows** — the video VAE reference was still the old `conv` variant in all four workflows (Director, FL2VA, I2VA/T2VA, Loop-ABCBA); they now point at the standard `ltx-2.5-video-vae-bf16` the whole stack ships. The workflows would fail validation against the current model set.

### Changed
- **Qwen model select** — the Turbo option is gone from the T2I and Edit dropdowns: the turbo checkpoint needs its own tuned workflow (Edit-Turbo), picking it in the normal ones would run the wrong schedule.

## [0.2.5] — 2026-11-08

### Added
- **Qwen Image 2.1 model select** — `Diffusion model` dropdown (standard / turbo / uncensored) on the T2I and Edit workflows; the serverless handler resolves the pick to the real checkpoint on the volume. The Turbo Edit workflow keeps its tuned model fixed.

## [0.2.4] — 2026-11-08

### Added
- **Qwen Image 2.1 T2I attention chain** — `ModelAttentionBackend` (Qwen attention) and a detail LoRA (`elusarcas-qwen2-1-detailer-v1`, 0.7) wired after the QwenVL prompt enhancer; added Monitor/Run Timer/Label UI nodes, and the negative prompt is now populated from the wildcard.
- **Qwen Image 2.1 Edit prosheet** — the headswap recipe now renders a `prosheet` character reference sheet (turnaround + expression close-ups + portrait) instead of a head swap.

### Changed
- **Qwen Image 2.1 T2I prompt** — reworked for a lakeside dusk character; `char/favchar` → `char/rndmcharlb` (re-roll); `enhancement_style` "Qwen Image T2I" → "QWEN › Txt2img"; `style_tag` → "None".
- **Icons** — refreshed app icons (`icon.png`, `icon.ico`) from the new icon set.
- **ForgeHub** — bumped version to 0.2.4; changelog entry.

### Fixed
- **Qwen Image 2.1 T2I meta** — the Style tag select pointed at a stale node id after the prompt enhancer was renumbered (`544:484` → `544:549`).

## [0.2.3] — 2026-11-07

### Changed
- **MMH3 workflows**: replaced turbo LoRA nodes with integrated turbo models; updated model references (`Minimax-h3_Singularity_ref2va_Pruned_v1.3_int8.safetensors` → `PRISM_DMAD_PDMD_int8.safetensors`, `minimax_h3_fl2va_pruned_int8_convrot.safetensors` → `10Eros_Max_h3_8stepTURBO_beta7_fix1-native_int8_protected_edges_HQ.safetensors`)
- **Manifest**: cleaned `models-manifest.txt` — removed obsolete commented sections, added LoRA style downloads (`h3-realism-people-t2v-i2v-r2v.safetensors`, `h3_character_swap.safetensors`)
- **ForgeHub**: bumped version to 0.2.3; added changelog
- **RunPod Hub**: updated hub.json to v1.1.6 with changelog
## [0.2.2] — 2026-11-07

### Changed
- **Pony HiRes+FaceDet checkpoint dropdown** — `pmpInCaseEnhanced` swapped for `pmpRealAnime`; `pony_realism_stable_yogi_illustrious_v55` added as a checkpoint option (matches the runpod-qwen21 manifest).


## [0.2.0] — 2026-11-06

### Added
- **More RunPod Public Endpoints** — Nano Banana Pro Edit ($0.14-0.24), Kling 2.6 Motion Control (image + motion video → lipsynced-style transfer), InfiniteTalk lip-sync (image + audio URL/upload → talking video), WAN-removed; `splits` param expands a size picker into `width`/`height`, `cast` coerces select values, `order` sorts workflows inside a sidebar group, `price_hint` shows the per-use list price next to Execute.
- **Media params generalized** — `type:"audio"` (URL or upload) and `type:"video"` now accept a pasted URL or an uploaded file; uploaded media go base64, URLs pass through — PE→PE chaining works by clicking *Use as input* on an output (`remote_url` kept on files served by Public Endpoints).
- **Onboarding wizard** — first launch (no RunPod API key) shows a 5-step guide: language, API key, network volume creation, Hub worker deploys, volume attach — with inline screenshots.
- **Prompt assist routing** — per-workflow system prompts: TTS script writer for audio PEs, image-prompt assistant for image PEs (natural "first image" references, no synthetic tags); "Use as prompt" button inserts the reply into the Prompt field.
- **Gallery filtering** — type filter (All / Images / Videos / Audio) with icon buttons; audio files get a music tile and an in-lightbox `<audio>` player.
- **GLM-5.3 as prompt-assist service** — RunPod · GLM-5.3 joins Qwen3 and Kimi; Moonshot Kimi is now the default service (works out of the box with the RunPod API key).
- **Buy Me a Coffee** link in the header; refreshed app icon, logo and background.

### Changed
- Toolbar buttons and wizard enlarged for readability; output-count badge removed from the toolbar icon.
- Flux T2I metas: `negative_prompt` removed (guidance-distilled models ignore it), `image_size` picker with aspect-ratio grid, guidance defaults corrected (Dev 3.5, Schnell 0).
- Minimax Speech `voice_id` is now a 17-voice dropdown.

## [0.1.20] — 2026-11-05

### Added
- **RunPod Public Endpoints as workflows** — `public_endpoint` metas run model APIs with no dedicated endpoint: Nano Banana 2 Edit, Z-Image Turbo T2I, Flux Schnell/Dev T2I, Seedream 4.0 T2I, Chatterbox Turbo TTS and Minimax Speech 02 HD, grouped under the new **RunPod Cloud** sidebar category. Internal fields (workflow, job_name, bypass_nodes, empty optionals) are stripped and the strict per-endpoint output shapes (`result`, `image_url`, `audio_url`) are normalized into the standard output list — `output.cost` shows the real per-job price instead of the GPU-rate estimate.
- **Collapsible per-model sidebar groups** — workflow categories are now model names (LTX 2.5, MiniMax H3, Qwen Image 2.1, Pony, RunPod Cloud), each collapsible with localStorage-persisted state; groups auto-expand while searching.
- **RunPod LLMs as prompt-assist services** — Qwen3 32B and Moonshot Kimi (5 variants) appear in the Settings service picker; `/openai/v1` URLs on `api.runpod.ai` authenticate with the existing RunPod API key automatically.

## [0.1.19] — 2026-10-30

### Added
- **LTX 2.5 workflow family deployed on RunPod serverless** — I2VA/T2VA (single QwenVL_Unified enhancer: image optional → I2V, absent → T2V text-only), FL2VA first/last-frame, and Loop-ABCBA pose loop (3 poses mirror to 5 keyframe slots, or 5 full choreography), on a dedicated endpoint with the shared network volume.
- **Video style select on LTX workflows** — new `ltx/` wildcard namespace (style, camera, vfx, music, nsfw) with plain descriptive prose; the select folds into the prompt server-side before submission.
- **Estimated job cost in the jobs bar** — elapsed time now shows `~$X.XXX` next to it, computed from the endpoint's GPU hourly rate; visible both during generation and at completion.
- **Latent upscaler selector** — spatial vs temporal model for the stage-2 refine on LTX 2-stage workflows.
- **Dual prompt trace on LTX graphs** — PixaromaShowText pair exposing the wildcard-expanded prompt and the final QwenVL prompt in the execution trace.

### Changed
- **LTX aspect ratios trimmed to the 5 official ones** (16:9, 9:16, 1:1, 3:2, 2:3) matching the LTX-2.5 spec, replacing the earlier 7-ratio set.

### Fixed
- **Loop-ABCBA VHS audio input rewired** to the audio VAE decode — outputs now carry the generated soundtrack instead of silent video.
- **LTX post-processing chain order** (decoder → upscale → rife → save) — the I2VA-T2VA graph had rife/upscale swapped, which made the `upscale=false` toggle produce a dependency cycle.
- **Gemma-4 12B text encoder download** — `hf download` failed on URL-encoded paths (`%20` double-encoded to `%2520`), so the model never landed on the volume and validation rejected the job.
- **10Eros LoRA strength back to 0.7** on I2VA-T2VA (a leftover 1.87 experiment; the model's sweet spot is 0.35–1.0).

## [0.1.17] — 2026-10-16

### Fixed
- **MiniMax H3 FL2VA/I2VA output filenames** — `VHS_VideoCombine.filename_prefix` is now wired to the input image's computed filename (`PixaromaImageInfo`, same pattern as Singularity-R2VA) instead of the `%date%` template, which the ComfyUI frontend resolves only for widget inputs: in API/serverless jobs it stayed literal and produced a broken `/view` lookup. Outputs are now named after the input first frame.

### Changed
- Regenerated `icon.ico` from the current iconset (the previous export carried a compression fringe).

## [0.1.16] — 2026-10-16

### Fixed
- **Garage wildcard boot-sync now actually runs in the packaged desktop app** — Electron was setting `FORGEHUB_WILDCARD_DIRS`, the same variable that disables the sync, so 0.1.15 installs kept reading the stale bundled wildcards. The bundled dir is now passed as `FORGEHUB_BUNDLED_WILDCARDS` (first-run bootstrap / offline fallback only); the boot-sync starts normally and the synced storage copy takes precedence once available.

### Changed
- Bundled wildcards synced with Garage: dropped `qwen21/sheet2` and `pmp/prmpt.yaml`, fixed the `brstplng` solo/ff entries (removed smother/worship/bouncing/drop/suppress variants that spawned a second person and limb artifacts).

## [0.1.15] — 2026-10-15

### Added
- **Garage wildcard boot-sync** — the backend mirror-syncs the ComfyUI-Garage wildcards into the user storage dir at startup (adds, updates, deletes stale files), so end-user installs track Garage changes without waiting for a ForgeHub release. The bundled wildcards remain as first-run bootstrap; an explicit `FORGEHUB_WILDCARD_DIRS` override keeps dev behavior unchanged (direct read, no sync).

## [0.1.14] — 2026-10-11

### Changed
- **MiniMax H3 Singularity R2VA prompt back to freeform** — the `--NAME--` section template and legend strip are removed; the prompt is now a plain text area like every other workflow. The section markers still work if written manually (the enhancer preset understands them), but the GUI no longer imposes the R2VA-only structure on a model that also does I2VA and T2VA.
- The `sectioned_prompt` param type is removed entirely.

## [0.1.13] — 2026-10-09

### Fixed
- **S3 output downloads** — RunPod's S3-compatible API does not support presigned URLs, so large outputs (>10MB, offloaded to the network volume) silently failed to download and jobs appeared successful with no files. ForgeHub now signs the GET itself (SigV4) using the configured volume credentials.
- **Silent output loss** — output download failures are logged and reported as job errors instead of being swallowed; a job that produced zero downloadable files now surfaces an error instead of an empty success.
- **WAF-blocked downloads** — RunPod's edge rejects the default `Python-urllib` user agent (error 1010); requests now send an explicit user agent.

## [0.1.12] — 2026-10-09

### Added
- **Update checker** — the app checks GitHub Releases at startup and shows a banner with a direct platform-matched download when a newer version exists; manual "Check for updates" row in Settings.
- **Guided single-box prompt** (`sectioned_prompt` rework) — one text area pre-filled with `--NAME--` section markers (SUBJECTS / LOCATION / SUMMARY / SCENE / MUSIC / SOUND) plus a legend strip with per-section hints; click a legend chip to insert a missing marker.
- **`prepend` flag** on prompt-target params — the style directive is injected at the top of the prompt, before the sectioned template.

### Changed
- Prompt template uses `--LOCATION--` (alias of `ENV`) and includes `--SUMMARY--`; the previous per-section boxes are replaced by the single guided text area.

## [0.1.11] — 2026-10-09

### Added
- **`sectioned_prompt` recipe param** — the MiniMax H3 R2VA prompt is now a fixed-label template: SCENE / ENV / PROP / VFX / MUSIC / SOUND boxes (labels can't be deleted), each with wildcard autocomplete. Sections serialize as `FIELD:` lines so QwenVL routes every part into the right output section of the structured MiniMax prompt.

### Changed
- Style dropdown options now inject `STYLE: __mmh3/style/<name>__` — the resolved style lands as an explicit `STYLE:` field line in the prompt (deterministic routing) while keeping its `[TAG]` directive marker.
- Bundled `mmh3/vfx` wildcards synced from Garage (10 categories: energy, explosion, sparks, smoke, dust, debris, liquid, rift, lightning, feedback).

## [0.1.10] — 2026-10-10

### Changed
- **Style dropdown is now wildcard-driven** — every option injects `__mmh3/style/<name>__` instead of a hardcoded sentence, so entries stay in sync with Garage and pick a random phrasing per job; the dropdown shows the `[TAG]` label only (full value on hover).
- Added `[MATCH REF1]` / `[MATCH REF2]` options to style-match a single reference picture (Picture 1 or 2) — other references contribute content only, not style.

### Fixed
- Synced bundled wildcards with Garage: `[MUSIC]` directive prefixes on all `mmh3/music` entries (routes music into `non_diegetic_music`), `[TAG]` directive prefixes on `mmh3/style`, `matchref` split into `matchref1`/`matchref2`, pmp drift.

## [0.1.9] — 2026-10-09

### Added
- **Output lightbox** and expanded-prompt trace: the wildcard-resolved prompt is embedded in output metadata and shown next to the worker's final QwenVL prompt under the Prompt section.
- **S3 offload for large outputs** — serverless `s3Config` passthrough with presigned-URL download, sidestepping the ~20 MB gateway cap; credentials configurable from Settings (access id, secret, bucket, region/datacenter).
- **Prompt-target recipe params** — meta params with `target: "prompt"` are appended to the job prompt; bracketed display prefixes (`[CINEMATIC] - ...`) are stripped so the model receives clean prose.
- **MiniMax H3 style dropdown** for Singularity R2VA with `__mmh3/*__` wildcards (`style`, `camera`, `music`, `nsfw`) — `[RANDOM]` expands `__mmh3/style__` directly.
- Bundled `imageio-ffmpeg` in the packaged backend for container metadata embedding on machines without a system ffmpeg.

### Changed
- `vid/*` wildcards migrated to `mmh3/nsfw.yaml`; dropped the obsolete `camera_tag` widget.
- Dropped the Qwen negative prompt.

### Fixed
- **Video output metadata lost on mp4** — ffmpeg silently drops custom tags in mp4 without `-movflags use_metadata_tags`, and no sidecar was written on success; a sidecar `.meta.json` is now always written for containers and ffprobe is located via PATH/common install paths, so the Expanded-prompt trace and history work on video outputs too.

## [0.1.8] — 2026-10-07

### Added
- **MiniMax H3 Singularity R2VA recipe** — turbo 4-step LoRA (`minimax_h3_ref2v_turbo_4step`), 6 steps / Euler / beta scheduler, shift bypassed via `sigma_off` node removal in the API executor.
- **Third reference image support** (`image3`) across QwenVL enhancement + Singularity R2VA workflows — `(S1)`/`(S2)`/`(S3)` subject mapping, with a separate video input.
- **Video upload** for R2VA recipes (reference video input wired through the workflow).
- **`_bypass_nodes` executor support** — recipes can bypass/remove workflow nodes server-side.
- **Unified Pony recipe** (`PimpMyPony-HiResFix-FaceDet`) — wildcards + HiResFix + FaceDetailer in a single workflow; `pmpIncaseStyle` checkpoint option; `None` wildcard preset.
- **Video wildcards** (`vid/*`).
- **Endpoint auto-resolution by name** — recipes declare `endpoint_name` instead of a hardcoded `endpoint_id`; the backend resolves the live endpoint ID from the RunPod account at submit time, picking the most recently created match. Recreating or redeploying endpoints from the RunPod Hub no longer breaks ForgeHub.
- **Outputs panel rework** — hero preview of the latest output with a recent-outputs filmstrip below; media library stays a separate drawer.
- **Prompt trace & history** — wildcard-expanded and final prompts in collapsible boxes under the prompt; history populated from output metadata.
- **Multi-language UI** — English, Italian and Spanish translations; switches instead of on/off dropdowns; advanced fields hidden until the parent feature is enabled; multi-select download in the media library; completion sound; embedded prompt/params metadata in outputs.

### Changed
- Recipe-aware chat behavior and faster warm jobs.
- Output naming: `MMH3_<type>_<date>` prefixes; fixed Pony output pattern (was `Qwen21_`).

### Fixed
- `ModelPreviewOverrideKJ` bypassed in R2VA workflows (missing `taeh3` on the volume).
- Upscaler model links updated to `upscale_models/` path.
- **Endpoint refresh crash on packaged builds** — bundled `certifi` CA data in the PyInstaller backend (`--collect-data certifi`); HTTPS calls to `rest.runpod.io` previously failed with `SSLCertVerificationError`, surfacing as an internal server error on endpoint detection.

## [0.1.5] and earlier

See git history.
