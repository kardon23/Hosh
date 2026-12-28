import React, { useState, useRef, useEffect } from 'react';
import {
  Send,
  Square,
  AlertTriangle,
  Bot,
  User,
  Sliders,
  Image as ImageIcon,
  Mic,
  Cpu,
  Upload,
  RefreshCw,
  Plus,
  X,
  Check,
  Music,
  Film,
  Code2,
  Languages,
  PlayCircle,
  Paperclip,
  FileText,
  Volume2,
  Eye,
  PackageCheck,
} from 'lucide-react';
import {
  DownloadedModel,
  ChatMessage,
  ChatSession,
  EngineSettings,
  AudioStudioItem,
  GeneratedVideoItem,
  ModelCategory,
  ChatAttachment,
  EngineModalityId,
  EngineModelInstallRecord,
} from '../types';
import { MODEL_CATEGORIES, ALL_CATEGORY_IDS, formatBytes } from '../services/huggingface';
import { engine } from '../services/inferenceEngine';
import { getAdapterForCategory } from '../services/engineAdapters';
import {
  checkRuntimePermissions,
  requestPermissionById,
  canOpenNativeAppSettings,
  openNativeAppSettings,
  getAndroidSettingsGuideText,
  inspectDeviceHardware,
  DeviceHardwareReport,
} from '../services/deviceProvisioning';
import {
  loadEngineHubRecords,
  findReadyEngineModels,
} from '../services/engineHub';
import {
  pickAndroidChatAttachments,
  processWebSelectedFiles,
} from '../services/attachmentProcessor';
import {
  streamVisionChatResponse,
  transcribeOfflineAudioFile,
  startNativeMicRecording,
  stopNativeMicAndTranscribe,
  synthesizeOfflineSpeech,
  inspectLocalAudioClip,
} from '../services/multimodalEngine';
import { isAndroidMultimodalSupported } from '../services/nativeMultimodalBridge';
import { isAndroidNativeEngineAvailable } from '../services/nativeLlamaBridge';

interface ChatInterfaceProps {
  downloadedModels: DownloadedModel[];
  activeModel: DownloadedModel | null;
  activeSession: ChatSession;
  onUpdateSessionMessages: (sessionId: string, messages: ChatMessage[]) => void;
  showQuickModelPicker: boolean;
  onCloseQuickModelPicker: () => void;
  onOpenQuickModelPicker: () => void;
  onSelectAndLoadModel: (model: DownloadedModel) => Promise<void>;
  onUnloadModel: () => Promise<void>;
  onNavigateToInstalled: () => void;
  onNavigateToCatalog: () => void;
  onNavigateToEngines?: (engineId?: EngineModalityId) => void;
  onNavigateToMedia: () => void;
  onAddAudio: (item: AudioStudioItem) => void;
  onAddVideo?: (item: GeneratedVideoItem) => void;
}

export const ChatInterface: React.FC<ChatInterfaceProps> = ({
  downloadedModels,
  activeModel,
  activeSession,
  onUpdateSessionMessages,
  showQuickModelPicker,
  onCloseQuickModelPicker,
  onOpenQuickModelPicker,
  onSelectAndLoadModel,
  onUnloadModel,
  onNavigateToInstalled,
  onNavigateToCatalog,
  onNavigateToEngines,
  onNavigateToMedia,
  onAddAudio,
}) => {
  const readyModels = downloadedModels.filter(m => m.status === 'ready');
  const [isSwitchingModel, setIsSwitchingModel] = useState(false);

  const [inputMessage, setInputMessage] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [settings, setSettings] = useState<EngineSettings>(engine.getSettings());
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Independent Engine Hub state (Vision, Whisper STT, Persian TTS)
  const [hubRecords, setHubRecords] = useState<Record<string, EngineModelInstallRecord>>(() =>
    loadEngineHubRecords()
  );
  const [selectedVisionSpecId, setSelectedVisionSpecId] = useState<string>('');
  const [selectedSttSpecId, setSelectedSttSpecId] = useState<string>('');
  const [selectedTtsSpecId, setSelectedTtsSpecId] = useState<string>('');

  // Attachments & Voice Input state
  const [pendingAttachments, setPendingAttachments] = useState<ChatAttachment[]>([]);
  const [replacingAttachmentId, setReplacingAttachmentId] = useState<string | null>(null);
  const [rejectedAlerts, setRejectedAlerts] = useState<Array<{ name: string; reason: string }>>([]);
  const [isPickingAttachment, setIsPickingAttachment] = useState(false);
  const webAttachmentInputRef = useRef<HTMLInputElement>(null);

  // Voice & TTS state
  const [sttStatus, setSttStatus] = useState<string | null>(null);
  const [isRecordingMic, setIsRecordingMic] = useState(false);
  const [isTranscribingMic, setIsTranscribingMic] = useState(false);
  const [synthesizingMsgId, setSynthesizingMsgId] = useState<string | null>(null);
  const [missingEnginePrompt, setMissingEnginePrompt] = useState<{
    engineId: EngineModalityId;
    message: string;
  } | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioFileRef = useRef<HTMLInputElement>(null);

  const [modelErrorBanner, setModelErrorBanner] = useState<string | null>(null);
  const [lowMemoryBanner, setLowMemoryBanner] = useState<string | null>(null);
  const [liveStats, setLiveStats] = useState<{ tokens: number; tps: number } | null>(null);
  const [deviceHw, setDeviceHw] = useState<DeviceHardwareReport | null>(null);
  const [showMicRationale, setShowMicRationale] = useState<boolean>(false);
  const [micPermPermanentlyDenied, setMicPermPermanentlyDenied] = useState<boolean>(false);
  const messages = activeSession.messages;

  const readyVisionSpecs = findReadyEngineModels('ocr_vision', hubRecords);
  const readySttSpecs = findReadyEngineModels('stt_whisper', hubRecords);
  const readyTtsSpecs = findReadyEngineModels('tts_neural', hubRecords);

  // Keep selected spec IDs valid whenever hubRecords updates
  useEffect(() => {
    if (!selectedVisionSpecId || !readyVisionSpecs.some(s => s.id === selectedVisionSpecId)) {
      setSelectedVisionSpecId(readyVisionSpecs[0]?.id || '');
    }
    if (!selectedSttSpecId || !readySttSpecs.some(s => s.id === selectedSttSpecId)) {
      setSelectedSttSpecId(readySttSpecs[0]?.id || '');
    }
    if (!selectedTtsSpecId || !readyTtsSpecs.some(s => s.id === selectedTtsSpecId)) {
      setSelectedTtsSpecId(readyTtsSpecs[0]?.id || '');
    }
  }, [hubRecords]);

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
        setSettings(engine.getSettings());
      })
      .catch(() => {});

    const handleLowMemory = (evt: Event) => {
      const detail = (evt as CustomEvent<{ critical?: boolean; level?: number }>)?.detail;
      engine.stopGeneration();
      setIsGenerating(false);
      setLiveStats(null);
      setLowMemoryBanner(
        detail?.critical
          ? 'هشدار کمبود شدید حافظه رم در اندروید: تولید پاسخ متوقف شد تا از بسته شدن ناگهانی برنامه جلوگیری شود.'
          : 'حافظه رم گوشی تحت فشار است؛ در صورت کندی می‌توانید مدل را تخلیه یا حافظه گفتگو را کاهش دهید.'
      );
    };

    window.addEventListener('hooshLowMemory', handleLowMemory);
    return () => {
      window.removeEventListener('hooshLowMemory', handleLowMemory);
    };
  }, []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isGenerating]);

  const handleModelPick = async (model: DownloadedModel | null) => {
    setIsSwitchingModel(true);
    setModelErrorBanner(null);
    setLowMemoryBanner(null);
    try {
      if (!model) {
        await onUnloadModel();
      } else {
        await onSelectAndLoadModel(model);
      }
      setSettings(engine.getSettings());
      inspectDeviceHardware().then(setDeviceHw).catch(() => {});
      onCloseQuickModelPicker();
    } catch (err: any) {
      setModelErrorBanner(err?.message || 'خطا در بارگذاری مدل در حافظه گوشی.');
      onCloseQuickModelPicker();
    } finally {
      setIsSwitchingModel(false);
    }
  };

  // === ATTACHMENTS PICKER ===
  const mergePickedAttachments = (
    added: ChatAttachment[],
    rejected: Array<{ name: string; reason: string }>,
    replaceId: string | null
  ) => {
    if (rejected.length > 0) {
      setRejectedAlerts(rejected);
    }
    if (added.length === 0) return;

    setPendingAttachments(prev => {
      if (replaceId) {
        const replacement = added[0];
        const next = prev.map(att => (att.id === replaceId ? replacement : att));
        if (added.length > 1) {
          return [...next, ...added.slice(1)];
        }
        return next;
      }
      return [...prev, ...added];
    });
  };

  const handleTriggerAttach = async (replaceId: string | null = null) => {
    setModelErrorBanner(null);
    setMissingEnginePrompt(null);
    setRejectedAlerts([]);
    setReplacingAttachmentId(replaceId);

    if (isAndroidMultimodalSupported()) {
      setIsPickingAttachment(true);
      try {
        const res = await pickAndroidChatAttachments('all');
        mergePickedAttachments(res.attachments, res.rejected, replaceId);
      } catch (err: any) {
        if (!String(err?.message || '').includes('CANCELLED')) {
          setModelErrorBanner(err?.message || 'انتخاب فایل از حافظه گوشی ناموفق بود.');
        }
      } finally {
        setIsPickingAttachment(false);
        setReplacingAttachmentId(null);
      }
      return;
    }

    webAttachmentInputRef.current?.click();
  };

  const handleWebAttachmentSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) {
      setReplacingAttachmentId(null);
      return;
    }
    setIsPickingAttachment(true);
    try {
      const res = await processWebSelectedFiles(files);
      mergePickedAttachments(res.attachments, res.rejected, replacingAttachmentId);
    } catch (err: any) {
      setModelErrorBanner(err?.message || 'پردازش فایل انتخاب‌شده ناموفق بود.');
    } finally {
      setIsPickingAttachment(false);
      setReplacingAttachmentId(null);
      if (webAttachmentInputRef.current) webAttachmentInputRef.current.value = '';
    }
  };

  const removePendingAttachment = (id: string) => {
    setPendingAttachments(prev => {
      const target = prev.find(a => a.id === id);
      if (target?.previewUrl?.startsWith('blob:')) {
        URL.revokeObjectURL(target.previewUrl);
      }
      return prev.filter(a => a.id !== id);
    });
  };

  // === SEND CHAT WITH STRICT MODALITY ROUTING ===
  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if ((!inputMessage.trim() && pendingAttachments.length === 0) || isGenerating) return;

    setModelErrorBanner(null);
    setMissingEnginePrompt(null);

    const attached = [...pendingAttachments];
    const imageAtts = attached.filter(a => a.kind === 'image');
    const audioAtts = attached.filter(a => a.kind === 'audio');
    const videoAtts = attached.filter(a => a.kind === 'video');
    const docAtts = attached.filter(a => a.kind === 'pdf' || a.kind === 'docx' || a.kind === 'text');

    // 1. Strict guard: NEVER route images to a text-only LLM
    if (imageAtts.length > 0) {
      const visionRec = selectedVisionSpecId ? hubRecords[selectedVisionSpecId] : undefined;
      if (!visionRec || visionRec.status !== 'ready') {
        setMissingEnginePrompt({
          engineId: 'ocr_vision',
          message:
            'تحلیل تصویر نیازمند نصب موتور بینایی واقعی (مانند SmolVLM یا Qwen2.5-VL + mmproj) در مرکز موتورها است. مدل‌های متنی برای تحلیل عکس استفاده نمی‌شوند.',
        });
        return;
      }
      if (!isAndroidNativeEngineAvailable()) {
        setModelErrorBanner('اجرای موتور بینایی چندرسانه‌ای (libmtmd) روی APK اندروید فعال است.');
        return;
      }
      const missingNativePath = imageAtts.some(a => !a.filePath);
      if (missingNativePath) {
        setModelErrorBanner('مسیر فایل تصویر در حافظه داخلی پیدا نشد؛ لطفاً عکس را مجدداً انتخاب کنید.');
        return;
      }
    }

    // 2. Guard for Audio attachments -> Require Whisper STT
    const whisperRec = selectedSttSpecId ? hubRecords[selectedSttSpecId] : undefined;
    if (audioAtts.length > 0 && (!whisperRec || whisperRec.status !== 'ready')) {
      setMissingEnginePrompt({
        engineId: 'stt_whisper',
        message:
          'برای تحلیل و تبدیل فایل صوتی پیوست‌شده به متن، ابتدا بسته Whisper STT را از مرکز موتورها نصب کنید.',
      });
      return;
    }

    // 3. Guard for pure text/document chat -> Require loaded LLM
    if (imageAtts.length === 0 && audioAtts.length === 0 && videoAtts.length === 0) {
      if (!activeModel || !engine.isModelLoaded()) {
        setModelErrorBanner('برای گفتگو یا تحلیل اسناد متنی/PDF/DOCX، ابتدا یک مدل متنی GGUF را انتخاب و لود کنید.');
        return;
      }
    }

    // Transcribe audio attachments via Whisper before composing LLM prompt
    let processedAttachments = [...attached];
    if (audioAtts.length > 0 && whisperRec?.status === 'ready') {
      if (!isAndroidMultimodalSupported()) {
        setModelErrorBanner('تبدیل آفلاین فایل صوتی با Whisper روی نسخه اندروید اجرا می‌شود.');
        return;
      }
      setIsGenerating(true);
      try {
        const nextList: ChatAttachment[] = [];
        for (const att of processedAttachments) {
          if (att.kind === 'audio' && att.filePath && !att.transcript) {
            setSttStatus(`در حال تبدیل ویس «${att.name}» به متن با Whisper...`);
            const sttRes = await transcribeOfflineAudioFile({
              whisperRecord: whisperRec,
              audioPath: att.filePath,
              language: 'fa',
              threads: settings.threads,
              title: att.name,
              audioUrlForLibrary: att.previewUrl,
            });
            onAddAudio(sttRes);
            nextList.push({ ...att, transcript: sttRes.text });
          } else {
            nextList.push(att);
          }
        }
        processedAttachments = nextList;
        setSttStatus(null);
      } catch (err: any) {
        setSttStatus(null);
        setIsGenerating(false);
        setModelErrorBanner(err?.message || 'تبدیل فایل صوتی با خطا مواجه شد.');
        return;
      }
    }

    const userVisibleText =
      inputMessage.trim() ||
      (imageAtts.length > 0
        ? 'لطفاً این تصویر را با دقت تحلیل و متن یا جزئیات مهم آن را شرح بده.'
        : audioAtts.length > 0
        ? 'متن پیاده‌شده از فایل صوتی:'
        : docAtts.length > 0
        ? 'لطفاً محتوای فایل‌های پیوست‌شده را تحلیل و خلاصه کن.'
        : 'فایل پیوست‌شده ارسال شد.');

    // Build augmented prompt for inference engine (keeping userMsg.content clean for UI)
    const contextSections: string[] = [];
    for (const d of docAtts) {
      if (d.extractedText?.trim()) {
        const clipped = d.extractedText.trim().slice(0, 6500);
        contextSections.push(`[محتوای فایل پیوست‌شده «${d.name}»]\n${clipped}`);
      }
    }
    for (const a of processedAttachments.filter(x => x.kind === 'audio')) {
      if (a.transcript?.trim()) {
        contextSections.push(`[متن استخراج‌شده توسط Whisper از «${a.name}»]\n${a.transcript.trim()}`);
      }
    }

    const effectivePromptText =
      contextSections.length > 0
        ? `${userVisibleText}\n\n${contextSections.join('\n\n')}`
        : userVisibleText;

    const userMsg: ChatMessage = {
      id: Date.now().toString(),
      role: 'user',
      content: userVisibleText,
      timestamp: Date.now(),
      attachments: processedAttachments.length > 0 ? processedAttachments : undefined,
    };

    let currentMsgs = [...messages, userMsg];
    onUpdateSessionMessages(activeSession.id, currentMsgs);
    setInputMessage('');
    setPendingAttachments([]);
    setIsGenerating(true);

    // If user only attached video without text LLM loaded, report honestly without fake video analysis
    if (videoAtts.length > 0 && imageAtts.length === 0 && !engine.isModelLoaded()) {
      const honestMsg: ChatMessage = {
        id: (Date.now() + 1).toString(),
        role: 'assistant',
        content:
          'فایل ویدیویی برای نمایش در گفتگو پیوست شد. تحلیل مستقیم فریم‌های ویدیو بدون مدل بینایی یا متنی بارگذاری‌شده انجام نمی‌شود (هیچ تحلیل ساختگی تولید نشد).',
        timestamp: Date.now(),
        modelUsed: 'گزارش صادقانه سیستم',
      };
      onUpdateSessionMessages(activeSession.id, [...currentMsgs, honestMsg]);
      setIsGenerating(false);
      return;
    }

    // If user attached ONLY audio and has NO text LLM loaded, return the real Whisper transcript directly
    if (
      audioAtts.length > 0 &&
      imageAtts.length === 0 &&
      docAtts.length === 0 &&
      (!activeModel || !engine.isModelLoaded())
    ) {
      const transcripts = processedAttachments
        .filter(a => a.kind === 'audio')
        .map(a => `• ${a.name}:\n${a.transcript || '(کلامی تشخیص داده نشد)'}`)
        .join('\n\n');
      const whisperReply: ChatMessage = {
        id: (Date.now() + 1).toString(),
        role: 'assistant',
        content: `متن استخراج‌شده توسط موتور آفلاین Whisper:\n\n${transcripts}`,
        timestamp: Date.now(),
        modelUsed: whisperRec?.specId || 'Whisper ONNX',
      };
      onUpdateSessionMessages(activeSession.id, [...currentMsgs, whisperReply]);
      setIsGenerating(false);
      return;
    }

    const usedModelLabel =
      imageAtts.length > 0
        ? readyVisionSpecs.find(s => s.id === selectedVisionSpecId)?.name || 'مدل بینایی VLM'
        : activeModel?.name || 'مدل متنی GGUF';

    const assistantMsgId = (Date.now() + 1).toString();
    const assistantMsg: ChatMessage = {
      id: assistantMsgId,
      role: 'assistant',
      content: '',
      timestamp: Date.now(),
      modelUsed: usedModelLabel,
    };

    currentMsgs = [...currentMsgs, assistantMsg];
    onUpdateSessionMessages(activeSession.id, currentMsgs);

    try {
      const startTime = performance.now();
      let lastStatUpdate = startTime;
      let tokenCount = 0;
      setLiveStats({ tokens: 0, tps: 0 });

      const onToken = (token: string) => {
        tokenCount++;
        const now = performance.now();
        if (now - lastStatUpdate >= 160 || tokenCount === 1) {
          lastStatUpdate = now;
          const elapsedSec = Math.max(0.15, (now - startTime) / 1000);
          setLiveStats({
            tokens: tokenCount,
            tps: Math.round((tokenCount / elapsedSec) * 10) / 10,
          });
        }
        currentMsgs = currentMsgs.map(msg =>
          msg.id === assistantMsgId ? { ...msg, content: msg.content + token } : msg
        );
        onUpdateSessionMessages(activeSession.id, currentMsgs);
      };

      if (imageAtts.length > 0) {
        const visionRec = hubRecords[selectedVisionSpecId];
        const imagePaths = imageAtts.map(a => a.filePath!).filter(Boolean);
        const promptHistory = currentMsgs.slice(0, -1).map((m, idx, arr) => ({
          role: m.role,
          content: idx === arr.length - 1 ? effectivePromptText : m.content,
        }));
        for await (const tok of streamVisionChatResponse({
          visionRecord: visionRec,
          messages: promptHistory,
          imagePaths,
          threads: settings.threads,
        })) {
          onToken(tok);
        }
      } else {
        const llmMessages = currentMsgs.slice(0, -1).map((m, idx, arr) => ({
          ...m,
          content: idx === arr.length - 1 ? effectivePromptText : m.content,
        }));
        for await (const _chunk of engine.generateResponseStream(llmMessages, onToken)) {
          // streamed
        }
      }

      const duration = Math.max(0.1, (performance.now() - startTime) / 1000);
      const tps = Math.round((tokenCount / duration) * 10) / 10;

      currentMsgs = currentMsgs.map(msg =>
        msg.id === assistantMsgId ? { ...msg, tokensPerSec: tps } : msg
      );
      onUpdateSessionMessages(activeSession.id, currentMsgs);
    } catch (err: any) {
      currentMsgs = currentMsgs.map(msg =>
        msg.id === assistantMsgId
          ? { ...msg, content: `${msg.content}\n\nخطا: ${err?.message || 'اجرای ناموفق'}` }
          : msg
      );
      onUpdateSessionMessages(activeSession.id, currentMsgs);
    } finally {
      setLiveStats(null);
      setIsGenerating(false);
    }
  };

  const stopGeneration = () => {
    engine.stopGeneration();
    setIsGenerating(false);
  };

  const handleSaveSettings = (e: React.FormEvent) => {
    e.preventDefault();
    engine.updateSettings(settings);
    setShowSettings(false);
  };

  // === VOICE INPUT IN CHAT COMPOSER (Native Whisper STT + Web fallback recorder) ===
  const startActualMicRecording = async () => {
    setShowMicRationale(false);
    setMicPermPermanentlyDenied(false);
    setMissingEnginePrompt(null);
    const whisperRec = selectedSttSpecId ? hubRecords[selectedSttSpecId] : undefined;

    if (isAndroidMultimodalSupported() && whisperRec?.status === 'ready') {
      try {
        await startNativeMicRecording();
        setIsRecordingMic(true);
        setSttStatus('در حال ضبط صدا برای تبدیل آفلاین به متن (Whisper)...');
      } catch (err: any) {
        setSttStatus(err?.message || 'شروع ضبط میکروفون ناموفق بود.');
      }
      return;
    }

    // Legacy fallback recording when model is audio category on web
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const chunks: BlobPart[] = [];
      const recorder = new MediaRecorder(stream);
      recorder.ondataavailable = e => {
        if (e.data.size > 0) chunks.push(e.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach(t => t.stop());
        const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
        const inspected = await inspectLocalAudioClip({
          blob,
          title: 'صدای ضبط‌شده با میکروفون',
          voiceLabel: 'ضبط مستقیم میکروفون گوشی',
          modelUsed: activeModel?.name || 'ضبط گوشی',
        });
        onAddAudio(inspected);
        setSttStatus('فایل صوتی در مدیا پلیر ذخیره شد (تبدیل گفتار به متن Whisper روی APK اندروید فعال است).');
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecordingMic(true);
      setSttStatus('در حال ضبط صدا از میکروفون...');
    } catch {
      const perms = await checkRuntimePermissions();
      const micPerm = perms.find(p => p.id === 'microphone');
      if (micPerm?.status === 'permanently_denied') {
        setMicPermPermanentlyDenied(true);
        setSttStatus(getAndroidSettingsGuideText());
      } else {
        setSttStatus('دسترسی میکروفون داده نشد؛ هر زمان مایل بودید می‌توانید دوباره اجازه دهید.');
      }
    }
  };

  const handleToggleMicRecord = async () => {
    setMissingEnginePrompt(null);
    const whisperRec = selectedSttSpecId ? hubRecords[selectedSttSpecId] : undefined;

    if (isRecordingMic) {
      setIsRecordingMic(false);
      if (isAndroidMultimodalSupported() && whisperRec?.status === 'ready') {
        setIsTranscribingMic(true);
        setSttStatus('در حال تشخیص گفتار با موتور آفلاین Whisper...');
        try {
          const res = await stopNativeMicAndTranscribe({
            whisperRecord: whisperRec,
            language: 'fa',
            threads: settings.threads,
          });
          onAddAudio(res);
          if (res.text?.trim()) {
            setInputMessage(prev => (prev.trim() ? `${prev.trim()} ${res.text.trim()}` : res.text.trim()));
            setSttStatus(null);
          } else {
            setSttStatus('گفتاری در صدا تشخیص داده نشد.');
          }
        } catch (err: any) {
          setSttStatus(err?.message || 'خطا در تبدیل گفتار به متن.');
        } finally {
          setIsTranscribingMic(false);
        }
        return;
      }
      if (mediaRecorderRef.current) {
        mediaRecorderRef.current.stop();
        return;
      }
    }

    if (!whisperRec || whisperRec.status !== 'ready') {
      setMissingEnginePrompt({
        engineId: 'stt_whisper',
        message:
          'برای تایپ صوتی آفلاین، ابتدا بسته Whisper (tiny یا base) را از مرکز موتورها دانلود کنید.',
      });
      return;
    }

    const perms = await checkRuntimePermissions();
    const micPerm = perms.find(p => p.id === 'microphone');
    if (micPerm?.status === 'granted') {
      await startActualMicRecording();
      return;
    }
    if (micPerm?.status === 'permanently_denied') {
      setMicPermPermanentlyDenied(true);
      setSttStatus(getAndroidSettingsGuideText());
      return;
    }
    setShowMicRationale(true);
  };

  // === OFFLINE TTS PLAYBACK ON ASSISTANT MESSAGE ===
  const handleSpeakMessage = async (msg: ChatMessage) => {
    if (!msg.content.trim() || synthesizingMsgId) return;
    setMissingEnginePrompt(null);
    const ttsRec = selectedTtsSpecId ? hubRecords[selectedTtsSpecId] : undefined;
    if (!ttsRec || ttsRec.status !== 'ready') {
      setMissingEnginePrompt({
        engineId: 'tts_neural',
        message:
          'برای روخوانی پاسخ‌ها با صدای فارسی یا انگلیسی، ابتدا بسته Piper Persian TTS را از مرکز موتورها دانلود کنید.',
      });
      return;
    }
    if (!isAndroidMultimodalSupported()) {
      setModelErrorBanner('تولید گفتار عصبی آفلاین (sherpa-onnx Piper VITS) روی نسخه اندروید اجرا می‌شود.');
      return;
    }

    setSynthesizingMsgId(msg.id);
    try {
      const audioItem = await synthesizeOfflineSpeech({
        ttsRecord: ttsRec,
        text: msg.content,
        speed: 1.0,
        threads: 2,
      });
      onAddAudio(audioItem);
      const updatedMsgs = messages.map(m =>
        m.id === msg.id
          ? {
              ...m,
              ttsAudioUrl: audioItem.audioUrl,
              ttsModelUsed: audioItem.modelUsed,
            }
          : m
      );
      onUpdateSessionMessages(activeSession.id, updatedMsgs);
    } catch (err: any) {
      setModelErrorBanner(err?.message || 'تولید گفتار ناموفق بود.');
    } finally {
      setSynthesizingMsgId(null);
    }
  };

  const handleAudioTranscribeFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeModel) return;
    setSttStatus(`در حال بررسی فایل صوتی «${file.name}»...`);

    try {
      const inspected = await inspectLocalAudioClip({
        blob: file,
        title: file.name,
        voiceLabel: 'فایل صوتی محلی گوشی',
        modelUsed: activeModel.name,
      });
      onAddAudio(inspected);
      setSttStatus(null);
    } catch {
      setSttStatus('خواندن فایل صوتی ناموفق بود.');
    } finally {
      if (audioFileRef.current) audioFileRef.current.value = '';
    }
  };

  const currentCategory: ModelCategory = activeModel?.category || 'general';
  const adapterStatus = getAdapterForCategory(currentCategory);
  const hasAnyReadyVision = readyVisionSpecs.length > 0;
  const hasAnyReadyStt = readySttSpecs.length > 0;
  const hasLoadedLlm = Boolean(activeModel && engine.isModelLoaded());
  const canUseChatWorkspace =
    hasLoadedLlm || hasAnyReadyVision || hasAnyReadyStt || messages.length > 0;
  const isTextChatCategory = !activeModel || adapterStatus.id === 'llm_text';
  const runtimeInfo = engine.getAppliedRuntimeInfo();

  const quickSamples =
    currentCategory === 'coding'
      ? [
          'یک تابع پایتون برای مرتب‌سازی لیست بنویس',
          'کوئری SQL برای گرفتن آخرین کاربران بنویس',
          'تفاوت let و const در جاوااسکریپت چیست؟',
        ]
      : currentCategory === 'translation'
      ? [
          'این متن را رسمی‌تر و ویراستاری کن',
          'متن زیر را خلاصه کن: هوش مصنوعی آفلاین روی گوشی بدون نیاز به اینترنت کار می‌کند.',
          'راهنمای ترجمه اصطلاحات فناوری',
        ]
      : [
          'سلام، چطور می‌تونی بهم کمک کنی؟',
          '۲۵ * ۱۴ + ۱۲۰ چقدر می‌شود؟',
          'یک ایده برنامه موبایلی کاربردی پیشنهاد بده',
        ];

  return (
    <div className="flex-1 flex flex-col h-full bg-slate-50 dark:bg-slate-950 overflow-hidden relative">
      {/* Hidden Web Multi-File Input */}
      <input
        ref={webAttachmentInputRef}
        type="file"
        multiple
        accept="image/*,audio/*,video/*,.pdf,.docx,.txt,.md,.csv,.json,.xml,.py,.ts,.tsx,.js,.jsx,.cpp,.java,.kt"
        onChange={handleWebAttachmentSelected}
        className="hidden"
      />

      {modelErrorBanner && (
        <div className="mx-3.5 mt-3 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{modelErrorBanner}</span>
          </div>
          <button onClick={() => setModelErrorBanner(null)} className="p-1">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {missingEnginePrompt && (
        <div className="mx-3.5 mt-2 p-3 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 text-indigo-950 dark:text-indigo-100 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2">
            <PackageCheck className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
            <span>{missingEnginePrompt.message}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {onNavigateToEngines && (
              <button
                type="button"
                onClick={() => {
                  const target = missingEnginePrompt.engineId;
                  setMissingEnginePrompt(null);
                  onNavigateToEngines(target);
                }}
                className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-[11px] font-semibold"
              >
                نصب در مرکز موتورها
              </button>
            )}
            <button onClick={() => setMissingEnginePrompt(null)} className="p-1">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {lowMemoryBanner && (
        <div className="mx-3.5 mt-2 p-3 rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-xs flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{lowMemoryBanner}</span>
          </div>
          <button onClick={() => setLowMemoryBanner(null)} className="p-1">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {rejectedAlerts.length > 0 && (
        <div className="mx-3.5 mt-2 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs space-y-1 shrink-0">
          <div className="flex items-center justify-between">
            <strong className="font-bold">فایل‌های ردشده:</strong>
            <button onClick={() => setRejectedAlerts([])} className="p-0.5">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          {rejectedAlerts.map((r, i) => (
            <div key={i} className="text-[11px]">
              • {r.name}: {r.reason}
            </div>
          ))}
        </div>
      )}

      {/* Empty / Unloaded State when neither LLM nor Vision/STT engine is ready */}
      {!canUseChatWorkspace ? (
        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-4">
          <div className="w-16 h-16 rounded-2xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
            <AlertTriangle className="w-8 h-8" />
          </div>
          <div className="max-w-sm space-y-1.5">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              {readyModels.length === 0
                ? 'هنوز هیچ هوشی نصب نکرده‌اید'
                : 'هنوز هوش فعالی انتخاب نشده است'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              {readyModels.length === 0
                ? 'برای شروع گفتگو، کدنویسی، تحلیل تصویر یا صوت، ابتدا مدل متنی GGUF یا موتورهای چندرسانه‌ای را دانلود و نصب کنید.'
                : 'یکی از مدل‌های نصب‌شده را انتخاب کنید یا مدل جدیدی دانلود نمایید.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <button
              onClick={onNavigateToCatalog}
              className="min-h-[44px] px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-xl transition-colors flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              <span>افزودن و دانلود هوش</span>
            </button>
            {onNavigateToEngines && (
              <button
                onClick={() => onNavigateToEngines()}
                className="min-h-[44px] px-4 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:bg-slate-100 text-slate-800 dark:text-slate-200 text-xs font-semibold rounded-xl transition-colors flex items-center gap-1.5"
              >
                <PackageCheck className="w-4 h-4 text-indigo-500" />
                <span>مرکز موتورهای چندرسانه‌ای</span>
              </button>
            )}
            {readyModels.length > 0 && (
              <button
                onClick={onOpenQuickModelPicker}
                className="min-h-[44px] px-5 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:bg-slate-100 text-slate-800 dark:text-slate-200 text-xs font-semibold rounded-xl transition-colors"
              >
                انتخاب از مدل‌های نصب‌شده ({readyModels.length})
              </button>
            )}
          </div>
        </div>
      ) : isTextChatCategory ? (
        /* =============================================================== */
        /* MULTIMODAL CHAT + ATTACHMENTS + VISION + TTS + WHISPER STT      */
        /* =============================================================== */
        <>
          {/* Compact Multimodal Engines Bar when Vision/TTS/STT models are installed */}
          {(readyVisionSpecs.length > 0 || readySttSpecs.length > 0 || readyTtsSpecs.length > 0) && (
            <div className="px-3.5 py-2 bg-white/80 dark:bg-slate-900/80 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-2 text-[11px] shrink-0">
              {readyVisionSpecs.length > 0 && (
                <label className="flex items-center gap-1 text-slate-600 dark:text-slate-300">
                  <Eye className="w-3.5 h-3.5 text-indigo-500" />
                  <span>بینایی:</span>
                  <select
                    value={selectedVisionSpecId}
                    onChange={e => setSelectedVisionSpecId(e.target.value)}
                    className="bg-slate-100 dark:bg-slate-800 px-2 py-1 rounded-lg text-[11px] font-medium"
                  >
                    {readyVisionSpecs.map(s => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {readySttSpecs.length > 0 && (
                <label className="flex items-center gap-1 text-slate-600 dark:text-slate-300">
                  <Mic className="w-3.5 h-3.5 text-emerald-500" />
                  <span>ویس:</span>
                  <select
                    value={selectedSttSpecId}
                    onChange={e => setSelectedSttSpecId(e.target.value)}
                    className="bg-slate-100 dark:bg-slate-800 px-2 py-1 rounded-lg text-[11px] font-medium"
                  >
                    {readySttSpecs.map(s => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {readyTtsSpecs.length > 0 && (
                <label className="flex items-center gap-1 text-slate-600 dark:text-slate-300">
                  <Volume2 className="w-3.5 h-3.5 text-indigo-500" />
                  <span>گوینده:</span>
                  <select
                    value={selectedTtsSpecId}
                    onChange={e => setSelectedTtsSpecId(e.target.value)}
                    className="bg-slate-100 dark:bg-slate-800 px-2 py-1 rounded-lg text-[11px] font-medium"
                  >
                    {readyTtsSpecs.map(s => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
          )}

          <div className="flex-1 overflow-y-auto p-3.5 md:p-6 space-y-4">
            {messages.length === 0 ? (
              <div className="text-center py-12 space-y-3">
                {currentCategory === 'coding' ? (
                  <Code2 className="w-10 h-10 text-indigo-400 mx-auto" />
                ) : currentCategory === 'translation' ? (
                  <Languages className="w-10 h-10 text-indigo-400 mx-auto" />
                ) : (
                  <Cpu className="w-10 h-10 text-slate-300 mx-auto" />
                )}
                <h3 className="text-sm font-bold text-slate-700 dark:text-slate-300">
                  {activeModel
                    ? `آماده اجرا با ${activeModel.name}`
                    : 'حالت چندرسانه‌ای آفلاین (بینایی / صوت)'}
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                  می‌توانید پیام بنویسید، با گیره فایل‌های گوشی (عکس، PDF، DOCX، TXT، ویس، ویدیو) را پیوست کنید یا با میکروفون آفلاین صحبت کنید.
                </p>
                {hasLoadedLlm && (
                  <div className="flex flex-wrap justify-center gap-2 pt-2">
                    {quickSamples.map(sample => (
                      <button
                        key={sample}
                        onClick={() => setInputMessage(sample)}
                        className="px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl text-xs text-slate-600 dark:text-slate-300 hover:border-indigo-400"
                      >
                        {sample}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              messages.map(msg => (
                <div
                  key={msg.id}
                  className={`flex gap-2.5 max-w-3xl ${
                    msg.role === 'user' ? 'mr-auto flex-row-reverse' : 'ml-auto'
                  }`}
                >
                  <div
                    className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
                      msg.role === 'user'
                        ? 'bg-indigo-600 text-white'
                        : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {msg.role === 'user' ? <User className="w-4 h-4" /> : <Bot className="w-4 h-4" />}
                  </div>

                  <div
                    className={`px-4 py-3 rounded-2xl text-sm leading-relaxed space-y-2.5 ${
                      msg.role === 'user'
                        ? 'bg-indigo-600 text-white rounded-tl-sm'
                        : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 rounded-tr-sm'
                    }`}
                  >
                    {/* Message Attachments */}
                    {msg.attachments && msg.attachments.length > 0 && (
                      <div className="space-y-2">
                        {msg.attachments.map(att => (
                          <div
                            key={att.id}
                            className={`rounded-xl p-2 text-xs ${
                              msg.role === 'user'
                                ? 'bg-indigo-700/60 text-indigo-50'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                            }`}
                          >
                            {att.kind === 'image' && att.previewUrl ? (
                              <div className="space-y-1">
                                <img
                                  src={att.previewUrl}
                                  alt={att.name}
                                  className="max-h-52 rounded-lg object-contain"
                                />
                                <span className="text-[10px] opacity-85 block truncate">
                                  {att.name} · {formatBytes(att.sizeBytes)}
                                </span>
                              </div>
                            ) : att.kind === 'audio' && att.previewUrl ? (
                              <div className="space-y-1">
                                <span className="font-semibold block truncate">
                                  {att.name} ({formatBytes(att.sizeBytes)})
                                </span>
                                <audio controls src={att.previewUrl} className="w-full h-8" />
                                {att.transcript && (
                                  <p className="text-[11px] opacity-90 pt-1">
                                    متن Whisper: {att.transcript}
                                  </p>
                                )}
                              </div>
                            ) : att.kind === 'video' && att.previewUrl ? (
                              <div className="space-y-1">
                                <video
                                  controls
                                  src={att.previewUrl}
                                  className="max-h-48 rounded-lg w-full"
                                />
                                <span className="text-[10px] opacity-85 block truncate">
                                  {att.name} · {formatBytes(att.sizeBytes)}
                                </span>
                              </div>
                            ) : (
                              <div className="flex items-center gap-2">
                                <FileText className="w-4 h-4 shrink-0" />
                                <span className="truncate font-medium">
                                  {att.name} ({att.kind.toUpperCase()} · {formatBytes(att.sizeBytes)})
                                </span>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="whitespace-pre-wrap">{msg.content}</div>

                    {/* Offline TTS inline player & button on Assistant messages */}
                    {msg.role === 'assistant' && msg.content.trim().length > 0 && (
                      <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-3 text-[11px] text-slate-400 font-mono tabular-nums">
                          <span>{msg.modelUsed}</span>
                          <div className="flex items-center gap-3 font-sans">
                            {msg.tokensPerSec && (
                              <span className="font-mono">{msg.tokensPerSec} توکن/ثانیه</span>
                            )}
                            <button
                              type="button"
                              onClick={() => handleSpeakMessage(msg)}
                              disabled={synthesizingMsgId === msg.id}
                              className="inline-flex items-center gap-1 text-indigo-600 dark:text-indigo-400 hover:underline font-semibold"
                            >
                              {synthesizingMsgId === msg.id ? (
                                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Volume2 className="w-3.5 h-3.5" />
                              )}
                              <span>
                                {synthesizingMsgId === msg.id ? 'در حال ساخت صدا...' : 'شنیدن پاسخ'}
                              </span>
                            </button>
                          </div>
                        </div>
                        {msg.ttsAudioUrl && (
                          <audio controls src={msg.ttsAudioUrl} className="w-full h-9" />
                        )}
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Bottom Composer + Attachment Preview Tray */}
          <div className="px-3 pb-3 pt-2 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 shrink-0 space-y-2">
            {/* Mic permission rationale inside composer */}
            {showMicRationale && (
              <div className="max-w-4xl mx-auto p-3 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 text-xs space-y-2">
                <p className="font-bold text-indigo-900 dark:text-indigo-200">
                  نیاز به دسترسی میکروفون برای تایپ صوتی آفلاین (Whisper)
                </p>
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowMicRationale(false)}
                    className="px-3 py-1 rounded-lg bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200"
                  >
                    انصراف
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await requestPermissionById('microphone', downloadedModels);
                      if (res.granted) {
                        await startActualMicRecording();
                      } else if (res.status === 'permanently_denied') {
                        setShowMicRationale(false);
                        setMicPermPermanentlyDenied(true);
                        setSttStatus(getAndroidSettingsGuideText());
                      } else {
                        setShowMicRationale(false);
                      }
                    }}
                    className="px-3 py-1 rounded-lg bg-indigo-600 text-white font-semibold"
                  >
                    اجازه و شروع ضبط
                  </button>
                </div>
              </div>
            )}

            {sttStatus && (
              <div className="max-w-4xl mx-auto flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-[11px] text-amber-900 dark:text-amber-200">
                <span>{sttStatus}</span>
                <div className="flex items-center gap-2 shrink-0">
                  {micPermPermanentlyDenied && canOpenNativeAppSettings() && (
                    <button
                      type="button"
                      onClick={() => openNativeAppSettings()}
                      className="px-2 py-1 rounded bg-rose-600 text-white font-semibold"
                    >
                      تنظیمات گوشی
                    </button>
                  )}
                  <button type="button" onClick={() => setSttStatus(null)}>
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

            {/* Pre-Send Attachment Preview Tray */}
            {pendingAttachments.length > 0 && (
              <div className="max-w-4xl mx-auto flex flex-wrap gap-2 p-2.5 rounded-2xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700">
                {pendingAttachments.map(att => (
                  <div
                    key={att.id}
                    className="flex items-center gap-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl p-2 max-w-[260px]"
                  >
                    {att.kind === 'image' && att.previewUrl ? (
                      <img
                        src={att.previewUrl}
                        alt={att.name}
                        className="w-11 h-11 rounded-lg object-cover shrink-0"
                      />
                    ) : att.kind === 'audio' ? (
                      <div className="w-10 h-10 rounded-lg bg-indigo-50 dark:bg-indigo-950 text-indigo-600 flex items-center justify-center shrink-0">
                        <Music className="w-4 h-4" />
                      </div>
                    ) : att.kind === 'video' ? (
                      <div className="w-10 h-10 rounded-lg bg-indigo-50 dark:bg-indigo-950 text-indigo-600 flex items-center justify-center shrink-0">
                        <Film className="w-4 h-4" />
                      </div>
                    ) : (
                      <div className="w-10 h-10 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 flex items-center justify-center shrink-0">
                        <FileText className="w-4 h-4" />
                      </div>
                    )}

                    <div className="min-w-0 flex-1 text-[11px]">
                      <span className="font-bold text-slate-800 dark:text-slate-100 block truncate">
                        {att.name}
                      </span>
                      <span className="text-slate-500 font-mono block tabular-nums">
                        {att.kind.toUpperCase()} · {formatBytes(att.sizeBytes)}
                      </span>
                      {att.extractedText && (
                        <span className="text-[10px] text-emerald-600 dark:text-emerald-400 block">
                          متن استخراج شد ({att.extractedText.length} کاراکتر)
                        </span>
                      )}
                      {att.errorMessage && (
                        <span className="text-[10px] text-rose-500 block truncate">
                          {att.errorMessage}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-col gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => removePendingAttachment(att.id)}
                        title="حذف پیوست"
                        className="p-1 text-slate-400 hover:text-rose-500"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleTriggerAttach(att.id)}
                        title="جایگزینی فایل"
                        className="p-1 text-slate-400 hover:text-indigo-500"
                      >
                        <RefreshCw className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {isGenerating && (
              <div className="max-w-4xl mx-auto flex items-center justify-between px-3 py-1.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200/80 dark:border-indigo-800/70 text-[11px] text-indigo-800 dark:text-indigo-200 font-mono tabular-nums">
                <span className="flex items-center gap-1.5 font-sans font-semibold">
                  <RefreshCw className="w-3 h-3 animate-spin" />
                  <span>در حال تولید زنده</span>
                </span>
                <span>
                  {liveStats?.tokens ?? 0} توکن · {liveStats?.tps ?? 0} توکن/ثانیه
                </span>
              </div>
            )}

            <div className="max-w-4xl mx-auto flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 px-1 tabular-nums">
              <span>
                حافظه گفتگو:{' '}
                <strong className="font-mono">
                  {runtimeInfo.backend ? runtimeInfo.contextSize : settings.contextSize}
                </strong>{' '}
                ·{' '}
                <strong className="font-mono">
                  {runtimeInfo.backend ? runtimeInfo.threads : settings.threads}
                </strong>{' '}
                هسته · دما: <strong className="font-mono">{settings.temperature}</strong>
                {deviceHw?.availableRamGb ? (
                  <>
                    {' '}
                    · رم آزاد: <strong className="font-mono">{deviceHw.availableRamGb} GB</strong>
                  </>
                ) : null}
              </span>
              <button
                type="button"
                onClick={() => setShowSettings(true)}
                className="text-indigo-600 dark:text-indigo-400 font-semibold hover:underline"
              >
                تغییر پارامترها
              </button>
            </div>

            <form onSubmit={handleSendChat} className="flex items-center gap-1.5 max-w-4xl mx-auto">
              <button
                type="button"
                onClick={() => setShowSettings(true)}
                title="تنظیمات پاسخ‌دهی"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 shrink-0"
              >
                <Sliders className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => handleTriggerAttach(null)}
                disabled={isPickingAttachment || isGenerating}
                title="پیوست فایل (عکس، PDF، DOCX، صوت، ویدیو، متن)"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-indigo-50 hover:text-indigo-600 dark:hover:bg-slate-700 shrink-0"
              >
                {isPickingAttachment ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : (
                  <Paperclip className="w-4 h-4" />
                )}
              </button>

              <button
                type="button"
                onClick={handleToggleMicRecord}
                disabled={isTranscribingMic || isGenerating}
                title={isRecordingMic ? 'توقف و تبدیل گفتار به متن' : 'تایپ صوتی آفلاین (Whisper)'}
                className={`min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl shrink-0 transition-colors ${
                  isRecordingMic
                    ? 'bg-rose-600 text-white animate-pulse'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-indigo-50 hover:text-indigo-600'
                }`}
              >
                {isTranscribingMic ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : isRecordingMic ? (
                  <Square className="w-4 h-4" />
                ) : (
                  <Mic className="w-4 h-4" />
                )}
              </button>

              <input
                type="text"
                value={inputMessage}
                onChange={e => setInputMessage(e.target.value)}
                placeholder={
                  pendingAttachments.some(a => a.kind === 'image')
                    ? 'سوال خود درباره عکس را بنویسید...'
                    : 'پیام خود را بنویسید...'
                }
                className="flex-1 min-h-[44px] px-3.5 py-2.5 bg-slate-100 dark:bg-slate-800 border border-transparent focus:border-indigo-500 rounded-2xl text-sm text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none"
              />

              {isGenerating ? (
                <button
                  type="button"
                  onClick={stopGeneration}
                  className="min-h-[44px] min-w-[44px] px-3.5 bg-rose-600 hover:bg-rose-700 text-white rounded-2xl flex items-center justify-center shrink-0"
                  aria-label="توقف"
                >
                  <Square className="w-4 h-4" />
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!inputMessage.trim() && pendingAttachments.length === 0}
                  className="min-h-[44px] min-w-[44px] px-3.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white rounded-2xl flex items-center justify-center shrink-0"
                  aria-label="ارسال"
                >
                  <Send className="w-4 h-4" />
                </button>
              )}
            </form>
          </div>
        </>
      ) : (
        /* =============================================================== */
        /* NON-TEXT SELECTED GGUF MODEL LAUNCH CARD -> REAL STUDIO LINKS   */
        /* =============================================================== */
        <div className="flex-1 overflow-y-auto p-6 flex flex-col items-center justify-center text-center">
          <div className="max-w-md w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 space-y-4 shadow-xl">
            <div className="w-14 h-14 rounded-2xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center mx-auto">
              {currentCategory === 'image' ? (
                <ImageIcon className="w-7 h-7" />
              ) : currentCategory === 'video' ? (
                <Film className="w-7 h-7" />
              ) : currentCategory === 'music' ? (
                <Music className="w-7 h-7" />
              ) : (
                <Mic className="w-7 h-7" />
              )}
            </div>

            <div className="space-y-1.5">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                {adapterStatus.title} ({activeModel?.name})
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                {adapterStatus.runtimeName}
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 text-xs text-indigo-900 dark:text-indigo-200 leading-relaxed text-right">
              <strong className="block font-bold mb-1">وضعیت موتور مستقل:</strong>
              <p>{adapterStatus.statusMessage}</p>
            </div>

            {currentCategory === 'audio' && (
              <div className="pt-2 space-y-3">
                <input
                  ref={audioFileRef}
                  type="file"
                  accept="audio/*"
                  onChange={handleAudioTranscribeFile}
                  className="hidden"
                />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={handleToggleMicRecord}
                    className={`min-h-[44px] px-4 py-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 ${
                      isRecordingMic ? 'bg-rose-600 text-white' : 'bg-indigo-600 text-white'
                    }`}
                  >
                    <Mic className="w-4 h-4" />
                    <span>{isRecordingMic ? 'توقف ضبط میکروفون' : 'ضبط صدا با میکروفون'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => audioFileRef.current?.click()}
                    className="min-h-[44px] px-4 py-2.5 border border-slate-300 dark:border-slate-700 hover:border-indigo-500 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center justify-center gap-2"
                  >
                    <Upload className="w-4 h-4" />
                    <span>انتخاب فایل صوتی</span>
                  </button>
                </div>
              </div>
            )}

            <div className="pt-2 flex flex-col sm:flex-row gap-2">
              <button
                type="button"
                onClick={onNavigateToMedia}
                className="flex-1 min-h-[44px] px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-xl flex items-center justify-center gap-1.5"
              >
                <PlayCircle className="w-4 h-4" />
                <span>باز کردن استودیو و مدیا پلیر</span>
              </button>
              {onNavigateToEngines && (
                <button
                  type="button"
                  onClick={() => onNavigateToEngines(adapterStatus.id)}
                  className="min-h-[44px] px-4 py-2.5 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold rounded-xl"
                >
                  مرکز موتورها
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* =============================================================== */}
      {/* ANDROID QUICK MODEL PICKER BOTTOM SHEET                         */}
      {/* =============================================================== */}
      {showQuickModelPicker && (
        <div
          className="absolute inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={onCloseQuickModelPicker}
        >
          <div
            className="bg-white dark:bg-slate-900 w-full sm:max-w-md max-h-[85%] overflow-y-auto rounded-t-3xl sm:rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4 shadow-2xl"
            onClick={e => e.stopPropagation()}
          >
            <div className="w-10 h-1 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto sm:hidden" />

            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                انتخاب مدل نصب‌شده
              </h3>
              <button
                onClick={onCloseQuickModelPicker}
                className="p-2 rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isSwitchingModel ? (
              <div className="py-10 flex flex-col items-center gap-3">
                <RefreshCw className="w-6 h-6 text-indigo-600 animate-spin" />
                <span className="text-xs text-slate-500">در حال بارگذاری مدل در حافظه رم...</span>
              </div>
            ) : readyModels.length === 0 ? (
              <div className="py-6 text-center space-y-3">
                <p className="text-xs text-slate-500">هنوز هیچ مدل متنی GGUF نصب نشده است.</p>
                <button
                  onClick={() => {
                    onCloseQuickModelPicker();
                    onNavigateToCatalog();
                  }}
                  className="min-h-[44px] w-full px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-xl flex items-center justify-center gap-1.5"
                >
                  <Plus className="w-4 h-4" />
                  <span>رفتن به فروشگاه دانلود هوش</span>
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                {ALL_CATEGORY_IDS.map(cat => {
                  const group = readyModels.filter(m => m.category === cat);
                  if (group.length === 0) return null;
                  return (
                    <div key={cat} className="space-y-1.5">
                      <span className="text-xs font-bold text-slate-500 dark:text-slate-400 block px-1">
                        {MODEL_CATEGORIES[cat].title}
                      </span>
                      {group.map(m => {
                        const isSelected = activeModel?.id === m.id;
                        return (
                          <button
                            key={m.id}
                            onClick={() => handleModelPick(m)}
                            className={`w-full p-3 rounded-xl border text-right flex items-center justify-between gap-3 transition-colors ${
                              isSelected
                                ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/40'
                                : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                            }`}
                          >
                            <div className="min-w-0">
                              <span className="text-xs font-bold text-slate-900 dark:text-white block truncate">
                                {m.name}
                              </span>
                              <span className="text-[11px] text-slate-500 font-mono tabular-nums">
                                {m.quantization} · {m.fileSizeFormatted} · {m.ramRequired}
                              </span>
                            </div>
                            {isSelected && <Check className="w-4 h-4 text-indigo-600 shrink-0" />}
                          </button>
                        );
                      })}
                    </div>
                  );
                })}

                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap gap-2">
                  <button
                    onClick={() => {
                      onCloseQuickModelPicker();
                      onNavigateToCatalog();
                    }}
                    className="flex-1 min-h-[44px] px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-xl flex items-center justify-center gap-1.5"
                  >
                    <Plus className="w-4 h-4" />
                    <span>افزودن هوش جدید</span>
                  </button>

                  <button
                    onClick={() => {
                      onCloseQuickModelPicker();
                      onNavigateToInstalled();
                    }}
                    className="min-h-[44px] px-4 py-2 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold rounded-xl"
                  >
                    مدیریت فایل‌ها
                  </button>

                  {activeModel && (
                    <button
                      onClick={() => handleModelPick(null)}
                      className="w-full min-h-[40px] py-2 text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded-xl"
                    >
                      تخلیه مدل از حافظه رم
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* =============================================================== */}
      {/* GENERATION SETTINGS MODAL                                       */}
      {/* =============================================================== */}
      {showSettings && (
        <div
          className="absolute inset-0 bg-black/50 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowSettings(false)}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-2xl max-w-lg w-full max-h-[90%] overflow-y-auto p-6 border border-slate-200 dark:border-slate-800 shadow-2xl space-y-5"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                تنظیمات پاسخ‌دهی هوش
              </h3>
              <button
                onClick={() => setShowSettings(false)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveSettings} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  حافظه گفتگو (Context Size)
                </label>
                <select
                  value={settings.contextSize}
                  onChange={e => setSettings({ ...settings, contextSize: Number(e.target.value) })}
                  className="w-full p-2.5 bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-sm text-slate-900 dark:text-white"
                >
                  <option value={2048}>2048 (سبک و سریع)</option>
                  <option value={4096}>4096 (متعادل و پیشنهادی)</option>
                  <option value={8192}>8192 (حافظه طولانی)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1 tabular-nums">
                  قدرت پردازش (تعداد هسته‌ها): {settings.threads}
                </label>
                <input
                  type="range"
                  min={1}
                  max={12}
                  value={settings.threads}
                  onChange={e => setSettings({ ...settings, threads: Number(e.target.value) })}
                  className="w-full accent-indigo-600"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1 tabular-nums">
                  میزان خلاقیت پاسخ: {settings.temperature}
                </label>
                <input
                  type="range"
                  min={0.0}
                  max={1.5}
                  step={0.1}
                  value={settings.temperature}
                  onChange={e => setSettings({ ...settings, temperature: Number(e.target.value) })}
                  className="w-full accent-indigo-600"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  دستورالعمل شخصیت هوش (System Prompt)
                </label>
                <textarea
                  rows={3}
                  value={settings.systemPrompt}
                  onChange={e => setSettings({ ...settings, systemPrompt: e.target.value })}
                  className="w-full p-2.5 bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-sm text-slate-900 dark:text-white"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowSettings(false)}
                  className="px-4 py-2 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-medium"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-semibold"
                >
                  ذخیره تغییرات
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
