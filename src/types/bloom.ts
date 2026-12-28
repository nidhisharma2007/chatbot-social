export type SocialPlatform =
  | 'Instagram'
  | 'TikTok'
  | 'YouTube'
  | 'YouTube Shorts'
  | 'LinkedIn'
  | 'Facebook'
  | 'X'
  | 'Pinterest'
  | 'Threads'
  | 'Snapchat';

export const ALL_PLATFORMS: SocialPlatform[] = [
  'Instagram',
  'TikTok',
  'YouTube',
  'YouTube Shorts',
  'LinkedIn',
  'Facebook',
  'X',
  'Pinterest',
  'Threads',
  'Snapchat',
];

export type BloomMode = 'Strategy' | 'Creator' | 'Analyst' | 'Visual' | 'Planner';

export type AnalysisMode = 'cross' | 'individual';

export type WorkspaceTab =
  | 'home'
  | 'copilot'
  | 'platforms'
  | 'visual'
  | 'studio'
  | 'calendar'
  | 'analytics'
  | 'brand';

export interface BrandProfile {
  id: string;
  name: string;
  isSample?: boolean;
  industry: string;
  description: string;
  websiteUrl: string;
  socialLinks: Partial<Record<SocialPlatform, string>>;
  products: string;
  targetAudience: string;
  targetLocations: string;
  voiceTone: string;
  colorPalette: string[];
  visualIdentity: string;
  goals: string;
  preferredPlatforms: SocialPlatform[];
  competitors: string;
  contentThemes: string;
  keywordsAndHashtags: string;
  guidelinesText: string;
  updatedAt: string;
}

export type AttachmentKind = 'image' | 'document' | 'spreadsheet' | 'video' | 'audio';

export interface AttachmentFile {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  kind: AttachmentKind;
  base64Data?: string;
  textContent?: string;
  previewUrl?: string;
}

export interface GroundingSource {
  title: string;
  uri: string;
  domain?: string;
  publishedDate?: string;
  retrievedAt?: string;
  snippet?: string;
}

export interface InspectedLinkSummary {
  url: string;
  finalUrl: string;
  domain: string;
  platform: string;
  status: 'extracted' | 'partial' | 'blocked' | 'unreachable';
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

export type AspectRatioChoice = '1:1' | '4:5' | '9:16' | '16:9' | '2:3';
export type VisualAssetLabel =
  | 'AI-generated image'
  | 'Editable HTML/CSS preview'
  | 'SVG-generated design'
  | 'Text-only creative concept';
export type VisualRenderMode =
  | 'ai_image'
  | 'html_css_preview'
  | 'svg_design'
  | 'data_driven'
  | 'text_concept';

export interface PlatformContentPack {
  platform: SocialPlatform;
  format: string;
  creativeTitle?: string;
  creativeObjective?: string;
  audienceInsight?: string;
  hook: string;
  body: string;
  cta: string;
  visualDirection: string;
  visualHeadline?: string;
  visualSubtext?: string;
  visualKicker?: string;
  visualStyle?: 'editorial_photo' | 'bold_typography' | 'data_card' | 'quote_frame';
  aspectRatio?: AspectRatioChoice;
  imageGenerationPrompt?: string;
  compositionInstructions?: string;
  colorTypographySpec?: string;
  whyItFitsPlatform?: string;
  trendSources?: GroundingSource[];
  generatedImageUrl?: string;
  generatedImageModel?: string;
  referenceImageUrl?: string;
  productImageUrl?: string;
  brandLogoText?: string;
  imageGenerationStatus?:
    | 'generated'
    | 'preview_only'
    | 'svg_design'
    | 'data_driven'
    | 'text_only'
    | 'unavailable';
  imageUnavailableReason?: string;
  attemptedImageModels?: string[];
  visualGenerationLevel?: 1 | 2 | 3 | 4;
  visualAssetLabel?: VisualAssetLabel;
  visualRenderMode?: VisualRenderMode;
  seoKeywords: string[];
  hashtags: string[];
  postingNote: string;
}

export type BuiltInAiProviderId =
  | 'gemini_default'
  | 'gemini_custom'
  | 'openrouter'
  | 'groq'
  | 'cerebras'
  | 'local_rules';

export type AiProviderId = BuiltInAiProviderId | `custom_${string}`;
export type CustomProviderApiFormat = 'openai_compatible' | 'gemini';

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
  supportsImageGeneration?: boolean;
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
  visionProviderId?: AiProviderId;
  visionModelId?: string;
  imageProviderId?: AiProviderId;
  imageModelId?: string;
}

export interface FallbackCandidate {
  providerId: AiProviderId;
  providerName: string;
  modelId: string;
  modelName: string;
  tier: ModelTier;
  capability?: 'text' | 'vision' | 'image';
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  modes?: BloomMode[];
  platforms?: SocialPlatform[];
  analysisMode?: AnalysisMode;
  modelLabel?: string;
  attachments?: {
    name: string;
    kind: AttachmentKind;
    mimeType: string;
    previewUrl?: string;
  }[];
  sources?: GroundingSource[];
  inspectedLinks?: InspectedLinkSummary[];
  postCards?: PlatformContentPack[];
  timestamp: string;
}

export type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';

export interface ChatSession {
  id: string;
  title: string;
  brandId: string;
  messages: ChatMessage[];
  modelLabel?: string;
  platforms?: SocialPlatform[];
  analysisMode?: AnalysisMode;
  workspaceContext?: string;
  createdAt?: string;
  updatedAt: string;
}

export interface VisualAuditPillarScore {
  score: number;
  explanation: string;
}

export interface VisualAuditResult {
  creativeType: string;
  overallEvaluation: string;
  subjectiveScoringDisclaimer?: string;
  pillarScores?: {
    thumbstop: VisualAuditPillarScore;
    compositionHierarchy: VisualAuditPillarScore;
    colorTypography: VisualAuditPillarScore;
    brandFit: VisualAuditPillarScore;
  };
  composition: {
    subjectPlacement: string;
    framing: string;
    visualHierarchy: string;
    background: string;
    lightingContrast: string;
    balanceNegativeSpace: string;
  };
  design: {
    colorPalette: string;
    typographyReadability: string;
    brandingConsistency: string;
    layout: string;
  };
  marketingEffectiveness: {
    firstImpression: string;
    attentionPotential: string;
    messageClarity: string;
    audienceRelevance: string;
    visualStorytelling: string;
    ctaVisibility: string;
  };
  strengths: string[];
  weaknesses: string[];
  platformImprovements?: string[];
  improvementOpportunities: string[];
  recommendedChanges: string[];
  imageGenerationPrompt?: string;
  redesignedDirection: {
    conceptTitle: string;
    creativeDirection: string;
    compositionLayout: string;
    colorPalette: string;
    typography: string;
    textOverlay: string;
    visualStorytelling: string;
    editingNotes: string;
  };
  inspectedLink?: InspectedLinkSummary;
}

export interface VisualAuditRecord {
  id: string;
  brandId: string;
  platform: SocialPlatform;
  creativeGoal: string;
  imageName: string;
  imagePreviewUrl?: string;
  createdAt: string;
  modelLabel?: string;
  result: VisualAuditResult;
}

export interface StoryboardScene {
  sceneNumber: number;
  duration: string;
  visualDescription: string;
  cameraAngle: string;
  movement: string;
  onScreenText: string;
  voiceover: string;
  transition: string;
}

export interface HookVariation {
  hook: string;
  angle: string;
  whyItWorks: string;
}

export interface StudioDeliverable {
  deliverableType: 'video_storyboard' | 'multi_platform_pack' | 'hooks_seo';
  title: string;
  summary: string;
  platformPacks: PlatformContentPack[];
  hookVariations: HookVariation[];
  seoStrategy: {
    primaryKeywords: string[];
    searchIntent: string;
    titles: string[];
    metaDescription: string;
  };
  storyboard: StoryboardScene[];
  bRollSuggestions: string[];
  editingInstructions: string[];
}

export interface StudioDraftRecord {
  id: string;
  brandId: string;
  title: string;
  topic: string;
  objective: string;
  formatLabel: string;
  platforms: SocialPlatform[];
  deliverable: StudioDeliverable;
  createdAt: string;
  updatedAt: string;
}

export type CalendarItemStatus = 'Planned' | 'Drafting' | 'Ready' | 'Published';

export interface CalendarMilestone {
  id: string;
  title: string;
  dueDate: string;
  done: boolean;
}

export interface CalendarItem {
  id: string;
  date: string;
  dayLabel: string;
  platform: SocialPlatform;
  contentPillar: string;
  topic: string;
  format: string;
  hook: string;
  creativeDirection: string;
  captionBrief: string;
  cta: string;
  objective: string;
  recommendedTime: string;
  status: CalendarItemStatus;
}

export interface CalendarPlan {
  id: string;
  brandId: string;
  title: string;
  durationDays: number;
  goal: string;
  platforms?: SocialPlatform[];
  targetAudience?: string;
  performanceGoals?: string[];
  milestones?: CalendarMilestone[];
  weeklyThemes: string[];
  batchingRecommendations: string[];
  repurposingOpportunities: string[];
  items: CalendarItem[];
  campaignRequirements?: string;
  createdAt: string;
}

export interface AnalyticsRow {
  date: string;
  platform: string;
  format: string;
  title: string;
  views: number;
  reach: number;
  likes: number;
  comments: number;
  shares: number;
  saves: number;
  clicks: number;
  followerGain: number;
  engagementRate: number;
  impressions?: number;
  watchTimeMinutes?: number;
  avgViewDurationSec?: number;
  ctr?: number;
  postTime?: string;
  sourceFileId?: string;
  sourceFileName?: string;
  presentMetrics?: Record<string, boolean>;
  missingFields?: string[];
  hadMalformedCell?: boolean;
  isSyntheticDate?: boolean;
  isSyntheticTitle?: boolean;
}

export type DatasetColumnKey =
  | 'date'
  | 'postTime'
  | 'platform'
  | 'format'
  | 'title'
  | 'views'
  | 'impressions'
  | 'reach'
  | 'likes'
  | 'comments'
  | 'shares'
  | 'saves'
  | 'clicks'
  | 'followerGain'
  | 'watchTimeMinutes'
  | 'avgViewDurationSec'
  | 'ctr';

export type AnalyticsColumnMapping = Partial<Record<DatasetColumnKey, number | null>>;

export type DatasetPlatformConfidence =
  | 'verified_column'
  | 'inferred_structure'
  | 'manual'
  | 'unidentified';

export interface DatasetQualityReport {
  rawRowCount: number;
  cleanRowCount: number;
  excludedRowsCount?: number;
  duplicatesRemoved: number;
  repeatedHeadersRemoved: number;
  summaryRowsRemoved: number;
  blankRowsRemoved: number;
  skippedPreambleRows: number;
  malformedRowsCount: number;
  rowsWithMissingValues: number;
  totalMissingCells: number;
  invalidDateRowsCount: number;
  anomalousMetricRowsCount: number;
  missingByField: Record<string, number>;
  qualityScore: number;
  qualityScoreFormula?: string;
  issues: string[];
}

export interface AnalyticsDatasetFile {
  id: string;
  fileName: string;
  sizeBytes: number;
  uploadedAt: string;
  rowCount: number;
  duplicatesRemoved: number;
  dateWindow: { earliest: string; latest: string } | null;
  platforms: string[];
  assignedPlatform?: SocialPlatform | '';
  platformConfidence?: DatasetPlatformConfidence;
  platformIdentificationNote?: string;
  headers: string[];
  columnMapping: AnalyticsColumnMapping;
  presentMetrics: Record<string, boolean>;
  warnings: string[];
  dataQuality?: DatasetQualityReport;
}

export interface AnalyticsLabWorkspaceState {
  selectedReportId: string;
  selectedPlatforms: SocialPlatform[];
  activePlatformFilter: 'ALL' | SocialPlatform;
  excludedFileIds: string[];
  datePreset: 'all' | '7d' | '14d' | '30d' | '90d';
}

export interface AnalyticsSummary {
  totalPosts: number;
  totalViews: number;
  totalReach: number;
  avgEngagementRate: number;
  totalSaves: number;
  totalShares: number;
  topFormat: string;
  bestPostTitle: string;
  weakPostTitle: string;
  reachPostCount?: number;
  viewsPostCount?: number;
  impressionsPostCount?: number;
  hasMixedExposureMetrics?: boolean;
  exposureCompatibilityWarning?: string;
}

export interface BreakdownMetric {
  label: string;
  posts: number;
  avgEngagementRate: number;
  avgViews: number;
  totalInteractions: number;
}

export interface AnalyticsAiInsights {
  verifiedFindings: string[];
  aiEstimates: string[];
  contentRankingsSummary: string;
  audienceAndFormatPatterns: string;
  nextActions: string[];
  roadmapPhases: {
    phase: string;
    timeline: string;
    actions: string;
    kpis: string;
  }[];
}

export interface AnalyticsReport {
  id: string;
  brandId: string;
  isSample?: boolean;
  fileName: string;
  createdAt: string;
  files?: AnalyticsDatasetFile[];
  duplicatesRemoved?: number;
  presentMetrics?: Record<string, boolean>;
  warnings?: string[];
  dataQuality?: DatasetQualityReport;
  summary: AnalyticsSummary;
  platformBreakdown: BreakdownMetric[];
  formatBreakdown: BreakdownMetric[];
  rows: AnalyticsRow[];
  aiInsights: AnalyticsAiInsights;
}

export interface PostDeepDiveResult {
  platform: SocialPlatform;
  postTitle: string;
  format: string;
  performanceVerdict: 'Outperformer' | 'Solid' | 'Needs Optimization';
  verifiedMetricsUsed: string[];
  unavailableMetricsNotice: string;
  whyItPerformed: string;
  strengths: string[];
  weaknesses: string[];
  hookImprovements: string[];
  captionOrScriptRewrite: {
    hook: string;
    body: string;
    cta: string;
  };
  platformSpecificTweaks: {
    titleOptions?: string[];
    thumbnailConcept?: string;
    seoKeywordsOrTags?: string[];
    formatRecommendation: string;
  };
  inspectedLink?: InspectedLinkSummary;
}

export interface PostDeepDiveRecord {
  id: string;
  brandId: string;
  platform: SocialPlatform;
  createdAt: string;
  result: PostDeepDiveResult;
}

export interface PlatformPlaybookResult {
  platform: SocialPlatform;
  summary: string;
  nativeFormats: { format: string; bestFor: string; idealLength: string }[];
  hookPatterns: string[];
  postingCadence: string;
  primaryKpis: { kpi: string; whyItMatters: string }[];
  audienceBehaviours: string[];
  commonMistakes: string[];
  currentTrendsNote: string;
  retrievedAt?: string;
  sources?: GroundingSource[];
}

export interface PlatformCompetitorResult {
  platform: SocialPlatform;
  competitorName: string;
  websiteUrl?: string;
  socialProfileUrl?: string;
  retrievedAt?: string;
  sources?: GroundingSource[];
  positioningSummary: string;
  observedVsEstimatedNote: string;
  contentFormatsUsed: { format: string; role: string }[];
  postingCadenceAnalysis: string;
  recurringThemes: string[];
  engagementPatterns: string[];
  topPerformingAngles: string[];
  gapsAndOpportunities: string[];
  differentiationPlaybook: string[];
  inspectedLinks?: InspectedLinkSummary[];
}

export interface PlatformCompetitorRecord {
  id: string;
  brandId: string;
  platform: SocialPlatform;
  competitorName: string;
  websiteUrl?: string;
  socialProfileUrl?: string;
  notes: string;
  createdAt: string;
  result: PlatformCompetitorResult;
}

export interface CsvAiMetricCard {
  label: string;
  value: string;
  context?: string;
  status: 'verified' | 'estimate';
}

export interface CsvAiChartItem {
  label: string;
  value: number;
  secondaryValue?: number;
  secondaryLabel?: string;
  note?: string;
}

export interface CsvAiChartSpec {
  id: string;
  title: string;
  subtitle?: string;
  type: 'bar' | 'line' | 'comparison';
  unit?: string;
  isEstimate?: boolean;
  items: CsvAiChartItem[];
}

export interface CsvAiRankedTable {
  title: string;
  columns: string[];
  rows: string[][];
}

export interface CsvAiTimelineStep {
  step: string;
  timeframe: string;
  action: string;
  targetMetric?: string;
}

export interface CsvAiPromptResponse {
  answerMarkdown: string;
  verifiedDataNote: string;
  metrics: CsvAiMetricCard[];
  charts: CsvAiChartSpec[];
  rankedTable?: CsvAiRankedTable;
  timelineSteps: CsvAiTimelineStep[];
  recommendations: string[];
}

export interface CsvAiConversationItem {
  id: string;
  prompt: string;
  timestamp: string;
  modelLabel?: string;
  response?: CsvAiPromptResponse;
  error?: string;
  errorCode?: string;
  retryAfterSec?: number;
  attemptedModels?: string[];
  canRetry?: boolean;
  fallbackCandidates?: FallbackCandidate[];
}

