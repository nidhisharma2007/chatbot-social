import { AnalyticsRow, BreakdownMetric, SocialPlatform } from '../types/bloom';

export interface PlatformSpec {
  id: SocialPlatform;
  tagline: string;
  nativeFormats: string[];
  primaryMetrics: string[];
  studioGuidance: string;
  trajectoryChartExplain: string;
  formatChartExplain: string;
  matchNote?: string;
}

export const PLATFORM_SPECS: Record<SocialPlatform, PlatformSpec> = {
  Instagram: {
    id: 'Instagram',
    tagline: 'Visual storytelling, Reels retention, Carousel saves & Stories community touchpoints',
    nativeFormats: ['Reel', 'Carousel', 'Single Image', 'Stories'],
    primaryMetrics: ['Reach', 'Engagement Rate', 'Saves', 'Shares', 'Follower Growth'],
    studioGuidance:
      'Build distinct Instagram deliverables: Reels scripts with visual hooks, multi-slide Carousel copy, Single-Image editorial captions, Story polls/CTAs, and balanced niche hashtags.',
    trajectoryChartExplain:
      'Tracks post-by-post Instagram reach, engagement rate, saves, and follower conversion strictly within your Instagram dataset.',
    formatChartExplain:
      'Compares Instagram Reels vs Carousels vs Single Images so you can see which native format earns the highest save-rate and organic reach.',
  },
  YouTube: {
    id: 'YouTube',
    tagline: 'Long-form search discovery, click-through packaging, watch-time retention & Shorts',
    nativeFormats: ['Long-Form Video', 'YouTube Shorts', 'Community Post'],
    primaryMetrics: ['Views', 'Watch Time (min)', 'Avg View Duration', 'CTR %', 'Follower / Sub Gain'],
    studioGuidance:
      'Produce YouTube-native packaging: searchable titles, thumbnail visual concepts, 0:00–0:30 retention hooks, structured long-form outlines, Shorts spin-offs, descriptions, and search tags.',
    trajectoryChartExplain:
      'Monitors YouTube video views, engagement rate, watch time, or CTR across uploaded videos without mixing short-form social feed data.',
    formatChartExplain:
      'Separates YouTube Long-Form Videos from YouTube Shorts to evaluate depth vs top-of-funnel subscriber discovery.',
    matchNote: 'Includes YouTube Long-Form and YouTube Shorts rows for side-by-side format comparison.',
  },
  'YouTube Shorts': {
    id: 'YouTube Shorts',
    tagline: 'Rapid vertical hooks, loop pacing & subscriber funneling into long-form channels',
    nativeFormats: ['YouTube Shorts', 'Short Video'],
    primaryMetrics: ['Views', 'Engagement Rate', 'Likes & Comments', 'Follower / Sub Gain'],
    studioGuidance:
      'Focus strictly on sub-60s vertical pacing, immediate first-frame curiosity hooks, spoken rhythm, pinned-comment CTAs, and Shorts-friendly keywords.',
    trajectoryChartExplain:
      'Isolates YouTube Shorts view spikes and engagement velocity over your selected date range.',
    formatChartExplain:
      'Breaks down Shorts performance by content topic and interaction efficiency.',
  },
  LinkedIn: {
    id: 'LinkedIn',
    tagline: 'B2B authority, document carousels, thoughtful commentary & qualified link clicks',
    nativeFormats: ['Document / Carousel', 'Text Post', 'Native Video', 'Industry Insight'],
    primaryMetrics: ['Impressions', 'Engagement Rate', 'Link Clicks', 'Comments', 'Follower Growth'],
    studioGuidance:
      'Craft executive-ready LinkedIn posts: clear above-the-fold hooks, scannable line breaks, PDF/document carousel slide outlines, and discussion-prompting CTAs.',
    trajectoryChartExplain:
      'Displays LinkedIn impression delivery, link clicks, and professional engagement strictly across LinkedIn posts.',
    formatChartExplain:
      'Compares LinkedIn Document/Carousel posts against Text Posts and Videos for clicks and meaningful comments.',
  },
  TikTok: {
    id: 'TikTok',
    tagline: 'Algorithmic watch-through momentum, raw storytelling, shares & comment culture',
    nativeFormats: ['Short Video', 'Photo Mode Carousel', 'Series'],
    primaryMetrics: ['Views', 'Engagement Rate', 'Shares', 'Saves', 'Follower Growth'],
    studioGuidance:
      'Engineer native TikTok videos: 2-second visual/audio pattern interrupts, conversational pacing, comment-bait storytelling, and high-relevance search captions.',
    trajectoryChartExplain:
      'Tracks TikTok view velocity, share ratio, and follower conversion strictly within TikTok.',
    formatChartExplain:
      'Evaluates TikTok video sub-formats and creative series by share-driven distribution.',
  },
  Facebook: {
    id: 'Facebook',
    tagline: 'Community discussion, shareable feed stories, native Reels & local/group reach',
    nativeFormats: ['Feed Post', 'Reels', 'Native Video', 'Community Discussion'],
    primaryMetrics: ['Reach', 'Shares', 'Comments', 'Clicks', 'Engagement Rate'],
    studioGuidance:
      'Write community-first Facebook posts: relatable narrative hooks, conversation-sparking questions, share-worthy Reels, and clear link-click framing.',
    trajectoryChartExplain:
      'Measures Facebook reach, comment threads, shares, and outbound clicks exclusively on Facebook.',
    formatChartExplain:
      'Compares Facebook Feed Posts, Reels, and Video performance for community interaction.',
  },
  X: {
    id: 'X',
    tagline: 'Real-time takes, high-density threads, quote-worthy hooks & reply velocity',
    nativeFormats: ['Thread', 'Single Post', 'Long-Form Note', 'Video Clip'],
    primaryMetrics: ['Views / Impressions', 'Shares / Reposts', 'Comments / Replies', 'Clicks'],
    studioGuidance:
      'Create sharp X deliverables: punchy single-post opinions, structured multi-tweet threads with strong lead hooks, and conversation-starting follow-up replies.',
    trajectoryChartExplain:
      'Charts X post impressions, reposts, and click-through activity without mixing visual-first networks.',
    formatChartExplain:
      'Compares X Threads against Single Posts to show which drives higher link clicks and reposts.',
  },
  Pinterest: {
    id: 'Pinterest',
    tagline: 'Visual search evergreen pins, high-intent saves & outbound referral traffic',
    nativeFormats: ['Standard Pin', 'Idea Pin', 'Video Pin'],
    primaryMetrics: ['Impressions', 'Saves', 'Outbound Clicks', 'Engagement Rate'],
    studioGuidance:
      'Optimize Pinterest search intent: keyword-rich pin titles, vertical step-by-step Idea Pins, crisp text overlays, and seasonal board targeting.',
    trajectoryChartExplain:
      'Tracks Pinterest pin impressions, saves, and outbound clicks across the selected dates.',
    formatChartExplain:
      'Compares Standard Pins, Idea Pins, and Video Pins on save rate and outbound clicks.',
  },
  Threads: {
    id: 'Threads',
    tagline: 'Casual conversational prompts, candid micro-stories & community replies',
    nativeFormats: ['Conversation Prompt', 'Micro-Thread', 'Photo Take'],
    primaryMetrics: ['Views', 'Replies', 'Reposts', 'Likes'],
    studioGuidance:
      'Keep copy conversational, human, and unpolished—built for back-and-forth replies rather than formal broadcast announcements.',
    trajectoryChartExplain:
      'Tracks Threads view and reply momentum strictly for Threads posts.',
    formatChartExplain:
      'Compares conversational prompts against visual photo takes on Threads.',
  },
  Snapchat: {
    id: 'Snapchat',
    tagline: 'Behind-the-scenes Stories, Spotlight clips & intimate vertical framing',
    nativeFormats: ['Spotlight', 'Story Sequence'],
    primaryMetrics: ['Views', 'Shares', 'Follower Growth'],
    studioGuidance:
      'Design raw, camera-first vertical moments with fast pacing and playful on-screen captions.',
    trajectoryChartExplain:
      'Tracks Snapchat Spotlight views and story engagement strictly on Snapchat.',
    formatChartExplain:
      'Compares Spotlight clips vs Story sequences.',
  },
};

export function matchesPlatform(rowPlatform: string, target: SocialPlatform): boolean {
  const norm = (rowPlatform || '').trim().toLowerCase();
  const t = target.trim().toLowerCase();
  if (t === 'youtube') {
    return norm === 'youtube' || norm === 'youtube shorts';
  }
  if (t === 'x') {
    return norm === 'x' || norm === 'twitter' || norm === 'x (twitter)';
  }
  return norm === t;
}

export interface PlatformMetricAvailability {
  hasImpressions: boolean;
  hasWatchTime: boolean;
  hasAvgViewDuration: boolean;
  hasCtr: boolean;
  hasPostTime: boolean;
}

export interface PlatformIsolatedStats {
  rows: AnalyticsRow[];
  totalPosts: number;
  totalViews: number;
  totalReach: number;
  totalImpressions: number;
  totalLikes: number;
  totalComments: number;
  totalShares: number;
  totalSaves: number;
  totalClicks: number;
  totalFollowerGain: number;
  avgEngagementRate: number;
  totalWatchTimeMinutes: number;
  avgViewDurationSec: number;
  avgCtr: number;
  formatBreakdown: BreakdownMetric[];
  timeWindowBreakdown: { window: string; posts: number; avgEngagementRate: number; avgViews: number }[];
  availability: PlatformMetricAvailability;
  bestPost: AnalyticsRow | null;
  weakPost: AnalyticsRow | null;
}

function getTimeBucket(postTime: string): string {
  const match = postTime.match(/(\d{1,2})/);
  if (!match) return 'Unknown';
  const hour = Number(match[1]);
  if (!Number.isFinite(hour)) return 'Unknown';
  if (hour >= 5 && hour < 12) return 'Morning (05:00–11:59)';
  if (hour >= 12 && hour < 17) return 'Afternoon (12:00–16:59)';
  if (hour >= 17 && hour < 21) return 'Evening (17:00–20:59)';
  return 'Night (21:00–04:59)';
}

export function computePlatformStats(
  allRows: AnalyticsRow[],
  platform: SocialPlatform
): PlatformIsolatedStats {
  const safeRows = Array.isArray(allRows) ? allRows : [];
  const rows = safeRows.filter((r) => matchesPlatform(r.platform, platform));
  const totalPosts = rows.length;

  const hasImpressions = rows.some((r) => typeof r.impressions === 'number' && r.impressions > 0);
  const hasWatchTime = rows.some((r) => typeof r.watchTimeMinutes === 'number' && r.watchTimeMinutes > 0);
  const hasAvgViewDuration = rows.some(
    (r) => typeof r.avgViewDurationSec === 'number' && r.avgViewDurationSec > 0
  );
  const hasCtr = rows.some((r) => typeof r.ctr === 'number' && r.ctr > 0);
  const hasPostTime = rows.some((r) => typeof r.postTime === 'string' && r.postTime.trim().length > 0);

  const totalViews = rows.reduce((s, r) => s + r.views, 0);
  const totalReach = rows.reduce((s, r) => s + r.reach, 0);
  const totalImpressions = rows.reduce((s, r) => s + (r.impressions || r.views), 0);
  const totalLikes = rows.reduce((s, r) => s + r.likes, 0);
  const totalComments = rows.reduce((s, r) => s + r.comments, 0);
  const totalShares = rows.reduce((s, r) => s + r.shares, 0);
  const totalSaves = rows.reduce((s, r) => s + r.saves, 0);
  const totalClicks = rows.reduce((s, r) => s + r.clicks, 0);
  const totalFollowerGain = rows.reduce((s, r) => s + r.followerGain, 0);

  const avgEngagementRate =
    totalPosts > 0
      ? Number((rows.reduce((s, r) => s + r.engagementRate, 0) / totalPosts).toFixed(2))
      : 0;

  const watchRows = rows.filter((r) => typeof r.watchTimeMinutes === 'number' && r.watchTimeMinutes > 0);
  const totalWatchTimeMinutes = watchRows.reduce((s, r) => s + (r.watchTimeMinutes || 0), 0);

  const avdRows = rows.filter((r) => typeof r.avgViewDurationSec === 'number' && r.avgViewDurationSec > 0);
  const avgViewDurationSec =
    avdRows.length > 0
      ? Math.round(avdRows.reduce((s, r) => s + (r.avgViewDurationSec || 0), 0) / avdRows.length)
      : 0;

  const ctrRows = rows.filter((r) => typeof r.ctr === 'number' && r.ctr > 0);
  const avgCtr =
    ctrRows.length > 0
      ? Number((ctrRows.reduce((s, r) => s + (r.ctr || 0), 0) / ctrRows.length).toFixed(2))
      : 0;

  // Format breakdown strictly for this platform
  const groups = new Map<string, AnalyticsRow[]>();
  for (const r of rows) {
    const label = r.format || 'Post';
    const arr = groups.get(label) || [];
    arr.push(r);
    groups.set(label, arr);
  }
  const formatBreakdown: BreakdownMetric[] = Array.from(groups.entries())
    .map(([label, items]) => ({
      label,
      posts: items.length,
      avgEngagementRate: Number(
        (items.reduce((s, x) => s + x.engagementRate, 0) / items.length).toFixed(2)
      ),
      avgViews: Math.round(items.reduce((s, x) => s + x.views, 0) / items.length),
      totalInteractions: items.reduce((s, x) => s + x.likes + x.comments + x.shares + x.saves, 0),
    }))
    .sort((a, b) => b.avgEngagementRate - a.avgEngagementRate);

  // Posting time window breakdown (if timestamps exist in CSV)
  const timeGroups = new Map<string, AnalyticsRow[]>();
  if (hasPostTime) {
    for (const r of rows) {
      if (!r.postTime) continue;
      const bucket = getTimeBucket(r.postTime);
      if (bucket === 'Unknown') continue;
      const arr = timeGroups.get(bucket) || [];
      arr.push(r);
      timeGroups.set(bucket, arr);
    }
  }
  const timeWindowBreakdown = Array.from(timeGroups.entries())
    .map(([window, items]) => ({
      window,
      posts: items.length,
      avgEngagementRate: Number(
        (items.reduce((s, x) => s + x.engagementRate, 0) / items.length).toFixed(2)
      ),
      avgViews: Math.round(items.reduce((s, x) => s + x.views, 0) / items.length),
    }))
    .sort((a, b) => b.avgEngagementRate - a.avgEngagementRate);

  const sortedByEng = [...rows].sort((a, b) => b.engagementRate - a.engagementRate);

  return {
    rows,
    totalPosts,
    totalViews,
    totalReach,
    totalImpressions,
    totalLikes,
    totalComments,
    totalShares,
    totalSaves,
    totalClicks,
    totalFollowerGain,
    avgEngagementRate,
    totalWatchTimeMinutes,
    avgViewDurationSec,
    avgCtr,
    formatBreakdown,
    timeWindowBreakdown,
    availability: {
      hasImpressions,
      hasWatchTime,
      hasAvgViewDuration,
      hasCtr,
      hasPostTime,
    },
    bestPost: sortedByEng[0] || null,
    weakPost: sortedByEng[sortedByEng.length - 1] || null,
  };
}

export interface CrossPlatformPlatformSummary {
  platform: SocialPlatform;
  stats: PlatformIsolatedStats;
  avgViewsPerPost: number;
  interactionTotal: number;
  followerSharePct: number;
}

export interface CrossPlatformTrendPoint {
  date: string;
  byPlatform: Partial<Record<SocialPlatform, { engagementRate: number; views: number; posts: number }>>;
}

export interface CrossPlatformComparisonSummary {
  selectedPlatforms: SocialPlatform[];
  combinedRows: AnalyticsRow[];
  combinedTotals: {
    totalPosts: number;
    totalViews: number;
    totalReach: number;
    avgEngagementRate: number;
    totalInteractions: number;
    totalSaves: number;
    totalShares: number;
    totalClicks: number;
    totalFollowerGain: number;
  };
  perPlatform: CrossPlatformPlatformSummary[];
  bestEngagementPlatform: SocialPlatform | null;
  highestReachPlatform: SocialPlatform | null;
  fastestGrowthPlatform: SocialPlatform | null;
  topRankedPosts: AnalyticsRow[];
  bottomRankedPosts: AnalyticsRow[];
  trendsByDate: CrossPlatformTrendPoint[];
  metricDifferencesNote: string[];
}

export function computeCrossPlatformComparison(
  allRows: AnalyticsRow[],
  selectedPlatforms: SocialPlatform[]
): CrossPlatformComparisonSummary {
  const safeRows = Array.isArray(allRows) ? allRows : [];
  const platforms = Array.from(new Set(selectedPlatforms));

  const perStats = platforms.map((platform) => ({
    platform,
    stats: computePlatformStats(safeRows, platform),
  }));

  const combinedRows = safeRows.filter((row) =>
    platforms.some((plat) => matchesPlatform(row.platform, plat))
  );

  const totalPosts = combinedRows.length;
  const totalViews = combinedRows.reduce((s, r) => s + r.views, 0);
  const totalReach = combinedRows.reduce((s, r) => s + r.reach, 0);
  const totalSaves = combinedRows.reduce((s, r) => s + r.saves, 0);
  const totalShares = combinedRows.reduce((s, r) => s + r.shares, 0);
  const totalClicks = combinedRows.reduce((s, r) => s + r.clicks, 0);
  const totalFollowerGain = combinedRows.reduce((s, r) => s + r.followerGain, 0);
  const totalInteractions = combinedRows.reduce(
    (s, r) => s + r.likes + r.comments + r.shares + r.saves,
    0
  );
  const avgEngagementRate =
    totalPosts > 0
      ? Number((combinedRows.reduce((s, r) => s + r.engagementRate, 0) / totalPosts).toFixed(2))
      : 0;

  const perPlatform: CrossPlatformPlatformSummary[] = perStats.map(({ platform, stats }) => {
    const interactionTotal =
      stats.totalLikes + stats.totalComments + stats.totalShares + stats.totalSaves;
    return {
      platform,
      stats,
      avgViewsPerPost: stats.totalPosts > 0 ? Math.round(stats.totalViews / stats.totalPosts) : 0,
      interactionTotal,
      followerSharePct:
        totalFollowerGain > 0
          ? Number(((stats.totalFollowerGain / totalFollowerGain) * 100).toFixed(1))
          : 0,
    };
  });

  const activePlatforms = perPlatform.filter((p) => p.stats.totalPosts > 0);
  const bestEngagementPlatform =
    [...activePlatforms].sort((a, b) => b.stats.avgEngagementRate - a.stats.avgEngagementRate)[0]
      ?.platform || null;
  const highestReachPlatform =
    [...activePlatforms].sort(
      (a, b) => Math.max(b.stats.totalViews, b.stats.totalReach) - Math.max(a.stats.totalViews, a.stats.totalReach)
    )[0]?.platform || null;
  const fastestGrowthPlatform =
    [...activePlatforms].sort((a, b) => b.stats.totalFollowerGain - a.stats.totalFollowerGain)[0]
      ?.platform || null;

  const sortedPosts = [...combinedRows].sort((a, b) => b.engagementRate - a.engagementRate);

  // Build date trend matrix across selected platforms
  const dateBuckets = new Map<string, Map<SocialPlatform, AnalyticsRow[]>>();
  for (const row of combinedRows) {
    const dateKey = (row.date || '').slice(0, 10) || 'Undated';
    const platMatch = platforms.find((p) => matchesPlatform(row.platform, p));
    if (!platMatch) continue;
    if (!dateBuckets.has(dateKey)) dateBuckets.set(dateKey, new Map());
    const pMap = dateBuckets.get(dateKey)!;
    const arr = pMap.get(platMatch) || [];
    arr.push(row);
    pMap.set(platMatch, arr);
  }

  const trendsByDate: CrossPlatformTrendPoint[] = Array.from(dateBuckets.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-16)
    .map(([date, pMap]) => {
      const byPlatform: CrossPlatformTrendPoint['byPlatform'] = {};
      for (const [plat, rows] of pMap.entries()) {
        byPlatform[plat] = {
          posts: rows.length,
          views: rows.reduce((s, r) => s + r.views, 0),
          engagementRate: Number(
            (rows.reduce((s, r) => s + r.engagementRate, 0) / rows.length).toFixed(2)
          ),
        };
      }
      return { date, byPlatform };
    });

  const metricDifferencesNote: string[] = [
    'Cross-platform engagement rate compares interactions relative to reach/views as reported in each platform export — definitions vary by network.',
  ];
  if (platforms.includes('YouTube') || platforms.includes('YouTube Shorts')) {
    metricDifferencesNote.push(
      'YouTube emphasizes Views, Watch Time, and CTR %, whereas feed platforms primarily track Reach, Saves, and Shares.'
    );
  }
  if (platforms.includes('Instagram') || platforms.includes('Pinterest')) {
    metricDifferencesNote.push(
      'Saves are a primary algorithmic distribution signal on Instagram and Pinterest, while X and LinkedIn prioritize Reposts/Shares and Link Clicks.'
    );
  }

  return {
    selectedPlatforms: platforms,
    combinedRows,
    combinedTotals: {
      totalPosts,
      totalViews,
      totalReach,
      avgEngagementRate,
      totalInteractions,
      totalSaves,
      totalShares,
      totalClicks,
      totalFollowerGain,
    },
    perPlatform,
    bestEngagementPlatform,
    highestReachPlatform,
    fastestGrowthPlatform,
    topRankedPosts: sortedPosts.slice(0, 8),
    bottomRankedPosts: [...sortedPosts].reverse().slice(0, 5),
    trendsByDate,
    metricDifferencesNote,
  };
}

