import express, { NextFunction, Request, Response } from 'express';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { Type } from '@google/genai';
import {
  AiProviderId,
  CustomAiProviderId,
  CustomProviderApiFormat,
  getCustomProvider,
  getProviderKey,
  isCustomProviderId,
  isManagedKeyProvider,
  redactSecrets,
  removeCustomProvider,
  removeProviderKey,
  saveProviderKey,
  upsertCustomProvider,
  validateCustomBaseUrl,
} from './server/aiVault.js';
import {
  BLOOM_MASTER_SYSTEM_PROMPT,
  ComparisonBrandInput,
  formatAnalysisScopeDirective,
  formatBrandContext,
  formatComparisonBrandsDirective,
  IncomingAttachment,
  IncomingBrand,
} from './server/bloomPrompt.js';
import {
  AiProviderError,
  AiSelectionConfig,
  executeStreamingChat,
  executeStructuredGeneration,
  FallbackMode,
  fetchOpenAiCompatibleModels,
  fetchOpenRouterModels,
  GEMINI_CUSTOM_MODELS,
  GEMINI_DEFAULT_MODELS,
  getAllProvidersSummary,
  getFreeFallbackCandidates,
  testCustomEndpointConfig,
  testProviderConnection,
} from './server/aiProviders.js';
import {
  validateAnalyticsInsightsResult,
  validateCalendarResult,
  validateCompetitorIntelResult,
  validateCsvPromptResult,
  validatePostDeepDiveResult,
  validateQuickPostsResult,
  validateStudioResult,
  validateVisualAuditResult,
  verifyCsvPromptResponseAgainstContext,
} from './server/bloomSchemas.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: '35mb', strict: false }));

// Catch malformed JSON request bodies before Express emits HTML error pages
app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
  if (
    err instanceof SyntaxError &&
    typeof err === 'object' &&
    err !== null &&
    'status' in err &&
    (err as { status?: number }).status === 400
  ) {
    return res.status(400).json({
      error: 'Invalid JSON request payload.',
      code: 'INVALID_JSON',
    });
  }
  return next(err);
});

// Require plain JSON objects on /api POST/PUT/PATCH requests with bodies
app.use('/api', (req: Request, res: Response, next: NextFunction) => {
  if (req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH') {
    if (req.body === null || typeof req.body !== 'object' || Array.isArray(req.body)) {
      return res.status(400).json({
        error: 'Request payload must be a JSON object.',
        code: 'INVALID_JSON',
      });
    }
  }
  return next();
});

const VALID_BUILTIN_PROVIDERS: AiProviderId[] = [
  'gemini_default',
  'gemini_custom',
  'openrouter',
  'groq',
  'cerebras',
];

function isValidProviderSelection(id: string | undefined): id is AiProviderId {
  if (!id) return false;
  if (VALID_BUILTIN_PROVIDERS.includes(id as AiProviderId)) return true;
  return isCustomProviderId(id) && Boolean(getCustomProvider(id));
}

function resolveSelection(raw?: Partial<AiSelectionConfig> | null): AiSelectionConfig {
  const providerId: AiProviderId = isValidProviderSelection(raw?.providerId)
    ? raw.providerId
    : 'gemini_default';

  let modelId = typeof raw?.modelId === 'string' && raw.modelId.trim() ? raw.modelId.trim() : '';
  if (!modelId) {
    if (providerId === 'gemini_default') modelId = 'gemini-4-hydrogen';
    else if (providerId === 'gemini_custom') modelId = 'gemini-3.5-flash-lite';
    else if (providerId === 'openrouter') modelId = 'openrouter/free';
    else if (providerId === 'groq') modelId = 'llama-3.3-70b-versatile';
    else if (providerId === 'cerebras') modelId = 'llama3.1-8b';
    else if (isCustomProviderId(providerId)) {
      modelId = getCustomProvider(providerId)?.defaultModelId || 'gpt-4o-mini';
    }
  }

  const fallbackMode: FallbackMode =
    raw?.fallbackMode === 'auto_free' || raw?.fallbackMode === 'off' || raw?.fallbackMode === 'ask'
      ? raw.fallbackMode
      : 'ask';

  return { providerId, modelId, fallbackMode };
}

function sendAiJsonError(
  err: unknown,
  res: Response,
  selection: AiSelectionConfig,
  requireVision = false
) {
  const safeMessage = redactSecrets(
    err instanceof Error ? err.message : 'Unexpected server error calling AI provider.'
  );
  console.error('BLOOM AI route error:', safeMessage);

  const statusCode = err instanceof AiProviderError ? err.statusCode : 500;
  const code = err instanceof AiProviderError ? err.code : 'UPSTREAM_ERROR';
  const fallbackCandidates =
    selection.fallbackMode !== 'off'
      ? getFreeFallbackCandidates(selection.providerId, requireVision)
      : [];

  return res.status(statusCode).json({
    error: safeMessage,
    code,
    canFallback: fallbackCandidates.length > 0,
    fallbackCandidates,
  });
}

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Provider Registry, Key Management & Dynamic Model Discovery
// ---------------------------------------------------------------------------
app.get('/api/bloom/providers', async (_req: Request, res: Response) => {
  try {
    const providers = await getAllProvidersSummary();
    return res.json({ providers });
  } catch (err) {
    return res.status(500).json({
      error: redactSecrets(err instanceof Error ? err.message : 'Failed to load AI providers.'),
    });
  }
});

app.get('/api/bloom/providers/:providerId/models', async (req: Request, res: Response) => {
  const providerId = String(req.params.providerId || '');
  const forceRefresh = req.query.refresh === 'true';

  try {
    if (providerId === 'gemini_default') {
      return res.json({ models: GEMINI_DEFAULT_MODELS });
    }
    if (providerId === 'gemini_custom') {
      return res.json({ models: GEMINI_CUSTOM_MODELS });
    }
    if (providerId === 'openrouter') {
      const models = await fetchOpenRouterModels(forceRefresh);
      return res.json({ models });
    }
    if (providerId === 'groq' || providerId === 'cerebras') {
      const key = getProviderKey(providerId);
      if (!key) {
        return res.status(400).json({
          error: `Connect your ${providerId === 'groq' ? 'Groq' : 'Cerebras'} API key first to fetch its live model list.`,
        });
      }
      const models = await fetchOpenAiCompatibleModels(providerId, key, forceRefresh);
      return res.json({ models });
    }
    if (isCustomProviderId(providerId)) {
      const custom = getCustomProvider(providerId);
      if (!custom) {
        return res.status(404).json({ error: 'Custom provider not found.' });
      }
      const key = getProviderKey(providerId) || '';
      if (custom.requiresKey && !key) {
        return res.status(400).json({ error: `Connect your ${custom.name} API key first.` });
      }
      if (custom.apiFormat === 'gemini') {
        return res.json({
          models: [
            {
              id: custom.defaultModelId,
              name: custom.defaultModelId,
              tier: 'default',
              isPaid: false,
              speedHint: 'balanced',
              supportsVision: true,
              supportsJson: true,
              note: `Custom Gemini endpoint (${custom.name})`,
            },
            ...GEMINI_CUSTOM_MODELS.filter((m) => m.id !== custom.defaultModelId),
          ],
        });
      }
      const models = await fetchOpenAiCompatibleModels(providerId, key, forceRefresh, {
        baseUrl: custom.baseUrl,
        label: custom.name,
        defaultModelId: custom.defaultModelId,
        supportsVision: custom.supportsVision,
      });
      return res.json({ models });
    }
    return res.status(400).json({ error: 'Unknown provider.' });
  } catch (err) {
    const msg = redactSecrets(err instanceof Error ? err.message : 'Failed to fetch models.');
    const status = err instanceof AiProviderError ? err.statusCode : 502;
    return res.status(status).json({ error: msg });
  }
});

app.post('/api/bloom/providers/test', async (req: Request, res: Response) => {
  const { providerId, apiKey } = req.body as {
    providerId?: string;
    apiKey?: string;
  };

  if (!isValidProviderSelection(providerId)) {
    return res.status(400).json({ ok: false, error: 'Invalid provider ID.' });
  }

  const result = await testProviderConnection(
    providerId,
    typeof apiKey === 'string' && apiKey.trim() ? apiKey.trim() : undefined
  );
  return res.status(result.ok ? 200 : 400).json(result);
});

app.post('/api/bloom/providers/custom', async (req: Request, res: Response) => {
  const {
    id,
    name = '',
    apiFormat = 'openai_compatible',
    baseUrl = '',
    defaultModelId = '',
    apiKey = '',
    supportsVision = false,
    requiresKey = true,
    validateFirst = true,
  } = req.body as {
    id?: string;
    name?: string;
    apiFormat?: CustomProviderApiFormat;
    baseUrl?: string;
    defaultModelId?: string;
    apiKey?: string;
    supportsVision?: boolean;
    requiresKey?: boolean;
    validateFirst?: boolean;
  };

  const trimmedKey = typeof apiKey === 'string' ? apiKey.trim() : '';
  const cleanName = typeof name === 'string' ? name.trim() : '';
  const cleanModel = typeof defaultModelId === 'string' ? defaultModelId.trim() : '';
  const format: CustomProviderApiFormat = apiFormat === 'gemini' ? 'gemini' : 'openai_compatible';

  if (!cleanName || !cleanModel) {
    return res.status(400).json({ ok: false, error: 'Provider name and Model ID are required.' });
  }

  let validatedBaseUrl = '';
  try {
    validatedBaseUrl =
      format === 'gemini' && !String(baseUrl || '').trim()
        ? 'https://generativelanguage.googleapis.com'
        : validateCustomBaseUrl(baseUrl);
  } catch (err) {
    return res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Invalid API Base URL.',
    });
  }

  try {
    let testResult: { ok: boolean; message: string; models?: unknown[] } = {
      ok: true,
      message: 'Custom provider & API key saved encrypted on server.',
    };

    if (validateFirst) {
      testResult = await testCustomEndpointConfig({
        providerId: id && isCustomProviderId(id) ? (id as CustomAiProviderId) : undefined,
        name: cleanName,
        apiFormat: format,
        baseUrl: validatedBaseUrl,
        defaultModelId: cleanModel,
        supportsVision: Boolean(supportsVision),
        requiresKey: Boolean(requiresKey),
        apiKey: trimmedKey,
      });
      if (!testResult.ok) {
        return res.status(400).json({
          ok: false,
          error: redactSecrets(testResult.message, trimmedKey ? [trimmedKey] : []),
        });
      }
    }

    const saved = upsertCustomProvider({
      id,
      name: cleanName,
      apiFormat: format,
      baseUrl: validatedBaseUrl,
      defaultModelId: cleanModel,
      supportsVision: Boolean(supportsVision),
      requiresKey: Boolean(requiresKey),
      ...(trimmedKey ? { apiKey: trimmedKey } : {}),
      testStatus: { ok: testResult.ok, message: testResult.message },
    });

    const providers = await getAllProvidersSummary();
    const providerSummary = providers.find((p) => p.id === saved.id);

    return res.json({
      ok: true,
      provider: providerSummary,
      message: testResult.message,
    });
  } catch (err) {
    return res.status(400).json({
      ok: false,
      error: redactSecrets(
        err instanceof Error ? err.message : 'Unable to save custom AI provider.',
        trimmedKey ? [trimmedKey] : []
      ),
    });
  }
});

app.delete('/api/bloom/providers/custom/:providerId', (req: Request, res: Response) => {
  const providerId = String(req.params.providerId || '');
  if (!isCustomProviderId(providerId)) {
    return res.status(400).json({ error: 'Invalid custom provider ID.' });
  }
  const removed = removeCustomProvider(providerId);
  return res.json({ ok: true, removed });
});

app.post('/api/bloom/providers/key', async (req: Request, res: Response) => {
  const { providerId, apiKey, validateFirst = true } = req.body as {
    providerId?: string;
    apiKey?: string;
    validateFirst?: boolean;
  };

  if (!providerId || !isManagedKeyProvider(providerId)) {
    return res.status(400).json({ error: 'Provider does not accept user-supplied keys.' });
  }
  if (typeof apiKey !== 'string' || apiKey.trim().length < 4) {
    return res.status(400).json({ error: 'Please enter a valid API key (minimum 4 characters).' });
  }

  const trimmedKey = apiKey.trim();

  try {
    let testResult: { ok: boolean; message: string; models?: unknown[] } = {
      ok: true,
      message: 'API key stored encrypted on server.',
    };

    if (validateFirst) {
      testResult = await testProviderConnection(providerId, trimmedKey);
      if (!testResult.ok) {
        return res.status(401).json({
          ok: false,
          error: redactSecrets(testResult.message, [trimmedKey]),
        });
      }
    }

    const saved = saveProviderKey(providerId, trimmedKey, {
      ok: testResult.ok,
      message: testResult.message,
    });

    return res.json({
      ok: true,
      providerId,
      maskedKey: saved.maskedKey,
      updatedAt: saved.updatedAt,
      message: testResult.message,
      models: testResult.models,
    });
  } catch (err) {
    return res.status(400).json({
      ok: false,
      error: redactSecrets(err instanceof Error ? err.message : 'Failed to store API key.', [trimmedKey]),
    });
  }
});

app.delete('/api/bloom/providers/key/:providerId', (req: Request, res: Response) => {
  const providerId = String(req.params.providerId || '');
  if (!isManagedKeyProvider(providerId)) {
    return res.status(400).json({ error: 'Invalid provider ID.' });
  }
  const removed = removeProviderKey(providerId);
  return res.json({ ok: true, removed });
});

// ---------------------------------------------------------------------------
// 1. Streaming Multimodal Co-Pilot Chat (Multi-Model + Optimized Context + Fallback)
// ---------------------------------------------------------------------------
app.post('/api/bloom/chat', async (req: Request, res: Response) => {
  const body = (req.body || {}) as Record<string, unknown>;
  const messages = Array.isArray(body.messages)
    ? (body.messages as { role: 'user' | 'assistant'; content: string }[])
    : [];
  const userMessage = typeof body.userMessage === 'string' ? body.userMessage : '';
  const attachments = Array.isArray(body.attachments)
    ? (body.attachments as IncomingAttachment[])
    : [];
  const platforms = Array.isArray(body.platforms)
    ? (body.platforms as unknown[]).filter((p): p is string => typeof p === 'string')
    : [];
  const analysisMode = body.analysisMode === 'individual' ? 'individual' : 'cross';
  const focusedPlatform = typeof body.focusedPlatform === 'string' ? body.focusedPlatform : '';
  const brand =
    body.brand && typeof body.brand === 'object' && !Array.isArray(body.brand)
      ? (body.brand as IncomingBrand)
      : null;
  const comparisonBrands = Array.isArray(body.comparisonBrands)
    ? (body.comparisonBrands as ComparisonBrandInput[])
    : [];
  const analyticsContext = typeof body.analyticsContext === 'string' ? body.analyticsContext : '';
  const useSearchGrounding = Boolean(body.useSearchGrounding);
  const aiConfig =
    body.aiConfig && typeof body.aiConfig === 'object' && !Array.isArray(body.aiConfig)
      ? (body.aiConfig as Partial<AiSelectionConfig>)
      : null;

  if (!userMessage.trim() && attachments.length === 0) {
    return res.status(400).json({ error: 'Please provide a message or upload a file.' });
  }

  const selection = resolveSelection(aiConfig);
  const effectivePlatforms =
    analysisMode === 'individual' && focusedPlatform ? [focusedPlatform] : platforms;
  const scopeDirective = formatAnalysisScopeDirective(
    analysisMode,
    focusedPlatform,
    effectivePlatforms
  );

  const analyticsDirective = analyticsContext
    ? `\nRECENT UPLOADED ANALYTICS SUMMARY FOR ${brand?.name || 'ACTIVE BRAND'}:\n${analyticsContext.slice(0, 3500)}`
    : `\nUPLOADED ANALYTICS STATUS FOR ${brand?.name || 'ACTIVE BRAND'}: No analytics dataset uploaded for this brand yet. Never invent past performance numbers or copy metrics from any other brand.`;

  const comparisonDirective = formatComparisonBrandsDirective(brand, comparisonBrands);

  const systemInstruction = `${BLOOM_MASTER_SYSTEM_PROMPT}${formatBrandContext(brand)}${comparisonDirective}${scopeDirective}${analyticsDirective}

At the very top of your response, include a single concise line in the format:
Active Modes: Strategy, Creator (listing whichever of Strategy, Creator, Analyst, Visual, Planner apply to this turn)
Then leave a blank line and deliver your full response.`;

  const abortController = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) {
      abortController.abort();
    }
  });

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const writeEvent = (payload: Record<string, unknown>) => {
    if (!res.writableEnded) {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    }
  };

  try {
    const customCfg = isCustomProviderId(selection.providerId)
      ? getCustomProvider(selection.providerId)
      : null;
    const isGeminiProvider =
      selection.providerId === 'gemini_default' ||
      selection.providerId === 'gemini_custom' ||
      customCfg?.apiFormat === 'gemini';

    const outcome = await executeStreamingChat({
      selection,
      systemInstruction,
      history: messages,
      userMessage,
      attachments,
      useSearchGrounding: useSearchGrounding && isGeminiProvider,
      signal: abortController.signal,
      onStatus: (info) => {
        writeEvent({ type: 'status', ...info });
      },
      onChunk: (text) => {
        writeEvent({ type: 'chunk', text });
      },
      onSources: (sources) => {
        writeEvent({ type: 'sources', sources });
      },
    });

    if (outcome.usedFallback) {
      writeEvent({ type: 'fallback', ...outcome.usedFallback });
    }
    writeEvent({
      type: 'done',
      providerId: outcome.providerId,
      modelId: outcome.modelId,
      ...(outcome.usage ? { usage: outcome.usage } : {}),
    });
    res.end();
  } catch (err) {
    if (abortController.signal.aborted) {
      if (!res.writableEnded) res.end();
      return;
    }

    const safeMessage = redactSecrets(
      err instanceof Error ? err.message : 'Streaming failed.'
    );
    const code = err instanceof AiProviderError ? err.code : 'UPSTREAM_ERROR';
    const hasImages = attachments.some((a) => a.mimeType.startsWith('image/'));
    const fallbackCandidates =
      selection.fallbackMode !== 'off'
        ? getFreeFallbackCandidates(selection.providerId, hasImages)
        : [];

    writeEvent({
      type: 'error',
      error: safeMessage,
      code,
      canFallback: fallbackCandidates.length > 0,
      fallbackCandidates,
    });
    res.end();
  }
});

// ---------------------------------------------------------------------------
// 2. Computer Vision & Creative Director Visual Audit
// ---------------------------------------------------------------------------
app.post('/api/bloom/visual-audit', async (req: Request, res: Response) => {
  const selection = resolveSelection(req.body?.aiConfig);
  try {
    const {
      imageBase64,
      mimeType = 'image/jpeg',
      contextNotes = '',
      targetPlatform = 'Instagram',
      brand = null,
    } = req.body as {
      imageBase64?: string;
      mimeType?: string;
      contextNotes?: string;
      targetPlatform?: string;
      brand?: IncomingBrand | null;
    };

    if (!imageBase64) {
      return res.status(400).json({ error: 'Please upload a creative image to run a visual audit.' });
    }

    const prompt = `Analyze this uploaded visual creative for ${targetPlatform}.
User Context / Objective: ${contextNotes || 'General social media performance and creative effectiveness audit.'}
${formatBrandContext(brand)}
Examine only what is visibly present in the image. Do not assume an attractive design automatically produces high engagement. Provide an honest, actionable Creative Director and Computer Vision audit plus a concrete redesigned creative direction.`;

    const { data, meta } = await executeStructuredGeneration({
      selection,
      prompt,
      attachments: [{ name: 'creative', mimeType, kind: 'image', base64Data: imageBase64 }],
      geminiSchema: {
        type: Type.OBJECT,
        properties: {
          creativeType: { type: Type.STRING },
          overallEvaluation: { type: Type.STRING },
          composition: {
            type: Type.OBJECT,
            properties: {
              subjectPlacement: { type: Type.STRING },
              framing: { type: Type.STRING },
              visualHierarchy: { type: Type.STRING },
              background: { type: Type.STRING },
              lightingContrast: { type: Type.STRING },
              balanceNegativeSpace: { type: Type.STRING },
            },
            required: ['subjectPlacement', 'framing', 'visualHierarchy', 'background', 'lightingContrast', 'balanceNegativeSpace'],
          },
          design: {
            type: Type.OBJECT,
            properties: {
              colorPalette: { type: Type.STRING },
              typographyReadability: { type: Type.STRING },
              brandingConsistency: { type: Type.STRING },
              layout: { type: Type.STRING },
            },
            required: ['colorPalette', 'typographyReadability', 'brandingConsistency', 'layout'],
          },
          marketingEffectiveness: {
            type: Type.OBJECT,
            properties: {
              firstImpression: { type: Type.STRING },
              attentionPotential: { type: Type.STRING },
              messageClarity: { type: Type.STRING },
              audienceRelevance: { type: Type.STRING },
              visualStorytelling: { type: Type.STRING },
              ctaVisibility: { type: Type.STRING },
            },
            required: ['firstImpression', 'attentionPotential', 'messageClarity', 'audienceRelevance', 'visualStorytelling', 'ctaVisibility'],
          },
          strengths: { type: Type.ARRAY, items: { type: Type.STRING } },
          weaknesses: { type: Type.ARRAY, items: { type: Type.STRING } },
          improvementOpportunities: { type: Type.ARRAY, items: { type: Type.STRING } },
          recommendedChanges: { type: Type.ARRAY, items: { type: Type.STRING } },
          redesignedDirection: {
            type: Type.OBJECT,
            properties: {
              conceptTitle: { type: Type.STRING },
              creativeDirection: { type: Type.STRING },
              compositionLayout: { type: Type.STRING },
              colorPalette: { type: Type.STRING },
              typography: { type: Type.STRING },
              textOverlay: { type: Type.STRING },
              visualStorytelling: { type: Type.STRING },
              editingNotes: { type: Type.STRING },
            },
            required: [
              'conceptTitle',
              'creativeDirection',
              'compositionLayout',
              'colorPalette',
              'typography',
              'textOverlay',
              'visualStorytelling',
              'editingNotes',
            ],
          },
        },
        required: [
          'creativeType',
          'overallEvaluation',
          'composition',
          'design',
          'marketingEffectiveness',
          'strengths',
          'weaknesses',
          'improvementOpportunities',
          'recommendedChanges',
          'redesignedDirection',
        ],
      },
      jsonExampleShape:
        '{"creativeType":"","overallEvaluation":"","composition":{"subjectPlacement":"","framing":"","visualHierarchy":"","background":"","lightingContrast":"","balanceNegativeSpace":""},"design":{"colorPalette":"","typographyReadability":"","brandingConsistency":"","layout":""},"marketingEffectiveness":{"firstImpression":"","attentionPotential":"","messageClarity":"","audienceRelevance":"","visualStorytelling":"","ctaVisibility":""},"strengths":[""],"weaknesses":[""],"improvementOpportunities":[""],"recommendedChanges":[""],"redesignedDirection":{"conceptTitle":"","creativeDirection":"","compositionLayout":"","colorPalette":"","typography":"","textOverlay":"","visualStorytelling":"","editingNotes":""}}',
      validateAndNormalize: validateVisualAuditResult,
    });

    return res.json({ ...data, _aiMeta: meta });
  } catch (err) {
    return sendAiJsonError(err, res, selection, true);
  }
});

// ---------------------------------------------------------------------------
// 3. Content Generation & Storyboard Studio
// ---------------------------------------------------------------------------
app.post('/api/bloom/studio', async (req: Request, res: Response) => {
  const selection = resolveSelection(req.body?.aiConfig);
  try {
    const bodyObj = (req.body || {}) as Record<string, unknown>;
    const topic = typeof bodyObj.topic === 'string' ? bodyObj.topic : '';
    const objective =
      typeof bodyObj.objective === 'string' && bodyObj.objective.trim()
        ? bodyObj.objective
        : 'Engagement & Reach';
    const deliverableType =
      bodyObj.deliverableType === 'video_storyboard' || bodyObj.deliverableType === 'hooks_seo'
        ? bodyObj.deliverableType
        : 'multi_platform_pack';
    const rawPlatforms = Array.isArray(bodyObj.platforms)
      ? bodyObj.platforms.filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
      : [];
    const platforms = rawPlatforms.length > 0 ? rawPlatforms : ['Instagram', 'TikTok'];
    const analysisMode = bodyObj.analysisMode === 'individual' ? 'individual' : 'cross';
    const focusedPlatform =
      typeof bodyObj.focusedPlatform === 'string' ? bodyObj.focusedPlatform : '';
    const durationTarget =
      typeof bodyObj.durationTarget === 'string' && bodyObj.durationTarget.trim()
        ? bodyObj.durationTarget
        : '45 seconds';
    const brand =
      bodyObj.brand && typeof bodyObj.brand === 'object' && !Array.isArray(bodyObj.brand)
        ? (bodyObj.brand as IncomingBrand)
        : null;

    if (!topic.trim()) {
      return res.status(400).json({ error: 'Please describe a topic, product, or campaign concept.' });
    }

    const effectivePlatforms =
      analysisMode === 'individual' && focusedPlatform ? [focusedPlatform] : platforms;
    const scopeDirective = formatAnalysisScopeDirective(
      analysisMode,
      focusedPlatform,
      effectivePlatforms
    );

    const prompt = `Create a complete Content Studio production pack.
Deliverable Focus: ${deliverableType}
Topic / Concept: ${topic}
Primary Objective: ${objective}
Target Platforms: ${effectivePlatforms.join(', ')}
Video Target Duration (if applicable): ${durationTarget}
${formatBrandContext(brand)}
${scopeDirective}
Rules:
- Create genuinely distinct, platform-native deliverables in platformPacks for EACH platform in [${effectivePlatforms.join(', ')}]. If in Individual Platform Mode (${effectivePlatforms.length === 1 ? effectivePlatforms[0] : 'single platform'}), focus deeply on that single platform's native formats (e.g., if YouTube: Long-Form Video + Shorts angle + Thumbnail Concept + Tags; if Instagram: Reel/Carousel/Stories; if LinkedIn: Document/Thought-Leadership; if X: Thread + Commentary) and if helpful provide 2 distinct native format variations for that same platform.
- For each platformPack, also populate visualHeadline (max 9 punchy words for the graphic cover), visualSubtext (max 14 words supporting line), visualKicker (2-4 word label), visualStyle ('editorial_photo' | 'bold_typography' | 'data_card' | 'quote_frame'), and aspectRatio ('4:5' for Instagram, '9:16' for TikTok/Shorts/Pinterest/Snapchat, '16:9' for YouTube/LinkedIn/X, '1:1' for Facebook/Threads).
- Generate 5 scroll-stopping hook variations tailored strictly to [${effectivePlatforms.join(', ')}] with clear psychological rationale (whyItWorks) without misleading clickbait.
- If deliverableType is 'video_storyboard' or video platforms are included, generate a detailed 5-to-7 scene storyboard with exact durations, camera angles, subject movements, on-screen text, voiceover, and transitions, plus B-roll and editing instructions. Otherwise storyboard can have 3 concise visual keyframe concepts.
- Include social SEO strategy with primary keywords, search intent, 4 SEO-friendly titles, and an optimized description.`;

    const { data, meta } = await executeStructuredGeneration({
      selection,
      prompt,
      geminiSchema: {
        type: Type.OBJECT,
        properties: {
          deliverableType: { type: Type.STRING },
          title: { type: Type.STRING },
          summary: { type: Type.STRING },
          platformPacks: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                platform: { type: Type.STRING },
                format: { type: Type.STRING },
                hook: { type: Type.STRING },
                body: { type: Type.STRING },
                cta: { type: Type.STRING },
                visualDirection: { type: Type.STRING },
                visualHeadline: { type: Type.STRING },
                visualSubtext: { type: Type.STRING },
                visualKicker: { type: Type.STRING },
                visualStyle: { type: Type.STRING },
                aspectRatio: { type: Type.STRING },
                seoKeywords: { type: Type.ARRAY, items: { type: Type.STRING } },
                hashtags: { type: Type.ARRAY, items: { type: Type.STRING } },
                postingNote: { type: Type.STRING },
              },
              required: [
                'platform',
                'format',
                'hook',
                'body',
                'cta',
                'visualDirection',
                'visualHeadline',
                'visualSubtext',
                'visualKicker',
                'visualStyle',
                'aspectRatio',
                'seoKeywords',
                'hashtags',
                'postingNote',
              ],
            },
          },
          hookVariations: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                hook: { type: Type.STRING },
                angle: { type: Type.STRING },
                whyItWorks: { type: Type.STRING },
              },
              required: ['hook', 'angle', 'whyItWorks'],
            },
          },
          seoStrategy: {
            type: Type.OBJECT,
            properties: {
              primaryKeywords: { type: Type.ARRAY, items: { type: Type.STRING } },
              searchIntent: { type: Type.STRING },
              titles: { type: Type.ARRAY, items: { type: Type.STRING } },
              metaDescription: { type: Type.STRING },
            },
            required: ['primaryKeywords', 'searchIntent', 'titles', 'metaDescription'],
          },
          storyboard: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                sceneNumber: { type: Type.INTEGER },
                duration: { type: Type.STRING },
                visualDescription: { type: Type.STRING },
                cameraAngle: { type: Type.STRING },
                movement: { type: Type.STRING },
                onScreenText: { type: Type.STRING },
                voiceover: { type: Type.STRING },
                transition: { type: Type.STRING },
              },
              required: ['sceneNumber', 'duration', 'visualDescription', 'cameraAngle', 'movement', 'onScreenText', 'voiceover', 'transition'],
            },
          },
          bRollSuggestions: { type: Type.ARRAY, items: { type: Type.STRING } },
          editingInstructions: { type: Type.ARRAY, items: { type: Type.STRING } },
        },
        required: [
          'deliverableType',
          'title',
          'summary',
          'platformPacks',
          'hookVariations',
          'seoStrategy',
          'storyboard',
          'bRollSuggestions',
          'editingInstructions',
        ],
      },
      jsonExampleShape:
        '{"deliverableType":"multi_platform_pack","title":"","summary":"","platformPacks":[{"platform":"Instagram","format":"","hook":"","body":"","cta":"","visualDirection":"","visualHeadline":"","visualSubtext":"","visualKicker":"","visualStyle":"editorial_photo","aspectRatio":"4:5","seoKeywords":[""],"hashtags":[""],"postingNote":""}],"hookVariations":[{"hook":"","angle":"","whyItWorks":""}],"seoStrategy":{"primaryKeywords":[""],"searchIntent":"","titles":[""],"metaDescription":""},"storyboard":[{"sceneNumber":1,"duration":"3s","visualDescription":"","cameraAngle":"","movement":"","onScreenText":"","voiceover":"","transition":""}],"bRollSuggestions":[""],"editingInstructions":[""]}',
      validateAndNormalize: (raw) =>
        validateStudioResult(raw, deliverableType, effectivePlatforms[0] || 'Instagram'),
    });

    return res.json({ ...data, _aiMeta: meta });
  } catch (err) {
    return sendAiJsonError(err, res, selection, false);
  }
});

// ---------------------------------------------------------------------------
// 3b. Quick Multi-Platform Topic Posts + Visual Cards (for Co-Pilot)
// ---------------------------------------------------------------------------
app.post('/api/bloom/quick-posts', async (req: Request, res: Response) => {
  const selection = resolveSelection(req.body?.aiConfig);
  try {
    const {
      topic = '',
      platforms = ['Instagram', 'LinkedIn', 'X'],
      analysisMode = 'cross',
      focusedPlatform = '',
      includeVisuals = true,
      brand = null,
    } = req.body as {
      topic?: string;
      platforms?: string[];
      analysisMode?: 'cross' | 'individual';
      focusedPlatform?: string;
      includeVisuals?: boolean;
      brand?: IncomingBrand | null;
    };

    if (!topic.trim()) {
      return res.status(400).json({ error: 'Please provide a topic for generating posts.' });
    }

    const effectivePlatforms =
      analysisMode === 'individual' && focusedPlatform ? [focusedPlatform] : platforms;
    const scopeDirective = formatAnalysisScopeDirective(
      analysisMode,
      focusedPlatform,
      effectivePlatforms
    );

    const prompt = `Generate ready-to-publish, platform-adapted social media posts for this topic: "${topic}".
Target Platforms: ${effectivePlatforms.join(', ')}
Include Visual Post Graphics: ${includeVisuals ? 'Yes — design a tailored visual graphic spec for each post' : 'Only if the format needs a visual'}
${formatBrandContext(brand)}
${scopeDirective}
Rules:
- Adapt tone, hook, structure, caption/script length, CTA, and hashtags uniquely for [${effectivePlatforms.join(', ')}]. If locked to a single platform in Individual Mode (${effectivePlatforms.length === 1 ? effectivePlatforms[0] : ''}), create 2 distinct native format executions for that single platform (e.g., Reel + Carousel on Instagram, Long-Form + Shorts on YouTube, Thread + Single Post on X).
- Provide a short summary overview in overviewMarkdown (2-3 crisp bullets).
- For every item in platformPacks, provide visualHeadline (punchy 4-9 word graphic title), visualSubtext (concise supporting line), visualKicker, visualStyle ('editorial_photo' | 'bold_typography' | 'data_card' | 'quote_frame'), and aspectRatio ('4:5', '9:16', '16:9', or '1:1').`;

    const { data, meta } = await executeStructuredGeneration({
      selection,
      prompt,
      geminiSchema: {
        type: Type.OBJECT,
        properties: {
          overviewMarkdown: { type: Type.STRING },
          platformPacks: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                platform: { type: Type.STRING },
                format: { type: Type.STRING },
                hook: { type: Type.STRING },
                body: { type: Type.STRING },
                cta: { type: Type.STRING },
                visualDirection: { type: Type.STRING },
                visualHeadline: { type: Type.STRING },
                visualSubtext: { type: Type.STRING },
                visualKicker: { type: Type.STRING },
                visualStyle: { type: Type.STRING },
                aspectRatio: { type: Type.STRING },
                seoKeywords: { type: Type.ARRAY, items: { type: Type.STRING } },
                hashtags: { type: Type.ARRAY, items: { type: Type.STRING } },
                postingNote: { type: Type.STRING },
              },
              required: [
                'platform',
                'format',
                'hook',
                'body',
                'cta',
                'visualDirection',
                'visualHeadline',
                'visualSubtext',
                'visualKicker',
                'visualStyle',
                'aspectRatio',
                'seoKeywords',
                'hashtags',
                'postingNote',
              ],
            },
          },
        },
        required: ['overviewMarkdown', 'platformPacks'],
      },
      jsonExampleShape:
        '{"overviewMarkdown":"","platformPacks":[{"platform":"Instagram","format":"","hook":"","body":"","cta":"","visualDirection":"","visualHeadline":"","visualSubtext":"","visualKicker":"","visualStyle":"editorial_photo","aspectRatio":"4:5","seoKeywords":[""],"hashtags":[""],"postingNote":""}]}',
      validateAndNormalize: (raw) =>
        validateQuickPostsResult(raw, effectivePlatforms[0] || 'Instagram'),
    });

    return res.json({ ...data, _aiMeta: meta });
  } catch (err) {
    return sendAiJsonError(err, res, selection, false);
  }
});

// ---------------------------------------------------------------------------
// 4. Campaign & Content Calendar Generator
// ---------------------------------------------------------------------------
app.post('/api/bloom/calendar', async (req: Request, res: Response) => {
  const selection = resolveSelection(req.body?.aiConfig);
  try {
    const {
      goal = 'Follower Growth & Engagement',
      campaignFocus = '',
      campaignRequirements = '',
      durationDays = 14,
      startDate = new Date().toISOString().slice(0, 10),
      platforms = ['Instagram', 'LinkedIn', 'TikTok'],
      postsPerWeek = 5,
      brand = null,
      csvContext = null,
    } = req.body as {
      goal?: string;
      campaignFocus?: string;
      campaignRequirements?: string;
      durationDays?: number;
      startDate?: string;
      platforms?: string[];
      postsPerWeek?: number;
      brand?: IncomingBrand | null;
      csvContext?: Record<string, unknown> | null;
    };

    if (!campaignFocus.trim()) {
      return res.status(400).json({ error: 'Please specify a campaign theme or topic focus.' });
    }

    const targetCount = Math.min(30, Math.max(5, Math.round((durationDays / 7) * postsPerWeek)));
    const csvGroundingBlock =
      csvContext && typeof csvContext === 'object'
        ? `\nHISTORICAL CSV PERFORMANCE DATA FOR THIS CAMPAIGN:\n${JSON.stringify(csvContext).slice(0, 9000)}\nPrioritize top-performing formats, hooks, and posting patterns verified in the CSV above.`
        : '';
    const requirementsBlock = campaignRequirements.trim()
      ? `\nCampaign Requirements / Special Notes:\n${campaignRequirements.trim().slice(0, 1200)}`
      : '';

    const prompt = `Build a realistic ${durationDays}-day social media content calendar starting ${startDate} with approximately ${targetCount} high-impact scheduled posts distributed across [${platforms.join(', ')}].
Primary Goal: ${goal}
Campaign Focus / Product / Niche: ${campaignFocus}${requirementsBlock}
${formatBrandContext(brand)}${csvGroundingBlock}
Rules:
- Adapt formats and hooks specifically to each platform.
- Honor all Campaign Requirements / Special Notes provided above.
- For recommendedTime, note it as a general audience-window hypothesis (do not claim universal optimal times unless account analytics exist in the CSV).
- Include clear content pillars, creative direction, caption/script briefs, CTAs, weekly themes, batching recommendations, and cross-platform repurposing opportunities.`;

    const { data, meta } = await executeStructuredGeneration({
      selection,
      prompt,
      geminiSchema: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          weeklyThemes: { type: Type.ARRAY, items: { type: Type.STRING } },
          batchingRecommendations: { type: Type.ARRAY, items: { type: Type.STRING } },
          repurposingOpportunities: { type: Type.ARRAY, items: { type: Type.STRING } },
          items: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                date: { type: Type.STRING },
                dayLabel: { type: Type.STRING },
                platform: { type: Type.STRING },
                contentPillar: { type: Type.STRING },
                topic: { type: Type.STRING },
                format: { type: Type.STRING },
                hook: { type: Type.STRING },
                creativeDirection: { type: Type.STRING },
                captionBrief: { type: Type.STRING },
                cta: { type: Type.STRING },
                objective: { type: Type.STRING },
                recommendedTime: { type: Type.STRING },
              },
              required: [
                'date',
                'dayLabel',
                'platform',
                'contentPillar',
                'topic',
                'format',
                'hook',
                'creativeDirection',
                'captionBrief',
                'cta',
                'objective',
                'recommendedTime',
              ],
            },
          },
        },
        required: ['title', 'weeklyThemes', 'batchingRecommendations', 'repurposingOpportunities', 'items'],
      },
      jsonExampleShape:
        '{"title":"","weeklyThemes":[""],"batchingRecommendations":[""],"repurposingOpportunities":[""],"items":[{"date":"2026-12-10","dayLabel":"Day 1","platform":"Instagram","contentPillar":"","topic":"","format":"","hook":"","creativeDirection":"","captionBrief":"","cta":"","objective":"","recommendedTime":""}]}',
      validateAndNormalize: (raw) =>
        validateCalendarResult(raw, goal, startDate, platforms[0] || 'Instagram'),
    });

    return res.json({ ...data, _aiMeta: meta });
  } catch (err) {
    return sendAiJsonError(err, res, selection, false);
  }
});

// ---------------------------------------------------------------------------
// 5. Performance Analytics & 4-Phase Goal Roadmap Analysis
// ---------------------------------------------------------------------------
app.post('/api/bloom/analyze-data', async (req: Request, res: Response) => {
  const selection = resolveSelection(req.body?.aiConfig);
  try {
    const {
      summary,
      platformBreakdown,
      formatBreakdown,
      sampleRows,
      goal = 'Engagement & Conversions',
      analysisMode = 'cross',
      focusedPlatform = '',
      selectedPlatforms = [],
      datasetToPlatformMapping = null,
      brand = null,
    } = req.body as {
      summary: Record<string, unknown>;
      platformBreakdown: Record<string, unknown>[];
      formatBreakdown: Record<string, unknown>[];
      sampleRows: Record<string, unknown>[];
      goal?: string;
      analysisMode?: 'cross' | 'individual';
      focusedPlatform?: string;
      selectedPlatforms?: string[];
      datasetToPlatformMapping?: Record<string, string> | null;
      brand?: IncomingBrand | null;
    };

    if (!summary) {
      return res.status(400).json({ error: 'No analytics summary data provided.' });
    }

    const activePlatList = Array.isArray(selectedPlatforms) && selectedPlatforms.length > 0
      ? selectedPlatforms
      : focusedPlatform
      ? [focusedPlatform]
      : [];

    const scopeDirective = formatAnalysisScopeDirective(
      analysisMode,
      focusedPlatform,
      activePlatList
    );

    const prompt = `Analyze the following verified social media performance dataset (computed directly from the user's uploaded spreadsheet/CSV).
Goal: ${goal}
${analysisMode === 'individual' && focusedPlatform ? `ISOLATED PLATFORM FOCUS: ${focusedPlatform} ONLY.` : `CROSS-PLATFORM DATASET COMPARISON (${activePlatList.join(' vs ') || 'All Uploaded Platforms'})`}
${datasetToPlatformMapping ? `DATASET TO PLATFORM MAPPING:\n${JSON.stringify(datasetToPlatformMapping, null, 2)}` : ''}
${formatBrandContext(brand)}
${scopeDirective}
VERIFIED DATASET SUMMARY:
${JSON.stringify(summary, null, 2)}

PLATFORM BREAKDOWN:
${JSON.stringify(platformBreakdown, null, 2)}

FORMAT BREAKDOWN:
${JSON.stringify(formatBreakdown, null, 2)}

TOP & SAMPLE POSTS:
${JSON.stringify(sampleRows.slice(0, 25), null, 2)}

Instructions:
- Never fabricate metrics not present in the JSON above. If platform-specific metrics like watch time, CTR, saves, follower growth, impressions, or posting hour are absent, state that clearly rather than inventing numbers.
- Respect metric compatibility: do not equate Instagram/Facebook Reach, YouTube Views, and LinkedIn Impressions as identical metrics — call out each platform's own exposure metric definition explicitly.
- Clearly separate verified statistical findings (verifiedFindings) from AI-generated estimates/hypotheses (aiEstimates).
- Provide a 4-phase Goal-Based Strategy Roadmap (Phase 1 – Research & Foundation, Phase 2 – Content Development, Phase 3 – Growth & Distribution, Phase 4 – Performance Optimization) grounded in these actual numbers${analysisMode === 'individual' && focusedPlatform ? ` and tailored strictly to ${focusedPlatform}` : activePlatList.length >= 2 ? ` comparing ${activePlatList.join(', ')}` : ''}.`;

    const { data, meta } = await executeStructuredGeneration({
      selection,
      prompt,
      geminiSchema: {
        type: Type.OBJECT,
        properties: {
          verifiedFindings: { type: Type.ARRAY, items: { type: Type.STRING } },
          aiEstimates: { type: Type.ARRAY, items: { type: Type.STRING } },
          contentRankingsSummary: { type: Type.STRING },
          audienceAndFormatPatterns: { type: Type.STRING },
          nextActions: { type: Type.ARRAY, items: { type: Type.STRING } },
          roadmapPhases: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                phase: { type: Type.STRING },
                timeline: { type: Type.STRING },
                actions: { type: Type.STRING },
                kpis: { type: Type.STRING },
              },
              required: ['phase', 'timeline', 'actions', 'kpis'],
            },
          },
        },
        required: [
          'verifiedFindings',
          'aiEstimates',
          'contentRankingsSummary',
          'audienceAndFormatPatterns',
          'nextActions',
          'roadmapPhases',
        ],
      },
      jsonExampleShape:
        '{"verifiedFindings":[""],"aiEstimates":[""],"contentRankingsSummary":"","audienceAndFormatPatterns":"","nextActions":[""],"roadmapPhases":[{"phase":"Phase 1 – Research & Foundation","timeline":"Weeks 1–2","actions":"","kpis":""}]}',
      validateAndNormalize: validateAnalyticsInsightsResult,
    });

    return res.json({ ...data, _aiMeta: meta });
  } catch (err) {
    return sendAiJsonError(err, res, selection, false);
  }
});

// ---------------------------------------------------------------------------
// 6. Individual Post Deep-Dive Analysis (Platform-Isolated)
// ---------------------------------------------------------------------------
app.post('/api/bloom/post-analysis', async (req: Request, res: Response) => {
  const selection = resolveSelection(req.body?.aiConfig);
  const {
    platform = 'Instagram',
    postTitle = '',
    format = 'Post',
    captionOrScript = '',
    postUrl = '',
    metricsRow = null,
    platformBaseline = null,
    notes = '',
    imageBase64 = '',
    mimeType = 'image/jpeg',
    brand = null,
  } = req.body as {
    platform?: string;
    postTitle?: string;
    format?: string;
    captionOrScript?: string;
    postUrl?: string;
    metricsRow?: Record<string, unknown> | null;
    platformBaseline?: Record<string, unknown> | null;
    notes?: string;
    imageBase64?: string;
    mimeType?: string;
    brand?: IncomingBrand | null;
  };

  if (
    !postTitle.trim() &&
    !captionOrScript.trim() &&
    !notes.trim() &&
    !metricsRow &&
    !imageBase64
  ) {
    return res.status(400).json({
      error: 'Provide a post title, caption/script, dataset row, or creative image to analyze.',
    });
  }

  let safePostUrlNote = '';
  if (typeof postUrl === 'string' && postUrl.trim()) {
    try {
      const parsed = new URL(postUrl.trim());
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        safePostUrlNote = `User-supplied reference URL (not fetched server-side): ${parsed.toString().slice(0, 300)}`;
      }
    } catch {
      safePostUrlNote = '';
    }
  }

  const hasImage = Boolean(imageBase64 && mimeType.startsWith('image/'));
  const attachments: IncomingAttachment[] = hasImage
    ? [{ name: 'post-creative', mimeType, kind: 'image', base64Data: imageBase64 }]
    : [];

  try {
    const scopeDirective = formatAnalysisScopeDirective('individual', platform, [platform]);
    const prompt = `Perform an in-depth INDIVIDUAL POST DEEP-DIVE exclusively for ${platform}.
${formatBrandContext(brand)}
${scopeDirective}

POST DETAILS:
- Platform: ${platform}
- Format: ${format}
- Title / Topic: ${postTitle || 'Not specified'}
${captionOrScript ? `- Caption / Script / Copy:\n${captionOrScript.slice(0, 4000)}` : ''}
${safePostUrlNote ? `- ${safePostUrlNote}` : ''}
${notes ? `- Creator Notes / Context: ${notes.slice(0, 1500)}` : ''}
${metricsRow ? `- Verified Post Metrics:\n${JSON.stringify(metricsRow, null, 2)}` : '- Verified Post Metrics: None supplied'}
${platformBaseline ? `- Platform Baseline Averages (from uploaded dataset):\n${JSON.stringify(platformBaseline, null, 2)}` : ''}

CRITICAL ACCURACY RULES:
1. Only cite numbers present in Verified Post Metrics or Platform Baseline Averages in verifiedMetricsUsed.
2. In unavailableMetricsNotice, honestly list relevant ${platform} metrics that were NOT supplied (e.g., retention curve, watch time, CTR, saves, impressions, or external URL live scrape) and state clearly that they are unavailable rather than guessing them.
3. Evaluate strengths, weaknesses, and WHY the post performed well or underperformed compared to ${platform} expectations and the baseline (if provided).
4. Provide a ready-to-use ${platform}-native rewrite (captionOrScriptRewrite) and platformSpecificTweaks (e.g., for YouTube populate titleOptions and thumbnailConcept; for LinkedIn/X/Instagram populate formatRecommendation and seoKeywordsOrTags).`;

    const { data, meta } = await executeStructuredGeneration({
      selection,
      prompt,
      attachments,
      geminiSchema: {
        type: Type.OBJECT,
        properties: {
          platform: { type: Type.STRING },
          postTitle: { type: Type.STRING },
          format: { type: Type.STRING },
          performanceVerdict: { type: Type.STRING },
          verifiedMetricsUsed: { type: Type.ARRAY, items: { type: Type.STRING } },
          unavailableMetricsNotice: { type: Type.STRING },
          whyItPerformed: { type: Type.STRING },
          strengths: { type: Type.ARRAY, items: { type: Type.STRING } },
          weaknesses: { type: Type.ARRAY, items: { type: Type.STRING } },
          hookImprovements: { type: Type.ARRAY, items: { type: Type.STRING } },
          captionOrScriptRewrite: {
            type: Type.OBJECT,
            properties: {
              hook: { type: Type.STRING },
              body: { type: Type.STRING },
              cta: { type: Type.STRING },
            },
            required: ['hook', 'body', 'cta'],
          },
          platformSpecificTweaks: {
            type: Type.OBJECT,
            properties: {
              titleOptions: { type: Type.ARRAY, items: { type: Type.STRING } },
              thumbnailConcept: { type: Type.STRING },
              seoKeywordsOrTags: { type: Type.ARRAY, items: { type: Type.STRING } },
              formatRecommendation: { type: Type.STRING },
            },
            required: ['formatRecommendation'],
          },
        },
        required: [
          'platform',
          'postTitle',
          'format',
          'performanceVerdict',
          'verifiedMetricsUsed',
          'unavailableMetricsNotice',
          'whyItPerformed',
          'strengths',
          'weaknesses',
          'hookImprovements',
          'captionOrScriptRewrite',
          'platformSpecificTweaks',
        ],
      },
      jsonExampleShape:
        '{"platform":"Instagram","postTitle":"","format":"","performanceVerdict":"Solid","verifiedMetricsUsed":[""],"unavailableMetricsNotice":"","whyItPerformed":"","strengths":[""],"weaknesses":[""],"hookImprovements":[""],"captionOrScriptRewrite":{"hook":"","body":"","cta":""},"platformSpecificTweaks":{"titleOptions":[""],"thumbnailConcept":"","seoKeywordsOrTags":[""],"formatRecommendation":""}}',
      validateAndNormalize: (raw) =>
        validatePostDeepDiveResult(raw, platform, postTitle, format),
    });

    return res.json({ ...data, _aiMeta: meta });
  } catch (err) {
    return sendAiJsonError(err, res, selection, hasImage);
  }
});

// ---------------------------------------------------------------------------
// 7. Platform-Specific Competitor Intelligence (Isolated per Platform)
// ---------------------------------------------------------------------------
app.post('/api/bloom/competitor-analysis', async (req: Request, res: Response) => {
  const selection = resolveSelection(req.body?.aiConfig);
  const {
    platform = 'Instagram',
    competitorName = '',
    notes = '',
    goal = 'Content differentiation & organic growth',
    brand = null,
  } = req.body as {
    platform?: string;
    competitorName?: string;
    notes?: string;
    goal?: string;
    brand?: IncomingBrand | null;
  };

  if (!competitorName.trim()) {
    return res.status(400).json({ error: 'Please enter a competitor name or channel handle.' });
  }

  try {
    const scopeDirective = formatAnalysisScopeDirective('individual', platform, [platform]);
    const prompt = `Conduct a PLATFORM-SPECIFIC COMPETITOR INTELLIGENCE audit strictly for ${platform}.
Competitor / Handle / Channel: ${competitorName.trim().slice(0, 140)}
Primary Brand Goal: ${goal.slice(0, 300)}
${notes.trim() ? `Observed User Notes on ${platform}:\n${notes.trim().slice(0, 3000)}` : `No raw ${platform} metrics table was uploaded for this competitor.`}
${formatBrandContext(brand)}
${scopeDirective}

Instructions:
- Keep EVERY section strictly specific to how this competitor operates on ${platform} (never copy generic cross-platform points or mix Instagram assumptions into YouTube/LinkedIn/X).
- In observedVsEstimatedNote, explicitly distinguish what came from the user's supplied notes/brand brief versus AI strategic pattern assessment, and state clearly that private competitor analytics (e.g., exact reach, conversion revenue, backend watch time) are unavailable.
- Detail the ${platform}-native formats used, posting cadence hypothesis, recurring themes, engagement patterns, top-performing angles, gaps/opportunities, and a concrete differentiation playbook for ${brand?.name || 'the brand'} on ${platform}.`;

    const { data, meta } = await executeStructuredGeneration({
      selection,
      prompt,
      geminiSchema: {
        type: Type.OBJECT,
        properties: {
          platform: { type: Type.STRING },
          competitorName: { type: Type.STRING },
          positioningSummary: { type: Type.STRING },
          observedVsEstimatedNote: { type: Type.STRING },
          contentFormatsUsed: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                format: { type: Type.STRING },
                role: { type: Type.STRING },
              },
              required: ['format', 'role'],
            },
          },
          postingCadenceAnalysis: { type: Type.STRING },
          recurringThemes: { type: Type.ARRAY, items: { type: Type.STRING } },
          engagementPatterns: { type: Type.ARRAY, items: { type: Type.STRING } },
          topPerformingAngles: { type: Type.ARRAY, items: { type: Type.STRING } },
          gapsAndOpportunities: { type: Type.ARRAY, items: { type: Type.STRING } },
          differentiationPlaybook: { type: Type.ARRAY, items: { type: Type.STRING } },
        },
        required: [
          'platform',
          'competitorName',
          'positioningSummary',
          'observedVsEstimatedNote',
          'contentFormatsUsed',
          'postingCadenceAnalysis',
          'recurringThemes',
          'engagementPatterns',
          'topPerformingAngles',
          'gapsAndOpportunities',
          'differentiationPlaybook',
        ],
      },
      jsonExampleShape:
        '{"platform":"Instagram","competitorName":"","positioningSummary":"","observedVsEstimatedNote":"","contentFormatsUsed":[{"format":"","role":""}],"postingCadenceAnalysis":"","recurringThemes":[""],"engagementPatterns":[""],"topPerformingAngles":[""],"gapsAndOpportunities":[""],"differentiationPlaybook":[""]}',
      validateAndNormalize: (raw) =>
        validateCompetitorIntelResult(raw, platform, competitorName.trim()),
    });

    return res.json({ ...data, _aiMeta: meta });
  } catch (err) {
    return sendAiJsonError(err, res, selection, false);
  }
});

// ---------------------------------------------------------------------------
// 8. Interactive & Visual CSV AI Prompt Engine (SSE + Structured Visuals)
// ---------------------------------------------------------------------------
app.post('/api/bloom/csv-prompt', async (req: Request, res: Response) => {
  const body = (req.body || {}) as Record<string, unknown>;
  const userPrompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
  const workspaceSection =
    typeof body.workspaceSection === 'string' && body.workspaceSection.trim()
      ? body.workspaceSection.trim()
      : 'Analytics Lab';
  const analysisMode = body.analysisMode === 'individual' ? 'individual' : 'cross';
  const focusedPlatform =
    typeof body.focusedPlatform === 'string' ? body.focusedPlatform.trim() : '';
  const selectedPlatforms = Array.isArray(body.selectedPlatforms)
    ? body.selectedPlatforms.filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
    : focusedPlatform
    ? [focusedPlatform]
    : [];
  const brand =
    body.brand && typeof body.brand === 'object' && !Array.isArray(body.brand)
      ? (body.brand as IncomingBrand)
      : null;
  const csvContext =
    body.csvContext && typeof body.csvContext === 'object' && !Array.isArray(body.csvContext)
      ? (body.csvContext as Record<string, unknown>)
      : null;
  const history = Array.isArray(body.history)
    ? (body.history as Array<{ prompt?: string; answer?: string }>).slice(-4)
    : [];
  const aiConfig =
    body.aiConfig && typeof body.aiConfig === 'object' && !Array.isArray(body.aiConfig)
      ? (body.aiConfig as Partial<AiSelectionConfig>)
      : null;

  if (!userPrompt) {
    return res.status(400).json({ error: 'Please enter a prompt or question about your uploaded CSV data.' });
  }
  if (!csvContext) {
    return res.status(400).json({ error: 'No uploaded CSV dataset context was provided.' });
  }

  const selection = resolveSelection(aiConfig);
  const scopeDirective = formatAnalysisScopeDirective(
    analysisMode,
    focusedPlatform,
    selectedPlatforms
  );

  const historyText = history
    .filter((h) => typeof h?.prompt === 'string' && h.prompt.trim())
    .map(
      (h, idx) =>
        `Turn ${idx + 1} User: ${String(h.prompt).slice(0, 400)}\nTurn ${idx + 1} Assistant Summary: ${String(h.answer || '').slice(0, 600)}`
    )
    .join('\n\n');

  const compactCsvJson = JSON.stringify(csvContext).slice(0, 24000);
  const selectedPlatsSummary =
    selectedPlatforms.length > 0 ? selectedPlatforms.join(', ') : focusedPlatform || 'All selected dataset platforms';

  const promptText = `Answer the user's question about their uploaded CSV dataset inside BLOOM's "${workspaceSection}" workspace.
SELECTED PLATFORMS SCOPE: ${selectedPlatsSummary}
${formatBrandContext(brand)}
${scopeDirective}
${historyText ? `\nRECENT CONVERSATION IN THIS CSV THREAD:\n${historyText}\n` : ''}
USER QUESTION / INSTRUCTION:
"${userPrompt.slice(0, 2000)}"

UPLOADED CSV DATASET & VERIFIED METRICS CONTEXT (includes selectedPlatforms, datasetToPlatformMapping, detectedColumns/availableHeaders, dateWindow, and actual values):
${compactCsvJson}

INSTRUCTIONS & VISUAL OUTPUT RULES:
1. Ground EVERY cited number, post title, platform, format, and date strictly in the uploaded CSV JSON above. NEVER fabricate numbers, missing columns, or fake timestamps.
2. PLATFORM ISOLATION & UNSELECTED PLATFORM RULE: Answer strictly using ONLY the selected platform(s) [${selectedPlatsSummary}] and their mapped datasets. If the user asks about a social media platform (for example Instagram, YouTube, YouTube Shorts, TikTok, LinkedIn, Facebook, X, Pinterest, Threads, or Snapchat) that is NOT in [${selectedPlatsSummary}], do NOT answer with unrelated data or invent metrics — clearly state that that platform is not currently selected in Analytics Lab and ask the user whether they would like to include it in their selection (mentioning if it exists in extraContext.uploadedButUnselectedPlatforms).
3. METRIC COMPATIBILITY RULE: Do not equate different network exposure units directly (e.g., Instagram Reach vs YouTube Views vs LinkedIn Impressions). Label each platform's own metric accurately. If a metric is listed in missingOptionalColumns or absent from a platform's dataset, state explicitly in verifiedDataNote & answerMarkdown that it is unavailable. Clearly label any forecast or projection as an estimate (status: "estimate", isEstimate: true).
4. Produce visual outputs whenever helpful for the user's question:
   - metrics: up to 6 key metric cards (status: "verified" for exact CSV numbers, "estimate" for projected KPIs).
   - charts: 1 to 3 interactive visual charts (type: "bar" for rankings/breakdowns, "line" for trends over time/forecasts, "comparison" for head-to-head metrics using value + secondaryValue). Populate numeric values strictly from the CSV (unless isEstimate: true for an explicitly labeled forecast).
   - rankedTable: optional ranked data table (columns + rows) when comparing posts, formats, or selected platforms.
   - timelineSteps: populate when the user asks for an action plan, schedule, growth roadmap, or next-7/14/30-day execution steps.
   - recommendations: 2 to 6 concrete, brand-aligned next steps tailored strictly to [${selectedPlatsSummary}].`;

  let clientClosed = false;
  res.on('close', () => {
    if (!res.writableEnded) {
      clientClosed = true;
    }
  });

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const writeEvent = (payload: Record<string, unknown>) => {
    if (!res.writableEnded && !clientClosed) {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    }
  };

  writeEvent({
    type: 'status',
    providerId: selection.providerId,
    modelId: selection.modelId,
    stage: 'Analyzing uploaded CSV data...',
  });

  try {
    const { data, meta } = await executeStructuredGeneration({
      selection,
      prompt: promptText,
      geminiSchema: {
        type: Type.OBJECT,
        properties: {
          answerMarkdown: { type: Type.STRING },
          verifiedDataNote: { type: Type.STRING },
          metrics: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                label: { type: Type.STRING },
                value: { type: Type.STRING },
                context: { type: Type.STRING },
                status: { type: Type.STRING },
              },
              required: ['label', 'value', 'status'],
            },
          },
          charts: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                id: { type: Type.STRING },
                title: { type: Type.STRING },
                subtitle: { type: Type.STRING },
                type: { type: Type.STRING },
                unit: { type: Type.STRING },
                isEstimate: { type: Type.BOOLEAN },
                items: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      label: { type: Type.STRING },
                      value: { type: Type.NUMBER },
                      secondaryValue: { type: Type.NUMBER },
                      secondaryLabel: { type: Type.STRING },
                      note: { type: Type.STRING },
                    },
                    required: ['label', 'value'],
                  },
                },
              },
              required: ['id', 'title', 'type', 'items'],
            },
          },
          rankedTable: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              columns: { type: Type.ARRAY, items: { type: Type.STRING } },
              rows: {
                type: Type.ARRAY,
                items: { type: Type.ARRAY, items: { type: Type.STRING } },
              },
            },
            required: ['title', 'columns', 'rows'],
          },
          timelineSteps: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                step: { type: Type.STRING },
                timeframe: { type: Type.STRING },
                action: { type: Type.STRING },
                targetMetric: { type: Type.STRING },
              },
              required: ['step', 'timeframe', 'action'],
            },
          },
          recommendations: { type: Type.ARRAY, items: { type: Type.STRING } },
        },
        required: [
          'answerMarkdown',
          'verifiedDataNote',
          'metrics',
          'charts',
          'timelineSteps',
          'recommendations',
        ],
      },
      jsonExampleShape:
        '{"answerMarkdown":"","verifiedDataNote":"","metrics":[{"label":"","value":"","context":"","status":"verified"}],"charts":[{"id":"c1","title":"","subtitle":"","type":"bar","unit":"%","isEstimate":false,"items":[{"label":"","value":0}]}],"rankedTable":{"title":"","columns":[""],"rows":[[""]]},"timelineSteps":[{"step":"","timeframe":"","action":"","targetMetric":""}],"recommendations":[""]}',
      validateAndNormalize: (raw) =>
        verifyCsvPromptResponseAgainstContext(validateCsvPromptResult(raw), csvContext),
    });

    if (clientClosed) return;

    if (meta.usedFallback) {
      writeEvent({ type: 'fallback', ...meta.usedFallback });
    }
    writeEvent({
      type: 'result',
      result: data,
      providerId: meta.providerId,
      modelId: meta.modelId,
    });
    writeEvent({
      type: 'done',
      providerId: meta.providerId,
      modelId: meta.modelId,
    });
    res.end();
  } catch (err) {
    if (clientClosed) {
      if (!res.writableEnded) res.end();
      return;
    }
    const safeMessage = redactSecrets(
      err instanceof Error ? err.message : 'Unable to analyze uploaded CSV prompt.'
    );
    const code = err instanceof AiProviderError ? err.code : 'UPSTREAM_ERROR';
    const fallbackCandidates =
      selection.fallbackMode !== 'off'
        ? getFreeFallbackCandidates(selection.providerId, false)
        : [];

    writeEvent({
      type: 'error',
      error: safeMessage,
      code,
      canFallback: fallbackCandidates.length > 0,
      fallbackCandidates,
    });
    res.end();
  }
});

// Ensure unknown /api/* routes always return structured JSON (never Vite SPA HTML)
app.all('/api/*', (_req: Request, res: Response) => {
  return res.status(404).json({ error: 'API endpoint not found.', code: 'NOT_FOUND' });
});

// Final JSON error fallback for any unhandled server route errors
app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
  if (req.path.startsWith('/api/')) {
    const safeMsg = redactSecrets(err instanceof Error ? err.message : 'Internal server error.');
    return res.status(500).json({ error: safeMsg, code: 'INTERNAL_ERROR' });
  }
  return next(err);
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Bloom server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
