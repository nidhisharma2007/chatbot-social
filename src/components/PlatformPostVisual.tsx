import React, { useState } from 'react';
import {
  AlertCircle,
  Download,
  ImagePlus,
  Layers,
  Loader2,
  Sparkles,
} from 'lucide-react';
import { BrandProfile, PlatformContentPack } from '../types/bloom';
import { IMAGE_FILE_ACCEPT } from '../utils/fileHelpers';

interface PlatformPostVisualProps {
  pack: PlatformContentPack;
  brand: BrandProfile | null;
  onUpdatePack?: (patch: Partial<PlatformContentPack>) => void;
  onGenerateImage?: () => Promise<void>;
  isGeneratingImage?: boolean;
}

type BackdropChoice = 'ai' | 'brand' | 'botanical' | 'creator' | 'custom';
type VisualStyleChoice = 'editorial_photo' | 'bold_typography' | 'data_card' | 'quote_frame';
type AspectRatioChoice = '1:1' | '4:5' | '9:16' | '16:9';

const STUDIO_IMAGES = {
  botanical: '/src/assets/images/sample_product_post_1796837536209.jpg',
  creator: '/src/assets/images/sample_creator_desk_1796837536770.jpg',
};

function inferDefaultRatio(pack: PlatformContentPack): AspectRatioChoice {
  if (
    pack.aspectRatio === '1:1' ||
    pack.aspectRatio === '4:5' ||
    pack.aspectRatio === '9:16' ||
    pack.aspectRatio === '16:9'
  ) {
    return pack.aspectRatio;
  }
  if (
    pack.platform === 'TikTok' ||
    pack.platform === 'YouTube Shorts' ||
    pack.platform === 'Snapchat' ||
    pack.platform === 'Pinterest'
  ) {
    return '9:16';
  }
  if (pack.platform === 'YouTube' || pack.platform === 'X' || pack.platform === 'LinkedIn') {
    return '16:9';
  }
  return '4:5';
}

function getExportDimensions(aspectRatio: AspectRatioChoice): { w: number; h: number } {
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

function getPreviewContainerClass(aspectRatio: AspectRatioChoice): string {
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

export const PlatformPostVisual: React.FC<PlatformPostVisualProps> = ({
  pack,
  brand,
  onUpdatePack,
  onGenerateImage,
  isGeneratingImage = false,
}) => {
  const [localRatio, setLocalRatio] = useState<AspectRatioChoice>(inferDefaultRatio(pack));
  const activeRatio: AspectRatioChoice =
    pack.aspectRatio === '1:1' ||
    pack.aspectRatio === '4:5' ||
    pack.aspectRatio === '9:16' ||
    pack.aspectRatio === '16:9'
      ? pack.aspectRatio
      : localRatio;

  const hasGeneratedImage =
    pack.imageGenerationStatus === 'generated' && Boolean(pack.generatedImageUrl);

  const [backdrop, setBackdrop] = useState<BackdropChoice>(
    hasGeneratedImage
      ? 'ai'
      : pack.visualStyle === 'editorial_photo'
      ? 'botanical'
      : 'brand'
  );
  const [styleChoice, setStyleChoice] = useState<VisualStyleChoice>(
    pack.visualStyle || 'editorial_photo'
  );
  const [showTextOverlay, setShowTextOverlay] = useState<boolean>(!hasGeneratedImage);
  const [customPhotoUrl, setCustomPhotoUrl] = useState<string>('');
  const [isExporting, setIsExporting] = useState(false);

  const primaryHex = brand?.colorPalette?.[0] || '#06B6D4';
  const darkHex = brand?.colorPalette?.[1] || '#0F172A';

  const headline = pack.visualHeadline || pack.hook;
  const subtext = pack.visualSubtext || pack.cta;
  const kicker = pack.visualKicker || `${brand?.name || 'BLOOM'} · ${pack.platform}`;

  // Prefer newly generated AI image if backdrop is 'ai' or if just generated
  const effectiveBackdrop: BackdropChoice =
    hasGeneratedImage && (backdrop === 'ai' || (!customPhotoUrl && backdrop !== 'brand' && backdrop !== 'botanical' && backdrop !== 'creator'))
      ? 'ai'
      : backdrop === 'ai' && !hasGeneratedImage
      ? 'brand'
      : backdrop;

  const activePhotoSrc =
    effectiveBackdrop === 'ai' && pack.generatedImageUrl
      ? pack.generatedImageUrl
      : effectiveBackdrop === 'custom' && customPhotoUrl
      ? customPhotoUrl
      : effectiveBackdrop === 'botanical'
      ? STUDIO_IMAGES.botanical
      : effectiveBackdrop === 'creator'
      ? STUDIO_IMAGES.creator
      : '';

  const isDisplayingAiAsset = effectiveBackdrop === 'ai' && Boolean(pack.generatedImageUrl);

  const handleRatioChange = (next: AspectRatioChoice) => {
    setLocalRatio(next);
    onUpdatePack?.({ aspectRatio: next });
  };

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setCustomPhotoUrl(String(reader.result || ''));
      setBackdrop('custom');
      setShowTextOverlay(true);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const downloadPng = async () => {
    setIsExporting(true);
    try {
      const { w, h } = getExportDimensions(activeRatio);
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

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

        if (showTextOverlay || !isDisplayingAiAsset) {
          const grad = ctx.createLinearGradient(0, 0, 0, h);
          grad.addColorStop(0, 'rgba(15, 23, 42, 0.35)');
          grad.addColorStop(0.5, 'rgba(15, 23, 42, 0.55)');
          grad.addColorStop(1, 'rgba(15, 23, 42, 0.88)');
          ctx.fillStyle = grad;
          ctx.fillRect(0, 0, w, h);
        }
      } else {
        const grad = ctx.createLinearGradient(0, 0, w, h);
        grad.addColorStop(0, darkHex);
        grad.addColorStop(1, primaryHex);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);

        ctx.fillStyle = 'rgba(255,255,255,0.06)';
        ctx.beginPath();
        ctx.arc(w * 0.85, h * 0.18, w * 0.32, 0, Math.PI * 2);
        ctx.fill();
      }

      if (showTextOverlay || !isDisplayingAiAsset) {
        const pad = Math.round(w * 0.085);
        const contentW = w - pad * 2;

        ctx.fillStyle = 'rgba(255,255,255,0.88)';
        ctx.font = `600 ${Math.round(w * 0.026)}px sans-serif`;
        ctx.fillText(kicker.toUpperCase(), pad, pad + Math.round(w * 0.02));

        const headSize = Math.round(w * (activeRatio === '16:9' ? 0.048 : 0.062));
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
      }

      const link = document.createElement('a');
      link.download = `${pack.platform.toLowerCase().replace(/\s+/g, '-')}-${activeRatio.replace(':', 'x')}-post.png`;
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
      {/* Honest Asset Status Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
          {isDisplayingAiAsset ? (
            <span className="inline-flex items-center gap-1 rounded border border-emerald-500/35 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:border-emerald-400/30 dark:bg-emerald-500/15 dark:text-emerald-300">
              <Sparkles className="h-3 w-3" />
              AI-Generated Image ({pack.generatedImageModel || 'Gemini Image'})
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 dark:border-slate-700 dark:bg-[#131D35] dark:text-slate-300">
              <Layers className="h-3 w-3 text-cyan-500" />
              Editable Layout Preview (Not AI-generated)
            </span>
          )}
          <span className="font-mono tabular-nums text-[11px]">{activeRatio}</span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {onGenerateImage && (
            <button
              type="button"
              onClick={async () => {
                await onGenerateImage();
                setBackdrop('ai');
              }}
              disabled={isGeneratingImage}
              className="inline-flex items-center gap-1 rounded-md border border-cyan-500/40 bg-cyan-50 px-2.5 py-1 text-[11px] font-semibold text-cyan-800 hover:bg-cyan-100 disabled:opacity-50 dark:border-cyan-400/40 dark:bg-cyan-500/15 dark:text-cyan-200 dark:hover:bg-cyan-500/25"
            >
              {isGeneratingImage ? (
                <>
                  <Loader2 className="h-3 w-3 animate-spin" />
                  <span>Generating...</span>
                </>
              ) : (
                <>
                  <Sparkles className="h-3 w-3" />
                  <span>{hasGeneratedImage ? 'Regenerate AI Image' : 'Generate AI Image'}</span>
                </>
              )}
            </button>
          )}

          <select
            value={activeRatio}
            onChange={(e) => handleRatioChange(e.target.value as AspectRatioChoice)}
            aria-label="Aspect ratio"
            className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-mono font-medium text-slate-700 dark:border-slate-700 dark:bg-[#131D35] dark:text-slate-200"
          >
            <option value="1:1">1:1</option>
            <option value="4:5">4:5</option>
            <option value="9:16">9:16</option>
            <option value="16:9">16:9</option>
          </select>

          <select
            value={effectiveBackdrop}
            onChange={(e) => {
              const val = e.target.value as BackdropChoice;
              setBackdrop(val);
              if (val !== 'ai') setShowTextOverlay(true);
            }}
            aria-label="Visual backdrop"
            className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 dark:border-slate-700 dark:bg-[#131D35] dark:text-slate-200"
          >
            {hasGeneratedImage && <option value="ai">AI Generated Asset</option>}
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

          {isDisplayingAiAsset && (
            <button
              type="button"
              onClick={() => setShowTextOverlay((v) => !v)}
              className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-[#131D35] dark:text-slate-200"
            >
              {showTextOverlay ? 'Hide Copy' : 'Overlay Copy'}
            </button>
          )}

          <label
            title="Upload custom background photo"
            className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-[#131D35] dark:text-slate-200 dark:hover:border-cyan-400/40"
          >
            <ImagePlus className="h-3 w-3" />
            <span>Photo</span>
            <input
              type="file"
              accept={IMAGE_FILE_ACCEPT}
              onChange={handlePhotoUpload}
              className="sr-only"
            />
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

      {/* Honest Image Fallback Reason Notice */}
      {pack.imageGenerationStatus === 'preview_only' && pack.imageUnavailableReason && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-50/70 px-3 py-2 text-[11px] text-amber-900 dark:border-amber-400/25 dark:bg-amber-500/10 dark:text-amber-200">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            AI image generation unavailable right now ({pack.imageUnavailableReason}). Showing an editable layout preview instead.
          </span>
        </div>
      )}

      {/* Rendered Interactive Social Graphic */}
      <div className="flex justify-center">
        <div
          className={`relative overflow-hidden rounded-lg border border-slate-200/80 shadow-sm dark:border-slate-700 ${getPreviewContainerClass(
            activeRatio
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
              {(showTextOverlay || !isDisplayingAiAsset) && (
                <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/45 to-slate-950/30" />
              )}
            </>
          )}

          {!activePhotoSrc && (
            <div
              className="pointer-events-none absolute -top-12 -right-12 h-40 w-40 rounded-full bg-white/10"
              aria-hidden="true"
            />
          )}

          {(showTextOverlay || !isDisplayingAiAsset) && (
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
                    activeRatio === '16:9' ? 'text-base sm:text-lg' : 'text-lg sm:text-xl'
                  }`}
                >
                  {headline}
                </p>
                <p className="mt-2 text-xs leading-relaxed text-slate-200 line-clamp-2">
                  {subtext}
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
