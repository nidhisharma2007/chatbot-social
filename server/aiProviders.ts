import crypto from 'crypto';
import { GoogleGenAI, Part, ThinkingLevel, Schema } from '@google/genai';
import {
  AiProviderId,
  CustomAiProviderId,
  CustomProviderApiFormat,
  CustomProviderRecord,
  getCustomProvider,
  getProviderKey,
  getProviderVaultMeta,
  isCustomProviderId,
  isManagedKeyProvider,
  listCustomProviders,
  ManagedKeyProviderId,
  redactSecrets,
  updateProviderTestResult,
} from './aiVault.js';
import { BLOOM_MASTER_SYSTEM_PROMPT, IncomingAttachment } from './bloomPrompt.js';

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
    | 'UNAVAILABLE'
    | 'TIMEOUT'
    | 'UNSUPPORTED_CAPABILITY'
    | 'NOT_CONFIGURED'
    | 'UPSTREAM_ERROR';
  retryable: boolean;

  constructor(
    message: string,
    opts: {
      statusCode: number;
      code: AiProviderError['code'];
      retryable: boolean;
    }
  ) {
    super(redactSecrets(message));
    this.statusCode = opts.statusCode;
    this.code = opts.code;
    this.retryable = opts.retryable;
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

function classifyHttpError(
  status: number,
  rawText: string,
  providerLabel: string,
  keysToRedact: string[] = []
): AiProviderError {
  const extracted = extractUpstreamErrorMessage(rawText);
  const cleanText = redactSecrets(extracted || rawText, keysToRedact);
  const lower = cleanText.toLowerCase();

  if (status === 401 || status === 403 || lower.includes('api_key_invalid') || lower.includes('invalid api key') || lower.includes('unauthorized')) {
    return new AiProviderError(
      `${providerLabel} API key was rejected or lacks permission. Please verify the key in AI Providers.`,
      { statusCode: 401, code: 'AUTH_INVALID', retryable: false }
    );
  }
  if (status === 429 || lower.includes('rate limit') || lower.includes('resource_exhausted') || lower.includes('quota')) {
    return new AiProviderError(
      `${providerLabel} rate limit or quota reached. Retry shortly or switch to another free model.`,
      { statusCode: 429, code: 'RATE_LIMIT', retryable: true }
    );
  }
  if (status === 503 || status === 502 || status === 504 || lower.includes('unavailable') || lower.includes('overloaded') || lower.includes('high demand')) {
    return new AiProviderError(
      `${providerLabel} is temporarily overloaded (${status}). You can retry or switch providers.`,
      { statusCode: 503, code: 'UNAVAILABLE', retryable: true }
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
  const rawText = await res.text();
  if (!res.ok) {
    throw classifyHttpError(res.status, rawText, providerLabel, keysToRedact);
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
      const envKey = process.env.GEMINI_API_KEY?.trim();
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
  const defaultConfigured = Boolean(process.env.GEMINI_API_KEY?.trim());
  const customMeta = getProviderVaultMeta('gemini_custom');
  const openrouterMeta = getProviderVaultMeta('openrouter');
  const groqMeta = getProviderVaultMeta('groq');
  const cerebrasMeta = getProviderVaultMeta('cerebras');

  // Pre-warm OpenRouter public catalog cleanly without blocking if offline
  let openrouterModels =
    dynamicModelCache.get('openrouter')?.models || CURATED_OPENROUTER_FREE_DEFAULTS;
  if (!dynamicModelCache.get('openrouter')) {
    try {
      openrouterModels = await fetchOpenRouterModels(false);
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
  const baseDelayMs = opts.baseDelayMs ?? 450;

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

      const isRateLimit = err instanceof AiProviderError && err.code === 'RATE_LIMIT';
      const factor = isRateLimit ? 1.8 : 1;
      const delay = Math.round(baseDelayMs * Math.pow(2, attempt) * factor + Math.random() * 180);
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
  requireVision = false
): FallbackCandidate[] {
  const candidates: FallbackCandidate[] = [];

  if (excludeProviderId !== 'gemini_default' && process.env.GEMINI_API_KEY?.trim()) {
    candidates.push({
      providerId: 'gemini_default',
      providerName: 'Default Gemini',
      modelId: 'gemini-3.5-flash-lite',
      modelName: 'Gemini 3.5 Flash Lite',
      tier: 'free-tier',
    });
  }

  if (excludeProviderId !== 'gemini_custom' && getProviderKey('gemini_custom')) {
    candidates.push({
      providerId: 'gemini_custom',
      providerName: 'Personal Gemini Key',
      modelId: 'gemini-3.5-flash-lite',
      modelName: 'Gemini 3.5 Flash Lite',
      tier: 'free-tier',
    });
  }

  if (excludeProviderId !== 'openrouter' && getProviderKey('openrouter')) {
    candidates.push({
      providerId: 'openrouter',
      providerName: 'OpenRouter',
      modelId: 'openrouter/free',
      modelName: 'OpenRouter Free Auto-Router',
      tier: 'free',
    });
  }

  if (!requireVision) {
    if (excludeProviderId !== 'groq' && getProviderKey('groq')) {
      const groqCached = dynamicModelCache.get('groq')?.models;
      const firstModel = groqCached?.[0] || CURATED_GROQ_DEFAULTS[0];
      candidates.push({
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
      candidates.push({
        providerId: 'cerebras',
        providerName: 'Cerebras Inference',
        modelId: firstModel.id,
        modelName: firstModel.name,
        tier: 'free-tier',
      });
    }
  }

  return candidates;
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
      parts.push({
        inlineData: {
          mimeType: file.mimeType || 'application/octet-stream',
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
    const key = process.env.GEMINI_API_KEY?.trim();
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
export interface StreamChatParams {
  selection: AiSelectionConfig;
  systemInstruction: string;
  history: ChatTurn[];
  userMessage: string;
  attachments: IncomingAttachment[];
  useSearchGrounding: boolean;
  signal?: AbortSignal;
  onChunk: (text: string) => void;
  onSources?: (sources: { title: string; uri: string }[]) => void;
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

      const collectedSources = new Map<string, { title: string; uri: string }>();
      let usage: AiTokenUsage | undefined;
      for await (const chunk of stream) {
        if (timeoutController.signal.aborted) break;
        if (chunk.text) {
          params.onChunk(chunk.text);
        }
        if (chunk.usageMetadata) {
          usage = {
            inputTokens: chunk.usageMetadata.promptTokenCount,
            outputTokens: chunk.usageMetadata.candidatesTokenCount,
            totalTokens: chunk.usageMetadata.totalTokenCount,
          };
        }
        const groundingChunks = chunk.candidates?.[0]?.groundingMetadata?.groundingChunks;
        if (groundingChunks) {
          for (const gc of groundingChunks) {
            if (gc.web?.uri) {
              collectedSources.set(gc.web.uri, {
                title: gc.web.title || gc.web.uri,
                uri: gc.web.uri,
              });
            }
          }
        }
      }
      if (collectedSources.size > 0 && params.onSources) {
        params.onSources(Array.from(collectedSources.values()));
      }
      return usage;
    } catch (err) {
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
    headers['HTTP-Referer'] = process.env.APP_URL || 'http://localhost:3000';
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
        choices?: Array<{ delta?: { content?: string }; message?: { content?: string } }>;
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
      const delta = parsed.choices?.[0]?.delta?.content ?? parsed.choices?.[0]?.message?.content;
      if (delta) {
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

  return usage;
}

export async function executeStreamingChat(params: StreamChatParams): Promise<{
  providerId: AiProviderId;
  modelId: string;
  usage?: AiTokenUsage;
  usedFallback?: { fromProvider: AiProviderId; fromModel: string; toProvider: AiProviderId; toModel: string; reason: string };
}> {
  const { providerId, modelId, fallbackMode } = params.selection;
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
    const usage = await withTransientRetry(
      () => runSingleProviderStream(providerId, modelId, wrappedParams),
      {
        maxRetries: 2,
        baseDelayMs: 450,
        signal: params.signal,
        canRetry: (err) =>
          !emittedAnyChunk && err instanceof AiProviderError && err.retryable,
      }
    );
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

    const hasImages = params.attachments.some((a) => a.mimeType.startsWith('image/'));
    const canTryFallback =
      !emittedAnyChunk &&
      !params.signal?.aborted &&
      fallbackMode === 'auto_free' &&
      (primaryErr.retryable || primaryErr.code === 'UNSUPPORTED_CAPABILITY');

    if (canTryFallback) {
      const candidates = getFreeFallbackCandidates(providerId, hasImages);
      for (const cand of candidates) {
        if (isModelPaid(cand.providerId, cand.modelId)) continue;
        try {
          params.onStatus?.({
            providerId: cand.providerId,
            modelId: cand.modelId,
            note: `Switched from ${providerId} after: ${primaryErr.message}`,
          });
          const usage = await runSingleProviderStream(cand.providerId, cand.modelId, wrappedParams);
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
): Promise<Record<string, unknown>> {
  const target = resolveExecutionTarget(providerId, modelId);
  const sysInstruction = params.systemInstruction || BLOOM_MASTER_SYSTEM_PROMPT;
  const keysToRedact = target.apiKey ? [target.apiKey] : [];

  if (target.kind === 'gemini') {
    const label = target.label;
    const ai = getCachedGeminiClient(target.apiKey, target.baseUrl);
    const parts: Part[] = [...buildGeminiPartsFromAttachments(params.attachments), { text: params.prompt }];
    const thinkingConfig = getGeminiThinkingConfig(modelId);

    const timeoutController = new AbortController();
    const timer = setTimeout(() => timeoutController.abort(new Error('Gemini generation timed out')), 45000);

    try {
      const response = await ai.models.generateContent({
        model: modelId,
        contents: { parts },
        config: {
          systemInstruction: sysInstruction,
          abortSignal: timeoutController.signal,
          ...(thinkingConfig ? { thinkingConfig } : {}),
          responseMimeType: 'application/json',
          responseSchema: params.geminiSchema,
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

      const parsed = extractJsonObject(rawText, label);
      return params.validateAndNormalize ? params.validateAndNormalize(parsed) : parsed;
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
    headers['HTTP-Referer'] = process.env.APP_URL || 'http://localhost:3000';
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
  if (!res.ok && useResponseFormat && res.status === 400) {
    const errText = await res.text();
    const lowerErr = errText.toLowerCase();
    if (
      lowerErr.includes('response_format') ||
      lowerErr.includes('json_object') ||
      lowerErr.includes('structured_outputs')
    ) {
      res = await callCompletion(false);
    } else {
      throw classifyHttpError(res.status, errText, label, keysToRedact);
    }
  }

  const data = await safeReadJsonResponse<{
    choices?: Array<{ message?: { content?: string } }>;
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

  const rawText = data.choices?.[0]?.message?.content;
  if (typeof rawText !== 'string' || !rawText.trim()) {
    throw new AiProviderError(`${label} returned empty model content instead of JSON.`, {
      statusCode: 502,
      code: 'UPSTREAM_ERROR',
      retryable: true,
    });
  }

  const parsed = extractJsonObject(rawText, label);
  return params.validateAndNormalize ? params.validateAndNormalize(parsed) : parsed;
}

export async function executeStructuredGeneration(params: StructuredGenParams): Promise<{
  data: Record<string, unknown>;
  meta: {
    providerId: AiProviderId;
    modelId: string;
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
  const requireVision = Boolean(params.attachments?.some((a) => a.mimeType.startsWith('image/')));

  try {
    const data = await withTransientRetry(
      () => runSingleStructuredGeneration(providerId, modelId, params),
      { maxRetries: 2, baseDelayMs: 500 }
    );
    return { data, meta: { providerId, modelId } };
  } catch (err) {
    const primaryErr =
      err instanceof AiProviderError
        ? err
        : new AiProviderError(err instanceof Error ? err.message : 'Generation failed.', {
            statusCode: 500,
            code: 'UPSTREAM_ERROR',
            retryable: false,
          });

    if (
      fallbackMode === 'auto_free' &&
      (primaryErr.retryable || primaryErr.code === 'UNSUPPORTED_CAPABILITY')
    ) {
      const candidates = getFreeFallbackCandidates(providerId, requireVision);
      for (const cand of candidates) {
        if (isModelPaid(cand.providerId, cand.modelId)) continue;
        try {
          const data = await runSingleStructuredGeneration(cand.providerId, cand.modelId, params);
          return {
            data,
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

    throw primaryErr;
  }
}
