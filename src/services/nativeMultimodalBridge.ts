import { Capacitor, registerPlugin } from '@capacitor/core';
import type { PluginListenerHandle } from '@capacitor/core';
import { AttachmentKind, EngineModalityId, SubtitleSegment } from '../types';

export interface MultimodalEngineCapabilities {
  sdNativeReady: boolean;
  sherpaNativeReady: boolean;
  androidSdkInt: number;
  enginesRootDir: string;
  mediaRootDir: string;
}

export interface PickedAttachmentNativeFile {
  name: string;
  mimeType: string;
  kind: AttachmentKind;
  sizeBytes: number;
  filePath: string;
  webUrl: string;
  width?: number;
  height?: number;
  durationSec?: number;
  extractedText?: string;
  dataBase64?: string;
}

export interface MultimodalEnginePluginInterface {
  getEngineCapabilities(): Promise<MultimodalEngineCapabilities>;
  downloadArtifact(options: {
    downloadId: string;
    url: string;
    engineId: EngineModalityId;
    modelId: string;
    relativePath: string;
    expectedSize: number;
    extractArchive?: boolean;
  }): Promise<{
    filePath: string;
    modelDir: string;
    fileSize: number;
    verified: boolean;
    extractedDir?: string;
    discovered?: Record<string, string>;
  }>;
  cancelArtifactDownload(options: { downloadId: string; keepPartial?: boolean }): Promise<void>;
  verifyEngineModelBundle(options: {
    modelDir: string;
    requiredFiles?: string[];
  }): Promise<{
    valid: boolean;
    discovered: Record<string, string>;
  }>;
  deleteEngineModelDir(options: { dirPath: string }): Promise<{ deleted: boolean }>;
  generateDiffusionImage(options: {
    modelPath: string;
    vaePath?: string;
    prompt: string;
    negativePrompt?: string;
    initImagePath?: string;
    strength?: number;
    width: number;
    height: number;
    steps: number;
    cfgScale: number;
    seed: number;
    sampler?: string;
    threads?: number;
  }): Promise<{
    filePath: string;
    webUrl: string;
    width: number;
    height: number;
    seed: number;
    imageBase64?: string;
  }>;
  cancelDiffusion(): Promise<void>;
  unloadDiffusionModel(): Promise<void>;
  generateDiffusionVideo(options: {
    modelPath: string;
    vaePath?: string;
    prompt: string;
    negativePrompt?: string;
    initImagePath?: string;
    width: number;
    height: number;
    keyframes: number;
    steps: number;
    fps: number;
    seed: number;
    threads?: number;
  }): Promise<{
    filePath: string;
    webUrl: string;
    width: number;
    height: number;
    fps: number;
    keyframes: number;
    durationSec: number;
  }>;
  readManagedFileBase64(options: {
    filePath: string;
    maxBytes?: number;
  }): Promise<{ base64: string; sizeBytes: number }>;
  transcribeAudioFile(options: {
    audioPath: string;
    encoderPath: string;
    decoderPath: string;
    tokensPath: string;
    language?: string;
    threads?: number;
  }): Promise<{
    text: string;
    language: string;
    durationSec: number;
    segments: SubtitleSegment[];
  }>;
  startMicRecording(): Promise<{ recording: boolean; filePath: string }>;
  stopMicRecordingAndTranscribe(options: {
    encoderPath?: string;
    decoderPath?: string;
    tokensPath?: string;
    language?: string;
    threads?: number;
  }): Promise<{
    audioPath: string;
    webUrl: string;
    text?: string;
    language?: string;
    durationSec?: number;
    segments?: SubtitleSegment[];
  }>;
  synthesizeSpeech(options: {
    engineKind: 'vits' | 'kokoro';
    modelPath: string;
    tokensPath: string;
    dataDir?: string;
    voicesPath?: string;
    lexiconPath?: string;
    text: string;
    speakerId?: number;
    speed?: number;
    threads?: number;
  }): Promise<{
    filePath: string;
    webUrl: string;
    sampleRate: number;
    durationSec: number;
    numSpeakers: number;
    wavBase64?: string;
  }>;
  pickChatAttachments(options: { mode?: 'all' | 'image' | 'audio' }): Promise<{
    files: PickedAttachmentNativeFile[];
    rejected: Array<{ name: string; reason: string }>;
  }>;
  saveMediaToGallery(options: {
    filePath?: string;
    dataBase64?: string;
    mediaType: 'image' | 'video' | 'audio' | 'music' | 'tts' | 'document';
    filename: string;
    mimeType: string;
  }): Promise<{ saved: boolean; location: string }>;
  shareMediaFile(options: {
    filePath?: string;
    dataBase64?: string;
    filename: string;
    mimeType: string;
    title?: string;
  }): Promise<void>;
  addListener(
    eventName: 'artifactDownloadProgress',
    listenerFunc: (data: {
      downloadId: string;
      receivedBytes: number;
      totalBytes: number;
      progress: number;
      speedBytesPerSec: number;
    }) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'sdProgress',
    listenerFunc: (data: {
      stage?: string;
      completed?: number;
      total?: number;
      percent?: number;
    }) => void
  ): Promise<PluginListenerHandle>;
}

const MultimodalPlugin = registerPlugin<MultimodalEnginePluginInterface>('MultimodalEngine');

export function getMultimodalEnginePlugin(): MultimodalEnginePluginInterface {
  return MultimodalPlugin;
}

export function isAndroidMultimodalSupported(): boolean {
  try {
    return (
      typeof window !== 'undefined' &&
      Capacitor.isNativePlatform() &&
      Capacitor.getPlatform() === 'android'
    );
  } catch {
    return false;
  }
}

export function convertNativeFileUrl(filePath?: string): string | undefined {
  if (!filePath) return undefined;
  try {
    if (Capacitor.isNativePlatform()) {
      return Capacitor.convertFileSrc(filePath);
    }
  } catch {
    // ignore
  }
  return undefined;
}

export function base64ToBlob(base64: string, mimeType: string): Blob {
  const clean = base64.includes(',') ? base64.split(',')[1] : base64;
  const bin = atob(clean);
  const len = bin.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}
