import {
  AudioStudioItem,
  GeneratedImageItem,
  GeneratedVideoItem,
} from '../types';
import {
  base64ToBlob,
  convertNativeFileUrl,
  getMultimodalEnginePlugin,
  isAndroidMultimodalSupported,
} from './nativeMultimodalBridge';

const DB_NAME = 'hoosh_offline_media_db_v1';
const STORE_NAME = 'media_records';
const DB_VERSION = 1;

export type MediaKindTag = 'image' | 'video' | 'audio';

interface StoredMediaEnvelope {
  id: string;
  kind: MediaKindTag;
  timestamp: number;
  meta: GeneratedImageItem | GeneratedVideoItem | AudioStudioItem;
  blob?: Blob;
}

function openMediaDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open media DB'));
  });
}

export async function upsertPersistedMediaRecord(
  kind: MediaKindTag,
  item: GeneratedImageItem | GeneratedVideoItem | AudioStudioItem,
  blob?: Blob
): Promise<void> {
  try {
    const db = await openMediaDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const envelope: StoredMediaEnvelope = {
        id: item.id,
        kind,
        timestamp: item.timestamp || Date.now(),
        meta: item,
        blob,
      };
      store.put(envelope);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore storage quota errors gracefully
  }
}

export async function removePersistedMediaRecord(id: string): Promise<void> {
  try {
    const db = await openMediaDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore
  }
}

export async function loadAllPersistedMedia(): Promise<{
  images: GeneratedImageItem[];
  videos: GeneratedVideoItem[];
  audios: AudioStudioItem[];
}> {
  const images: GeneratedImageItem[] = [];
  const videos: GeneratedVideoItem[] = [];
  const audios: AudioStudioItem[] = [];

  try {
    const db = await openMediaDb();
    const rows = await new Promise<StoredMediaEnvelope[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
      req.onerror = () => reject(req.error);
    });
    db.close();

    rows.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));

    for (const row of rows) {
      if (row.kind === 'image') {
        const item = { ...(row.meta as GeneratedImageItem) };
        if (row.blob) {
          item.imageUrl = URL.createObjectURL(row.blob);
        } else if (item.filePath && isAndroidMultimodalSupported()) {
          item.imageUrl = convertNativeFileUrl(item.filePath) || item.imageUrl;
        }
        images.push(item);
      } else if (row.kind === 'video') {
        const item = { ...(row.meta as GeneratedVideoItem) };
        if (row.blob) {
          item.videoUrl = URL.createObjectURL(row.blob);
        } else if (item.filePath && isAndroidMultimodalSupported()) {
          item.videoUrl = convertNativeFileUrl(item.filePath) || item.videoUrl;
        }
        videos.push(item);
      } else if (row.kind === 'audio') {
        const item = { ...(row.meta as AudioStudioItem) };
        if (row.blob) {
          item.audioUrl = URL.createObjectURL(row.blob);
        } else if (item.filePath && isAndroidMultimodalSupported()) {
          item.audioUrl = convertNativeFileUrl(item.filePath) || item.audioUrl;
        }
        audios.push(item);
      }
    }
  } catch {
    // ignore DB open errors
  }

  return { images, videos, audios };
}

export async function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = typeof reader.result === 'string' ? reader.result : '';
      resolve(res.includes(',') ? res.split(',')[1] : res);
    };
    reader.onerror = () => reject(reader.error || new Error('Blob read error'));
    reader.readAsDataURL(blob);
  });
}

async function resolveBlobForExport(urlOrData?: string): Promise<Blob | null> {
  if (!urlOrData) return null;
  if (urlOrData.startsWith('data:')) {
    const mime = urlOrData.slice(5, urlOrData.indexOf(';')) || 'application/octet-stream';
    return base64ToBlob(urlOrData, mime);
  }
  try {
    const resp = await fetch(urlOrData);
    if (resp.ok) return await resp.blob();
  } catch {
    // ignore
  }
  return null;
}

export async function saveMediaItemToDeviceStorage(params: {
  filePath?: string;
  mediaUrl?: string;
  mediaType: 'image' | 'video' | 'audio' | 'music' | 'tts' | 'document';
  filename: string;
  mimeType: string;
}): Promise<string> {
  if (isAndroidMultimodalSupported()) {
    let dataBase64: string | undefined;
    if (!params.filePath && params.mediaUrl) {
      const b = await resolveBlobForExport(params.mediaUrl);
      if (b) {
        dataBase64 = await blobToBase64(b);
      }
    }
    const res = await getMultimodalEnginePlugin().saveMediaToGallery({
      filePath: params.filePath,
      dataBase64,
      mediaType: params.mediaType,
      filename: params.filename,
      mimeType: params.mimeType,
    });
    return res.location || 'ذخیره در گالری/حافظه انجام شد';
  }

  // Browser download trigger
  if (params.mediaUrl) {
    const a = document.createElement('a');
    a.href = params.mediaUrl;
    a.download = params.filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    return `دانلود فایل ${params.filename} آغاز شد`;
  }
  throw new Error('فایل معتبری برای دانلود وجود ندارد.');
}

export async function shareMediaItemNatively(params: {
  filePath?: string;
  mediaUrl?: string;
  filename: string;
  mimeType: string;
  title: string;
}): Promise<void> {
  if (isAndroidMultimodalSupported()) {
    let dataBase64: string | undefined;
    if (!params.filePath && params.mediaUrl) {
      const b = await resolveBlobForExport(params.mediaUrl);
      if (b) {
        dataBase64 = await blobToBase64(b);
      }
    }
    await getMultimodalEnginePlugin().shareMediaFile({
      filePath: params.filePath,
      dataBase64,
      filename: params.filename,
      mimeType: params.mimeType,
      title: params.title,
    });
    return;
  }

  // Web Share API Level 2 with file support fallback
  if (typeof navigator !== 'undefined' && navigator.share && params.mediaUrl) {
    const blob = await resolveBlobForExport(params.mediaUrl);
    if (blob) {
      const file = new File([blob], params.filename, { type: params.mimeType });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ title: params.title, files: [file] });
        return;
      }
    }
  }
  await saveMediaItemToDeviceStorage({
    filePath: params.filePath,
    mediaUrl: params.mediaUrl,
    mediaType: params.mimeType.startsWith('video')
      ? 'video'
      : params.mimeType.startsWith('audio')
      ? 'audio'
      : 'image',
    filename: params.filename,
    mimeType: params.mimeType,
  });
}
