import React, { useState, useEffect } from 'react';
import {
  CheckCircle2,
  FolderPlus,
  ShieldCheck,
  HardDrive,
  RefreshCw,
  FolderTree,
  AlertCircle,
  Sun,
  Moon,
  Sliders
} from 'lucide-react';
import { DownloadedModel, PermissionItemState, StorageManifest, EngineSettings } from '../types';
import {
  inspectDeviceHardware,
  checkRuntimePermissions,
  requestPermissionById,
  provisionDedicatedStorageFolder,
  getSavedManifest,
  DeviceHardwareReport,
  canOpenNativeAppSettings,
  openNativeAppSettings,
  getAndroidSettingsGuideText
} from '../services/deviceProvisioning';
import { engine } from '../services/inferenceEngine';

interface SettingsScreenProps {
  downloadedModels: DownloadedModel[];
  isFolderReady: boolean;
  onFolderProvisioned: () => void;
  isDark: boolean;
  onToggleDark: () => void;
  onOpenPermissionsPrompt?: () => void;
}

export const SettingsScreen: React.FC<SettingsScreenProps> = ({
  downloadedModels,
  isFolderReady,
  onFolderProvisioned,
  isDark,
  onToggleDark,
  onOpenPermissionsPrompt,
}) => {
  const [hw, setHw] = useState<DeviceHardwareReport | null>(null);
  const [permissions, setPermissions] = useState<PermissionItemState[]>([]);
  const [manifest, setManifest] = useState<StorageManifest>(() => getSavedManifest(downloadedModels));
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isProvisioning, setIsProvisioning] = useState(false);
  const [engineSettings, setEngineSettings] = useState<EngineSettings>(() => engine.getSettings());
  const [settingsSaved, setSettingsSaved] = useState(false);

  const refreshDiagnostics = async () => {
    const [hwReport, perms] = await Promise.all([
      inspectDeviceHardware(),
      checkRuntimePermissions(),
    ]);
    setHw(hwReport);
    setPermissions(perms);
    setManifest(getSavedManifest(downloadedModels));
  };

  useEffect(() => {
    refreshDiagnostics();
  }, [downloadedModels, isFolderReady]);

  const [pendingRationale, setPendingRationale] = useState<PermissionItemState | null>(null);
  const [showSettingsLink, setShowSettingsLink] = useState(false);

  const executePermissionRequest = async (perm: PermissionItemState) => {
    setPendingRationale(null);
    setErrorMsg(null);
    setStatusMsg(null);
    setShowSettingsLink(false);
    try {
      if (perm.id === 'storage') {
        await handleProvisionFolder(false);
        return;
      }
      const res = await requestPermissionById(perm.id, downloadedModels);
      await refreshDiagnostics();
      if (res.granted) {
        setStatusMsg(`مجوز «${perm.title}» با موفقیت فعال شد.`);
      } else if (res.status === 'permanently_denied') {
        setShowSettingsLink(true);
        setErrorMsg(getAndroidSettingsGuideText());
      } else {
        setErrorMsg('درخواست مجوز تایید نشد؛ همچنان می‌توانید از بخش‌های دیگر برنامه بدون محدودیت استفاده کنید.');
      }
    } catch (err: any) {
      setShowSettingsLink(true);
      setErrorMsg(err?.message || getAndroidSettingsGuideText());
    }
  };

  const handleRequestPermission = async (perm: PermissionItemState) => {
    setErrorMsg(null);
    setStatusMsg(null);
    if (perm.status === 'permanently_denied') {
      setShowSettingsLink(true);
      setErrorMsg(getAndroidSettingsGuideText());
      return;
    }
    if (perm.rationale && (perm.id === 'microphone' || perm.id === 'notifications')) {
      setPendingRationale(perm);
      return;
    }
    await executePermissionRequest(perm);
  };

  const handleProvisionFolder = async (useRealPicker: boolean) => {
    setIsProvisioning(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const result = await provisionDedicatedStorageFolder(downloadedModels, useRealPicker);
      setManifest(result.manifest);
      onFolderProvisioned();
      await refreshDiagnostics();
      setStatusMsg(result.message);
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        setErrorMsg(err?.message || 'خطا در ساخت پوشه ذخیره‌سازی.');
      }
    } finally {
      setIsProvisioning(false);
    }
  };

  const handleSaveEngineSettings = (e: React.FormEvent) => {
    e.preventDefault();
    engine.updateSettings(engineSettings);
    setSettingsSaved(true);
    setTimeout(() => setSettingsSaved(false), 2000);
  };

  const supportsOsFolderPicker =
    typeof window !== 'undefined' && 'showDirectoryPicker' in window;

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50 dark:bg-slate-950 p-4 md:p-6 space-y-5">

      {/* 1. Appearance & Device Info */}
      <section className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h1 className="text-base md:text-lg font-bold text-slate-900 dark:text-white">
              تنظیمات و وضعیت گوشی
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              تنظیم ظاهر برنامه، حافظه اختصاصی و دسترسی‌های مورد نیاز گوشی
            </p>
          </div>
          <button
            onClick={onToggleDark}
            className="min-h-[42px] px-3.5 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 rounded-xl text-xs font-semibold flex items-center gap-2 shrink-0"
          >
            {isDark ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
            <span>{isDark ? 'تم تاریک' : 'تم روشن'}</span>
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60">
            <span className="text-[11px] text-slate-500 block">مدل دستگاه و سیستم</span>
            <strong className="text-xs font-bold text-slate-900 dark:text-white mt-1 block truncate">
              {hw?.deviceDisplayName || 'در حال بررسی...'}
              {hw?.androidVersion ? ` · Android ${hw.androidVersion}` : ''}
            </strong>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60">
            <span className="text-[11px] text-slate-500 block">رم کل و رم آزاد فعلی</span>
            <strong className="text-sm font-bold text-slate-900 dark:text-white font-mono tabular-nums mt-0.5 block">
              {hw?.ramEstimateGb ? `${hw.ramEstimateGb} GB` : 'نامشخص'}
              {hw?.availableRamGb !== null && hw?.availableRamGb !== undefined
                ? ` (${hw.availableRamGb} GB آزاد)`
                : ''}
            </strong>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60">
            <span className="text-[11px] text-slate-500 block">پردازنده و تراشه</span>
            <strong className="text-xs font-bold text-slate-900 dark:text-white mt-1 block truncate">
              {hw?.cpuCores || 4} هسته{hw?.socModel ? ` · ${hw.socModel}` : ''}
            </strong>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60">
            <span className="text-[11px] text-slate-500 block">فضای آزاد / کل ذخیره‌سازی</span>
            <strong className="text-sm font-bold text-slate-900 dark:text-white font-mono tabular-nums mt-0.5 block">
              {hw?.freeStorageGb !== null && hw?.freeStorageGb !== undefined
                ? `${hw.freeStorageGb} GB آزاد`
                : 'حافظه داخلی'}
              {hw?.storageQuotaGb ? ` / ${hw.storageQuotaGb} GB` : ''}
            </strong>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 col-span-2">
            <span className="text-[11px] text-slate-500 block">موتور اجرای بومی</span>
            <strong className="text-xs font-bold text-indigo-600 dark:text-indigo-400 mt-1 block truncate" dir="ltr">
              {hw?.gpuBackend || 'در حال بررسی...'}
            </strong>
          </div>
        </div>

        {statusMsg && (
          <div className="flex items-center gap-2 p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-xs">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{statusMsg}</span>
          </div>
        )}
        {errorMsg && (
          <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs space-y-2">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
            {showSettingsLink && canOpenNativeAppSettings() && (
              <button
                type="button"
                onClick={() => openNativeAppSettings()}
                className="px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-semibold"
              >
                باز کردن تنظیمات برنامه در گوشی
              </button>
            )}
          </div>
        )}
      </section>

      {/* 2. Dedicated Storage Folder (HooshOffline) */}
      <section className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
              <FolderTree className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm md:text-base font-bold text-slate-900 dark:text-white">
                پوشه اختصاصی فایل‌های برنامه
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                تمام هوش‌های دانلودشده، تصاویر و صداهای ذخیره‌شده در پوشه <code className="font-mono">HooshOffline</code> نگهداری و مدیریت می‌شوند.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              onClick={() => handleProvisionFolder(false)}
              disabled={isProvisioning}
              className="min-h-[42px] px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-xl flex items-center gap-1.5 whitespace-nowrap"
            >
              <FolderPlus className="w-4 h-4" />
              <span>{isFolderReady ? 'بروزرسانی پوشه' : 'ایجاد پوشه اختصاصی'}</span>
            </button>

            {supportsOsFolderPicker && (
              <button
                onClick={() => handleProvisionFolder(true)}
                disabled={isProvisioning}
                className="min-h-[42px] px-4 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-800 dark:text-slate-200 text-xs font-semibold rounded-xl flex items-center gap-1.5 whitespace-nowrap"
              >
                <HardDrive className="w-4 h-4" />
                <span>انتخاب مسیر پوشه در گوشی</span>
              </button>
            )}
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 text-xs text-slate-600 dark:text-slate-300 flex flex-wrap items-center justify-between gap-2">
          <span className="font-mono text-[11px]" dir="ltr">
            {manifest.rootPath}
          </span>
          <span className="font-semibold text-indigo-600 dark:text-indigo-400 tabular-nums">
            {manifest.installedFilesCount} فایل ثبت‌شده در فهرست
          </span>
        </div>
      </section>

      {/* 3. Phone Permissions */}
      <section className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
            <h2 className="text-sm md:text-base font-bold text-slate-900 dark:text-white">
              دسترسی‌ها و مجوزهای گوشی
            </h2>
          </div>
          <div className="flex items-center gap-2">
            {onOpenPermissionsPrompt && (
              <button
                onClick={onOpenPermissionsPrompt}
                className="min-h-[36px] px-3 py-1.5 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-xs font-semibold rounded-xl whitespace-nowrap"
              >
                درخواست همگانی مجوزها
              </button>
            )}
            <button
              onClick={refreshDiagnostics}
              className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              title="بررسی مجدد"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          </div>
        </div>

        {pendingRationale && (
          <div className="p-4 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 space-y-2.5">
            <h3 className="text-xs font-bold text-indigo-900 dark:text-indigo-200">
              توضیح پیش از درخواست مجوز: {pendingRationale.title}
            </h3>
            <p className="text-xs text-indigo-800 dark:text-indigo-300 leading-relaxed">
              {pendingRationale.rationale || pendingRationale.purpose}
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingRationale(null)}
                className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-medium"
              >
                انصراف
              </button>
              <button
                type="button"
                onClick={() => executePermissionRequest(pendingRationale)}
                className="px-4 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-semibold"
              >
                تایید و ادامه
              </button>
            </div>
          </div>
        )}

        <div className="space-y-2.5">
          {permissions.map(perm => (
            <div
              key={perm.id}
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50"
            >
              <div className="space-y-0.5 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-xs md:text-sm font-bold text-slate-900 dark:text-white">
                    {perm.title}
                  </h3>
                  <span
                    className={`text-[11px] font-semibold ${
                      perm.status === 'granted'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : perm.status === 'denied' || perm.status === 'permanently_denied'
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-amber-600 dark:text-amber-400'
                    }`}
                  >
                    {perm.status === 'granted'
                      ? 'فعال'
                      : perm.status === 'permanently_denied'
                      ? 'رد دائمی (از تنظیمات گوشی فعال کنید)'
                      : perm.status === 'denied'
                      ? 'رد شده'
                      : perm.status === 'unsupported'
                      ? 'پیش‌فرض دستگاه'
                      : 'فقط هنگام نیاز'}
                  </span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">{perm.purpose}</p>
              </div>

              {perm.status === 'permanently_denied' ? (
                <button
                  onClick={() => handleRequestPermission(perm)}
                  className="min-h-[38px] px-3.5 py-1.5 bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-800 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0"
                >
                  راهنمای تنظیمات
                </button>
              ) : (
                perm.status !== 'granted' &&
                perm.status !== 'unsupported' && (
                  <button
                    onClick={() => handleRequestPermission(perm)}
                    className="min-h-[38px] px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-xl whitespace-nowrap shrink-0"
                  >
                    فعال‌سازی
                  </button>
                )
              )}
            </div>
          ))}
        </div>
      </section>

      {/* 4. Performance & Generation Preferences */}
      <section className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="flex items-center gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
          <Sliders className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
          <h2 className="text-sm md:text-base font-bold text-slate-900 dark:text-white">
            تنظیمات سرعت و حافظه اجرا
          </h2>
        </div>

        <form onSubmit={handleSaveEngineSettings} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                حجم حافظه گفتگو (Context)
              </label>
              <select
                value={engineSettings.contextSize}
                onChange={e =>
                  setEngineSettings({ ...engineSettings, contextSize: Number(e.target.value) })
                }
                className="w-full min-h-[42px] px-3 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white"
              >
                <option value={2048}>۲۰۴۸ (سبک و مناسب رم کم)</option>
                <option value={4096}>۴۰۹۶ (متعادل و پیشنهادی)</option>
                <option value={8192}>۸۱۹۲ (گفتگوی طولانی)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1 tabular-nums">
                تعداد هسته‌های درگیر پردازش: {engineSettings.threads}
              </label>
              <input
                type="range"
                min={1}
                max={12}
                value={engineSettings.threads}
                onChange={e =>
                  setEngineSettings({ ...engineSettings, threads: Number(e.target.value) })
                }
                className="w-full accent-indigo-600 mt-2"
              />
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 pt-1">
            <span className="text-xs text-emerald-600 dark:text-emerald-400 font-medium">
              {settingsSaved ? 'تنظیمات ذخیره شد.' : ''}
            </span>
            <button
              type="submit"
              className="min-h-[42px] px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-xl"
            >
              ذخیره تنظیمات
            </button>
          </div>
        </form>
      </section>
    </div>
  );
};
