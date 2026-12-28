import { DownloadedModel, PermissionItemState, StorageManifest } from '../types';
import { isAndroidNativeEngineAvailable, getNativeLlamaPlugin } from './nativeLlamaBridge';

const MANIFEST_STORAGE_KEY = 'hoosh_offline_manifest_v2';
const PROVISIONED_FLAG_KEY = 'hoosh_offline_folder_provisioned_v2';
const ONBOARDING_DONE_KEY = 'hoosh_offline_permissions_prompted_v1';
const MEDIA_UNLOCKED_KEY = 'hoosh_offline_media_unlocked_v1';
const DENIED_COUNT_KEY_PREFIX = 'hoosh_offline_perm_denied_';

interface AndroidPermissionsBridge {
  getAppInternalPath?: () => string;
  getPermissionStatus?: (key: string) => string;
  requestRuntimePermission?: (key: string) => void;
  isRationaleSuggested?: (key: string) => boolean;
  openAppSettings?: () => void;
}

function getAndroidBridge(): AndroidPermissionsBridge | null {
  if (typeof window === 'undefined') return null;
  return (window as unknown as { HooshAndroidPermissions?: AndroidPermissionsBridge })
    .HooshAndroidPermissions || null;
}

export function getAppInternalRootPath(): string {
  const bridge = getAndroidBridge();
  if (bridge?.getAppInternalPath) {
    try {
      const p = bridge.getAppInternalPath();
      if (p) return p;
    } catch {
      // ignore
    }
  }
  return '/data/user/0/com.hooshoffline.app/files/HooshOffline';
}

export function canOpenNativeAppSettings(): boolean {
  return Boolean(getAndroidBridge()?.openAppSettings);
}

export function openNativeAppSettings(): boolean {
  const bridge = getAndroidBridge();
  if (bridge?.openAppSettings) {
    bridge.openAppSettings();
    return true;
  }
  return false;
}

export function getAndroidSettingsGuideText(): string {
  return 'برای فعال‌سازی مجوز ردشده، در گوشی به مسیر «تنظیمات ← برنامه‌ها ← هوش آفلاین ← مجوزها» بروید و دسترسی مورد نظر را مجاز کنید.';
}

export interface DeviceHardwareReport {
  ramEstimateGb: number | null;
  availableRamGb: number | null;
  cpuCores: number;
  storageQuotaGb: number | null;
  storageUsedMb: number | null;
  freeStorageGb: number | null;
  gpuBackend: string;
  abi?: string;
  supportedAbis?: string[];
  is64Bit?: boolean;
  cpuFeatures?: string[];
  deviceDisplayName?: string;
  androidVersion?: string;
  socModel?: string;
  nativeEngineReady?: boolean;
  runtimePlatform: 'android_native' | 'web_wasm';
  recommendedThreads: number;
  recommendedContextSize: number;
  maxRecommendedModelGb: number;
  recommendedQuantization: string;
  hardwareSummaryFa: string;
}

function buildDeviceRecommendations(params: {
  totalRamGb: number | null;
  availRamGb: number | null;
  cpuCores: number;
  freeStorageGb: number | null;
  isNative: boolean;
}): {
  recommendedThreads: number;
  recommendedContextSize: number;
  maxRecommendedModelGb: number;
  recommendedQuantization: string;
  hardwareSummaryFa: string;
} {
  const { totalRamGb, availRamGb, cpuCores, freeStorageGb, isNative } = params;
  const effectiveAvail = availRamGb && availRamGb > 0 ? availRamGb : (totalRamGb ? totalRamGb * 0.55 : 3.0);

  // Mobile ARM big.LITTLE CPUs run best using performance cores (~half of 8 cores = 4)
  const recommendedThreads =
    cpuCores >= 10 ? 6 : cpuCores >= 6 ? 4 : cpuCores >= 4 ? 3 : 2;

  const recommendedContextSize =
    effectiveAvail < 2.4 ? 2048 : effectiveAvail >= 6.5 ? 8192 : 4096;

  const ramBoundGb = Math.max(0.8, effectiveAvail * 0.72);
  const storageBoundGb =
    freeStorageGb !== null && freeStorageGb > 0
      ? Math.max(0.8, freeStorageGb - 0.8)
      : ramBoundGb;
  const maxRecommendedModelGb =
    Math.round(Math.min(isNative ? ramBoundGb : Math.min(ramBoundGb, 1.6), storageBoundGb) * 10) / 10;

  const recommendedQuantization =
    effectiveAvail <= 2.2 ? 'Q2_K / Q3_K_M' : effectiveAvail >= 6.5 ? 'Q4_K_M / Q5_K_M' : 'Q4_K_M';

  const hardwareSummaryFa = `پیشنهاد خودکار برای این دستگاه: حداکثر حجم مدل ${maxRecommendedModelGb} GB · کوانتایز ${recommendedQuantization} · ${recommendedThreads} هسته · حافظه گفتگو ${recommendedContextSize}`;

  return {
    recommendedThreads,
    recommendedContextSize,
    maxRecommendedModelGb,
    recommendedQuantization,
    hardwareSummaryFa,
  };
}

export function hasCompletedPermissionsOnboarding(): boolean {
  if (typeof window === 'undefined') return true;
  return localStorage.getItem(ONBOARDING_DONE_KEY) === 'true';
}

export function markPermissionsOnboardingDone(): void {
  if (typeof window === 'undefined') return;
  localStorage.setItem(ONBOARDING_DONE_KEY, 'true');
}

export async function inspectDeviceHardware(): Promise<DeviceHardwareReport> {
  if (isAndroidNativeEngineAvailable()) {
    try {
      const res = await getNativeLlamaPlugin().getSystemResources();
      const totalRamGb = Math.round((res.totalRamBytes / (1024 * 1024 * 1024)) * 10) / 10;
      const availRamGb = Math.round((res.availableRamBytes / (1024 * 1024 * 1024)) * 10) / 10;
      const totalStoreGb = Math.round((res.totalStorageBytes / (1024 * 1024 * 1024)) * 10) / 10;
      const freeStoreGb = Math.round((res.freeStorageBytes / (1024 * 1024 * 1024)) * 10) / 10;
      const featuresLabel =
        res.cpuFeatures && res.cpuFeatures.length > 0
          ? `llama.cpp ${res.abi} (${res.cpuFeatures.slice(0, 3).join(', ')})`
          : `llama.cpp ${res.abi || 'arm64-v8a'}`;
      const deviceDisplayName = [res.deviceBrand, res.deviceModel].filter(Boolean).join(' ').trim();

      const recs = buildDeviceRecommendations({
        totalRamGb,
        availRamGb,
        cpuCores: res.cpuCores || 8,
        freeStorageGb: freeStoreGb,
        isNative: true,
      });

      return {
        ramEstimateGb: totalRamGb,
        availableRamGb: availRamGb,
        cpuCores: res.cpuCores || 8,
        storageQuotaGb: totalStoreGb,
        storageUsedMb: null,
        freeStorageGb: freeStoreGb,
        gpuBackend: featuresLabel,
        abi: res.abi,
        supportedAbis: res.supportedAbis,
        is64Bit: res.is64Bit,
        cpuFeatures: res.cpuFeatures,
        deviceDisplayName: deviceDisplayName || 'دستگاه اندروید',
        androidVersion: res.androidVersion || undefined,
        socModel: res.socModel || undefined,
        nativeEngineReady: res.nativeEngineReady !== false,
        runtimePlatform: 'android_native',
        ...recs,
      };
    } catch {
      // fall through cleanly to Web fallback
    }
  }

  const nav = typeof navigator !== 'undefined' ? (navigator as any) : null;
  const ramEstimateGb = nav && typeof nav.deviceMemory === 'number' ? nav.deviceMemory : null;
  const cpuCores = nav && typeof nav.hardwareConcurrency === 'number' ? nav.hardwareConcurrency : 4;

  let storageQuotaGb: number | null = null;
  let storageUsedMb: number | null = null;
  let freeStorageGb: number | null = null;

  if (nav?.storage?.estimate) {
    try {
      const est = await nav.storage.estimate();
      if (est.quota) {
        storageQuotaGb = Math.round((est.quota / (1024 * 1024 * 1024)) * 10) / 10;
        const freeBytes = Math.max(0, est.quota - (est.usage || 0));
        freeStorageGb = Math.round((freeBytes / (1024 * 1024 * 1024)) * 10) / 10;
      }
      if (est.usage !== undefined) storageUsedMb = Math.round((est.usage / (1024 * 1024)) * 10) / 10;
    } catch {
      // ignore
    }
  }

  let gpuBackend = 'WebAssembly SIMD (wllama)';
  if (typeof document !== 'undefined') {
    if (nav && 'gpu' in nav) {
      gpuBackend = 'WebAssembly + WebGPU';
    } else {
      try {
        const canvas = document.createElement('canvas');
        const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
        if (gl) {
          gpuBackend = 'WebAssembly (CPU) · WebGL2';
        }
      } catch {
        // ignore
      }
    }
  }

  const availRamGb = ramEstimateGb ? Math.round(ramEstimateGb * 0.65 * 10) / 10 : null;
  const webRecs = buildDeviceRecommendations({
    totalRamGb: ramEstimateGb,
    availRamGb,
    cpuCores,
    freeStorageGb,
    isNative: false,
  });

  return {
    ramEstimateGb,
    availableRamGb: availRamGb,
    cpuCores,
    storageQuotaGb,
    storageUsedMb,
    freeStorageGb,
    gpuBackend,
    deviceDisplayName: 'مرورگر وب (WebAssembly)',
    nativeEngineReady: false,
    runtimePlatform: 'web_wasm',
    ...webRecs,
  };
}

function getRecordedDenials(id: string): number {
  if (typeof window === 'undefined') return 0;
  return Number(localStorage.getItem(`${DENIED_COUNT_KEY_PREFIX}${id}`) || '0');
}

function recordDenial(id: string): void {
  if (typeof window === 'undefined') return;
  const next = getRecordedDenials(id) + 1;
  localStorage.setItem(`${DENIED_COUNT_KEY_PREFIX}${id}`, String(next));
}

function clearDenial(id: string): void {
  if (typeof window === 'undefined') return;
  localStorage.removeItem(`${DENIED_COUNT_KEY_PREFIX}${id}`);
}

export async function checkRuntimePermissions(): Promise<PermissionItemState[]> {
  const nav = typeof navigator !== 'undefined' ? (navigator as any) : null;
  const bridge = getAndroidBridge();

  let persistentStatus: PermissionItemState['status'] = 'prompt';
  if (nav?.storage?.persisted) {
    try {
      const persisted = await nav.storage.persisted();
      persistentStatus = persisted ? 'granted' : 'prompt';
    } catch {
      persistentStatus = 'prompt';
    }
  } else {
    persistentStatus = 'unsupported';
  }

  let micStatus: PermissionItemState['status'] = 'prompt';
  if (bridge?.getPermissionStatus) {
    const nativeMic = bridge.getPermissionStatus('microphone');
    if (nativeMic === 'granted') {
      micStatus = 'granted';
      clearDenial('microphone');
    } else if (getRecordedDenials('microphone') >= 2 && !bridge.isRationaleSuggested?.('microphone')) {
      micStatus = 'permanently_denied';
    } else if (getRecordedDenials('microphone') >= 1) {
      micStatus = 'denied';
    }
  } else if (nav?.permissions?.query) {
    try {
      const res = await nav.permissions.query({ name: 'microphone' as PermissionName });
      if (res.state === 'denied') {
        micStatus = getRecordedDenials('microphone') >= 2 ? 'permanently_denied' : 'denied';
      } else {
        micStatus = res.state as PermissionItemState['status'];
      }
    } catch {
      micStatus = nav?.mediaDevices ? 'prompt' : 'unsupported';
    }
  } else if (!nav?.mediaDevices) {
    micStatus = 'unsupported';
  }

  let notifStatus: PermissionItemState['status'] = 'unsupported';
  if (bridge?.getPermissionStatus) {
    const nativeNotif = bridge.getPermissionStatus('notifications');
    if (nativeNotif === 'granted') {
      notifStatus = 'granted';
      clearDenial('notifications');
    } else if (getRecordedDenials('notifications') >= 2 && !bridge.isRationaleSuggested?.('notifications')) {
      notifStatus = 'permanently_denied';
    } else if (getRecordedDenials('notifications') >= 1) {
      notifStatus = 'denied';
    } else {
      notifStatus = 'prompt';
    }
  } else if (typeof window !== 'undefined' && 'Notification' in window) {
    if (Notification.permission === 'granted') {
      notifStatus = 'granted';
      clearDenial('notifications');
    } else if (Notification.permission === 'denied') {
      notifStatus = 'permanently_denied';
    } else {
      notifStatus = 'prompt';
    }
  }

  const mediaUnlocked =
    typeof window !== 'undefined' && localStorage.getItem(MEDIA_UNLOCKED_KEY) === 'true';

  const hasGpu = typeof window !== 'undefined' && (Boolean(nav?.gpu) || Boolean(window.WebGLRenderingContext));

  return [
    {
      id: 'storage',
      title: 'حافظه اختصاصی داخلی برنامه (استاندارد گوگل‌پلی)',
      purpose: 'ذخیره مدل‌های GGUF و فایل‌های آفلاین در پوشه خصوصی برنامه بدون نیاز به دسترسی سراسری به حافظه گوشی',
      rationale: 'تمام فایل‌های دانلودی در فضای اختصاصی خود برنامه نگهداری می‌شوند و نیازی به مجوز دسترسی به کل حافظه دستگاه وجود ندارد.',
      requiredWhen: 'به صورت خودکار و پیش‌فرض فعال است',
      status: 'granted',
    },
    {
      id: 'notifications',
      title: 'اعلان پیشرفت دانلود (اختیاری - اندروید ۱۳+)',
      purpose: 'نمایش نوار وضعیت دانلود فایل‌های حجیم هوش مصنوعی در هنگام خروج از صفحه',
      rationale: 'تنها برای اطلاع‌رسانی پیشرفت یا تکمیل دانلود مدل‌ها استفاده می‌شود و در صورت رد کردن، دانلود بدون اعلان هم انجام می‌شود.',
      requiredWhen: 'فقط هنگام فعال‌سازی اعلان دانلود پرسیده می‌شود',
      status: notifStatus,
    },
    {
      id: 'microphone',
      title: 'میکروفون برای ضبط صدا (اختیاری)',
      purpose: 'ضبط مستقیم صدا از میکروفون و آماده‌سازی برای پخش یا پردازش آفلاین',
      rationale: 'میکروفون فقط زمانی که خودتان دکمه «ضبط صدا» را بزنید روشن می‌شود و هیچ صوتی به سرور ارسال نمی‌شود.',
      requiredWhen: 'فقط در زمان کلیک روی دکمه ضبط صدا پرسیده می‌شود',
      status: micStatus,
    },
    {
      id: 'persistent_storage',
      title: 'محافظت از حافظه آفلاین مرورگر',
      purpose: 'جلوگیری از پاک شدن خودکار مدل‌های ذخیره‌شده در حافظه داخلی وب‌ویو',
      rationale: 'از پاک شدن فایل‌های سنگین توسط سیستم عامل هنگام کمبود جا جلوگیری می‌کند.',
      requiredWhen: 'هنگام مدیریت حافظه در تنظیمات',
      status: persistentStatus,
    },
    {
      id: 'media_playback',
      title: 'موتور پخش صوت و رسانه',
      purpose: 'پخش روان فایل‌های صوتی، ضبط‌های میکروفون و رسانه‌های ذخیره‌شده در مدیا پلیر',
      requiredWhen: 'در هنگام پخش فایل رسانه‌ای',
      status: mediaUnlocked ? 'granted' : 'prompt',
    },
    {
      id: 'gpu_accel',
      title: 'شتاب‌دهنده سخت‌افزاری اجرا',
      purpose: 'استفاده از دستورالعمل‌های ARM64 NEON یا WebAssembly برای سرعت بیشتر مدل‌ها',
      status: hasGpu || isAndroidNativeEngineAvailable() ? 'granted' : 'prompt',
    },
  ];
}

export async function unlockWebAudioAndMedia(): Promise<boolean> {
  if (typeof window === 'undefined') return true;
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (AudioCtx) {
      const ctx = new AudioCtx();
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }
      await ctx.close();
    }
    localStorage.setItem(MEDIA_UNLOCKED_KEY, 'true');
    return true;
  } catch {
    localStorage.setItem(MEDIA_UNLOCKED_KEY, 'true');
    return true;
  }
}

async function awaitNativePermissionResult(
  key: 'notifications' | 'microphone',
  bridge: AndroidPermissionsBridge
): Promise<'granted' | 'denied'> {
  return new Promise(resolve => {
    let settled = false;
    const finish = (val: 'granted' | 'denied') => {
      if (settled) return;
      settled = true;
      window.removeEventListener('hooshPermissionResult', onResult as EventListener);
      clearTimeout(timer);
      resolve(val);
    };
    const onResult = (ev: CustomEvent<{ key?: string; granted?: boolean }>) => {
      if (ev.detail?.key === key) {
        finish(ev.detail.granted ? 'granted' : 'denied');
      }
    };
    window.addEventListener('hooshPermissionResult', onResult as EventListener);
    const timer = setTimeout(() => {
      const current = bridge.getPermissionStatus?.(key);
      finish(current === 'granted' ? 'granted' : 'denied');
    }, 15000);
    bridge.requestRuntimePermission?.(key);
  });
}

export async function requestPermissionById(
  id: PermissionItemState['id'],
  models: DownloadedModel[] = []
): Promise<{ granted: boolean; status: PermissionItemState['status'] }> {
  const nav = typeof navigator !== 'undefined' ? (navigator as any) : null;
  const bridge = getAndroidBridge();

  if (id === 'storage') {
    await provisionDedicatedStorageFolder(models, false);
    return { granted: true, status: 'granted' };
  }

  if (id === 'media_playback') {
    await unlockWebAudioAndMedia();
    return { granted: true, status: 'granted' };
  }

  if (id === 'persistent_storage' && nav?.storage?.persist) {
    const ok = await nav.storage.persist();
    return { granted: ok, status: ok ? 'granted' : 'denied' };
  }

  if (id === 'notifications') {
    if (bridge?.requestRuntimePermission) {
      if (bridge.getPermissionStatus?.('notifications') === 'granted') {
        clearDenial('notifications');
        return { granted: true, status: 'granted' };
      }
      const outcome = await awaitNativePermissionResult('notifications', bridge);
      const post = outcome === 'granted' ? 'granted' : bridge.getPermissionStatus?.('notifications');
      if (post === 'granted') {
        clearDenial('notifications');
        return { granted: true, status: 'granted' };
      }
      recordDenial('notifications');
      const permDenied = getRecordedDenials('notifications') >= 2 && !bridge.isRationaleSuggested?.('notifications');
      return { granted: false, status: permDenied ? 'permanently_denied' : 'denied' };
    }
    if (typeof window !== 'undefined' && 'Notification' in window) {
      const res = await Notification.requestPermission();
      if (res === 'granted') {
        clearDenial('notifications');
        return { granted: true, status: 'granted' };
      }
      recordDenial('notifications');
      return {
        granted: false,
        status: res === 'denied' ? 'permanently_denied' : 'denied',
      };
    }
  }

  if (id === 'microphone') {
    if (bridge?.requestRuntimePermission && bridge.getPermissionStatus?.('microphone') !== 'granted') {
      const outcome = await awaitNativePermissionResult('microphone', bridge);
      const post = outcome === 'granted' ? 'granted' : bridge.getPermissionStatus?.('microphone');
      if (post === 'granted') {
        clearDenial('microphone');
        return { granted: true, status: 'granted' };
      }
      recordDenial('microphone');
      const permDenied = getRecordedDenials('microphone') >= 2 && !bridge.isRationaleSuggested?.('microphone');
      return { granted: false, status: permDenied ? 'permanently_denied' : 'denied' };
    }
    if (nav?.mediaDevices?.getUserMedia) {
      try {
        const stream = await nav.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((t: MediaStreamTrack) => t.stop());
        clearDenial('microphone');
        return { granted: true, status: 'granted' };
      } catch {
        recordDenial('microphone');
        const perms = await checkRuntimePermissions();
        const found = perms.find(p => p.id === 'microphone');
        return { granted: false, status: found?.status || 'denied' };
      }
    }
  }

  return { granted: true, status: 'granted' };
}

export async function requestAllEssentialPermissions(
  models: DownloadedModel[]
): Promise<PermissionItemState[]> {
  await provisionDedicatedStorageFolder(models, false).catch(() => {});
  await unlockWebAudioAndMedia().catch(() => {});

  const nav = typeof navigator !== 'undefined' ? (navigator as any) : null;
  if (nav?.storage?.persist) {
    await nav.storage.persist().catch(() => {});
  }
  markPermissionsOnboardingDone();
  return checkRuntimePermissions();
}

export function buildStorageManifest(
  models: DownloadedModel[],
  rootPath = getAppInternalRootPath()
): StorageManifest {
  const ready = models.filter(m => m.status === 'ready');
  const existingRaw =
    typeof window !== 'undefined' ? localStorage.getItem(MANIFEST_STORAGE_KEY) : null;
  let createdAt = new Date().toISOString();
  if (existingRaw) {
    try {
      const parsed = JSON.parse(existingRaw);
      if (parsed.createdAt) createdAt = parsed.createdAt;
    } catch {
      // ignore
    }
  }

  return {
    appName: 'هوش آفلاین',
    rootPath,
    createdAt,
    updatedAt: new Date().toISOString(),
    subfolders: [
      'HooshOffline/models/general',
      'HooshOffline/models/coding',
      'HooshOffline/models/image',
      'HooshOffline/models/video',
      'HooshOffline/models/music',
      'HooshOffline/models/audio',
      'HooshOffline/models/translation',
      'HooshOffline/outputs/images',
      'HooshOffline/outputs/videos',
      'HooshOffline/outputs/music',
      'HooshOffline/outputs/audio',
    ],
    installedFilesCount: ready.length,
    totalAllocatedBytes: ready.reduce((acc, m) => acc + m.fileSize, 0),
    models: ready.map(m => ({
      id: m.id,
      name: m.name,
      category: m.category,
      filename: m.filename,
      path: m.filePath,
      sizeBytes: m.fileSize,
      quantization: m.quantization,
    })),
  };
}

export async function provisionDedicatedStorageFolder(
  models: DownloadedModel[],
  useRealOsPicker = false
): Promise<{ manifest: StorageManifest; mode: 'os_directory' | 'app_internal'; message: string }> {
  let rootName = getAppInternalRootPath();
  let mode: 'os_directory' | 'app_internal' = 'app_internal';
  let message = 'فضای اختصاصی داخلی برنامه (HooshOffline) بدون نیاز به مجوز سراسری حافظه آماده شد.';

  const manifest = buildStorageManifest(models, rootName);

  const ensureSubdirs = async (appDir: any) => {
    const modelsDir = await appDir.getDirectoryHandle('models', { create: true });
    for (const cat of ['general', 'coding', 'image', 'video', 'music', 'audio', 'translation']) {
      await modelsDir.getDirectoryHandle(cat, { create: true });
    }
    const outputsDir = await appDir.getDirectoryHandle('outputs', { create: true });
    for (const out of ['images', 'videos', 'music', 'audio']) {
      await outputsDir.getDirectoryHandle(out, { create: true });
    }
    const manifestFile = await appDir.getFileHandle('hoosh_manifest.json', { create: true });
    const writable = await manifestFile.createWritable();
    await writable.write(JSON.stringify(manifest, null, 2));
    await writable.close();
  };

  if (useRealOsPicker && typeof window !== 'undefined' && 'showDirectoryPicker' in window) {
    const dirHandle = await (window as any).showDirectoryPicker({ mode: 'readwrite' });
    const appDir = await dirHandle.getDirectoryHandle('HooshOffline', { create: true });
    rootName = `${dirHandle.name}/HooshOffline`;
    manifest.rootPath = rootName;
    await ensureSubdirs(appDir);

    mode = 'os_directory';
    message = `پوشه «${rootName}» با انتخاب مستقیم شما ایجاد و همگام‌سازی شد.`;
  } else if (typeof navigator !== 'undefined' && navigator.storage?.getDirectory) {
    try {
      const root = await navigator.storage.getDirectory();
      const appDir = await root.getDirectoryHandle('HooshOffline', { create: true });
      await ensureSubdirs(appDir);
    } catch {
      // Fallback gracefully
    }
  }

  if (typeof window !== 'undefined') {
    localStorage.setItem(PROVISIONED_FLAG_KEY, 'true');
    localStorage.setItem(MANIFEST_STORAGE_KEY, JSON.stringify(manifest));
  }

  return { manifest, mode, message };
}

export function getSavedManifest(models: DownloadedModel[]): StorageManifest {
  if (typeof window !== 'undefined') {
    const raw = localStorage.getItem(MANIFEST_STORAGE_KEY);
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as StorageManifest;
        return buildStorageManifest(models, parsed.rootPath);
      } catch {
        // fallback
      }
    }
  }
  return buildStorageManifest(models);
}

export function isFolderProvisioned(): boolean {
  if (typeof window === 'undefined') return true;
  return localStorage.getItem(PROVISIONED_FLAG_KEY) !== 'false';
}
