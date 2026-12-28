import {
  BrandProfile,
  PlatformContentPack,
  SocialPlatform,
  StudioDeliverable,
} from '../types/bloom';

export type VisualAspectRatio = '1:1' | '4:5' | '9:16' | '16:9' | '2:3';
export type VisualStyleKind = 'editorial_photo' | 'bold_typography' | 'data_card' | 'quote_frame';

export interface AspectRatioSpec {
  ratio: VisualAspectRatio;
  label: string;
  dimensionsLabel: string;
  width: number;
  height: number;
  cssAspectClass: string;
  platformsHint: string;
}

export const ASPECT_RATIO_SPECS: Record<VisualAspectRatio, AspectRatioSpec> = {
  '1:1': {
    ratio: '1:1',
    label: 'Square 1:1',
    dimensionsLabel: '1080 × 1080 px',
    width: 1080,
    height: 1080,
    cssAspectClass: 'aspect-square',
    platformsHint: 'Instagram Feed · LinkedIn · Facebook',
  },
  '4:5': {
    ratio: '4:5',
    label: 'Portrait 4:5',
    dimensionsLabel: '1080 × 1350 px',
    width: 1080,
    height: 1350,
    cssAspectClass: 'aspect-[4/5]',
    platformsHint: 'Instagram Feed · LinkedIn · Facebook',
  },
  '9:16': {
    ratio: '9:16',
    label: 'Vertical 9:16',
    dimensionsLabel: '1080 × 1920 px',
    width: 1080,
    height: 1920,
    cssAspectClass: 'aspect-[9/16]',
    platformsHint: 'Reels · TikTok · Shorts · Stories',
  },
  '16:9': {
    ratio: '16:9',
    label: 'Landscape 16:9',
    dimensionsLabel: '1920 × 1080 px',
    width: 1920,
    height: 1080,
    cssAspectClass: 'aspect-video',
    platformsHint: 'YouTube Thumbnail · X · LinkedIn Banner',
  },
  '2:3': {
    ratio: '2:3',
    label: 'Pin Vertical 2:3',
    dimensionsLabel: '1000 × 1500 px',
    width: 1000,
    height: 1500,
    cssAspectClass: 'aspect-[2/3]',
    platformsHint: 'Pinterest Standard Pin',
  },
};

export function getDefaultAspectRatioForPlatform(platform: string): VisualAspectRatio {
  switch (platform) {
    case 'Pinterest':
      return '2:3';
    case 'TikTok':
    case 'YouTube Shorts':
    case 'Snapchat':
      return '9:16';
    case 'YouTube':
    case 'X':
      return '16:9';
    case 'Facebook':
    case 'Threads':
      return '1:1';
    case 'Instagram':
    case 'LinkedIn':
    default:
      return '4:5';
  }
}

export function normalizeAspectRatio(raw?: string, platform = 'Instagram'): VisualAspectRatio {
  if (raw === '1:1' || raw === '4:5' || raw === '9:16' || raw === '16:9' || raw === '2:3') {
    return raw;
  }
  return getDefaultAspectRatioForPlatform(platform);
}

function escapeXml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeHtml(str: string): string {
  return escapeXml(str);
}

function isSafeHex(hex?: string): string | null {
  if (!hex || typeof hex !== 'string') return null;
  const trimmed = hex.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed;
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) return trimmed;
  return null;
}

function sanitizeImageDataUrl(url?: string): string | null {
  if (!url || typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return trimmed;
  }
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  return null;
}

function wrapTextLines(text: string, maxCharsPerLine: number, maxLines: number): string[] {
  const clean = (text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const words = clean.split(' ');
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    if (lines.length >= maxLines) break;
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxCharsPerLine) {
      current = candidate;
    } else {
      if (current) {
        lines.push(current);
        current = word.slice(0, maxCharsPerLine);
      } else {
        lines.push(word.slice(0, maxCharsPerLine));
        current = '';
      }
      if (lines.length === maxLines) {
        current = '';
        break;
      }
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  if (lines.length === maxLines && words.join(' ').length > lines.join(' ').length) {
    const last = lines[lines.length - 1];
    lines[lines.length - 1] = last.length > 3 ? `${last.slice(0, -1)}…` : last;
  }
  return lines;
}

export interface FallbackVisualCardInput {
  platform: string;
  format?: string;
  aspectRatio?: VisualAspectRatio | string;
  visualStyle?: VisualStyleKind | string;
  creativeObjective?: string;
  kicker?: string;
  headline: string;
  subtext?: string;
  cta?: string;
  brandName?: string;
  brandLogoText?: string;
  primaryColor?: string;
  secondaryColor?: string;
  accentColor?: string;
  productImageUrl?: string;
  assetLabel?: string;
  chartPoints?: Array<{ label: string; value: number }>;
}

/**
 * Level 3 / Level 2 SVG visual post card builder.
 * Produces clean, downloadable vector graphics using brand colors, typography hierarchy,
 * platform dimensions, CTA pill, and optional embedded product/uploaded image or chart motif.
 */
export function buildFallbackSvgMarkup(input: FallbackVisualCardInput): string {
  const ratio = normalizeAspectRatio(input.aspectRatio, input.platform);
  const spec = ASPECT_RATIO_SPECS[ratio];
  const w = spec.width;
  const h = spec.height;
  const isLandscape = ratio === '16:9';
  const isTall = ratio === '9:16' || ratio === '2:3';

  const primary = isSafeHex(input.primaryColor) || '#059669';
  const secondary = isSafeHex(input.secondaryColor) || '#0f172a';
  const accent = isSafeHex(input.accentColor) || '#10b981';
  const safeImage = sanitizeImageDataUrl(input.productImageUrl);

  const brandBadge = (input.brandLogoText || input.brandName || 'BRAND').trim().slice(0, 28);
  const kicker = (input.kicker || input.creativeObjective || input.format || input.platform)
    .trim()
    .slice(0, 42);
  const headline = (input.headline || 'High-Impact Social Post').trim();
  const subtext = (input.subtext || '').trim();
  const cta = (input.cta || 'Learn More').trim().slice(0, 34);
  const styleKind: VisualStyleKind =
    input.visualStyle === 'bold_typography' ||
    input.visualStyle === 'data_card' ||
    input.visualStyle === 'quote_frame'
      ? input.visualStyle
      : 'editorial_photo';

  const pad = Math.round(w * 0.075);
  const headlineFontSize = isLandscape ? 54 : isTall ? 66 : 60;
  const maxCharsHeadline = isLandscape ? 28 : 20;
  const headlineLines = wrapTextLines(headline, maxCharsHeadline, isLandscape ? 3 : 4);
  const subtextFontSize = isLandscape ? 26 : 30;
  const subtextLines = wrapTextLines(subtext, isLandscape ? 46 : 36, 3);

  const headlineBlockY = isTall
    ? Math.round(h * 0.42)
    : isLandscape
      ? Math.round(h * 0.34)
      : Math.round(h * 0.38);
  const lineGap = Math.round(headlineFontSize * 1.18);
  const afterHeadlineY = headlineBlockY + headlineLines.length * lineGap + 24;
  const subtextGap = Math.round(subtextFontSize * 1.38);

  const chartPoints =
    Array.isArray(input.chartPoints) && input.chartPoints.length > 0
      ? input.chartPoints.slice(0, 5)
      : styleKind === 'data_card'
        ? [
            { label: 'Wk 1', value: 42 },
            { label: 'Wk 2', value: 58 },
            { label: 'Wk 3', value: 76 },
            { label: 'Wk 4', value: 94 },
          ]
        : [];
  const maxChartVal = Math.max(1, ...chartPoints.map((c) => c.value));

  const chartSvg =
    chartPoints.length > 0
      ? (() => {
          const boxW = w - pad * 2;
          const boxH = isLandscape ? 140 : 190;
          const boxX = pad;
          const boxY = h - pad - 140 - boxH;
          const barSlot = boxW / chartPoints.length;
          const bars = chartPoints
            .map((pt, idx) => {
              const barW = Math.min(84, barSlot * 0.52);
              const barH = Math.max(18, Math.round((pt.value / maxChartVal) * (boxH - 54)));
              const bx = Math.round(boxX + idx * barSlot + (barSlot - barW) / 2);
              const by = boxY + boxH - 34 - barH;
              return `<rect x="${bx}" y="${by}" width="${barW}" height="${barH}" rx="10" fill="${idx === chartPoints.length - 1 ? accent : 'rgba(255,255,255,0.28)'}" />
                <text x="${bx + barW / 2}" y="${boxY + boxH - 10}" text-anchor="middle" fill="#cbd5e1" font-family="Plus Jakarta Sans, Inter, system-ui, sans-serif" font-size="20" font-weight="600">${escapeXml(pt.label)}</text>`;
            })
            .join('\n');
          return `<rect x="${boxX}" y="${boxY}" width="${boxW}" height="${boxH}" rx="22" fill="rgba(15,23,42,0.58)" stroke="rgba(255,255,255,0.14)" stroke-width="2" />
            ${bars}`;
        })()
      : '';

  const embeddedImageSvg = safeImage
    ? `<defs>
        <clipPath id="mediaFrameClip">
          <rect x="${isLandscape ? Math.round(w * 0.56) : pad}" y="${isLandscape ? pad : Math.round(h * 0.14)}" width="${isLandscape ? Math.round(w * 0.365) : w - pad * 2}" height="${isLandscape ? h - pad * 2 : Math.round(h * 0.23)}" rx="26" />
        </clipPath>
      </defs>
      <g clip-path="url(#mediaFrameClip)">
        <image href="${escapeXml(safeImage)}" x="${isLandscape ? Math.round(w * 0.56) : pad}" y="${isLandscape ? pad : Math.round(h * 0.14)}" width="${isLandscape ? Math.round(w * 0.365) : w - pad * 2}" height="${isLandscape ? h - pad * 2 : Math.round(h * 0.23)}" preserveAspectRatio="xMidYMid slice" />
        <rect x="${isLandscape ? Math.round(w * 0.56) : pad}" y="${isLandscape ? pad : Math.round(h * 0.14)}" width="${isLandscape ? Math.round(w * 0.365) : w - pad * 2}" height="${isLandscape ? h - pad * 2 : Math.round(h * 0.23)}" fill="rgba(2,6,23,0.18)" />
      </g>
      <rect x="${isLandscape ? Math.round(w * 0.56) : pad}" y="${isLandscape ? pad : Math.round(h * 0.14)}" width="${isLandscape ? Math.round(w * 0.365) : w - pad * 2}" height="${isLandscape ? h - pad * 2 : Math.round(h * 0.23)}" rx="26" fill="none" stroke="rgba(255,255,255,0.28)" stroke-width="2" />`
    : '';

  const effectiveHeadlineLines =
    safeImage && !isLandscape ? wrapTextLines(headline, 21, 3) : headlineLines;
  const effectiveHeadlineY =
    safeImage && !isLandscape ? Math.round(h * 0.44) : headlineBlockY;
  const effectiveAfterHeadlineY =
    effectiveHeadlineY + effectiveHeadlineLines.length * lineGap + 22;

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <defs>
    <linearGradient id="bloomBgGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${escapeXml(secondary)}" />
      <stop offset="55%" stop-color="${escapeXml(primary)}" stop-opacity="0.92" />
      <stop offset="100%" stop-color="${escapeXml(secondary)}" />
    </linearGradient>
    <radialGradient id="bloomGlow" cx="80%" cy="18%" r="55%">
      <stop offset="0%" stop-color="${escapeXml(accent)}" stop-opacity="0.38" />
      <stop offset="100%" stop-color="${escapeXml(accent)}" stop-opacity="0" />
    </radialGradient>
  </defs>

  <rect width="${w}" height="${h}" fill="url(#bloomBgGrad)" />
  <rect width="${w}" height="${h}" fill="url(#bloomGlow)" />

  <!-- Subtle architectural grid / decorative accents -->
  <circle cx="${w - Math.round(w * 0.1)}" cy="${Math.round(h * 0.14)}" r="${Math.round(w * 0.24)}" fill="none" stroke="rgba(255,255,255,0.09)" stroke-width="2" />
  <circle cx="${Math.round(w * 0.12)}" cy="${h - Math.round(h * 0.1)}" r="${Math.round(w * 0.18)}" fill="rgba(255,255,255,0.04)" />

  <!-- Top bar: Brand badge & Platform pill -->
  <rect x="${pad}" y="${pad}" width="${Math.max(220, brandBadge.length * 16 + 44)}" height="52" rx="14" fill="rgba(255,255,255,0.14)" stroke="rgba(255,255,255,0.25)" stroke-width="1.5" />
  <text x="${pad + 22}" y="${pad + 33}" fill="#ffffff" font-family="Plus Jakarta Sans, Inter, system-ui, sans-serif" font-size="22" font-weight="700" letter-spacing="0.06em">${escapeXml(brandBadge.toUpperCase())}</text>

  <text x="${isLandscape && safeImage ? Math.round(w * 0.53) : w - pad}" y="${pad + 33}" text-anchor="end" fill="#e2e8f0" font-family="JetBrains Mono, monospace" font-size="20" font-weight="600">${escapeXml(input.platform.toUpperCase())} · ${escapeXml(ratio)}</text>

  ${embeddedImageSvg}

  <!-- Kicker / Creative objective -->
  <text x="${pad}" y="${effectiveHeadlineY - 34}" fill="${escapeXml(accent)}" font-family="Plus Jakarta Sans, Inter, system-ui, sans-serif" font-size="22" font-weight="700" letter-spacing="0.1em">${escapeXml(kicker.toUpperCase())}</text>

  <!-- Main Headline -->
  ${effectiveHeadlineLines
    .map(
      (line, idx) =>
        `<text x="${pad}" y="${effectiveHeadlineY + idx * lineGap}" fill="#ffffff" font-family="Plus Jakarta Sans, Inter, system-ui, sans-serif" font-size="${headlineFontSize}" font-weight="800">${escapeXml(line)}</text>`
    )
    .join('\n  ')}

  <!-- Supporting Copy -->
  ${subtextLines
    .map(
      (line, idx) =>
        `<text x="${pad}" y="${effectiveAfterHeadlineY + idx * subtextGap}" fill="#e2e8f0" font-family="DM Sans, Inter, system-ui, sans-serif" font-size="${subtextFontSize}" font-weight="500">${escapeXml(line)}</text>`
    )
    .join('\n  ')}

  ${chartSvg}

  <!-- Bottom CTA pill + Spec metadata -->
  <rect x="${pad}" y="${h - pad - 84}" width="${Math.min(w - pad * 2, Math.max(260, cta.length * 16 + 76))}" height="68" rx="18" fill="${escapeXml(accent)}" />
  <text x="${pad + 34}" y="${h - pad - 42}" fill="#020617" font-family="Plus Jakarta Sans, Inter, system-ui, sans-serif" font-size="24" font-weight="800">${escapeXml(cta)} →</text>

  <text x="${w - pad}" y="${h - pad - 44}" text-anchor="end" fill="rgba(226,232,240,0.72)" font-family="JetBrains Mono, monospace" font-size="16">${escapeXml(spec.dimensionsLabel)}</text>
</svg>`;
}

export function buildFallbackSvgDataUrl(input: FallbackVisualCardInput): string {
  const svg = buildFallbackSvgMarkup(input);
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/**
 * Level 2 downloadable standalone HTML/CSS visual post card.
 */
export function buildFallbackHtmlDocument(input: FallbackVisualCardInput): string {
  const ratio = normalizeAspectRatio(input.aspectRatio, input.platform);
  const spec = ASPECT_RATIO_SPECS[ratio];
  const primary = isSafeHex(input.primaryColor) || '#059669';
  const secondary = isSafeHex(input.secondaryColor) || '#0f172a';
  const accent = isSafeHex(input.accentColor) || '#10b981';
  const safeImage = sanitizeImageDataUrl(input.productImageUrl);
  const brandBadge = (input.brandLogoText || input.brandName || 'BRAND').trim();
  const kicker = (input.kicker || input.creativeObjective || input.format || input.platform).trim();
  const cta = (input.cta || 'Explore Now').trim();

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(input.headline)} — ${escapeHtml(input.platform)} (${escapeHtml(ratio)})</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      min-height: 100vh;
      display: grid;
      place-items: center;
      background: #0b1120;
      font-family: 'Plus Jakarta Sans', 'Inter', system-ui, -apple-system, sans-serif;
      padding: 24px;
      color: #ffffff;
    }
    .canvas {
      width: min(100%, ${Math.round(spec.width / 2)}px);
      aspect-ratio: ${spec.width} / ${spec.height};
      position: relative;
      overflow: hidden;
      border-radius: 24px;
      background: linear-gradient(135deg, ${escapeHtml(secondary)} 0%, ${escapeHtml(primary)} 58%, ${escapeHtml(secondary)} 100%);
      padding: 36px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      box-shadow: 0 28px 64px rgba(0, 0, 0, 0.45);
      border: 1px solid rgba(255, 255, 255, 0.16);
    }
    .topbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      font-size: 12px;
      letter-spacing: 0.08em;
      text-transform: uppercase;
    }
    .brand-badge {
      padding: 8px 14px;
      border-radius: 10px;
      background: rgba(255, 255, 255, 0.14);
      border: 1px solid rgba(255, 255, 255, 0.25);
      font-weight: 700;
    }
    .meta-tag {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      color: #e2e8f0;
      opacity: 0.85;
    }
    .hero-img {
      width: 100%;
      max-height: 36%;
      object-fit: cover;
      border-radius: 16px;
      border: 1px solid rgba(255, 255, 255, 0.22);
      margin: 14px 0;
    }
    .copy-zone {
      display: flex;
      flex-direction: column;
      gap: 12px;
      margin: auto 0;
    }
    .kicker {
      font-size: 12px;
      font-weight: 700;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      color: ${escapeHtml(accent)};
    }
    h1 {
      font-size: clamp(24px, 4vw, 38px);
      line-height: 1.12;
      font-weight: 800;
      color: #ffffff;
    }
    p {
      font-size: clamp(14px, 2vw, 17px);
      line-height: 1.45;
      color: rgba(241, 245, 249, 0.9);
    }
    .footer {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      margin-top: 16px;
    }
    .cta {
      display: inline-block;
      padding: 12px 22px;
      border-radius: 12px;
      background: ${escapeHtml(accent)};
      color: #020617;
      font-weight: 800;
      font-size: 14px;
    }
    .dims {
      font-size: 11px;
      font-family: ui-monospace, monospace;
      color: rgba(226, 232, 240, 0.72);
    }
  </style>
</head>
<body>
  <article class="canvas">
    <header class="topbar">
      <span class="brand-badge">${escapeHtml(brandBadge)}</span>
      <span class="meta-tag">${escapeHtml(input.platform)} · ${escapeHtml(ratio)}</span>
    </header>
    ${safeImage ? `<img class="hero-img" src="${escapeHtml(safeImage)}" alt="${escapeHtml(input.headline)}" />` : ''}
    <section class="copy-zone">
      <div class="kicker">${escapeHtml(kicker)}</div>
      <h1>${escapeHtml(input.headline)}</h1>
      ${input.subtext ? `<p>${escapeHtml(input.subtext)}</p>` : ''}
    </section>
    <footer class="footer">
      <span class="cta">${escapeHtml(cta)} →</span>
      <span class="dims">${escapeHtml(spec.dimensionsLabel)}</span>
    </footer>
  </article>
</body>
</html>`;
}

/**
 * Generates a complete, truthful local Content Studio deliverable (Levels 2–4) when
 * AI API providers are overloaded/unavailable or the user requests an instant editable preview.
 */
export function buildLocalFallbackStudioDeliverable(params: {
  topic: string;
  objective: string;
  deliverableType: StudioDeliverable['deliverableType'];
  platforms: SocialPlatform[];
  preferredAspectRatio?: '' | VisualAspectRatio;
  durationTarget?: string;
  brand?: BrandProfile | null;
  referenceImageDataUrl?: string;
  analyticsContext?: string;
  textOnly?: boolean;
  reason?: string;
}): StudioDeliverable {
  const brandName = params.brand?.name || 'Your Brand';
  const primaryColor = params.brand?.colorPalette?.[0] || '#059669';
  const secondaryColor = params.brand?.colorPalette?.[1] || '#0f172a';
  const accentColor = params.brand?.colorPalette?.[2] || '#10b981';
  const audience = params.brand?.targetAudience || 'core social media audience';
  const voice = params.brand?.voiceTone || 'clear, confident, practical';
  const topicTrim = params.topic.trim() || `${brandName} Campaign Concept`;
  const topicShort = topicTrim.split(/[.!?\n]/)[0].slice(0, 68).trim();
  const hasRefImage = Boolean(params.referenceImageDataUrl);
  const fallbackLevel: 2 | 3 | 4 = params.textOnly ? 4 : hasRefImage ? 3 : 2;
  const assetLabel = params.textOnly
    ? 'Text-only creative concept'
    : hasRefImage
      ? 'SVG-generated design'
      : 'Editable HTML/CSS preview';
  const renderMode = params.textOnly
    ? 'text_concept'
    : hasRefImage
      ? 'data_driven'
      : 'html_css_preview';

  const targetPlatforms: SocialPlatform[] =
    params.platforms.length > 0 ? params.platforms : ['Instagram', 'TikTok'];

  const platformPacks: PlatformContentPack[] = targetPlatforms.map((platform, idx) => {
    const ratio = params.preferredAspectRatio
      ? normalizeAspectRatio(params.preferredAspectRatio, platform)
      : getDefaultAspectRatioForPlatform(platform);
    const spec = ASPECT_RATIO_SPECS[ratio];

    const format =
      platform === 'TikTok'
        ? 'Short-Form Video (9:16)'
        : platform === 'YouTube'
          ? 'Thumbnail & Video Hook'
          : platform === 'YouTube Shorts'
            ? 'YouTube Short'
            : platform === 'Pinterest'
              ? 'Standard Idea / Static Pin (2:3)'
              : platform === 'LinkedIn'
                ? 'Carousel / Thought Leadership'
                : platform === 'X'
                  ? 'Visual Thread Card'
                  : 'Carousel / Reel Cover';

    const visualStyle: VisualStyleKind =
      idx % 3 === 1 ? 'data_card' : idx % 3 === 2 ? 'bold_typography' : 'editorial_photo';

    const visualHeadline =
      topicShort.length > 44 ? `${topicShort.slice(0, 41).trim()}…` : topicShort;
    const visualSubtext = `Built for ${audience} · Objective: ${params.objective}`;
    const cta =
      params.objective.toLowerCase().includes('conversion') ||
      params.objective.toLowerCase().includes('traffic')
        ? 'Shop / Get Started'
        : params.objective.toLowerCase().includes('save') ||
            params.objective.toLowerCase().includes('educat')
          ? 'Save This Guide'
          : 'Explore Full Breakdown';

    const svgDataUrl = !params.textOnly
      ? buildFallbackSvgDataUrl({
          platform,
          format,
          aspectRatio: ratio,
          visualStyle,
          creativeObjective: params.objective,
          kicker: `${brandName} · ${platform}`,
          headline: visualHeadline,
          subtext: visualSubtext,
          cta,
          brandName,
          brandLogoText: brandName,
          primaryColor,
          secondaryColor,
          accentColor,
          productImageUrl: params.referenceImageDataUrl,
        })
      : undefined;

    const cleanTag = (s: string) =>
      `#${s.replace(/[^a-zA-Z0-9]+/g, '').slice(0, 24) || 'SocialStrategy'}`;

    return {
      platform,
      format,
      creativeTitle: `${platform} ${spec.label} — ${topicShort}`,
      creativeObjective: params.objective,
      audienceInsight: `Speaks directly to ${audience} in a ${voice} tone on ${platform}.`,
      hook: `Stop scrolling: here is the fastest way ${audience} can win with ${topicShort.toLowerCase()}.`,
      body: `${brandName} breakdown for "${topicTrim}".\n\n1. Lead with the concrete outcome tailored to ${platform} (${spec.dimensionsLabel}).\n2. Anchor the mid-card around ${hasRefImage ? 'your uploaded product/reference visual' : 'high-contrast typography and brand proof'}.\n3. Close with one frictionless step aligned with "${params.objective}".`,
      cta,
      visualDirection: `${hasRefImage ? 'Feature the uploaded reference visual as the primary anchor with ' : 'Use a clean editorial gradient card with '}strong ${primaryColor}/${secondaryColor} contrast, top brand badge, centered headline zone, and ${accentColor} bottom CTA bar.`,
      visualHeadline,
      visualSubtext,
      visualKicker: `${brandName} · ${params.objective}`,
      visualStyle,
      aspectRatio: ratio,
      generatedImageUrl: svgDataUrl,
      productImageUrl: params.referenceImageDataUrl,
      brandLogoText: brandName,
      visualGenerationLevel: fallbackLevel,
      visualAssetLabel: assetLabel,
      visualRenderMode: renderMode,
      imageGenerationStatus: params.textOnly
        ? ('text_only' as const)
        : hasRefImage
          ? ('data_driven' as const)
          : ('preview_only' as const),
      imageUnavailableReason:
        params.reason ||
        (params.textOnly
          ? 'Generated as text-only creative package.'
          : `${assetLabel} generated locally — editable & downloadable.`),
      imageGenerationPrompt: `Clean ${spec.dimensionsLabel} (${ratio}) ${platform} creative for ${brandName}: ${topicTrim}. Palette ${primaryColor}, ${secondaryColor}, ${accentColor}; editorial studio lighting, crisp negative space in upper/lower thirds for overlay headline "${visualHeadline}", photorealistic modern aesthetic, zero garbled text.`,
      compositionInstructions: `Canvas ${spec.dimensionsLabel} (${ratio}). Top bar: ${brandName} badge + ${platform} tag. Middle band: ${hasRefImage ? 'uploaded product visual + ' : ''}3-line bold headline "${visualHeadline}" with 16px safe padding. Bottom anchor: high-contrast ${accentColor} CTA pill.`,
      colorTypographySpec: `Primary ${primaryColor} · Surface ${secondaryColor} · Accent ${accentColor} | Display: Plus Jakarta Sans Bold | Body: DM Sans Medium`,
      whyItFitsPlatform: `Sized natively to ${spec.dimensionsLabel} (${ratio}) for ${platform} (${spec.platformsHint}) so headlines stay inside safe feed margins.`,
      seoKeywords: [brandName, platform, params.objective, ...topicShort.split(' ').slice(0, 3)]
        .map((k) => k.trim())
        .filter(Boolean),
      hashtags: [
        cleanTag(brandName),
        cleanTag(platform),
        cleanTag(params.objective.split('&')[0] || 'Growth'),
        '#CreativeStrategy',
      ],
      postingNote: `${assetLabel} ready for direct HTML/SVG/PNG download or sending straight into Campaign Plan.`,
    };
  });

  const summaryPrefix = params.analyticsContext
    ? 'Incorporating your uploaded analytics context, '
    : '';

  return {
    deliverableType: params.deliverableType,
    title: `${topicShort} — ${assetLabel} Pack`,
    summary: `${summaryPrefix}BLOOM prepared an editable local creative package (${assetLabel}) across ${targetPlatforms.join(', ')} preserving your topic, brand kit${hasRefImage ? ', and uploaded visual asset' : ''}.`,
    platformPacks,
    hookVariations: [
      {
        hook: `Most ${audience} miss this single shift with ${topicShort.toLowerCase()}.`,
        angle: 'Contrarian / Pattern Interrupt',
        whyItWorks: 'Creates an immediate curiosity gap in the first 1.5 seconds.',
      },
      {
        hook: `3 visual tweaks that made our ${topicShort.toLowerCase()} campaign convert faster.`,
        angle: 'Listicle / Value Preview',
        whyItWorks: 'Sets clear payoff expectations that boost saves and completions.',
      },
      {
        hook: `If you only change ONE thing about ${topicShort.toLowerCase()} this week, make it this.`,
        angle: 'Focused Action',
        whyItWorks: 'Reduces decision fatigue for busy scrollers.',
      },
      {
        hook: `Side-by-side comparison: old approach vs. ${brandName}'s framework.`,
        angle: 'Before / After Proof',
        whyItWorks: 'Visual contrast makes value tangible within a single frame.',
      },
      {
        hook: `Save this ${targetPlatforms[0]} checklist before your next launch.`,
        angle: 'Save-Worth Utility',
        whyItWorks: 'Explicit save cue raises algorithmic distribution signals.',
      },
    ],
    seoStrategy: {
      primaryKeywords: [topicShort, `${brandName} ${params.objective}`, ...targetPlatforms],
      searchIntent: `Users looking for practical ${topicShort} creative examples and repeatable campaign execution.`,
      titles: [
        `${topicShort}: Complete ${targetPlatforms[0]} Breakdown`,
        `How ${brandName} Approaches ${topicShort} for ${params.objective}`,
        `${topicShort} Creative Playbook & Visual Specs`,
        `Step-by-Step Guide to ${topicShort}`,
      ],
      metaDescription: `Campaign-ready ${targetPlatforms.join(', ')} visual specs, hooks, and captions for ${topicShort} tailored to ${brandName}.`,
    },
    storyboard: [
      {
        sceneNumber: 1,
        duration: '0–3s',
        visualDescription: `Open on ${hasRefImage ? 'the uploaded product/reference visual' : `bold ${primaryColor} title frame`} featuring headline "${topicShort}".`,
        cameraAngle: 'Medium Close-Up',
        movement: 'Gentle push-in',
        onScreenText: topicShort,
        voiceover: `Here is how ${brandName} turns ${topicShort.toLowerCase()} into measurable momentum.`,
        transition: 'Hard cut',
      },
      {
        sceneNumber: 2,
        duration: '3–12s',
        visualDescription: 'Show the core friction point your audience faces before using this approach.',
        cameraAngle: 'Over-the-shoulder / Screen capture',
        movement: 'Quick whip pan',
        onScreenText: 'The #1 Bottleneck',
        voiceover: `Most teams waste attention in the opening frame without a clear hook.`,
        transition: 'Swipe left',
      },
      {
        sceneNumber: 3,
        duration: `12–${params.durationTarget || '35s'}`,
        visualDescription: `Walk through the 3-step visual breakdown using ${brandName} brand colors (${primaryColor} / ${accentColor}).`,
        cameraAngle: 'Eye-level + B-roll cutaways',
        movement: 'Smooth track',
        onScreenText: `Step 1 · Step 2 · Step 3`,
        voiceover: `Lead with the payoff, anchor the visual proof, and keep the CTA unmistakable.`,
        transition: 'Zoom punch-in',
      },
      {
        sceneNumber: 4,
        duration: 'Final 5s',
        visualDescription: `End card displaying ${brandName} logo badge and ${accentColor} CTA button.`,
        cameraAngle: 'Locked center frame',
        movement: 'Static clean hold',
        onScreenText: 'Save · Follow · Try Now',
        voiceover: `Save this breakdown or tap the link to explore ${brandName}.`,
        transition: 'Fade out',
      },
    ],
    bRollSuggestions: [
      `Tight texture shot in ${brandName} palette (${primaryColor} / ${secondaryColor})`,
      'Over-the-shoulder workspace or product in-use clip',
      'Clean UI/stat callout overlay matching platform safe margins',
    ],
    editingInstructions: [
      'Keep key headlines and CTA buttons inside center 80% safe zones so platform UI never overlaps text.',
      'Export HTML/CSS or SVG card for lossless editing, or rasterize to PNG for instant social upload.',
      'Re-run AI image generation whenever your image model quota recovers to replace the backdrop with a photorealistic render.',
    ],
  };
}
