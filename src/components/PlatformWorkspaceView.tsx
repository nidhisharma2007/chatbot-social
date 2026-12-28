import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertCircle,
  ArrowUpRight,
  BarChart3,
  BookOpen,
  CalendarRange,
  Check,
  Clock,
  Copy,
  ExternalLink,
  FileSearch,
  GitCompare,
  Globe,
  Layers,
  Lightbulb,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Trash2,
  TrendingUp,
  Upload,
  Users,
  MessageSquare,
} from 'lucide-react';
import {
  AiSelectionConfig,
  ALL_PLATFORMS,
  AnalysisMode,
  AnalyticsAiInsights,
  AnalyticsReport,
  AnalyticsRow,
  BrandProfile,
  InspectedLinkSummary,
  PlatformCompetitorRecord,
  PlatformCompetitorResult,
  PlatformPlaybookResult,
  PostDeepDiveRecord,
  PostDeepDiveResult,
  SocialPlatform,
} from '../types/bloom';
import {
  parseAnalyticsCsv,
  summarizeAnalyticsRows,
  buildCsvPromptContext,
} from '../utils/csvAnalytics';
import {
  computeCrossPlatformComparison,
  computePlatformStats,
  PLATFORM_SPECS,
} from '../utils/platformIntel';
import { CSV_FILE_ACCEPT, fileToAttachment, IMAGE_FILE_ACCEPT } from '../utils/fileHelpers';
import { BloomCore } from './BloomCore';
import { SafeApiError, safeFetchJson } from '../utils/safeApi';
import { CsvAiPromptPanel } from './CsvAiPromptPanel';
import { ResilientErrorBanner } from './ResilientErrorBanner';
import { InspectedLinkList } from './InspectedLinkList';
import { copyTextToClipboard } from '../utils/clipboard';
import { getPlatformHex, PlatformIcon } from './PlatformIcon';

interface PlatformWorkspaceViewProps {
  brand: BrandProfile | null;
  scopeId: string;
  aiConfig?: AiSelectionConfig;
  onUpdateAiConfig?: (next: AiSelectionConfig) => void;
  onOpenProviders?: () => void;
  mode: AnalysisMode;
  onChangeMode: (mode: AnalysisMode) => void;
  focusedPlatform: SocialPlatform;
  onChangeFocusedPlatform: (platform: SocialPlatform) => void;
  comparisonPlatforms: SocialPlatform[];
  onChangeComparisonPlatforms: (platforms: SocialPlatform[]) => void;
  reports: AnalyticsReport[];
  onAddReport: (report: AnalyticsReport) => void;
  postAnalyses: PostDeepDiveRecord[];
  onAddPostAnalysis: (rec: PostDeepDiveRecord) => void;
  onDeletePostAnalysis: (id: string) => void;
  competitorIntel: PlatformCompetitorRecord[];
  onAddCompetitorIntel: (rec: PlatformCompetitorRecord) => void;
  onDeleteCompetitorIntel: (id: string) => void;
  onOpenPlatformCoPilot: (platform: SocialPlatform, mode: AnalysisMode, platforms: SocialPlatform[]) => void;
  onOpenPlatformStudio: (platform: SocialPlatform, topic?: string) => void;
}

type SinglePlatformTab =
  | 'overview'
  | 'playbook'
  | 'post_analysis'
  | 'competitors'
  | 'audience'
  | 'content'
  | 'recommendations';

type DatePreset = 'all' | '7d' | '14d' | '30d' | 'custom';
type PlatformChartMetric = 'views' | 'engagementRate' | 'saves' | 'shares' | 'followerGain';

const CHART_METRIC_LABELS: Record<PlatformChartMetric, { label: string; suffix: string }> = {
  views: { label: 'Views', suffix: '' },
  engagementRate: { label: 'Engagement %', suffix: '%' },
  saves: { label: 'Saves', suffix: '' },
  shares: { label: 'Shares', suffix: '' },
  followerGain: { label: 'Follower Gain', suffix: '' },
};

function filterRowsByDateRange(
  rows: AnalyticsRow[],
  preset: DatePreset,
  customStart: string,
  customEnd: string
): AnalyticsRow[] {
  const safeRows = Array.isArray(rows) ? rows : [];
  if (preset === 'all') return safeRows;

  const parsedDates = safeRows
    .map((r) => Date.parse(r.date))
    .filter((t) => Number.isFinite(t));

  if (preset === 'custom') {
    const startTs = customStart ? Date.parse(customStart) : -Infinity;
    const endTs = customEnd ? Date.parse(customEnd) : Infinity;
    return safeRows.filter((r) => {
      const ts = Date.parse(r.date);
      if (!Number.isFinite(ts)) return true;
      return ts >= startTs && ts <= endTs;
    });
  }

  if (parsedDates.length === 0) return safeRows;
  const maxTs = Math.max(...parsedDates);
  const days = preset === '7d' ? 7 : preset === '14d' ? 14 : 30;
  const cutoff = maxTs - days * 86400 * 1000;
  return safeRows.filter((r) => {
    const ts = Date.parse(r.date);
    if (!Number.isFinite(ts)) return true;
    return ts >= cutoff;
  });
}

export const PlatformWorkspaceView: React.FC<PlatformWorkspaceViewProps> = ({
  brand,
  scopeId,
  aiConfig,
  onUpdateAiConfig,
  onOpenProviders,
  mode,
  onChangeMode,
  focusedPlatform,
  onChangeFocusedPlatform,
  comparisonPlatforms,
  onChangeComparisonPlatforms,
  reports,
  onAddReport,
  postAnalyses,
  onAddPostAnalysis,
  onDeletePostAnalysis,
  competitorIntel,
  onAddCompetitorIntel,
  onDeleteCompetitorIntel,
  onOpenPlatformCoPilot,
  onOpenPlatformStudio,
}) => {
  const [singleTab, setSingleTab] = useState<SinglePlatformTab>('overview');
  const [selectedReportId, setSelectedReportId] = useState<string>(reports[0]?.id || '');
  const [datePreset, setDatePreset] = useState<DatePreset>('all');
  const [customStart, setCustomStart] = useState<string>('');
  const [customEnd, setCustomEnd] = useState<string>('');
  const [chartMetric, setChartMetric] = useState<PlatformChartMetric>('views');
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playIndex, setPlayIndex] = useState<number | null>(null);
  const [selectorOpen, setSelectorOpen] = useState(true);
  const selectorRef = useRef<HTMLDivElement | null>(null);

  // Per-platform isolated AI diagnosis state
  const [platformAiMap, setPlatformAiMap] = useState<Record<string, AnalyticsAiInsights>>({});
  const [isLoadingPlatformAi, setIsLoadingPlatformAi] = useState(false);
  const [platformAiError, setPlatformAiError] = useState('');
  const [platformAiApiError, setPlatformAiApiError] = useState<SafeApiError | null>(null);

  // Individual Post Deep-Dive state
  const [postTitle, setPostTitle] = useState('');
  const [postFormat, setPostFormat] = useState('');
  const [postCaption, setPostCaption] = useState('');
  const [postUrl, setPostUrl] = useState('');
  const [postLinkPreview, setPostLinkPreview] = useState<InspectedLinkSummary | null>(null);
  const [isInspectingPostLink, setIsInspectingPostLink] = useState(false);
  const [postNotes, setPostNotes] = useState('');
  const [selectedMetricsRow, setSelectedMetricsRow] = useState<AnalyticsRow | null>(null);
  const [postImageBase64, setPostImageBase64] = useState('');
  const [postImageMime, setPostImageMime] = useState('image/jpeg');
  const [postImagePreview, setPostImagePreview] = useState('');
  const [isAnalyzingPost, setIsAnalyzingPost] = useState(false);
  const [postError, setPostError] = useState('');
  const [postApiError, setPostApiError] = useState<SafeApiError | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Platform Strategy & Playbook state
  const [playbookMap, setPlaybookMap] = useState<Record<string, PlatformPlaybookResult>>({});
  const [playbookGoal, setPlaybookGoal] = useState(
    brand?.goals || 'Organic Growth, Saves & Conversions'
  );
  const [playbookUseGrounding, setPlaybookUseGrounding] = useState(true);
  const [isLoadingPlaybook, setIsLoadingPlaybook] = useState(false);
  const [playbookError, setPlaybookError] = useState('');
  const [playbookApiError, setPlaybookApiError] = useState<SafeApiError | null>(null);

  // Platform Competitor Intelligence state
  const [competitorName, setCompetitorName] = useState('');
  const [competitorWebsiteUrl, setCompetitorWebsiteUrl] = useState('');
  const [competitorSocialUrl, setCompetitorSocialUrl] = useState('');
  const [competitorUseGrounding, setCompetitorUseGrounding] = useState(true);
  const [competitorNotes, setCompetitorNotes] = useState('');
  const [competitorCsvByPlatform, setCompetitorCsvByPlatform] = useState<
    Record<string, { fileName: string; rows: AnalyticsRow[] }>
  >({});
  const [isAnalyzingCompetitor, setIsAnalyzingCompetitor] = useState(false);
  const [competitorError, setCompetitorError] = useState('');
  const [competitorApiError, setCompetitorApiError] = useState<SafeApiError | null>(null);

  const spec = PLATFORM_SPECS[focusedPlatform] || PLATFORM_SPECS.Instagram;
  const activeReport = reports.find((r) => r.id === selectedReportId) || reports[0] || null;
  const activeReportRows = useMemo(
    () => (activeReport && Array.isArray(activeReport.rows) ? activeReport.rows : []),
    [activeReport]
  );

  // Ordered platform list: brand preferred platforms first (if brand is active), then remaining platforms
  const orderedPlatforms = useMemo(() => {
    const pref = Array.isArray(brand?.preferredPlatforms) ? brand!.preferredPlatforms : [];
    const rest = ALL_PLATFORMS.filter((p) => !pref.includes(p));
    return [...pref, ...rest];
  }, [brand]);

  // Reset hovered/play state when switching platforms
  useEffect(() => {
    setHoveredIdx(null);
    setPlayIndex(null);
    setIsPlaying(false);
    setPlatformAiError('');
    setPlatformAiApiError(null);
    setPlaybookError('');
    setPlaybookApiError(null);
    setPostError('');
    setPostApiError(null);
    setPostLinkPreview(null);
    setCompetitorError('');
    setCompetitorApiError(null);
    setSelectedMetricsRow(null);
    setPostFormat(spec.nativeFormats[0] || 'Post');
  }, [focusedPlatform, spec.nativeFormats]);

  // Strictly isolated rows for single platform
  const rawPlatformStats = useMemo(
    () => computePlatformStats(activeReportRows, focusedPlatform),
    [activeReportRows, focusedPlatform]
  );

  const dateFilteredRows = useMemo(
    () => filterRowsByDateRange(rawPlatformStats.rows, datePreset, customStart, customEnd),
    [rawPlatformStats.rows, datePreset, customStart, customEnd]
  );

  const stats = useMemo(
    () => computePlatformStats(dateFilteredRows, focusedPlatform),
    [dateFilteredRows, focusedPlatform]
  );

  // Cross-platform comparison stats
  const dateFilteredAllRows = useMemo(
    () => filterRowsByDateRange(activeReportRows, datePreset, customStart, customEnd),
    [activeReportRows, datePreset, customStart, customEnd]
  );

  const comparison = useMemo(
    () => computeCrossPlatformComparison(dateFilteredAllRows, comparisonPlatforms),
    [dateFilteredAllRows, comparisonPlatforms]
  );

  useEffect(() => {
    if (!isPlaying || stats.rows.length === 0) return;
    const timer = window.setInterval(() => {
      setPlayIndex((prev) => {
        if (prev === null) return 0;
        if (prev >= stats.rows.length - 1) {
          setIsPlaying(false);
          return stats.rows.length - 1;
        }
        return prev + 1;
      });
    }, 650);
    return () => window.clearInterval(timer);
  }, [isPlaying, stats.rows.length]);

  const platformPostRecords = useMemo(
    () =>
      (Array.isArray(postAnalyses) ? postAnalyses : []).filter(
        (r) => r.brandId === scopeId && r.platform === focusedPlatform
      ),
    [postAnalyses, scopeId, focusedPlatform]
  );

  const platformCompetitorRecords = useMemo(
    () =>
      (Array.isArray(competitorIntel) ? competitorIntel : []).filter(
        (r) => r.brandId === scopeId && r.platform === focusedPlatform
      ),
    [competitorIntel, scopeId, focusedPlatform]
  );

  const brandCompetitorChips = useMemo(() => {
    return (brand?.competitors || '')
      .split(/[,;\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
  }, [brand]);

  const handleToggleComparisonPlatform = (platform: SocialPlatform) => {
    const exists = comparisonPlatforms.includes(platform);
    if (exists) {
      onChangeComparisonPlatforms(comparisonPlatforms.filter((p) => p !== platform));
    } else {
      onChangeComparisonPlatforms([...comparisonPlatforms, platform]);
    }
  };

  const handleCsvUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseAnalyticsCsv(text);
      const report: AnalyticsReport = {
        id: `rep-${Date.now()}`,
        brandId: scopeId,
        isSample: false,
        fileName: file.name,
        createdAt: new Date().toISOString(),
        files: [parsed.fileMeta],
        duplicatesRemoved: parsed.fileMeta.duplicatesRemoved,
        presentMetrics: parsed.fileMeta.presentMetrics,
        warnings: parsed.warnings,
        dataQuality: parsed.dataQuality,
        summary: parsed.summary,
        platformBreakdown: parsed.platformBreakdown,
        formatBreakdown: parsed.formatBreakdown,
        rows: parsed.rows,
        aiInsights: {
          verifiedFindings: [
            `Parsed ${parsed.summary.totalPosts} clean posts from ${file.name}${
              parsed.dataQuality.duplicatesRemoved > 0
                ? ` (${parsed.dataQuality.duplicatesRemoved} duplicates removed)`
                : ''
            }.`,
            ...parsed.dataQuality.issues.slice(0, 2),
          ],
          aiEstimates: ['Click "Run Platform AI Diagnosis" to generate strategic insights.'],
          contentRankingsSummary: `Best post: ${parsed.summary.bestPostTitle}`,
          audienceAndFormatPatterns: `Top format: ${parsed.summary.topFormat}`,
          nextActions: [],
          roadmapPhases: [],
        },
      };
      onAddReport(report);
      setSelectedReportId(report.id);
    } catch (err) {
      setPlatformAiError(err instanceof Error ? err.message : 'Unable to parse CSV file.');
    } finally {
      e.target.value = '';
    }
  };

  const runPlatformDiagnosis = async (configOverride?: AiSelectionConfig) => {
    if (stats.rows.length === 0 || isLoadingPlatformAi) return;
    const effectiveConfig = configOverride || aiConfig;
    setIsLoadingPlatformAi(true);
    setPlatformAiError('');
    setPlatformAiApiError(null);
    try {
      const { summary, platformBreakdown, formatBreakdown } = summarizeAnalyticsRows(stats.rows);
      const data = await safeFetchJson<AnalyticsAiInsights>(
        '/api/bloom/analyze-data',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            summary,
            platformBreakdown,
            formatBreakdown,
            sampleRows: stats.rows.slice(0, 60),
            goal: `${focusedPlatform} organic growth, retention, and conversion optimization${brand?.goals ? ` (${brand.goals})` : ''}`,
            analysisMode: 'individual',
            focusedPlatform,
            brand,
            aiConfig: effectiveConfig,
          }),
        },
        `Failed to analyze ${focusedPlatform} dataset.`
      );
      setPlatformAiMap((prev) => ({
        ...prev,
        [`${activeReport?.id || 'ds'}:${focusedPlatform}:${datePreset}`]: {
          verifiedFindings: Array.isArray(data?.verifiedFindings) ? data.verifiedFindings : [],
          aiEstimates: Array.isArray(data?.aiEstimates) ? data.aiEstimates : [],
          contentRankingsSummary: data?.contentRankingsSummary || '',
          audienceAndFormatPatterns: data?.audienceAndFormatPatterns || '',
          nextActions: Array.isArray(data?.nextActions) ? data.nextActions : [],
          roadmapPhases: Array.isArray(data?.roadmapPhases) ? data.roadmapPhases : [],
        },
      }));
    } catch (err) {
      if (err instanceof SafeApiError) {
        setPlatformAiApiError(err);
        setPlatformAiError(err.message);
      } else {
        const msg = err instanceof Error ? err.message : `Unable to diagnose ${focusedPlatform} data.`;
        setPlatformAiApiError(new SafeApiError(msg, { code: 'UNKNOWN', canRetry: true }));
        setPlatformAiError(msg);
      }
    } finally {
      setIsLoadingPlatformAi(false);
    }
  };

  const handleGeneratePlaybook = async (configOverride?: AiSelectionConfig) => {
    if (isLoadingPlaybook) return;
    const effectiveConfig = configOverride || aiConfig;
    setIsLoadingPlaybook(true);
    setPlaybookError('');
    setPlaybookApiError(null);
    try {
      const data = await safeFetchJson<PlatformPlaybookResult>(
        '/api/bloom/platform-playbook',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            platform: focusedPlatform,
            goal: playbookGoal.trim() || brand?.goals || 'Organic Growth, Saves & Conversions',
            useWebGrounding: playbookUseGrounding,
            brand,
            aiConfig: effectiveConfig,
          }),
        },
        `Failed to generate ${focusedPlatform} playbook.`
      );
      setPlaybookMap((prev) => ({
        ...prev,
        [`${scopeId}:${focusedPlatform}`]: {
          platform: data?.platform || focusedPlatform,
          summary: data?.summary || '',
          nativeFormats: Array.isArray(data?.nativeFormats) ? data.nativeFormats : [],
          hookPatterns: Array.isArray(data?.hookPatterns) ? data.hookPatterns : [],
          postingCadence: data?.postingCadence || '',
          primaryKpis: Array.isArray(data?.primaryKpis) ? data.primaryKpis : [],
          audienceBehaviours: Array.isArray(data?.audienceBehaviours) ? data.audienceBehaviours : [],
          commonMistakes: Array.isArray(data?.commonMistakes) ? data.commonMistakes : [],
          currentTrendsNote: data?.currentTrendsNote || '',
          retrievedAt: data?.retrievedAt,
          sources: Array.isArray(data?.sources) ? data.sources : [],
        },
      }));
    } catch (err) {
      if (err instanceof SafeApiError) {
        setPlaybookApiError(err);
        setPlaybookError(err.message);
      } else {
        const msg = err instanceof Error ? err.message : `Unable to generate ${focusedPlatform} playbook.`;
        setPlaybookApiError(new SafeApiError(msg, { code: 'UNKNOWN', canRetry: true }));
        setPlaybookError(msg);
      }
    } finally {
      setIsLoadingPlaybook(false);
    }
  };

  const runPostAnalysis = async (configOverride?: AiSelectionConfig) => {
    if (isAnalyzingPost) return;
    const effectiveConfig = configOverride || aiConfig;
    setIsAnalyzingPost(true);
    setPostError('');
    setPostApiError(null);
    try {
      const baseline =
        stats.totalPosts > 0
          ? {
              platform: focusedPlatform,
              totalPosts: stats.totalPosts,
              avgViews: Math.round(stats.totalViews / stats.totalPosts),
              avgEngagementRate: stats.avgEngagementRate,
              avgSaves: Math.round(stats.totalSaves / stats.totalPosts),
              avgShares: Math.round(stats.totalShares / stats.totalPosts),
            }
          : null;

      const data = await safeFetchJson<PostDeepDiveResult>(
        '/api/bloom/post-analysis',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            platform: focusedPlatform,
            postTitle,
            format: postFormat || spec.nativeFormats[0],
            captionOrScript: postCaption,
            postUrl,
            notes: postNotes,
            metricsRow: selectedMetricsRow,
            platformBaseline: baseline,
            imageBase64: postImageBase64,
            mimeType: postImageMime,
            brand,
            aiConfig: effectiveConfig,
          }),
        },
        'Post analysis failed.'
      );
      const record: PostDeepDiveRecord = {
        id: `post-${Date.now()}`,
        brandId: scopeId,
        platform: focusedPlatform,
        createdAt: new Date().toISOString(),
        result: {
          platform: data?.platform || focusedPlatform,
          postTitle: data?.postTitle || postTitle || data?.inspectedLink?.title || 'Analyzed Post',
          format: data?.format || postFormat || 'Post',
          performanceVerdict: data?.performanceVerdict || 'Solid',
          verifiedMetricsUsed: Array.isArray(data?.verifiedMetricsUsed)
            ? data.verifiedMetricsUsed
            : [],
          unavailableMetricsNotice: data?.unavailableMetricsNotice || '',
          whyItPerformed: data?.whyItPerformed || '',
          strengths: Array.isArray(data?.strengths) ? data.strengths : [],
          weaknesses: Array.isArray(data?.weaknesses) ? data.weaknesses : [],
          hookImprovements: Array.isArray(data?.hookImprovements) ? data.hookImprovements : [],
          captionOrScriptRewrite: {
            hook: data?.captionOrScriptRewrite?.hook || '',
            body: data?.captionOrScriptRewrite?.body || '',
            cta: data?.captionOrScriptRewrite?.cta || '',
          },
          platformSpecificTweaks: {
            titleOptions: Array.isArray(data?.platformSpecificTweaks?.titleOptions)
              ? data.platformSpecificTweaks.titleOptions
              : [],
            thumbnailConcept: data?.platformSpecificTweaks?.thumbnailConcept,
            seoKeywordsOrTags: Array.isArray(data?.platformSpecificTweaks?.seoKeywordsOrTags)
              ? data.platformSpecificTweaks.seoKeywordsOrTags
              : [],
            formatRecommendation: data?.platformSpecificTweaks?.formatRecommendation || '',
          },
          ...(data?.inspectedLink ? { inspectedLink: data.inspectedLink } : {}),
        },
      };
      if (data?.inspectedLink) {
        setPostLinkPreview(data.inspectedLink);
      }
      onAddPostAnalysis(record);
    } catch (err) {
      if (err instanceof SafeApiError) {
        setPostApiError(err);
        setPostError(err.message);
      } else {
        const msg = err instanceof Error ? err.message : 'Unable to analyze post.';
        setPostApiError(new SafeApiError(msg, { code: 'UNKNOWN', canRetry: true }));
        setPostError(msg);
      }
    } finally {
      setIsAnalyzingPost(false);
    }
  };

  const handleInspectPostLink = async () => {
    const trimmed = postUrl.trim();
    if (!trimmed || isInspectingPostLink) return;
    setIsInspectingPostLink(true);
    setPostError('');
    try {
      const data = await safeFetchJson<{ link: InspectedLinkSummary | null }>(
        '/api/bloom/inspect-link',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: trimmed }),
        },
        'Failed to inspect link.'
      );
      if (data.link) {
        setPostLinkPreview(data.link);
        if (!postTitle.trim() && data.link.title) {
          setPostTitle(data.link.title);
        }
        if (!postCaption.trim() && (data.link.description || data.link.contentSnippet)) {
          setPostCaption((data.link.description || data.link.contentSnippet || '').slice(0, 1200));
        }
      }
    } catch (err) {
      setPostError(err instanceof Error ? err.message : 'Unable to inspect link.');
    } finally {
      setIsInspectingPostLink(false);
    }
  };

  const handleAnalyzePost = async (e: React.FormEvent) => {
    e.preventDefault();
    await runPostAnalysis();
  };

  const runCompetitorAnalysis = async (configOverride?: AiSelectionConfig) => {
    if (!competitorName.trim() || isAnalyzingCompetitor) return;
    const effectiveConfig = configOverride || aiConfig;
    setIsAnalyzingCompetitor(true);
    setCompetitorError('');
    setCompetitorApiError(null);
    try {
      const compCsv = competitorCsvByPlatform[focusedPlatform];
      const csvSnippet =
        compCsv && Array.isArray(compCsv.rows) && compCsv.rows.length > 0
          ? `\n\nUPLOADED COMPETITOR CSV (${compCsv.fileName}, ${compCsv.rows.length} rows):\n${JSON.stringify(
              buildCsvPromptContext(compCsv.rows, {
                datasetName: compCsv.fileName,
                scopeLabel: `${focusedPlatform} Competitor CSV`,
              })
            ).slice(0, 5000)}`
          : '';

      const data = await safeFetchJson<PlatformCompetitorResult>(
        '/api/bloom/competitor-analysis',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            platform: focusedPlatform,
            competitorName: competitorName.trim(),
            websiteUrl: competitorWebsiteUrl.trim() || undefined,
            socialProfileUrl: competitorSocialUrl.trim() || undefined,
            useWebGrounding: competitorUseGrounding,
            notes: `${competitorNotes.trim()}${csvSnippet}`.trim(),
            goal: brand?.goals || '',
            brand,
            aiConfig: effectiveConfig,
          }),
        },
        'Competitor analysis failed.'
      );
      const record: PlatformCompetitorRecord = {
        id: `comp-${Date.now()}`,
        brandId: scopeId,
        platform: focusedPlatform,
        competitorName: competitorName.trim(),
        websiteUrl: data?.websiteUrl || competitorWebsiteUrl.trim() || undefined,
        socialProfileUrl: data?.socialProfileUrl || competitorSocialUrl.trim() || undefined,
        notes: competitorNotes.trim(),
        createdAt: new Date().toISOString(),
        result: {
          platform: data?.platform || focusedPlatform,
          competitorName: data?.competitorName || competitorName.trim(),
          websiteUrl: data?.websiteUrl || competitorWebsiteUrl.trim() || undefined,
          socialProfileUrl: data?.socialProfileUrl || competitorSocialUrl.trim() || undefined,
          retrievedAt: data?.retrievedAt,
          sources: Array.isArray(data?.sources) ? data.sources : [],
          positioningSummary: data?.positioningSummary || '',
          observedVsEstimatedNote: data?.observedVsEstimatedNote || '',
          contentFormatsUsed: Array.isArray(data?.contentFormatsUsed)
            ? data.contentFormatsUsed
            : [],
          postingCadenceAnalysis: data?.postingCadenceAnalysis || '',
          recurringThemes: Array.isArray(data?.recurringThemes) ? data.recurringThemes : [],
          engagementPatterns: Array.isArray(data?.engagementPatterns)
            ? data.engagementPatterns
            : [],
          topPerformingAngles: Array.isArray(data?.topPerformingAngles)
            ? data.topPerformingAngles
            : [],
          gapsAndOpportunities: Array.isArray(data?.gapsAndOpportunities)
            ? data.gapsAndOpportunities
            : [],
          differentiationPlaybook: Array.isArray(data?.differentiationPlaybook)
            ? data.differentiationPlaybook
            : [],
          ...(Array.isArray(data?.inspectedLinks) && data.inspectedLinks.length > 0
            ? { inspectedLinks: data.inspectedLinks }
            : {}),
        },
      };
      onAddCompetitorIntel(record);
      setCompetitorName('');
      setCompetitorWebsiteUrl('');
      setCompetitorSocialUrl('');
      setCompetitorNotes('');
    } catch (err) {
      if (err instanceof SafeApiError) {
        setCompetitorApiError(err);
        setCompetitorError(err.message);
      } else {
        const msg = err instanceof Error ? err.message : 'Unable to analyze competitor.';
        setCompetitorApiError(new SafeApiError(msg, { code: 'UNKNOWN', canRetry: true }));
        setCompetitorError(msg);
      }
    } finally {
      setIsAnalyzingCompetitor(false);
    }
  };

  const handleAnalyzeCompetitor = async (e: React.FormEvent) => {
    e.preventDefault();
    await runCompetitorAnalysis();
  };

  const launchRowDeepDive = (row: AnalyticsRow) => {
    setSelectedMetricsRow(row);
    setPostTitle(row.title);
    setPostFormat(row.format);
    setPostNotes(
      `Published ${row.date}${row.postTime ? ` at ${row.postTime}` : ''}. Format: ${row.format}. Engagement rate: ${row.engagementRate}%.`
    );
    setSingleTab('post_analysis');
  };

  const copyText = async (key: string, text: string) => {
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    }
  };

  // Single-platform SVG Chart Geometry
  const chartGeom = useMemo(() => {
    const W = 680;
    const H = 210;
    const padL = 44;
    const padR = 20;
    const padT = 20;
    const padB = 34;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const rows = stats.rows.slice(0, 24);
    if (rows.length === 0) {
      return {
        W,
        H,
        padL,
        padR,
        padT,
        padB,
        plotW,
        plotH,
        points: [],
        linePath: '',
        areaPath: '',
        maxVal: 1,
      };
    }
    const values = rows.map((r) => Number(r[chartMetric]) || 0);
    const maxVal = Math.max(...values, 1);
    const points = rows.map((row, idx) => {
      const x =
        rows.length === 1 ? padL + plotW / 2 : padL + (idx / (rows.length - 1)) * plotW;
      const val = Number(row[chartMetric]) || 0;
      const y = padT + plotH - (val / maxVal) * plotH;
      return { x, y, val, row, idx };
    });
    const linePath = points
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
      .join(' ');
    const areaPath = `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${points[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`;
    return { W, H, padL, padR, padT, padB, plotW, plotH, points, linePath, areaPath, maxVal };
  }, [stats.rows, chartMetric]);

  const focusedIdx =
    hoveredIdx ?? playIndex ?? (chartGeom.points.length > 0 ? chartGeom.points.length - 1 : null);
  const focusedPoint = focusedIdx !== null ? chartGeom.points[focusedIdx] || null : null;

  const currentAiDiagnosis =
    platformAiMap[`${activeReport?.id || 'ds'}:${focusedPlatform}:${datePreset}`] || null;
  const currentPlaybook = playbookMap[`${scopeId}:${focusedPlatform}`] || null;

  const maxFormatEr = Math.max(
    ...stats.formatBreakdown.map((f) => f.avgEngagementRate),
    1
  );

  // Audience interaction depth ratios (strictly from real CSV rows)
  const audienceSignals = useMemo(() => {
    if (stats.totalPosts === 0) return null;
    const denom = Math.max(stats.totalViews, stats.totalReach, 1);
    const saveRatePct = Number(((stats.totalSaves / denom) * 100).toFixed(2));
    const shareRatePct = Number(((stats.totalShares / denom) * 100).toFixed(2));
    const commentRatioPct = Number(((stats.totalComments / denom) * 100).toFixed(2));
    const followerConvPer1k = Number(((stats.totalFollowerGain / denom) * 1000).toFixed(2));
    return { saveRatePct, shareRatePct, commentRatioPct, followerConvPer1k };
  }, [stats]);

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-8 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200/80 pb-5 dark:border-slate-800/80">
        <div className="flex items-start gap-4">
          <BloomCore
            state={
              isLoadingPlatformAi || isLoadingPlaybook || isAnalyzingPost || isAnalyzingCompetitor
                ? 'analysing'
                : isPlaying
                ? 'generating'
                : 'idle'
            }
            size="md"
            className="hidden sm:inline-flex"
          />
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span className="font-semibold text-cyan-700 dark:text-cyan-300">
                Platform Intelligence
              </span>
              <span aria-hidden="true">·</span>
              <span>{brand ? `Brand: ${brand.name}` : 'No active brand selected.'}</span>
            </div>
            <h2 className="mt-1 font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
              {mode === 'individual'
                ? `${focusedPlatform} Intelligence`
                : 'Cross-Platform Comparison'}
            </h2>
            <p className="mt-1 max-w-2xl text-sm text-slate-600 dark:text-slate-400">
              Explore individual social platforms or compare performance across multiple platforms.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:border-cyan-500/40 dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-200 whitespace-nowrap">
            <Upload className="h-3.5 w-3.5 text-cyan-500" />
            <span>Upload CSV</span>
            <input type="file" accept={CSV_FILE_ACCEPT} onChange={handleCsvUpload} className="sr-only" />
          </label>

          <button
            type="button"
            onClick={() =>
              onOpenPlatformCoPilot(
                focusedPlatform,
                mode,
                mode === 'individual' ? [focusedPlatform] : comparisonPlatforms
              )
            }
            className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-50/70 px-3 py-2 text-xs font-medium text-cyan-800 transition-colors hover:bg-cyan-100 dark:bg-cyan-500/12 dark:text-cyan-300 dark:hover:bg-cyan-500/20 whitespace-nowrap"
          >
            <MessageSquare className="h-3.5 w-3.5" />
            <span>Ask Co-Pilot</span>
            <ArrowUpRight className="h-3 w-3" />
          </button>

          {mode === 'individual' && (
            <button
              type="button"
              onClick={() => onOpenPlatformStudio(focusedPlatform)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-cyan-500 dark:bg-cyan-500 dark:text-slate-950 dark:hover:bg-cyan-400 whitespace-nowrap"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>Create {focusedPlatform} Content</span>
            </button>
          )}
        </div>
      </div>

      {/* Compact Active Context Bar with Quick Change */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-cyan-500/30 bg-cyan-50/50 px-4 py-3 dark:border-cyan-400/25 dark:bg-cyan-950/20">
        <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-900 dark:text-slate-100">
          {mode === 'individual' ? (
            <>
              <span className="text-slate-500 dark:text-slate-400">Analyzing:</span>
              <span className="inline-flex items-center gap-1.5 rounded-md bg-white px-2.5 py-1 font-semibold text-cyan-800 shadow-2xs dark:bg-[#0D1528] dark:text-cyan-300">
                <PlatformIcon platform={focusedPlatform} size={14} />
                <span>{focusedPlatform}</span>
              </span>
            </>
          ) : (
            <>
              <span className="text-slate-500 dark:text-slate-400">Comparing:</span>
              {comparisonPlatforms.length === 0 ? (
                <span className="text-amber-700 dark:text-amber-300">No platforms selected</span>
              ) : (
                <div className="flex flex-wrap items-center gap-1.5">
                  {comparisonPlatforms.map((plat, idx) => (
                    <React.Fragment key={plat}>
                      {idx > 0 && <span className="text-slate-400">+</span>}
                      <span className="inline-flex items-center gap-1.5 rounded-md bg-white px-2 py-0.5 font-semibold text-slate-800 shadow-2xs dark:bg-[#0D1528] dark:text-slate-200">
                        <PlatformIcon platform={plat} size={13} />
                        <span>{plat}</span>
                      </span>
                    </React.Fragment>
                  ))}
                </div>
              )}
            </>
          )}
        </div>

        <div className="flex items-center gap-2">
          {reports.length > 0 && (
            <select
              aria-label="Select dataset"
              value={activeReport?.id || ''}
              onChange={(e) => setSelectedReportId(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-200"
            >
              {reports.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.fileName} ({Array.isArray(r.rows) ? r.rows.length : 0} rows)
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            onClick={() => {
              setSelectorOpen((v) => !v);
              if (!selectorOpen) {
                setTimeout(
                  () => selectorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }),
                  60
                );
              }
            }}
            className="rounded-lg border border-cyan-500/40 bg-white px-3 py-1.5 text-xs font-semibold text-cyan-800 hover:bg-cyan-50 dark:bg-[#0D1528] dark:text-cyan-300"
          >
            {selectorOpen ? 'Hide Selector' : 'Change'}
          </button>
        </div>
      </div>

      {/* Mode & Platform Selector */}
      {selectorOpen && (
        <div
          ref={selectorRef}
          className="rounded-xl border border-slate-200/90 bg-white/85 backdrop-blur-xl p-5 space-y-5 dark:border-slate-800/90 dark:bg-[#0A101F]/85"
        >
          {/* Two Distinct Experiences */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <button
              type="button"
              onClick={() => onChangeMode('individual')}
              className={`rounded-xl border p-4 text-left transition-colors ${
                mode === 'individual'
                  ? 'border-cyan-500 bg-cyan-50/50 dark:border-cyan-400/70 dark:bg-cyan-500/10'
                  : 'border-slate-200 bg-slate-50/60 hover:border-slate-300 dark:border-slate-800 dark:bg-[#0D1528]/70'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <BarChart3 className="h-4 w-4 text-cyan-600 dark:text-cyan-400" />
                  <span className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Single-Platform Analysis
                  </span>
                </div>
                {mode === 'individual' && (
                  <span className="rounded bg-cyan-600 px-2 py-0.5 text-[10px] font-semibold text-white dark:bg-cyan-400 dark:text-slate-950">
                    Selected
                  </span>
                )}
              </div>
              <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-400">
                Focus on one social media platform and explore its performance, audience, content, and competitors.
              </p>
            </button>

            <button
              type="button"
              onClick={() => onChangeMode('cross')}
              className={`rounded-xl border p-4 text-left transition-colors ${
                mode === 'cross'
                  ? 'border-cyan-500 bg-cyan-50/50 dark:border-cyan-400/70 dark:bg-cyan-500/10'
                  : 'border-slate-200 bg-slate-50/60 hover:border-slate-300 dark:border-slate-800 dark:bg-[#0D1528]/70'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <GitCompare className="h-4 w-4 text-violet-600 dark:text-violet-400" />
                  <span className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Cross-Platform Comparison
                  </span>
                </div>
                {mode === 'cross' && (
                  <span className="rounded bg-cyan-600 px-2 py-0.5 text-[10px] font-semibold text-white dark:bg-cyan-400 dark:text-slate-950">
                    Selected
                  </span>
                )}
              </div>
              <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-400">
                Select 2 or more platforms to compare engagement, audience growth, content rankings, and trends side by side.
              </p>
            </button>
          </div>

          {/* Platform Selection Grid */}
          <div>
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                {mode === 'individual'
                  ? 'Select 1 social media platform to focus on:'
                  : 'Select 2 or more social media platforms to compare:'}
              </p>
              {mode === 'cross' && comparisonPlatforms.length < 2 && (
                <span className="text-xs font-medium text-amber-600 dark:text-amber-300">
                  Select at least 2 platforms to compare ({comparisonPlatforms.length}/2 selected).
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              {orderedPlatforms.map((platform) => {
                const active =
                  mode === 'individual'
                    ? focusedPlatform === platform
                    : comparisonPlatforms.includes(platform);
                const rowCount = activeReport
                  ? computePlatformStats(activeReportRows, platform).totalPosts
                  : 0;
                return (
                  <button
                    key={platform}
                    type="button"
                    onClick={() => {
                      if (mode === 'individual') {
                        onChangeFocusedPlatform(platform);
                      } else {
                        handleToggleComparisonPlatform(platform);
                      }
                    }}
                    className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                      active
                        ? 'border-cyan-500 bg-cyan-600 text-white dark:border-cyan-400 dark:bg-cyan-500/20 dark:text-cyan-200'
                        : 'border-slate-200 bg-slate-50/80 text-slate-700 hover:border-cyan-500/40 dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-300'
                    }`}
                  >
                    <span className="inline-flex min-w-0 items-center gap-2">
                      <PlatformIcon platform={platform} size={15} />
                      <span className="truncate">{platform}</span>
                    </span>
                    {activeReport && (
                      <span
                        className={`font-mono text-[10px] tabular-nums ${
                          active ? 'opacity-90' : 'text-slate-400 dark:text-slate-500'
                        }`}
                      >
                        {rowCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* EXPERIENCE 2: CROSS-PLATFORM COMPARISON                             */}
      {/* =================================================================== */}
      {mode === 'cross' && (
        <div className="space-y-6">
          {comparisonPlatforms.length < 2 ? (
            <div className="rounded-xl border border-amber-500/35 bg-amber-50/70 p-8 text-center dark:border-amber-400/25 dark:bg-amber-950/25">
              <h3 className="font-display text-base font-semibold text-amber-900 dark:text-amber-200">
                Select at least 2 platforms to compare
              </h3>
              <p className="mx-auto mt-1.5 max-w-lg text-xs text-amber-800 dark:text-amber-300">
                Choose 2 or more platforms above to view combined totals, engagement &amp; audience growth comparisons, ranked posts, and side-by-side trends.
              </p>
            </div>
          ) : (
            <>
              {/* Date Range Filter */}
              {activeReportRows.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <CalendarRange className="h-3.5 w-3.5 text-cyan-500" />
                    <span>Date Window:</span>
                    <div className="flex items-center gap-1 rounded-lg bg-slate-100/90 p-1 dark:bg-[#060A15]">
                      {(
                        [
                          { id: 'all', label: 'All Dates' },
                          { id: '7d', label: '7D' },
                          { id: '14d', label: '14D' },
                          { id: '30d', label: '30D' },
                          { id: 'custom', label: 'Custom' },
                        ] as const
                      ).map((dp) => (
                        <button
                          key={dp.id}
                          type="button"
                          onClick={() => setDatePreset(dp.id)}
                          className={`rounded px-2 py-1 text-[11px] font-medium transition-colors ${
                            datePreset === dp.id
                              ? 'bg-white text-slate-900 shadow-xs dark:bg-[#131D35] dark:text-cyan-200'
                              : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                          }`}
                        >
                          {dp.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  {datePreset === 'custom' && (
                    <div className="flex items-center gap-1.5">
                      <input
                        type="date"
                        value={customStart}
                        onChange={(e) => setCustomStart(e.target.value)}
                        className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs dark:border-slate-800 dark:bg-[#0D1528]"
                      />
                      <span className="text-xs text-slate-400">to</span>
                      <input
                        type="date"
                        value={customEnd}
                        onChange={(e) => setCustomEnd(e.target.value)}
                        className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs dark:border-slate-800 dark:bg-[#0D1528]"
                      />
                    </div>
                  )}
                </div>
              )}

              {/* Metric Differences Transparency Notice */}
              <div className="rounded-xl border border-amber-500/25 bg-amber-50/70 p-4 text-xs text-amber-900 dark:border-amber-400/25 dark:bg-amber-950/25 dark:text-amber-200">
                <p className="font-semibold">Cross-Platform Metric Differences</p>
                <ul className="mt-1 list-disc space-y-0.5 pl-4">
                  {comparison.metricDifferencesNote.map((note, idx) => (
                    <li key={idx}>{note}</li>
                  ))}
                </ul>
              </div>

              {comparison.combinedTotals.totalPosts === 0 ? (
                <div className="rounded-xl border border-slate-200/90 bg-white/85 p-10 text-center space-y-3 dark:border-slate-800/90 dark:bg-[#0A101F]/85">
                  <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                    No matching dataset rows for {comparisonPlatforms.join(' + ')}
                  </h3>
                  <p className="mx-auto max-w-xl text-xs text-slate-500 dark:text-slate-400">
                    Upload a CSV export in Analytics Lab or above containing rows for these selected platforms to view side-by-side engagement, audience growth, and trends.
                  </p>
                </div>
              ) : (
                <>
                  {/* 1. Combined Performance Overview */}
                  <div className="grid grid-cols-2 divide-y divide-slate-200 rounded-xl border border-slate-200/90 bg-white/85 backdrop-blur-xl sm:grid-cols-4 sm:divide-x sm:divide-y-0 dark:divide-slate-800 dark:border-slate-800/90 dark:bg-[#0A101F]/85">
                    <div className="p-5">
                      <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                        Combined Views
                      </p>
                      <p className="mt-1.5 font-mono text-2xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                        {comparison.combinedTotals.totalViews.toLocaleString()}
                      </p>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                        {comparison.combinedTotals.totalPosts} posts across{' '}
                        {comparisonPlatforms.length} platforms
                      </p>
                    </div>
                    <div className="p-5">
                      <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                        Combined Avg ER
                      </p>
                      <p className="mt-1.5 font-mono text-2xl font-semibold text-cyan-700 dark:text-cyan-400 tabular-nums">
                        {comparison.combinedTotals.avgEngagementRate}%
                      </p>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        Leader: {comparison.bestEngagementPlatform || 'N/A'}
                      </p>
                    </div>
                    <div className="p-5">
                      <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                        Total Interactions
                      </p>
                      <p className="mt-1.5 font-mono text-2xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                        {comparison.combinedTotals.totalInteractions.toLocaleString()}
                      </p>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                        {comparison.combinedTotals.totalSaves.toLocaleString()} saves ·{' '}
                        {comparison.combinedTotals.totalShares.toLocaleString()} shares
                      </p>
                    </div>
                    <div className="p-5">
                      <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                        Combined Follower Gain
                      </p>
                      <p className="mt-1.5 font-mono text-2xl font-semibold text-teal-600 dark:text-teal-400 tabular-nums">
                        {comparison.combinedTotals.totalFollowerGain.toLocaleString()}
                      </p>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        Top growth: {comparison.fastestGrowthPlatform || 'N/A'}
                      </p>
                    </div>
                  </div>

                  {/* 2 & 3. Engagement Comparison & Audience Growth Comparison */}
                  <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                    <div className="rounded-xl border border-slate-200/90 bg-white/85 p-6 lg:col-span-7 dark:border-slate-800/90 dark:bg-[#0A101F]/85">
                      <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Platform &amp; Engagement Comparison
                      </h3>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                        Side-by-side average engagement rate, views, saves, and shares across selected platforms.
                      </p>
                      <div className="mt-4 overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                            <tr>
                              <th className="py-2 pr-3 font-medium">Platform</th>
                              <th className="py-2 px-2 text-right font-medium">Posts</th>
                              <th className="py-2 px-2 text-right font-medium">Views</th>
                              <th className="py-2 px-2 text-right font-medium">Avg ER %</th>
                              <th className="py-2 px-2 text-right font-medium">Saves</th>
                              <th className="py-2 pl-2 text-right font-medium">Shares</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                            {comparison.perPlatform.map((p) => (
                              <tr key={p.platform}>
                                <td className="py-2.5 pr-3 font-medium text-slate-900 dark:text-slate-100">
                                  <span className="inline-flex items-center gap-2">
                                    <PlatformIcon platform={p.platform} size={14} />
                                    <span>{p.platform}</span>
                                  </span>
                                </td>
                                <td className="py-2.5 px-2 text-right font-mono tabular-nums">
                                  {p.stats.totalPosts}
                                </td>
                                <td className="py-2.5 px-2 text-right font-mono tabular-nums">
                                  {p.stats.totalViews.toLocaleString()}
                                </td>
                                <td className="py-2.5 px-2 text-right font-mono font-semibold text-cyan-700 dark:text-cyan-300 tabular-nums">
                                  {p.stats.avgEngagementRate}%
                                </td>
                                <td className="py-2.5 px-2 text-right font-mono tabular-nums">
                                  {p.stats.totalSaves.toLocaleString()}
                                </td>
                                <td className="py-2.5 pl-2 text-right font-mono tabular-nums">
                                  {p.stats.totalShares.toLocaleString()}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>

                    {/* Audience Growth Comparison */}
                    <div className="rounded-xl border border-slate-200/90 bg-white/85 p-6 lg:col-span-5 dark:border-slate-800/90 dark:bg-[#0A101F]/85">
                      <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Audience Growth Comparison
                      </h3>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                        Follower gain contribution by platform in the selected window.
                      </p>
                      <div className="mt-4 space-y-3">
                        {comparison.perPlatform.map((p) => (
                          <div key={p.platform} className="space-y-1.5">
                            <div className="flex items-center justify-between text-xs">
                              <span className="inline-flex items-center gap-1.5 font-medium text-slate-800 dark:text-slate-200">
                                <PlatformIcon platform={p.platform} size={13} />
                                <span>{p.platform}</span>
                              </span>
                              <span className="font-mono text-slate-700 dark:text-slate-300 tabular-nums">
                                +{p.stats.totalFollowerGain.toLocaleString()} ({p.followerSharePct}%)
                              </span>
                            </div>
                            <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-[#060A15]">
                              <div
                                className="h-full rounded-full transition-all"
                                style={{
                                  width: `${Math.max(4, p.followerSharePct)}%`,
                                  backgroundColor: getPlatformHex(p.platform),
                                }}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* 4. Trends Over Time across selected platforms */}
                  {comparison.trendsByDate.length > 0 && (
                    <div className="rounded-xl border border-slate-200/90 bg-white/85 p-6 dark:border-slate-800/90 dark:bg-[#0A101F]/85">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                            Engagement Trends Over Time
                          </h3>
                          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                            Average engagement rate progression per date bucket across compared platforms.
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-3 text-xs">
                          {comparisonPlatforms.map((plat) => (
                            <span key={plat} className="inline-flex items-center gap-1.5">
                              <span
                                className="h-2.5 w-2.5 rounded-full"
                                style={{ backgroundColor: getPlatformHex(plat) }}
                              />
                              <span className="text-slate-700 dark:text-slate-300">{plat}</span>
                            </span>
                          ))}
                        </div>
                      </div>

                      <div className="mt-4 overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                            <tr>
                              <th className="py-2 pr-3 font-medium">Date</th>
                              {comparisonPlatforms.map((plat) => (
                                <th key={plat} className="py-2 px-2 text-right font-medium">
                                  {plat} ER %
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                            {comparison.trendsByDate.map((pt) => (
                              <tr key={pt.date}>
                                <td className="py-2 pr-3 font-mono text-slate-600 dark:text-slate-400">
                                  {pt.date}
                                </td>
                                {comparisonPlatforms.map((plat) => {
                                  const cell = pt.byPlatform[plat];
                                  return (
                                    <td
                                      key={plat}
                                      className="py-2 px-2 text-right font-mono text-slate-800 dark:text-slate-200 tabular-nums"
                                    >
                                      {cell ? `${cell.engagementRate}% (${cell.views.toLocaleString()})` : '—'}
                                    </td>
                                  );
                                })}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {/* 5. Content Performance Rankings */}
                  <div className="rounded-xl border border-slate-200/90 bg-white/85 overflow-hidden dark:border-slate-800/90 dark:bg-[#0A101F]/85">
                    <div className="border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
                      <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Content Performance Rankings ({comparisonPlatforms.join(' vs ')})
                      </h3>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-[#060A15] dark:text-slate-400">
                          <tr>
                            <th className="px-4 py-2.5">Rank</th>
                            <th className="px-4 py-2.5">Platform</th>
                            <th className="px-4 py-2.5">Format</th>
                            <th className="px-4 py-2.5">Post Title</th>
                            <th className="px-4 py-2.5 text-right">Views</th>
                            <th className="px-4 py-2.5 text-right">Eng. Rate</th>
                            <th className="px-4 py-2.5 text-right">Inspect</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                          {comparison.topRankedPosts.map((row, idx) => (
                            <tr key={`${row.title}-${idx}`}>
                              <td className="px-4 py-2.5 font-mono text-slate-400">#{idx + 1}</td>
                              <td className="px-4 py-2.5 font-medium">
                                <span className="inline-flex items-center gap-1.5">
                                  <PlatformIcon platform={row.platform} size={13} />
                                  <span>{row.platform}</span>
                                </span>
                              </td>
                              <td className="px-4 py-2.5 text-slate-600 dark:text-slate-400">
                                {row.format}
                              </td>
                              <td className="px-4 py-2.5 font-medium text-slate-900 dark:text-slate-100">
                                {row.title}
                              </td>
                              <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                                {row.views.toLocaleString()}
                              </td>
                              <td className="px-4 py-2.5 text-right font-mono font-semibold text-cyan-700 dark:text-cyan-300 tabular-nums">
                                {row.engagementRate}%
                              </td>
                              <td className="px-4 py-2.5 text-right">
                                <button
                                  type="button"
                                  onClick={() => {
                                    const match =
                                      ALL_PLATFORMS.find((p) => p === row.platform) || focusedPlatform;
                                    onChangeFocusedPlatform(match);
                                    onChangeMode('individual');
                                    launchRowDeepDive(row);
                                  }}
                                  className="rounded border border-cyan-500/40 bg-cyan-50/70 px-2 py-0.5 text-[11px] font-medium text-cyan-800 dark:bg-cyan-500/12 dark:text-cyan-300"
                                >
                                  Open in Single-Platform
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* 6. Individual Platform Breakdowns & Platform-Specific Recommendations */}
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                    {comparison.perPlatform.map((p) => (
                      <div
                        key={p.platform}
                        className="flex flex-col justify-between rounded-xl border border-slate-200/90 bg-white/85 p-5 space-y-3 dark:border-slate-800/90 dark:bg-[#0A101F]/85"
                      >
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-2 font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                              <PlatformIcon platform={p.platform} size={16} />
                              <span>{p.platform}</span>
                            </span>
                            <span className="font-mono text-xs font-semibold text-cyan-700 dark:text-cyan-300 tabular-nums">
                              {p.stats.avgEngagementRate}% ER
                            </span>
                          </div>
                          <p className="mt-2 text-xs text-slate-600 dark:text-slate-400">
                            {p.stats.totalPosts > 0
                              ? `Top format: ${p.stats.formatBreakdown[0]?.label || 'Post'}. Best post: "${p.stats.bestPost?.title || '-'}".`
                              : `No rows for ${p.platform} in this dataset.`}
                          </p>
                          <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
                            Recommendation: {PLATFORM_SPECS[p.platform]?.studioGuidance}
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            onChangeFocusedPlatform(p.platform);
                            onChangeMode('individual');
                          }}
                          className="w-full rounded-lg border border-cyan-500/40 bg-cyan-50/70 py-1.5 text-xs font-medium text-cyan-800 hover:bg-cyan-100 dark:bg-cyan-500/12 dark:text-cyan-300"
                        >
                          Open {p.platform} Single-Platform Analysis
                        </button>
                      </div>
                    ))}
                  </div>

                  {/* Interactive Cross-Platform Q&A */}
                  <CsvAiPromptPanel
                    scopeKey={`${scopeId}:cross-platform-compare:${comparisonPlatforms.join(',')}:${activeReport?.id || 'none'}:${datePreset}`}
                    workspaceSection={`Cross-Platform Comparison (${comparisonPlatforms.join(' + ')})`}
                    datasetName={activeReport?.fileName || 'Comparison Dataset'}
                    rows={comparison.combinedRows}
                    totalRowsInCsv={activeReportRows.length}
                    dateFilterLabel={datePreset}
                    brand={brand}
                    analysisMode="cross"
                    aiConfig={aiConfig}
                    onUpdateAiConfig={onUpdateAiConfig}
                    onOpenAiSettings={onOpenProviders}
                    quickPrompts={[
                      `Compare ${comparisonPlatforms.join(' vs ')} engagement, saves, shares, and follower gain.`,
                      `Which platform delivered the highest ROI per post and why?`,
                      `Recommend budget & creative split across ${comparisonPlatforms.join(' and ')}.`,
                    ]}
                  />
                </>
              )}
            </>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* EXPERIENCE 1: SINGLE-PLATFORM ANALYSIS WORKSPACE                    */}
      {/* =================================================================== */}
      {mode === 'individual' && (
        <div className="space-y-6">
          {/* 6 Dedicated Workspace Sections */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100/90 p-1 dark:bg-[#060A15]">
              {(
                [
                  { id: 'overview', label: 'Overview & Analytics', icon: BarChart3 },
                  { id: 'playbook', label: 'Strategy Playbook', icon: BookOpen },
                  { id: 'post_analysis', label: 'Individual Post Analysis', icon: FileSearch },
                  { id: 'competitors', label: 'Competitor Intelligence', icon: Users },
                  { id: 'audience', label: 'Audience Insights', icon: TrendingUp },
                  { id: 'content', label: 'Content Performance', icon: Layers },
                  { id: 'recommendations', label: 'Recommendations', icon: Lightbulb },
                ] as const
              ).map((t) => {
                const active = singleTab === t.id;
                const Icon = t.icon;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setSingleTab(t.id)}
                    className={`relative inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      active
                        ? 'text-slate-900 dark:text-cyan-200'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="platform-single-tab"
                        transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                        className="absolute inset-0 rounded-md bg-white shadow-xs dark:bg-[#131D35] dark:ring-1 dark:ring-cyan-400/25"
                      />
                    )}
                    <Icon className="relative z-10 h-3.5 w-3.5" />
                    <span className="relative z-10">{t.label}</span>
                  </button>
                );
              })}
            </div>

            {stats.totalPosts > 0 && (singleTab === 'overview' || singleTab === 'content' || singleTab === 'audience') && (
              <div className="flex flex-wrap items-center gap-2">
                <CalendarRange className="h-3.5 w-3.5 text-slate-400" />
                <div className="flex items-center gap-1 rounded-lg bg-slate-100/90 p-1 dark:bg-[#060A15]">
                  {(
                    [
                      { id: 'all', label: 'All Dates' },
                      { id: '7d', label: '7D' },
                      { id: '14d', label: '14D' },
                      { id: '30d', label: '30D' },
                      { id: 'custom', label: 'Custom' },
                    ] as const
                  ).map((dp) => (
                    <button
                      key={dp.id}
                      type="button"
                      onClick={() => setDatePreset(dp.id)}
                      className={`rounded px-2 py-1 text-[11px] font-medium transition-colors ${
                        datePreset === dp.id
                          ? 'bg-white text-slate-900 shadow-xs dark:bg-[#131D35] dark:text-cyan-200'
                          : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                      }`}
                    >
                      {dp.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {datePreset === 'custom' && stats.totalPosts > 0 && (
            <div className="flex items-center gap-2">
              <input
                type="date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs dark:border-slate-800 dark:bg-[#0D1528]"
              />
              <span className="text-xs text-slate-400">to</span>
              <input
                type="date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs dark:border-slate-800 dark:bg-[#0D1528]"
              />
            </div>
          )}

          {/* SECTION 1: OVERVIEW & ANALYTICS */}
          {singleTab === 'overview' && (
            <div className="space-y-6">
              {spec.matchNote && (
                <p className="text-xs text-cyan-700 dark:text-cyan-300">{spec.matchNote}</p>
              )}

              {stats.totalPosts === 0 ? (
                <div className="rounded-xl border border-slate-200/90 bg-white/85 backdrop-blur-xl p-10 text-center space-y-4 dark:border-slate-800/90 dark:bg-[#0A101F]/85">
                  <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                    No {focusedPlatform} rows in the active dataset
                  </h3>
                  <p className="mx-auto max-w-xl text-sm text-slate-500 dark:text-slate-400">
                    {activeReport
                      ? `Your currently selected dataset (${activeReport.fileName}) contains 0 rows for "${focusedPlatform}".`
                      : `Upload a ${focusedPlatform} CSV export to populate charts, KPIs, audience signals, and content rankings.`}
                  </p>
                  <div className="flex flex-wrap justify-center gap-3 pt-1">
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-cyan-600 px-4 py-2 text-xs font-semibold text-white hover:bg-cyan-500 dark:bg-cyan-500 dark:text-slate-950">
                      <Upload className="h-3.5 w-3.5" />
                      <span>Upload CSV</span>
                      <input type="file" accept={CSV_FILE_ACCEPT} onChange={handleCsvUpload} className="sr-only" />
                    </label>
                    <button
                      type="button"
                      onClick={() => setSingleTab('post_analysis')}
                      className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:border-cyan-500/40 dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-200"
                    >
                      Analyze a {focusedPlatform} Post
                    </button>
                    <button
                      type="button"
                      onClick={() => setSingleTab('competitors')}
                      className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:border-cyan-500/40 dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-200"
                    >
                      Competitor Intelligence
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  {/* KPI Strip */}
                  <div className="grid grid-cols-2 divide-y divide-slate-200 rounded-xl border border-slate-200/90 bg-white/85 backdrop-blur-xl sm:grid-cols-4 sm:divide-x sm:divide-y-0 dark:divide-slate-800 dark:border-slate-800/90 dark:bg-[#0A101F]/85">
                    <div className="p-5">
                      <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                        {focusedPlatform} Views
                      </p>
                      <p className="mt-1.5 font-mono text-2xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                        {stats.totalViews.toLocaleString()}
                      </p>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                        {stats.totalPosts} {focusedPlatform} posts
                      </p>
                    </div>
                    <div className="p-5">
                      <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                        Avg Engagement Rate
                      </p>
                      <p className="mt-1.5 font-mono text-2xl font-semibold text-cyan-700 dark:text-cyan-400 tabular-nums">
                        {stats.avgEngagementRate}%
                      </p>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                        {focusedPlatform === 'YouTube'
                          ? `${stats.totalClicks.toLocaleString()} clicks`
                          : `${stats.totalFollowerGain.toLocaleString()} follower gain`}
                      </p>
                    </div>
                    <div className="p-5">
                      <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                        {focusedPlatform === 'YouTube'
                          ? 'Watch Time / AVD'
                          : focusedPlatform === 'LinkedIn'
                          ? 'Link Clicks'
                          : 'Saves & Shares'}
                      </p>
                      <p className="mt-1.5 font-mono text-2xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                        {focusedPlatform === 'YouTube'
                          ? stats.availability.hasWatchTime
                            ? `${Math.round(stats.totalWatchTimeMinutes / 60).toLocaleString()} hrs`
                            : 'Not in CSV'
                          : focusedPlatform === 'LinkedIn'
                          ? stats.totalClicks.toLocaleString()
                          : (stats.totalSaves + stats.totalShares).toLocaleString()}
                      </p>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        {focusedPlatform === 'YouTube'
                          ? stats.availability.hasAvgViewDuration
                            ? `Avg ${stats.avgViewDurationSec}s duration`
                            : 'AVD column not provided'
                          : `${stats.totalSaves.toLocaleString()} saves · ${stats.totalShares.toLocaleString()} shares`}
                      </p>
                    </div>
                    <div className="p-5">
                      <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                        Top Format
                      </p>
                      <p className="mt-1.5 font-mono text-2xl font-semibold text-slate-900 dark:text-slate-100">
                        {stats.formatBreakdown[0]?.label || 'Post'}
                      </p>
                      <p className="mt-1 truncate text-xs text-slate-500 dark:text-slate-400">
                        Lead: {stats.bestPost?.title || '-'}
                      </p>
                    </div>
                  </div>

                  {/* Trajectory Chart & Posting Time Coverage */}
                  <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                    <div className="rounded-xl border border-slate-200/90 bg-white/85 backdrop-blur-xl p-6 lg:col-span-7 dark:border-slate-800/90 dark:bg-[#0A101F]/85">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {focusedPlatform} Performance Trajectory
                          </h3>
                          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                            {spec.trajectoryChartExplain}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              if (isPlaying) setIsPlaying(false);
                              else {
                                if (playIndex === null || playIndex >= stats.rows.length - 1) {
                                  setPlayIndex(0);
                                }
                                setHoveredIdx(null);
                                setIsPlaying(true);
                              }
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-200"
                          >
                            {isPlaying ? <Pause className="h-3 w-3 text-cyan-400" /> : <Play className="h-3 w-3 text-cyan-400" />}
                            <span>{isPlaying ? 'Pause' : 'Play'}</span>
                          </button>
                          {playIndex !== null && (
                            <button
                              type="button"
                              onClick={() => {
                                setPlayIndex(0);
                                setIsPlaying(true);
                              }}
                              aria-label="Replay"
                              className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 dark:border-slate-800 dark:bg-[#0D1528]"
                            >
                              <RotateCcw className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100/90 p-1 dark:bg-[#060A15]">
                          {(Object.keys(CHART_METRIC_LABELS) as PlatformChartMetric[]).map((m) => (
                            <button
                              key={m}
                              type="button"
                              onClick={() => setChartMetric(m)}
                              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                                chartMetric === m
                                  ? 'bg-white text-slate-900 shadow-xs dark:bg-[#131D35] dark:text-cyan-200'
                                  : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                              }`}
                            >
                              {CHART_METRIC_LABELS[m].label}
                            </button>
                          ))}
                        </div>
                        {focusedPoint && (
                          <div className="text-right text-xs">
                            <p className="max-w-[210px] truncate font-medium text-slate-900 dark:text-slate-100">
                              {focusedPoint.row.title}
                            </p>
                            <p className="font-mono text-cyan-700 dark:text-cyan-400 tabular-nums">
                              {focusedPoint.row.date} · {focusedPoint.val.toLocaleString()}
                              {CHART_METRIC_LABELS[chartMetric].suffix}
                            </p>
                          </div>
                        )}
                      </div>

                      <div className="mt-4">
                        <svg
                          viewBox={`0 0 ${chartGeom.W} ${chartGeom.H}`}
                          className="h-52 w-full select-none overflow-visible"
                          role="img"
                          aria-label={`${focusedPlatform} trajectory chart`}
                          onMouseLeave={() => setHoveredIdx(null)}
                        >
                          <defs>
                            <linearGradient id="platformAreaGrad" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor="#22D3EE" stopOpacity="0.24" />
                              <stop offset="100%" stopColor="#8B5CF6" stopOpacity="0.01" />
                            </linearGradient>
                          </defs>
                          {[0, 0.25, 0.5, 0.75, 1].map((t) => {
                            const y = chartGeom.padT + chartGeom.plotH * (1 - t);
                            const tickVal = Math.round(chartGeom.maxVal * t);
                            return (
                              <g key={t}>
                                <line
                                  x1={chartGeom.padL}
                                  y1={y}
                                  x2={chartGeom.W - chartGeom.padR}
                                  y2={y}
                                  stroke="currentColor"
                                  className="text-slate-200 dark:text-slate-800/80"
                                  strokeDasharray={t === 0 ? undefined : '3 4'}
                                />
                                <text
                                  x={chartGeom.padL - 8}
                                  y={y + 3}
                                  textAnchor="end"
                                  className="fill-slate-400 font-mono text-[10px]"
                                >
                                  {chartMetric === 'engagementRate'
                                    ? `${(chartGeom.maxVal * t).toFixed(1)}%`
                                    : tickVal >= 1000
                                    ? `${(tickVal / 1000).toFixed(0)}k`
                                    : tickVal}
                                </text>
                              </g>
                            );
                          })}
                          {chartGeom.areaPath && (
                            <path d={chartGeom.areaPath} fill="url(#platformAreaGrad)" />
                          )}
                          {chartGeom.linePath && (
                            <motion.path
                              key={`plat-line-${focusedPlatform}-${chartMetric}-${stats.totalPosts}`}
                              d={chartGeom.linePath}
                              fill="none"
                              stroke="#06B6D4"
                              strokeWidth="2.25"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              initial={{ pathLength: 0 }}
                              animate={{ pathLength: 1 }}
                              transition={{ duration: 0.75 }}
                            />
                          )}
                          {chartGeom.points.map((p, i) => {
                            const isFocused = focusedPoint?.idx === i;
                            return (
                              <g
                                key={`${p.row.date}-${i}`}
                                className="cursor-pointer"
                                onMouseEnter={() => {
                                  setIsPlaying(false);
                                  setHoveredIdx(i);
                                }}
                                onClick={() => {
                                  setIsPlaying(false);
                                  setPlayIndex(i);
                                }}
                              >
                                <circle cx={p.x} cy={p.y} r="14" fill="transparent" />
                                {isFocused && (
                                  <circle cx={p.x} cy={p.y} r="8" fill="#22D3EE" opacity="0.22" />
                                )}
                                <circle
                                  cx={p.x}
                                  cy={p.y}
                                  r={isFocused ? 4.5 : 3.2}
                                  className={
                                    isFocused
                                      ? 'fill-cyan-400 stroke-white dark:stroke-[#0A101F]'
                                      : 'fill-white stroke-cyan-500 dark:fill-[#0A101F]'
                                  }
                                  strokeWidth="2"
                                />
                                <text
                                  x={p.x}
                                  y={chartGeom.H - 10}
                                  textAnchor="middle"
                                  className="fill-slate-400 font-mono text-[10px]"
                                >
                                  {p.row.date.slice(5)}
                                </text>
                              </g>
                            );
                          })}
                        </svg>
                      </div>
                    </div>

                    <div className="space-y-6 lg:col-span-5">
                      <div className="rounded-xl border border-slate-200/90 bg-white/85 backdrop-blur-xl p-5 dark:border-slate-800/90 dark:bg-[#0A101F]/85">
                        <div className="flex items-center gap-2">
                          <Clock className="h-4 w-4 text-cyan-500" />
                          <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                            Posting Time &amp; Metric Coverage
                          </h4>
                        </div>
                        {stats.availability.hasPostTime && stats.timeWindowBreakdown.length > 0 ? (
                          <div className="mt-3 space-y-2">
                            {stats.timeWindowBreakdown.map((tw) => (
                              <div
                                key={tw.window}
                                className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-xs dark:bg-[#0D1528]"
                              >
                                <span className="font-medium text-slate-800 dark:text-slate-200">
                                  {tw.window} ({tw.posts})
                                </span>
                                <span className="font-mono text-cyan-700 dark:text-cyan-300 tabular-nums">
                                  {tw.avgEngagementRate}% ER
                                </span>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div className="mt-2.5 flex items-start gap-2 rounded-lg border border-amber-500/25 bg-amber-50/70 p-3 text-xs text-amber-900 dark:border-amber-400/25 dark:bg-amber-950/25 dark:text-amber-200">
                            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                            <p>
                              Posting-time breakdown is unavailable because no `post_time` timestamps exist in the current {focusedPlatform} rows.
                            </p>
                          </div>
                        )}
                      </div>

                      <div className="rounded-xl border border-slate-200/90 bg-white/85 backdrop-blur-xl p-5 dark:border-slate-800/90 dark:bg-[#0A101F]/85">
                        <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {focusedPlatform} Primary Metrics
                        </h4>
                        <div className="mt-2.5 flex flex-wrap gap-1.5">
                          {spec.primaryMetrics.map((m) => (
                            <span
                              key={m}
                              className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-300"
                            >
                              {m}
                            </span>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Interactive CSV Q&A */}
                  <CsvAiPromptPanel
                    scopeKey={`${scopeId}:platform-dash:${focusedPlatform}:${activeReport?.id || 'none'}:${datePreset}`}
                    workspaceSection={`${focusedPlatform} Intelligence`}
                    datasetName={activeReport?.fileName || `${focusedPlatform} Dataset`}
                    rows={stats.rows}
                    totalRowsInCsv={rawPlatformStats.rows.length}
                    dateFilterLabel={datePreset}
                    brand={brand}
                    analysisMode="individual"
                    focusedPlatform={focusedPlatform}
                    aiConfig={aiConfig}
                    onUpdateAiConfig={onUpdateAiConfig}
                    onOpenAiSettings={onOpenProviders}
                    quickPrompts={[
                      `Which ${focusedPlatform} formats and hooks drive the highest saves and engagement?`,
                      `Compare ${focusedPlatform} top posts vs bottom posts with a table.`,
                      `Build a 14-day ${focusedPlatform} optimization plan from these metrics.`,
                    ]}
                  />
                </>
              )}
            </div>
          )}

          {/* SECTION 1B: PLATFORM STRATEGY & PLAYBOOK */}
          {singleTab === 'playbook' && (
            <div className="space-y-6">
              <div className="rounded-xl border border-slate-200/90 bg-white/85 backdrop-blur-xl p-6 space-y-4 dark:border-slate-800/90 dark:bg-[#0A101F]/85">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                      {focusedPlatform} Strategy &amp; Native Playbook
                    </h3>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      Generate {focusedPlatform}-native content formats, hook frameworks, posting cadence, KPIs, audience behaviours, and mistakes to avoid{brand ? ` tailored to ${brand.name}` : ''}.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => setPlaybookUseGrounding((v) => !v)}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                      playbookUseGrounding
                        ? 'border-cyan-500/40 bg-cyan-50/80 text-cyan-800 dark:bg-cyan-500/15 dark:text-cyan-200'
                        : 'border-slate-200 bg-white text-slate-600 dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-400'
                    }`}
                  >
                    <Globe className="h-3.5 w-3.5" />
                    <span>{playbookUseGrounding ? 'Live Web Grounding On' : 'Web Grounding Off'}</span>
                  </button>
                </div>

                <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                  <div className="flex-1">
                    <label
                      htmlFor="playbook-goal-input"
                      className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300"
                    >
                      Playbook Focus / Strategic Goal
                    </label>
                    <input
                      id="playbook-goal-input"
                      type="text"
                      value={playbookGoal}
                      onChange={(e) => setPlaybookGoal(e.target.value)}
                      placeholder={`e.g., Grow ${focusedPlatform} saves, discovery & product signups`}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-100"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={isLoadingPlaybook}
                    onClick={() => handleGeneratePlaybook()}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-cyan-600 px-4 py-2 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-50 dark:bg-cyan-500 dark:text-slate-950 whitespace-nowrap"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>
                      {isLoadingPlaybook
                        ? `Building ${focusedPlatform} Playbook...`
                        : `Generate ${focusedPlatform} Playbook`}
                    </span>
                  </button>
                </div>

                {(playbookApiError || playbookError) && (
                  <ResilientErrorBanner
                    message={playbookApiError?.message || playbookError}
                    code={playbookApiError?.code}
                    retryAfterSec={playbookApiError?.retryAfterSec}
                    attemptedModels={playbookApiError?.attemptedModels}
                    fallbackCandidates={playbookApiError?.fallbackCandidates}
                    canRetry={playbookApiError?.canRetry ?? true}
                    aiConfig={aiConfig}
                    onRetry={() => handleGeneratePlaybook()}
                    onSelectFallback={
                      onUpdateAiConfig
                        ? (cand) => {
                            const nextCfg: AiSelectionConfig = {
                              providerId: cand.providerId,
                              modelId: cand.modelId,
                              fallbackMode: aiConfig?.fallbackMode || 'ask',
                              visionProviderId: aiConfig?.visionProviderId,
                              visionModelId: aiConfig?.visionModelId,
                              imageProviderId: aiConfig?.imageProviderId,
                              imageModelId: aiConfig?.imageModelId,
                            };
                            onUpdateAiConfig(nextCfg);
                            handleGeneratePlaybook(nextCfg);
                          }
                        : undefined
                    }
                    onOpenAiSettings={onOpenProviders}
                  />
                )}

                {!currentPlaybook && !isLoadingPlaybook && (
                  <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-6 text-xs text-slate-600 space-y-2 dark:border-slate-800 dark:bg-[#0D1528]/60 dark:text-slate-300">
                    <p className="font-semibold text-slate-800 dark:text-slate-100">
                      Baseline {focusedPlatform} Native Guidance
                    </p>
                    <p>{spec.studioGuidance}</p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Native formats: {spec.nativeFormats.join(' · ')}
                    </p>
                  </div>
                )}

                {isLoadingPlaybook && (
                  <div className="space-y-3 pt-2">
                    <div className="h-4 w-2/3 animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
                    <div className="h-24 w-full animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
                  </div>
                )}

                {currentPlaybook && !isLoadingPlaybook && (
                  <div className="space-y-5 border-t border-slate-200/80 pt-5 dark:border-slate-800">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-cyan-700 dark:text-cyan-300">
                        <PlatformIcon platform={currentPlaybook.platform} size={14} />
                        <span>{currentPlaybook.platform} Strategy Overview</span>
                      </span>
                      {currentPlaybook.retrievedAt && (
                        <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          Generated {new Date(currentPlaybook.retrievedAt).toLocaleString()}
                        </span>
                      )}
                    </div>

                    <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                      {currentPlaybook.summary}
                    </p>

                    {currentPlaybook.currentTrendsNote && (
                      <div className="rounded-lg border border-cyan-500/25 bg-cyan-50/60 px-3.5 py-2.5 text-xs text-cyan-950 dark:border-cyan-400/25 dark:bg-cyan-950/25 dark:text-cyan-200">
                        <span className="font-semibold">Current Platform Dynamics: </span>
                        {currentPlaybook.currentTrendsNote}
                      </div>
                    )}

                    {/* Native Formats */}
                    <div>
                      <h4 className="mb-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
                        Native Formats &amp; Ideal Structure
                      </h4>
                      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                        {currentPlaybook.nativeFormats.map((nf, idx) => (
                          <div
                            key={idx}
                            className="rounded-lg border border-slate-200/80 bg-slate-50/75 p-3.5 text-xs dark:border-slate-800 dark:bg-[#0D1528]"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-cyan-700 dark:text-cyan-300">
                                {nf.format}
                              </span>
                              <span className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] text-slate-600 dark:bg-[#060A15] dark:text-slate-300">
                                {nf.idealLength}
                              </span>
                            </div>
                            <p className="mt-1.5 text-slate-600 dark:text-slate-300">{nf.bestFor}</p>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Hooks + Cadence + KPIs */}
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 text-xs">
                      <div className="rounded-lg border border-slate-200/80 bg-slate-50/65 p-4 dark:border-slate-800 dark:bg-[#0D1528]/80">
                        <p className="font-semibold text-slate-900 dark:text-slate-100">
                          Proven {currentPlaybook.platform} Hook Patterns
                        </p>
                        <ul className="mt-2 list-disc space-y-1.5 pl-4 text-slate-700 dark:text-slate-300">
                          {currentPlaybook.hookPatterns.map((hp, i) => (
                            <li key={i}>{hp}</li>
                          ))}
                        </ul>
                        <p className="mt-3 border-t border-slate-200/70 pt-2.5 text-slate-600 dark:border-slate-800 dark:text-slate-400">
                          <span className="font-semibold text-slate-800 dark:text-slate-200">
                            Recommended Cadence:{' '}
                          </span>
                          {currentPlaybook.postingCadence}
                        </p>
                      </div>

                      <div className="rounded-lg border border-slate-200/80 bg-slate-50/65 p-4 dark:border-slate-800 dark:bg-[#0D1528]/80">
                        <p className="font-semibold text-slate-900 dark:text-slate-100">
                          Primary KPIs to Track
                        </p>
                        <ul className="mt-2 space-y-2">
                          {currentPlaybook.primaryKpis.map((k, i) => (
                            <li key={i} className="text-slate-700 dark:text-slate-300">
                              <span className="font-semibold text-cyan-700 dark:text-cyan-300">
                                {k.kpi}:
                              </span>{' '}
                              {k.whyItMatters}
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>

                    {/* Audience Behaviours + Common Mistakes */}
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 text-xs">
                      <div>
                        <p className="font-semibold text-teal-700 dark:text-teal-300">
                          Audience Discovery &amp; Behaviour
                        </p>
                        <ul className="mt-1.5 list-disc space-y-1 pl-4 text-slate-700 dark:text-slate-300">
                          {currentPlaybook.audienceBehaviours.map((ab, i) => (
                            <li key={i}>{ab}</li>
                          ))}
                        </ul>
                      </div>
                      <div>
                        <p className="font-semibold text-rose-700 dark:text-rose-300">
                          Common Mistakes to Avoid
                        </p>
                        <ul className="mt-1.5 list-disc space-y-1 pl-4 text-slate-700 dark:text-slate-300">
                          {currentPlaybook.commonMistakes.map((cm, i) => (
                            <li key={i}>{cm}</li>
                          ))}
                        </ul>
                      </div>
                    </div>

                    {/* Grounding Citations */}
                    {currentPlaybook.sources && currentPlaybook.sources.length > 0 && (
                      <div className="rounded-lg border border-slate-200/80 bg-slate-50/80 p-3.5 text-xs dark:border-slate-800 dark:bg-[#0D1528]">
                        <p className="font-semibold text-slate-800 dark:text-slate-200">
                          Grounded Public Sources
                        </p>
                        <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                          {currentPlaybook.sources.map((src, idx) => (
                            <a
                              key={`${src.uri}-${idx}`}
                              href={src.uri}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="flex items-start justify-between gap-2 rounded-md border border-slate-200 bg-white px-2.5 py-2 text-[11px] hover:border-cyan-500/50 dark:border-slate-800 dark:bg-[#060A15]"
                            >
                              <div className="min-w-0">
                                <p className="truncate font-medium text-cyan-700 dark:text-cyan-300">
                                  {src.title || src.domain || src.uri}
                                </p>
                                {(src.domain || src.publishedDate) && (
                                  <p className="truncate text-[10px] text-slate-500 dark:text-slate-400">
                                    {[src.domain, src.publishedDate].filter(Boolean).join(' · ')}
                                  </p>
                                )}
                              </div>
                              <ExternalLink className="h-3 w-3 shrink-0 text-slate-400" />
                            </a>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* SECTION 2: INDIVIDUAL POST ANALYSIS */}
          {singleTab === 'post_analysis' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                <form
                  onSubmit={handleAnalyzePost}
                  className="rounded-xl border border-slate-200/90 bg-white/85 backdrop-blur-xl p-6 space-y-4 lg:col-span-5 dark:border-slate-800/90 dark:bg-[#0A101F]/85"
                >
                  <div>
                    <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                      Individual {focusedPlatform} Post Analyzer
                    </h3>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      Inspect why a {focusedPlatform} post succeeded or stalled and generate native rewrites.
                    </p>
                  </div>

                  {stats.rows.length > 0 && (
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                        Quick-fill from uploaded {focusedPlatform} posts
                      </label>
                      <select
                        value={selectedMetricsRow?.title || ''}
                        onChange={(e) => {
                          const row = stats.rows.find((r) => r.title === e.target.value) || null;
                          setSelectedMetricsRow(row);
                          if (row) {
                            setPostTitle(row.title);
                            setPostFormat(row.format);
                          }
                        }}
                        className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-100"
                      >
                        <option value="">-- Enter custom post or choose from CSV --</option>
                        {stats.rows.map((r, i) => (
                          <option key={`${r.title}-${i}`} value={r.title}>
                            {r.title} ({r.engagementRate}% ER · {r.views.toLocaleString()} views)
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                        Format
                      </label>
                      <select
                        value={postFormat}
                        onChange={(e) => setPostFormat(e.target.value)}
                        className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-100"
                      >
                        {spec.nativeFormats.map((fmt) => (
                          <option key={fmt} value={fmt}>
                            {fmt}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                        Post URL (Analyzed Automatically)
                      </label>
                      <div className="flex gap-1.5">
                        <input
                          type="url"
                          value={postUrl}
                          onChange={(e) => {
                            setPostUrl(e.target.value);
                            if (postLinkPreview) setPostLinkPreview(null);
                          }}
                          placeholder="https://..."
                          className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-100"
                        />
                        <button
                          type="button"
                          onClick={handleInspectPostLink}
                          disabled={!postUrl.trim() || isInspectingPostLink}
                          className="shrink-0 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-[11px] font-semibold text-cyan-700 hover:border-cyan-500/40 disabled:opacity-50 dark:border-slate-800 dark:bg-[#0D1528] dark:text-cyan-300"
                        >
                          {isInspectingPostLink ? 'Reading...' : 'Fetch'}
                        </button>
                      </div>
                    </div>
                  </div>

                  {postLinkPreview && (
                    <div className="-mt-2">
                      <InspectedLinkList links={[postLinkPreview]} heading="Fetched Link Preview" />
                    </div>
                  )}

                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Post Title / Hook
                    </label>
                    <input
                      type="text"
                      value={postTitle}
                      onChange={(e) => setPostTitle(e.target.value)}
                      placeholder={`e.g., 3 Hooks That Stopped Scroll on ${focusedPlatform}`}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-100"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Caption / Script / Copy
                    </label>
                    <textarea
                      rows={3}
                      value={postCaption}
                      onChange={(e) => setPostCaption(e.target.value)}
                      placeholder={`Paste the ${focusedPlatform} caption, script, or thread copy...`}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-100"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Observed Metrics / Notes
                    </label>
                    <textarea
                      rows={2}
                      value={postNotes}
                      onChange={(e) => setPostNotes(e.target.value)}
                      placeholder="Extra context (e.g., high impressions but low CTR, retention drop at 4s)..."
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-100"
                    />
                  </div>

                  <div>
                    <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-300">
                      <Upload className="h-3.5 w-3.5 text-cyan-500" />
                      <span>
                        {postImagePreview ? 'Replace Creative / Thumbnail' : 'Attach Creative (Optional)'}
                      </span>
                      <input
                        type="file"
                        accept={IMAGE_FILE_ACCEPT}
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          setPostError('');
                          try {
                            const att = await fileToAttachment(file);
                            if (!att.base64Data || !att.previewUrl) {
                              throw new Error('Please upload a PNG, JPG, WebP, GIF, HEIC, or AVIF image file.');
                            }
                            setPostImageBase64(att.base64Data);
                            setPostImageMime(att.mimeType || 'image/jpeg');
                            setPostImagePreview(att.previewUrl);
                          } catch (err) {
                            setPostError(err instanceof Error ? err.message : 'Unable to attach creative image.');
                          } finally {
                            e.target.value = '';
                          }
                        }}
                        className="sr-only"
                      />
                    </label>
                    {postImagePreview && (
                      <img
                        src={postImagePreview}
                        alt="Attached creative"
                        className="mt-2 h-24 rounded-lg border border-slate-200 object-cover dark:border-slate-800"
                      />
                    )}
                  </div>

                  {(postApiError || postError) && (
                    <ResilientErrorBanner
                      message={postApiError?.message || postError}
                      code={postApiError?.code}
                      retryAfterSec={postApiError?.retryAfterSec}
                      attemptedModels={postApiError?.attemptedModels}
                      fallbackCandidates={postApiError?.fallbackCandidates}
                      canRetry={postApiError?.canRetry ?? true}
                      aiConfig={aiConfig}
                      onRetry={() => runPostAnalysis()}
                      onSelectFallback={
                        onUpdateAiConfig
                          ? (cand) => {
                              const nextCfg: AiSelectionConfig = {
                                providerId: cand.providerId,
                                modelId: cand.modelId,
                                fallbackMode: aiConfig?.fallbackMode || 'ask',
                                visionProviderId: aiConfig?.visionProviderId,
                                visionModelId: aiConfig?.visionModelId,
                                imageProviderId: aiConfig?.imageProviderId,
                                imageModelId: aiConfig?.imageModelId,
                              };
                              onUpdateAiConfig(nextCfg);
                              runPostAnalysis(nextCfg);
                            }
                          : undefined
                      }
                      onOpenAiSettings={onOpenProviders}
                    />
                  )}

                  <button
                    type="submit"
                    disabled={isAnalyzingPost}
                    className="w-full rounded-lg bg-cyan-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-50 dark:bg-cyan-500 dark:text-slate-950"
                  >
                    {isAnalyzingPost ? `Auditing ${focusedPlatform} Post...` : `Analyze ${focusedPlatform} Post`}
                  </button>
                </form>

                <div className="space-y-4 lg:col-span-7">
                  {platformPostRecords.length === 0 ? (
                    <div className="rounded-xl border border-slate-200/90 bg-white/85 backdrop-blur-xl p-10 text-center dark:border-slate-800/90 dark:bg-[#0A101F]/85">
                      <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                        No {focusedPlatform} post audits saved yet
                      </h4>
                      <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                        Select a post from your {focusedPlatform} dataset or paste details on the left to diagnose strengths, weaknesses, and get native rewrites.
                      </p>
                    </div>
                  ) : (
                    platformPostRecords.map((rec) => {
                      const r = rec.result;
                      const verifiedMetrics = Array.isArray(r.verifiedMetricsUsed)
                        ? r.verifiedMetricsUsed
                        : [];
                      const strengths = Array.isArray(r.strengths) ? r.strengths : [];
                      const weaknesses = Array.isArray(r.weaknesses) ? r.weaknesses : [];
                      const titleOptions = Array.isArray(r.platformSpecificTweaks?.titleOptions)
                        ? r.platformSpecificTweaks.titleOptions
                        : [];
                      const rewriteHook = r.captionOrScriptRewrite?.hook || '';
                      const rewriteBody = r.captionOrScriptRewrite?.body || '';
                      const rewriteCta = r.captionOrScriptRewrite?.cta || '';
                      const rewriteCopy = `${rewriteHook}\n\n${rewriteBody}\n\n${rewriteCta}`.trim();

                      return (
                        <div
                          key={rec.id}
                          className="rounded-xl border border-slate-200/90 bg-white/85 backdrop-blur-xl p-6 space-y-4 dark:border-slate-800/90 dark:bg-[#0A101F]/85"
                        >
                          <div className="flex items-start justify-between gap-3 border-b border-slate-200/80 pb-3 dark:border-slate-800">
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2 text-xs">
                                <span className="inline-flex items-center gap-1.5 font-semibold text-cyan-700 dark:text-cyan-300">
                                  <PlatformIcon platform={r.platform} size={13} />
                                  <span>
                                    {r.platform} · {r.format}
                                  </span>
                                </span>
                                <span className="rounded bg-slate-100 px-2 py-0.5 font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                                  {r.performanceVerdict}
                                </span>
                              </div>
                              <h4 className="mt-1 font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                                {r.postTitle}
                              </h4>
                            </div>
                            <button
                              type="button"
                              onClick={() => onDeletePostAnalysis(rec.id)}
                              aria-label="Delete audit"
                              className="rounded p-1 text-slate-400 hover:text-rose-500"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>

                          {verifiedMetrics.length > 0 && (
                            <div className="rounded-lg border border-emerald-500/30 bg-emerald-50/60 px-3 py-2 text-xs text-emerald-950 dark:border-emerald-400/25 dark:bg-emerald-950/25 dark:text-emerald-200">
                              <div className="flex items-center gap-2">
                                <span className="rounded bg-emerald-600 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white dark:bg-emerald-500 dark:text-slate-950">
                                  Verified CSV Metric
                                </span>
                                <span className="font-semibold">Measured Performance Inputs</span>
                              </div>
                              <p className="mt-1">{verifiedMetrics.join(' · ')}</p>
                            </div>
                          )}

                          {r.unavailableMetricsNotice && (
                            <div className="rounded-lg border border-amber-500/25 bg-amber-50/70 px-3 py-2 text-xs text-amber-900 dark:border-amber-400/25 dark:bg-amber-950/25 dark:text-amber-200">
                              <span className="font-semibold">Data Availability: </span>
                              {r.unavailableMetricsNotice}
                            </div>
                          )}

                          <div className="space-y-2">
                            <span className="inline-block rounded bg-violet-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-violet-700 dark:text-violet-300">
                              Qualitative Creative Evaluation &amp; Predictions
                            </span>
                            <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                              {r.whyItPerformed}
                            </p>
                          </div>

                          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 text-xs">
                            <div>
                              <p className="font-semibold text-teal-700 dark:text-teal-300">Strengths</p>
                              <ul className="mt-1.5 list-disc space-y-1 pl-4 text-slate-700 dark:text-slate-300">
                                {strengths.map((s, i) => (
                                  <li key={i}>{s}</li>
                                ))}
                              </ul>
                            </div>
                            <div>
                              <p className="font-semibold text-rose-700 dark:text-rose-300">Weaknesses</p>
                              <ul className="mt-1.5 list-disc space-y-1 pl-4 text-slate-700 dark:text-slate-300">
                                {weaknesses.map((w, i) => (
                                  <li key={i}>{w}</li>
                                ))}
                              </ul>
                            </div>
                          </div>

                          <div className="rounded-lg border border-slate-200 bg-slate-50/80 p-4 space-y-2 dark:border-slate-800 dark:bg-[#0D1528]">
                            <div className="flex items-center justify-between">
                              <p className="text-xs font-semibold text-cyan-700 dark:text-cyan-300">
                                {focusedPlatform}-Tailored Rewrite
                              </p>
                              <button
                                type="button"
                                onClick={() => copyText(rec.id, rewriteCopy)}
                                className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-cyan-400"
                              >
                                {copiedKey === rec.id ? (
                                  <>
                                    <Check className="h-3 w-3 text-cyan-400" />
                                    <span>Copied</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="h-3 w-3" />
                                    <span>Copy Rewrite</span>
                                  </>
                                )}
                              </button>
                            </div>
                            <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                              {rewriteHook}
                            </p>
                            <p className="whitespace-pre-wrap text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                              {rewriteBody}
                            </p>
                            <p className="text-xs font-medium text-cyan-700 dark:text-cyan-300">
                              {rewriteCta}
                            </p>
                          </div>

                          <div className="text-xs space-y-1.5 text-slate-600 dark:text-slate-400">
                            {r.platformSpecificTweaks?.formatRecommendation && (
                              <p>
                                <span className="font-semibold text-slate-800 dark:text-slate-200">
                                  Format Recommendation:{' '}
                                </span>
                                {r.platformSpecificTweaks.formatRecommendation}
                              </p>
                            )}
                            {r.platformSpecificTweaks?.thumbnailConcept && (
                              <p>
                                <span className="font-semibold text-slate-800 dark:text-slate-200">
                                  Thumbnail / Cover Concept:{' '}
                                </span>
                                {r.platformSpecificTweaks.thumbnailConcept}
                              </p>
                            )}
                            {titleOptions.length > 0 && (
                              <p>
                                <span className="font-semibold text-slate-800 dark:text-slate-200">
                                  Title Options:{' '}
                                </span>
                                {titleOptions.join(' | ')}
                              </p>
                            )}
                          </div>

                          {r.inspectedLink && (
                            <InspectedLinkList
                              links={[r.inspectedLink]}
                              heading="Inspected Source Link"
                            />
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              {stats.rows.length > 0 && (
                <CsvAiPromptPanel
                  scopeKey={`${scopeId}:post-deepdive:${focusedPlatform}:${activeReport?.id || 'none'}`}
                  workspaceSection={`${focusedPlatform} Individual Post Deep-Dive`}
                  datasetName={activeReport?.fileName || `${focusedPlatform} Posts`}
                  rows={stats.rows}
                  totalRowsInCsv={rawPlatformStats.rows.length}
                  dateFilterLabel={datePreset}
                  brand={brand}
                  analysisMode="individual"
                  focusedPlatform={focusedPlatform}
                  aiConfig={aiConfig}
                  onUpdateAiConfig={onUpdateAiConfig}
                  onOpenAiSettings={onOpenProviders}
                  extraContext={{
                    selectedPost:
                      selectedMetricsRow ||
                      (postTitle ? { postTitle, postFormat, postCaption, postNotes } : null),
                  }}
                />
              )}
            </div>
          )}

          {/* SECTION 3: COMPETITOR INTELLIGENCE */}
          {singleTab === 'competitors' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                <form
                  onSubmit={handleAnalyzeCompetitor}
                  className="rounded-xl border border-slate-200/90 bg-white/85 backdrop-blur-xl p-6 space-y-4 lg:col-span-5 dark:border-slate-800/90 dark:bg-[#0A101F]/85"
                >
                  <div>
                    <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                      {focusedPlatform} Competitor Intelligence
                    </h3>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      Competitor briefs saved here stay isolated to {focusedPlatform}.
                    </p>
                  </div>

                  {brandCompetitorChips.length > 0 && (
                    <div>
                      <p className="mb-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                        From {brand?.name} Brand Workspace:
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {brandCompetitorChips.map((chip) => (
                          <button
                            key={chip}
                            type="button"
                            onClick={() => setCompetitorName(chip)}
                            className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-cyan-500/40 dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-300"
                          >
                            {chip}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Competitor Name or {focusedPlatform} Handle
                    </label>
                    <input
                      type="text"
                      required
                      value={competitorName}
                      onChange={(e) => setCompetitorName(e.target.value)}
                      placeholder={`e.g., Hydro Flask or @competitor on ${focusedPlatform}`}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-100"
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                        Website URL (Optional)
                      </label>
                      <input
                        type="url"
                        value={competitorWebsiteUrl}
                        onChange={(e) => setCompetitorWebsiteUrl(e.target.value)}
                        placeholder="https://competitor.com"
                        className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                        {focusedPlatform} Profile URL (Optional)
                      </label>
                      <input
                        type="url"
                        value={competitorSocialUrl}
                        onChange={(e) => setCompetitorSocialUrl(e.target.value)}
                        placeholder="https://..."
                        className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-100"
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between rounded-lg border border-slate-200/80 bg-slate-50/70 px-3 py-2 text-xs dark:border-slate-800 dark:bg-[#0D1528]">
                    <span className="font-medium text-slate-700 dark:text-slate-300">
                      Live Public Web Grounding &amp; Citations
                    </span>
                    <button
                      type="button"
                      onClick={() => setCompetitorUseGrounding((v) => !v)}
                      className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold ${
                        competitorUseGrounding
                          ? 'bg-cyan-600 text-white dark:bg-cyan-500 dark:text-slate-950'
                          : 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                      }`}
                    >
                      <Globe className="h-3 w-3" />
                      <span>{competitorUseGrounding ? 'On' : 'Off'}</span>
                    </button>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Observed {focusedPlatform} Patterns / Notes (Optional)
                    </label>
                    <textarea
                      rows={3}
                      value={competitorNotes}
                      onChange={(e) => setCompetitorNotes(e.target.value)}
                      placeholder={`Posting frequency, top video/carousel topics, hook styles...`}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-100"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Upload Competitor CSV (Optional)
                    </label>
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:border-cyan-500/40 dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-200">
                        <Upload className="h-3.5 w-3.5 text-cyan-500" />
                        <span>
                          {competitorCsvByPlatform[focusedPlatform]
                            ? 'Replace Competitor CSV'
                            : 'Upload Competitor CSV'}
                        </span>
                        <input
                          type="file"
                          accept={CSV_FILE_ACCEPT}
                          onChange={async (e) => {
                            const file = e.target.files?.[0];
                            if (!file) return;
                            try {
                              const text = await file.text();
                              const parsed = parseAnalyticsCsv(text);
                              setCompetitorCsvByPlatform((prev) => ({
                                ...prev,
                                [focusedPlatform]: { fileName: file.name, rows: parsed.rows },
                              }));
                              setCompetitorError('');
                            } catch (err) {
                              setCompetitorError(
                                err instanceof Error ? err.message : 'Unable to parse competitor CSV.'
                              );
                            } finally {
                              e.target.value = '';
                            }
                          }}
                          className="sr-only"
                        />
                      </label>
                      {competitorCsvByPlatform[focusedPlatform] && (
                        <button
                          type="button"
                          onClick={() =>
                            setCompetitorCsvByPlatform((prev) => {
                              const next = { ...prev };
                              delete next[focusedPlatform];
                              return next;
                            })
                          }
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] text-slate-500 hover:text-rose-500 dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-400"
                        >
                          <Trash2 className="h-3 w-3" />
                          <span>{competitorCsvByPlatform[focusedPlatform].fileName}</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {(competitorApiError || competitorError) && (
                    <ResilientErrorBanner
                      message={competitorApiError?.message || competitorError}
                      code={competitorApiError?.code}
                      retryAfterSec={competitorApiError?.retryAfterSec}
                      attemptedModels={competitorApiError?.attemptedModels}
                      fallbackCandidates={competitorApiError?.fallbackCandidates}
                      canRetry={competitorApiError?.canRetry ?? true}
                      aiConfig={aiConfig}
                      onRetry={competitorName.trim() ? () => runCompetitorAnalysis() : undefined}
                      onSelectFallback={
                        onUpdateAiConfig && competitorName.trim()
                          ? (cand) => {
                              const nextCfg: AiSelectionConfig = {
                                providerId: cand.providerId,
                                modelId: cand.modelId,
                                fallbackMode: aiConfig?.fallbackMode || 'ask',
                                visionProviderId: aiConfig?.visionProviderId,
                                visionModelId: aiConfig?.visionModelId,
                                imageProviderId: aiConfig?.imageProviderId,
                                imageModelId: aiConfig?.imageModelId,
                              };
                              onUpdateAiConfig(nextCfg);
                              runCompetitorAnalysis(nextCfg);
                            }
                          : undefined
                      }
                      onOpenAiSettings={onOpenProviders}
                    />
                  )}

                  <button
                    type="submit"
                    disabled={isAnalyzingCompetitor || !competitorName.trim()}
                    className="w-full rounded-lg bg-cyan-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-50 dark:bg-cyan-500 dark:text-slate-950"
                  >
                    {isAnalyzingCompetitor
                      ? `Auditing on ${focusedPlatform}...`
                      : `Analyze Competitor on ${focusedPlatform}`}
                  </button>
                </form>

                <div className="space-y-4 lg:col-span-7">
                  {platformCompetitorRecords.length >= 2 && (
                    <div className="overflow-hidden rounded-xl border border-violet-500/30 bg-white/85 backdrop-blur-xl dark:border-violet-400/25 dark:bg-[#0A101F]/85">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
                        <div>
                          <h4 className="font-display text-xs font-semibold text-slate-900 dark:text-slate-100">
                            {focusedPlatform} Side-by-Side Competitor Positioning Matrix ({Math.min(platformCompetitorRecords.length, 4)} compared)
                          </h4>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            Private analytics (follower counts, engagement rates, revenue) are never fabricated without uploaded CSV records.
                          </p>
                        </div>
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-[11px]">
                          <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-[#060A15] dark:text-slate-400">
                            <tr>
                              <th className="px-3 py-2 font-medium">Competitor</th>
                              <th className="px-3 py-2 font-medium">Positioning</th>
                              <th className="px-3 py-2 font-medium">Primary Formats</th>
                              <th className="px-3 py-2 font-medium">Top Creative Gap</th>
                              <th className="px-3 py-2 font-medium whitespace-nowrap">Observed Date / Citations</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                            {platformCompetitorRecords.slice(0, 4).map((rec) => (
                              <tr key={rec.id} className="align-top">
                                <td className="px-3 py-2.5 font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                                  {rec.result.competitorName}
                                </td>
                                <td className="px-3 py-2.5 text-slate-600 dark:text-slate-300 max-w-[200px]">
                                  {rec.result.positioningSummary}
                                </td>
                                <td className="px-3 py-2.5 text-slate-600 dark:text-slate-300">
                                  {(rec.result.contentFormatsUsed || [])
                                    .slice(0, 2)
                                    .map((f) => f.format)
                                    .join(', ') || '—'}
                                </td>
                                <td className="px-3 py-2.5 text-teal-700 dark:text-teal-300 max-w-[180px]">
                                  {rec.result.gapsAndOpportunities?.[0] || '—'}
                                </td>
                                <td className="px-3 py-2.5 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                                  <p className="font-mono text-[10px]">
                                    {(rec.result.retrievedAt || rec.createdAt).slice(0, 10)}
                                  </p>
                                  <p className="text-[10px] text-cyan-700 dark:text-cyan-300">
                                    {rec.result.sources?.length
                                      ? `${rec.result.sources.length} source${rec.result.sources.length === 1 ? '' : 's'}`
                                      : 'Notes/AI'}
                                  </p>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {platformCompetitorRecords.length === 0 ? (
                    <div className="rounded-xl border border-slate-200/90 bg-white/85 backdrop-blur-xl p-10 text-center dark:border-slate-800/90 dark:bg-[#0A101F]/85">
                      <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                        No {focusedPlatform} competitor audits yet
                      </h4>
                      <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                        Enter a competitor handle, website, or social URL on the left to evaluate their {focusedPlatform} formats, cadence, and differentiation gaps.
                      </p>
                    </div>
                  ) : (
                    platformCompetitorRecords.map((rec) => {
                      const c = rec.result;
                      const formatsUsed = Array.isArray(c.contentFormatsUsed)
                        ? c.contentFormatsUsed
                        : [];
                      const topAngles = Array.isArray(c.topPerformingAngles)
                        ? c.topPerformingAngles
                        : [];
                      const gaps = Array.isArray(c.gapsAndOpportunities)
                        ? c.gapsAndOpportunities
                        : [];
                      const playbook = Array.isArray(c.differentiationPlaybook)
                        ? c.differentiationPlaybook
                        : [];
                      const citedSources = Array.isArray(c.sources) ? c.sources : [];
                      const siteHref = c.websiteUrl || rec.websiteUrl;
                      const socialHref = c.socialProfileUrl || rec.socialProfileUrl;

                      return (
                        <div
                          key={rec.id}
                          className="rounded-xl border border-slate-200/90 bg-white/85 backdrop-blur-xl p-6 space-y-4 dark:border-slate-800/90 dark:bg-[#0A101F]/85"
                        >
                          <div className="flex items-start justify-between gap-3 border-b border-slate-200/80 pb-3 dark:border-slate-800">
                            <div>
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-cyan-700 dark:text-cyan-300">
                                  <PlatformIcon platform={c.platform} size={13} />
                                  <span>{c.platform} Competitor Audit</span>
                                </span>
                                <span className="font-mono text-[10px] text-slate-400">
                                  Observed {(c.retrievedAt || rec.createdAt).slice(0, 10)}
                                </span>
                              </div>
                              <h4 className="mt-0.5 font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                                {c.competitorName}
                              </h4>
                              {(siteHref || socialHref) && (
                                <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[11px]">
                                  {siteHref && (
                                    <a
                                      href={siteHref}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 text-cyan-700 hover:underline dark:text-cyan-300"
                                    >
                                      <Globe className="h-3 w-3" />
                                      <span>Website</span>
                                      <ExternalLink className="h-2.5 w-2.5" />
                                    </a>
                                  )}
                                  {socialHref && (
                                    <a
                                      href={socialHref}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 text-cyan-700 hover:underline dark:text-cyan-300"
                                    >
                                      <span>{c.platform} Profile</span>
                                      <ExternalLink className="h-2.5 w-2.5" />
                                    </a>
                                  )}
                                </div>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => onDeleteCompetitorIntel(rec.id)}
                              aria-label="Delete competitor report"
                              className="rounded p-1 text-slate-400 hover:text-rose-500"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>

                          <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                            {c.positioningSummary}
                          </p>

                          {c.observedVsEstimatedNote && (
                            <div className="rounded-lg border border-amber-500/25 bg-amber-50/70 px-3 py-2 text-xs text-amber-900 dark:border-amber-400/25 dark:bg-amber-950/25 dark:text-amber-200">
                              <span className="font-semibold">Observed vs Estimated: </span>
                              {c.observedVsEstimatedNote}
                            </div>
                          )}

                          {citedSources.length > 0 && (
                            <div className="rounded-lg border border-slate-200/80 bg-slate-50/75 p-3 text-xs dark:border-slate-800 dark:bg-[#0D1528]">
                              <p className="font-semibold text-slate-800 dark:text-slate-200">
                                Public Sources &amp; Citations
                              </p>
                              <div className="mt-1.5 flex flex-wrap gap-2">
                                {citedSources.map((src, sIdx) => (
                                  <a
                                    key={`${src.uri}-${sIdx}`}
                                    href={src.uri}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] text-cyan-700 hover:border-cyan-500/50 dark:border-slate-700 dark:bg-[#060A15] dark:text-cyan-300"
                                  >
                                    <span className="max-w-[200px] truncate">
                                      {src.title || src.domain || src.uri}
                                    </span>
                                    {src.publishedDate && (
                                      <span className="text-[10px] text-slate-400">
                                        ({src.publishedDate})
                                      </span>
                                    )}
                                    <ExternalLink className="h-2.5 w-2.5 shrink-0" />
                                  </a>
                                ))}
                              </div>
                            </div>
                          )}

                          {Array.isArray(c.inspectedLinks) && c.inspectedLinks.length > 0 && (
                            <InspectedLinkList
                              links={c.inspectedLinks}
                              heading="Inspected Competitor Links"
                            />
                          )}

                          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 text-xs">
                            <div>
                              <p className="font-semibold text-slate-800 dark:text-slate-200">
                                {focusedPlatform} Formats &amp; Cadence
                              </p>
                              <p className="mt-1 text-slate-600 dark:text-slate-400">
                                {c.postingCadenceAnalysis}
                              </p>
                              <ul className="mt-2 space-y-1 text-slate-700 dark:text-slate-300">
                                {formatsUsed.map((f, i) => (
                                  <li key={i}>
                                    <span className="font-medium text-cyan-700 dark:text-cyan-300">
                                      {f.format}:
                                    </span>{' '}
                                    {f.role}
                                  </li>
                                ))}
                              </ul>
                            </div>

                            <div>
                              <p className="font-semibold text-slate-800 dark:text-slate-200">
                                Top Performing Angles
                              </p>
                              <ul className="mt-1.5 list-disc space-y-1 pl-4 text-slate-700 dark:text-slate-300">
                                {topAngles.map((a, i) => (
                                  <li key={i}>{a}</li>
                                ))}
                              </ul>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 gap-4 border-t border-slate-200/70 pt-3 sm:grid-cols-2 text-xs dark:border-slate-800">
                            <div>
                              <p className="font-semibold text-teal-700 dark:text-teal-300">
                                Gaps &amp; Opportunities
                              </p>
                              <ul className="mt-1.5 list-disc space-y-1 pl-4 text-slate-700 dark:text-slate-300">
                                {gaps.map((g, i) => (
                                  <li key={i}>{g}</li>
                                ))}
                              </ul>
                            </div>
                            <div>
                              <p className="font-semibold text-violet-700 dark:text-violet-300">
                                Differentiation Playbook{brand ? ` for ${brand.name}` : ''}
                              </p>
                              <ul className="mt-1.5 list-disc space-y-1 pl-4 text-slate-700 dark:text-slate-300">
                                {playbook.map((d, i) => (
                                  <li key={i}>{d}</li>
                                ))}
                              </ul>
                            </div>
                          </div>

                          <div className="flex justify-end pt-1">
                            <button
                              type="button"
                              onClick={() =>
                                onOpenPlatformStudio(
                                  focusedPlatform,
                                  `Outperform ${c.competitorName} on ${focusedPlatform}: ${gaps[0] || ''}`
                                )
                              }
                              className="inline-flex items-center gap-1 text-xs font-medium text-cyan-700 hover:underline dark:text-cyan-300"
                            >
                              <span>Turn Gap into {focusedPlatform} Content</span>
                              <ArrowUpRight className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              {(competitorCsvByPlatform[focusedPlatform]?.rows?.length || stats.rows.length > 0) && (
                <CsvAiPromptPanel
                  scopeKey={`${scopeId}:competitor-csv:${focusedPlatform}:${
                    competitorCsvByPlatform[focusedPlatform]?.fileName || activeReport?.id || 'brand'
                  }`}
                  workspaceSection={`${focusedPlatform} Competitor Intelligence`}
                  datasetName={
                    competitorCsvByPlatform[focusedPlatform]?.fileName ||
                    `${activeReport?.fileName || focusedPlatform} (Benchmark)`
                  }
                  rows={competitorCsvByPlatform[focusedPlatform]?.rows || stats.rows}
                  totalRowsInCsv={
                    competitorCsvByPlatform[focusedPlatform]?.rows?.length ??
                    rawPlatformStats.rows.length
                  }
                  dateFilterLabel={
                    competitorCsvByPlatform[focusedPlatform] ? 'Competitor CSV' : datePreset
                  }
                  brand={brand}
                  analysisMode="individual"
                  focusedPlatform={focusedPlatform}
                  aiConfig={aiConfig}
                  onUpdateAiConfig={onUpdateAiConfig}
                  onOpenAiSettings={onOpenProviders}
                />
              )}
            </div>
          )}

          {/* SECTION 4: AUDIENCE INSIGHTS */}
          {singleTab === 'audience' && (
            <div className="space-y-6">
              <div className="rounded-xl border border-slate-200/90 bg-white/85 p-6 space-y-4 dark:border-slate-800/90 dark:bg-[#0A101F]/85">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                      {focusedPlatform} Audience Insights
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      Audience engagement depth, follower conversion efficiency, and target persona context.
                    </p>
                  </div>
                </div>

                {audienceSignals ? (
                  <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                    <div className="rounded-lg border border-slate-200/80 bg-slate-50/75 p-4 dark:border-slate-800 dark:bg-[#0D1528]">
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">Save-to-View Rate</p>
                      <p className="mt-1 font-mono text-xl font-semibold text-cyan-700 dark:text-cyan-300 tabular-nums">
                        {audienceSignals.saveRatePct}%
                      </p>
                    </div>
                    <div className="rounded-lg border border-slate-200/80 bg-slate-50/75 p-4 dark:border-slate-800 dark:bg-[#0D1528]">
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">Share-to-View Rate</p>
                      <p className="mt-1 font-mono text-xl font-semibold text-violet-700 dark:text-violet-300 tabular-nums">
                        {audienceSignals.shareRatePct}%
                      </p>
                    </div>
                    <div className="rounded-lg border border-slate-200/80 bg-slate-50/75 p-4 dark:border-slate-800 dark:bg-[#0D1528]">
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">Comment Ratio</p>
                      <p className="mt-1 font-mono text-xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                        {audienceSignals.commentRatioPct}%
                      </p>
                    </div>
                    <div className="rounded-lg border border-slate-200/80 bg-slate-50/75 p-4 dark:border-slate-800 dark:bg-[#0D1528]">
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Follows per 1k Views
                      </p>
                      <p className="mt-1 font-mono text-xl font-semibold text-teal-600 dark:text-teal-400 tabular-nums">
                        +{audienceSignals.followerConvPer1k}
                      </p>
                    </div>
                  </div>
                ) : (
                  <p className="rounded-lg border border-amber-500/25 bg-amber-50/70 p-4 text-xs text-amber-900 dark:border-amber-400/25 dark:bg-amber-950/25 dark:text-amber-200">
                    Upload a {focusedPlatform} CSV export to measure real save rate, share velocity, and follower conversion per 1,000 views. BLOOM never invents demographic splits (age/gender/city) when they are absent from uploaded CSV columns.
                  </p>
                )}

                {brand && (brand.targetAudience || brand.targetLocations) && (
                  <div className="grid grid-cols-1 gap-4 border-t border-slate-200/80 pt-4 sm:grid-cols-2 text-xs dark:border-slate-800">
                    <div>
                      <p className="font-semibold text-slate-800 dark:text-slate-200">
                        Target Audience ({brand.name})
                      </p>
                      <p className="mt-1 text-slate-600 dark:text-slate-400">
                        {brand.targetAudience || 'Not specified'}
                      </p>
                    </div>
                    <div>
                      <p className="font-semibold text-slate-800 dark:text-slate-200">
                        Target Markets
                      </p>
                      <p className="mt-1 text-slate-600 dark:text-slate-400">
                        {brand.targetLocations || 'Not specified'}
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* SECTION 5: CONTENT PERFORMANCE */}
          {singleTab === 'content' && (
            <div className="space-y-6">
              {stats.totalPosts === 0 ? (
                <div className="rounded-xl border border-slate-200/90 bg-white/85 p-10 text-center text-xs text-slate-500 dark:border-slate-800/90 dark:bg-[#0A101F]/85 dark:text-slate-400">
                  No {focusedPlatform} posts found in the active dataset. Upload a CSV to rank formats and individual posts.
                </div>
              ) : (
                <>
                  {/* Format Breakdown */}
                  <div className="rounded-xl border border-slate-200/90 bg-white/85 p-6 dark:border-slate-800/90 dark:bg-[#0A101F]/85">
                    <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {focusedPlatform} Format Comparison
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      {spec.formatChartExplain}
                    </p>
                    <div className="mt-4 space-y-3">
                      {stats.formatBreakdown.map((item, idx) => {
                        const pct = Math.max(
                          8,
                          Math.round((item.avgEngagementRate / maxFormatEr) * 100)
                        );
                        return (
                          <div key={item.label} className="space-y-1.5">
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-medium text-slate-800 dark:text-slate-200">
                                {item.label}{' '}
                                <span className="text-slate-400 tabular-nums">({item.posts})</span>
                              </span>
                              <span className="font-mono text-slate-700 dark:text-slate-300 tabular-nums">
                                {item.avgEngagementRate}% ER · {item.avgViews.toLocaleString()} avg views
                              </span>
                            </div>
                            <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-[#060A15]">
                              <motion.div
                                key={`fmt-${focusedPlatform}-${item.label}-${stats.totalPosts}`}
                                initial={{ width: 0 }}
                                animate={{ width: `${pct}%` }}
                                transition={{ duration: 0.6, delay: idx * 0.06 }}
                                className="h-full rounded-full bg-gradient-to-r from-cyan-500 to-violet-500"
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Post Table */}
                  <div className="overflow-hidden rounded-xl border border-slate-200/90 bg-white/85 backdrop-blur-xl dark:border-slate-800/90 dark:bg-[#0A101F]/85">
                    <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
                      <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {focusedPlatform} Post Performance Log
                      </h3>
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        Click &ldquo;Deep-Dive&rdquo; on any post
                      </span>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-slate-200 bg-slate-50 font-medium text-slate-500 dark:border-slate-800 dark:bg-[#060A15] dark:text-slate-400">
                          <tr>
                            <th className="px-4 py-3 whitespace-nowrap">Date</th>
                            <th className="px-4 py-3 whitespace-nowrap">Format</th>
                            <th className="px-4 py-3">Post Title</th>
                            <th className="px-4 py-3 text-right whitespace-nowrap">Views</th>
                            <th className="px-4 py-3 text-right whitespace-nowrap">Saves</th>
                            <th className="px-4 py-3 text-right whitespace-nowrap">Eng. Rate</th>
                            <th className="px-4 py-3 text-right whitespace-nowrap">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                          {stats.rows.map((row, idx) => (
                            <tr
                              key={`${row.title}-${idx}`}
                              className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                            >
                              <td className="px-4 py-3 font-mono text-slate-500 dark:text-slate-400 whitespace-nowrap tabular-nums">
                                {row.date}
                              </td>
                              <td className="px-4 py-3 text-slate-700 dark:text-slate-300 whitespace-nowrap">
                                {row.format}
                              </td>
                              <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100">
                                {row.title}
                              </td>
                              <td className="px-4 py-3 text-right font-mono text-slate-700 dark:text-slate-300 tabular-nums">
                                {row.views.toLocaleString()}
                              </td>
                              <td className="px-4 py-3 text-right font-mono text-slate-700 dark:text-slate-300 tabular-nums">
                                {row.saves.toLocaleString()}
                              </td>
                              <td className="px-4 py-3 text-right font-mono font-semibold text-cyan-700 dark:text-cyan-400 tabular-nums">
                                {row.engagementRate}%
                              </td>
                              <td className="px-4 py-3 text-right whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => launchRowDeepDive(row)}
                                  className="rounded-md border border-cyan-500/40 bg-cyan-50/70 px-2.5 py-1 text-[11px] font-medium text-cyan-800 hover:bg-cyan-100 dark:bg-cyan-500/12 dark:text-cyan-300 dark:hover:bg-cyan-500/20"
                                >
                                  Deep-Dive
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          {/* SECTION 6: RECOMMENDATIONS */}
          {singleTab === 'recommendations' && (
            <div className="space-y-6">
              <div className="rounded-xl border border-slate-200/90 bg-white/85 backdrop-blur-xl p-6 space-y-4 dark:border-slate-800/90 dark:bg-[#0A101F]/85">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                      {focusedPlatform} Strategic Recommendations
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      {spec.studioGuidance}
                    </p>
                  </div>
                  {stats.rows.length > 0 && (
                    <button
                      type="button"
                      disabled={isLoadingPlatformAi}
                      onClick={() => runPlatformDiagnosis()}
                      className="rounded-lg bg-cyan-600 px-4 py-2 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-50 dark:bg-cyan-500 dark:text-slate-950 whitespace-nowrap"
                    >
                      {isLoadingPlatformAi
                        ? `Analyzing ${focusedPlatform}...`
                        : `Generate AI Diagnosis`}
                    </button>
                  )}
                </div>

                {(platformAiApiError || platformAiError) && (
                  <ResilientErrorBanner
                    message={platformAiApiError?.message || platformAiError}
                    code={platformAiApiError?.code}
                    retryAfterSec={platformAiApiError?.retryAfterSec}
                    attemptedModels={platformAiApiError?.attemptedModels}
                    fallbackCandidates={platformAiApiError?.fallbackCandidates}
                    canRetry={platformAiApiError?.canRetry ?? true}
                    aiConfig={aiConfig}
                    onRetry={stats.rows.length > 0 ? () => runPlatformDiagnosis() : undefined}
                    onSelectFallback={
                      onUpdateAiConfig && stats.rows.length > 0
                        ? (cand) => {
                            const nextCfg: AiSelectionConfig = {
                              providerId: cand.providerId,
                              modelId: cand.modelId,
                              fallbackMode: aiConfig?.fallbackMode || 'ask',
                              visionProviderId: aiConfig?.visionProviderId,
                              visionModelId: aiConfig?.visionModelId,
                              imageProviderId: aiConfig?.imageProviderId,
                              imageModelId: aiConfig?.imageModelId,
                            };
                            onUpdateAiConfig(nextCfg);
                            runPlatformDiagnosis(nextCfg);
                          }
                        : undefined
                    }
                    onOpenAiSettings={onOpenProviders}
                  />
                )}

                {currentAiDiagnosis ? (
                  <div className="grid grid-cols-1 gap-5 border-t border-slate-200/80 pt-5 md:grid-cols-2 dark:border-slate-800">
                    <div>
                      <p className="text-xs font-semibold text-cyan-700 dark:text-cyan-300">
                        Verified {focusedPlatform} Findings
                      </p>
                      <ul className="mt-2 list-disc space-y-1.5 pl-4 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                        {currentAiDiagnosis.verifiedFindings.map((item, i) => (
                          <li key={i}>{item}</li>
                        ))}
                      </ul>
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-violet-700 dark:text-violet-300">
                        AI Recommendations &amp; Next Actions
                      </p>
                      <ul className="mt-2 list-disc space-y-1.5 pl-4 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                        {[
                          ...currentAiDiagnosis.nextActions,
                          ...currentAiDiagnosis.aiEstimates,
                        ].map((item, i) => (
                          <li key={i}>{item}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 text-xs text-slate-600 dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-300">
                    {stats.rows.length > 0
                      ? `Click "Generate AI Diagnosis" above to turn your ${stats.rows.length} ${focusedPlatform} CSV rows into prioritized recommendations and hypotheses.`
                      : `Upload a ${focusedPlatform} CSV dataset for data-grounded AI recommendations, or jump directly into Content Studio or AI Co-Pilot using ${focusedPlatform} best practices below.`}
                  </div>
                )}

                <div className="flex flex-wrap gap-2 border-t border-slate-200/80 pt-4 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => onOpenPlatformStudio(focusedPlatform)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-600 px-4 py-2 text-xs font-semibold text-white hover:bg-cyan-500 dark:bg-cyan-500 dark:text-slate-950"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>Draft {focusedPlatform} Content in Studio</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onOpenPlatformCoPilot(focusedPlatform, 'individual', [focusedPlatform])
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:border-cyan-500/40 dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-200"
                  >
                    <MessageSquare className="h-3.5 w-3.5 text-cyan-500" />
                    <span>Brainstorm {focusedPlatform} Strategy in Co-Pilot</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
