import { AttachmentKind, ChatAttachment } from '../types';
import {
  base64ToBlob,
  convertNativeFileUrl,
  getMultimodalEnginePlugin,
} from './nativeMultimodalBridge';

let pdfjsPromise: Promise<typeof import('pdfjs-dist')> | null = null;
async function getPdfJs() {
  if (!pdfjsPromise) {
    pdfjsPromise = import('pdfjs-dist').then(lib => {
      if (typeof window !== 'undefined' && lib.GlobalWorkerOptions) {
        lib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';
      }
      return lib;
    });
  }
  return pdfjsPromise;
}

let jszipPromise: Promise<typeof import('jszip')> | null = null;
async function getJSZip() {
  if (!jszipPromise) {
    jszipPromise = import('jszip').then(m => ((m as any).default ?? m) as typeof import('jszip'));
  }
  return jszipPromise;
}

const SIZE_LIMITS: Record<AttachmentKind, number> = {
  image: 25 * 1024 * 1024,
  audio: 60 * 1024 * 1024,
  video: 120 * 1024 * 1024,
  pdf: 20 * 1024 * 1024,
  docx: 20 * 1024 * 1024,
  text: 10 * 1024 * 1024,
};

function classifyFile(mime: string, name: string): AttachmentKind | null {
  const m = mime.toLowerCase();
  const n = name.toLowerCase();
  if (m.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp)$/i.test(n)) return 'image';
  if (m.startsWith('audio/') || /\.(mp3|wav|m4a|aac|ogg|opus|flac)$/i.test(n)) return 'audio';
  if (m.startsWith('video/') || /\.(mp4|webm|mkv|mov|3gp)$/i.test(n)) return 'video';
  if (m === 'application/pdf' || n.endsWith('.pdf')) return 'pdf';
  if (m.includes('wordprocessingml') || n.endsWith('.docx')) return 'docx';
  if (
    m.startsWith('text/') ||
    /\.(txt|md|csv|json|xml|yaml|yml|srt|vtt|py|ts|tsx|js|jsx|cpp|java|kt|html|css)$/i.test(n)
  ) {
    return 'text';
  }
  return null;
}

export async function extractPdfTextFromBytes(bytes: Uint8Array): Promise<{ text: string; pages: number }> {
  const pdfjsLib = await getPdfJs();
  const loadingTask = pdfjsLib.getDocument({
    data: bytes,
    useWorkerFetch: false,
  });
  const pdf = await loadingTask.promise;
  const pageCount = pdf.numPages;
  const parts: string[] = [];
  const limitPages = Math.min(pageCount, 40);

  for (let i = 1; i <= limitPages; i++) {
    const page = await pdf.getPage(i);
    const tc = await page.getTextContent();
    const lines = tc.items
      .map((item: any) => (typeof item?.str === 'string' ? item.str : ''))
      .filter(Boolean)
      .join(' ');
    if (lines.trim()) {
      parts.push(`[صفحه ${i}]\n${lines.trim()}`);
    }
  }
  if (pageCount > limitPages) {
    parts.push(`\n(... ${pageCount - limitPages} صفحه دیگر خلاصه شد)`);
  }
  return { text: parts.join('\n\n').trim(), pages: pageCount };
}

export async function extractDocxTextFromBytes(bytes: Uint8Array): Promise<string> {
  const JSZip = await getJSZip();
  const zip = await JSZip.loadAsync(bytes);
  const docXmlFile = zip.file('word/document.xml');
  if (!docXmlFile) {
    throw new Error('فایل DOCX ساختار استاندارد word/document.xml ندارد.');
  }
  const xmlStr = await docXmlFile.async('string');
  const withBreaks = xmlStr
    .replace(/<\/w:p>/g, '\n')
    .replace(/<w:tab\/>/g, '\t')
    .replace(/<w:br\/>/g, '\n')
    .replace(/<[^>]+>/g, '');
  const decoded = withBreaks
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return decoded;
}

function base64ToUint8Array(base64: string): Uint8Array {
  const clean = base64.includes(',') ? base64.split(',')[1] : base64;
  const bin = atob(clean);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    arr[i] = bin.charCodeAt(i);
  }
  return arr;
}

export interface AttachmentPickResult {
  attachments: ChatAttachment[];
  rejected: Array<{ name: string; reason: string }>;
}

export async function pickAndroidChatAttachments(
  mode: 'all' | 'image' | 'audio' = 'all'
): Promise<AttachmentPickResult> {
  const res = await getMultimodalEnginePlugin().pickChatAttachments({ mode });
  const attachments: ChatAttachment[] = [];
  const rejected = [...(res.rejected || [])];

  for (const f of res.files || []) {
    const id = `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    let previewUrl = f.webUrl || convertNativeFileUrl(f.filePath);
    if (f.kind === 'image' && f.dataBase64) {
      previewUrl = `data:${f.mimeType};base64,${f.dataBase64}`;
    } else if ((f.kind === 'audio' || f.kind === 'video') && f.filePath) {
      previewUrl = convertNativeFileUrl(f.filePath) || f.webUrl;
    }

    let extractedText = f.extractedText;
    let errorMessage: string | undefined;

    if (f.kind === 'pdf') {
      if (f.dataBase64) {
        try {
          const pdfOut = await extractPdfTextFromBytes(base64ToUint8Array(f.dataBase64));
          extractedText = pdfOut.text || '';
          if (!extractedText) {
            errorMessage = 'این فایل PDF احتمالاً اسکن‌شده/تصویری است و متن قابل استخراج ندارد (می‌توانید تصویر صفحه را برای مدل بینایی بفرستید).';
          }
        } catch (err: any) {
          errorMessage = err?.message || 'استخراج متن PDF ناموفق بود.';
        }
      } else {
        errorMessage = 'فایل PDF بزرگ‌تر از سقف مجاز استخراج فوری (۱۵ مگابایت) است.';
      }
    } else if (f.kind === 'docx') {
      if (f.dataBase64) {
        try {
          extractedText = await extractDocxTextFromBytes(base64ToUint8Array(f.dataBase64));
        } catch (err: any) {
          errorMessage = err?.message || 'خواندن سند Word (DOCX) ناموفق بود.';
        }
      } else {
        errorMessage = 'سند DOCX بزرگ‌تر از سقف مجاز ۱۵ مگابایت است.';
      }
    }

    attachments.push({
      id,
      kind: f.kind,
      name: f.name,
      mimeType: f.mimeType,
      sizeBytes: f.sizeBytes,
      filePath: f.filePath,
      previewUrl,
      dataBase64: f.kind === 'image' ? f.dataBase64 : undefined,
      extractedText,
      durationSec: f.durationSec,
      width: f.width,
      height: f.height,
      processingStatus: errorMessage ? 'error' : 'ready',
      errorMessage,
    });
  }

  return { attachments, rejected };
}

export async function processWebSelectedFiles(files: FileList | File[]): Promise<AttachmentPickResult> {
  const list = Array.from(files);
  const attachments: ChatAttachment[] = [];
  const rejected: Array<{ name: string; reason: string }> = [];

  for (const file of list) {
    const kind = classifyFile(file.type, file.name);
    if (!kind) {
      rejected.push({
        name: file.name,
        reason: `فرمت فایل (${file.type || 'ناشناخته'}) پشتیبانی نمی‌شود.`,
      });
      continue;
    }
    const maxBytes = SIZE_LIMITS[kind];
    if (file.size > maxBytes) {
      rejected.push({
        name: file.name,
        reason: `حجم فایل از سقف مجاز (${Math.round(maxBytes / (1024 * 1024))} MB) بیشتر است.`,
      });
      continue;
    }

    const id = `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const previewUrl = URL.createObjectURL(file);
    let extractedText: string | undefined;
    let errorMessage: string | undefined;
    let durationSec: number | undefined;
    let width: number | undefined;
    let height: number | undefined;

    if (kind === 'text') {
      extractedText = await file.slice(0, 350 * 1024).text();
    } else if (kind === 'pdf') {
      try {
        const buf = new Uint8Array(await file.arrayBuffer());
        const pdfOut = await extractPdfTextFromBytes(buf);
        extractedText = pdfOut.text;
        if (!extractedText) {
          errorMessage = 'فایل PDF فاقد لایه متنی است (احتمالاً تصویر اسکن‌شده است).';
        }
      } catch (err: any) {
        errorMessage = err?.message || 'خواندن PDF ناموفق بود.';
      }
    } else if (kind === 'docx') {
      try {
        const buf = new Uint8Array(await file.arrayBuffer());
        extractedText = await extractDocxTextFromBytes(buf);
      } catch (err: any) {
        errorMessage = err?.message || 'خواندن سند DOCX ناموفق بود.';
      }
    } else if (kind === 'image') {
      try {
        const dims = await readImageDimensions(previewUrl);
        width = dims.width;
        height = dims.height;
      } catch {
        // ignore
      }
    } else if (kind === 'audio') {
      try {
        const blobUrl = URL.createObjectURL(file);
        durationSec = await readMediaDuration(blobUrl, 'audio');
        URL.revokeObjectURL(blobUrl);
      } catch {
        // ignore
      }
    }

    attachments.push({
      id,
      kind,
      name: file.name,
      mimeType: file.type || 'application/octet-stream',
      sizeBytes: file.size,
      previewUrl,
      extractedText,
      durationSec,
      width,
      height,
      processingStatus: errorMessage ? 'error' : 'ready',
      errorMessage,
    });
  }

  return { attachments, rejected };
}

function readImageDimensions(src: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = reject;
    img.src = src;
  });
}

function readMediaDuration(src: string, tag: 'audio' | 'video'): Promise<number> {
  return new Promise((resolve, reject) => {
    const el = document.createElement(tag);
    el.preload = 'metadata';
    el.onloadedmetadata = () => resolve(el.duration || 0);
    el.onerror = reject;
    el.src = src;
  });
}

export async function attachmentToBlobUrl(att: ChatAttachment): Promise<string | undefined> {
  if (att.previewUrl) return att.previewUrl;
  if (att.dataBase64) {
    return URL.createObjectURL(base64ToBlob(att.dataBase64, att.mimeType));
  }
  return convertNativeFileUrl(att.filePath);
}
