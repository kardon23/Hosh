import React, { useState, useRef, useEffect } from 'react';
import {
  Play,
  Pause,
  Volume2,
  VolumeX,
  Download,
  Repeat,
  Maximize2,
  X,
  Music,
  Film,
  Image as ImageIcon,
  Mic,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Trash2,
  Upload,
  Search,
  Share2,
  Sliders,
  Sparkles,
  FileText,
  Square,
  PackageCheck,
  AlertCircle,
  CheckCircle2,
  RefreshCw,
} from 'lucide-react';
import {
  AudioStudioItem,
  EngineModalityId,
  EngineModelInstallRecord,
  GeneratedImageItem,
  GeneratedVideoItem,
} from '../types';
import {
  loadEngineHubRecords,
  findReadyEngineModels,
} from '../services/engineHub';
import {
  generateOfflineImage,
  cancelOfflineDiffusion,
  generateOfflineVideo,
  generateOfflineMusic,
  transcribeOfflineAudioFile,
  startNativeMicRecording,
  stopNativeMicAndTranscribe,
  synthesizeOfflineSpeech,
  formatSubtitles,
  inspectLocalAudioClip,
} from '../services/multimodalEngine';
import {
  saveMediaItemToDeviceStorage,
  shareMediaItemNatively,
  upsertPersistedMediaRecord,
} from '../services/mediaPersistence';
import {
  pickAndroidChatAttachments,
} from '../services/attachmentProcessor';
import { isAndroidMultimodalSupported } from '../services/nativeMultimodalBridge';

function formatMediaTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '00:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export type MediaStudioSubTab =
  | 'library'
  | 'image_studio'
  | 'video_studio'
  | 'music_studio'
  | 'speech_studio';

interface InlineAudioPlayerProps {
  item: AudioStudioItem;
  autoPlay?: boolean;
  onDelete?: (id: string) => void;
  onUpdateTranscript?: (id: string, nextText: string) => void;
  onNotify?: (msg: string) => void;
}

export const InlineAudioPlayer: React.FC<InlineAudioPlayerProps> = ({
  item,
  autoPlay = false,
  onDelete,
  onUpdateTranscript,
  onNotify,
}) => {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(item.durationSec || 1);
  const [isMuted, setIsMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [isLoop, setIsLoop] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [playError, setPlayError] = useState<string | null>(null);
  const [editedText, setEditedText] = useState(item.text);

  useEffect(() => {
    setEditedText(item.text);
  }, [item.text]);

  useEffect(() => {
    const el = audioRef.current;
    if (!el || !item.audioUrl) return;
    el.load();
    if (autoPlay) {
      el.play().catch(() => {});
    }
  }, [item.audioUrl, autoPlay]);

  const togglePlay = async () => {
    const el = audioRef.current;
    if (!el || !item.audioUrl) return;
    setPlayError(null);
    try {
      if (isPlaying) {
        el.pause();
      } else {
        await el.play();
      }
    } catch {
      setPlayError('مرورگر اجازه پخش خودکار نداد؛ دکمه پخش را دوباره بزنید.');
    }
  };

  const handleSeek = (val: number) => {
    const el = audioRef.current;
    if (!el) return;
    el.currentTime = val;
    setCurrentTime(val);
  };

  const toggleMute = () => {
    const el = audioRef.current;
    if (!el) return;
    const next = !isMuted;
    el.muted = next;
    setIsMuted(next);
  };

  const handleVolumeChange = (val: number) => {
    const el = audioRef.current;
    if (!el) return;
    el.volume = val;
    setVolume(val);
    if (val > 0 && isMuted) {
      el.muted = false;
      setIsMuted(false);
    }
  };

  const cycleSpeed = () => {
    const speeds = [1, 1.25, 1.5, 0.75];
    const next = speeds[(speeds.indexOf(playbackRate) + 1) % speeds.length];
    setPlaybackRate(next);
    if (audioRef.current) {
      audioRef.current.playbackRate = next;
    }
  };

  const handleExportAudio = async () => {
    try {
      const msg = await saveMediaItemToDeviceStorage({
        filePath: item.filePath,
        mediaUrl: item.audioUrl,
        mediaType: item.mode === 'music' ? 'music' : item.mode === 'tts' ? 'tts' : 'audio',
        filename: `${item.mode}_${item.id}.wav`,
        mimeType: 'audio/wav',
      });
      onNotify?.(msg);
    } catch (err: any) {
      onNotify?.(err?.message || 'ذخیره فایل ناموفق بود.');
    }
  };

  const handleShareAudio = async () => {
    try {
      await shareMediaItemNatively({
        filePath: item.filePath,
        mediaUrl: item.audioUrl,
        filename: `${item.mode}_${item.id}.wav`,
        mimeType: 'audio/wav',
        title: item.title,
      });
    } catch (err: any) {
      onNotify?.(err?.message || 'اشتراک‌گذاری فایل ناموفق بود.');
    }
  };

  const exportSubtitle = (fmt: 'srt' | 'vtt' | 'txt') => {
    const segs =
      item.subtitles && item.subtitles.length > 0
        ? item.subtitles
        : [{ startSec: 0, endSec: Math.max(1, item.durationSec), text: editedText }];
    const content = fmt === 'txt' ? editedText : formatSubtitles(segs, fmt);
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `transcript_${item.id}.${fmt}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const peaks =
    item.waveform && item.waveform.length > 0
      ? item.waveform
      : Array.from({ length: 32 }, (_, idx) => 0.3 + 0.5 * Math.abs(Math.sin(idx * 0.6)));
  const progressRatio = duration > 0 ? Math.min(1, currentTime / duration) : 0;

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-3 shadow-xs">
      {item.audioUrl && (
        <audio
          ref={audioRef}
          src={item.audioUrl}
          preload="auto"
          loop={isLoop}
          onPlay={() => setIsPlaying(true)}
          onPause={() => setIsPlaying(false)}
          onEnded={() => {
            setIsPlaying(false);
            setCurrentTime(0);
          }}
          onLoadedMetadata={e => {
            const d = e.currentTarget.duration;
            if (Number.isFinite(d) && d > 0) setDuration(d);
          }}
          onTimeUpdate={e => setCurrentTime(e.currentTarget.currentTime)}
          onError={() => setPlayError('خطا در بارگذاری فایل صوتی در پلیر.')}
        />
      )}

      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
            {item.mode === 'music' ? (
              <Music className="w-4 h-4" />
            ) : item.mode === 'tts' ? (
              <Volume2 className="w-4 h-4" />
            ) : (
              <Mic className="w-4 h-4" />
            )}
          </div>
          <div className="min-w-0">
            <h4 className="text-xs md:text-sm font-bold text-slate-900 dark:text-white truncate">
              {item.title}
            </h4>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {item.mode === 'music' ? 'موسیقی' : item.mode === 'tts' ? 'گفتار TTS' : 'ویس به متن STT'} · {item.voiceLabel} · {item.modelUsed}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {item.audioUrl && (
            <>
              <button
                type="button"
                onClick={handleExportAudio}
                className="p-2 rounded-lg text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/50"
                title="ذخیره در حافظه گوشی"
              >
                <Download className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleShareAudio}
                className="p-2 rounded-lg text-slate-500 hover:text-indigo-600 hover:bg-slate-100 dark:hover:bg-slate-800"
                title="اشتراک‌گذاری"
              >
                <Share2 className="w-4 h-4" />
              </button>
            </>
          )}
          {onDelete && (
            <button
              onClick={() => onDelete(item.id)}
              className="p-2 rounded-lg text-slate-400 hover:text-rose-500"
              title="حذف"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {item.audioUrl && (
        <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 space-y-2.5">
          <div className="h-10 flex items-end gap-1 px-1" dir="ltr">
            {peaks.map((peak, i) => {
              const barRatio = i / peaks.length;
              const active = barRatio <= progressRatio;
              return (
                <button
                  key={i}
                  type="button"
                  onClick={() => handleSeek(barRatio * duration)}
                  className={`flex-1 rounded-full transition-colors ${
                    active
                      ? 'bg-indigo-600 dark:bg-indigo-400'
                      : 'bg-slate-300 dark:bg-slate-600 hover:bg-indigo-400'
                  }`}
                  style={{ height: `${Math.max(16, Math.round(peak * 100))}%` }}
                  aria-label="پرش در تایم‌لاین صدا"
                />
              );
            })}
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={togglePlay}
              className="w-10 h-10 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white flex items-center justify-center shrink-0 transition-colors"
              aria-label={isPlaying ? 'توقف' : 'پخش'}
            >
              {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
            </button>

            <div className="flex-1 space-y-1 min-w-0">
              <input
                type="range"
                min={0}
                max={Math.max(0.1, duration)}
                step={0.1}
                value={currentTime}
                onChange={e => handleSeek(Number(e.target.value))}
                dir="ltr"
                className="w-full accent-indigo-600 h-1.5"
              />
              <div className="flex items-center justify-between text-[11px] font-mono text-slate-500 tabular-nums">
                <span>{formatMediaTime(currentTime)}</span>
                <span>{formatMediaTime(duration)}</span>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={cycleSpeed}
                className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-mono text-slate-700 dark:text-slate-300"
              >
                {playbackRate}x
              </button>
              <button
                type="button"
                onClick={() => setIsLoop(l => !l)}
                className={`p-2 rounded-lg transition-colors ${
                  isLoop
                    ? 'bg-indigo-100 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-400'
                    : 'text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                <Repeat className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={toggleMute}
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-700"
              >
                {isMuted || volume === 0 ? (
                  <VolumeX className="w-4 h-4 text-rose-500" />
                ) : (
                  <Volume2 className="w-4 h-4" />
                )}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={isMuted ? 0 : volume}
                onChange={e => handleVolumeChange(Number(e.target.value))}
                dir="ltr"
                className="hidden sm:block w-14 accent-indigo-600 h-1"
              />
            </div>
          </div>
          {playError && <p className="text-[11px] text-rose-500">{playError}</p>}
        </div>
      )}

      {/* Editable Transcript + Subtitle Export for STT items */}
      {item.mode === 'stt' && (
        <div className="space-y-2 pt-1">
          <textarea
            rows={2}
            value={editedText}
            onChange={e => {
              setEditedText(e.target.value);
              onUpdateTranscript?.(item.id, e.target.value);
            }}
            placeholder="متن استخراج‌شده (قابل ویرایش)..."
            className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-800 dark:text-slate-100"
          />
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="text-slate-500">خروجی زیرنویس و متن:</span>
            {(['srt', 'vtt', 'txt'] as const).map(fmt => (
              <button
                key={fmt}
                type="button"
                onClick={() => exportSubtitle(fmt)}
                className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-indigo-50 text-indigo-600 dark:text-indigo-400 font-mono font-semibold uppercase"
              >
                .{fmt}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

interface InlineVideoPlayerProps {
  item: GeneratedVideoItem;
  onExpand?: (item: GeneratedVideoItem) => void;
  onDelete?: (id: string) => void;
  onNotify?: (msg: string) => void;
}

export const InlineVideoPlayer: React.FC<InlineVideoPlayerProps> = ({
  item,
  onExpand,
  onDelete,
  onNotify,
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(item.durationSec);
  const [fallbackFrameIdx, setFallbackFrameIdx] = useState(0);
  const frames = item.frames || [];

  useEffect(() => {
    if (item.videoUrl || !isPlaying || frames.length === 0) return;
    const interval = setInterval(() => {
      setFallbackFrameIdx(prev => (prev + 1) % frames.length);
    }, Math.max(40, Math.round(1000 / item.fps)));
    return () => clearInterval(interval);
  }, [item.videoUrl, isPlaying, frames.length, item.fps]);

  const togglePlay = () => {
    if (item.videoUrl && videoRef.current) {
      if (isPlaying) {
        videoRef.current.pause();
      } else {
        videoRef.current.play().catch(() => {});
      }
    } else {
      setIsPlaying(p => !p);
    }
  };

  const handleSeek = (val: number) => {
    if (item.videoUrl && videoRef.current) {
      videoRef.current.currentTime = val;
      setCurrentTime(val);
    } else if (frames.length > 0) {
      const idx = Math.min(
        frames.length - 1,
        Math.floor((val / Math.max(0.1, duration)) * frames.length)
      );
      setFallbackFrameIdx(idx);
      setCurrentTime(val);
    }
  };

  const handleSaveVideo = async () => {
    try {
      const msg = await saveMediaItemToDeviceStorage({
        filePath: item.filePath,
        mediaUrl: item.videoUrl,
        mediaType: 'video',
        filename: `hoosh_video_${item.id}.mp4`,
        mimeType: 'video/mp4',
      });
      onNotify?.(msg);
    } catch (err: any) {
      onNotify?.(err?.message || 'ذخیره ویدیو ناموفق بود.');
    }
  };

  const handleShareVideo = async () => {
    try {
      await shareMediaItemNatively({
        filePath: item.filePath,
        mediaUrl: item.videoUrl,
        filename: `hoosh_video_${item.id}.mp4`,
        mimeType: 'video/mp4',
        title: item.prompt,
      });
    } catch (err: any) {
      onNotify?.(err?.message || 'اشتراک‌گذاری ویدیو ناموفق بود.');
    }
  };

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-xs">
      <div className="relative bg-slate-950 aspect-video flex items-center justify-center">
        {item.videoUrl ? (
          <video
            ref={videoRef}
            src={item.videoUrl}
            poster={item.posterUrl || undefined}
            playsInline
            loop
            muted={isMuted}
            onPlay={() => setIsPlaying(true)}
            onPause={() => setIsPlaying(false)}
            onLoadedMetadata={e => {
              const d = e.currentTarget.duration;
              if (Number.isFinite(d) && d > 0) setDuration(d);
            }}
            onTimeUpdate={e => setCurrentTime(e.currentTarget.currentTime)}
            className="w-full h-full object-contain"
          />
        ) : (
          <img
            src={frames[fallbackFrameIdx] || item.posterUrl || ''}
            alt={item.prompt}
            className="w-full h-full object-contain"
          />
        )}

        <button
          type="button"
          onClick={togglePlay}
          className="absolute inset-0 flex items-center justify-center bg-black/20 hover:bg-black/30 transition-colors"
          aria-label={isPlaying ? 'توقف ویدیو' : 'پخش ویدیو'}
        >
          {!isPlaying && (
            <div className="w-12 h-12 rounded-full bg-indigo-600/95 text-white flex items-center justify-center shadow-lg">
              <Play className="w-5 h-5" />
            </div>
          )}
        </button>

        {onExpand && (
          <button
            type="button"
            onClick={() => onExpand(item)}
            className="absolute top-2.5 left-2.5 p-2 rounded-lg bg-black/60 text-white hover:bg-black/80"
          >
            <Maximize2 className="w-4 h-4" />
          </button>
        )}
      </div>

      <div className="p-3.5 space-y-2.5">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={togglePlay}
            className="p-2 rounded-lg bg-indigo-600 text-white shrink-0"
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
          </button>

          <input
            type="range"
            min={0}
            max={Math.max(0.5, duration)}
            step={0.1}
            value={currentTime}
            onChange={e => handleSeek(Number(e.target.value))}
            dir="ltr"
            className="flex-1 accent-indigo-600 h-1.5"
          />

          <span className="text-[11px] font-mono text-slate-500 tabular-nums shrink-0">
            {formatMediaTime(currentTime)} / {formatMediaTime(duration)}
          </span>

          {item.videoUrl && (
            <button
              type="button"
              onClick={() => setIsMuted(m => !m)}
              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
          <div className="min-w-0">
            <p className="text-slate-700 dark:text-slate-200 truncate font-medium">{item.prompt}</p>
            <p className="text-[10px] text-slate-400 truncate">
              {item.modelUsed} · {item.motionStyle}
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleSaveVideo}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 font-semibold"
            >
              <Download className="w-3.5 h-3.5" />
              <span>ذخیره</span>
            </button>
            <button
              type="button"
              onClick={handleShareVideo}
              className="p-1.5 rounded-lg text-slate-500 hover:text-indigo-600"
              title="اشتراک‌گذاری"
            >
              <Share2 className="w-3.5 h-3.5" />
            </button>
            {onDelete && (
              <button
                onClick={() => onDelete(item.id)}
                className="p-1.5 text-slate-400 hover:text-rose-500"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

interface MediaLibraryScreenProps {
  initialSubTab?: MediaStudioSubTab;
  audioItems: AudioStudioItem[];
  videoItems: GeneratedVideoItem[];
  imageItems: GeneratedImageItem[];
  onDeleteAudio: (id: string) => void;
  onDeleteVideo: (id: string) => void;
  onDeleteImage: (id: string) => void;
  onUpdateAudioTranscript?: (id: string, nextText: string) => void;
  onAddAudio?: (item: AudioStudioItem) => void;
  onAddVideo?: (item: GeneratedVideoItem) => void;
  onAddImage?: (item: GeneratedImageItem) => void;
  onNavigateToEngines?: (engineId?: EngineModalityId) => void;
}

export const MediaLibraryScreen: React.FC<MediaLibraryScreenProps> = ({
  initialSubTab = 'library',
  audioItems,
  videoItems,
  imageItems,
  onDeleteAudio,
  onDeleteVideo,
  onDeleteImage,
  onUpdateAudioTranscript,
  onAddAudio,
  onAddVideo,
  onAddImage,
  onNavigateToEngines,
}) => {
  const [subTab, setSubTab] = useState<MediaStudioSubTab>(initialSubTab);
  const [filter, setFilter] = useState<'all' | 'image' | 'video' | 'music' | 'tts' | 'stt'>('all');
  const [sortOrder, setSortOrder] = useState<'newest' | 'oldest' | 'title'>('newest');
  const [searchQuery, setSearchQuery] = useState('');

  const [selectedPhoto, setSelectedPhoto] = useState<GeneratedImageItem | null>(null);
  const [photoZoom, setPhotoZoom] = useState(1);
  const [expandedVideo, setExpandedVideo] = useState<GeneratedVideoItem | null>(null);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [hubRecords, setHubRecords] = useState<Record<string, EngineModelInstallRecord>>(() =>
    loadEngineHubRecords()
  );

  // Image Studio State
  const [imgPrompt, setImgPrompt] = useState('');
  const [imgNegPrompt, setImgNegPrompt] = useState('blurry, low quality, distorted, watermark');
  const [imgSize, setImgSize] = useState<'256' | '384' | '512'>('384');
  const [imgSteps, setImgSteps] = useState(14);
  const [imgCfg, setImgCfg] = useState(6.5);
  const [imgSeed, setImgSeed] = useState(-1);
  const [imgInitPath, setImgInitPath] = useState<string | undefined>(undefined);
  const [imgStrength, setImgStrength] = useState(0.65);
  const [selectedImgSpecId, setSelectedImgSpecId] = useState('');
  const [isGeneratingImg, setIsGeneratingImg] = useState(false);
  const [imgProgress, setImgProgress] = useState<{ pct: number; stage: string } | null>(null);

  // Video Studio State
  const [vidPrompt, setVidPrompt] = useState('');
  const [vidNegPrompt, setVidNegPrompt] = useState('blurry, distorted, static');
  const [vidKeyframes, setVidKeyframes] = useState(4);
  const [vidSteps, setVidSteps] = useState(10);
  const [vidFps, setVidFps] = useState(16);
  const [vidInitPath, setVidInitPath] = useState<string | undefined>(undefined);
  const [selectedVidSpecId, setSelectedVidSpecId] = useState('');
  const [isGeneratingVid, setIsGeneratingVid] = useState(false);
  const [vidProgress, setVidProgress] = useState<{ pct: number; stage: string } | null>(null);

  // Music Studio State
  const [musicPrompt, setMusicPrompt] = useState(
    'ambient electronic synthesizer melody with soft atmospheric pads and steady lo-fi beat'
  );
  const [musicDuration, setMusicDuration] = useState(5);
  const [musicGuidance, setMusicGuidance] = useState(3.0);
  const [isGeneratingMusic, setIsGeneratingMusic] = useState(false);
  const [musicStatus, setMusicStatus] = useState<string | null>(null);

  // TTS + STT Studio State
  const [ttsText, setTtsText] = useState('سلام! این یک نمونه صدای فارسی کاملاً آفلاین در هوش آفلاین است.');
  const [ttsSpeed, setTtsSpeed] = useState(1.0);
  const [ttsSpeakerId, setTtsSpeakerId] = useState(0);
  const [selectedTtsSpecId, setSelectedTtsSpecId] = useState('');
  const [isSynthesizingTts, setIsSynthesizingTts] = useState(false);

  const [selectedSttSpecId, setSelectedSttSpecId] = useState('');
  const [sttLanguage, setSttLanguage] = useState('fa');
  const [isRecordingStt, setIsRecordingStt] = useState(false);
  const [isTranscribingStt, setIsTranscribingStt] = useState(false);
  const [latestSttItem, setLatestSttItem] = useState<AudioStudioItem | null>(null);

  const audioPickerRef = useRef<HTMLInputElement>(null);
  const videoPickerRef = useRef<HTMLInputElement>(null);
  const imagePickerRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  useEffect(() => {
    const syncHub = () => setHubRecords(loadEngineHubRecords());
    window.addEventListener('hooshEngineHubUpdated', syncHub);
    return () => window.removeEventListener('hooshEngineHubUpdated', syncHub);
  }, []);

  const readyImgSpecs = findReadyEngineModels('image_diffusion', hubRecords);
  const readyVidSpecs = findReadyEngineModels('video_diffusion', hubRecords);
  const readyMusicSpecs = findReadyEngineModels('music_audio', hubRecords);
  const readyTtsSpecs = findReadyEngineModels('tts_neural', hubRecords);
  const readySttSpecs = findReadyEngineModels('stt_whisper', hubRecords);

  useEffect(() => {
    if (!selectedImgSpecId && readyImgSpecs[0]) setSelectedImgSpecId(readyImgSpecs[0].id);
    if (!selectedVidSpecId && readyVidSpecs[0]) setSelectedVidSpecId(readyVidSpecs[0].id);
    if (!selectedTtsSpecId && readyTtsSpecs[0]) setSelectedTtsSpecId(readyTtsSpecs[0].id);
    if (!selectedSttSpecId && readySttSpecs[0]) setSelectedSttSpecId(readySttSpecs[0].id);
  }, [hubRecords]);

  const totalCount = audioItems.length + videoItems.length + imageItems.length;

  // Filtered & Sorted lists for Unified Library
  const q = searchQuery.trim().toLowerCase();
  const sortFn = <T extends { timestamp: number }>(arr: T[], labelGetter: (x: T) => string) => {
    const copy = [...arr];
    if (sortOrder === 'oldest') copy.sort((a, b) => a.timestamp - b.timestamp);
    else if (sortOrder === 'title') copy.sort((a, b) => labelGetter(a).localeCompare(labelGetter(b)));
    else copy.sort((a, b) => b.timestamp - a.timestamp);
    return copy;
  };

  const filteredImages = sortFn(
    imageItems.filter(
      img =>
        !q ||
        img.prompt.toLowerCase().includes(q) ||
        img.modelUsed.toLowerCase().includes(q)
    ),
    x => x.prompt
  );

  const filteredVideos = sortFn(
    videoItems.filter(
      v =>
        !q ||
        v.prompt.toLowerCase().includes(q) ||
        v.modelUsed.toLowerCase().includes(q)
    ),
    x => x.prompt
  );

  const filteredAudios = sortFn(
    audioItems.filter(a => {
      if (filter === 'music' && a.mode !== 'music') return false;
      if (filter === 'tts' && a.mode !== 'tts') return false;
      if (filter === 'stt' && a.mode !== 'stt') return false;
      if (!q) return true;
      return (
        a.title.toLowerCase().includes(q) ||
        a.text.toLowerCase().includes(q) ||
        a.modelUsed.toLowerCase().includes(q)
      );
    }),
    x => x.title
  );

  // Import Local Media Files into Persistent Library
  const handlePickLocalAudio = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !onAddAudio) return;
    setNotice(null);
    try {
      const inspected = await inspectLocalAudioClip({
        blob: file,
        title: file.name,
        voiceLabel: 'فایل صوتی محلی گوشی',
        modelUsed: 'پخش‌کننده بومی گوشی',
      });
      await upsertPersistedMediaRecord('audio', inspected, file);
      onAddAudio(inspected);
      setSubTab('library');
      setFilter('all');
    } catch {
      setNotice({ type: 'err', text: 'باز کردن فایل صوتی انتخاب‌شده ناموفق بود.' });
    } finally {
      if (audioPickerRef.current) audioPickerRef.current.value = '';
    }
  };

  const handlePickLocalVideo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !onAddVideo) return;
    setNotice(null);
    try {
      const videoUrl = URL.createObjectURL(file);
      const item: GeneratedVideoItem = {
        id: `video-${Date.now()}`,
        prompt: file.name,
        width: 1280,
        height: 720,
        durationSec: 1,
        fps: 30,
        motionStyle: 'ویدیوی محلی',
        videoUrl,
        modelUsed: 'پخش‌کننده بومی گوشی',
        timestamp: Date.now(),
        source: 'imported',
      };
      await upsertPersistedMediaRecord('video', item, file);
      onAddVideo(item);
      setSubTab('library');
      setFilter('video');
    } catch {
      setNotice({ type: 'err', text: 'باز کردن فایل ویدیویی انتخاب‌شده ناموفق بود.' });
    } finally {
      if (videoPickerRef.current) videoPickerRef.current.value = '';
    }
  };

  const handlePickLocalImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !onAddImage) return;
    setNotice(null);
    try {
      const imageUrl = URL.createObjectURL(file);
      const item: GeneratedImageItem = {
        id: `img-${Date.now()}`,
        prompt: file.name,
        width: 0,
        height: 0,
        steps: 0,
        seed: Math.floor(Math.random() * 100000),
        imageUrl,
        dataUrl: imageUrl,
        modelUsed: 'گالری محلی گوشی',
        timestamp: Date.now(),
        source: 'imported',
      };
      await upsertPersistedMediaRecord('image', item, file);
      onAddImage(item);
      setSubTab('library');
      setFilter('image');
    } catch {
      setNotice({ type: 'err', text: 'باز کردن تصویر انتخاب‌شده ناموفق بود.' });
    } finally {
      if (imagePickerRef.current) imagePickerRef.current.value = '';
    }
  };

  // === RUNNERS ===
  const handleRunImageStudio = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!imgPrompt.trim() || isGeneratingImg) return;
    const rec = hubRecords[selectedImgSpecId];
    if (!rec || rec.status !== 'ready') return;
    setNotice(null);
    setIsGeneratingImg(true);
    setImgProgress({ pct: 5, stage: 'بارگذاری مدل دیفیوژن...' });
    try {
      const dim = Number(imgSize);
      const item = await generateOfflineImage({
        record: rec,
        prompt: imgPrompt.trim(),
        negativePrompt: imgNegPrompt.trim(),
        initImagePath: imgInitPath,
        strength: imgInitPath ? imgStrength : undefined,
        width: dim,
        height: dim,
        steps: imgSteps,
        cfgScale: imgCfg,
        seed: imgSeed,
        threads: 4,
        onProgress: (percent, stage) => setImgProgress({ pct: percent, stage }),
      });
      onAddImage?.(item);
      setNotice({ type: 'ok', text: 'تصویر جدید با موتور دیفیوژن ساخته شد و در کتابخانه ذخیره گردید.' });
      setSubTab('library');
      setFilter('image');
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'تولید تصویر ناموفق بود.' });
    } finally {
      setIsGeneratingImg(false);
      setImgProgress(null);
    }
  };

  const handleRunVideoStudio = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!vidPrompt.trim() || isGeneratingVid) return;
    const rec = hubRecords[selectedVidSpecId];
    if (!rec || rec.status !== 'ready') return;
    setNotice(null);
    setIsGeneratingVid(true);
    setVidProgress({ pct: 5, stage: 'آماده‌سازی فریم کلیدی دیفیوژن...' });
    try {
      const item = await generateOfflineVideo({
        record: rec,
        prompt: vidPrompt.trim(),
        negativePrompt: vidNegPrompt.trim(),
        initImagePath: vidInitPath,
        width: 384,
        height: 384,
        keyframes: vidKeyframes,
        steps: vidSteps,
        fps: vidFps,
        threads: 4,
        onProgress: (percent, stage) => setVidProgress({ pct: percent, stage }),
      });
      onAddVideo?.(item);
      setNotice({ type: 'ok', text: 'ویدیوی MP4 با موفقیت رندر شد و در گالری ویدیوها قرار گرفت.' });
      setSubTab('library');
      setFilter('video');
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'رندر ویدیو ناموفق بود.' });
    } finally {
      setIsGeneratingVid(false);
      setVidProgress(null);
    }
  };

  const handleRunMusicStudio = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!musicPrompt.trim() || isGeneratingMusic) return;
    const spec = readyMusicSpecs[0];
    const rec = spec ? hubRecords[spec.id] : undefined;
    if (!rec || rec.status !== 'ready') return;
    setNotice(null);
    setIsGeneratingMusic(true);
    setMusicStatus('در حال بارگذاری مدل MusicGen Q4 ONNX...');
    try {
      const item = await generateOfflineMusic({
        record: rec,
        prompt: musicPrompt.trim(),
        durationSec: musicDuration,
        guidanceScale: musicGuidance,
        onStatus: msg => setMusicStatus(msg),
      });
      onAddAudio?.(item);
      setNotice({ type: 'ok', text: 'قطعه موسیقی واقعی تولید و در کتابخانه صوتی ذخیره شد.' });
      setSubTab('library');
      setFilter('music');
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'ساخت موسیقی ناموفق بود.' });
    } finally {
      setIsGeneratingMusic(false);
      setMusicStatus(null);
    }
  };

  const handleRunTts = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ttsText.trim() || isSynthesizingTts) return;
    const rec = hubRecords[selectedTtsSpecId];
    if (!rec || rec.status !== 'ready') return;
    setNotice(null);
    setIsSynthesizingTts(true);
    try {
      const item = await synthesizeOfflineSpeech({
        ttsRecord: rec,
        text: ttsText.trim(),
        speed: ttsSpeed,
        speakerId: ttsSpeakerId,
        threads: 2,
      });
      onAddAudio?.(item);
      setNotice({ type: 'ok', text: 'فایل گفتار WAV ساخته شد و در کتابخانه ذخیره گردید.' });
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'تولید گفتار ناموفق بود.' });
    } finally {
      setIsSynthesizingTts(false);
    }
  };

  const handleToggleSttMic = async () => {
    const rec = hubRecords[selectedSttSpecId];
    if (!rec || rec.status !== 'ready') return;
    setNotice(null);
    if (isRecordingStt) {
      setIsRecordingStt(false);
      setIsTranscribingStt(true);
      try {
        const res = await stopNativeMicAndTranscribe({
          whisperRecord: rec,
          language: sttLanguage,
          threads: 4,
        });
        setLatestSttItem(res);
        onAddAudio?.(res);
      } catch (err: any) {
        setNotice({ type: 'err', text: err?.message || 'تبدیل صدا ناموفق بود.' });
      } finally {
        setIsTranscribingStt(false);
      }
      return;
    }

    try {
      await startNativeMicRecording();
      setIsRecordingStt(true);
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'ضبط میکروفون ناموفق بود.' });
    }
  };

  const handlePickAudioForWhisper = async () => {
    const rec = hubRecords[selectedSttSpecId];
    if (!rec || rec.status !== 'ready') return;
    setNotice(null);
    try {
      const picked = await pickAndroidChatAttachments('audio');
      const att = picked.attachments.find(a => a.kind === 'audio' && a.filePath);
      if (!att?.filePath) {
        if (picked.rejected.length > 0) {
          setNotice({ type: 'err', text: picked.rejected[0].reason });
        }
        return;
      }
      setIsTranscribingStt(true);
      const item = await transcribeOfflineAudioFile({
        whisperRecord: rec,
        audioPath: att.filePath,
        language: sttLanguage,
        threads: 4,
        title: att.name,
        audioUrlForLibrary: att.previewUrl,
      });
      setLatestSttItem(item);
      onAddAudio?.(item);
    } catch (err: any) {
      if (!String(err?.message || '').includes('CANCELLED')) {
        setNotice({ type: 'err', text: err?.message || 'پیاده‌سازی فایل صوتی ناموفق بود.' });
      }
    } finally {
      setIsTranscribingStt(false);
    }
  };

  const renderMissingEngineBanner = (engineId: EngineModalityId, label: string) => (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 text-center space-y-3">
      <PackageCheck className="w-10 h-10 text-indigo-500 mx-auto" />
      <h3 className="text-sm font-bold text-slate-900 dark:text-white">
        {label} هنوز نصب نشده است
      </h3>
      <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
        برای اجرای واقعی و کاملاً آفلاین بدون شبیه‌سازی، ابتدا بسته مدل و زمان‌اجرای این بخش را از مرکز موتورها دانلود و تایید کنید.
      </p>
      {onNavigateToEngines && (
        <button
          type="button"
          onClick={() => onNavigateToEngines(engineId)}
          className="min-h-[42px] px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5"
        >
          <PackageCheck className="w-4 h-4" />
          <span>رفتن به مرکز موتورها و نصب</span>
        </button>
      )}
    </div>
  );

  return (
    <div className="flex-1 flex flex-col overflow-hidden relative bg-slate-50 dark:bg-slate-950">
      <div className="flex-1 overflow-y-auto p-4 md:p-6 space-y-5">
        {/* Top Studio & Library Switcher */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 space-y-3">
          <div className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
            {[
              { id: 'library', label: `کتابخانه یکپارچه (${totalCount})`, icon: <Play className="w-3.5 h-3.5" /> },
              { id: 'image_studio', label: 'استودیوی عکس', icon: <ImageIcon className="w-3.5 h-3.5" /> },
              { id: 'video_studio', label: 'استودیوی ویدیو', icon: <Film className="w-3.5 h-3.5" /> },
              { id: 'music_studio', label: 'آهنگ‌سازی (MusicGen)', icon: <Music className="w-3.5 h-3.5" /> },
              { id: 'speech_studio', label: 'گفتار (TTS / Whisper)', icon: <Mic className="w-3.5 h-3.5" /> },
            ].map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubTab(tab.id as MediaStudioSubTab)}
                className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                  subTab === tab.id
                    ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
              </button>
            ))}
          </div>
        </div>

        {notice && (
          <div
            className={`flex items-center justify-between gap-2 p-3.5 rounded-xl border text-xs ${
              notice.type === 'ok'
                ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                : 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
            }`}
          >
            <div className="flex items-center gap-2">
              {notice.type === 'ok' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0" />
              )}
              <span>{notice.text}</span>
            </div>
            <button type="button" onClick={() => setNotice(null)} className="p-1">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* ================================================================= */}
        {/* SUBTAB 1: UNIFIED PERSISTENT MEDIA LIBRARY                        */}
        {/* ================================================================= */}
        {subTab === 'library' && (
          <div className="space-y-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-3">
              <div className="flex flex-col md:flex-row gap-2.5">
                <div className="relative flex-1">
                  <Search className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={e => setSearchQuery(e.target.value)}
                    placeholder="جستجو در نام، پرامپت یا متن فایل‌های کتابخانه..."
                    className="w-full min-h-[40px] pr-9 pl-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white"
                  />
                </div>
                <select
                  value={sortOrder}
                  onChange={e => setSortOrder(e.target.value as typeof sortOrder)}
                  className="min-h-[40px] px-3 py-2 bg-slate-100 dark:bg-slate-800 rounded-xl text-xs font-medium text-slate-800 dark:text-slate-200"
                >
                  <option value="newest">جدیدترین</option>
                  <option value="oldest">قدیمی‌ترین</option>
                  <option value="title">حروف الفبا</option>
                </select>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
                  {[
                    { id: 'all', label: `همه (${totalCount})` },
                    { id: 'image', label: `عکس (${imageItems.length})` },
                    { id: 'video', label: `ویدیو (${videoItems.length})` },
                    { id: 'music', label: `موسیقی (${audioItems.filter(a => a.mode === 'music').length})` },
                    { id: 'tts', label: `گفتار TTS (${audioItems.filter(a => a.mode === 'tts').length})` },
                    { id: 'stt', label: `متن/ویس STT (${audioItems.filter(a => a.mode === 'stt').length})` },
                  ].map(tab => (
                    <button
                      key={tab.id}
                      onClick={() => setFilter(tab.id as typeof filter)}
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                        filter === tab.id
                          ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                {(onAddAudio || onAddVideo || onAddImage) && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <input ref={audioPickerRef} type="file" accept="audio/*" onChange={handlePickLocalAudio} className="hidden" />
                    <input ref={videoPickerRef} type="file" accept="video/*" onChange={handlePickLocalVideo} className="hidden" />
                    <input ref={imagePickerRef} type="file" accept="image/*" onChange={handlePickLocalImage} className="hidden" />
                    {onAddAudio && (
                      <button
                        type="button"
                        onClick={() => audioPickerRef.current?.click()}
                        className="px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>افزودن صوت</span>
                      </button>
                    )}
                    {onAddVideo && (
                      <button
                        type="button"
                        onClick={() => videoPickerRef.current?.click()}
                        className="px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1"
                      >
                        <Film className="w-3.5 h-3.5" />
                        <span>افزودن ویدیو</span>
                      </button>
                    )}
                    {onAddImage && (
                      <button
                        type="button"
                        onClick={() => imagePickerRef.current?.click()}
                        className="px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1"
                      >
                        <ImageIcon className="w-3.5 h-3.5" />
                        <span>افزودن عکس</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>

            {totalCount === 0 ? (
              <div className="text-center py-14 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl space-y-3 px-4">
                <Sparkles className="w-10 h-10 text-indigo-500 mx-auto" />
                <h2 className="text-sm font-bold text-slate-800 dark:text-slate-200">
                  کتابخانه رسانه هنوز خالی است
                </h2>
                <p className="text-xs text-slate-500 max-w-sm mx-auto leading-relaxed">
                  تصاویر، ویدیوها، آهنگ‌ها و ویس‌های تولیدشده در استودیوهای بالا یا فایل‌های واردشده از گوشی به‌صورت ماندگار اینجا نگهداری می‌شوند.
                </p>
              </div>
            ) : (
              <div className="space-y-6">
                {(filter === 'all' || filter === 'image') && filteredImages.length > 0 && (
                  <section className="space-y-3">
                    <h2 className="text-xs font-bold text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
                      <ImageIcon className="w-4 h-4 text-indigo-500" />
                      <span>گالری عکس‌ها ({filteredImages.length})</span>
                    </h2>
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
                      {filteredImages.map(img => {
                        const src = img.imageUrl || img.dataUrl || '';
                        return (
                          <div
                            key={img.id}
                            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden"
                          >
                            <button
                              type="button"
                              onClick={() => {
                                setPhotoZoom(1);
                                setSelectedPhoto(img);
                              }}
                              className="w-full block aspect-square overflow-hidden bg-slate-950"
                            >
                              <img
                                src={src}
                                alt={img.prompt}
                                className="w-full h-full object-cover hover:scale-105 transition-transform"
                              />
                            </button>
                            <div className="p-3 space-y-2">
                              <p className="text-xs text-slate-700 dark:text-slate-200 line-clamp-2">
                                {img.prompt}
                              </p>
                              <div className="flex items-center justify-between pt-1 border-t border-slate-100 dark:border-slate-800 text-[11px]">
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      try {
                                        const msg = await saveMediaItemToDeviceStorage({
                                          filePath: img.filePath,
                                          mediaUrl: src,
                                          mediaType: 'image',
                                          filename: `hoosh_img_${img.seed}.png`,
                                          mimeType: 'image/png',
                                        });
                                        setNotice({ type: 'ok', text: msg });
                                      } catch (err: any) {
                                        setNotice({ type: 'err', text: err?.message || 'ذخیره ناموفق بود.' });
                                      }
                                    }}
                                    className="text-indigo-600 dark:text-indigo-400 font-semibold flex items-center gap-1"
                                  >
                                    <Download className="w-3.5 h-3.5" />
                                    <span>ذخیره</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      shareMediaItemNatively({
                                        filePath: img.filePath,
                                        mediaUrl: src,
                                        filename: `hoosh_img_${img.seed}.png`,
                                        mimeType: 'image/png',
                                        title: img.prompt,
                                      }).catch(() => {})
                                    }
                                    className="text-slate-500 hover:text-indigo-600 p-1"
                                    title="اشتراک‌گذاری"
                                  >
                                    <Share2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                                <button
                                  onClick={() => onDeleteImage(img.id)}
                                  className="text-slate-400 hover:text-rose-500 p-1"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                )}

                {(filter === 'all' || filter === 'video') && filteredVideos.length > 0 && (
                  <section className="space-y-3">
                    <h2 className="text-xs font-bold text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
                      <Film className="w-4 h-4 text-indigo-500" />
                      <span>ویدیوها ({filteredVideos.length})</span>
                    </h2>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {filteredVideos.map(v => (
                        <InlineVideoPlayer
                          key={v.id}
                          item={v}
                          onExpand={setExpandedVideo}
                          onDelete={onDeleteVideo}
                          onNotify={text => setNotice({ type: 'ok', text })}
                        />
                      ))}
                    </div>
                  </section>
                )}

                {(filter === 'all' || filter === 'music' || filter === 'tts' || filter === 'stt') &&
                  filteredAudios.length > 0 && (
                    <section className="space-y-3">
                      <h2 className="text-xs font-bold text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
                        <Music className="w-4 h-4 text-indigo-500" />
                        <span>فایل‌های صوتی و گفتاری ({filteredAudios.length})</span>
                      </h2>
                      <div className="grid grid-cols-1 gap-3">
                        {filteredAudios.map(item => (
                          <InlineAudioPlayer
                            key={item.id}
                            item={item}
                            onDelete={onDeleteAudio}
                            onUpdateTranscript={onUpdateAudioTranscript}
                            onNotify={text => setNotice({ type: 'ok', text })}
                          />
                        ))}
                      </div>
                    </section>
                  )}
              </div>
            )}
          </div>
        )}

        {/* ================================================================= */}
        {/* SUBTAB 2: IMAGE DIFFUSION STUDIO                                  */}
        {/* ================================================================= */}
        {subTab === 'image_studio' && (
          readyImgSpecs.length === 0 ? (
            renderMissingEngineBanner('image_diffusion', 'مدل تصویرسازی آفلاین (Stable Diffusion GGUF)')
          ) : (
            <form
              onSubmit={handleRunImageStudio}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4 max-w-3xl mx-auto"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-sm md:text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <ImageIcon className="w-5 h-5 text-indigo-500" />
                  <span>استودیوی تولید عکس آفلاین (stable-diffusion.cpp)</span>
                </h2>
                <select
                  value={selectedImgSpecId}
                  onChange={e => setSelectedImgSpecId(e.target.value)}
                  className="px-3 py-1.5 bg-slate-100 dark:bg-slate-800 rounded-xl text-xs font-semibold"
                >
                  {readyImgSpecs.map(s => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1">توصیف تصویر (Prompt — انگلیسی دقیق‌تر است)</label>
                <textarea
                  rows={3}
                  value={imgPrompt}
                  onChange={e => setImgPrompt(e.target.value)}
                  dir="auto"
                  placeholder="A serene Persian turquoise garden at golden sunset, architectural dome, cinematic light"
                  className="w-full p-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1">موارد ناخواسته (Negative Prompt)</label>
                <input
                  type="text"
                  value={imgNegPrompt}
                  onChange={e => setImgNegPrompt(e.target.value)}
                  dir="ltr"
                  className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono"
                />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold mb-1">ابعاد</label>
                  <select
                    value={imgSize}
                    onChange={e => setImgSize(e.target.value as typeof imgSize)}
                    className="w-full p-2 bg-slate-100 dark:bg-slate-800 rounded-xl text-xs"
                  >
                    <option value="256">256 × 256 (سریع)</option>
                    <option value="384">384 × 384 (متعادل)</option>
                    <option value="512">512 × 512 (HD)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold mb-1 tabular-nums">مراحل (Steps): {imgSteps}</label>
                  <input type="range" min={6} max={28} value={imgSteps} onChange={e => setImgSteps(Number(e.target.value))} className="w-full accent-indigo-600 mt-2" />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold mb-1 tabular-nums">CFG Scale: {imgCfg}</label>
                  <input type="range" min={1} max={12} step={0.5} value={imgCfg} onChange={e => setImgCfg(Number(e.target.value))} className="w-full accent-indigo-600 mt-2" />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold mb-1">Seed (-1 تصادفی)</label>
                  <input type="number" value={imgSeed} onChange={e => setImgSeed(Number(e.target.value))} className="w-full p-2 bg-slate-100 dark:bg-slate-800 rounded-xl text-xs font-mono" />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <div className="flex items-center gap-2">
                  {isAndroidMultimodalSupported() && (
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await pickAndroidChatAttachments('image');
                        if (res.attachments[0]?.filePath) setImgInitPath(res.attachments[0].filePath);
                      }}
                      className="px-3 py-2 bg-slate-100 dark:bg-slate-800 rounded-xl text-xs font-semibold flex items-center gap-1.5"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>{imgInitPath ? 'تغییر عکس مرجع (Img2Img)' : 'انتخاب عکس مرجع (اختیاری)'}</span>
                    </button>
                  )}
                  {imgInitPath && (
                    <>
                      <input type="range" min={0.2} max={0.9} step={0.05} value={imgStrength} onChange={e => setImgStrength(Number(e.target.value))} className="w-20 accent-indigo-600" />
                      <button type="button" onClick={() => setImgInitPath(undefined)} className="text-xs text-rose-500">حذف</button>
                    </>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  {isGeneratingImg ? (
                    <button
                      type="button"
                      onClick={() => cancelOfflineDiffusion()}
                      className="min-h-[42px] px-4 py-2 bg-rose-600 text-white text-xs font-semibold rounded-xl flex items-center gap-1.5"
                    >
                      <Square className="w-3.5 h-3.5" />
                      <span>لغو ({imgProgress?.pct ?? 0}%)</span>
                    </button>
                  ) : (
                    <button
                      type="submit"
                      disabled={!imgPrompt.trim()}
                      className="min-h-[42px] px-5 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white text-xs font-semibold rounded-xl flex items-center gap-1.5"
                    >
                      <Sparkles className="w-4 h-4" />
                      <span>تولید عکس آفلاین</span>
                    </button>
                  )}
                </div>
              </div>

              {imgProgress && (
                <div className="space-y-1">
                  <div className="w-full h-2 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
                    <div className="h-full bg-indigo-600 transition-all" style={{ width: `${imgProgress.pct}%` }} />
                  </div>
                  <p className="text-[11px] text-slate-500 font-mono">{imgProgress.stage} · {imgProgress.pct}%</p>
                </div>
              )}
            </form>
          )
        )}

        {/* ================================================================= */}
        {/* SUBTAB 3: VIDEO DIFFUSION STUDIO                                  */}
        {/* ================================================================= */}
        {subTab === 'video_studio' && (
          readyVidSpecs.length === 0 ? (
            renderMissingEngineBanner('video_diffusion', 'مدل ویدیو دیفیوژن (SD Keyframes + MediaCodec MP4)')
          ) : (
            <form
              onSubmit={handleRunVideoStudio}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4 max-w-3xl mx-auto"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-sm md:text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Film className="w-5 h-5 text-indigo-500" />
                  <span>استودیوی ویدیوی آفلاین (MP4 H.264)</span>
                </h2>
                <select
                  value={selectedVidSpecId}
                  onChange={e => setSelectedVidSpecId(e.target.value)}
                  className="px-3 py-1.5 bg-slate-100 dark:bg-slate-800 rounded-xl text-xs font-semibold"
                >
                  {readyVidSpecs.map(s => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </div>

              <p className="text-[11px] text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 p-3 rounded-xl leading-relaxed">
                مدل‌های سنگین تک‌مرحله‌ای ویدیو مثل Wan2.1 نیازمند رم بیش از ۸ تا ۱۰ گیگابایت هستند؛ این استودیو توالی فریم‌های Img2Img را با stable-diffusion.cpp تولید و با MediaCodec سخت‌افزاری گوشی به MP4 واقعی تبدیل می‌کند.
              </p>

              <textarea
                rows={3}
                value={vidPrompt}
                onChange={e => setVidPrompt(e.target.value)}
                dir="auto"
                placeholder="Futuristic cyberpunk city street at night, neon reflections on wet road, cinematic shot"
                className="w-full p-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs"
              />

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold mb-1 tabular-nums">فریم کلیدی: {vidKeyframes}</label>
                  <input type="range" min={3} max={6} value={vidKeyframes} onChange={e => setVidKeyframes(Number(e.target.value))} className="w-full accent-indigo-600" />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold mb-1 tabular-nums">Steps هر فریم: {vidSteps}</label>
                  <input type="range" min={6} max={20} value={vidSteps} onChange={e => setVidSteps(Number(e.target.value))} className="w-full accent-indigo-600" />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold mb-1 tabular-nums">FPS: {vidFps}</label>
                  <input type="range" min={12} max={24} value={vidFps} onChange={e => setVidFps(Number(e.target.value))} className="w-full accent-indigo-600" />
                </div>
              </div>

              <div className="flex items-center justify-between pt-2">
                {isAndroidMultimodalSupported() && (
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await pickAndroidChatAttachments('image');
                      if (res.attachments[0]?.filePath) setVidInitPath(res.attachments[0].filePath);
                    }}
                    className="px-3 py-2 bg-slate-100 dark:bg-slate-800 rounded-xl text-xs font-semibold"
                  >
                    {vidInitPath ? 'عکس شروع انتخاب شد ✓' : 'انتخاب عکس شروع (Image-to-Video)'}
                  </button>
                )}

                <button
                  type="submit"
                  disabled={!vidPrompt.trim() || isGeneratingVid}
                  className="min-h-[42px] px-5 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white text-xs font-semibold rounded-xl flex items-center gap-1.5"
                >
                  {isGeneratingVid ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Film className="w-4 h-4" />}
                  <span>{isGeneratingVid ? `در حال رندر (${vidProgress?.pct ?? 0}%)` : 'ساخت ویدیو MP4'}</span>
                </button>
              </div>
            </form>
          )
        )}

        {/* ================================================================= */}
        {/* SUBTAB 4: MUSICGEN STUDIO (WEB + ANDROID ONNX)                    */}
        {/* ================================================================= */}
        {subTab === 'music_studio' && (
          readyMusicSpecs.length === 0 ? (
            renderMissingEngineBanner('music_audio', 'مدل آهنگ‌سازی عصبی (MusicGen-Small Q4 ONNX)')
          ) : (
            <form
              onSubmit={handleRunMusicStudio}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4 max-w-3xl mx-auto"
            >
              <h2 className="text-sm md:text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Music className="w-5 h-5 text-indigo-500" />
                <span>استودیوی تولید موسیقی آفلاین (Xenova/musicgen-small Q4 ONNX)</span>
              </h2>

              <textarea
                rows={3}
                value={musicPrompt}
                onChange={e => setMusicPrompt(e.target.value)}
                dir="ltr"
                className="w-full p-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono"
              />

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-[11px] font-semibold mb-1 tabular-nums">مدت (ثانیه): {musicDuration}s</label>
                  <input type="range" min={2} max={9} value={musicDuration} onChange={e => setMusicDuration(Number(e.target.value))} className="w-full accent-indigo-600" />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold mb-1 tabular-nums">Guidance Scale: {musicGuidance}</label>
                  <input type="range" min={1.5} max={5.0} step={0.5} value={musicGuidance} onChange={e => setMusicGuidance(Number(e.target.value))} className="w-full accent-indigo-600" />
                </div>
              </div>

              {musicStatus && (
                <p className="text-xs text-indigo-600 dark:text-indigo-400 font-medium">{musicStatus}</p>
              )}

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={!musicPrompt.trim() || isGeneratingMusic}
                  className="min-h-[42px] px-5 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white text-xs font-semibold rounded-xl flex items-center gap-1.5"
                >
                  {isGeneratingMusic ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Music className="w-4 h-4" />}
                  <span>{isGeneratingMusic ? 'در حال آهنگ‌سازی آفلاین...' : 'تولید موسیقی WAV'}</span>
                </button>
              </div>
            </form>
          )
        )}

        {/* ================================================================= */}
        {/* SUBTAB 5: SPEECH STUDIO (PERSIAN TTS + WHISPER STT)               */}
        {/* ================================================================= */}
        {subTab === 'speech_studio' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* TTS Panel */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Volume2 className="w-5 h-5 text-indigo-500" />
                  <span>تبدیل متن به گفتار فارسی (Piper TTS)</span>
                </h2>
                {readyTtsSpecs.length > 0 && (
                  <select
                    value={selectedTtsSpecId}
                    onChange={e => setSelectedTtsSpecId(e.target.value)}
                    className="px-2.5 py-1 bg-slate-100 dark:bg-slate-800 rounded-lg text-[11px] font-semibold"
                  >
                    {readyTtsSpecs.map(s => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                )}
              </div>

              {readyTtsSpecs.length === 0 ? (
                renderMissingEngineBanner('tts_neural', 'موتور گوینده فارسی/انگلیسی TTS')
              ) : (
                <form onSubmit={handleRunTts} className="space-y-3">
                  <textarea
                    rows={4}
                    value={ttsText}
                    onChange={e => setTtsText(e.target.value)}
                    placeholder="متن فارسی یا انگلیسی را برای تبدیل به صدا وارد کنید..."
                    className="w-full p-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs"
                  />
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold mb-1 tabular-nums">سرعت گفتار: {ttsSpeed}x</label>
                      <input type="range" min={0.7} max={1.4} step={0.05} value={ttsSpeed} onChange={e => setTtsSpeed(Number(e.target.value))} className="w-full accent-indigo-600" />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold mb-1 tabular-nums">شناسه گوینده (Kokoro): {ttsSpeakerId}</label>
                      <input type="number" min={0} max={10} value={ttsSpeakerId} onChange={e => setTtsSpeakerId(Number(e.target.value))} className="w-full p-1.5 bg-slate-100 dark:bg-slate-800 rounded-lg text-xs font-mono" />
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={!ttsText.trim() || isSynthesizingTts}
                    className="w-full min-h-[42px] px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-xl flex items-center justify-center gap-1.5"
                  >
                    {isSynthesizingTts ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Volume2 className="w-4 h-4" />}
                    <span>{isSynthesizingTts ? 'در حال ساخت صدا...' : 'تولید گفتار WAV و ذخیره در کتابخانه'}</span>
                  </button>
                </form>
              )}
            </div>

            {/* Whisper STT Panel */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Mic className="w-5 h-5 text-emerald-500" />
                  <span>تبدیل ویس و فایل به متن (Whisper STT)</span>
                </h2>
                {readySttSpecs.length > 0 && (
                  <select
                    value={selectedSttSpecId}
                    onChange={e => setSelectedSttSpecId(e.target.value)}
                    className="px-2.5 py-1 bg-slate-100 dark:bg-slate-800 rounded-lg text-[11px] font-semibold"
                  >
                    {readySttSpecs.map(s => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                )}
              </div>

              {readySttSpecs.length === 0 ? (
                renderMissingEngineBanner('stt_whisper', 'موتور تبدیل گفتار به متن Whisper')
              ) : (
                <div className="space-y-3">
                  <div>
                    <label className="block text-[11px] font-semibold mb-1">زبان گفتار</label>
                    <select
                      value={sttLanguage}
                      onChange={e => setSttLanguage(e.target.value)}
                      className="w-full p-2 bg-slate-100 dark:bg-slate-800 rounded-xl text-xs"
                    >
                      <option value="fa">فارسی (fa)</option>
                      <option value="en">انگلیسی (en)</option>
                      <option value="ar">عربی (ar)</option>
                      <option value="">تشخیص خودکار</option>
                    </select>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={handleToggleSttMic}
                      disabled={isTranscribingStt}
                      className={`min-h-[42px] px-3 py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 ${
                        isRecordingStt ? 'bg-rose-600 text-white animate-pulse' : 'bg-emerald-600 text-white'
                      }`}
                    >
                      {isTranscribingStt ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Mic className="w-4 h-4" />}
                      <span>{isRecordingStt ? 'توقف و تبدیل' : 'ضبط از میکروفون'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={handlePickAudioForWhisper}
                      disabled={isTranscribingStt || isRecordingStt}
                      className="min-h-[42px] px-3 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-800 dark:text-slate-100 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5"
                    >
                      <Upload className="w-4 h-4" />
                      <span>وارد کردن فایل صوتی</span>
                    </button>
                  </div>

                  {latestSttItem && (
                    <InlineAudioPlayer
                      item={latestSttItem}
                      onUpdateTranscript={onUpdateAudioTranscript}
                      onNotify={text => setNotice({ type: 'ok', text })}
                    />
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Photo Lightbox Modal */}
      {selectedPhoto && (
        <div
          className="absolute inset-0 z-50 bg-black/90 flex flex-col p-4"
          onClick={() => setSelectedPhoto(null)}
        >
          <div
            className="flex items-center justify-between text-white pb-3"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center gap-2">
              <button
                onClick={() => setPhotoZoom(z => Math.min(3, z + 0.5))}
                className="p-2 rounded-lg bg-white/10 hover:bg-white/20"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
              <button
                onClick={() => setPhotoZoom(z => Math.max(1, z - 0.5))}
                className="p-2 rounded-lg bg-white/10 hover:bg-white/20"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <button
                onClick={() => setPhotoZoom(1)}
                className="p-2 rounded-lg bg-white/10 hover:bg-white/20"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
              <button
                onClick={() => {
                  const src = selectedPhoto.imageUrl || selectedPhoto.dataUrl || '';
                  saveMediaItemToDeviceStorage({
                    filePath: selectedPhoto.filePath,
                    mediaUrl: src,
                    mediaType: 'image',
                    filename: `hoosh_img_${selectedPhoto.seed}.png`,
                    mimeType: 'image/png',
                  }).then(m => setNotice({ type: 'ok', text: m })).catch(() => {});
                }}
                className="p-2 rounded-lg bg-white/10 hover:bg-white/20"
              >
                <Download className="w-4 h-4" />
              </button>
              <button
                onClick={() => {
                  const src = selectedPhoto.imageUrl || selectedPhoto.dataUrl || '';
                  shareMediaItemNatively({
                    filePath: selectedPhoto.filePath,
                    mediaUrl: src,
                    filename: `hoosh_img_${selectedPhoto.seed}.png`,
                    mimeType: 'image/png',
                    title: selectedPhoto.prompt,
                  }).catch(() => {});
                }}
                className="p-2 rounded-lg bg-white/10 hover:bg-white/20"
              >
                <Share2 className="w-4 h-4" />
              </button>
            </div>
            <button
              onClick={() => setSelectedPhoto(null)}
              className="p-2 rounded-lg bg-white/10 hover:bg-white/20"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
          <div
            className="flex-1 overflow-auto flex items-center justify-center"
            onClick={e => e.stopPropagation()}
          >
            <img
              src={selectedPhoto.imageUrl || selectedPhoto.dataUrl || ''}
              alt={selectedPhoto.prompt}
              style={{ transform: `scale(${photoZoom})` }}
              className="max-w-full max-h-full rounded-xl transition-transform"
            />
          </div>
          <p className="text-xs text-slate-300 text-center pt-3">
            {selectedPhoto.prompt} · {selectedPhoto.modelUsed}
          </p>
        </div>
      )}

      {/* Expanded Video Modal */}
      {expandedVideo && (
        <div
          className="absolute inset-0 z-50 bg-black/90 flex flex-col justify-center p-4"
          onClick={() => setExpandedVideo(null)}
        >
          <div className="flex justify-end pb-2">
            <button
              onClick={() => setExpandedVideo(null)}
              className="p-2 rounded-lg bg-white/10 text-white hover:bg-white/20"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
          <div onClick={e => e.stopPropagation()} className="max-w-2xl mx-auto w-full">
            <InlineVideoPlayer item={expandedVideo} />
          </div>
        </div>
      )}
    </div>
  );
};
