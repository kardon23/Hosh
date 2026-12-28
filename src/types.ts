export type ModelCategory =
  | 'general'
  | 'coding'
  | 'image'
  | 'video'
  | 'music'
  | 'audio'
  | 'translation';

export interface CategoryMeta {
  id: ModelCategory;
  title: string;
  subtitle: string;
  useCases: string[];
}

export interface GgufFileInfo {
  filename: string;
  size: number;
  sizeFormatted: string;
  quantization: string;
  qualityNote: string;
  ramRequired: string;
  downloadUrl: string;
}

export interface CatalogModel {
  id: string;
  modelName: string;
  category: ModelCategory;
  powerRank: number;
  powerScore: number;
  tierLabel: 'پرچمدار و قدرتمند' | 'متعادل و پیشنهادی' | 'سبک و سریع';
  speedRating: 'سریع' | 'متعادل' | 'سنگین';
  minRamGb: number;
  purposeSummary: string;
  exactCapabilities: string[];
  detailedDescription: string;
  pros: string[];
  cons: string[];
  bestFor: string[];
  downloads: number;
  likes?: number;
  lastModified?: string;
  repoId?: string;
  isRemote?: boolean;
  architecture?: string;
  contextLength?: number;
  tags: string[];
  ggufFiles: GgufFileInfo[];
  multimodalSpecId?: string;
}

export interface HardwareCompatibility {
  level: 'compatible' | 'tight' | 'heavy_warning';
  badgeText: string;
  detailText: string;
  estimatedRamGb?: number;
  ramPressurePercent?: number;
  isBestFit?: boolean;
}

export interface DownloadedModel {
  id: string;
  name: string;
  category: ModelCategory;
  purposeSummary: string;
  exactCapabilities?: string[];
  filename: string;
  filePath: string;
  fileSize: number;
  fileSizeFormatted: string;
  quantization: string;
  ramRequired: string;
  downloadDate: string;
  isActive: boolean;
  isLoaded: boolean;
  verifiedGguf: boolean;
  ggufVersion?: number;
  status: 'ready' | 'downloading' | 'paused' | 'error';
  progress: number;
  downloadSpeed?: string;
  downloadUrl?: string;
  storageLocation?: 'app_internal' | 'local_file';
  runtimeBackend?: 'android_jni' | 'web_wasm';
  errorMessage?: string;
}

export type AttachmentKind = 'image' | 'audio' | 'video' | 'pdf' | 'docx' | 'text';

export interface ChatAttachment {
  id: string;
  kind: AttachmentKind;
  name: string;
  mimeType: string;
  sizeBytes: number;
  sizeFormatted?: string;
  filePath?: string;
  previewUrl?: string;
  dataBase64?: string;
  extractedText?: string;
  transcript?: string;
  width?: number;
  height?: number;
  durationSec?: number;
  processingStatus?: 'ready' | 'error' | 'processing';
  errorMessage?: string;
}

export interface SubtitleSegment {
  startSec: number;
  endSec: number;
  text: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp: number;
  tokensPerSec?: number;
  modelUsed?: string;
  attachments?: ChatAttachment[];
  ttsAudioUrl?: string;
  ttsModelUsed?: string;
}

export interface ChatSession {
  id: string;
  title: string;
  updatedAt: number;
  messages: ChatMessage[];
}

export interface GeneratedImageItem {
  id: string;
  prompt: string;
  negativePrompt?: string;
  aspectRatio?: string;
  width: number;
  height: number;
  steps: number;
  cfgScale?: number;
  seed: number;
  imageUrl: string;
  dataUrl?: string;
  filePath?: string;
  modelUsed: string;
  generationTimeSec?: number;
  timestamp: number;
  source?: 'generated' | 'imported';
}

export interface GeneratedVideoItem {
  id: string;
  prompt: string;
  width: number;
  height: number;
  durationSec: number;
  fps: number;
  motionStyle: string;
  videoUrl?: string;
  filePath?: string;
  posterUrl?: string;
  frames?: string[];
  modelUsed: string;
  timestamp: number;
  source?: 'generated' | 'imported';
}

export interface AudioStudioItem {
  id: string;
  mode: 'music' | 'tts' | 'stt';
  title: string;
  text: string;
  voiceLabel: string;
  language?: string;
  durationSec: number;
  audioUrl?: string;
  filePath?: string;
  waveform?: number[];
  subtitles?: SubtitleSegment[];
  modelUsed: string;
  timestamp: number;
  source?: 'generated' | 'recorded' | 'imported';
}

export interface MediaGalleryItem {
  id: string;
  kind: 'audio' | 'video' | 'image';
  title: string;
  subtitle: string;
  src: string;
  posterUrl?: string;
  frames?: string[];
  waveform?: number[];
  durationSec?: number;
  modelUsed: string;
  timestamp: number;
}

export interface EngineSettings {
  contextSize: number;
  threads: number;
  temperature: number;
  topP: number;
  repeatPenalty: number;
  systemPrompt: string;
  useGpu: boolean;
}

export interface PermissionItemState {
  id:
    | 'storage'
    | 'persistent_storage'
    | 'notifications'
    | 'microphone'
    | 'media_playback'
    | 'camera'
    | 'gpu_accel';
  title: string;
  purpose: string;
  rationale?: string;
  requiredWhen?: string;
  status: 'granted' | 'prompt' | 'denied' | 'permanently_denied' | 'unsupported';
}

export interface StorageManifest {
  appName: string;
  rootPath: string;
  createdAt: string;
  updatedAt: string;
  subfolders: string[];
  installedFilesCount: number;
  totalAllocatedBytes: number;
  models: Array<{
    id: string;
    name: string;
    category: ModelCategory;
    filename: string;
    path: string;
    sizeBytes: number;
    quantization: string;
  }>;
}

export type EngineModalityId =
  | 'llm_text'
  | 'ocr_vision'
  | 'image_diffusion'
  | 'video_diffusion'
  | 'music_audio'
  | 'tts_neural'
  | 'stt_whisper';

export type EngineArtifactRole = 'runtime' | 'weights' | 'dependency';

export interface EngineArtifactSpec {
  id: string;
  role: EngineArtifactRole;
  label: string;
  relativePath: string;
  url: string;
  expectedBytes: number;
  bundledInApp?: boolean;
  extractArchive?: boolean;
}

export interface IndependentEngineModelSpec {
  id: string;
  engineId: EngineModalityId;
  name: string;
  version: string;
  runtimeDescription: string;
  summary: string;
  minRamGb: number;
  totalDownloadBytes: number;
  requiresAndroidNative: boolean;
  supportedWeb: boolean;
  recommended?: boolean;
  notes?: string;
  artifacts: EngineArtifactSpec[];
}

export interface ArtifactInstallState {
  artifactId: string;
  status: 'idle' | 'downloading' | 'paused' | 'ready' | 'error';
  receivedBytes: number;
  totalBytes: number;
  progress: number;
  verified: boolean;
  localPath?: string;
  errorMessage?: string;
}

export interface EngineModelInstallRecord {
  specId: string;
  engineId: EngineModalityId;
  status: 'not_installed' | 'downloading' | 'paused' | 'ready' | 'error';
  progress: number;
  receivedBytes: number;
  totalBytes: number;
  speedBytesPerSec?: number;
  installDir?: string;
  installedVersion?: string;
  installedAt?: number;
  errorMessage?: string;
  artifactStates: Record<string, ArtifactInstallState>;
  discoveredPaths?: Record<string, string>;
}

export interface EngineCapabilityAdapter {
  id: EngineModalityId;
  category: ModelCategory | 'ocr';
  title: string;
  implemented: boolean;
  runtimeName: string;
  plannedNativeEngine: string;
  supportedFormats: string[];
  statusMessage: string;
}
