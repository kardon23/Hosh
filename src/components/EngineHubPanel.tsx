import React, { useState, useEffect } from 'react';
import {
  Cpu,
  Download,
  Pause,
  Play,
  RotateCcw,
  Trash2,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  ShieldCheck,
  Eye,
  Image as ImageIcon,
  Film,
  Music,
  Mic,
  Volume2,
  HardDrive,
  RefreshCw,
  ArrowUpLeft,
  PackageCheck,
} from 'lucide-react';
import {
  EngineModalityId,
  EngineModelInstallRecord,
  IndependentEngineModelSpec,
} from '../types';
import { INDEPENDENT_ENGINE_MODELS } from '../services/multimodalCatalog';
import { ENGINE_CAPABILITY_ADAPTERS } from '../services/engineAdapters';
import {
  loadEngineHubRecords,
  saveEngineHubRecords,
  detectRuntimeCapabilities,
  downloadOrResumeEngineModel,
  pauseEngineModelDownload,
  verifyInstalledEngineModel,
  uninstallEngineModel,
} from '../services/engineHub';
import { DeviceHardwareReport } from '../services/deviceProvisioning';
import { formatBytes } from '../services/huggingface';

interface EngineHubPanelProps {
  deviceHw: DeviceHardwareReport | null;
  highlightedSpecId?: string | null;
  initialEngineFilter?: EngineModalityId | 'all';
  onOpenStudioForEngine?: (engineId: EngineModalityId) => void;
  onRecordsChange?: (records: Record<string, EngineModelInstallRecord>) => void;
}

const ENGINE_ORDER: EngineModalityId[] = [
  'ocr_vision',
  'image_diffusion',
  'video_diffusion',
  'music_audio',
  'stt_whisper',
  'tts_neural',
];

const ENGINE_ICONS: Record<EngineModalityId, React.ReactNode> = {
  llm_text: <Cpu className="w-4 h-4" />,
  ocr_vision: <Eye className="w-4 h-4" />,
  image_diffusion: <ImageIcon className="w-4 h-4" />,
  video_diffusion: <Film className="w-4 h-4" />,
  music_audio: <Music className="w-4 h-4" />,
  stt_whisper: <Mic className="w-4 h-4" />,
  tts_neural: <Volume2 className="w-4 h-4" />,
};

export function emitEngineHubUpdated() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('hooshEngineHubUpdated'));
  }
}

export const EngineHubPanel: React.FC<EngineHubPanelProps> = ({
  deviceHw,
  highlightedSpecId,
  initialEngineFilter = 'all',
  onOpenStudioForEngine,
  onRecordsChange,
}) => {
  const [records, setRecords] = useState<Record<string, EngineModelInstallRecord>>(() =>
    loadEngineHubRecords()
  );
  const [engineFilter, setEngineFilter] = useState<EngineModalityId | 'all'>(initialEngineFilter);
  const [runtimeCaps, setRuntimeCaps] = useState<{
    androidNative: boolean;
    sdNativeReady: boolean;
    sherpaNativeReady: boolean;
    ortWasmAvailable: boolean;
  }>({
    androidNative: false,
    sdNativeReady: false,
    sherpaNativeReady: false,
    ortWasmAvailable: true,
  });
  const [busyVerifyId, setBusyVerifyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    detectRuntimeCapabilities()
      .then(caps => setRuntimeCaps(caps))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!highlightedSpecId) return;
    const found = INDEPENDENT_ENGINE_MODELS.find(m => m.id === highlightedSpecId);
    if (found) {
      setEngineFilter(found.engineId);
    }
  }, [highlightedSpecId]);

  const updateRecordState = (specId: string, nextRec: EngineModelInstallRecord) => {
    setRecords(prev => {
      const updated = { ...prev, [specId]: nextRec };
      saveEngineHubRecords(updated);
      onRecordsChange?.(updated);
      emitEngineHubUpdated();
      return updated;
    });
  };

  const handleDownloadOrResume = async (spec: IndependentEngineModelSpec) => {
    setFeedback(null);
    const current = records[spec.id];
    try {
      const result = await downloadOrResumeEngineModel(spec.id, current, progressRec => {
        updateRecordState(spec.id, progressRec);
      });
      if (result.status === 'ready') {
        setFeedback({
          type: 'ok',
          text: `موتور و مدل «${spec.name}» دانلود، اعتبارسنجی و آماده اجرا شد.`,
        });
      } else if (result.status === 'error' && result.errorMessage) {
        setFeedback({ type: 'err', text: result.errorMessage });
      }
    } catch (err: any) {
      const msg = err?.message || 'خطا در دریافت فایل‌های موتور.';
      setFeedback({ type: 'err', text: msg });
    }
  };

  const handlePause = async (specId: string) => {
    await pauseEngineModelDownload(specId);
    const cur = records[specId];
    if (cur) {
      updateRecordState(specId, { ...cur, status: 'paused', speedBytesPerSec: 0 });
    }
  };

  const handleVerify = async (spec: IndependentEngineModelSpec) => {
    setBusyVerifyId(spec.id);
    setFeedback(null);
    try {
      const cur = records[spec.id];
      const verified = await verifyInstalledEngineModel(spec.id, cur);
      updateRecordState(spec.id, verified);
      setFeedback({
        type: verified.status === 'ready' ? 'ok' : 'err',
        text:
          verified.status === 'ready'
            ? `سلامت وزن‌ها و وابستگی‌های «${spec.name}» تایید شد.`
            : verified.errorMessage || 'برخی فایل‌های مدل کامل نیستند.',
      });
    } finally {
      setBusyVerifyId(null);
    }
  };

  const handleUninstall = async (spec: IndependentEngineModelSpec) => {
    setFeedback(null);
    const reset = await uninstallEngineModel(spec.id, records[spec.id]);
    updateRecordState(spec.id, reset);
    setFeedback({
      type: 'ok',
      text: `فایل‌های «${spec.name}» از حافظه برنامه حذف شدند.`,
    });
  };

  const isRuntimeBinaryAvailable = (spec: IndependentEngineModelSpec): { ok: boolean; label: string } => {
    if (!spec.requiresAndroidNative) {
      return runtimeCaps.ortWasmAvailable
        ? { ok: true, label: 'زمان‌اجرای ONNX WASM آماده است' }
        : { ok: false, label: 'مرورگر از WebAssembly پشتیبانی نمی‌کند' };
    }
    if (!runtimeCaps.androidNative) {
      return { ok: false, label: 'زمان‌اجرای بومی نیازمند نصب APK اندروید است' };
    }
    if (spec.engineId === 'image_diffusion' || spec.engineId === 'video_diffusion') {
      return runtimeCaps.sdNativeReady
        ? { ok: true, label: 'هسته C++ stable-diffusion.cpp (libsd_jni.so) آماده است' }
        : { ok: false, label: 'کتابخانه native libsd_jni.so در APK یافت نشد' };
    }
    if (spec.engineId === 'stt_whisper' || spec.engineId === 'tts_neural') {
      return runtimeCaps.sherpaNativeReady
        ? { ok: true, label: 'هسته بومی sherpa-onnx v2.0.3 آماده است' }
        : { ok: false, label: 'کتابخانه sherpa-onnx JNI در APK یافت نشد' };
    }
    return { ok: true, label: 'هسته بومی llama.cpp libmtmd (libhoosh_llama.so) آماده است' };
  };

  const visibleSpecs =
    engineFilter === 'all'
      ? INDEPENDENT_ENGINE_MODELS
      : INDEPENDENT_ENGINE_MODELS.filter(s => s.engineId === engineFilter);

  const readyCount = Object.values(records).filter(r => r.status === 'ready').length;
  const totalDownloadedBytes = Object.values(records).reduce(
    (sum, r) => sum + (r.status === 'ready' ? r.receivedBytes : 0),
    0
  );

  return (
    <div className="space-y-4">
      {/* Header Summary */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <PackageCheck className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
              <span>مرکز موتورها و بسته‌های چندرسانه‌ای آفلاین</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
              هر قابلیت (بینایی تصویر، ساخت عکس، ویدیو، موسیقی، تبدیل گفتار و گوینده فارسی) دارای موتور مستقل، وزن مدل و وابستگی‌های قابل نصب، مکث/ادامه و حذف جداگانه است.
            </p>
          </div>
          <div className="flex items-center gap-3 text-xs text-slate-600 dark:text-slate-300 shrink-0 tabular-nums">
            <span>
              آماده اجرا: <strong className="font-mono text-emerald-600 dark:text-emerald-400">{readyCount}</strong>/{INDEPENDENT_ENGINE_MODELS.length}
            </span>
            <span className="flex items-center gap-1">
              <HardDrive className="w-3.5 h-3.5 text-indigo-500" />
              <strong className="font-mono">{formatBytes(totalDownloadedBytes)}</strong>
            </span>
          </div>
        </div>

        {/* Engine Filter Chips */}
        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setEngineFilter('all')}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors ${
              engineFilter === 'all'
                ? 'bg-indigo-600 text-white'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            همه موتورها ({INDEPENDENT_ENGINE_MODELS.length})
          </button>
          {ENGINE_ORDER.map(eid => {
            const adapter = ENGINE_CAPABILITY_ADAPTERS[eid];
            const countReady = INDEPENDENT_ENGINE_MODELS.filter(
              m => m.engineId === eid && records[m.id]?.status === 'ready'
            ).length;
            return (
              <button
                key={eid}
                type="button"
                onClick={() => setEngineFilter(eid)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                  engineFilter === eid
                    ? 'bg-indigo-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                {ENGINE_ICONS[eid]}
                <span>{adapter.title.split('(')[0].trim()}</span>
                {countReady > 0 && (
                  <span className="font-mono text-[11px] opacity-90">· {countReady}✓</span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {feedback && (
        <div
          className={`flex items-center justify-between gap-2 p-3.5 rounded-xl border text-xs ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
              : 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'ok' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button type="button" onClick={() => setFeedback(null)} className="text-[11px] font-bold">
            بستن
          </button>
        </div>
      )}

      {/* Specs Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {visibleSpecs.map(spec => {
          const rec = records[spec.id];
          const runtimeInfo = isRuntimeBinaryAvailable(spec);
          const ramTotal = deviceHw?.ramEstimateGb ?? null;
          const isLowRam = ramTotal !== null && spec.minRamGb > ramTotal;
          const weightsArtifacts = spec.artifacts.filter(a => a.role === 'weights');
          const depArtifacts = spec.artifacts.filter(a => a.role === 'dependency');
          const isHighlighted = highlightedSpecId === spec.id;
          const speedText =
            rec?.speedBytesPerSec && rec.speedBytesPerSec > 0
              ? `${formatBytes(rec.speedBytesPerSec)}/s`
              : '';

          return (
            <div
              key={spec.id}
              className={`bg-white dark:bg-slate-900 border rounded-2xl p-4 md:p-5 flex flex-col justify-between gap-3.5 transition-colors ${
                isHighlighted
                  ? 'border-indigo-500 ring-2 ring-indigo-500/30'
                  : rec?.status === 'ready'
                  ? 'border-emerald-300 dark:border-emerald-800'
                  : 'border-slate-200 dark:border-slate-800'
              }`}
            >
              <div className="space-y-3">
                {/* Top Title & Status */}
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="inline-flex items-center gap-1 font-bold text-indigo-600 dark:text-indigo-400">
                        {ENGINE_ICONS[spec.engineId]}
                        <span>{ENGINE_CAPABILITY_ADAPTERS[spec.engineId].title.split('(')[0]}</span>
                      </span>
                      <span>·</span>
                      <span className="font-mono">v{spec.version}</span>
                      {spec.recommended && (
                        <>
                          <span>·</span>
                          <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                            پیشنهادی
                          </span>
                        </>
                      )}
                    </div>
                    <h3 className="text-sm md:text-base font-bold text-slate-900 dark:text-white">
                      {spec.name}
                    </h3>
                  </div>

                  <div className="text-left shrink-0 tabular-nums">
                    <span className="text-xs font-mono font-bold text-slate-900 dark:text-white block">
                      {formatBytes(spec.totalDownloadBytes)}
                    </span>
                    <span
                      className={`text-[11px] block ${
                        isLowRam ? 'text-rose-500 font-semibold' : 'text-slate-500'
                      }`}
                    >
                      حداقل {spec.minRamGb} GB RAM
                    </span>
                  </div>
                </div>

                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {spec.summary}
                </p>

                {/* Explicit 3-Layer Breakdown: 1. Runtime, 2. Weights, 3. Dependencies */}
                <div className="space-y-1.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 text-[11px] border border-slate-200/70 dark:border-slate-700/60">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-700 dark:text-slate-200">
                      ۱. زمان‌اجرا (Runtime):
                    </span>
                    <span
                      className={`font-medium ${
                        runtimeInfo.ok
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {runtimeInfo.label}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-700 dark:text-slate-200">
                      ۲. وزن مدل (Weights):
                    </span>
                    <span className="text-slate-600 dark:text-slate-300 font-mono truncate max-w-[60%]" dir="ltr">
                      {weightsArtifacts.length} فایل ({formatBytes(weightsArtifacts.reduce((s, w) => s + w.expectedBytes, 0))})
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-700 dark:text-slate-200">
                      ۳. وابستگی‌ها (Dependencies):
                    </span>
                    <span className="text-slate-600 dark:text-slate-300">
                      {depArtifacts.length > 0
                        ? `${depArtifacts.length} ماژول (${depArtifacts.map(d => d.relativePath.split('/').pop()).slice(0, 2).join(', ')})`
                        : 'داخلی در بسته اصلی (espeak/tokens)'}
                    </span>
                  </div>

                  {/* Per-artifact verification state when installed or downloading */}
                  {rec && rec.status !== 'not_installed' && (
                    <div className="pt-1.5 mt-1.5 border-t border-slate-200 dark:border-slate-700 space-y-1">
                      {spec.artifacts
                        .filter(a => !a.bundledInApp)
                        .map(a => {
                          const st = rec.artifactStates[a.id];
                          return (
                            <div
                              key={a.id}
                              className="flex items-center justify-between gap-2 text-[10px] text-slate-500 dark:text-slate-400"
                            >
                              <span className="truncate">{a.label}</span>
                              <span className="font-mono tabular-nums shrink-0">
                                {st?.verified
                                  ? '✓ تایید شده'
                                  : st?.status === 'downloading'
                                  ? `${st.progress}%`
                                  : st?.status === 'error'
                                  ? 'خطا'
                                  : st?.status === 'paused'
                                  ? `مکث (${st.progress}%)`
                                  : 'در انتظار'}
                              </span>
                            </div>
                          );
                        })}
                    </div>
                  )}
                </div>

                {spec.notes && (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                    {spec.notes}
                  </p>
                )}

                {isLowRam && (
                  <div className="flex items-center gap-1.5 text-[11px] text-rose-600 dark:text-rose-400 font-semibold">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>رم تشخیص‌داده‌شده دستگاه کمتر از مقدار پیشنهادی این بسته است.</span>
                  </div>
                )}

                {rec?.errorMessage && (
                  <p className="text-[11px] text-rose-600 dark:text-rose-400 leading-relaxed">
                    {rec.errorMessage}
                  </p>
                )}

                {(rec?.status === 'downloading' || rec?.status === 'paused') && (
                  <div className="space-y-1">
                    <div className="w-full h-2 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className={`h-full transition-all ${
                          rec.status === 'paused' ? 'bg-slate-400' : 'bg-indigo-600'
                        }`}
                        style={{ width: `${rec.progress}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[11px] font-mono text-slate-500 tabular-nums">
                      <span>
                        {rec.progress}% · {formatBytes(rec.receivedBytes)} / {formatBytes(rec.totalBytes)}
                      </span>
                      {speedText && <span>{speedText}</span>}
                    </div>
                  </div>
                )}
              </div>

              {/* Action Buttons */}
              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                {rec?.status === 'ready' ? (
                  <>
                    <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-600 dark:text-emerald-400">
                      <ShieldCheck className="w-4 h-4" />
                      <span>نصب‌شده و آماده اجرا</span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {onOpenStudioForEngine && (
                        <button
                          type="button"
                          onClick={() => onOpenStudioForEngine(spec.engineId)}
                          className="min-h-[38px] px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-xl flex items-center gap-1"
                        >
                          <ArrowUpLeft className="w-3.5 h-3.5" />
                          <span>باز کردن بخش اجرا</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleVerify(spec)}
                        disabled={busyVerifyId === spec.id}
                        title="بررسی سلامت فایل‌ها"
                        className="min-h-[38px] px-2.5 py-1.5 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-medium rounded-xl flex items-center gap-1"
                      >
                        <RefreshCw
                          className={`w-3.5 h-3.5 ${busyVerifyId === spec.id ? 'animate-spin' : ''}`}
                        />
                        <span>بررسی</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleUninstall(spec)}
                        title="حذف کامل مدل و وابستگی‌ها"
                        className="min-h-[38px] p-2 bg-slate-100 dark:bg-slate-800 text-slate-500 hover:text-rose-600 rounded-xl"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </>
                ) : rec?.status === 'downloading' ? (
                  <>
                    <span className="text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                      در حال دریافت فایل‌ها...
                    </span>
                    <button
                      type="button"
                      onClick={() => handlePause(spec.id)}
                      className="min-h-[38px] px-3.5 py-1.5 bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-xs font-semibold rounded-xl flex items-center gap-1.5"
                    >
                      <Pause className="w-3.5 h-3.5" />
                      <span>توقف موقت (Resume محفوظ)</span>
                    </button>
                  </>
                ) : rec?.status === 'paused' || rec?.status === 'error' ? (
                  <>
                    <button
                      type="button"
                      onClick={() => handleDownloadOrResume(spec)}
                      disabled={!runtimeInfo.ok}
                      className="flex-1 min-h-[40px] px-4 py-2 bg-amber-600 hover:bg-amber-700 disabled:opacity-45 text-white text-xs font-semibold rounded-xl flex items-center justify-center gap-1.5"
                    >
                      {rec.status === 'paused' ? (
                        <Play className="w-3.5 h-3.5" />
                      ) : (
                        <RotateCcw className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {rec.status === 'paused' ? 'ادامه دانلود (Range Resume)' : 'تلاش مجدد'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleUninstall(spec)}
                      className="min-h-[40px] p-2.5 bg-slate-100 dark:bg-slate-800 text-rose-600 rounded-xl"
                      title="حذف فایل ناقص"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleDownloadOrResume(spec)}
                    disabled={!runtimeInfo.ok}
                    title={!runtimeInfo.ok ? runtimeInfo.label : undefined}
                    className="w-full min-h-[42px] px-4 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-500 text-white text-xs font-semibold rounded-xl flex items-center justify-center gap-2 transition-colors"
                  >
                    <Download className="w-4 h-4" />
                    <span>
                      {runtimeInfo.ok
                        ? `دانلود و نصب بسته (${formatBytes(spec.totalDownloadBytes)})`
                        : runtimeInfo.label}
                    </span>
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
