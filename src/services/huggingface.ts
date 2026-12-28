import {
  CatalogModel,
  GgufFileInfo,
  ModelCategory,
  CategoryMeta,
  HardwareCompatibility
} from '../types';

export const MODEL_CATEGORIES: Record<ModelCategory, CategoryMeta> = {
  general: {
    id: 'general',
    title: 'هوش همه‌کاره و گفتگو',
    subtitle: 'چت فارسی و انگلیسی، استدلال، ریاضی، خلاصه‌سازی و دستیار روزمره',
    useCases: [
      'پاسخ‌گویی دقیق به سوالات عمومی، علمی و روزمره',
      'نگارش نامه، مقاله، کپشن و خلاصه‌سازی متن طولانی',
      'تحلیل منطقی گام‌به‌گام و حل مسائل ریاضی'
    ],
  },
  coding: {
    id: 'coding',
    title: 'برنامه‌نویسی و کدنویسی',
    subtitle: 'تولید کد، رفع خطا (دیباگ)، تبدیل زبان‌ها و طراحی الگوریتم',
    useCases: [
      'نوشتن کد پایتون، جاوااسکریپت، کاتلین، C++ و SQL',
      'پیدا کردن باگ و بهینه‌سازی کدهای موجود بدون اینترنت',
      'تبدیل کد بین زبان‌های مختلف و نوشتن تست خودکار'
    ],
  },
  image: {
    id: 'image',
    title: 'تولید و طراحی عکس',
    subtitle: 'ساخت تصویر از متن، پوستر، لوگو و طراحی هنری روی گوشی',
    useCases: [
      'تبدیل توصیف متنی به تصویر هنری یا واقع‌گرایانه',
      'طراحی لوگو، آیکون، والپیپر و کانسپت گرافیکی',
      'حذف موارد ناخواسته با پرامپت منفی و کنترل ابعاد'
    ],
  },
  video: {
    id: 'video',
    title: 'تولید و ساخت ویدیو',
    subtitle: 'ساخت کلیپ کوتاه متحرک از روی متن و افکت حرکت دوربین',
    useCases: [
      'ساخت ویدیو و انیمیشن کوتاه قابل پخش از روی متن',
      'تنظیم نوع حرکت دوربین (زوم، چرخش، پن سینمایی)',
      'خروجی مستقیم فایل ویدیویی آماده پخش در مدیا پلیر'
    ],
  },
  music: {
    id: 'music',
    title: 'ساخت آهنگ و موسیقی',
    subtitle: 'تولید ملودی، بیت، موسیقی بی‌کلام و قطعه صوتی قابل پخش',
    useCases: [
      'ساخت آهنگ کامل با ضرب‌آهنگ، بیس، آکورد و ملودی',
      'تنظیم سبک موسیقی (پاپ، الکترونیک، آرام، حماسی، سنتی)',
      'تولید فایل WAV استاندارد و پخش مستقیم در مدیا پلیر'
    ],
  },
  audio: {
    id: 'audio',
    title: 'صدا، ویس و گفتار',
    subtitle: 'تبدیل ویس به متن فارسی، خواندن متن با صدا و پردازش صوت',
    useCases: [
      'تبدیل فایل صوتی و ویس ضبط‌شده با میکروفون به متن',
      'تبدیل متن به صدای گفتاری قابل پخش و دانلود',
      'تشخیص گفتار حتی در محیط‌های شلوغ و دارای نویز'
    ],
  },
  translation: {
    id: 'translation',
    title: 'ترجمه و خوانش تصویر (OCR)',
    subtitle: 'ترجمه چندزبانه، ویراستاری تخصصی و استخراج متن از سند',
    useCases: [
      'ترجمه روان و دقیق متون بین فارسی، انگلیسی، عربی و ده‌ها زبان',
      'ویراستاری املایی، نگارشی و رسمی‌سازی متن‌های اداری',
      'تحلیل متن اسناد، فاکتورها و خلاصه کتاب'
    ],
  },
};

export const ALL_CATEGORY_IDS: ModelCategory[] = [
  'general',
  'coding',
  'image',
  'video',
  'music',
  'audio',
  'translation',
];

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${(bytes / Math.pow(k, i)).toFixed(2)} ${sizes[i]}`;
}

export function extractQuantization(filename: string): string {
  const match = filename.match(/(Q[2-8]_[A-Z0-9_]+|F16|F32|BF16|IQ[1-4]_[A-Z0-9]+)/i);
  return match ? match[1].toUpperCase() : 'Q4_K_M';
}

export function getQuantizationNote(quant: string): string {
  const q = quant.toUpperCase();
  if (q.includes('Q8') || q.includes('F16')) return 'بالاترین دقت نزدیک به نسخه مرجع؛ نیازمند رم بیشتر';
  if (q.includes('Q5') || q.includes('Q6')) return 'کیفیت بسیار بالا و خطای ناچیز؛ مناسب گوشی‌های قدرتمند';
  if (q.includes('Q4_K_M') || q.includes('Q4_K_S') || q.includes('Q4_0'))
    return 'بهترین تعادل بین سرعت، حجم فایل و دقت پاسخ‌دهی (پیشنهادی)';
  if (q.includes('Q2') || q.includes('Q3') || q.includes('IQ'))
    return 'فشرده‌سازی بالا با کمترین مصرف رم؛ مناسب گوشی‌های اقتصادی';
  return 'فرمت بهینه‌شده برای اجرا روی پردازنده و گرافیک موبایل';
}

export function estimateRamRequirement(sizeBytes: number): string {
  const gb = sizeBytes / (1024 * 1024 * 1024);
  const ramNeeded = Math.max(0.5, gb * 1.25);
  return `${ramNeeded.toFixed(1)} GB RAM`;
}

export function inferCategoryFromModel(id: string, tags: string[] = []): ModelCategory {
  const hay = `${id} ${tags.join(' ')}`.toLowerCase();
  if (hay.includes('coder') || hay.includes('code') || hay.includes('starcoder')) {
    return 'coding';
  }
  if (
    hay.includes('video') ||
    hay.includes('wan2') ||
    hay.includes('cogvideo') ||
    hay.includes('ltx') ||
    hay.includes('animatediff')
  ) {
    return 'video';
  }
  if (
    hay.includes('music') ||
    hay.includes('yue') ||
    hay.includes('ace-step') ||
    hay.includes('audiocraft') ||
    hay.includes('song')
  ) {
    return 'music';
  }
  if (
    hay.includes('flux') ||
    hay.includes('stable-diffusion') ||
    hay.includes('sdxl') ||
    hay.includes('sd3') ||
    hay.includes('diffusion') ||
    hay.includes('text-to-image') ||
    hay.includes('image')
  ) {
    return 'image';
  }
  if (
    hay.includes('whisper') ||
    hay.includes('kokoro') ||
    hay.includes('bark') ||
    hay.includes('speech') ||
    hay.includes('audio') ||
    hay.includes('tts') ||
    hay.includes('asr')
  ) {
    return 'audio';
  }
  if (hay.includes('translat') || hay.includes('aya') || hay.includes('nllb') || hay.includes('-vl')) {
    return 'translation';
  }
  return 'general';
}

export const CURATED_MODEL_CATALOG: CatalogModel[] = [
  // =========================================================================
  // 1. GENERAL & REASONING (6 models)
  // =========================================================================
  {
    id: 'general-deepseek-r1-14b',
    modelName: 'هوش استدلالی دیپ‌سیک R1 (نسخه ۱۴B اولترا)',
    category: 'general',
    powerRank: 1,
    powerScore: 98,
    tierLabel: 'پرچمدار و قدرتمند',
    speedRating: 'سنگین',
    minRamGb: 10,
    purposeSummary: 'قدرتمندترین مدل استدلال عمیق و ریاضی پیشرفته برای گوشی‌های پرچمدار با رم ۱۲ گیگ به بالا.',
    exactCapabilities: [
      'تحلیل مرحله‌به‌مرحله مسائل پیچیده ریاضی، فیزیک و منطق',
      'نوشتن و بازبینی استدلال‌های حقوقی، پژوهشی و تحلیلی',
      'پاسخ‌گویی دقیق به سوالات چندلایه فارسی و انگلیسی'
    ],
    detailedDescription:
      'نسخه سنگین و بسیار دقیق از خانواده استدلالی که پیش از پاسخ نهایی، زنجیره تفکر خود را چک می‌کند تا خطای محاسباتی و منطقی به حداقل برسد.',
    pros: ['بالاترین دقت تحلیلی در کل دسته گفتگو', 'خطای محاسباتی بسیار پایین'],
    cons: ['حجم بالا (حدود ۹ گیگابایت) و نیازمند گوشی پرچمدار'],
    bestFor: ['ریاضی و منطق پیشرفته', 'گوشی‌های ۱۲ تا ۱۶ گیگ رم'],
    downloads: 1920000,
    tags: ['reasoning', 'flagship', 'math'],
    ggufFiles: [
      {
        filename: 'DeepSeek-R1-Distill-Qwen-14B-Q4_K_M.gguf',
        size: 8990000000,
        sizeFormatted: '8.37 GB',
        quantization: 'Q4_K_M',
        qualityNote: getQuantizationNote('Q4_K_M'),
        ramRequired: '10.4 GB RAM',
        downloadUrl: 'https://huggingface.co/bartowski/DeepSeek-R1-Distill-Qwen-14B-GGUF/resolve/main/DeepSeek-R1-Distill-Qwen-14B-Q4_K_M.gguf'
      },
      {
        filename: 'DeepSeek-R1-Distill-Qwen-14B-Q3_K_S.gguf',
        size: 6750000000,
        sizeFormatted: '6.29 GB',
        quantization: 'Q3_K_S',
        qualityNote: getQuantizationNote('Q3_K_S'),
        ramRequired: '8.0 GB RAM',
        downloadUrl: 'https://huggingface.co/bartowski/DeepSeek-R1-Distill-Qwen-14B-GGUF/resolve/main/DeepSeek-R1-Distill-Qwen-14B-Q3_K_S.gguf'
      }
    ]
  },
  {
    id: 'general-deepseek-r1-7b',
    modelName: 'هوش استدلالی دیپ‌سیک R1 (نسخه ۷B)',
    category: 'general',
    powerRank: 2,
    powerScore: 95,
    tierLabel: 'پرچمدار و قدرتمند',
    speedRating: 'سنگین',
    minRamGb: 6,
    purposeSummary: 'مدل استدلالی محبوب برای تحلیل عمیق، ریاضی و حل مسئله روی گوشی‌های ۸ گیگ.',
    exactCapabilities: [
      'حل گام‌به‌گام مسائل ریاضی دبیرستان تا دانشگاه',
      'برنامه‌ریزی، استخراج نکات کلیدی و تصمیم‌گیری منطقی',
      'تولید متن‌های ساختاریافته و پاسخ‌های فنی دقیق'
    ],
    detailedDescription:
      'نسخه متعادل‌شده مدل استدلالی که با حجم ۴.۳ گیگابایت روی اکثر گوشی‌های میان‌رده رو به بالا و پرچمدار قابل اجراست.',
    pros: ['قدرت استدلال عالی نسبت به حجم', 'پشتیبانی مناسب فارسی و انگلیسی'],
    cons: ['مصرف رم حدود ۵.۵ گیگابایت'],
    bestFor: ['رتبه ۱ استدلال موبایل', 'گوشی‌های رم ۸ گیگ'],
    downloads: 1620000,
    tags: ['reasoning', 'persian'],
    ggufFiles: [
      {
        filename: 'DeepSeek-R1-Distill-Qwen-7B-Q4_K_M.gguf',
        size: 4680000000,
        sizeFormatted: '4.36 GB',
        quantization: 'Q4_K_M',
        qualityNote: getQuantizationNote('Q4_K_M'),
        ramRequired: '5.5 GB RAM',
        downloadUrl: 'https://huggingface.co/bartowski/DeepSeek-R1-Distill-Qwen-7B-GGUF/resolve/main/DeepSeek-R1-Distill-Qwen-7B-Q4_K_M.gguf'
      },
      {
        filename: 'DeepSeek-R1-Distill-Qwen-7B-Q3_K_M.gguf',
        size: 3810000000,
        sizeFormatted: '3.55 GB',
        quantization: 'Q3_K_M',
        qualityNote: getQuantizationNote('Q3_K_M'),
        ramRequired: '4.5 GB RAM',
        downloadUrl: 'https://huggingface.co/bartowski/DeepSeek-R1-Distill-Qwen-7B-GGUF/resolve/main/DeepSeek-R1-Distill-Qwen-7B-Q3_K_M.gguf'
      }
    ]
  },
  {
    id: 'general-qwen-25-7b',
    modelName: 'هوش همه‌کاره کوئن ۲.۵ (نسخه ۷B فارسی)',
    category: 'general',
    powerRank: 3,
    powerScore: 93,
    tierLabel: 'پرچمدار و قدرتمند',
    speedRating: 'سنگین',
    minRamGb: 6,
    purposeSummary: 'بهترین هوش همه‌کاره برای نگارش روان فارسی، مکالمه طبیعی و تولید محتوا.',
    exactCapabilities: [
      'مکالمه کاملاً روان و طبیعی به زبان فارسی بدون غلط دستوری',
      'نگارش مقاله، سناریو، ایمیل و کپشن شبکه‌های اجتماعی',
      'خلاصه‌سازی متون بلند و پاسخ‌گویی به دانش عمومی'
    ],
    detailedDescription:
      'یکی از بهترین مدل‌های چندزبانه با درک عمیق از دستور زبان و اصطلاحات فارسی، مناسب به‌عنوان دستیار همه‌کاره روزانه.',
    pros: ['تسلط فوق‌العاده بر زبان فارسی', 'پایداری بالا در گفتگوهای طولانی'],
    cons: ['نیازمند حداقل ۶ تا ۸ گیگ رم آزاد در نسخه ۷B'],
    bestFor: ['بهترین نگارش فارسی', 'تولید محتوا و مقاله'],
    downloads: 2350000,
    tags: ['persian', 'chat', 'writing'],
    ggufFiles: [
      {
        filename: 'qwen2.5-7b-instruct-q4_k_m.gguf',
        size: 4680000000,
        sizeFormatted: '4.36 GB',
        quantization: 'Q4_K_M',
        qualityNote: getQuantizationNote('Q4_K_M'),
        ramRequired: '5.5 GB RAM',
        downloadUrl: 'https://huggingface.co/Qwen/Qwen2.5-7B-Instruct-GGUF/resolve/main/qwen2.5-7b-instruct-q4_k_m.gguf'
      },
      {
        filename: 'qwen2.5-7b-instruct-q5_k_m.gguf',
        size: 5460000000,
        sizeFormatted: '5.08 GB',
        quantization: 'Q5_K_M',
        qualityNote: getQuantizationNote('Q5_K_M'),
        ramRequired: '6.4 GB RAM',
        downloadUrl: 'https://huggingface.co/Qwen/Qwen2.5-7B-Instruct-GGUF/resolve/main/qwen2.5-7b-instruct-q5_k_m.gguf'
      }
    ]
  },
  {
    id: 'general-llama-31-8b',
    modelName: 'هوش کلاسیک لاما ۳.۱ (نسخه ۸B جهانی)',
    category: 'general',
    powerRank: 4,
    powerScore: 90,
    tierLabel: 'پرچمدار و قدرتمند',
    speedRating: 'سنگین',
    minRamGb: 6,
    purposeSummary: 'مدل استاندارد جهانی برای دانش عمومی گسترده، تحلیل متن و دستیار همه‌کاره.',
    exactCapabilities: [
      'پاسخ‌گویی به پرسش‌های دانش عمومی، تاریخ، علم و ادبیات',
      'حفظ زمینه گفتگو در چت‌های بسیار طولانی (حافظه گسترده)',
      'تولید ساختارهای JSON و خلاصه جلسات کاری'
    ],
    detailedDescription:
      'مدل پرطرفدار ۸ میلیارد پارامتری برای پردازش متون بلند، ایده پردازی و تحلیل داده‌های متنی با دقت بسیار بالا.',
    pros: ['حافظه طولانی و پایدار', 'کیفیت بالای استنباط اطلاعات'],
    cons: ['فارسی آن کمی رسمی‌تر از کوئن است'],
    bestFor: ['تحلیل اسناد طولانی', 'دانش عمومی انگلیسی و فارسی'],
    downloads: 3100000,
    tags: ['general', 'knowledge'],
    ggufFiles: [
      {
        filename: 'Meta-Llama-3.1-8B-Instruct-Q4_K_M.gguf',
        size: 4920000000,
        sizeFormatted: '4.58 GB',
        quantization: 'Q4_K_M',
        qualityNote: getQuantizationNote('Q4_K_M'),
        ramRequired: '5.8 GB RAM',
        downloadUrl: 'https://huggingface.co/bartowski/Meta-Llama-3.1-8B-Instruct-GGUF/resolve/main/Meta-Llama-3.1-8B-Instruct-Q4_K_M.gguf'
      }
    ]
  },
  {
    id: 'general-llama-32-3b',
    modelName: 'هوش متعادل لاما ۳.۲ (نسخه ۳B موبایل)',
    category: 'general',
    powerRank: 5,
    powerScore: 82,
    tierLabel: 'متعادل و پیشنهادی',
    speedRating: 'سریع',
    minRamGb: 4,
    purposeSummary: 'پیشنهادی برای گوشی‌های میان‌رده؛ ترکیب عالی از سرعت بالا، مصرف باتری کم و هوش خوب.',
    exactCapabilities: [
      'چت روزمره سریع با حداقل مصرف باتری و داغ شدن گوشی',
      'خلاصه‌سازی پیام‌ها، لیست کارهای روزانه و ایده پردازی سریع',
      'اجرای پایدار روی پردازنده گوشی‌های رم ۴ تا ۶ گیگابایت'
    ],
    detailedDescription:
      'بهینه‌سازی شده اختصاصی برای معماری پردازنده‌های موبایل تا در کمترین زمان بارگذاری و آماده پاسخ‌گویی شود.',
    pros: ['سرعت بسیار بالا روی موبایل', 'حجم زیر ۲ گیگابایت در نسخه Q4_K_M'],
    cons: ['در مسائل ریاضی سنگین از مدل‌های ۷B ضعیف‌تر است'],
    bestFor: ['گوشی‌های میان‌رده', 'چت سریع و دستیار روزانه'],
    downloads: 1840000,
    tags: ['mobile', 'fast'],
    ggufFiles: [
      {
        filename: 'Llama-3.2-3B-Instruct-Q4_K_M.gguf',
        size: 2020000000,
        sizeFormatted: '1.88 GB',
        quantization: 'Q4_K_M',
        qualityNote: getQuantizationNote('Q4_K_M'),
        ramRequired: '2.5 GB RAM',
        downloadUrl: 'https://huggingface.co/bartowski/Llama-3.2-3B-Instruct-GGUF/resolve/main/Llama-3.2-3B-Instruct-Q4_K_M.gguf'
      },
      {
        filename: 'Llama-3.2-3B-Instruct-Q8_0.gguf',
        size: 3420000000,
        sizeFormatted: '3.19 GB',
        quantization: 'Q8_0',
        qualityNote: getQuantizationNote('Q8_0'),
        ramRequired: '4.0 GB RAM',
        downloadUrl: 'https://huggingface.co/bartowski/Llama-3.2-3B-Instruct-GGUF/resolve/main/Llama-3.2-3B-Instruct-Q8_0.gguf'
      }
    ]
  },
  {
    id: 'general-gemma-2-2b',
    modelName: 'هوش سبک جما ۲ (نسخه ۲B اقتصادی)',
    category: 'general',
    powerRank: 6,
    powerScore: 74,
    tierLabel: 'سبک و سریع',
    speedRating: 'سریع',
    minRamGb: 3,
    purposeSummary: 'فوق‌سبک و سریع برای گوشی‌های اقتصادی و رم کم؛ پاسخ آنی در هر شرایطی.',
    exactCapabilities: [
      'پاسخ فوری به پرسش‌های کوتاه و دستیار یادداشت‌برداری',
      'اجرا با رم ۲ گیگابایت بدون کندی سیستم',
      'ویرایش ساده متن، ایده‌پردازی کوتاه و تعریف مفاهیم'
    ],
    detailedDescription:
      'گزینه‌ای عالی برای گوشی‌های قدیمی‌تر یا زمانی که نمی‌خواهید حافظه زیادی به فایل هوش اختصاص دهید.',
    pros: ['حجم کم (۱.۵ گیگابایت)', 'مصرف رم بسیار پایین'],
    cons: ['دانش عمیق کمتری نسبت به نسخه‌های بزرگ‌تر دارد'],
    bestFor: ['گوشی‌های رم ۳ یا ۴ گیگ', 'پاسخ‌گویی آنی'],
    downloads: 1090000,
    tags: ['lightweight', 'fast'],
    ggufFiles: [
      {
        filename: 'gemma-2-2b-it-q4_k_m.gguf',
        size: 1620000000,
        sizeFormatted: '1.51 GB',
        quantization: 'Q4_K_M',
        qualityNote: getQuantizationNote('Q4_K_M'),
        ramRequired: '2.0 GB RAM',
        downloadUrl: 'https://huggingface.co/lmstudio-community/Gemma-2-2b-it-GGUF/resolve/main/gemma-2-2b-it-q4_k_m.gguf'
      }
    ]
  },
  {
    id: 'general-llama-32-1b',
    modelName: 'هوش سبک لاما ۳.۲ (نسخه ۱B فوق‌سبک)',
    category: 'general',
    powerRank: 7,
    powerScore: 73,
    tierLabel: 'سبک و سریع',
    speedRating: 'سریع',
    minRamGb: 2,
    purposeSummary: 'بسیار سریع و مناسب برای تمام گوشی‌های اقتصادی و اجرای فوری در حافظه محدود.',
    exactCapabilities: [
      'چت کوتاه و سریع کاملاً آفلاین روی موبایل و مرورگر',
      'خلاصه‌سازی متن‌های کوتاه و پاسخ به سوالات عمومی',
      'نصب و بارگذاری سریع با مصرف کم باتری و رم'
    ],
    detailedDescription:
      'مدل ۱ میلیارد پارامتری متا مخصوص موبایل‌های با رم پایین یا اجرای سریع بدون نیاز به سخت‌افزار پرچمدار.',
    pros: ['حجم کم (~۷۷۰ مگابایت)', 'سرعت پاسخ بسیار بالا'],
    cons: ['برای استدلال پیچیده یا کدنویسی سنگین مناسب نیست'],
    bestFor: ['گوشی‌های رم ۲ تا ۴ گیگ', 'تست و اجرای فوق‌سریع'],
    downloads: 1480000,
    tags: ['mobile', 'lightweight', 'fast'],
    ggufFiles: [
      {
        filename: 'Llama-3.2-1B-Instruct-Q4_K_M.gguf',
        size: 808000000,
        sizeFormatted: '771 MB',
        quantization: 'Q4_K_M',
        qualityNote: getQuantizationNote('Q4_K_M'),
        ramRequired: '1.2 GB RAM',
        downloadUrl: 'https://huggingface.co/bartowski/Llama-3.2-1B-Instruct-GGUF/resolve/main/Llama-3.2-1B-Instruct-Q4_K_M.gguf'
      }
    ]
  },
  {
    id: 'general-qwen-25-05b',
    modelName: 'هوش جیبی کوئن ۲.۵ (نسخه ۰.۵B فوق‌کم‌حجم)',
    category: 'general',
    powerRank: 8,
    powerScore: 69,
    tierLabel: 'سبک و سریع',
    speedRating: 'سریع',
    minRamGb: 1,
    purposeSummary: 'کم‌حجم‌ترین مدل واقعی فارسی و انگلیسی برای دانلود سریع و تست موتور GGUF.',
    exactCapabilities: [
      'اجرا روی گوشی‌های بسیار اقتصادی و حتی مرورگر وب با کمترین رم',
      'پاسخ‌گویی پایه به مکالمه فارسی و انگلیسی',
      'مناسب‌ترین گزینه برای دانلود سریع با حجم حدود ۴۷۰ مگابایت'
    ],
    detailedDescription:
      'نسخه فشرده خانواده کوئن ۲.۵ با پشتیبانی واقعی از GGUF برای دستگاه‌هایی که کمترین فضای آزاد یا رم را دارند.',
    pros: ['حجم زیر ۵۰۰ مگابایت', 'اجرا روی مرورگر و اندروید با حداقل رم'],
    cons: ['دانش عمومی محدودتر نسبت به مدل‌های ۱.۵B به بالا'],
    bestFor: ['شروع سریع و کم‌حجم', 'گوشی‌های اقتصادی و وب'],
    downloads: 990000,
    tags: ['persian', 'tiny', 'fast'],
    ggufFiles: [
      {
        filename: 'qwen2.5-0.5b-instruct-q4_k_m.gguf',
        size: 491000000,
        sizeFormatted: '468 MB',
        quantization: 'Q4_K_M',
        qualityNote: getQuantizationNote('Q4_K_M'),
        ramRequired: '0.8 GB RAM',
        downloadUrl: 'https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/main/qwen2.5-0.5b-instruct-q4_k_m.gguf'
      }
    ]
  },
  {
    id: 'general-phi-35-mini',
    modelName: 'هوش منطقی فی ۳.۵ مینی (نسخه ۳.۸B)',
    category: 'general',
    powerRank: 9,
    powerScore: 86,
    tierLabel: 'متعادل و پیشنهادی',
    speedRating: 'متعادل',
    minRamGb: 4,
    purposeSummary: 'دقیق در تحلیل متن انگلیسی، منطق و خلاصه‌سازی ساختاریافته روی گوشی میان‌رده.',
    exactCapabilities: [
      'تحلیل منطقی متون، گزارش‌های فنی و مسائل استدلالی',
      'خلاصه‌سازی دقیق متون علمی و اداری',
      'تولید ساختارهای دقیق و پیروی خوب از دستورالعمل'
    ],
    detailedDescription:
      'مدل ۳.۸ میلیارد پارامتری مایکروسافت که تعادل کم‌نظیری بین دقت استدلال و مصرف رم موبایل ایجاد می‌کند.',
    pros: ['دقت عالی در منطق و تحلیل متن', 'حجم حدود ۲.۲ گیگابایت'],
    cons: ['در مکالمه محاوره‌ای فارسی از کوئن ضعیف‌تر است'],
    bestFor: ['استدلال و تحلیل متن', 'گوشی‌های ۴ تا ۶ گیگ رم'],
    downloads: 1120000,
    tags: ['reasoning', 'phi', 'mobile'],
    ggufFiles: [
      {
        filename: 'Phi-3.5-mini-instruct-Q4_K_M.gguf',
        size: 2390000000,
        sizeFormatted: '2.23 GB',
        quantization: 'Q4_K_M',
        qualityNote: getQuantizationNote('Q4_K_M'),
        ramRequired: '3.0 GB RAM',
        downloadUrl: 'https://huggingface.co/bartowski/Phi-3.5-mini-instruct-GGUF/resolve/main/Phi-3.5-mini-instruct-Q4_K_M.gguf'
      }
    ]
  },

  // =========================================================================
  // 2. CODING & PROGRAMMING (4 models)
  // =========================================================================
  {
    id: 'coding-qwen25-coder-7b',
    modelName: 'هوش کدنویس کوئن ۲.۵ (نسخه ۷B تخصصی)',
    category: 'coding',
    powerRank: 1,
    powerScore: 96,
    tierLabel: 'پرچمدار و قدرتمند',
    speedRating: 'سنگین',
    minRamGb: 6,
    purposeSummary: 'قوی‌ترین دستیار برنامه‌نویسی آفلاین؛ تولید کامل کد، دیباگ و طراحی معماری.',
    exactCapabilities: [
      'نوشتن کد کامل به پایتون، TypeScript، React، Kotlin، C++ و SQL',
      'پیدا کردن علت خطا (باگ) در کدهای ارائه‌شده و اصلاح آن',
      'تبدیل کد از یک زبان به زبان دیگر و توضیح خط‌به‌خط کد'
    ],
    detailedDescription:
      'آموزش‌دیده اختصاصی روی میلیاردها خط کد استاندارد. به شما کمک می‌کند بدون اینترنت پروژه بسازید، خطاها را رفع کنید و کوئری‌های پایگاه داده بنویسید.',
    pros: ['دقت بسیار بالا در سینتکس بیش از ۴۰ زبان برنامه‌نویسی', 'تشخیص هوشمند باگ'],
    cons: ['نیازمند حداقل ۶ گیگ رم آزاد برای اجرای روان'],
    bestFor: ['توسعه وب و موبایل', 'دیباگ آفلاین کد'],
    downloads: 1450000,
    tags: ['coding', 'python', 'typescript'],
    ggufFiles: [
      {
        filename: 'qwen2.5-coder-7b-instruct-q4_k_m.gguf',
        size: 4680000000,
        sizeFormatted: '4.36 GB',
        quantization: 'Q4_K_M',
        qualityNote: getQuantizationNote('Q4_K_M'),
        ramRequired: '5.5 GB RAM',
        downloadUrl: 'https://huggingface.co/Qwen/Qwen2.5-Coder-7B-Instruct-GGUF/resolve/main/qwen2.5-coder-7b-instruct-q4_k_m.gguf'
      },
      {
        filename: 'qwen2.5-coder-7b-instruct-q3_k_m.gguf',
        size: 3810000000,
        sizeFormatted: '3.55 GB',
        quantization: 'Q3_K_M',
        qualityNote: getQuantizationNote('Q3_K_M'),
        ramRequired: '4.5 GB RAM',
        downloadUrl: 'https://huggingface.co/Qwen/Qwen2.5-Coder-7B-Instruct-GGUF/resolve/main/qwen2.5-coder-7b-instruct-q3_k_m.gguf'
      }
    ]
  },
  {
    id: 'coding-deepseek-coder-v2-lite',
    modelName: 'هوش کدنویس دیپ‌سیک V2 (نسخه ۱۶B لایت)',
    category: 'coding',
    powerRank: 2,
    powerScore: 94,
    tierLabel: 'پرچمدار و قدرتمند',
    speedRating: 'سنگین',
    minRamGb: 10,
    purposeSummary: 'متخصص پروژه‌های سنگین، الگوریتم‌های پیچیده و تکمیل چندفایلی کد.',
    exactCapabilities: [
      'طراحی معماری نرم‌افزار، کلاس‌ها و الگوریتم‌های پیشرفته',
      'نوشتن توابع بهینه در Rust، Go، C#، Java و Python',
      'تحلیل پیچیدگی زمانی کد و بازنویسی ساختارمند'
    ],
    detailedDescription:
      'با معماری هوشمند MoE تنها بخش فعال شبکه را اجرا می‌کند و در عین قدرت بسیار بالا، سرعت قابل قبولی روی گوشی‌های پرچمدار ارائه می‌دهد.',
    pros: ['تسلط فوق‌العاده بر معماری کدهای بزرگ', 'پاسخ‌گویی فنی سطح ارشد'],
    cons: ['حجم بالا و نیازمند رم ۱۲ گیگ به بالا'],
    bestFor: ['پروژه‌های مهندسی نرم‌افزار', 'الگوریتم‌نویسی'],
    downloads: 880000,
    tags: ['coding', 'architecture'],
    ggufFiles: [
      {
        filename: 'DeepSeek-Coder-V2-Lite-Instruct-Q4_K_M.gguf',
        size: 10300000000,
        sizeFormatted: '9.59 GB',
        quantization: 'Q4_K_M',
        qualityNote: getQuantizationNote('Q4_K_M'),
        ramRequired: '11.5 GB RAM',
        downloadUrl: 'https://huggingface.co/bartowski/DeepSeek-Coder-V2-Lite-Instruct-GGUF/resolve/main/DeepSeek-Coder-V2-Lite-Instruct-Q4_K_M.gguf'
      }
    ]
  },
  {
    id: 'coding-qwen25-coder-3b',
    modelName: 'هوش کدنویس کوئن ۳B (متعادل موبایل)',
    category: 'coding',
    powerRank: 3,
    powerScore: 84,
    tierLabel: 'متعادل و پیشنهادی',
    speedRating: 'سریع',
    minRamGb: 4,
    purposeSummary: 'دستیار کدنویسی سریع روی گوشی‌های میان‌رده؛ مناسب اسکریپت‌نویسی و آموزش.',
    exactCapabilities: [
      'نوشتن اسکریپت‌های سریع پایتون، HTML/CSS و جاوااسکریپت',
      'رفع خطاهای رایج و توضیح مفاهیم برنامه‌نویسی به فارسی',
      'تولید فرمول اکسل، دستورات لینوکس و Regex'
    ],
    detailedDescription:
      'نسخه سبک و بهینه برای گوشی‌های روزمره تا بدون کندی در کنار شما کدنویسی و تمرین الگوریتم انجام دهد.',
    pros: ['سرعت بالای تولید کد', 'حجم حدود ۲ گیگابایت'],
    cons: ['در معماری پروژه‌های بسیار بزرگ از نسخه ۷B ضعیف‌تر است'],
    bestFor: ['دانشجویان و برنامه‌نویسان موبایل', 'گوشی‌های ۴ تا ۶ گیگ رم'],
    downloads: 740000,
    tags: ['coding', 'mobile'],
    ggufFiles: [
      {
        filename: 'qwen2.5-coder-3b-instruct-q4_k_m.gguf',
        size: 2100000000,
        sizeFormatted: '1.96 GB',
        quantization: 'Q4_K_M',
        qualityNote: getQuantizationNote('Q4_K_M'),
        ramRequired: '2.6 GB RAM',
        downloadUrl: 'https://huggingface.co/Qwen/Qwen2.5-Coder-3B-Instruct-GGUF/resolve/main/qwen2.5-coder-3b-instruct-q4_k_m.gguf'
      }
    ]
  },
  {
    id: 'coding-qwen25-coder-15b',
    modelName: 'هوش کدنویس جیبی ۱.۵B (فوق‌سبک)',
    category: 'coding',
    powerRank: 4,
    powerScore: 76,
    tierLabel: 'سبک و سریع',
    speedRating: 'سریع',
    minRamGb: 2,
    purposeSummary: 'فوق‌العاده کم‌حجم (زیر ۱ گیگابایت) برای تکمیل کد و فرمول‌نویسی روی هر گوشی.',
    exactCapabilities: [
      'تولید فوری کدهای کوتاه، دستورات ترمینال و SQL',
      'نوشتن فرمول‌های اکسل و عبارات باقاعده (Regex)',
      'اجرا با کمتر از ۱.۵ گیگابایت رم'
    ],
    detailedDescription:
      'سبک‌ترین دستیار کدنویسی آفلاین برای زمانی که سرعت پاسخ فوری و کمترین اشغال حافظه اولویت دارد.',
    pros: ['حجم زیر ۱ گیگابایت', 'سرعت فوق‌العاده بالا'],
    cons: ['مناسب توابع کوتاه و متوسط است'],
    bestFor: ['اسکریپت‌های سریع', 'گوشی‌های اقتصادی'],
    downloads: 630000,
    tags: ['coding', 'lightweight'],
    ggufFiles: [
      {
        filename: 'qwen2.5-coder-1.5b-instruct-q4_k_m.gguf',
        size: 986000000,
        sizeFormatted: '940 MB',
        quantization: 'Q4_K_M',
        qualityNote: getQuantizationNote('Q4_K_M'),
        ramRequired: '1.4 GB RAM',
        downloadUrl: 'https://huggingface.co/Qwen/Qwen2.5-Coder-1.5B-Instruct-GGUF/resolve/main/qwen2.5-coder-1.5b-instruct-q4_k_m.gguf'
      }
    ]
  },

  // =========================================================================
  // 3. IMAGE GENERATION (Verified GGUF + stable-diffusion.cpp JNI Engine)
  // =========================================================================
  {
    id: 'image-bk-sdm-tiny',
    modelName: 'موتور تصویرساز سریع BK-SDM Tiny (موبایل Q4_0)',
    category: 'image',
    multimodalSpecId: 'sd-bk-sdm-tiny',
    powerRank: 1,
    powerScore: 91,
    tierLabel: 'متعادل و پیشنهادی',
    speedRating: 'سریع',
    minRamGb: 3,
    purposeSummary: 'تولید واقعی عکس از روی متن با هسته بومی stable-diffusion.cpp روی پردازنده موبایل.',
    exactCapabilities: [
      'ساخت تصویر واقعی با پرامپت متنی و پرامپت منفی بدون اینترنت',
      'پشتیبانی از ویرایش تصویر به تصویر (Img2Img) و کنترل ابعاد',
      'ذخیره دائمی تصاویر در کتابخانه رسانه و گالری گوشی'
    ],
    detailedDescription:
      'مدل فشرده BK-SDM Tiny شامل تمام بخش‌های CLIP، UNet و VAE در یک فایل GGUF ۶۵۴ مگابایتی است و روی گوشی‌های میان‌رده و پرچمدار اجرا می‌شود.',
    pros: ['حجم فقط ۶۵۴ مگابایت', 'تک‌فایلی بدون نیاز به فایل VAE جداگانه'],
    cons: ['برای بهترین نتیجه متن پرامپت را انگلیسی و شفاف بنویسید'],
    bestFor: ['تولید عکس آفلاین روی گوشی', 'Poco X4 Pro و میان‌رده‌ها'],
    downloads: 940000,
    tags: ['image', 'diffusion', 'mobile'],
    ggufFiles: [
      {
        filename: 'model_q4_0.gguf',
        size: 685921632,
        sizeFormatted: '654 MB',
        quantization: 'Q4_0',
        qualityNote: getQuantizationNote('Q4_0'),
        ramRequired: '2.8 GB RAM',
        downloadUrl: 'https://huggingface.co/Sashkanik13/bk-sdm-tiny-text2img-gguf/resolve/main/model_q4_0.gguf'
      }
    ]
  },
  {
    id: 'image-sd15-q4',
    modelName: 'موتور تصویرساز استیبل دیفیوژن ۱.۵ (کیفیت کامل Q4_0)',
    category: 'image',
    multimodalSpecId: 'sd-v1-5-q4',
    powerRank: 2,
    powerScore: 95,
    tierLabel: 'پرچمدار و قدرتمند',
    speedRating: 'متعادل',
    minRamGb: 4,
    purposeSummary: 'نسخه کامل Stable Diffusion v1.5 با کیفیت بالا برای تصویرسازی هنری، پرتره و دیجیتال‌آرت.',
    exactCapabilities: [
      'تولید تصویر با جزئیات بالا در ابعاد ۲۵۶ تا ۵۱۲ پیکسل',
      'پشتیبانی کامل از پرامپت منفی، CFG Scale و انتخاب Seed',
      'استفاده از تایلینگ VAE جهت جلوگیری از کمبود حافظه گوشی'
    ],
    detailedDescription:
      'نسخه استاندارد Stable Diffusion 1.5 کوانتایز Q4_0 که مستقیم توسط موتور بومی libsd_jni.so در APK اجرا می‌شود.',
    pros: ['کیفیت بالای بافت و جزئیات هنری', 'فایل کامل شامل CLIP و VAE'],
    cons: ['حجم ۱.۴۶ گیگابایت و زمان رندر بیشتر از BK-SDM'],
    bestFor: ['تصویرسازی حرفه‌ای', 'گوشی‌های ۶ تا ۸ گیگ رم'],
    downloads: 1250000,
    tags: ['image', 'sd15', 'art'],
    ggufFiles: [
      {
        filename: 'stable-diffusion-v1-5-pruned-emaonly-Q4_0.gguf',
        size: 1566768416,
        sizeFormatted: '1.46 GB',
        quantization: 'Q4_0',
        qualityNote: getQuantizationNote('Q4_0'),
        ramRequired: '3.6 GB RAM',
        downloadUrl: 'https://huggingface.co/second-state/stable-diffusion-v1-5-GGUF/resolve/main/stable-diffusion-v1-5-pruned-emaonly-Q4_0.gguf'
      }
    ]
  },

  // =========================================================================
  // 4. VIDEO GENERATION (SD Keyframe Diffusion + Android MediaCodec H.264 MP4)
  // =========================================================================
  {
    id: 'video-sd-bk-keyframe',
    modelName: 'موتور ویدیوساز دیفیوژن موبایل (Keyframe + MP4 H.264)',
    category: 'video',
    multimodalSpecId: 'video-sd-bk-keyframe',
    powerRank: 1,
    powerScore: 90,
    tierLabel: 'متعادل و پیشنهادی',
    speedRating: 'متعادل',
    minRamGb: 3,
    purposeSummary: 'تولید ویدیوهای واقعی MP4 از متن یا عکس با توالی فریم‌های دیفیوژن و رمزگذار MediaCodec.',
    exactCapabilities: [
      'تولید متوالی فریم‌های واقعی با stable-diffusion.cpp Img2Img',
      'تبدیل سخت‌افزاری فریم‌ها به فایل ویدیویی استاندارد H.264 MP4 با MediaCodec',
      'قابلیت پخش، اشتراک‌گذاری و ذخیره در گالری فیلم گوشی'
    ],
    detailedDescription:
      'معماری بهینه‌شده موبایل برای گوشی‌های ۴ تا ۸ گیگابایت رم؛ به جای مدل‌های ۱۰ گیگابایتی Wan2.1، از توالی فریم‌های دیفیوژن و رمزگذار سخت‌افزاری اندروید برای ساخت کلیپ واقعی MP4 استفاده می‌کند.',
    pros: ['اجراپذیر واقعی روی گوشی ۸ گیگابایتی بدون OOM', 'خروجی استاندارد H.264 MP4'],
    cons: ['حرکت نرم بین فریم‌های کلیدی رندرشده تولید می‌شود'],
    bestFor: ['کلیپ‌های کوتاه آفلاین', 'تبدیل عکس به ویدیو (Img2Vid)'],
    downloads: 890000,
    tags: ['video', 't2v', 'mp4'],
    ggufFiles: [
      {
        filename: 'model_q4_0.gguf',
        size: 685921632,
        sizeFormatted: '654 MB',
        quantization: 'Q4_0',
        qualityNote: getQuantizationNote('Q4_0'),
        ramRequired: '3.0 GB RAM',
        downloadUrl: 'https://huggingface.co/Sashkanik13/bk-sdm-tiny-text2img-gguf/resolve/main/model_q4_0.gguf'
      }
    ]
  },

  // =========================================================================
  // 5. MUSIC GENERATION (Xenova/musicgen-small Q4 ONNX Offline)
  // =========================================================================
  {
    id: 'music-musicgen-small-onnx',
    modelName: 'آهنگ‌ساز عصبی MusicGen-Small (ONNX Q4 واقعی)',
    category: 'music',
    multimodalSpecId: 'music-musicgen-small-onnx',
    powerRank: 1,
    powerScore: 94,
    tierLabel: 'متعادل و پیشنهادی',
    speedRating: 'متعادل',
    minRamGb: 4,
    purposeSummary: 'موتور واقعی تولید موسیقی آفلاین از متن (Text-to-Music) با خروجی WAV استریو.',
    exactCapabilities: [
      'ساخت ملودی پیانو، سینث‌سایزر، بیت درام و قطعات بی‌کلام از متن توصیفی',
      'اجرای واقعی شبکه عصبی MusicGen با ONNX Runtime WASM SIMD',
      'پخش با نمایشگر موج صدا، ذخیره در کتابخانه و خروجی WAV'
    ],
    detailedDescription:
      'شامل انکودر متنی، دیکدر Q4 و کدک صوتی EnCodec در قالب فایل‌های ONNX که با کش آفلاین روی دستگاه اجرا می‌شوند.',
    pros: ['اجرا روی اندروید و وب', 'خروجی صوتی واقعی WAV 32kHz'],
    cons: ['حجم کل بسته حدود ۶۷۰ مگابایت و پردازش نیازمند چند ثانیه تا یک دقیقه زمان است'],
    bestFor: ['ساخت ملودی و موسیقی متن', 'تولید آفلاین صوت'],
    downloads: 690000,
    tags: ['music', 'musicgen', 'onnx'],
    ggufFiles: [
      {
        filename: 'decoder_model_merged_q4.onnx',
        size: 701796191,
        sizeFormatted: '669 MB (بسته کامل)',
        quantization: 'Q4 ONNX',
        qualityNote: 'بسته چندفایلی شامل وزن‌های ONNX و توکنایزر (نصب از مرکز موتورها)',
        ramRequired: '3.2 GB RAM',
        downloadUrl: 'https://huggingface.co/Xenova/musicgen-small/resolve/main/onnx/decoder_model_merged_q4.onnx'
      }
    ]
  },

  // =========================================================================
  // 6. AUDIO & SPEECH: Whisper STT + Persian Piper TTS (sherpa-onnx v2.0.3)
  // =========================================================================
  {
    id: 'audio-whisper-base-onnx',
    modelName: 'تشخیص گفتار ویسپر Base (فارسی و چندزبانه ONNX)',
    category: 'audio',
    multimodalSpecId: 'stt-whisper-base-int8',
    powerRank: 1,
    powerScore: 95,
    tierLabel: 'پرچمدار و قدرتمند',
    speedRating: 'سریع',
    minRamGb: 2,
    purposeSummary: 'تبدیل ویس میکروفون و فایل‌های MP3/WAV/M4A فارسی و انگلیسی به متن و زیرنویس SRT/VTT.',
    exactCapabilities: [
      'پشتیبانی کامل از زبان فارسی و ۹۹ زبان دیگر با هسته بومی sherpa-onnx',
      'زمان‌بندی خودکار جملات و خروجی فایل زیرنویس SRT و VTT',
      'ضبط مستقیم صدا از میکروفون در گفتگو یا استودیو'
    ],
    detailedDescription:
      'شامل فایل‌های انکودر، دیکدر کوانتایز INT8 و جدول توکن‌های Whisper که مستقیماً روی پردازنده گوشی اجرا می‌شوند.',
    pros: ['دقت بالا در فارسی با حجم تنها ۱۵۳ مگابایت', 'تبدیل خودکار MP3/M4A با MediaCodec'],
    cons: ['فقط در نسخه بومی اندروید فعال است'],
    bestFor: ['تبدیل ویس و پادکست به متن فارسی', 'ورودی صوتی در چت'],
    downloads: 1580000,
    tags: ['speech', 'stt', 'whisper', 'persian'],
    ggufFiles: [
      {
        filename: 'base-decoder.int8.onnx',
        size: 160609290,
        sizeFormatted: '153 MB (بسته کامل)',
        quantization: 'INT8 ONNX',
        qualityNote: 'نصب کامل انکودر، دیکدر و توکن‌ها از مرکز موتورها',
        ramRequired: '0.7 GB RAM',
        downloadUrl: 'https://huggingface.co/csukuangfj/sherpa-onnx-whisper-base/resolve/main/base-decoder.int8.onnx'
      }
    ]
  },
  {
    id: 'audio-piper-persian-amir',
    modelName: 'گوینده عصبی فارسی پایپر (fa_IR-amir آفلاین)',
    category: 'audio',
    multimodalSpecId: 'tts-piper-fa-amir',
    powerRank: 2,
    powerScore: 92,
    tierLabel: 'متعادل و پیشنهادی',
    speedRating: 'سریع',
    minRamGb: 1,
    purposeSummary: 'تولید گفتار طبیعی فارسی کاملاً آفلاین برای روخوانی پاسخ‌های چت و تولید فایل WAV.',
    exactCapabilities: [
      'خواندن متون و پاسخ‌های دستیار فارسی در چت بدون اینترنت',
      'تنظیم سرعت خوانش و ذخیره مستقیم فایل WAV در گوشی',
      'استخراج خودکار بانک فونتیک espeak-ng-data پس از دانلود'
    ],
    detailedDescription:
      'مدل عصبی Piper VITS فارسی با حجم فشرده ۶۴ مگابایت، بسیار سریع و سبک روی تمام گوشی‌های اندروید.',
    pros: ['تلفظ بومی فارسی (fa_IR)', 'فوق‌سبک (۶۴ مگابایت) و پاسخ فوری'],
    cons: ['نصب و استخراج در نسخه بومی اندروید انجام می‌شود'],
    bestFor: ['روخوانی پاسخ‌های چت فارسی', 'تولید فایل صوتی آفلاین'],
    downloads: 690000,
    tags: ['tts', 'persian', 'piper'],
    ggufFiles: [
      {
        filename: 'vits-piper-fa_IR-amir-medium.tar.bz2',
        size: 67180373,
        sizeFormatted: '64.1 MB (آرشیو کامل)',
        quantization: 'ONNX VITS',
        qualityNote: 'نصب و استخراج خودکار از بخش مرکز موتورها',
        ramRequired: '0.3 GB RAM',
        downloadUrl: 'https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/vits-piper-fa_IR-amir-medium.tar.bz2'
      }
    ]
  },
  {
    id: 'audio-whisper-tiny-onnx',
    modelName: 'تشخیص گفتار ویسپر تاینی (فوق‌سریع ۹۸ مگابایت)',
    category: 'audio',
    multimodalSpecId: 'stt-whisper-tiny-int8',
    powerRank: 3,
    powerScore: 84,
    tierLabel: 'سبک و سریع',
    speedRating: 'سریع',
    minRamGb: 1,
    purposeSummary: 'سبک‌ترین مدل تشخیص گفتار ویسپر چندزبانه برای یادداشت‌های صوتی کوتاه و گوشی‌های اقتصادی.',
    exactCapabilities: [
      'تبدیل سریع ویس‌های کوتاه به متن',
      'مصرف ناچیز حافظه و رم',
      'نصب کامل شامل encoder و decoder و tokens'
    ],
    detailedDescription:
      'نسخه کوچک‌ترین مدل Whisper در قالب ONNX INT8 برای سرعت حداکثری روی گوشی‌های اقتصادی.',
    pros: ['حجم کل حدود ۹۸ مگابایت', 'تایپ صوتی فوری'],
    cons: ['در مکالمات طولانی یا نویزی دقت Whisper Base بهتر است'],
    bestFor: ['یادداشت صوتی سریع', 'گوشی‌های اقتصادی'],
    downloads: 520000,
    tags: ['stt', 'tiny', 'fast'],
    ggufFiles: [
      {
        filename: 'tiny-decoder.int8.onnx',
        size: 103609903,
        sizeFormatted: '98.8 MB (بسته کامل)',
        quantization: 'INT8 ONNX',
        qualityNote: 'نصب خودکار هر ۳ فایل از مرکز موتورها',
        ramRequired: '0.5 GB RAM',
        downloadUrl: 'https://huggingface.co/csukuangfj/sherpa-onnx-whisper-tiny/resolve/main/tiny-decoder.int8.onnx'
      }
    ]
  },

  // =========================================================================
  // 7. TRANSLATION & DOCUMENT OCR (4 models)
  // =========================================================================
  {
    id: 'trans-aya-expanse-8b',
    modelName: 'مترجم تخصصی آیا اکسپنس (نسخه ۸B چندزبانه)',
    category: 'translation',
    powerRank: 1,
    powerScore: 95,
    tierLabel: 'پرچمدار و قدرتمند',
    speedRating: 'سنگین',
    minRamGb: 6,
    purposeSummary: 'دقیق‌ترین مترجم آفلاین برای ۲۳ زبان زنده دنیا با درک عالی اصطلاحات فارسی.',
    exactCapabilities: [
      'ترجمه تخصصی متون علمی، مقالات، قراردادها و مکالمات بین فارسی و انگلیسی/عربی/آلمانی/فرانسوی',
      'ترجمه با حفظ لحن (رسمی، محاوره‌ای، ادبی، فنی)',
      'ویراستاری املایی و بازنویسی حرفه‌ای متن فارسی'
    ],
    detailedDescription:
      'مدل تخصصی ترجمه و زبان که به صورت اختصاصی روی زبان فارسی و ۲۲ زبان دیگر آموزش دیده و ترجمه‌های طبیعی و بدون لحن ماشینی ارائه می‌دهد.',
    pros: ['بهترین کیفیت ترجمه فارسی در حالت آفلاین', 'درک اصطلاحات تخصصی'],
    cons: ['مصرف رم حدود ۵.۸ گیگابایت'],
    bestFor: ['ترجمه مقاله و سند', 'ویراستاری پیشرفته فارسی'],
    downloads: 910000,
    tags: ['translation', 'persian', 'arabic'],
    ggufFiles: [
      {
        filename: 'aya-expanse-8b-Q4_K_M.gguf',
        size: 5060000000,
        sizeFormatted: '4.71 GB',
        quantization: 'Q4_K_M',
        qualityNote: getQuantizationNote('Q4_K_M'),
        ramRequired: '5.9 GB RAM',
        downloadUrl: 'https://huggingface.co/bartowski/aya-expanse-8b-GGUF/resolve/main/aya-expanse-8b-Q4_K_M.gguf'
      }
    ]
  },
  {
    id: 'trans-qwen25-vl-3b',
    modelName: 'مدل بینایی و خوانش سند کوئن VL (نسخه ۳B)',
    category: 'translation',
    powerRank: 2,
    powerScore: 89,
    tierLabel: 'متعادل و پیشنهادی',
    speedRating: 'متعادل',
    minRamGb: 4,
    purposeSummary: 'تحلیل متن اسناد، استخراج اطلاعات کلیدی و ترجمه سریع برای موبایل.',
    exactCapabilities: [
      'استخراج نکات مهم از متون اداری، فاکتور و جزوه‌های درسی',
      'ترجمه دوزبانه فارسی و انگلیسی با سرعت بالا',
      'تبدیل یادداشت‌های پراکنده به جدول یا فهرست منظم'
    ],
    detailedDescription:
      'مدل سبک چندمنظوره برای خلاصه‌سازی اسناد، ترجمه فوری و مرتب‌سازی اطلاعات متنی روی گوشی.',
    pros: ['حجم متعادل ۲.۱ گیگابایت', 'دقت عالی در ساختاردهی متن'],
    cons: ['برای متون تخصصی سنگین نسخه ۸B بهتر است'],
    bestFor: ['خلاصه جزوه و اسناد', 'ترجمه و سازماندهی متن'],
    downloads: 670000,
    tags: ['ocr', 'translation', 'summary'],
    ggufFiles: [
      {
        filename: 'Qwen2.5-3B-Instruct-Q4_K_M.gguf',
        size: 2100000000,
        sizeFormatted: '1.96 GB',
        quantization: 'Q4_K_M',
        qualityNote: getQuantizationNote('Q4_K_M'),
        ramRequired: '2.5 GB RAM',
        downloadUrl: 'https://huggingface.co/Qwen/Qwen2.5-3B-Instruct-GGUF/resolve/main/qwen2.5-3b-instruct-q4_k_m.gguf'
      }
    ]
  },
  {
    id: 'trans-mistral-7b-v03',
    modelName: 'مترجم و ویراستار میسترال ۰.۳ (نسخه ۷B)',
    category: 'translation',
    powerRank: 3,
    powerScore: 86,
    tierLabel: 'متعادل و پیشنهادی',
    speedRating: 'سنگین',
    minRamGb: 5,
    purposeSummary: 'متخصص نگارش انگلیسی حرفه‌ای، ترجمه اروپایی و بازنویسی متون دانشگاهی.',
    exactCapabilities: [
      'بازنویسی و ارتقای سطح نگارش ایمیل‌ها و مقالات انگلیسی',
      'ترجمه بین زبان‌های انگلیسی، فرانسوی، اسپانیایی، آلمانی و ایتالیایی',
      'خلاصه دقیق متون تخصصی کسب‌وکار'
    ],
    detailedDescription:
      'یکی از خوش‌دست‌ترین مدل‌ها برای نگارش حرفه‌ای متون بین‌المللی و ترجمه زبان‌های اروپایی.',
    pros: ['نگارش بسیار روان انگلیسی و زبان‌های اروپایی', 'خلاصه‌سازی دقیق'],
    cons: ['حجم ۴.۱ گیگابایت'],
    bestFor: ['ایمیل و مقاله انگلیسی', 'ترجمه زبان‌های اروپایی'],
    downloads: 1210000,
    tags: ['english', 'writing', 'translation'],
    ggufFiles: [
      {
        filename: 'Mistral-7B-Instruct-v0.3-Q4_K_M.gguf',
        size: 4370000000,
        sizeFormatted: '4.07 GB',
        quantization: 'Q4_K_M',
        qualityNote: getQuantizationNote('Q4_K_M'),
        ramRequired: '5.1 GB RAM',
        downloadUrl: 'https://huggingface.co/MaziyarPanahi/Mistral-7B-Instruct-v0.3-GGUF/resolve/main/Mistral-7B-Instruct-v0.3.Q4_K_M.gguf'
      }
    ]
  },
  {
    id: 'trans-qwen25-15b-mini',
    modelName: 'مترجم جیبی کوئن ۱.۵B (فوق‌سبک و فوری)',
    category: 'translation',
    powerRank: 4,
    powerScore: 78,
    tierLabel: 'سبک و سریع',
    speedRating: 'سریع',
    minRamGb: 2,
    purposeSummary: 'دیکشنری و مترجم همراه با حجم کمتر از ۱ گیگابایت؛ پاسخ فوری در سفر و مطالعه.',
    exactCapabilities: [
      'ترجمه فوری جملات روزمره، منو، تابلوها و پیام‌های کوتاه',
      'پیشنهاد مترادف، اصلاح غلط املایی و معنی واژگان',
      'اجرا با کمتر از ۱.۵ گیگابایت رم'
    ],
    detailedDescription:
      'همراه همیشگی برای ترجمه سریع و معنی واژگان بدون مصرف باتری و فضا.',
    pros: ['حجم زیر ۱ گیگابایت', 'اجرا در تمام گوشی‌ها'],
    cons: ['مناسب متون کوتاه و مکالمه است'],
    bestFor: ['ترجمه سریع در سفر', 'گوشی‌های اقتصادی'],
    downloads: 790000,
    tags: ['translation', 'lightweight', 'dictionary'],
    ggufFiles: [
      {
        filename: 'qwen2.5-1.5b-instruct-q4_k_m.gguf',
        size: 986000000,
        sizeFormatted: '940 MB',
        quantization: 'Q4_K_M',
        qualityNote: getQuantizationNote('Q4_K_M'),
        ramRequired: '1.4 GB RAM',
        downloadUrl: 'https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/qwen2.5-1.5b-instruct-q4_k_m.gguf'
      }
    ]
  }
];

export type CatalogSortOption = 'power' | 'lightest' | 'downloads' | 'likes' | 'recent';

export const MODEL_FAMILY_CHIPS = ['Qwen', 'Llama', 'Gemma', 'Mistral', 'Phi', 'DeepSeek'] as const;

export interface DynamicCatalogResult {
  curated: CatalogModel[];
  remote: CatalogModel[];
  nextCursorUrl: string | null;
  remoteError?: string;
}

export function evaluateHardwareCompatibility(
  requiredRamGb: number,
  fileSizeBytes: number,
  deviceRamGb: number | null,
  freeStorageGb: number | null,
  existingInstalledBytes = 0,
  availableRamGb: number | null = null
): HardwareCompatibility {
  const fileSizeGb = fileSizeBytes / (1024 * 1024 * 1024);
  const effectiveRamGb = availableRamGb && availableRamGb > 0 ? availableRamGb : deviceRamGb;
  const ramRatio = effectiveRamGb ? requiredRamGb / effectiveRamGb : 0;
  const ramPressurePercent = effectiveRamGb ? Math.round(ramRatio * 100) : undefined;
  const existingGb = existingInstalledBytes / (1024 * 1024 * 1024);
  const storageTight =
    freeStorageGb !== null &&
    freeStorageGb > 0 &&
    fileSizeBytes > 0 &&
    fileSizeGb > freeStorageGb * 0.9;
  const remainingAfterGb =
    freeStorageGb !== null ? Math.max(0, freeStorageGb - fileSizeGb) : null;

  if (storageTight) {
    return {
      level: 'heavy_warning',
      badgeText: 'هشدار کمبود فضای ذخیره‌سازی گوشی',
      detailText: `حجم این فایل (${fileSizeGb.toFixed(1)} GB) نزدیک یا بیشتر از فضای آزاد فعلی (${freeStorageGb?.toFixed(1)} GB؛ با ${existingGb.toFixed(1)} GB مدل نصب‌شده قبلی) است.`,
      estimatedRamGb: requiredRamGb,
      ramPressurePercent,
    };
  }

  if (effectiveRamGb && ramRatio > 0.95) {
    return {
      level: 'heavy_warning',
      badgeText: `هشدار فشار رم (${effectiveRamGb} GB آزاد / نیاز ~${requiredRamGb} GB)`,
      detailText: `ممکن است هنگام بارگذاری با خطای کمبود حافظه مواجه شوید؛ پیشنهاد می‌شود نسخه Q2/Q3 یا مدل سبک‌تر انتخاب کنید.`,
      estimatedRamGb: requiredRamGb,
      ramPressurePercent,
    };
  }

  if (effectiveRamGb && ramRatio > 0.7) {
    return {
      level: 'tight',
      badgeText: `قابل اجرا با احتیاط (${ramPressurePercent}% از رم آزاد)`,
      detailText: `برای اجرای پایدارتر برنامه‌های پس‌زمینه را ببندید.${remainingAfterGb !== null ? ` پس از نصب حدود ${remainingAfterGb.toFixed(1)} GB فضا باقی می‌ماند.` : ''}`,
      estimatedRamGb: requiredRamGb,
      ramPressurePercent,
    };
  }

  const isBestFit = Boolean(effectiveRamGb && ramRatio <= 0.52);
  return {
    level: 'compatible',
    badgeText: effectiveRamGb
      ? `${isBestFit ? 'پیشنهاد عالی' : 'سازگار'} با رم گوشی (${ramPressurePercent ?? 0}% مصرف رم)`
      : 'آماده دانلود و بررسی با منابع دستگاه',
    detailText: `منابع رم و فضای ذخیره‌سازی برای این مدل متناسب است.${remainingAfterGb !== null && fileSizeBytes > 0 ? ` فضای باقی‌مانده پس از دانلود: ${remainingAfterGb.toFixed(1)} GB` : ''}`,
    estimatedRamGb: requiredRamGb,
    ramPressurePercent,
    isBestFit,
  };
}

export function isModelRecommendedForHardware(
  model: CatalogModel,
  deviceRamGb: number | null,
  freeStorageGb: number | null,
  availableRamGb: number | null = null,
  existingInstalledBytes = 0
): boolean {
  const primary = model.ggufFiles[0];
  if (!primary?.downloadUrl) return false;
  const compat = evaluateHardwareCompatibility(
    model.minRamGb,
    primary.size || 0,
    deviceRamGb,
    freeStorageGb,
    existingInstalledBytes,
    availableRamGb
  );
  return compat.level === 'compatible';
}

export function parseHuggingFaceRepoInput(
  input: string
): { repoId: string; preferredFile?: string } | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  try {
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
      const parsed = new URL(trimmed);
      if (parsed.hostname !== 'huggingface.co' && parsed.hostname !== 'www.huggingface.co') {
        return null;
      }
      const segments = parsed.pathname.split('/').filter(Boolean);
      if (segments.length < 2) return null;
      const repoId = `${segments[0]}/${segments[1]}`;
      let preferredFile: string | undefined;
      const resolveIdx = segments.indexOf('resolve');
      if (resolveIdx !== -1 && segments.length > resolveIdx + 2) {
        preferredFile = decodeURIComponent(segments.slice(resolveIdx + 2).join('/'));
      }
      return { repoId, preferredFile };
    }
  } catch {
    return null;
  }

  const repoMatch = trimmed.match(/^([A-Za-z0-9._-]+\/[A-Za-z0-9._-]+)$/);
  if (repoMatch) {
    return { repoId: repoMatch[1] };
  }
  return null;
}

function summarizeHuggingFaceReadme(markdown: string): string | undefined {
  const cleaned = markdown
    .replace(/^---[\s\S]*?---/, '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[#>*_`]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return undefined;
  return cleaned.length > 260 ? `${cleaned.slice(0, 260)}...` : cleaned;
}

function buildRemoteCatalogModel(
  item: any,
  idx: number,
  categoryHint: ModelCategory | 'all' = 'all',
  treeSizes?: Record<string, number>,
  readmeSummary?: string
): CatalogModel | null {
  const rawId: string = item?.id || item?.modelId || '';
  if (!rawId || !rawId.includes('/')) return null;

  const parts = rawId.split('/');
  const cleanName = (parts.length > 1 ? parts[1] : rawId).replace(/-GGUF$/i, '');
  const tags: string[] = Array.isArray(item.tags) ? item.tags : [];
  const detectedCat =
    categoryHint !== 'all' ? categoryHint : inferCategoryFromModel(rawId, tags);

  const siblings: any[] = Array.isArray(item.siblings) ? item.siblings : [];
  const rawGgufs = siblings.filter(
    (s: any) =>
      typeof s?.rfilename === 'string' &&
      /\.gguf$/i.test(s.rfilename) &&
      !/mmproj/i.test(s.rfilename)
  );

  if (rawGgufs.length === 0) {
    return null;
  }

  // Order files to surface recommended Q4_K_M / Q4_K_S first
  const sortedFiles = [...rawGgufs].sort((a, b) => {
    const aQ4 = /q4_k_m|q4_k_s/i.test(a.rfilename) ? 0 : 1;
    const bQ4 = /q4_k_m|q4_k_s/i.test(b.rfilename) ? 0 : 1;
    return aQ4 - bQ4;
  });

  const safeFiles = sortedFiles.slice(0, 12);

  const ggufFiles: GgufFileInfo[] = safeFiles.map((s: any) => {
    const fname: string = s.rfilename;
    const realSize = treeSizes?.[fname] || s.size || s.lfs?.size || 0;
    const quant = extractQuantization(fname);
    return {
      filename: fname,
      size: realSize,
      sizeFormatted: realSize > 0 ? formatBytes(realSize) : 'اندازه با باز کردن جزئیات',
      quantization: quant,
      qualityNote: getQuantizationNote(quant),
      ramRequired: realSize > 0 ? estimateRamRequirement(realSize) : 'وابسته به کوانتایز',
      downloadUrl: `https://huggingface.co/${rawId}/resolve/main/${fname
        .split('/')
        .map(encodeURIComponent)
        .join('/')}`,
    };
  });

  const knownSize = ggufFiles.find(f => f.size > 0)?.size || 0;
  const minSizeGb = knownSize > 0 ? Math.max(1, Math.round(knownSize / (1024 * 1024 * 1024))) : 2;
  const downloads = typeof item.downloads === 'number' ? item.downloads : 0;
  const likes = typeof item.likes === 'number' ? item.likes : 0;
  const score = Math.min(96, Math.max(66, Math.round(70 + Math.log10(Math.max(10, downloads)) * 4)));
  const ggufMeta = item?.gguf || {};
  const architecture =
    typeof ggufMeta?.architecture === 'string' ? ggufMeta.architecture : undefined;
  const contextLength =
    typeof ggufMeta?.context_length === 'number' ? ggufMeta.context_length : undefined;

  const purposeSummary =
    MODEL_CATEGORIES[detectedCat]?.subtitle ||
    'مدل باز با فرمت GGUF آماده دانلود مستقیم و اجرای آفلاین روی گوشی.';

  return {
    id: `hf_${rawId.replace(/[^a-zA-Z0-9_-]/g, '_')}`,
    repoId: rawId,
    isRemote: true,
    modelName: cleanName,
    category: detectedCat,
    powerRank: 100 + idx,
    powerScore: score,
    tierLabel: minSizeGb >= 5 ? 'پرچمدار و قدرتمند' : minSizeGb >= 2 ? 'متعادل و پیشنهادی' : 'سبک و سریع',
    speedRating: minSizeGb >= 5 ? 'سنگین' : minSizeGb >= 2 ? 'متعادل' : 'سریع',
    minRamGb: knownSize > 0 ? Math.max(1, Math.round((knownSize / (1024 * 1024 * 1024)) * 1.25)) : 3,
    purposeSummary,
    exactCapabilities: [
      ...(MODEL_CATEGORIES[detectedCat]?.useCases || [purposeSummary]),
      `مخزن منبع: ${rawId} (${downloads.toLocaleString('en-US')} دانلود)`,
    ],
    detailedDescription: readmeSummary
      ? `${readmeSummary} (مخزن: ${rawId} با ${ggufFiles.length} فایل GGUF)`
      : `${purposeSummary} این مخزن دارای ${ggufFiles.length} فایل GGUF در مخزن رسمی ${rawId} است.`,
    pros: [
      'دریافت مستقیم فایل وزن GGUF بدون واسطه و با لینک رسمی',
      `${ggufFiles.length} نسخه با کوانتایزیشن و کیفیت‌های متنوع`,
    ],
    cons: ['پیش از دانلود، میزان رم آزاد و فضای ذخیره‌سازی گوشی را کنترل کنید'],
    bestFor: MODEL_CATEGORIES[detectedCat]?.useCases.slice(0, 2) || ['اجرای آفلاین'],
    downloads,
    likes,
    lastModified: item.lastModified,
    architecture,
    contextLength,
    tags,
    ggufFiles,
  };
}

function extractNextLinkHeader(linkHeader: string | null): string | null {
  if (!linkHeader) return null;
  const match = linkHeader.match(/<([^>]+)>;\s*rel="next"/i);
  if (!match) return null;
  try {
    const parsed = new URL(match[1]);
    if (parsed.origin === 'https://huggingface.co' && parsed.pathname.startsWith('/api/models')) {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

export async function fetchHuggingFaceModelDetails(
  repoId: string,
  categoryHint: ModelCategory | 'all' = 'all'
): Promise<CatalogModel | null> {
  const safeParts = repoId
    .split('/')
    .map(p => p.trim())
    .filter(Boolean);
  if (safeParts.length !== 2) return null;
  const safePath = `${encodeURIComponent(safeParts[0])}/${encodeURIComponent(safeParts[1])}`;

  const [metaRes, treeRes, readmeRes] = await Promise.allSettled([
    fetch(`https://huggingface.co/api/models/${safePath}`),
    fetch(`https://huggingface.co/api/models/${safePath}/tree/main`),
    fetch(`https://huggingface.co/${safePath}/raw/main/README.md`),
  ]);

  if (metaRes.status !== 'fulfilled' || !metaRes.value.ok) {
    throw new Error('مخزن مدل در شبکه پیدا نشد یا دسترسی مسدود است.');
  }

  const meta = await metaRes.value.json();
  const treeSizes: Record<string, number> = {};

  if (treeRes.status === 'fulfilled' && treeRes.value.ok) {
    try {
      const treeList = await treeRes.value.json();
      if (Array.isArray(treeList)) {
        for (const entry of treeList) {
          if (typeof entry?.path === 'string') {
            const sz = entry.size || entry.lfs?.size;
            if (typeof sz === 'number' && sz > 0) {
              treeSizes[entry.path] = sz;
            }
          }
        }
      }
    } catch {
      // ignore tree size parse failures
    }
  }

  let readmeSummary: string | undefined;
  if (readmeRes.status === 'fulfilled' && readmeRes.value.ok) {
    try {
      const md = await readmeRes.value.text();
      readmeSummary = summarizeHuggingFaceReadme(md);
    } catch {
      // ignore README errors
    }
  }

  return buildRemoteCatalogModel(meta, 0, categoryHint, treeSizes, readmeSummary);
}

export async function fetchDynamicGgufCatalog(options: {
  query?: string;
  family?: string;
  category?: ModelCategory | 'all';
  sortBy?: CatalogSortOption;
  cursorUrl?: string | null;
  limit?: number;
}): Promise<DynamicCatalogResult> {
  const {
    query = '',
    family = '',
    category = 'all',
    sortBy = 'power',
    cursorUrl = null,
    limit = 10,
  } = options;

  const curated = filterLocalCatalog(
    [query, family].filter(Boolean).join(' '),
    category,
    sortBy
  );

  try {
    let endpoint = cursorUrl || '';
    if (!endpoint) {
      const categoryHint =
        category === 'image'
          ? 'diffusion'
          : category === 'audio'
          ? 'whisper'
          : category === 'coding'
          ? 'coder'
          : category === 'video'
          ? 'video'
          : category === 'music'
          ? 'music'
          : '';
      const searchTerm = [query.trim(), family.trim(), categoryHint].filter(Boolean).join(' ');
      const hfSort =
        sortBy === 'likes'
          ? 'likes'
          : sortBy === 'recent'
          ? 'lastModified'
          : 'downloads';

      const params = new URLSearchParams({
        filter: 'gguf',
        full: 'true',
        sort: hfSort,
        direction: '-1',
        limit: String(limit),
      });
      if (searchTerm) {
        params.set('search', searchTerm);
      }
      endpoint = `https://huggingface.co/api/models?${params.toString()}`;
    }

    const response = await fetch(endpoint);
    if (!response.ok) {
      throw new Error(`خطای دریافت فهرست مخزن (کد ${response.status})`);
    }

    const nextCursorUrl = extractNextLinkHeader(response.headers.get('link'));
    const data = await response.json();
    if (!Array.isArray(data)) {
      return { curated, remote: [], nextCursorUrl: null };
    }

    const remote = data
      .map((item: any, idx: number) => buildRemoteCatalogModel(item, idx, category))
      .filter((m): m is CatalogModel => m !== null);

    return {
      curated,
      remote,
      nextCursorUrl,
    };
  } catch (err: any) {
    return {
      curated,
      remote: [],
      nextCursorUrl: null,
      remoteError:
        err?.message || 'دریافت آنلاین مخازن GGUF ممکن نشد؛ فهرست پیشنهادی آفلاین نمایش داده می‌شود.',
    };
  }
}

export async function searchModelCatalog(
  query: string,
  category: ModelCategory | 'all' = 'all',
  sortBy: CatalogSortOption = 'power'
): Promise<CatalogModel[]> {
  const localMatches = filterLocalCatalog(query, category, sortBy);

  if (!query.trim()) {
    return localMatches;
  }

  const res = await fetchDynamicGgufCatalog({
    query,
    category,
    sortBy,
    limit: 12,
  });

  const seen = new Set(localMatches.map(m => m.modelName.toLowerCase()));
  const merged = [...localMatches, ...res.remote.filter(m => !seen.has(m.modelName.toLowerCase()))];
  return sortModels(merged, sortBy);
}

export function sortModels(models: CatalogModel[], sortBy: CatalogSortOption): CatalogModel[] {
  const copy = [...models];
  if (sortBy === 'lightest') {
    return copy.sort((a, b) => a.minRamGb - b.minRamGb || b.powerScore - a.powerScore);
  }
  if (sortBy === 'downloads') {
    return copy.sort((a, b) => (b.downloads || 0) - (a.downloads || 0));
  }
  if (sortBy === 'likes') {
    return copy.sort((a, b) => (b.likes || 0) - (a.likes || 0) || (b.downloads || 0) - (a.downloads || 0));
  }
  if (sortBy === 'recent') {
    return copy.sort((a, b) => {
      const tA = a.lastModified ? Date.parse(a.lastModified) : 0;
      const tB = b.lastModified ? Date.parse(b.lastModified) : 0;
      return tB - tA || b.powerScore - a.powerScore;
    });
  }
  return copy.sort((a, b) => b.powerScore - a.powerScore || a.powerRank - b.powerRank);
}

function filterLocalCatalog(
  query: string,
  category: ModelCategory | 'all',
  sortBy: CatalogSortOption
): CatalogModel[] {
  const byCategory =
    category === 'all'
      ? CURATED_MODEL_CATALOG
      : CURATED_MODEL_CATALOG.filter(m => m.category === category);

  const filtered = !query.trim()
    ? byCategory
    : byCategory.filter(m => {
        const q = query.toLowerCase();
        return (
          m.modelName.toLowerCase().includes(q) ||
          m.purposeSummary.toLowerCase().includes(q) ||
          m.detailedDescription.toLowerCase().includes(q) ||
          m.exactCapabilities.some(c => c.toLowerCase().includes(q)) ||
          m.tags.some(t => t.toLowerCase().includes(q))
        );
      });

  return sortModels(filtered, sortBy);
}
