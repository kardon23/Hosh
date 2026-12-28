import { Capacitor, registerPlugin } from '@capacitor/core';
import type { PluginListenerHandle } from '@capacitor/core';
import { ModelCategory } from '../types';

export interface NativeSystemResources {
  totalRamBytes: number;
  availableRamBytes: number;
  lowMemory: boolean;
  freeStorageBytes: number;
  totalStorageBytes: number;
  cpuCores: number;
  abi: string;
  supportedAbis?: string[];
  is64Bit?: boolean;
  cpuFeatures: string[];
  appModelsDir: string;
  deviceBrand?: string;
  deviceModel?: string;
  androidVersion?: string;
  socModel?: string;
  nativeEngineReady?: boolean;
}

export interface NativeModelFileRecord {
  filename: string;
  category: ModelCategory;
  filePath: string;
  fileSize: number;
  verifiedGguf: boolean;
  ggufVersion: number;
}

export interface NativeLlamaPlugin {
  getSystemResources(): Promise<NativeSystemResources>;
  listInternalModels(): Promise<{ models: NativeModelFileRecord[] }>;
  verifyGgufFile(options: { filePath: string }): Promise<{
    valid: boolean;
    version: number;
    fileSize: number;
    reason?: string;
  }>;
  downloadModel(options: {
    downloadId: string;
    url: string;
    category: ModelCategory;
    filename: string;
    expectedSize: number;
  }): Promise<{
    filePath: string;
    fileSize: number;
    verifiedGguf: boolean;
    ggufVersion: number;
  }>;
  cancelDownload(options: { downloadId: string; keepPartial?: boolean }): Promise<void>;
  deleteModelFile(options: { filePath: string }): Promise<{ deleted: boolean }>;
  pickAndImportGgufFile(options: { category: ModelCategory }): Promise<{
    filename: string;
    filePath: string;
    fileSize: number;
    verifiedGguf: boolean;
    ggufVersion: number;
  }>;
  loadModel(options: {
    filePath: string;
    contextSize: number;
    threads: number;
    useGpu: boolean;
  }): Promise<{
    loaded: boolean;
    modelName?: string;
    nCtx?: number;
    appliedThreads?: number;
    nLayer?: number;
    vocabSize?: number;
  }>;
  unloadModel(): Promise<void>;
  supportsVision(): Promise<{ supported: boolean }>;
  loadVisionModel(options: {
    modelPath: string;
    mmprojPath: string;
    contextSize: number;
    threads: number;
  }): Promise<{
    loaded: boolean;
    supportsVision: boolean;
    modelName?: string;
    nCtx?: number;
    appliedThreads?: number;
  }>;
  generateChat(options: {
    messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
    maxTokens: number;
    temperature: number;
    topP: number;
    repeatPenalty: number;
  }): Promise<{ completed: boolean; generatedTokens: number; stoppedByUser: boolean }>;
  generateVisionChat(options: {
    messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
    imagePaths: string[];
    maxTokens: number;
    temperature: number;
    topP: number;
    repeatPenalty: number;
  }): Promise<{ completed: boolean; generatedTokens: number; stoppedByUser: boolean }>;
  stopGeneration(): Promise<void>;
  addListener(
    eventName: 'downloadProgress',
    listenerFunc: (data: {
      downloadId: string;
      receivedBytes: number;
      totalBytes: number;
      progress: number;
      speedBytesPerSec: number;
    }) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'token',
    listenerFunc: (data: { token: string }) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'generationDone',
    listenerFunc: (data: { generatedTokens: number; stoppedByUser: boolean }) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'generationError',
    listenerFunc: (data: { message: string }) => void
  ): Promise<PluginListenerHandle>;
}

const NativeLlama = registerPlugin<NativeLlamaPlugin>('LlamaEngine');

export function isAndroidNativeEngineAvailable(): boolean {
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

export function getNativeLlamaPlugin(): NativeLlamaPlugin {
  return NativeLlama;
}
