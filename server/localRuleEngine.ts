import { type IncomingAttachment, type IncomingBrand } from './bloomPrompt.ts';
import { type ExtractedLinkData } from './linkAnalyzer.ts';
import {
  validateAnalyticsInsightsResult,
  validateCalendarResult,
  validateCompetitorIntelResult,
  validateCsvPromptResult,
  validatePlatformPlaybookResult,
  validatePostDeepDiveResult,
  validateQuickPostsResult,
  validateStudioResult,
  validateVisualAuditResult,
  verifyCsvPromptResponseAgainstContext,
} from './bloomSchemas.ts';

export const LOCAL_RULES_PROVIDER_ID = 'local_rules';
export const LOCAL_RULES_MODEL_ID = 'bloom-rule-nodes';

interface PlatformRuleSpec {
  formats: string[];
  aspectRatio: '1:1' | '4:5' | '9:16' | '16:9' | '2:3';
  primaryKpis: { kpi: string; whyItMatters: string }[];
  hookPatterns: string[];
  postingCadence: string;
  audienceBehaviours: string[];
  commonMistakes: string[];
  bestPracticeNote: string;
  ctaStyle: string;
  defaultHashtags: string[];
  keywords: string[];
  timeHypothesis: string;
}

const PLATFORM_RULES: Record<string, PlatformRuleSpec> = {
  Instagram: {
    formats: ['Reels', 'Carousel', 'Single Image', 'Stories'],
    aspectRatio: '4:5',
    primaryKpis: [
      { kpi: 'Saves Rate', whyItMatters: 'Signals durable reference value and supports ongoing discovery.' },
      { kpi: 'Shares / Sends', whyItMatters: 'Primary driver of non-follower distribution in Reels and Carousels.' },
      { kpi: 'Watch Completion & Replays', whyItMatters: 'Shows whether the opening 3 seconds held viewer attention.' },
      { kpi: 'Profile Visits', whyItMatters: 'Connects reach to follower conversion and link clicks.' },
    ],
    hookPatterns: [
      'Stop scrolling if you are still doing [common mistake] with [topic].',
      '3 practical fixes for [pain point] you can apply today.',
      'Before vs. after: what changed when we adjusted [single variable].',
      'Save this checklist before your next [task or launch].',
      'The honest breakdown of [topic] most creators skip.',
    ],
    postingCadence: '3–4 Reels or Carousels per week + lightweight Stories 4–5 days/week for community touchpoints.',
    audienceBehaviours: [
      'Users skim the first frame and line 1 of the caption before tapping "more".',
      'Carousels earn saves when each slide teaches one scannable takeaway.',
      'Reels convert better when on-screen captions match spoken pacing for muted viewing.',
    ],
    commonMistakes: [
      'Front-loading brand intros instead of starting with the viewer payoff.',
      'Crowding carousel slides with long paragraphs and low-contrast text.',
      'Using 25+ broad hashtags instead of 5–8 focused niche tags.',
      'Cross-posting watermarked videos with weak safe-zone margins.',
    ],
    bestPracticeNote: 'Pair short curiosity-led Reels (for discovery) with saveable 6–8 slide Carousels (for depth and conversion).',
    ctaStyle: 'Save this post for later or comment your biggest question below.',
    defaultHashtags: ['#SocialMediaStrategy', '#ContentMarketing', '#InstagramTips', '#CreatorGrowth', '#DigitalStrategy'],
    keywords: ['instagram reels hook', 'carousel framework', 'saveable content', 'organic reach'],
    timeHypothesis: 'General audience-window hypothesis: 11:00–13:00 or 18:00–20:00 local time (validate against account Insights).',
  },
  TikTok: {
    formats: ['Short-Form Video', 'Photo Carousel', 'Reply Video', 'Behind-the-Scenes Clip'],
    aspectRatio: '9:16',
    primaryKpis: [
      { kpi: '2-Second Hold Rate', whyItMatters: 'Measures whether your visual/audio opener stops the swipe.' },
      { kpi: 'Average Watch Time & Completion', whyItMatters: 'Strongest retention indicator for wider For You delivery.' },
      { kpi: 'Shares & Comments', whyItMatters: 'Triggers conversational momentum and repeat replays.' },
      { kpi: 'Search Traffic Share', whyItMatters: 'Reflects keyword alignment with TikTok search discovery.' },
    ],
    hookPatterns: [
      'Nobody talks about this [niche] shortcut until it is too late.',
      'Watch me fix [problem] in under 30 seconds.',
      'If I had to restart [topic] from zero, I would do this first.',
      'Unpopular opinion: [common advice] is hurting your results.',
      'POV: you finally figured out why [outcome] happens.',
    ],
    postingCadence: '4–6 native short clips/week focusing on repeatable series hooks and comment-reply follow-ups.',
    audienceBehaviours: [
      'Lo-fi, authentic framing often outperforms overly polished ad creatives.',
      'Viewers actively search spoken phrases and on-screen text keywords.',
      'Fast jump-cuts every 2–4 seconds help maintain completion past second 10.',
    ],
    commonMistakes: [
      'Leaving 3–5 seconds of silence or logo animation at the start.',
      'Using generic sales language instead of conversational storytelling.',
      'Ignoring comment prompts that could spin into high-retention reply videos.',
      'Hiding key text behind the right-side action buttons or bottom caption bar.',
    ],
    bestPracticeNote: 'Anchor every video around one spoken search phrase and a visual change in the opening 2 seconds.',
    ctaStyle: 'Drop your scenario in the comments and I will break it down in part 2.',
    defaultHashtags: ['#TikTokTips', '#ContentCreator', '#ShortFormVideo', '#GrowthTips', '#TikTokSEO'],
    keywords: ['tiktok hook', 'short form storytelling', 'watch completion', 'tiktok seo'],
    timeHypothesis: 'General audience-window hypothesis: 12:00–14:00 or 19:00–21:30 local time (validate against TikTok Analytics).',
  },
  YouTube: {
    formats: ['Long-Form Video', 'Tutorial / Breakdown', 'Case Study', 'Community Post'],
    aspectRatio: '16:9',
    primaryKpis: [
      { kpi: 'Click-Through Rate (CTR)', whyItMatters: 'Reflects title + thumbnail clarity and curiosity.' },
      { kpi: '30-Second Retention', whyItMatters: 'Confirms the intro immediately fulfills the thumbnail promise.' },
      { kpi: 'Average View Duration (AVD)', whyItMatters: 'Core watch-time driver for Browse and Suggested distribution.' },
      { kpi: 'Returning Viewers', whyItMatters: 'Signals channel trust and series stickiness.' },
    ],
    hookPatterns: [
      'Most people waste hours on [problem] — here is the exact system that works.',
      'I tested [approach A] vs. [approach B] so you do not have to.',
      'In the next 8 minutes, you will know exactly how to [clear outcome].',
      'Here is why your [metric/result] stalled — and how to fix it step by step.',
      'The complete beginner-to-pro breakdown of [topic].',
    ],
    postingCadence: '1 deeply structured long-form video/week paired with 2–3 Shorts cutdowns and 1–2 Community polls.',
    audienceBehaviours: [
      'Viewers choose based on thumbnail + title pairing before reading the description.',
      'Early chapters and visual proof inside the first 20 seconds reduce bounce.',
      'Structured descriptions and spoken keywords support long-tail search traffic.',
    ],
    commonMistakes: [
      'Starting with a long channel trailer or vague throat-clearing intro.',
      'Repeating the exact same words in both the thumbnail and the video title.',
      'Using more than 3–4 words on a cluttered thumbnail.',
      'Skipping a clear end-screen bridge to the next relevant video.',
    ],
    bestPracticeNote: 'Design the title and thumbnail concept BEFORE scripting so the first 15 seconds pay off the click instantly.',
    ctaStyle: 'Watch the linked breakdown next to put step 2 into action right away.',
    defaultHashtags: ['#YouTubeGrowth', '#VideoStrategy', '#ContentCreation', '#YouTubeTips'],
    keywords: ['youtube tutorial', 'high ctr thumbnail', 'retention script', 'youtube seo'],
    timeHypothesis: 'General audience-window hypothesis: 14:00–17:00 or 18:00–20:00 local time (validate in YouTube Studio).',
  },
  'YouTube Shorts': {
    formats: ['YouTube Short', 'Looping Micro-Tip', 'Mini Case Study'],
    aspectRatio: '9:16',
    primaryKpis: [
      { kpi: 'Viewed vs. Swiped Away %', whyItMatters: 'Shows whether frame 1 stops feed scrolling.' },
      { kpi: 'Average Percentage Viewed', whyItMatters: 'Measures pacing efficiency and replay loop quality.' },
      { kpi: 'Subscribers Gained', whyItMatters: 'Tracks conversion from Shorts discovery to core channel audience.' },
    ],
    hookPatterns: [
      'Stop making this 1 mistake with [topic].',
      'Here is the 15-second fix for [pain point].',
      'Three things I wish I knew before trying [topic].',
      'This tiny tweak completely changed our [outcome].',
    ],
    postingCadence: '3–5 Shorts/week, linking each back to one flagship long-form video via Related Video.',
    audienceBehaviours: [
      'Strong pacing with concise spoken beats under 45 seconds outperforms padded clips.',
      'Seamless ending-to-opening loops boost average percentage viewed.',
    ],
    commonMistakes: [
      'Adding slow intros or "Hey guys welcome back" openers.',
      'Placing subtitles too close to the bottom Shorts UI.',
      'Failing to link a relevant long-form Related Video.',
    ],
    bestPracticeNote: 'Keep Shorts tight (25–45s), punchy, and designed around one takeaway that bridges viewers to your main video.',
    ctaStyle: 'Tap the related video below for the full step-by-step walkthrough.',
    defaultHashtags: ['#Shorts', '#YouTubeShorts', '#QuickTips', '#CreatorTips'],
    keywords: ['youtube shorts hook', 'looping script', 'vertical video tips'],
    timeHypothesis: 'General audience-window hypothesis: 12:00–15:00 or 17:00–20:00 local time (validate in YouTube Studio).',
  },
  LinkedIn: {
    formats: ['Text Post', 'Document / Carousel PDF', 'Short Native Video', 'Poll'],
    aspectRatio: '4:5',
    primaryKpis: [
      { kpi: 'Meaningful Comments', whyItMatters: 'Depth of discussion expands second-degree feed reach.' },
      { kpi: 'Saves & Reposts', whyItMatters: 'Signals high B2B reference value for decision-makers.' },
      { kpi: 'Dwell Time', whyItMatters: 'Carousels and crisp line breaks hold reader attention.' },
      { kpi: 'Profile Clicks & DMs', whyItMatters: 'Connects authority posts to pipeline or inbound leads.' },
    ],
    hookPatterns: [
      'Most teams overcomplicate [topic]. Here is the simpler framework that worked:',
      '3 lessons from reviewing [concrete effort/project] this month:',
      'We changed one habit in our [workflow] and saw clearer results immediately.',
      'Hot take for [target role]: [contrarian insight].',
      'Save this 1-page checklist before your next [milestone].',
    ],
    postingCadence: '3–4 thoughtful posts/week (1–2 frameworks/carousels, 1 story/lesson, 1 opinion/conversation starter).',
    audienceBehaviours: [
      'Readers see only the first 2–3 lines before clicking "...see more".',
      'Short paragraphs, numbered lists, and clear white space win mobile feeds.',
      'Specific frameworks and honest lessons earn stronger comments than press releases.',
    ],
    commonMistakes: [
      'Opening with generic announcements instead of an immediate insight.',
      'Posting dense walls of text with no visual rhythm.',
      'Stuffing outbound links in the opening lines before earning attention.',
      'Writing vague motivational fluff with no concrete takeaway.',
    ],
    bestPracticeNote: 'Lead with a specific point of view above the fold, then share a repeatable framework or concrete example.',
    ctaStyle: 'Which step feels hardest on your team right now? Share in the comments.',
    defaultHashtags: ['#B2BMarketing', '#ContentStrategy', '#Leadership', '#LinkedInGrowth'],
    keywords: ['linkedin carousel', 'executive pov', 'b2b content framework', 'thought leadership'],
    timeHypothesis: 'General audience-window hypothesis: Tue–Thu 08:30–11:00 local time (validate in LinkedIn Analytics).',
  },
  Facebook: {
    formats: ['Story Feed Post', 'Native Reel', 'Carousel', 'Discussion Prompt'],
    aspectRatio: '4:5',
    primaryKpis: [
      { kpi: 'Shares', whyItMatters: 'Primary mechanism for organic reach beyond existing followers.' },
      { kpi: 'Comments', whyItMatters: 'Community replies signal active engagement in feed ranking.' },
      { kpi: 'Link Clicks', whyItMatters: 'Tracks traffic value for promotions and guides.' },
    ],
    hookPatterns: [
      'Quick question for everyone working on [topic]:',
      'Here is the simplest way to handle [pain point] this week.',
      'A quick breakdown of what changed for [audience] recently.',
    ],
    postingCadence: '3–4 community-first posts/week mixing story posts, Reels, and direct questions.',
    audienceBehaviours: [
      'Relatable stories and clear questions spark longer comment threads.',
      'Shareable checklists perform well across local and interest-based groups.',
    ],
    commonMistakes: [
      'Dropping bare links with no framing story or context.',
      'Ignoring comments in the first few hours after publishing.',
    ],
    bestPracticeNote: 'Frame posts around relatable scenarios and clear questions that encourage community conversation.',
    ctaStyle: 'Share your take below or tag someone who needs this reminder.',
    defaultHashtags: ['#CommunityGrowth', '#MarketingTips', '#SmallBusiness'],
    keywords: ['facebook community post', 'native reel', 'shareable checklist'],
    timeHypothesis: 'General audience-window hypothesis: 10:00–13:00 or 18:00–20:00 local time (validate in Meta Insights).',
  },
  X: {
    formats: ['Single Take', 'Multi-Post Thread', 'Visual Data Card', 'Reply Insight'],
    aspectRatio: '16:9',
    primaryKpis: [
      { kpi: 'Bookmarks', whyItMatters: 'Strong signal for useful frameworks, tools, and threads.' },
      { kpi: 'Reposts & Quotes', whyItMatters: 'Drives rapid distribution across niche timelines.' },
      { kpi: 'Profile Clicks', whyItMatters: 'Measures follower conversion from sharp takes.' },
    ],
    hookPatterns: [
      'Unpopular truth about [topic]:\n\nMost advice gets this completely backwards.',
      'The 5-step [topic] playbook I wish I had a year ago (bookmark this):',
      'One chart/insight that explains why [trend] is happening right now:',
      'Stop doing [X]. Start doing [Y]. Here is why:',
    ],
    postingCadence: '1–2 concise takes/day + 1–2 structured threads/week + active niche replies.',
    audienceBehaviours: [
      'Fast scannability beats long preamble — lead with the punchline in line 1.',
      'High-signal threads earn bookmarks and follow-through clicks.',
    ],
    commonMistakes: [
      'Wasting thread opener space on vague hype instead of clear value.',
      'Overusing hashtags (stick to 0–2 relevant tags max).',
    ],
    bestPracticeNote: 'Keep sentences crisp, concrete, and high-signal; pair threads with a clean visual summary card.',
    ctaStyle: 'Bookmark this thread and repost the first post if it saved you time.',
    defaultHashtags: ['#Growth', '#Marketing'],
    keywords: ['x thread hook', 'bookmarkable playbook', 'sharp take'],
    timeHypothesis: 'General audience-window hypothesis: 08:30–10:30 or 12:00–14:00 local time (validate in X Analytics).',
  },
  Pinterest: {
    formats: ['Standard Pin', 'Step-by-Step Pin', 'Idea Pin', 'Product Pin'],
    aspectRatio: '2:3',
    primaryKpis: [
      { kpi: 'Saves', whyItMatters: 'Core evergreen discovery signal across boards and search.' },
      { kpi: 'Outbound Clicks', whyItMatters: 'Measures referral traffic to product pages or guides.' },
      { kpi: 'Search Impressions', whyItMatters: 'Reflects keyword alignment with buyer/planner intent.' },
    ],
    hookPatterns: [
      '[Number] Easy Ways to [Desired Outcome] (Save This Guide)',
      'The Complete [Season/Goal] Checklist for [Audience]',
      'How to [Solve Problem] Step-by-Step',
    ],
    postingCadence: '5–10 fresh keyword-rich pins/week targeting seasonal and evergreen planning queries.',
    audienceBehaviours: [
      'Pinterest behaves like a visual search engine — users plan weeks ahead.',
      'Vertical 2:3 pins with bold, readable overlay titles win feed clicks.',
    ],
    commonMistakes: [
      'Publishing square images without descriptive text overlays.',
      'Skipping SEO keywords inside pin titles and board descriptions.',
    ],
    bestPracticeNote: 'Focus on evergreen 2:3 vertical visuals with keyword-rich titles and clear problem-to-solution copy.',
    ctaStyle: 'Save this pin to your board and click through for the full guide.',
    defaultHashtags: ['#PinterestMarketing', '#ContentIdeas', '#PlanningGuide'],
    keywords: ['pinterest seo pin', 'vertical 2:3 graphic', 'evergreen checklist'],
    timeHypothesis: 'General audience-window hypothesis: 19:00–22:00 local time (validate in Pinterest Analytics).',
  },
  Threads: {
    formats: ['Conversational Post', 'Mini-Thread', 'Community Question'],
    aspectRatio: '4:5',
    primaryKpis: [
      { kpi: 'Replies', whyItMatters: 'Conversation depth fuels organic feed distribution.' },
      { kpi: 'Reposts & Quotes', whyItMatters: 'Spreads relatable observations across interest graphs.' },
    ],
    hookPatterns: [
      'Honest question for [audience]: what is one [topic] habit that actually stuck?',
      'A quick thought after testing [idea] all week:',
      'Unpopular take: [simple observation]. Agree or disagree?',
    ],
    postingCadence: '1–2 conversational posts/day with active replies to niche threads.',
    audienceBehaviours: [
      'Casual, human phrasing performs significantly better than corporate copy.',
      'Open-ended prompts invite genuine back-and-forth conversation.',
    ],
    commonMistakes: [
      'Copy-pasting formal LinkedIn announcements verbatim.',
      'Treating Threads like a one-way broadcast feed.',
    ],
    bestPracticeNote: 'Keep tone candid, brief, and conversational — invite replies rather than lecturing.',
    ctaStyle: 'What has been your experience? Drop a reply.',
    defaultHashtags: ['#CreatorChat', '#ContentTips'],
    keywords: ['conversational thread', 'community prompt', 'candid take'],
    timeHypothesis: 'General audience-window hypothesis: 09:00–12:00 or 19:00–21:00 local time.',
  },
  Snapchat: {
    formats: ['Spotlight Clip', 'Behind-the-Scenes Story', 'Quick Poll Story'],
    aspectRatio: '9:16',
    primaryKpis: [
      { kpi: 'Completion Rate', whyItMatters: 'Indicates whether quick multi-frame Stories hold interest.' },
      { kpi: 'Shares & Replies', whyItMatters: 'Key signal for Spotlight discovery and direct connection.' },
    ],
    hookPatterns: [
      'Quick 10-second look behind the scenes of [topic].',
      'Would you pick A or B for [scenario]?',
      'Here is what nobody shows you about [process].',
    ],
    postingCadence: '3–5 raw camera-first Stories/week + 2–3 tight Spotlight clips.',
    audienceBehaviours: [
      'Camera-first, authentic vertical snaps feel native and earn faster replies.',
      'Short overlaid caption bars keep context clear when tapping through.',
    ],
    commonMistakes: [
      'Over-producing heavy graphics that look like banner ads.',
      'Long multi-frame Stories with no payoff or visual switch.',
    ],
    bestPracticeNote: 'Keep Spotlight clips crisp, camera-first, and anchored by a clear visual overlay hook.',
    ctaStyle: 'Swipe up or reply with your pick.',
    defaultHashtags: ['#Spotlight', '#BTS', '#DailyTips'],
    keywords: ['snapchat spotlight', 'camera-first story', 'vertical snap'],
    timeHypothesis: 'General audience-window hypothesis: 15:00–18:00 or 20:00–22:00 local time.',
  },
};

function getSpec(platform?: string): PlatformRuleSpec {
  if (platform && PLATFORM_RULES[platform]) return PLATFORM_RULES[platform];
  return PLATFORM_RULES.Instagram;
}

function cleanTopicLabel(raw: string, fallback = 'your topic'): string {
  const cleaned = (raw || '').replace(/https?:\/\/\S+/g, '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return fallback;
  return cleaned.length > 90 ? `${cleaned.slice(0, 87)}...` : cleaned;
}

function shortWords(raw: string, maxWords = 7, fallback = 'High-Impact Social Concept'): string {
  const words = cleanTopicLabel(raw, fallback)
    .replace(/[^\w\s&'-]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return fallback;
  return words.slice(0, maxWords).join(' ');
}

function detectModes(text: string): string[] {
  const lower = text.toLowerCase();
  const modes: string[] = [];
  if (/(strategy|roadmap|growth|pillar|position|funnel|audience|launch|campaign)/.test(lower)) {
    modes.push('Strategy');
  }
  if (/(script|caption|hook|reel|tiktok|carousel|thread|post|write|draft|copy|idea|youtube)/.test(lower)) {
    modes.push('Creator');
  }
  if (/(csv|data|metric|analytic|engagement|views|report|compare|competitor|audit|performance|rate)/.test(lower)) {
    modes.push('Analyst');
  }
  if (/(image|visual|thumbnail|design|color|layout|palette|typography|cover|ad)/.test(lower)) {
    modes.push('Visual');
  }
  if (/(calendar|schedule|plan|week|day|batch|timeline|cadence)/.test(lower)) {
    modes.push('Planner');
  }
  return modes.length > 0 ? modes : ['Strategy', 'Creator'];
}

function formatBrandHeadline(brand?: IncomingBrand | null): string {
  if (!brand?.name) return 'your brand';
  return brand.name.trim();
}

function safeBrandColors(brand?: IncomingBrand | null): string {
  if (Array.isArray(brand?.colorPalette) && brand!.colorPalette!.length > 0) {
    return brand!.colorPalette!.slice(0, 4).join(', ');
  }
  return 'deep slate, crisp white, and one high-contrast accent hue';
}

function formatBrandHashtags(brand?: IncomingBrand | null, platform?: string): string[] {
  const spec = getSpec(platform);
  const fromBrand = (brand?.keywordsAndHashtags || '')
    .split(/[\s,;|]+/)
    .map((t) => t.trim())
    .filter((t) => t.length > 1)
    .map((t) => (t.startsWith('#') ? t : `#${t.replace(/[^a-zA-Z0-9]/g, '')}`))
    .filter((t) => t.length > 2)
    .slice(0, 3);
  return Array.from(new Set([...fromBrand, ...spec.defaultHashtags])).slice(0, 6);
}

// ---------------------------------------------------------------------------
// 1. Local Rule Nodes — Co-Pilot Streaming Chat Reply
// ---------------------------------------------------------------------------
export function buildLocalChatReply(params: {
  userMessage: string;
  platforms: string[];
  analysisMode?: string;
  focusedPlatform?: string;
  brand?: IncomingBrand | null;
  analyticsContext?: string;
  attachments?: IncomingAttachment[];
  inspectedLinks?: ExtractedLinkData[];
  reason?: string;
}): string {
  const activePlatforms =
    params.analysisMode === 'individual' && params.focusedPlatform
      ? [params.focusedPlatform]
      : params.platforms.length > 0
      ? params.platforms
      : params.brand?.preferredPlatforms?.length
      ? params.brand.preferredPlatforms.slice(0, 3)
      : ['Instagram', 'LinkedIn'];

  const modes = detectModes(params.userMessage);
  const brandName = formatBrandHeadline(params.brand);
  const topic = cleanTopicLabel(params.userMessage, 'your social media goal');
  const lower = params.userMessage.toLowerCase();

  const sections: string[] = [];
  sections.push(`Active Modes: ${modes.join(', ')}`);
  sections.push(
    `> **Local Rule Nodes Active** — Running seamlessly with Bloom's built-in platform rules, your brand kit, and verified context${params.reason ? ` (${params.reason})` : ''}. Add or fix a provider key anytime in **AI Providers** or **Settings > Secrets** to switch back to live AI.`
  );

  // Inspected URL summary (real server-fetched facts!)
  if (Array.isArray(params.inspectedLinks) && params.inspectedLinks.length > 0) {
    const linkBullets = params.inspectedLinks.map((l) => {
      const parts: string[] = [`**${l.platform}** (${l.status})`];
      if (l.title) parts.push(`Title: *${l.title}*`);
      if (l.author) parts.push(`Creator: ${l.author}`);
      if (l.publicStatsNote) parts.push(l.publicStatsNote);
      if (l.description) parts.push(`Summary: ${l.description.slice(0, 220)}`);
      else if (l.contentSnippet) parts.push(`Excerpt: ${l.contentSnippet.slice(0, 200)}`);
      else parts.push(l.notice);
      return `- ${parts.join(' · ')}`;
    });
    sections.push(`### Inspected Link Signals\n${linkBullets.join('\n')}`);
  }

  // Attached file notice
  if (Array.isArray(params.attachments) && params.attachments.length > 0) {
    const fileNames = params.attachments.map((a) => `\`${a.name}\` (${a.kind})`).join(', ');
    sections.push(
      `### Attached Material\nDetected: ${fileNames}. Local Rule Nodes cannot visually parse raw pixels or transcribe binary audio/video offline, so the guidance below is structured around your prompt, platform rules, and brand context. For pixel-level vision or audio transcription, connect an active AI provider in **AI Providers**.`
    );
  }

  // Uploaded analytics grounding (real facts only!)
  if (params.analyticsContext && params.analyticsContext.trim()) {
    sections.push(
      `### Verified Analytics Snapshot\n${params.analyticsContext.trim()}`
    );
  }

  // Brand positioning context
  if (params.brand?.name) {
    const bits: string[] = [];
    if (params.brand.industry) bits.push(`**Industry:** ${params.brand.industry}`);
    if (params.brand.targetAudience) bits.push(`**Audience:** ${params.brand.targetAudience}`);
    if (params.brand.voiceTone) bits.push(`**Voice:** ${params.brand.voiceTone}`);
    if (params.brand.goals) bits.push(`**Goal:** ${params.brand.goals}`);
    if (bits.length > 0) {
      sections.push(`### Brand Context Applied (${brandName})\n- ${bits.join('\n- ')}`);
    }
  }

  // Platform-native execution plan table
  const tableRows = activePlatforms.map((p) => {
    const spec = getSpec(p);
    const primaryFormat = spec.formats[0];
    const primaryKpi = spec.primaryKpis[0]?.kpi || 'Engagement Rate';
    const hookSample = spec.hookPatterns[0]
      .replace(/\[topic\]/gi, shortWords(topic, 4, 'this topic'))
      .replace(/\[pain point\]/gi, 'low reach')
      .replace(/\[common mistake\]/gi, 'slow intros')
      .replace(/\[problem\]/gi, 'stalled growth')
      .replace(/\[audience\]/gi, params.brand?.targetAudience || 'your audience')
      .replace(/\[outcome\]/gi, params.brand?.goals || 'better results')
      .replace(/\[workflow\]/gi, 'content workflow')
      .replace(/\[task or launch\]/gi, 'launch')
      .replace(/\[single variable\]/gi, 'the opening hook')
      .replace(/\[approach A\]/gi, 'short hooks')
      .replace(/\[approach B\]/gi, 'long intros')
      .replace(/\[metric\/result\]/gi, 'engagement')
      .replace(/\[clear outcome\]/gi, 'win attention')
      .replace(/\[target role\]/gi, 'leaders')
      .replace(/\[contrarian insight\]/gi, 'clarity beats frequency')
      .replace(/\[milestone\]/gi, 'campaign')
      .replace(/\[Number\]/gi, '5')
      .replace(/\[Desired Outcome\]/gi, 'Grow Faster')
      .replace(/\[Season\/Goal\]/gi, 'Growth')
      .replace(/\[Solve Problem\]/gi, 'Fix Your Workflow')
      .replace(/\[idea\]/gi, topic)
      .replace(/\[simple observation\]/gi, 'simple hooks outperform complex edits')
      .replace(/\[scenario\]/gi, 'your next post')
      .replace(/\[process\]/gi, 'content creation')
      .replace(/\[X\]/gi, 'long intros')
      .replace(/\[Y\]/gi, 'sharp openers')
      .replace(/\[trend\]/gi, 'save-driven reach')
      .replace(/\[concrete effort\/project\]/gi, 'our recent content batch')
      .replace(/\[common advice\]/gi, 'posting daily without a hook')
      .replace(/\[niche\]/gi, params.brand?.industry || 'content');
    return `| **${p}** | ${primaryFormat} (${spec.aspectRatio}) | "${hookSample}" | ${primaryKpi} |`;
  });

  sections.push(
    `### Platform-Native Execution Plan\n| Platform | Best Format | Ready Opening Hook | Primary KPI |\n| :--- | :--- | :--- | :--- |\n${tableRows.join('\n')}`
  );

  // If user wants scripts/hooks/captions, give concrete draft outlines per platform
  if (/(script|hook|caption|write|draft|post|reel|tiktok|carousel|thread|copy|idea)/.test(lower) || activePlatforms.length <= 3) {
    const draftBlocks = activePlatforms.slice(0, 3).map((p) => {
      const spec = getSpec(p);
      const tags = formatBrandHashtags(params.brand, p).join(' ');
      const shortTopic = shortWords(topic, 6, 'Your Core Message');
      return `#### ${p} — ${spec.formats[0]} Draft
- **Hook:** ${spec.hookPatterns[1] ? spec.hookPatterns[1].replace(/\[.*?\]/g, shortTopic) : `Here is a focused breakdown of ${shortTopic}.`}
- **Core Beat:** Open with the specific problem for ${params.brand?.targetAudience || 'your audience'}, show 2–3 concrete steps or proof points, and keep pacing native to ${p}.
- **CTA:** ${spec.ctaStyle}
- **Visual Direction:** Use ${spec.aspectRatio} framing with high-contrast headline text and palette (${safeBrandColors(params.brand)}).
- **Tags / Keywords:** ${tags}`;
    });
    sections.push(`### Actionable Content Drafts\n${draftBlocks.join('\n\n')}`);
  }

  // Next concrete workflow actions
  const nextSteps = [
    `1. **Validate hooks first:** Publish 2 variations of your opening line on **${activePlatforms[0]}** and track **${getSpec(activePlatforms[0]).primaryKpis[0]?.kpi || 'saves/shares'}**.`,
    `2. **Turn this into assets:** Click **Send to Content Studio** below to build downloadable HTML/CSS/SVG post cards using your brand colors.`,
    `3. **Map the rollout:** Click **Send to Campaign Plan** to generate a full 7-, 14-, or 30-day calendar built locally with zero errors.`,
    `4. **Check your numbers:** Upload a CSV export in **Analytics Lab** for exact, rule-verified KPI breakdowns and charts.`,
  ];
  sections.push(`### Recommended Next Steps\n${nextSteps.join('\n')}`);

  return sections.join('\n\n');
}

// ---------------------------------------------------------------------------
// 2. Local Rule Nodes — Content Studio Pack
// ---------------------------------------------------------------------------
export function buildLocalStudioResult(params: {
  topic: string;
  deliverableType: string;
  platforms: string[];
  brand?: IncomingBrand | null;
  aspectRatioOverride?: string;
  creativeGoal?: string;
  preferredVisualStyle?: string;
  hookStyle?: string;
  reason?: string;
}) {
  const activePlatforms = params.platforms.length > 0 ? params.platforms : ['Instagram', 'LinkedIn'];
  const cleanTopic = cleanTopicLabel(params.topic, 'Brand Growth Spotlight');
  const titleWords = shortWords(cleanTopic, 6, 'Core Value Playbook');
  const brandName = formatBrandHeadline(params.brand);
  const audience = params.brand?.targetAudience || 'target readers and buyers';
  const colors = safeBrandColors(params.brand);
  const validStyle =
    params.preferredVisualStyle &&
    ['editorial_photo', 'bold_typography', 'data_card', 'quote_frame'].includes(params.preferredVisualStyle)
      ? params.preferredVisualStyle
      : 'bold_typography';

  const platformPacks = activePlatforms.map((p) => {
    const spec = getSpec(p);
    const chosenRatio =
      params.aspectRatioOverride && ['1:1', '4:5', '9:16', '16:9', '2:3'].includes(params.aspectRatioOverride)
        ? params.aspectRatioOverride
        : spec.aspectRatio;
    const hookText = spec.hookPatterns[0]
      .replace(/\[.*?\]/g, titleWords);

    return {
      platform: p,
      format: spec.formats[0],
      creativeTitle: `${p}: ${titleWords}`,
      creativeObjective: params.creativeGoal || params.brand?.goals || 'Awareness, saves & engagement',
      audienceInsight: `Tailored for ${audience} discovering content natively on ${p}.`,
      hook: hookText,
      body: `1. Call out the core challenge behind "${cleanTopic}".\n2. Break down 3 simple, practical takeaways ${brandName} stands behind.\n3. Close with a clear proof point or example built specifically for ${p} (${spec.formats[0]}).`,
      cta: spec.ctaStyle,
      visualDirection: `High-contrast ${chosenRatio} layout featuring a bold opening headline, clean negative space, subtle geometric accents, and brand palette (${colors}).`,
      visualHeadline: titleWords,
      visualSubtext: `Actionable ${p} breakdown for ${audience}`.slice(0, 120),
      visualKicker: brandName.toUpperCase().slice(0, 32),
      visualStyle: validStyle,
      aspectRatio: chosenRatio,
      imageGenerationPrompt: `Clean editorial social media graphic in ${chosenRatio} ratio for ${p}, representing "${cleanTopic}", crisp studio lighting, palette (${colors}), generous space for overlay typography, zero distorted text.`,
      compositionInstructions: `Top kicker, bold focal headline in upper-middle third, crisp supporting line below, compact brand mark & CTA pinned in safe bottom margin.`,
      colorTypographySpec: `Palette: ${colors}. Display sans headline with strong contrast; clean body copy >= 16px equivalent.`,
      whyItFitsPlatform: spec.bestPracticeNote,
      seoKeywords: spec.keywords,
      hashtags: formatBrandHashtags(params.brand, p),
      postingNote: `${spec.timeHypothesis} · Generated via Local Rule Nodes.`,
    };
  });

  const raw = {
    deliverableType: params.deliverableType,
    title: `${titleWords} — ${brandName} Studio Pack`,
    summary: `Built locally via Bloom Rule Nodes (${params.reason || 'default Gemini unavailable'}) with platform-native copy, visual card specs, hooks, SEO, and a 4-scene storyboard across ${activePlatforms.join(', ')}.`,
    platformPacks,
    hookVariations: [
      {
        hook: `Stop scrolling if ${titleWords} still feels harder than it should.`,
        angle: 'Pattern Interrupt',
        whyItWorks: 'Creates immediate tension in the first 2 seconds.',
      },
      {
        hook: `3 quick shifts that instantly upgrade ${titleWords}:`,
        angle: 'List / Value Promise',
        whyItWorks: 'Sets a clear, scannable payoff that encourages saves.',
      },
      {
        hook: `What most teams miss about ${titleWords} (and what to do instead):`,
        angle: 'Contrarian Insight',
        whyItWorks: 'Signals authority and drives comment discussion.',
      },
    ],
    seoStrategy: {
      primaryKeywords: Array.from(
        new Set([titleWords.toLowerCase(), ...getSpec(activePlatforms[0]).keywords])
      ).slice(0, 6),
      searchIntent: `Informational & solution-seeking intent around ${cleanTopic}.`,
      titles: [
        `${titleWords}: Practical Breakdown`,
        `How ${brandName} Approaches ${titleWords}`,
        `3 Mistakes to Avoid with ${titleWords}`,
      ],
      metaDescription: `Actionable ${activePlatforms.join(', ')} guide on ${cleanTopic} tailored for ${audience}.`,
    },
    storyboard: [
      {
        sceneNumber: 1,
        duration: '0–3s',
        visualDescription: `Bold opener showing "${titleWords}" headline over clean subject framing.`,
        cameraAngle: 'Medium close-up',
        movement: 'Subtle push-in',
        onScreenText: titleWords,
        voiceover: `Here is the fastest way to think about ${titleWords}.`,
        transition: 'Hard cut',
      },
      {
        sceneNumber: 2,
        duration: '3–10s',
        visualDescription: 'Highlight the common mistake or friction point with a simple visual contrast.',
        cameraAngle: 'Over-the-shoulder or graphic slide',
        movement: 'Static with punch-in crop',
        onScreenText: 'The common trap',
        voiceover: `Most people skip straight to tactics without fixing the core bottleneck.`,
        transition: 'Quick swipe',
      },
      {
        sceneNumber: 3,
        duration: '10–22s',
        visualDescription: 'Walk through 3 crisp bullet takeaways on screen using brand colors.',
        cameraAngle: 'Clean front frame / split card',
        movement: 'Gentle reveal',
        onScreenText: '3 steps that work',
        voiceover: `Focus on clarity first, adapt the format natively, and end with one clear action.`,
        transition: 'Snap cut',
      },
      {
        sceneNumber: 4,
        duration: '22–28s',
        visualDescription: `End card with ${brandName} sign-off and clear CTA in safe zone.`,
        cameraAngle: 'Centered card',
        movement: 'Hold',
        onScreenText: getSpec(activePlatforms[0]).ctaStyle.slice(0, 42),
        voiceover: getSpec(activePlatforms[0]).ctaStyle,
        transition: 'Fade out',
      },
    ],
    bRollSuggestions: [
      'Clean workspace shot demonstrating the core workflow in action.',
      'Close-up hand gesture or product detail matching brand colors.',
      'Simple screen recording or checklist overlay reinforcing step 2.',
    ],
    editingInstructions: [
      'Keep captions high-contrast inside the safe zone away from platform UI icons.',
      'Trim dead air before frame 1 so spoken audio hits immediately.',
      'Use brand palette consistently across title card, highlight bars, and end screen.',
    ],
  };

  return validateStudioResult(raw, params.deliverableType, activePlatforms[0]);
}

// ---------------------------------------------------------------------------
// 3. Local Rule Nodes — Quick Multi-Platform Posts (Co-Pilot)
// ---------------------------------------------------------------------------
export function buildLocalQuickPostsResult(params: {
  topic: string;
  platforms: string[];
  analysisMode?: string;
  focusedPlatform?: string;
  brand?: IncomingBrand | null;
  reason?: string;
}) {
  const effectivePlatforms =
    params.analysisMode === 'individual' && params.focusedPlatform
      ? [params.focusedPlatform]
      : params.platforms.length > 0
      ? params.platforms
      : ['Instagram', 'LinkedIn', 'X'];

  const cleanTopic = cleanTopicLabel(params.topic, 'Your Core Topic');
  const titleWords = shortWords(cleanTopic, 6, 'Key Takeaway');
  const brandName = formatBrandHeadline(params.brand);
  const colors = safeBrandColors(params.brand);

  const targetSpecs: Array<{ platform: string; format: string }> =
    effectivePlatforms.length === 1
      ? getSpec(effectivePlatforms[0])
          .formats.slice(0, 2)
          .map((fmt) => ({ platform: effectivePlatforms[0], format: fmt }))
      : effectivePlatforms.map((p) => ({ platform: p, format: getSpec(p).formats[0] }));

  const platformPacks = targetSpecs.map(({ platform, format }, idx) => {
    const spec = getSpec(platform);
    const hookPattern = spec.hookPatterns[idx % spec.hookPatterns.length] || spec.hookPatterns[0];
    return {
      platform,
      format,
      hook: hookPattern.replace(/\[.*?\]/g, titleWords),
      body: `Focus on "${cleanTopic}" with a clear ${platform}-native ${format} angle for ${params.brand?.targetAudience || 'your audience'}.\n\n• Open directly on the problem.\n• Share 2–3 crisp, actionable steps.\n• Finish with one concrete prompt or takeaway.`,
      cta: spec.ctaStyle,
      visualDirection: `${spec.aspectRatio} editorial graphic using ${colors}, bold focal headline, and balanced negative space.`,
      visualHeadline: titleWords,
      visualSubtext: `${platform} · ${format} playbook`,
      visualKicker: brandName.toUpperCase().slice(0, 28),
      visualStyle: idx % 2 === 0 ? 'bold_typography' : 'data_card',
      aspectRatio: spec.aspectRatio,
      seoKeywords: spec.keywords,
      hashtags: formatBrandHashtags(params.brand, platform),
      postingNote: `${spec.timeHypothesis} · Local Rule Nodes draft.`,
    };
  });

  const raw = {
    overviewMarkdown: `- **Generated with Local Rule Nodes** (${params.reason || 'default Gemini unavailable'}) — no workflow interruption.\n- Adapted **${platformPacks.length} platform-native post cards** for **${effectivePlatforms.join(', ')}** around *${cleanTopic}*.\n- Open any card below to edit copy, tweak colors, download, or move it into **Content Studio**.`,
    platformPacks,
  };

  return validateQuickPostsResult(raw, effectivePlatforms[0]);
}

// ---------------------------------------------------------------------------
// 4. Local Rule Nodes — Campaign Calendar Plan
// ---------------------------------------------------------------------------
export function buildLocalCalendarResult(params: {
  goal: string;
  campaignFocus: string;
  durationDays: number;
  startDate: string;
  platforms: string[];
  postsPerWeek: number;
  brand?: IncomingBrand | null;
  reason?: string;
}) {
  const activePlatforms = params.platforms.length > 0 ? params.platforms : ['Instagram', 'LinkedIn', 'TikTok'];
  const targetCount = Math.min(30, Math.max(5, Math.round((params.durationDays / 7) * params.postsPerWeek)));
  const cleanFocus = cleanTopicLabel(params.campaignFocus, 'Core Campaign');
  const shortFocus = shortWords(cleanFocus, 5, 'Campaign Focus');
  const start = Date.parse(params.startDate);
  const baseTs = Number.isFinite(start) ? start : Date.now();
  const pillars = ['Education & How-To', 'Proof & Case Study', 'Problem → Solution', 'Community Conversation', 'Offer & Conversion'];

  const items = Array.from({ length: targetCount }, (_, i) => {
    const dayOffset = Math.round((i * Math.max(params.durationDays - 1, 1)) / Math.max(targetCount - 1, 1));
    const dateObj = new Date(baseTs + dayOffset * 86400_000);
    const isoDate = dateObj.toISOString().slice(0, 10);
    const platform = activePlatforms[i % activePlatforms.length];
    const spec = getSpec(platform);
    const format = spec.formats[i % spec.formats.length];
    const pillar = pillars[i % pillars.length];
    const hook = spec.hookPatterns[i % spec.hookPatterns.length].replace(/\[.*?\]/g, shortFocus);

    return {
      date: isoDate,
      dayLabel: `Day ${dayOffset + 1}`,
      platform,
      contentPillar: pillar,
      topic: `${pillar}: ${shortFocus} (#${i + 1})`,
      format,
      hook,
      creativeDirection: `Use ${spec.aspectRatio} native layout, bold first-frame headline, and brand palette (${safeBrandColors(params.brand)}).`,
      captionBrief: `Teach or highlight one concrete angle of "${cleanFocus}" tailored for ${platform} (${format}) with concise scannable lines.`,
      cta: spec.ctaStyle,
      objective: i % 3 === 2 ? 'Conversion / Click' : i % 2 === 0 ? 'Reach & Saves' : 'Engagement / Comments',
      recommendedTime: spec.timeHypothesis,
    };
  });

  const weekCount = Math.max(1, Math.ceil(params.durationDays / 7));
  const weeklyThemes = Array.from({ length: weekCount }, (_, w) =>
    w === 0
      ? `Week 1: Hook awareness & core problem framing around ${shortFocus}`
      : w === 1
      ? `Week 2: Proof, walkthroughs & saveable frameworks for ${shortFocus}`
      : `Week ${w + 1}: Conversion pushes, objection handling & repurposing winners`
  );

  const raw = {
    title: `${params.durationDays}-Day ${shortFocus} Plan (Local Rule Nodes)`,
    weeklyThemes,
    batchingRecommendations: [
      `Script all ${Math.min(targetCount, 6)} core hooks in one 45-minute session before recording or designing.`,
      `Batch visual templates using ${safeBrandColors(params.brand)} so every card stays cohesive across platforms.`,
      `Film short-form vertical clips once, then crop/export cleanly for each vertical network without watermarks.`,
    ],
    repurposingOpportunities: [
      `Turn your top-performing ${activePlatforms[0]} educational post into a carousel or thread on another network.`,
      `Repurpose frequently asked comments into follow-up Q&A posts for Week 2+.`,
      `Group 3 short tips into one weekly summary graphic or long-form outline.`,
    ],
    items,
  };

  return validateCalendarResult(raw, params.goal, params.startDate, activePlatforms[0]);
}

// ---------------------------------------------------------------------------
// 5. Local Rule Nodes — Analytics Insights (100% Grounded in Real CSV Numbers)
// ---------------------------------------------------------------------------
export function buildLocalAnalyticsInsights(params: {
  summary: Record<string, unknown>;
  platformBreakdown: Record<string, unknown>[];
  formatBreakdown: Record<string, unknown>[];
  sampleRows: Record<string, unknown>[];
  goal: string;
  analysisMode?: string;
  focusedPlatform?: string;
  dataQuality?: Record<string, unknown> | null;
  reason?: string;
}) {
  const s = params.summary || {};
  const totalPosts = Number(s.totalPosts || 0);
  const totalViews = Number(s.totalViews || 0);
  const avgEr = Number(s.avgEngagementRate || 0);
  const topFormat = String(s.topFormat || 'Unknown');
  const bestPost = String(s.bestPostTitle || '—');
  const weakestPost = String(s.weakestPostTitle || '—');
  const scopeLabel =
    params.analysisMode === 'individual' && params.focusedPlatform
      ? params.focusedPlatform
      : 'all uploaded platforms';

  const verifiedFindings: string[] = [
    `Analyzed ${totalPosts.toLocaleString()} verified posts across ${scopeLabel} using Local Rule Nodes (deterministic calculation).`,
    `Total recorded views/exposure: ${totalViews.toLocaleString()} · Average engagement rate: ${avgEr.toFixed(2)}%.`,
    `Top-performing format in dataset: ${topFormat}.`,
    `Highest-ranked post: "${bestPost}" · Lowest-ranked post: "${weakestPost}".`,
  ];

  if (Array.isArray(params.platformBreakdown) && params.platformBreakdown.length > 0) {
    const platSummary = params.platformBreakdown
      .slice(0, 4)
      .map((p) => {
        const name = String(p.label || p.name || p.platform || 'Platform');
        const count = Number(p.posts || p.count || 0);
        const er = Number(p.avgEngagementRate ?? p.engagementRate ?? 0);
        return `${name} (${count} posts, ${er.toFixed(2)}% avg ER)`;
      })
      .join('; ');
    verifiedFindings.push(`Platform breakdown (note: network exposure units differ across platforms): ${platSummary}.`);
  }

  if (params.dataQuality && typeof params.dataQuality === 'object') {
    const dq = params.dataQuality;
    const dup = Number(dq.duplicatesRemoved || 0);
    const missing = Number(dq.rowsWithMissingValues || 0);
    const malformed = Number(dq.malformedRowsCount || 0);
    if (dup > 0 || missing > 0 || malformed > 0) {
      verifiedFindings.push(
        `Data hygiene check: ${dup} duplicate row(s) removed, ${missing} row(s) with missing values, ${malformed} malformed row(s) flagged.`
      );
    } else {
      verifiedFindings.push('Data hygiene check: no duplicate or malformed rows flagged in the imported dataset.');
    }
  }

  const raw = {
    verifiedFindings,
    aiEstimates: [
      `Strategic hypothesis: repeating the structural hook and pacing of "${bestPost}" in the ${topFormat} format is likely the highest-leverage experiment for "${params.goal}".`,
      `Note: audience watch time, retention curves, CTR, and posting-hour benchmarks are not estimated when absent from the uploaded CSV.`,
    ],
    contentRankingsSummary: `Your top performer is "${bestPost}" while "${weakestPost}" sits at the bottom of the recorded set (${totalPosts} posts, ${avgEr.toFixed(2)}% average engagement). ${topFormat} leads format performance.`,
    audienceAndFormatPatterns: `Within ${scopeLabel}, ${topFormat} consistently anchors engagement compared to secondary formats in the uploaded CSV. Keep platform exposure definitions separate (e.g., Reach vs. Views vs. Impressions) when comparing channels.`,
    nextActions: [
      `Produce 2–3 follow-up variations modeled on "${bestPost}" using the ${topFormat} format.`,
      `Audit the first line/hook and creative framing of "${weakestPost}" before reusing that topic.`,
      `Keep exporting consistent date, format, saves, and shares columns so future CSV checks stay clean.`,
      `Note: running on Local Rule Nodes (${params.reason || 'default Gemini unavailable'}) — every metric cited above comes strictly from your uploaded CSV.`,
    ],
    roadmapPhases: [
      {
        phase: 'Phase 1 – Research & Foundation',
        timeline: 'Weeks 1–2',
        actions: `Benchmark ${topFormat} winners like "${bestPost}" and fill any missing tracking columns in your analytics export.`,
        kpis: `Baseline ${avgEr.toFixed(2)}% avg ER · 100% consistent post tagging`,
      },
      {
        phase: 'Phase 2 – Content Development',
        timeline: 'Weeks 3–4',
        actions: `Batch 2 variations per week inspired by your top ${scopeLabel} hooks and retire underperforming templates.`,
        kpis: 'Saves rate & hook hold consistency',
      },
      {
        phase: 'Phase 3 – Growth & Distribution',
        timeline: 'Weeks 5–6',
        actions: `Repurpose highest-engagement ${topFormat} concepts across your secondary platforms with native aspect ratios.`,
        kpis: 'Total views, shares & non-follower reach',
      },
      {
        phase: 'Phase 4 – Performance Optimization',
        timeline: 'Weeks 7–8',
        actions: `Re-upload fresh CSV exports to Analytics Lab to compare cohort lift against the ${avgEr.toFixed(2)}% baseline.`,
        kpis: 'Net engagement-rate lift & top-quartile post ratio',
      },
    ],
  };

  return validateAnalyticsInsightsResult(raw);
}

// ---------------------------------------------------------------------------
// 6. Local Rule Nodes — Visual Audit (Honest Rule-Based Evaluation)
// ---------------------------------------------------------------------------
export function buildLocalVisualAudit(params: {
  targetPlatform: string;
  contextNotes?: string;
  brand?: IncomingBrand | null;
  inspectedLink?: ExtractedLinkData | null;
  reason?: string;
}) {
  const spec = getSpec(params.targetPlatform);
  const colors = safeBrandColors(params.brand);
  const focus = cleanTopicLabel(params.contextNotes || params.inspectedLink?.title || 'social creative', 'social creative');

  const raw = {
    creativeType: `${params.targetPlatform} ${spec.formats[0]} (${spec.aspectRatio})`,
    overallEvaluation: `Evaluated using Local Rule Nodes (${params.reason || 'default Gemini unavailable'}) against ${params.targetPlatform} layout best practices for "${focus}". Because no live vision AI model inspected raw image pixels, the checklist and scores below reflect platform-specific design heuristics rather than pixel-level inspection.`,
    subjectiveScoringDisclaimer:
      'Local Rule Nodes heuristic checklist only — not live computer-vision pixel inspection or measured engagement performance.',
    pillarScores: {
      thumbstop: {
        score: 7,
        explanation: `Verify the primary focal subject and 4–7 word hook dominate the top/center safe zone for ${params.targetPlatform}.`,
      },
      compositionHierarchy: {
        score: 7,
        explanation: `Keep one clear visual anchor and generous negative space aligned to ${spec.aspectRatio} framing.`,
      },
      colorTypography: {
        score: 7,
        explanation: `Use strong luminance contrast between text and background with readable display typography and palette (${colors}).`,
      },
      brandFit: {
        score: params.brand?.name ? 8 : 6,
        explanation: params.brand?.name
          ? `Align accent hues, logo placement, and tone consistently with ${params.brand.name}.`
          : 'Define a Brand Workspace kit to lock palette, typography, and voice guidelines.',
      },
    },
    composition: {
      subjectPlacement: 'Place the primary subject on the rule-of-thirds intersection away from right/bottom platform UI icons.',
      framing: `Match native ${params.targetPlatform} aspect ratio (${spec.aspectRatio}) to maximize feed height.`,
      visualHierarchy: '1. Focal subject or bold headline → 2. Short subtext → 3. Compact brand badge or CTA.',
      background: 'Simplify cluttered backgrounds with soft blur or subtle gradient scrim behind overlaid text.',
      lightingContrast: 'Keep text-to-background contrast high (avoid thin mid-tone text over busy photography).',
      balanceNegativeSpace: 'Preserve at least 20–25% breathing room around typography so mobile viewers parse it in under 1 second.',
    },
    design: {
      colorPalette: `Stick to 1 dominant base, 1 supporting surface, and 1 accent hue (${colors}).`,
      typographyReadability: 'Cap overlay headlines to 4–8 bold words; avoid script fonts at small mobile sizes.',
      brandingConsistency: params.brand?.name
        ? `Carry ${params.brand.name}'s visual identity consistently across thumbnails, covers, and carousel slides.`
        : 'Keep logo placement small and consistent across posts.',
      layout: `Follow ${params.targetPlatform} safe-zone margins so captions and buttons never obstruct text.`,
    },
    marketingEffectiveness: {
      firstImpression: 'Ensure a viewer scrolling silently understands the topic within 1 second.',
      attentionPotential: 'High-contrast faces, clear before/after frames, or sharp data numbers typically improve scroll-stop.',
      messageClarity: 'Focus every graphic on a single idea instead of stacking multiple competing offers.',
      audienceRelevance: `Call out ${params.brand?.targetAudience || 'the target reader'} directly in the headline or kicker.`,
      visualStorytelling: 'Show outcome/proof visually instead of relying solely on text.',
      ctaVisibility: `Keep one crisp CTA aligned with ${params.targetPlatform}: "${spec.ctaStyle}".`,
    },
    strengths: [
      `Structured directly against ${params.targetPlatform} native ${spec.aspectRatio} best practices.`,
      params.inspectedLink?.title
        ? `Linked metadata verified from ${params.inspectedLink.platform}: "${params.inspectedLink.title}".`
        : 'Ready to hand off directly into Content Studio for editable card generation.',
    ],
    weaknesses: [
      'Local Rule Nodes cannot inspect raw image pixels — connect a vision-capable API key in AI Providers for literal pixel critique.',
    ],
    platformImprovements: [
      `Frame specifically for ${params.targetPlatform} (${spec.aspectRatio}) with UI safe zones respected.`,
      `Keep overlay text punchy and under 7 words for instant mobile legibility.`,
      spec.bestPracticeNote,
    ],
    improvementOpportunities: [
      'Test two distinct headline variations against the same background visual.',
      'Increase foreground-to-background contrast behind the main hook text.',
    ],
    recommendedChanges: [
      'Tighten headline copy to 4–7 punchy words.',
      'Add a subtle dark or light scrim under overlay typography.',
      'Move any CTA or badge away from bottom-right platform overlays.',
    ],
    imageGenerationPrompt: `Clean ${spec.aspectRatio} editorial social graphic for ${params.targetPlatform} showcasing "${focus}", palette (${colors}), crisp lighting, strong negative space for bold overlay headline, modern commercial aesthetic.`,
    redesignedDirection: {
      conceptTitle: `${params.targetPlatform} High-Contrast Redesign`,
      creativeDirection: `Rebuild around a single focal subject, bold headline, and ${colors} palette.`,
      compositionLayout: `Upper-third focal headline, centered clean subject, bottom-safe brand cue (${spec.aspectRatio}).`,
      colorPalette: colors,
      typography: 'Heavy geometric sans headline paired with clean medium-weight subtext.',
      textOverlay: shortWords(focus, 6, 'Clear Value Hook'),
      visualStorytelling: 'Lead immediately with the payoff or visual proof point.',
      editingNotes: 'Export crisp high-DPI PNG or editable SVG directly from Content Studio.',
    },
  };

  return validateVisualAuditResult(raw);
}

// ---------------------------------------------------------------------------
// 7. Local Rule Nodes — Individual Post Deep-Dive
// ---------------------------------------------------------------------------
export function buildLocalPostDeepDive(params: {
  platform: string;
  postTitle?: string;
  format?: string;
  captionOrScript?: string;
  notes?: string;
  metricsRow?: Record<string, unknown> | null;
  platformBaseline?: Record<string, unknown> | null;
  inspectedLink?: ExtractedLinkData | null;
  reason?: string;
}) {
  const spec = getSpec(params.platform);
  const title =
    params.postTitle?.trim() || params.inspectedLink?.title || `${params.platform} Post`;
  const format = params.format?.trim() || spec.formats[0];
  const caption = (params.captionOrScript || params.inspectedLink?.description || '').trim();

  const verifiedMetricsUsed: string[] = [];
  let verdict: 'Outperformer' | 'Solid' | 'Needs Optimization' = 'Solid';

  if (params.metricsRow && typeof params.metricsRow === 'object') {
    const views = Number(params.metricsRow.views || 0);
    const er = Number(params.metricsRow.engagementRate || 0);
    const saves = Number(params.metricsRow.saves || 0);
    const shares = Number(params.metricsRow.shares || 0);
    if (views > 0) verifiedMetricsUsed.push(`Views: ${views.toLocaleString()}`);
    if (er > 0) verifiedMetricsUsed.push(`Engagement Rate: ${er.toFixed(2)}%`);
    if (saves > 0) verifiedMetricsUsed.push(`Saves: ${saves.toLocaleString()}`);
    if (shares > 0) verifiedMetricsUsed.push(`Shares: ${shares.toLocaleString()}`);

    if (params.platformBaseline && typeof params.platformBaseline === 'object') {
      const baseEr = Number(params.platformBaseline.avgEngagementRate || 0);
      if (baseEr > 0 && er > 0) {
        if (er >= baseEr * 1.15) verdict = 'Outperformer';
        else if (er < baseEr * 0.8) verdict = 'Needs Optimization';
        verifiedMetricsUsed.push(`Platform Baseline Avg ER: ${baseEr.toFixed(2)}%`);
      }
    }
  }
  if (params.inspectedLink?.publicStatsNote) {
    verifiedMetricsUsed.push(params.inspectedLink.publicStatsNote);
  }

  const captionLen = caption.length;
  const strengths: string[] = [
    `Formatted natively for ${params.platform} (${format}).`,
    captionLen > 0
      ? `Includes working copy (${captionLen} characters) ready for hook tightening.`
      : `Clear topic anchor ("${title}") suited for ${params.platform} discovery.`,
  ];
  const weaknesses: string[] = [];
  if (captionLen === 0) {
    weaknesses.push('No caption/script text supplied yet — tighten the first 2 lines for scroll-stop.');
  } else if (captionLen < 60) {
    weaknesses.push('Caption copy is very brief; adding a concrete takeaway or CTA can boost saves/comments.');
  } else if (captionLen > 900) {
    weaknesses.push('Copy is long — verify line 1 delivers the payoff before the truncation fold.');
  } else {
    weaknesses.push('Review whether the opening line creates immediate curiosity without throat-clearing.');
  }

  const raw = {
    platform: params.platform,
    postTitle: title,
    format,
    performanceVerdict: verdict,
    verifiedMetricsUsed,
    unavailableMetricsNotice: `Evaluated via Local Rule Nodes (${params.reason || 'default Gemini unavailable'}). Private metrics (watch time, retention curve, CTR, impressions) are only included when explicitly present in your uploaded CSV row or notes.`,
    whyItPerformed:
      verdict === 'Outperformer'
        ? `This ${params.platform} ${format} beat the uploaded platform average engagement rate. Prioritize replicating its hook framing and format structure.`
        : verdict === 'Needs Optimization'
        ? `This ${params.platform} ${format} trailed the uploaded platform average engagement rate. Tightening the opening hook, visual contrast, and CTA clarity are the highest-leverage improvements.`
        : `Evaluated qualitatively against ${params.platform} ${format} best practices (${spec.bestPracticeNote}). Attach a CSV row to benchmark exact lift against your account average.`,
    strengths,
    weaknesses,
    hookImprovements: spec.hookPatterns.slice(0, 3).map((h) => h.replace(/\[.*?\]/g, shortWords(title, 5, 'this topic'))),
    captionOrScriptRewrite: {
      hook: spec.hookPatterns[0].replace(/\[.*?\]/g, shortWords(title, 5, 'this topic')),
      body: caption
        ? `Sharpened structure around your original draft:\n\n• Lead with the payoff: ${caption.slice(0, 140)}${caption.length > 140 ? '...' : ''}\n• Break supporting points into short scannable lines.\n• Keep phrasing tailored strictly to ${params.platform}.`
        : `1. Name the specific challenge behind "${title}".\n2. Give 3 quick, actionable steps.\n3. Close with one clear takeaway for your audience.`,
      cta: spec.ctaStyle,
    },
    platformSpecificTweaks: {
      titleOptions:
        params.platform === 'YouTube' || params.platform === 'YouTube Shorts'
          ? [
              `${shortWords(title, 6)}: What Actually Works`,
              `The Fast Guide to ${shortWords(title, 5)}`,
              `Fix ${shortWords(title, 4)} in 3 Simple Steps`,
            ]
          : undefined,
      thumbnailConcept: `High-contrast ${spec.aspectRatio} frame with a bold 4–6 word focal hook and clear visual proof.`,
      seoKeywordsOrTags: spec.keywords,
      formatRecommendation: spec.bestPracticeNote,
    },
  };

  return validatePostDeepDiveResult(raw, params.platform, title, format);
}

// ---------------------------------------------------------------------------
// 8. Local Rule Nodes — Competitor Intelligence
// ---------------------------------------------------------------------------
export function buildLocalCompetitorIntel(params: {
  platform: string;
  competitorName: string;
  websiteUrl?: string;
  socialProfileUrl?: string;
  notes?: string;
  goal?: string;
  inspectedLinks?: ExtractedLinkData[];
  brand?: IncomingBrand | null;
  reason?: string;
}) {
  const spec = getSpec(params.platform);
  const comp = params.competitorName.trim();
  const linkHighlights = (params.inspectedLinks || [])
    .filter((l) => l.title || l.description)
    .map((l) => `${l.platform}: ${l.title || l.domain}${l.description ? ` — ${l.description.slice(0, 140)}` : ''}`);

  const raw = {
    platform: params.platform,
    competitorName: comp,
    positioningSummary:
      linkHighlights.length > 0
        ? `${comp} on ${params.platform} (inspected public metadata: ${linkHighlights.join(' | ')}). Evaluated via Local Rule Nodes to highlight differentiation angles for ${formatBrandHeadline(params.brand)}.`
        : `${comp} benchmark brief strictly scoped to ${params.platform}. Generated with Local Rule Nodes using your supplied notes and platform-native framework.`,
    observedVsEstimatedNote: `Local Rule Nodes audit (${params.reason || 'default Gemini unavailable'}): ${linkHighlights.length > 0 ? 'Public metadata was extracted directly from the provided URL(s). ' : ''}Private competitor metrics (exact follower growth, engagement rate, impressions, or backend revenue) are unavailable and never fabricated.`,
    contentFormatsUsed: spec.formats.slice(0, 3).map((fmt, i) => ({
      format: fmt,
      role:
        i === 0
          ? 'Primary discovery & reach driver'
          : i === 1
          ? 'Education, saves & authority building'
          : 'Community touchpoint & conversion support',
    })),
    postingCadenceAnalysis: `Benchmark rhythm to test on ${params.platform}: ${spec.postingCadence}`,
    recurringThemes: [
      `Core product/value education around ${comp}'s primary audience pain points`,
      'Quick wins, tips, and myth-busting posts optimized for shares',
      'Proof-oriented breakdowns and community Q&A prompts',
    ],
    engagementPatterns: spec.audienceBehaviours,
    topPerformingAngles: spec.hookPatterns.slice(0, 3).map((h) => h.replace(/\[.*?\]/g, comp)),
    gapsAndOpportunities: [
      `Lead with clearer, faster opening hooks inside the first 2–3 seconds on ${params.platform}.`,
      `Use sharper visual contrast and structured frameworks that readers immediately save.`,
      `Address specific niche questions that broader competitors like ${comp} leave generic.`,
    ],
    differentiationPlaybook: [
      `Own a repeatable ${spec.formats[0]} series tailored uniquely to ${params.brand?.targetAudience || 'your core audience'}.`,
      `Pair stronger CTAs (${spec.ctaStyle}) with clear brand palette consistency.`,
      `Track your own CSV benchmarks monthly in Analytics Lab to verify share-of-attention lift.`,
    ],
  };

  return validateCompetitorIntelResult(raw, params.platform, comp);
}

// ---------------------------------------------------------------------------
// 9. Local Rule Nodes — Platform Playbook
// ---------------------------------------------------------------------------
export function buildLocalPlatformPlaybook(params: {
  platform: string;
  goal?: string;
  brand?: IncomingBrand | null;
  reason?: string;
}) {
  const spec = getSpec(params.platform);
  const raw = {
    platform: params.platform,
    summary: `Native ${params.platform} playbook for ${formatBrandHeadline(params.brand)} focused on "${params.goal || 'Organic Growth & Engagement'}". ${spec.bestPracticeNote} (Generated via Local Rule Nodes — ${params.reason || 'default Gemini unavailable'}.)`,
    nativeFormats: spec.formats.slice(0, 4).map((fmt, i) => ({
      format: fmt,
      bestFor: i === 0 ? 'Discovery & top-of-funnel reach' : i === 1 ? 'Saves, depth & authority' : 'Community replies & conversion',
      idealLength: spec.aspectRatio === '16:9' ? '6–10 min or crisp card' : spec.aspectRatio === '9:16' ? '20–45 seconds' : '5–8 slides or scannable post',
    })),
    hookPatterns: spec.hookPatterns,
    postingCadence: spec.postingCadence,
    primaryKpis: spec.primaryKpis,
    audienceBehaviours: spec.audienceBehaviours,
    commonMistakes: spec.commonMistakes,
    currentTrendsNote: `Local Rule Nodes guidance: ${spec.bestPracticeNote} Enable a live AI provider with Web Grounding in AI Providers for up-to-the-minute search citations.`,
  };

  return validatePlatformPlaybookResult(raw, params.platform);
}

// ---------------------------------------------------------------------------
// 10. Local Rule Nodes — CSV AI Prompt Panel (Exact Data-Grounded Charts!)
// ---------------------------------------------------------------------------
export function buildLocalCsvPromptResult(params: {
  prompt: string;
  csvContext: Record<string, unknown>;
  selectedPlatforms: string[];
  focusedPlatform?: string;
  reason?: string;
}) {
  const ctx = params.csvContext || {};
  const summary = (ctx.summary && typeof ctx.summary === 'object'
    ? ctx.summary
    : {}) as Record<string, unknown>;
  const platformBreakdown = Array.isArray(ctx.platformBreakdown)
    ? (ctx.platformBreakdown as Record<string, unknown>[])
    : [];
  const formatBreakdown = Array.isArray(ctx.formatBreakdown)
    ? (ctx.formatBreakdown as Record<string, unknown>[])
    : [];
  const topPosts = Array.isArray(ctx.topPosts)
    ? (ctx.topPosts as Record<string, unknown>[])
    : Array.isArray(ctx.sampleRows)
    ? (ctx.sampleRows as Record<string, unknown>[])
    : [];
  const dataQuality =
    ctx.dataQuality && typeof ctx.dataQuality === 'object'
      ? (ctx.dataQuality as Record<string, unknown>)
      : null;

  const totalPosts = Number(summary.totalPosts || topPosts.length || 0);
  const totalViews = Number(summary.totalViews || 0);
  const avgEr = Number(summary.avgEngagementRate || 0);
  const topFormat = String(summary.topFormat || '—');
  const bestPostTitle = String(summary.bestPostTitle || '—');
  const weakestPostTitle = String(summary.weakestPostTitle || '—');

  const scopeText =
    params.selectedPlatforms.length > 0
      ? params.selectedPlatforms.join(', ')
      : params.focusedPlatform || 'Selected Dataset';

  const metrics: Array<{ label: string; value: string; context?: string; status: 'verified' | 'estimate' }> = [
    { label: 'Total Posts', value: totalPosts.toLocaleString(), context: scopeText, status: 'verified' },
    { label: 'Total Views / Exposure', value: totalViews.toLocaleString(), context: 'Verified CSV sum', status: 'verified' },
    { label: 'Avg Engagement Rate', value: `${avgEr.toFixed(2)}%`, context: 'Across selected rows', status: 'verified' },
    { label: 'Top Format', value: topFormat, context: 'Leading format', status: 'verified' },
  ];

  const charts: Array<{
    id: string;
    title: string;
    subtitle?: string;
    type: 'bar' | 'line' | 'comparison';
    unit?: string;
    isEstimate?: boolean;
    items: Array<{ label: string; value: number; note?: string }>;
  }> = [];

  if (formatBreakdown.length > 0) {
    charts.push({
      id: 'local-format-er',
      title: 'Engagement Rate by Format',
      subtitle: 'Computed directly from your uploaded CSV',
      type: 'bar',
      unit: '%',
      isEstimate: false,
      items: formatBreakdown.slice(0, 6).map((f) => ({
        label: String(f.label || f.format || f.name || 'Format'),
        value: Number(Number(f.avgEngagementRate ?? f.engagementRate ?? f.value ?? 0).toFixed(2)),
        note: f.posts ? `${f.posts} posts` : undefined,
      })),
    });
  }

  if (platformBreakdown.length > 1) {
    charts.push({
      id: 'local-platform-views',
      title: 'Views / Exposure by Platform',
      subtitle: 'Platform exposure definitions may vary by network',
      type: 'bar',
      unit: '',
      isEstimate: false,
      items: platformBreakdown.slice(0, 6).map((p) => ({
        label: String(p.label || p.platform || p.name || 'Platform'),
        value: Number(p.views ?? p.totalViews ?? p.value ?? 0),
        note: p.avgEngagementRate ? `${Number(p.avgEngagementRate).toFixed(2)}% ER` : undefined,
      })),
    });
  } else if (topPosts.length > 0) {
    charts.push({
      id: 'local-top-posts',
      title: 'Top Posts by Views',
      subtitle: 'Exact figures from uploaded CSV rows',
      type: 'bar',
      unit: '',
      isEstimate: false,
      items: topPosts.slice(0, 6).map((r) => ({
        label: String(r.title || r.label || 'Post').slice(0, 28),
        value: Number(r.views || 0),
        note: r.engagementRate ? `${Number(r.engagementRate).toFixed(2)}% ER` : undefined,
      })),
    });
  }

  const rankedRows = topPosts.slice(0, 6).map((r) => [
    String(r.title || 'Post').slice(0, 42),
    String(r.platform || scopeText),
    String(r.format || '—'),
    Number(r.views || 0).toLocaleString(),
    `${Number(r.engagementRate || 0).toFixed(2)}%`,
  ]);

  const dqLine = dataQuality
    ? `\n- **Data hygiene:** ${Number(dataQuality.duplicatesRemoved || 0)} duplicates removed, ${Number(dataQuality.rowsWithMissingValues || 0)} rows with missing values.`
    : '';

  const answerMarkdown = [
    `> **Local Rule Nodes** computed this answer directly from your uploaded CSV (${params.reason || 'default Gemini unavailable'}) — every number below is exact and verified.`,
    `### Snapshot for ${scopeText}\n- **Posts analyzed:** ${totalPosts.toLocaleString()}\n- **Total views / exposure:** ${totalViews.toLocaleString()}\n- **Average engagement rate:** ${avgEr.toFixed(2)}%\n- **Top format:** ${topFormat}\n- **Best post:** *${bestPostTitle}*\n- **Weakest post:** *${weakestPostTitle}*${dqLine}`,
    `### Direct Answer to: "${params.prompt.slice(0, 120)}"\nDouble down on **${topFormat}** and repeat the framing patterns behind **${bestPostTitle}**. Audit the opening hook and format fit of **${weakestPostTitle}** before republishing that theme.`,
  ].join('\n\n');

  const raw = {
    answerMarkdown,
    verifiedDataNote: `Local Rule Nodes verified ${totalPosts} rows strictly from uploaded CSV context for [${scopeText}]. No numbers were fabricated.`,
    metrics,
    charts,
    ...(rankedRows.length > 0
      ? {
          rankedTable: {
            title: 'Top Recorded Posts (Verified CSV)',
            columns: ['Post', 'Platform', 'Format', 'Views', 'ER %'],
            rows: rankedRows,
          },
        }
      : {}),
    timelineSteps: [
      {
        step: 'Step 1',
        timeframe: 'Days 1–3',
        action: `Extract the hook and visual angle from "${bestPostTitle}" (${topFormat}).`,
        targetMetric: 'Hook retention & saves',
      },
      {
        step: 'Step 2',
        timeframe: 'Days 4–10',
        action: `Publish 2–3 new ${topFormat} variations tailored natively to ${scopeText}.`,
        targetMetric: `Beat ${avgEr.toFixed(2)}% avg ER`,
      },
      {
        step: 'Step 3',
        timeframe: 'Days 11–14',
        action: `Re-upload fresh CSV results to compare lift against this verified baseline.`,
        targetMetric: 'Engagement-rate lift',
      },
    ],
    recommendations: [
      `Create 2 follow-ups modeled directly on "${bestPostTitle}".`,
      `Prioritize ${topFormat} for core reach posts across ${scopeText}.`,
      `Test a stronger opening hook on topics similar to "${weakestPostTitle}".`,
    ],
  };

  return verifyCsvPromptResponseAgainstContext(validateCsvPromptResult(raw), ctx);
}
