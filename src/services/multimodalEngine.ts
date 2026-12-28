import {
  AudioStudioItem,
  EngineModelInstallRecord,
  GeneratedImageItem,
  GeneratedVideoItem,
  SubtitleSegment,
} from '../types';
import { engine } from './inferenceEngine';
import { getWebOfflineCacheEntry } from './engineHub';
import { getEngineModelSpecById } from './multimodalCatalog';
import { upsertPersistedMediaRecord } from './mediaPersistence';
import { getNativeLlamaPlugin, isAndroidNativeEngineAvailable } from './nativeLlamaBridge';
import {
  base64ToBlob,
  convertNativeFileUrl,
  getMultimodalEnginePlugin,
  isAndroidMultimodalSupported,
} from './nativeMultimodalBridge';

let musicGenTokenizerPromise: Promise<any> | null = null;
let musicGenModelPromise: Promise<any> | null = null;
let activeMusicRecordRef: EngineModelInstallRecord | null = null;

function encodeFloat32ToWavBlob(samples: Float32Array, sampleRate: number): Blob {
  const numSamples = samples.length;
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(36, 'data');
  view.setUint32(40, numSamples * 2, true);

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }
  return new Blob([buffer], { type: 'audio/wav' });
}

export function extractWaveformPeaks(samples: Float32Array, bars = 42): number[] {
  if (samples.length === 0) return [];
  const step = Math.max(1, Math.floor(samples.length / bars));
  const peaks: number[] = [];
  for (let b = 0; b < bars; b++) {
    let maxVal = 0;
    const start = b * step;
    const end = Math.min(samples.length, start + step);
    const stride = Math.max(1, Math.floor((end - start) / 24));
    for (let i = start; i < end; i += stride) {
      const v = Math.abs(samples[i]);
      if (v > maxVal) maxVal = v;
    }
    peaks.push(Math.max(0.08, Math.min(1, maxVal)));
  }
  return peaks;
}

async function computeWaveformFromWavBlob(blob: Blob): Promise<number[] | undefined> {
  if (typeof window === 'undefined') return undefined;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return undefined;
  const ctx = new AudioCtx();
  try {
    const buf = await blob.arrayBuffer();
    const decoded = await ctx.decodeAudioData(buf);
    if (decoded.numberOfChannels > 0) {
      return extractWaveformPeaks(decoded.getChannelData(0), 42);
    }
  } catch {
    // ignore decode failure
  } finally {
    await ctx.close().catch(() => {});
  }
  return undefined;
}

export function formatSubtitles(segments: SubtitleSegment[], format: 'srt' | 'vtt' | 'txt'): string {
  if (format === 'txt') {
    return segments.map(s => s.text).join('\n');
  }

  const fmtTime = (sec: number, sep: ',' | '.') => {
    const clamped = Math.max(0, sec);
    const hrs = Math.floor(clamped / 3600);
    const mins = Math.floor((clamped % 3600) / 60);
    const secs = Math.floor(clamped % 60);
    const ms = Math.round((clamped - Math.floor(clamped)) * 1000);
    const pad = (n: number, len = 2) => String(n).padStart(len, '0');
    return `${pad(hrs)}:${pad(mins)}:${pad(secs)}${sep}${pad(ms, 3)}`;
  };

  if (format === 'vtt') {
    const body = segments
      .map(s => `${fmtTime(s.startSec, '.')} --> ${fmtTime(s.endSec, '.')}\n${s.text}`)
      .join('\n\n');
    return `WEBVTT\n\n${body}\n`;
  }

  return segments
    .map((s, idx) => `${idx + 1}\n${fmtTime(s.startSec, ',')} --> ${fmtTime(s.endSec, ',')}\n${s.text}`)
    .join('\n\n');
}

// =========================================================================
// A. Offline Image Diffusion (stable-diffusion.cpp JNI)
// =========================================================================
export async function generateOfflineImage(params: {
  record: EngineModelInstallRecord;
  prompt: string;
  negativePrompt?: string;
  initImagePath?: string;
  strength?: number;
  width: number;
  height: number;
  steps: number;
  cfgScale: number;
  seed: number;
  sampler?: string;
  threads?: number;
  onProgress?: (percent: number, stage: string) => void;
}): Promise<GeneratedImageItem> {
  if (!isAndroidMultimodalSupported()) {
    throw new Error('موتور تصویرسازی بومی (stable-diffusion.cpp) روی اندروید قابل اجرا است.');
  }
  const modelPath = params.record.discoveredPaths?.ggufPath || '';
  if (!modelPath) {
    throw new Error('فایل وزن GGUF مدل تصویرساز نصب یا شناسایی نشده است.');
  }

  // Release any active text/vision LLM from RAM before loading SD to avoid OOM crashes
  if (engine.isModelLoaded()) {
    await engine.unloadModel().catch(() => {});
  }

  const plugin = getMultimodalEnginePlugin();
  const listener = await plugin.addListener('sdProgress', ev => {
    if (params.onProgress) {
      params.onProgress(ev.percent ?? 15, ev.stage || 'sampling');
    }
  });

  try {
    const res = await plugin.generateDiffusionImage({
      modelPath,
      prompt: params.prompt,
      negativePrompt: params.negativePrompt,
      initImagePath: params.initImagePath,
      strength: params.strength,
      width: params.width,
      height: params.height,
      steps: params.steps,
      cfgScale: params.cfgScale,
      seed: params.seed,
      sampler: params.sampler || 'euler',
      threads: params.threads || 4,
    });

    let blob: Blob | undefined;
    let displayUrl = convertNativeFileUrl(res.filePath) || res.webUrl;
    if (res.imageBase64) {
      blob = base64ToBlob(res.imageBase64, 'image/png');
      displayUrl = URL.createObjectURL(blob);
    }

    const spec = getEngineModelSpecById(params.record.specId);
    const item: GeneratedImageItem = {
      id: `img-${Date.now()}`,
      prompt: params.prompt,
      negativePrompt: params.negativePrompt,
      aspectRatio: res.width === res.height ? '1:1' : `${res.width}:${res.height}`,
      width: res.width,
      height: res.height,
      steps: params.steps,
      seed: res.seed,
      imageUrl: displayUrl,
      filePath: res.filePath,
      modelUsed: spec?.name || 'Stable Diffusion GGUF',
      timestamp: Date.now(),
    };
    await upsertPersistedMediaRecord('image', item, blob);
    return item;
  } finally {
    await listener.remove().catch(() => {});
  }
}

export async function cancelOfflineDiffusion(): Promise<void> {
  if (isAndroidMultimodalSupported()) {
    await getMultimodalEnginePlugin().cancelDiffusion().catch(() => {});
  }
}

// =========================================================================
// B. Offline Vision & OCR Chat (llama.cpp libmtmd + mmproj.gguf)
// =========================================================================
export async function* streamVisionChatResponse(params: {
  visionRecord: EngineModelInstallRecord;
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
  imagePaths: string[];
  threads?: number;
}): AsyncGenerator<string, void, unknown> {
  if (!isAndroidNativeEngineAvailable()) {
    throw new Error('موتور بینایی چندرسانه‌ای (libmtmd) نیازمند اجرای بومی روی اندروید است.');
  }
  const modelPath = params.visionRecord.discoveredPaths?.ggufPath || '';
  const mmprojPath = params.visionRecord.discoveredPaths?.mmprojPath || '';
  if (!modelPath || !mmprojPath) {
    throw new Error('فایل مدل بینایی یا پروجکتور mmproj.gguf پیدا نشد. لطفاً بسته را از مرکز موتورها بررسی کنید.');
  }
  if (!params.imagePaths || params.imagePaths.length === 0) {
    throw new Error('هیچ تصویری برای تحلیل ارسال نشده است.');
  }

  // Free Diffusion context if loaded so RAM stays safe
  if (isAndroidMultimodalSupported()) {
    await getMultimodalEnginePlugin().unloadDiffusionModel().catch(() => {});
  }

  const llama = getNativeLlamaPlugin();
  const visState = await llama.supportsVision().catch(() => ({ supported: false }));
  if (!visState.supported) {
    await llama.loadVisionModel({
      modelPath,
      mmprojPath,
      contextSize: 2048,
      threads: params.threads || 4,
    });
  }

  const tokenQueue: string[] = [];
  let finished = false;
  let nativeErr: Error | null = null;
  let wake: (() => void) | null = null;
  const trigger = () => {
    if (wake) {
      const fn = wake;
      wake = null;
      fn();
    }
  };

  const tL = await llama.addListener('token', ev => {
    if (ev?.token) {
      tokenQueue.push(ev.token);
      trigger();
    }
  });
  const dL = await llama.addListener('generationDone', () => {
    finished = true;
    trigger();
  });
  const eL = await llama.addListener('generationError', ev => {
    nativeErr = new Error(ev?.message || 'خطای موتور بینایی در پردازش تصویر');
    finished = true;
    trigger();
  });

  const runPromise = llama
    .generateVisionChat({
      messages: params.messages,
      imagePaths: params.imagePaths,
      maxTokens: 768,
      temperature: 0.25,
      topP: 0.9,
      repeatPenalty: 1.1,
    })
    .catch(err => {
      nativeErr = new Error(err?.message || 'خطا در تحلیل تصویر');
      finished = true;
      trigger();
    });

  try {
    while (!finished || tokenQueue.length > 0) {
      if (tokenQueue.length > 0) {
        yield tokenQueue.shift()!;
      } else if (!finished) {
        await new Promise<void>(resolve => {
          wake = resolve;
        });
      }
    }
    await runPromise;
    if (nativeErr) throw nativeErr;
  } finally {
    await tL.remove().catch(() => {});
    await dL.remove().catch(() => {});
    await eL.remove().catch(() => {});
  }
}

// =========================================================================
// C. Offline Keyframe Diffusion Video + MediaCodec MP4
// =========================================================================
export async function generateOfflineVideo(params: {
  record: EngineModelInstallRecord;
  prompt: string;
  negativePrompt?: string;
  initImagePath?: string;
  width?: number;
  height?: number;
  keyframes: number;
  steps: number;
  fps: number;
  seed?: number;
  threads?: number;
  onProgress?: (percent: number, stage: string) => void;
}): Promise<GeneratedVideoItem> {
  if (!isAndroidMultimodalSupported()) {
    throw new Error('موتور رندر ویدیوی MP4 (Stable Diffusion + MediaCodec) روی اندروید فعال است.');
  }
  const modelPath = params.record.discoveredPaths?.ggufPath || '';
  if (!modelPath) {
    throw new Error('فایل مدل ویدیوی دیفیوژن نصب نشده است.');
  }

  if (engine.isModelLoaded()) {
    await engine.unloadModel().catch(() => {});
  }

  const plugin = getMultimodalEnginePlugin();
  const listener = await plugin.addListener('sdProgress', ev => {
    if (params.onProgress) {
      params.onProgress(ev.percent ?? 10, ev.stage || 'رندر فریم');
    }
  });

  try {
    const res = await plugin.generateDiffusionVideo({
      modelPath,
      prompt: params.prompt,
      negativePrompt: params.negativePrompt,
      initImagePath: params.initImagePath,
      width: params.width || 384,
      height: params.height || 384,
      keyframes: params.keyframes,
      steps: params.steps,
      fps: params.fps,
      seed: params.seed ?? -1,
      threads: params.threads || 4,
    });

    const spec = getEngineModelSpecById(params.record.specId);
    const playUrl = convertNativeFileUrl(res.filePath) || res.webUrl;
    const item: GeneratedVideoItem = {
      id: `vid-${Date.now()}`,
      prompt: params.prompt,
      durationSec: res.durationSec,
      fps: res.fps,
      width: res.width,
      height: res.height,
      motionStyle: `${res.keyframes} فریم کلیدی دیفیوژن`,
      videoUrl: playUrl,
      filePath: res.filePath,
      modelUsed: spec?.name || 'SD Keyframe + MediaCodec MP4',
      timestamp: Date.now(),
    };
    await upsertPersistedMediaRecord('video', item);
    return item;
  } finally {
    await listener.remove().catch(() => {});
  }
}

// =========================================================================
// D. Offline Music Generation (Xenova/musicgen-small Q4 ONNX)
// =========================================================================
let transformersModulePromise: Promise<typeof import('@huggingface/transformers')> | null = null;
function getTransformersModule() {
  if (!transformersModulePromise) {
    transformersModulePromise = import('@huggingface/transformers');
  }
  return transformersModulePromise;
}

async function configureTransformersOfflineRuntime(record: EngineModelInstallRecord) {
  const { env: transformersEnv } = await getTransformersModule();
  activeMusicRecordRef = record;
  transformersEnv.allowRemoteModels = false;
  transformersEnv.allowLocalModels = false;
  transformersEnv.useBrowserCache = false;
  transformersEnv.useCustomCache = true;
  if (transformersEnv.backends?.onnx?.wasm) {
    transformersEnv.backends.onnx.wasm.wasmPaths = '/wasm/';
    transformersEnv.backends.onnx.wasm.numThreads = 1;
  }

  transformersEnv.customCache = {
    match: async (requestUrl: string) => {
      const urlStr = typeof requestUrl === 'string' ? requestUrl : String(requestUrl);
      // 1. Check Android native downloaded path mapped to this URL
      const mappedPath = activeMusicRecordRef?.discoveredPaths?.[`url:${urlStr}`];
      if (mappedPath && isAndroidMultimodalSupported()) {
        const localUrl = convertNativeFileUrl(mappedPath);
        if (localUrl) {
          const r = await fetch(localUrl);
          if (r.ok) return r;
        }
      }
      // 2. Fallback to browser offline cache storage
      const webHit = await getWebOfflineCacheEntry(urlStr);
      if (webHit) return webHit;
      return undefined;
    },
    put: async () => {
      // Offline mode only — weights must be pre-installed explicitly via Engine Hub
    },
  };
}

export async function generateOfflineMusic(params: {
  record: EngineModelInstallRecord;
  prompt: string;
  durationSec: number;
  guidanceScale?: number;
  onStatus?: (msg: string) => void;
}): Promise<AudioStudioItem> {
  if (params.record.status !== 'ready') {
    throw new Error('مدل MusicGen-Small ONNX هنوز دانلود و تایید نشده است.');
  }
  const { AutoTokenizer, MusicgenForConditionalGeneration } = await getTransformersModule();
  await configureTransformersOfflineRuntime(params.record);

  if (params.onStatus) params.onStatus('در حال آماده‌سازی مدل MusicGen Q4 روی حافظه...');
  if (!musicGenTokenizerPromise) {
    musicGenTokenizerPromise = AutoTokenizer.from_pretrained('Xenova/musicgen-small', {
      local_files_only: true,
    });
  }
  if (!musicGenModelPromise) {
    musicGenModelPromise = MusicgenForConditionalGeneration.from_pretrained('Xenova/musicgen-small', {
      dtype: 'q4',
      device: 'wasm',
      local_files_only: true,
    });
  }

  let tokenizer: any;
  let model: any;
  try {
    [tokenizer, model] = await Promise.all([musicGenTokenizerPromise, musicGenModelPromise]);
  } catch (err: any) {
    musicGenTokenizerPromise = null;
    musicGenModelPromise = null;
    throw new Error(
      `بارگذاری فایل‌های آفلاین MusicGen ناموفق بود (${err?.message || 'خطا'}). لطفاً سلامت بسته MusicGen را در مرکز موتورها بررسی کنید.`
    );
  }

  if (params.onStatus) params.onStatus('در حال تولید توالی آوا و کدک صوتی آفلاین...');
  const inputs = tokenizer(params.prompt.trim());
  // MusicGen EnCodec runs at ~50 tokens per second of audio; clamp safely for mobile RAM/latency
  const maxNewTokens = Math.max(100, Math.min(450, Math.round(params.durationSec * 50)));

  const audioValues = await model.generate({
    ...inputs,
    max_new_tokens: maxNewTokens,
    do_sample: true,
    guidance_scale: params.guidanceScale ?? 3.0,
  });

  const rawSamples: Float32Array =
    audioValues?.data instanceof Float32Array
      ? audioValues.data
      : new Float32Array(audioValues?.data || []);

  if (rawSamples.length === 0) {
    throw new Error('مدل MusicGen خروجی صوتی خالی برگرداند.');
  }

  const sampleRate = model?.config?.audio_encoder?.sampling_rate || 32000;
  const wavBlob = encodeFloat32ToWavBlob(rawSamples, sampleRate);
  const audioUrl = URL.createObjectURL(wavBlob);
  const waveform = extractWaveformPeaks(rawSamples, 44);
  const actualDuration = Math.round((rawSamples.length / sampleRate) * 10) / 10;

  const item: AudioStudioItem = {
    id: `music-${Date.now()}`,
    mode: 'music',
    title: params.prompt.slice(0, 48),
    text: params.prompt,
    voiceLabel: 'MusicGen-Small Q4 ONNX',
    durationSec: actualDuration,
    audioUrl,
    waveform,
    modelUsed: 'Xenova/musicgen-small (Q4 ONNX)',
    timestamp: Date.now(),
  };

  await upsertPersistedMediaRecord('audio', item, wavBlob);
  return item;
}

// =========================================================================
// E. Offline Whisper STT (sherpa-onnx JNI)
// =========================================================================
export async function transcribeOfflineAudioFile(params: {
  whisperRecord: EngineModelInstallRecord;
  audioPath: string;
  language?: string;
  threads?: number;
  title?: string;
  audioUrlForLibrary?: string;
}): Promise<AudioStudioItem> {
  if (!isAndroidMultimodalSupported()) {
    throw new Error('تبدیل آفلاین گفتار به متن (sherpa-onnx Whisper) روی نسخه اندروید اجرا می‌شود.');
  }
  const enc = params.whisperRecord.discoveredPaths?.encoderPath || '';
  const dec = params.whisperRecord.discoveredPaths?.decoderPath || '';
  const tok = params.whisperRecord.discoveredPaths?.tokensPath || '';
  if (!enc || !dec || !tok) {
    throw new Error('فایل‌های encoder/decoder/tokens مدل Whisper کامل نیستند.');
  }

  const res = await getMultimodalEnginePlugin().transcribeAudioFile({
    audioPath: params.audioPath,
    encoderPath: enc,
    decoderPath: dec,
    tokensPath: tok,
    language: params.language || 'fa',
    threads: params.threads || 4,
  });

  const spec = getEngineModelSpecById(params.whisperRecord.specId);
  const audioUrl = params.audioUrlForLibrary || convertNativeFileUrl(params.audioPath) || '';
  const item: AudioStudioItem = {
    id: `stt-${Date.now()}`,
    mode: 'stt',
    title: params.title || 'متن استخراج‌شده از صدا (Whisper)',
    text: res.text || '',
    voiceLabel: `زبان: ${res.language || params.language || 'auto'}`,
    language: res.language,
    durationSec: Math.round((res.durationSec || 1) * 10) / 10,
    audioUrl,
    filePath: params.audioPath,
    subtitles: res.segments || [],
    modelUsed: spec?.name || 'Whisper ONNX',
    timestamp: Date.now(),
  };
  await upsertPersistedMediaRecord('audio', item);
  return item;
}

export async function startNativeMicRecording(): Promise<string> {
  if (!isAndroidMultimodalSupported()) {
    throw new Error('ضبط مستقیم برای Whisper بومی فقط در اندروید فعال است.');
  }
  const res = await getMultimodalEnginePlugin().startMicRecording();
  return res.filePath;
}

export async function stopNativeMicAndTranscribe(params: {
  whisperRecord: EngineModelInstallRecord;
  language?: string;
  threads?: number;
}): Promise<AudioStudioItem> {
  if (!isAndroidMultimodalSupported()) {
    throw new Error('تبدیل صدای میکروفون فقط در اندروید فعال است.');
  }
  const enc = params.whisperRecord.discoveredPaths?.encoderPath || '';
  const dec = params.whisperRecord.discoveredPaths?.decoderPath || '';
  const tok = params.whisperRecord.discoveredPaths?.tokensPath || '';
  if (!enc || !dec || !tok) {
    throw new Error('مدل Whisper به‌طور کامل نصب نشده است.');
  }

  const res = await getMultimodalEnginePlugin().stopMicRecordingAndTranscribe({
    encoderPath: enc,
    decoderPath: dec,
    tokensPath: tok,
    language: params.language || 'fa',
    threads: params.threads || 4,
  });

  const spec = getEngineModelSpecById(params.whisperRecord.specId);
  const item: AudioStudioItem = {
    id: `stt-mic-${Date.now()}`,
    mode: 'stt',
    title: 'ضبط صوتی میکروفون (Whisper)',
    text: res.text || '',
    voiceLabel: `زبان: ${res.language || params.language || 'fa'}`,
    language: res.language,
    durationSec: Math.round((res.durationSec || 1) * 10) / 10,
    audioUrl: convertNativeFileUrl(res.audioPath) || res.webUrl || '',
    filePath: res.audioPath,
    subtitles: res.segments || [],
    modelUsed: spec?.name || 'Whisper ONNX',
    timestamp: Date.now(),
  };
  await upsertPersistedMediaRecord('audio', item);
  return item;
}

// =========================================================================
// F. Offline Persian & Multilingual TTS (sherpa-onnx Piper / Kokoro)
// =========================================================================
export async function synthesizeOfflineSpeech(params: {
  ttsRecord: EngineModelInstallRecord;
  text: string;
  speed?: number;
  speakerId?: number;
  threads?: number;
}): Promise<AudioStudioItem> {
  if (!isAndroidMultimodalSupported()) {
    throw new Error('موتور بومی تبدیل متن به گفتار فارسی (Piper VITS JNI) در نسخه اندروید فعال است.');
  }

  const paths = params.ttsRecord.discoveredPaths || {};
  const modelPath = paths.onnxModelPath || '';
  const tokensPath = paths.tokensPath || '';
  const dataDir = paths.espeakDataDir || '';
  const voicesPath = paths.voicesPath || '';
  const lexiconPath = paths.lexiconPath || '';

  if (!modelPath || !tokensPath) {
    throw new Error('فایل‌های مدل یا توکن TTS یافت نشدند. لطفاً بسته را از مرکز موتورها بررسی کنید.');
  }

  const isKokoro = params.ttsRecord.specId.includes('kokoro') || Boolean(voicesPath);
  const res = await getMultimodalEnginePlugin().synthesizeSpeech({
    engineKind: isKokoro ? 'kokoro' : 'vits',
    modelPath,
    tokensPath,
    dataDir,
    voicesPath,
    lexiconPath,
    text: params.text.trim(),
    speakerId: params.speakerId ?? 0,
    speed: params.speed ?? 1.0,
    threads: params.threads ?? 2,
  });

  let blob: Blob | undefined;
  let audioUrl = convertNativeFileUrl(res.filePath) || res.webUrl;
  let waveform: number[] | undefined;

  if (res.wavBase64) {
    blob = base64ToBlob(res.wavBase64, 'audio/wav');
    audioUrl = URL.createObjectURL(blob);
    waveform = await computeWaveformFromWavBlob(blob);
  }

  const spec = getEngineModelSpecById(params.ttsRecord.specId);
  const item: AudioStudioItem = {
    id: `tts-${Date.now()}`,
    mode: 'tts',
    title: params.text.slice(0, 42) + (params.text.length > 42 ? '...' : ''),
    text: params.text.trim(),
    voiceLabel: spec?.name || 'گوینده آفلاین',
    durationSec: Math.round((res.durationSec || 1) * 10) / 10,
    audioUrl,
    filePath: res.filePath,
    waveform,
    modelUsed: spec?.name || 'Piper VITS TTS',
    timestamp: Date.now(),
  };
  await upsertPersistedMediaRecord('audio', item, blob);
  return item;
}

export async function inspectLocalAudioClip(params: {
  blob: Blob;
  title: string;
  voiceLabel: string;
  modelUsed: string;
}): Promise<AudioStudioItem> {
  const audioUrl = URL.createObjectURL(params.blob);
  let decodedDuration = Math.max(1, Math.round((params.blob.size / 16000) * 10) / 10);
  let waveform: number[] | undefined;

  if (typeof window !== 'undefined') {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (AudioCtx) {
      let ctx: AudioContext | null = null;
      try {
        ctx = new AudioCtx();
        const buf = await params.blob.arrayBuffer();
        const decoded = await ctx.decodeAudioData(buf);
        decodedDuration = Math.max(0.5, Math.round(decoded.duration * 10) / 10);
        if (decoded.numberOfChannels > 0) {
          waveform = extractWaveformPeaks(decoded.getChannelData(0), 40);
        }
      } catch {
        // HTML5 <audio> can still play compressed containers directly
      } finally {
        if (ctx) {
          await ctx.close().catch(() => {});
        }
      }
    }
  }

  return {
    id: `audio-${Date.now()}`,
    mode: 'stt',
    title: params.title,
    text: `فایل صوتی محلی آماده پخش (${Math.max(1, Math.round(params.blob.size / 1024))} KB). برای تبدیل به متن از موتور Whisper ONNX استفاده کنید.`,
    voiceLabel: params.voiceLabel,
    durationSec: decodedDuration,
    audioUrl,
    waveform,
    modelUsed: params.modelUsed,
    timestamp: Date.now(),
  };
}

