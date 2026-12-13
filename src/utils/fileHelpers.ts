import { AttachmentFile, AttachmentKind } from '../types/bloom';

export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024; // 20 MB per file

export const COPILOT_FILE_ACCEPT =
  'image/*,video/*,audio/*,.png,.jpg,.jpeg,.webp,.gif,.heic,.heif,.bmp,.avif,.svg,.mp4,.mov,.webm,.m4v,.avi,.mkv,.mpeg,.mpg,.3gp,.mp3,.wav,.m4a,.m4b,.ogg,.opus,.aac,.flac,.weba,.mpga,.pdf,.csv,.tsv,.txt,.md,.markdown,.json,.xml,.yaml,.yml,.log,.html,.htm,.rtf,text/csv,text/tab-separated-values,text/plain,text/markdown,application/json,application/pdf';

export const CSV_FILE_ACCEPT =
  '.csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain,application/vnd.ms-excel';

export const IMAGE_FILE_ACCEPT =
  'image/*,.png,.jpg,.jpeg,.webp,.gif,.heic,.heif,.bmp,.avif';

const TEXT_EXTENSIONS = [
  '.txt',
  '.md',
  '.markdown',
  '.csv',
  '.tsv',
  '.json',
  '.xml',
  '.yaml',
  '.yml',
  '.log',
  '.html',
  '.htm',
  '.rtf',
  '.svg',
];

const EXTENSION_MIME_MAP: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.heic': 'image/heic',
  '.heif': 'image/heif',
  '.bmp': 'image/bmp',
  '.avif': 'image/avif',
  '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.avi': 'video/x-msvideo',
  '.mkv': 'video/x-matroska',
  '.mpeg': 'video/mpeg',
  '.mpg': 'video/mpeg',
  '.3gp': 'video/3gpp',
  '.mp3': 'audio/mpeg',
  '.mpga': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.m4b': 'audio/mp4',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.aac': 'audio/aac',
  '.flac': 'audio/flac',
  '.weba': 'audio/webm',
  '.pdf': 'application/pdf',
  '.csv': 'text/csv',
  '.tsv': 'text/tab-separated-values',
  '.json': 'application/json',
  '.md': 'text/markdown',
  '.markdown': 'text/markdown',
  '.txt': 'text/plain',
  '.log': 'text/plain',
  '.rtf': 'text/plain',
  '.xml': 'application/xml',
  '.yaml': 'text/yaml',
  '.yml': 'text/yaml',
  '.html': 'text/html',
  '.htm': 'text/html',
};

const MIME_ALIAS_MAP: Record<string, string> = {
  'audio/mp3': 'audio/mpeg',
  'audio/x-mpeg': 'audio/mpeg',
  'audio/x-wav': 'audio/wav',
  'audio/wave': 'audio/wav',
  'audio/x-m4a': 'audio/mp4',
  'audio/m4a': 'audio/mp4',
  'audio/x-aac': 'audio/aac',
  'audio/x-flac': 'audio/flac',
  'audio/opus': 'audio/ogg',
  'video/avi': 'video/x-msvideo',
  'video/msvideo': 'video/x-msvideo',
  'application/x-matroska': 'video/x-matroska',
  'text/x-markdown': 'text/markdown',
  'text/comma-separated-values': 'text/csv',
  'application/csv': 'text/csv',
  'text/json': 'application/json',
};

function getFileExtension(name: string): string {
  const lower = name.toLowerCase().trim();
  const dotIdx = lower.lastIndexOf('.');
  return dotIdx >= 0 ? lower.slice(dotIdx) : '';
}

export function normalizeMimeType(rawMime: string, fileName: string): string {
  const cleanRaw = String(rawMime || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  const ext = getFileExtension(fileName);
  const mapped = ext ? EXTENSION_MIME_MAP[ext] || '' : '';

  if (
    !cleanRaw ||
    cleanRaw === 'application/octet-stream' ||
    cleanRaw === 'binary/octet-stream'
  ) {
    return mapped || 'application/octet-stream';
  }

  if (MIME_ALIAS_MAP[cleanRaw]) {
    return MIME_ALIAS_MAP[cleanRaw];
  }

  // Browser sometimes labels .csv as application/vnd.ms-excel or .md as application/octet-stream
  if (ext === '.csv' && cleanRaw.includes('excel')) {
    return 'text/csv';
  }

  return cleanRaw;
}

export function detectAttachmentKind(file: File, resolvedMime?: string): AttachmentKind {
  const mime = (resolvedMime || file.type || '').toLowerCase();
  const name = file.name.toLowerCase();

  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  if (
    name.endsWith('.csv') ||
    name.endsWith('.tsv') ||
    mime.includes('csv') ||
    mime.includes('tab-separated') ||
    mime.includes('spreadsheet')
  ) {
    return 'spreadsheet';
  }
  return 'document';
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error(`Failed to read ${file.name}`));
    reader.readAsDataURL(file);
  });
}

function readAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error(`Failed to read ${file.name}`));
    reader.readAsText(file);
  });
}

export async function fileToAttachment(file: File): Promise<AttachmentFile> {
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error(`${file.name} exceeds the 20 MB upload limit.`);
  }
  if (file.size === 0) {
    throw new Error(`${file.name} is empty (0 bytes).`);
  }

  const mimeType = normalizeMimeType(file.type, file.name);
  const kind = detectAttachmentKind(file, mimeType);
  const lowerName = file.name.toLowerCase();
  const isPlainText =
    mimeType.startsWith('text/') ||
    mimeType === 'application/json' ||
    mimeType === 'application/xml' ||
    mimeType === 'image/svg+xml' ||
    TEXT_EXTENSIONS.some((ext) => lowerName.endsWith(ext));

  if (isPlainText) {
    const textContent = await readAsText(file);
    return {
      id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      name: file.name,
      mimeType,
      size: file.size,
      kind,
      textContent,
    };
  }

  const isSupportedBinary =
    mimeType.startsWith('image/') ||
    mimeType.startsWith('video/') ||
    mimeType.startsWith('audio/') ||
    mimeType === 'application/pdf';

  if (!isSupportedBinary) {
    throw new Error(
      `${file.name} (${mimeType}) is not a supported upload format. Supported files: images, video, audio, PDF, CSV, TSV, TXT, MD, and JSON.`
    );
  }

  const dataUrl = await readAsDataUrl(file);
  const base64Data = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
  return {
    id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: file.name,
    mimeType,
    size: file.size,
    kind,
    base64Data,
    previewUrl: kind === 'image' || kind === 'audio' ? dataUrl : undefined,
  };
}

export async function urlToBase64(
  url: string
): Promise<{ base64: string; mimeType: string; dataUrl: string }> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error('Could not load sample image.');
  }
  const blob = await response.blob();
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to encode image.'));
    reader.readAsDataURL(blob);
  });
  const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
  return {
    base64,
    mimeType: normalizeMimeType(blob.type, url) || 'image/jpeg',
    dataUrl,
  };
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
