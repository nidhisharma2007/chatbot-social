import React, { useState } from 'react';
import { Download, ImagePlus } from 'lucide-react';
import { BrandProfile, PlatformContentPack } from '../types/bloom';

interface PlatformPostVisualProps {
  pack: PlatformContentPack;
  brand: BrandProfile | null;
}

type BackdropChoice = 'brand' | 'botanical' | 'creator' | 'custom';
type VisualStyleChoice = 'editorial_photo' | 'bold_typography' | 'data_card' | 'quote_frame';

const STUDIO_IMAGES = {
  botanical: '/src/assets/images/sample_product_post_1796837536209.jpg',
  creator: '/src/assets/images/sample_creator_desk_1796837536770.jpg',
};

function getExportDimensions(aspectRatio: string): { w: number; h: number } {
  switch (aspectRatio) {
    case '9:16':
      return { w: 1080, h: 1920 };
    case '16:9':
      return { w: 1280, h: 720 };
    case '4:5':
      return { w: 1080, h: 1350 };
    default:
      return { w: 1080, h: 1080 };
  }
}

function getPreviewContainerClass(aspectRatio: string): string {
  switch (aspectRatio) {
    case '9:16':
      return 'aspect-[9/16] max-w-[230px]';
    case '16:9':
      return 'aspect-video w-full';
    case '4:5':
      return 'aspect-[4/5] max-w-[280px]';
    default:
      return 'aspect-square max-w-[290px]';
  }
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = w;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines;
}

export const PlatformPostVisual: React.FC<PlatformPostVisualProps> = ({ pack, brand }) => {
  const defaultRatio =
    pack.aspectRatio ||
    (pack.platform === 'TikTok' ||
    pack.platform === 'YouTube Shorts' ||
    pack.platform === 'Snapchat' ||
    pack.platform === 'Pinterest'
      ? '9:16'
      : pack.platform === 'YouTube' || pack.platform === 'X' || pack.platform === 'LinkedIn'
      ? '16:9'
      : '4:5');

  const [backdrop, setBackdrop] = useState<BackdropChoice>(
    pack.visualStyle === 'editorial_photo' ? 'botanical' : 'brand'
  );
  const [styleChoice, setStyleChoice] = useState<VisualStyleChoice>(
    pack.visualStyle || 'editorial_photo'
  );
  const [customPhotoUrl, setCustomPhotoUrl] = useState<string>('');
  const [isExporting, setIsExporting] = useState(false);

  const primaryHex = brand?.colorPalette?.[0] || '#06B6D4';
  const darkHex = brand?.colorPalette?.[1] || '#0F172A';

  const headline = pack.visualHeadline || pack.hook;
  const subtext = pack.visualSubtext || pack.cta;
  const kicker = pack.visualKicker || `${brand?.name || 'BLOOM'} · ${pack.platform}`;

  const activePhotoSrc =
    backdrop === 'custom' && customPhotoUrl
      ? customPhotoUrl
      : backdrop === 'botanical'
      ? STUDIO_IMAGES.botanical
      : backdrop === 'creator'
      ? STUDIO_IMAGES.creator
      : '';

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setCustomPhotoUrl(String(reader.result || ''));
      setBackdrop('custom');
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const downloadPng = async () => {
    setIsExporting(true);
    try {
      const { w, h } = getExportDimensions(defaultRatio);
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      // Background
      if (activePhotoSrc) {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        await new Promise<void>((resolve, reject) => {
          img.onload = () => resolve();
          img.onerror = () => reject(new Error('Image failed'));
          img.src = activePhotoSrc;
        });
        const scale = Math.max(w / img.width, h / img.height);
        const drawW = img.width * scale;
        const drawH = img.height * scale;
        ctx.drawImage(img, (w - drawW) / 2, (h - drawH) / 2, drawW, drawH);

        // Contrast scrim
        const grad = ctx.createLinearGradient(0, 0, 0, h);
        grad.addColorStop(0, 'rgba(15, 23, 42, 0.35)');
        grad.addColorStop(0.5, 'rgba(15, 23, 42, 0.55)');
        grad.addColorStop(1, 'rgba(15, 23, 42, 0.88)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);
      } else {
        const grad = ctx.createLinearGradient(0, 0, w, h);
        grad.addColorStop(0, darkHex);
        grad.addColorStop(1, primaryHex);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);

        // Subtle geometric accent circle
        ctx.fillStyle = 'rgba(255,255,255,0.06)';
        ctx.beginPath();
        ctx.arc(w * 0.85, h * 0.18, w * 0.32, 0, Math.PI * 2);
        ctx.fill();
      }

      const pad = Math.round(w * 0.085);
      const contentW = w - pad * 2;

      // Top brand bar
      ctx.fillStyle = 'rgba(255,255,255,0.88)';
      ctx.font = `600 ${Math.round(w * 0.026)}px sans-serif`;
      ctx.fillText(kicker.toUpperCase(), pad, pad + Math.round(w * 0.02));

      // Main Headline
      const headSize = Math.round(w * (defaultRatio === '16:9' ? 0.048 : 0.062));
      ctx.fillStyle = '#FFFFFF';
      ctx.font = `700 ${headSize}px sans-serif`;
      const headLines = wrapCanvasText(ctx, headline, contentW).slice(0, 5);
      const lineHeight = headSize * 1.2;
      const startY =
        styleChoice === 'quote_frame'
          ? h * 0.42 - (headLines.length * lineHeight) / 2
          : h - pad - headLines.length * lineHeight - Math.round(w * 0.11);

      headLines.forEach((ln, idx) => {
        ctx.fillText(ln, pad, startY + idx * lineHeight);
      });

      // Subtext / CTA
      const subSize = Math.round(w * 0.028);
      ctx.fillStyle = 'rgba(226, 232, 240, 0.92)';
      ctx.font = `500 ${subSize}px sans-serif`;
      const subLines = wrapCanvasText(ctx, subtext, contentW).slice(0, 2);
      subLines.forEach((ln, idx) => {
        ctx.fillText(
          ln,
          pad,
          startY + headLines.length * lineHeight + Math.round(w * 0.035) + idx * (subSize * 1.35)
        );
      });

      const link = document.createElement('a');
      link.download = `${pack.platform.toLowerCase().replace(/\s+/g, '-')}-post.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
    } catch {
      // Fallback gracefully if image CORS blocks export
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/75 p-4 dark:border-slate-800 dark:bg-[#0D1528]/80">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs text-slate-500 dark:text-slate-400">
          <span className="font-medium text-slate-800 dark:text-slate-200">Post Visual</span>
          <span className="mx-1.5" aria-hidden="true">
            ·
          </span>
          <span className="font-mono tabular-nums">{defaultRatio}</span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <select
            value={backdrop}
            onChange={(e) => setBackdrop(e.target.value as BackdropChoice)}
            aria-label="Visual backdrop"
            className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 dark:border-slate-700 dark:bg-[#131D35] dark:text-slate-200"
          >
            <option value="brand">Brand Gradient</option>
            <option value="botanical">Botanical Photo</option>
            <option value="creator">Creator Desk Photo</option>
            {customPhotoUrl && <option value="custom">Uploaded Photo</option>}
          </select>

          <select
            value={styleChoice}
            onChange={(e) => setStyleChoice(e.target.value as VisualStyleChoice)}
            aria-label="Visual layout"
            className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 dark:border-slate-700 dark:bg-[#131D35] dark:text-slate-200"
          >
            <option value="editorial_photo">Editorial</option>
            <option value="bold_typography">Typography</option>
            <option value="quote_frame">Quote Frame</option>
            <option value="data_card">Insight Card</option>
          </select>

          <label
            title="Upload custom background photo"
            className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-[#131D35] dark:text-slate-200 dark:hover:border-cyan-400/40"
          >
            <ImagePlus className="h-3 w-3" />
            <span>Photo</span>
            <input type="file" accept="image/*" onChange={handlePhotoUpload} className="sr-only" />
          </label>

          <button
            type="button"
            onClick={downloadPng}
            disabled={isExporting}
            className="inline-flex items-center gap-1 rounded-md bg-cyan-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-cyan-500 disabled:opacity-50 dark:bg-cyan-500 dark:text-slate-950 dark:hover:bg-cyan-400 whitespace-nowrap"
          >
            <Download className="h-3 w-3" />
            <span>{isExporting ? 'Saving...' : 'PNG'}</span>
          </button>
        </div>
      </div>

      {/* Rendered Interactive Social Graphic */}
      <div className="flex justify-center">
        <div
          className={`relative overflow-hidden rounded-lg border border-slate-200/80 shadow-sm dark:border-slate-700 ${getPreviewContainerClass(
            defaultRatio
          )}`}
          style={
            !activePhotoSrc
              ? {
                  background: `linear-gradient(135deg, ${darkHex} 0%, ${primaryHex} 100%)`,
                }
              : undefined
          }
        >
          {activePhotoSrc && (
            <>
              <img
                src={activePhotoSrc}
                alt={headline}
                referrerPolicy="no-referrer"
                className="absolute inset-0 h-full w-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/45 to-slate-950/30" />
            </>
          )}

          {/* Subtle structural frame for quote_frame or data_card */}
          {!activePhotoSrc && (
            <div
              className="pointer-events-none absolute -top-12 -right-12 h-40 w-40 rounded-full bg-white/10"
              aria-hidden="true"
            />
          )}

          <div
            className={`relative z-10 flex h-full flex-col p-5 text-white ${
              styleChoice === 'quote_frame' ? 'justify-center' : 'justify-between'
            }`}
          >
            <p className="text-[10px] font-semibold tracking-wider text-white/85 uppercase">
              {kicker}
            </p>

            <div className={styleChoice === 'quote_frame' ? 'my-auto py-4' : 'mt-auto'}>
              <p
                className={`font-display font-bold leading-snug text-white ${
                  defaultRatio === '16:9' ? 'text-base sm:text-lg' : 'text-lg sm:text-xl'
                }`}
              >
                {headline}
              </p>
              <p className="mt-2 text-xs leading-relaxed text-slate-200 line-clamp-2">
                {subtext}
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
