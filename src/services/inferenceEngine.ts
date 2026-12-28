import type { Wllama, WllamaChatMessage } from '@wllama/wllama';
import { DownloadedModel, EngineSettings, ChatMessage } from '../types';
import { getAdapterForCategory, isTextLlmCategory } from './engineAdapters';
import { isAndroidNativeEngineAvailable, getNativeLlamaPlugin } from './nativeLlamaBridge';
import { verifyOpfsOrLocalGgufFile } from './modelStorage';

export class InferenceEngine {
  private activeModel: DownloadedModel | null = null;
  private isLoaded: boolean = false;
  private loadedBackend: 'android_jni' | 'web_wasm' | null = null;
  private currentAbortController: AbortController | null = null;
  private wllamaInstance: Wllama | null = null;
  private lastLoadError: string | null = null;
  private appliedContextSize: number = 4096;
  private appliedThreads: number = 4;
  private hasUserCustomizedSettings: boolean = false;

  private settings: EngineSettings = {
    contextSize: 4096,
    threads: 4,
    temperature: 0.7,
    topP: 0.9,
    repeatPenalty: 1.1,
    systemPrompt:
      'شما یک دستیار هوش مصنوعی دقیق، فارسی‌زبان و کاملاً آفلاین هستید که مستقیم روی دستگاه کاربر اجرا می‌شوید. پاسخ‌های خود را شفاف، مستند و کاربردی بنویسید.',
    useGpu: true,
  };

  constructor() {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('hoosh_offline_settings_v1');
      if (saved) {
        this.hasUserCustomizedSettings = true;
        try {
          this.settings = { ...this.settings, ...JSON.parse(saved) };
        } catch {
          // ignore invalid saved settings
        }
      }
    }
  }

  public applyHardwareAutoTuning(recommendedThreads: number, recommendedContextSize: number): void {
    if (this.hasUserCustomizedSettings) return;
    this.settings = {
      ...this.settings,
      threads: recommendedThreads,
      contextSize: recommendedContextSize,
    };
  }

  public getAppliedRuntimeInfo(): { contextSize: number; threads: number; backend: 'android_jni' | 'web_wasm' | null } {
    return {
      contextSize: this.appliedContextSize,
      threads: this.appliedThreads,
      backend: this.loadedBackend,
    };
  }

  public syncInitialModel(model: DownloadedModel | null): void {
    // Only mark loaded if the underlying runtime actually has a model loaded
    if (model && model.status === 'ready' && model.isLoaded && this.loadedBackend !== null) {
      this.activeModel = model;
      this.isLoaded = true;
    } else {
      this.activeModel = null;
      this.isLoaded = false;
    }
  }

  public getSettings(): EngineSettings {
    return { ...this.settings };
  }

  public updateSettings(newSettings: Partial<EngineSettings>): void {
    this.settings = { ...this.settings, ...newSettings };
    this.hasUserCustomizedSettings = true;
    if (typeof window !== 'undefined') {
      localStorage.setItem('hoosh_offline_settings_v1', JSON.stringify(this.settings));
    }
  }

  public getActiveModel(): DownloadedModel | null {
    return this.activeModel;
  }

  public isModelLoaded(): boolean {
    return this.isLoaded && this.loadedBackend !== null;
  }

  public getLoadedBackend(): 'android_jni' | 'web_wasm' | null {
    return this.loadedBackend;
  }

  public getLastLoadError(): string | null {
    return this.lastLoadError;
  }

  private async ensureWllama(): Promise<Wllama> {
    if (this.wllamaInstance) {
      return this.wllamaInstance;
    }
    const { Wllama: WllamaCtor, LoggerWithoutDebug } = await import('@wllama/wllama');
    const base =
      typeof window !== 'undefined' ? window.location.origin : '';
    const localWasmUrl = `${base}/wllama/wllama.wasm`;

    const instance = new WllamaCtor(
      {
        default: localWasmUrl,
        'single-thread/wllama.wasm': localWasmUrl,
      },
      {
        allowOffline: true,
        suppressNativeLog: true,
        logger: LoggerWithoutDebug,
      }
    );
    instance.setCompat(null);
    this.wllamaInstance = instance;
    return instance;
  }

  public async loadModel(model: DownloadedModel): Promise<boolean> {
    this.lastLoadError = null;

    if (model.status !== 'ready' || model.progress < 100) {
      throw new Error('فایل مدل هنوز به طور کامل دانلود نشده یا ناقص است.');
    }
    if (!model.fileSize || model.fileSize <= 0) {
      throw new Error('حجم فایل انتخاب‌شده نامعتبر است و امکان بارگذاری وجود ندارد.');
    }

    // Check whether this model category has a genuine runtime implementation
    const adapter = getAdapterForCategory(model.category);
    if (!isTextLlmCategory(model.category) || !adapter.implemented) {
      throw new Error(adapter.statusMessage);
    }

    if (!/\.gguf$/i.test(model.filename)) {
      throw new Error(
        'موتور آفلاین فعلی فقط فایل‌های وزن واقعی با فرمت استاندارد GGUF را اجرا می‌کند.'
      );
    }

    // Unload any previously loaded model cleanly to reclaim RAM
    if (this.isLoaded || this.activeModel || this.loadedBackend) {
      await this.unloadModel();
    }

    try {
      // 1. Check real device memory before allocating model + KV cache and step down context if RAM is tight
      const fileGb = model.fileSize / (1024 * 1024 * 1024);
      let targetContextSize = this.settings.contextSize;
      const kvOverheadFor = (ctx: number) => (ctx / 4096) * 0.45;
      let estimatedNeededGb = fileGb * 0.95 + kvOverheadFor(targetContextSize) + 0.32;

      if (isAndroidNativeEngineAvailable()) {
        const plugin = getNativeLlamaPlugin();
        const sysRes = await plugin.getSystemResources().catch(() => null);
        if (sysRes && sysRes.availableRamBytes > 0) {
          const freeRamGb = sysRes.availableRamBytes / (1024 * 1024 * 1024);
          if (sysRes.lowMemory || freeRamGb < 0.35) {
            throw new Error(
              'وضعیت هشدار کمبود رم در اندروید فعال است. برای جلوگیری از کرش برنامه، ابتدا اپلیکیشن‌های پس‌زمینه را ببندید.'
            );
          }
          if (estimatedNeededGb > freeRamGb && targetContextSize > 2048) {
            targetContextSize = 2048;
            estimatedNeededGb = fileGb * 0.95 + kvOverheadFor(targetContextSize) + 0.32;
          }
          if (fileGb * 0.85 + 0.32 > freeRamGb) {
            throw new Error(
              `پیشگیری از کرش کمبود حافظه (OOM): این مدل به حداقل ${(fileGb * 0.85 + 0.32).toFixed(
                1
              )} گیگابایت رم آزاد نیاز دارد، در حالی که رم آزاد فعلی گوشی ${freeRamGb.toFixed(
                1
              )} گیگابایت است. نسخه کوانتایز سبک‌تر (Q2_K/Q3_K) یا مدل کوچک‌تر انتخاب کنید.`
            );
          }
        }
      } else {
        const nav = typeof navigator !== 'undefined' ? (navigator as any) : null;
        const deviceRamGb = nav && typeof nav.deviceMemory === 'number' ? nav.deviceMemory : null;
        if (deviceRamGb && estimatedNeededGb > deviceRamGb * 1.45) {
          throw new Error(
            `خطای کمبود حافظه مرورگر: این مدل حدود ${estimatedNeededGb.toFixed(
              1
            )} گیگابایت رم نیاز دارد اما رم گزارش‌شده دستگاه ${deviceRamGb} گیگابایت است. برای فایل‌های بزرگ‌تر از نسخه اپلیکیشن اندروید یا کوانتایز سبک‌تر استفاده کنید.`
          );
        }
      }

      // 2. Verify real file existence and GGUF magic header
      const check = await verifyOpfsOrLocalGgufFile(model);
      if (!check.ok) {
        throw new Error(check.reason || 'بررسی سلامت فایل GGUF ناموفق بود.');
      }

      // 3. Load into Android llama.cpp JNI or WebAssembly runtime
      if (isAndroidNativeEngineAvailable()) {
        const plugin = getNativeLlamaPlugin();
        const res = await plugin.loadModel({
          filePath: model.filePath,
          contextSize: targetContextSize,
          threads: this.settings.threads,
          useGpu: this.settings.useGpu,
        });
        if (!res?.loaded) {
          throw new Error('موتور بومی llama.cpp نتوانست فایل مدل را در حافظه بارگذاری کند.');
        }
        this.appliedContextSize = res.nCtx || targetContextSize;
        this.appliedThreads = res.appliedThreads || this.settings.threads;
        this.loadedBackend = 'android_jni';
        this.activeModel = { ...model, isActive: true, isLoaded: true, runtimeBackend: 'android_jni' };
        this.isLoaded = true;
        return true;
      }

      // Web browser runtime via @wllama/wllama WebAssembly
      const blob = check.blob;
      if (!blob) {
        throw new Error(
          'در نسخه وب، دسترسی مستقیم به فایل مدل ممکن نیست. لطفاً فایل GGUF را دوباره دانلود یا از حافظه انتخاب کنید.'
        );
      }

      // WebAssembly 32-bit address space cannot map > ~1.8 GB models safely in browser memory
      if (blob.size > 1.85 * 1024 * 1024 * 1024) {
        throw new Error(
          `این مدل (${model.fileSizeFormatted}) از محدودیت حافظه WebAssembly مرورگر (حداکثر ~۱.۸ گیگابایت) بزرگ‌تر است. برای اجرای مدل‌های سنگین‌تر از فایل نصبی APK اندروید (موتور بومی arm64) استفاده کنید یا در وب یک مدل سبک (مثلاً Qwen 0.5B یا 1.5B با حجم زیر ۱.۵ گیگابایت) انتخاب نمایید.`
        );
      }

      const wllama = await this.ensureWllama();
      if (wllama.isModelLoaded()) {
        await wllama.exit().catch(() => {});
      }

      const appliedWebCtx = Math.min(targetContextSize, 4096);
      await wllama.loadModel([blob], {
        n_ctx: appliedWebCtx,
        n_threads: 1,
        flash_attn: false,
      });

      this.appliedContextSize = appliedWebCtx;
      this.appliedThreads = 1;
      this.loadedBackend = 'web_wasm';
      this.activeModel = { ...model, isActive: true, isLoaded: true, runtimeBackend: 'web_wasm' };
      this.isLoaded = true;
      return true;
    } catch (err: any) {
      this.activeModel = null;
      this.isLoaded = false;
      this.loadedBackend = null;
      const errMsg = err?.message || 'خطا در بارگذاری مدل GGUF در حافظه.';
      this.lastLoadError = errMsg;
      throw new Error(errMsg);
    }
  }

  public async unloadModel(): Promise<void> {
    if (this.currentAbortController) {
      this.currentAbortController.abort();
      this.currentAbortController = null;
    }
    try {
      if (this.loadedBackend === 'android_jni' && isAndroidNativeEngineAvailable()) {
        await getNativeLlamaPlugin().unloadModel().catch(() => {});
      } else if (this.wllamaInstance && this.wllamaInstance.isModelLoaded()) {
        await this.wllamaInstance.exit().catch(() => {});
      }
    } finally {
      this.activeModel = null;
      this.isLoaded = false;
      this.loadedBackend = null;
    }
  }

  public stopGeneration(): void {
    if (this.currentAbortController) {
      this.currentAbortController.abort();
      this.currentAbortController = null;
    }
    if (this.loadedBackend === 'android_jni' && isAndroidNativeEngineAvailable()) {
      getNativeLlamaPlugin().stopGeneration().catch(() => {});
    }
  }

  public async *generateResponseStream(
    messages: ChatMessage[],
    onToken?: (token: string) => void
  ): AsyncGenerator<string, void, unknown> {
    if (!this.isLoaded || !this.activeModel || !this.loadedBackend) {
      throw new Error(
        'هیچ مدل GGUF در موتور واقعی بارگذاری نشده است. ابتدا یک مدل سازگار را دانلود، انتخاب و در رم بارگذاری کنید.'
      );
    }

    this.currentAbortController = new AbortController();
    const signal = this.currentAbortController.signal;

    const formattedMessages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [];
    if (this.settings.systemPrompt.trim()) {
      formattedMessages.push({
        role: 'system',
        content: this.settings.systemPrompt.trim(),
      });
    }
    for (const m of messages) {
      if (m.role === 'user' || m.role === 'assistant') {
        if (m.content.trim()) {
          formattedMessages.push({ role: m.role, content: m.content });
        }
      }
    }

    if (this.loadedBackend === 'android_jni' && isAndroidNativeEngineAvailable()) {
      const plugin = getNativeLlamaPlugin();
      const tokenQueue: string[] = [];
      let isFinished = false;
      let nativeError: Error | null = null;
      let notify: (() => void) | null = null;

      const wake = () => {
        if (notify) {
          const fn = notify;
          notify = null;
          fn();
        }
      };

      const tokenListener = await plugin.addListener('token', ev => {
        if (ev?.token) {
          tokenQueue.push(ev.token);
          wake();
        }
      });
      const doneListener = await plugin.addListener('generationDone', () => {
        isFinished = true;
        wake();
      });
      const errListener = await plugin.addListener('generationError', ev => {
        nativeError = new Error(ev?.message || 'خطای اجرای مدل در موتور بومی llama.cpp');
        isFinished = true;
        wake();
      });

      const genPromise = plugin
        .generateChat({
          messages: formattedMessages,
          maxTokens: 1024,
          temperature: this.settings.temperature,
          topP: this.settings.topP,
          repeatPenalty: this.settings.repeatPenalty,
        })
        .catch(err => {
          nativeError = new Error(err?.message || 'اجرای مدل در موتور بومی با خطا متوقف شد.');
          isFinished = true;
          wake();
        });

      try {
        while (!isFinished || tokenQueue.length > 0) {
          if (signal.aborted) {
            await plugin.stopGeneration().catch(() => {});
            break;
          }
          if (tokenQueue.length > 0) {
            const chunk = tokenQueue.shift()!;
            if (onToken) onToken(chunk);
            yield chunk;
          } else if (!isFinished) {
            await new Promise<void>(resolve => {
              notify = resolve;
            });
          }
        }
        await genPromise;
        if (nativeError) {
          throw nativeError;
        }
      } finally {
        await tokenListener.remove().catch(() => {});
        await doneListener.remove().catch(() => {});
        await errListener.remove().catch(() => {});
        if (this.currentAbortController?.signal === signal) {
          this.currentAbortController = null;
        }
      }
      return;
    }

    // WebAssembly (@wllama/wllama) real token streaming
    const wllama = await this.ensureWllama();
    if (!wllama.isModelLoaded()) {
      throw new Error('نشست WebAssembly مدل بسته شده است. لطفاً مدل را دوباره بارگذاری کنید.');
    }

    try {
      const stream = await wllama.createChatCompletion({
        messages: formattedMessages as WllamaChatMessage[],
        stream: true,
        abortSignal: signal,
        temperature: this.settings.temperature,
        top_p: this.settings.topP,
        penalty_repeat: this.settings.repeatPenalty,
        max_tokens: 1024,
      });

      let previousFull = '';
      for await (const chunk of stream) {
        if (signal.aborted) break;
        const choice = chunk.choices?.[0];
        const deltaText = choice?.delta?.content;
        const currentFull = (choice as any)?.message?.content as string | undefined;

        let piece = '';
        if (typeof deltaText === 'string' && deltaText.length > 0) {
          piece = deltaText;
          previousFull += deltaText;
        } else if (typeof currentFull === 'string' && currentFull.length > previousFull.length) {
          piece = currentFull.slice(previousFull.length);
          previousFull = currentFull;
        }

        if (piece) {
          if (onToken) onToken(piece);
          yield piece;
        }
      }
    } catch (err: any) {
      if (err?.name === 'AbortError' || err?.name === 'WllamaAbortError' || signal.aborted) {
        return;
      }
      throw new Error(err?.message || 'خطا در اجرای استنتاج آفلاین مدل GGUF.');
    } finally {
      if (this.currentAbortController?.signal === signal) {
        this.currentAbortController = null;
      }
    }
  }
}

export const engine = new InferenceEngine();
