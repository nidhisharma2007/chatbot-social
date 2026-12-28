import {
  AiSelectionConfig,
  ALL_PLATFORMS,
  AnalysisMode,
  AnalyticsDatasetFile,
  AnalyticsLabWorkspaceState,
  AnalyticsReport,
  DatasetQualityReport,
  BrandProfile,
  CalendarItemStatus,
  CalendarPlan,
  ChatMessage,
  ChatSession,
  DatasetPlatformConfidence,
  GroundingSource,
  PlatformCompetitorRecord,
  PlatformCompetitorResult,
  PostDeepDiveRecord,
  PostDeepDiveResult,
  SocialPlatform,
  StudioDeliverable,
  StudioDraftRecord,
  VisualAuditRecord,
  VisualAuditResult,
} from '../types/bloom';

export const BRANDLESS_SCOPE_ID = '__unassigned__';
const NO_BRAND_SENTINEL = '__none__';

const KEYS = {
  BRANDS: 'bloom_brands_v1',
  ACTIVE_BRAND: 'bloom_active_brand_v1',
  SESSIONS: 'bloom_sessions_v1',
  ACTIVE_SESSION: 'bloom_active_session_v1',
  CALENDARS: 'bloom_calendars_v1',
  ANALYTICS: 'bloom_analytics_v1',
  ANALYTICS_LAB_PREFS: 'bloom_analytics_lab_prefs_v1',
  STUDIO_DRAFTS: 'bloom_studio_drafts_v1',
  VISUAL_AUDITS: 'bloom_visual_audits_v1',
  THEME: 'bloom_theme_v1',
  AI_CONFIG: 'bloom_ai_selection_v1',
  ANALYSIS_SCOPE: 'bloom_analysis_scope_v1',
  BRAND_SCOPES: 'bloom_brand_scopes_v1',
  POST_ANALYSES: 'bloom_post_analyses_v1',
  COMPETITOR_INTEL: 'bloom_competitor_intel_v1',
  SAMPLE_CLEANED: 'bloom_sample_cleaned_v1',
} as const;

export interface SaveResult {
  ok: boolean;
  error?: string;
}

function isPlainObject(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function asString(val: unknown, fallback = ''): string {
  return typeof val === 'string' ? val : fallback;
}

function asNumber(val: unknown, fallback = 0): number {
  return typeof val === 'number' && Number.isFinite(val) ? val : fallback;
}

function asStringArray(val: unknown): string[] {
  if (!Array.isArray(val)) return [];
  return val.map((item) => (typeof item === 'string' ? item : String(item ?? ''))).filter(Boolean);
}

export function normalizeBrand(raw: Partial<BrandProfile> & { id: string }): BrandProfile {
  return {
    id: raw.id,
    name: raw.name?.trim() || 'Untitled Brand',
    isSample: false,
    industry: raw.industry || '',
    description: raw.description || '',
    websiteUrl: raw.websiteUrl || '',
    socialLinks: raw.socialLinks && typeof raw.socialLinks === 'object' ? raw.socialLinks : {},
    products: raw.products || '',
    targetAudience: raw.targetAudience || '',
    targetLocations: raw.targetLocations || '',
    voiceTone: raw.voiceTone || '',
    colorPalette:
      Array.isArray(raw.colorPalette) && raw.colorPalette.length > 0
        ? raw.colorPalette
        : ['#06B6D4', '#0A101F', '#E2E8F0', '#F8FAFC'],
    visualIdentity: raw.visualIdentity || '',
    goals: raw.goals || '',
    preferredPlatforms:
      Array.isArray(raw.preferredPlatforms) && raw.preferredPlatforms.length > 0
        ? raw.preferredPlatforms
        : ['Instagram', 'TikTok'],
    competitors: raw.competitors || '',
    contentThemes: raw.contentThemes || '',
    keywordsAndHashtags: raw.keywordsAndHashtags || '',
    guidelinesText: raw.guidelinesText || '',
    updatedAt: raw.updatedAt || new Date().toISOString(),
  };
}

export function createBlankBrand(name: string, industry = ''): BrandProfile {
  return {
    id: `brand-${Date.now()}`,
    name: name.trim() || 'New Brand',
    isSample: false,
    industry: industry.trim(),
    description: '',
    websiteUrl: '',
    socialLinks: {},
    products: '',
    targetAudience: '',
    targetLocations: '',
    voiceTone: '',
    colorPalette: ['#06B6D4', '#0A101F', '#E2E8F0', '#F8FAFC'],
    visualIdentity: '',
    goals: '',
    preferredPlatforms: ['Instagram', 'TikTok'],
    competitors: '',
    contentThemes: '',
    keywordsAndHashtags: '',
    guidelinesText: '',
    updatedAt: new Date().toISOString(),
  };
}

export function duplicateBrandProfile(source: BrandProfile, existingNames: string[]): BrandProfile {
  const baseName = `${source.name.replace(/\s*\(Copy(?:\s+\d+)?\)$/i, '')} (Copy)`;
  let candidate = baseName;
  let counter = 2;
  const lowerSet = new Set(existingNames.map((n) => n.toLowerCase()));
  while (lowerSet.has(candidate.toLowerCase())) {
    candidate = `${source.name.replace(/\s*\(Copy(?:\s+\d+)?\)$/i, '')} (Copy ${counter})`;
    counter += 1;
  }

  return {
    ...source,
    id: `brand-${Date.now()}`,
    name: candidate,
    isSample: false,
    socialLinks: { ...(source.socialLinks || {}) },
    colorPalette: [...(source.colorPalette || ['#06B6D4', '#0A101F', '#E2E8F0', '#F8FAFC'])],
    preferredPlatforms: [...(source.preferredPlatforms || ['Instagram', 'TikTok'])],
    updatedAt: new Date().toISOString(),
  };
}

export const BLOOM_INTRO_MESSAGE = `Hello! I'm Bloom, your Adaptive Social Media Co-Pilot.

I can help you develop social media strategies, create platform-specific content, analyze images and competitor posts, evaluate analytics, plan campaigns, and discover new growth opportunities.

You can describe an idea, share a goal, or upload creatives, screenshots, brand briefs, or analytics CSV files — with or without an active Brand Workspace.

What are we growing today?`;

export function createInitialSession(
  brandId: string,
  brandName?: string,
  meta?: { modelLabel?: string; platforms?: SocialPlatform[]; analysisMode?: AnalysisMode }
): ChatSession {
  const now = new Date().toISOString();
  const intro = brandName
    ? `Hello! I'm Bloom, your Adaptive Social Media Co-Pilot for **${brandName}**.\n\nAll strategies, content, competitor analysis, and datasets in this workspace are isolated to **${brandName}**. Share a goal or upload creatives, documents, or analytics files to get started.`
    : BLOOM_INTRO_MESSAGE;

  return {
    id: `session-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: brandName ? `${brandName} Strategy` : 'New Strategy Session',
    brandId: brandId || BRANDLESS_SCOPE_ID,
    modelLabel: meta?.modelLabel,
    platforms: meta?.platforms,
    analysisMode: meta?.analysisMode,
    workspaceContext: 'copilot',
    createdAt: now,
    updatedAt: now,
    messages: [
      {
        id: `msg-intro-${Date.now()}`,
        role: 'assistant',
        content: intro,
        timestamp: now,
      },
    ],
  };
}

function safeRead<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed === null || parsed === undefined ? fallback : (parsed as T);
  } catch {
    return fallback;
  }
}

function safeReadArray<T>(key: string): T[] {
  const val = safeRead<unknown>(key, []);
  return Array.isArray(val) ? (val as T[]) : [];
}

function safeReadObject<T extends object>(key: string): Partial<T> {
  const val = safeRead<unknown>(key, {});
  return isPlainObject(val) ? (val as Partial<T>) : {};
}

function safeWrite(key: string, value: unknown): SaveResult {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Browser storage quota exceeded',
    };
  }
}

function runSampleCleanupMigrationIfNeeded(): void {
  try {
    if (localStorage.getItem(KEYS.SAMPLE_CLEANED) === '1') return;
    localStorage.setItem(KEYS.SAMPLE_CLEANED, '1');

    const rawBrands = safeReadArray<unknown>(KEYS.BRANDS).filter(
      (item): item is Partial<BrandProfile> & { id: string } =>
        isPlainObject(item) && typeof item.id === 'string' && item.id.trim().length > 0
    );

    const rawReports = safeReadArray<unknown>(KEYS.ANALYTICS);
    const cleanedReports = rawReports.filter((r) => {
      if (!isPlainObject(r)) return false;
      const id = String(r.id || '');
      const isSampleFlag =
        Boolean(r.isSample) ||
        id.startsWith('rep-sample-') ||
        /sample dataset/i.test(String(r.fileName || ''));
      return !isSampleFlag;
    });
    if (cleanedReports.length !== rawReports.length) {
      safeWrite(KEYS.ANALYTICS, cleanedReports);
    }

    const rawCalendars = safeReadArray<unknown>(KEYS.CALENDARS);
    const rawSessions = safeReadArray<unknown>(KEYS.SESSIONS);

    const isUntouchedSampleBrand = (b: Partial<BrandProfile> & { id: string }): boolean => {
      const looksLikeSeed =
        b.id === 'brand-default-1' || b.isSample === true || b.name === 'Atelier Botanical';
      if (!looksLikeSeed) return false;

      const hasRealReports = cleanedReports.some((r) => isPlainObject(r) && r.brandId === b.id);
      const hasCalendars = rawCalendars.some((c) => isPlainObject(c) && c.brandId === b.id);
      const userTypedMessages = rawSessions.some((s) => {
        if (!isPlainObject(s) || s.brandId !== b.id || !Array.isArray(s.messages)) return false;
        return s.messages.some((m) => isPlainObject(m) && m.role === 'user');
      });
      return !hasRealReports && !hasCalendars && !userTypedMessages;
    };

    const filteredBrands = rawBrands
      .filter((b) => !isUntouchedSampleBrand(b))
      .map((b) => normalizeBrand({ ...b, isSample: false }));

    safeWrite(KEYS.BRANDS, filteredBrands);

    const keptBrandIds = new Set(filteredBrands.map((b) => b.id));
    keptBrandIds.add(BRANDLESS_SCOPE_ID);

    if (rawSessions.length > 0) {
      const cleanedSessions = rawSessions.filter(
        (s) => isPlainObject(s) && typeof s.brandId === 'string' && keptBrandIds.has(s.brandId)
      );
      safeWrite(KEYS.SESSIONS, cleanedSessions);
    }

    const activeBrand = safeRead<unknown>(KEYS.ACTIVE_BRAND, '');
    if (
      typeof activeBrand === 'string' &&
      activeBrand &&
      activeBrand !== NO_BRAND_SENTINEL &&
      !keptBrandIds.has(activeBrand)
    ) {
      safeWrite(KEYS.ACTIVE_BRAND, filteredBrands[0]?.id || NO_BRAND_SENTINEL);
    }
  } catch {
    // Ignore storage migration errors
  }
}

export function loadBrands(): BrandProfile[] {
  runSampleCleanupMigrationIfNeeded();
  const rawList = safeReadArray<unknown>(KEYS.BRANDS);
  const validList = rawList.filter(
    (item): item is Partial<BrandProfile> & { id: string } =>
      isPlainObject(item) && typeof item.id === 'string' && item.id.trim().length > 0
  );
  return validList.map(normalizeBrand);
}

export function saveBrands(brands: BrandProfile[]): SaveResult {
  return safeWrite(KEYS.BRANDS, brands);
}

export function loadActiveBrandId(brands: BrandProfile[] = []): string {
  if (!Array.isArray(brands) || brands.length === 0) return '';
  const stored = safeRead<unknown>(KEYS.ACTIVE_BRAND, '');
  if (stored === NO_BRAND_SENTINEL) return '';
  if (typeof stored === 'string' && stored && brands.some((b) => b.id === stored)) return stored;
  return brands[0]?.id || '';
}

export function saveActiveBrandId(id: string): SaveResult {
  return safeWrite(KEYS.ACTIVE_BRAND, id ? id : NO_BRAND_SENTINEL);
}

function normalizeMessage(raw: unknown): ChatMessage | null {
  if (!isPlainObject(raw) || typeof raw.content !== 'string') return null;
  return {
    id: asString(raw.id, `msg-${Math.random().toString(36).slice(2, 8)}`),
    role: raw.role === 'user' ? 'user' : 'assistant',
    content: raw.content,
    modes: Array.isArray(raw.modes) ? (raw.modes as ChatMessage['modes']) : undefined,
    platforms: Array.isArray(raw.platforms)
      ? (raw.platforms as SocialPlatform[])
      : undefined,
    analysisMode: raw.analysisMode === 'individual' ? 'individual' : raw.analysisMode === 'cross' ? 'cross' : undefined,
    modelLabel: typeof raw.modelLabel === 'string' ? raw.modelLabel : undefined,
    attachments: Array.isArray(raw.attachments)
      ? (raw.attachments.filter(isPlainObject) as unknown as ChatMessage['attachments'])
      : undefined,
    sources: Array.isArray(raw.sources)
      ? (raw.sources.filter(isPlainObject) as unknown as ChatMessage['sources'])
      : undefined,
    postCards: Array.isArray(raw.postCards)
      ? (raw.postCards.filter(isPlainObject) as unknown as ChatMessage['postCards'])
      : undefined,
    timestamp: asString(raw.timestamp, new Date().toISOString()),
  };
}

export function loadSessions(defaultBrandId: string, defaultBrandName?: string): ChatSession[] {
  const scopeId = defaultBrandId || BRANDLESS_SCOPE_ID;
  const rawList = safeReadArray<unknown>(KEYS.SESSIONS);
  const validList = rawList.filter(
    (s): s is Record<string, unknown> =>
      isPlainObject(s) && typeof s.id === 'string' && Array.isArray(s.messages)
  );
  if (validList.length === 0) {
    const initial = createInitialSession(scopeId, defaultBrandName);
    safeWrite(KEYS.SESSIONS, [initial]);
    return [initial];
  }
  return validList.map((s) => {
    const messages = (s.messages as unknown[])
      .map(normalizeMessage)
      .filter((m): m is ChatMessage => m !== null);
    return {
      id: asString(s.id),
      title: asString(s.title, 'Strategy Session'),
      brandId: asString(s.brandId) || scopeId,
      modelLabel: typeof s.modelLabel === 'string' ? s.modelLabel : undefined,
      platforms: Array.isArray(s.platforms) ? (s.platforms as SocialPlatform[]) : undefined,
      analysisMode: s.analysisMode === 'individual' ? 'individual' : s.analysisMode === 'cross' ? 'cross' : undefined,
      workspaceContext: typeof s.workspaceContext === 'string' ? s.workspaceContext : undefined,
      createdAt: asString(s.createdAt, asString(s.updatedAt, new Date().toISOString())),
      updatedAt: asString(s.updatedAt, new Date().toISOString()),
      messages,
    };
  });
}

export function saveSessions(sessions: ChatSession[]): SaveResult {
  const compact = sessions.slice(0, 40).map((s) => ({
    ...s,
    messages: (Array.isArray(s.messages) ? s.messages : []).slice(-40).map((m) => ({
      ...m,
      attachments: Array.isArray(m.attachments)
        ? m.attachments.map((a) => ({
            name: a.name,
            kind: a.kind,
            mimeType: a.mimeType,
          }))
        : undefined,
    })),
  }));
  const firstAttempt = safeWrite(KEYS.SESSIONS, compact);
  if (firstAttempt.ok) return firstAttempt;

  // Retry with tighter compaction if browser storage quota is near full
  const emergencyCompact = sessions.slice(0, 15).map((s, sIdx) => ({
    ...s,
    messages: (Array.isArray(s.messages) ? s.messages : []).slice(-20).map((m) => ({
      ...m,
      content:
        typeof m.content === 'string' && m.content.length > 10000
          ? `${m.content.slice(0, 10000)}\n...[trimmed for browser storage]`
          : m.content,
      postCards: sIdx < 3 ? m.postCards : undefined,
      attachments: Array.isArray(m.attachments)
        ? m.attachments.map((a) => ({
            name: a.name,
            kind: a.kind,
            mimeType: a.mimeType,
          }))
        : undefined,
    })),
  }));
  return safeWrite(KEYS.SESSIONS, emergencyCompact);
}

export function loadActiveSessionId(sessions: ChatSession[]): string {
  const stored = safeRead<unknown>(KEYS.ACTIVE_SESSION, '');
  if (typeof stored === 'string' && stored && sessions.some((s) => s.id === stored)) return stored;
  return sessions[0]?.id || '';
}

export function saveActiveSessionId(id: string): SaveResult {
  return safeWrite(KEYS.ACTIVE_SESSION, id);
}

export function loadCalendars(fallbackBrandId = BRANDLESS_SCOPE_ID): CalendarPlan[] {
  const list = safeReadArray<unknown>(KEYS.CALENDARS);
  return list
    .filter((c): c is Record<string, unknown> => isPlainObject(c) && typeof c.id === 'string')
    .map((c) => {
      const items = Array.isArray(c.items)
        ? c.items.filter(isPlainObject).map((it, idx) => ({
            id: asString(it.id, `cal-item-${idx}`),
            date: asString(it.date, ''),
            dayLabel: asString(it.dayLabel, ''),
            platform: asString(it.platform, 'Instagram') as SocialPlatform,
            contentPillar: asString(it.contentPillar, 'Strategy'),
            topic: asString(it.topic, 'Untitled Post'),
            format: asString(it.format, 'Post'),
            hook: asString(it.hook, ''),
            creativeDirection: asString(it.creativeDirection, ''),
            captionBrief: asString(it.captionBrief, ''),
            cta: asString(it.cta, ''),
            objective: asString(it.objective, ''),
            recommendedTime: asString(it.recommendedTime, ''),
            status: (['Planned', 'Drafting', 'Ready', 'Published'].includes(String(it.status))
              ? it.status
              : 'Planned') as CalendarItemStatus,
          }))
        : [];
      const milestones = Array.isArray(c.milestones)
        ? c.milestones.filter(isPlainObject).map((m, idx) => ({
            id: asString(m.id, `ms-${idx}`),
            title: asString(m.title, 'Milestone'),
            dueDate: asString(m.dueDate, ''),
            done: Boolean(m.done),
          }))
        : [];

      return {
        id: asString(c.id),
        brandId: asString(c.brandId) || fallbackBrandId,
        title: asString(c.title, 'Campaign Plan'),
        durationDays: asNumber(c.durationDays, 14),
        goal: asString(c.goal, ''),
        platforms: Array.isArray(c.platforms) ? (c.platforms as SocialPlatform[]) : undefined,
        targetAudience: typeof c.targetAudience === 'string' ? c.targetAudience : '',
        performanceGoals: asStringArray(c.performanceGoals),
        milestones,
        weeklyThemes: asStringArray(c.weeklyThemes),
        batchingRecommendations: asStringArray(c.batchingRecommendations),
        repurposingOpportunities: asStringArray(c.repurposingOpportunities),
        items,
        campaignRequirements:
          typeof c.campaignRequirements === 'string' ? c.campaignRequirements : '',
        createdAt: asString(c.createdAt, new Date().toISOString()),
      };
    });
}

export function saveCalendars(calendars: CalendarPlan[]): SaveResult {
  return safeWrite(KEYS.CALENDARS, calendars.slice(0, 24));
}

function normalizeDataQuality(raw: unknown): DatasetQualityReport | undefined {
  if (!isPlainObject(raw)) return undefined;
  const missingByField: Record<string, number> = {};
  if (isPlainObject(raw.missingByField)) {
    for (const [k, v] of Object.entries(raw.missingByField)) {
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
        missingByField[k] = v;
      }
    }
  }
  return {
    rawRowCount: asNumber(raw.rawRowCount, 0),
    cleanRowCount: asNumber(raw.cleanRowCount, 0),
    ...(typeof raw.excludedRowsCount === 'number' && Number.isFinite(raw.excludedRowsCount)
      ? { excludedRowsCount: raw.excludedRowsCount }
      : {}),
    duplicatesRemoved: asNumber(raw.duplicatesRemoved, 0),
    repeatedHeadersRemoved: asNumber(raw.repeatedHeadersRemoved, 0),
    summaryRowsRemoved: asNumber(raw.summaryRowsRemoved, 0),
    blankRowsRemoved: asNumber(raw.blankRowsRemoved, 0),
    skippedPreambleRows: asNumber(raw.skippedPreambleRows, 0),
    malformedRowsCount: asNumber(raw.malformedRowsCount, 0),
    rowsWithMissingValues: asNumber(raw.rowsWithMissingValues, 0),
    totalMissingCells: asNumber(raw.totalMissingCells, 0),
    invalidDateRowsCount: asNumber(raw.invalidDateRowsCount, 0),
    anomalousMetricRowsCount: asNumber(raw.anomalousMetricRowsCount, 0),
    missingByField,
    qualityScore: asNumber(raw.qualityScore, 100),
    ...(typeof raw.qualityScoreFormula === 'string' && raw.qualityScoreFormula
      ? { qualityScoreFormula: raw.qualityScoreFormula }
      : {}),
    issues: asStringArray(raw.issues),
  };
}

function normalizeDatasetFile(raw: unknown): AnalyticsDatasetFile | null {
  if (!isPlainObject(raw)) return null;
  const dw = isPlainObject(raw.dateWindow)
    ? {
        earliest: asString(raw.dateWindow.earliest),
        latest: asString(raw.dateWindow.latest),
      }
    : null;
  const rawAssigned = typeof raw.assignedPlatform === 'string' ? raw.assignedPlatform.trim() : '';
  const assignedPlatform = (ALL_PLATFORMS as readonly string[]).includes(rawAssigned)
    ? (rawAssigned as SocialPlatform)
    : '';
  const rawConf = typeof raw.platformConfidence === 'string' ? raw.platformConfidence : '';
  const platformConfidence: DatasetPlatformConfidence | undefined =
    rawConf === 'verified_column' ||
    rawConf === 'inferred_structure' ||
    rawConf === 'manual' ||
    rawConf === 'unidentified'
      ? rawConf
      : undefined;
  const dataQuality = normalizeDataQuality(raw.dataQuality);

  return {
    id: asString(raw.id, `file-${Math.random().toString(36).slice(2, 7)}`),
    fileName: asString(raw.fileName, 'uploaded.csv'),
    sizeBytes: asNumber(raw.sizeBytes, 0),
    uploadedAt: asString(raw.uploadedAt, new Date().toISOString()),
    rowCount: asNumber(raw.rowCount, 0),
    duplicatesRemoved: asNumber(raw.duplicatesRemoved, 0),
    dateWindow: dw && dw.earliest && dw.latest ? dw : null,
    platforms: asStringArray(raw.platforms),
    ...(assignedPlatform !== undefined ? { assignedPlatform } : {}),
    ...(platformConfidence ? { platformConfidence } : {}),
    ...(typeof raw.platformIdentificationNote === 'string' && raw.platformIdentificationNote
      ? { platformIdentificationNote: raw.platformIdentificationNote }
      : {}),
    headers: asStringArray(raw.headers),
    columnMapping: isPlainObject(raw.columnMapping)
      ? (raw.columnMapping as AnalyticsDatasetFile['columnMapping'])
      : {},
    presentMetrics: isPlainObject(raw.presentMetrics)
      ? (raw.presentMetrics as Record<string, boolean>)
      : {},
    warnings: asStringArray(raw.warnings),
    ...(dataQuality ? { dataQuality } : {}),
  };
}

export function loadAnalyticsReports(fallbackBrandId = BRANDLESS_SCOPE_ID): AnalyticsReport[] {
  const list = safeReadArray<unknown>(KEYS.ANALYTICS);
  return list
    .filter(
      (r): r is Record<string, unknown> =>
        isPlainObject(r) &&
        typeof r.id === 'string' &&
        isPlainObject(r.summary) &&
        Array.isArray(r.rows)
    )
    .map((r) => {
      const rawAi = isPlainObject(r.aiInsights) ? r.aiInsights : {};
      const rawSummary = isPlainObject(r.summary) ? r.summary : {};
      const files = Array.isArray(r.files)
        ? r.files.map(normalizeDatasetFile).filter((f): f is AnalyticsDatasetFile => f !== null)
        : undefined;

      const dataQuality = normalizeDataQuality(r.dataQuality);
      return {
        id: asString(r.id),
        brandId: asString(r.brandId) || fallbackBrandId,
        isSample: false,
        fileName: asString(r.fileName, 'Uploaded Dataset'),
        createdAt: asString(r.createdAt, new Date().toISOString()),
        files,
        duplicatesRemoved: asNumber(r.duplicatesRemoved, 0),
        presentMetrics: isPlainObject(r.presentMetrics)
          ? (r.presentMetrics as Record<string, boolean>)
          : undefined,
        warnings: Array.isArray(r.warnings) ? asStringArray(r.warnings) : undefined,
        ...(dataQuality ? { dataQuality } : {}),
        summary: {
          totalPosts: asNumber(rawSummary.totalPosts, 0),
          totalViews: asNumber(rawSummary.totalViews, 0),
          totalReach: asNumber(rawSummary.totalReach, 0),
          avgEngagementRate: asNumber(rawSummary.avgEngagementRate, 0),
          totalSaves: asNumber(rawSummary.totalSaves, 0),
          totalShares: asNumber(rawSummary.totalShares, 0),
          topFormat: asString(rawSummary.topFormat, 'N/A'),
          bestPostTitle: asString(rawSummary.bestPostTitle, 'N/A'),
          weakPostTitle: asString(rawSummary.weakPostTitle, 'N/A'),
          ...(typeof rawSummary.reachPostCount === 'number'
            ? { reachPostCount: rawSummary.reachPostCount }
            : {}),
          ...(typeof rawSummary.viewsPostCount === 'number'
            ? { viewsPostCount: rawSummary.viewsPostCount }
            : {}),
          ...(typeof rawSummary.impressionsPostCount === 'number'
            ? { impressionsPostCount: rawSummary.impressionsPostCount }
            : {}),
          ...(typeof rawSummary.hasMixedExposureMetrics === 'boolean'
            ? { hasMixedExposureMetrics: rawSummary.hasMixedExposureMetrics }
            : {}),
          ...(typeof rawSummary.exposureCompatibilityWarning === 'string' &&
          rawSummary.exposureCompatibilityWarning
            ? { exposureCompatibilityWarning: rawSummary.exposureCompatibilityWarning }
            : {}),
        },
        platformBreakdown: Array.isArray(r.platformBreakdown)
          ? (r.platformBreakdown as AnalyticsReport['platformBreakdown'])
          : [],
        formatBreakdown: Array.isArray(r.formatBreakdown)
          ? (r.formatBreakdown as AnalyticsReport['formatBreakdown'])
          : [],
        rows: Array.isArray(r.rows) ? (r.rows as AnalyticsReport['rows']) : [],
        aiInsights: {
          verifiedFindings: asStringArray(rawAi.verifiedFindings),
          aiEstimates: asStringArray(rawAi.aiEstimates),
          contentRankingsSummary: asString(rawAi.contentRankingsSummary),
          audienceAndFormatPatterns: asString(rawAi.audienceAndFormatPatterns),
          nextActions: asStringArray(rawAi.nextActions),
          roadmapPhases: Array.isArray(rawAi.roadmapPhases)
            ? (rawAi.roadmapPhases as AnalyticsReport['aiInsights']['roadmapPhases'])
            : [],
        },
      };
    });
}

export function saveAnalyticsReports(reports: AnalyticsReport[]): SaveResult {
  const sliced = reports.slice(0, 20);
  const firstAttempt = safeWrite(KEYS.ANALYTICS, sliced);
  if (firstAttempt.ok) return firstAttempt;

  // Trim older reports / oversized row lists cleanly on storage pressure
  const compactReports = reports.slice(0, 8).map((r, idx) => ({
    ...r,
    rows: idx === 0 ? r.rows.slice(0, 1500) : r.rows.slice(0, 400),
  }));
  const secondAttempt = safeWrite(KEYS.ANALYTICS, compactReports);
  if (secondAttempt.ok) return secondAttempt;

  return safeWrite(KEYS.ANALYTICS, reports.slice(0, 3));
}

function normalizeGroundingSourcesList(raw: unknown): GroundingSource[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const list = raw
    .filter(isPlainObject)
    .map((s) => ({
      title: asString(s.title, asString(s.uri, 'Source')),
      uri: asString(s.uri),
      ...(typeof s.domain === 'string' && s.domain ? { domain: s.domain } : {}),
      ...(typeof s.publishedDate === 'string' && s.publishedDate
        ? { publishedDate: s.publishedDate }
        : {}),
      ...(typeof s.retrievedAt === 'string' && s.retrievedAt ? { retrievedAt: s.retrievedAt } : {}),
      ...(typeof s.snippet === 'string' && s.snippet ? { snippet: s.snippet } : {}),
    }))
    .filter((s) => Boolean(s.uri));
  return list.length > 0 ? list : undefined;
}

export function loadStudioDrafts(fallbackBrandId = BRANDLESS_SCOPE_ID): StudioDraftRecord[] {
  const list = safeReadArray<unknown>(KEYS.STUDIO_DRAFTS);
  return list
    .filter(
      (d): d is Record<string, unknown> =>
        isPlainObject(d) && typeof d.id === 'string' && isPlainObject(d.deliverable)
    )
    .map((d) => {
      const del = d.deliverable as Record<string, unknown>;
      const seo = isPlainObject(del.seoStrategy) ? del.seoStrategy : {};
      const deliverable: StudioDeliverable = {
        deliverableType:
          del.deliverableType === 'video_storyboard' || del.deliverableType === 'hooks_seo'
            ? del.deliverableType
            : 'multi_platform_pack',
        title: asString(del.title, asString(d.title, 'Studio Draft')),
        summary: asString(del.summary),
        platformPacks: Array.isArray(del.platformPacks)
          ? del.platformPacks.filter(isPlainObject).map((p) => ({
              platform: asString(p.platform, 'Instagram') as SocialPlatform,
              format: asString(p.format, 'Post'),
              ...(typeof p.creativeTitle === 'string' ? { creativeTitle: p.creativeTitle } : {}),
              ...(typeof p.creativeObjective === 'string'
                ? { creativeObjective: p.creativeObjective }
                : {}),
              ...(typeof p.audienceInsight === 'string'
                ? { audienceInsight: p.audienceInsight }
                : {}),
              hook: asString(p.hook),
              body: asString(p.body),
              cta: asString(p.cta),
              visualDirection: asString(p.visualDirection),
              visualHeadline: typeof p.visualHeadline === 'string' ? p.visualHeadline : undefined,
              visualSubtext: typeof p.visualSubtext === 'string' ? p.visualSubtext : undefined,
              visualKicker: typeof p.visualKicker === 'string' ? p.visualKicker : undefined,
              visualStyle: p.visualStyle as StudioDeliverable['platformPacks'][0]['visualStyle'],
              aspectRatio: p.aspectRatio as StudioDeliverable['platformPacks'][0]['aspectRatio'],
              ...(typeof p.imageGenerationPrompt === 'string'
                ? { imageGenerationPrompt: p.imageGenerationPrompt }
                : {}),
              ...(typeof p.compositionInstructions === 'string'
                ? { compositionInstructions: p.compositionInstructions }
                : {}),
              ...(typeof p.colorTypographySpec === 'string'
                ? { colorTypographySpec: p.colorTypographySpec }
                : {}),
              ...(typeof p.whyItFitsPlatform === 'string'
                ? { whyItFitsPlatform: p.whyItFitsPlatform }
                : {}),
              ...(normalizeGroundingSourcesList(p.trendSources)
                ? { trendSources: normalizeGroundingSourcesList(p.trendSources) }
                : {}),
              ...(typeof p.generatedImageUrl === 'string'
                ? { generatedImageUrl: p.generatedImageUrl }
                : {}),
              ...(typeof p.generatedImageModel === 'string'
                ? { generatedImageModel: p.generatedImageModel }
                : {}),
              ...(typeof p.referenceImageUrl === 'string'
                ? { referenceImageUrl: p.referenceImageUrl }
                : {}),
              ...(typeof p.productImageUrl === 'string'
                ? { productImageUrl: p.productImageUrl }
                : {}),
              ...(typeof p.brandLogoText === 'string'
                ? { brandLogoText: p.brandLogoText }
                : {}),
              ...(p.visualGenerationLevel === 1 ||
              p.visualGenerationLevel === 2 ||
              p.visualGenerationLevel === 3 ||
              p.visualGenerationLevel === 4
                ? { visualGenerationLevel: p.visualGenerationLevel }
                : {}),
              ...(p.visualAssetLabel === 'AI-generated image' ||
              p.visualAssetLabel === 'Editable HTML/CSS preview' ||
              p.visualAssetLabel === 'SVG-generated design' ||
              p.visualAssetLabel === 'Text-only creative concept'
                ? { visualAssetLabel: p.visualAssetLabel }
                : {}),
              ...(p.visualRenderMode === 'ai_image' ||
              p.visualRenderMode === 'html_css_preview' ||
              p.visualRenderMode === 'svg_design' ||
              p.visualRenderMode === 'data_driven' ||
              p.visualRenderMode === 'text_concept'
                ? { visualRenderMode: p.visualRenderMode }
                : {}),
              ...(p.imageGenerationStatus === 'generated' ||
              p.imageGenerationStatus === 'preview_only' ||
              p.imageGenerationStatus === 'svg_design' ||
              p.imageGenerationStatus === 'data_driven' ||
              p.imageGenerationStatus === 'text_only' ||
              p.imageGenerationStatus === 'unavailable'
                ? { imageGenerationStatus: p.imageGenerationStatus }
                : {}),
              ...(typeof p.imageUnavailableReason === 'string'
                ? { imageUnavailableReason: p.imageUnavailableReason }
                : {}),
              ...(Array.isArray(p.attemptedImageModels)
                ? { attemptedImageModels: asStringArray(p.attemptedImageModels) }
                : {}),
              seoKeywords: asStringArray(p.seoKeywords),
              hashtags: asStringArray(p.hashtags),
              postingNote: asString(p.postingNote),
            }))
          : [],
        hookVariations: Array.isArray(del.hookVariations)
          ? del.hookVariations.filter(isPlainObject).map((h) => ({
              hook: asString(h.hook),
              angle: asString(h.angle),
              whyItWorks: asString(h.whyItWorks),
            }))
          : [],
        seoStrategy: {
          primaryKeywords: asStringArray(seo.primaryKeywords),
          searchIntent: asString(seo.searchIntent),
          titles: asStringArray(seo.titles),
          metaDescription: asString(seo.metaDescription),
        },
        storyboard: Array.isArray(del.storyboard)
          ? (del.storyboard as StudioDeliverable['storyboard'])
          : [],
        bRollSuggestions: asStringArray(del.bRollSuggestions),
        editingInstructions: asStringArray(del.editingInstructions),
      };
      return {
        id: asString(d.id),
        brandId: asString(d.brandId) || fallbackBrandId,
        title: asString(d.title, deliverable.title),
        topic: asString(d.topic),
        objective: asString(d.objective),
        formatLabel: asString(d.formatLabel, 'Multi-Platform Pack'),
        platforms: Array.isArray(d.platforms) ? (d.platforms as SocialPlatform[]) : ['Instagram'],
        deliverable,
        createdAt: asString(d.createdAt, new Date().toISOString()),
        updatedAt: asString(d.updatedAt, new Date().toISOString()),
      };
    });
}

export function saveStudioDrafts(drafts: StudioDraftRecord[]): SaveResult {
  const first = safeWrite(KEYS.STUDIO_DRAFTS, drafts.slice(0, 40));
  if (first.ok) return first;
  const compacted = drafts.slice(0, 20).map((d, idx) => ({
    ...d,
    deliverable: {
      ...d.deliverable,
      platformPacks: d.deliverable.platformPacks.map((p) =>
        idx > 2 && p.generatedImageUrl
          ? {
              ...p,
              generatedImageUrl: undefined,
              imageGenerationStatus: 'preview_only' as const,
            }
          : p
      ),
    },
  }));
  return safeWrite(KEYS.STUDIO_DRAFTS, compacted);
}

function normalizePillarScore(raw: unknown): { score: number; explanation: string } {
  if (!isPlainObject(raw)) return { score: 0, explanation: '' };
  const rawScore = Number(raw.score);
  const clamped = Number.isFinite(rawScore)
    ? Math.max(1, Math.min(10, Math.round(rawScore * 10) / 10))
    : 0;
  return {
    score: clamped,
    explanation: asString(raw.explanation),
  };
}

export function normalizeVisualAuditResult(raw: unknown): VisualAuditResult {
  const r = isPlainObject(raw) ? raw : {};
  const comp = isPlainObject(r.composition) ? r.composition : {};
  const design = isPlainObject(r.design) ? r.design : {};
  const mkt = isPlainObject(r.marketingEffectiveness) ? r.marketingEffectiveness : {};
  const redesign = isPlainObject(r.redesignedDirection) ? r.redesignedDirection : {};
  const pillarsRaw = isPlainObject(r.pillarScores) ? r.pillarScores : null;

  return {
    creativeType: asString(r.creativeType, 'Social Creative'),
    overallEvaluation: asString(r.overallEvaluation),
    ...(typeof r.subjectiveScoringDisclaimer === 'string' && r.subjectiveScoringDisclaimer
      ? { subjectiveScoringDisclaimer: r.subjectiveScoringDisclaimer }
      : {}),
    ...(pillarsRaw
      ? {
          pillarScores: {
            thumbstop: normalizePillarScore(pillarsRaw.thumbstop),
            compositionHierarchy: normalizePillarScore(pillarsRaw.compositionHierarchy),
            colorTypography: normalizePillarScore(pillarsRaw.colorTypography),
            brandFit: normalizePillarScore(pillarsRaw.brandFit),
          },
        }
      : {}),
    composition: {
      subjectPlacement: asString(comp.subjectPlacement),
      framing: asString(comp.framing),
      visualHierarchy: asString(comp.visualHierarchy),
      background: asString(comp.background),
      lightingContrast: asString(comp.lightingContrast),
      balanceNegativeSpace: asString(comp.balanceNegativeSpace),
    },
    design: {
      colorPalette: asString(design.colorPalette),
      typographyReadability: asString(design.typographyReadability),
      brandingConsistency: asString(design.brandingConsistency),
      layout: asString(design.layout),
    },
    marketingEffectiveness: {
      firstImpression: asString(mkt.firstImpression),
      attentionPotential: asString(mkt.attentionPotential),
      messageClarity: asString(mkt.messageClarity),
      audienceRelevance: asString(mkt.audienceRelevance),
      visualStorytelling: asString(mkt.visualStorytelling),
      ctaVisibility: asString(mkt.ctaVisibility),
    },
    strengths: asStringArray(r.strengths),
    weaknesses: asStringArray(r.weaknesses),
    platformImprovements: asStringArray(r.platformImprovements),
    improvementOpportunities: asStringArray(r.improvementOpportunities),
    recommendedChanges: asStringArray(r.recommendedChanges),
    ...(typeof r.imageGenerationPrompt === 'string' && r.imageGenerationPrompt
      ? { imageGenerationPrompt: r.imageGenerationPrompt }
      : {}),
    redesignedDirection: {
      conceptTitle: asString(redesign.conceptTitle, 'Redesigned Concept'),
      creativeDirection: asString(redesign.creativeDirection),
      compositionLayout: asString(redesign.compositionLayout),
      colorPalette: asString(redesign.colorPalette),
      typography: asString(redesign.typography),
      textOverlay: asString(redesign.textOverlay),
      visualStorytelling: asString(redesign.visualStorytelling),
      editingNotes: asString(redesign.editingNotes),
    },
  };
}

export function loadVisualAudits(fallbackBrandId = BRANDLESS_SCOPE_ID): VisualAuditRecord[] {
  const list = safeReadArray<unknown>(KEYS.VISUAL_AUDITS);
  return list
    .filter(
      (a): a is Record<string, unknown> =>
        isPlainObject(a) && typeof a.id === 'string' && isPlainObject(a.result)
    )
    .map((a) => ({
      id: asString(a.id),
      brandId: asString(a.brandId) || fallbackBrandId,
      platform: (asString(a.platform) || 'Instagram') as SocialPlatform,
      creativeGoal: asString(a.creativeGoal),
      imageName: asString(a.imageName, 'creative.png'),
      ...(typeof a.imagePreviewUrl === 'string' && a.imagePreviewUrl
        ? { imagePreviewUrl: a.imagePreviewUrl }
        : {}),
      createdAt: asString(a.createdAt, new Date().toISOString()),
      ...(typeof a.modelLabel === 'string' && a.modelLabel ? { modelLabel: a.modelLabel } : {}),
      result: normalizeVisualAuditResult(a.result),
    }));
}

export function saveVisualAudits(records: VisualAuditRecord[]): SaveResult {
  const first = safeWrite(KEYS.VISUAL_AUDITS, records.slice(0, 30));
  if (first.ok) return first;
  const compacted = records.slice(0, 20).map((r) => ({
    ...r,
    imagePreviewUrl: undefined,
  }));
  return safeWrite(KEYS.VISUAL_AUDITS, compacted);
}

export function loadTheme(): 'light' | 'dark' {
  const stored = safeRead<unknown>(KEYS.THEME, 'dark');
  return stored === 'light' ? 'light' : 'dark';
}

export function saveTheme(theme: 'light' | 'dark'): SaveResult {
  return safeWrite(KEYS.THEME, theme);
}

export const DEFAULT_AI_CONFIG: AiSelectionConfig = {
  providerId: 'gemini_default',
  modelId: 'gemini-4-hydrogen',
  fallbackMode: 'ask',
};

export function loadAiConfig(): AiSelectionConfig {
  const stored = safeReadObject<AiSelectionConfig>(KEYS.AI_CONFIG);
  return {
    providerId:
      typeof stored.providerId === 'string' && stored.providerId
        ? stored.providerId
        : DEFAULT_AI_CONFIG.providerId,
    modelId:
      typeof stored.modelId === 'string' && stored.modelId
        ? stored.modelId
        : DEFAULT_AI_CONFIG.modelId,
    fallbackMode:
      stored.fallbackMode === 'auto_free' ||
      stored.fallbackMode === 'off' ||
      stored.fallbackMode === 'ask'
        ? stored.fallbackMode
        : DEFAULT_AI_CONFIG.fallbackMode,
    ...(typeof stored.visionProviderId === 'string' && stored.visionProviderId
      ? { visionProviderId: stored.visionProviderId }
      : {}),
    ...(typeof stored.visionModelId === 'string' && stored.visionModelId
      ? { visionModelId: stored.visionModelId }
      : {}),
    ...(typeof stored.imageProviderId === 'string' && stored.imageProviderId
      ? { imageProviderId: stored.imageProviderId }
      : {}),
    ...(typeof stored.imageModelId === 'string' && stored.imageModelId
      ? { imageModelId: stored.imageModelId }
      : {}),
  };
}

export function saveAiConfig(config: AiSelectionConfig): SaveResult {
  return safeWrite(KEYS.AI_CONFIG, config);
}

export interface StoredAnalysisScope {
  mode: AnalysisMode;
  focusedPlatform: SocialPlatform;
  comparisonPlatforms?: SocialPlatform[];
}

export function loadAnalysisScope(defaultPlatform: SocialPlatform = 'Instagram'): StoredAnalysisScope {
  const stored = safeReadObject<StoredAnalysisScope>(KEYS.ANALYSIS_SCOPE);
  return {
    mode: stored.mode === 'individual' ? 'individual' : 'cross',
    focusedPlatform:
      typeof stored.focusedPlatform === 'string' && stored.focusedPlatform
        ? (stored.focusedPlatform as SocialPlatform)
        : defaultPlatform,
    comparisonPlatforms: Array.isArray(stored.comparisonPlatforms)
      ? (stored.comparisonPlatforms as SocialPlatform[])
      : undefined,
  };
}

export function saveAnalysisScope(scope: StoredAnalysisScope): SaveResult {
  return safeWrite(KEYS.ANALYSIS_SCOPE, scope);
}

export function loadBrandScopes(defaultBrandId: string): Record<string, StoredAnalysisScope> {
  const rawMap = safeReadObject<Record<string, unknown>>(KEYS.BRAND_SCOPES);
  const cleanMap: Record<string, StoredAnalysisScope> = {};
  for (const [k, v] of Object.entries(rawMap)) {
    if (isPlainObject(v)) {
      cleanMap[k] = {
        mode: v.mode === 'individual' ? 'individual' : 'cross',
        focusedPlatform:
          typeof v.focusedPlatform === 'string' && v.focusedPlatform
            ? (v.focusedPlatform as SocialPlatform)
            : 'Instagram',
        comparisonPlatforms: Array.isArray(v.comparisonPlatforms)
          ? (v.comparisonPlatforms as SocialPlatform[])
          : undefined,
      };
    }
  }
  const key = defaultBrandId || BRANDLESS_SCOPE_ID;
  if (!cleanMap[key]) {
    cleanMap[key] = loadAnalysisScope('Instagram');
  }
  return cleanMap;
}

export function saveBrandScopes(scopes: Record<string, StoredAnalysisScope>): SaveResult {
  return safeWrite(KEYS.BRAND_SCOPES, scopes);
}

export function loadAllAnalyticsLabPrefs(): Record<string, AnalyticsLabWorkspaceState> {
  const rawMap = safeReadObject<Record<string, unknown>>(KEYS.ANALYTICS_LAB_PREFS);
  const clean: Record<string, AnalyticsLabWorkspaceState> = {};
  for (const [k, v] of Object.entries(rawMap)) {
    if (!isPlainObject(v)) continue;
    const selectedPlatforms = Array.isArray(v.selectedPlatforms)
      ? v.selectedPlatforms.filter((p): p is SocialPlatform =>
          typeof p === 'string' && (ALL_PLATFORMS as readonly string[]).includes(p)
        )
      : [];
    const activeFilter =
      typeof v.activePlatformFilter === 'string' &&
      (v.activePlatformFilter === 'ALL' ||
        (ALL_PLATFORMS as readonly string[]).includes(v.activePlatformFilter))
        ? (v.activePlatformFilter as 'ALL' | SocialPlatform)
        : 'ALL';
    const datePreset =
      v.datePreset === '7d' ||
      v.datePreset === '14d' ||
      v.datePreset === '30d' ||
      v.datePreset === '90d'
        ? v.datePreset
        : 'all';
    clean[k] = {
      selectedReportId: typeof v.selectedReportId === 'string' ? v.selectedReportId : '',
      selectedPlatforms,
      activePlatformFilter: activeFilter,
      excludedFileIds: asStringArray(v.excludedFileIds),
      datePreset,
    };
  }
  return clean;
}

export function saveAllAnalyticsLabPrefs(
  prefs: Record<string, AnalyticsLabWorkspaceState>
): SaveResult {
  return safeWrite(KEYS.ANALYTICS_LAB_PREFS, prefs);
}

export function normalizePostDeepDiveResult(raw: unknown, fallbackPlatform: SocialPlatform): PostDeepDiveResult {
  const r = isPlainObject(raw) ? raw : {};
  const rewrite = isPlainObject(r.captionOrScriptRewrite) ? r.captionOrScriptRewrite : {};
  const tweaks = isPlainObject(r.platformSpecificTweaks) ? r.platformSpecificTweaks : {};
  const verdict =
    r.performanceVerdict === 'Outperformer' ||
    r.performanceVerdict === 'Solid' ||
    r.performanceVerdict === 'Needs Optimization'
      ? r.performanceVerdict
      : 'Solid';

  return {
    platform: (asString(r.platform) || fallbackPlatform) as SocialPlatform,
    postTitle: asString(r.postTitle, 'Analyzed Post'),
    format: asString(r.format, 'Post'),
    performanceVerdict: verdict,
    verifiedMetricsUsed: asStringArray(r.verifiedMetricsUsed),
    unavailableMetricsNotice: asString(r.unavailableMetricsNotice),
    whyItPerformed: asString(r.whyItPerformed),
    strengths: asStringArray(r.strengths),
    weaknesses: asStringArray(r.weaknesses),
    hookImprovements: asStringArray(r.hookImprovements),
    captionOrScriptRewrite: {
      hook: asString(rewrite.hook),
      body: asString(rewrite.body),
      cta: asString(rewrite.cta),
    },
    platformSpecificTweaks: {
      titleOptions: asStringArray(tweaks.titleOptions),
      thumbnailConcept: typeof tweaks.thumbnailConcept === 'string' ? tweaks.thumbnailConcept : undefined,
      seoKeywordsOrTags: asStringArray(tweaks.seoKeywordsOrTags),
      formatRecommendation: asString(tweaks.formatRecommendation),
    },
  };
}

export function loadPostAnalyses(fallbackBrandId = BRANDLESS_SCOPE_ID): PostDeepDiveRecord[] {
  const list = safeReadArray<unknown>(KEYS.POST_ANALYSES);
  return list
    .filter(
      (r): r is Record<string, unknown> =>
        isPlainObject(r) && typeof r.id === 'string' && isPlainObject(r.result)
    )
    .map((r) => {
      const platform = (asString(r.platform) || 'Instagram') as SocialPlatform;
      return {
        id: asString(r.id),
        brandId: asString(r.brandId) || fallbackBrandId,
        platform,
        createdAt: asString(r.createdAt, new Date().toISOString()),
        result: normalizePostDeepDiveResult(r.result, platform),
      };
    });
}

export function savePostAnalyses(records: PostDeepDiveRecord[]): SaveResult {
  return safeWrite(KEYS.POST_ANALYSES, records.slice(0, 60));
}

export function normalizeCompetitorResult(
  raw: unknown,
  fallbackPlatform: SocialPlatform,
  fallbackName: string
): PlatformCompetitorResult {
  const r = isPlainObject(raw) ? raw : {};
  const formatsRaw = Array.isArray(r.contentFormatsUsed) ? r.contentFormatsUsed : [];
  const contentFormatsUsed = formatsRaw.filter(isPlainObject).map((f) => ({
    format: asString(f.format, 'Post'),
    role: asString(f.role, ''),
  }));
  const sources = normalizeGroundingSourcesList(r.sources);

  return {
    platform: (asString(r.platform) || fallbackPlatform) as SocialPlatform,
    competitorName: asString(r.competitorName, fallbackName),
    ...(typeof r.websiteUrl === 'string' && r.websiteUrl ? { websiteUrl: r.websiteUrl } : {}),
    ...(typeof r.socialProfileUrl === 'string' && r.socialProfileUrl
      ? { socialProfileUrl: r.socialProfileUrl }
      : {}),
    ...(typeof r.retrievedAt === 'string' && r.retrievedAt ? { retrievedAt: r.retrievedAt } : {}),
    ...(sources ? { sources } : {}),
    positioningSummary: asString(r.positioningSummary),
    observedVsEstimatedNote: asString(r.observedVsEstimatedNote),
    contentFormatsUsed,
    postingCadenceAnalysis: asString(r.postingCadenceAnalysis),
    recurringThemes: asStringArray(r.recurringThemes),
    engagementPatterns: asStringArray(r.engagementPatterns),
    topPerformingAngles: asStringArray(r.topPerformingAngles),
    gapsAndOpportunities: asStringArray(r.gapsAndOpportunities),
    differentiationPlaybook: asStringArray(r.differentiationPlaybook),
  };
}

export function loadCompetitorIntel(fallbackBrandId = BRANDLESS_SCOPE_ID): PlatformCompetitorRecord[] {
  const list = safeReadArray<unknown>(KEYS.COMPETITOR_INTEL);
  return list
    .filter(
      (r): r is Record<string, unknown> =>
        isPlainObject(r) && typeof r.id === 'string' && isPlainObject(r.result)
    )
    .map((r) => {
      const platform = (asString(r.platform) || 'Instagram') as SocialPlatform;
      const competitorName = asString(r.competitorName, 'Competitor');
      return {
        id: asString(r.id),
        brandId: asString(r.brandId) || fallbackBrandId,
        platform,
        competitorName,
        ...(typeof r.websiteUrl === 'string' && r.websiteUrl ? { websiteUrl: r.websiteUrl } : {}),
        ...(typeof r.socialProfileUrl === 'string' && r.socialProfileUrl
          ? { socialProfileUrl: r.socialProfileUrl }
          : {}),
        notes: asString(r.notes),
        createdAt: asString(r.createdAt, new Date().toISOString()),
        result: normalizeCompetitorResult(r.result, platform, competitorName),
      };
    });
}

export function saveCompetitorIntel(records: PlatformCompetitorRecord[]): SaveResult {
  return safeWrite(KEYS.COMPETITOR_INTEL, records.slice(0, 60));
}
