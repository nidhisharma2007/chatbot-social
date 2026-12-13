import crypto from 'crypto';
import { GoogleGenAI, ThinkingLevel, type Part, type Schema } from '@google/genai';
import {
  type AiProviderId,
  type CustomAiProviderId,
  type CustomProviderApiFormat,
  type CustomProviderRecord,
  getCustomProvider,
  getProviderKey,
  getProviderVaultMeta,
  getServerGeminiKey,
  isCustomProviderId,
  isManagedKeyProvider,
  listCustomProviders,
  type ManagedKeyProviderId,
  redactSecrets,
  updateProviderTestResult,
} from './aiVault.ts';
import { BLOOM_MASTER_SYSTEM_PROMPT, type IncomingAttachment } from './bloomPrompt.ts';

export type ModelTier = 'default' | 'free' | 'free-tier' | 'paid';
export type FallbackMode = 'ask' | 'auto_free' | 'off';

export interface AiModelInfo {
  id: string;
  name: string;
  tier: ModelTier;
  isPaid: boolean;
  speedHint: 'ultra-fast' | 'fast' | 'balanced' | 'reasoning';
  supportsVision: boolean;
  supportsJson: boolean;
  supportsSearchGrounding?: boolean;
  contextLength?: number;
  note?: string;
}

export interface ProviderSummary {
  id: AiProviderId;
  name: string;
  description: string;
  requiresKey: boolean;
  keyConfigured: boolean;
  maskedKey: string;
  status: 'connected' | 'unconfigured' | 'unavailable';
  statusReason: string;
  supportsDynamicModels: boolean;
  allowCustomModelId?: boolean;
  isCustom?: boolean;
  apiFormat?: CustomProviderApiFormat;
  baseUrl?: string;
  defaultModelId: string;
  lastTestedAt?: string;
  lastTestOk?: boolean;
  models: AiModelInfo[];
}

export interface AiSelectionConfig {
  providerId: AiProviderId;
  modelId: string;
  fallbackMode: FallbackMode;
}

export interface FallbackCandidate {
  providerId: AiProviderId;
  providerName: string;
  modelId: string;
  modelName: string;
  tier: ModelTier;
}

export class AiProviderError extends Error {
  statusCode: number;
  code:
    | 'AUTH_INVALID'
    | 'RATE_LIMIT'
    | 'QUOTA_EXHAUSTED'
    | 'UNAVAILABLE'
    | 'TIMEOUT'
    | 'UNSUPPORTED_CAPABILITY'
    | 'NOT_CONFIGURED'
    | 'UPSTREAM_ERROR';
  retryable: boolean;
  retryAfterMs?: number;

  constructor(
    message: string,
    opts: {
      statusCode: number;
      code: AiProviderError['code'];
      retryable: boolean;
      retryAfterMs?: number;
    }
  ) {
    super(redactSecrets(message));
    this.statusCode = opts.statusCode;
    this.code = opts.code;
    this.retryable = opts.retryable;
    if (typeof opts.retryAfterMs === 'number' && opts.retryAfterMs > 0) {
      this.retryAfterMs = opts.retryAfterMs;
    }
  }
}

// ---------------------------------------------------------------------------
// Cached Gemini Clients (eliminates repeated SDK initialization overhead)
// ---------------------------------------------------------------------------
const geminiClientCache = new Map<string, GoogleGenAI>();

export function getCachedGeminiClient(apiKey: string, baseUrl?: string): GoogleGenAI {
  const cleanBase =
    baseUrl &&
    baseUrl !== 'https://generativelanguage.googleapis.com'
      ? baseUrl.replace(/\/+$/, '')
      : '';
  const hash = crypto.createHash('sha256').update(`${apiKey}::${cleanBase}`).digest('hex');
  const existing = geminiClientCache.get(hash);
  if (existing) return existing;

  const client = new GoogleGenAI({
    apiKey,
    httpOptions: {
      ...(cleanBase ? { baseUrl: cleanBase } : {}),
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
  if (geminiClientCache.size > 16) {
    const oldestKey = geminiClientCache.keys().next().value;
    if (oldestKey) geminiClientCache.delete(oldestKey);
  }
  geminiClientCache.set(hash, client);
  return client;
}

// ---------------------------------------------------------------------------
// Static & Dynamic Model Catalogs
// ---------------------------------------------------------------------------
export const GEMINI_DEFAULT_MODELS: AiModelInfo[] = [
  {
    id: 'gemini-4-hydrogen',
    name: 'Gemini 4 Hydrogen',
    tier: 'default',
    isPaid: false,
    speedHint: 'balanced',
    supportsVision: true,
    supportsJson: true,
    supportsSearchGrounding: true,
    contextLength: 1000000,
    note: 'Default BLOOM multimodal strategist & structured analyzer',
  },
  {
    id: 'gemini-3.5-flash-lite',
    name: 'Gemini 3.5 Flash Lite',
    tier: 'free-tier',
    isPaid: false,
    speedHint: 'ultra-fast',
    supportsVision: true,
    supportsJson: true,
    supportsSearchGrounding: true,
    contextLength: 1000000,
    note: 'Fastest Gemini chat streaming with minimal thinking latency',
  },
];

export const GEMINI_CUSTOM_MODELS: AiModelInfo[] = [
  ...GEMINI_DEFAULT_MODELS,
  {
    id: 'gemini-4-neon',
    name: 'Gemini 4 Neon',
    tier: 'paid',
    isPaid: true,
    speedHint: 'reasoning',
    supportsVision: true,
    supportsJson: true,
    supportsSearchGrounding: true,
    contextLength: 1000000,
    note: 'Requires billing-enabled personal Gemini key',
  },
  {
    id: 'gemini-4-carbon',
    name: 'Gemini 4 Carbon',
    tier: 'paid',
    isPaid: true,
    speedHint: 'reasoning',
    supportsVision: true,
    supportsJson: true,
    supportsSearchGrounding: true,
    contextLength: 1000000,
    note: 'Deep reasoning model — requires paid Gemini key',
  },
];

const CURATED_OPENROUTER_FREE_DEFAULTS: AiModelInfo[] = [
  {
    id: 'openrouter/free',
    name: 'OpenRouter Free Auto-Router',
    tier: 'free',
    isPaid: false,
    speedHint: 'fast',
    supportsVision: true,
    supportsJson: true,
    contextLength: 128000,
    note: 'Dynamically selects an active $0/$0 OpenRouter model matching your request',
  },
];

const CURATED_GROQ_DEFAULTS: AiModelInfo[] = [
  {
    id: 'llama-3.3-70b-versatile',
    name: 'Llama 3.3 70B Versatile',
    tier: 'free-tier',
    isPaid: false,
    speedHint: 'ultra-fast',
    supportsVision: false,
    supportsJson: true,
    contextLength: 131072,
    note: 'Free developer tier (subject to Groq RPM/TPM limits)',
  },
  {
    id: 'llama-3.1-8b-instant',
    name: 'Llama 3.1 8B Instant',
    tier: 'free-tier',
    isPaid: false,
    speedHint: 'ultra-fast',
    supportsVision: false,
    supportsJson: true,
    contextLength: 131072,
    note: 'Instant LPU text generation on free developer tier',
  },
];

const CURATED_CEREBRAS_DEFAULTS: AiModelInfo[] = [
  {
    id: 'llama3.1-8b',
    name: 'Llama 3.1 8B',
    tier: 'free-tier',
    isPaid: false,
    speedHint: 'ultra-fast',
    supportsVision: false,
    supportsJson: true,
    contextLength: 65536,
    note: 'Shared free developer tier on Cerebras CS-3',
  },
  {
    id: 'gpt-oss-120b',
    name: 'GPT OSS 120B',
    tier: 'free-tier',
    isPaid: false,
    speedHint: 'ultra-fast',
    supportsVision: false,
    supportsJson: true,
    contextLength: 65536,
    note: 'Shared free developer tier (subject to RPM/TPM caps)',
  },
];

interface CachedModelList {
  fetchedAt: number;
  models: AiModelInfo[];
}

const dynamicModelCache = new Map<AiProviderId, CachedModelList>();
const MODEL_CACHE_TTL_MS = 5 * 60 * 1000;

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = 12000,
  externalSignal?: AbortSignal
): Promise<globalThis.Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('Request timed out')), timeoutMs);

  const onExternalAbort = () => controller.abort(externalSignal?.reason);
  if (externalSignal) {
    if (externalSignal.aborted) {
      clearTimeout(timer);
      controller.abort(externalSignal.reason);
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

function extractUpstreamErrorMessage(rawText: string): string {
  const trimmed = rawText.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('<')) {
    return 'Upstream service returned an HTML error page instead of JSON.';
  }
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed) as {
        error?: { message?: string; status?: string } | string;
        message?: string;
        detail?: string;
      };
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        if (typeof parsed.error === 'string' && parsed.error.trim()) {
          return parsed.error.trim();
        }
        if (parsed.error && typeof parsed.error === 'object' && typeof parsed.error.message === 'string') {
          return parsed.error.message.trim();
        }
        if (typeof parsed.message === 'string' && parsed.message.trim()) {
          return parsed.message.trim();
        }
        if (typeof parsed.detail === 'string' && parsed.detail.trim()) {
          return parsed.detail.trim();
        }
      }
    } catch {
      // Fall back to clean string slice below
    }
  }
  return trimmed;
}

function parseRetryAfterMs(headerVal: string | null | undefined): number | undefined {
  if (!headerVal) return undefined;
  const trimmed = headerVal.trim();
  if (!trimmed) return undefined;
  const seconds = Number(trimmed);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(Math.round(seconds * 1000), 12000);
  }
  const dateMs = Date.parse(trimmed);
  if (!Number.isNaN(dateMs)) {
    const delta = dateMs - Date.now();
    if (delta > 0) return Math.min(delta, 12000);
  }
  return undefined;
}

function classifyHttpError(
  status: number,
  rawText: string,
  providerLabel: string,
  keysToRedact: string[] = [],
  retryAfterMs?: number
): AiProviderError {
  const extracted = extractUpstreamErrorMessage(rawText);
  const cleanText = redactSecrets(extracted || rawText, keysToRedact);
  const lower = cleanText.toLowerCase();

  if (status === 401 || status === 403 || lower.includes('api_key_invalid') || lower.includes('invalid api key') || lower.includes('unauthorized') || lower.includes('expired')) {
    return new AiProviderError(
      `${providerLabel} API key was rejected or lacks permission. Please verify the key in AI Providers.`,
      { statusCode: 401, code: 'AUTH_INVALID', retryable: false }
    );
  }
  if (
    lower.includes('insufficient_quota') ||
    lower.includes('billing') ||
    lower.includes('credit balance') ||
    lower.includes('exceeded your current quota')
  ) {
    return new AiProviderError(
      `${providerLabel} quota or billing allowance is exhausted on this key. Switch to an alternative provider or add credits.`,
      { statusCode: 429, code: 'QUOTA_EXHAUSTED', retryable: false, retryAfterMs }
    );
  }
  if (status === 404 || lower.includes('is not found for api version') || lower.includes('model not found') || lower.includes('does not exist')) {
    return new AiProviderError(
      `${providerLabel} model is unavailable or not found (${status}). Try retrying or switching to another model.`,
      { statusCode: 404, code: 'UNAVAILABLE', retryable: false }
    );
  }
  if (status === 429 || lower.includes('rate limit') || lower.includes('resource_exhausted') || lower.includes('too many requests')) {
    return new AiProviderError(
      `${providerLabel} rate limit reached. Retrying with backoff or switching to an available alternative.`,
      { statusCode: 429, code: 'RATE_LIMIT', retryable: true, retryAfterMs }
    );
  }
  if (status === 500 || status === 502 || status === 503 || status === 504 || lower.includes('unavailable') || lower.includes('overloaded') || lower.includes('high demand')) {
    return new AiProviderError(
      `${providerLabel} is temporarily overloaded (${status}). You can retry or switch providers.`,
      { statusCode: status >= 500 && status < 600 ? status : 503, code: 'UNAVAILABLE', retryable: true, retryAfterMs }
    );
  }
  if (status === 413 || lower.includes('context length') || lower.includes('too large')) {
    return new AiProviderError(
      `${providerLabel} request exceeded model context/TPM limit. Try shortening history or switching models.`,
      { statusCode: 413, code: 'UPSTREAM_ERROR', retryable: false }
    );
  }
  return new AiProviderError(
    cleanText.slice(0, 260) || `${providerLabel} returned HTTP ${status}.`,
    { statusCode: status >= 400 && status < 600 ? status : 500, code: 'UPSTREAM_ERROR', retryable: status >= 500 }
  );
}

export async function safeReadJsonResponse<T = unknown>(
  res: globalThis.Response,
  providerLabel: string,
  keysToRedact: string[] = []
): Promise<T> {
  const retryAfterMs = parseRetryAfterMs(res.headers.get('retry-after'));
  const rawText = await res.text();
  if (!res.ok) {
    throw classifyHttpError(res.status, rawText, providerLabel, keysToRedact, retryAfterMs);
  }
  const trimmed = rawText.replace(/^\uFEFF/, '').trim();
  if (!trimmed) {
    throw new AiProviderError(`${providerLabel} returned an empty response body.`, {
      statusCode: 502,
      code: 'UPSTREAM_ERROR',
      retryable: true,
    });
  }
  if (trimmed.startsWith('<')) {
    throw new AiProviderError(`${providerLabel} returned HTML instead of a JSON response.`, {
      statusCode: 502,
      code: 'UPSTREAM_ERROR',
      retryable: true,
    });
  }
  try {
    return JSON.parse(trimmed) as T;
  } catch {
    throw new AiProviderError(`${providerLabel} returned malformed JSON.`, {
      statusCode: 502,
      code: 'UPSTREAM_ERROR',
      retryable: true,
    });
  }
}

// ---------------------------------------------------------------------------
// Dynamic Model Discovery
// ---------------------------------------------------------------------------
export async function fetchOpenRouterModels(forceRefresh = false): Promise<AiModelInfo[]> {
  const cached = dynamicModelCache.get('openrouter');
  if (!forceRefresh && cached && Date.now() - cached.fetchedAt < MODEL_CACHE_TTL_MS) {
    return cached.models;
  }

  let res: globalThis.Response;
  try {
    res = await fetchWithTimeout(
      'https://openrouter.ai/api/v1/models',
      { method: 'GET', headers: { Accept: 'application/json' } },
      10000
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Network error';
    throw new AiProviderError(
      msg.toLowerCase().includes('timed out')
        ? 'Timed out fetching OpenRouter models.'
        : `Unable to reach OpenRouter models API: ${msg}`,
      {
        statusCode: msg.toLowerCase().includes('timed out') ? 504 : 502,
        code: msg.toLowerCase().includes('timed out') ? 'TIMEOUT' : 'UNAVAILABLE',
        retryable: true,
      }
    );
  }
  const json = await safeReadJsonResponse<{
    data?: Array<{
      id: string;
      name?: string;
      context_length?: number;
      pricing?: { prompt?: string; completion?: string };
      architecture?: { input_modalities?: string[] };
      supported_parameters?: string[];
    }>;
  }>(res, 'OpenRouter');

  const rows = json.data || [];
  const freeModels: AiModelInfo[] = [...CURATED_OPENROUTER_FREE_DEFAULTS];
  const paidModels: AiModelInfo[] = [];

  for (const m of rows) {
    if (!m.id || m.id === 'openrouter/free') continue;
    const promptPrice = Number(m.pricing?.prompt ?? '1');
    const completionPrice = Number(m.pricing?.completion ?? '1');
    const isZeroCost =
      (Number.isFinite(promptPrice) && Number.isFinite(completionPrice) && promptPrice === 0 && completionPrice === 0) ||
      m.id.endsWith(':free');

    const supportsVision = Boolean(m.architecture?.input_modalities?.includes('image'));
    const supportsJson =
      !m.supported_parameters ||
      m.supported_parameters.includes('response_format') ||
      m.supported_parameters.includes('structured_outputs');

    const entry: AiModelInfo = {
      id: m.id,
      name: (m.name || m.id).replace(/\s*\(free\)\s*$/i, ''),
      tier: isZeroCost ? 'free' : 'paid',
      isPaid: !isZeroCost,
      speedHint: m.id.includes('flash') || m.id.includes('mini') || m.id.includes('8b') ? 'fast' : 'balanced',
      supportsVision,
      supportsJson,
      contextLength: m.context_length,
      note: isZeroCost ? 'Free ($0 prompt / $0 completion)' : 'Paid OpenRouter credits required',
    };

    if (isZeroCost) {
      freeModels.push(entry);
    } else if (paidModels.length < 18) {
      paidModels.push(entry);
    }
  }

  const combined = [...freeModels.slice(0, 45), ...paidModels];
  dynamicModelCache.set('openrouter', { fetchedAt: Date.now(), models: combined });
  return combined;
}

export async function fetchOpenAiCompatibleModels(
  providerId: 'groq' | 'cerebras' | CustomAiProviderId,
  apiKey: string,
  forceRefresh = false,
  customSpec?: { baseUrl: string; label: string; defaultModelId: string; supportsVision: boolean }
): Promise<AiModelInfo[]> {
  const cached = dynamicModelCache.get(providerId);
  if (!forceRefresh && cached && Date.now() - cached.fetchedAt < MODEL_CACHE_TTL_MS) {
    return cached.models;
  }

  const baseUrl = customSpec
    ? customSpec.baseUrl.replace(/\/+$/, '')
    : providerId === 'groq'
    ? 'https://api.groq.com/openai/v1'
    : 'https://api.cerebras.ai/v1';
  const label = customSpec
    ? customSpec.label
    : providerId === 'groq'
    ? 'Groq'
    : 'Cerebras';

  const headers: Record<string, string> = { Accept: 'application/json' };
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }

  let res: globalThis.Response;
  try {
    res = await fetchWithTimeout(
      `${baseUrl}/models`,
      {
        method: 'GET',
        headers,
      },
      10000
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Network error';
    throw new AiProviderError(
      msg.toLowerCase().includes('timed out')
        ? `Timed out fetching ${label} models.`
        : redactSecrets(`Unable to reach ${label} models API: ${msg}`, apiKey ? [apiKey] : []),
      {
        statusCode: msg.toLowerCase().includes('timed out') ? 504 : 502,
        code: msg.toLowerCase().includes('timed out') ? 'TIMEOUT' : 'UNAVAILABLE',
        retryable: true,
      }
    );
  }

  const json = await safeReadJsonResponse<{
    data?: Array<{
      id: string;
      active?: boolean;
      context_window?: number;
      context_length?: number;
    }>;
  }>(res, label, apiKey ? [apiKey] : []);

  const models: AiModelInfo[] = [];
  for (const m of json.data || []) {
    if (!m.id || m.active === false) continue;
    const lower = m.id.toLowerCase();
    // Skip speech-to-text / audio-only / moderation guard models from chat choices
    if (
      lower.includes('whisper') ||
      lower.includes('tts') ||
      lower.includes('guard') ||
      lower.includes('safeguard') ||
      lower.includes('embedding')
    ) {
      continue;
    }

    const supportsVision =
      Boolean(customSpec?.supportsVision) ||
      lower.includes('vision') ||
      lower.includes('llama-4') ||
      lower.includes('gpt-4o') ||
      lower.includes('gpt-4.1') ||
      lower.includes('gemini') ||
      lower.includes('claude');

    models.push({
      id: m.id,
      name: m.id,
      tier: 'free-tier',
      isPaid: false,
      speedHint: customSpec ? 'balanced' : 'ultra-fast',
      supportsVision,
      supportsJson: true,
      contextLength: m.context_window ?? m.context_length,
      note: customSpec
        ? `Custom provider model (${label})`
        : providerId === 'groq'
        ? 'Free developer tier available (RPM/TPM rate-limited)'
        : 'Shared free developer tier (RPM/TPM rate-limited)',
    });
  }

  // Always preserve user's configured defaultModelId at the top for custom providers
  if (customSpec && customSpec.defaultModelId && !models.some((m) => m.id === customSpec.defaultModelId)) {
    models.unshift({
      id: customSpec.defaultModelId,
      name: customSpec.defaultModelId,
      tier: 'default',
      isPaid: false,
      speedHint: 'balanced',
      supportsVision: customSpec.supportsVision,
      supportsJson: true,
      note: `Configured model on ${label}`,
    });
  }

  const finalList =
    models.length > 0
      ? models.slice(0, 80)
      : customSpec
      ? [
          {
            id: customSpec.defaultModelId,
            name: customSpec.defaultModelId,
            tier: 'default' as const,
            isPaid: false,
            speedHint: 'balanced' as const,
            supportsVision: customSpec.supportsVision,
            supportsJson: true,
            note: `Configured model on ${label}`,
          },
        ]
      : providerId === 'groq'
      ? CURATED_GROQ_DEFAULTS
      : CURATED_CEREBRAS_DEFAULTS;

  dynamicModelCache.set(providerId, { fetchedAt: Date.now(), models: finalList });
  return finalList;
}

// ---------------------------------------------------------------------------
// Provider Testing & Status
// ---------------------------------------------------------------------------
export async function testCustomEndpointConfig(spec: {
  providerId?: CustomAiProviderId;
  name: string;
  apiFormat: CustomProviderApiFormat;
  baseUrl: string;
  defaultModelId: string;
  supportsVision?: boolean;
  requiresKey?: boolean;
  apiKey?: string;
}): Promise<{ ok: boolean; message: string; models?: AiModelInfo[] }> {
  const key = spec.apiKey?.trim() || '';
  const keysToRedact = key ? [key] : [];

  try {
    if (spec.requiresKey !== false && !key) {
      return { ok: false, message: 'No API key provided for this custom provider.' };
    }

    if (spec.apiFormat === 'gemini') {
      const ai = getCachedGeminiClient(key, spec.baseUrl);
      const pager = await Promise.race([
        ai.models.list({ config: { pageSize: 10 } }),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('Gemini connection check timed out.')), 10000)
        ),
      ]);
      void pager;
      const customModels: AiModelInfo[] = [
        {
          id: spec.defaultModelId,
          name: spec.defaultModelId,
          tier: 'default',
          isPaid: false,
          speedHint: 'balanced',
          supportsVision: true,
          supportsJson: true,
          note: `Custom Gemini endpoint (${spec.name})`,
        },
        ...GEMINI_CUSTOM_MODELS.filter((m) => m.id !== spec.defaultModelId),
      ];
      return {
        ok: true,
        message: `${spec.name} (Gemini API) verified and ready.`,
        models: customModels,
      };
    }

    const baseUrl = spec.baseUrl.replace(/\/+$/, '');
    try {
      const models = await fetchOpenAiCompatibleModels(
        spec.providerId || ('custom_probe' as CustomAiProviderId),
        key,
        true,
        {
          baseUrl,
          label: spec.name,
          defaultModelId: spec.defaultModelId,
          supportsVision: Boolean(spec.supportsVision),
        }
      );
      if (!spec.providerId) {
        dynamicModelCache.delete('custom_probe' as CustomAiProviderId);
      }
      return {
        ok: true,
        message: `${spec.name} connected (${models.length} model${models.length === 1 ? '' : 's'} available).`,
        models,
      };
    } catch (modelsErr) {
      // Some gateways disable GET /models (404/405) even when POST /chat/completions succeeds
      if (
        modelsErr instanceof AiProviderError &&
        (modelsErr.statusCode === 404 || modelsErr.statusCode === 405)
      ) {
        const probeHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
        if (key) probeHeaders.Authorization = `Bearer ${key}`;
        const probeRes = await fetchWithTimeout(
          `${baseUrl}/chat/completions`,
          {
            method: 'POST',
            headers: probeHeaders,
            body: JSON.stringify({
              model: spec.defaultModelId,
              messages: [{ role: 'user', content: 'Reply with ok.' }],
              max_tokens: 5,
            }),
          },
          12000
        );
        if (!probeRes.ok) {
          throw classifyHttpError(probeRes.status, await probeRes.text(), spec.name, keysToRedact);
        }
        return {
          ok: true,
          message: `${spec.name} chat endpoint verified for ${spec.defaultModelId}.`,
          models: [
            {
              id: spec.defaultModelId,
              name: spec.defaultModelId,
              tier: 'default',
              isPaid: false,
              speedHint: 'balanced',
              supportsVision: Boolean(spec.supportsVision),
              supportsJson: true,
              note: `Configured model on ${spec.name}`,
            },
          ],
        };
      }
      throw modelsErr;
    }
  } catch (err) {
    const raw = err instanceof Error ? err.message : 'Connection test failed.';
    return {
      ok: false,
      message: redactSecrets(raw, keysToRedact),
    };
  }
}

export async function testProviderConnection(
  providerId: AiProviderId,
  candidateKey?: string
): Promise<{ ok: boolean; message: string; models?: AiModelInfo[] }> {
  try {
    if (providerId === 'gemini_default') {
      const envKey = getServerGeminiKey();
      if (!envKey) {
        return {
          ok: false,
          message: 'Default Gemini key (GEMINI_API_KEY) is not configured in environment.',
        };
      }
      const ai = getCachedGeminiClient(envKey);
      const pager = await Promise.race([
        ai.models.list({ config: { pageSize: 5 } }),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('Gemini connection check timed out.')), 10000)
        ),
      ]);
      void pager;
      return {
        ok: true,
        message: 'Default Gemini API is reachable and ready.',
        models: GEMINI_DEFAULT_MODELS,
      };
    }

    if (isCustomProviderId(providerId)) {
      const custom = getCustomProvider(providerId);
      if (!custom) {
        return { ok: false, message: 'Custom AI provider not found.' };
      }
      const effectiveKey = candidateKey?.trim() || getProviderKey(providerId) || '';
      const result = await testCustomEndpointConfig({
        providerId,
        name: custom.name,
        apiFormat: custom.apiFormat,
        baseUrl: custom.baseUrl,
        defaultModelId: custom.defaultModelId,
        supportsVision: custom.supportsVision,
        requiresKey: custom.requiresKey,
        apiKey: effectiveKey,
      });
      if (!candidateKey) {
        updateProviderTestResult(providerId, result.ok, result.message);
      }
      return result;
    }

    const effectiveKey = candidateKey?.trim() || getProviderKey(providerId);
    if (!effectiveKey) {
      return {
        ok: false,
        message: 'No API key saved for this provider yet.',
      };
    }

    if (providerId === 'gemini_custom') {
      const ai = getCachedGeminiClient(effectiveKey);
      const pager = await Promise.race([
        ai.models.list({ config: { pageSize: 10 } }),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('Gemini connection check timed out.')), 10000)
        ),
      ]);
      void pager;
      if (!candidateKey) {
        updateProviderTestResult(providerId, true, 'Personal Gemini key verified.');
      }
      return {
        ok: true,
        message: 'Personal Gemini API key verified and ready.',
        models: GEMINI_CUSTOM_MODELS,
      };
    }

    if (providerId === 'openrouter') {
      const authRes = await fetchWithTimeout(
        'https://openrouter.ai/api/v1/auth/key',
        {
          method: 'GET',
          headers: { Authorization: `Bearer ${effectiveKey}` },
        },
        10000
      );
      if (!authRes.ok) {
        const err = classifyHttpError(authRes.status, await authRes.text(), 'OpenRouter', [effectiveKey]);
        if (!candidateKey) updateProviderTestResult(providerId, false, err.message);
        return { ok: false, message: err.message };
      }
      const models = await fetchOpenRouterModels(true).catch(() => CURATED_OPENROUTER_FREE_DEFAULTS);
      if (!candidateKey) {
        updateProviderTestResult(providerId, true, `Connected (${models.filter((m) => !m.isPaid).length} free models available).`);
      }
      return {
        ok: true,
        message: `OpenRouter key verified. ${models.filter((m) => !m.isPaid).length} free models ready.`,
        models,
      };
    }

    if (providerId === 'groq' || providerId === 'cerebras') {
      const models = await fetchOpenAiCompatibleModels(providerId, effectiveKey, true);
      const label = providerId === 'groq' ? 'Groq' : 'Cerebras';
      if (!candidateKey) {
        updateProviderTestResult(providerId, true, `${label} verified (${models.length} models listed).`);
      }
      return {
        ok: true,
        message: `${label} key verified. ${models.length} active models fetched dynamically.`,
        models,
      };
    }

    return { ok: false, message: 'Unknown AI provider.' };
  } catch (err) {
    let raw = err instanceof Error ? err.message : 'Connection test failed.';
    try {
      const parsed = JSON.parse(raw) as { error?: { message?: string } };
      if (parsed?.error?.message) raw = parsed.error.message;
    } catch {
      // Keep original string if not JSON
    }
    const safeMsg = redactSecrets(raw, candidateKey ? [candidateKey] : []);
    if (!candidateKey && isManagedKeyProvider(providerId)) {
      updateProviderTestResult(providerId, false, safeMsg);
    }
    return { ok: false, message: safeMsg };
  }
}

function buildCustomProviderSummary(custom: CustomProviderRecord): ProviderSummary {
  const meta = getProviderVaultMeta(custom.id);
  const cachedModels = dynamicModelCache.get(custom.id)?.models;
  const fallbackModel: AiModelInfo = {
    id: custom.defaultModelId,
    name: custom.defaultModelId,
    tier: 'default',
    isPaid: false,
    speedHint: 'balanced',
    supportsVision: custom.supportsVision,
    supportsJson: true,
    note: `User-configured model on ${custom.name}`,
  };
  const models =
    cachedModels && cachedModels.length > 0
      ? cachedModels.some((m) => m.id === custom.defaultModelId)
        ? cachedModels
        : [fallbackModel, ...cachedModels]
      : [fallbackModel];

  let status: ProviderSummary['status'] = 'connected';
  let statusReason = meta.lastTestMessage || 'Custom provider & API key encrypted on server.';
  if (!meta.configured) {
    status = 'unconfigured';
    statusReason = 'API key removed. Save a key to activate.';
  } else if (meta.lastTestOk === false) {
    status = 'unavailable';
    statusReason = meta.lastTestMessage || 'Last connection test failed.';
  }

  return {
    id: custom.id,
    name: custom.name,
    description: `${custom.apiFormat === 'gemini' ? 'Google Gemini API' : 'OpenAI-Compatible API'} · ${custom.baseUrl}`,
    requiresKey: custom.requiresKey,
    keyConfigured: meta.configured,
    maskedKey: meta.maskedKey,
    status,
    statusReason,
    supportsDynamicModels: custom.apiFormat === 'openai_compatible',
    allowCustomModelId: true,
    isCustom: true,
    apiFormat: custom.apiFormat,
    baseUrl: custom.baseUrl,
    defaultModelId: custom.defaultModelId,
    lastTestedAt: meta.lastTestedAt,
    lastTestOk: meta.lastTestOk,
    models,
  };
}

export async function getAllProvidersSummary(): Promise<ProviderSummary[]> {
  const defaultConfigured = Boolean(getServerGeminiKey());
  const customMeta = getProviderVaultMeta('gemini_custom');
  const openrouterMeta = getProviderVaultMeta('openrouter');
  const groqMeta = getProviderVaultMeta('groq');
  const cerebrasMeta = getProviderVaultMeta('cerebras');

  // Pre-warm OpenRouter public catalog without ever blocking app boot past 900ms
  let openrouterModels =
    dynamicModelCache.get('openrouter')?.models || CURATED_OPENROUTER_FREE_DEFAULTS;
  if (!dynamicModelCache.get('openrouter')) {
    try {
      const fetchPromise = fetchOpenRouterModels(false).catch(() => CURATED_OPENROUTER_FREE_DEFAULTS);
      openrouterModels = await Promise.race([
        fetchPromise,
        new Promise<AiModelInfo[]>((resolve) =>
          setTimeout(() => resolve(CURATED_OPENROUTER_FREE_DEFAULTS), 900)
        ),
      ]);
    } catch {
      openrouterModels = CURATED_OPENROUTER_FREE_DEFAULTS;
    }
  }

  const groqModels = dynamicModelCache.get('groq')?.models || CURATED_GROQ_DEFAULTS;
  const cerebrasModels = dynamicModelCache.get('cerebras')?.models || CURATED_CEREBRAS_DEFAULTS;

  const deriveStatus = (
    configured: boolean,
    meta: ReturnType<typeof getProviderVaultMeta>,
    unconfiguredReason: string
  ): { status: ProviderSummary['status']; reason: string } => {
    if (!configured) {
      return { status: 'unconfigured', reason: unconfiguredReason };
    }
    if (meta.lastTestOk === false) {
      return { status: 'unavailable', reason: meta.lastTestMessage || 'Last connection test failed.' };
    }
    return {
      status: 'connected',
      reason: meta.lastTestMessage || 'API key stored encrypted on server.',
    };
  };

  const customStatus = deriveStatus(
    customMeta.configured,
    customMeta,
    'Add your personal Gemini API key to route requests with your own quota.'
  );
  const orStatus = deriveStatus(
    openrouterMeta.configured,
    openrouterMeta,
    'Enter an OpenRouter API key to access openrouter/free and live :free models.'
  );
  const groqStatus = deriveStatus(
    groqMeta.configured,
    groqMeta,
    'Enter a free Groq API key for ultra-fast LPU inference.'
  );
  const cerebrasStatus = deriveStatus(
    cerebrasMeta.configured,
    cerebrasMeta,
    'Enter a Cerebras API key for high-throughput free-tier inference.'
  );

  const customProviderSummaries = listCustomProviders().map(buildCustomProviderSummary);

  return [
    {
      id: 'gemini_default',
      name: 'Default Gemini',
      description: 'Built-in BLOOM Gemini setup — works immediately with no personal key required.',
      requiresKey: false,
      keyConfigured: defaultConfigured,
      maskedKey: defaultConfigured ? 'Server Env Key' : '',
      status: defaultConfigured ? 'connected' : 'unavailable',
      statusReason: defaultConfigured
        ? 'Configured via server environment.'
        : 'GEMINI_API_KEY is not set in server environment.',
      supportsDynamicModels: false,
      allowCustomModelId: false,
      defaultModelId: 'gemini-4-hydrogen',
      models: GEMINI_DEFAULT_MODELS,
    },
    ...customProviderSummaries,
    {
      id: 'gemini_custom',
      name: 'Personal Gemini Key',
      description: 'Use your own Google AI Studio / Gemini API key with full privacy and key testing.',
      requiresKey: true,
      keyConfigured: customMeta.configured,
      maskedKey: customMeta.maskedKey,
      status: customStatus.status,
      statusReason: customStatus.reason,
      supportsDynamicModels: false,
      allowCustomModelId: true,
      defaultModelId: 'gemini-3.5-flash-lite',
      lastTestedAt: customMeta.lastTestedAt,
      lastTestOk: customMeta.lastTestOk,
      models: GEMINI_CUSTOM_MODELS,
    },
    {
      id: 'openrouter',
      name: 'OpenRouter',
      description: 'Unified gateway with dynamic free-tier routing (openrouter/free & :free models).',
      requiresKey: true,
      keyConfigured: openrouterMeta.configured,
      maskedKey: openrouterMeta.maskedKey,
      status: orStatus.status,
      statusReason: orStatus.reason,
      supportsDynamicModels: true,
      allowCustomModelId: true,
      defaultModelId: 'openrouter/free',
      lastTestedAt: openrouterMeta.lastTestedAt,
      lastTestOk: openrouterMeta.lastTestOk,
      models: openrouterModels,
    },
    {
      id: 'groq',
      name: 'Groq LPU',
      description: 'Ultra-low-latency inference with free developer tier (rate-limited by RPM/TPM).',
      requiresKey: true,
      keyConfigured: groqMeta.configured,
      maskedKey: groqMeta.maskedKey,
      status: groqStatus.status,
      statusReason: groqStatus.reason,
      supportsDynamicModels: true,
      allowCustomModelId: true,
      defaultModelId: groqModels[0]?.id || 'llama-3.3-70b-versatile',
      lastTestedAt: groqMeta.lastTestedAt,
      lastTestOk: groqMeta.lastTestOk,
      models: groqModels,
    },
    {
      id: 'cerebras',
      name: 'Cerebras Inference',
      description: 'High-speed wafer-scale inference with shared free developer tier.',
      requiresKey: true,
      keyConfigured: cerebrasMeta.configured,
      maskedKey: cerebrasMeta.maskedKey,
      status: cerebrasStatus.status,
      statusReason: cerebrasStatus.reason,
      supportsDynamicModels: true,
      allowCustomModelId: true,
      defaultModelId: cerebrasModels[0]?.id || 'llama3.1-8b',
      lastTestedAt: cerebrasMeta.lastTestedAt,
      lastTestOk: cerebrasMeta.lastTestOk,
      models: cerebrasModels,
    },
  ];
}

// ---------------------------------------------------------------------------
// Context Optimization (Fast TTFT without sacrificing conversation continuity)
// ---------------------------------------------------------------------------
export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface AiTokenUsage {
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
}

export function optimizeConversationHistory(messages: ChatTurn[]): ChatTurn[] {
  const clean = messages.filter((m) => m.content && m.content.trim().length > 0);
  if (clean.length === 0) return [];

  const recentCount = 5;
  if (clean.length <= recentCount) {
    return clean.map((msg) => ({
      role: msg.role,
      content:
        msg.content.length > 8000
          ? `${msg.content.slice(0, 8000)}\n[...message truncated for context limit...]`
          : msg.content,
    }));
  }

  const olderTurns = clean.slice(0, clean.length - recentCount).slice(-8);
  const recentTurns = clean.slice(-recentCount);

  const digestLines: string[] = [];
  let digestBudget = 1400;
  for (const turn of olderTurns) {
    const cleanLine = turn.content.replace(/\s+/g, ' ').trim();
    const snippet = cleanLine.slice(0, 220) + (cleanLine.length > 220 ? '...' : '');
    const entry = `${turn.role === 'user' ? 'User' : 'BLOOM'}: ${snippet}`;
    if (digestBudget - entry.length < 0 && digestLines.length > 0) break;
    digestLines.push(entry);
    digestBudget -= entry.length + 1;
  }

  const compacted: ChatTurn[] = [];
  if (digestLines.length > 0) {
    compacted.push({
      role: 'user',
      content: `[Earlier conversation summary for continuity]\n${digestLines.join('\n')}`,
    });
  }

  for (const msg of recentTurns) {
    compacted.push({
      role: msg.role,
      content:
        msg.content.length > 6000
          ? `${msg.content.slice(0, 6000)}\n[...earlier section condensed...]`
          : msg.content,
    });
  }

  return compacted;
}

async function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    throw new AiProviderError('Generation cancelled by user.', {
      statusCode: 499,
      code: 'TIMEOUT',
      retryable: false,
    });
  }
  await new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(
        new AiProviderError('Generation cancelled by user.', {
          statusCode: 499,
          code: 'TIMEOUT',
          retryable: false,
        })
      );
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

// ---------------------------------------------------------------------------
// Concurrency Limiter, Duplicate Coalescing & Key-Safe Telemetry
// ---------------------------------------------------------------------------
const providerActiveCounts = new Map<string, number>();
const providerWaitQueues = new Map<string, Array<() => void>>();
const MAX_CONCURRENT_PER_PROVIDER = 4;

async function withProviderConcurrencyLimit<T>(
  bucketKey: string,
  operation: () => Promise<T>
): Promise<T> {
  const current = providerActiveCounts.get(bucketKey) || 0;
  if (current >= MAX_CONCURRENT_PER_PROVIDER) {
    await new Promise<void>((resolve) => {
      const q = providerWaitQueues.get(bucketKey) || [];
      q.push(resolve);
      providerWaitQueues.set(bucketKey, q);
    });
  }
  providerActiveCounts.set(bucketKey, (providerActiveCounts.get(bucketKey) || 0) + 1);
  try {
    return await operation();
  } finally {
    const nextCount = Math.max(0, (providerActiveCounts.get(bucketKey) || 1) - 1);
    if (nextCount === 0) {
      providerActiveCounts.delete(bucketKey);
    } else {
      providerActiveCounts.set(bucketKey, nextCount);
    }
    const q = providerWaitQueues.get(bucketKey);
    if (q && q.length > 0) {
      const wake = q.shift();
      if (q.length === 0) providerWaitQueues.delete(bucketKey);
      wake?.();
    }
  }
}

const inFlightStructuredRequests = new Map<string, Promise<unknown>>();

function buildRequestSignature(params: {
  providerId: string;
  modelId: string;
  prompt: string;
  systemInstruction?: string;
  useSearchGrounding?: boolean;
  attachments?: IncomingAttachment[];
}): string {
  const attSig = (params.attachments || [])
    .map((a) => `${a.name}:${a.mimeType}:${a.base64Data?.length || 0}:${a.textContent?.length || 0}`)
    .join('|');
  return crypto
    .createHash('sha256')
    .update(
      `${params.providerId}::${params.modelId}::${Boolean(params.useSearchGrounding)}::${params.systemInstruction || ''}::${params.prompt}::${attSig}`
    )
    .digest('hex');
}

function logProviderOutcome(info: {
  kind: 'chat' | 'structured' | 'image';
  providerId: string;
  modelId: string;
  outcome: 'ok' | 'fallback' | 'error';
  code?: string;
  latencyMs: number;
}) {
  const safeLine = `[BLOOM AI] kind=${info.kind} provider=${info.providerId} model=${info.modelId} outcome=${info.outcome}${info.code ? ` code=${info.code}` : ''} latencyMs=${info.latencyMs}`;
  if (info.outcome === 'error') {
    console.warn(safeLine);
  } else {
    console.info(safeLine);
  }
}

async function withTransientRetry<T>(
  operation: () => Promise<T>,
  opts: {
    maxRetries?: number;
    baseDelayMs?: number;
    signal?: AbortSignal;
    canRetry?: (err: unknown) => boolean;
  } = {}
): Promise<T> {
  const maxRetries = opts.maxRetries ?? 2;
  const baseDelayMs = opts.baseDelayMs ?? 500;

  let attempt = 0;
  while (true) {
    try {
      return await operation();
    } catch (err) {
      const retryAllowed =
        attempt < maxRetries &&
        !opts.signal?.aborted &&
        (opts.canRetry
          ? opts.canRetry(err)
          : err instanceof AiProviderError && err.retryable);

      if (!retryAllowed) {
        throw err;
      }

      const providerErr = err instanceof AiProviderError ? err : null;
      const isRateLimit = providerErr?.code === 'RATE_LIMIT';
      const factor = isRateLimit ? 1.8 : 1;
      const jitter = Math.round(Math.random() * 240);
      const expDelay = Math.round(baseDelayMs * Math.pow(2, attempt) * factor + jitter);
      const delay =
        typeof providerErr?.retryAfterMs === 'number' && providerErr.retryAfterMs > 0
          ? Math.max(providerErr.retryAfterMs, expDelay)
          : expDelay;
      attempt += 1;
      await sleepWithAbort(delay, opts.signal);
    }
  }
}

// ---------------------------------------------------------------------------
// Fallback Candidates (Strictly FREE / Default Configured — Never Paid)
// ---------------------------------------------------------------------------
export function isModelPaid(providerId: AiProviderId, modelId: string): boolean {
  if (providerId === 'gemini_custom') {
    const found = GEMINI_CUSTOM_MODELS.find((m) => m.id === modelId);
    return found ? found.isPaid : false;
  }
  if (providerId === 'openrouter') {
    const cached = dynamicModelCache.get('openrouter')?.models;
    const found = cached?.find((m) => m.id === modelId);
    if (found) return found.isPaid;
    return modelId !== 'openrouter/free' && !modelId.endsWith(':free');
  }
  return false;
}

export function getFreeFallbackCandidates(
  excludeProviderId: AiProviderId,
  requireVision = false,
  requireBinaryMultimodal = false,
  excludeModelId?: string
): FallbackCandidate[] {
  const candidates: FallbackCandidate[] = [];
  const pushCandidate = (cand: FallbackCandidate) => {
    if (cand.providerId === excludeProviderId && cand.modelId === excludeModelId) return;
    if (candidates.some((c) => c.providerId === cand.providerId && c.modelId === cand.modelId)) return;
    candidates.push(cand);
  };

  if (getServerGeminiKey()) {
    if (excludeProviderId !== 'gemini_default' || excludeModelId !== 'gemini-3.5-flash-lite') {
      pushCandidate({
        providerId: 'gemini_default',
        providerName: 'Default Gemini',
        modelId: 'gemini-3.5-flash-lite',
        modelName: 'Gemini 3.5 Flash Lite',
        tier: 'free-tier',
      });
    }
    if (excludeProviderId !== 'gemini_default' && excludeModelId !== 'gemini-4-hydrogen') {
      pushCandidate({
        providerId: 'gemini_default',
        providerName: 'Default Gemini',
        modelId: 'gemini-4-hydrogen',
        modelName: 'Gemini 4 Hydrogen',
        tier: 'default',
      });
    }
  }

  if (getProviderKey('gemini_custom')) {
    if (excludeProviderId !== 'gemini_custom' || excludeModelId !== 'gemini-3.5-flash-lite') {
      pushCandidate({
        providerId: 'gemini_custom',
        providerName: 'Personal Gemini Key',
        modelId: 'gemini-3.5-flash-lite',
        modelName: 'Gemini 3.5 Flash Lite',
        tier: 'free-tier',
      });
    }
  }

  if (!requireBinaryMultimodal && getProviderKey('openrouter')) {
    if (excludeProviderId !== 'openrouter' || excludeModelId !== 'openrouter/free') {
      pushCandidate({
        providerId: 'openrouter',
        providerName: 'OpenRouter',
        modelId: 'openrouter/free',
        modelName: 'OpenRouter Free Auto-Router',
        tier: 'free',
      });
    }
  }

  if (!requireVision && !requireBinaryMultimodal) {
    if (excludeProviderId !== 'groq' && getProviderKey('groq')) {
      const groqCached = dynamicModelCache.get('groq')?.models;
      const firstModel = groqCached?.[0] || CURATED_GROQ_DEFAULTS[0];
      pushCandidate({
        providerId: 'groq',
        providerName: 'Groq LPU',
        modelId: firstModel.id,
        modelName: firstModel.name,
        tier: 'free-tier',
      });
    }

    if (excludeProviderId !== 'cerebras' && getProviderKey('cerebras')) {
      const cerCached = dynamicModelCache.get('cerebras')?.models;
      const firstModel = cerCached?.[0] || CURATED_CEREBRAS_DEFAULTS[0];
      pushCandidate({
        providerId: 'cerebras',
        providerName: 'Cerebras Inference',
        modelId: firstModel.id,
        modelName: firstModel.name,
        tier: 'free-tier',
      });
    }
  }

  for (const custom of listCustomProviders()) {
    if (custom.id === excludeProviderId && custom.defaultModelId === excludeModelId) continue;
    if (custom.lastTestOk === false) continue;
    if (custom.requiresKey && !getProviderKey(custom.id)) continue;
    const isGemini = custom.apiFormat === 'gemini';
    if (requireBinaryMultimodal && !isGemini) continue;
    if (requireVision && !isGemini && !custom.supportsVision) continue;
    pushCandidate({
      providerId: custom.id,
      providerName: custom.name,
      modelId: custom.defaultModelId,
      modelName: custom.defaultModelId,
      tier: 'default',
    });
  }

  return candidates.slice(0, 4);
}

// ---------------------------------------------------------------------------
// Attachment & Prompt Conversion Helpers
// ---------------------------------------------------------------------------
export function buildGeminiPartsFromAttachments(attachments?: IncomingAttachment[]): Part[] {
  if (!attachments || attachments.length === 0) return [];
  const parts: Part[] = [];
  for (const file of attachments) {
    if (file.textContent) {
      parts.push({
        text: `[Uploaded File: ${file.name} (${file.mimeType})]\n${file.textContent.slice(0, 60000)}`,
      });
    } else if (file.base64Data) {
      const cleanMime = (file.mimeType || 'application/octet-stream').split(';')[0].trim().toLowerCase();
      parts.push({
        inlineData: {
          mimeType: cleanMime || 'application/octet-stream',
          data: file.base64Data,
        },
      });
    }
  }
  return parts;
}

type OpenAiContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } };

function buildOpenAiUserContent(
  textPrompt: string,
  attachments: IncomingAttachment[] | undefined,
  supportsVision: boolean,
  providerLabel: string
): string | OpenAiContentPart[] {
  if (!attachments || attachments.length === 0) {
    return textPrompt;
  }

  const parts: OpenAiContentPart[] = [];
  for (const file of attachments) {
    if (file.textContent) {
      parts.push({
        type: 'text',
        text: `[Uploaded File: ${file.name} (${file.mimeType})]\n${file.textContent.slice(0, 45000)}`,
      });
    } else if (file.base64Data) {
      if (file.mimeType.startsWith('image/') && supportsVision) {
        parts.push({
          type: 'image_url',
          image_url: { url: `data:${file.mimeType};base64,${file.base64Data}` },
        });
      } else {
        throw new AiProviderError(
          `The selected ${providerLabel} model does not support binary ${file.kind} files (${file.name}). Switch to Gemini or a vision-capable model.`,
          { statusCode: 400, code: 'UNSUPPORTED_CAPABILITY', retryable: false }
        );
      }
    }
  }

  if (textPrompt) {
    parts.push({ type: 'text', text: textPrompt });
  }
  return parts;
}

interface ResolvedExecutionTarget {
  kind: 'gemini' | 'openai_compatible';
  label: string;
  apiKey: string;
  baseUrl: string;
  supportsVision: boolean;
  supportsJson: boolean;
  isOpenRouter: boolean;
}

function resolveExecutionTarget(providerId: AiProviderId, modelId: string): ResolvedExecutionTarget {
  if (providerId === 'gemini_default') {
    const key = getServerGeminiKey();
    if (!key) {
      throw new AiProviderError(
        'Default Gemini API key (GEMINI_API_KEY) is not configured on the server.',
        { statusCode: 500, code: 'NOT_CONFIGURED', retryable: false }
      );
    }
    return {
      kind: 'gemini',
      label: 'Default Gemini',
      apiKey: key,
      baseUrl: 'https://generativelanguage.googleapis.com',
      supportsVision: true,
      supportsJson: true,
      isOpenRouter: false,
    };
  }

  if (providerId === 'gemini_custom') {
    const stored = getProviderKey('gemini_custom');
    if (!stored) {
      throw new AiProviderError(
        'No API key saved for Personal Gemini. Open AI Providers to connect your key or switch to Default Gemini.',
        { statusCode: 401, code: 'NOT_CONFIGURED', retryable: false }
      );
    }
    return {
      kind: 'gemini',
      label: 'Personal Gemini',
      apiKey: stored,
      baseUrl: 'https://generativelanguage.googleapis.com',
      supportsVision: true,
      supportsJson: true,
      isOpenRouter: false,
    };
  }

  if (isCustomProviderId(providerId)) {
    const custom = getCustomProvider(providerId);
    if (!custom) {
      throw new AiProviderError(
        'Selected custom AI provider was removed or not found. Select a provider in AI Providers.',
        { statusCode: 404, code: 'NOT_CONFIGURED', retryable: false }
      );
    }
    const stored = getProviderKey(providerId) || '';
    if (custom.requiresKey && !stored) {
      throw new AiProviderError(
        `No API key saved for ${custom.name}. Open AI Providers to connect your key.`,
        { statusCode: 401, code: 'NOT_CONFIGURED', retryable: false }
      );
    }
    return {
      kind: custom.apiFormat === 'gemini' ? 'gemini' : 'openai_compatible',
      label: custom.name,
      apiKey: stored,
      baseUrl: custom.baseUrl.replace(/\/+$/, ''),
      supportsVision:
        custom.apiFormat === 'gemini' ||
        custom.supportsVision ||
        modelId.toLowerCase().includes('vision') ||
        modelId.toLowerCase().includes('gpt-4o') ||
        modelId.toLowerCase().includes('gemini'),
      supportsJson: true,
      isOpenRouter: custom.baseUrl.toLowerCase().includes('openrouter.ai'),
    };
  }

  const stored = getProviderKey(providerId);
  if (!stored) {
    throw new AiProviderError(
      `No API key saved for ${providerId}. Open AI Providers to connect your key or switch to Default Gemini.`,
      { statusCode: 401, code: 'NOT_CONFIGURED', retryable: false }
    );
  }

  const baseUrl =
    providerId === 'openrouter'
      ? 'https://openrouter.ai/api/v1'
      : providerId === 'groq'
      ? 'https://api.groq.com/openai/v1'
      : 'https://api.cerebras.ai/v1';

  const label =
    providerId === 'openrouter' ? 'OpenRouter' : providerId === 'groq' ? 'Groq' : 'Cerebras';

  return {
    kind: 'openai_compatible',
    label,
    apiKey: stored,
    baseUrl,
    supportsVision: resolveModelVisionSupport(providerId, modelId),
    supportsJson: resolveModelJsonSupport(providerId, modelId),
    isOpenRouter: providerId === 'openrouter',
  };
}

function getGeminiThinkingConfig(modelId: string) {
  if (modelId === 'gemini-3.5-flash-lite') {
    return { thinkingLevel: ThinkingLevel.MINIMAL };
  }
  if (modelId === 'gemini-4-hydrogen' || modelId === 'gemini-4-neon' || modelId === 'gemini-4-carbon' || modelId === 'gemini-4-argon') {
    return { thinkingLevel: ThinkingLevel.LOW };
  }
  return undefined;
}

function resolveModelVisionSupport(providerId: AiProviderId, modelId: string): boolean {
  if (providerId === 'gemini_default' || providerId === 'gemini_custom') return true;
  if (isCustomProviderId(providerId)) {
    const custom = getCustomProvider(providerId);
    if (custom?.apiFormat === 'gemini' || custom?.supportsVision) return true;
  }
  if (providerId === 'openrouter') {
    const found = dynamicModelCache.get('openrouter')?.models.find((m) => m.id === modelId);
    if (found) return found.supportsVision;
    return modelId === 'openrouter/free' || modelId.includes('vision') || modelId.includes('vl');
  }
  const lower = modelId.toLowerCase();
  return lower.includes('vision') || lower.includes('llama-4');
}

function resolveModelJsonSupport(providerId: AiProviderId, modelId: string): boolean {
  if (providerId === 'gemini_default' || providerId === 'gemini_custom') return true;
  if (providerId === 'openrouter') {
    const found = dynamicModelCache.get('openrouter')?.models.find((m) => m.id === modelId);
    if (found) return found.supportsJson;
    return modelId !== 'openrouter/free';
  }
  return true;
}

// ---------------------------------------------------------------------------
// Unified Streaming Chat Execution
// ---------------------------------------------------------------------------
export interface GroundingSourceInfo {
  title: string;
  uri: string;
  domain?: string;
  publishedDate?: string;
  retrievedAt?: string;
  snippet?: string;
}

function extractDomainFromUri(uri: string): string {
  try {
    return new URL(uri).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

function collectGroundingSourcesFromMetadata(
  metadata: unknown,
  targetMap: Map<string, GroundingSourceInfo>,
  retrievedAtIso: string
): void {
  if (!metadata || typeof metadata !== 'object') return;
  const m = metadata as {
    groundingChunks?: Array<{ web?: { uri?: string; title?: string; publishedDate?: string } }>;
    groundingSupports?: Array<{ segment?: { text?: string }; groundingChunkIndices?: number[] }>;
  };
  const chunks = Array.isArray(m.groundingChunks) ? m.groundingChunks : [];
  const supports = Array.isArray(m.groundingSupports) ? m.groundingSupports : [];
  const chunkSnippets = new Map<number, string>();
  for (const sup of supports) {
    const segText = typeof sup.segment?.text === 'string' ? sup.segment.text.trim() : '';
    if (!segText || !Array.isArray(sup.groundingChunkIndices)) continue;
    for (const idx of sup.groundingChunkIndices) {
      if (!chunkSnippets.has(idx)) {
        chunkSnippets.set(idx, segText.slice(0, 180));
      }
    }
  }

  chunks.forEach((gc, idx) => {
    const uri = gc?.web?.uri;
    if (!uri) return;
    const prev = targetMap.get(uri);
    const domain = extractDomainFromUri(uri);
    const snippet = chunkSnippets.get(idx) || prev?.snippet;
    const publishedDate =
      typeof gc.web?.publishedDate === 'string' && gc.web.publishedDate
        ? gc.web.publishedDate
        : prev?.publishedDate;
    targetMap.set(uri, {
      title: gc.web?.title || domain || uri,
      uri,
      ...(domain ? { domain } : {}),
      ...(publishedDate ? { publishedDate } : {}),
      retrievedAt: prev?.retrievedAt || retrievedAtIso,
      ...(snippet ? { snippet } : {}),
    });
  });
}

export interface StreamChatParams {
  selection: AiSelectionConfig;
  systemInstruction: string;
  history: ChatTurn[];
  userMessage: string;
  attachments: IncomingAttachment[];
  useSearchGrounding: boolean;
  refererUrl?: string;
  signal?: AbortSignal;
  onChunk: (text: string) => void;
  onSources?: (sources: GroundingSourceInfo[]) => void;
  onStatus?: (info: { providerId: AiProviderId; modelId: string; note?: string }) => void;
}

async function runSingleProviderStream(
  providerId: AiProviderId,
  modelId: string,
  params: StreamChatParams
): Promise<AiTokenUsage | undefined> {
  const target = resolveExecutionTarget(providerId, modelId);
  const optimizedHistory = optimizeConversationHistory(params.history);
  const keysToRedact = target.apiKey ? [target.apiKey] : [];

  if (target.kind === 'gemini') {
    const ai = getCachedGeminiClient(target.apiKey, target.baseUrl);
    const contents: { role: 'user' | 'model'; parts: Part[] }[] = optimizedHistory.map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    }));

    const currentParts: Part[] = [...buildGeminiPartsFromAttachments(params.attachments)];
    currentParts.push({
      text:
        params.userMessage.trim() ||
        'Please analyze the attached file(s) thoroughly according to your multimodal analysis protocol.',
    });
    contents.push({ role: 'user', parts: currentParts });

    const thinkingConfig = getGeminiThinkingConfig(modelId);
    const timeoutController = new AbortController();
    const timer = setTimeout(() => timeoutController.abort(new Error('Gemini stream timed out')), 45000);
    const abortListener = () => timeoutController.abort(params.signal?.reason);
    params.signal?.addEventListener('abort', abortListener, { once: true });

    try {
      const stream = await ai.models.generateContentStream({
        model: modelId,
        contents,
        config: {
          systemInstruction: params.systemInstruction,
          abortSignal: timeoutController.signal,
          ...(thinkingConfig ? { thinkingConfig } : {}),
          ...(params.useSearchGrounding ? { tools: [{ googleSearch: {} }] } : {}),
        },
      });

      const collectedSources = new Map<string, GroundingSourceInfo>();
      const retrievedAtIso = new Date().toISOString();
      let usage: AiTokenUsage | undefined;
      let emittedTextChunks = 0;
      let lastFinishReason = '';
      for await (const chunk of stream) {
        if (timeoutController.signal.aborted) break;
        const finishReason = chunk.candidates?.[0]?.finishReason;
        if (finishReason) {
          lastFinishReason = String(finishReason);
        }
        if (chunk.text) {
          emittedTextChunks += 1;
          params.onChunk(chunk.text);
        }
        if (chunk.usageMetadata) {
          usage = {
            inputTokens: chunk.usageMetadata.promptTokenCount,
            outputTokens: chunk.usageMetadata.candidatesTokenCount,
            totalTokens: chunk.usageMetadata.totalTokenCount,
          };
        }
        collectGroundingSourcesFromMetadata(
          chunk.candidates?.[0]?.groundingMetadata,
          collectedSources,
          retrievedAtIso
        );
      }
      if (collectedSources.size > 0 && params.onSources) {
        params.onSources(Array.from(collectedSources.values()));
      }
      if (emittedTextChunks === 0 && !params.signal?.aborted) {
        const filteredHint =
          lastFinishReason && /SAFETY|RECITATION|BLOCKLIST|PROHIBITED/i.test(lastFinishReason)
            ? `Response was filtered (${lastFinishReason}). Try rephrasing your prompt or removing sensitive terms.`
            : `${target.label} completed without generating text. Please retry or switch models.`;
        throw new AiProviderError(filteredHint, {
          statusCode: 502,
          code: 'UPSTREAM_ERROR',
          retryable: true,
        });
      }
      return usage;
    } catch (err) {
      if (err instanceof AiProviderError) {
        throw err;
      }
      if (params.signal?.aborted) {
        throw new AiProviderError('Generation cancelled by user.', {
          statusCode: 499,
          code: 'TIMEOUT',
          retryable: false,
        });
      }
      const rawMsg = err instanceof Error ? err.message : 'Gemini streaming error.';
      const errStatus =
        typeof err === 'object' && err !== null && 'status' in err && typeof (err as { status: unknown }).status === 'number'
          ? (err as { status: number }).status
          : 500;
      if (rawMsg.toLowerCase().includes('timed out')) {
        throw new AiProviderError('Gemini took too long to respond. Try Gemini 3.5 Flash Lite or retry.', {
          statusCode: 504,
          code: 'TIMEOUT',
          retryable: true,
        });
      }
      throw classifyHttpError(errStatus, rawMsg, target.label, keysToRedact);
    } finally {
      clearTimeout(timer);
      params.signal?.removeEventListener('abort', abortListener);
    }
  }

  // OpenAI-compatible SSE stream (OpenRouter, Groq, Cerebras, or Custom Endpoint)
  const { baseUrl, label, supportsVision, isOpenRouter, apiKey } = target;

  const userContent = buildOpenAiUserContent(
    params.userMessage.trim() || 'Please analyze the attached file(s) thoroughly.',
    params.attachments,
    supportsVision,
    label
  );

  const openAiMessages = [
    { role: 'system', content: params.systemInstruction },
    ...optimizedHistory.map((m) => ({ role: m.role, content: m.content })),
    { role: 'user', content: userContent },
  ];

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }
  if (isOpenRouter) {
    headers['HTTP-Referer'] = params.refererUrl || process.env.APP_URL || 'http://localhost:3000';
    headers['X-Title'] = 'BLOOM Social Media Co-Pilot';
  }

  const startStreamRequest = async (includeUsageOption: boolean): Promise<globalThis.Response> => {
    try {
      return await fetchWithTimeout(
        `${baseUrl}/chat/completions`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            model: modelId,
            messages: openAiMessages,
            stream: true,
            ...(includeUsageOption ? { stream_options: { include_usage: true } } : {}),
          }),
        },
        45000,
        params.signal
      );
    } catch (err) {
      if (params.signal?.aborted) {
        throw new AiProviderError('Generation cancelled by user.', {
          statusCode: 499,
          code: 'TIMEOUT',
          retryable: false,
        });
      }
      const msg = err instanceof Error ? err.message : 'Network error';
      if (msg.toLowerCase().includes('timed out')) {
        throw new AiProviderError(`${label} request timed out.`, {
          statusCode: 504,
          code: 'TIMEOUT',
          retryable: true,
        });
      }
      throw new AiProviderError(redactSecrets(`${label} connection error: ${msg}`, keysToRedact), {
        statusCode: 502,
        code: 'UNAVAILABLE',
        retryable: true,
      });
    }
  };

  let res = await startStreamRequest(true);
  if (!res.ok && res.status === 400) {
    const errText = await res.text();
    if (/stream_options|include_usage|unknown parameter/i.test(errText)) {
      res = await startStreamRequest(false);
    } else {
      throw classifyHttpError(res.status, errText, label, keysToRedact);
    }
  }

  if (!res.ok) {
    throw classifyHttpError(res.status, await res.text(), label, keysToRedact);
  }

  const reader = res.body?.getReader();
  if (!reader) {
    throw new AiProviderError(`${label} streaming body unavailable.`, {
      statusCode: 502,
      code: 'UPSTREAM_ERROR',
      retryable: true,
    });
  }

  const decoder = new TextDecoder();
  let buffer = '';
  let sawSseEvent = false;
  let emittedTextChunks = 0;
  let rawNonSseBuffer = '';
  let usage: AiTokenUsage | undefined;

  const processSseLine = (rawLine: string): boolean => {
    const line = rawLine.trim();
    if (!line) return false;
    if (line.startsWith(':')) return false; // SSE keepalive comment
    if (!line.startsWith('data:')) {
      if (!sawSseEvent) {
        rawNonSseBuffer += line;
      }
      return false;
    }
    sawSseEvent = true;
    const dataStr = line.slice(5).trim();
    if (!dataStr || dataStr === '[DONE]') {
      return dataStr === '[DONE]';
    }
    try {
      const parsed = JSON.parse(dataStr) as {
        choices?: Array<{
          delta?: { content?: string | Array<{ text?: string }> };
          message?: { content?: string | Array<{ text?: string }> };
        }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
        x_groq?: { usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number } };
        error?: { message?: string } | string;
      };
      if (parsed.error) {
        const errMsg =
          typeof parsed.error === 'string'
            ? parsed.error
            : parsed.error.message || `${label} stream returned an error.`;
        throw new AiProviderError(redactSecrets(errMsg, [apiKey]), {
          statusCode: 502,
          code: 'UPSTREAM_ERROR',
          retryable: true,
        });
      }
      const usageBlock = parsed.usage || parsed.x_groq?.usage;
      if (usageBlock) {
        usage = {
          inputTokens: usageBlock.prompt_tokens,
          outputTokens: usageBlock.completion_tokens,
          totalTokens: usageBlock.total_tokens,
        };
      }
      const rawDelta = parsed.choices?.[0]?.delta?.content ?? parsed.choices?.[0]?.message?.content;
      const delta =
        typeof rawDelta === 'string'
          ? rawDelta
          : Array.isArray(rawDelta)
          ? rawDelta.map((part) => (typeof part?.text === 'string' ? part.text : '')).join('')
          : '';
      if (delta) {
        emittedTextChunks += 1;
        params.onChunk(delta);
      }
    } catch (e) {
      if (e instanceof AiProviderError) throw e;
      // Ignore incomplete keepalive JSON noise
    }
    return false;
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() || '';

    for (const rawLine of lines) {
      if (processSseLine(rawLine)) return usage;
    }
  }

  // Flush final decoded bytes and trailing buffered line
  buffer += decoder.decode();
  if (buffer.trim()) {
    if (processSseLine(buffer)) return usage;
  }

  // Detect HTTP 200 non-SSE JSON error bodies (some gateways return `{ "error": ... }` instead of SSE)
  if (!sawSseEvent && rawNonSseBuffer.trim().startsWith('{')) {
    try {
      const errObj = JSON.parse(rawNonSseBuffer.trim()) as {
        error?: { message?: string } | string;
        message?: string;
      };
      const errMsg =
        typeof errObj.error === 'string'
          ? errObj.error
          : errObj.error?.message || errObj.message;
      if (errMsg) {
        throw new AiProviderError(redactSecrets(errMsg, [apiKey]), {
          statusCode: 502,
          code: 'UPSTREAM_ERROR',
          retryable: true,
        });
      }
    } catch (e) {
      if (e instanceof AiProviderError) throw e;
    }
  }

  if (emittedTextChunks === 0 && !params.signal?.aborted) {
    throw new AiProviderError(
      `${label} ended without returning any message text. Please retry or switch models.`,
      { statusCode: 502, code: 'UPSTREAM_ERROR', retryable: true }
    );
  }

  return usage;
}

export async function executeStreamingChat(params: StreamChatParams): Promise<{
  providerId: AiProviderId;
  modelId: string;
  usage?: AiTokenUsage;
  groundingFallbackReason?: string;
  usedFallback?: { fromProvider: AiProviderId; fromModel: string; toProvider: AiProviderId; toModel: string; reason: string };
}> {
  const { providerId, modelId, fallbackMode } = params.selection;
  const startedAt = Date.now();
  params.onStatus?.({ providerId, modelId });

  let emittedAnyChunk = false;
  const wrappedParams: StreamChatParams = {
    ...params,
    onChunk: (txt) => {
      emittedAnyChunk = true;
      params.onChunk(txt);
    },
  };

  try {
    const usage = await withProviderConcurrencyLimit(providerId, () =>
      withTransientRetry(
        () => runSingleProviderStream(providerId, modelId, wrappedParams),
        {
          maxRetries: 2,
          baseDelayMs: 500,
          signal: params.signal,
          canRetry: (err) =>
            !emittedAnyChunk && err instanceof AiProviderError && err.retryable,
        }
      )
    );
    logProviderOutcome({ kind: 'chat', providerId, modelId, outcome: 'ok', latencyMs: Date.now() - startedAt });
    return { providerId, modelId, usage };
  } catch (err) {
    const primaryErr =
      err instanceof AiProviderError
        ? err
        : new AiProviderError(err instanceof Error ? err.message : 'Streaming failed.', {
            statusCode: 500,
            code: 'UPSTREAM_ERROR',
            retryable: false,
          });

    // If Live Web Search grounding hit quota/rate-limit or is unsupported on this key, retry without grounding first
    if (
      params.useSearchGrounding &&
      !emittedAnyChunk &&
      !params.signal?.aborted &&
      (primaryErr.code === 'RATE_LIMIT' ||
        primaryErr.code === 'QUOTA_EXHAUSTED' ||
        primaryErr.code === 'UNSUPPORTED_CAPABILITY' ||
        primaryErr.code === 'UNAVAILABLE')
    ) {
      const groundingReason =
        'Live Web Search grounding quota is unavailable on this API key — answered from brand & multimodal context without live web sources.';
      try {
        params.onStatus?.({
          providerId,
          modelId,
          note: groundingReason,
        });
        const usage = await withProviderConcurrencyLimit(providerId, () =>
          runSingleProviderStream(providerId, modelId, {
            ...wrappedParams,
            useSearchGrounding: false,
          })
        );
        logProviderOutcome({ kind: 'chat', providerId, modelId, outcome: 'fallback', code: 'GROUNDING_BYPASS', latencyMs: Date.now() - startedAt });
        return {
          providerId,
          modelId,
          usage,
          groundingFallbackReason: groundingReason,
          usedFallback: {
            fromProvider: providerId,
            fromModel: modelId,
            toProvider: providerId,
            toModel: modelId,
            reason: groundingReason,
          },
        };
      } catch {
        // Fall through to standard free model fallback below
      }
    }

    const hasImages = params.attachments.some((a) => a.mimeType.startsWith('image/'));
    const hasBinaryNonImage = params.attachments.some(
      (a) => Boolean(a.base64Data) && !a.mimeType.startsWith('image/')
    );
    const canTryFallback =
      !emittedAnyChunk &&
      !params.signal?.aborted &&
      fallbackMode === 'auto_free' &&
      (primaryErr.retryable ||
        primaryErr.code === 'QUOTA_EXHAUSTED' ||
        primaryErr.code === 'UNSUPPORTED_CAPABILITY');

    if (canTryFallback) {
      const candidates = getFreeFallbackCandidates(providerId, hasImages, hasBinaryNonImage, modelId);
      for (const cand of candidates) {
        if (isModelPaid(cand.providerId, cand.modelId)) continue;
        try {
          params.onStatus?.({
            providerId: cand.providerId,
            modelId: cand.modelId,
            note: `Switched from ${providerId} after: ${primaryErr.message}`,
          });
          const usage = await withProviderConcurrencyLimit(cand.providerId, () =>
            runSingleProviderStream(cand.providerId, cand.modelId, {
              ...wrappedParams,
              useSearchGrounding: false,
            })
          );
          logProviderOutcome({ kind: 'chat', providerId: cand.providerId, modelId: cand.modelId, outcome: 'fallback', code: primaryErr.code, latencyMs: Date.now() - startedAt });
          return {
            providerId: cand.providerId,
            modelId: cand.modelId,
            usage,
            usedFallback: {
              fromProvider: providerId,
              fromModel: modelId,
              toProvider: cand.providerId,
              toModel: cand.modelId,
              reason: primaryErr.message,
            },
          };
        } catch {
          // Try next free candidate
        }
      }
    }

    logProviderOutcome({ kind: 'chat', providerId, modelId, outcome: 'error', code: primaryErr.code, latencyMs: Date.now() - startedAt });
    throw primaryErr;
  }
}

// ---------------------------------------------------------------------------
// Unified Structured JSON Execution (Visual Audit, Studio, Calendar, Analytics)
// ---------------------------------------------------------------------------
export interface StructuredGenParams {
  selection: AiSelectionConfig;
  systemInstruction?: string;
  prompt: string;
  attachments?: IncomingAttachment[];
  geminiSchema: Schema;
  jsonExampleShape: string;
  useSearchGrounding?: boolean;
  refererUrl?: string;
  validateAndNormalize?: (raw: unknown) => Record<string, unknown>;
}

function escapeControlCharsInsideStrings(input: string): string {
  let out = '';
  let inString = false;
  let escaped = false;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (escaped) {
      out += ch;
      escaped = false;
      continue;
    }
    if (ch === '\\') {
      out += ch;
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      out += ch;
      continue;
    }
    if (inString) {
      if (ch === '\n') {
        out += '\\n';
        continue;
      }
      if (ch === '\r') {
        out += '\\r';
        continue;
      }
      if (ch === '\t') {
        out += '\\t';
        continue;
      }
      const code = ch.charCodeAt(0);
      if (code < 0x20) {
        continue;
      }
    }
    out += ch;
  }
  return out;
}

function stripTrailingCommasOutsideStrings(input: string): string {
  let out = '';
  let inString = false;
  let escaped = false;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (escaped) {
      out += ch;
      escaped = false;
      continue;
    }
    if (ch === '\\' && inString) {
      out += ch;
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      out += ch;
      continue;
    }
    if (!inString && ch === ',') {
      let j = i + 1;
      while (j < input.length && /\s/.test(input[j])) j++;
      if (input[j] === '}' || input[j] === ']') {
        continue;
      }
    }
    out += ch;
  }
  return out;
}

function extractBalancedJsonCandidate(text: string): string | null {
  const start = text.indexOf('{');
  if (start === -1) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === '\\' && inString) {
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (!inString) {
      if (ch === '{') depth++;
      else if (ch === '}') {
        depth--;
        if (depth === 0) {
          return text.slice(start, i + 1);
        }
      }
    }
  }

  const lastBrace = text.lastIndexOf('}');
  if (lastBrace > start) {
    return text.slice(start, lastBrace + 1);
  }
  return null;
}

export function extractJsonObject(rawText: string, providerLabel = 'AI Model'): Record<string, unknown> {
  const cleaned = String(rawText || '').replace(/^\uFEFF/, '').trim();
  if (!cleaned) {
    throw new AiProviderError(`${providerLabel} returned an empty JSON response.`, {
      statusCode: 502,
      code: 'UPSTREAM_ERROR',
      retryable: true,
    });
  }

  const candidates: string[] = [];
  const fenceRegex = /```(?:json)?\s*([\s\S]*?)```/gi;
  let match: RegExpExecArray | null;
  while ((match = fenceRegex.exec(cleaned)) !== null) {
    if (match[1]?.trim()) {
      candidates.push(match[1].trim());
    }
  }
  candidates.push(cleaned);

  for (const cand of candidates) {
    const attempts = [cand];
    const balanced = extractBalancedJsonCandidate(cand);
    if (balanced && balanced !== cand) {
      attempts.push(balanced);
    }

    for (const attempt of attempts) {
      try {
        const parsed = JSON.parse(attempt);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          return parsed as Record<string, unknown>;
        }
      } catch {
        // Try light syntax repair (trailing commas & literal control characters inside strings)
        try {
          const repaired = stripTrailingCommasOutsideStrings(escapeControlCharsInsideStrings(attempt));
          const parsed = JSON.parse(repaired);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            return parsed as Record<string, unknown>;
          }
        } catch {
          // Continue to next candidate
        }
      }
    }
  }

  throw new AiProviderError(
    `${providerLabel} did not return a valid JSON object. Retry or switch to another model.`,
    { statusCode: 502, code: 'UPSTREAM_ERROR', retryable: true }
  );
}

async function runSingleStructuredGeneration(
  providerId: AiProviderId,
  modelId: string,
  params: StructuredGenParams
): Promise<{ data: Record<string, unknown>; sources: GroundingSourceInfo[] }> {
  const target = resolveExecutionTarget(providerId, modelId);
  const sysInstruction = params.systemInstruction || BLOOM_MASTER_SYSTEM_PROMPT;
  const keysToRedact = target.apiKey ? [target.apiKey] : [];

  if (target.kind === 'gemini') {
    const label = target.label;
    const ai = getCachedGeminiClient(target.apiKey, target.baseUrl);
    const useSearch = Boolean(params.useSearchGrounding);
    const promptText = useSearch
      ? `${params.prompt}\n\nIMPORTANT OUTPUT FORMAT: Return ONLY a valid raw JSON object matching this exact structure (no markdown fences, no commentary outside JSON):\n${params.jsonExampleShape}`
      : params.prompt;
    const parts: Part[] = [...buildGeminiPartsFromAttachments(params.attachments), { text: promptText }];
    const thinkingConfig = getGeminiThinkingConfig(modelId);

    const timeoutController = new AbortController();
    const timer = setTimeout(() => timeoutController.abort(new Error('Gemini generation timed out')), 55000);

    try {
      const response = await ai.models.generateContent({
        model: modelId,
        contents: { parts },
        config: {
          systemInstruction: sysInstruction,
          abortSignal: timeoutController.signal,
          ...(thinkingConfig ? { thinkingConfig } : {}),
          ...(useSearch
            ? { tools: [{ googleSearch: {} }] }
            : {
                responseMimeType: 'application/json',
                responseSchema: params.geminiSchema,
              }),
        },
      });

      const rawText = (response.text ?? '').trim();
      if (!rawText) {
        throw new AiProviderError(`${label} returned an empty response (possibly filtered). Please retry.`, {
          statusCode: 502,
          code: 'UPSTREAM_ERROR',
          retryable: true,
        });
      }

      const collectedSources = new Map<string, GroundingSourceInfo>();
      if (useSearch) {
        collectGroundingSourcesFromMetadata(
          response.candidates?.[0]?.groundingMetadata,
          collectedSources,
          new Date().toISOString()
        );
      }

      const parsed = extractJsonObject(rawText, label);
      const normalized = params.validateAndNormalize ? params.validateAndNormalize(parsed) : parsed;
      return {
        data: normalized,
        sources: Array.from(collectedSources.values()),
      };
    } catch (err) {
      if (err instanceof AiProviderError) {
        throw err;
      }
      const rawMsg = err instanceof Error ? err.message : 'Gemini JSON generation failed.';
      const errStatus =
        typeof err === 'object' && err !== null && 'status' in err && typeof (err as { status: unknown }).status === 'number'
          ? (err as { status: number }).status
          : 500;
      if (rawMsg.toLowerCase().includes('timed out')) {
        throw new AiProviderError('Request timed out waiting for Gemini.', {
          statusCode: 504,
          code: 'TIMEOUT',
          retryable: true,
        });
      }
      throw classifyHttpError(errStatus, rawMsg, label, keysToRedact);
    } finally {
      clearTimeout(timer);
    }
  }

  // OpenAI-compatible JSON generation (OpenRouter, Groq, Cerebras, or Custom Endpoint)
  const { baseUrl, label, supportsVision, supportsJson: useResponseFormat, isOpenRouter, apiKey } = target;

  const strictPrompt = `${params.prompt}\n\nIMPORTANT OUTPUT FORMAT: Return ONLY a valid raw JSON object matching this exact structure (no markdown fences, no commentary):\n${params.jsonExampleShape}`;
  const userContent = buildOpenAiUserContent(strictPrompt, params.attachments, supportsVision, label);

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }
  if (isOpenRouter) {
    headers['HTTP-Referer'] = params.refererUrl || process.env.APP_URL || 'http://localhost:3000';
    headers['X-Title'] = 'BLOOM Social Media Co-Pilot';
  }

  const callCompletion = async (includeResponseFormat: boolean) => {
    let res: globalThis.Response;
    try {
      res = await fetchWithTimeout(
        `${baseUrl}/chat/completions`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            model: modelId,
            messages: [
              { role: 'system', content: sysInstruction },
              { role: 'user', content: userContent },
            ],
            ...(includeResponseFormat ? { response_format: { type: 'json_object' } } : {}),
          }),
        },
        45000
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Network error';
      if (msg.toLowerCase().includes('timed out')) {
        throw new AiProviderError(`${label} structured generation timed out.`, {
          statusCode: 504,
          code: 'TIMEOUT',
          retryable: true,
        });
      }
      throw new AiProviderError(redactSecrets(`${label} connection error: ${msg}`, keysToRedact), {
        statusCode: 502,
        code: 'UNAVAILABLE',
        retryable: true,
      });
    }
    return res;
  };

  let res = await callCompletion(useResponseFormat);

  // If upstream rejects response_format (common on certain OpenRouter/custom models), retry once without it
  if (!res.ok && useResponseFormat && (res.status === 400 || res.status === 422)) {
    const errText = await res.text();
    const lowerErr = errText.toLowerCase();
    if (
      lowerErr.includes('response_format') ||
      lowerErr.includes('json_object') ||
      lowerErr.includes('structured_outputs') ||
      lowerErr.includes('unsupported')
    ) {
      res = await callCompletion(false);
    } else {
      throw classifyHttpError(res.status, errText, label, keysToRedact);
    }
  }

  const data = await safeReadJsonResponse<{
    choices?: Array<{ message?: { content?: string | Array<{ text?: string }> } }>;
    error?: { message?: string } | string;
  }>(res, label, keysToRedact);

  if (data.error) {
    const errMsg =
      typeof data.error === 'string'
        ? data.error
        : data.error.message || `${label} returned an error.`;
    throw new AiProviderError(redactSecrets(errMsg, keysToRedact), {
      statusCode: 502,
      code: 'UPSTREAM_ERROR',
      retryable: true,
    });
  }

  const rawContent = data.choices?.[0]?.message?.content;
  const rawText =
    typeof rawContent === 'string'
      ? rawContent
      : Array.isArray(rawContent)
      ? rawContent.map((part) => (typeof part?.text === 'string' ? part.text : '')).join('')
      : '';
  if (!rawText.trim()) {
    throw new AiProviderError(`${label} returned empty model content instead of JSON.`, {
      statusCode: 502,
      code: 'UPSTREAM_ERROR',
      retryable: true,
    });
  }

  const parsed = extractJsonObject(rawText, label);
  return {
    data: params.validateAndNormalize ? params.validateAndNormalize(parsed) : parsed,
    sources: [],
  };
}

export async function executeStructuredGeneration(params: StructuredGenParams): Promise<{
  data: Record<string, unknown>;
  sources: GroundingSourceInfo[];
  retrievedAt: string;
  meta: {
    providerId: AiProviderId;
    modelId: string;
    groundingUnavailableReason?: string;
    usedFallback?: {
      fromProvider: AiProviderId;
      fromModel: string;
      toProvider: AiProviderId;
      toModel: string;
      reason: string;
    };
  };
}> {
  const { providerId, modelId, fallbackMode } = params.selection;
  const sig = buildRequestSignature({
    providerId,
    modelId,
    prompt: params.prompt,
    systemInstruction: params.systemInstruction,
    useSearchGrounding: params.useSearchGrounding,
    attachments: params.attachments,
  });

  const existingInFlight = inFlightStructuredRequests.get(sig);
  if (existingInFlight) {
    return (await existingInFlight) as ReturnType<typeof executeStructuredGeneration>;
  }

  const requireVision = Boolean(params.attachments?.some((a) => a.mimeType.startsWith('image/')));
  const requireBinaryNonImage = Boolean(
    params.attachments?.some((a) => Boolean(a.base64Data) && !a.mimeType.startsWith('image/'))
  );
  const startedAt = Date.now();

  const runPromise = (async () => {
    try {
      const result = await withProviderConcurrencyLimit(providerId, () =>
        withTransientRetry(
          () => runSingleStructuredGeneration(providerId, modelId, params),
          { maxRetries: 2, baseDelayMs: 500 }
        )
      );
      logProviderOutcome({ kind: 'structured', providerId, modelId, outcome: 'ok', latencyMs: Date.now() - startedAt });
      return {
        data: result.data,
        sources: result.sources,
        retrievedAt: new Date().toISOString(),
        meta: { providerId, modelId },
      };
    } catch (err) {
      const primaryErr =
        err instanceof AiProviderError
          ? err
          : new AiProviderError(err instanceof Error ? err.message : 'Generation failed.', {
              statusCode: 500,
              code: 'UPSTREAM_ERROR',
              retryable: false,
            });

      // If Search Grounding hit quota/rate-limit or is unsupported, retry cleanly without grounding on the same model
      if (
        params.useSearchGrounding &&
        (primaryErr.code === 'RATE_LIMIT' ||
          primaryErr.code === 'QUOTA_EXHAUSTED' ||
          primaryErr.code === 'UNSUPPORTED_CAPABILITY' ||
          primaryErr.code === 'UNAVAILABLE')
      ) {
        const groundingReason =
          'Live Google Search grounding quota is unavailable on this API key; generated structured output without live web citations.';
        try {
          const result = await withProviderConcurrencyLimit(providerId, () =>
            runSingleStructuredGeneration(providerId, modelId, {
              ...params,
              useSearchGrounding: false,
            })
          );
          logProviderOutcome({ kind: 'structured', providerId, modelId, outcome: 'fallback', code: 'GROUNDING_BYPASS', latencyMs: Date.now() - startedAt });
          return {
            data: result.data,
            sources: [],
            retrievedAt: new Date().toISOString(),
            meta: {
              providerId,
              modelId,
              groundingUnavailableReason: groundingReason,
            },
          };
        } catch {
          // Fall through to model fallback below
        }
      }

      if (
        fallbackMode === 'auto_free' &&
        (primaryErr.retryable ||
          primaryErr.code === 'QUOTA_EXHAUSTED' ||
          primaryErr.code === 'UNSUPPORTED_CAPABILITY')
      ) {
        const candidates = getFreeFallbackCandidates(
          providerId,
          requireVision,
          requireBinaryNonImage,
          modelId
        );
        for (const cand of candidates) {
          if (isModelPaid(cand.providerId, cand.modelId)) continue;
          try {
            const result = await withProviderConcurrencyLimit(cand.providerId, () =>
              runSingleStructuredGeneration(cand.providerId, cand.modelId, {
                ...params,
                useSearchGrounding: false,
              })
            );
            logProviderOutcome({ kind: 'structured', providerId: cand.providerId, modelId: cand.modelId, outcome: 'fallback', code: primaryErr.code, latencyMs: Date.now() - startedAt });
            return {
              data: result.data,
              sources: result.sources,
              retrievedAt: new Date().toISOString(),
              meta: {
                providerId: cand.providerId,
                modelId: cand.modelId,
                usedFallback: {
                  fromProvider: providerId,
                  fromModel: modelId,
                  toProvider: cand.providerId,
                  toModel: cand.modelId,
                  reason: primaryErr.message,
                },
              },
            };
          } catch {
            // Continue to next candidate
          }
        }
      }

      logProviderOutcome({ kind: 'structured', providerId, modelId, outcome: 'error', code: primaryErr.code, latencyMs: Date.now() - startedAt });
      throw primaryErr;
    }
  })();

  inFlightStructuredRequests.set(sig, runPromise);
  try {
    return await runPromise;
  } finally {
    if (inFlightStructuredRequests.get(sig) === runPromise) {
      inFlightStructuredRequests.delete(sig);
    }
  }
}

const IMAGE_GENERATION_MODEL_CANDIDATES = [
  'gemini-3.1-flash-lite-image',
  'gemini-2.5-flash-image',
] as const;

export async function generateCreativeImage(params: {
  selection: AiSelectionConfig;
  prompt: string;
  aspectRatio?: '1:1' | '4:5' | '9:16' | '16:9' | '2:3';
  referenceImageBase64?: string;
  referenceImageMimeType?: string;
}): Promise<{
  generated: boolean;
  imageDataUrl?: string;
  mimeType?: string;
  modelId: string;
  providerId?: AiProviderId;
  attemptedModels: string[];
  errorCode?: string;
  unavailableReason?: string;
}> {
  const startedAt = Date.now();
  // Collect unique Gemini-compatible targets in priority order
  const candidateProviders: AiProviderId[] = [];
  const pushProvider = (pid: AiProviderId) => {
    if (candidateProviders.includes(pid)) return;
    try {
      const t = resolveExecutionTarget(pid, IMAGE_GENERATION_MODEL_CANDIDATES[0]);
      if (t.kind === 'gemini') candidateProviders.push(pid);
    } catch {
      // Skip unconfigured provider
    }
  };

  if (
    params.selection.providerId === 'gemini_custom' ||
    params.selection.providerId === 'gemini_default' ||
    isCustomProviderId(params.selection.providerId)
  ) {
    pushProvider(params.selection.providerId);
  }
  if (params.selection.fallbackMode !== 'off') {
    pushProvider('gemini_custom');
    pushProvider('gemini_default');
  }

  if (candidateProviders.length === 0) {
    return {
      generated: false,
      modelId: IMAGE_GENERATION_MODEL_CANDIDATES[0],
      attemptedModels: [],
      errorCode: 'NOT_CONFIGURED',
      unavailableReason:
        'No Gemini API key is configured for AI image generation. Showing interactive HTML/CSS & SVG preview instead.',
    };
  }

  const aspectRatio = params.aspectRatio || '1:1';
  const attemptedModels: string[] = [];
  let lastErrorCode = 'UPSTREAM_ERROR';
  let lastReason = 'AI image generation is unavailable right now.';

  for (const providerId of candidateProviders) {
    const target = resolveExecutionTarget(providerId, IMAGE_GENERATION_MODEL_CANDIDATES[0]);
    const ai = getCachedGeminiClient(target.apiKey, target.baseUrl);
    const parts: Part[] = [];
    if (params.referenceImageBase64 && params.referenceImageMimeType) {
      parts.push({
        inlineData: {
          data: params.referenceImageBase64,
          mimeType: params.referenceImageMimeType,
        },
      });
    }
    parts.push({ text: params.prompt });

    for (const imageModelId of IMAGE_GENERATION_MODEL_CANDIDATES) {
      attemptedModels.push(`${providerId}:${imageModelId}`);
      const timeoutController = new AbortController();
      const timer = setTimeout(() => timeoutController.abort(new Error('Image generation timed out')), 35000);
      try {
        const response = await withProviderConcurrencyLimit(`img:${providerId}`, () =>
          ai.models.generateContent({
            model: imageModelId,
            contents: { parts },
            config: {
              abortSignal: timeoutController.signal,
              imageConfig: {
                aspectRatio,
              },
            },
          })
        );

        const respParts = response.candidates?.[0]?.content?.parts || [];
        for (const part of respParts) {
          if ((part as { thought?: boolean }).thought) continue;
          if (part.inlineData?.data) {
            const mime = part.inlineData.mimeType || 'image/png';
            logProviderOutcome({ kind: 'image', providerId, modelId: imageModelId, outcome: 'ok', latencyMs: Date.now() - startedAt });
            return {
              generated: true,
              imageDataUrl: `data:${mime};base64,${part.inlineData.data}`,
              mimeType: mime,
              modelId: imageModelId,
              providerId,
              attemptedModels,
            };
          }
        }
        lastErrorCode = 'UPSTREAM_ERROR';
        lastReason = `${imageModelId} completed without returning image bytes on ${target.label}.`;
      } catch (err) {
        const rawMsg = err instanceof Error ? err.message : 'Image generation failed.';
        const errStatus =
          typeof err === 'object' && err !== null && 'status' in err && typeof (err as { status: unknown }).status === 'number'
            ? (err as { status: number }).status
            : 500;
        const classified = classifyHttpError(errStatus, rawMsg, target.label, target.apiKey ? [target.apiKey] : []);
        lastErrorCode = classified.code;
        if (classified.code === 'QUOTA_EXHAUSTED' || classified.code === 'RATE_LIMIT') {
          lastReason = `${target.label} image generation (${imageModelId}) quota is exhausted or rate-limited.`;
          // If billing/project quota is exhausted on this provider key, skip other image models on the same exhausted key
          if (classified.code === 'QUOTA_EXHAUSTED') {
            clearTimeout(timer);
            break;
          }
        } else {
          lastReason = classified.message;
        }
      } finally {
        clearTimeout(timer);
      }
    }
  }

  logProviderOutcome({
    kind: 'image',
    providerId: candidateProviders[0],
    modelId: IMAGE_GENERATION_MODEL_CANDIDATES[0],
    outcome: 'error',
    code: lastErrorCode,
    latencyMs: Date.now() - startedAt,
  });

  return {
    generated: false,
    modelId: IMAGE_GENERATION_MODEL_CANDIDATES[0],
    providerId: candidateProviders[0],
    attemptedModels,
    errorCode: lastErrorCode,
    unavailableReason: `${lastReason} Showing editable HTML/CSS & SVG preview instead.`,
  };
}
