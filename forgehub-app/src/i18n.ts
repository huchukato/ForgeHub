import { createContext, useContext } from "react";

export type Language = "en" | "it" | "es";

export const LANGUAGES: Array<{ id: Language; label: string }> = [
  { id: "en", label: "English" },
  { id: "it", label: "Italiano" },
  { id: "es", label: "Español" },
];

const LANG_KEY = "forgehub.lang";

export function getStoredLang(): Language {
  const v = localStorage.getItem(LANG_KEY);
  return v === "it" || v === "es" ? v : "en";
}

export function storeLang(l: Language) {
  localStorage.setItem(LANG_KEY, l);
}

export interface Translations {
  appName: string;
  tagline: string;
  language: string;

  // App chrome
  execute: string;
  outputsTitle: string;
  hideOutputs: string;
  showOutputs: string;
  outputsHiddenNotice: string;
  filter_all: string;
  filter_image: string;
  filter_video: string;
  filter_audio: string;
  promptAssist: string;
  settings: string;
  library: string;
  jobsGenerating: string;
  jobsQueued: string;
  jobsDone: string;
  batchRepeat: string;
  batchConfirm: string;
  batchTitle: string;
  batchHint: string;
  batchQueue: string;
  promptAssistBtn: string;
  hubUpdateAvailable: string;
  hubUpdateBtn: string;
  hubUpdateConfirm: string;
  stop: string;
  loadingWorkflows: string;
  readerDrop: string;
  readerParsing: string;
  readerSegments: string;
  readerReady: string;
  readerChange: string;
  readerVoice: string;
  readerEngine: string;
  readerLanguage: string;
  readerGenerating: string;
  readerSpeed: string;
  readerPlay: string;
  readerPause: string;
  readerDownload: string;
  readerFolder: string;
  outputsEmpty: string;

  // Sidebar
  searchWorkflows: string;
  noWorkflows: string;
  yourEndpoints: string;
  available: string;
  endpointMissing: string;
  deployFromHub: string;
  categories: { agent: string; video: string; image: string; audio: string; other: string };

  // RecipeForm
  secPrompt: string;
  secEnhancer: string;
  secGeneration: string;
  secPost: string;
  secParameters: string;
  enhancerBadge: string;
  enhancerHint: string;

  wildcardsManager: string;

  wildcardsManageBtn: string;

  wildcardsSaveSelection: string;

  wildcardsSearchPlaceholder: string;

  wildcardsSearchContent: string;

  wildcardsFilterAll: string;

  wildcardsFilterCustom: string;

  wildcardsFilterOverrides: string;

  wildcardsFilterGarage: string;

  wildcardsFilterWorkflow: string;

  wildcardsNew: string;

  wildcardsImport: string;

  wildcardsExport: string;

  wildcardsInsertPrompt: string;

  wildcardsCopyToken: string;

  wildcardsTokenCopied: string;

  wildcardsCustomizeOverride: string;

  wildcardsCloneCustom: string;

  wildcardsRestoreDefault: string;

  wildcardsRename: string;

  wildcardsDelete: string;

  wildcardsModeVisual: string;

  wildcardsModeCode: string;

  wildcardsGarageNotice: string;

  wildcardsOverrideNotice: string;

  wildcardsAddItem: string;

  wildcardsPasteList: string;

  wildcardsPastePlaceholder: string;

  wildcardsPasteApply: string;

  wildcardsDeduplicate: string;

  wildcardsSortAZ: string;

  wildcardsAiGenerate: string;

  wildcardsFilterItems: string;

  wildcardsUnsaved: string;

  wildcardsDiscard: string;

  wildcardsSave: string;

  wildcardsSaved: string;

  wildcardsPlaygroundTitle: string;

  wildcardsPlaygroundTemplate: string;

  wildcardsPlaygroundCount: string;

  wildcardsPlaygroundSeed: string;

  wildcardsPlaygroundReroll: string;

  wildcardsPlaygroundUnresolved: string;

  wildcardsPlaygroundDirtyHint: string;

  wildcardsUsedBy: string;

  wildcardsUsedByNone: string;

  wildcardsNoSelection: string;

  wildcardsCreateTitle: string;

  wildcardsKeyLabel: string;

  wildcardsCreateBtn: string;

  wildcardsConfirmDiscard: string;

  wildcardsConfirmDelete: string;

  wildcardsConfirmRestore: string;

  wildcardsAiTitle: string;

  wildcardsAiPromptPlaceholder: string;

  wildcardsAiCount: string;

  wildcardsAiUseSyntax: string;

  wildcardsAiRun: string;

  wildcardsAiAddSelected: string;

  wildcardsAiNeedLlm: string;

  wildcardsAiOpenSettings: string;

  wildcardsImportTitle: string;

  wildcardsImportChooseFile: string;

  wildcardsImportNamespace: string;

  wildcardsImportConflict: string;

  wildcardsConflictRename: string;

  wildcardsConflictSkip: string;

  wildcardsConflictOverwrite: string;

  wildcardsImportPrefixYaml: string;

  wildcardsImportRun: string;

  wildcardsExportScope: string;

  wildcardsExportAllUser: string;

  wildcardsExportSelectedKey: string;

  wildcardsExportFormat: string;

  wildcardsExportDownload: string;

  wildcardsExpandAll: string;

  wildcardsCollapseAll: string;

  wildcardsFolderToggleHint: string;
  history: string;
  historyLoading: string;
  historyEmpty: string;
  noPrompt: string;
  promptTrace: string;
  traceFills: string;
  traceBody: string;
  uploadVideo: string;
  changeVideo: string;
  uploadAudio: string;
  changeAudio: string;
  noParams: string;

  // Outputs gallery
  selectMultiple: string;
  exitSelection: string;
  selectAll: string;
  deselectAll: string;
  download: string;
  downloadZip: string;
  share: string;
  shareCopyImage: string;
  sharePasteHint: string;
  sharePostX: string;
  shareShowInFolder: string;
  shareTip: string;
  sizePortrait: string;
  sizeLandscape: string;
  cancel: string;
  close: string;
  modeWorkflows: string;
  modeWildcards: string;
  modeEditor: string;
  modeImage: string;
  ieOpenImage: string;
  ieBrowseOutputs: string;
  ieNoOutputs: string;
  ieNewCanvas: string;
  ieSaveOutputs: string;
  ieSaved: string;
  ieSaveError: string;
  ieLoadError: string;
  ieUndo: string;
  ieRedo: string;
  ieZoomIn: string;
  ieZoomOut: string;
  ieFit: string;
  ieDropHint: string;
  ieMaxSize: string;
  ieToolBrush: string;
  ieToolPencil: string;
  ieToolEraser: string;
  ieToolSmudge: string;
  ieToolFill: string;
  ieToolEyedropper: string;
  ieToolRect: string;
  ieToolEllipse: string;
  ieToolLine: string;
  ieToolText: string;
  ieToolCrop: string;
  ieToolMove: string;
  ieToolSelect: string;
  ieToolLasso: string;
  ieToolSelBrush: string;
  ieToolOutpaint: string;
  ieSelectHint: string;
  ieSelViewMask: string;
  ieSelViewAnts: string;
  ieGenFill: string;
  ieGenWorker: string;
  ieGenFillPrompt: string;
  ieGenFillDone: string;
  ieGenFillFailed: string;
  ieExpand: string;
  ieExpandGen: string;
  ieExpandHint: string;
  ieExpandGenHint: string;
  ieDeselect: string;
  ieFxPreset: string;
  ieFxAmount: string;
  ieCropApply: string;
  ieResizeImage: string;
  ieResizeApply: string;
  ieAspectLock: string;
  ieLongSide: string;
  ieFont: string;
  ieSize: string;
  ieHardness: string;
  ieOpacity: string;
  ieColor: string;
  ieTolerance: string;
  ieStrength: string;
  ieAutoSelect: string;
  ieSample: string;
  ieRatio: string;
  ieRatioFree: string;
  ieStyle: string;
  ieStyleRegular: string;
  ieStyleBold: string;
  ieStyleItalic: string;
  ieStyleBoldItalic: string;
  ieAlign: string;
  ieOutline: string;
  ieContiguous: string;
  ieLayers: string;
  ieLayerNew: string;
  ieLayerDuplicate: string;
  ieLayerMerge: string;
  ieLayerFlatten: string;
  ieLayerDelete: string;
  ieBlend: string;
  ieHide: string;
  ieShow: string;
  ieEdit: string;
  ieRemoveBg: string;
  ieRemoveBgOptFast: string;
  ieRemoveBgOptQuality: string;
  ieRemoveBgFastHint: string;
  ieRemoveBgQualityHint: string;
  ieRemoveBgBusy: string;
  ieRemoveBgFailed: string;
  ieEditTextHint: string;
  delete: string;
  deleting: string;
  useAsInput: string;
  outputsEmptyLib: string;
  previous: string;
  next: string;
  capturing: string;
  setCurrentFrame: string;
  setLastFrame: string;
  useAsRef: string;
  galleryModeLabel: string;
  galleryModeContinuous: string;
  galleryModePaged: string;
  galleryPageSize: string;
  loadMore: string;
  pageOf: string;
  prevPage: string;
  nextPage: string;

  // Settings
  runpodServerless: string;
  apiKey: string;
  apiKeySet: string;
  getApiKey: string;
  endpointId: string;
  detect: string;
  detecting: string;
  noEndpoints: string;
  pickEndpoint: string;
  chatLlm: string;
  service: string;
  openaiCompat: string;
  selectModel: string;
  customModel: string;
  saveKeyHint: string;
  runpodKeyHint: string;
  s3Section: string;
  s3Hint: string;
  s3AccessId: string;
  s3AccessSecret: string;
  s3Volume: string;
  s3Datacenter: string;
  cloudSection: string;
  cloudHint: string;
  cloudBaseUrl: string;
  cloudCleanup: string;
  cloudCleanupOff: string;
  cloudCleanupOutputs: string;
  cloudCleanupAll: string;
  cloudTest: string;
  cloudTesting: string;
  cloudTestOk: string;
  cloudTestFail: string;
  providerSwitch: string;
  modalHint: string;
  modalWorkerUrl: string;
  modalToken: string;
  cloudImportTitle: string;
  cloudImportBtn: string;
  cloudImportDone: string;
  cloudImportEmpty: string;
  cloudImportHint: string;
  civitaiHint: string;
  hfHint: string;
  save: string;
  saving: string;

  // Updates
  updateAvailable: string;
  updateDownload: string;
  updateDownloading: string;
  updateRestart: string;
  updateDetails: string;
  updateCheck: string;
  updateUpToDate: string;
  updateFailed: string;

  // Wildcard textarea / chat
  promptPlaceholder: string;
  browseOptions: string;
  typePlaceholder: string;
  chatEmptyHint: string;
  send: string;

  // Legacy keys kept for ChatDrawer compatibility
  backendUrl: string;
  backendUrlHint: string;
  chatModel: string;
  backendGguf: string;
  backendHf: string;
  model: string;
  maxTokens: string;
  temperature: string;
  enableThinking: string;
  noWorkflowSelected: string;
  welcomeTitle: string;
  welcomeBody: string;
  userInitial: string;
  assistantInitial: string;
  thinking: string;
  placeholder: string;
  addImage: string;
  output: string;
  thinkingStatus: string;
  errorPrefix: string;
  editorNoWorkflowInputSlot: string;
  editorAddedToast: string;
  cardAlreadyInEditor: string;
  cardInEditor: string;
  cardAddToEditor: string;
  cardEditableProject: string;
  libraryEditVideo: string;
  ctxUseAudioInEditor: string;
  editorRestoreFromMeta: string;
  editorAudioAddedToast: string;
  editorOpenNow: string;
  editorAddAllFull: string;
  editorAddCutToTimeline: string;
  editorAddFromOutputs: string;
  editorAddFullToTimeline: string;
  editorAddImageBtn: string;
  editorAddImageToTimeline: string;
  editorAnimatedNoAudioHint: string;
  editorApplyTransitionAll: string;
  editorAudioDisabledGifHint: string;
  editorAudioDuckingLabel: string;
  editorAudioLoopLabel: string;
  editorAudioNoFiles: string;
  editorAudioOffsetLabel: string;
  editorAudioPickOutputs: string;
  editorAudioTrackTitle: string;
  editorAudioUpload: string;
  editorAutosaveBanner: string;
  editorAutosaveRestored: string;
  editorBadgeFade: string;
  editorCancelEditSegment: string;
  editorCaptureCopy: string;
  editorCaptureDownload: string;
  editorCaptureFrame: string;
  editorCaptureSaveFrames: string;
  editorCaptureUseWorkflow: string;
  editorClearTimeline: string;
  editorConfirmAppend: string;
  editorConfirmReplace: string;
  editorConfirmRestoreBody: string;
  editorConfirmRestoreTitle: string;
  editorDestinationRequired: string;
  editorDirBoomerang: string;
  editorDirNormal: string;
  editorDirReverse: string;
  editorDirectionLabel: string;
  editorDownloadFile: string;
  editorDownloadProjectFile: string;
  editorDragToReorder: string;
  editorDuplicateSegment: string;
  editorEditSegmentCut: string;
  editorEffectsBtn: string;
  editorEmptyHint: string;
  editorEmptyTitle: string;
  editorExportBtn: string;
  editorExportProjectFile: string;
  editorExportProjectTip: string;
  editorImportProjectTip: string;
  editorMediaFilterAll: string;
  editorMediaFilterVideos: string;
  editorMediaFilterImages: string;
  editorExportTitle: string;
  editorExportToFolder: string;
  editorFadeInLabel: string;
  editorFadeOutLabel: string;
  editorFilename: string;
  editorFitContain: string;
  editorFitCover: string;
  editorFitLabel: string;
  editorFormatLabel: string;
  editorFrameCopiedToast: string;
  editorFrameCopyFailed: string;
  editorFrameSavedToast: string;
  editorGoToOutputs: string;
  editorHwAccelLabel: string;
  editorHwAuto: string;
  editorHwCpu: string;
  editorImageBadge: string;
  editorImageDurationLabel: string;
  editorImportInvalidFile: string;
  editorImportProjectFile: string;
  editorIncludeAudio: string;
  editorJumpLastFrame: string;
  editorKbNone: string;
  editorKbPanLeft: string;
  editorKbPanRight: string;
  editorKbZoomIn: string;
  editorKbZoomOut: string;
  editorKenBurnsLabel: string;
  editorModeCopy: string;
  editorModeLabel: string;
  editorModeReencode: string;
  editorModeSequencePreview: string;
  editorModeTrimClip: string;
  editorMoveLeft: string;
  editorMoveRight: string;
  editorMuteSegment: string;
  editorNoAudioTrack: string;
  editorNoImagesFound: string;
  editorOpenInOutputs: string;
  editorOpenProject: string;
  editorPickImageTitle: string;
  editorPlaySelection: string;
  editorPreviewReverseNotice: string;
  editorPreviewSequenceBtn: string;
  editorPreviewVolBoostNotice: string;
  editorProjectDeleteConfirm: string;
  editorProjectFileSavedHint: string;
  editorProjectNamePlaceholder: string;
  editorProjectSaved: string;
  editorProjectsAutosaveLabel: string;
  editorProjectsEmptyDrafts: string;
  editorProjectsEmptyOutputs: string;
  editorProjectsMissingBadge: string;
  editorProjectsMissingWarning: string;
  editorProjectsTabDrafts: string;
  editorProjectsTabOutputs: string;
  editorQualityBalanced: string;
  editorQualityCompact: string;
  editorQualityHigh: string;
  editorQualityLabel: string;
  editorRedo: string;
  editorRemoveSource: string;
  editorRenderCancelled: string;
  editorRenderDone: string;
  editorRendering: string;
  editorResetEffects: string;
  editorResetTrim: string;
  editorResolutionAuto: string;
  editorResolutionFirst: string;
  editorResolutionLabel: string;
  editorRevealFile: string;
  editorReverseLimitHint: string;
  editorSaveProject: string;
  editorSaveProjectTitle: string;
  editorSaveToOutputs: string;
  editorSegmentEffectsTitle: string;
  editorSelectedDuration: string;
  editorSequenceLoop: string;
  editorSequenceNext: string;
  editorSequencePrev: string;
  editorSequenceRestart: string;
  editorSequenceSegmentCounter: string;
  editorSetIn: string;
  editorSetOut: string;
  editorSources: string;
  editorSpeedLabel: string;
  editorSplitAtPlayhead: string;
  editorSplitHint: string;
  editorSplitToast: string;
  editorStepBack: string;
  editorStepForward: string;
  editorSubfolder: string;
  editorTextBottom: string;
  editorTextBoxOpacity: string;
  editorTextCenter: string;
  editorTextClear: string;
  editorTextOverlayLabel: string;
  editorTextPlaceholder: string;
  editorTextSize: string;
  editorTextTop: string;
  editorTimelineEmpty: string;
  editorTimelineTitle: string;
  editorTimelineTotal: string;
  editorTitle: string;
  editorTransDissolve: string;
  editorTransFade: string;
  editorTransFadeBlack: string;
  editorTransNone: string;
  editorTransSlideLeft: string;
  editorTransWipeLeft: string;
  editorTransWipeRight: string;
  editorTransitionClamped: string;
  editorTransitionDuration: string;
  editorTransitionLabel: string;
  editorTrimIn: string;
  editorTrimOut: string;
  editorUndo: string;
  editorUpdateSegment: string;
  editorUseVideoInWorkflow: string;
  editorVolumeLabel: string;
  editorWorkflowNoImageSlot: string;
  jobsHistory: string;
  jobsSearch: string;
  loadingMore: string;
}

export const translations: Record<Language, Translations> = {
  en: {
    appName: "ForgeHub",
    tagline: "ComfyUI workflow hub",
    language: "Language",

    execute: "Execute",
    outputsTitle: "Outputs",
    hideOutputs: "Hide outputs",
    showOutputs: "Show outputs",
    outputsHiddenNotice: "Output media hidden",
    filter_all: "All",
    filter_image: "Images",
    filter_video: "Videos",
    filter_audio: "Audio",
    promptAssist: "Prompt assist",
    settings: "Settings",
    library: "Library",
    jobsGenerating: "generating",
    jobsQueued: "queued / cold start",
    jobsDone: "done",
    batchRepeat: "Repeat count (1-500)",
    batchConfirm: "Submit {0} jobs?",
    batchTitle: "Batch execution",
    batchHint: "Submits {0} copies of this job — each with freshly expanded wildcards. Jobs queue on the endpoint and run as workers become free.",
    batchQueue: "Queued {0} · running {1}",
    promptAssistBtn: "Assist",
    hubUpdateAvailable: "Worker update available: {0} → {1}",
    hubUpdateBtn: "Update endpoint",
    hubUpdateConfirm: "Point the endpoint at the Hub release {0}?",
    stop: "Stop",
    loadingWorkflows: "Loading workflows…",
    readerDrop: "Drop your book here to start reading",
    readerParsing: "Parsing book…",
    readerSegments: "segments",
    readerReady: "ready",
    readerChange: "Change book",
    readerVoice: "Voice",
    readerEngine: "Engine",
    readerLanguage: "Language",
    readerGenerating: "generating",
    readerSpeed: "Speed",
    readerPlay: "Play",
    readerPause: "Stop",
    readerDownload: "download audiobook",
    readerFolder: "epub folder",
    outputsEmpty: "Generated media\nappears here",

    searchWorkflows: "Search workflows…",
    yourEndpoints: "ForgeHub Workers",
    endpointMissing: "This workflow needs the \"{0}\" endpoint — it is not deployed yet",
    available: "Available",
    deployFromHub: "Deploy from RunPod Hub",
    noWorkflows: "No workflows in this category.",
    categories: { agent: "Agent", video: "Video", image: "Image", audio: "Audio", other: "Other" },

    secPrompt: "Prompt",
    secEnhancer: "Enhancer (Qwen Forge)",
    secGeneration: "Generation",
    secPost: "Post-processing",
    secParameters: "Parameters",
    enhancerBadge: "prompt goes through Qwen Forge",
    enhancerHint: "Ready-made wildcards (e.g. __qwen21/edit/*__) are already final prompts — leave the enhancer off. Turn it on only when writing your own edit prompt to enrich.",
    wildcardsManager: "Wildcards Manager",
    wildcardsManageBtn: "Manage",
    wildcardsSaveSelection: "Save as wildcard",
    wildcardsSearchPlaceholder: "Search key…",
    wildcardsSearchContent: "Search inside items",
    wildcardsFilterAll: "All",
    wildcardsFilterCustom: "Custom",
    wildcardsFilterOverrides: "Overrides",
    wildcardsFilterGarage: "Garage",
    wildcardsFilterWorkflow: "Workflow",
    wildcardsNew: "New",
    wildcardsImport: "Import",
    wildcardsExport: "Export",
    wildcardsInsertPrompt: "Insert in prompt",
    wildcardsCopyToken: "Copy token",
    wildcardsTokenCopied: "Copied",
    wildcardsCustomizeOverride: "Customize (Override)",
    wildcardsCloneCustom: "Clone",
    wildcardsRestoreDefault: "Restore default",
    wildcardsRename: "Rename",
    wildcardsDelete: "Delete",
    wildcardsModeVisual: "Visual",
    wildcardsModeCode: "Code (YAML/TXT)",
    wildcardsGarageNotice: "Synced from ComfyUI-Garage (read-only). Click Customize to create a safe user override that survives sync updates.",
    wildcardsOverrideNotice: "Overriding Garage default ({0} items). Restoring removes your override and reverts to Garage.",
    wildcardsAddItem: "Add item",
    wildcardsPasteList: "Paste list",
    wildcardsPastePlaceholder: "Paste one entry per line…",
    wildcardsPasteApply: "Add lines",
    wildcardsDeduplicate: "Deduplicate",
    wildcardsSortAZ: "Sort A–Z",
    wildcardsAiGenerate: "AI Generate",
    wildcardsFilterItems: "Filter items…",
    wildcardsUnsaved: "Unsaved changes",
    wildcardsDiscard: "Discard",
    wildcardsSave: "Save",
    wildcardsSaved: "Saved",
    wildcardsPlaygroundTitle: "Live Playground",
    wildcardsPlaygroundTemplate: "Test template",
    wildcardsPlaygroundCount: "Samples",
    wildcardsPlaygroundSeed: "Seed (auto)",
    wildcardsPlaygroundReroll: "Re-roll",
    wildcardsPlaygroundUnresolved: "Unresolved:",
    wildcardsPlaygroundDirtyHint: "Testing saved version — save edits to preview changes",
    wildcardsUsedBy: "Used by",
    wildcardsUsedByNone: "No references found in wildcards or workflows",
    wildcardsNoSelection: "Select a wildcard from the tree or create a new one.",
    wildcardsCreateTitle: "Create new wildcard",
    wildcardsKeyLabel: "Wildcard key (e.g. custom/lighting/neon)",
    wildcardsCreateBtn: "Create",
    wildcardsConfirmDiscard: "Discard unsaved changes?",
    wildcardsConfirmDelete: "Delete user wildcard __{0}__?",
    wildcardsConfirmRestore: "Remove your override for __{0}__ and restore Garage default?",
    wildcardsAiTitle: "AI Wildcard Generator",
    wildcardsAiPromptPlaceholder: "Describe entries to generate (e.g. moody neon night alleys)…",
    wildcardsAiCount: "Count",
    wildcardsAiUseSyntax: "Use {a|b} variation syntax",
    wildcardsAiRun: "Generate",
    wildcardsAiAddSelected: "Add {0} selected",
    wildcardsAiNeedLlm: "Configure an LLM in Settings → Prompt Assist to use AI generation.",
    wildcardsAiOpenSettings: "Open LLM Settings",
    wildcardsImportTitle: "Import / Export Wildcards",
    wildcardsImportChooseFile: "Choose .yaml / .txt file",
    wildcardsImportNamespace: "Target namespace",
    wildcardsImportConflict: "On key conflict",
    wildcardsConflictRename: "Rename (keep both)",
    wildcardsConflictSkip: "Skip existing",
    wildcardsConflictOverwrite: "Overwrite",
    wildcardsImportPrefixYaml: "Prefix YAML keys with target namespace",
    wildcardsImportRun: "Import",
    wildcardsExportScope: "Scope",
    wildcardsExportAllUser: "All custom wildcards",
    wildcardsExportSelectedKey: "Selected key",
    wildcardsExportFormat: "Format",
    wildcardsExportDownload: "Download file",
    wildcardsExpandAll: "Expand all",
    wildcardsCollapseAll: "Collapse all",
    wildcardsFolderToggleHint: "Click or double-click to expand/collapse",
    history: "History",
    historyLoading: "Loading…",
    historyEmpty: "No prompts embedded in outputs yet",
    noPrompt: "(no prompt)",
    promptTrace: "Prompt trace",
    traceFills: "fills after generation",
    traceBody: "Wildcard-expanded and Qwen Forge prompts appear here.",
    uploadVideo: "Upload video",
    changeVideo: "Change",
    uploadAudio: "Upload audio",
    changeAudio: "Change",
    noParams: "No parameters declared in this workflow's .meta.json.",

    selectMultiple: "Select multiple",
    exitSelection: "Exit selection",
    selectAll: "Select all",
    deselectAll: "Deselect all",
    download: "Download",
    downloadZip: "Download as .zip",
    share: "Share",
    shareCopyImage: "Copy image",
    sharePasteHint: "Copied — paste with {key} in the composer",
    sharePostX: "Post on X",
    shareShowInFolder: "Show in folder",
    shareTip: "Drag the thumbnail into a browser to share, or pick an action",
    sizePortrait: "Portrait",
    sizeLandscape: "Landscape",
    cancel: "Cancel",
    close: "Close",
    modeWorkflows: "Workflows",
    modeWildcards: "Wildcards",
    modeEditor: "Editor",
    modeImage: "Image",
    ieOpenImage: "Open image",
    ieBrowseOutputs: "Browse outputs",
    ieNoOutputs: "No images in outputs yet",
    ieNewCanvas: "New canvas",
    ieSaveOutputs: "Save to outputs",
    ieSaved: "Saved to outputs",
    ieSaveError: "Save failed",
    ieLoadError: "Could not load the image",
    ieUndo: "Undo",
    ieRedo: "Redo",
    ieZoomIn: "Zoom in",
    ieZoomOut: "Zoom out",
    ieFit: "Fit to screen",
    ieDropHint: "Drop an image here, or click to open one",
    ieMaxSize: "Max canvas size:",
    ieToolBrush: "Brush (B)",
    ieToolPencil: "Pencil (P)",
    ieToolEraser: "Eraser (E)",
    ieToolSmudge: "Smudge (S)",
    ieToolFill: "Fill (G)",
    ieToolEyedropper: "Eyedropper (I)",
    ieToolRect: "Rectangle (R)",
    ieToolEllipse: "Ellipse (O)",
    ieToolLine: "Line (L)",
    ieToolText: "Text (T)",
    ieToolCrop: "Crop (C)",
    ieToolMove: "Move / select layer (V)",
    ieToolSelect: "Select (M)",
    ieToolLasso: "Lasso select",
    ieToolSelBrush: "Brush select",
    ieToolOutpaint: "Outpaint",
    ieSelectHint: "Drag to select · Shift adds · Alt subtracts · Esc clears",
    ieSelViewMask: "Mask",
    ieSelViewAnts: "Outline",
    ieGenFill: "Generative fill",
    ieGenWorker: "needs the Qwen 2.1 worker deployed",
    ieGenFillPrompt: "Describe… (empty = auto)",
    ieGenFillDone: "Generative fill applied",
    ieGenFillFailed: "Generation failed",
    ieExpand: "Expand",
    ieExpandGen: "Fill",
    ieExpandHint: "Grow the canvas to the target size (new border stays transparent)",
    ieExpandGenHint: "Expand if needed, then generate the new border with the Qwen 2.1 worker",
    ieDeselect: "Deselect",
    ieFxPreset: "Preset…",
    ieFxAmount: "Amount",
    ieCropApply: "Apply crop",
    ieResizeImage: "Resize image",
    ieResizeApply: "Resize",
    ieAspectLock: "Lock aspect ratio",
    ieLongSide: "Long side",
    ieFont: "Font",
    ieSize: "Size",
    ieHardness: "Hardness",
    ieOpacity: "Opacity",
    ieColor: "Color",
    ieTolerance: "Tolerance",
    ieStrength: "Strength",
    ieAutoSelect: "Auto-select",
    ieSample: "Sample",
    ieRatio: "Ratio",
    ieRatioFree: "Free",
    ieStyle: "Style",
    ieStyleRegular: "Regular",
    ieStyleBold: "Bold",
    ieStyleItalic: "Italic",
    ieStyleBoldItalic: "Bold Italic",
    ieAlign: "Align",
    ieOutline: "Outline only",
    ieContiguous: "Contiguous",
    ieLayers: "Layers",
    ieLayerNew: "New layer",
    ieLayerDuplicate: "Duplicate layer",
    ieLayerMerge: "Merge down",
    ieLayerFlatten: "Flatten image",
    ieLayerDelete: "Delete layer",
    ieBlend: "Blend mode",
    ieHide: "Hide layer",
    ieShow: "Show layer",
    ieEdit: "Edit image",
    ieRemoveBg: "AI remove background",
    ieRemoveBgOptFast: "Fast · u2net",
    ieRemoveBgOptQuality: "Quality · BiRefNet",
    ieRemoveBgFastHint: "Local u2net — fast, rough edges",
    ieRemoveBgQualityHint: "Local BiRefNet — better edges (downloads ~500MB on first run)",
    ieRemoveBgBusy: "Removing background…",
    ieRemoveBgFailed: "Background removal failed",
    ieEditTextHint: "Double-click to edit this text",
    delete: "Delete",
    deleting: "Deleting…",
    useAsInput: "Use as input image",
    outputsEmptyLib: "Generated outputs will appear here.",
    previous: "Previous (←)",
    next: "Next (→)",
    capturing: "Capturing…",
    setCurrentFrame: "Set current frame",
    setLastFrame: "Set last frame as reference",
    useAsRef: "Use as reference",
    galleryModeLabel: "Outputs gallery",
    galleryModeContinuous: "Continuous list",
    galleryModePaged: "Paged",
    galleryPageSize: "Items per page",
    loadMore: "Load more ({0} remaining)",
    pageOf: "Page {0} / {1}",
    prevPage: "Prev",
    nextPage: "Next",

    runpodServerless: "RunPod Serverless",
    apiKey: "API Key",
    apiKeySet: "(set — empty = keep)",
    getApiKey: "Get your API key →",
    endpointId: "Endpoint ID",
    detect: "Detect from account",
    detecting: "Detecting…",
    noEndpoints: "No endpoints found on this account",
    pickEndpoint: "— pick an endpoint —",
    chatLlm: "Chat (LLM)",
    service: "Service",
    openaiCompat: "OpenAI-compatible endpoint",
    selectModel: "— select a model —",
    customModel: "Custom (type manually)",
    saveKeyHint: "Save the API key below to list models.",
    runpodKeyHint: "Uses the RunPod API key above — billing is per-token on your RunPod account.",
    civitaiHint: "Needed to download gated LoRAs/models from Civitai — it's appended to download links automatically. Create it in your Civitai account settings.",
    hfHint: "Needed to download gated models from Hugging Face — it's sent with downloads automatically. Create a token in your HF account settings.",
    s3Section: "Output storage (S3)",
    s3Hint: "Needed to download large video outputs — they're offloaded to the endpoint's network volume. Create the credentials in the RunPod console.",
    s3AccessId: "S3 Access ID",
    s3AccessSecret: "S3 Access Secret",
    s3Volume: "Network volume ID",
    s3Datacenter: "Datacenter",
    cloudSection: "Comfy Cloud",
    cloudHint: "Run workflows on Comfy's own cloud (cloud.comfy.org) instead of RunPod. Create an API key in your Comfy account settings.",
    cloudBaseUrl: "API base URL",
    cloudCleanup: "Uploaded media cleanup",
    cloudCleanupOff: "Keep everything",
    cloudCleanupOutputs: "Delete after successful jobs",
    cloudCleanupAll: "Always delete",
    cloudTest: "Test connection",
    cloudTesting: "Testing…",
    cloudTestOk: "Connected — {0}",
    cloudTestFail: "Connection failed",
    providerSwitch: "Execution backend — workflows run here when they support it",
    modalHint: "Run workflows on your own Modal serverless workers. Deploy one per family, then paste each worker's .modal.run URL here.",
    modalWorkerUrl: "worker URL",
    modalToken: "Auth token (optional — FORGE_TOKEN on the worker)",
    cloudImportTitle: "Import from Comfy Cloud",
    cloudImportBtn: "Import",
    cloudImportDone: "Imported",
    cloudImportEmpty: "No workflows found in your Comfy account",
    cloudImportHint: "Imported workflows appear in the sidebar and run on Comfy Cloud.",
    save: "Save",
    saving: "Saving…",
    updateAvailable: "ForgeHub v{0} is available",
    updateDownload: "Download",
    updateDownloading: "Downloading update… {0}%",
    updateRestart: "Restart to update",
    updateDetails: "Changelog",
    updateCheck: "Check for updates",
    updateUpToDate: "v{0} — up to date",
    updateFailed: "Update check failed",

    promptPlaceholder: "Prompt — type __ for wildcards (e.g. __pmp/act*__)",
    browseOptions: "Browse options",
    typePlaceholder: "Write your idea…",
    chatEmptyHint: "Write your idea — Prompt Assist turns it into a prompt you can paste into the workflow.",
    send: "Send",

    backendUrl: "Backend URL",
    backendUrlHint: "Leave empty = same origin (backend-served GUI)",
    chatModel: "Chat model",
    backendGguf: "GGUF (local)",
    backendHf: "HF Transformers",
    model: "Model",
    maxTokens: "Max tokens",
    temperature: "Temperature",
    enableThinking: "Enable thinking",
    noWorkflowSelected: "No workflow selected",
    welcomeTitle: "Hello, I'm ForgeHub",
    welcomeBody: "Select a workflow and tell me what to do. I can tweak parameters and run it on ComfyUI.",
    userInitial: "U",
    assistantInitial: "Q",
    thinking: "Thinking",
    placeholder: "e.g. set steps to 25 and queue the workflow...",
    addImage: "Add image",
    output: "Output",
    thinkingStatus: "Qwen is thinking…",
    errorPrefix: "Error: {0}",
    editorAddAllFull: "Add all to timeline",
    editorAddCutToTimeline: "Add cut to timeline",
    editorAddFromOutputs: "Add Media",
    editorAddFullToTimeline: "Add full clip",
    editorAddImageBtn: "Add Image",
    editorAddImageToTimeline: "Add Image to Sequence",
    editorAnimatedNoAudioHint: "GIF and WebP are silent animated image formats.",
    editorApplyTransitionAll: "Apply to all cuts",
    editorAudioDisabledGifHint: "External audio is disabled for GIF/WebP export.",
    editorAudioDuckingLabel: "Video Audio",
    editorAudioLoopLabel: "Loop audio",
    editorAudioNoFiles: "No audio files found in Outputs.",
    editorAudioOffsetLabel: "Offset (s)",
    editorAudioPickOutputs: "Pick from Outputs",
    editorAudioTrackTitle: "External Audio Track",
    editorAudioUpload: "Upload Audio",
    editorAutosaveBanner: "An autosaved editing session is available ({0} segment(s) · {1}).",
    editorAutosaveRestored: "Restore autosave",
    editorBadgeFade: "Fade",
    editorCancelEditSegment: "Cancel edit",
    editorCaptureCopy: "Copy Frame to Clipboard",
    editorCaptureDownload: "Download PNG",
    editorCaptureFrame: "Capture Frame",
    editorCaptureSaveFrames: "Save PNG to Outputs (frames/)",
    editorCaptureUseWorkflow: "Use as Workflow Input",
    editorClearTimeline: "Clear sequence",
    editorConfirmAppend: "Append to sequence",
    editorConfirmReplace: "Replace current project",
    editorConfirmRestoreBody: "Load '{0}' ({1} segment(s) · {2}) by replacing your current workspace or appending to the existing sequence?",
    editorConfirmRestoreTitle: "Editor already has an active project",
    editorDestinationRequired: "Enable 'Save to Outputs' or 'Download' to export.",
    editorDirBoomerang: "Boomerang",
    editorDirNormal: "Normal",
    editorDirReverse: "Reverse",
    editorDirectionLabel: "Direction",
    editorDownloadFile: "Download file via browser/app",
    editorDownloadProjectFile: "Download .fhproj.json",
    editorDragToReorder: "Drag to reorder",
    editorDuplicateSegment: "Duplicate segment",
    editorEditSegmentCut: "Edit cut",
    editorEffectsBtn: "Speed, Direction & Audio Effects",
    editorEmptyHint: "Select one or more videos in Outputs (multi-select or inspector) to trim and join them here.",
    editorEmptyTitle: "No videos in the editor yet",
    editorExportBtn: "Render & Export",
    editorExportProjectFile: "Export Project",
    editorExportProjectTip: "Save the project structure (clips, trims, effects, audio track, export settings) to a .fhproj.json file — media stays in Outputs; reopen it later with Import Project.",
    editorImportProjectTip: "Load a previously exported .fhproj.json and rebuild the timeline (clips, trims, effects). The videos must still exist in Outputs.",
    editorMediaFilterAll: "All",
    editorMediaFilterVideos: "Videos",
    editorMediaFilterImages: "Images",
    editorExportTitle: "Export Video",
    editorExportToFolder: "Export to folder…",
    editorFadeInLabel: "Fade In",
    editorFadeOutLabel: "Fade Out",
    editorFilename: "Output filename",
    editorFitContain: "Contain (letterbox)",
    editorFitCover: "Cover (center crop)",
    editorFitLabel: "Aspect fit",
    editorFormatLabel: "Format",
    editorFrameCopiedToast: "Frame copied to clipboard",
    editorFrameCopyFailed: "Could not copy frame to clipboard",
    editorFrameSavedToast: "Frame saved to Outputs: {0}",
    editorGoToOutputs: "Browse Outputs",
    editorHwAccelLabel: "Encoder",
    editorHwAuto: "Auto (GPU if available)",
    editorHwCpu: "CPU (libx264)",
    editorImageBadge: "IMG",
    editorImageDurationLabel: "Card Duration (s)",
    editorImportInvalidFile: "Could not import project file: invalid or unsupported .fhproj.json.",
    editorImportProjectFile: "Import Project",
    editorIncludeAudio: "Include audio tracks",
    editorJumpLastFrame: "Jump to last frame (End)",
    editorKbNone: "Static",
    editorKbPanLeft: "Pan Left",
    editorKbPanRight: "Pan Right",
    editorKbZoomIn: "Zoom In",
    editorKbZoomOut: "Zoom Out",
    editorKenBurnsLabel: "Motion (Ken Burns)",
    editorModeCopy: "Fast stream copy (if compatible)",
    editorModeLabel: "Processing mode",
    editorModeReencode: "Normalized (frame-accurate)",
    editorModeSequencePreview: "Preview Assembled",
    editorModeTrimClip: "Trim Clip",
    editorMoveLeft: "Move earlier",
    editorMoveRight: "Move later",
    editorMuteSegment: "Mute audio",
    editorNoAudioTrack: "No audio",
    editorNoImagesFound: "No videos found in Outputs.",
    editorOpenInOutputs: "View in Outputs",
    editorOpenProject: "Open Project",
    editorPickImageTitle: "Add Image Card from Outputs",
    editorPlaySelection: "Loop selection",
    editorPreviewReverseNotice: "Reverse / Boomerang plays forward in preview — applied on render",
    editorPreviewSequenceBtn: "Preview Sequence",
    editorPreviewVolBoostNotice: "Volume >100% boost applied on render",
    editorProjectDeleteConfirm: "Delete saved project '{0}'?",
    editorProjectFileSavedHint: "Project file saved: {0}",
    editorProjectNamePlaceholder: "Project name…",
    editorProjectSaved: "Project saved",
    editorProjectsAutosaveLabel: "Latest Autosave",
    editorProjectsEmptyDrafts: "No saved project drafts yet.",
    editorProjectsEmptyOutputs: "No exported videos with .fhproj.json project files found yet.",
    editorProjectsMissingBadge: "{0} missing clip(s)",
    editorProjectsMissingWarning: "Some original source clips from this project are missing from Outputs and were skipped: {0}",
    editorProjectsTabDrafts: "Saved Drafts ({0})",
    editorProjectsTabOutputs: "Exported Videos (.fhproj.json) ({0})",
    editorQualityBalanced: "Balanced",
    editorQualityCompact: "Compact",
    editorQualityHigh: "High",
    editorQualityLabel: "Quality",
    editorRedo: "Redo (Ctrl+Y)",
    editorRemoveSource: "Remove from sources",
    editorRenderCancelled: "Render cancelled.",
    editorRenderDone: "Video rendered successfully!",
    editorRendering: "Rendering…",
    editorResetEffects: "Reset effects",
    editorResetTrim: "Reset trim",
    editorResolutionAuto: "Auto (max)",
    editorResolutionFirst: "Match first clip",
    editorResolutionLabel: "Resolution",
    editorRevealFile: "Show in folder",
    editorReverseLimitHint: "Max {0}s for Reverse / Boomerang",
    editorSaveProject: "Save Project",
    editorSaveProjectTitle: "Save Video Editor Project",
    editorSaveToOutputs: "Save to Outputs library",
    editorSegmentEffectsTitle: "Segment #{0} Effects",
    editorSelectedDuration: "Selection",
    editorSequenceLoop: "Loop sequence",
    editorSequenceNext: "Next segment",
    editorSequencePrev: "Previous segment",
    editorSequenceRestart: "Restart",
    editorSequenceSegmentCounter: "Segment {0} / {1}",
    editorSetIn: "Set In (I)",
    editorSetOut: "Set Out (O)",
    editorSources: "Selected Clips",
    editorSpeedLabel: "Speed",
    editorSplitAtPlayhead: "Split",
    editorSplitHint: "Split segment at current playhead",
    editorSplitToast: "Split at {0}",
    editorStepBack: "Step back 1 frame (←)",
    editorStepForward: "Step forward 1 frame (→)",
    editorSubfolder: "Outputs subfolder",
    editorTextBottom: "Bottom",
    editorTextBoxOpacity: "Box",
    editorTextCenter: "Center",
    editorTextClear: "Clear text",
    editorTextOverlayLabel: "Text / Caption Overlay",
    editorTextPlaceholder: "Type caption or title text…",
    editorTextSize: "Size",
    editorTextTop: "Top",
    editorTimelineEmpty: "Preview a clip above, mark In / Out points (optional), and add segments to build your video.",
    editorTimelineTitle: "Join Sequence",
    editorTimelineTotal: "{0} segment(s) · Total {1}",
    editorTitle: "Video Editor",
    editorTransDissolve: "Dissolve",
    editorTransFade: "Crossfade",
    editorTransFadeBlack: "Fade Black",
    editorTransNone: "Cut (None)",
    editorTransSlideLeft: "Slide Left",
    editorTransWipeLeft: "Wipe Left",
    editorTransWipeRight: "Wipe Right",
    editorTransitionClamped: "Effective duration clamped to {0}s",
    editorTransitionDuration: "Duration",
    editorTransitionLabel: "Transition",
    editorTrimIn: "In",
    editorTrimOut: "Out",
    editorUndo: "Undo (Ctrl+Z)",
    editorUpdateSegment: "Update segment",
    editorUseVideoInWorkflow: "Use in Workflow",
    editorVolumeLabel: "Volume",
    editorWorkflowNoImageSlot: "Active workflow has no image input slot",
    jobsHistory: "Job history",
    jobsSearch: "Search prompt, model or error…",
    loadingMore: "Loading…",

    editorNoWorkflowInputSlot: "The active workflow has no compatible input slot for this media.",
    editorAddedToast: "Added {0} video(s) to Video Editor",
    cardAlreadyInEditor: "Already in Video Editor",
    cardInEditor: "In Editor",
    cardAddToEditor: "Add to Video Editor",
    cardEditableProject: "Editable .fhproj.json project",
    libraryEditVideo: "Cut / Edit video",
    ctxUseAudioInEditor: "Use as Audio Track in Editor",
    editorRestoreFromMeta: "Restore Project in Editor",
    editorAudioAddedToast: "Audio track set in Video Editor: {0}",
    editorOpenNow: "Open Editor",

  },

  it: {
    appName: "ForgeHub",
    tagline: "Hub per workflow ComfyUI",
    language: "Lingua",

    execute: "Genera",
    outputsTitle: "Output",
    hideOutputs: "Nascondi output",
    showOutputs: "Mostra output",
    outputsHiddenNotice: "Media output nascosti",
    filter_all: "Tutti",
    filter_image: "Immagini",
    filter_video: "Video",
    filter_audio: "Audio",
    promptAssist: "Assist prompt",
    settings: "Impostazioni",
    library: "Libreria",
    jobsGenerating: "in generazione",
    jobsQueued: "in coda / cold start",
    jobsDone: "completato",
    batchRepeat: "Ripetizioni (1-500)",
    batchConfirm: "Inviare {0} job?",
    batchTitle: "Esecuzione batch",
    batchHint: "Invia {0} copie di questo job — ognuna con wildcard ri-espanse. I job finiscono in coda sull'endpoint e girano appena un worker si libera.",
    batchQueue: "In coda {0} · in corso {1}",
    promptAssistBtn: "Assisti",
    hubUpdateAvailable: "Aggiornamento worker disponibile: {0} → {1}",
    hubUpdateBtn: "Aggiorna endpoint",
    hubUpdateConfirm: "Puntare l'endpoint alla release Hub {0}?",
    stop: "Stop",
    loadingWorkflows: "Caricamento workflow…",
    readerDrop: "Trascina qui il tuo libro e inizia ad ascoltare",
    readerParsing: "Analisi del libro…",
    readerSegments: "segmenti",
    readerReady: "pronti",
    readerChange: "Cambia libro",
    readerVoice: "Voce",
    readerEngine: "Motore",
    readerLanguage: "Lingua",
    readerGenerating: "in generazione",
    readerSpeed: "Velocità",
    readerPlay: "Ascolta",
    readerPause: "Ferma",
    readerDownload: "scarica audiolibro",
    readerFolder: "cartella epub",
    outputsEmpty: "I media generati\nappaiono qui",

    searchWorkflows: "Cerca workflow…",
    yourEndpoints: "ForgeHub Workers",
    endpointMissing: "Questo workflow richiede l'endpoint \"{0}\" — non è ancora deployato",
    available: "Disponibili",
    deployFromHub: "Deploy dal RunPod Hub",
    noWorkflows: "Nessun workflow in questa categoria.",
    categories: { agent: "Agent", video: "Video", image: "Immagine", audio: "Audio", other: "Altro" },

    secPrompt: "Prompt",
    secEnhancer: "Enhancer (Qwen Forge)",
    secGeneration: "Generazione",
    secPost: "Post-processing",
    secParameters: "Parametri",
    enhancerBadge: "il prompt passa da Qwen Forge",
    enhancerHint: "I wildcard pronti (es. __qwen21/edit/*__) sono già prompt finali — lascia l'enhancer off. Attivalo solo se scrivi un prompt di edit tuo da arricchire.",
    wildcardsManager: "Gestione Wildcard",
    wildcardsManageBtn: "Gestisci",
    wildcardsSaveSelection: "Salva come wildcard",
    wildcardsSearchPlaceholder: "Cerca chiave…",
    wildcardsSearchContent: "Cerca nei valori",
    wildcardsFilterAll: "Tutte",
    wildcardsFilterCustom: "Custom",
    wildcardsFilterOverrides: "Override",
    wildcardsFilterGarage: "Garage",
    wildcardsFilterWorkflow: "Workflow",
    wildcardsNew: "Nuova",
    wildcardsImport: "Importa",
    wildcardsExport: "Esporta",
    wildcardsInsertPrompt: "Inserisci nel prompt",
    wildcardsCopyToken: "Copia token",
    wildcardsTokenCopied: "Copiato",
    wildcardsCustomizeOverride: "Personalizza (Override)",
    wildcardsCloneCustom: "Clona",
    wildcardsRestoreDefault: "Ripristina default",
    wildcardsRename: "Rinomina",
    wildcardsDelete: "Elimina",
    wildcardsModeVisual: "Visuale",
    wildcardsModeCode: "Codice (YAML/TXT)",
    wildcardsGarageNotice: "Sincronizzata da ComfyUI-Garage (sola lettura). Clicca Personalizza per creare un override utente sicuro.",
    wildcardsOverrideNotice: "Override del default Garage ({0} voci). Ripristinando torni alla versione Garage.",
    wildcardsAddItem: "Aggiungi voce",
    wildcardsPasteList: "Incolla lista",
    wildcardsPastePlaceholder: "Incolla una voce per riga…",
    wildcardsPasteApply: "Aggiungi righe",
    wildcardsDeduplicate: "Deduplica",
    wildcardsSortAZ: "Ordina A–Z",
    wildcardsAiGenerate: "Genera con IA",
    wildcardsFilterItems: "Filtra voci…",
    wildcardsUnsaved: "Modifiche non salvate",
    wildcardsDiscard: "Scarta",
    wildcardsSave: "Salva",
    wildcardsSaved: "Salvato",
    wildcardsPlaygroundTitle: "Playground Live",
    wildcardsPlaygroundTemplate: "Template di test",
    wildcardsPlaygroundCount: "Campioni",
    wildcardsPlaygroundSeed: "Seed (auto)",
    wildcardsPlaygroundReroll: "Estrai",
    wildcardsPlaygroundUnresolved: "Non risolti:",
    wildcardsPlaygroundDirtyHint: "Test della versione salvata — salva per vedere le modifiche",
    wildcardsUsedBy: "Usata da",
    wildcardsUsedByNone: "Nessun riferimento trovato",
    wildcardsNoSelection: "Seleziona una wildcard dall'albero o creane una nuova.",
    wildcardsCreateTitle: "Crea nuova wildcard",
    wildcardsKeyLabel: "Chiave wildcard (es. custom/lighting/neon)",
    wildcardsCreateBtn: "Crea",
    wildcardsConfirmDiscard: "Scartare le modifiche non salvate?",
    wildcardsConfirmDelete: "Eliminare la wildcard utente __{0}__?",
    wildcardsConfirmRestore: "Rimuovere l'override per __{0}__ e ripristinare Garage?",
    wildcardsAiTitle: "Generatore IA Wildcard",
    wildcardsAiPromptPlaceholder: "Descrivi le voci da generare (es. vicoli neon piovosi)…",
    wildcardsAiCount: "Quantità",
    wildcardsAiUseSyntax: "Usa sintassi {a|b}",
    wildcardsAiRun: "Genera",
    wildcardsAiAddSelected: "Aggiungi {0} selezionate",
    wildcardsAiNeedLlm: "Configura un LLM in Impostazioni → Prompt Assist per usare la generazione IA.",
    wildcardsAiOpenSettings: "Apri Impostazioni LLM",
    wildcardsImportTitle: "Importa / Esporta Wildcard",
    wildcardsImportChooseFile: "Scegli file .yaml / .txt",
    wildcardsImportNamespace: "Namespace destinazione",
    wildcardsImportConflict: "In caso di conflitto",
    wildcardsConflictRename: "Rinomina (mantieni entrambi)",
    wildcardsConflictSkip: "Salta esistenti",
    wildcardsConflictOverwrite: "Sovrascrivi",
    wildcardsImportPrefixYaml: "Prefissa le chiavi YAML con il namespace",
    wildcardsImportRun: "Importa",
    wildcardsExportScope: "Ambito",
    wildcardsExportAllUser: "Tutte le wildcard utente",
    wildcardsExportSelectedKey: "Chiave selezionata",
    wildcardsExportFormat: "Formato",
    wildcardsExportDownload: "Scarica file",
    wildcardsExpandAll: "Espandi tutto",
    wildcardsCollapseAll: "Comprimi tutto",
    wildcardsFolderToggleHint: "Clic o doppio clic per espandere/comprimere",
    history: "Cronologia",
    historyLoading: "Caricamento…",
    historyEmpty: "Nessun prompt salvato negli output",
    noPrompt: "(nessun prompt)",
    promptTrace: "Traccia prompt",
    traceFills: "si popola a fine generazione",
    traceBody: "Qui compaiono il prompt espanso (wildcard) e quello finale Qwen Forge.",
    uploadVideo: "Carica video",
    changeVideo: "Cambia",
    uploadAudio: "Carica audio",
    changeAudio: "Cambia",
    noParams: "Nessun parametro dichiarato nel .meta.json di questo workflow.",

    selectMultiple: "Selezione multipla",
    exitSelection: "Esci dalla selezione",
    selectAll: "Seleziona tutto",
    deselectAll: "Deseleziona tutto",
    download: "Scarica",
    share: "Condividi",
    shareCopyImage: "Copia immagine",
    sharePasteHint: "Copiata — incolla con {key} nel post",
    sharePostX: "Pubblica su X",
    shareShowInFolder: "Mostra nella cartella",
    shareTip: "Trascina la miniatura nel browser per condividere, o scegli un'azione",
    sizePortrait: "Verticale",
    sizeLandscape: "Orizzontale",
    downloadZip: "Scarica come .zip",
    cancel: "Annulla",
    close: "Chiudi",
    modeWorkflows: "Workflow",
    modeWildcards: "Wildcard",
    modeEditor: "Editor",
    modeImage: "Immagine",
    ieOpenImage: "Apri immagine",
    ieBrowseOutputs: "Sfoglia outputs",
    ieNoOutputs: "Nessuna immagine negli outputs",
    ieNewCanvas: "Nuova tela",
    ieSaveOutputs: "Salva negli output",
    ieSaved: "Salvato negli output",
    ieSaveError: "Salvataggio non riuscito",
    ieLoadError: "Impossibile caricare l'immagine",
    ieUndo: "Annulla",
    ieRedo: "Ripeti",
    ieZoomIn: "Zoom avanti",
    ieZoomOut: "Zoom indietro",
    ieFit: "Adatta allo schermo",
    ieDropHint: "Trascina qui un'immagine, o clicca per aprirne una",
    ieMaxSize: "Dimensione max tela:",
    ieToolBrush: "Pennello (B)",
    ieToolPencil: "Matita (P)",
    ieToolEraser: "Gomma (E)",
    ieToolSmudge: "Sfumino (S)",
    ieToolFill: "Riempimento (G)",
    ieToolEyedropper: "Contagocce (I)",
    ieToolRect: "Rettangolo (R)",
    ieToolEllipse: "Ellisse (O)",
    ieToolLine: "Linea (L)",
    ieToolText: "Testo (T)",
    ieToolCrop: "Ritaglia (C)",
    ieToolMove: "Sposta / seleziona livello (V)",
    ieToolSelect: "Selezione (M)",
    ieToolLasso: "Lazo",
    ieToolSelBrush: "Selezione a pennello",
    ieToolOutpaint: "Outpaint",
    ieSelectHint: "Trascina · Shift aggiunge · Alt sottrae · Esc annulla",
    ieSelViewMask: "Maschera",
    ieSelViewAnts: "Trattini",
    ieGenFill: "Riempimento generativo",
    ieGenWorker: "richiede il worker Qwen 2.1 deployato",
    ieGenFillPrompt: "Descrivi… (vuoto = automatico)",
    ieGenFillDone: "Riempimento generativo applicato",
    ieGenFillFailed: "Generazione non riuscita",
    ieExpand: "Espandi",
    ieExpandGen: "Riempi",
    ieExpandHint: "Allarga la tavola alla risoluzione target (il bordo resta trasparente)",
    ieExpandGenHint: "Espandi se serve, poi genera il nuovo bordo col worker Qwen 2.1",
    ieDeselect: "Deseleziona",
    ieFxPreset: "Preset…",
    ieFxAmount: "Intensità",
    ieCropApply: "Applica ritaglio",
    ieResizeImage: "Ridimensiona immagine",
    ieResizeApply: "Ridimensiona",
    ieAspectLock: "Mantieni proporzioni",
    ieLongSide: "Lato lungo",
    ieFont: "Carattere",
    ieSize: "Dimensione",
    ieHardness: "Durezza",
    ieOpacity: "Opacità",
    ieColor: "Colore",
    ieTolerance: "Tolleranza",
    ieStrength: "Intensità",
    ieAutoSelect: "Selezione automatica",
    ieSample: "Campione",
    ieRatio: "Rapporto",
    ieRatioFree: "Libero",
    ieStyle: "Stile",
    ieStyleRegular: "Normale",
    ieStyleBold: "Grassetto",
    ieStyleItalic: "Corsivo",
    ieStyleBoldItalic: "Grassetto corsivo",
    ieAlign: "Allineamento",
    ieOutline: "Solo contorno",
    ieContiguous: "Contiguo",
    ieLayers: "Livelli",
    ieLayerNew: "Nuovo livello",
    ieLayerDuplicate: "Duplica livello",
    ieLayerMerge: "Unisci giù",
    ieLayerFlatten: "Appiattisci immagine",
    ieLayerDelete: "Elimina livello",
    ieBlend: "Fusione",
    ieHide: "Nascondi livello",
    ieShow: "Mostra livello",
    ieEdit: "Modifica immagine",
    ieRemoveBg: "Rimuovi sfondo con AI",
    ieRemoveBgOptFast: "Rapido · u2net",
    ieRemoveBgOptQuality: "Qualità · BiRefNet",
    ieRemoveBgFastHint: "u2net locale — veloce, bordi grezzi",
    ieRemoveBgQualityHint: "BiRefNet locale — bordi migliori (scarica ~500MB al primo uso)",
    ieRemoveBgBusy: "Rimozione sfondo…",
    ieRemoveBgFailed: "Rimozione sfondo non riuscita",
    ieEditTextHint: "Doppio click per modificare questo testo",
    delete: "Elimina",
    deleting: "Eliminazione…",
    useAsInput: "Usa come immagine di input",
    outputsEmptyLib: "Gli output generati appariranno qui.",
    previous: "Precedente (←)",
    next: "Successivo (→)",
    capturing: "Cattura…",
    setCurrentFrame: "Usa frame corrente",
    setLastFrame: "Usa ultimo frame come riferimento",
    useAsRef: "Usa come riferimento",
    galleryModeLabel: "Galleria output",
    galleryModeContinuous: "Lista continua",
    galleryModePaged: "Paginata",
    galleryPageSize: "Elementi per pagina",
    loadMore: "Carica altri ({0} rimanenti)",
    pageOf: "Pagina {0} / {1}",
    prevPage: "Prec",
    nextPage: "Succ",

    runpodServerless: "RunPod Serverless",
    apiKey: "API Key",
    apiKeySet: "(impostata — vuoto = mantieni)",
    getApiKey: "Ottieni la tua API key →",
    endpointId: "Endpoint ID",
    detect: "Rileva dall'account",
    detecting: "Rilevamento…",
    noEndpoints: "Nessun endpoint trovato su questo account",
    pickEndpoint: "— scegli un endpoint —",
    chatLlm: "Chat (LLM)",
    service: "Servizio",
    openaiCompat: "Endpoint OpenAI-compatible",
    selectModel: "— scegli un modello —",
    customModel: "Custom (scrivi a mano)",
    saveKeyHint: "Salva la API key qui sotto per elencare i modelli.",
    runpodKeyHint: "Usa la API key RunPod qui sopra — il billing è per-token sul tuo account RunPod.",
    civitaiHint: "Serve per scaricare LoRA/modelli gated da Civitai — viene aggiunta in automatico ai link di download. La crei nelle impostazioni del tuo account Civitai.",
    hfHint: "Serve per scaricare modelli gated da Hugging Face — viene inviata in automatico con i download. La crei tra i token delle impostazioni del tuo account HF.",
    s3Section: "Storage output (S3)",
    s3Hint: "Serve per scaricare i video grandi — vengono caricati sul network volume dell'endpoint. Le credenziali si creano nella console RunPod.",
    s3AccessId: "S3 Access ID",
    s3AccessSecret: "S3 Access Secret",
    s3Volume: "Network volume ID",
    s3Datacenter: "Datacenter",
    cloudSection: "Comfy Cloud",
    cloudHint: "Esegui i workflow sul cloud di Comfy (cloud.comfy.org) invece che su RunPod. La API key si crea nelle impostazioni del tuo account Comfy.",
    cloudBaseUrl: "URL base API",
    cloudCleanup: "Pulizia media caricati",
    cloudCleanupOff: "Non cancellare nulla",
    cloudCleanupOutputs: "Cancella dopo i job riusciti",
    cloudCleanupAll: "Cancella sempre",
    cloudTest: "Testa connessione",
    cloudTesting: "Test…",
    cloudTestOk: "Connesso — {0}",
    cloudTestFail: "Connessione fallita",
    providerSwitch: "Backend di esecuzione — i workflow girano qui quando lo supportano",
    modalHint: "Esegui i workflow sui tuoi worker serverless su Modal. Deploya un worker per famiglia e incolla qui il suo URL .modal.run.",
    modalWorkerUrl: "URL worker",
    modalToken: "Token auth (opzionale — FORGE_TOKEN sul worker)",
    cloudImportTitle: "Importa da Comfy Cloud",
    cloudImportBtn: "Importa",
    cloudImportDone: "Importato",
    cloudImportEmpty: "Nessun workflow nel tuo account Comfy",
    cloudImportHint: "I workflow importati compaiono nella sidebar ed girano su Comfy Cloud.",
    save: "Salva",
    saving: "Salvataggio…",
    updateAvailable: "ForgeHub v{0} disponibile",
    updateDownload: "Aggiorna",
    updateDownloading: "Scaricamento aggiornamento… {0}%",
    updateRestart: "Riavvia per aggiornare",
    updateDetails: "Novità",
    updateCheck: "Controlla aggiornamenti",
    updateUpToDate: "v{0} — aggiornato",
    updateFailed: "Controllo aggiornamenti fallito",

    promptPlaceholder: "Prompt — scrivi __ per le wildcard (es. __pmp/act*__)",
    browseOptions: "Sfoglia opzioni",
    typePlaceholder: "Scrivi la tua idea…",
    chatEmptyHint: "Scrivi la tua idea — il Prompt Assist la trasforma in un prompt da incollare nel workflow.",
    send: "Invia",

    backendUrl: "URL backend",
    backendUrlHint: "Lascia vuoto = stessa origine (GUI servita dal backend)",
    chatModel: "Modello chat",
    backendGguf: "GGUF (locale)",
    backendHf: "HF Transformers",
    model: "Modello",
    maxTokens: "Max tokens",
    temperature: "Temperature",
    enableThinking: "Abilita thinking",
    noWorkflowSelected: "Nessun workflow selezionato",
    welcomeTitle: "Ciao, sono ForgeHub",
    welcomeBody: "Seleziona un workflow e scrivimi in italiano. Posso modificare parametri e avviare l'esecuzione su ComfyUI.",
    userInitial: "U",
    assistantInitial: "Q",
    thinking: "Pensiero",
    placeholder: "Es: imposta 25 step e avvia il workflow...",
    addImage: "Aggiungi immagine",
    output: "Output",
    thinkingStatus: "Qwen sta pensando…",
    errorPrefix: "Errore: {0}",
    editorAddAllFull: "Aggiungi tutto alla timeline",
    editorAddCutToTimeline: "Aggiungi taglio alla timeline",
    editorAddFromOutputs: "Aggiungi Media",
    editorAddFullToTimeline: "Aggiungi intero",
    editorAddImageBtn: "Aggiungi Immagine",
    editorAddImageToTimeline: "Aggiungi Immagine alla Sequenza",
    editorAnimatedNoAudioHint: "GIF e WebP sono immagini animate senza audio.",
    editorApplyTransitionAll: "Applica a tutti i tagli",
    editorAudioDisabledGifHint: "L'audio esterno è disabilitato per GIF/WebP.",
    editorAudioDuckingLabel: "Audio Video",
    editorAudioLoopLabel: "Loop audio",
    editorAudioNoFiles: "Nessun file audio trovato in Output.",
    editorAudioOffsetLabel: "Ritardo (s)",
    editorAudioPickOutputs: "Scegli da Output",
    editorAudioTrackTitle: "Traccia Audio Esterna",
    editorAudioUpload: "Carica Audio",
    editorAutosaveBanner: "È disponibile una sessione salvata automaticamente ({0} segmento/i · {1}).",
    editorAutosaveRestored: "Ripristina salvataggio automatico",
    editorBadgeFade: "Fade",
    editorCancelEditSegment: "Annulla modifica",
    editorCaptureCopy: "Copia Frame negli Appunti",
    editorCaptureDownload: "Scarica PNG",
    editorCaptureFrame: "Cattura Frame",
    editorCaptureSaveFrames: "Salva PNG in Output (frames/)",
    editorCaptureUseWorkflow: "Usa come Input nel Workflow",
    editorClearTimeline: "Svuota sequenza",
    editorConfirmAppend: "Accoda alla sequenza",
    editorConfirmReplace: "Sostituisci progetto attuale",
    editorConfirmRestoreBody: "Caricare '{0}' ({1} segmento/i · {2}) sostituendo il progetto attuale o accodandolo alla sequenza?",
    editorConfirmRestoreTitle: "L'Editor ha già un progetto aperto",
    editorDestinationRequired: "Attiva 'Salva in Output' o 'Scarica' per esportare.",
    editorDirBoomerang: "Boomerang",
    editorDirNormal: "Normale",
    editorDirReverse: "Invertito",
    editorDirectionLabel: "Direzione",
    editorDownloadFile: "Scarica file dal browser/app",
    editorDownloadProjectFile: "Scarica .fhproj.json",
    editorDragToReorder: "Trascina per riordinare",
    editorDuplicateSegment: "Duplica segmento",
    editorEditSegmentCut: "Modifica taglio",
    editorEffectsBtn: "Velocità, Direzione & Audio",
    editorEmptyHint: "Seleziona uno o più video in Output (selezione multipla o ispettore) per tagliarli e unirli qui.",
    editorEmptyTitle: "Nessun video nell'editor",
    editorExportBtn: "Elabora ed Esporta",
    editorExportProjectFile: "Esporta Progetto",
    editorExportProjectTip: "Salva la struttura del progetto (clip, tagli, effetti, traccia audio, impostazioni export) in un file .fhproj.json — i media restano in Output; riaprilo dopo con Importa Progetto.",
    editorImportProjectTip: "Carica un file .fhproj.json esportato in precedenza e ricostruisce la timeline (clip, tagli, effetti). I video devono essere ancora presenti in Output.",
    editorMediaFilterAll: "Tutti",
    editorMediaFilterVideos: "Video",
    editorMediaFilterImages: "Immagini",
    editorExportTitle: "Esporta Video",
    editorExportToFolder: "Esporta in cartella…",
    editorFadeInLabel: "Fade In",
    editorFadeOutLabel: "Fade Out",
    editorFilename: "Nome file di output",
    editorFitContain: "Adatta (bande nere)",
    editorFitCover: "Riempi (ritaglio centrale)",
    editorFitLabel: "Adattamento proporzioni",
    editorFormatLabel: "Formato",
    editorFrameCopiedToast: "Frame copiato negli appunti",
    editorFrameCopyFailed: "Impossibile copiare il frame negli appunti",
    editorFrameSavedToast: "Frame salvato in Output: {0}",
    editorGoToOutputs: "Sfoglia Output",
    editorHwAccelLabel: "Encoder",
    editorHwAuto: "Auto (GPU se disponibile)",
    editorHwCpu: "CPU (libx264)",
    editorImageBadge: "IMG",
    editorImageDurationLabel: "Durata Scheda (s)",
    editorImportInvalidFile: "Impossibile importare il file: .fhproj.json non valido.",
    editorImportProjectFile: "Importa Progetto",
    editorIncludeAudio: "Includi tracce audio",
    editorJumpLastFrame: "Vai all'ultimo fotogramma (Fine)",
    editorKbNone: "Statica",
    editorKbPanLeft: "Pan Sinistra",
    editorKbPanRight: "Pan Destra",
    editorKbZoomIn: "Zoom Avanti",
    editorKbZoomOut: "Zoom Indietro",
    editorKenBurnsLabel: "Movimento (Ken Burns)",
    editorModeCopy: "Copia diretta veloce (se compatibile)",
    editorModeLabel: "Modalità di elaborazione",
    editorModeReencode: "Normalizzato (preciso al frame)",
    editorModeSequencePreview: "Anteprima Montaggio",
    editorModeTrimClip: "Taglia Clip",
    editorMoveLeft: "Sposta prima",
    editorMoveRight: "Sposta dopo",
    editorMuteSegment: "Silenzia audio",
    editorNoAudioTrack: "Senza audio",
    editorNoImagesFound: "Nessun video trovato in Output.",
    editorOpenInOutputs: "Vedi in Output",
    editorOpenProject: "Apri Progetto",
    editorPickImageTitle: "Aggiungi Scheda Immagine da Output",
    editorPlaySelection: "Loop selezione",
    editorPreviewReverseNotice: "Invertito / Boomerang riprodotto in avanti nell'anteprima — applicato al render",
    editorPreviewSequenceBtn: "Anteprima Sequenza",
    editorPreviewVolBoostNotice: "Amplificazione volume >100% applicata al render",
    editorProjectDeleteConfirm: "Eliminare il progetto salvato '{0}'?",
    editorProjectFileSavedHint: "File progetto salvato: {0}",
    editorProjectNamePlaceholder: "Nome progetto…",
    editorProjectSaved: "Progetto salvato",
    editorProjectsAutosaveLabel: "Ultimo salvataggio automatico",
    editorProjectsEmptyDrafts: "Nessuna bozza salvata.",
    editorProjectsEmptyOutputs: "Nessun video esportato con file .fhproj.json trovato.",
    editorProjectsMissingBadge: "{0} clip mancante/i",
    editorProjectsMissingWarning: "Alcune clip originali di questo progetto non sono più in Output e sono state saltate: {0}",
    editorProjectsTabDrafts: "Bozze salvate ({0})",
    editorProjectsTabOutputs: "Video esportati (.fhproj.json) ({0})",
    editorQualityBalanced: "Bilanciata",
    editorQualityCompact: "Compatta",
    editorQualityHigh: "Alta",
    editorQualityLabel: "Qualità",
    editorRedo: "Ripeti (Ctrl+Y)",
    editorRemoveSource: "Rimuovi dalle sorgenti",
    editorRenderCancelled: "Elaborazione annullata.",
    editorRenderDone: "Video elaborato con successo!",
    editorRendering: "Elaborazione…",
    editorResetEffects: "Ripristina effetti",
    editorResetTrim: "Ripristina taglio",
    editorResolutionAuto: "Auto (massima)",
    editorResolutionFirst: "Come la prima clip",
    editorResolutionLabel: "Risoluzione",
    editorRevealFile: "Mostra nella cartella",
    editorReverseLimitHint: "Max {0}s per Invertito / Boomerang",
    editorSaveProject: "Salva Progetto",
    editorSaveProjectTitle: "Salva progetto Editor Video",
    editorSaveToOutputs: "Salva nella libreria Output",
    editorSegmentEffectsTitle: "Effetti Segmento #{0}",
    editorSelectedDuration: "Selezione",
    editorSequenceLoop: "Loop sequenza",
    editorSequenceNext: "Segmento successivo",
    editorSequencePrev: "Segmento precedente",
    editorSequenceRestart: "Ricomincia",
    editorSequenceSegmentCounter: "Segmento {0} / {1}",
    editorSetIn: "Imposta Inizio (I)",
    editorSetOut: "Imposta Fine (O)",
    editorSources: "Clip selezionate",
    editorSpeedLabel: "Velocità",
    editorSplitAtPlayhead: "Dividi",
    editorSplitHint: "Dividi segmento al cursore attuale",
    editorSplitToast: "Diviso a {0}",
    editorStepBack: "Indietro 1 fotogramma (←)",
    editorStepForward: "Avanti 1 fotogramma (→)",
    editorSubfolder: "Sottocartella Output",
    editorTextBottom: "Basso",
    editorTextBoxOpacity: "Sfondo",
    editorTextCenter: "Centro",
    editorTextClear: "Cancella testo",
    editorTextOverlayLabel: "Testo / Sottotitolo",
    editorTextPlaceholder: "Inserisci testo o titolo…",
    editorTextSize: "Dim.",
    editorTextTop: "Alto",
    editorTimelineEmpty: "Guarda l'anteprima sopra, imposta Inizio / Fine (opzionale) e aggiungi i segmenti.",
    editorTimelineTitle: "Sequenza di unione",
    editorTimelineTotal: "{0} segmento/i · Totale {1}",
    editorTitle: "Editor Video",
    editorTransDissolve: "Dissolvi",
    editorTransFade: "Crossfade",
    editorTransFadeBlack: "Dissolvenza Nero",
    editorTransNone: "Taglio (Nessuna)",
    editorTransSlideLeft: "Scorri Sinistra",
    editorTransWipeLeft: "Tendina Sinistra",
    editorTransWipeRight: "Tendina Destra",
    editorTransitionClamped: "Durata effettiva limitata a {0}s",
    editorTransitionDuration: "Durata",
    editorTransitionLabel: "Transizione",
    editorTrimIn: "Inizio",
    editorTrimOut: "Fine",
    editorUndo: "Annulla (Ctrl+Z)",
    editorUpdateSegment: "Aggiorna segmento",
    editorUseVideoInWorkflow: "Usa nel Workflow",
    editorVolumeLabel: "Volume",
    editorWorkflowNoImageSlot: "Il workflow attivo non ha uno slot immagine",
    jobsHistory: "Cronologia job",
    jobsSearch: "Cerca prompt, modello o errore…",
    loadingMore: "Caricamento…",

    editorNoWorkflowInputSlot: "Il workflow attivo non ha uno slot di input compatibile per questo file.",
    editorAddedToast: "Aggiunti {0} video all'Editor Video",
    cardAlreadyInEditor: "Già nell'Editor Video",
    cardInEditor: "Nell'Editor",
    cardAddToEditor: "Aggiungi all'Editor Video",
    cardEditableProject: "Progetto .fhproj.json modificabile",
    libraryEditVideo: "Taglia / Modifica video",
    ctxUseAudioInEditor: "Usa come Traccia Audio nell'Editor",
    editorRestoreFromMeta: "Ripristina progetto nell'Editor",
    editorAudioAddedToast: "Traccia audio impostata nell'Editor: {0}",
    editorOpenNow: "Apri Editor",

  },

  es: {
    appName: "ForgeHub",
    tagline: "Hub de workflows ComfyUI",
    language: "Idioma",

    execute: "Generar",
    outputsTitle: "Salidas",
    hideOutputs: "Ocultar salidas",
    showOutputs: "Mostrar salidas",
    outputsHiddenNotice: "Medios de salida ocultos",
    filter_all: "Todo",
    filter_image: "Imágenes",
    filter_video: "Vídeos",
    filter_audio: "Audio",
    promptAssist: "Asistente de prompt",
    settings: "Ajustes",
    library: "Biblioteca",
    jobsGenerating: "generando",
    jobsQueued: "en cola / cold start",
    jobsDone: "completado",
    batchRepeat: "Repeticiones (1-500)",
    batchConfirm: "¿Enviar {0} trabajos?",
    batchTitle: "Ejecución por lotes",
    batchHint: "Envía {0} copias de este trabajo — cada una con wildcards recién expandidos. Los trabajos quedan en cola en el endpoint y se ejecutan cuando hay un worker libre.",
    batchQueue: "En cola {0} · en curso {1}",
    promptAssistBtn: "Asistir",
    hubUpdateAvailable: "Actualización del worker disponible: {0} → {1}",
    hubUpdateBtn: "Actualizar endpoint",
    hubUpdateConfirm: "¿Apuntar el endpoint a la release Hub {0}?",
    stop: "Detener",
    loadingWorkflows: "Cargando workflows…",
    readerDrop: "Suelta tu libro aquí para empezar a escuchar",
    readerParsing: "Analizando libro…",
    readerSegments: "segmentos",
    readerReady: "listos",
    readerChange: "Cambiar libro",
    readerVoice: "Voz",
    readerEngine: "Motor",
    readerLanguage: "Idioma",
    readerGenerating: "generando",
    readerSpeed: "Velocidad",
    readerPlay: "Escuchar",
    readerPause: "Parar",
    readerDownload: "descargar audiolibro",
    readerFolder: "carpeta epub",
    outputsEmpty: "Los medios generados\naparecen aquí",

    searchWorkflows: "Buscar workflows…",
    yourEndpoints: "ForgeHub Workers",
    endpointMissing: "Este workflow necesita el endpoint \"{0}\" — aún no está desplegado",
    available: "Disponibles",
    deployFromHub: "Desplegar desde RunPod Hub",
    noWorkflows: "No hay workflows en esta categoría.",
    categories: { agent: "Agente", video: "Vídeo", image: "Imagen", audio: "Audio", other: "Otro" },

    secPrompt: "Prompt",
    secEnhancer: "Enhancer (Qwen Forge)",
    secGeneration: "Generación",
    secPost: "Post-procesado",
    secParameters: "Parámetros",
    enhancerBadge: "el prompt pasa por Qwen Forge",
    enhancerHint: "Los wildcards listos (p. ej. __qwen21/edit/*__) ya son prompts finales — deja el enhancer apagado. Actívalo solo si escribes tu propio prompt de edición.",
    wildcardsManager: "Gestor de Wildcards",
    wildcardsManageBtn: "Gestionar",
    wildcardsSaveSelection: "Guardar como wildcard",
    wildcardsSearchPlaceholder: "Buscar clave…",
    wildcardsSearchContent: "Buscar en valores",
    wildcardsFilterAll: "Todas",
    wildcardsFilterCustom: "Propias",
    wildcardsFilterOverrides: "Overrides",
    wildcardsFilterGarage: "Garage",
    wildcardsFilterWorkflow: "Workflow",
    wildcardsNew: "Nueva",
    wildcardsImport: "Importar",
    wildcardsExport: "Exportar",
    wildcardsInsertPrompt: "Insertar en prompt",
    wildcardsCopyToken: "Copiar token",
    wildcardsTokenCopied: "Copiado",
    wildcardsCustomizeOverride: "Personalizar (Override)",
    wildcardsCloneCustom: "Clonar",
    wildcardsRestoreDefault: "Restaurar Garage",
    wildcardsRename: "Renombrar",
    wildcardsDelete: "Eliminar",
    wildcardsModeVisual: "Visual",
    wildcardsModeCode: "Código (YAML/TXT)",
    wildcardsGarageNotice: "Sincronizada desde ComfyUI-Garage (solo lectura). Pulsa Personalizar para crear un override seguro.",
    wildcardsOverrideNotice: "Sobrescribiendo Garage ({0} elementos). Restaurar elimina tu override y vuelve al valor de Garage.",
    wildcardsAddItem: "Añadir elemento",
    wildcardsPasteList: "Pegar lista",
    wildcardsPastePlaceholder: "Pega un elemento por línea…",
    wildcardsPasteApply: "Añadir líneas",
    wildcardsDeduplicate: "Deduplicar",
    wildcardsSortAZ: "Ordenar A–Z",
    wildcardsAiGenerate: "Generar con IA",
    wildcardsFilterItems: "Filtrar elementos…",
    wildcardsUnsaved: "Cambios sin guardar",
    wildcardsDiscard: "Descartar",
    wildcardsSave: "Guardar",
    wildcardsSaved: "Guardado",
    wildcardsPlaygroundTitle: "Playground en vivo",
    wildcardsPlaygroundTemplate: "Plantilla de prueba",
    wildcardsPlaygroundCount: "Muestras",
    wildcardsPlaygroundSeed: "Seed (auto)",
    wildcardsPlaygroundReroll: "Probar",
    wildcardsPlaygroundUnresolved: "Sin resolver:",
    wildcardsPlaygroundDirtyHint: "Probando versión guardada — guarda los cambios para previsualizarlos",
    wildcardsUsedBy: "Usado por",
    wildcardsUsedByNone: "Sin referencias encontradas",
    wildcardsNoSelection: "Selecciona un wildcard del árbol o crea uno nuevo.",
    wildcardsCreateTitle: "Crear nuevo wildcard",
    wildcardsKeyLabel: "Clave del wildcard (ej. custom/lighting/neon)",
    wildcardsCreateBtn: "Crear",
    wildcardsConfirmDiscard: "¿Descartar cambios sin guardar?",
    wildcardsConfirmDelete: "¿Eliminar wildcard propio __{0}__?",
    wildcardsConfirmRestore: "¿Eliminar tu override de __{0}__ y restaurar Garage?",
    wildcardsAiTitle: "Generador IA de Wildcards",
    wildcardsAiPromptPlaceholder: "Describe qué entradas generar (ej. callejones neón nocturnos)…",
    wildcardsAiCount: "Cantidad",
    wildcardsAiUseSyntax: "Usar sintaxis {a|b}",
    wildcardsAiRun: "Generar",
    wildcardsAiAddSelected: "Añadir {0} seleccionados",
    wildcardsAiNeedLlm: "Configura un LLM en Ajustes → Prompt Assist para usar la generación por IA.",
    wildcardsAiOpenSettings: "Abrir Ajustes LLM",
    wildcardsImportTitle: "Importar / Exportar Wildcards",
    wildcardsImportChooseFile: "Elegir archivo .yaml / .txt",
    wildcardsImportNamespace: "Namespace destino",
    wildcardsImportConflict: "En conflicto de clave",
    wildcardsConflictRename: "Renombrar (mantener ambos)",
    wildcardsConflictSkip: "Omitir existentes",
    wildcardsConflictOverwrite: "Sobrescribir",
    wildcardsImportPrefixYaml: "Prefijar claves YAML con el namespace",
    wildcardsImportRun: "Importar",
    wildcardsExportScope: "Alcance",
    wildcardsExportAllUser: "Todos los wildcards propios",
    wildcardsExportSelectedKey: "Clave seleccionada",
    wildcardsExportFormat: "Formato",
    wildcardsExportDownload: "Descargar archivo",
    wildcardsExpandAll: "Expandir todo",
    wildcardsCollapseAll: "Contraer todo",
    wildcardsFolderToggleHint: "Clic o doble clic para expandir/contraer",
    history: "Historial",
    historyLoading: "Cargando…",
    historyEmpty: "No hay prompts guardados en las salidas",
    noPrompt: "(sin prompt)",
    promptTrace: "Traza del prompt",
    traceFills: "se rellena al terminar",
    traceBody: "Aquí aparecen el prompt expandido (wildcards) y el final de Qwen Forge.",
    uploadVideo: "Subir vídeo",
    changeVideo: "Cambiar",
    uploadAudio: "Subir audio",
    changeAudio: "Cambiar",
    noParams: "No hay parámetros declarados en el .meta.json de este workflow.",

    selectMultiple: "Selección múltiple",
    exitSelection: "Salir de la selección",
    selectAll: "Seleccionar todo",
    deselectAll: "Deseleccionar todo",
    download: "Descargar",
    share: "Compartir",
    shareCopyImage: "Copiar imagen",
    sharePasteHint: "Copiada — pega con {key} en el post",
    sharePostX: "Publicar en X",
    shareShowInFolder: "Mostrar en la carpeta",
    shareTip: "Arrastra la miniatura al navegador para compartir, o elige una acción",
    sizePortrait: "Vertical",
    sizeLandscape: "Horizontal",
    downloadZip: "Descargar como .zip",
    cancel: "Cancelar",
    close: "Cerrar",
    modeWorkflows: "Flujos",
    modeWildcards: "Wildcards",
    modeEditor: "Editor",
    modeImage: "Imagen",
    ieOpenImage: "Abrir imagen",
    ieBrowseOutputs: "Explorar outputs",
    ieNoOutputs: "No hay imágenes en outputs",
    ieNewCanvas: "Nuevo lienzo",
    ieSaveOutputs: "Guardar en salidas",
    ieSaved: "Guardado en salidas",
    ieSaveError: "Error al guardar",
    ieLoadError: "No se pudo cargar la imagen",
    ieUndo: "Deshacer",
    ieRedo: "Rehacer",
    ieZoomIn: "Acercar",
    ieZoomOut: "Alejar",
    ieFit: "Ajustar a la pantalla",
    ieDropHint: "Suelta una imagen aquí, o haz clic para abrir una",
    ieMaxSize: "Tamaño máx. del lienzo:",
    ieToolBrush: "Pincel (B)",
    ieToolPencil: "Lápiz (P)",
    ieToolEraser: "Borrador (E)",
    ieToolSmudge: "Dedo (S)",
    ieToolFill: "Relleno (G)",
    ieToolEyedropper: "Cuentagotas (I)",
    ieToolRect: "Rectángulo (R)",
    ieToolEllipse: "Elipse (O)",
    ieToolLine: "Línea (L)",
    ieToolText: "Texto (T)",
    ieToolCrop: "Recortar (C)",
    ieToolMove: "Mover / seleccionar capa (V)",
    ieToolSelect: "Selección (M)",
    ieToolLasso: "Lazo",
    ieToolSelBrush: "Selección con pincel",
    ieToolOutpaint: "Outpaint",
    ieSelectHint: "Arrastra · Shift añade · Alt quita · Esc borra",
    ieSelViewMask: "Máscara",
    ieSelViewAnts: "Contorno",
    ieGenFill: "Relleno generativo",
    ieGenWorker: "requiere el worker Qwen 2.1 desplegado",
    ieGenFillPrompt: "Describe… (vacío = automático)",
    ieGenFillDone: "Relleno generativo aplicado",
    ieGenFillFailed: "Generación fallida",
    ieExpand: "Expandir",
    ieExpandGen: "Rellenar",
    ieExpandHint: "Amplía el lienzo al tamaño objetivo (el borde queda transparente)",
    ieExpandGenHint: "Expande si hace falta y genera el nuevo borde con el worker Qwen 2.1",
    ieDeselect: "Deseleccionar",
    ieFxPreset: "Preset…",
    ieFxAmount: "Intensidad",
    ieCropApply: "Aplicar recorte",
    ieResizeImage: "Redimensionar imagen",
    ieResizeApply: "Redimensionar",
    ieAspectLock: "Bloquear proporción",
    ieLongSide: "Lado largo",
    ieFont: "Fuente",
    ieSize: "Tamaño",
    ieHardness: "Dureza",
    ieOpacity: "Opacidad",
    ieColor: "Color",
    ieTolerance: "Tolerancia",
    ieStrength: "Intensidad",
    ieAutoSelect: "Selección automática",
    ieSample: "Muestra",
    ieRatio: "Relación",
    ieRatioFree: "Libre",
    ieStyle: "Estilo",
    ieStyleRegular: "Normal",
    ieStyleBold: "Negrita",
    ieStyleItalic: "Cursiva",
    ieStyleBoldItalic: "Negrita cursiva",
    ieAlign: "Alineación",
    ieOutline: "Solo contorno",
    ieContiguous: "Contiguo",
    ieLayers: "Capas",
    ieLayerNew: "Nueva capa",
    ieLayerDuplicate: "Duplicar capa",
    ieLayerMerge: "Combinar hacia abajo",
    ieLayerFlatten: "Aplanar imagen",
    ieLayerDelete: "Eliminar capa",
    ieBlend: "Fusión",
    ieHide: "Ocultar capa",
    ieShow: "Mostrar capa",
    ieEdit: "Editar imagen",
    ieRemoveBg: "Quitar fondo con IA",
    ieRemoveBgOptFast: "Rápido · u2net",
    ieRemoveBgOptQuality: "Calidad · BiRefNet",
    ieRemoveBgFastHint: "u2net local — rápido, bordes toscos",
    ieRemoveBgQualityHint: "BiRefNet local — mejores bordes (descarga ~500MB la primera vez)",
    ieRemoveBgBusy: "Quitando el fondo…",
    ieRemoveBgFailed: "No se pudo quitar el fondo",
    ieEditTextHint: "Doble clic para editar este texto",
    delete: "Eliminar",
    deleting: "Eliminando…",
    useAsInput: "Usar como imagen de entrada",
    outputsEmptyLib: "Las salidas generadas aparecerán aquí.",
    previous: "Anterior (←)",
    next: "Siguiente (→)",
    capturing: "Capturando…",
    setCurrentFrame: "Usar fotograma actual",
    setLastFrame: "Usar último fotograma como referencia",
    useAsRef: "Usar como referencia",
    galleryModeLabel: "Galería de salidas",
    galleryModeContinuous: "Lista continua",
    galleryModePaged: "Paginada",
    galleryPageSize: "Elementos por página",
    loadMore: "Cargar más ({0} restantes)",
    pageOf: "Página {0} / {1}",
    prevPage: "Ant",
    nextPage: "Sig",

    runpodServerless: "RunPod Serverless",
    apiKey: "API Key",
    apiKeySet: "(guardada — vacío = mantener)",
    getApiKey: "Obtén tu API key →",
    endpointId: "Endpoint ID",
    detect: "Detectar desde la cuenta",
    detecting: "Detectando…",
    noEndpoints: "No se encontraron endpoints en esta cuenta",
    pickEndpoint: "— elige un endpoint —",
    chatLlm: "Chat (LLM)",
    service: "Servicio",
    openaiCompat: "Endpoint compatible con OpenAI",
    selectModel: "— elige un modelo —",
    customModel: "Personalizado (escríbelo)",
    saveKeyHint: "Guarda la API key abajo para listar los modelos.",
    runpodKeyHint: "Usa la API key de RunPod de arriba — el cobro es por token en tu cuenta RunPod.",
    civitaiHint: "Necesaria para descargar LoRA/modelos gated de Civitai — se añade automáticamente a los enlaces de descarga. Créala en los ajustes de tu cuenta de Civitai.",
    hfHint: "Necesaria para descargar modelos gated de Hugging Face — se envía automáticamente con las descargas. Créala en los tokens de ajustes de tu cuenta de HF.",
    s3Section: "Almacenamiento de salida (S3)",
    s3Hint: "Necesario para descargar salidas de video grandes — se suben al network volume del endpoint. Crea las credenciales en la consola de RunPod.",
    s3AccessId: "S3 Access ID",
    s3AccessSecret: "S3 Access Secret",
    s3Volume: "Network volume ID",
    s3Datacenter: "Datacenter",
    cloudSection: "Comfy Cloud",
    cloudHint: "Ejecuta workflows en la nube de Comfy (cloud.comfy.org) en vez de RunPod. Crea la API key en los ajustes de tu cuenta Comfy.",
    cloudBaseUrl: "URL base de la API",
    cloudCleanup: "Limpieza de medios subidos",
    cloudCleanupOff: "No borrar nada",
    cloudCleanupOutputs: "Borrar tras trabajos correctos",
    cloudCleanupAll: "Borrar siempre",
    cloudTest: "Probar conexión",
    cloudTesting: "Probando…",
    cloudTestOk: "Conectado — {0}",
    cloudTestFail: "Conexión fallida",
    providerSwitch: "Backend de ejecución — los workflows corren aquí cuando lo soportan",
    modalHint: "Ejecuta workflows en tus propios workers serverless en Modal. Despliega uno por familia y pega aquí su URL .modal.run.",
    modalWorkerUrl: "URL del worker",
    modalToken: "Token de auth (opcional — FORGE_TOKEN en el worker)",
    cloudImportTitle: "Importar de Comfy Cloud",
    cloudImportBtn: "Importar",
    cloudImportDone: "Importado",
    cloudImportEmpty: "No hay workflows en tu cuenta de Comfy",
    cloudImportHint: "Los workflows importados aparecen en la barra lateral y se ejecutan en Comfy Cloud.",
    save: "Guardar",
    saving: "Guardando…",
    updateAvailable: "ForgeHub v{0} disponible",
    updateDownload: "Actualizar",
    updateDownloading: "Descargando actualización… {0}%",
    updateRestart: "Reiniciar para actualizar",
    updateDetails: "Novedades",
    updateCheck: "Buscar actualizaciones",
    updateUpToDate: "v{0} — actualizado",
    updateFailed: "Error al buscar actualizaciones",

    promptPlaceholder: "Prompt — escribe __ para wildcards (ej. __pmp/act*__)",
    browseOptions: "Ver opciones",
    typePlaceholder: "Escribe tu idea…",
    chatEmptyHint: "Escribe tu idea — el Prompt Assist la convierte en un prompt que puedes pegar en el workflow.",
    send: "Enviar",

    backendUrl: "URL del backend",
    backendUrlHint: "Vacío = mismo origen (GUI servida por el backend)",
    chatModel: "Modelo de chat",
    backendGguf: "GGUF (local)",
    backendHf: "HF Transformers",
    model: "Modelo",
    maxTokens: "Max tokens",
    temperature: "Temperatura",
    enableThinking: "Activar thinking",
    noWorkflowSelected: "Ningún workflow seleccionado",
    welcomeTitle: "Hola, soy ForgeHub",
    welcomeBody: "Selecciona un workflow y dime qué hacer. Puedo ajustar parámetros y ejecutarlo en ComfyUI.",
    userInitial: "U",
    assistantInitial: "Q",
    thinking: "Pensando",
    placeholder: "ej. pon 25 steps y lanza el workflow...",
    addImage: "Añadir imagen",
    output: "Salida",
    thinkingStatus: "Qwen está pensando…",
    errorPrefix: "Error: {0}",
    editorAddAllFull: "Añadir todos a la línea",
    editorAddCutToTimeline: "Añadir corte a la secuencia",
    editorAddFromOutputs: "Añadir medios",
    editorAddFullToTimeline: "Añadir completo",
    editorAddImageBtn: "Añadir Imagen",
    editorAddImageToTimeline: "Añadir Imagen a la Secuencia",
    editorAnimatedNoAudioHint: "GIF y WebP son formatos animados sin audio.",
    editorApplyTransitionAll: "Aplicar a todos los cortes",
    editorAudioDisabledGifHint: "El audio externo está desactivado para GIF/WebP.",
    editorAudioDuckingLabel: "Audio Video",
    editorAudioLoopLabel: "Repetir audio",
    editorAudioNoFiles: "No se encontraron archivos de audio en Salidas.",
    editorAudioOffsetLabel: "Inicio (s)",
    editorAudioPickOutputs: "Elegir de Salidas",
    editorAudioTrackTitle: "Pista de Audio Externa",
    editorAudioUpload: "Subir Audio",
    editorAutosaveBanner: "Hay una sesión autoguardada disponible ({0} segmento(s) · {1}).",
    editorAutosaveRestored: "Restaurar autoguardado",
    editorBadgeFade: "Fade",
    editorCancelEditSegment: "Cancelar edición",
    editorCaptureCopy: "Copiar Frame al Portapapeles",
    editorCaptureDownload: "Descargar PNG",
    editorCaptureFrame: "Capturar Frame",
    editorCaptureSaveFrames: "Guardar PNG en Salidas (frames/)",
    editorCaptureUseWorkflow: "Usar como Entrada del Workflow",
    editorClearTimeline: "Limpiar secuencia",
    editorConfirmAppend: "Añadir a la secuencia",
    editorConfirmReplace: "Reemplazar proyecto actual",
    editorConfirmRestoreBody: "¿Cargar '{0}' ({1} segmento(s) · {2}) reemplazando el proyecto actual o añadiéndolo a la secuencia?",
    editorConfirmRestoreTitle: "El Editor ya tiene un proyecto abierto",
    editorDestinationRequired: "Activa 'Guardar en Salidas' o 'Descargar' para exportar.",
    editorDirBoomerang: "Boomerang",
    editorDirNormal: "Normal",
    editorDirReverse: "Reversa",
    editorDirectionLabel: "Dirección",
    editorDownloadFile: "Descargar desde app/navegador",
    editorDownloadProjectFile: "Descargar .fhproj.json",
    editorDragToReorder: "Arrastra para reordenar",
    editorDuplicateSegment: "Duplicar segmento",
    editorEditSegmentCut: "Editar corte",
    editorEffectsBtn: "Velocidad, Dirección y Audio",
    editorEmptyHint: "Selecciona uno o más videos en Salidas (selección múltiple o inspector) para recortarlos y unirlos aquí.",
    editorEmptyTitle: "No hay videos en el editor",
    editorExportBtn: "Procesar y Exportar",
    editorExportProjectFile: "Exportar proyecto",
    editorExportProjectTip: "Guarda la estructura del proyecto (clips, cortes, efectos, pista de audio, ajustes de exportación) en un archivo .fhproj.json — los medios quedan en Salidas; reábrela luego con Importar proyecto.",
    editorImportProjectTip: "Carga un archivo .fhproj.json exportado antes y reconstruye la línea de tiempo (clips, cortes, efectos). Los vídeos deben seguir existiendo en Salidas.",
    editorMediaFilterAll: "Todos",
    editorMediaFilterVideos: "Vídeos",
    editorMediaFilterImages: "Imágenes",
    editorExportTitle: "Exportar Video",
    editorExportToFolder: "Exportar a carpeta…",
    editorFadeInLabel: "Fade In",
    editorFadeOutLabel: "Fade Out",
    editorFilename: "Nombre del archivo",
    editorFitContain: "Ajustar (barras negras)",
    editorFitCover: "Rellenar (recorte central)",
    editorFitLabel: "Ajuste de proporción",
    editorFormatLabel: "Formato",
    editorFrameCopiedToast: "Frame copiado al portapapeles",
    editorFrameCopyFailed: "No se pudo copiar el frame al portapapeles",
    editorFrameSavedToast: "Frame guardado en Salidas: {0}",
    editorGoToOutputs: "Explorar Salidas",
    editorHwAccelLabel: "Codificador",
    editorHwAuto: "Auto (GPU si disponible)",
    editorHwCpu: "CPU (libx264)",
    editorImageBadge: "IMG",
    editorImageDurationLabel: "Duración (s)",
    editorImportInvalidFile: "No se pudo importar el proyecto: archivo .fhproj.json no válido.",
    editorImportProjectFile: "Importar proyecto",
    editorIncludeAudio: "Incluir pistas de audio",
    editorJumpLastFrame: "Ir al último fotograma (Fin)",
    editorKbNone: "Estática",
    editorKbPanLeft: "Paneo Izquierda",
    editorKbPanRight: "Paneo Derecha",
    editorKbZoomIn: "Acercar (Zoom In)",
    editorKbZoomOut: "Alejar (Zoom Out)",
    editorKenBurnsLabel: "Movimiento (Ken Burns)",
    editorModeCopy: "Copia directa rápida (si es compatible)",
    editorModeLabel: "Modo de procesamiento",
    editorModeReencode: "Normalizado (preciso al cuadro)",
    editorModeSequencePreview: "Vista Previa Montada",
    editorModeTrimClip: "Recortar Clip",
    editorMoveLeft: "Mover antes",
    editorMoveRight: "Mover después",
    editorMuteSegment: "Silenciar audio",
    editorNoAudioTrack: "Sin audio",
    editorNoImagesFound: "No se encontraron vídeos en Salidas.",
    editorOpenInOutputs: "Ver en Salidas",
    editorOpenProject: "Abrir Proyecto",
    editorPickImageTitle: "Añadir Tarjeta de Imagen desde Salidas",
    editorPlaySelection: "Repetir selección",
    editorPreviewReverseNotice: "Reversa / Boomerang se reproduce hacia adelante en la vista previa — se aplica al renderizar",
    editorPreviewSequenceBtn: "Previsualizar Secuencia",
    editorPreviewVolBoostNotice: "Aumento de volumen >100% aplicado al renderizar",
    editorProjectDeleteConfirm: "¿Eliminar el proyecto guardado '{0}'?",
    editorProjectFileSavedHint: "Archivo de proyecto guardado: {0}",
    editorProjectNamePlaceholder: "Nombre del proyecto…",
    editorProjectSaved: "Proyecto guardado",
    editorProjectsAutosaveLabel: "Último autoguardado",
    editorProjectsEmptyDrafts: "No hay borradores guardados todavía.",
    editorProjectsEmptyOutputs: "No se encontraron videos exportados con archivo .fhproj.json.",
    editorProjectsMissingBadge: "{0} clip(s) faltante(s)",
    editorProjectsMissingWarning: "Faltan algunos clips originales de este proyecto en Salidas y se omitieron: {0}",
    editorProjectsTabDrafts: "Borradores guardados ({0})",
    editorProjectsTabOutputs: "Videos exportados (.fhproj.json) ({0})",
    editorQualityBalanced: "Equilibrada",
    editorQualityCompact: "Compacta",
    editorQualityHigh: "Alta",
    editorQualityLabel: "Calidad",
    editorRedo: "Rehacer (Ctrl+Y)",
    editorRemoveSource: "Quitar de fuentes",
    editorRenderCancelled: "Procesamiento cancelado.",
    editorRenderDone: "¡Video procesado con éxito!",
    editorRendering: "Procesando…",
    editorResetEffects: "Restablecer efectos",
    editorResetTrim: "Restablecer corte",
    editorResolutionAuto: "Auto (máxima)",
    editorResolutionFirst: "Igual al primer clip",
    editorResolutionLabel: "Resolución",
    editorRevealFile: "Mostrar en carpeta",
    editorReverseLimitHint: "Máx. {0}s para Reversa / Boomerang",
    editorSaveProject: "Guardar Proyecto",
    editorSaveProjectTitle: "Guardar proyecto del Editor",
    editorSaveToOutputs: "Guardar en Salidas",
    editorSegmentEffectsTitle: "Efectos del Segmento #{0}",
    editorSelectedDuration: "Selección",
    editorSequenceLoop: "Repetir secuencia",
    editorSequenceNext: "Segmento siguiente",
    editorSequencePrev: "Segmento anterior",
    editorSequenceRestart: "Reiniciar",
    editorSequenceSegmentCounter: "Segmento {0} / {1}",
    editorSetIn: "Marcar Inicio (I)",
    editorSetOut: "Marcar Fin (O)",
    editorSources: "Clips seleccionados",
    editorSpeedLabel: "Velocidad",
    editorSplitAtPlayhead: "Dividir",
    editorSplitHint: "Dividir segmento en el cabezal actual",
    editorSplitToast: "Dividido en {0}",
    editorStepBack: "Retroceder 1 cuadro (←)",
    editorStepForward: "Avanzar 1 cuadro (→)",
    editorSubfolder: "Subcarpeta en Salidas",
    editorTextBottom: "Abajo",
    editorTextBoxOpacity: "Fondo",
    editorTextCenter: "Centro",
    editorTextClear: "Borrar texto",
    editorTextOverlayLabel: "Texto / Subtítulo",
    editorTextPlaceholder: "Escribe el subtítulo o título…",
    editorTextSize: "Tamaño",
    editorTextTop: "Arriba",
    editorTimelineEmpty: "Previsualiza un clip arriba, marca Inicio / Fin (opcional) y añade segmentos.",
    editorTimelineTitle: "Secuencia de unión",
    editorTimelineTotal: "{0} segmento(s) · Total {1}",
    editorTitle: "Editor de Video",
    editorTransDissolve: "Disolver",
    editorTransFade: "Crossfade",
    editorTransFadeBlack: "Fundido a Negro",
    editorTransNone: "Corte (Ninguna)",
    editorTransSlideLeft: "Deslizar Izquierda",
    editorTransWipeLeft: "Barrido Izquierda",
    editorTransWipeRight: "Barrido Derecha",
    editorTransitionClamped: "Duración efectiva ajustada a {0}s",
    editorTransitionDuration: "Duración",
    editorTransitionLabel: "Transición",
    editorTrimIn: "Inicio",
    editorTrimOut: "Fin",
    editorUndo: "Deshacer (Ctrl+Z)",
    editorUpdateSegment: "Actualizar segmento",
    editorUseVideoInWorkflow: "Usar en Workflow",
    editorVolumeLabel: "Volumen",
    editorWorkflowNoImageSlot: "El workflow activo no tiene entrada de imagen",
    jobsHistory: "Historial de trabajos",
    jobsSearch: "Buscar prompt, modelo o error…",
    loadingMore: "Cargando…",

    editorNoWorkflowInputSlot: "El workflow activo no tiene una entrada compatible para este archivo.",
    editorAddedToast: "Añadidos {0} vídeo(s) al Editor de Vídeo",
    cardAlreadyInEditor: "Ya en el Editor de Vídeo",
    cardInEditor: "En el Editor",
    cardAddToEditor: "Añadir al Editor de Vídeo",
    cardEditableProject: "Proyecto .fhproj.json editable",
    libraryEditVideo: "Cortar / Editar video",
    ctxUseAudioInEditor: "Usar como Pista de Audio en Editor",
    editorRestoreFromMeta: "Restaurar proyecto en el Editor",
    editorAudioAddedToast: "Pista de audio aplicada en el Editor: {0}",
    editorOpenNow: "Abrir Editor",

  },
};

export function format(template: string, ...args: unknown[]): string {
  return template.replace(/\{(\d+)\}/g, (_, index) => String(args[Number(index)] ?? ""));
}

interface LangCtx {
  lang: Language;
  setLang: (l: Language) => void;
}

export const LangContext = createContext<LangCtx>({ lang: "en", setLang: () => {} });

export const useLang = () => useContext(LangContext);
export const useT = (): Translations => translations[useLang().lang] ?? translations.en;
