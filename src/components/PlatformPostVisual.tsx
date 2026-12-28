import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  CalendarPlus,
  Check,
  Code2,
  Copy,
  Download,
  FileText,
  ImagePlus,
  Layers,
  Loader2,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import {
  AspectRatioChoice,
  BrandProfile,
  FallbackCandidate,
  PlatformContentPack,
  VisualRenderMode,
} from '../types/bloom';
import { IMAGE_FILE_ACCEPT } from '../utils/fileHelpers';
import { copyTextToClipboard } from '../utils/clipboard';
import {
  ASPECT_RATIO_SPECS,
  buildFallbackHtmlDocument,
  buildFallbackSvgDataUrl,
  buildFallbackSvgMarkup,
  getDefaultAspectRatioForPlatform,
  normalizeAspectRatio,
} from '../utils/visualFallback';

interface PlatformPostVisualProps {
  pack: PlatformContentPack;
  brand: BrandProfile | null;
  onUpdatePack?: (patch: Partial<PlatformContentPack>) => void;
  onGenerateImage?: () => Promise<void>;
  isGeneratingImage?: boolean;
  imageFallbackCandidates?: FallbackCandidate[];
  onSelectImageFallback?: (cand: FallbackCandidate) => Promise<void>;
  onSendToCalendar?: (pack: PlatformContentPack) => void;
}

type BackdropChoice = 'ai' | 'brand' | 'product' | 'botanical' | 'creator' | 'custom';
type VisualStyleChoice = 'editorial_photo' | 'bold_typography' | 'data_card' | 'quote_frame';

const STUDIO_IMAGES = {
  botanical: '/src/assets/images/sample_product_post_1796837536209.jpg',
  creator: '/src/assets/images/sample_creator_desk_1796837536770.jpg',
};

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

function getPreviewContainerClass(aspectRatio: AspectRatioChoice): string {
  switch (aspectRatio) {
    case '9:16':
      return 'aspect-[9/16] max-w-[230px]';
    case '2:3':
      return 'aspect-[2/3] max-w-[240px]';
    case '16:9':
      return 'aspect-video w-full';
    case '4:5':
      return 'aspect-[4/5] max-w-[280px]';
    default:
      return 'aspect-square max-w-[290px]';
  }
}

function triggerFileDownload(filename: string, contentUrlOrData: string, mimeType?: string) {
  const link = document.createElement('a');
  link.download = filename;
  if (mimeType) {
    const blob = new Blob([contentUrlOrData], { type: mimeType });
    const url = URL.createObjectURL(blob);
    link.href = url;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } else {
    link.href = contentUrlOrData;
    link.click();
  }
}

export const PlatformPostVisual: React.FC<PlatformPostVisualProps> = ({
  pack,
  brand,
  onUpdatePack,
  onGenerateImage,
  isGeneratingImage = false,
  imageFallbackCandidates = [],
  onSelectImageFallback,
  onSendToCalendar,
}) => {
  const activeRatio: AspectRatioChoice = useMemo(
    () =>
      pack.aspectRatio
        ? normalizeAspectRatio(pack.aspectRatio, pack.platform)
        : getDefaultAspectRatioForPlatform(pack.platform),
    [pack.aspectRatio, pack.platform]
  );

  const hasGeneratedImage =
    pack.imageGenerationStatus === 'generated' && Boolean(pack.generatedImageUrl);

  const defaultRenderMode: VisualRenderMode = hasGeneratedImage
    ? 'ai_image'
    : pack.visualRenderMode ||
      (pack.imageGenerationStatus === 'svg_design'
        ? 'svg_design'
        : pack.imageGenerationStatus === 'text_only'
        ? 'text_concept'
        : 'html_css_preview');

  const [renderMode, setRenderMode] = useState<VisualRenderMode>(defaultRenderMode);
  const [backdrop, setBackdrop] = useState<BackdropChoice>(
    hasGeneratedImage
      ? 'ai'
      : pack.productImageUrl
      ? 'product'
      : pack.visualStyle === 'editorial_photo'
      ? 'botanical'
      : 'brand'
  );
  const [styleChoice, setStyleChoice] = useState<VisualStyleChoice>(
    pack.visualStyle || 'editorial_photo'
  );
  const [showTextOverlay, setShowTextOverlay] = useState<boolean>(!hasGeneratedImage);
  const [showDesignEditor, setShowDesignEditor] = useState<boolean>(false);
  const [customPhotoUrl, setCustomPhotoUrl] = useState<string>(pack.productImageUrl || '');
  const [isExporting, setIsExporting] = useState(false);
  const [copiedPrompt, setCopiedPrompt] = useState(false);

  const primaryHex = brand?.colorPalette?.[0] || '#06B6D4';
  const darkHex = brand?.colorPalette?.[1] || '#0F172A';
  const accentHex = brand?.colorPalette?.[2] || '#8B5CF6';

  const headline = pack.visualHeadline || pack.hook;
  const subtext = pack.visualSubtext || pack.cta;
  const kicker = pack.visualKicker || `${brand?.name || 'BLOOM'} · ${pack.platform}`;
  const logoBadge = pack.brandLogoText || brand?.name || 'BLOOM';
  const productPhoto = customPhotoUrl || pack.productImageUrl || '';

  // Effective render mode respects whether an AI image actually exists
  const effectiveRenderMode: VisualRenderMode =
    renderMode === 'ai_image' && !hasGeneratedImage
      ? pack.visualRenderMode && pack.visualRenderMode !== 'ai_image'
        ? pack.visualRenderMode
        : 'html_css_preview'
      : hasGeneratedImage && pack.visualRenderMode === 'ai_image' && renderMode !== 'svg_design' && renderMode !== 'text_concept' && renderMode !== 'html_css_preview'
      ? 'ai_image'
      : renderMode;

  const effectiveBackdrop: BackdropChoice =
    hasGeneratedImage && backdrop === 'ai'
      ? 'ai'
      : backdrop === 'ai' && !hasGeneratedImage
      ? productPhoto
        ? 'product'
        : 'brand'
      : backdrop;

  const activePhotoSrc =
    effectiveRenderMode === 'ai_image' && pack.generatedImageUrl
      ? pack.generatedImageUrl
      : effectiveBackdrop === 'product' && productPhoto
      ? productPhoto
      : effectiveBackdrop === 'custom' && customPhotoUrl
      ? customPhotoUrl
      : effectiveBackdrop === 'botanical'
      ? STUDIO_IMAGES.botanical
      : effectiveBackdrop === 'creator'
      ? STUDIO_IMAGES.creator
      : '';

  const isDisplayingAiAsset =
    effectiveRenderMode === 'ai_image' && hasGeneratedImage && Boolean(pack.generatedImageUrl);

  const honestAssetLabel = isDisplayingAiAsset
    ? `AI-generated image (${pack.generatedImageModel || 'Gemini Image'})`
    : effectiveRenderMode === 'svg_design'
    ? 'SVG-generated design'
    : effectiveRenderMode === 'text_concept'
    ? 'Text-only creative concept'
    : 'Editable HTML/CSS preview';

  const fallbackCardInput = useMemo(
    () => ({
      platform: pack.platform,
      format: pack.format,
      aspectRatio: activeRatio,
      visualStyle: styleChoice,
      creativeObjective: pack.creativeObjective,
      kicker,
      headline,
      subtext,
      cta: pack.cta,
      brandName: brand?.name,
      brandLogoText: logoBadge,
      primaryColor: primaryHex,
      secondaryColor: darkHex,
      accentColor: accentHex,
      productImageUrl: productPhoto || undefined,
    }),
    [
      pack.platform,
      pack.format,
      pack.creativeObjective,
      pack.cta,
      activeRatio,
      styleChoice,
      kicker,
      headline,
      subtext,
      brand?.name,
      logoBadge,
      primaryHex,
      darkHex,
      accentHex,
      productPhoto,
    ]
  );

  const svgDataUrl = useMemo(() => buildFallbackSvgDataUrl(fallbackCardInput), [fallbackCardInput]);

  const handleModeSwitch = (nextMode: VisualRenderMode) => {
    if (nextMode === 'ai_image' && !hasGeneratedImage) return;
    setRenderMode(nextMode);
    if (nextMode === 'ai_image') {
      setBackdrop('ai');
    } else if (nextMode === 'html_css_preview' && backdrop === 'ai') {
      setBackdrop(productPhoto ? 'product' : 'brand');
      setShowTextOverlay(true);
    }
    onUpdatePack?.({
      visualRenderMode: nextMode,
      visualAssetLabel:
        nextMode === 'ai_image'
          ? 'AI-generated image'
          : nextMode === 'svg_design'
          ? 'SVG-generated design'
          : nextMode === 'text_concept'
          ? 'Text-only creative concept'
          : 'Editable HTML/CSS preview',
    });
  };

  const handleRatioChange = (next: AspectRatioChoice) => {
    onUpdatePack?.({ aspectRatio: next });
  };

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      setCustomPhotoUrl(dataUrl);
      setBackdrop('custom');
      setRenderMode('html_css_preview');
      setShowTextOverlay(true);
      onUpdatePack?.({
        productImageUrl: dataUrl,
        imageGenerationStatus: hasGeneratedImage ? pack.imageGenerationStatus : 'data_driven',
        visualRenderMode: 'html_css_preview',
        visualAssetLabel: 'Editable HTML/CSS preview',
      });
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const downloadPng = async () => {
    setIsExporting(true);
    try {
      const { width: w, height: h } = ASPECT_RATIO_SPECS[activeRatio];
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      if (effectiveRenderMode === 'svg_design') {
        const img = new Image();
        await new Promise<void>((resolve, reject) => {
          img.onload = () => resolve();
          img.onerror = () => reject(new Error('SVG export failed'));
          img.src = svgDataUrl;
        });
        ctx.drawImage(img, 0, 0, w, h);
      } else {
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
          grad.addColorStop(0.65, primaryHex);
          grad.addColorStop(1, accentHex);
          ctx.fillStyle = grad;
          ctx.fillRect(0, 0, w, h);

          ctx.fillStyle = 'rgba(255,255,255,0.08)';
          ctx.beginPath();
          ctx.arc(w * 0.85, h * 0.18, w * 0.3, 0, Math.PI * 2);
          ctx.fill();
        }

        if (showTextOverlay || !isDisplayingAiAsset) {
          const pad = Math.round(w * 0.085);
          const contentW = w - pad * 2;

          ctx.fillStyle = 'rgba(255,255,255,0.92)';
          ctx.font = `700 ${Math.round(w * 0.026)}px sans-serif`;
          ctx.fillText(`${logoBadge.toUpperCase()} · ${kicker.toUpperCase()}`, pad, pad + Math.round(w * 0.02));

          const headSize = Math.round(w * (activeRatio === '16:9' ? 0.048 : 0.058));
          ctx.fillStyle = '#FFFFFF';
          ctx.font = `700 ${headSize}px sans-serif`;
          const headLines = wrapCanvasText(ctx, headline, contentW).slice(0, 5);
          const lineHeight = headSize * 1.2;
          const startY =
            styleChoice === 'quote_frame'
              ? h * 0.42 - (headLines.length * lineHeight) / 2
              : h - pad - headLines.length * lineHeight - Math.round(w * 0.15);

          headLines.forEach((ln, idx) => {
            ctx.fillText(ln, pad, startY + idx * lineHeight);
          });

          const subSize = Math.round(w * 0.027);
          ctx.fillStyle = 'rgba(226, 232, 240, 0.94)';
          ctx.font = `500 ${subSize}px sans-serif`;
          const subLines = wrapCanvasText(ctx, subtext, contentW).slice(0, 2);
          subLines.forEach((ln, idx) => {
            ctx.fillText(
              ln,
              pad,
              startY + headLines.length * lineHeight + Math.round(w * 0.03) + idx * (subSize * 1.35)
            );
          });

          if (pack.cta) {
            const ctaY = h - pad - Math.round(w * 0.02);
            ctx.fillStyle = primaryHex;
            ctx.fillRect(pad, ctaY - Math.round(w * 0.052), Math.min(contentW, Math.round(w * 0.56)), Math.round(w * 0.068));
            ctx.fillStyle = '#FFFFFF';
            ctx.font = `700 ${Math.round(w * 0.024)}px sans-serif`;
            ctx.fillText(pack.cta.slice(0, 36), pad + Math.round(w * 0.024), ctaY - Math.round(w * 0.01));
          }
        }
      }

      const fileBase = `${pack.platform.toLowerCase().replace(/\s+/g, '-')}-${activeRatio.replace(':', 'x')}`;
      triggerFileDownload(`${fileBase}-post.png`, canvas.toDataURL('image/png'));
    } catch {
      // Fallback gracefully if cross-origin asset blocks canvas readback
    } finally {
      setIsExporting(false);
    }
  };

  const downloadSvg = () => {
    const svg = buildFallbackSvgMarkup(fallbackCardInput);
    const fileBase = `${pack.platform.toLowerCase().replace(/\s+/g, '-')}-${activeRatio.replace(':', 'x')}`;
    triggerFileDownload(`${fileBase}-design.svg`, svg, 'image/svg+xml;charset=utf-8');
  };

  const downloadHtml = () => {
    const html = buildFallbackHtmlDocument(fallbackCardInput);
    const fileBase = `${pack.platform.toLowerCase().replace(/\s+/g, '-')}-${activeRatio.replace(':', 'x')}`;
    triggerFileDownload(`${fileBase}-card.html`, html, 'text/html;charset=utf-8');
  };

  const showFallbackNotice = !isDisplayingAiAsset && Boolean(pack.imageUnavailableReason);

  return (
    <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/75 p-4 dark:border-slate-800 dark:bg-[#0D1528]/80">
      {/* Honest Output Classification Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
          {isDisplayingAiAsset ? (
            <span className="inline-flex items-center gap-1 rounded border border-emerald-500/35 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:border-emerald-400/30 dark:bg-emerald-500/15 dark:text-emerald-300">
              <Sparkles className="h-3 w-3" />
              <span>{honestAssetLabel}</span>
            </span>
          ) : effectiveRenderMode === 'svg_design' ? (
            <span className="inline-flex items-center gap-1 rounded border border-violet-500/35 bg-violet-50 px-2 py-0.5 text-[11px] font-semibold text-violet-700 dark:border-violet-400/30 dark:bg-violet-500/15 dark:text-violet-300">
              <Code2 className="h-3 w-3" />
              <span>{honestAssetLabel}</span>
            </span>
          ) : effectiveRenderMode === 'text_concept' ? (
            <span className="inline-flex items-center gap-1 rounded border border-amber-500/35 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:border-amber-400/30 dark:bg-amber-500/15 dark:text-amber-300">
              <FileText className="h-3 w-3" />
              <span>{honestAssetLabel}</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded border border-cyan-500/35 bg-cyan-50 px-2 py-0.5 text-[11px] font-semibold text-cyan-800 dark:border-cyan-400/30 dark:bg-cyan-500/15 dark:text-cyan-300">
              <Layers className="h-3 w-3" />
              <span>{honestAssetLabel}</span>
            </span>
          )}
          <span className="font-mono tabular-nums text-[11px]">
            {activeRatio} · {ASPECT_RATIO_SPECS[activeRatio].width}×{ASPECT_RATIO_SPECS[activeRatio].height}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {onGenerateImage && (
            <button
              type="button"
              onClick={async () => {
                await onGenerateImage();
                setRenderMode('ai_image');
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
            <option value="1:1">1:1 Square</option>
            <option value="4:5">4:5 Portrait</option>
            <option value="9:16">9:16 Vertical</option>
            <option value="16:9">16:9 Landscape</option>
            <option value="2:3">2:3 Pinterest</option>
          </select>

          <button
            type="button"
            onClick={() => setShowDesignEditor((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
              showDesignEditor
                ? 'border-cyan-500 bg-cyan-50 text-cyan-800 dark:border-cyan-400 dark:bg-cyan-500/15 dark:text-cyan-200'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-[#131D35] dark:text-slate-200'
            }`}
          >
            <SlidersHorizontal className="h-3 w-3" />
            <span>Edit Design</span>
          </button>

          <label
            title="Upload product photo or brand asset"
            className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-[#131D35] dark:text-slate-200 dark:hover:border-cyan-400/40"
          >
            <ImagePlus className="h-3 w-3" />
            <span>Asset</span>
            <input
              type="file"
              accept={IMAGE_FILE_ACCEPT}
              onChange={handlePhotoUpload}
              className="sr-only"
            />
          </label>

          {onSendToCalendar && (
            <button
              type="button"
              onClick={() => onSendToCalendar(pack)}
              title="Send visual concept to Campaign Plan"
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:border-cyan-500/40 dark:border-slate-700 dark:bg-[#131D35] dark:text-slate-200"
            >
              <CalendarPlus className="h-3 w-3 text-cyan-500" />
              <span>Plan</span>
            </button>
          )}
        </div>
      </div>

      {/* Render Mode Selector (Levels 1–4 Honest Switcher + Downloads) */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-y border-slate-200/80 py-2 dark:border-slate-800/80">
        <div className="flex flex-wrap items-center gap-1">
          {hasGeneratedImage && (
            <button
              type="button"
              onClick={() => handleModeSwitch('ai_image')}
              className={`rounded-md px-2 py-1 text-[11px] font-medium ${
                effectiveRenderMode === 'ai_image'
                  ? 'bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950'
                  : 'bg-white text-slate-600 border border-slate-200 dark:bg-[#131D35] dark:text-slate-300 dark:border-slate-700'
              }`}
            >
              AI Image
            </button>
          )}
          <button
            type="button"
            onClick={() => handleModeSwitch('html_css_preview')}
            className={`rounded-md px-2 py-1 text-[11px] font-medium ${
              effectiveRenderMode === 'html_css_preview'
                ? 'bg-cyan-600 text-white dark:bg-cyan-500 dark:text-slate-950'
                : 'bg-white text-slate-600 border border-slate-200 dark:bg-[#131D35] dark:text-slate-300 dark:border-slate-700'
            }`}
          >
            HTML/CSS Card
          </button>
          <button
            type="button"
            onClick={() => handleModeSwitch('svg_design')}
            className={`rounded-md px-2 py-1 text-[11px] font-medium ${
              effectiveRenderMode === 'svg_design'
                ? 'bg-violet-600 text-white dark:bg-violet-500 dark:text-slate-950'
                : 'bg-white text-slate-600 border border-slate-200 dark:bg-[#131D35] dark:text-slate-300 dark:border-slate-700'
            }`}
          >
            SVG Design
          </button>
          <button
            type="button"
            onClick={() => handleModeSwitch('text_concept')}
            className={`rounded-md px-2 py-1 text-[11px] font-medium ${
              effectiveRenderMode === 'text_concept'
                ? 'bg-amber-600 text-white dark:bg-amber-500 dark:text-slate-950'
                : 'bg-white text-slate-600 border border-slate-200 dark:bg-[#131D35] dark:text-slate-300 dark:border-slate-700'
            }`}
          >
            Creative Package
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {effectiveRenderMode === 'html_css_preview' && (
            <>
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
                {productPhoto && <option value="product">Uploaded Asset</option>}
                <option value="brand">Brand Gradient</option>
                <option value="botanical">Botanical Photo</option>
                <option value="creator">Creator Desk Photo</option>
                {customPhotoUrl && <option value="custom">Custom Photo</option>}
              </select>

              <select
                value={styleChoice}
                onChange={(e) => {
                  const nextStyle = e.target.value as VisualStyleChoice;
                  setStyleChoice(nextStyle);
                  onUpdatePack?.({ visualStyle: nextStyle });
                }}
                aria-label="Visual layout"
                className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 dark:border-slate-700 dark:bg-[#131D35] dark:text-slate-200"
              >
                <option value="editorial_photo">Editorial</option>
                <option value="bold_typography">Typography</option>
                <option value="quote_frame">Quote Frame</option>
                <option value="data_card">Insight Card</option>
              </select>
            </>
          )}

          {isDisplayingAiAsset && (
            <button
              type="button"
              onClick={() => setShowTextOverlay((v) => !v)}
              className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-[#131D35] dark:text-slate-200"
            >
              {showTextOverlay ? 'Hide Copy' : 'Overlay Copy'}
            </button>
          )}

          <button
            type="button"
            onClick={downloadPng}
            disabled={isExporting || effectiveRenderMode === 'text_concept'}
            className="inline-flex items-center gap-1 rounded-md bg-cyan-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-cyan-500 disabled:opacity-45 dark:bg-cyan-500 dark:text-slate-950 whitespace-nowrap"
          >
            <Download className="h-3 w-3" />
            <span>{isExporting ? 'Saving...' : 'PNG'}</span>
          </button>
          <button
            type="button"
            onClick={downloadSvg}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-[#131D35] dark:text-slate-200"
          >
            <span>SVG</span>
          </button>
          <button
            type="button"
            onClick={downloadHtml}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-[#131D35] dark:text-slate-200"
          >
            <span>HTML</span>
          </button>
        </div>
      </div>

      {/* Inline Editable Design Controls */}
      {showDesignEditor && (
        <div className="grid grid-cols-1 gap-2.5 rounded-lg border border-slate-200 bg-white p-3 text-xs sm:grid-cols-2 dark:border-slate-700 dark:bg-[#080D1A]">
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Brand / Logo Text
            </label>
            <input
              type="text"
              value={pack.brandLogoText ?? brand?.name ?? ''}
              onChange={(e) => onUpdatePack?.({ brandLogoText: e.target.value })}
              placeholder="Brand logo mark"
              className="w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-[#0D1528] dark:text-slate-100"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Kicker / Tagline
            </label>
            <input
              type="text"
              value={pack.visualKicker ?? kicker}
              onChange={(e) => onUpdatePack?.({ visualKicker: e.target.value })}
              className="w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-[#0D1528] dark:text-slate-100"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Visual Headline
            </label>
            <input
              type="text"
              value={pack.visualHeadline ?? pack.hook}
              onChange={(e) => onUpdatePack?.({ visualHeadline: e.target.value })}
              className="w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-[#0D1528] dark:text-slate-100"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Supporting Text
            </label>
            <input
              type="text"
              value={pack.visualSubtext ?? pack.cta}
              onChange={(e) => onUpdatePack?.({ visualSubtext: e.target.value })}
              className="w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-[#0D1528] dark:text-slate-100"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Call-to-Action Pill
            </label>
            <input
              type="text"
              value={pack.cta}
              onChange={(e) => onUpdatePack?.({ cta: e.target.value })}
              className="w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-[#0D1528] dark:text-slate-100"
            />
          </div>
        </div>
      )}

      {/* Honest Fallback Notice & Recovery Actions When AI Image Failed */}
      {showFallbackNotice && (
        <div className="space-y-2 rounded-lg border border-amber-500/35 bg-amber-50/80 px-3 py-2.5 text-[11px] text-amber-950 dark:border-amber-400/25 dark:bg-amber-500/10 dark:text-amber-200">
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
            <div>
              <p className="font-semibold">
                AI image model unavailable ({pack.imageUnavailableReason}).
              </p>
              <p className="mt-0.5 opacity-90">
                Showing an {honestAssetLabel.toLowerCase()} with your brand palette, typography, and prompt preserved.
              </p>
              {pack.attemptedImageModels && pack.attemptedImageModels.length > 0 && (
                <p className="mt-0.5 font-mono text-[10px] opacity-80">
                  Attempted: {pack.attemptedImageModels.join(' → ')}
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {onGenerateImage && (
              <button
                type="button"
                onClick={onGenerateImage}
                disabled={isGeneratingImage}
                className="inline-flex items-center gap-1 rounded bg-amber-700 px-2 py-1 text-[10px] font-semibold text-white hover:bg-amber-600 dark:bg-amber-500 dark:text-slate-950"
              >
                <RefreshCw className="h-3 w-3" />
                <span>Retry AI Image</span>
              </button>
            )}
            {onSelectImageFallback &&
              imageFallbackCandidates.slice(0, 2).map((cand) => (
                <button
                  key={`${cand.providerId}:${cand.modelId}`}
                  type="button"
                  disabled={isGeneratingImage}
                  onClick={() => onSelectImageFallback(cand)}
                  className="inline-flex items-center gap-1 rounded border border-amber-400/60 bg-white px-2 py-1 text-[10px] font-semibold text-amber-900 hover:bg-amber-100 dark:border-amber-400/30 dark:bg-slate-900 dark:text-amber-200"
                >
                  <span>Try {cand.modelName}</span>
                </button>
              ))}
            <button
              type="button"
              onClick={() => handleModeSwitch('svg_design')}
              className="rounded border border-violet-400/50 bg-white px-2 py-1 text-[10px] font-medium text-violet-800 hover:bg-violet-50 dark:border-violet-400/30 dark:bg-slate-900 dark:text-violet-200"
            >
              View SVG Design
            </button>
          </div>
        </div>
      )}

      {/* Rendered Output Canvas (Levels 1–4) */}
      {effectiveRenderMode === 'text_concept' ? (
        <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-4 text-xs dark:border-slate-700 dark:bg-[#080D1A]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2 dark:border-slate-800">
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              Level 4 · Complete Creative Package ({pack.platform} · {activeRatio})
            </span>
            <button
              type="button"
              onClick={async () => {
                const ok = await copyTextToClipboard(
                  pack.imageGenerationPrompt || pack.visualDirection
                );
                if (ok) {
                  setCopiedPrompt(true);
                  setTimeout(() => setCopiedPrompt(false), 1500);
                }
              }}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-cyan-700 hover:underline dark:text-cyan-300"
            >
              {copiedPrompt ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
              <span>{copiedPrompt ? 'Copied Prompt' : 'Copy Image Prompt'}</span>
            </button>
          </div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div>
              <p className="font-semibold text-slate-800 dark:text-slate-200">Headline &amp; Hook</p>
              <p className="mt-0.5 text-slate-600 dark:text-slate-400">{headline}</p>
            </div>
            <div>
              <p className="font-semibold text-slate-800 dark:text-slate-200">Objective &amp; CTA</p>
              <p className="mt-0.5 text-slate-600 dark:text-slate-400">
                {pack.creativeObjective || 'Engagement'} · {pack.cta}
              </p>
            </div>
            <div className="sm:col-span-2">
              <p className="font-semibold text-slate-800 dark:text-slate-200">Layout Instructions</p>
              <p className="mt-0.5 text-slate-600 dark:text-slate-400">
                {pack.compositionInstructions || pack.visualDirection}
              </p>
            </div>
            <div className="sm:col-span-2">
              <p className="font-semibold text-slate-800 dark:text-slate-200">
                Colour &amp; Typography Spec
              </p>
              <p className="mt-0.5 text-slate-600 dark:text-slate-400">
                {pack.colorTypographySpec ||
                  `Primary ${primaryHex}, Surface ${darkHex}, Accent ${accentHex}. Headline sans-serif bold with crisp high-contrast CTA.`}
              </p>
            </div>
            {pack.imageGenerationPrompt && (
              <div className="sm:col-span-2 rounded bg-slate-50 p-2.5 dark:bg-[#0D1528]">
                <p className="font-semibold text-slate-800 dark:text-slate-200">
                  Image-Generation Prompt
                </p>
                <p className="mt-0.5 text-slate-600 dark:text-slate-400">
                  {pack.imageGenerationPrompt}
                </p>
              </div>
            )}
          </div>
        </div>
      ) : effectiveRenderMode === 'svg_design' ? (
        <div className="flex justify-center">
          <div
            className={`overflow-hidden rounded-lg border border-slate-200/80 shadow-sm dark:border-slate-700 ${getPreviewContainerClass(
              activeRatio
            )}`}
          >
            <img
              src={svgDataUrl}
              alt={`${pack.platform} SVG design preview: ${headline}`}
              className="h-full w-full object-contain"
            />
          </div>
        </div>
      ) : (
        <div className="flex justify-center">
          <div
            className={`relative overflow-hidden rounded-lg border border-slate-200/80 shadow-sm dark:border-slate-700 ${getPreviewContainerClass(
              activeRatio
            )}`}
            style={
              !activePhotoSrc
                ? {
                    background: `linear-gradient(135deg, ${darkHex} 0%, ${primaryHex} 70%, ${accentHex} 100%)`,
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
                <div className="flex items-center justify-between gap-2">
                  <span className="rounded bg-white/15 px-2 py-0.5 text-[10px] font-bold tracking-wider text-white uppercase backdrop-blur-xs">
                    {logoBadge}
                  </span>
                  <span className="text-[10px] font-semibold tracking-wider text-white/85 uppercase truncate">
                    {pack.platform} · {activeRatio}
                  </span>
                </div>

                <div className={styleChoice === 'quote_frame' ? 'my-auto py-4' : 'mt-auto'}>
                  <p className="mb-1 text-[10px] font-semibold tracking-wider text-cyan-200 uppercase">
                    {kicker}
                  </p>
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
                  {pack.cta && (
                    <span
                      className="mt-3 inline-block rounded-md px-2.5 py-1 text-[11px] font-semibold text-white"
                      style={{ backgroundColor: primaryHex }}
                    >
                      {pack.cta}
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
