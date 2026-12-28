import {
  ALL_PLATFORMS,
  AnalyticsColumnMapping,
  AnalyticsDatasetFile,
  AnalyticsRow,
  AnalyticsSummary,
  BreakdownMetric,
  DatasetColumnKey,
  DatasetPlatformConfidence,
  DatasetQualityReport,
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

function detectDelimiter(text: string): ',' | '\t' | ';' | '|' {
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0).slice(0, 12);
  let bestDelim: ',' | '\t' | ';' | '|' = ',';
  let bestScore = 0;

  for (const delim of [',', '\t', ';', '|'] as const) {
    let totalCount = 0;
    let linesWithDelim = 0;
    for (const line of lines) {
      let inQuotes = false;
      let lineCount = 0;
      for (let i = 0; i < line.length; i++) {
        const c = line[i];
        if (c === '"') inQuotes = !inQuotes;
        else if (!inQuotes && c === delim) lineCount++;
      }
      if (lineCount > 0) {
        linesWithDelim++;
        totalCount += lineCount;
      }
    }
    const score = linesWithDelim >= 2 ? totalCount : totalCount * 0.5;
    if (score > bestScore) {
      bestScore = score;
      bestDelim = delim;
    }
  }
  return bestDelim;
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

const ALL_KNOWN_HEADER_ALIASES = new Set<string>(
  Object.values(AUTO_COLUMN_ALIASES).flat()
);

function findHeaderRowIndex(rows: string[][]): number {
  const scanLimit = Math.min(8, rows.length - 1);
  if (scanLimit <= 0) return 0;

  let bestIdx = 0;
  let bestScore = -1;

  for (let i = 0; i < scanLimit; i++) {
    const cells = rows[i];
    const nonEmpty = cells.filter((c) => c.trim().length > 0);
    if (nonEmpty.length < 2) continue;

    let aliasHits = 0;
    for (const cell of nonEmpty) {
      const norm = normalizeHeaderName(cell);
      if (!norm) continue;
      if (ALL_KNOWN_HEADER_ALIASES.has(norm)) {
        aliasHits += 2;
      } else {
        for (const alias of ALL_KNOWN_HEADER_ALIASES) {
          if (norm.includes(alias)) {
            aliasHits += 1;
            break;
          }
        }
      }
    }

    // Prefer rows with clear schema matches and multi-column headers
    const score = aliasHits * 10 + nonEmpty.length - i * 0.25;
    if (score > bestScore && aliasHits > 0) {
      bestScore = score;
      bestIdx = i;
    }
  }

  // Only advance past row 0 when row 0 lacked real multi-column header aliases
  if (bestIdx > 0) {
    const row0Cells = rows[0].filter((c) => c.trim().length > 0);
    const row0Hits = row0Cells.filter((c) => {
      const n = normalizeHeaderName(c);
      return ALL_KNOWN_HEADER_ALIASES.has(n);
    }).length;
    if (row0Cells.length <= 2 || row0Hits === 0) {
      return bestIdx;
    }
  }
  return 0;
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

const MISSING_SENTINELS = new Set([
  '',
  '-',
  '--',
  '---',
  '—',
  '–',
  'n/a',
  'na',
  'n.a.',
  'null',
  'none',
  'nil',
  'nan',
  '#n/a',
  '#div/0!',
  '#value!',
  '#ref!',
  '#name?',
  '#num!',
  'undefined',
  'missing',
  'tbd',
  'unknown',
  '(blank)',
  'blank',
]);

function isMissingSentinel(raw: string | undefined): boolean {
  if (raw === undefined || raw === null) return true;
  const trimmed = raw.trim().toLowerCase();
  return MISSING_SENTINELS.has(trimmed);
}

export function normalizeDateIso(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed || isMissingSentinel(trimmed)) return '';

  // Already YYYY-MM-DD (or YYYY-MM-DDTHH:mm...)
  const isoMatch = trimmed.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s].*)?$/);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      const dt = new Date(Date.UTC(y, m - 1, d));
      if (dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d) {
        return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      }
    }
    return '';
  }

  // MM/DD/YYYY or DD/MM/YYYY
  const slashMatch = trimmed.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})(?:\s.*)?$/);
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
      const dt = new Date(Date.UTC(y, month - 1, day));
      if (dt.getUTCFullYear() === y && dt.getUTCMonth() === month - 1 && dt.getUTCDate() === day) {
        return `${String(y).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      }
    }
    return '';
  }

  // YYYYMMDD
  const compactMatch = trimmed.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (compactMatch) {
    const y = Number(compactMatch[1]);
    const m = Number(compactMatch[2]);
    const d = Number(compactMatch[3]);
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d) {
      return `${compactMatch[1]}-${compactMatch[2]}-${compactMatch[3]}`;
    }
    return '';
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

  return '';
}

interface ParsedCellResult {
  value: number | undefined;
  status: 'valid' | 'missing' | 'malformed' | 'negative_clamped';
}

function parseNumericCell(
  val: string | undefined,
  opts?: { allowNegative?: boolean; durationUnit?: 'minutes' | 'seconds' }
): ParsedCellResult {
  if (isMissingSentinel(val)) {
    return { value: undefined, status: 'missing' };
  }
  const raw = String(val).trim();

  // Duration strings like "1:30" or "01:02:30"
  const durMatch = raw.match(/^(\d+):([0-5]?\d)(?::([0-5]?\d))?$/);
  if (durMatch) {
    if (!opts?.durationUnit) {
      return { value: undefined, status: 'malformed' };
    }
    const p1 = Number(durMatch[1]);
    const p2 = Number(durMatch[2]);
    const p3 = durMatch[3] !== undefined ? Number(durMatch[3]) : null;
    const totalSeconds = p3 !== null ? p1 * 3600 + p2 * 60 + p3 : p1 * 60 + p2;
    const value =
      opts.durationUnit === 'minutes'
        ? Number((totalSeconds / 60).toFixed(2))
        : totalSeconds;
    return { value, status: 'valid' };
  }

  // Shorthand suffixes: 12.4K, 1.2M, 2.5B
  const suffixMatch = raw.match(/^([+-]?\s*[$€£]?\s*\d+(?:[.,]\d+)?)\s*([kmb])\b/i);
  if (suffixMatch) {
    const numPart = Number(suffixMatch[1].replace(/[^0-9.-]/g, '').replace(',', '.'));
    if (Number.isFinite(numPart)) {
      const unit = suffixMatch[2].toLowerCase();
      const mult = unit === 'k' ? 1e3 : unit === 'm' ? 1e6 : 1e9;
      const computed = numPart * mult;
      if (computed < 0 && !opts?.allowNegative) {
        return { value: 0, status: 'negative_clamped' };
      }
      return { value: Math.round(computed * 100) / 100, status: 'valid' };
    }
  }

  // Strip currency, whitespace, percent signs
  let cleaned = raw.replace(/[$€£¥%\s]/g, '');
  // Handle European decimal comma when no dot exists and trailing digits are 1-2 chars
  if (/^-?\d+,\d{1,2}$/.test(cleaned)) {
    cleaned = cleaned.replace(',', '.');
  } else {
    cleaned = cleaned.replace(/,/g, '');
  }

  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(cleaned)) {
    return { value: undefined, status: 'malformed' };
  }
  const n = Number(cleaned);
  if (!Number.isFinite(n)) {
    return { value: undefined, status: 'malformed' };
  }
  if (n < 0 && !opts?.allowNegative) {
    return { value: 0, status: 'negative_clamped' };
  }
  return { value: n, status: 'valid' };
}

function normalizeFormatLabel(raw: string | undefined): string {
  if (isMissingSentinel(raw)) return 'Post';
  const cleaned = String(raw).trim().replace(/\s+/g, ' ');
  const low = cleaned.toLowerCase();
  if (/^(reel|reels|ig_reel|ig reel)$/.test(low)) return 'Reel';
  if (/^(short|shorts|yt_short|yt short|youtube short|youtube shorts)$/.test(low)) return 'Short';
  if (/^(carousel|carousels|album|multi[- ]?image)$/.test(low)) return 'Carousel';
  if (/^(story|stories)$/.test(low)) return 'Story';
  if (/^(video|vid|mp4)$/.test(low)) return 'Video';
  if (/^(image|photo|static|static image)$/.test(low)) return 'Image';
  if (/^(doc|document|pdf|slide|slides)$/.test(low)) return 'Document';
  if (/^(thread|threads)$/.test(low)) return 'Thread';
  if (/^(text|tweet|status)$/.test(low)) return 'Text';
  if (/^(pin|idea pin|video pin)$/.test(low)) return cleaned.replace(/\b\w/g, (c) => c.toUpperCase());
  return cleaned;
}

function isRepeatedHeaderRow(cols: string[], headers: string[]): boolean {
  if (cols.length < 2 || headers.length < 2) return false;
  let matches = 0;
  let compared = 0;
  const len = Math.min(cols.length, headers.length);
  for (let i = 0; i < len; i++) {
    const h = normalizeHeaderName(headers[i] || '');
    const c = normalizeHeaderName(cols[i] || '');
    if (!h) continue;
    compared++;
    if (h === c) matches++;
  }
  return compared >= 2 && matches >= Math.max(2, Math.floor(compared * 0.6));
}

function isSummaryOrTotalRow(cols: string[], mapping: AnalyticsColumnMapping): boolean {
  const titleIdx = mapping.title;
  const dateIdx = mapping.date;
  const platIdx = mapping.platform;
  const fmtIdx = mapping.format;
  const checkCells = [
    typeof titleIdx === 'number' ? cols[titleIdx] : undefined,
    typeof dateIdx === 'number' ? cols[dateIdx] : undefined,
    typeof platIdx === 'number' ? cols[platIdx] : undefined,
    typeof fmtIdx === 'number' ? cols[fmtIdx] : undefined,
    cols[0],
    cols[1],
  ].filter((c): c is string => typeof c === 'string' && c.trim().length > 0);

  return checkCells.some((cell) => {
    const trimmed = cell.trim();
    return (
      /^(total|grand\s*total|subtotal|sum|summary|overall|average|avg|mean|all\s*(?:posts?|videos?|content|rows?)|report\s*total|---+|=+)(?:\s*[:(\[]|\s*\d+\s*(?:posts?|videos?|rows?)\)?|$)/i.test(
        trimmed
      ) || /^(total|grand\s*total|summary)\s*:/i.test(trimmed)
    );
  });
}

function isAllBlankOrSentinelRow(cols: string[]): boolean {
  return cols.every((c) => isMissingSentinel(c));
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
  const headerIdx = findHeaderRowIndex(parsed);
  const tableRows = parsed.slice(headerIdx);
  if (tableRows.length < 2) {
    throw new Error('The CSV file must contain a header row and at least one data row.');
  }
  const headers = tableRows[0];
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

  if (typeof suggestedMapping.postTime === 'number') {
    const ptIdx = suggestedMapping.postTime;
    const ptNorm = headers[ptIdx] ? normalizeHeaderName(headers[ptIdx]) : '';
    if (
      ptIdx === suggestedMapping.watchTimeMinutes ||
      ptIdx === suggestedMapping.avgViewDurationSec ||
      ptIdx === suggestedMapping.date ||
      ptNorm.includes('watch') ||
      ptNorm.includes('duration')
    ) {
      suggestedMapping.postTime = null;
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

  const cleanPreviewRows = tableRows
    .slice(1)
    .filter(
      (r) =>
        !isAllBlankOrSentinelRow(r) &&
        !isRepeatedHeaderRow(r, headers) &&
        !isSummaryOrTotalRow(r, suggestedMapping)
    );

  const platformDetection = identifyPlatformFromCsvStructure(
    headers,
    cleanPreviewRows,
    suggestedMapping
  );

  return {
    headers,
    previewRows: cleanPreviewRows.slice(0, 4),
    totalDataRows: tableRows.length - 1,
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
        reachPostCount: 0,
        viewsPostCount: 0,
        impressionsPostCount: 0,
        hasMixedExposureMetrics: false,
      },
      platformBreakdown: [],
      formatBreakdown: [],
    };
  }

  const totalViews = rows.reduce((acc, r) => acc + r.views, 0);
  const totalReach = rows.reduce((acc, r) => acc + r.reach, 0);
  const totalSaves = rows.reduce((acc, r) => acc + r.saves, 0);
  const totalShares = rows.reduce((acc, r) => acc + r.shares, 0);
  const reachPostCount = rows.filter((r) => r.reach > 0).length;
  const viewsPostCount = rows.filter((r) => r.views > 0).length;
  const impressionsPostCount = rows.filter((r) => (r.impressions ?? 0) > 0).length;
  const hasMixedExposureMetrics = reachPostCount > 0 && viewsPostCount > 0;
  const exposureCompatibilityWarning = hasMixedExposureMetrics
    ? `Mixed exposure metrics detected: ${reachPostCount} post(s) report Reach (${totalReach.toLocaleString()}) and ${viewsPostCount} video/post item(s) report Views (${totalViews.toLocaleString()}). Reach and Views measure different exposure definitions and are kept strictly separate.`
    : undefined;

  const engEligible = rows.filter((r) => r.reach > 0 || r.views > 0 || (r.impressions ?? 0) > 0);
  const avgEngagementRate =
    engEligible.length > 0
      ? Number(
          (
            engEligible.reduce((acc, r) => acc + r.engagementRate, 0) / engEligible.length
          ).toFixed(2)
        )
      : 0;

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
        const itemEngEligible = items.filter(
          (x) => x.reach > 0 || x.views > 0 || (x.impressions ?? 0) > 0
        );
        const avgEr =
          itemEngEligible.length > 0
            ? Number(
                (
                  itemEngEligible.reduce((s, x) => s + x.engagementRate, 0) /
                  itemEngEligible.length
                ).toFixed(2)
              )
            : 0;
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
    reachPostCount,
    viewsPostCount,
    impressionsPostCount,
    hasMixedExposureMetrics,
    ...(exposureCompatibilityWarning ? { exposureCompatibilityWarning } : {}),
  };

  return { summary, platformBreakdown, formatBreakdown };
}

interface BuiltRowOutcome {
  row: AnalyticsRow;
  missingFields: string[];
  invalidDate: boolean;
  malformedCells: number;
  anomalousMetrics: number;
  raggedColumns: boolean;
}

function buildRowFromColumns(
  cols: string[],
  index: number,
  headersLength: number,
  mapping: AnalyticsColumnMapping,
  presentMetrics: Record<string, boolean>,
  opts?: { fileId?: string; fileName?: string; defaultPlatform?: string }
): BuiltRowOutcome {
  const getCol = (k: DatasetColumnKey): string | undefined => {
    const idx = mapping[k];
    return typeof idx === 'number' && idx >= 0 && idx < cols.length ? cols[idx] : undefined;
  };

  const missingFields: string[] = [];
  let malformedCells = 0;
  let anomalousMetrics = 0;

  const trackNum = (
    key: DatasetColumnKey,
    parseOpts?: { allowNegative?: boolean; durationUnit?: 'minutes' | 'seconds' }
  ): number | undefined => {
    if (!presentMetrics[key]) return undefined;
    const res = parseNumericCell(getCol(key), parseOpts);
    if (res.status === 'missing') {
      missingFields.push(key);
    } else if (res.status === 'malformed') {
      missingFields.push(key);
      malformedCells++;
    } else if (res.status === 'negative_clamped') {
      anomalousMetrics++;
    }
    return res.value;
  };

  const rawViewsVal = trackNum('views');
  const impressions = trackNum('impressions');
  const reachVal = trackNum('reach');
  // Strict metric separation: never copy Reach into Views or Views into Reach
  const views = rawViewsVal ?? 0;
  const reach = reachVal ?? 0;

  const likes = trackNum('likes') ?? 0;
  const comments = trackNum('comments') ?? 0;
  const shares = trackNum('shares') ?? 0;
  const saves = trackNum('saves') ?? 0;
  const clicks = trackNum('clicks') ?? 0;
  const followerGain = trackNum('followerGain', { allowNegative: true }) ?? 0;
  const watchTimeMinutes = trackNum('watchTimeMinutes', { durationUnit: 'minutes' });
  const avgViewDurationSec = trackNum('avgViewDurationSec', { durationUnit: 'seconds' });
  const ctr = trackNum('ctr');
  const postTime = presentMetrics.postTime
    ? (() => {
        const raw = getCol('postTime');
        if (isMissingSentinel(raw)) {
          missingFields.push('postTime');
          return undefined;
        }
        return String(raw).trim();
      })()
    : undefined;

  const interactions = likes + comments + shares + saves;
  const denom = reach > 0 ? reach : views > 0 ? views : (impressions ?? 0) > 0 ? (impressions ?? 0) : 0;
  let engagementRate = denom > 0 ? Number(((interactions / denom) * 100).toFixed(2)) : 0;
  if (denom > 0 && engagementRate > 100) {
    // Interactions exceed recorded exposure (counter mismatch or extreme viral edge)
    anomalousMetrics++;
  } else if (denom === 0 && interactions > 0) {
    anomalousMetrics++;
  }
  if (!Number.isFinite(engagementRate) || engagementRate < 0) {
    engagementRate = 0;
  }

  const rawDate = presentMetrics.date ? getCol('date')?.trim() || '' : '';
  const parsedIso = rawDate && !isMissingSentinel(rawDate) ? normalizeDateIso(rawDate) : '';
  const isMissingDate = presentMetrics.date && (!rawDate || isMissingSentinel(rawDate));
  const invalidDate = Boolean(presentMetrics.date && rawDate && !isMissingSentinel(rawDate) && !parsedIso);
  if (isMissingDate) missingFields.push('date');
  if (invalidDate) malformedCells++;
  const isSyntheticDate = !parsedIso;
  const normalizedDate = parsedIso || (invalidDate ? rawDate : `Row ${index + 1}`);

  const rawCellPlatform = presentMetrics.platform ? getCol('platform')?.trim() || '' : '';
  const missingPlatformCell = presentMetrics.platform && isMissingSentinel(rawCellPlatform);
  if (missingPlatformCell && !opts?.defaultPlatform) {
    missingFields.push('platform');
  }
  const canonicalCell = missingPlatformCell ? null : normalizeCanonicalPlatform(rawCellPlatform);
  const canonicalDefault = normalizeCanonicalPlatform(opts?.defaultPlatform);
  const resolvedPlatform =
    canonicalCell ||
    (!missingPlatformCell ? rawCellPlatform : '') ||
    canonicalDefault ||
    opts?.defaultPlatform?.trim() ||
    'Unassigned';

  const rawFmt = presentMetrics.format ? getCol('format') : undefined;
  if (presentMetrics.format && isMissingSentinel(rawFmt)) {
    missingFields.push('format');
  }
  const resolvedFormat = normalizeFormatLabel(rawFmt);

  const rawTitle = presentMetrics.title ? getCol('title')?.trim() || '' : '';
  const missingTitleCell = !rawTitle || isMissingSentinel(rawTitle);
  if (presentMetrics.title && missingTitleCell) {
    missingFields.push('title');
  }
  const isSyntheticTitle = missingTitleCell;
  const resolvedTitle = missingTitleCell
    ? `Post #${index + 1}`
    : rawTitle.replace(/\s+/g, ' ');

  const raggedColumns = headersLength >= 3 && Math.abs(cols.length - headersLength) >= 2;
  const hadMalformedCell = malformedCells > 0 || raggedColumns;

  return {
    row: {
      date: normalizedDate,
      platform: resolvedPlatform,
      format: resolvedFormat,
      title: resolvedTitle,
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
      ...(missingFields.length > 0 ? { missingFields } : {}),
      ...(hadMalformedCell ? { hadMalformedCell: true } : {}),
      ...(isSyntheticDate ? { isSyntheticDate: true } : {}),
      ...(isSyntheticTitle ? { isSyntheticTitle: true } : {}),
    },
    missingFields,
    invalidDate,
    malformedCells,
    anomalousMetrics,
    raggedColumns,
  };
}

function rowCompletenessScore(row: AnalyticsRow): number {
  let score = 0;
  if (!row.isSyntheticDate && /^\d{4}-\d{2}-\d{2}$/.test(row.date)) score += 20;
  if (!row.isSyntheticTitle && row.title) score += 20;
  if (row.platform && row.platform !== 'Unassigned') score += 10;
  if (row.views > 0) score += 10;
  if (row.reach > 0) score += 8;
  if (row.likes + row.comments + row.shares + row.saves > 0) score += 10;
  if (row.impressions !== undefined) score += 4;
  if (row.clicks > 0) score += 2;
  if (row.followerGain !== 0) score += 2;
  score -= (row.missingFields?.length || 0) * 3;
  score -= row.hadMalformedCell ? 10 : 0;
  return score * 100000 + Math.min(99999, row.views + row.likes);
}

export function deduplicateAnalyticsRows(rows: AnalyticsRow[]): {
  cleanRows: AnalyticsRow[];
  duplicatesRemoved: number;
} {
  const exactIndexMap = new Map<string, number>();
  const postSlotMap = new Map<string, number>();
  const kept: AnalyticsRow[] = [];
  let duplicatesRemoved = 0;

  for (const row of rows) {
    const cleanDate =
      !row.isSyntheticDate && !row.date.startsWith('Row ') ? row.date.trim().toLowerCase() : '';
    const cleanTitle =
      !row.isSyntheticTitle && !/^Post #\d+$/i.test(row.title)
        ? row.title.trim().replace(/\s+/g, ' ').toLowerCase()
        : '';
    const cleanPlat = row.platform.trim().toLowerCase();
    const cleanFmt = row.format.trim().toLowerCase();

    const exactKey = `${cleanDate}|${cleanPlat}|${cleanTitle}|${cleanFmt}|${row.views}|${row.reach}|${row.likes}|${row.comments}|${row.shares}|${row.saves}`;
    const existingExactIdx = exactIndexMap.get(exactKey);
    if (existingExactIdx !== undefined) {
      duplicatesRemoved++;
      if (rowCompletenessScore(row) > rowCompletenessScore(kept[existingExactIdx])) {
        kept[existingExactIdx] = row;
      }
      continue;
    }

    // Same-post near-duplicate (identical date + platform + format + title where one copy is sparser or identical)
    const hasReliablePostIdentity =
      /^\d{4}-\d{2}-\d{2}$/.test(cleanDate) && cleanTitle.length >= 3;
    if (hasReliablePostIdentity) {
      const slotKey = `${cleanDate}|${cleanPlat}|${cleanFmt}|${cleanTitle}`;
      const existingSlotIdx = postSlotMap.get(slotKey);
      if (existingSlotIdx !== undefined) {
        const existing = kept[existingSlotIdx];
        const existingExp = existing.views + existing.reach + (existing.impressions ?? 0);
        const rowExp = row.views + row.reach + (row.impressions ?? 0);
        const oneIsSparse =
          existingExp === 0 ||
          rowExp === 0 ||
          (existing.likes === 0 && existing.comments === 0) ||
          (row.likes === 0 && row.comments === 0);
        const sameCoreMetrics =
          existing.views === row.views &&
          existing.reach === row.reach &&
          existing.likes === row.likes;
        if (sameCoreMetrics || oneIsSparse) {
          duplicatesRemoved++;
          if (rowCompletenessScore(row) > rowCompletenessScore(existing)) {
            kept[existingSlotIdx] = row;
          }
          continue;
        }
      }
      const nextIdx = kept.length;
      postSlotMap.set(slotKey, nextIdx);
    }

    exactIndexMap.set(exactKey, kept.length);
    kept.push(row);
  }

  return { cleanRows: kept, duplicatesRemoved };
}

interface RawRowCleaningStats {
  rawRowCount: number;
  skippedPreambleRows: number;
  repeatedHeadersRemoved: number;
  summaryRowsRemoved: number;
  blankRowsRemoved: number;
  malformedRowsCount: number;
  invalidDateRowsCount: number;
  anomalousMetricRowsCount: number;
  rowsWithMissingValues: number;
  totalMissingCells: number;
  missingByField: Record<string, number>;
}

function buildDataQualityReport(
  cleanRowCount: number,
  duplicatesRemoved: number,
  stats: RawRowCleaningStats
): DatasetQualityReport {
  const issues: string[] = [];
  if (stats.skippedPreambleRows > 0) {
    issues.push(
      `Skipped ${stats.skippedPreambleRows} export metadata preamble row${stats.skippedPreambleRows === 1 ? '' : 's'} above the column headers.`
    );
  }
  if (duplicatesRemoved > 0) {
    issues.push(
      `Removed ${duplicatesRemoved} duplicate or overlapping post row${duplicatesRemoved === 1 ? '' : 's'} while keeping the most complete record.`
    );
  }
  if (stats.repeatedHeadersRemoved > 0) {
    issues.push(
      `Removed ${stats.repeatedHeadersRemoved} repeated header row${stats.repeatedHeadersRemoved === 1 ? '' : 's'} found inside the table.`
    );
  }
  if (stats.summaryRowsRemoved > 0) {
    issues.push(
      `Excluded ${stats.summaryRowsRemoved} summary/totals/footer row${stats.summaryRowsRemoved === 1 ? '' : 's'} so aggregates are not double-counted.`
    );
  }
  if (stats.blankRowsRemoved > 0) {
    issues.push(
      `Filtered ${stats.blankRowsRemoved} empty or placeholder-only row${stats.blankRowsRemoved === 1 ? '' : 's'}.`
    );
  }
  if (stats.rowsWithMissingValues > 0) {
    const topMissing = Object.entries(stats.missingByField)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([k, count]) => `${k} (${count})`)
      .join(', ');
    issues.push(
      `${stats.rowsWithMissingValues} row${stats.rowsWithMissingValues === 1 ? '' : 's'} contain missing values (${stats.totalMissingCells} empty/N/A cells${topMissing ? `: ${topMissing}` : ''}). Missing exposure rows are excluded from average engagement-rate denominators.`
    );
  }
  if (stats.invalidDateRowsCount > 0) {
    issues.push(
      `${stats.invalidDateRowsCount} row${stats.invalidDateRowsCount === 1 ? '' : 's'} had unparseable or invalid dates and are excluded from chronological trend windows.`
    );
  }
  if (stats.malformedRowsCount > 0) {
    issues.push(
      `${stats.malformedRowsCount} messy row${stats.malformedRowsCount === 1 ? '' : 's'} had shifted columns or non-numeric text inside metric cells (safely sanitized).`
    );
  }
  if (stats.anomalousMetricRowsCount > 0) {
    issues.push(
      `${stats.anomalousMetricRowsCount} row${stats.anomalousMetricRowsCount === 1 ? '' : 's'} showed metric anomalies (negative counts clamped or interactions > recorded reach/views).`
    );
  }

  const excludedRowsCount =
    duplicatesRemoved +
    stats.repeatedHeadersRemoved +
    stats.summaryRowsRemoved +
    stats.blankRowsRemoved;

  const totalDenominator = Math.max(1, stats.rawRowCount, cleanRowCount);
  const messRatio =
    (excludedRowsCount +
      stats.malformedRowsCount * 1.5 +
      stats.invalidDateRowsCount +
      stats.rowsWithMissingValues * 0.6) /
    totalDenominator;
  const qualityScore = Math.max(15, Math.min(100, Math.round(100 - messRatio * 45)));
  const qualityScoreFormula =
    '100 − 45 × ((ExcludedRows + 1.5×Malformed + InvalidDates + 0.6×MissingValueRows) ÷ TotalDataRows)';

  return {
    rawRowCount: stats.rawRowCount,
    cleanRowCount,
    excludedRowsCount,
    duplicatesRemoved,
    repeatedHeadersRemoved: stats.repeatedHeadersRemoved,
    summaryRowsRemoved: stats.summaryRowsRemoved,
    blankRowsRemoved: stats.blankRowsRemoved,
    skippedPreambleRows: stats.skippedPreambleRows,
    malformedRowsCount: stats.malformedRowsCount,
    rowsWithMissingValues: stats.rowsWithMissingValues,
    totalMissingCells: stats.totalMissingCells,
    invalidDateRowsCount: stats.invalidDateRowsCount,
    anomalousMetricRowsCount: stats.anomalousMetricRowsCount,
    missingByField: stats.missingByField,
    qualityScore,
    qualityScoreFormula,
    issues,
  };
}

export function summarizeDataQualityFromRows(
  rows: AnalyticsRow[],
  baseQuality?: DatasetQualityReport
): DatasetQualityReport {
  const missingByField: Record<string, number> = {};
  let rowsWithMissingValues = 0;
  let totalMissingCells = 0;
  let malformedRowsCount = 0;
  let invalidDateRowsCount = 0;

  for (const r of rows) {
    if (r.missingFields && r.missingFields.length > 0) {
      rowsWithMissingValues++;
      totalMissingCells += r.missingFields.length;
      for (const f of r.missingFields) {
        missingByField[f] = (missingByField[f] || 0) + 1;
      }
    }
    if (r.hadMalformedCell) malformedRowsCount++;
    if (r.isSyntheticDate || !/^\d{4}-\d{2}-\d{2}$/.test(r.date)) {
      if (r.presentMetrics?.date) invalidDateRowsCount++;
    }
  }

  const stats: RawRowCleaningStats = {
    rawRowCount: baseQuality?.rawRowCount ?? rows.length,
    skippedPreambleRows: baseQuality?.skippedPreambleRows ?? 0,
    repeatedHeadersRemoved: baseQuality?.repeatedHeadersRemoved ?? 0,
    summaryRowsRemoved: baseQuality?.summaryRowsRemoved ?? 0,
    blankRowsRemoved: baseQuality?.blankRowsRemoved ?? 0,
    malformedRowsCount: Math.max(malformedRowsCount, baseQuality?.malformedRowsCount ?? 0),
    invalidDateRowsCount: Math.max(invalidDateRowsCount, baseQuality?.invalidDateRowsCount ?? 0),
    anomalousMetricRowsCount: baseQuality?.anomalousMetricRowsCount ?? 0,
    rowsWithMissingValues: Math.max(rowsWithMissingValues, baseQuality?.rowsWithMissingValues ?? 0),
    totalMissingCells: Math.max(totalMissingCells, baseQuality?.totalMissingCells ?? 0),
    missingByField:
      Object.keys(missingByField).length > 0
        ? missingByField
        : baseQuality?.missingByField || {},
  };

  return buildDataQualityReport(rows.length, baseQuality?.duplicatesRemoved ?? 0, stats);
}

function finalizeParsedMetadata(
  headers: string[],
  mapping: AnalyticsColumnMapping,
  outcomes: BuiltRowOutcome[],
  rawCleaningStats: Omit<
    RawRowCleaningStats,
    | 'malformedRowsCount'
    | 'invalidDateRowsCount'
    | 'anomalousMetricRowsCount'
    | 'rowsWithMissingValues'
    | 'totalMissingCells'
    | 'missingByField'
  >,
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
  dataQuality: DatasetQualityReport;
} {
  const presentMetrics: Record<string, boolean> = {};
  (Object.keys(DATASET_COLUMN_LABELS) as DatasetColumnKey[]).forEach((key) => {
    const idx = mapping[key];
    presentMetrics[key] = typeof idx === 'number' && idx >= 0 && idx < headers.length;
  });

  const { cleanRows: rows, duplicatesRemoved } = deduplicateAnalyticsRows(
    outcomes.map((o) => o.row)
  );

  // Compute missing/malformed stats over unique parsed outcomes & clean rows
  const missingByField: Record<string, number> = {};
  let rowsWithMissingValues = 0;
  let totalMissingCells = 0;
  let malformedRowsCount = 0;
  let invalidDateRowsCount = 0;
  let anomalousMetricRowsCount = 0;

  for (const r of rows) {
    if (r.missingFields && r.missingFields.length > 0) {
      rowsWithMissingValues++;
      totalMissingCells += r.missingFields.length;
      for (const f of r.missingFields) {
        missingByField[f] = (missingByField[f] || 0) + 1;
      }
    }
    if (r.hadMalformedCell) malformedRowsCount++;
  }
  for (const o of outcomes) {
    if (o.invalidDate) invalidDateRowsCount++;
    if (o.anomalousMetrics > 0) anomalousMetricRowsCount++;
  }

  const dataQuality = buildDataQualityReport(rows.length, duplicatesRemoved, {
    ...rawCleaningStats,
    malformedRowsCount,
    invalidDateRowsCount,
    anomalousMetricRowsCount,
    rowsWithMissingValues,
    totalMissingCells,
    missingByField,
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
  for (const issue of dataQuality.issues.slice(0, 3)) {
    warnings.push(issue);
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
  if (summary.exposureCompatibilityWarning) {
    warnings.push(summary.exposureCompatibilityWarning);
  }

  const resolvedFileId = fileId || `file-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const resolvedFileName = fileName || 'dataset.csv';

  const fileMeta: AnalyticsDatasetFile = {
    id: resolvedFileId,
    fileName: resolvedFileName,
    sizeBytes,
    uploadedAt: new Date().toISOString(),
    rowCount: rows.length,
    duplicatesRemoved,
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
    dataQuality,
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
    dataQuality,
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
  const rawParsed = parseCsvLines(csvText);
  if (rawParsed.length < 2) {
    throw new Error('The CSV file must contain a header row and at least one data row.');
  }
  const headerIdx = findHeaderRowIndex(rawParsed);
  const tableRows = rawParsed.slice(headerIdx);
  if (tableRows.length < 2) {
    throw new Error('The CSV file must contain a header row and at least one data row.');
  }
  const headers = tableRows[0];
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

  const dataRows = tableRows.slice(1);
  let repeatedHeadersRemoved = 0;
  let summaryRowsRemoved = 0;
  let blankRowsRemoved = 0;
  const outcomes: BuiltRowOutcome[] = [];

  dataRows.forEach((cols, index) => {
    if (isAllBlankOrSentinelRow(cols)) {
      blankRowsRemoved++;
      return;
    }
    if (isRepeatedHeaderRow(cols, headers)) {
      repeatedHeadersRemoved++;
      return;
    }
    if (isSummaryOrTotalRow(cols, mapping)) {
      summaryRowsRemoved++;
      return;
    }
    outcomes.push(
      buildRowFromColumns(cols, index, headers.length, mapping, presentMetrics, {
        ...opts,
        defaultPlatform: resolvedDefault,
      })
    );
  });

  if (outcomes.length === 0) {
    throw new Error('No valid data rows remained after removing blank, header, or summary rows.');
  }

  return finalizeParsedMetadata(
    headers,
    mapping,
    outcomes,
    {
      rawRowCount: dataRows.length,
      skippedPreambleRows: headerIdx,
      repeatedHeadersRemoved,
      summaryRowsRemoved,
      blankRowsRemoved,
    },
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
  const rawParsed = parseCsvLines(csvText);
  if (rawParsed.length < 2) {
    throw new Error('The CSV file must contain a header row and at least one data row.');
  }
  const headerIdx = findHeaderRowIndex(rawParsed);
  const tableRows = rawParsed.slice(headerIdx);
  if (tableRows.length < 2) {
    throw new Error('The CSV file must contain a header row and at least one data row.');
  }
  const headers = tableRows[0];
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

  const dataRows = tableRows.slice(1);
  const chunkSize = opts?.chunkSize ?? 400;
  let repeatedHeadersRemoved = 0;
  let summaryRowsRemoved = 0;
  let blankRowsRemoved = 0;
  const outcomes: BuiltRowOutcome[] = [];

  for (let start = 0; start < dataRows.length; start += chunkSize) {
    const end = Math.min(dataRows.length, start + chunkSize);
    for (let i = start; i < end; i++) {
      const cols = dataRows[i];
      if (isAllBlankOrSentinelRow(cols)) {
        blankRowsRemoved++;
        continue;
      }
      if (isRepeatedHeaderRow(cols, headers)) {
        repeatedHeadersRemoved++;
        continue;
      }
      if (isSummaryOrTotalRow(cols, mapping)) {
        summaryRowsRemoved++;
        continue;
      }
      outcomes.push(
        buildRowFromColumns(cols, i, headers.length, mapping, presentMetrics, {
          ...opts,
          defaultPlatform: resolvedDefault,
        })
      );
    }
    if (end < dataRows.length) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }

  if (outcomes.length === 0) {
    throw new Error('No valid data rows remained after removing blank, header, or summary rows.');
  }

  return finalizeParsedMetadata(
    headers,
    mapping,
    outcomes,
    {
      rawRowCount: dataRows.length,
      skippedPreambleRows: headerIdx,
      repeatedHeadersRemoved,
      summaryRowsRemoved,
      blankRowsRemoved,
    },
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
  fileMeta: AnalyticsDatasetFile;
  dataQuality: DatasetQualityReport;
  warnings: string[];
} {
  const { rows, summary, platformBreakdown, formatBreakdown, fileMeta, dataQuality, warnings } =
    parseAnalyticsCsvWithMapping(csvText);
  return { rows, summary, platformBreakdown, formatBreakdown, fileMeta, dataQuality, warnings };
}

export function mergeAnalyticsDatasets(
  inputs: { file: AnalyticsDatasetFile; rows: AnalyticsRow[] }[]
): {
  files: AnalyticsDatasetFile[];
  rows: AnalyticsRow[];
  duplicatesRemoved: number;
  presentMetrics: Record<string, boolean>;
  warnings: string[];
  dataQuality: DatasetQualityReport;
  summary: AnalyticsSummary;
  platformBreakdown: BreakdownMetric[];
  formatBreakdown: BreakdownMetric[];
  combinedName: string;
} {
  const combinedWarnings = new Set<string>();
  const combinedPresentMetrics: Record<string, boolean> = {};
  const allTaggedRows: AnalyticsRow[] = [];

  let intraFileDuplicates = 0;
  let totalRawRowCount = 0;
  let totalRepeatedHeadersRemoved = 0;
  let totalSummaryRowsRemoved = 0;
  let totalBlankRowsRemoved = 0;
  let totalSkippedPreambleRows = 0;
  let totalAnomalousMetricRowsCount = 0;

  for (const { file, rows } of inputs) {
    const dq = file.dataQuality;
    intraFileDuplicates += dq?.duplicatesRemoved ?? file.duplicatesRemoved ?? 0;
    totalRawRowCount += dq?.rawRowCount ?? rows.length;
    totalRepeatedHeadersRemoved += dq?.repeatedHeadersRemoved ?? 0;
    totalSummaryRowsRemoved += dq?.summaryRowsRemoved ?? 0;
    totalBlankRowsRemoved += dq?.blankRowsRemoved ?? 0;
    totalSkippedPreambleRows += dq?.skippedPreambleRows ?? 0;
    totalAnomalousMetricRowsCount += dq?.anomalousMetricRowsCount ?? 0;

    for (const [k, present] of Object.entries(file.presentMetrics || {})) {
      if (present) combinedPresentMetrics[k] = true;
    }
    for (const w of file.warnings || []) {
      combinedWarnings.add(`${file.fileName}: ${w}`);
    }

    for (const row of rows) {
      allTaggedRows.push({
        ...row,
        sourceFileId: row.sourceFileId || file.id,
        sourceFileName: row.sourceFileName || file.fileName,
      });
    }
  }

  const { cleanRows: mergedRows, duplicatesRemoved: crossFileDuplicates } =
    deduplicateAnalyticsRows(allTaggedRows);
  const totalDuplicatesRemoved = intraFileDuplicates + crossFileDuplicates;

  // Sort chronologically ascending when valid ISO dates exist
  mergedRows.sort((a, b) => {
    const tsA = Date.parse(a.date);
    const tsB = Date.parse(b.date);
    if (Number.isFinite(tsA) && Number.isFinite(tsB)) return tsA - tsB;
    return 0;
  });

  const rowsPerFile = new Map<string, number>();
  for (const r of mergedRows) {
    if (r.sourceFileId) {
      rowsPerFile.set(r.sourceFileId, (rowsPerFile.get(r.sourceFileId) || 0) + 1);
    }
  }

  const updatedFiles: AnalyticsDatasetFile[] = inputs.map(({ file, rows }) => {
    const keptForFile = rowsPerFile.get(file.id) ?? rows.length;
    const crossDroppedForFile = Math.max(0, rows.length - keptForFile);
    return {
      ...file,
      rowCount: keptForFile,
      duplicatesRemoved: (file.dataQuality?.duplicatesRemoved ?? file.duplicatesRemoved ?? 0) + crossDroppedForFile,
    };
  });

  const missingByField: Record<string, number> = {};
  let rowsWithMissingValues = 0;
  let totalMissingCells = 0;
  let malformedRowsCount = 0;
  let invalidDateRowsCount = 0;

  for (const r of mergedRows) {
    if (r.missingFields && r.missingFields.length > 0) {
      rowsWithMissingValues++;
      totalMissingCells += r.missingFields.length;
      for (const f of r.missingFields) {
        missingByField[f] = (missingByField[f] || 0) + 1;
      }
    }
    if (r.hadMalformedCell) malformedRowsCount++;
    if (r.isSyntheticDate || (r.presentMetrics?.date && !/^\d{4}-\d{2}-\d{2}$/.test(r.date))) {
      invalidDateRowsCount++;
    }
  }

  const dataQuality = buildDataQualityReport(mergedRows.length, totalDuplicatesRemoved, {
    rawRowCount: Math.max(totalRawRowCount, mergedRows.length + totalDuplicatesRemoved),
    skippedPreambleRows: totalSkippedPreambleRows,
    repeatedHeadersRemoved: totalRepeatedHeadersRemoved,
    summaryRowsRemoved: totalSummaryRowsRemoved,
    blankRowsRemoved: totalBlankRowsRemoved,
    malformedRowsCount,
    invalidDateRowsCount,
    anomalousMetricRowsCount: totalAnomalousMetricRowsCount,
    rowsWithMissingValues,
    totalMissingCells,
    missingByField,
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
    dataQuality,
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
  dataQuality?: DatasetQualityReport;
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

  const extraDq = opts.extraContext?.dataQuality as DatasetQualityReport | undefined;
  const dataQuality = summarizeDataQualityFromRows(rows, extraDq);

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
    dataQuality,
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
  const engEligibleRows = rows.filter(
    (r) => r.reach > 0 || r.views > 0 || (r.impressions ?? 0) > 0
  );
  const engagementCalculable =
    hasAnyExposure && hasAnyInteraction && engEligibleRows.length > 0;

  const avgEngagementRate = engagementCalculable
    ? Number(
        (
          engEligibleRows.reduce((s, r) => s + r.engagementRate, 0) /
          engEligibleRows.length
        ).toFixed(2)
      )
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
