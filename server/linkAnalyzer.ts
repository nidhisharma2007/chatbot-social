import dns from 'dns/promises';
import net from 'net';
import { type IncomingAttachment } from './bloomPrompt.ts';

export type LinkInspectionStatus = 'extracted' | 'partial' | 'blocked' | 'unreachable';

export interface ExtractedLinkData {
  url: string;
  finalUrl: string;
  domain: string;
  platform: string;
  status: LinkInspectionStatus;
  title?: string;
  description?: string;
  author?: string;
  authorUrl?: string;
  siteName?: string;
  thumbnailUrl?: string;
  publishedAt?: string;
  keywords?: string[];
  headings?: string[];
  contentSnippet?: string;
  publicStatsNote?: string;
  extractedVia: 'oembed+html' | 'oembed' | 'html' | 'none';
  notice: string;
  fetchedAt: string;
}

const MAX_HTML_BYTES = 1_500_000;
const MAX_IMAGE_BYTES = 2_500_000;
const FETCH_TIMEOUT_MS = 8_000;
const MAX_REDIRECTS = 4;

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split('.').map((n) => Number(n));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b, c] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24
  if (a === 192 && b === 0 && c === 2) return true; // 192.0.2.0/24 TEST-NET-1
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15
  if (a === 198 && b === 51 && c === 100) return true; // 198.51.100.0/24
  if (a === 203 && b === 0 && c === 113) return true; // 203.0.113.0/24
  if (a >= 224) return true; // multicast & reserved
  return false;
}

function isPrivateOrReservedIp(ipRaw: string): boolean {
  const ip = ipRaw.trim().toLowerCase().split('%')[0];
  const ver = net.isIP(ip);
  if (ver === 4) {
    return isPrivateOrReservedIpv4(ip);
  }
  if (ver === 6) {
    if (ip === '::' || ip === '::1') return true;
    if (ip.startsWith('::ffff:')) {
      const mapped = ip.slice('::ffff:'.length);
      if (net.isIP(mapped) === 4) return isPrivateOrReservedIpv4(mapped);
    }
    // Unique local fc00::/7 (fc.. or fd..)
    if (/^f[cd][0-9a-f]{2}:/i.test(ip) || /^f[cd][0-9a-f]{0,2}$/i.test(ip)) return true;
    // Link-local fe80::/10 (fe80..febf)
    if (/^fe[89ab][0-9a-f]:/i.test(ip)) return true;
    // Multicast ff00::/8
    if (/^ff[0-9a-f]{2}:/i.test(ip)) return true;
    return false;
  }
  return true;
}

function isBlockedHostname(hostname: string): boolean {
  const h = hostname.trim().toLowerCase().replace(/\.+$/, '');
  if (!h) return true;
  if (
    h === 'localhost' ||
    h.endsWith('.localhost') ||
    h.endsWith('.local') ||
    h.endsWith('.internal') ||
    h.endsWith('.localdomain') ||
    h === 'metadata.google.internal' ||
    h === 'metadata'
  ) {
    return true;
  }
  return false;
}

export async function validatePublicHttpUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Invalid URL format.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http:// and https:// URLs are supported.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('URLs containing embedded credentials are not allowed.');
  }

  const hostname = parsed.hostname.replace(/^\[|\]$/g, '');
  if (isBlockedHostname(hostname)) {
    throw new Error('Local or internal hostnames cannot be inspected.');
  }

  if (net.isIP(hostname)) {
    if (isPrivateOrReservedIp(hostname)) {
      throw new Error('Private or reserved IP addresses cannot be inspected.');
    }
    return parsed;
  }

  let records: { address: string; family: number }[];
  try {
    records = await dns.lookup(hostname, { all: true, verbatim: true });
  } catch {
    throw new Error(`Could not resolve domain "${hostname}".`);
  }

  if (!Array.isArray(records) || records.length === 0) {
    throw new Error(`Could not resolve domain "${hostname}".`);
  }

  for (const rec of records) {
    if (isPrivateOrReservedIp(rec.address)) {
      throw new Error('Resolved destination points to a private or restricted network address.');
    }
  }

  return parsed;
}

async function readResponseWithCap(
  res: globalThis.Response,
  maxBytes: number
): Promise<{ buffer: Buffer; truncated: boolean }> {
  const reader = res.body?.getReader();
  if (!reader) {
    const ab = await res.arrayBuffer();
    if (ab.byteLength > maxBytes) {
      return { buffer: Buffer.from(ab.slice(0, maxBytes)), truncated: true };
    }
    return { buffer: Buffer.from(ab), truncated: false };
  }

  const chunks: Uint8Array[] = [];
  let total = 0;
  let truncated = false;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      if (total + value.byteLength > maxBytes) {
        const remaining = maxBytes - total;
        if (remaining > 0) {
          chunks.push(value.subarray(0, remaining));
        }
        truncated = true;
        await reader.cancel().catch(() => {});
        break;
      }
      chunks.push(value);
      total += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }

  return { buffer: Buffer.concat(chunks), truncated };
}

async function safeFetchWithRedirects(
  rawUrl: string,
  options: { accept: string; timeoutMs?: number; signal?: AbortSignal }
): Promise<{ response: globalThis.Response; finalUrl: string }> {
  let currentUrl = rawUrl;
  const timeoutMs = options.timeoutMs ?? FETCH_TIMEOUT_MS;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const validated = await validatePublicHttpUrl(currentUrl);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error('Link inspection timed out')), timeoutMs);
    const abortListener = () => controller.abort(options.signal?.reason);
    options.signal?.addEventListener('abort', abortListener, { once: true });

    try {
      const res = await fetch(validated.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': BROWSER_UA,
          Accept: options.accept,
          'Accept-Language': 'en-US,en;q=0.9',
        },
      });

      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location');
        await res.body?.cancel().catch(() => {});
        if (!location) {
          throw new Error(`Redirect (${res.status}) missing destination.`);
        }
        currentUrl = new URL(location, validated).toString();
        continue;
      }

      return { response: res, finalUrl: validated.toString() };
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', abortListener);
    }
  }

  throw new Error('Too many redirects while inspecting URL.');
}

export function detectPlatformFromUrl(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    const host = u.hostname.toLowerCase().replace(/^www\.|^m\./, '');
    const pathLower = u.pathname.toLowerCase();

    if (host === 'youtu.be' || host.endsWith('youtube.com')) {
      return pathLower.includes('/shorts/') ? 'YouTube Shorts' : 'YouTube';
    }
    if (host.endsWith('instagram.com') || host === 'instagr.am') return 'Instagram';
    if (host.endsWith('tiktok.com')) return 'TikTok';
    if (host.endsWith('linkedin.com') || host === 'lnkd.in') return 'LinkedIn';
    if (host === 'x.com' || host.endsWith('twitter.com') || host === 't.co') return 'X';
    if (host.endsWith('facebook.com') || host === 'fb.watch' || host === 'fb.com') return 'Facebook';
    if (host.endsWith('pinterest.com') || host === 'pin.it') return 'Pinterest';
    if (host.endsWith('threads.net') || host.endsWith('threads.com')) return 'Threads';
    if (host.endsWith('snapchat.com')) return 'Snapchat';
    return 'Website';
  } catch {
    return 'Website';
  }
}

export function extractUrlsFromText(text: string, maxUrls = 3): string[] {
  if (!text || typeof text !== 'string') return [];
  const matches = text.match(/https?:\/\/[^\s<>"'`]+/gi) || [];
  const seen = new Set<string>();
  const out: string[] = [];

  for (const raw of matches) {
    const cleaned = raw.replace(/[.,;:!?)\]}'"]+$/, '');
    try {
      const parsed = new URL(cleaned);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') continue;
      const canonical = parsed.toString();
      if (!seen.has(canonical)) {
        seen.add(canonical);
        out.push(canonical);
        if (out.length >= maxUrls) break;
      }
    } catch {
      // ignore invalid URL token
    }
  }
  return out;
}

function decodeHtmlEntities(input: string): string {
  if (!input) return '';
  return input
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;|&#x27;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#(\d+);/g, (_, num) => {
      const code = Number(num);
      return Number.isFinite(code) && code > 0 && code < 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code < 0x10ffff ? String.fromCodePoint(code) : '';
    });
}

function extractMetaTags(html: string): Record<string, string> {
  const map: Record<string, string> = {};
  const metaRegex = /<meta\s+([^>]*?)>/gi;
  let match: RegExpExecArray | null;
  while ((match = metaRegex.exec(html)) !== null) {
    const attrs = match[1];
    const keyMatch = attrs.match(/(?:property|name|itemprop)\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i);
    const valMatch = attrs.match(/content\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    const key = (keyMatch?.[1] || keyMatch?.[2] || keyMatch?.[3] || '').trim().toLowerCase();
    const val = decodeHtmlEntities((valMatch?.[1] ?? valMatch?.[2] ?? valMatch?.[3] ?? '').trim());
    if (key && val && !map[key]) {
      map[key] = val;
    }
  }
  return map;
}

function extractTagTexts(html: string, tag: 'h1' | 'h2', limit = 6): string[] {
  const re = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'gi');
  const results: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null && results.length < limit) {
    const text = decodeHtmlEntities(m[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
    if (text && text.length > 2 && !results.includes(text)) {
      results.push(text.slice(0, 180));
    }
  }
  return results;
}

function extractJsonLdSignals(html: string): {
  title?: string;
  description?: string;
  author?: string;
  authorUrl?: string;
  publishedAt?: string;
  thumbnailUrl?: string;
  keywords?: string[];
  publicStatsNote?: string;
} {
  const ldRegex = /<script[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  const out: {
    title?: string;
    description?: string;
    author?: string;
    authorUrl?: string;
    publishedAt?: string;
    thumbnailUrl?: string;
    keywords?: string[];
    publicStatsNote?: string;
  } = {};

  const statsParts: string[] = [];
  const visitNode = (node: unknown) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const item of node) visitNode(item);
      return;
    }
    const obj = node as Record<string, unknown>;
    if (Array.isArray(obj['@graph'])) {
      visitNode(obj['@graph']);
    }

    if (!out.title && typeof obj.headline === 'string') out.title = decodeHtmlEntities(obj.headline).trim();
    if (!out.title && typeof obj.name === 'string') out.title = decodeHtmlEntities(obj.name).trim();
    if (!out.description && typeof obj.description === 'string') {
      out.description = decodeHtmlEntities(obj.description).trim();
    }
    if (!out.publishedAt && typeof obj.datePublished === 'string') {
      out.publishedAt = obj.datePublished.trim();
    } else if (!out.publishedAt && typeof obj.uploadDate === 'string') {
      out.publishedAt = obj.uploadDate.trim();
    }

    if (!out.thumbnailUrl) {
      if (typeof obj.thumbnailUrl === 'string') out.thumbnailUrl = obj.thumbnailUrl;
      else if (Array.isArray(obj.thumbnailUrl) && typeof obj.thumbnailUrl[0] === 'string') {
        out.thumbnailUrl = obj.thumbnailUrl[0];
      } else if (typeof obj.image === 'string') {
        out.thumbnailUrl = obj.image;
      } else if (
        obj.image &&
        typeof obj.image === 'object' &&
        !Array.isArray(obj.image) &&
        typeof (obj.image as Record<string, unknown>).url === 'string'
      ) {
        out.thumbnailUrl = String((obj.image as Record<string, unknown>).url);
      }
    }

    if (!out.author && obj.author) {
      const a = Array.isArray(obj.author) ? obj.author[0] : obj.author;
      if (typeof a === 'string') out.author = decodeHtmlEntities(a).trim();
      else if (a && typeof a === 'object') {
        const ao = a as Record<string, unknown>;
        if (typeof ao.name === 'string') out.author = decodeHtmlEntities(ao.name).trim();
        if (typeof ao.url === 'string') out.authorUrl = ao.url.trim();
      }
    }

    if (!out.keywords && obj.keywords) {
      if (Array.isArray(obj.keywords)) {
        out.keywords = obj.keywords.map((k) => String(k).trim()).filter(Boolean).slice(0, 12);
      } else if (typeof obj.keywords === 'string') {
        out.keywords = obj.keywords
          .split(',')
          .map((k) => k.trim())
          .filter(Boolean)
          .slice(0, 12);
      }
    }

    if (Array.isArray(obj.interactionStatistic)) {
      for (const stat of obj.interactionStatistic.slice(0, 4)) {
        if (!stat || typeof stat !== 'object') continue;
        const so = stat as Record<string, unknown>;
        const count = so.userInteractionCount;
        const typeRaw =
          typeof so.interactionType === 'string'
            ? so.interactionType
            : so.interactionType && typeof so.interactionType === 'object'
            ? String((so.interactionType as Record<string, unknown>)['@type'] || '')
            : '';
        const cleanType = typeRaw.replace(/^https?:\/\/schema\.org\//i, '');
        if ((typeof count === 'number' || typeof count === 'string') && cleanType) {
          statsParts.push(`${cleanType}: ${count}`);
        }
      }
    }
  };

  let m: RegExpExecArray | null;
  while ((m = ldRegex.exec(html)) !== null) {
    try {
      const parsed = JSON.parse(m[1].trim());
      visitNode(parsed);
    } catch {
      // ignore malformed JSON-LD block
    }
  }

  if (statsParts.length > 0) {
    out.publicStatsNote = `Public JSON-LD stats: ${statsParts.join(', ')}`;
  }
  return out;
}

function extractVisibleText(html: string, maxChars = 2800): string {
  const cleaned = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<\/(p|div|li|h1|h2|h3|h4|blockquote|article|section|tr)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');

  const lines = decodeHtmlEntities(cleaned)
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l) => l.length > 20);

  const joined = lines.join('\n').trim();
  return joined.slice(0, maxChars);
}

function detectLoginOrBotWall(platform: string, title: string, visibleText: string): boolean {
  const combined = `${title}\n${visibleText}`.toLowerCase();
  if (
    /just a moment|attention required|verify you are human|captcha|enable javascript and cookies|access denied|403 forbidden/.test(
      combined
    )
  ) {
    return true;
  }
  if (platform === 'Instagram' && (/log in to instagram|login • instagram|create an account or log in to instagram/.test(combined) || title.trim().toLowerCase() === 'instagram')) {
    return true;
  }
  if (platform === 'LinkedIn' && /sign in \| linkedin|join linkedin|authwall/.test(combined)) {
    return true;
  }
  if (platform === 'Facebook' && /log in or sign up to view|you must log in to continue/.test(combined)) {
    return true;
  }
  if (platform === 'X' && /x\.com|javascript is not available|log in to x/.test(combined) && visibleText.length < 180) {
    return true;
  }
  return false;
}

async function tryFetchOembed(
  url: string,
  platform: string,
  signal?: AbortSignal
): Promise<Partial<ExtractedLinkData> | null> {
  let oembedEndpoint = '';
  if (platform === 'YouTube' || platform === 'YouTube Shorts') {
    oembedEndpoint = `https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`;
  } else if (platform === 'TikTok') {
    oembedEndpoint = `https://www.tiktok.com/oembed?url=${encodeURIComponent(url)}`;
  } else {
    return null;
  }

  try {
    const { response } = await safeFetchWithRedirects(oembedEndpoint, {
      accept: 'application/json',
      timeoutMs: 5000,
      signal,
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      return null;
    }
    const { buffer } = await readResponseWithCap(response, 200_000);
    const json = JSON.parse(buffer.toString('utf8')) as Record<string, unknown>;
    return {
      title: typeof json.title === 'string' ? json.title.trim() : undefined,
      author: typeof json.author_name === 'string' ? json.author_name.trim() : undefined,
      authorUrl: typeof json.author_url === 'string' ? json.author_url.trim() : undefined,
      siteName: typeof json.provider_name === 'string' ? json.provider_name.trim() : undefined,
      thumbnailUrl: typeof json.thumbnail_url === 'string' ? json.thumbnail_url.trim() : undefined,
    };
  } catch {
    return null;
  }
}

export async function inspectPublicUrl(
  rawUrl: string,
  signal?: AbortSignal
): Promise<ExtractedLinkData> {
  const fetchedAt = new Date().toISOString();
  const initialPlatform = detectPlatformFromUrl(rawUrl);

  let validatedUrl: URL;
  try {
    validatedUrl = await validatePublicHttpUrl(rawUrl);
  } catch (err) {
    return {
      url: rawUrl,
      finalUrl: rawUrl,
      domain: '',
      platform: initialPlatform,
      status: 'unreachable',
      extractedVia: 'none',
      notice: err instanceof Error ? err.message : 'Invalid or restricted URL.',
      fetchedAt,
    };
  }

  const normalizedUrl = validatedUrl.toString();
  const domain = validatedUrl.hostname.replace(/^www\./, '');

  const oembedPromise = tryFetchOembed(normalizedUrl, initialPlatform, signal);

  let htmlData: {
    finalUrl: string;
    httpStatus: number;
    title?: string;
    description?: string;
    author?: string;
    authorUrl?: string;
    siteName?: string;
    thumbnailUrl?: string;
    publishedAt?: string;
    keywords?: string[];
    headings?: string[];
    contentSnippet?: string;
    publicStatsNote?: string;
    loginWall: boolean;
  } | null = null;
  let fetchErrorMsg = '';

  try {
    const { response, finalUrl } = await safeFetchWithRedirects(normalizedUrl, {
      accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      timeoutMs: FETCH_TIMEOUT_MS,
      signal,
    });

    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      fetchErrorMsg = `Destination returned HTTP ${response.status}.`;
      htmlData = {
        finalUrl,
        httpStatus: response.status,
        loginWall: response.status === 401 || response.status === 403,
      };
    } else if (
      contentType.includes('text/html') ||
      contentType.includes('application/xhtml') ||
      contentType.includes('text/plain') ||
      !contentType
    ) {
      const { buffer } = await readResponseWithCap(response, MAX_HTML_BYTES);
      const html = buffer.toString('utf8');
      const metas = extractMetaTags(html);
      const ld = extractJsonLdSignals(html);
      const rawTitleTag = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '';
      const pageTitle = decodeHtmlEntities(rawTitleTag.replace(/\s+/g, ' ').trim());

      const title = metas['og:title'] || metas['twitter:title'] || ld.title || pageTitle || undefined;
      const description =
        metas['og:description'] ||
        metas['twitter:description'] ||
        metas['description'] ||
        ld.description ||
        undefined;
      const author = metas['author'] || ld.author || undefined;
      const siteName = metas['og:site_name'] || undefined;
      const rawThumb = metas['og:image'] || metas['twitter:image'] || ld.thumbnailUrl;
      let thumbnailUrl: string | undefined;
      if (rawThumb) {
        try {
          const resolvedThumb = new URL(rawThumb, finalUrl);
          if (resolvedThumb.protocol === 'http:' || resolvedThumb.protocol === 'https:') {
            thumbnailUrl = resolvedThumb.toString();
          }
        } catch {
          thumbnailUrl = undefined;
        }
      }

      const publishedAt =
        metas['article:published_time'] || metas['og:updated_time'] || ld.publishedAt || undefined;
      const metaKeywords = metas['keywords']
        ? metas['keywords']
            .split(',')
            .map((k) => k.trim())
            .filter(Boolean)
            .slice(0, 12)
        : undefined;
      const keywords = metaKeywords || ld.keywords;
      const headings = [...extractTagTexts(html, 'h1', 3), ...extractTagTexts(html, 'h2', 4)].slice(0, 6);
      const visibleText = extractVisibleText(html, 2600);
      const loginWall = detectLoginOrBotWall(detectPlatformFromUrl(finalUrl), title || '', visibleText);

      htmlData = {
        finalUrl,
        httpStatus: response.status,
        title,
        description,
        author,
        authorUrl: ld.authorUrl,
        siteName,
        thumbnailUrl,
        publishedAt,
        keywords,
        headings,
        contentSnippet: loginWall ? undefined : visibleText || undefined,
        publicStatsNote: ld.publicStatsNote,
        loginWall,
      };
    } else {
      await response.body?.cancel().catch(() => {});
      fetchErrorMsg = `Unsupported content type (${contentType}).`;
    }
  } catch (err) {
    fetchErrorMsg = err instanceof Error ? err.message : 'Unable to fetch URL.';
  }

  const oembed = await oembedPromise;
  const finalUrl = htmlData?.finalUrl || normalizedUrl;
  const platform = detectPlatformFromUrl(finalUrl);
  const finalDomain = (() => {
    try {
      return new URL(finalUrl).hostname.replace(/^www\./, '');
    } catch {
      return domain;
    }
  })();

  const title = oembed?.title || htmlData?.title;
  const description = htmlData?.description;
  const author = oembed?.author || htmlData?.author;
  const authorUrl = oembed?.authorUrl || htmlData?.authorUrl;
  const siteName = oembed?.siteName || htmlData?.siteName;
  const thumbnailUrl = oembed?.thumbnailUrl || htmlData?.thumbnailUrl;
  const contentSnippet = htmlData?.contentSnippet;

  const hasCoreMetadata = Boolean(title || description || contentSnippet || author);
  const usedOembed = Boolean(oembed && (oembed.title || oembed.author || oembed.thumbnailUrl));
  const usedHtml = Boolean(
    htmlData && (htmlData.title || htmlData.description || htmlData.contentSnippet)
  );
  const extractedVia: ExtractedLinkData['extractedVia'] =
    usedOembed && usedHtml ? 'oembed+html' : usedOembed ? 'oembed' : usedHtml ? 'html' : 'none';

  let status: LinkInspectionStatus;
  let notice: string;

  if (!hasCoreMetadata && !thumbnailUrl) {
    status = htmlData?.loginWall ? 'blocked' : 'unreachable';
    notice = htmlData?.loginWall
      ? `${platform} blocked automated access behind a login or bot wall. Attach a screenshot or paste the caption/script for full analysis.`
      : fetchErrorMsg || `Could not extract readable public metadata from ${finalDomain}.`;
  } else if (htmlData?.loginWall || (platform !== 'Website' && platform !== 'YouTube' && platform !== 'YouTube Shorts' && !contentSnippet && !description)) {
    status = 'partial';
    notice = usedOembed
      ? `Extracted public ${platform} oEmbed details (title/creator/thumbnail). Private engagement metrics or full comments are not publicly accessible.`
      : `${platform} limited full page access (login wall or dynamic rendering). Extracted available public metadata only.`;
  } else {
    status = 'extracted';
    notice = `Extracted public ${platform === 'Website' ? 'page' : platform} metadata${thumbnailUrl ? ' and preview image' : ''}. Private account analytics (impressions, retention, CTR) are not exposed on public links.`;
  }

  return {
    url: normalizedUrl,
    finalUrl,
    domain: finalDomain,
    platform,
    status,
    ...(title ? { title: title.slice(0, 300) } : {}),
    ...(description ? { description: description.slice(0, 1200) } : {}),
    ...(author ? { author: author.slice(0, 160) } : {}),
    ...(authorUrl ? { authorUrl } : {}),
    ...(siteName ? { siteName: siteName.slice(0, 120) } : {}),
    ...(thumbnailUrl ? { thumbnailUrl } : {}),
    ...(htmlData?.publishedAt ? { publishedAt: htmlData.publishedAt } : {}),
    ...(htmlData?.keywords && htmlData.keywords.length > 0 ? { keywords: htmlData.keywords } : {}),
    ...(htmlData?.headings && htmlData.headings.length > 0 ? { headings: htmlData.headings } : {}),
    ...(contentSnippet ? { contentSnippet: contentSnippet.slice(0, 2600) } : {}),
    ...(htmlData?.publicStatsNote ? { publicStatsNote: htmlData.publicStatsNote } : {}),
    extractedVia,
    notice,
    fetchedAt,
  };
}

export async function inspectMultipleUrls(
  urls: string[],
  signal?: AbortSignal
): Promise<ExtractedLinkData[]> {
  const unique = Array.from(new Set(urls.map((u) => u.trim()).filter(Boolean))).slice(0, 3);
  if (unique.length === 0) return [];
  return Promise.all(unique.map((u) => inspectPublicUrl(u, signal)));
}

export async function fetchSafeImageAsAttachment(
  imageUrl: string,
  signal?: AbortSignal
): Promise<IncomingAttachment | null> {
  if (!imageUrl) return null;
  try {
    const { response } = await safeFetchWithRedirects(imageUrl, {
      accept: 'image/png,image/jpeg,image/webp,image/gif,*/*;q=0.5',
      timeoutMs: 6000,
      signal,
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      return null;
    }
    const contentType = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif'].includes(contentType)) {
      await response.body?.cancel().catch(() => {});
      return null;
    }
    const { buffer, truncated } = await readResponseWithCap(response, MAX_IMAGE_BYTES);
    if (truncated || buffer.byteLength === 0) return null;
    const mimeType = contentType === 'image/jpg' ? 'image/jpeg' : contentType;
    return {
      name: 'linked-preview.jpg',
      mimeType,
      kind: 'image',
      base64Data: buffer.toString('base64'),
    };
  } catch {
    return null;
  }
}

export function formatExtractedLinksForPrompt(links: ExtractedLinkData[]): string {
  if (!Array.isArray(links) || links.length === 0) return '';
  const blocks = links.map((link, idx) => {
    const lines = [
      `LINK ${idx + 1}: ${link.url} (Platform: ${link.platform}, Status: ${link.status}, Via: ${link.extractedVia})`,
      `Notice: ${link.notice}`,
    ];
    if (link.title) lines.push(`- Title / Headline: ${link.title}`);
    if (link.author) lines.push(`- Creator / Author: ${link.author}${link.authorUrl ? ` (${link.authorUrl})` : ''}`);
    if (link.siteName) lines.push(`- Site / Provider: ${link.siteName}`);
    if (link.publishedAt) lines.push(`- Published Date: ${link.publishedAt}`);
    if (link.description) lines.push(`- Description / Caption Snippet: ${link.description}`);
    if (link.keywords && link.keywords.length > 0) lines.push(`- Public Keywords / Tags: ${link.keywords.join(', ')}`);
    if (link.headings && link.headings.length > 0) lines.push(`- Page Headings: ${link.headings.join(' | ')}`);
    if (link.publicStatsNote) lines.push(`- ${link.publicStatsNote}`);
    if (link.contentSnippet) lines.push(`- Extracted Page Text Excerpt:\n${link.contentSnippet.slice(0, 1800)}`);
    if (link.thumbnailUrl) lines.push(`- Public Preview Image URL: ${link.thumbnailUrl}`);
    return lines.join('\n');
  });

  return `\nSERVER-INSPECTED URL CONTEXT (Verified content fetched from the user's link(s)):
${blocks.join('\n\n')}

HONESTY RULE FOR LINK ANALYSIS:
- Analyze ONLY the verified title, creator, caption/description, extracted text, and preview image (if attached) retrieved above.
- If Status is "partial" or "blocked" because the platform imposed a login/bot wall, explicitly tell the user what could and could NOT be accessed from the link and invite them to paste the caption/script or upload a screenshot/CSV for missing private details. NEVER fabricate hidden captions or private post metrics.\n`;
}
