import { AttachmentFile, AttachmentKind } from '../types/bloom';

const TEXT_EXTENSIONS = ['.txt', '.md', '.csv', '.tsv', '.json'];

export function detectAttachmentKind(file: File): AttachmentKind {
  const mime = file.type.toLowerCase();
  const name = file.name.toLowerCase();

  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  if (name.endsWith('.csv') || name.endsWith('.tsv') || mime.includes('csv') || mime.includes('spreadsheet')) {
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
  const maxBytes = 20 * 1024 * 1024; // 20 MB cap
  if (file.size > maxBytes) {
    throw new Error(`${file.name} exceeds the 20 MB upload limit.`);
  }

  const kind = detectAttachmentKind(file);
  const lowerName = file.name.toLowerCase();
  const isPlainText =
    file.type.startsWith('text/') ||
    TEXT_EXTENSIONS.some((ext) => lowerName.endsWith(ext));

  if (isPlainText) {
    const textContent = await readAsText(file);
    return {
      id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      name: file.name,
      mimeType: file.type || 'text/plain',
      size: file.size,
      kind,
      textContent,
    };
  }

  const dataUrl = await readAsDataUrl(file);
  const base64Data = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
  return {
    id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: file.name,
    mimeType: file.type || 'application/octet-stream',
    size: file.size,
    kind,
    base64Data,
    previewUrl: kind === 'image' ? dataUrl : undefined,
  };
}

export async function urlToBase64(url: string): Promise<{ base64: string; mimeType: string; dataUrl: string }> {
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
    mimeType: blob.type || 'image/jpeg',
    dataUrl,
  };
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
