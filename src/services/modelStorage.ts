import { DownloadedModel, ModelCategory, ChatSession } from '../types';
import {
  extractQuantization,
  formatBytes,
  estimateRamRequirement,
  inferCategoryFromModel,
} from './huggingface';
import { isAndroidNativeEngineAvailable, getNativeLlamaPlugin } from './nativeLlamaBridge';

const STORAGE_KEY = 'hoosh_offline_models_v2';
const LEGACY_STORAGE_KEY = 'hoosh_offline_models_v1';
const SESSIONS_STORAGE_KEY = 'hoosh_offline_sessions_v2';

// Clean initial state: zero pre-seeded test/fake models
export const DEFAULT_INSTALLED_MODELS: DownloadedModel[] = [];

// In-memory registry of locally picked File/Blob objects during the current Web session
const localModelBlobRegistry = new Map<string, Blob>();

export function registerLocalModelBlob(modelId: string, blob: Blob): void {
  localModelBlobRegistry.set(modelId, blob);
}

export function getRegisteredLocalModelBlob(modelId: string): Blob | null {
  return localModelBlobRegistry.get(modelId) || null;
}

export function unregisterLocalModelBlob(modelId: string): void {
  localModelBlobRegistry.delete(modelId);
}

export function loadPersistedModels(): DownloadedModel[] {
  if (typeof window === 'undefined') return [];
  try {
    if (localStorage.getItem(LEGACY_STORAGE_KEY)) {
      localStorage.removeItem(LEGACY_STORAGE_KEY);
    }
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((m: DownloadedModel) => ({
      ...m,
      status: m.status === 'downloading' ? ('paused' as const) : m.status,
      // On page reload, RAM state is cleared until user loads the model into memory
      isLoaded: false,
      isActive: false,
    }));
  } catch {
    return [];
  }
}

export function savePersistedModels(models: DownloadedModel[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(models));
  } catch {
    // ignore quota errors
  }
}

export function loadChatSessions(): ChatSession[] {
  const defaultSession: ChatSession[] = [
    {
      id: 'session-1',
      title: 'گفتگوی جدید',
      updatedAt: Date.now(),
      messages: [
        {
          id: 'welcome',
          role: 'assistant',
          content:
            'سلام! به هوش آفلاین خوش آمدید. پس از دانلود یک مدل GGUF یا انتخاب فایل از حافظه گوشی و بارگذاری آن در رم، تمام گفتگوها و پردازش‌ها به‌صورت کاملاً واقعی و آفلاین روی دستگاه شما اجرا می‌شوند.',
          timestamp: Date.now(),
        },
      ],
    },
  ];

  if (typeof window === 'undefined') return defaultSession;
  try {
    const raw = localStorage.getItem(SESSIONS_STORAGE_KEY);
    if (!raw) return defaultSession;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : defaultSession;
  } catch {
    return defaultSession;
  }
}

export function saveChatSessions(sessions: ChatSession[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(SESSIONS_STORAGE_KEY, JSON.stringify(sessions));
  } catch {
    // ignore
  }
}

export interface GgufInspectionResult {
  isValidMagic: boolean;
  version?: number;
  quantization: string;
  sizeFormatted: string;
  ramRequired: string;
  suggestedCategory: ModelCategory;
}

export function verifyGgufHeaderBuffer(buffer: ArrayBuffer): {
  isValidMagic: boolean;
  version?: number;
} {
  if (buffer.byteLength < 8) {
    return { isValidMagic: false };
  }
  const view = new DataView(buffer);
  const magic =
    String.fromCharCode(view.getUint8(0)) +
    String.fromCharCode(view.getUint8(1)) +
    String.fromCharCode(view.getUint8(2)) +
    String.fromCharCode(view.getUint8(3));
  if (magic !== 'GGUF') {
    return { isValidMagic: false };
  }
  const version = view.getUint32(4, true);
  if (version < 1 || version > 10) {
    return { isValidMagic: false };
  }
  return { isValidMagic: true, version };
}

export async function inspectLocalGgufFile(file: File): Promise<GgufInspectionResult> {
  const headerSlice = file.slice(0, 8);
  const buffer = await headerSlice.arrayBuffer();
  const headerCheck = verifyGgufHeaderBuffer(buffer);

  return {
    isValidMagic: headerCheck.isValidMagic,
    version: headerCheck.version,
    quantization: extractQuantization(file.name),
    sizeFormatted: formatBytes(file.size),
    ramRequired: estimateRamRequirement(file.size),
    suggestedCategory: inferCategoryFromModel(file.name),
  };
}

export async function readModelBlobFromOpfs(
  category: ModelCategory,
  filename: string
): Promise<File | null> {
  if (typeof navigator === 'undefined' || !navigator.storage?.getDirectory) {
    return null;
  }
  try {
    const root = await navigator.storage.getDirectory();
    const appDir = await root.getDirectoryHandle('HooshOffline');
    const modelsDir = await appDir.getDirectoryHandle('models');
    const catDir = await modelsDir.getDirectoryHandle(category);
    const fileHandle = await catDir.getFileHandle(filename);
    const file = await fileHandle.getFile();
    return file.size > 0 ? file : null;
  } catch {
    return null;
  }
}

export async function saveModelBlobToOpfs(
  category: ModelCategory,
  filename: string,
  blob: Blob
): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.storage?.getDirectory) {
    return false;
  }
  try {
    const root = await navigator.storage.getDirectory();
    const appDir = await root.getDirectoryHandle('HooshOffline', { create: true });
    const modelsDir = await appDir.getDirectoryHandle('models', { create: true });
    const catDir = await modelsDir.getDirectoryHandle(category, { create: true });
    const fh = await catDir.getFileHandle(filename, { create: true });
    const writable = await fh.createWritable();
    await writable.write(blob);
    await writable.close();
    return true;
  } catch {
    return false;
  }
}

export async function resolveStoredModelBlob(model: DownloadedModel): Promise<Blob | null> {
  const opfsFile = await readModelBlobFromOpfs(model.category, model.filename);
  if (opfsFile && opfsFile.size > 0) {
    return opfsFile;
  }
  return getRegisteredLocalModelBlob(model.id);
}

export async function verifyOpfsOrLocalGgufFile(
  model: DownloadedModel
): Promise<{ ok: boolean; reason?: string; blob?: Blob }> {
  if (isAndroidNativeEngineAvailable()) {
    try {
      const check = await getNativeLlamaPlugin().verifyGgufFile({ filePath: model.filePath });
      if (!check.valid) {
        return {
          ok: false,
          reason: check.reason || 'فایل GGUF روی حافظه دستگاه نامعتبر یا یافت نشد.',
        };
      }
      return { ok: true };
    } catch (err: any) {
      return {
        ok: false,
        reason: err?.message || 'بررسی فایل مدل روی حافظه اندروید ناموفق بود.',
      };
    }
  }

  const blob = await resolveStoredModelBlob(model);
  if (!blob) {
    return {
      ok: false,
      reason:
        'فایل وزن مدل در حافظه مرورگر یافت نشد. در محیط وب لطفاً مدل را مجدداً دانلود کنید یا فایل .gguf را از حافظه دستگاه انتخاب نمایید.',
    };
  }
  if (blob.size < 64) {
    return { ok: false, reason: 'حجم فایل ذخیره‌شده ناقص یا خراب است.' };
  }
  const head = await blob.slice(0, 8).arrayBuffer();
  const check = verifyGgufHeaderBuffer(head);
  if (!check.isValidMagic) {
    return {
      ok: false,
      reason: 'سربرگ فایل با استاندارد GGUF همخوانی ندارد (ممکن است فایل آسیب دیده باشد).',
    };
  }
  return { ok: true, blob };
}

export async function deleteModelFileFromStorage(model: DownloadedModel): Promise<void> {
  unregisterLocalModelBlob(model.id);
  if (isAndroidNativeEngineAvailable()) {
    try {
      await getNativeLlamaPlugin().deleteModelFile({ filePath: model.filePath });
    } catch {
      // ignore missing file
    }
    return;
  }
  if (typeof navigator !== 'undefined' && navigator.storage?.getDirectory) {
    try {
      const root = await navigator.storage.getDirectory();
      const appDir = await root.getDirectoryHandle('HooshOffline');
      const modelsDir = await appDir.getDirectoryHandle('models');
      const catDir = await modelsDir.getDirectoryHandle(model.category);
      await catDir.removeEntry(model.filename);
    } catch {
      // ignore if not in OPFS
    }
  }
}

export async function syncNativeModelsWithStorage(
  current: DownloadedModel[]
): Promise<DownloadedModel[]> {
  if (!isAndroidNativeEngineAvailable()) {
    return current;
  }
  try {
    const res = await getNativeLlamaPlugin().listInternalModels();
    const nativeList = Array.isArray(res?.models) ? res.models : [];
    const byPath = new Map(current.map(m => [m.filePath, m]));

    const synced: DownloadedModel[] = [];
    for (const nm of nativeList) {
      const existing = byPath.get(nm.filePath);
      if (existing) {
        synced.push({
          ...existing,
          fileSize: nm.fileSize,
          fileSizeFormatted: formatBytes(nm.fileSize),
          verifiedGguf: nm.verifiedGguf,
          ggufVersion: nm.ggufVersion,
          status: nm.verifiedGguf ? 'ready' : 'error',
          progress: nm.verifiedGguf ? 100 : existing.progress,
          runtimeBackend: 'android_jni',
        });
        byPath.delete(nm.filePath);
      } else if (nm.verifiedGguf) {
        synced.push({
          id: `native_${nm.category}_${nm.filename}`,
          name: nm.filename.replace(/\.gguf$/i, ''),
          category: nm.category,
          purposeSummary: 'مدل GGUF کشف‌شده در پوشه داخلی دستگاه.',
          filename: nm.filename,
          filePath: nm.filePath,
          fileSize: nm.fileSize,
          fileSizeFormatted: formatBytes(nm.fileSize),
          quantization: extractQuantization(nm.filename),
          ramRequired: estimateRamRequirement(nm.fileSize),
          downloadDate: new Date().toLocaleDateString('fa-IR'),
          isActive: false,
          isLoaded: false,
          verifiedGguf: true,
          ggufVersion: nm.ggufVersion,
          status: 'ready',
          progress: 100,
          storageLocation: 'app_internal',
          runtimeBackend: 'android_jni',
        });
      }
    }

    // Keep paused/error entries whose download was interrupted
    for (const rem of byPath.values()) {
      if (rem.status === 'paused' || rem.status === 'error') {
        synced.push(rem);
      }
    }
    return synced;
  } catch {
    return current;
  }
}
