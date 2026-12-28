import {
  ArtifactInstallState,
  EngineModalityId,
  EngineModelInstallRecord,
  IndependentEngineModelSpec,
} from '../types';
import { INDEPENDENT_ENGINE_MODELS, getEngineModelSpecById } from './multimodalCatalog';
import {
  MultimodalEngineCapabilities,
  getMultimodalEnginePlugin,
  isAndroidMultimodalSupported,
} from './nativeMultimodalBridge';

const HUB_STORAGE_KEY = 'hoosh_engine_hub_v1';
const MUSIC_OFFLINE_CACHE_NAME = 'hoosh_offline_onnx_cache_v1';

const activeWebControllers = new Map<string, AbortController>();

function buildDefaultRecord(spec: IndependentEngineModelSpec): EngineModelInstallRecord {
  const artifactStates: Record<string, ArtifactInstallState> = {};
  for (const a of spec.artifacts) {
    artifactStates[a.id] = {
      artifactId: a.id,
      status: a.bundledInApp ? 'ready' : 'idle',
      receivedBytes: a.bundledInApp ? a.expectedBytes : 0,
      totalBytes: a.expectedBytes,
      progress: a.bundledInApp ? 100 : 0,
      verified: Boolean(a.bundledInApp),
    };
  }
  return {
    specId: spec.id,
    engineId: spec.engineId,
    status: 'not_installed',
    progress: 0,
    receivedBytes: 0,
    totalBytes: spec.totalDownloadBytes,
    artifactStates,
    discoveredPaths: {},
  };
}

export function loadEngineHubRecords(): Record<string, EngineModelInstallRecord> {
  const map: Record<string, EngineModelInstallRecord> = {};
  for (const spec of INDEPENDENT_ENGINE_MODELS) {
    map[spec.id] = buildDefaultRecord(spec);
  }
  if (typeof window === 'undefined') return map;
  try {
    const raw = localStorage.getItem(HUB_STORAGE_KEY);
    if (!raw) return map;
    const parsed = JSON.parse(raw) as Record<string, EngineModelInstallRecord>;
    for (const spec of INDEPENDENT_ENGINE_MODELS) {
      const saved = parsed[spec.id];
      if (!saved) continue;
      const mergedArtifacts = { ...map[spec.id].artifactStates };
      for (const a of spec.artifacts) {
        if (a.bundledInApp) continue;
        if (saved.artifactStates?.[a.id]) {
          const prev = saved.artifactStates[a.id];
          mergedArtifacts[a.id] = {
            ...prev,
            status: prev.status === 'downloading' ? 'paused' : prev.status,
          };
        }
      }
      map[spec.id] = {
        ...map[spec.id],
        ...saved,
        status: saved.status === 'downloading' ? 'paused' : saved.status,
        artifactStates: mergedArtifacts,
      };
    }
  } catch {
    // ignore storage errors
  }
  return map;
}

export function saveEngineHubRecords(records: Record<string, EngineModelInstallRecord>): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(HUB_STORAGE_KEY, JSON.stringify(records));
  } catch {
    // ignore quota errors
  }
}

export async function detectRuntimeCapabilities(): Promise<{
  androidNative: boolean;
  sdNativeReady: boolean;
  sherpaNativeReady: boolean;
  ortWasmAvailable: boolean;
  details: MultimodalEngineCapabilities | null;
}> {
  const androidNative = isAndroidMultimodalSupported();
  let details: MultimodalEngineCapabilities | null = null;
  let sdNativeReady = false;
  let sherpaNativeReady = false;

  if (androidNative) {
    try {
      details = await getMultimodalEnginePlugin().getEngineCapabilities();
      sdNativeReady = Boolean(details?.sdNativeReady);
      sherpaNativeReady = Boolean(details?.sherpaNativeReady);
    } catch {
      details = null;
    }
  }

  let ortWasmAvailable = false;
  if (typeof window !== 'undefined') {
    ortWasmAvailable = typeof WebAssembly === 'object';
  }

  return {
    androidNative,
    sdNativeReady,
    sherpaNativeReady,
    ortWasmAvailable,
    details,
  };
}

function getAllDownloadableArtifacts(spec: IndependentEngineModelSpec) {
  return spec.artifacts.filter(a => !a.bundledInApp && Boolean(a.url));
}

export function computeBundleAggregate(
  spec: IndependentEngineModelSpec,
  record: EngineModelInstallRecord
): {
  receivedBytes: number;
  totalBytes: number;
  progress: number;
  allVerified: boolean;
} {
  const downloadable = getAllDownloadableArtifacts(spec);
  let received = 0;
  let total = 0;
  let allVerified = true;

  for (const a of downloadable) {
    const st = record.artifactStates[a.id];
    const artTotal = st?.totalBytes || a.expectedBytes || 0;
    total += artTotal;
    received += Math.min(artTotal || Infinity, st?.receivedBytes || 0);
    if (!st || st.status !== 'ready' || !st.verified) {
      allVerified = false;
    }
  }

  const pct =
    total > 0
      ? Math.min(allVerified ? 100 : 99, Math.round((received / total) * 100))
      : allVerified
      ? 100
      : 0;

  return {
    receivedBytes: received,
    totalBytes: total || spec.totalDownloadBytes,
    progress: pct,
    allVerified,
  };
}

export async function putWebOfflineCacheEntry(requestUrl: string, blob: Blob): Promise<void> {
  if (typeof window !== 'undefined' && 'caches' in window) {
    const cache = await window.caches.open(MUSIC_OFFLINE_CACHE_NAME);
    const resp = new Response(blob, {
      status: 200,
      headers: {
        'Content-Type': blob.type || 'application/octet-stream',
        'Content-Length': String(blob.size),
      },
    });
    await cache.put(requestUrl, resp);
  }
}

export async function getWebOfflineCacheEntry(requestUrl: string): Promise<Response | undefined> {
  if (typeof window !== 'undefined' && 'caches' in window) {
    try {
      const cache = await window.caches.open(MUSIC_OFFLINE_CACHE_NAME);
      const hit = await cache.match(requestUrl);
      if (hit) return hit;
    } catch {
      // ignore
    }
  }
  return undefined;
}

export async function deleteWebOfflineCacheEntries(spec: IndependentEngineModelSpec): Promise<void> {
  if (typeof window !== 'undefined' && 'caches' in window) {
    try {
      const cache = await window.caches.open(MUSIC_OFFLINE_CACHE_NAME);
      for (const a of spec.artifacts) {
        if (a.url) {
          await cache.delete(a.url);
        }
      }
    } catch {
      // ignore
    }
  }
}

async function downloadFileInBrowserWithProgress(
  url: string,
  expectedBytes: number,
  signal: AbortSignal,
  onProgress: (received: number, total: number, speedBps: number) => void
): Promise<Blob> {
  const resp = await fetch(url, { signal });
  if (!resp.ok) {
    throw new Error(`خطای دریافت فایل از سرور (${resp.status})`);
  }
  const hdrLen = Number(resp.headers.get('content-length') || '0');
  const total = hdrLen > 0 ? hdrLen : expectedBytes;

  if (!resp.body) {
    const blob = await resp.blob();
    onProgress(blob.size, blob.size, 0);
    return blob;
  }

  const reader = resp.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  let lastEmit = performance.now();
  let bytesSince = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      received += value.byteLength;
      bytesSince += value.byteLength;
      const now = performance.now();
      if (now - lastEmit >= 250) {
        const sec = Math.max(0.1, (now - lastEmit) / 1000);
        onProgress(received, total, Math.round(bytesSince / sec));
        lastEmit = now;
        bytesSince = 0;
      }
    }
  }
  onProgress(received, Math.max(received, total), 0);
  return new Blob(chunks as BlobPart[]);
}

export async function downloadOrResumeEngineModel(
  specId: string,
  currentRecord: EngineModelInstallRecord,
  onUpdate: (nextRecord: EngineModelInstallRecord) => void
): Promise<EngineModelInstallRecord> {
  const spec = getEngineModelSpecById(specId);
  if (!spec) {
    throw new Error('مشخصات این موتور یا مدل در کاتالوگ یافت نشد.');
  }

  const isAndroid = isAndroidMultimodalSupported();
  if (spec.requiresAndroidNative && !isAndroid) {
    throw new Error(
      'این موتور بومی (C++/ONNX JNI) نیازمند اجرای برنامه داخل APK اندروید است و در مرورگر وب پشتیبانی نمی‌شود.'
    );
  }

  let working: EngineModelInstallRecord = {
    ...currentRecord,
    status: 'downloading',
    errorMessage: undefined,
    artifactStates: { ...currentRecord.artifactStates },
    discoveredPaths: { ...(currentRecord.discoveredPaths || {}) },
  };
  onUpdate(working);

  const plugin = getMultimodalEnginePlugin();
  const downloadable = getAllDownloadableArtifacts(spec);

  for (const artifact of downloadable) {
    const prevState = working.artifactStates[artifact.id];
    if (prevState?.status === 'ready' && prevState.verified) {
      continue;
    }

    const downloadId = `${spec.id}::${artifact.id}`;
    working.artifactStates[artifact.id] = {
      ...(prevState || {
        artifactId: artifact.id,
        receivedBytes: 0,
        totalBytes: artifact.expectedBytes,
        progress: 0,
        verified: false,
      }),
      status: 'downloading',
      errorMessage: undefined,
    };
    onUpdate({ ...working, artifactStates: { ...working.artifactStates } });

    if (isAndroid) {
      const listener = await plugin.addListener('artifactDownloadProgress', ev => {
        if (ev.downloadId !== downloadId) return;
        working.artifactStates[artifact.id] = {
          ...working.artifactStates[artifact.id],
          status: 'downloading',
          receivedBytes: ev.receivedBytes,
          totalBytes: ev.totalBytes || artifact.expectedBytes,
          progress: ev.progress,
          verified: false,
        };
        const agg = computeBundleAggregate(spec, working);
        working = {
          ...working,
          status: 'downloading',
          receivedBytes: agg.receivedBytes,
          totalBytes: agg.totalBytes,
          progress: agg.progress,
          speedBytesPerSec: ev.speedBytesPerSec,
          artifactStates: { ...working.artifactStates },
        };
        onUpdate(working);
      });

      try {
        const res = await plugin.downloadArtifact({
          downloadId,
          url: artifact.url,
          engineId: spec.engineId,
          modelId: spec.id,
          relativePath: artifact.relativePath,
          expectedSize: artifact.expectedBytes,
          extractArchive: Boolean(artifact.extractArchive),
        });

        working.artifactStates[artifact.id] = {
          artifactId: artifact.id,
          status: res.verified ? 'ready' : 'error',
          receivedBytes: res.fileSize,
          totalBytes: res.fileSize || artifact.expectedBytes,
          progress: res.verified ? 100 : 0,
          localPath: res.filePath,
          verified: res.verified,
        };
        working.installDir = res.modelDir || res.extractedDir || working.installDir;

        if (res.discovered) {
          working.discoveredPaths = {
            ...(working.discoveredPaths || {}),
            ...res.discovered,
          };
        }
        // Populate canonical discovered paths directly for multi-file specs
        if (!artifact.extractArchive) {
          const lowerRel = artifact.relativePath.toLowerCase();
          if (lowerRel.endsWith('.gguf')) {
            if (lowerRel.includes('mmproj')) working.discoveredPaths!.mmprojPath = res.filePath;
            else working.discoveredPaths!.ggufPath = res.filePath;
          } else if (lowerRel.includes('encoder')) {
            working.discoveredPaths!.encoderPath = res.filePath;
          } else if (lowerRel.includes('decoder')) {
            working.discoveredPaths!.decoderPath = res.filePath;
          } else if (lowerRel.includes('tokens')) {
            working.discoveredPaths!.tokensPath = res.filePath;
          }
          // Map HuggingFace URL -> native file path so transformers.js customCache loads MusicGen locally offline!
          working.discoveredPaths![`url:${artifact.url}`] = res.filePath;
        }
      } catch (err: any) {
        const isCancelled = err?.message === 'CANCELLED';
        working.artifactStates[artifact.id] = {
          ...working.artifactStates[artifact.id],
          status: isCancelled ? 'paused' : 'error',
          errorMessage: isCancelled ? undefined : err?.message || 'خطا در دانلود فایل',
        };
        const agg = computeBundleAggregate(spec, working);
        working = {
          ...working,
          status: isCancelled ? 'paused' : 'error',
          errorMessage: isCancelled ? undefined : err?.message || 'دانلود ماژول متوقف شد.',
          progress: agg.progress,
          receivedBytes: agg.receivedBytes,
          speedBytesPerSec: 0,
          artifactStates: { ...working.artifactStates },
        };
        onUpdate(working);
        return working;
      } finally {
        await listener.remove().catch(() => {});
      }
    } else {
      // Browser Offline Cache Path (for MusicGen ONNX in Web / PWA)
      const ac = new AbortController();
      activeWebControllers.set(downloadId, ac);
      try {
        const blob = await downloadFileInBrowserWithProgress(
          artifact.url,
          artifact.expectedBytes,
          ac.signal,
          (received, total, speedBps) => {
            working.artifactStates[artifact.id] = {
              ...working.artifactStates[artifact.id],
              status: 'downloading',
              receivedBytes: received,
              totalBytes: total,
              progress: total > 0 ? Math.min(99, Math.round((received / total) * 100)) : 50,
              verified: false,
            };
            const agg = computeBundleAggregate(spec, working);
            working = {
              ...working,
              status: 'downloading',
              receivedBytes: agg.receivedBytes,
              totalBytes: agg.totalBytes,
              progress: agg.progress,
              speedBytesPerSec: speedBps,
              artifactStates: { ...working.artifactStates },
            };
            onUpdate(working);
          }
        );

        await putWebOfflineCacheEntry(artifact.url, blob);
        working.artifactStates[artifact.id] = {
          artifactId: artifact.id,
          status: 'ready',
          receivedBytes: blob.size,
          totalBytes: blob.size,
          progress: 100,
          verified: true,
        };
      } catch (err: any) {
        const aborted = err?.name === 'AbortError';
        working.artifactStates[artifact.id] = {
          ...working.artifactStates[artifact.id],
          status: aborted ? 'paused' : 'error',
          errorMessage: aborted ? undefined : err?.message || 'خطا در دانلود فایل در مرورگر',
        };
        const agg = computeBundleAggregate(spec, working);
        working = {
          ...working,
          status: aborted ? 'paused' : 'error',
          errorMessage: aborted ? undefined : err?.message || 'دانلود ناموفق بود.',
          progress: agg.progress,
          receivedBytes: agg.receivedBytes,
          speedBytesPerSec: 0,
          artifactStates: { ...working.artifactStates },
        };
        onUpdate(working);
        return working;
      } finally {
        activeWebControllers.delete(downloadId);
      }
    }
  }

  const finalAgg = computeBundleAggregate(spec, working);
  working = {
    ...working,
    status: finalAgg.allVerified ? 'ready' : 'error',
    progress: finalAgg.progress,
    receivedBytes: finalAgg.receivedBytes,
    totalBytes: finalAgg.totalBytes,
    speedBytesPerSec: 0,
    installedVersion: spec.version,
    installedAt: Date.now(),
    errorMessage: finalAgg.allVerified ? undefined : 'برخی وابستگی‌های مدل هنوز تکمیل یا تایید نشده‌اند.',
  };
  onUpdate(working);
  return working;
}

export async function pauseEngineModelDownload(specId: string): Promise<void> {
  const spec = getEngineModelSpecById(specId);
  if (!spec) return;
  for (const a of spec.artifacts) {
    const id = `${spec.id}::${a.id}`;
    if (isAndroidMultimodalSupported()) {
      await getMultimodalEnginePlugin()
        .cancelArtifactDownload({ downloadId: id, keepPartial: true })
        .catch(() => {});
    }
    const ac = activeWebControllers.get(id);
    if (ac) {
      ac.abort();
      activeWebControllers.delete(id);
    }
  }
}

export async function verifyInstalledEngineModel(
  specId: string,
  record: EngineModelInstallRecord
): Promise<EngineModelInstallRecord> {
  const spec = getEngineModelSpecById(specId);
  if (!spec) return record;

  if (isAndroidMultimodalSupported()) {
    if (!record.installDir) {
      return { ...record, status: 'not_installed', progress: 0 };
    }
    try {
      const requiredNames = spec.artifacts
        .filter(a => !a.bundledInApp && !a.extractArchive)
        .map(a => a.relativePath.split('/').pop() || a.relativePath);
      const res = await getMultimodalEnginePlugin().verifyEngineModelBundle({
        modelDir: record.installDir,
        requiredFiles: requiredNames,
      });

      const nextArtifacts = { ...record.artifactStates };
      for (const a of spec.artifacts) {
        if (a.bundledInApp) continue;
        nextArtifacts[a.id] = {
          ...nextArtifacts[a.id],
          verified: res.valid,
          status: res.valid ? 'ready' : 'error',
          progress: res.valid ? 100 : nextArtifacts[a.id]?.progress || 0,
        };
      }
      return {
        ...record,
        status: res.valid ? 'ready' : 'error',
        progress: res.valid ? 100 : 0,
        discoveredPaths: { ...(record.discoveredPaths || {}), ...(res.discovered || {}) },
        artifactStates: nextArtifacts,
        errorMessage: res.valid ? undefined : 'فایل‌های وزن یا وابستگی‌ها روی دستگاه کامل نیستند.',
      };
    } catch (err: any) {
      return {
        ...record,
        status: 'error',
        errorMessage: err?.message || 'بررسی سلامت فایل‌ها ناموفق بود.',
      };
    }
  }

  // Web Cache check (MusicGen)
  const downloadable = getAllDownloadableArtifacts(spec);
  const nextArtifacts = { ...record.artifactStates };
  let allHit = true;
  for (const a of downloadable) {
    const hit = await getWebOfflineCacheEntry(a.url);
    const ok = Boolean(hit);
    if (!ok) allHit = false;
    nextArtifacts[a.id] = {
      ...nextArtifacts[a.id],
      verified: ok,
      status: ok ? 'ready' : 'idle',
      progress: ok ? 100 : 0,
    };
  }
  return {
    ...record,
    status: allHit ? 'ready' : 'not_installed',
    progress: allHit ? 100 : 0,
    artifactStates: nextArtifacts,
  };
}

export async function uninstallEngineModel(
  specId: string,
  record: EngineModelInstallRecord
): Promise<EngineModelInstallRecord> {
  const spec = getEngineModelSpecById(specId);
  if (!spec) return record;
  await pauseEngineModelDownload(specId);

  if (isAndroidMultimodalSupported() && record.installDir) {
    await getMultimodalEnginePlugin()
      .deleteEngineModelDir({ dirPath: record.installDir })
      .catch(() => {});
  }
  await deleteWebOfflineCacheEntries(spec);
  return buildDefaultRecord(spec);
}

export function findReadyEngineModels(
  engineId: EngineModalityId,
  records: Record<string, EngineModelInstallRecord>
): IndependentEngineModelSpec[] {
  return INDEPENDENT_ENGINE_MODELS.filter(
    s => s.engineId === engineId && records[s.id]?.status === 'ready'
  );
}
