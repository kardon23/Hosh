import React, { useState, useEffect } from 'react';
import {
  ShieldCheck,
  HardDrive,
  Mic,
  Bell,
  Music,
  Database,
  Cpu,
  CheckCircle2,
  X,
  RefreshCw,
  ExternalLink,
  AlertTriangle
} from 'lucide-react';
import { DownloadedModel, PermissionItemState } from '../types';
import {
  checkRuntimePermissions,
  requestPermissionById,
  requestAllEssentialPermissions,
  markPermissionsOnboardingDone,
  canOpenNativeAppSettings,
  openNativeAppSettings,
  getAndroidSettingsGuideText
} from '../services/deviceProvisioning';

interface StartupPermissionsModalProps {
  isOpen: boolean;
  downloadedModels: DownloadedModel[];
  onClose: () => void;
  onPermissionsUpdated: () => void;
}

const PERM_ICONS: Record<string, React.ReactNode> = {
  storage: <HardDrive className="w-4 h-4" />,
  media_playback: <Music className="w-4 h-4" />,
  microphone: <Mic className="w-4 h-4" />,
  notifications: <Bell className="w-4 h-4" />,
  persistent_storage: <Database className="w-4 h-4" />,
  gpu_accel: <Cpu className="w-4 h-4" />,
};

export const StartupPermissionsModal: React.FC<StartupPermissionsModalProps> = ({
  isOpen,
  downloadedModels,
  onClose,
  onPermissionsUpdated,
}) => {
  const [permissions, setPermissions] = useState<PermissionItemState[]>([]);
  const [isRequestingAll, setIsRequestingAll] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pendingRationale, setPendingRationale] = useState<PermissionItemState | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [showSettingsHelp, setShowSettingsHelp] = useState(false);

  const loadStates = async () => {
    const list = await checkRuntimePermissions();
    setPermissions(list);
  };

  useEffect(() => {
    if (isOpen) {
      loadStates();
      setFeedback(null);
      setShowSettingsHelp(false);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleGrantInternalStorage = async () => {
    setIsRequestingAll(true);
    setFeedback(null);
    try {
      const updated = await requestAllEssentialPermissions(downloadedModels);
      setPermissions(updated);
      onPermissionsUpdated();
      setFeedback('حافظه اختصاصی داخلی برنامه آماده شد. مجوزهای اختیاری تنها هنگام استفاده پرسیده می‌شوند.');
    } finally {
      setIsRequestingAll(false);
    }
  };

  const executeRuntimeRequest = async (perm: PermissionItemState) => {
    setPendingRationale(null);
    setBusyId(perm.id);
    setFeedback(null);
    setShowSettingsHelp(false);
    try {
      const result = await requestPermissionById(perm.id, downloadedModels);
      await loadStates();
      onPermissionsUpdated();
      if (result.granted) {
        setFeedback(`مجوز «${perm.title}» با موفقیت فعال شد.`);
      } else if (result.status === 'permanently_denied') {
        setShowSettingsHelp(true);
        setFeedback('این مجوز به صورت دائمی رد شده است؛ می‌توانید از تنظیمات برنامه آن را فعال کنید.');
      } else {
        setFeedback('درخواست مجوز تایید نشد. برنامه همچنان بدون این مجوز به کار خود ادامه می‌دهد.');
      }
    } catch {
      setShowSettingsHelp(true);
      setFeedback('دسترسی داده نشد؛ می‌توانید از تنظیمات برنامه در گوشی مجوز را فعال کنید.');
    } finally {
      setBusyId(null);
    }
  };

  const handleRequestClick = (perm: PermissionItemState) => {
    if (perm.status === 'permanently_denied') {
      setShowSettingsHelp(true);
      setFeedback(getAndroidSettingsGuideText());
      return;
    }
    if (perm.rationale && (perm.id === 'microphone' || perm.id === 'notifications')) {
      setPendingRationale(perm);
      return;
    }
    executeRuntimeRequest(perm);
  };

  const handleContinue = () => {
    markPermissionsOnboardingDone();
    onClose();
  };

  return (
    <div
      className="absolute inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={handleContinue}
    >
      <div
        className="bg-white dark:bg-slate-900 w-full sm:max-w-lg max-h-[92%] overflow-y-auto rounded-t-3xl sm:rounded-2xl border border-slate-200 dark:border-slate-800 p-5 md:p-6 space-y-4 shadow-2xl"
        onClick={e => e.stopPropagation()}
      >
        <div className="w-10 h-1 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto sm:hidden" />

        <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                مجوزهای برنامه (مطابق استاندارد گوگل‌پلی)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                فایل‌ها در حافظه داخلی اختصاصی ذخیره می‌شوند؛ مجوزهای اختیاری فقط در زمان نیاز درخواست می‌گردند
              </p>
            </div>
          </div>

          <button
            onClick={handleContinue}
            className="p-2 rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="بستن"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Rationale confirmation step before OS runtime dialog */}
        {pendingRationale && (
          <div className="p-4 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 space-y-3">
            <div className="space-y-1">
              <h3 className="text-xs font-bold text-indigo-900 dark:text-indigo-200">
                توضیح پیش از درخواست: {pendingRationale.title}
              </h3>
              <p className="text-xs text-indigo-800 dark:text-indigo-300 leading-relaxed">
                {pendingRationale.rationale || pendingRationale.purpose}
              </p>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingRationale(null)}
                className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-medium"
              >
                فعلاً نه
              </button>
              <button
                type="button"
                onClick={() => executeRuntimeRequest(pendingRationale)}
                className="px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold"
              >
                ادامه و نمایش درخواست سیستم
              </button>
            </div>
          </div>
        )}

        <div className="space-y-2.5">
          {permissions.map(perm => {
            const granted = perm.status === 'granted';
            const permDenied = perm.status === 'permanently_denied';
            return (
              <div
                key={perm.id}
                className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/50"
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <div
                    className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                      granted
                        ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400'
                        : permDenied
                        ? 'bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400'
                        : 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400'
                    }`}
                  >
                    {PERM_ICONS[perm.id] || <ShieldCheck className="w-4 h-4" />}
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-xs font-bold text-slate-900 dark:text-white">
                      {perm.title}
                    </h3>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                      {perm.purpose}
                    </p>
                    {perm.requiredWhen && (
                      <span className="text-[10px] text-indigo-600 dark:text-indigo-400 block mt-0.5">
                        {perm.requiredWhen}
                      </span>
                    )}
                  </div>
                </div>

                {granted ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 shrink-0 whitespace-nowrap">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>فعال</span>
                  </span>
                ) : perm.status === 'unsupported' ? (
                  <span className="text-[11px] text-slate-400 shrink-0 whitespace-nowrap">
                    خودکار
                  </span>
                ) : permDenied ? (
                  <button
                    onClick={() => handleRequestClick(perm)}
                    className="min-h-[34px] px-3 py-1.5 bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-800 text-[11px] font-semibold rounded-lg whitespace-nowrap shrink-0"
                  >
                    راهنمای تنظیمات
                  </button>
                ) : (
                  <button
                    onClick={() => handleRequestClick(perm)}
                    disabled={busyId === perm.id}
                    className="min-h-[34px] px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-semibold rounded-lg whitespace-nowrap shrink-0"
                  >
                    {busyId === perm.id ? '...' : 'اعطا'}
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {feedback && (
          <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 space-y-2">
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{feedback}</span>
            </div>
            {showSettingsHelp && canOpenNativeAppSettings() && (
              <button
                type="button"
                onClick={() => openNativeAppSettings()}
                className="px-3 py-1.5 rounded-lg bg-amber-600 text-white text-xs font-semibold flex items-center gap-1.5"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>باز کردن تنظیمات برنامه در گوشی</span>
              </button>
            )}
          </div>
        )}

        <div className="flex flex-col sm:flex-row gap-2 pt-2">
          <button
            onClick={handleGrantInternalStorage}
            disabled={isRequestingAll}
            className="flex-1 min-h-[44px] px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-xl flex items-center justify-center gap-2"
          >
            {isRequestingAll ? (
              <RefreshCw className="w-4 h-4 animate-spin" />
            ) : (
              <ShieldCheck className="w-4 h-4" />
            )}
            <span>تایید و آماده‌سازی حافظه داخلی</span>
          </button>

          <button
            onClick={handleContinue}
            className="min-h-[44px] px-4 py-2.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold rounded-xl whitespace-nowrap"
          >
            بستن
          </button>
        </div>
      </div>
    </div>
  );
};
