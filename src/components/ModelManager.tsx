import React, { useState, useEffect, useRef } from 'react';
import {
  Search,
  Download,
  Trash2,
  CheckCircle2,
  HardDrive,
  AlertCircle,
  RefreshCw,
  X,
  Play,
  Square,
  Image as ImageIcon,
  Mic,
  Cpu,
  FolderPlus,
  Layers,
  ShieldCheck,
  Pause,
  RotateCcw,
  Info,
  ArrowRight,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Code2,
  Film,
  Music,
  Languages,
  Globe,
  Link2,
  AlertTriangle,
  Bell,
  PackageCheck
} from 'lucide-react';
import {
  CatalogModel,
  GgufFileInfo,
  DownloadedModel,
  ModelCategory,
  EngineModalityId,
  EngineModelInstallRecord
} from '../types';
import {
  fetchDynamicGgufCatalog,
  fetchHuggingFaceModelDetails,
  parseHuggingFaceRepoInput,
  evaluateHardwareCompatibility,
  isModelRecommendedForHardware,
  sortModels,
  CatalogSortOption,
  MODEL_FAMILY_CHIPS,
  CURATED_MODEL_CATALOG,
  MODEL_CATEGORIES,
  ALL_CATEGORY_IDS,
  formatBytes
} from '../services/huggingface';
import {
  inspectLocalGgufFile,
  deleteModelFileFromStorage,
  saveModelBlobToOpfs,
  registerLocalModelBlob
} from '../services/modelStorage';
import {
  inspectDeviceHardware,
  DeviceHardwareReport,
  getAppInternalRootPath,
  requestPermissionById,
  checkRuntimePermissions,
  canOpenNativeAppSettings,
  openNativeAppSettings,
  getAndroidSettingsGuideText
} from '../services/deviceProvisioning';
import { isTextLlmCategory, getAdapterForCategory } from '../services/engineAdapters';
import { isAndroidNativeEngineAvailable, getNativeLlamaPlugin } from '../services/nativeLlamaBridge';
import { engine } from '../services/inferenceEngine';
import { loadEngineHubRecords } from '../services/engineHub';
import { INDEPENDENT_ENGINE_MODELS, getEngineModelSpecById } from '../services/multimodalCatalog';
import { EngineHubPanel } from './EngineHubPanel';

interface ModelManagerProps {
  initialSection?: 'catalog' | 'installed' | 'engines';
  downloadedModels: DownloadedModel[];
  setDownloadedModels: React.Dispatch<React.SetStateAction<DownloadedModel[]>>;
  activeModel: DownloadedModel | null;
  setActiveModel: (model: DownloadedModel | null) => void;
  onLaunchRunner: () => void;
  onOpenEngineStudio?: (engineId: EngineModalityId) => void;
}

const CATEGORY_ICONS: Record<ModelCategory, React.ReactNode> = {
  general: <Cpu className="w-4 h-4" />,
  coding: <Code2 className="w-4 h-4" />,
  image: <ImageIcon className="w-4 h-4" />,
  video: <Film className="w-4 h-4" />,
  music: <Music className="w-4 h-4" />,
  audio: <Mic className="w-4 h-4" />,
  translation: <Languages className="w-4 h-4" />,
};

export const ModelManager: React.FC<ModelManagerProps> = ({
  initialSection = 'catalog',
  downloadedModels,
  setDownloadedModels,
  activeModel,
  setActiveModel,
  onLaunchRunner,
  onOpenEngineStudio,
}) => {
  const [section, setSection] = useState<'catalog' | 'installed' | 'engines'>(initialSection);
  const [highlightedSpecId, setHighlightedSpecId] = useState<string | null>(null);
  const [hubRecords, setHubRecords] = useState<Record<string, EngineModelInstallRecord>>(() =>
    loadEngineHubRecords()
  );
  const [selectedCategory, setSelectedCategory] = useState<ModelCategory | 'all'>('all');
  const [installedCategory, setInstalledCategory] = useState<ModelCategory | 'all'>('all');
  const [sortBy, setSortBy] = useState<CatalogSortOption>('power');
  const [selectedFamily, setSelectedFamily] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState('');
  const [catalogModels, setCatalogModels] = useState<CatalogModel[]>(CURATED_MODEL_CATALOG);
  const [remoteModels, setRemoteModels] = useState<CatalogModel[]>([]);
  const [nextCursorUrl, setNextCursorUrl] = useState<string | null>(null);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [showOnlineHub, setShowOnlineHub] = useState<boolean>(true);
  const [repoInput, setRepoInput] = useState('');
  const [isImportingRepo, setIsImportingRepo] = useState(false);
  const [isLoadingDetailFiles, setIsLoadingDetailFiles] = useState(false);
  const [deviceHw, setDeviceHw] = useState<DeviceHardwareReport | null>(null);
  const [notifBanner, setNotifBanner] = useState<string | null>(null);
  const [showNotifRationale, setShowNotifRationale] = useState(false);
  const [isLoadingCatalog, setIsLoadingCatalog] = useState(false);
  const [loadingModelId, setLoadingModelId] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [importCategory, setImportCategory] = useState<ModelCategory>('general');
  const [importFeedback, setImportFeedback] = useState<string | null>(null);
  const [detailModel, setDetailModel] = useState<CatalogModel | null>(null);
  const [showGuide, setShowGuide] = useState(false);
  const [recommendedOnly, setRecommendedOnly] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const downloadControllersRef = useRef<Record<string, AbortController>>({});

  useEffect(() => {
    setSection(initialSection);
  }, [initialSection]);

  useEffect(() => {
    const syncHub = () => setHubRecords(loadEngineHubRecords());
    window.addEventListener('hooshEngineHubUpdated', syncHub);
    return () => window.removeEventListener('hooshEngineHubUpdated', syncHub);
  }, []);

  useEffect(() => {
    inspectDeviceHardware()
      .then(hw => {
        setDeviceHw(hw);
        engine.applyHardwareAutoTuning(hw.recommendedThreads, hw.recommendedContextSize);
      })
      .catch(() => {});
  }, []);

  const loadCatalogData = async (customQuery?: string, customFamily?: string) => {
    setIsLoadingCatalog(true);
    setErrorBanner(null);
    const activeQ = customQuery !== undefined ? customQuery : searchQuery;
    const activeF = customFamily !== undefined ? customFamily : selectedFamily;
    try {
      const res = await fetchDynamicGgufCatalog({
        query: activeQ,
        family: activeF,
        category: selectedCategory,
        sortBy,
        limit: 8,
      });
      setCatalogModels(res.curated);
      setRemoteModels(res.remote);
      setNextCursorUrl(res.nextCursorUrl);
    } catch {
      // fallback preserves curated models
    } finally {
      setIsLoadingCatalog(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    const initLoad = async () => {
      setIsLoadingCatalog(true);
      try {
        const res = await fetchDynamicGgufCatalog({
          query: searchQuery,
          family: selectedFamily,
          category: selectedCategory,
          sortBy,
          limit: 8,
        });
        if (!cancelled) {
          setCatalogModels(res.curated);
          setRemoteModels(res.remote);
          setNextCursorUrl(res.nextCursorUrl);
        }
      } catch {
        // fallback handled inside service
      } finally {
        if (!cancelled) setIsLoadingCatalog(false);
      }
    };
    initLoad();
    return () => {
      cancelled = true;
    };
  }, [selectedCategory, sortBy, selectedFamily]);

  useEffect(() => {
    return () => {
      Object.values(downloadControllersRef.current).forEach(ctrl => ctrl.abort());
    };
  }, []);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    await loadCatalogData();
  };

  const handleLoadMoreRemote = async () => {
    if (!nextCursorUrl || isLoadingMore) return;
    setIsLoadingMore(true);
    try {
      const res = await fetchDynamicGgufCatalog({
        query: searchQuery,
        family: selectedFamily,
        category: selectedCategory,
        sortBy,
        cursorUrl: nextCursorUrl,
        limit: 8,
      });
      setRemoteModels(prev => {
        const seen = new Set(prev.map(m => m.id));
        return [...prev, ...res.remote.filter(m => !seen.has(m.id))];
      });
      setNextCursorUrl(res.nextCursorUrl);
    } finally {
      setIsLoadingMore(false);
    }
  };

  const handleOpenModelDetail = async (model: CatalogModel) => {
    setDetailModel(model);
    if (model.isRemote && model.repoId) {
      setIsLoadingDetailFiles(true);
      try {
        const detailed = await fetchHuggingFaceModelDetails(model.repoId, model.category);
        if (detailed) {
          setDetailModel(prev => (prev?.id === model.id ? detailed : prev));
        }
      } catch {
        // keep initial list
      } finally {
        setIsLoadingDetailFiles(false);
      }
    }
  };

  const handleImportFromRepo = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorBanner(null);
    setImportFeedback(null);
    const parsed = parseHuggingFaceRepoInput(repoInput);
    if (!parsed) {
      setErrorBanner('فرمت شناسه یا لینک مخزن معتبر نیست. مثال: bartowski/Llama-3.2-3B-Instruct-GGUF یا لینک مخزن از huggingface.co');
      return;
    }
    setIsImportingRepo(true);
    try {
      const model = await fetchHuggingFaceModelDetails(parsed.repoId, selectedCategory);
      if (!model) {
        setErrorBanner('فایل GGUF در این مخزن پیدا نشد.');
        return;
      }
      setRemoteModels(prev => [model, ...prev.filter(m => m.id !== model.id)]);
      setRepoInput('');
      setImportFeedback(`مخزن «${parsed.repoId}» با ${model.ggufFiles.length} فایل GGUF به فهرست اضافه شد.`);
      setDetailModel(model);
    } catch (err: any) {
      setErrorBanner(err?.message || 'دریافت اطلاعات مخزن ناموفق بود.');
    } finally {
      setIsImportingRepo(false);
    }
  };

  const handleEnableDownloadNotifications = async () => {
    setShowNotifRationale(false);
    const res = await requestPermissionById('notifications', downloadedModels);
    if (res.granted) {
      setNotifBanner('اعلان پیشرفت دانلود با موفقیت فعال شد.');
    } else if (res.status === 'permanently_denied') {
      setNotifBanner(getAndroidSettingsGuideText());
    } else {
      setNotifBanner('اعلان غیرفعال ماند؛ دانلود فایل‌ها بدون نمایش اعلان هم با سرعت کامل انجام می‌شود.');
    }
  };

  // Real streaming HTTP download: Android native FileOutputStream OR browser OPFS/Blob
  const executeRealDownload = async (
    downloadId: string,
    url: string,
    category: ModelCategory,
    filename: string,
    expectedSize: number
  ) => {
    if (!url || !url.startsWith('https://')) {
      const msg = 'این دسته یا مدل فاقد موتور بومی یا لینک فایل GGUF معتبر برای دانلود است.';
      setErrorBanner(msg);
      setDownloadedModels(prev =>
        prev.map(m =>
          m.id === downloadId
            ? { ...m, status: 'error', downloadSpeed: undefined, errorMessage: msg }
            : m
        )
      );
      return;
    }

    if (isAndroidNativeEngineAvailable()) {
      const plugin = getNativeLlamaPlugin();
      let progressListener: { remove: () => Promise<void> } | null = null;
      try {
        progressListener = await plugin.addListener('downloadProgress', ev => {
          if (ev.downloadId !== downloadId) return;
          const speedText = ev.speedBytesPerSec > 0 ? `${formatBytes(ev.speedBytesPerSec)}/s` : '...';
          setDownloadedModels(prev =>
            prev.map(m =>
              m.id === downloadId
                ? {
                    ...m,
                    status: 'downloading',
                    progress: ev.progress,
                    downloadSpeed: speedText,
                  }
                : m
            )
          );
        });

        const result = await plugin.downloadModel({
          downloadId,
          url,
          category,
          filename,
          expectedSize,
        });

        setDownloadedModels(prev =>
          prev.map(m =>
            m.id === downloadId
              ? {
                  ...m,
                  filePath: result.filePath,
                  fileSize: result.fileSize,
                  fileSizeFormatted: formatBytes(result.fileSize),
                  status: 'ready',
                  progress: 100,
                  verifiedGguf: result.verifiedGguf,
                  ggufVersion: result.ggufVersion,
                  runtimeBackend: 'android_jni',
                  downloadSpeed: undefined,
                  errorMessage: undefined,
                }
              : m
          )
        );
      } catch (err: any) {
        if (String(err?.message || '').includes('CANCELLED')) {
          return;
        }
        const msg = err?.message || 'دانلود مدل در حافظه گوشی با خطا متوقف شد.';
        setErrorBanner(msg);
        setDownloadedModels(prev =>
          prev.map(m =>
            m.id === downloadId
              ? { ...m, status: 'error', downloadSpeed: undefined, errorMessage: msg }
              : m
          )
        );
      } finally {
        if (progressListener) {
          await progressListener.remove().catch(() => {});
        }
      }
      return;
    }

    const controller = new AbortController();
    downloadControllersRef.current[downloadId] = controller;

    let writable: FileSystemWritableFileStream | null = null;
    const fallbackChunks: Uint8Array[] = [];

    try {
      const response = await fetch(url, { signal: controller.signal });
      if (!response.ok) {
        throw new Error(`خطای دریافت فایل (کد ${response.status})`);
      }

      const contentLengthHeader = response.headers.get('content-length');
      const totalBytes = contentLengthHeader ? Number(contentLengthHeader) : expectedSize;
      const reader = response.body?.getReader();

      if (!reader) {
        throw new Error('مرورگر امکان دریافت جریانی فایل را ندارد.');
      }

      if (typeof navigator !== 'undefined' && navigator.storage?.getDirectory) {
        try {
          const root = await navigator.storage.getDirectory();
          const appDir = await root.getDirectoryHandle('HooshOffline', { create: true });
          const modelsDir = await appDir.getDirectoryHandle('models', { create: true });
          const catDir = await modelsDir.getDirectoryHandle(category, { create: true });
          const fileHandle = await catDir.getFileHandle(filename, { create: true });
          writable = await fileHandle.createWritable();
        } catch {
          writable = null;
        }
      }

      let receivedBytes = 0;
      let lastTick = performance.now();
      let bytesSinceTick = 0;
      let firstChunkVerified = !/\.gguf$/i.test(filename);

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          if (!firstChunkVerified && value.byteLength >= 4) {
            firstChunkVerified = true;
            const magic = String.fromCharCode(value[0], value[1], value[2], value[3]);
            if (magic !== 'GGUF') {
              throw new Error('فایل دریافتی دارای سربرگ معتبر GGUF نیست (ممکن است لینک مسدود یا خراب باشد).');
            }
          }
          if (writable) {
            await writable.write(value);
          } else {
            fallbackChunks.push(value);
          }
          receivedBytes += value.byteLength;
          bytesSinceTick += value.byteLength;

          const now = performance.now();
          const elapsedSec = (now - lastTick) / 1000;
          if (elapsedSec >= 0.35 || receivedBytes >= totalBytes) {
            const pct = totalBytes > 0 ? Math.min(99, Math.round((receivedBytes / totalBytes) * 100)) : 50;
            const speedText = `${formatBytes(bytesSinceTick / Math.max(0.1, elapsedSec))}/s`;
            lastTick = now;
            bytesSinceTick = 0;

            setDownloadedModels(prev =>
              prev.map(m =>
                m.id === downloadId
                  ? {
                      ...m,
                      status: 'downloading',
                      progress: pct,
                      downloadSpeed: speedText,
                    }
                  : m
              )
            );
          }
        }
      }

      if (writable) {
        await writable.close();
        writable = null;
      } else if (fallbackChunks.length > 0) {
        registerLocalModelBlob(downloadId, new Blob(fallbackChunks as unknown as BlobPart[]));
      }

      if (receivedBytes <= 0 || (totalBytes > 0 && receivedBytes < totalBytes * 0.98)) {
        throw new Error('دانلود فایل ناقص متوقف شد. لطفاً مجدداً تلاش کنید.');
      }

      delete downloadControllersRef.current[downloadId];
      setDownloadedModels(prev =>
        prev.map(m =>
          m.id === downloadId
            ? {
                ...m,
                fileSize: receivedBytes || m.fileSize,
                fileSizeFormatted: receivedBytes ? formatBytes(receivedBytes) : m.fileSizeFormatted,
                status: 'ready',
                progress: 100,
                verifiedGguf: true,
                runtimeBackend: 'web_wasm',
                downloadSpeed: undefined,
                errorMessage: undefined,
              }
            : m
        )
      );

      if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
        try {
          new Notification('هوش آفلاین', {
            body: `دانلود فایل ${filename} تکمیل شد و آماده اجراست.`,
          });
        } catch {
          // ignore browser notification restrictions
        }
      }
    } catch (err: any) {
      if (writable) {
        try {
          await writable.abort();
        } catch {
          // ignore
        }
      }
      delete downloadControllersRef.current[downloadId];
      if (err?.name === 'AbortError') {
        return;
      }
      const msg =
        err?.message && (err.message.includes('GGUF') || err.message.includes('ناقص') || err.message.includes('کد'))
          ? err.message
          : 'اتصال به سرور دانلود برقرار نشد یا فایل ناقص دریافت شد. اینترنت را بررسی کنید یا فایل مدل را از حافظه گوشی وارد نمایید.';
      setErrorBanner(msg);
      setDownloadedModels(prev =>
        prev.map(m =>
          m.id === downloadId
            ? {
                ...m,
                status: 'error',
                downloadSpeed: undefined,
                errorMessage: msg,
              }
            : m
        )
      );
    }
  };

  const startDownload = (model: CatalogModel, file: GgufFileInfo) => {
    if (!isTextLlmCategory(model.category) || !getAdapterForCategory(model.category).implemented) {
      setErrorBanner(getAdapterForCategory(model.category).statusMessage);
      return;
    }
    if (!file.downloadUrl) {
      setErrorBanner('لینک معتبر GGUF برای این مورد ثبت نشده است.');
      return;
    }

    const downloadId = `${model.id}_${file.filename}`;
    const existing = downloadedModels.find(m => m.id === downloadId);
    if (existing && existing.status === 'downloading') return;
    setErrorBanner(null);

    const internalRoot = getAppInternalRootPath();
    const newModel: DownloadedModel = {
      id: downloadId,
      name: model.modelName,
      category: model.category,
      purposeSummary: model.purposeSummary,
      exactCapabilities: model.exactCapabilities,
      filename: file.filename,
      filePath: `${internalRoot}/models/${model.category}/${file.filename}`,
      fileSize: file.size,
      fileSizeFormatted: file.sizeFormatted,
      quantization: file.quantization,
      ramRequired: file.ramRequired,
      downloadDate: new Date().toLocaleDateString('fa-IR'),
      isActive: false,
      isLoaded: false,
      verifiedGguf: true,
      ggufVersion: 3,
      status: 'downloading',
      progress: 0,
      downloadSpeed: 'در حال اتصال...',
      downloadUrl: file.downloadUrl,
      storageLocation: 'app_internal',
      runtimeBackend: isAndroidNativeEngineAvailable() ? 'android_jni' : 'web_wasm',
    };

    setDownloadedModels(prev => [newModel, ...prev.filter(m => m.id !== downloadId)]);
    executeRealDownload(downloadId, file.downloadUrl, model.category, file.filename, file.size);
  };

  const pauseDownload = (downloadId: string) => {
    if (isAndroidNativeEngineAvailable()) {
      getNativeLlamaPlugin().cancelDownload({ downloadId, keepPartial: true }).catch(() => {});
    }
    if (downloadControllersRef.current[downloadId]) {
      downloadControllersRef.current[downloadId].abort();
      delete downloadControllersRef.current[downloadId];
    }
    setDownloadedModels(prev =>
      prev.map(m => (m.id === downloadId ? { ...m, status: 'paused', downloadSpeed: undefined } : m))
    );
  };

  const retryDownload = (model: DownloadedModel) => {
    if (model.downloadUrl) {
      setErrorBanner(null);
      const isResumingPaused = model.status === 'paused';
      setDownloadedModels(prev =>
        prev.map(m =>
          m.id === model.id
            ? {
                ...m,
                status: 'downloading',
                progress: isResumingPaused ? m.progress : 0,
                errorMessage: undefined,
                downloadSpeed: isResumingPaused ? 'در حال ادامه دانلود...' : 'در حال اتصال مجدد...',
              }
            : m
        )
      );
      executeRealDownload(model.id, model.downloadUrl, model.category, model.filename, model.fileSize);
      return;
    }
    const matchCatalog = [...CURATED_MODEL_CATALOG, ...remoteModels].find(c =>
      c.ggufFiles.some(f => `${c.id}_${f.filename}` === model.id)
    );
    const file = matchCatalog?.ggufFiles.find(f => `${matchCatalog.id}_${f.filename}` === model.id);
    if (!matchCatalog || !file) {
      setErrorBanner('آدرس دانلود این مدل برای تلاش مجدد پیدا نشد؛ از فروشگاه دوباره اقدام کنید.');
      return;
    }
    startDownload(matchCatalog, file);
  };

  const cancelDownload = (downloadId: string) => {
    if (isAndroidNativeEngineAvailable()) {
      getNativeLlamaPlugin().cancelDownload({ downloadId, keepPartial: false }).catch(() => {});
    }
    if (downloadControllersRef.current[downloadId]) {
      downloadControllersRef.current[downloadId].abort();
      delete downloadControllersRef.current[downloadId];
    }
    const target = downloadedModels.find(m => m.id === downloadId);
    if (target) {
      deleteModelFileFromStorage(target).catch(() => {});
    }
    setDownloadedModels(prev => prev.filter(m => m.id !== downloadId));
  };

  const deleteModel = async (modelId: string) => {
    if (activeModel?.id === modelId) {
      await engine.unloadModel();
      setActiveModel(null);
    }
    const target = downloadedModels.find(m => m.id === modelId);
    if (target) {
      await deleteModelFileFromStorage(target);
    }
    setDownloadedModels(prev => prev.filter(m => m.id !== modelId));
  };

  const handleLoadAndRun = async (model: DownloadedModel, launchAfter = false) => {
    setErrorBanner(null);
    setLoadingModelId(model.id);
    try {
      await engine.loadModel(model);
      setDownloadedModels(prev =>
        prev.map(m => ({
          ...m,
          isActive: m.id === model.id,
          isLoaded: m.id === model.id,
        }))
      );
      setActiveModel({
        ...model,
        isActive: true,
        isLoaded: true,
      });
      if (launchAfter) {
        setDetailModel(null);
        onLaunchRunner();
      }
    } catch (e: any) {
      setErrorBanner(e?.message || 'خطا در بارگذاری فایل مدل در حافظه.');
    } finally {
      setLoadingModelId(null);
    }
  };

  const handleUnloadModel = async () => {
    setLoadingModelId('unloading');
    await engine.unloadModel();
    setDownloadedModels(prev => prev.map(m => ({ ...m, isActive: false, isLoaded: false })));
    setActiveModel(null);
    setLoadingModelId(null);
  };

  const handleOpenDeviceFilePicker = async () => {
    setErrorBanner(null);
    setImportFeedback(null);
    if (isAndroidNativeEngineAvailable()) {
      try {
        const res = await getNativeLlamaPlugin().pickAndImportGgufFile({
          category: importCategory,
        });
        const modelId = `local_${res.filename}_${res.fileSize}`;
        const imported: DownloadedModel = {
          id: modelId,
          name: res.filename.replace(/\.gguf$/i, ''),
          category: importCategory,
          purposeSummary: `${MODEL_CATEGORIES[importCategory].title} — واردشده از حافظه گوشی.`,
          exactCapabilities: MODEL_CATEGORIES[importCategory].useCases,
          filename: res.filename,
          filePath: res.filePath,
          fileSize: res.fileSize,
          fileSizeFormatted: formatBytes(res.fileSize),
          quantization: res.filename.match(/(Q[2-8]_[A-Z0-9_]+|F16|BF16)/i)?.[1]?.toUpperCase() || 'Q4_K_M',
          ramRequired: `${Math.max(0.5, (res.fileSize / (1024 * 1024 * 1024)) * 1.25).toFixed(1)} GB RAM`,
          downloadDate: new Date().toLocaleDateString('fa-IR'),
          isActive: false,
          isLoaded: false,
          verifiedGguf: res.verifiedGguf,
          ggufVersion: res.ggufVersion,
          status: 'ready',
          progress: 100,
          storageLocation: 'app_internal',
          runtimeBackend: 'android_jni',
        };
        setDownloadedModels(prev => [imported, ...prev.filter(m => m.id !== modelId)]);
        setInstalledCategory(importCategory);
        setSection('installed');
        setImportFeedback(`فایل «${res.filename}» با کپی واقعی در حافظه داخلی و بررسی سربرگ GGUF آماده اجرا شد.`);
      } catch (err: any) {
        if (!String(err?.message || '').includes('CANCELLED')) {
          setErrorBanner(err?.message || 'وارد کردن فایل GGUF از حافظه گوشی ناموفق بود.');
        }
      }
      return;
    }
    fileInputRef.current?.click();
  };

  const handleLocalFileImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorBanner(null);
    setImportFeedback(null);

    try {
      const info = await inspectLocalGgufFile(file);
      if (!info.isValidMagic) {
        setErrorBanner('فایل انتخاب‌شده دارای سربرگ استاندارد GGUF نیست و نمی‌تواند در موتور آفلاین اجرا شود.');
        return;
      }

      const modelId = `local_${file.name}_${file.size}`;
      const chosenCategory = importCategory || info.suggestedCategory;

      registerLocalModelBlob(modelId, file);
      const savedOpfs = await saveModelBlobToOpfs(chosenCategory, file.name, file);

      const internalRoot = getAppInternalRootPath();
      const imported: DownloadedModel = {
        id: modelId,
        name: file.name.replace(/\.(gguf|bin|onnx|pth|safetensors)$/i, ''),
        category: chosenCategory,
        purposeSummary: `${MODEL_CATEGORIES[chosenCategory].title} — اضافه‌شده از حافظه گوشی.`,
        exactCapabilities: MODEL_CATEGORIES[chosenCategory].useCases,
        filename: file.name,
        filePath: `${internalRoot}/models/${chosenCategory}/${file.name}`,
        fileSize: file.size || 1024,
        fileSizeFormatted: info.sizeFormatted,
        quantization: info.quantization,
        ramRequired: info.ramRequired,
        downloadDate: new Date().toLocaleDateString('fa-IR'),
        isActive: false,
        isLoaded: false,
        verifiedGguf: info.isValidMagic,
        ggufVersion: info.version,
        status: 'ready',
        progress: 100,
        storageLocation: savedOpfs ? 'app_internal' : 'local_file',
        runtimeBackend: 'web_wasm',
      };

      setDownloadedModels(prev => [imported, ...prev.filter(m => m.id !== modelId)]);
      setInstalledCategory(chosenCategory);
      setSection('installed');
      setImportFeedback(`فایل معتبر GGUF «${file.name}» با موفقیت بررسی و آماده اجرا شد.`);
    } catch {
      setErrorBanner('خواندن فایل انتخاب‌شده ناموفق بود.');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const readyModels = downloadedModels.filter(m => m.status === 'ready');
  const totalStorageBytes = readyModels.reduce((acc, m) => acc + m.fileSize, 0);
  const totalStorageFormatted = `${(totalStorageBytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  const activeDownloadsCount = downloadedModels.filter(m => m.status === 'downloading').length;

  const visibleCuratedCatalog =
    recommendedOnly && deviceHw
      ? catalogModels.filter(m =>
          isModelRecommendedForHardware(
            m,
            deviceHw.ramEstimateGb,
            deviceHw.freeStorageGb,
            deviceHw.availableRamGb,
            totalStorageBytes
          )
        )
      : catalogModels;

  const visibleRemoteCatalog =
    recommendedOnly && deviceHw
      ? sortModels(
          remoteModels.filter(m =>
            isModelRecommendedForHardware(
              m,
              deviceHw.ramEstimateGb,
              deviceHw.freeStorageGb,
              deviceHw.availableRamGb,
              totalStorageBytes
            )
          ),
          sortBy
        )
      : sortModels(remoteModels, sortBy);

  const installedByCat = (cat: ModelCategory) =>
    downloadedModels.filter(m => m.category === cat);

  const visibleInstalled =
    installedCategory === 'all'
      ? downloadedModels
      : downloadedModels.filter(m => m.category === installedCategory);

  return (
    <div className="flex-1 flex flex-col overflow-hidden relative bg-slate-50 dark:bg-slate-950">
      <div className="flex-1 overflow-y-auto p-4 md:p-6 space-y-5">
        {/* Top Android Tabs & Storage Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white dark:bg-slate-900 p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <button
              onClick={onLaunchRunner}
              className="min-h-[40px] px-3 py-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 rounded-xl text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <ArrowRight className="w-4 h-4" />
              <span>چت</span>
            </button>

            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
              <button
                onClick={() => setSection('catalog')}
                className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                  section === 'catalog'
                    ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                <Download className="w-3.5 h-3.5" />
                <span>فروشگاه هوش ({CURATED_MODEL_CATALOG.length})</span>
              </button>

              <button
                onClick={() => setSection('engines')}
                className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                  section === 'engines'
                    ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                <PackageCheck className="w-3.5 h-3.5" />
                <span>
                  موتورهای چندرسانه‌ای ({Object.values(hubRecords).filter(r => r.status === 'ready').length}/{INDEPENDENT_ENGINE_MODELS.length})
                </span>
              </button>

              <button
                onClick={() => setSection('installed')}
                className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                  section === 'installed'
                    ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>مدل‌های من ({downloadedModels.length})</span>
                {activeDownloadsCount > 0 && (
                  <span className="text-[11px] font-mono text-amber-600 dark:text-amber-400 tabular-nums">
                    · {activeDownloadsCount}
                  </span>
                )}
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between sm:justify-end gap-3 text-xs text-slate-600 dark:text-slate-400">
            <div className="flex items-center gap-1.5">
              <HardDrive className="w-4 h-4 text-indigo-500 shrink-0" />
              <span>حافظه مصرفی:</span>
              <strong className="text-slate-900 dark:text-white font-mono tabular-nums">
                {totalStorageFormatted}
              </strong>
            </div>
            {activeModel && (
              <button
                onClick={handleUnloadModel}
                disabled={loadingModelId === 'unloading'}
                className="px-3 py-1.5 text-xs font-medium text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 rounded-lg whitespace-nowrap shrink-0"
              >
                تخلیه رم
              </button>
            )}
          </div>
        </div>

        {/* Feedback & Error Alerts */}
        {errorBanner && (
          <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorBanner}</span>
            </div>
            <button onClick={() => setErrorBanner(null)} className="p-1">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {importFeedback && (
          <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-xs">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{importFeedback}</span>
            </div>
            <button onClick={() => setImportFeedback(null)} className="p-1">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* ================================================================= */}
        {/* SECTION 1: 7 CATEGORIES + EXPANDED CATALOG                        */}
        {/* ================================================================= */}
        {section === 'catalog' && (
          <div className="space-y-5">
            {/* Download & Quality Guide */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
              <button
                onClick={() => setShowGuide(!showGuide)}
                className="w-full px-5 py-3.5 flex items-center justify-between gap-3 text-right hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
              >
                <div className="flex items-center gap-2.5">
                  <BookOpen className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                  <div>
                    <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                      راهنمای دانلود و انتخاب کیفیت متناسب با رم گوشی
                    </h2>
                  </div>
                </div>
                {showGuide ? (
                  <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
                )}
              </button>

              {showGuide && (
                <div className="px-5 pb-4 pt-2 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 md:grid-cols-3 gap-3 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 space-y-1">
                    <h3 className="font-bold text-slate-900 dark:text-white">۱. انتخاب دسته و کارایی</h3>
                    <p>۷ دسته تخصصی شامل گفتگو، کدنویسی، عکس، ویدیو، آهنگ‌سازی، صدا و ترجمه در دسترس است.</p>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 space-y-1">
                    <h3 className="font-bold text-slate-900 dark:text-white">۲. انتخاب نسخه کیفیت</h3>
                    <p>نسخه <strong className="font-mono">Q4_K_M</strong> بهترین تعادل برای اکثر گوشی‌هاست. برای گوشی‌های ضعیف <strong className="font-mono">Q2 / Q3</strong> را بزنید.</p>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 space-y-1">
                    <h3 className="font-bold text-slate-900 dark:text-white">۳. ذخیره در پوشه گوشی</h3>
                    <p>مدل‌های دانلودشده یا فایل‌های واردشده از حافظه در پوشه <strong className="font-mono">HooshOffline</strong> مدیریت می‌شوند.</p>
                  </div>
                </div>
              )}
            </div>

            {/* 7 Category Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {ALL_CATEGORY_IDS.map(catId => {
                const meta = MODEL_CATEGORIES[catId];
                const isSelected = selectedCategory === catId;
                const countInCatalog = CURATED_MODEL_CATALOG.filter(m => m.category === catId).length;

                return (
                  <button
                    key={catId}
                    onClick={() => setSelectedCategory(isSelected ? 'all' : catId)}
                    className={`text-right p-3.5 rounded-2xl border transition-all flex flex-col justify-between gap-2 ${
                      isSelected
                        ? 'bg-indigo-600 text-white border-indigo-600 shadow-md'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-indigo-400'
                    }`}
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <div
                          className={`w-8 h-8 rounded-xl flex items-center justify-center ${
                            isSelected
                              ? 'bg-white/20 text-white'
                              : 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400'
                          }`}
                        >
                          {CATEGORY_ICONS[catId]}
                        </div>
                        <span
                          className={`text-[11px] font-mono tabular-nums ${
                            isSelected ? 'text-indigo-100' : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {countInCatalog} مدل
                        </span>
                      </div>

                      <h3 className={`text-sm font-bold ${isSelected ? 'text-white' : 'text-slate-900 dark:text-white'}`}>
                        {meta.title}
                      </h3>
                      <p className={`text-[11px] leading-relaxed ${isSelected ? 'text-indigo-100' : 'text-slate-600 dark:text-slate-400'}`}>
                        {meta.subtitle}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Proprietary vs Open GGUF Notice */}
            <div className="p-4 rounded-2xl bg-amber-50/90 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-800/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <div className="space-y-0.5 text-xs leading-relaxed text-amber-900 dark:text-amber-200">
                  <strong className="block font-bold">
                    نکته درباره مدل‌های آفلاین GGUF در برابر سرویس‌های ابری
                  </strong>
                  <p>
                    مدل‌های اختصاصی و ابری مانند <span className="font-semibold">ChatGPT، Claude و Gemini</span> فایل وزن آفلاین GGUF برای دانلود محلی ارائه نمی‌دهند؛ در این بخش می‌توانید مدل‌های باز با فرمت GGUF (مانند Qwen، Llama، Gemma، Mistral، Phi و DeepSeek) را مستقیماً جستجو، وارد و اجرا کنید.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={async () => {
                  const perms = await checkRuntimePermissions();
                  const notif = perms.find(p => p.id === 'notifications');
                  if (notif?.status === 'granted') {
                    setNotifBanner('اعلان وضعیت دانلود روی این دستگاه از قبل فعال است.');
                  } else if (notif?.status === 'permanently_denied') {
                    setNotifBanner(getAndroidSettingsGuideText());
                  } else {
                    setShowNotifRationale(true);
                  }
                }}
                className="min-h-[38px] px-3 py-1.5 bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 text-[11px] font-semibold rounded-xl flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Bell className="w-3.5 h-3.5" />
                <span>اعلان دانلود</span>
              </button>
            </div>

            {showNotifRationale && (
              <div className="p-4 rounded-2xl bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 space-y-2.5 text-xs">
                <h3 className="font-bold text-indigo-900 dark:text-indigo-200">
                  فعال‌سازی اعلان پیشرفت دانلود (اختیاری)
                </h3>
                <p className="text-indigo-800 dark:text-indigo-300 leading-relaxed">
                  برای نمایش پیام تکمیل یا پیشرفت دانلود مدل‌های حجیم در اندروید ۱۳ به بالا نیاز به مجوز اعلان است. حتی در صورت رد کردن، دانلود فایل‌ها بدون مشکل انجام می‌شود.
                </p>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowNotifRationale(false)}
                    className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-medium"
                  >
                    بعداً
                  </button>
                  <button
                    type="button"
                    onClick={handleEnableDownloadNotifications}
                    className="px-4 py-1.5 rounded-lg bg-indigo-600 text-white font-semibold"
                  >
                    اجازه نمایش اعلان
                  </button>
                </div>
              </div>
            )}

            {notifBanner && (
              <div className="flex items-center justify-between gap-2 p-3 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 text-xs text-indigo-900 dark:text-indigo-200">
                <span>{notifBanner}</span>
                <div className="flex items-center gap-2 shrink-0">
                  {canOpenNativeAppSettings() && (
                    <button
                      type="button"
                      onClick={() => openNativeAppSettings()}
                      className="px-2.5 py-1 rounded-lg bg-indigo-600 text-white text-[11px] font-semibold"
                    >
                      تنظیمات برنامه
                    </button>
                  )}
                  <button onClick={() => setNotifBanner(null)} className="p-1">
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

            {/* Direct Repo URL / ID Importer + Family Filter + Sorting */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-3.5">
              <form onSubmit={handleImportFromRepo} className="flex flex-col sm:flex-row gap-2">
                <div className="relative flex-1">
                  <Link2 className="absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                  <input
                    type="text"
                    value={repoInput}
                    onChange={e => setRepoInput(e.target.value)}
                    dir="ltr"
                    placeholder="owner/repo-GGUF (e.g. bartowski/Llama-3.2-3B-Instruct-GGUF)"
                    className="w-full min-h-[42px] pl-3 pr-10 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <button
                  type="submit"
                  disabled={isImportingRepo || !repoInput.trim()}
                  className="min-h-[42px] px-4 py-2 bg-slate-900 dark:bg-indigo-600 hover:bg-slate-800 dark:hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold rounded-xl flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  {isImportingRepo ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Globe className="w-3.5 h-3.5" />}
                  <span>افزودن مخزن GGUF با لینک یا شناسه</span>
                </button>
              </form>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 ml-1">
                    خانواده مدل‌های باز:
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedFamily('')}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                      selectedFamily === ''
                        ? 'bg-indigo-600 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    همه
                  </button>
                  {MODEL_FAMILY_CHIPS.map(fam => (
                    <button
                      key={fam}
                      type="button"
                      onClick={() => setSelectedFamily(selectedFamily === fam ? '' : fam)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-semibold transition-colors ${
                        selectedFamily === fam
                          ? 'bg-indigo-600 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200'
                      }`}
                    >
                      {fam}
                    </button>
                  ))}
                </div>

                {deviceHw && (
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    {deviceHw.deviceDisplayName ? `${deviceHw.deviceDisplayName} · ` : ''}
                    {deviceHw.abi ? <span className="font-mono">{deviceHw.abi} · </span> : null}
                    <strong className="text-slate-800 dark:text-slate-200 font-mono">
                      {deviceHw.availableRamGb
                        ? `${deviceHw.availableRamGb} GB رم آزاد`
                        : deviceHw.ramEstimateGb
                        ? `${deviceHw.ramEstimateGb} GB RAM`
                        : 'استاندارد'}
                    </strong>
                    {deviceHw.freeStorageGb !== null && (
                      <> · <strong className="font-mono">{deviceHw.freeStorageGb} GB</strong> فضای آزاد</>
                    )}
                  </span>
                )}
              </div>

              {deviceHw && (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-3 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/35 border border-indigo-200/80 dark:border-indigo-800/60">
                  <div className="space-y-0.5 text-[11px] text-indigo-950 dark:text-indigo-100">
                    <div className="font-bold flex items-center gap-1.5">
                      <Cpu className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                      <span>
                        تشخیص خودکار سخت‌افزار ({deviceHw.cpuCores} هسته
                        {deviceHw.is64Bit === false ? ' · 32-bit' : ' · 64-bit'}
                        {deviceHw.ramEstimateGb ? ` · ${deviceHw.ramEstimateGb} GB کل رم` : ''})
                      </span>
                    </div>
                    <p className="text-indigo-800 dark:text-indigo-300 leading-relaxed">
                      {deviceHw.hardwareSummaryFa}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setRecommendedOnly(v => !v)}
                    className={`min-h-[36px] px-3 py-1.5 rounded-xl text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                      recommendedOnly
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : 'bg-white dark:bg-slate-800 border border-indigo-200 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300'
                    }`}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>{recommendedOnly ? 'نمایش همه مدل‌ها' : 'فقط مدل‌های سازگار با گوشی من'}</span>
                  </button>
                </div>
              )}
            </div>

            {/* Filter Chips, Sort & Search */}
            <div className="space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-fit">
                  <button
                    onClick={() => setSelectedCategory('all')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      selectedCategory === 'all'
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    همه ({CURATED_MODEL_CATALOG.length})
                  </button>
                  {ALL_CATEGORY_IDS.map(catId => (
                    <button
                      key={catId}
                      onClick={() => setSelectedCategory(catId)}
                      className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        selectedCategory === catId
                          ? 'bg-white dark:bg-slate-800 text-indigo-600 dark:text-indigo-400 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {CATEGORY_ICONS[catId]}
                      <span>{MODEL_CATEGORIES[catId].title}</span>
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-fit shrink-0">
                  {[
                    { id: 'power', label: 'بیشترین قدرت' },
                    { id: 'lightest', label: 'سبک‌ترین رم' },
                    { id: 'downloads', label: 'پردانلودترین' },
                    { id: 'likes', label: 'محبوب‌ترین' },
                    { id: 'recent', label: 'جدیدترین' },
                  ].map(s => (
                    <button
                      key={s.id}
                      onClick={() => setSortBy(s.id as CatalogSortOption)}
                      className={`px-2.5 py-1.5 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                        sortBy === s.id
                          ? 'bg-white dark:bg-slate-800 text-indigo-600 dark:text-indigo-400 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>

              <form onSubmit={handleSearch} className="flex gap-2">
                <div className="relative flex-1">
                  <Search className="absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={e => setSearchQuery(e.target.value)}
                    placeholder="جستجوی نام مدل (Qwen، Llama، Gemma، Mistral، Phi، DeepSeek) یا کاربرد..."
                    className="w-full min-h-[44px] pl-4 pr-10 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl text-sm text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <button
                  type="submit"
                  disabled={isLoadingCatalog}
                  className="min-h-[44px] px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium rounded-xl transition-colors flex items-center gap-2 whitespace-nowrap shrink-0"
                >
                  {isLoadingCatalog ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
                  <span>جستجو</span>
                </button>
              </form>
            </div>

            {/* Curated + Dynamic Open GGUF Model Cards */}
            {isLoadingCatalog ? (
              <div className="flex flex-col items-center justify-center py-14 space-y-3 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800">
                <RefreshCw className="w-7 h-7 text-indigo-600 animate-spin" />
                <p className="text-sm text-slate-500">در حال بارگذاری فهرست مدل‌ها...</p>
              </div>
            ) : visibleCuratedCatalog.length === 0 && visibleRemoteCatalog.length === 0 ? (
              <div className="text-center py-14 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-2">
                <AlertCircle className="w-10 h-10 text-amber-500 mx-auto" />
                <h3 className="text-base font-bold text-slate-800 dark:text-slate-200">مدلی پیدا نشد</h3>
                <p className="text-xs text-slate-500">
                  {recommendedOnly
                    ? 'با حافظه آزاد فعلی دستگاه در این فیلتر مدلی یافت نشد؛ می‌توانید فیلتر «فقط مدل‌های سازگار با گوشی من» را بردارید.'
                    : 'عبارت جستجو را تغییر دهید یا فیلتر دسته را بردارید.'}
                </p>
              </div>
            ) : (
              <div className="space-y-6">
                {visibleCuratedCatalog.length > 0 && (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    {visibleCuratedCatalog.map((model, idx) => {
                      const catMeta = MODEL_CATEGORIES[model.category];
                      const primaryFile = model.ggufFiles[0];
                      const primaryId = primaryFile ? `${model.id}_${primaryFile.filename}` : '';
                      const existingPrimary = downloadedModels.find(m => m.id === primaryId);
                      const compat = evaluateHardwareCompatibility(
                        model.minRamGb,
                        primaryFile?.size || 0,
                        deviceHw?.ramEstimateGb ?? null,
                        deviceHw?.freeStorageGb ?? null,
                        totalStorageBytes,
                        deviceHw?.availableRamGb ?? null
                      );
                      const isRunnableCategory = isTextLlmCategory(model.category);

                      return (
                        <div
                          key={model.id}
                          onClick={() => handleOpenModelDetail(model)}
                          role="button"
                          tabIndex={0}
                          onKeyDown={e => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              handleOpenModelDetail(model);
                            }
                          }}
                          className="cursor-pointer bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-indigo-400 dark:hover:border-indigo-500 rounded-2xl p-4 md:p-5 flex flex-col justify-between gap-3.5 transition-colors"
                        >
                          <div className="space-y-2.5">
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                                  <span className="font-bold text-indigo-600 dark:text-indigo-400 tabular-nums">
                                    رتبه {idx + 1} · {model.tierLabel}
                                  </span>
                                  <span aria-hidden="true">·</span>
                                  <span>{catMeta.title}</span>
                                  <span aria-hidden="true">·</span>
                                  <span>سرعت: {model.speedRating}</span>
                                </div>
                                <h3 className="text-base font-bold text-slate-900 dark:text-white mt-1 truncate">
                                  {model.modelName}
                                </h3>
                              </div>

                              <div className="text-left shrink-0">
                                <span className="text-xs font-mono font-bold text-slate-900 dark:text-white tabular-nums block">
                                  کارایی {model.powerScore}/100
                                </span>
                                <span className="text-[11px] text-slate-500 tabular-nums">
                                  حداقل {model.minRamGb} GB رم
                                </span>
                              </div>
                            </div>

                            <div className="w-full h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                              <div
                                className="h-full bg-indigo-600 dark:bg-indigo-500 rounded-full"
                                style={{ width: `${model.powerScore}%` }}
                              />
                            </div>

                            <div
                              className={`text-[11px] font-semibold flex items-center gap-1.5 ${
                                compat.level === 'compatible'
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : compat.level === 'tight'
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : 'text-rose-600 dark:text-rose-400'
                              }`}
                            >
                              {compat.level === 'compatible' ? (
                                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                              ) : (
                                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                              )}
                              <span>{compat.badgeText}</span>
                            </div>

                            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                              {model.purposeSummary}
                            </p>

                            <ul className="space-y-1 text-[11px] text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/50 p-2.5 rounded-xl">
                              {model.exactCapabilities.slice(0, 2).map((cap, i) => (
                                <li key={i}>• {cap}</li>
                              ))}
                            </ul>
                          </div>

                          <div
                            className="border-t border-slate-100 dark:border-slate-800 pt-3 flex items-center justify-between gap-2"
                            onClick={e => e.stopPropagation()}
                          >
                            <button
                              onClick={() => handleOpenModelDetail(model)}
                              className="min-h-[38px] px-2.5 py-1.5 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap"
                            >
                              <Info className="w-3.5 h-3.5" />
                              <span>کارایی دقیق و کیفیت‌ها ({model.ggufFiles.length})</span>
                            </button>

                            {primaryFile && (() => {
                              const spec = model.multimodalSpecId
                                ? getEngineModelSpecById(model.multimodalSpecId)
                                : undefined;
                              const hubRec = spec ? hubRecords[spec.id] : undefined;
                              if (spec) {
                                return hubRec?.status === 'ready' ? (
                                  <button
                                    onClick={() => {
                                      if (onOpenEngineStudio) {
                                        onOpenEngineStudio(spec.engineId);
                                      } else {
                                        setHighlightedSpecId(spec.id);
                                        setSection('engines');
                                      }
                                    }}
                                    className="min-h-[38px] px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0"
                                  >
                                    <Play className="w-3.5 h-3.5" />
                                    <span>اجرا در استودیو</span>
                                  </button>
                                ) : (
                                  <button
                                    onClick={() => {
                                      setHighlightedSpecId(spec.id);
                                      setSection('engines');
                                    }}
                                    className="min-h-[38px] px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0"
                                  >
                                    <PackageCheck className="w-3.5 h-3.5" />
                                    <span>نصب از مرکز موتورها</span>
                                  </button>
                                );
                              }
                              if (!isRunnableCategory || !primaryFile.downloadUrl) {
                                return (
                                  <button
                                    onClick={() => setSection('engines')}
                                    className="min-h-[38px] px-3 py-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-indigo-50 text-indigo-600 dark:text-indigo-400 text-[11px] font-semibold rounded-lg whitespace-nowrap"
                                  >
                                    مرکز موتورهای مستقل
                                  </button>
                                );
                              }
                              if (existingPrimary?.status === 'ready') {
                                return (
                                  <button
                                    onClick={() => handleLoadAndRun(existingPrimary, true)}
                                    className="min-h-[38px] px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0"
                                  >
                                    <Play className="w-3.5 h-3.5" />
                                    <span>اجرا</span>
                                  </button>
                                );
                              }
                              if (existingPrimary?.status === 'downloading') {
                                return (
                                  <span className="text-xs font-mono text-amber-600 dark:text-amber-400 tabular-nums">
                                    {existingPrimary.progress}%
                                  </span>
                                );
                              }
                              return (
                                <button
                                  onClick={() => startDownload(model, primaryFile)}
                                  className="min-h-[38px] px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0"
                                >
                                  <Download className="w-3.5 h-3.5" />
                                  <span>دانلود ({primaryFile.sizeFormatted})</span>
                                </button>
                              );
                            })()}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Dynamic Open GGUF Repositories Explorer */}
                <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Globe className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                      <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                        مخازن زنده مدل‌های باز GGUF ({visibleRemoteCatalog.length})
                      </h2>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowOnlineHub(h => !h)}
                      className="text-xs font-semibold text-indigo-600 dark:text-indigo-400"
                    >
                      {showOnlineHub ? 'مخفی کردن' : 'نمایش مخازن زنده'}
                    </button>
                  </div>

                  {showOnlineHub && visibleRemoteCatalog.length > 0 && (
                    <>
                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                        {visibleRemoteCatalog.map(model => {
                          const catMeta = MODEL_CATEGORIES[model.category];
                          const primaryFile = model.ggufFiles[0];
                          const primaryId = primaryFile ? `${model.id}_${primaryFile.filename}` : '';
                          const existingPrimary = downloadedModels.find(m => m.id === primaryId);
                          const isRunnableRemote = isTextLlmCategory(model.category);
                          const compat = evaluateHardwareCompatibility(
                            model.minRamGb,
                            primaryFile?.size || 0,
                            deviceHw?.ramEstimateGb ?? null,
                            deviceHw?.freeStorageGb ?? null,
                            totalStorageBytes,
                            deviceHw?.availableRamGb ?? null
                          );

                          return (
                            <div
                              key={model.id}
                              onClick={() => handleOpenModelDetail(model)}
                              role="button"
                              tabIndex={0}
                              onKeyDown={e => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  handleOpenModelDetail(model);
                                }
                              }}
                              className="cursor-pointer bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-indigo-400 rounded-2xl p-4 flex flex-col justify-between gap-3 transition-colors"
                            >
                              <div className="space-y-2">
                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0">
                                    <span className="text-[11px] font-mono text-indigo-600 dark:text-indigo-400 block truncate" dir="ltr">
                                      {model.repoId}
                                    </span>
                                    <h3 className="text-sm font-bold text-slate-900 dark:text-white mt-0.5 truncate">
                                      {model.modelName}
                                    </h3>
                                  </div>
                                  <span className="text-[11px] text-slate-500 font-mono tabular-nums shrink-0">
                                    {model.downloads.toLocaleString('en-US')} دانلود
                                  </span>
                                </div>

                                <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                                  <span>{catMeta.title}</span>
                                  <span aria-hidden="true">·</span>
                                  <span>{model.ggufFiles.length} فایل</span>
                                  <span aria-hidden="true">·</span>
                                  <span
                                    className={
                                      compat.level === 'compatible'
                                        ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                                        : compat.level === 'tight'
                                        ? 'text-amber-600 dark:text-amber-400 font-semibold'
                                        : 'text-rose-600 dark:text-rose-400 font-semibold'
                                    }
                                  >
                                    {compat.badgeText}
                                  </span>
                                </div>
                              </div>

                              <div
                                className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2"
                                onClick={e => e.stopPropagation()}
                              >
                                <button
                                  onClick={() => handleOpenModelDetail(model)}
                                  className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 flex items-center gap-1"
                                >
                                  <Info className="w-3.5 h-3.5" />
                                  <span>مشاهده فایل‌ها و جزئیات</span>
                                </button>

                                {primaryFile && (
                                  !isRunnableRemote || !primaryFile.downloadUrl ? (
                                    <button
                                      onClick={() => setSection('engines')}
                                      className="px-3 py-1.5 bg-slate-100 dark:bg-slate-800 text-indigo-600 dark:text-indigo-400 text-[11px] font-semibold rounded-lg whitespace-nowrap"
                                    >
                                      مدیریت در مرکز موتورها
                                    </button>
                                  ) : existingPrimary?.status === 'ready' ? (
                                    <button
                                      onClick={() => handleLoadAndRun(existingPrimary, true)}
                                      className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-lg flex items-center gap-1"
                                    >
                                      <Play className="w-3.5 h-3.5" />
                                      <span>اجرا</span>
                                    </button>
                                  ) : existingPrimary?.status === 'downloading' ? (
                                    <span className="text-xs font-mono text-amber-600 dark:text-amber-400 tabular-nums">
                                      {existingPrimary.progress}%
                                    </span>
                                  ) : (
                                    <button
                                      onClick={() => startDownload(model, primaryFile)}
                                      className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-lg flex items-center gap-1"
                                    >
                                      <Download className="w-3.5 h-3.5" />
                                      <span>{primaryFile.quantization} · {primaryFile.sizeFormatted}</span>
                                    </button>
                                  )
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {nextCursorUrl && (
                        <div className="flex justify-center pt-2">
                          <button
                            type="button"
                            onClick={handleLoadMoreRemote}
                            disabled={isLoadingMore}
                            className="min-h-[42px] px-6 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:border-indigo-500 text-slate-800 dark:text-slate-200 text-xs font-semibold rounded-xl flex items-center gap-2"
                          >
                            {isLoadingMore && <RefreshCw className="w-4 h-4 animate-spin" />}
                            <span>{isLoadingMore ? 'در حال دریافت صفحه بعد...' : 'نمایش مدل‌های بیشتر (صفحه بعد)'}</span>
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* ================================================================= */}
        {/* SECTION 1.5: INDEPENDENT MULTIMODAL ENGINES HUB                    */}
        {/* ================================================================= */}
        {section === 'engines' && (
          <EngineHubPanel
            deviceHw={deviceHw}
            highlightedSpecId={highlightedSpecId}
            onRecordsChange={setHubRecords}
            onOpenStudioForEngine={engineId => {
              if (onOpenEngineStudio) {
                onOpenEngineStudio(engineId);
              }
            }}
          />
        )}

        {/* ================================================================= */}
        {/* SECTION 2: INSTALLED MODELS MANAGER                               */}
        {/* ================================================================= */}
        {section === 'installed' && (
          <div className="space-y-5">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="space-y-1">
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  افزودن فایل هوش از حافظه گوشی
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  فایل‌های مدل (<code className="font-mono">.gguf / .bin / .onnx</code>) که روی گوشی دارید را انتخاب و مستقیماً نصب کنید.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <select
                  value={importCategory}
                  onChange={e => setImportCategory(e.target.value as ModelCategory)}
                  className="min-h-[44px] px-3 py-2 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-medium text-slate-800 dark:text-slate-200"
                >
                  {ALL_CATEGORY_IDS.map(catId => (
                    <option key={catId} value={catId}>
                      دسته: {MODEL_CATEGORIES[catId].title}
                    </option>
                  ))}
                </select>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".gguf,.bin,.onnx,.pth,.safetensors"
                  onChange={handleLocalFileImport}
                  className="hidden"
                />

                <button
                  onClick={handleOpenDeviceFilePicker}
                  className="min-h-[44px] px-4 py-2 bg-slate-900 dark:bg-indigo-600 hover:bg-slate-800 dark:hover:bg-indigo-700 text-white text-xs font-semibold rounded-xl transition-colors flex items-center gap-2 whitespace-nowrap shrink-0"
                >
                  <FolderPlus className="w-4 h-4" />
                  <span>انتخاب فایل از گوشی</span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-fit">
              <button
                onClick={() => setInstalledCategory('all')}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  installedCategory === 'all'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                همه ({downloadedModels.length})
              </button>
              {ALL_CATEGORY_IDS.map(catId => {
                const count = installedByCat(catId).length;
                if (count === 0) return null;
                return (
                  <button
                    key={catId}
                    onClick={() => setInstalledCategory(catId)}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      installedCategory === catId
                        ? 'bg-white dark:bg-slate-800 text-indigo-600 dark:text-indigo-400 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {CATEGORY_ICONS[catId]}
                    <span>
                      {MODEL_CATEGORIES[catId].title} ({count})
                    </span>
                  </button>
                );
              })}
            </div>

            {visibleInstalled.length === 0 ? (
              <div className="text-center py-14 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-3">
                <Download className="w-10 h-10 text-slate-300 mx-auto" />
                <h3 className="text-base font-bold text-slate-800 dark:text-slate-200">
                  هیچ مدلی نصب نشده است
                </h3>
                <p className="text-xs text-slate-500">
                  از فروشگاه یک مدل واقعی دانلود کنید یا فایل مدل را از حافظه گوشی انتخاب نمایید.
                </p>
                <button
                  onClick={() => setSection('catalog')}
                  className="min-h-[44px] px-5 py-2 bg-indigo-600 text-white rounded-xl text-xs font-semibold hover:bg-indigo-700"
                >
                  مشاهده فروشگاه مدل‌ها
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3.5">
                {visibleInstalled.map(model => {
                  const catMeta = MODEL_CATEGORIES[model.category];
                  const isCurrentlyLoading = loadingModelId === model.id;

                  return (
                    <div
                      key={model.id}
                      className={`bg-white dark:bg-slate-900 border rounded-2xl p-4 md:p-5 space-y-3.5 ${
                        model.isActive
                          ? 'border-indigo-500 ring-1 ring-indigo-500/40'
                          : 'border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                        <div className="space-y-1.5 min-w-0">
                          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                            <span className="inline-flex items-center gap-1 font-semibold text-indigo-600 dark:text-indigo-400">
                              {CATEGORY_ICONS[model.category]}
                              <span>{catMeta.title}</span>
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums">{model.fileSizeFormatted}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono">{model.quantization}</span>
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums">{model.ramRequired}</span>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-base font-bold text-slate-900 dark:text-white">
                              {model.name}
                            </h3>
                            {model.isActive && (
                              <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                                <ShieldCheck className="w-4 h-4" />
                                <span>فعال در حافظه</span>
                              </span>
                            )}
                          </div>

                          <p className="text-xs text-slate-600 dark:text-slate-300">
                            {model.purposeSummary}
                          </p>

                          {model.errorMessage && (
                            <p className="text-[11px] text-rose-500">{model.errorMessage}</p>
                          )}

                          <p className="text-[11px] font-mono text-slate-400 truncate" dir="ltr">
                            {model.filePath}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {model.status === 'downloading' ? (
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-mono text-amber-600 dark:text-amber-400 tabular-nums">
                                {model.progress}% · {model.downloadSpeed}
                              </span>
                              <button
                                onClick={() => pauseDownload(model.id)}
                                className="min-h-[42px] px-3 py-2 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-medium flex items-center gap-1"
                              >
                                <Pause className="w-3.5 h-3.5" />
                                <span>مکث</span>
                              </button>
                              <button
                                onClick={() => cancelDownload(model.id)}
                                className="min-h-[42px] px-3 py-2 bg-rose-50 dark:bg-rose-950 text-rose-600 rounded-xl text-xs font-medium"
                              >
                                لغو
                              </button>
                            </div>
                          ) : model.status === 'paused' || model.status === 'error' ? (
                            <div className="flex items-center gap-2">
                              <button
                                onClick={() => retryDownload(model)}
                                className="min-h-[42px] px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5"
                              >
                                {model.status === 'paused' ? (
                                  <Play className="w-3.5 h-3.5" />
                                ) : (
                                  <RotateCcw className="w-3.5 h-3.5" />
                                )}
                                <span>{model.status === 'paused' ? 'ادامه دانلود' : 'تلاش مجدد'}</span>
                              </button>
                              <button
                                onClick={() => cancelDownload(model.id)}
                                className="min-h-[42px] p-2.5 bg-slate-100 dark:bg-slate-800 text-rose-600 rounded-xl"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          ) : (
                            <>
                              {!isTextLlmCategory(model.category) ? (
                                <button
                                  onClick={() => setSection('engines')}
                                  className="px-3 py-2 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 whitespace-nowrap"
                                >
                                  اجرا از مرکز موتورها
                                </button>
                              ) : model.isActive ? (
                                <>
                                  <button
                                    onClick={onLaunchRunner}
                                    className="min-h-[42px] px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-xl flex items-center gap-1.5 whitespace-nowrap"
                                  >
                                    <Play className="w-3.5 h-3.5" />
                                    <span>شروع اجرا</span>
                                  </button>
                                  <button
                                    onClick={handleUnloadModel}
                                    disabled={loadingModelId === 'unloading'}
                                    className="min-h-[42px] px-3.5 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-700 dark:text-slate-200 text-xs font-medium rounded-xl flex items-center gap-1.5 whitespace-nowrap"
                                  >
                                    <Square className="w-3.5 h-3.5" />
                                    <span>تخلیه رم</span>
                                  </button>
                                </>
                              ) : (
                                <>
                                  <button
                                    onClick={() => handleLoadAndRun(model, false)}
                                    disabled={isCurrentlyLoading}
                                    className="min-h-[42px] px-4 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-800 dark:text-slate-200 text-xs font-semibold rounded-xl whitespace-nowrap"
                                  >
                                    {isCurrentlyLoading ? 'در حال لود...' : 'لود در رم'}
                                  </button>
                                  <button
                                    onClick={() => handleLoadAndRun(model, true)}
                                    disabled={isCurrentlyLoading}
                                    className="min-h-[42px] px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-xl flex items-center gap-1.5 whitespace-nowrap"
                                  >
                                    <Play className="w-3.5 h-3.5" />
                                    <span>لود و اجرا</span>
                                  </button>
                                </>
                              )}

                              <button
                                onClick={() => deleteModel(model.id)}
                                className="min-h-[42px] min-w-[42px] flex items-center justify-center bg-slate-100 dark:bg-slate-800 hover:bg-rose-100 text-slate-600 dark:text-slate-300 hover:text-rose-600 rounded-xl"
                                title="حذف مدل"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </>
                          )}
                        </div>
                      </div>

                      {(model.status === 'downloading' || model.status === 'paused') && (
                        <div className="w-full bg-slate-200 dark:bg-slate-800 h-2 rounded-full overflow-hidden">
                          <div
                            className={`h-full transition-all duration-200 ${
                              model.status === 'paused' ? 'bg-slate-400' : 'bg-amber-500'
                            }`}
                            style={{ width: `${model.progress}%` }}
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* ================================================================= */}
      {/* MODEL DETAIL MODAL WITH EXACT CAPABILITIES                        */}
      {/* ================================================================= */}
      {detailModel && (
        <div
          className="absolute inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setDetailModel(null)}
        >
          <div
            className="bg-white dark:bg-slate-900 w-full sm:max-w-2xl max-h-[90%] overflow-y-auto rounded-t-3xl sm:rounded-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-5 shadow-2xl"
            onClick={e => e.stopPropagation()}
          >
            <div className="w-10 h-1 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto sm:hidden" />

            <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-100 dark:border-slate-800">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span className="font-bold text-indigo-600 dark:text-indigo-400">
                    {MODEL_CATEGORIES[detailModel.category].title}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{detailModel.tierLabel}</span>
                  {detailModel.repoId && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400" dir="ltr">
                        {detailModel.repoId}
                      </span>
                    </>
                  )}
                </div>
                <h2 className="text-xl font-extrabold text-slate-900 dark:text-white">
                  {detailModel.modelName}
                </h2>
              </div>

              <button
                onClick={() => setDetailModel(null)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-3 text-center">
              <div className="p-3 bg-slate-50 dark:bg-slate-800/60 rounded-xl">
                <span className="text-[11px] text-slate-500 block">امتیاز کارایی</span>
                <strong className="text-base font-bold text-indigo-600 dark:text-indigo-400 font-mono tabular-nums">
                  {detailModel.powerScore}/100
                </strong>
              </div>
              <div className="p-3 bg-slate-50 dark:bg-slate-800/60 rounded-xl">
                <span className="text-[11px] text-slate-500 block">سرعت اجرا</span>
                <strong className="text-base font-bold text-slate-900 dark:text-white">
                  {detailModel.speedRating}
                </strong>
              </div>
              <div className="p-3 bg-slate-50 dark:bg-slate-800/60 rounded-xl">
                <span className="text-[11px] text-slate-500 block">حداقل رم گوشی</span>
                <strong className="text-base font-bold text-slate-900 dark:text-white font-mono tabular-nums">
                  {detailModel.minRamGb} GB
                </strong>
              </div>
            </div>

            {/* Exact Capabilities Section */}
            <div className="p-4 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200/70 dark:border-indigo-900/50 space-y-2">
              <h3 className="text-xs md:text-sm font-bold text-indigo-900 dark:text-indigo-300">
                کارهایی که دقیقاً این مدل انجام می‌دهد:
              </h3>
              <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
                {detailModel.exactCapabilities.map((cap, i) => (
                  <li key={i} className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
                    <span>{cap}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="space-y-2">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                توضیحات تکمیلی
              </h3>
              <p className="text-xs md:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                {detailModel.detailedDescription}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="p-4 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-900/50 space-y-2">
                <h4 className="text-xs font-bold text-emerald-800 dark:text-emerald-300">نقاط قوت</h4>
                <ul className="space-y-1 text-xs text-emerald-900 dark:text-emerald-200">
                  {detailModel.pros.map((p, i) => (
                    <li key={i}>• {p}</li>
                  ))}
                </ul>
              </div>
              <div className="p-4 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-900/50 space-y-2">
                <h4 className="text-xs font-bold text-amber-800 dark:text-amber-300">نکات و محدودیت‌ها</h4>
                <ul className="space-y-1 text-xs text-amber-900 dark:text-amber-200">
                  {detailModel.cons.map((c, i) => (
                    <li key={i}>• {c}</li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="space-y-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  انتخاب کیفیت و دانلود متناسب با گوشی شما:
                </h3>
                {isLoadingDetailFiles && (
                  <span className="inline-flex items-center gap-1.5 text-xs text-indigo-600 dark:text-indigo-400">
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>در حال دریافت جزئیات فایل‌های GGUF از مخزن...</span>
                  </span>
                )}
              </div>
              <div className="space-y-2">
                {detailModel.ggufFiles.map(file => {
                  const downloadId = `${detailModel.id}_${file.filename}`;
                  const existing = downloadedModels.find(m => m.id === downloadId);
                  const parsedFileRam = parseFloat(file.ramRequired) || detailModel.minRamGb;
                  const fileCompat = evaluateHardwareCompatibility(
                    parsedFileRam,
                    file.size,
                    deviceHw?.ramEstimateGb ?? null,
                    deviceHw?.freeStorageGb ?? null,
                    totalStorageBytes,
                    deviceHw?.availableRamGb ?? null
                  );
                  const fileRunnable = isTextLlmCategory(detailModel.category) && Boolean(file.downloadUrl);

                  return (
                    <div
                      key={file.filename}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/60 rounded-xl"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-bold text-indigo-600 dark:text-indigo-400">
                            {file.quantization}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="text-xs text-slate-700 dark:text-slate-200 tabular-nums">
                            {file.sizeFormatted}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="text-xs text-slate-500 tabular-nums">
                            {file.ramRequired}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-600 dark:text-slate-300">
                          {file.qualityNote}
                        </p>
                        <div
                          className={`text-[11px] font-medium flex items-center gap-1.5 ${
                            fileCompat.level === 'compatible'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : fileCompat.level === 'tight'
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {fileCompat.level === 'compatible' ? (
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          ) : (
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          )}
                          <span>{fileCompat.badgeText} — {fileCompat.detailText}</span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {detailModel.multimodalSpecId ? (
                          <button
                            onClick={() => {
                              const specId = detailModel.multimodalSpecId!;
                              setDetailModel(null);
                              if (hubRecords[specId]?.status === 'ready' && onOpenEngineStudio) {
                                const spec = getEngineModelSpecById(specId);
                                if (spec) {
                                  onOpenEngineStudio(spec.engineId);
                                  return;
                                }
                              }
                              setHighlightedSpecId(specId);
                              setSection('engines');
                            }}
                            className="min-h-[40px] px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 whitespace-nowrap"
                          >
                            <PackageCheck className="w-3.5 h-3.5" />
                            <span>
                              {hubRecords[detailModel.multimodalSpecId]?.status === 'ready'
                                ? 'آماده · باز کردن استودیو'
                                : 'دانلود و نصب در مرکز موتورها'}
                            </span>
                          </button>
                        ) : !fileRunnable ? (
                          <button
                            onClick={() => {
                              setDetailModel(null);
                              setSection('engines');
                            }}
                            className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 px-2"
                          >
                            مدیریت در مرکز موتورها
                          </button>
                        ) : existing?.status === 'ready' ? (
                          <button
                            onClick={() => handleLoadAndRun(existing, true)}
                            className="min-h-[40px] px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 whitespace-nowrap"
                          >
                            <Play className="w-3.5 h-3.5" />
                            <span>لود و اجرا</span>
                          </button>
                        ) : existing?.status === 'downloading' ? (
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-mono text-amber-600 tabular-nums">
                              {existing.progress}%
                            </span>
                            <button
                              onClick={() => cancelDownload(downloadId)}
                              className="p-2 bg-rose-100 text-rose-600 rounded-lg"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <button
                            onClick={() => startDownload(detailModel, file)}
                            className="min-h-[40px] px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 whitespace-nowrap"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>دانلود فایل</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
