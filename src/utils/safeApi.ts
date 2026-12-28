import { FallbackCandidate } from '../types/bloom';

export class SafeApiError extends Error {
  status: number;
  code?: string;
  retryAfterSec?: number;
  attemptedModels?: string[];
  canRetry: boolean;
  fallbackCandidates: FallbackCandidate[];

  constructor(
    message: string,
    opts: {
      status?: number;
      code?: string;
      retryAfterSec?: number;
      attemptedModels?: string[];
      canRetry?: boolean;
      fallbackCandidates?: FallbackCandidate[];
    } = {}
  ) {
    super(message);
    this.status = opts.status ?? 500;
    this.code = opts.code;
    this.retryAfterSec = opts.retryAfterSec;
    this.attemptedModels = opts.attemptedModels;
    this.canRetry =
      typeof opts.canRetry === 'boolean'
        ? opts.canRetry
        : opts.code !== 'AUTH_INVALID' &&
          opts.code !== 'QUOTA_EXHAUSTED' &&
          opts.code !== 'NOT_CONFIGURED';
    this.fallbackCandidates = Array.isArray(opts.fallbackCandidates) ? opts.fallbackCandidates : [];
  }
}

export function safeJsonParse<T = unknown>(
  rawText: string
): { ok: true; data: T } | { ok: false; error: string } {
  const cleaned = String(rawText || '').replace(/^\uFEFF/, '').trim();
  if (!cleaned) {
    return { ok: false, error: 'Empty response body.' };
  }
  if (cleaned.startsWith('<')) {
    return { ok: false, error: 'Server returned HTML instead of JSON.' };
  }
  try {
    return { ok: true, data: JSON.parse(cleaned) as T };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Invalid JSON format.',
    };
  }
}

export async function readResponseError(
  res: Response,
  fallbackMessage: string
): Promise<SafeApiError> {
  let rawText = '';
  try {
    rawText = await res.text();
  } catch {
    return new SafeApiError(fallbackMessage, { status: res.status });
  }

  const parsed = safeJsonParse<Record<string, unknown>>(rawText);
  if (parsed.ok && parsed.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data)) {
    const errMsg =
      typeof parsed.data.error === 'string' && parsed.data.error.trim()
        ? parsed.data.error
        : typeof parsed.data.message === 'string' && parsed.data.message.trim()
        ? parsed.data.message
        : fallbackMessage;

    return new SafeApiError(errMsg, {
      status: res.status,
      code: typeof parsed.data.code === 'string' ? parsed.data.code : undefined,
      retryAfterSec: typeof parsed.data.retryAfterSec === 'number' ? parsed.data.retryAfterSec : undefined,
      attemptedModels: Array.isArray(parsed.data.attemptedModels)
        ? (parsed.data.attemptedModels as string[])
        : undefined,
      canRetry: typeof parsed.data.canRetry === 'boolean' ? parsed.data.canRetry : undefined,
      fallbackCandidates: Array.isArray(parsed.data.fallbackCandidates)
        ? (parsed.data.fallbackCandidates as FallbackCandidate[])
        : [],
    });
  }

  if (rawText.trim().startsWith('<')) {
    return new SafeApiError(
      `Server returned an HTML error page (HTTP ${res.status}).`,
      { status: res.status }
    );
  }

  return new SafeApiError(
    rawText.trim().slice(0, 220) || `${fallbackMessage} (HTTP ${res.status})`,
    { status: res.status }
  );
}

export async function safeFetchJson<T = Record<string, unknown>>(
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  fallbackErrorMessage = 'Request failed.'
): Promise<T> {
  const res = await fetch(input, init);
  const rawText = await res.text();
  const parsed = safeJsonParse<
    T & {
      error?: unknown;
      message?: unknown;
      code?: unknown;
      retryAfterSec?: unknown;
      attemptedModels?: unknown;
      canRetry?: unknown;
      fallbackCandidates?: unknown;
    }
  >(rawText);

  if (!res.ok) {
    if (parsed.ok && parsed.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data)) {
      const msg =
        typeof parsed.data.error === 'string' && parsed.data.error.trim()
          ? parsed.data.error
          : typeof parsed.data.message === 'string' && parsed.data.message.trim()
          ? parsed.data.message
          : fallbackErrorMessage;
      throw new SafeApiError(msg, {
        status: res.status,
        code: typeof parsed.data.code === 'string' ? parsed.data.code : undefined,
        retryAfterSec: typeof parsed.data.retryAfterSec === 'number' ? parsed.data.retryAfterSec : undefined,
        attemptedModels: Array.isArray(parsed.data.attemptedModels)
          ? (parsed.data.attemptedModels as string[])
          : undefined,
        canRetry: typeof parsed.data.canRetry === 'boolean' ? parsed.data.canRetry : undefined,
        fallbackCandidates: Array.isArray(parsed.data.fallbackCandidates)
          ? (parsed.data.fallbackCandidates as FallbackCandidate[])
          : [],
      });
    }

    if (rawText.trim().startsWith('<')) {
      throw new SafeApiError(
        `Server returned an HTML error page (HTTP ${res.status}). Please retry.`,
        { status: res.status }
      );
    }

    throw new SafeApiError(
      rawText.trim().slice(0, 220) || `${fallbackErrorMessage} (HTTP ${res.status})`,
      { status: res.status }
    );
  }

  if (!parsed.ok) {
    throw new SafeApiError(`Invalid JSON received from server: ${parsed.error}`, {
      status: 502,
      code: 'INVALID_JSON',
    });
  }

  return parsed.data;
}

export interface SseExtractionResult {
  events: Record<string, unknown>[];
  remainder: string;
  parseErrors: string[];
}

export function extractSseEvents(buffer: string): SseExtractionResult {
  const parts = buffer.split(/\r?\n\r?\n/);
  const remainder = parts.pop() || '';
  const events: Record<string, unknown>[] = [];
  const parseErrors: string[] = [];

  for (const block of parts) {
    const lines = block.split(/\r?\n/);
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || line.startsWith(':') || !line.startsWith('data:')) continue;
      const payloadStr = line.slice(5).trim();
      if (!payloadStr || payloadStr === '[DONE]') continue;
      const parsed = safeJsonParse<Record<string, unknown>>(payloadStr);
      if (parsed.ok && parsed.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data)) {
        events.push(parsed.data);
      } else if (!parsed.ok) {
        parseErrors.push(parsed.error);
      }
    }
  }

  return { events, remainder, parseErrors };
}
