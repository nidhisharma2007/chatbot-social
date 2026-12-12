import {
  ALL_PLATFORMS,
  AnalyticsColumnMapping,
  AnalyticsDatasetFile,
  AnalyticsRow,
  AnalyticsSummary,
  BreakdownMetric,
  DatasetColumnKey,
  DatasetPlatformConfidence,
  SocialPlatform,
} from '../types/bloom';

const PLATFORM_ALIAS_MAP: Record<string, SocialPlatform> = {
  instagram: 'Instagram',
  ig: 'Instagram',
  insta: 'Instagram',
  youtube: 'YouTube',
  yt: 'YouTube',
  'youtube long': 'YouTube',
  'youtube longform': 'YouTube',
  youtubeshorts: 'YouTube Shorts',
  'youtube shorts': 'YouTube Shorts',
  ytshorts: 'YouTube Shorts',
  'yt shorts': 'YouTube Shorts',
  tiktok: 'TikTok',
  tt: 'TikTok',
  'tik tok': 'TikTok',
  linkedin: 'LinkedIn',
  li: 'LinkedIn',
  facebook: 'Facebook',
  fb: 'Facebook',
  x: 'X',
  twitter: 'X',
  'x twitter': 'X',
  pinterest: 'Pinterest',
  pin: 'Pinterest',
  threads: 'Threads',
  snapchat: 'Snapchat',
  snap: 'Snapchat',
};

export function normalizeCanonicalPlatform(raw: string | undefined | null): SocialPlatform | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const exact = ALL_PLATFORMS.find((p) => p.toLowerCase() === trimmed.toLowerCase());
  if (exact) return exact;
  const slug = trimmed.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const compact = slug.replace(/\s+/g, '');
  return PLATFORM_ALIAS_MAP[slug] || PLATFORM_ALIAS_MAP[compact] || null;
}

export function matchesAnalyticsPlatform(
  rowPlatform: string | undefined | null,
  targetPlatform: SocialPlatform
): boolean {
  const canonical = normalizeCanonicalPlatform(rowPlatform);
  if (canonical) {
    return canonical === targetPlatform;
  }
  return (rowPlatform || '').trim().toLowerCase() === targetPlatform.toLowerCase();
}

export function identifyPlatformFromCsvStructure(
  headers: string[],
  dataRows: string[][],
  mapping: AnalyticsColumnMapping
): {
  suggestedPlatform: SocialPlatform | '';
  detectedPlatforms: SocialPlatform[];
  confidence: DatasetPlatformConfidence;
  note: string;
} {
  // 1. Check explicit Platform column values across rows (never filename)
  const platIdx = mapping.platform;
  if (typeof platIdx === 'number' && platIdx >= 0) {
    const found = new Set<SocialPlatform>();
    for (const r of dataRows.slice(0, 200)) {
      const cell = r[platIdx];
      const canonical = normalizeCanonicalPlatform(cell);
      if (canonical) found.add(canonical);
    }
    const list = Array.from(found);
    if (list.length === 1) {
      return {
        suggestedPlatform: list[0],
        detectedPlatforms: list,
        confidence: 'verified_column',
        note: `Identified ${list[0]} from CSV platform column values.`,
      };
    }
    if (list.length > 1) {
      return {
        suggestedPlatform: '',
        detectedPlatforms: list,
        confidence: 'verified_column',
        note: `Multi-platform CSV column detected (${list.join(', ')}).`,
      };
    }
  }

  // 2. Inspect actual CSV header structure & metric signatures (never filename)
  const normHeaders = headers.map((h) => h.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim());
  const headerBlob = normHeaders.join(' | ');
  const hasAny = (patterns: string[]) =>
    patterns.some((pat) => normHeaders.some((h) => h.includes(pat)) || headerBlob.includes(pat));

  // Score structural signatures per platform
  const scores: Partial<Record<SocialPlatform, number>> = {};
  const addScore = (p: SocialPlatform, pts: number) => {
    scores[p] = (scores[p] || 0) + pts;
  };

  if (
    hasAny([
      'watch time',
      'average view duration',
      'avg view duration',
      'impressions click through',
      'ctr',
      'subscribers',
      'video publish time',
      'returning viewers',
    ])
  ) {
    // Check if data rows look like Shorts (vertical / short duration / shorts mentions in format/title)
    const fmtIdx = mapping.format;
    const sampleFormats =
      typeof fmtIdx === 'number'
        ? dataRows.slice(0, 30).map((r) => (r[fmtIdx] || '').toLowerCase())
        : [];
    const allShorts =
      sampleFormats.length > 0 &&
      sampleFormats.every((f) => f.includes('short') || f === 'shorts');
    if (allShorts) {
      addScore('YouTube Shorts', 4);
    } else {
      addScore('YouTube', 4);
    }
  }

  if (
    hasAny([
      'accounts reached',
      'accounts engaged',
      'reels plays',
      'profile visits',
      'saves',
      'follows',
      'reach',
    ]) &&
    !hasAny(['watch time', 'retweets', 'reposts', 'pin clicks', 'outbound clicks'])
  ) {
    if (hasAny(['accounts reached', 'accounts engaged', 'reels plays'])) {
      addScore('Instagram', 4);
    }
  }

  if (
    hasAny([
      'total play time',
      'watched full video',
      'average watch time',
      'add to favorites',
      'new followers',
      'video views',
      'profile views',
    ]) &&
    !hasAny(['subscribers', 'click through rate', 'impressions click through'])
  ) {
    if (hasAny(['watched full video', 'total play time', 'add to favorites'])) {
      addScore('TikTok', 4);
    }
  }

  if (
    hasAny(['tweet', 'retweets', 'detail expands', 'url clicks', 'user profile clicks', 'engagements'])
  ) {
    addScore('X', 4);
  }

  if (
    hasAny([
      'post link',
      'click through rate',
      'engagement rate',
      'reposts',
      'reactions',
      'clicks',
      'follows',
    ]) &&
    hasAny(['impressions']) &&
    hasAny(['reactions', 'reposts', 'post link', 'click through rate'])
  ) {
    addScore('LinkedIn', 4);
  }

  if (hasAny(['outbound clicks', 'pin clicks', 'pin title', 'board', 'pin id'])) {
    addScore('Pinterest', 4);
  }

  if (hasAny(['spotlight', 'story views', 'snap'])) {
    addScore('Snapchat', 4);
  }

  if (hasAny(['threads', 'quote posts'])) {
    addScore('Threads', 3);
  }

  if (hasAny(['page reach', 'post reach', '3 second video views', 'reactions'])) {
    addScore('Facebook', 3);
  }

  // Also check explicit format values inside rows if format column exists (e.g. "Pin", "Tweet", "Short", "Reel", "Carousel")
  const fmtIdx = mapping.format;
  if (typeof fmtIdx === 'number' && fmtIdx >= 0) {
    const fmts = dataRows
      .slice(0, 50)
      .map((r) => (r[fmtIdx] || '').trim().toLowerCase())
      .filter(Boolean);
    if (fmts.length > 0) {
      if (fmts.every((f) => f.includes('youtube short') || f === 'short' || f === 'shorts')) {
        addScore('YouTube Shorts', 3);
      } else if (fmts.some((f) => f.includes('tweet') || f.includes('x thread'))) {
        addScore('X', 2);
      } else if (fmts.some((f) => f.includes('pin'))) {
        addScore('Pinterest', 2);
      } else if (fmts.every((f) => f === 'reel' || f === 'carousel' || f === 'stories' || f === 'story')) {
        addScore('Instagram', 2);
      } else if (fmts.some((f) => f.includes('document') || f.includes('article'))) {
        addScore('LinkedIn', 2);
      }
    }
  }

  const ranked = (Object.entries(scores) as [SocialPlatform, number][])
    .filter(([, score]) => score >= 3)
    .sort((a, b) => b[1] - a[1]);

  if (ranked.length === 1 || (ranked.length > 1 && ranked[0][1] > ranked[1][1])) {
    const top = ranked[0][0];
    return {
      suggestedPlatform: top,
      detectedPlatforms: [top],
      confidence: 'inferred_structure',
      note: `Suggested ${top} from CSV metric columns and content structure.`,
    };
  }

  return {
    suggestedPlatform: '',
    detectedPlatforms: [],
    confidence: 'unidentified',
    note: 'Platform not identified — Select Platform',
  };
}

export const DATASET_COLUMN_LABELS: Record<DatasetColumnKey, { label: string; requiredHint?: boolean }> = {
  date: { label: 'Date / Published At', requiredHint: true },
  postTime: { label: 'Post Time / Hour' },
  platform: { label: 'Platform / Channel', requiredHint: true },
  format: { label: 'Content Format' },
  title: { label: 'Post Title / Caption', requiredHint: true },
  views: { label: 'Views / Plays', requiredHint: true },
  impressions: { label: 'Impressions' },
  reach: { label: 'Reach / Unique Viewers' },
  likes: { label: 'Likes / Reactions' },
  comments: { label: 'Comments / Replies' },
  shares: { label: 'Shares / Reposts' },
  saves: { label: 'Saves / Bookmarks' },
  clicks: { label: 'Clicks / Link Visits' },
  followerGain: { label: 'Follower Gain / Subs' },
  watchTimeMinutes: { label: 'Watch Time (Minutes)' },
  avgViewDurationSec: { label: 'Avg View Duration (Sec)' },
  ctr: { label: 'CTR (%)' },
};

export const AUTO_COLUMN_ALIASES: Record<DatasetColumnKey, string[]> = {
  date: ['date', 'publishedat', 'published', 'postedat', 'posted', 'day', 'timestamp', 'createdat', 'publishtime'],
  postTime: ['posttime', 'postinghour', 'timeofday', 'hour', 'time'],
  platform: ['platform', 'channel', 'network', 'socialnetwork', 'source'],
  format: ['format', 'contenttype', 'posttype', 'mediatype', 'type', 'media'],
  title: ['title', 'posttitle', 'topic', 'post', 'caption', 'headline', 'name', 'description', 'videotitle', 'content'],
  views: ['views', 'plays', 'videoviews', 'videoplays', 'totalviews', '3secondvideoviews'],
  impressions: ['impressions', 'totalimpressions'],
  reach: ['reach', 'accountsreached', 'uniqueviews', 'uniqueviewers', 'viewers'],
  likes: ['likes', 'reactions', 'hearts', 'thumbsup'],
  comments: ['comments', 'replies', 'commentcount'],
  shares: ['shares', 'reposts', 'retweets', 'sends', 'sharecount'],
  saves: ['saves', 'bookmarks', 'saved'],
  clicks: ['clicks', 'linkclicks', 'profilevisits', 'urlclicks', 'outboundclicks'],
  followerGain: ['followergain', 'newfollowers', 'followersgained', 'netfollowers', 'followers', 'follows', 'subscribers'],
  watchTimeMinutes: ['watchtimeminutes', 'watchtime', 'watchminutes', 'watchhours'],
  avgViewDurationSec: ['avgviewdurationsec', 'avgviewduration', 'avd', 'averageduration', 'avgwatchtime'],
  ctr: ['ctr', 'clickthroughrate', 'impressionsctr'],
};

function detectDelimiter(text: string): ',' | '\t' | ';' {
  const firstLineEnd = text.search(/\r?\n/);
  const headerLine = firstLineEnd === -1 ? text : text.slice(0, firstLineEnd);
  let commas = 0;
  let tabs = 0;
  let semis = 0;
  let inQuotes = false;
  for (let i = 0; i < headerLine.length; i++) {
    const c = headerLine[i];
    if (c === '"') inQuotes = !inQuotes;
    else if (!inQuotes) {
      if (c === ',') commas++;
      else if (c === '\t') tabs++;
      else if (c === ';') semis++;
    }
  }
  if (tabs > commas && tabs >= semis) return '\t';
  if (semis > commas && semis > tabs) return ';';
  return ',';
}

function parseCsvLines(text: string): string[][] {
  const cleanText = text.replace(/^\uFEFF/, '');
  const delimiter = detectDelimiter(cleanText);
  const rows: string[][] = [];
  let row: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < cleanText.length; i++) {
    const char = cleanText[i];
    const next = cleanText[i + 1];

    if (char === '"') {
      if (inQuotes && next === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === delimiter && !inQuotes) {
      row.push(current.trim());
      current = '';
    } else if ((char === '\n' || char === '\r') && !inQuotes) {
      if (char === '\r' && next === '\n') i++;
      row.push(current.trim());
      if (row.some((cell) => cell.length > 0)) {
        rows.push(row);
      }
      row = [];
      current = '';
    } else {
      current += char;
    }
  }
  row.push(current.trim());
  if (row.some((cell) => cell.length > 0)) {
    rows.push(row);
  }
  return rows;
}

function normalizeHeaderName(header: string): string {
  return header.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function findColumnIndex(headers: string[], candidates: string[]): number | null {
  const normalized = headers.map(normalizeHeaderName);
  // Exact alias match pass first
  for (const cand of candidates) {
    const exact = normalized.findIndex((h) => h === cand);
    if (exact !== -1) return exact;
  }
  // Substring match pass second
  for (const cand of candidates) {
    const partial = normalized.findIndex((h) => h.includes(cand));
    if (partial !== -1) return partial;
  }
  return null;
}

export function normalizeDateIso(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';

  // Already YYYY-MM-DD (or YYYY-MM-DDTHH:mm...)
  const isoMatch = trimmed.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s].*)?$/);
  if (isoMatch) {
    const y = isoMatch[1];
    const m = isoMatch[2].padStart(2, '0');
    const d = isoMatch[3].padStart(2, '0');
    if (Number(m) >= 1 && Number(m) <= 12 && Number(d) >= 1 && Number(d) <= 31) {
      return `${y}-${m}-${d}`;
    }
  }

  // MM/DD/YYYY or DD/MM/YYYY
  const slashMatch = trimmed.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})(?:\s.*)?$/);
  if (slashMatch) {
    const a = Number(slashMatch[1]);
    const b = Number(slashMatch[2]);
    let y = Number(slashMatch[3]);
    if (y < 100) y += 2000;
    let month = a;
    let day = b;
    if (a > 12 && b <= 12) {
      day = a;
      month = b;
    }
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${String(y)}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  // YYYYMMDD
  const compactMatch = trimmed.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (compactMatch) {
    return `${compactMatch[1]}-${compactMatch[2]}-${compactMatch[3]}`;
  }

  // Natural month strings ("Nov 1, 2026" / "1 Nov 2026")
  const parsedTs = Date.parse(trimmed);
  if (Number.isFinite(parsedTs)) {
    const dt = new Date(parsedTs);
    const y = dt.getUTCFullYear();
    const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
    const d = String(dt.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  return trimmed;
}

function toNum(val: string | undefined): number {
  if (!val) return 0;
  const cleaned = val.replace(/[^0-9.-]/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

function toOptionalNum(val: string | undefined): number | undefined {
  if (!val || !val.trim()) return undefined;
  const cleaned = val.replace(/[^0-9.-]/g, '');
  if (!cleaned) return undefined;
  const n = Number(cleaned);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

export interface CsvHeaderInspection {
  headers: string[];
  previewRows: string[][];
  totalDataRows: number;
  suggestedMapping: AnalyticsColumnMapping;
  missingKeyColumns: DatasetColumnKey[];
  needsManualMapping: boolean;
  suggestedPlatform: SocialPlatform | '';
  detectedPlatforms: SocialPlatform[];
  platformConfidence: DatasetPlatformConfidence;
  platformIdentificationNote: string;
}

export function inspectCsvHeaders(csvText: string): CsvHeaderInspection {
  const parsed = parseCsvLines(csvText);
  if (parsed.length < 2) {
    throw new Error('The CSV file must contain a header row and at least one data row.');
  }
  const headers = parsed[0];
  const suggestedMapping: AnalyticsColumnMapping = {};
  (Object.keys(AUTO_COLUMN_ALIASES) as DatasetColumnKey[]).forEach((key) => {
    suggestedMapping[key] = findColumnIndex(headers, AUTO_COLUMN_ALIASES[key]);
  });

  if (
    typeof suggestedMapping.views === 'number' &&
    suggestedMapping.views === suggestedMapping.impressions
  ) {
    const viewIdx = suggestedMapping.views;
    const norm = headers[viewIdx] ? normalizeHeaderName(headers[viewIdx]) : '';
    if (norm.includes('impression')) {
      suggestedMapping.views = null;
    }
  }

  const missingKeyColumns: DatasetColumnKey[] = [];
  if (suggestedMapping.date === null || suggestedMapping.date === undefined) {
    missingKeyColumns.push('date');
  }
  if (suggestedMapping.platform === null || suggestedMapping.platform === undefined) {
    missingKeyColumns.push('platform');
  }
  if (suggestedMapping.title === null || suggestedMapping.title === undefined) {
    missingKeyColumns.push('title');
  }
  if (
    (suggestedMapping.views === null || suggestedMapping.views === undefined) &&
    (suggestedMapping.reach === null || suggestedMapping.reach === undefined) &&
    (suggestedMapping.impressions === null || suggestedMapping.impressions === undefined)
  ) {
    missingKeyColumns.push('views');
  }

  const hasAnyEngagementMetric = [
    suggestedMapping.views,
    suggestedMapping.reach,
    suggestedMapping.impressions,
    suggestedMapping.likes,
    suggestedMapping.comments,
    suggestedMapping.shares,
    suggestedMapping.saves,
  ].some((v) => v !== null && v !== undefined);

  const needsManualMapping =
    !hasAnyEngagementMetric ||
    ((suggestedMapping.views === null || suggestedMapping.views === undefined) &&
      (suggestedMapping.reach === null || suggestedMapping.reach === undefined) &&
      (suggestedMapping.impressions === null || suggestedMapping.impressions === undefined));

  const platformDetection = identifyPlatformFromCsvStructure(
    headers,
    parsed.slice(1),
    suggestedMapping
  );

  return {
    headers,
    previewRows: parsed.slice(1, 5),
    totalDataRows: parsed.length - 1,
    suggestedMapping,
    missingKeyColumns,
    needsManualMapping,
    suggestedPlatform: platformDetection.suggestedPlatform,
    detectedPlatforms: platformDetection.detectedPlatforms,
    platformConfidence: platformDetection.confidence,
    platformIdentificationNote: platformDetection.note,
  };
}

export function summarizeAnalyticsRows(rows: AnalyticsRow[]): {
  summary: AnalyticsSummary;
  platformBreakdown: BreakdownMetric[];
  formatBreakdown: BreakdownMetric[];
} {
  const totalPosts = rows.length;
  if (totalPosts === 0) {
    return {
      summary: {
        totalPosts: 0,
        totalViews: 0,
        totalReach: 0,
        avgEngagementRate: 0,
        totalSaves: 0,
        totalShares: 0,
        topFormat: '-',
        bestPostTitle: '-',
        weakPostTitle: '-',
      },
      platformBreakdown: [],
      formatBreakdown: [],
    };
  }

  const totalViews = rows.reduce((acc, r) => acc + r.views, 0);
  const totalReach = rows.reduce((acc, r) => acc + r.reach, 0);
  const totalSaves = rows.reduce((acc, r) => acc + r.saves, 0);
  const totalShares = rows.reduce((acc, r) => acc + r.shares, 0);
  const avgEngagementRate = Number(
    (rows.reduce((acc, r) => acc + r.engagementRate, 0) / totalPosts).toFixed(2)
  );

  const sortedByEng = [...rows].sort((a, b) => b.engagementRate - a.engagementRate);
  const bestPostTitle = sortedByEng[0]?.title || '-';
  const weakPostTitle = sortedByEng[sortedByEng.length - 1]?.title || '-';

  const buildBreakdown = (key: 'platform' | 'format'): BreakdownMetric[] => {
    const groups = new Map<string, AnalyticsRow[]>();
    for (const r of rows) {
      const label = r[key] || 'Other';
      const existing = groups.get(label) || [];
      existing.push(r);
      groups.set(label, existing);
    }
    return Array.from(groups.entries())
      .map(([label, items]) => {
        const posts = items.length;
        const avgEr = Number(
          (items.reduce((s, x) => s + x.engagementRate, 0) / posts).toFixed(2)
        );
        const avgV = Math.round(items.reduce((s, x) => s + x.views, 0) / posts);
        const totalInteractions = items.reduce(
          (s, x) => s + x.likes + x.comments + x.shares + x.saves,
          0
        );
        return {
          label,
          posts,
          avgEngagementRate: avgEr,
          avgViews: avgV,
          totalInteractions,
        };
      })
      .sort((a, b) => b.avgEngagementRate - a.avgEngagementRate);
  };

  const platformBreakdown = buildBreakdown('platform');
  const formatBreakdown = buildBreakdown('format');

  const summary: AnalyticsSummary = {
    totalPosts,
    totalViews,
    totalReach,
    avgEngagementRate,
    totalSaves,
    totalShares,
    topFormat: formatBreakdown[0]?.label || 'Post',
    bestPostTitle,
    weakPostTitle,
  };

  return { summary, platformBreakdown, formatBreakdown };
}

function buildRowFromColumns(
  cols: string[],
  index: number,
  mapping: AnalyticsColumnMapping,
  presentMetrics: Record<string, boolean>,
  opts?: { fileId?: string; fileName?: string; defaultPlatform?: string }
): AnalyticsRow {
  const getCol = (k: DatasetColumnKey): string | undefined => {
    const idx = mapping[k];
    return typeof idx === 'number' && idx >= 0 && idx < cols.length ? cols[idx] : undefined;
  };

  const rawViews = presentMetrics.views ? toNum(getCol('views')) : 0;
  const impressions = presentMetrics.impressions ? toOptionalNum(getCol('impressions')) : undefined;
  const reachRaw = presentMetrics.reach ? toNum(getCol('reach')) : 0;
  const reach = reachRaw > 0 ? reachRaw : rawViews > 0 ? rawViews : impressions ?? 0;
  const views = rawViews > 0 ? rawViews : reachRaw > 0 ? reachRaw : impressions ?? 0;
  const likes = presentMetrics.likes ? toNum(getCol('likes')) : 0;
  const comments = presentMetrics.comments ? toNum(getCol('comments')) : 0;
  const shares = presentMetrics.shares ? toNum(getCol('shares')) : 0;
  const saves = presentMetrics.saves ? toNum(getCol('saves')) : 0;
  const clicks = presentMetrics.clicks ? toNum(getCol('clicks')) : 0;
  const followerGain = presentMetrics.followerGain ? toNum(getCol('followerGain')) : 0;
  const watchTimeMinutes = presentMetrics.watchTimeMinutes
    ? toOptionalNum(getCol('watchTimeMinutes'))
    : undefined;
  const avgViewDurationSec = presentMetrics.avgViewDurationSec
    ? toOptionalNum(getCol('avgViewDurationSec'))
    : undefined;
  const ctr = presentMetrics.ctr ? toOptionalNum(getCol('ctr')) : undefined;
  const postTime = presentMetrics.postTime ? getCol('postTime')?.trim() || undefined : undefined;

  const interactions = likes + comments + shares + saves;
  const denom = reach > 0 ? reach : views > 0 ? views : 0;
  const engagementRate = denom > 0 ? Number(((interactions / denom) * 100).toFixed(2)) : 0;

  const rawDate = getCol('date') || '';
  const normalizedDate = rawDate ? normalizeDateIso(rawDate) : `Row ${index + 1}`;
  const rawCellPlatform = getCol('platform')?.trim() || '';
  const canonicalCell = normalizeCanonicalPlatform(rawCellPlatform);
  const canonicalDefault = normalizeCanonicalPlatform(opts?.defaultPlatform);
  const resolvedPlatform = canonicalCell || rawCellPlatform || canonicalDefault || opts?.defaultPlatform?.trim() || 'Unassigned';

  return {
    date: normalizedDate,
    platform: resolvedPlatform,
    format: getCol('format')?.trim() || 'Post',
    title: getCol('title')?.trim() || `Post #${index + 1}`,
    views,
    reach,
    likes,
    comments,
    shares,
    saves,
    clicks,
    followerGain,
    engagementRate,
    impressions,
    watchTimeMinutes,
    avgViewDurationSec,
    ctr,
    postTime,
    ...(opts?.fileId ? { sourceFileId: opts.fileId } : {}),
    ...(opts?.fileName ? { sourceFileName: opts.fileName } : {}),
    presentMetrics,
  };
}

function finalizeParsedMetadata(
  headers: string[],
  mapping: AnalyticsColumnMapping,
  rows: AnalyticsRow[],
  sizeBytes = 0,
  fileId?: string,
  fileName?: string,
  platformMeta?: {
    assignedPlatform?: SocialPlatform | '';
    platformConfidence?: DatasetPlatformConfidence;
    platformIdentificationNote?: string;
  }
): {
  rows: AnalyticsRow[];
  summary: AnalyticsSummary;
  platformBreakdown: BreakdownMetric[];
  formatBreakdown: BreakdownMetric[];
  headers: string[];
  columnMapping: AnalyticsColumnMapping;
  presentMetrics: Record<string, boolean>;
  warnings: string[];
  dateWindow: { earliest: string; latest: string } | null;
  platforms: string[];
  fileMeta: AnalyticsDatasetFile;
} {
  const presentMetrics: Record<string, boolean> = {};
  (Object.keys(DATASET_COLUMN_LABELS) as DatasetColumnKey[]).forEach((key) => {
    const idx = mapping[key];
    presentMetrics[key] = typeof idx === 'number' && idx >= 0 && idx < headers.length;
  });

  const platforms = Array.from(
    new Set(rows.map((r) => r.platform).filter((p) => Boolean(p) && p !== 'Unassigned'))
  );

  const assignedPlat =
    platformMeta?.assignedPlatform !== undefined
      ? platformMeta.assignedPlatform
      : platforms.length === 1
      ? normalizeCanonicalPlatform(platforms[0]) || ''
      : '';

  const warnings: string[] = [];
  if (!presentMetrics.views && !presentMetrics.reach && !presentMetrics.impressions) {
    warnings.push('No Views, Reach, or Impressions column mapped — engagement rates cannot be calculated reliably.');
  }
  if (!presentMetrics.likes && !presentMetrics.comments && !presentMetrics.shares && !presentMetrics.saves) {
    warnings.push('No interaction columns (Likes, Comments, Shares, Saves) detected in this file.');
  }
  if (!presentMetrics.date) {
    warnings.push('No Date column detected — chronological filtering and trend windows may be limited.');
  }
  if (!assignedPlat && platforms.length === 0) {
    warnings.push('Platform not identified — Select Platform');
  }

  const validDates = rows
    .map((r) => ({ date: r.date, ts: Date.parse(r.date) }))
    .filter((d) => Number.isFinite(d.ts) && /^\d{4}-\d{2}-\d{2}$/.test(d.date))
    .sort((a, b) => a.ts - b.ts);

  const dateWindow =
    validDates.length > 0
      ? { earliest: validDates[0].date, latest: validDates[validDates.length - 1].date }
      : null;

  const { summary, platformBreakdown, formatBreakdown } = summarizeAnalyticsRows(rows);

  const resolvedFileId = fileId || `file-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const resolvedFileName = fileName || 'dataset.csv';

  const fileMeta: AnalyticsDatasetFile = {
    id: resolvedFileId,
    fileName: resolvedFileName,
    sizeBytes,
    uploadedAt: new Date().toISOString(),
    rowCount: rows.length,
    duplicatesRemoved: 0,
    dateWindow,
    platforms: assignedPlat ? [assignedPlat] : platforms,
    assignedPlatform: assignedPlat,
    platformConfidence:
      platformMeta?.platformConfidence ||
      (assignedPlat ? 'verified_column' : platforms.length > 1 ? 'verified_column' : 'unidentified'),
    platformIdentificationNote:
      platformMeta?.platformIdentificationNote ||
      (assignedPlat
        ? `Assigned to ${assignedPlat}`
        : platforms.length > 1
        ? `Multi-platform dataset (${platforms.join(', ')})`
        : 'Platform not identified — Select Platform'),
    headers,
    columnMapping: mapping,
    presentMetrics,
    warnings,
  };

  return {
    rows,
    summary,
    platformBreakdown,
    formatBreakdown,
    headers,
    columnMapping: mapping,
    presentMetrics,
    warnings,
    dateWindow,
    platforms: fileMeta.platforms,
    fileMeta,
  };
}

export function parseAnalyticsCsvWithMapping(
  csvText: string,
  opts?: {
    mapping?: AnalyticsColumnMapping;
    fileId?: string;
    fileName?: string;
    sizeBytes?: number;
    defaultPlatform?: string;
    assignedPlatform?: SocialPlatform | '';
    platformConfidence?: DatasetPlatformConfidence;
    platformIdentificationNote?: string;
  }
) {
  const parsed = parseCsvLines(csvText);
  if (parsed.length < 2) {
    throw new Error('The CSV file must contain a header row and at least one data row.');
  }
  const headers = parsed[0];
  const inspection = inspectCsvHeaders(csvText);
  const mapping: AnalyticsColumnMapping = opts?.mapping
    ? { ...inspection.suggestedMapping, ...opts.mapping }
    : inspection.suggestedMapping;

  const resolvedAssigned =
    opts?.assignedPlatform !== undefined
      ? opts.assignedPlatform
      : opts?.defaultPlatform
      ? normalizeCanonicalPlatform(opts.defaultPlatform) || ''
      : inspection.suggestedPlatform;
  const resolvedDefault = resolvedAssigned || opts?.defaultPlatform || '';

  const presentMetrics: Record<string, boolean> = {};
  (Object.keys(DATASET_COLUMN_LABELS) as DatasetColumnKey[]).forEach((key) => {
    const idx = mapping[key];
    presentMetrics[key] = typeof idx === 'number' && idx >= 0 && idx < headers.length;
  });

  const rows = parsed
    .slice(1)
    .map((cols, index) =>
      buildRowFromColumns(cols, index, mapping, presentMetrics, {
        ...opts,
        defaultPlatform: resolvedDefault,
      })
    );

  if (rows.length === 0) {
    throw new Error('No valid rows found in CSV.');
  }

  return finalizeParsedMetadata(
    headers,
    mapping,
    rows,
    opts?.sizeBytes ?? csvText.length,
    opts?.fileId,
    opts?.fileName,
    {
      assignedPlatform: resolvedAssigned,
      platformConfidence:
        opts?.platformConfidence ||
        (resolvedAssigned ? inspection.platformConfidence : 'unidentified'),
      platformIdentificationNote:
        opts?.platformIdentificationNote || inspection.platformIdentificationNote,
    }
  );
}

export async function parseAnalyticsCsvAsync(
  csvText: string,
  opts?: {
    mapping?: AnalyticsColumnMapping;
    fileId?: string;
    fileName?: string;
    sizeBytes?: number;
    defaultPlatform?: string;
    assignedPlatform?: SocialPlatform | '';
    platformConfidence?: DatasetPlatformConfidence;
    platformIdentificationNote?: string;
    chunkSize?: number;
  }
) {
  const parsed = parseCsvLines(csvText);
  if (parsed.length < 2) {
    throw new Error('The CSV file must contain a header row and at least one data row.');
  }
  const headers = parsed[0];
  const inspection = inspectCsvHeaders(csvText);
  const mapping: AnalyticsColumnMapping = opts?.mapping
    ? { ...inspection.suggestedMapping, ...opts.mapping }
    : inspection.suggestedMapping;

  const resolvedAssigned =
    opts?.assignedPlatform !== undefined
      ? opts.assignedPlatform
      : opts?.defaultPlatform
      ? normalizeCanonicalPlatform(opts.defaultPlatform) || ''
      : inspection.suggestedPlatform;
  const resolvedDefault = resolvedAssigned || opts?.defaultPlatform || '';

  const presentMetrics: Record<string, boolean> = {};
  (Object.keys(DATASET_COLUMN_LABELS) as DatasetColumnKey[]).forEach((key) => {
    const idx = mapping[key];
    presentMetrics[key] = typeof idx === 'number' && idx >= 0 && idx < headers.length;
  });

  const dataRows = parsed.slice(1);
  const chunkSize = opts?.chunkSize ?? 400;
  const rows: AnalyticsRow[] = [];

  for (let start = 0; start < dataRows.length; start += chunkSize) {
    const end = Math.min(dataRows.length, start + chunkSize);
    for (let i = start; i < end; i++) {
      rows.push(
        buildRowFromColumns(dataRows[i], i, mapping, presentMetrics, {
          ...opts,
          defaultPlatform: resolvedDefault,
        })
      );
    }
    if (end < dataRows.length) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }

  if (rows.length === 0) {
    throw new Error('No valid rows found in CSV.');
  }

  return finalizeParsedMetadata(
    headers,
    mapping,
    rows,
    opts?.sizeBytes ?? csvText.length,
    opts?.fileId,
    opts?.fileName,
    {
      assignedPlatform: resolvedAssigned,
      platformConfidence:
        opts?.platformConfidence ||
        (resolvedAssigned ? inspection.platformConfidence : 'unidentified'),
      platformIdentificationNote:
        opts?.platformIdentificationNote || inspection.platformIdentificationNote,
    }
  );
}

export function parseAnalyticsCsv(csvText: string): {
  rows: AnalyticsRow[];
  summary: AnalyticsSummary;
  platformBreakdown: BreakdownMetric[];
  formatBreakdown: BreakdownMetric[];
} {
  const { rows, summary, platformBreakdown, formatBreakdown } = parseAnalyticsCsvWithMapping(csvText);
  return { rows, summary, platformBreakdown, formatBreakdown };
}

export function mergeAnalyticsDatasets(
  inputs: { file: AnalyticsDatasetFile; rows: AnalyticsRow[] }[]
): {
  files: AnalyticsDatasetFile[];
  rows: AnalyticsRow[];
  duplicatesRemoved: number;
  presentMetrics: Record<string, boolean>;
  warnings: string[];
  summary: AnalyticsSummary;
  platformBreakdown: BreakdownMetric[];
  formatBreakdown: BreakdownMetric[];
  combinedName: string;
} {
  const seenKeys = new Set<string>();
  const mergedRows: AnalyticsRow[] = [];
  let totalDuplicatesRemoved = 0;
  const combinedWarnings = new Set<string>();
  const combinedPresentMetrics: Record<string, boolean> = {};

  const updatedFiles: AnalyticsDatasetFile[] = inputs.map(({ file, rows }) => {
    let fileDuplicates = 0;
    let keptForFile = 0;

    for (const row of rows) {
      const taggedRow: AnalyticsRow = {
        ...row,
        sourceFileId: row.sourceFileId || file.id,
        sourceFileName: row.sourceFileName || file.fileName,
      };
      const dedupKey = `${taggedRow.date.toLowerCase()}|${taggedRow.platform.trim().toLowerCase()}|${taggedRow.title.trim().toLowerCase()}|${taggedRow.views}|${taggedRow.likes}`;
      if (seenKeys.has(dedupKey)) {
        fileDuplicates++;
        totalDuplicatesRemoved++;
        continue;
      }
      seenKeys.add(dedupKey);
      mergedRows.push(taggedRow);
      keptForFile++;
    }

    for (const [k, present] of Object.entries(file.presentMetrics || {})) {
      if (present) combinedPresentMetrics[k] = true;
    }
    for (const w of file.warnings || []) {
      combinedWarnings.add(`${file.fileName}: ${w}`);
    }

    return {
      ...file,
      rowCount: keptForFile,
      duplicatesRemoved: fileDuplicates,
    };
  });

  // Sort chronologically ascending when valid ISO dates exist
  mergedRows.sort((a, b) => {
    const tsA = Date.parse(a.date);
    const tsB = Date.parse(b.date);
    if (Number.isFinite(tsA) && Number.isFinite(tsB)) return tsA - tsB;
    return 0;
  });

  const { summary, platformBreakdown, formatBreakdown } = summarizeAnalyticsRows(mergedRows);

  const combinedName =
    updatedFiles.length === 0
      ? 'No dataset'
      : updatedFiles.length === 1
      ? updatedFiles[0].fileName
      : `${updatedFiles.length} Merged CSVs (${mergedRows.length} rows)`;

  return {
    files: updatedFiles,
    rows: mergedRows,
    duplicatesRemoved: totalDuplicatesRemoved,
    presentMetrics: combinedPresentMetrics,
    warnings: Array.from(combinedWarnings),
    summary,
    platformBreakdown,
    formatBreakdown,
    combinedName,
  };
}

export interface PeriodComparisonSummary {
  available: boolean;
  labelA: string;
  labelB: string;
  recentSummary: AnalyticsSummary;
  previousSummary: AnalyticsSummary;
  deltas: {
    viewsPct: number | null;
    engagementPctPts: number;
    savesPct: number | null;
    sharesPct: number | null;
    postsDiff: number;
  };
}

export function computePeriodComparison(rows: AnalyticsRow[]): PeriodComparisonSummary | null {
  const dated = rows
    .map((r) => ({ row: r, ts: Date.parse(r.date) }))
    .filter((d) => Number.isFinite(d.ts) && /^\d{4}-\d{2}-\d{2}$/.test(d.row.date))
    .sort((a, b) => a.ts - b.ts);

  if (dated.length < 2) return null;
  const minTs = dated[0].ts;
  const maxTs = dated[dated.length - 1].ts;
  const spanDays = (maxTs - minTs) / 86400000;
  if (spanDays < 10) return null;

  const use30d = spanDays >= 35;
  const windowDays = use30d ? 30 : Math.max(7, Math.floor(spanDays / 2));
  const recentCutoff = maxTs - windowDays * 86400000;
  const prevCutoff = recentCutoff - windowDays * 86400000;

  const recentRows = dated.filter((d) => d.ts > recentCutoff).map((d) => d.row);
  const previousRows = dated
    .filter((d) => d.ts > prevCutoff && d.ts <= recentCutoff)
    .map((d) => d.row);

  if (recentRows.length === 0 || previousRows.length === 0) return null;

  const recentSummary = summarizeAnalyticsRows(recentRows).summary;
  const previousSummary = summarizeAnalyticsRows(previousRows).summary;

  const pctDelta = (cur: number, prev: number): number | null => {
    if (prev <= 0) return null;
    return Number((((cur - prev) / prev) * 100).toFixed(1));
  };

  return {
    available: true,
    labelA: use30d ? 'Last 30 Days' : `Recent ${windowDays} Days`,
    labelB: use30d ? 'Previous 30 Days' : `Previous ${windowDays} Days`,
    recentSummary,
    previousSummary,
    deltas: {
      viewsPct: pctDelta(recentSummary.totalViews, previousSummary.totalViews),
      engagementPctPts: Number(
        (recentSummary.avgEngagementRate - previousSummary.avgEngagementRate).toFixed(2)
      ),
      savesPct: pctDelta(recentSummary.totalSaves, previousSummary.totalSaves),
      sharesPct: pctDelta(recentSummary.totalShares, previousSummary.totalShares),
      postsDiff: recentSummary.totalPosts - previousSummary.totalPosts,
    },
  };
}

export interface CompactCsvPromptPayload {
  datasetName: string;
  scopeLabel: string;
  totalRowsInCsv: number;
  filteredRowsCount: number;
  dateFilterLabel: string;
  dateWindow: { earliest: string; latest: string } | null;
  detectedColumns: string[];
  missingOptionalColumns: string[];
  summary: AnalyticsSummary;
  platformBreakdown: BreakdownMetric[];
  formatBreakdown: BreakdownMetric[];
  topPostsByEngagement: Record<string, unknown>[];
  topPostsByViews: Record<string, unknown>[];
  weakestPosts: Record<string, unknown>[];
  representativeRows: Record<string, unknown>[];
  periodComparison?: PeriodComparisonSummary | null;
  extraContext?: Record<string, unknown>;
}

function compactRow(row: AnalyticsRow): Record<string, unknown> {
  const out: Record<string, unknown> = {
    date: row.date,
    platform: row.platform,
    format: row.format,
    title: row.title.slice(0, 120),
    views: row.views,
    reach: row.reach,
    likes: row.likes,
    comments: row.comments,
    shares: row.shares,
    saves: row.saves,
    clicks: row.clicks,
    followerGain: row.followerGain,
    engagementRate: row.engagementRate,
  };
  if (row.sourceFileName) out.sourceFile = row.sourceFileName;
  if (row.postTime) out.postTime = row.postTime;
  if (row.impressions !== undefined) out.impressions = row.impressions;
  if (row.watchTimeMinutes !== undefined) out.watchTimeMinutes = row.watchTimeMinutes;
  if (row.avgViewDurationSec !== undefined) out.avgViewDurationSec = row.avgViewDurationSec;
  if (row.ctr !== undefined) out.ctr = row.ctr;
  return out;
}

export function buildCsvPromptContext(
  rows: AnalyticsRow[],
  opts: {
    datasetName: string;
    scopeLabel: string;
    totalRowsInCsv?: number;
    dateFilterLabel?: string;
    extraContext?: Record<string, unknown>;
  }
): CompactCsvPromptPayload {
  const { summary, platformBreakdown, formatBreakdown } = summarizeAnalyticsRows(rows);

  const detectedColumns: string[] = [];
  const missingOptionalColumns: string[] = [];

  const rowsWithExplicitPresence = rows.filter((r) => r.presentMetrics);
  const hasExplicitPresence = rowsWithExplicitPresence.length > 0;

  const coreMetrics: { key: DatasetColumnKey; label: string; rowCheck: (r: AnalyticsRow) => boolean }[] = [
    { key: 'date', label: 'date', rowCheck: (r) => Boolean(r.date && !r.date.startsWith('Row ')) },
    { key: 'postTime', label: 'post_time', rowCheck: (r) => Boolean(r.postTime) },
    { key: 'platform', label: 'platform', rowCheck: (r) => Boolean(r.platform && r.platform !== 'General' && r.platform !== 'Unassigned') },
    { key: 'format', label: 'format', rowCheck: (r) => Boolean(r.format && r.format !== 'Post') },
    { key: 'title', label: 'title', rowCheck: (r) => Boolean(r.title && !r.title.startsWith('Post #')) },
    { key: 'views', label: 'views', rowCheck: (r) => r.views > 0 },
    { key: 'impressions', label: 'impressions', rowCheck: (r) => r.impressions !== undefined },
    { key: 'reach', label: 'reach', rowCheck: (r) => r.reach > 0 },
    { key: 'likes', label: 'likes', rowCheck: (r) => r.likes > 0 },
    { key: 'comments', label: 'comments', rowCheck: (r) => r.comments > 0 },
    { key: 'shares', label: 'shares', rowCheck: (r) => r.shares > 0 },
    { key: 'saves', label: 'saves', rowCheck: (r) => r.saves > 0 },
    { key: 'clicks', label: 'clicks', rowCheck: (r) => r.clicks > 0 },
    { key: 'followerGain', label: 'follower_gain', rowCheck: (r) => r.followerGain > 0 },
    { key: 'watchTimeMinutes', label: 'watch_time_minutes', rowCheck: (r) => r.watchTimeMinutes !== undefined },
    { key: 'avgViewDurationSec', label: 'avg_view_duration_sec', rowCheck: (r) => r.avgViewDurationSec !== undefined },
    { key: 'ctr', label: 'ctr', rowCheck: (r) => r.ctr !== undefined },
  ];

  for (const m of coreMetrics) {
    const isDetected = hasExplicitPresence
      ? rowsWithExplicitPresence.some((r) => Boolean(r.presentMetrics?.[m.key]))
      : rows.some(m.rowCheck);
    if (isDetected) {
      detectedColumns.push(m.label);
    } else {
      missingOptionalColumns.push(m.label);
    }
  }

  const validDates = rows
    .map((r) => ({ raw: r.date, ts: Date.parse(r.date) }))
    .filter((d) => Number.isFinite(d.ts) && /^\d{4}-\d{2}-\d{2}$/.test(d.raw))
    .sort((a, b) => a.ts - b.ts);

  const dateWindow =
    validDates.length > 0
      ? { earliest: validDates[0].raw, latest: validDates[validDates.length - 1].raw }
      : null;

  const byEngDesc = [...rows].sort((a, b) => b.engagementRate - a.engagementRate);
  const byViewsDesc = [...rows].sort((a, b) => b.views - a.views);
  const periodComparison = computePeriodComparison(rows);

  // Evenly sample across the full CSV so even 5,000+ row datasets stay within tight prompt budgets
  let representativeRows: Record<string, unknown>[] = [];
  if (rows.length <= 50) {
    representativeRows = rows.map(compactRow);
  } else {
    const step = rows.length / 40;
    for (let i = 0; i < 40; i++) {
      const idx = Math.min(rows.length - 1, Math.floor(i * step));
      representativeRows.push(compactRow(rows[idx]));
    }
  }

  return {
    datasetName: opts.datasetName,
    scopeLabel: opts.scopeLabel,
    totalRowsInCsv: opts.totalRowsInCsv ?? rows.length,
    filteredRowsCount: rows.length,
    dateFilterLabel: opts.dateFilterLabel || 'All dates',
    dateWindow,
    detectedColumns,
    missingOptionalColumns,
    summary,
    platformBreakdown: platformBreakdown.slice(0, 15),
    formatBreakdown: formatBreakdown.slice(0, 15),
    topPostsByEngagement: byEngDesc.slice(0, 12).map(compactRow),
    topPostsByViews: byViewsDesc.slice(0, 10).map(compactRow),
    weakestPosts: byEngDesc.slice(-10).reverse().map(compactRow),
    representativeRows,
    ...(periodComparison ? { periodComparison } : {}),
    ...(opts.extraContext ? { extraContext: opts.extraContext } : {}),
  };
}

export interface DatasetMetricAvailability {
  hasViews: boolean;
  hasImpressions: boolean;
  hasReach: boolean;
  hasLikes: boolean;
  hasComments: boolean;
  hasShares: boolean;
  hasSaves: boolean;
  hasClicks: boolean;
  hasFollowerGain: boolean;
  hasWatchTime: boolean;
  hasAvgViewDuration: boolean;
  hasCtr: boolean;
  hasFormat: boolean;
  hasDates: boolean;
  engagementCalculable: boolean;
}

export interface SinglePlatformDatasetStats {
  platform: SocialPlatform;
  rows: AnalyticsRow[];
  totalPosts: number;
  totalViews: number;
  totalReach: number;
  totalImpressions: number;
  totalLikes: number;
  totalComments: number;
  totalShares: number;
  totalSaves: number;
  totalInteractions: number;
  totalClicks: number;
  totalFollowerGain: number;
  avgEngagementRate: number;
  avgInteractionsPerPost: number;
  totalWatchTimeMinutes: number;
  avgViewDurationSec: number;
  avgCtr: number;
  primaryExposureLabel: 'Views' | 'Reach' | 'Impressions' | 'None';
  primaryExposureValue: number;
  availability: DatasetMetricAvailability;
  unavailableMetrics: string[];
  formatBreakdown: BreakdownMetric[];
  topPosts: AnalyticsRow[];
  dateWindow: { earliest: string; latest: string } | null;
}

export function computeSinglePlatformDatasetStats(
  allRows: AnalyticsRow[],
  platform: SocialPlatform,
  files: AnalyticsDatasetFile[] = []
): SinglePlatformDatasetStats {
  const safeRows = Array.isArray(allRows) ? allRows : [];
  const rows = safeRows.filter((r) => matchesAnalyticsPlatform(r.platform, platform));
  const matchingFiles = files.filter(
    (f) =>
      f.assignedPlatform === platform ||
      (Array.isArray(f.platforms) && f.platforms.some((p) => matchesAnalyticsPlatform(p, platform)))
  );

  const checkMetricPresent = (
    key: DatasetColumnKey,
    fallbackCheck: () => boolean
  ): boolean => {
    const fileWithPresence = matchingFiles.some((f) => Boolean(f.presentMetrics?.[key]));
    if (fileWithPresence) return true;
    const rowsWithMeta = rows.filter((r) => r.presentMetrics);
    if (rowsWithMeta.length > 0) {
      return rowsWithMeta.some((r) => Boolean(r.presentMetrics?.[key]));
    }
    return fallbackCheck();
  };

  const hasViews = checkMetricPresent('views', () => rows.some((r) => r.views > 0));
  const hasImpressions = checkMetricPresent('impressions', () =>
    rows.some((r) => typeof r.impressions === 'number' && r.impressions > 0)
  );
  const hasReach = checkMetricPresent('reach', () =>
    rows.some((r) => r.reach > 0 && r.presentMetrics?.reach !== false)
  );
  const hasLikes = checkMetricPresent('likes', () => rows.some((r) => r.likes > 0));
  const hasComments = checkMetricPresent('comments', () => rows.some((r) => r.comments > 0));
  const hasShares = checkMetricPresent('shares', () => rows.some((r) => r.shares > 0));
  const hasSaves = checkMetricPresent('saves', () => rows.some((r) => r.saves > 0));
  const hasClicks = checkMetricPresent('clicks', () => rows.some((r) => r.clicks > 0));
  const hasFollowerGain = checkMetricPresent('followerGain', () =>
    rows.some((r) => r.followerGain > 0)
  );
  const hasWatchTime = checkMetricPresent('watchTimeMinutes', () =>
    rows.some((r) => typeof r.watchTimeMinutes === 'number' && r.watchTimeMinutes > 0)
  );
  const hasAvgViewDuration = checkMetricPresent('avgViewDurationSec', () =>
    rows.some((r) => typeof r.avgViewDurationSec === 'number' && r.avgViewDurationSec > 0)
  );
  const hasCtr = checkMetricPresent('ctr', () =>
    rows.some((r) => typeof r.ctr === 'number' && r.ctr > 0)
  );
  const hasFormat =
    checkMetricPresent('format', () => rows.some((r) => r.format && r.format !== 'Post')) ||
    rows.some((r) => r.format && r.format !== 'Post');

  const validDates = rows
    .map((r) => ({ d: r.date, ts: Date.parse(r.date) }))
    .filter((x) => Number.isFinite(x.ts) && /^\d{4}-\d{2}-\d{2}$/.test(x.d))
    .sort((a, b) => a.ts - b.ts);
  const hasDates = validDates.length >= 2;
  const dateWindow =
    validDates.length > 0
      ? { earliest: validDates[0].d, latest: validDates[validDates.length - 1].d }
      : null;

  const totalPosts = rows.length;
  const totalViews = hasViews ? rows.reduce((s, r) => s + r.views, 0) : 0;
  const totalReach = hasReach ? rows.reduce((s, r) => s + r.reach, 0) : 0;
  const totalImpressions = hasImpressions
    ? rows.reduce((s, r) => s + (r.impressions || 0), 0)
    : 0;
  const totalLikes = hasLikes ? rows.reduce((s, r) => s + r.likes, 0) : 0;
  const totalComments = hasComments ? rows.reduce((s, r) => s + r.comments, 0) : 0;
  const totalShares = hasShares ? rows.reduce((s, r) => s + r.shares, 0) : 0;
  const totalSaves = hasSaves ? rows.reduce((s, r) => s + r.saves, 0) : 0;
  const totalClicks = hasClicks ? rows.reduce((s, r) => s + r.clicks, 0) : 0;
  const totalFollowerGain = hasFollowerGain ? rows.reduce((s, r) => s + r.followerGain, 0) : 0;

  const totalInteractions = totalLikes + totalComments + totalShares + totalSaves;
  const hasAnyExposure = hasViews || hasReach || hasImpressions;
  const hasAnyInteraction = hasLikes || hasComments || hasShares || hasSaves;
  const engagementCalculable = hasAnyExposure && hasAnyInteraction && totalPosts > 0;

  const avgEngagementRate = engagementCalculable
    ? Number((rows.reduce((s, r) => s + r.engagementRate, 0) / totalPosts).toFixed(2))
    : 0;
  const avgInteractionsPerPost =
    totalPosts > 0 ? Math.round(totalInteractions / totalPosts) : 0;

  const wtRows = rows.filter((r) => typeof r.watchTimeMinutes === 'number' && r.watchTimeMinutes > 0);
  const totalWatchTimeMinutes = wtRows.reduce((s, r) => s + (r.watchTimeMinutes || 0), 0);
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

  let primaryExposureLabel: 'Views' | 'Reach' | 'Impressions' | 'None' = 'None';
  let primaryExposureValue = 0;
  if (
    (platform === 'LinkedIn' || platform === 'Pinterest' || platform === 'X') &&
    hasImpressions
  ) {
    primaryExposureLabel = 'Impressions';
    primaryExposureValue = totalImpressions;
  } else if ((platform === 'Instagram' || platform === 'Facebook') && hasReach) {
    primaryExposureLabel = 'Reach';
    primaryExposureValue = totalReach;
  } else if (hasViews) {
    primaryExposureLabel = 'Views';
    primaryExposureValue = totalViews;
  } else if (hasReach) {
    primaryExposureLabel = 'Reach';
    primaryExposureValue = totalReach;
  } else if (hasImpressions) {
    primaryExposureLabel = 'Impressions';
    primaryExposureValue = totalImpressions;
  }

  const unavailableMetrics: string[] = [];
  if (!hasImpressions) unavailableMetrics.push('Impressions');
  if (!hasReach) unavailableMetrics.push('Reach');
  if (!hasViews) unavailableMetrics.push('Views');
  if (!hasSaves) unavailableMetrics.push('Saves');
  if (!hasShares) unavailableMetrics.push('Shares');
  if (!hasClicks) unavailableMetrics.push('Link Clicks');
  if (!hasFollowerGain) unavailableMetrics.push('Follower Growth');

  const { formatBreakdown } = summarizeAnalyticsRows(rows);
  const topPosts = [...rows]
    .sort((a, b) =>
      engagementCalculable
        ? b.engagementRate - a.engagementRate
        : b.likes + b.comments + b.shares + b.saves - (a.likes + a.comments + a.shares + a.saves)
    )
    .slice(0, 8);

  return {
    platform,
    rows,
    totalPosts,
    totalViews,
    totalReach,
    totalImpressions,
    totalLikes,
    totalComments,
    totalShares,
    totalSaves,
    totalInteractions,
    totalClicks,
    totalFollowerGain,
    avgEngagementRate,
    avgInteractionsPerPost,
    totalWatchTimeMinutes,
    avgViewDurationSec,
    avgCtr,
    primaryExposureLabel,
    primaryExposureValue,
    availability: {
      hasViews,
      hasImpressions,
      hasReach,
      hasLikes,
      hasComments,
      hasShares,
      hasSaves,
      hasClicks,
      hasFollowerGain,
      hasWatchTime,
      hasAvgViewDuration,
      hasCtr,
      hasFormat,
      hasDates,
      engagementCalculable,
    },
    unavailableMetrics,
    formatBreakdown,
    topPosts,
    dateWindow,
  };
}

export interface CrossPlatformDatasetComparison {
  platforms: SocialPlatform[];
  perPlatform: SinglePlatformDatasetStats[];
  bestByMetric: {
    label: string;
    platform: SocialPlatform;
    valueDisplay: string;
    compatiblePlatformsCount: number;
  }[];
  metricCompatibilityNotices: string[];
  hasFollowerGrowthComparison: boolean;
  timelineDates: string[];
  timelineSeries: Record<
    string,
    { date: string; engagementRate: number; interactions: number; posts: number; followerGain: number }[]
  >;
}

export function computeCrossPlatformDatasetComparison(
  allRows: AnalyticsRow[],
  selectedPlatforms: SocialPlatform[],
  files: AnalyticsDatasetFile[] = []
): CrossPlatformDatasetComparison {
  const platforms = Array.from(new Set(selectedPlatforms));
  const perPlatform = platforms.map((p) => computeSinglePlatformDatasetStats(allRows, p, files));
  const activeWithData = perPlatform.filter((p) => p.totalPosts > 0);

  const bestByMetric: CrossPlatformDatasetComparison['bestByMetric'] = [];

  const engComparable = activeWithData.filter((p) => p.availability.engagementCalculable);
  if (engComparable.length >= 2) {
    const winner = [...engComparable].sort((a, b) => b.avgEngagementRate - a.avgEngagementRate)[0];
    bestByMetric.push({
      label: 'Highest Engagement Rate',
      platform: winner.platform,
      valueDisplay: `${winner.avgEngagementRate}% avg ER`,
      compatiblePlatformsCount: engComparable.length,
    });
  }

  const interComparable = activeWithData.filter(
    (p) => p.availability.hasLikes || p.availability.hasComments || p.availability.hasShares || p.availability.hasSaves
  );
  if (interComparable.length >= 2) {
    const winnerTotal = [...interComparable].sort((a, b) => b.totalInteractions - a.totalInteractions)[0];
    bestByMetric.push({
      label: 'Most Total Interactions',
      platform: winnerTotal.platform,
      valueDisplay: `${winnerTotal.totalInteractions.toLocaleString()} interactions`,
      compatiblePlatformsCount: interComparable.length,
    });
    const winnerAvg = [...interComparable].sort((a, b) => b.avgInteractionsPerPost - a.avgInteractionsPerPost)[0];
    bestByMetric.push({
      label: 'Avg Interactions / Post',
      platform: winnerAvg.platform,
      valueDisplay: `${winnerAvg.avgInteractionsPerPost.toLocaleString()} / post`,
      compatiblePlatformsCount: interComparable.length,
    });
  }

  const savesComparable = activeWithData.filter((p) => p.availability.hasSaves);
  if (savesComparable.length >= 2) {
    const winner = [...savesComparable].sort((a, b) => b.totalSaves - a.totalSaves)[0];
    bestByMetric.push({
      label: 'Most Saves / Bookmarks',
      platform: winner.platform,
      valueDisplay: `${winner.totalSaves.toLocaleString()} saves`,
      compatiblePlatformsCount: savesComparable.length,
    });
  }

  const sharesComparable = activeWithData.filter((p) => p.availability.hasShares);
  if (sharesComparable.length >= 2) {
    const winner = [...sharesComparable].sort((a, b) => b.totalShares - a.totalShares)[0];
    bestByMetric.push({
      label: 'Most Shares / Reposts',
      platform: winner.platform,
      valueDisplay: `${winner.totalShares.toLocaleString()} shares`,
      compatiblePlatformsCount: sharesComparable.length,
    });
  }

  const growthComparable = activeWithData.filter((p) => p.availability.hasFollowerGain);
  if (growthComparable.length >= 2) {
    const winner = [...growthComparable].sort((a, b) => b.totalFollowerGain - a.totalFollowerGain)[0];
    bestByMetric.push({
      label: 'Fastest Follower Growth',
      platform: winner.platform,
      valueDisplay: `+${winner.totalFollowerGain.toLocaleString()} followers`,
      compatiblePlatformsCount: growthComparable.length,
    });
  }

  const metricCompatibilityNotices: string[] = [];
  const exposureLabels = new Set(
    activeWithData.map((p) => `${p.platform}: ${p.primaryExposureLabel}`).filter((s) => !s.endsWith('None'))
  );
  if (exposureLabels.size > 0) {
    const typesUsed = new Set(
      activeWithData.map((p) => p.primaryExposureLabel).filter((l) => l !== 'None')
    );
    if (typesUsed.size > 1) {
      metricCompatibilityNotices.push(
        `Exposure definitions differ across selected CSVs (${Array.from(exposureLabels).join(' · ')}) — exposure figures are kept labeled per platform instead of summed or equated 1:1.`
      );
    }
  }
  const missingGrowth = activeWithData.filter((p) => !p.availability.hasFollowerGain).map((p) => p.platform);
  if (missingGrowth.length > 0 && growthComparable.length > 0) {
    metricCompatibilityNotices.push(
      `Follower growth is missing in ${missingGrowth.join(', ')} CSV data, so audience growth only compares platforms with follower columns.`
    );
  }
  const missingSaves = activeWithData.filter((p) => !p.availability.hasSaves).map((p) => p.platform);
  if (missingSaves.length > 0 && savesComparable.length > 0) {
    metricCompatibilityNotices.push(
      `Saves are not reported in the uploaded ${missingSaves.join(', ')} CSV(s).`
    );
  }

  // Chronological platform-wise trend lines
  const allDateKeys = new Set<string>();
  for (const stat of activeWithData) {
    for (const r of stat.rows) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(r.date)) {
        allDateKeys.add(r.date);
      }
    }
  }
  const timelineDates = Array.from(allDateKeys).sort((a, b) => a.localeCompare(b)).slice(-18);
  const timelineSeries: CrossPlatformDatasetComparison['timelineSeries'] = {};

  for (const stat of activeWithData) {
    const byDate = new Map<string, AnalyticsRow[]>();
    for (const r of stat.rows) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(r.date)) continue;
      const arr = byDate.get(r.date) || [];
      arr.push(r);
      byDate.set(r.date, arr);
    }
    timelineSeries[stat.platform] = timelineDates
      .filter((d) => byDate.has(d))
      .map((date) => {
        const dayRows = byDate.get(date)!;
        const avgEr = Number(
          (dayRows.reduce((s, x) => s + x.engagementRate, 0) / dayRows.length).toFixed(2)
        );
        const interactions = dayRows.reduce(
          (s, x) => s + x.likes + x.comments + x.shares + x.saves,
          0
        );
        const followerGain = dayRows.reduce((s, x) => s + x.followerGain, 0);
        return { date, engagementRate: avgEr, interactions, posts: dayRows.length, followerGain };
      });
  }

  return {
    platforms,
    perPlatform,
    bestByMetric,
    metricCompatibilityNotices,
    hasFollowerGrowthComparison: growthComparable.length >= 2,
    timelineDates,
    timelineSeries,
  };
}
