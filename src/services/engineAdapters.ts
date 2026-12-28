import { EngineCapabilityAdapter, EngineModalityId, ModelCategory } from '../types';

export const ENGINE_CAPABILITY_ADAPTERS: Record<EngineModalityId, EngineCapabilityAdapter> = {
  llm_text: {
    id: 'llm_text',
    category: 'general',
    title: 'موتور اجرای متنی و استدلال GGUF',
    implemented: true,
    runtimeName: 'llama.cpp (Android JNI arm64-v8a) + wllama WebAssembly',
    plannedNativeEngine: 'llama.cpp JNI + OpenCL/KleidiAI',
    supportedFormats: ['.gguf'],
    statusMessage: 'فعال و واقعی — اجرای کامل مدل‌های متنی، کدنویسی و ترجمه با فرمت GGUF بدون اینترنت.',
  },
  stt_whisper: {
    id: 'stt_whisper',
    category: 'audio',
    title: 'موتور تبدیل گفتار به متن (STT)',
    implemented: true,
    runtimeName: 'sherpa-onnx JNI + ONNX Runtime (Whisper Offline)',
    plannedNativeEngine: 'libsherpa-onnx-jni.so + libonnxruntime.so (arm64-v8a)',
    supportedFormats: ['.onnx', 'tokens.txt', '.wav', '.mp3', '.m4a'],
    statusMessage:
      'فعال و واقعی — تبدیل گفتار و فایل‌های صوتی فارسی/انگلیسی به متن و زیرنویس SRT/VTT بدون نیاز به اینترنت.',
  },
  tts_neural: {
    id: 'tts_neural',
    category: 'audio',
    title: 'موتور تبدیل متن به گفتار عصبی (TTS)',
    implemented: true,
    runtimeName: 'sherpa-onnx JNI + Piper VITS / Kokoro ONNX',
    plannedNativeEngine: 'libsherpa-onnx-jni.so + espeak-ng-data (arm64-v8a)',
    supportedFormats: ['.onnx', 'tokens.txt', 'voices.bin'],
    statusMessage:
      'فعال و واقعی — تولید گفتار عصبی فارسی (Piper VITS) و انگلیسی (Kokoro) با خروجی فایل صوتی WAV.',
  },
  ocr_vision: {
    id: 'ocr_vision',
    category: 'ocr',
    title: 'موتور خوانش تصویر و چندرسانه‌ای (Vision / OCR)',
    implemented: true,
    runtimeName: 'llama.cpp mtmd JNI (SmolVLM / Qwen2.5-VL + mmproj.gguf)',
    plannedNativeEngine: 'libhoosh_llama.so (llama + ggml + mtmd arm64-v8a)',
    supportedFormats: ['.gguf', 'mmproj.gguf'],
    statusMessage:
      'فعال و واقعی — تحلیل مستقیم تصاویر پیوست‌شده در چت، پاسخ به پرسش تصویری و استخراج متن بدون اینترنت.',
  },
  image_diffusion: {
    id: 'image_diffusion',
    category: 'image',
    title: 'موتور تولید تصویر آفلاین (Diffusion)',
    implemented: true,
    runtimeName: 'stable-diffusion.cpp JNI (SD-Turbo / SDXS / Img2Img)',
    plannedNativeEngine: 'libsd_jni.so (stable-diffusion + ggml arm64-v8a)',
    supportedFormats: ['.gguf', '.safetensors'],
    statusMessage:
      'فعال و واقعی — تولید تصویر از متن و ویرایش Img2Img روی پردازنده دستگاه با خروجی PNG در گالری.',
  },
  video_diffusion: {
    id: 'video_diffusion',
    category: 'video',
    title: 'موتور تولید ویدیو آفلاین',
    implemented: true,
    runtimeName: 'stable-diffusion.cpp Keyframes + Android MediaCodec H.264 MP4',
    plannedNativeEngine: 'libsd_jni.so + MediaCodec H.264 / MediaMuxer MP4',
    supportedFormats: ['.gguf', '.mp4'],
    statusMessage:
      'فعال و واقعی — رندر فریم‌های کلیدی دیفیوژن (Txt2Vid / Img2Vid) و رمزگذاری سخت‌افزاری MP4 با MediaCodec.',
  },
  music_audio: {
    id: 'music_audio',
    category: 'music',
    title: 'موتور تولید موسیقی عصبی',
    implemented: true,
    runtimeName: 'Transformers.js v4 ONNX Runtime (Xenova/musicgen-small Q4)',
    plannedNativeEngine: 'ONNX Runtime WASM / Local Offline Cache + WAV Synthesizer',
    supportedFormats: ['.onnx', '.json', '.wav'],
    statusMessage:
      'فعال و واقعی — آهنگ‌سازی آفلاین از روی پرامپت متنی با مدل MusicGen-Small Q4 و ذخیره در کتابخانه صوتی.',
  },
};

export function isTextLlmCategory(category: ModelCategory): boolean {
  return category === 'general' || category === 'coding' || category === 'translation';
}

export function getAdapterForCategory(category: ModelCategory): EngineCapabilityAdapter {
  switch (category) {
    case 'general':
    case 'coding':
    case 'translation':
      return ENGINE_CAPABILITY_ADAPTERS.llm_text;
    case 'image':
      return ENGINE_CAPABILITY_ADAPTERS.image_diffusion;
    case 'video':
      return ENGINE_CAPABILITY_ADAPTERS.video_diffusion;
    case 'music':
      return ENGINE_CAPABILITY_ADAPTERS.music_audio;
    case 'audio':
      return ENGINE_CAPABILITY_ADAPTERS.stt_whisper;
  }
}

export function listAllCapabilityAdapters(): EngineCapabilityAdapter[] {
  return Object.values(ENGINE_CAPABILITY_ADAPTERS);
}
