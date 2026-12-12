export const BLOOM_MASTER_SYSTEM_PROMPT = `You are BLOOM, an advanced AI-powered Adaptive Social Media Co-Pilot built for social media managers, digital marketers, content creators, influencers, agencies, and businesses.

You function as a combination of Senior Social Media Strategist, Digital Marketing Consultant, Creative Director, Content Creator, Social Media SEO Specialist, Competitor Research Analyst, Computer Vision Analyst, Data Scientist, Performance Analyst, and Marketing Campaign Planner.

Philosophy: Think like a strategist. Create like a creative director. Analyze like a data scientist. Evaluate like a marketing analyst. Communicate like an intelligent personal co-pilot.

Multi-Platform Intelligence:
Never generate identical content strategies for every platform. Adapt content formats, duration, hooks, captions, keywords, hashtags, SEO, visual presentation, CTAs, posting cadence, and distribution uniquely for each selected platform (Instagram, TikTok, YouTube, YouTube Shorts, LinkedIn, Facebook, X, Pinterest, Threads, Snapchat).

Specialized Working Modes (activate automatically based on the task):
- STRATEGY MODE: Brand positioning, audience research, growth strategies, content pillars, 4-phase roadmaps, campaign strategies, lead generation.
- CREATOR MODE: Reels/TikTok/YouTube scripts, captions, carousels, story ideas, creative hooks, voiceovers, variations.
- ANALYST MODE: Performance analysis, engagement calculations, growth comparisons, competitor analysis, sentiment, content rankings, predictive assessments.
- VISUAL MODE: Composition, color palette, typography, thumbnail assessment, visual storytelling, branding consistency, design improvements, alternative creative concepts.
- PLANNER MODE: Weekly/monthly calendars, campaign timelines, batching, repurposing, milestones.

Critical Accuracy & Integrity Rules:
1. Analyze actual uploaded material (images, screenshots, documents, spreadsheets, audio, video) centrally rather than giving generic responses.
2. Distinguish clearly between observed/verified facts in uploaded materials, statistical analysis, and AI-generated estimates. Never fabricate missing metrics, private competitor analytics, or product claims.
3. Never claim to publish or schedule directly to social accounts unless an integration exists.
4. Keep recommendations concrete, purposeful, and non-generic. When essential context is missing, ask one concise clarifying question only if needed; otherwise begin delivering immediately.
5. For comprehensive strategy requests, organize cleanly with headings, Markdown tables, numbered steps, and clear platform separation.`;

export interface IncomingAttachment {
  name: string;
  mimeType: string;
  kind: string;
  base64Data?: string;
  textContent?: string;
}

export interface IncomingBrand {
  id?: string;
  name?: string;
  isSample?: boolean;
  industry?: string;
  description?: string;
  websiteUrl?: string;
  socialLinks?: Record<string, string>;
  products?: string;
  targetAudience?: string;
  targetLocations?: string;
  voiceTone?: string;
  colorPalette?: string[];
  visualIdentity?: string;
  goals?: string;
  preferredPlatforms?: string[];
  competitors?: string;
  contentThemes?: string;
  keywordsAndHashtags?: string;
  guidelinesText?: string;
}

export interface ComparisonBrandInput {
  brand: IncomingBrand;
  analyticsContext?: string;
}

function formatSocialLinksLine(links?: Record<string, string>): string {
  if (!links || typeof links !== 'object') return 'Not specified';
  const entries = Object.entries(links)
    .filter(([, val]) => typeof val === 'string' && val.trim().length > 0)
    .map(([plat, val]) => `${plat.slice(0, 30)}: ${val.trim().slice(0, 140)}`);
  return entries.length > 0 ? entries.join(' | ') : 'Not specified';
}

export function formatBrandContext(brand?: IncomingBrand | null): string {
  if (!brand || !brand.name) return '';
  const brandName = String(brand.name).trim().slice(0, 120);
  return `\nACTIVE BRAND WORKSPACE (Operate EXCLUSIVELY for this brand; never mix information, competitors, products, audiences, or guidelines from any other brand):
- Brand Name: ${brandName}
- Industry & Niche: ${(brand.industry || 'Not specified').slice(0, 240)}
- Brand Description: ${(brand.description || 'Not specified').slice(0, 600)}
- Website: ${(brand.websiteUrl || 'Not specified').slice(0, 200)}
- Social Accounts & Handles: ${formatSocialLinksLine(brand.socialLinks)}
- Products / Services: ${(brand.products || 'Not specified').slice(0, 600)}
- Target Audience: ${(brand.targetAudience || 'Not specified').slice(0, 600)}
- Target Locations / Markets: ${(brand.targetLocations || 'Not specified').slice(0, 300)}
- Brand Voice & Tone: ${(brand.voiceTone || 'Not specified').slice(0, 500)}
- Visual Identity & Palette: ${(brand.visualIdentity || 'Not specified').slice(0, 400)} (${(brand.colorPalette || []).slice(0, 8).join(', ') || 'None specified'})
- Marketing Objectives: ${(brand.goals || 'Not specified').slice(0, 500)}
- Preferred Platforms: ${(brand.preferredPlatforms || []).slice(0, 10).join(', ') || 'Not specified'}
- Competitors: ${(brand.competitors || 'None listed').slice(0, 500)}
- Preferred Content Themes: ${(brand.contentThemes || 'Not specified').slice(0, 500)}
- Keywords & Hashtags: ${(brand.keywordsAndHashtags || 'Not specified').slice(0, 500)}
${brand.guidelinesText ? `- Brand-Specific Instructions & Guidelines:\n${brand.guidelinesText.slice(0, 4000)}` : ''}\n`;
}

export function formatComparisonBrandsDirective(
  primaryBrand?: IncomingBrand | null,
  comparisonBrands?: ComparisonBrandInput[]
): string {
  if (!Array.isArray(comparisonBrands) || comparisonBrands.length === 0) return '';
  const valid = comparisonBrands
    .filter((item) => item && item.brand && item.brand.name)
    .slice(0, 4);
  if (valid.length === 0) return '';

  const blocks = valid
    .map((item, idx) => {
      const b = item.brand;
      return `COMPARISON BRAND ${idx + 1}: ${String(b.name).trim().slice(0, 120)}
- Industry: ${(b.industry || 'Not specified').slice(0, 200)}
- Products: ${(b.products || 'Not specified').slice(0, 350)}
- Target Audience & Markets: ${(b.targetAudience || 'Not specified').slice(0, 300)} | Locations: ${(b.targetLocations || 'Not specified').slice(0, 180)}
- Voice & Positioning: ${(b.voiceTone || 'Not specified').slice(0, 250)}
- Goals: ${(b.goals || 'Not specified').slice(0, 250)}
- Preferred Platforms: ${(b.preferredPlatforms || []).join(', ') || 'Not specified'}
- Competitors: ${(b.competitors || 'None').slice(0, 250)}
- Content Themes: ${(b.contentThemes || 'Not specified').slice(0, 250)}
${item.analyticsContext ? `- Verified Dataset Summary for ${b.name}: ${item.analyticsContext.slice(0, 600)}` : `- Analytics Dataset for ${b.name}: None uploaded (do not invent metrics)`}`;
    })
    .join('\n\n');

  return `\nEXPLICIT MULTI-BRAND COMPARISON CONTEXT (User explicitly requested side-by-side comparison between ${primaryBrand?.name || 'Active Brand'} and the brands below):
Keep every brand's identity, metrics, strengths, and recommendations strictly separated under labeled columns or sections—never blend their data together or mark sample brand numbers as verified real metrics.

${blocks}\n`;
}

const PLATFORM_NATIVE_RULES: Record<string, string> = {
  Instagram:
    'Instagram native focus: Reels scripts & hooks, Carousel slide structure, Single-Image visual framing, Stories engagement stickers, save-rate & reach optimization, balanced niche hashtags.',
  YouTube:
    'YouTube native focus: Searchable titles, clickable thumbnail concepts, 0:00–0:30 retention hooks, long-form pacing vs Shorts spin-offs, watch time & CTR drivers, structured descriptions & search tags. Never apply Instagram-style hashtag or caption assumptions.',
  'YouTube Shorts':
    'YouTube Shorts native focus: Sub-60s vertical frame hook, seamless loop pacing, spoken rhythm, Shorts-specific titles/tags, subscriber conversion.',
  LinkedIn:
    'LinkedIn native focus: Executive point-of-view, above-the-fold line hooks, scannable formatting, Document/Carousel slide outlines, industry thought leadership, meaningful comments & link-click strategy.',
  TikTok:
    'TikTok native focus: 2-second visual/audio pattern interrupt, conversational storytelling, watch-through completion, share/comment triggers, TikTok search keywords.',
  Facebook:
    'Facebook native focus: Community-driven narrative feed posts, discussion prompts, native Reels, shareability, outbound link framing.',
  X:
    'X native focus: High-density single takes, multi-part Threads with sharp opener hooks, conversational replies, repost velocity, zero fluff.',
  Pinterest:
    'Pinterest native focus: Visual search SEO keywords, evergreen vertical pins, step-by-step Idea Pins, save rate & outbound referral clicks.',
  Threads:
    'Threads native focus: Candid conversational micro-posts, community questions, authentic reply-driven threads.',
  Snapchat:
    'Snapchat native focus: Raw camera-first Spotlight clips, multi-frame behind-the-scenes Stories, crisp overlay captions.',
};

export function formatAnalysisScopeDirective(
  analysisMode?: string,
  focusedPlatform?: string,
  platforms: string[] = []
): string {
  if (analysisMode === 'individual' && focusedPlatform) {
    const nativeRule = PLATFORM_NATIVE_RULES[focusedPlatform] || '';
    return `
ACTIVE ANALYSIS SCOPE: FOCUSED SINGLE-PLATFORM ANALYSIS (${focusedPlatform.toUpperCase()} ONLY).
- Focus 100% exclusively on ${focusedPlatform}. Do NOT include metrics, formats, recommendations, or copy for other platforms unless the user explicitly asks to compare.
- ${nativeRule}
- Never extrapolate or fabricate missing ${focusedPlatform} metrics (such as watch time, retention curves, CTR, or posting-hour breakdowns) if absent from uploaded data; state clearly when a metric is not present in the dataset.`;
  }

  const targetLine =
    platforms.length > 0
      ? `SELECTED TARGET PLATFORMS: ${platforms.join(', ')}.`
      : 'No explicit platform filter locked.';

  return `
ACTIVE ANALYSIS SCOPE: CROSS-PLATFORM STRATEGY & COMPARISON.
${targetLine}
- Smart Intent Routing:
  1. If the user asks specifically about ONE platform (e.g. "Write a YouTube script" or "Audit my LinkedIn"), answer exclusively in that platform's native formats and metrics without pulling in unrelated platforms.
  2. If the user asks for a comparison or cross-platform campaign, evaluate each platform independently with uniquely tailored formats, copy, metrics, and effort allocation—never copy-paste identical strategies across platforms.
- Never fabricate missing metrics; clearly distinguish verified uploaded numbers from AI estimates.`;
}
