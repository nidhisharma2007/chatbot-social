import { AiProviderError } from './aiProviders.ts';

function isPlainObject(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function asString(val: unknown, fallback = ''): string {
  if (typeof val === 'string') return val;
  if (typeof val === 'number' || typeof val === 'boolean') return String(val);
  return fallback;
}

function asStringArray(val: unknown): string[] {
  if (!Array.isArray(val)) {
    if (typeof val === 'string' && val.trim()) return [val.trim()];
    return [];
  }
  return val
    .map((item) => (typeof item === 'string' ? item.trim() : typeof item === 'number' ? String(item) : ''))
    .filter((s) => s.length > 0);
}

function invalidJsonShapeError(context: string): AiProviderError {
  return new AiProviderError(
    `AI response for ${context} was missing required structured fields. Please retry or switch models.`,
    { statusCode: 502, code: 'UPSTREAM_ERROR', retryable: true }
  );
}

function normalizeAuditPillar(raw: unknown, fallbackExplanation: string): { score: number; explanation: string } {
  if (!isPlainObject(raw)) {
    return { score: 6, explanation: fallbackExplanation };
  }
  const num = Number(raw.score);
  const clamped = Number.isFinite(num) ? Math.max(1, Math.min(10, Math.round(num * 10) / 10)) : 6;
  return {
    score: clamped,
    explanation: asString(raw.explanation, fallbackExplanation) || fallbackExplanation,
  };
}

export function validateVisualAuditResult(raw: unknown): Record<string, unknown> {
  if (!isPlainObject(raw)) throw invalidJsonShapeError('Visual Audit');

  const overallEvaluation = asString(raw.overallEvaluation).trim();
  const creativeType = asString(raw.creativeType).trim();
  if (!overallEvaluation && !creativeType && !isPlainObject(raw.composition)) {
    throw invalidJsonShapeError('Visual Audit');
  }

  const comp = isPlainObject(raw.composition) ? raw.composition : {};
  const design = isPlainObject(raw.design) ? raw.design : {};
  const mkt = isPlainObject(raw.marketingEffectiveness) ? raw.marketingEffectiveness : {};
  const redesign = isPlainObject(raw.redesignedDirection) ? raw.redesignedDirection : {};
  const pillars = isPlainObject(raw.pillarScores) ? raw.pillarScores : {};

  return {
    creativeType: creativeType || 'Social Creative',
    overallEvaluation: overallEvaluation || 'Evaluation generated from uploaded visual.',
    subjectiveScoringDisclaimer:
      asString(
        raw.subjectiveScoringDisclaimer,
        'Subjective creative craft scores (1–10) reflect visual audit judgment only — not measured impressions, CTR, or historical engagement.'
      ) ||
      'Subjective creative craft scores (1–10) reflect visual audit judgment only — not measured impressions, CTR, or historical engagement.',
    pillarScores: {
      thumbstop: normalizeAuditPillar(
        pillars.thumbstop,
        asString(mkt.attentionPotential, 'Evaluated based on visual hook contrast and focal clarity.')
      ),
      compositionHierarchy: normalizeAuditPillar(
        pillars.compositionHierarchy,
        asString(comp.visualHierarchy, 'Evaluated based on focal balance, framing, and reading flow.')
      ),
      colorTypography: normalizeAuditPillar(
        pillars.colorTypography,
        asString(design.typographyReadability, 'Evaluated based on contrast, palette cohesion, and type legibility.')
      ),
      brandFit: normalizeAuditPillar(
        pillars.brandFit,
        asString(design.brandingConsistency, 'Evaluated based on brand tone, visual consistency, and audience alignment.')
      ),
    },
    composition: {
      subjectPlacement: asString(comp.subjectPlacement, 'Not specified'),
      framing: asString(comp.framing, 'Not specified'),
      visualHierarchy: asString(comp.visualHierarchy, 'Not specified'),
      background: asString(comp.background, 'Not specified'),
      lightingContrast: asString(comp.lightingContrast, 'Not specified'),
      balanceNegativeSpace: asString(comp.balanceNegativeSpace, 'Not specified'),
    },
    design: {
      colorPalette: asString(design.colorPalette, 'Not specified'),
      typographyReadability: asString(design.typographyReadability, 'Not specified'),
      brandingConsistency: asString(design.brandingConsistency, 'Not specified'),
      layout: asString(design.layout, 'Not specified'),
    },
    marketingEffectiveness: {
      firstImpression: asString(mkt.firstImpression, 'Not specified'),
      attentionPotential: asString(mkt.attentionPotential, 'Not specified'),
      messageClarity: asString(mkt.messageClarity, 'Not specified'),
      audienceRelevance: asString(mkt.audienceRelevance, 'Not specified'),
      visualStorytelling: asString(mkt.visualStorytelling, 'Not specified'),
      ctaVisibility: asString(mkt.ctaVisibility, 'Not specified'),
    },
    strengths: asStringArray(raw.strengths),
    weaknesses: asStringArray(raw.weaknesses),
    platformImprovements:
      asStringArray(raw.platformImprovements).length > 0
        ? asStringArray(raw.platformImprovements)
        : asStringArray(raw.recommendedChanges),
    improvementOpportunities: asStringArray(raw.improvementOpportunities),
    recommendedChanges: asStringArray(raw.recommendedChanges),
    imageGenerationPrompt:
      asString(raw.imageGenerationPrompt) ||
      `${asString(redesign.conceptTitle, 'Redesigned creative')}: ${asString(redesign.creativeDirection)}. Layout: ${asString(redesign.compositionLayout)}. Palette: ${asString(redesign.colorPalette)}.`,
    redesignedDirection: {
      conceptTitle: asString(redesign.conceptTitle, 'Redesigned Creative Concept'),
      creativeDirection: asString(redesign.creativeDirection, 'Not specified'),
      compositionLayout: asString(redesign.compositionLayout, 'Not specified'),
      colorPalette: asString(redesign.colorPalette, 'Not specified'),
      typography: asString(redesign.typography, 'Not specified'),
      textOverlay: asString(redesign.textOverlay, 'Not specified'),
      visualStorytelling: asString(redesign.visualStorytelling, 'Not specified'),
      editingNotes: asString(redesign.editingNotes, 'Not specified'),
    },
  };
}

const VALID_VISUAL_STYLES = new Set(['editorial_photo', 'bold_typography', 'data_card', 'quote_frame']);
const VALID_ASPECT_RATIOS = new Set(['4:5', '9:16', '16:9', '1:1', '2:3']);

function normalizePlatformPack(raw: unknown, fallbackPlatform = 'Instagram'): Record<string, unknown> | null {
  if (!isPlainObject(raw)) return null;
  const visualStyleRaw = asString(raw.visualStyle, 'editorial_photo');
  const aspectRaw = asString(raw.aspectRatio, '4:5');

  return {
    platform: asString(raw.platform, fallbackPlatform) || fallbackPlatform,
    format: asString(raw.format, 'Post') || 'Post',
    ...(asString(raw.creativeTitle) ? { creativeTitle: asString(raw.creativeTitle) } : {}),
    ...(asString(raw.creativeObjective) ? { creativeObjective: asString(raw.creativeObjective) } : {}),
    ...(asString(raw.audienceInsight) ? { audienceInsight: asString(raw.audienceInsight) } : {}),
    hook: asString(raw.hook),
    body: asString(raw.body),
    cta: asString(raw.cta),
    visualDirection: asString(raw.visualDirection),
    visualHeadline: asString(raw.visualHeadline),
    visualSubtext: asString(raw.visualSubtext),
    visualKicker: asString(raw.visualKicker),
    visualStyle: VALID_VISUAL_STYLES.has(visualStyleRaw) ? visualStyleRaw : 'editorial_photo',
    aspectRatio: VALID_ASPECT_RATIOS.has(aspectRaw) ? aspectRaw : '4:5',
    ...(asString(raw.imageGenerationPrompt)
      ? { imageGenerationPrompt: asString(raw.imageGenerationPrompt) }
      : {}),
    ...(asString(raw.compositionInstructions)
      ? { compositionInstructions: asString(raw.compositionInstructions) }
      : {}),
    ...(asString(raw.colorTypographySpec)
      ? { colorTypographySpec: asString(raw.colorTypographySpec) }
      : {}),
    ...(asString(raw.whyItFitsPlatform) ? { whyItFitsPlatform: asString(raw.whyItFitsPlatform) } : {}),
    seoKeywords: asStringArray(raw.seoKeywords),
    hashtags: asStringArray(raw.hashtags),
    postingNote: asString(raw.postingNote),
  };
}

export function validateStudioResult(
  raw: unknown,
  fallbackDeliverableType: string,
  fallbackPlatform = 'Instagram'
): Record<string, unknown> {
  if (!isPlainObject(raw)) throw invalidJsonShapeError('Content Studio');

  const rawPacks = Array.isArray(raw.platformPacks) ? raw.platformPacks : [];
  const platformPacks = rawPacks
    .map((p) => normalizePlatformPack(p, fallbackPlatform))
    .filter((p): p is Record<string, unknown> => p !== null);

  const rawHooks = Array.isArray(raw.hookVariations) ? raw.hookVariations : [];
  const hookVariations = rawHooks
    .filter(isPlainObject)
    .map((h) => ({
      hook: asString(h.hook),
      angle: asString(h.angle, 'Hook Angle'),
      whyItWorks: asString(h.whyItWorks),
    }))
    .filter((h) => h.hook.trim().length > 0);

  const rawStoryboard = Array.isArray(raw.storyboard) ? raw.storyboard : [];
  const storyboard = rawStoryboard
    .filter(isPlainObject)
    .map((s, idx) => ({
      sceneNumber:
        typeof s.sceneNumber === 'number' && Number.isFinite(s.sceneNumber) ? s.sceneNumber : idx + 1,
      duration: asString(s.duration, '3s'),
      visualDescription: asString(s.visualDescription),
      cameraAngle: asString(s.cameraAngle, 'Eye-level'),
      movement: asString(s.movement, 'Static'),
      onScreenText: asString(s.onScreenText),
      voiceover: asString(s.voiceover),
      transition: asString(s.transition, 'Cut'),
    }));

  if (platformPacks.length === 0 && hookVariations.length === 0 && storyboard.length === 0) {
    throw invalidJsonShapeError('Content Studio');
  }

  const seo = isPlainObject(raw.seoStrategy) ? raw.seoStrategy : {};

  return {
    deliverableType: asString(raw.deliverableType, fallbackDeliverableType) || fallbackDeliverableType,
    title: asString(raw.title, 'Content Studio Deliverable'),
    summary: asString(raw.summary),
    platformPacks,
    hookVariations,
    seoStrategy: {
      primaryKeywords: asStringArray(seo.primaryKeywords),
      searchIntent: asString(seo.searchIntent),
      titles: asStringArray(seo.titles),
      metaDescription: asString(seo.metaDescription),
    },
    storyboard,
    bRollSuggestions: asStringArray(raw.bRollSuggestions),
    editingInstructions: asStringArray(raw.editingInstructions),
  };
}

export function validateQuickPostsResult(
  raw: unknown,
  fallbackPlatform = 'Instagram'
): Record<string, unknown> {
  if (!isPlainObject(raw)) throw invalidJsonShapeError('Quick Posts');

  const rawPacks = Array.isArray(raw.platformPacks) ? raw.platformPacks : [];
  const platformPacks = rawPacks
    .map((p) => normalizePlatformPack(p, fallbackPlatform))
    .filter((p): p is Record<string, unknown> => p !== null);

  const overviewMarkdown = asString(raw.overviewMarkdown).trim();
  if (platformPacks.length === 0 && !overviewMarkdown) {
    throw invalidJsonShapeError('Quick Posts');
  }

  return {
    overviewMarkdown,
    platformPacks,
  };
}

export function validateCalendarResult(
  raw: unknown,
  fallbackGoal: string,
  fallbackStartDate: string,
  fallbackPlatform = 'Instagram'
): Record<string, unknown> {
  if (!isPlainObject(raw)) throw invalidJsonShapeError('Content Calendar');

  const rawItems = Array.isArray(raw.items) ? raw.items : [];
  const items = rawItems
    .filter(isPlainObject)
    .map((it, idx) => ({
      date: asString(it.date, fallbackStartDate) || fallbackStartDate,
      dayLabel: asString(it.dayLabel, `Day ${idx + 1}`) || `Day ${idx + 1}`,
      platform: asString(it.platform, fallbackPlatform) || fallbackPlatform,
      contentPillar: asString(it.contentPillar),
      topic: asString(it.topic),
      format: asString(it.format, 'Post'),
      hook: asString(it.hook),
      creativeDirection: asString(it.creativeDirection),
      captionBrief: asString(it.captionBrief),
      cta: asString(it.cta),
      objective: asString(it.objective, fallbackGoal) || fallbackGoal,
      recommendedTime: asString(it.recommendedTime),
    }))
    .filter((it) => it.topic.trim().length > 0 || it.hook.trim().length > 0);

  if (items.length === 0) {
    throw invalidJsonShapeError('Content Calendar');
  }

  return {
    title: asString(raw.title, 'Campaign Content Calendar'),
    weeklyThemes: asStringArray(raw.weeklyThemes),
    batchingRecommendations: asStringArray(raw.batchingRecommendations),
    repurposingOpportunities: asStringArray(raw.repurposingOpportunities),
    items,
  };
}

export function validateAnalyticsInsightsResult(raw: unknown): Record<string, unknown> {
  if (!isPlainObject(raw)) throw invalidJsonShapeError('Analytics Insights');

  const verifiedFindings = asStringArray(raw.verifiedFindings);
  const aiEstimates = asStringArray(raw.aiEstimates);
  const contentRankingsSummary = asString(raw.contentRankingsSummary).trim();
  const audienceAndFormatPatterns = asString(raw.audienceAndFormatPatterns).trim();
  const nextActions = asStringArray(raw.nextActions);

  const rawPhases = Array.isArray(raw.roadmapPhases) ? raw.roadmapPhases : [];
  const roadmapPhases = rawPhases
    .filter(isPlainObject)
    .map((p, idx) => ({
      phase: asString(p.phase, `Phase ${idx + 1}`),
      timeline: asString(p.timeline, 'TBD'),
      actions: asString(p.actions),
      kpis: asString(p.kpis),
    }))
    .filter((p) => p.actions.trim().length > 0 || p.phase.trim().length > 0);

  if (
    verifiedFindings.length === 0 &&
    !contentRankingsSummary &&
    roadmapPhases.length === 0
  ) {
    throw invalidJsonShapeError('Analytics Insights');
  }

  return {
    verifiedFindings,
    aiEstimates,
    contentRankingsSummary,
    audienceAndFormatPatterns,
    nextActions,
    roadmapPhases,
  };
}

export function validatePostDeepDiveResult(
  raw: unknown,
  fallbackPlatform: string,
  fallbackTitle: string,
  fallbackFormat: string
): Record<string, unknown> {
  if (!isPlainObject(raw)) throw invalidJsonShapeError('Post Analysis');

  const whyItPerformed = asString(raw.whyItPerformed).trim();
  const performanceVerdict = asString(raw.performanceVerdict).trim();
  if (!whyItPerformed && !performanceVerdict) {
    throw invalidJsonShapeError('Post Analysis');
  }

  const rewrite = isPlainObject(raw.captionOrScriptRewrite) ? raw.captionOrScriptRewrite : {};
  const tweaks = isPlainObject(raw.platformSpecificTweaks) ? raw.platformSpecificTweaks : {};

  return {
    platform: asString(raw.platform, fallbackPlatform) || fallbackPlatform,
    postTitle: asString(raw.postTitle, fallbackTitle) || fallbackTitle || 'Analyzed Post',
    format: asString(raw.format, fallbackFormat) || fallbackFormat || 'Post',
    performanceVerdict: performanceVerdict || 'Evaluated',
    verifiedMetricsUsed: asStringArray(raw.verifiedMetricsUsed),
    unavailableMetricsNotice: asString(raw.unavailableMetricsNotice),
    whyItPerformed,
    strengths: asStringArray(raw.strengths),
    weaknesses: asStringArray(raw.weaknesses),
    hookImprovements: asStringArray(raw.hookImprovements),
    captionOrScriptRewrite: {
      hook: asString(rewrite.hook),
      body: asString(rewrite.body),
      cta: asString(rewrite.cta),
    },
    platformSpecificTweaks: {
      titleOptions: asStringArray(tweaks.titleOptions),
      thumbnailConcept: asString(tweaks.thumbnailConcept),
      seoKeywordsOrTags: asStringArray(tweaks.seoKeywordsOrTags),
      formatRecommendation: asString(tweaks.formatRecommendation),
    },
  };
}

export function validateCompetitorIntelResult(
  raw: unknown,
  fallbackPlatform: string,
  fallbackCompetitorName: string
): Record<string, unknown> {
  if (!isPlainObject(raw)) throw invalidJsonShapeError('Competitor Analysis');

  const positioningSummary = asString(raw.positioningSummary).trim();
  const rawFormats = Array.isArray(raw.contentFormatsUsed) ? raw.contentFormatsUsed : [];
  const contentFormatsUsed = rawFormats
    .filter(isPlainObject)
    .map((f) => ({
      format: asString(f.format, 'Post'),
      role: asString(f.role),
    }))
    .filter((f) => f.format.trim().length > 0);

  if (!positioningSummary && contentFormatsUsed.length === 0) {
    throw invalidJsonShapeError('Competitor Analysis');
  }

  return {
    platform: asString(raw.platform, fallbackPlatform) || fallbackPlatform,
    competitorName:
      asString(raw.competitorName, fallbackCompetitorName) || fallbackCompetitorName,
    positioningSummary,
    observedVsEstimatedNote: asString(raw.observedVsEstimatedNote),
    contentFormatsUsed,
    postingCadenceAnalysis: asString(raw.postingCadenceAnalysis),
    recurringThemes: asStringArray(raw.recurringThemes),
    engagementPatterns: asStringArray(raw.engagementPatterns),
    topPerformingAngles: asStringArray(raw.topPerformingAngles),
    gapsAndOpportunities: asStringArray(raw.gapsAndOpportunities),
    differentiationPlaybook: asStringArray(raw.differentiationPlaybook),
  };
}

export function validatePlatformPlaybookResult(
  raw: unknown,
  fallbackPlatform: string
): Record<string, unknown> {
  if (!isPlainObject(raw)) throw invalidJsonShapeError('Platform Playbook');

  const summary = asString(raw.summary).trim();
  const rawFormats = Array.isArray(raw.nativeFormats) ? raw.nativeFormats : [];
  const nativeFormats = rawFormats
    .filter(isPlainObject)
    .map((f) => ({
      format: asString(f.format, 'Post'),
      bestFor: asString(f.bestFor),
      idealLength: asString(f.idealLength),
    }))
    .filter((f) => f.format.trim().length > 0);

  const rawKpis = Array.isArray(raw.primaryKpis) ? raw.primaryKpis : [];
  const primaryKpis = rawKpis
    .filter(isPlainObject)
    .map((k) => ({
      kpi: asString(k.kpi),
      whyItMatters: asString(k.whyItMatters),
    }))
    .filter((k) => k.kpi.trim().length > 0);

  if (!summary && nativeFormats.length === 0) {
    throw invalidJsonShapeError('Platform Playbook');
  }

  return {
    platform: asString(raw.platform, fallbackPlatform) || fallbackPlatform,
    summary,
    nativeFormats,
    hookPatterns: asStringArray(raw.hookPatterns),
    postingCadence: asString(raw.postingCadence),
    primaryKpis,
    audienceBehaviours: asStringArray(raw.audienceBehaviours),
    commonMistakes: asStringArray(raw.commonMistakes),
    currentTrendsNote: asString(raw.currentTrendsNote),
  };
}

export function validateCsvPromptResult(raw: unknown): Record<string, unknown> {
  if (!isPlainObject(raw)) throw invalidJsonShapeError('CSV AI Analysis');

  const answerMarkdown = asString(raw.answerMarkdown).trim();
  const verifiedDataNote = asString(raw.verifiedDataNote).trim();

  const rawMetrics = Array.isArray(raw.metrics) ? raw.metrics : [];
  const metrics = rawMetrics
    .filter(isPlainObject)
    .slice(0, 6)
    .map((m) => ({
      label: asString(m.label, 'Metric').slice(0, 80),
      value: asString(m.value, '0').slice(0, 60),
      context: asString(m.context).slice(0, 120),
      status: m.status === 'estimate' ? 'estimate' : 'verified',
    }))
    .filter((m) => m.label.trim().length > 0 && m.value.trim().length > 0);

  const rawCharts = Array.isArray(raw.charts) ? raw.charts : [];
  const charts = rawCharts
    .filter(isPlainObject)
    .slice(0, 3)
    .map((c, idx) => {
      const chartType =
        c.type === 'line' || c.type === 'comparison' ? c.type : 'bar';
      const rawItems = Array.isArray(c.items) ? c.items : [];
      const items = rawItems
        .filter(isPlainObject)
        .slice(0, 14)
        .map((it) => {
          const val = Number(it.value);
          const secVal = it.secondaryValue !== undefined ? Number(it.secondaryValue) : undefined;
          return {
            label: asString(it.label, 'Item').slice(0, 64),
            value: Number.isFinite(val) ? val : 0,
            ...(secVal !== undefined && Number.isFinite(secVal)
              ? { secondaryValue: secVal }
              : {}),
            ...(typeof it.secondaryLabel === 'string' && it.secondaryLabel.trim()
              ? { secondaryLabel: it.secondaryLabel.trim().slice(0, 40) }
              : {}),
            ...(typeof it.note === 'string' && it.note.trim()
              ? { note: it.note.trim().slice(0, 120) }
              : {}),
          };
        })
        .filter((it) => it.label.trim().length > 0);

      return {
        id: asString(c.id, `chart-${idx + 1}`),
        title: asString(c.title, 'Performance Breakdown').slice(0, 90),
        subtitle: asString(c.subtitle).slice(0, 140),
        type: chartType,
        unit: asString(c.unit).slice(0, 20),
        isEstimate: Boolean(c.isEstimate),
        items,
      };
    })
    .filter((c) => c.items.length > 0);

  let rankedTable: Record<string, unknown> | undefined;
  if (isPlainObject(raw.rankedTable)) {
    const columns = asStringArray(raw.rankedTable.columns).slice(0, 6);
    const rawRows = Array.isArray(raw.rankedTable.rows) ? raw.rankedTable.rows : [];
    const rows = rawRows
      .filter((r): r is unknown[] => Array.isArray(r))
      .slice(0, 12)
      .map((r) =>
        r.slice(0, Math.max(columns.length, 1)).map((cell) => asString(cell, '-').slice(0, 90))
      )
      .filter((r) => r.length > 0);
    if (columns.length > 0 && rows.length > 0) {
      rankedTable = {
        title: asString(raw.rankedTable.title, 'Ranked Breakdown').slice(0, 90),
        columns,
        rows,
      };
    }
  }

  const rawTimeline = Array.isArray(raw.timelineSteps) ? raw.timelineSteps : [];
  const timelineSteps = rawTimeline
    .filter(isPlainObject)
    .slice(0, 8)
    .map((s, idx) => ({
      step: asString(s.step, `Step ${idx + 1}`).slice(0, 80),
      timeframe: asString(s.timeframe, 'Next').slice(0, 40),
      action: asString(s.action).slice(0, 260),
      ...(typeof s.targetMetric === 'string' && s.targetMetric.trim()
        ? { targetMetric: s.targetMetric.trim().slice(0, 80) }
        : {}),
    }))
    .filter((s) => s.action.trim().length > 0);

  const recommendations = asStringArray(raw.recommendations).slice(0, 8);

  if (
    !answerMarkdown &&
    metrics.length === 0 &&
    charts.length === 0 &&
    recommendations.length === 0
  ) {
    throw invalidJsonShapeError('CSV AI Analysis');
  }

  return {
    answerMarkdown:
      answerMarkdown ||
      'Analysis complete. Inspect the metrics, visual charts, and recommendations below.',
    verifiedDataNote:
      verifiedDataNote ||
      'Computed strictly from the uploaded CSV rows and columns provided in context.',
    metrics,
    charts,
    ...(rankedTable ? { rankedTable } : {}),
    timelineSteps,
    recommendations,
  };
}

const MISSING_COLUMN_KEYWORDS: Record<string, RegExp> = {
  watch_time_minutes: /\b(watch\s*time|retention\s*minutes)\b/i,
  avg_view_duration_sec: /\b(avg\s*view\s*duration|average\s*view\s*duration|view\s*duration)\b/i,
  ctr: /\b(ctr|click[- ]?through\s*rate)\b/i,
  impressions: /\bimpressions?\b/i,
  post_time: /\b(post\s*time|posting\s*hour|best\s*hour|time\s*of\s*day)\b/i,
  clicks: /\bclicks?\b/i,
  saves: /\bsaves?\b/i,
  shares: /\bshares?\b/i,
  follower_gain: /\b(follower\s*gain|followers?\s*gained|new\s*followers?)\b/i,
};

/**
 * Post-validates structured CSV AI responses against the verified client-computed CSV context:
 * - Downgrades any `verified` metric or chart referencing columns missing from `missingOptionalColumns` to `estimate`.
 * - Appends verified row-count grounding & missing-column availability notice to `verifiedDataNote` when needed.
 */
export function verifyCsvPromptResponseAgainstContext(
  validatedResult: Record<string, unknown>,
  csvContext: Record<string, unknown> | null
): Record<string, unknown> {
  if (!csvContext) return validatedResult;

  const missingCols = Array.isArray(csvContext.missingOptionalColumns)
    ? csvContext.missingOptionalColumns.map((c) => String(c))
    : [];
  const rowCount =
    typeof csvContext.filteredRowsCount === 'number'
      ? csvContext.filteredRowsCount
      : typeof csvContext.totalRowsInCsv === 'number'
        ? csvContext.totalRowsInCsv
        : null;
  const datasetName =
    typeof csvContext.datasetName === 'string' && csvContext.datasetName.trim()
      ? csvContext.datasetName.trim()
      : 'uploaded dataset';

  const matchesMissingColumn = (text: string): string | null => {
    for (const col of missingCols) {
      const pattern = MISSING_COLUMN_KEYWORDS[col];
      if (pattern && pattern.test(text)) {
        return col;
      }
    }
    return null;
  };

  let downgradedCount = 0;

  const rawMetrics = Array.isArray(validatedResult.metrics) ? validatedResult.metrics : [];
  const checkedMetrics = rawMetrics.map((m) => {
    if (!isPlainObject(m)) return m;
    const label = asString(m.label);
    const context = asString(m.context);
    const missingHit = matchesMissingColumn(`${label} ${context}`);
    if (missingHit && m.status !== 'estimate') {
      downgradedCount += 1;
      return {
        ...m,
        status: 'estimate',
        context: context
          ? `${context} (${missingHit} not in CSV)`
          : `${missingHit} column missing in CSV`,
      };
    }
    return m;
  });

  const rawCharts = Array.isArray(validatedResult.charts) ? validatedResult.charts : [];
  const checkedCharts = rawCharts.map((c) => {
    if (!isPlainObject(c)) return c;
    const title = asString(c.title);
    const subtitle = asString(c.subtitle);
    const missingHit = matchesMissingColumn(`${title} ${subtitle}`);
    if (missingHit && !c.isEstimate) {
      downgradedCount += 1;
      return {
        ...c,
        isEstimate: true,
        subtitle: subtitle
          ? `${subtitle} · Marked estimate (${missingHit} absent in CSV)`
          : `Marked estimate (${missingHit} absent in CSV)`,
      };
    }
    return c;
  });

  let verifiedDataNote = asString(validatedResult.verifiedDataNote).trim();
  const scopePrefix =
    rowCount !== null ? `Grounded in ${rowCount.toLocaleString()} rows from "${datasetName}".` : '';

  if (scopePrefix && !verifiedDataNote.toLowerCase().includes(String(rowCount))) {
    verifiedDataNote = verifiedDataNote ? `${scopePrefix} ${verifiedDataNote}` : scopePrefix;
  }

  if (downgradedCount > 0 && !/not in csv|unavailable|missing/i.test(verifiedDataNote)) {
    verifiedDataNote += ` Note: Columns absent in this export (${missingCols.slice(0, 6).join(', ')}) are automatically flagged as estimates.`;
  }

  return {
    ...validatedResult,
    verifiedDataNote,
    metrics: checkedMetrics,
    charts: checkedCharts,
  };
}

