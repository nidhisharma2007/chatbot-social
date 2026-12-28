import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  AlertTriangle,
  Award,
  BarChart3,
  Check,
  Columns3,
  FileSpreadsheet,
  Filter,
  GitCompare,
  Layers,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Trash2,
  TrendingUp,
  Upload,
  X,
} from 'lucide-react';
import {
  AiSelectionConfig,
  ALL_PLATFORMS,
  AnalyticsAiInsights,
  AnalyticsColumnMapping,
  AnalyticsDatasetFile,
  AnalyticsLabWorkspaceState,
  AnalyticsReport,
  AnalyticsRow,
  BrandProfile,
  DatasetColumnKey,
  FallbackCandidate,
  SocialPlatform,
} from '../types/bloom';
import {
  computeCrossPlatformDatasetComparison,
  computeSinglePlatformDatasetStats,
  DATASET_COLUMN_LABELS,
  inspectCsvHeaders,
  matchesAnalyticsPlatform,
  mergeAnalyticsDatasets,
  normalizeCanonicalPlatform,
  parseAnalyticsCsvAsync,
  summarizeAnalyticsRows,
  summarizeDataQualityFromRows,
} from '../utils/csvAnalytics';
import { BloomCore } from './BloomCore';
import { getPlatformHex, PlatformIcon } from './PlatformIcon';
import { SafeApiError, safeFetchJson } from '../utils/safeApi';
import { CsvAiPromptPanel } from './CsvAiPromptPanel';
import { ResilientErrorBanner } from './ResilientErrorBanner';
import { CSV_FILE_ACCEPT } from '../utils/fileHelpers';

interface AnalyticsViewProps {
  brand: BrandProfile | null;
  scopeId: string;
  aiConfig?: AiSelectionConfig;
  onUpdateAiConfig?: (next: AiSelectionConfig) => void;
  onOpenProviders?: () => void;
  reports: AnalyticsReport[];
  labState?: AnalyticsLabWorkspaceState;
  onUpdateLabState?: (next: AnalyticsLabWorkspaceState) => void;
  onAddReport: (report: AnalyticsReport) => void;
  onUpdateReport?: (report: AnalyticsReport) => void;
  onDeleteReport: (id: string) => void;
  onInspectPlatform?: (platform: SocialPlatform) => void;
}

type ChartMetric = 'views' | 'reach' | 'impressions' | 'engagementRate' | 'saves' | 'shares' | 'likes';
type ChartType = 'trajectory' | 'scatter' | 'share';
type DatasetScopeMode = 'all' | 'single' | 'compare';
type CrossBarMetric =
  | 'avgEngagementRate'
  | 'totalInteractions'
  | 'avgInteractionsPerPost'
  | 'totalLikes'
  | 'totalShares'
  | 'totalSaves'
  | 'totalFollowerGain';
type CrossTimelineMetric = 'engagementRate' | 'interactions' | 'followerGain';

interface PendingCsvMappingTask {
  fileId: string;
  fileName: string;
  sizeBytes: number;
  csvText: string;
  headers: string[];
  previewRows: string[][];
  totalDataRows: number;
  mapping: AnalyticsColumnMapping;
  assignedPlatform: SocialPlatform | '';
  platformConfidence?: AnalyticsDatasetFile['platformConfidence'];
  platformIdentificationNote?: string;
  replaceReportFileId?: string;
}

const METRIC_LABELS: Record<ChartMetric, { label: string; suffix: string }> = {
  views: { label: 'Views', suffix: '' },
  reach: { label: 'Reach', suffix: '' },
  impressions: { label: 'Impressions', suffix: '' },
  engagementRate: { label: 'Engagement Rate', suffix: '%' },
  likes: { label: 'Likes', suffix: '' },
  saves: { label: 'Saves', suffix: '' },
  shares: { label: 'Shares', suffix: '' },
};

const CROSS_BAR_METRICS: { id: CrossBarMetric; label: string; suffix: string }[] = [
  { id: 'avgEngagementRate', label: 'Avg Engagement %', suffix: '%' },
  { id: 'totalInteractions', label: 'Total Interactions', suffix: '' },
  { id: 'avgInteractionsPerPost', label: 'Interactions / Post', suffix: '' },
  { id: 'totalLikes', label: 'Likes', suffix: '' },
  { id: 'totalShares', label: 'Shares', suffix: '' },
  { id: 'totalSaves', label: 'Saves', suffix: '' },
  { id: 'totalFollowerGain', label: 'Follower Growth', suffix: '' },
];

const SERIES_COLORS = ['#22D3EE', '#A78BFA', '#2DD4BF', '#38BDF8', '#818CF8', '#34D399'];

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const AnimatedNumber: React.FC<{ value: number; decimals?: number; suffix?: string }> = ({
  value,
  decimals = 0,
  suffix = '',
}) => {
  const prefersReduced = useReducedMotion();
  const [display, setDisplay] = useState<number>(prefersReduced ? value : 0);

  useEffect(() => {
    if (prefersReduced) {
      setDisplay(value);
      return;
    }
    let rafId = 0;
    const duration = 560;
    const startTime = performance.now();

    const step = (now: number) => {
      const elapsed = now - startTime;
      const t = Math.min(1, elapsed / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplay(value * eased);
      if (t < 1) {
        rafId = window.requestAnimationFrame(step);
      } else {
        setDisplay(value);
      }
    };

    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, [value, prefersReduced]);

  const formatted =
    decimals > 0
      ? display.toFixed(decimals)
      : Math.round(display).toLocaleString();

  return (
    <>
      {formatted}
      {suffix}
    </>
  );
};

function getRowCanonicalPlatforms(row: AnalyticsRow): SocialPlatform | null {
  return normalizeCanonicalPlatform(row.platform);
}

function getFileCanonicalPlatforms(
  file: AnalyticsDatasetFile,
  reportRows: AnalyticsRow[],
  singleFileFallback: boolean
): SocialPlatform[] {
  if (file.assignedPlatform && (ALL_PLATFORMS as readonly string[]).includes(file.assignedPlatform)) {
    return [file.assignedPlatform as SocialPlatform];
  }
  const fromMeta = (file.platforms || [])
    .map((p) => normalizeCanonicalPlatform(p))
    .filter((p): p is SocialPlatform => p !== null);
  if (fromMeta.length > 0) {
    return Array.from(new Set(fromMeta));
  }
  const fileRows = singleFileFallback
    ? reportRows
    : reportRows.filter((r) => r.sourceFileId === file.id);
  const fromRows = fileRows
    .map(getRowCanonicalPlatforms)
    .filter((p): p is SocialPlatform => p !== null);
  return Array.from(new Set(fromRows));
}

export const AnalyticsView: React.FC<AnalyticsViewProps> = ({
  brand,
  scopeId,
  aiConfig,
  onUpdateAiConfig,
  onOpenProviders,
  reports,
  labState,
  onUpdateLabState,
  onAddReport,
  onUpdateReport,
  onDeleteReport,
  onInspectPlatform,
}) => {
  const [selectedId, setSelectedId] = useState<string>(
    labState?.selectedReportId || reports[0]?.id || ''
  );
  const [scopeMode, setScopeMode] = useState<DatasetScopeMode>('all');
  const [selectedFileId, setSelectedFileId] = useState<string>('');
  const [excludedFileIds, setExcludedFileIds] = useState<string[]>(
    labState?.excludedFileIds || []
  );

  // Platform selection workspace controls ("Select Platforms to Analyze")
  const [appliedPlatforms, setAppliedPlatforms] = useState<SocialPlatform[]>(
    labState?.selectedPlatforms || []
  );
  const [draftPlatforms, setDraftPlatforms] = useState<SocialPlatform[]>(
    labState?.selectedPlatforms || []
  );
  const [activePlatformFilter, setActivePlatformFilter] = useState<'ALL' | SocialPlatform>(
    labState?.activePlatformFilter || 'ALL'
  );
  const [selectionClearedByUser, setSelectionClearedByUser] = useState<boolean>(false);
  const [showAllFilesOverride, setShowAllFilesOverride] = useState<boolean>(false);

  const [compareLeftKey, setCompareLeftKey] = useState<string>('');
  const [compareRightKey, setCompareRightKey] = useState<string>('');

  const [sortBy, setSortBy] = useState<'engagementRate' | 'views' | 'saves' | 'shares'>(
    'engagementRate'
  );
  const [chartType, setChartType] = useState<ChartType>('trajectory');
  const [chartMetric, setChartMetric] = useState<ChartMetric>('views');
  const [crossBarMetric, setCrossBarMetric] = useState<CrossBarMetric>('avgEngagementRate');
  const [crossTimelineMetric, setCrossTimelineMetric] =
    useState<CrossTimelineMetric>('engagementRate');
  const [breakdownMode, setBreakdownMode] = useState<'format' | 'platform'>('platform');
  const [tableFilter, setTableFilter] = useState<string>('All');
  const [datePreset, setDatePreset] = useState<'all' | '7d' | '14d' | '30d' | '90d'>(
    labState?.datePreset || 'all'
  );
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [hoveredScatterIdx, setHoveredScatterIdx] = useState<number | null>(null);
  const [hoveredSliceIdx, setHoveredSliceIdx] = useState<number | null>(null);
  const [hoveredCrossDateIdx, setHoveredCrossDateIdx] = useState<number | null>(null);
  const [activePhaseIdx, setActivePhaseIdx] = useState<number>(0);

  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [playIndex, setPlayIndex] = useState<number | null>(null);

  const [goal, setGoal] = useState('Engagement, Saves & Sustainable Follower Growth');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isRefreshingAi, setIsRefreshingAi] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [aiWarning, setAiWarning] = useState('');
  const [aiWarningError, setAiWarningError] = useState<SafeApiError | null>(null);

  // Column mapping modal & raw CSV cache per fileId
  const rawCsvCacheRef = useRef<Record<string, string>>({});
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const [replacingFileId, setReplacingFileId] = useState<string | null>(null);
  const [pendingMappingQueue, setPendingMappingQueue] = useState<PendingCsvMappingTask[]>([]);
  const [mappingAppendMode, setMappingAppendMode] = useState<boolean>(false);
  const [readyParsedBatch, setReadyParsedBatch] = useState<
    { file: AnalyticsDatasetFile; rows: AnalyticsRow[] }[]
  >([]);

  const rawReport = reports.find((r) => r.id === selectedId) || reports[0] || null;

  // Persist Analytics Lab selections cleanly per scopeId (isolated from Platform Intelligence)
  const persistLabState = (patch: Partial<AnalyticsLabWorkspaceState>) => {
    if (!onUpdateLabState) return;
    onUpdateLabState({
      selectedReportId: patch.selectedReportId ?? (rawReport?.id || selectedId || ''),
      selectedPlatforms: patch.selectedPlatforms ?? appliedPlatforms,
      activePlatformFilter: patch.activePlatformFilter ?? activePlatformFilter,
      excludedFileIds: patch.excludedFileIds ?? excludedFileIds,
      datePreset: patch.datePreset ?? datePreset,
    });
  };

  // Normalize files list for legacy single-file reports too
  const reportFiles: AnalyticsDatasetFile[] = useMemo(() => {
    if (!rawReport) return [];
    if (rawReport.files && rawReport.files.length > 0) return rawReport.files;
    const rawPlatforms = Array.from(
      new Set(
        rawReport.rows
          .map((r) => normalizeCanonicalPlatform(r.platform) || r.platform)
          .filter((p) => Boolean(p) && p !== 'General' && p !== 'Unassigned')
      )
    );
    const validDates = rawReport.rows
      .map((r) => ({ d: r.date, ts: Date.parse(r.date) }))
      .filter((x) => Number.isFinite(x.ts) && /^\d{4}-\d{2}-\d{2}$/.test(x.d))
      .sort((a, b) => a.ts - b.ts);
    const singleAssigned =
      rawPlatforms.length === 1 ? normalizeCanonicalPlatform(rawPlatforms[0]) || '' : '';
    return [
      {
        id: `legacy-${rawReport.id}`,
        fileName: rawReport.fileName,
        sizeBytes: 0,
        uploadedAt: rawReport.createdAt,
        rowCount: rawReport.rows.length,
        duplicatesRemoved: rawReport.duplicatesRemoved || 0,
        dateWindow:
          validDates.length > 0
            ? { earliest: validDates[0].d, latest: validDates[validDates.length - 1].d }
            : null,
        platforms: rawPlatforms,
        assignedPlatform: singleAssigned,
        platformConfidence: singleAssigned ? 'verified_column' : 'unidentified',
        headers: [],
        columnMapping: {},
        presentMetrics: rawReport.presentMetrics || {},
        warnings: rawReport.warnings || [],
      },
    ];
  }, [rawReport]);

  // All canonical platforms represented anywhere across uploaded datasets in the active report
  const uploadedPlatforms = useMemo(() => {
    if (!rawReport) return [];
    const set = new Set<SocialPlatform>();
    const isSingleLegacy = reportFiles.length === 1 && !rawReport.files?.length;
    for (const f of reportFiles) {
      for (const p of getFileCanonicalPlatforms(f, rawReport.rows, isSingleLegacy)) {
        set.add(p);
      }
    }
    for (const r of rawReport.rows) {
      const p = normalizeCanonicalPlatform(r.platform);
      if (p) set.add(p);
    }
    return ALL_PLATFORMS.filter((p) => set.has(p));
  }, [rawReport, reportFiles]);

  // Row count breakdown across all 10 platforms for display in Select Platforms cards
  const uploadedCountsByPlatform = useMemo(() => {
    const counts: Partial<Record<SocialPlatform, { rows: number; files: number }>> = {};
    if (!rawReport) return counts;
    const isSingleLegacy = reportFiles.length === 1 && !rawReport.files?.length;
    for (const p of ALL_PLATFORMS) {
      const matchingRows = rawReport.rows.filter((r) => matchesAnalyticsPlatform(r.platform, p));
      const matchingFiles = reportFiles.filter((f) =>
        getFileCanonicalPlatforms(f, rawReport.rows, isSingleLegacy).includes(p)
      );
      if (matchingRows.length > 0 || matchingFiles.length > 0) {
        counts[p] = { rows: matchingRows.length, files: matchingFiles.length };
      }
    }
    return counts;
  }, [rawReport, reportFiles]);

  // Auto-seed platform selection ONLY on initial load if user hasn't locked/cleared selection yet
  useEffect(() => {
    if (
      !selectionClearedByUser &&
      appliedPlatforms.length === 0 &&
      uploadedPlatforms.length > 0
    ) {
      setAppliedPlatforms(uploadedPlatforms);
      setDraftPlatforms(uploadedPlatforms);
      persistLabState({ selectedPlatforms: uploadedPlatforms });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uploadedPlatforms]);

  // Keep selectedFileId valid
  useEffect(() => {
    if (reportFiles.length === 0) {
      setSelectedFileId('');
      if (scopeMode === 'single') setScopeMode('all');
      return;
    }
    if (!selectedFileId || !reportFiles.some((f) => f.id === selectedFileId)) {
      setSelectedFileId(reportFiles[0].id);
    }
  }, [reportFiles, selectedFileId, scopeMode]);

  // Platforms included in current Analytics Lab selection (after "Select Platforms to Analyze")
  const selectedScopePlatforms = useMemo(() => {
    return ALL_PLATFORMS.filter((p) => appliedPlatforms.includes(p));
  }, [appliedPlatforms]);

  // Active filterable platforms available in the Platform Filter Bar
  const filterBarPlatforms = useMemo(() => {
    if (selectedScopePlatforms.length > 0) {
      return selectedScopePlatforms;
    }
    return [];
  }, [selectedScopePlatforms]);

  // Ensure activePlatformFilter stays valid if selection narrows
  useEffect(() => {
    if (
      activePlatformFilter !== 'ALL' &&
      !selectedScopePlatforms.includes(activePlatformFilter)
    ) {
      setActivePlatformFilter('ALL');
      persistLabState({ activePlatformFilter: 'ALL' });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedScopePlatforms]);

  // Final active platforms controlling datasets, KPIs, charts, rankings & Ask BLOOM AI
  const effectivePlatforms: SocialPlatform[] = useMemo(() => {
    if (activePlatformFilter !== 'ALL') {
      return [activePlatformFilter];
    }
    return selectedScopePlatforms;
  }, [activePlatformFilter, selectedScopePlatforms]);

  // Files displayed inside Dataset Manager (strictly honors active platform selection/filter, while always keeping unidentified files visible so users can assign them!)
  const visibleDatasetFiles = useMemo(() => {
    if (!rawReport) return [];
    if (showAllFilesOverride || effectivePlatforms.length === 0) return reportFiles;
    const isSingleLegacy = reportFiles.length === 1 && !rawReport.files?.length;
    return reportFiles.filter((f) => {
      const filePlats = getFileCanonicalPlatforms(f, rawReport.rows, isSingleLegacy);
      if (filePlats.length === 0) return true; // Keep unidentified files visible so user can assign platform
      return filePlats.some((p) => effectivePlatforms.includes(p));
    });
  }, [rawReport, reportFiles, effectivePlatforms, showAllFilesOverride]);

  const hiddenFilesCount = reportFiles.length - visibleDatasetFiles.length;

  // Build comparable slices for Compare Datasets mode
  const comparisonOptions = useMemo(() => {
    const opts: { key: string; label: string; rows: AnalyticsRow[] }[] = [];
    if (rawReport) {
      for (const f of reportFiles) {
        const fRows =
          reportFiles.length === 1 && !rawReport.files?.length
            ? rawReport.rows
            : rawReport.rows.filter((r) => r.sourceFileId === f.id);
        opts.push({
          key: `file:${f.id}`,
          label: `File: ${f.fileName} (${fRows.length})`,
          rows: fRows,
        });
      }

      const dated = rawReport.rows
        .map((r) => ({ r, ts: Date.parse(r.date) }))
        .filter((d) => Number.isFinite(d.ts) && /^\d{4}-\d{2}-\d{2}$/.test(d.r.date));
      if (dated.length >= 2) {
        const maxTs = Math.max(...dated.map((d) => d.ts));
        const minTs = Math.min(...dated.map((d) => d.ts));
        if ((maxTs - minTs) / 86400000 >= 14) {
          const c30 = maxTs - 30 * 86400000;
          const c60 = maxTs - 60 * 86400000;
          const last30 = dated.filter((d) => d.ts > c30).map((d) => d.r);
          const prev30 = dated.filter((d) => d.ts > c60 && d.ts <= c30).map((d) => d.r);
          if (last30.length > 0 && prev30.length > 0) {
            opts.push({ key: 'period:last30', label: `Last 30 Days (${last30.length})`, rows: last30 });
            opts.push({ key: 'period:prev30', label: `Previous 30 Days (${prev30.length})`, rows: prev30 });
          }
        }
      }
    }
    for (const rep of reports) {
      if (!rawReport || rep.id !== rawReport.id) {
        opts.push({
          key: `rep:${rep.id}`,
          label: `Report: ${rep.fileName} (${rep.rows.length})`,
          rows: rep.rows,
        });
      }
    }
    return opts;
  }, [rawReport, reportFiles, reports]);

  useEffect(() => {
    if (comparisonOptions.length >= 2) {
      if (!compareLeftKey || !comparisonOptions.some((o) => o.key === compareLeftKey)) {
        setCompareLeftKey(comparisonOptions[0].key);
      }
      if (!compareRightKey || !comparisonOptions.some((o) => o.key === compareRightKey)) {
        setCompareRightKey(comparisonOptions[1].key);
      }
    }
  }, [comparisonOptions, compareLeftKey, compareRightKey]);

  // Strictly Scoped Rows applying: File Scope + Excluded Files + Effective Platform Selection/Filter + Date Preset
  const scopedBaseData = useMemo(() => {
    if (!rawReport) return { rows: [] as AnalyticsRow[], files: [] as AnalyticsDatasetFile[] };

    let rows = rawReport.rows;
    let activeFiles = reportFiles;

    if (scopeMode === 'single' && selectedFileId && rawReport.files?.length) {
      rows = rows.filter((r) => r.sourceFileId === selectedFileId);
      activeFiles = activeFiles.filter((f) => f.id === selectedFileId);
    } else if (scopeMode === 'all' && excludedFileIds.length > 0 && rawReport.files?.length) {
      rows = rows.filter((r) => !r.sourceFileId || !excludedFileIds.includes(r.sourceFileId));
      activeFiles = activeFiles.filter((f) => !excludedFileIds.includes(f.id));
    }

    // Enforce effectivePlatforms strictly!
    if (effectivePlatforms.length === 0) {
      rows = [];
      activeFiles = [];
    } else {
      const isSingleLegacy = reportFiles.length === 1 && !rawReport.files?.length;
      activeFiles = activeFiles.filter((f) => {
        const plats = getFileCanonicalPlatforms(f, rawReport.rows, isSingleLegacy);
        return plats.some((p) => effectivePlatforms.includes(p));
      });
      rows = rows.filter((r) =>
        effectivePlatforms.some((plat) => matchesAnalyticsPlatform(r.platform, plat))
      );
    }

    if (datePreset !== 'all') {
      const timestamps = rows.map((r) => Date.parse(r.date)).filter(Number.isFinite);
      if (timestamps.length > 0) {
        const maxTs = Math.max(...timestamps);
        const days =
          datePreset === '7d' ? 7 : datePreset === '14d' ? 14 : datePreset === '30d' ? 30 : 90;
        const cutoff = maxTs - days * 86400 * 1000;
        rows = rows.filter((r) => {
          const ts = Date.parse(r.date);
          return !Number.isFinite(ts) || ts >= cutoff;
        });
      }
    }

    return { rows, files: activeFiles };
  }, [rawReport, reportFiles, scopeMode, selectedFileId, excludedFileIds, effectivePlatforms, datePreset]);

  const activeReport = useMemo(() => {
    if (!rawReport) return null;
    const recomputed = summarizeAnalyticsRows(scopedBaseData.rows);
    const activeFileObj =
      scopeMode === 'single' ? reportFiles.find((f) => f.id === selectedFileId) : null;

    return {
      ...rawReport,
      fileName: activeFileObj
        ? activeFileObj.fileName
        : effectivePlatforms.length === 1
        ? `${effectivePlatforms[0]} Dataset`
        : rawReport.fileName,
      rows: scopedBaseData.rows,
      summary: recomputed.summary,
      platformBreakdown: recomputed.platformBreakdown,
      formatBreakdown: recomputed.formatBreakdown,
    };
  }, [rawReport, scopedBaseData.rows, scopeMode, selectedFileId, reportFiles, effectivePlatforms]);

  // Single-Platform exact analytical model (when effectivePlatforms.length === 1)
  const singlePlatformStats = useMemo(() => {
    if (effectivePlatforms.length !== 1) return null;
    return computeSinglePlatformDatasetStats(
      scopedBaseData.rows,
      effectivePlatforms[0],
      scopedBaseData.files
    );
  }, [effectivePlatforms, scopedBaseData]);

  // Cross-Platform exact comparison model (when effectivePlatforms.length >= 2)
  const crossPlatformComparison = useMemo(() => {
    if (effectivePlatforms.length < 2) return null;
    return computeCrossPlatformDatasetComparison(
      scopedBaseData.rows,
      effectivePlatforms,
      scopedBaseData.files
    );
  }, [effectivePlatforms, scopedBaseData]);

  // Keep single-platform chart metric valid based on available columns
  const availableSingleChartMetrics: ChartMetric[] = useMemo(() => {
    if (!singlePlatformStats) {
      return ['views', 'engagementRate', 'saves', 'shares'];
    }
    const a = singlePlatformStats.availability;
    const list: ChartMetric[] = [];
    if (a.hasViews) list.push('views');
    if (a.hasReach) list.push('reach');
    if (a.hasImpressions) list.push('impressions');
    if (a.engagementCalculable) list.push('engagementRate');
    if (a.hasLikes) list.push('likes');
    if (a.hasSaves) list.push('saves');
    if (a.hasShares) list.push('shares');
    return list.length > 0 ? list : ['views'];
  }, [singlePlatformStats]);

  useEffect(() => {
    if (!availableSingleChartMetrics.includes(chartMetric)) {
      setChartMetric(availableSingleChartMetrics[0]);
    }
  }, [availableSingleChartMetrics, chartMetric]);

  const compareLeft = comparisonOptions.find((o) => o.key === compareLeftKey) || null;
  const compareRight = comparisonOptions.find((o) => o.key === compareRightKey) || null;
  const compareLeftStats = useMemo(
    () => (compareLeft ? summarizeAnalyticsRows(compareLeft.rows) : null),
    [compareLeft]
  );
  const compareRightStats = useMemo(
    () => (compareRight ? summarizeAnalyticsRows(compareRight.rows) : null),
    [compareRight]
  );

  const timelineRows = useMemo(() => {
    if (!activeReport) return [];
    return activeReport.rows.slice(-28);
  }, [activeReport]);

  useEffect(() => {
    if (!isPlaying || timelineRows.length === 0) return;
    const timer = window.setInterval(() => {
      setPlayIndex((prev) => {
        if (prev === null) return 0;
        if (prev >= timelineRows.length - 1) {
          setIsPlaying(false);
          return timelineRows.length - 1;
        }
        return prev + 1;
      });
    }, 650);
    return () => window.clearInterval(timer);
  }, [isPlaying, timelineRows.length]);

  const activePlatformCountWithData = useMemo(() => {
    if (!crossPlatformComparison) return 0;
    return crossPlatformComparison.perPlatform.filter((p) => p.totalPosts > 0).length;
  }, [crossPlatformComparison]);

  const hasUnidentifiedFiles = useMemo(() => {
    if (!rawReport) return false;
    const isSingleLegacy = reportFiles.length === 1 && !rawReport.files?.length;
    return reportFiles.some(
      (f) => getFileCanonicalPlatforms(f, rawReport.rows, isSingleLegacy).length === 0
    );
  }, [rawReport, reportFiles]);

  const activeScopeQuality = useMemo(() => {
    if (!rawReport) return null;
    return summarizeDataQualityFromRows(scopedBaseData.rows, rawReport.dataQuality);
  }, [rawReport, scopedBaseData.rows]);

  const finalizeMergedReport = async (
    items: { file: AnalyticsDatasetFile; rows: AnalyticsRow[] }[],
    options?: { targetExistingReport?: AnalyticsReport | null; preserveSelection?: boolean }
  ) => {
    setIsAnalyzing(true);
    setErrorMsg('');
    setAiWarning('');

    try {
      const merged = mergeAnalyticsDatasets(items);
      if (merged.rows.length === 0) {
        throw new Error('No valid data rows remained after parsing the uploaded CSV files.');
      }

      // Collect canonical platforms from merged files/rows
      const detectedPlats = new Set<SocialPlatform>();
      for (const f of merged.files) {
        if (f.assignedPlatform && (ALL_PLATFORMS as readonly string[]).includes(f.assignedPlatform)) {
          detectedPlats.add(f.assignedPlatform as SocialPlatform);
        }
        for (const p of f.platforms || []) {
          const c = normalizeCanonicalPlatform(p);
          if (c) detectedPlats.add(c);
        }
      }
      for (const r of merged.rows) {
        const c = normalizeCanonicalPlatform(r.platform);
        if (c) detectedPlats.add(c);
      }
      const detectedPlatList = ALL_PLATFORMS.filter((p) => detectedPlats.has(p));

      const datasetMap: Record<string, string> = {};
      for (const f of merged.files) {
        datasetMap[f.fileName] =
          f.assignedPlatform || (f.platforms.length > 0 ? f.platforms.join(', ') : 'Unidentified');
      }

      let aiData: AnalyticsAiInsights = {
        verifiedFindings: [
          `Parsed ${merged.summary.totalPosts} rows across ${merged.files.length} file(s) (${merged.duplicatesRemoved} duplicate rows removed).`,
        ],
        aiEstimates: [
          'Ask BLOOM a question below or refresh AI insights for strategic forecasts grounded in your selected platforms.',
        ],
        contentRankingsSummary: `Top post: ${merged.summary.bestPostTitle} (${merged.summary.topFormat}).`,
        audienceAndFormatPatterns: `Highest engagement format: ${merged.summary.topFormat}.`,
        nextActions: ['Inspect platform metrics or ask BLOOM about your selected platform datasets below.'],
        roadmapPhases: [],
      };

      try {
        aiData = await safeFetchJson<AnalyticsAiInsights>(
          '/api/bloom/analyze-data',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              summary: merged.summary,
              platformBreakdown: merged.platformBreakdown,
              formatBreakdown: merged.formatBreakdown,
              sampleRows: merged.rows.slice(0, 60),
              goal,
              analysisMode: detectedPlatList.length === 1 ? 'individual' : 'cross',
              focusedPlatform: detectedPlatList.length === 1 ? detectedPlatList[0] : '',
              selectedPlatforms: detectedPlatList,
              datasetToPlatformMapping: datasetMap,
              dataQuality: merged.dataQuality,
              brand,
              aiConfig,
            }),
          },
          'Analytics AI interpretation unavailable.'
        );
      } catch (aiErr) {
        const apiErr = aiErr instanceof SafeApiError ? aiErr : null;
        setAiWarningError(apiErr);
        setAiWarning(
          aiErr instanceof Error
            ? `Dataset parsed & merged cleanly, but AI summary encountered an error: ${aiErr.message}`
            : 'Dataset parsed & merged cleanly, but AI summary could not complete.'
        );
      }

      if (options?.targetExistingReport && onUpdateReport) {
        const updated: AnalyticsReport = {
          ...options.targetExistingReport,
          fileName: merged.combinedName,
          files: merged.files,
          duplicatesRemoved: merged.duplicatesRemoved,
          presentMetrics: merged.presentMetrics,
          warnings: merged.warnings,
          dataQuality: merged.dataQuality,
          summary: merged.summary,
          platformBreakdown: merged.platformBreakdown,
          formatBreakdown: merged.formatBreakdown,
          rows: merged.rows,
          aiInsights: aiData,
        };
        onUpdateReport(updated);
        setSelectedId(updated.id);

        if (!options.preserveSelection && detectedPlatList.length > 0) {
          const nextApplied = Array.from(new Set([...appliedPlatforms, ...detectedPlatList]));
          setAppliedPlatforms(nextApplied);
          setDraftPlatforms(nextApplied);
          setSelectionClearedByUser(false);
          persistLabState({ selectedReportId: updated.id, selectedPlatforms: nextApplied });
        }
      } else {
        const report: AnalyticsReport = {
          id: `rep-${Date.now()}`,
          brandId: scopeId,
          isSample: false,
          fileName: merged.combinedName,
          createdAt: new Date().toISOString(),
          files: merged.files,
          duplicatesRemoved: merged.duplicatesRemoved,
          presentMetrics: merged.presentMetrics,
          warnings: merged.warnings,
          dataQuality: merged.dataQuality,
          summary: merged.summary,
          platformBreakdown: merged.platformBreakdown,
          formatBreakdown: merged.formatBreakdown,
          rows: merged.rows,
          aiInsights: aiData,
        };
        onAddReport(report);
        setSelectedId(report.id);

        if (detectedPlatList.length > 0) {
          setAppliedPlatforms(detectedPlatList);
          setDraftPlatforms(detectedPlatList);
          setActivePlatformFilter('ALL');
          setSelectionClearedByUser(false);
          persistLabState({
            selectedReportId: report.id,
            selectedPlatforms: detectedPlatList,
            activePlatformFilter: 'ALL',
            excludedFileIds: [],
          });
        }
      }

      setExcludedFileIds([]);
      setTableFilter('All');
      setScopeMode('all');
      setPlayIndex(0);
      setIsPlaying(true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to merge analytics CSV files.');
    } finally {
      setIsAnalyzing(false);
    }
  };

  const getExistingFileInputs = (excludeFileId?: string) => {
    if (!rawReport) return [];
    return reportFiles
      .filter((f) => f.id !== excludeFileId)
      .map((f) => {
        const rowsForFile =
          reportFiles.length === 1 && !rawReport.files?.length
            ? rawReport.rows
            : rawReport.rows.filter((r) => r.sourceFileId === f.id);
        return { file: f, rows: rowsForFile };
      });
  };

  // Manual Platform Assignment directly on any dataset card (works even after page refresh!)
  const handleAssignFilePlatform = (fileId: string, nextPlatform: SocialPlatform | '') => {
    if (!rawReport || !onUpdateReport) return;

    const isSingleLegacy = reportFiles.length === 1 && !rawReport.files?.length;
    const updatedFiles: AnalyticsDatasetFile[] = reportFiles.map((f) => {
      if (f.id !== fileId) return f;
      const cleanedWarnings = (f.warnings || []).filter(
        (w) => !/Platform not identified/i.test(w) && !/No Platform column detected/i.test(w)
      );
      if (!nextPlatform) {
        cleanedWarnings.push('Platform not identified — Select Platform');
      }
      return {
        ...f,
        assignedPlatform: nextPlatform,
        platformConfidence: nextPlatform ? 'manual' : 'unidentified',
        platformIdentificationNote: nextPlatform
          ? `Manually assigned to ${nextPlatform}`
          : 'Platform not identified — Select Platform',
        platforms: nextPlatform ? [nextPlatform] : [],
        warnings: cleanedWarnings,
      };
    });

    const updatedRows: AnalyticsRow[] = rawReport.rows.map((r) => {
      const belongsToFile = isSingleLegacy || r.sourceFileId === fileId;
      if (!belongsToFile) return r;
      return {
        ...r,
        sourceFileId: r.sourceFileId || fileId,
        platform: nextPlatform || 'Unassigned',
      };
    });

    const recomputed = summarizeAnalyticsRows(updatedRows);
    const updatedReport: AnalyticsReport = {
      ...rawReport,
      files: updatedFiles,
      rows: updatedRows,
      summary: recomputed.summary,
      platformBreakdown: recomputed.platformBreakdown,
      formatBreakdown: recomputed.formatBreakdown,
    };

    onUpdateReport(updatedReport);

    if (nextPlatform) {
      const nextPlats = Array.from(new Set([...appliedPlatforms, nextPlatform]));
      setAppliedPlatforms(nextPlats);
      setDraftPlatforms(nextPlats);
      setSelectionClearedByUser(false);
      persistLabState({ selectedPlatforms: nextPlats });
    }
  };

  const handleRefreshAiInsightsForScope = async (overrideAiConfig?: AiSelectionConfig) => {
    if (!activeReport || !rawReport || !onUpdateReport || scopedBaseData.rows.length === 0) return;
    const effectiveAi = overrideAiConfig || aiConfig;
    setIsRefreshingAi(true);
    setAiWarning('');
    setAiWarningError(null);
    try {
      const datasetMap: Record<string, string> = {};
      for (const f of scopedBaseData.files) {
        datasetMap[f.fileName] = f.assignedPlatform || f.platforms.join(', ') || 'Unidentified';
      }
      const freshInsights = await safeFetchJson<AnalyticsAiInsights>(
        '/api/bloom/analyze-data',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            summary: activeReport.summary,
            platformBreakdown: activeReport.platformBreakdown,
            formatBreakdown: activeReport.formatBreakdown,
            sampleRows: scopedBaseData.rows.slice(0, 60),
            goal,
            analysisMode: effectivePlatforms.length === 1 ? 'individual' : 'cross',
            focusedPlatform: effectivePlatforms.length === 1 ? effectivePlatforms[0] : '',
            selectedPlatforms: effectivePlatforms,
            datasetToPlatformMapping: datasetMap,
            dataQuality: activeScopeQuality,
            brand,
            aiConfig: effectiveAi,
          }),
        },
        'Unable to refresh AI insights.'
      );
      onUpdateReport({
        ...rawReport,
        aiInsights: freshInsights,
      });
    } catch (err) {
      setAiWarningError(err instanceof SafeApiError ? err : null);
      setAiWarning(
        err instanceof Error ? err.message : 'Unable to refresh AI insights for active selection.'
      );
    } finally {
      setIsRefreshingAi(false);
    }
  };

  const handleSelectAiFallback = (cand: FallbackCandidate) => {
    if (!aiConfig || !onUpdateAiConfig) return;
    const nextCfg: AiSelectionConfig = {
      ...aiConfig,
      providerId: cand.providerId,
      modelId: cand.modelId,
    };
    onUpdateAiConfig(nextCfg);
    void handleRefreshAiInsightsForScope(nextCfg);
  };

  const handleIngestFiles = async (
    fileList: FileList | File[],
    opts?: { appendToActive?: boolean; replaceReportFileId?: string }
  ) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;

    setErrorMsg('');
    setAiWarning('');
    setIsAnalyzing(true);

    const parsedNow: { file: AnalyticsDatasetFile; rows: AnalyticsRow[] }[] = [];
    const needMapping: PendingCsvMappingTask[] = [];
    const appendMode = Boolean(opts?.appendToActive && rawReport && onUpdateReport);

    try {
      for (const file of files) {
        const text = await file.text();
        const fileId =
          opts?.replaceReportFileId ||
          `file-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        rawCsvCacheRef.current[fileId] = text;

        const inspection = inspectCsvHeaders(text);
        if (inspection.needsManualMapping) {
          needMapping.push({
            fileId,
            fileName: file.name,
            sizeBytes: file.size,
            csvText: text,
            headers: inspection.headers,
            previewRows: inspection.previewRows,
            totalDataRows: inspection.totalDataRows,
            mapping: inspection.suggestedMapping,
            assignedPlatform: inspection.suggestedPlatform,
            platformConfidence: inspection.platformConfidence,
            platformIdentificationNote: inspection.platformIdentificationNote,
            replaceReportFileId: opts?.replaceReportFileId,
          });
        } else {
          const parsed = await parseAnalyticsCsvAsync(text, {
            mapping: inspection.suggestedMapping,
            fileId,
            fileName: file.name,
            sizeBytes: file.size,
            assignedPlatform: inspection.suggestedPlatform,
            platformConfidence: inspection.platformConfidence,
            platformIdentificationNote: inspection.platformIdentificationNote,
          });
          parsedNow.push({ file: parsed.fileMeta, rows: parsed.rows });
        }
      }

      if (needMapping.length > 0) {
        setReadyParsedBatch(parsedNow);
        setPendingMappingQueue(needMapping);
        setMappingAppendMode(appendMode);
        setIsAnalyzing(false);
        return;
      }

      const baseItems = opts?.replaceReportFileId
        ? getExistingFileInputs(opts.replaceReportFileId)
        : appendMode
        ? getExistingFileInputs()
        : [];
      await finalizeMergedReport([...baseItems, ...parsedNow], {
        targetExistingReport: appendMode || opts?.replaceReportFileId ? rawReport : null,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to process uploaded CSV file(s).');
      setIsAnalyzing(false);
    }
  };

  const handleConfirmCurrentMapping = async () => {
    const current = pendingMappingQueue[0];
    if (!current) return;

    try {
      const parsed = await parseAnalyticsCsvAsync(current.csvText, {
        mapping: current.mapping,
        fileId: current.fileId,
        fileName: current.fileName,
        sizeBytes: current.sizeBytes,
        assignedPlatform: current.assignedPlatform,
        platformConfidence: current.assignedPlatform ? 'manual' : current.platformConfidence,
        platformIdentificationNote: current.assignedPlatform
          ? `Assigned to ${current.assignedPlatform}`
          : current.platformIdentificationNote,
      });
      const updatedBatch = [...readyParsedBatch, { file: parsed.fileMeta, rows: parsed.rows }];
      const remainingQueue = pendingMappingQueue.slice(1);

      if (remainingQueue.length > 0) {
        setReadyParsedBatch(updatedBatch);
        setPendingMappingQueue(remainingQueue);
        return;
      }

      setPendingMappingQueue([]);
      setReadyParsedBatch([]);

      const replaceTargetId = current.replaceReportFileId;
      const shouldUpdate = Boolean((mappingAppendMode || replaceTargetId) && rawReport && onUpdateReport);
      const baseItems = replaceTargetId
        ? getExistingFileInputs(replaceTargetId)
        : mappingAppendMode
        ? getExistingFileInputs()
        : [];

      await finalizeMergedReport([...baseItems, ...updatedBatch], {
        targetExistingReport: shouldUpdate ? rawReport : null,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to parse with selected mapping.');
    }
  };

  const handleOpenManualMapping = (file: AnalyticsDatasetFile) => {
    const cachedText = rawCsvCacheRef.current[file.id];
    if (!cachedText) {
      setReplacingFileId(file.id);
      replaceInputRef.current?.click();
      return;
    }
    const inspection = inspectCsvHeaders(cachedText);
    setReadyParsedBatch([]);
    setMappingAppendMode(false);
    setPendingMappingQueue([
      {
        fileId: file.id,
        fileName: file.fileName,
        sizeBytes: file.sizeBytes || cachedText.length,
        csvText: cachedText,
        headers: inspection.headers,
        previewRows: inspection.previewRows,
        totalDataRows: inspection.totalDataRows,
        mapping: { ...inspection.suggestedMapping, ...(file.columnMapping || {}) },
        assignedPlatform: file.assignedPlatform || inspection.suggestedPlatform,
        platformConfidence: file.platformConfidence || inspection.platformConfidence,
        platformIdentificationNote: file.platformIdentificationNote || inspection.platformIdentificationNote,
        replaceReportFileId: file.id,
      },
    ]);
  };

  const handleRemoveFile = async (fileId: string) => {
    if (!rawReport) return;
    if (reportFiles.length <= 1) {
      onDeleteReport(rawReport.id);
      setSelectedId('');
      return;
    }
    const remaining = getExistingFileInputs(fileId);
    await finalizeMergedReport(remaining, {
      targetExistingReport: rawReport,
      preserveSelection: true,
    });
  };

  const handleFileInput = async (
    e: React.ChangeEvent<HTMLInputElement>,
    appendToActive: boolean
  ) => {
    if (e.target.files && e.target.files.length > 0) {
      await handleIngestFiles(e.target.files, { appendToActive });
    }
    e.target.value = '';
  };

  const handleReplaceFileInput = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const targetId = replacingFileId;
    setReplacingFileId(null);
    e.target.value = '';
    if (!file || !targetId) return;
    await handleIngestFiles([file], { replaceReportFileId: targetId });
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      await handleIngestFiles(e.dataTransfer.files, {
        appendToActive: Boolean(rawReport && onUpdateReport),
      });
    }
  };

  // Platform selection section handlers
  const handleToggleDraftPlatform = (platform: SocialPlatform) => {
    setDraftPlatforms((prev) =>
      prev.includes(platform) ? prev.filter((p) => p !== platform) : [...prev, platform]
    );
  };

  const handleSelectAllPlatforms = () => {
    setDraftPlatforms([...ALL_PLATFORMS]);
  };

  const handleClearPlatformSelection = () => {
    setDraftPlatforms([]);
  };

  const handleApplyPlatformSelection = () => {
    const ordered = ALL_PLATFORMS.filter((p) => draftPlatforms.includes(p));
    setAppliedPlatforms(ordered);
    setSelectionClearedByUser(ordered.length === 0);
    setTableFilter('All');
    const nextFilter =
      activePlatformFilter !== 'ALL' && ordered.includes(activePlatformFilter)
        ? activePlatformFilter
        : 'ALL';
    setActivePlatformFilter(nextFilter);
    persistLabState({
      selectedPlatforms: ordered,
      activePlatformFilter: nextFilter,
    });
  };

  const handleSelectFilterPlatform = (filter: 'ALL' | SocialPlatform) => {
    setActivePlatformFilter(filter);
    setTableFilter('All');
    setPlayIndex(null);
    setIsPlaying(false);
    persistLabState({ activePlatformFilter: filter });
  };

  const handleIncludePlatformFromAi = (platform: SocialPlatform) => {
    const nextPlats = Array.from(new Set([...appliedPlatforms, platform]));
    setAppliedPlatforms(nextPlats);
    setDraftPlatforms(nextPlats);
    setActivePlatformFilter('ALL');
    setSelectionClearedByUser(false);
    persistLabState({ selectedPlatforms: nextPlats, activePlatformFilter: 'ALL' });
  };

  const hasPendingPlatformChanges = useMemo(() => {
    const a = [...ALL_PLATFORMS.filter((p) => draftPlatforms.includes(p))].join('|');
    const b = [...ALL_PLATFORMS.filter((p) => appliedPlatforms.includes(p))].join('|');
    return a !== b;
  }, [draftPlatforms, appliedPlatforms]);

  const activeBreakdown = useMemo(() => {
    if (!activeReport) return [];
    if (effectivePlatforms.length === 1) {
      return activeReport.formatBreakdown;
    }
    return breakdownMode === 'format'
      ? activeReport.formatBreakdown
      : activeReport.platformBreakdown;
  }, [activeReport, breakdownMode, effectivePlatforms.length]);

  const maxBreakdownEr = useMemo(() => {
    if (activeBreakdown.length === 0) return 1;
    return Math.max(...activeBreakdown.map((f) => f.avgEngagementRate), 1);
  }, [activeBreakdown]);

  const sortedRows = useMemo(() => {
    if (!activeReport) return [];
    const base =
      tableFilter === 'All'
        ? activeReport.rows
        : activeReport.rows.filter((r) =>
            effectivePlatforms.length === 1 || breakdownMode === 'format'
              ? r.format === tableFilter
              : matchesAnalyticsPlatform(r.platform, tableFilter as SocialPlatform) ||
                r.platform === tableFilter
          );
    return [...base].sort((a, b) => {
      if (sortBy === 'views') {
        const expA = Math.max(a.views, a.reach, a.impressions ?? 0);
        const expB = Math.max(b.views, b.reach, b.impressions ?? 0);
        return expB - expA;
      }
      return b[sortBy] - a[sortBy];
    });
  }, [activeReport, sortBy, tableFilter, breakdownMode, effectivePlatforms.length]);

  // Single-platform chart geometry (when 2+ timeline rows exist)
  const getRowChartVal = (row: AnalyticsRow, metric: ChartMetric): number => {
    if (metric === 'impressions') return Number(row.impressions ?? 0) || 0;
    return Number(row[metric]) || 0;
  };

  const chartGeom = useMemo(() => {
    const W = 680;
    const H = 220;
    const padL = 44;
    const padR = 20;
    const padT = 22;
    const padB = 34;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    if (timelineRows.length === 0) {
      return { W, H, padL, padR, padT, padB, plotW, plotH, points: [], linePath: '', areaPath: '', maxVal: 1 };
    }

    const values = timelineRows.map((r) => getRowChartVal(r, chartMetric));
    const maxVal = Math.max(...values, 1);

    const points = timelineRows.map((row, idx) => {
      const x =
        timelineRows.length === 1
          ? padL + plotW / 2
          : padL + (idx / (timelineRows.length - 1)) * plotW;
      const val = getRowChartVal(row, chartMetric);
      const y = padT + plotH - (val / maxVal) * plotH;
      return { x, y, val, row, idx };
    });

    const linePath = points
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
      .join(' ');

    const areaPath =
      points.length > 0
        ? `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${points[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`
        : '';

    return { W, H, padL, padR, padT, padB, plotW, plotH, points, linePath, areaPath, maxVal };
  }, [timelineRows, chartMetric]);

  const scatterGeom = useMemo(() => {
    const W = 680;
    const H = 220;
    const padL = 48;
    const padR = 24;
    const padT = 22;
    const padB = 34;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    if (timelineRows.length === 0) {
      return { W, H, padL, padR, padT, padB, plotW, plotH, maxViews: 1, maxEr: 1, points: [] };
    }

    const maxViews = Math.max(...timelineRows.map((r) => Math.max(0, Number(r.views) || 0)), 1);
    const maxEr = Math.max(...timelineRows.map((r) => Math.max(0, Number(r.engagementRate) || 0)), 1);
    const maxSaves = Math.max(...timelineRows.map((r) => Math.max(0, Number(r.saves) || 0)), 1);

    const points = timelineRows.map((row, idx) => {
      const views = Math.max(0, Number(row.views) || 0);
      const er = Math.max(0, Number(row.engagementRate) || 0);
      const saves = Math.max(0, Number(row.saves) || 0);
      const x = padL + (views / maxViews) * plotW;
      const y = padT + plotH - (er / maxEr) * plotH;
      const r = 4.5 + (saves / maxSaves) * 8.5;
      return { x, y, r, row, idx };
    });

    return { W, H, padL, padR, padT, padB, plotW, plotH, maxViews, maxEr, points };
  }, [timelineRows]);

  const doughnutSlices = useMemo(() => {
    if (activeBreakdown.length === 0) return [];
    const total = activeBreakdown.reduce((s, item) => s + Math.max(item.totalInteractions, 1), 0);
    const circumference = 2 * Math.PI * 56;
    let offset = 0;

    return activeBreakdown.map((item, idx) => {
      const value = Math.max(item.totalInteractions, 1);
      const frac = value / total;
      const dash = frac * circumference;
      const slice = {
        ...item,
        pct: Math.round(frac * 100),
        dash,
        circumference,
        offset,
        color: SERIES_COLORS[idx % SERIES_COLORS.length],
      };
      offset += dash;
      return slice;
    });
  }, [activeBreakdown]);

  // Multi-platform trend SVG geometry
  const crossTimelineGeom = useMemo(() => {
    const W = 680;
    const H = 220;
    const padL = 46;
    const padR = 20;
    const padT = 22;
    const padB = 34;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    if (!crossPlatformComparison || crossPlatformComparison.timelineDates.length < 2) {
      return { W, H, padL, padR, padT, padB, plotW, plotH, dates: [], lines: [], maxVal: 1 };
    }

    const dates = crossPlatformComparison.timelineDates;
    let maxVal = 1;
    for (const stat of crossPlatformComparison.perPlatform) {
      const pts = crossPlatformComparison.timelineSeries[stat.platform] || [];
      for (const pt of pts) {
        const val = pt[crossTimelineMetric];
        if (val > maxVal) maxVal = val;
      }
    }

    const lines = crossPlatformComparison.perPlatform
      .filter((s) => (crossPlatformComparison.timelineSeries[s.platform] || []).length > 0)
      .map((s) => {
        const ptsMap = new Map(
          (crossPlatformComparison.timelineSeries[s.platform] || []).map((pt) => [pt.date, pt])
        );
        const plotted = dates
          .map((d, dIdx) => {
            const pt = ptsMap.get(d);
            if (!pt) return null;
            const x =
              dates.length === 1 ? padL + plotW / 2 : padL + (dIdx / (dates.length - 1)) * plotW;
            const val = pt[crossTimelineMetric];
            const y = padT + plotH - (Math.max(0, val) / maxVal) * plotH;
            return { x, y, val, date: d, dateIdx: dIdx };
          })
          .filter((x): x is { x: number; y: number; val: number; date: string; dateIdx: number } => x !== null);

        const path = plotted
          .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
          .join(' ');
        return {
          platform: s.platform,
          color: getPlatformHex(s.platform),
          points: plotted,
          path,
        };
      });

    return { W, H, padL, padR, padT, padB, plotW, plotH, dates, lines, maxVal };
  }, [crossPlatformComparison, crossTimelineMetric]);

  const focusedIdx = hoveredIdx ?? playIndex ?? (timelineRows.length > 0 ? timelineRows.length - 1 : null);
  const focusedPoint = focusedIdx !== null ? chartGeom.points[focusedIdx] || null : null;
  const focusedScatter =
    hoveredScatterIdx !== null
      ? scatterGeom.points[hoveredScatterIdx] || null
      : scatterGeom.points[0] || null;

  const togglePlayback = () => {
    if (timelineRows.length === 0) return;
    if (isPlaying) {
      setIsPlaying(false);
    } else {
      if (playIndex === null || playIndex >= timelineRows.length - 1) {
        setPlayIndex(0);
      }
      setHoveredIdx(null);
      setIsPlaying(true);
    }
  };

  // Contextual starter prompts for Ask BLOOM AI
  const contextualStarterPrompts = useMemo(() => {
    if (effectivePlatforms.length === 1) {
      const p = effectivePlatforms[0];
      return [
        `Which ${p} posts performed best?`,
        `What is my ${p} engagement trend?`,
        `Which content format performs best on ${p}?`,
        `Suggest a 30-day ${p} content strategy from this data`,
      ];
    }
    if (effectivePlatforms.length >= 2) {
      const [p1, p2] = effectivePlatforms;
      return [
        `Compare ${p1} and ${p2} performance.`,
        'Which platform has the highest engagement rate?',
        'Compare content performance across selected platforms.',
        'Show platform-wise growth over time.',
      ];
    }
    return [
      'Analyze my uploaded CSV datasets together',
      'Which content formats drive the highest engagement?',
    ];
  }, [effectivePlatforms]);

  // Uploaded platforms that exist in CSVs but are NOT in current effectivePlatforms
  const uploadedButUnselectedPlatforms = useMemo(() => {
    return uploadedPlatforms.filter((p) => !effectivePlatforms.includes(p));
  }, [uploadedPlatforms, effectivePlatforms]);

  // Build rich dataset-to-platform mapping & available column headers for Ask BLOOM AI
  const datasetAiMetadata = useMemo(() => {
    const datasetToPlatformMapping: Record<string, string> = {};
    const headerSet = new Set<string>();
    const selectedDatasets = scopedBaseData.files.map((f) => {
      const mappedPlat =
        f.assignedPlatform || (f.platforms.length > 0 ? f.platforms.join(', ') : 'Unidentified');
      datasetToPlatformMapping[f.fileName] = mappedPlat;
      for (const h of f.headers || []) headerSet.add(h);
      const presentCols = Object.entries(f.presentMetrics || {})
        .filter(([, ok]) => ok)
        .map(([k]) => k);
      for (const c of presentCols) headerSet.add(c);
      return {
        fileName: f.fileName,
        assignedPlatform: mappedPlat,
        rowCount: f.rowCount,
        dateWindow: f.dateWindow,
        availableMetrics: presentCols,
      };
    });
    return {
      datasetToPlatformMapping,
      selectedDatasets,
      availableColumnHeaders: Array.from(headerSet),
    };
  }, [scopedBaseData.files]);

  const singleColorHex =
    effectivePlatforms.length === 1 ? getPlatformHex(effectivePlatforms[0]) : '#06B6D4';

  const currentMappingTask = pendingMappingQueue[0] || null;

  return (
    <div
      className="mx-auto max-w-6xl px-4 py-8 sm:px-8"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={handleDrop}
    >
      {/* Hidden input for replacing a single file */}
      <input
        ref={replaceInputRef}
        type="file"
        accept={CSV_FILE_ACCEPT}
        onChange={handleReplaceFileInput}
        className="sr-only"
      />

      {/* Main Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200/80 pb-6 dark:border-slate-800/80">
        <div className="flex items-start gap-4">
          <BloomCore
            state={
              isAnalyzing || isRefreshingAi
                ? 'analysing'
                : isPlaying
                ? 'generating'
                : activeReport
                ? 'completed'
                : 'idle'
            }
            size="md"
            className="hidden sm:inline-flex"
          />
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-cyan-700 dark:text-cyan-300">
              <span className="font-semibold">Multi-CSV &amp; Platform Analytics Lab</span>
              {onInspectPlatform && (
                <>
                  <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                    ·
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      onInspectPlatform(
                        effectivePlatforms[0] || brand?.preferredPlatforms?.[0] || 'Instagram'
                      )
                    }
                    className="underline-offset-2 hover:underline"
                  >
                    Open Platform Intelligence Workspace →
                  </button>
                </>
              )}
            </div>
            <h2 className="mt-1 font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
              Analytics Lab &amp; Platform Dataset Explorer
            </h2>
            <p className="mt-1 max-w-2xl text-sm text-slate-600 dark:text-slate-400">
              Select the platforms in your datasets, assign or merge CSV exports without overwriting existing files, and run dedicated Single-Platform Analysis or Cross-Platform Dataset Comparisons.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {rawReport && onUpdateReport && (
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-cyan-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-cyan-500 dark:bg-cyan-500 dark:text-slate-950 dark:hover:bg-cyan-400 whitespace-nowrap">
              <Plus className="h-3.5 w-3.5" />
              <span>Add CSVs to Active Dataset</span>
              <input
                type="file"
                multiple
                accept={CSV_FILE_ACCEPT}
                onChange={(e) => handleFileInput(e, true)}
                className="sr-only"
              />
            </label>
          )}

          <label
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
              rawReport
                ? 'border border-slate-200 bg-white text-slate-700 hover:border-cyan-500/40 dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-200'
                : 'bg-cyan-600 text-white hover:bg-cyan-500 dark:bg-cyan-500 dark:text-slate-950 dark:hover:bg-cyan-400'
            }`}
          >
            <Upload className="h-3.5 w-3.5" />
            <span>{rawReport ? 'Create Separate Batch' : 'Upload CSV Exports'}</span>
            <input
              type="file"
              multiple
              accept={CSV_FILE_ACCEPT}
              onChange={(e) => handleFileInput(e, false)}
              className="sr-only"
            />
          </label>
        </div>
      </div>

      {/* SECTION 1: SELECT PLATFORMS TO ANALYZE */}
      <section
        aria-label="Select Platforms to Analyze"
        className="mt-6 rounded-xl border border-slate-200/90 bg-white/88 backdrop-blur-xl p-5 space-y-4 dark:border-slate-800/90 dark:bg-[#0A101F]/88"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Select Platforms to Analyze
              </h3>
              <span className="rounded-md border border-cyan-500/30 bg-cyan-500/10 px-2 py-0.5 font-mono text-[11px] font-semibold text-cyan-800 dark:text-cyan-300 tabular-nums">
                {draftPlatforms.length} selected
              </span>
              {appliedPlatforms.length > 0 && (
                <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] text-slate-600 dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-300">
                  Active filter: {appliedPlatforms.length === 1 ? `${appliedPlatforms[0]} (Single-Platform)` : `${appliedPlatforms.length} Platforms (Comparison)`}
                </span>
              )}
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Choose the social media platforms represented in your uploaded datasets.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleSelectAllPlatforms}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:border-cyan-500/40 dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-200"
            >
              Select All
            </button>
            <button
              type="button"
              onClick={handleClearPlatformSelection}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:border-rose-400/50 hover:text-rose-700 dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-300 dark:hover:text-rose-300"
            >
              Clear Selection
            </button>
            <button
              type="button"
              onClick={handleApplyPlatformSelection}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                hasPendingPlatformChanges
                  ? 'bg-cyan-600 text-white hover:bg-cyan-500 dark:bg-cyan-500 dark:text-slate-950'
                  : 'border border-cyan-500/35 bg-cyan-50/70 text-cyan-800 hover:bg-cyan-100 dark:bg-cyan-500/15 dark:text-cyan-200'
              }`}
            >
              <Check className="h-3.5 w-3.5" />
              <span>Apply Selection</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          {ALL_PLATFORMS.map((plat) => {
            const isDraftSelected = draftPlatforms.includes(plat);
            const isApplied = appliedPlatforms.includes(plat);
            const counts = uploadedCountsByPlatform[plat];
            return (
              <button
                key={plat}
                type="button"
                onClick={() => handleToggleDraftPlatform(plat)}
                aria-pressed={isDraftSelected}
                className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2.5 text-left text-xs transition-all ${
                  isDraftSelected
                    ? 'border-cyan-500 bg-cyan-50/75 text-slate-900 shadow-xs dark:border-cyan-400/60 dark:bg-cyan-500/12 dark:text-slate-100'
                    : 'border-slate-200/85 bg-white/80 text-slate-700 hover:border-slate-300 dark:border-slate-800 dark:bg-[#0D1528]/70 dark:text-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <PlatformIcon platform={plat} size={16} className="shrink-0" />
                  <div className="min-w-0">
                    <p className="truncate font-semibold leading-tight">{plat}</p>
                    {counts ? (
                      <p className="mt-0.5 truncate font-mono text-[10px] text-cyan-700 dark:text-cyan-300 tabular-nums">
                        {counts.rows} rows
                      </p>
                    ) : (
                      <p className="mt-0.5 truncate text-[10px] text-slate-400 dark:text-slate-500">
                        {isApplied ? 'Active' : 'No CSV yet'}
                      </p>
                    )}
                  </div>
                </div>
                <span
                  className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border text-[10px] ${
                    isDraftSelected
                      ? 'border-cyan-600 bg-cyan-600 text-white dark:border-cyan-400 dark:bg-cyan-500 dark:text-slate-950'
                      : 'border-slate-300 dark:border-slate-700'
                  }`}
                >
                  {isDraftSelected && <Check className="h-2.5 w-2.5" />}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Goal & Date Controls */}
      <div className="mt-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-1 min-w-[260px] items-center gap-3">
          <label
            htmlFor="analytics-goal"
            className="text-xs font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap"
          >
            Evaluation Goal:
          </label>
          <input
            id="analytics-goal"
            type="text"
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
            className="w-full max-w-md rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-100"
          />
        </div>

        {reports.length > 0 && rawReport && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 rounded-lg bg-slate-100/90 p-1 dark:bg-[#060A15]">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: '7d', label: '7D' },
                  { id: '14d', label: '14D' },
                  { id: '30d', label: '30D' },
                  { id: '90d', label: '90D' },
                ] as const
              ).map((dp) => (
                <button
                  key={dp.id}
                  type="button"
                  onClick={() => {
                    setDatePreset(dp.id);
                    persistLabState({ datePreset: dp.id });
                  }}
                  className={`rounded px-2 py-1 text-[11px] font-medium transition-colors ${
                    datePreset === dp.id
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-[#131D35] dark:text-cyan-200'
                      : 'text-slate-500 hover:text-slate-900 dark:text-slate-400'
                  }`}
                >
                  {dp.label}
                </button>
              ))}
            </div>
            {reports.length > 1 && (
              <select
                value={rawReport.id}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setSelectedId(nextId);
                  setTableFilter('All');
                  setPlayIndex(null);
                  setIsPlaying(false);
                  persistLabState({ selectedReportId: nextId });
                }}
                aria-label="Select analytics report batch"
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-200"
              >
                {reports.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.fileName} ({r.rows.length} rows)
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              onClick={() => {
                onDeleteReport(rawReport.id);
                setSelectedId('');
              }}
              title="Clear active dataset batch"
              aria-label="Clear active dataset"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-500 hover:text-rose-600 dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-400 dark:hover:text-rose-400"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Clear Batch</span>
            </button>
          </div>
        )}
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="mt-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200"
        >
          {errorMsg}
        </div>
      )}

      {aiWarning && (
        <ResilientErrorBanner
          className="mt-4"
          title="AI summary paused — verified CSV analytics remain ready"
          message={aiWarning}
          code={aiWarningError?.code}
          retryAfterSec={aiWarningError?.retryAfterSec}
          attemptedModels={aiWarningError?.attemptedModels}
          fallbackCandidates={aiWarningError?.fallbackCandidates}
          onRetry={
            rawReport && activeReport && onUpdateReport
              ? () => void handleRefreshAiInsightsForScope()
              : undefined
          }
          onSelectFallback={onUpdateAiConfig ? handleSelectAiFallback : undefined}
          onOpenAiSettings={onOpenProviders}
          aiConfig={aiConfig}
        />
      )}

      {isAnalyzing && (
        <div className="mt-6 rounded-xl border border-cyan-500/30 bg-white/85 backdrop-blur-xl p-8 space-y-4 dark:border-cyan-400/25 dark:bg-[#0A101F]/85">
          <p className="text-xs font-medium text-cyan-700 dark:text-cyan-300">
            Parsing CSV structure, checking metric columns, and mapping platform data...
          </p>
          <div className="h-5 w-1/4 animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
          <div className="h-24 w-full animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
          <div className="h-48 w-full animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
        </div>
      )}

      {/* Empty State + Multi-File Drag-and-Drop Zone */}
      {!isAnalyzing && !rawReport && (
        <label
          className={`mt-6 flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed p-12 text-center transition-colors backdrop-blur-xl ${
            isDragging
              ? 'border-cyan-500 bg-cyan-50/60 dark:border-cyan-400 dark:bg-cyan-500/10'
              : 'border-slate-300/90 bg-white/85 hover:border-cyan-500/60 dark:border-slate-800 dark:bg-[#0A101F]/85 dark:hover:border-cyan-400/50'
          }`}
        >
          <Upload className="h-8 w-8 text-cyan-500" />
          <h3 className="mt-4 font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            No performance datasets uploaded yet. Upload your CSV exports to begin platform analysis.
          </h3>
          <p className="mx-auto mt-2 max-w-lg text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            Drag and drop one or multiple CSV/TSV exports{brand ? <> for <span className="font-medium text-slate-700 dark:text-slate-300">{brand.name}</span></> : ' (works with or without an active brand)'}. BLOOM detects CSV structure &amp; platform columns, allows manual platform assignment for unknown files, and runs isolated Single-Platform or Cross-Platform analytics.
          </p>
          <span className="mt-5 inline-flex items-center gap-2 rounded-lg bg-cyan-600 px-4 py-2 text-xs font-semibold text-white dark:bg-cyan-500 dark:text-slate-950">
            <Upload className="h-3.5 w-3.5" />
            <span>Select CSV Files</span>
          </span>
          <input
            type="file"
            multiple
            accept={CSV_FILE_ACCEPT}
            onChange={(e) => handleFileInput(e, false)}
            className="sr-only"
          />
        </label>
      )}

      {!isAnalyzing && rawReport && activeReport && (
        <motion.div
          key={rawReport.id}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25 }}
          className="mt-6 space-y-6"
        >
          {/* SECTION 2: UPLOADED DATASETS MANAGER WITH PLATFORM ASSIGNMENT */}
          <section className="rounded-xl border border-slate-200/90 bg-white/88 backdrop-blur-xl p-5 space-y-4 dark:border-slate-800/90 dark:bg-[#0A101F]/88">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/70 pb-3.5 dark:border-slate-800/80">
              <div className="flex flex-wrap items-center gap-2">
                <Layers className="h-4 w-4 text-cyan-500" />
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Uploaded Datasets ({visibleDatasetFiles.length} shown of {reportFiles.length}{' '}
                  {reportFiles.length === 1 ? 'file' : 'files'} ·{' '}
                  <span className="font-mono tabular-nums">{scopedBaseData.rows.length}</span> active rows)
                </h3>
                {(rawReport.duplicatesRemoved ?? 0) > 0 && (
                  <span className="rounded border border-cyan-500/35 bg-cyan-50/70 px-2 py-0.5 text-[11px] font-medium text-cyan-800 dark:bg-cyan-500/10 dark:text-cyan-300 tabular-nums">
                    {rawReport.duplicatesRemoved} duplicate{rawReport.duplicatesRemoved === 1 ? '' : 's'} removed
                  </span>
                )}
                {hiddenFilesCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowAllFilesOverride((v) => !v)}
                    className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-600 hover:text-cyan-700 dark:border-slate-700 dark:bg-[#0D1528] dark:text-slate-300"
                  >
                    {showAllFilesOverride
                      ? 'Show filtered datasets only'
                      : `Show all ${reportFiles.length} datasets (${hiddenFilesCount} hidden by filter)`}
                  </button>
                )}
              </div>

              {/* File Scope Mode */}
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1 rounded-lg bg-slate-100/90 p-1 dark:bg-[#060A15]">
                  {(
                    [
                      { id: 'all', label: 'All Merged Files' },
                      ...(reportFiles.length > 1 ? [{ id: 'single', label: 'Single File' }] : []),
                      ...(comparisonOptions.length >= 2
                        ? [{ id: 'compare', label: 'File A vs File B' }]
                        : []),
                    ] as { id: DatasetScopeMode; label: string }[]
                  ).map((sm) => {
                    const active = scopeMode === sm.id;
                    return (
                      <button
                        key={sm.id}
                        type="button"
                        onClick={() => setScopeMode(sm.id)}
                        className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-white text-slate-900 shadow-xs dark:bg-[#131D35] dark:text-cyan-200'
                            : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                        }`}
                      >
                        {sm.label}
                      </button>
                    );
                  })}
                </div>

                {scopeMode === 'single' && reportFiles.length > 1 && (
                  <select
                    aria-label="Filter single CSV file"
                    value={selectedFileId}
                    onChange={(e) => setSelectedFileId(e.target.value)}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-800 dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-200"
                  >
                    {reportFiles.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.fileName} ({f.rowCount} rows)
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>

            {hasUnidentifiedFiles && (
              <div className="flex items-center gap-2 rounded-lg border border-amber-300/70 bg-amber-50/75 px-3.5 py-2 text-xs text-amber-900 dark:border-amber-500/35 dark:bg-amber-950/30 dark:text-amber-200">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>
                  One or more CSV files could not be confidently identified from their structure. Select the matching platform directly on the file card below to include them in platform analytics.
                </span>
              </div>
            )}

            {/* Dataset Cards */}
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {visibleDatasetFiles.map((f) => {
                const isIsolated = scopeMode === 'single' && selectedFileId === f.id;
                const isIncluded =
                  scopeMode === 'single'
                    ? selectedFileId === f.id
                    : !excludedFileIds.includes(f.id);
                const presentKeys = Object.entries(f.presentMetrics || {})
                  .filter(([, present]) => present)
                  .map(([k]) => k);
                const isSingleLegacy = reportFiles.length === 1 && !rawReport.files?.length;
                const fileCanonicalPlats = getFileCanonicalPlatforms(f, rawReport.rows, isSingleLegacy);
                const isPlatformUnidentified = fileCanonicalPlats.length === 0;
                const hasWarnings =
                  isPlatformUnidentified ||
                  f.warnings.some((w) => !/Platform not identified/i.test(w));

                return (
                  <div
                    key={f.id}
                    className={`rounded-xl border p-4 text-xs transition-colors ${
                      isPlatformUnidentified
                        ? 'border-amber-400/70 bg-amber-50/40 dark:border-amber-500/40 dark:bg-amber-950/15'
                        : isIsolated
                        ? 'border-cyan-500/60 bg-cyan-50/40 dark:border-cyan-400/50 dark:bg-cyan-500/10'
                        : isIncluded
                        ? 'border-slate-200/85 bg-slate-50/65 dark:border-slate-800/85 dark:bg-[#0D1528]/70'
                        : 'border-slate-200/50 bg-slate-100/40 opacity-65 dark:border-slate-800/40 dark:bg-[#080D1A]/50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          {reportFiles.length > 1 && scopeMode === 'all' && (
                            <button
                              type="button"
                              onClick={() => {
                                const next = excludedFileIds.includes(f.id)
                                  ? excludedFileIds.filter((id) => id !== f.id)
                                  : excludedFileIds.length < reportFiles.length - 1
                                  ? [...excludedFileIds, f.id]
                                  : excludedFileIds;
                                setExcludedFileIds(next);
                                persistLabState({ excludedFileIds: next });
                              }}
                              title={
                                isIncluded
                                  ? 'Exclude file from active metrics'
                                  : 'Include file in active metrics'
                              }
                              className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors ${
                                isIncluded
                                  ? 'border-cyan-600 bg-cyan-600 text-white dark:border-cyan-400 dark:bg-cyan-500 dark:text-slate-950'
                                  : 'border-slate-300 bg-white dark:border-slate-700 dark:bg-[#0A101F]'
                              }`}
                            >
                              {isIncluded && <Check className="h-3 w-3" />}
                            </button>
                          )}
                          <FileSpreadsheet className="h-3.5 w-3.5 shrink-0 text-cyan-500" />
                          <span className="truncate font-semibold text-slate-900 dark:text-slate-100">
                            {f.fileName}
                          </span>
                          <span
                            className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium ${
                              isPlatformUnidentified
                                ? 'bg-amber-200/80 text-amber-950 dark:bg-amber-500/20 dark:text-amber-200'
                                : hasWarnings
                                ? 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300'
                                : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300'
                            }`}
                          >
                            {isPlatformUnidentified
                              ? 'Select Platform'
                              : hasWarnings
                              ? 'Needs Review'
                              : 'Ready'}
                          </span>
                        </div>
                        <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          {f.rowCount} records
                          {f.sizeBytes > 0 ? ` · ${formatBytes(f.sizeBytes)}` : ''}
                          {f.duplicatesRemoved > 0 ? ` · ${f.duplicatesRemoved} dupes skipped` : ''}
                          {f.dateWindow
                            ? ` · ${f.dateWindow.earliest} → ${f.dateWindow.latest}`
                            : ' · No date range'}
                        </p>
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleOpenManualMapping(f)}
                          title="Map or verify CSV columns"
                          className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 hover:border-cyan-500/40 hover:text-cyan-700 dark:border-slate-800 dark:bg-[#0A101F] dark:text-slate-300"
                        >
                          <Columns3 className="h-3 w-3" />
                          <span>Map</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setReplacingFileId(f.id);
                            replaceInputRef.current?.click();
                          }}
                          title="Replace this CSV file"
                          className="rounded border border-slate-200 bg-white p-1 text-slate-500 hover:border-cyan-500/40 hover:text-cyan-700 dark:border-slate-800 dark:bg-[#0A101F] dark:text-slate-300"
                        >
                          <RefreshCw className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveFile(f.id)}
                          title="Remove file from dataset"
                          aria-label={`Remove ${f.fileName}`}
                          className="rounded border border-slate-200 bg-white p-1 text-slate-400 hover:text-rose-500 dark:border-slate-800 dark:bg-[#0A101F]"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>

                    {/* Assigned Platform Picker Row */}
                    <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200/70 bg-white/85 px-2.5 py-2 dark:border-slate-800 dark:bg-[#0A101F]/90">
                      <div className="flex items-center gap-1.5">
                        {fileCanonicalPlats.length > 0 ? (
                          fileCanonicalPlats.map((plat) => (
                            <span
                              key={plat}
                              className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold text-slate-800 dark:border-slate-700 dark:bg-[#0D1528] dark:text-slate-200"
                            >
                              <PlatformIcon platform={plat} size={11} />
                              {plat}
                            </span>
                          ))
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                            <AlertTriangle className="h-3 w-3" />
                            Platform not identified — Select Platform
                          </span>
                        )}
                      </div>

                      {onUpdateReport && (
                        <select
                          aria-label={`Assign platform for ${f.fileName}`}
                          value={
                            f.assignedPlatform ||
                            (fileCanonicalPlats.length === 1 ? fileCanonicalPlats[0] : '')
                          }
                          onChange={(e) =>
                            handleAssignFilePlatform(
                              f.id,
                              (e.target.value as SocialPlatform | '') || ''
                            )
                          }
                          className={`rounded-md border px-2 py-1 text-[11px] font-medium focus:outline-none ${
                            isPlatformUnidentified
                              ? 'border-amber-400 bg-amber-50 text-amber-950 dark:border-amber-500/60 dark:bg-amber-950/40 dark:text-amber-200'
                              : 'border-slate-200 bg-white text-slate-700 dark:border-slate-700 dark:bg-[#0D1528] dark:text-slate-200'
                          }`}
                        >
                          <option value="">
                            {fileCanonicalPlats.length > 1
                              ? `Multi-platform (${fileCanonicalPlats.length}) — Override...`
                              : 'Select Platform...'}
                          </option>
                          {ALL_PLATFORMS.map((p) => (
                            <option key={p} value={p}>
                              {p}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>

                    {presentKeys.length > 0 && (
                      <p className="mt-2 truncate text-[10px] text-slate-500 dark:text-slate-400">
                        Available metrics: {presentKeys.join(', ')}
                      </p>
                    )}

                    {f.warnings.length > 0 && !isPlatformUnidentified && (
                      <p className="mt-1 text-[11px] text-amber-700 dark:text-amber-300">
                        {f.warnings[0]}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Automated Data Hygiene & Messy-Row Audit */}
            {activeScopeQuality && (
              <div className="rounded-xl border border-slate-200/85 bg-slate-50/70 p-4 text-xs dark:border-slate-800 dark:bg-[#0D1528]/70">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      Data Quality &amp; Cleaning Audit
                    </span>
                    <span
                      className={`rounded px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums ${
                        activeScopeQuality.qualityScore >= 85
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300'
                          : activeScopeQuality.qualityScore >= 65
                          ? 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300'
                          : 'bg-rose-100 text-rose-800 dark:bg-rose-500/15 dark:text-rose-300'
                      }`}
                    >
                      Health {activeScopeQuality.qualityScore}%
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600 dark:text-slate-400 tabular-nums">
                    <span>
                      Original rows: <strong className="text-slate-900 dark:text-slate-100">{activeScopeQuality.rawRowCount}</strong>
                    </span>
                    {activeScopeQuality.skippedPreambleRows > 0 && (
                      <span>
                        Metadata lines skipped: <strong className="text-slate-900 dark:text-slate-100">{activeScopeQuality.skippedPreambleRows}</strong>
                      </span>
                    )}
                    <span>
                      Excluded rows:{' '}
                      <strong className="text-slate-900 dark:text-slate-100">
                        {activeScopeQuality.excludedRowsCount ??
                          activeScopeQuality.duplicatesRemoved +
                            activeScopeQuality.repeatedHeadersRemoved +
                            activeScopeQuality.summaryRowsRemoved +
                            activeScopeQuality.blankRowsRemoved}
                      </strong>
                    </span>
                    <span>
                      Final valid rows: <strong className="text-emerald-700 dark:text-emerald-300">{activeScopeQuality.cleanRowCount}</strong>
                    </span>
                    <span>
                      Duplicates removed: <strong className="text-slate-900 dark:text-slate-100">{activeScopeQuality.duplicatesRemoved}</strong>
                    </span>
                    <span>
                      Summary/blank skipped:{' '}
                      <strong className="text-slate-900 dark:text-slate-100">
                        {activeScopeQuality.repeatedHeadersRemoved +
                          activeScopeQuality.summaryRowsRemoved +
                          activeScopeQuality.blankRowsRemoved}
                      </strong>
                    </span>
                    <span>
                      Rows with missing cells:{' '}
                      <strong className="text-slate-900 dark:text-slate-100">{activeScopeQuality.rowsWithMissingValues}</strong>
                    </span>
                  </div>
                </div>

                {activeScopeQuality.qualityScoreFormula && (
                  <p className="mt-1.5 font-mono text-[10px] text-slate-500 dark:text-slate-400">
                    Score Formula: {activeScopeQuality.qualityScoreFormula}
                  </p>
                )}

                {activeScopeQuality.issues.length > 0 ? (
                  <ul className="mt-2.5 list-disc space-y-1 pl-4 text-[11px] text-slate-600 dark:text-slate-300">
                    {activeScopeQuality.issues.map((issue, idx) => (
                      <li key={idx}>{issue}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-1.5 text-[11px] text-emerald-700 dark:text-emerald-300">
                    No duplicate rows, missing metric values, invalid dates, or messy summary rows detected in the active slice.
                  </p>
                )}
              </div>
            )}

            {activeReport.summary.exposureCompatibilityWarning && (
              <div className="flex items-start gap-2 rounded-xl border border-amber-300/75 bg-amber-50/85 px-4 py-3 text-xs text-amber-950 dark:border-amber-500/35 dark:bg-amber-950/30 dark:text-amber-100">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                <div>
                  <p className="font-semibold">Reach vs. Views Strict Metric Separation Active</p>
                  <p className="mt-0.5 text-[11px] leading-relaxed">
                    {activeReport.summary.exposureCompatibilityWarning}
                  </p>
                </div>
              </div>
            )}
          </section>

          {/* SECTION 3: FUNCTIONAL PLATFORM FILTER BAR */}
          <section
            aria-label="Platform Filter"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/90 bg-white/88 backdrop-blur-xl px-5 py-3.5 dark:border-slate-800/90 dark:bg-[#0A101F]/88"
          >
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 mr-1">
                <Filter className="h-3.5 w-3.5 text-cyan-500" />
                <span>Platform Filter:</span>
              </div>

              <button
                type="button"
                onClick={() => handleSelectFilterPlatform('ALL')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  activePlatformFilter === 'ALL'
                    ? 'bg-cyan-600 text-white dark:bg-cyan-500 dark:text-slate-950'
                    : 'border border-slate-200 bg-white text-slate-700 hover:border-cyan-500/40 dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-300'
                }`}
              >
                <span>All Platforms</span>
                <span className="font-mono text-[10px] opacity-80">
                  ({selectedScopePlatforms.length})
                </span>
              </button>

              {filterBarPlatforms.map((plat) => {
                const active = activePlatformFilter === plat;
                const cnt = uploadedCountsByPlatform[plat]?.rows ?? 0;
                return (
                  <button
                    key={plat}
                    type="button"
                    onClick={() => handleSelectFilterPlatform(plat)}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                      active
                        ? 'bg-cyan-600 text-white dark:bg-cyan-500 dark:text-slate-950'
                        : 'border border-slate-200 bg-white text-slate-700 hover:border-cyan-500/40 dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-300'
                    }`}
                  >
                    <PlatformIcon platform={plat} size={13} />
                    <span>{plat}</span>
                    <span className="font-mono text-[10px] opacity-75 tabular-nums">({cnt})</span>
                  </button>
                );
              })}
            </div>

            {scopedBaseData.rows.length > 0 && onUpdateReport && (
              <button
                type="button"
                disabled={isRefreshingAi}
                onClick={() => handleRefreshAiInsightsForScope()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:border-cyan-500/40 hover:text-cyan-700 disabled:opacity-50 dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-200"
              >
                <Sparkles className={`h-3.5 w-3.5 text-cyan-500 ${isRefreshingAi ? 'animate-spin' : ''}`} />
                <span>{isRefreshingAi ? 'Updating Insights...' : 'Refresh Platform AI Insights'}</span>
              </button>
            )}
          </section>

          {/* No Selection or Zero Matching Rows State */}
          {effectivePlatforms.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-white/80 p-10 text-center dark:border-slate-700 dark:bg-[#0A101F]/80">
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                No platforms currently selected for analysis
              </h3>
              <p className="mx-auto mt-1.5 max-w-md text-xs text-slate-500 dark:text-slate-400">
                Select one or more platforms in <strong>Select Platforms to Analyze</strong> above and click <strong>Apply Selection</strong> to run analytics.
              </p>
              <button
                type="button"
                onClick={() => {
                  const seed = uploadedPlatforms.length > 0 ? uploadedPlatforms : [...ALL_PLATFORMS];
                  setDraftPlatforms(seed);
                  setAppliedPlatforms(seed);
                  setSelectionClearedByUser(false);
                  persistLabState({ selectedPlatforms: seed, activePlatformFilter: 'ALL' });
                }}
                className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-cyan-600 px-4 py-2 text-xs font-semibold text-white hover:bg-cyan-500 dark:bg-cyan-500 dark:text-slate-950"
              >
                <Check className="h-3.5 w-3.5" />
                <span>Include Uploaded Platforms ({uploadedPlatforms.length})</span>
              </button>
            </div>
          ) : scopedBaseData.rows.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-white/80 p-10 text-center dark:border-slate-700 dark:bg-[#0A101F]/80">
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                No dataset rows match {effectivePlatforms.join(', ')}
              </h3>
              <p className="mx-auto mt-1.5 max-w-lg text-xs text-slate-500 dark:text-slate-400">
                Upload a CSV export for {effectivePlatforms.join(', ')}, or assign the platform on an existing file in <strong>Uploaded Datasets</strong> above.
              </p>
            </div>
          ) : (
            <>
              {/* File A vs File B Compare Datasets Mode */}
              {scopeMode === 'compare' && comparisonOptions.length >= 2 && (
                <section className="rounded-xl border border-violet-500/35 bg-white/88 backdrop-blur-xl p-6 space-y-5 dark:border-violet-400/30 dark:bg-[#0A101F]/88">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 pb-4 dark:border-slate-800/80">
                    <div className="flex items-center gap-2">
                      <GitCompare className="h-4 w-4 text-violet-500" />
                      <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                        File-to-File Dataset Comparison
                      </h3>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <select
                        aria-label="Dataset A"
                        value={compareLeftKey}
                        onChange={(e) => setCompareLeftKey(e.target.value)}
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-800 dark:bg-[#0D1528]"
                      >
                        {comparisonOptions.map((o) => (
                          <option key={o.key} value={o.key}>
                            A: {o.label}
                          </option>
                        ))}
                      </select>
                      <span className="text-slate-400">vs</span>
                      <select
                        aria-label="Dataset B"
                        value={compareRightKey}
                        onChange={(e) => setCompareRightKey(e.target.value)}
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-800 dark:bg-[#0D1528]"
                      >
                        {comparisonOptions.map((o) => (
                          <option key={o.key} value={o.key}>
                            B: {o.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {compareLeftStats && compareRightStats && (
                    <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                      {[
                        {
                          label: 'Total Views',
                          a: compareLeftStats.summary.totalViews,
                          b: compareRightStats.summary.totalViews,
                          suffix: '',
                        },
                        {
                          label: 'Avg Engagement',
                          a: compareLeftStats.summary.avgEngagementRate,
                          b: compareRightStats.summary.avgEngagementRate,
                          suffix: '%',
                        },
                        {
                          label: 'Total Saves',
                          a: compareLeftStats.summary.totalSaves,
                          b: compareRightStats.summary.totalSaves,
                          suffix: '',
                        },
                        {
                          label: 'Total Shares',
                          a: compareLeftStats.summary.totalShares,
                          b: compareRightStats.summary.totalShares,
                          suffix: '',
                        },
                      ].map((m) => {
                        const diff = m.a - m.b;
                        const pct = m.b > 0 ? ((diff / m.b) * 100).toFixed(1) : null;
                        return (
                          <div
                            key={m.label}
                            className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-[#0D1528]/70"
                          >
                            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                              {m.label}
                            </p>
                            <div className="mt-2 flex items-baseline justify-between gap-2 font-mono text-sm tabular-nums">
                              <span className="font-semibold text-cyan-700 dark:text-cyan-300">
                                A: {m.a.toLocaleString()}
                                {m.suffix}
                              </span>
                              <span className="text-violet-700 dark:text-violet-300">
                                B: {m.b.toLocaleString()}
                                {m.suffix}
                              </span>
                            </div>
                            <p
                              className={`mt-1.5 font-mono text-[11px] tabular-nums ${
                                diff >= 0
                                  ? 'text-teal-700 dark:text-teal-300'
                                  : 'text-rose-700 dark:text-rose-300'
                              }`}
                            >
                              {diff >= 0 ? '+' : ''}
                              {m.suffix === '%' ? diff.toFixed(2) : Math.round(diff).toLocaleString()}
                              {m.suffix}
                              {pct !== null && m.suffix !== '%' ? ` (${diff >= 0 ? '+' : ''}${pct}%)` : ''}
                            </p>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              )}

              {/* ================================================================= */}
              {/* MODE 1: SINGLE-PLATFORM DATASET ANALYSIS (1 platform active)      */}
              {/* ================================================================= */}
              {effectivePlatforms.length === 1 && singlePlatformStats && (
                <section className="space-y-6">
                  {/* Banner */}
                  <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200/90 bg-white/90 px-5 py-4 backdrop-blur-xl dark:border-slate-800 dark:bg-[#0A101F]/90">
                    <div className="flex items-center gap-3">
                      <PlatformIcon platform={singlePlatformStats.platform} size={24} />
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                            {singlePlatformStats.platform} Analytics
                          </h3>
                          <span className="rounded-md border border-cyan-500/30 bg-cyan-500/10 px-2 py-0.5 text-[10px] font-semibold text-cyan-800 dark:text-cyan-300">
                            Single-Platform Dataset Analysis
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                          {singlePlatformStats.totalPosts} posts across {scopedBaseData.files.length} dataset(s)
                          {singlePlatformStats.dateWindow
                            ? ` · ${singlePlatformStats.dateWindow.earliest} → ${singlePlatformStats.dateWindow.latest}`
                            : ''}
                          {' · '}Showing only metrics present in your uploaded {singlePlatformStats.platform} CSV(s).
                        </p>
                      </div>
                    </div>

                    {singlePlatformStats.unavailableMetrics.length > 0 && (
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Not in CSV: {singlePlatformStats.unavailableMetrics.join(', ')}
                      </p>
                    )}
                  </div>

                  {/* Single-Platform Formula & Provenance Disclosure */}
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200/80 bg-slate-50/75 px-3.5 py-2 text-[11px] text-slate-600 dark:border-slate-800 dark:bg-[#0D1528]/70 dark:text-slate-300">
                    <span>
                      <strong className="text-slate-800 dark:text-slate-100">Formula Disclosure:</strong>{' '}
                      Engagement Rate = (Likes + Comments + Shares + Saves) ÷{' '}
                      <span className="font-mono">
                        {singlePlatformStats.primaryExposureLabel !== 'None'
                          ? singlePlatformStats.primaryExposureLabel
                          : 'Exposure (Reach / Views / Impressions)'}
                      </span>{' '}
                      × 100. Counts are <span className="font-semibold text-teal-700 dark:text-teal-300">VERIFIED</span>; rates/averages are{' '}
                      <span className="font-semibold text-cyan-700 dark:text-cyan-300">DERIVED</span>.
                    </span>
                    {singlePlatformStats.unavailableMetrics.length > 0 && (
                      <span className="font-medium text-amber-700 dark:text-amber-300">
                        UNAVAILABLE: {singlePlatformStats.unavailableMetrics.join(', ')}
                      </span>
                    )}
                  </div>

                  {/* Single-Platform Dynamic Supported KPI Grid */}
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                    <div className="rounded-xl border border-slate-200/90 bg-white/85 p-4 backdrop-blur-xl dark:border-slate-800 dark:bg-[#0A101F]/85">
                      <div className="flex items-center justify-between gap-1">
                        <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                          Total Posts
                        </p>
                        <span className="rounded bg-teal-500/15 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-teal-700 dark:text-teal-300">
                          Verified
                        </span>
                      </div>
                      <p className="mt-1 font-mono text-2xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                        <AnimatedNumber value={singlePlatformStats.totalPosts} />
                      </p>
                    </div>

                    {singlePlatformStats.availability.hasViews && (
                      <div className="rounded-xl border border-slate-200/90 bg-white/85 p-4 backdrop-blur-xl dark:border-slate-800 dark:bg-[#0A101F]/85">
                        <div className="flex items-center justify-between gap-1">
                          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                            Total Views
                          </p>
                          <span className="rounded bg-teal-500/15 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-teal-700 dark:text-teal-300">
                            Verified
                          </span>
                        </div>
                        <p className="mt-1 font-mono text-2xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                          <AnimatedNumber value={singlePlatformStats.totalViews} />
                        </p>
                      </div>
                    )}

                    {singlePlatformStats.availability.hasImpressions && (
                      <div className="rounded-xl border border-slate-200/90 bg-white/85 p-4 backdrop-blur-xl dark:border-slate-800 dark:bg-[#0A101F]/85">
                        <div className="flex items-center justify-between gap-1">
                          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                            Total Impressions
                          </p>
                          <span className="rounded bg-teal-500/15 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-teal-700 dark:text-teal-300">
                            Verified
                          </span>
                        </div>
                        <p className="mt-1 font-mono text-2xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                          <AnimatedNumber value={singlePlatformStats.totalImpressions} />
                        </p>
                      </div>
                    )}

                    {singlePlatformStats.availability.hasReach && (
                      <div className="rounded-xl border border-slate-200/90 bg-white/85 p-4 backdrop-blur-xl dark:border-slate-800 dark:bg-[#0A101F]/85">
                        <div className="flex items-center justify-between gap-1">
                          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                            Total Reach
                          </p>
                          <span className="rounded bg-teal-500/15 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-teal-700 dark:text-teal-300">
                            Verified
                          </span>
                        </div>
                        <p className="mt-1 font-mono text-2xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                          <AnimatedNumber value={singlePlatformStats.totalReach} />
                        </p>
                      </div>
                    )}

                    {singlePlatformStats.availability.engagementCalculable && (
                      <div className="rounded-xl border border-slate-200/90 bg-white/85 p-4 backdrop-blur-xl dark:border-slate-800 dark:bg-[#0A101F]/85">
                        <div className="flex items-center justify-between gap-1">
                          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                            Engagement Rate
                          </p>
                          <span className="rounded bg-cyan-500/15 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-cyan-700 dark:text-cyan-300">
                            Derived
                          </span>
                        </div>
                        <p className="mt-1 font-mono text-2xl font-semibold text-cyan-700 dark:text-cyan-400 tabular-nums">
                          <AnimatedNumber
                            value={singlePlatformStats.avgEngagementRate}
                            decimals={2}
                            suffix="%"
                          />
                        </p>
                      </div>
                    )}

                    {(singlePlatformStats.availability.hasLikes ||
                      singlePlatformStats.availability.hasComments ||
                      singlePlatformStats.availability.hasShares ||
                      singlePlatformStats.availability.hasSaves) && (
                      <div className="rounded-xl border border-slate-200/90 bg-white/85 p-4 backdrop-blur-xl dark:border-slate-800 dark:bg-[#0A101F]/85">
                        <div className="flex items-center justify-between gap-1">
                          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                            Total Engagement
                          </p>
                          <span className="rounded bg-cyan-500/15 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-cyan-700 dark:text-cyan-300">
                            Derived
                          </span>
                        </div>
                        <p className="mt-1 font-mono text-2xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                          <AnimatedNumber value={singlePlatformStats.totalInteractions} />
                        </p>
                      </div>
                    )}

                    {singlePlatformStats.availability.hasLikes && (
                      <div className="rounded-xl border border-slate-200/90 bg-white/85 p-4 backdrop-blur-xl dark:border-slate-800 dark:bg-[#0A101F]/85">
                        <div className="flex items-center justify-between gap-1">
                          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                            Likes
                          </p>
                          <span className="rounded bg-teal-500/15 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-teal-700 dark:text-teal-300">
                            Verified
                          </span>
                        </div>
                        <p className="mt-1 font-mono text-2xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                          <AnimatedNumber value={singlePlatformStats.totalLikes} />
                        </p>
                      </div>
                    )}

                    {singlePlatformStats.availability.hasComments && (
                      <div className="rounded-xl border border-slate-200/90 bg-white/85 p-4 backdrop-blur-xl dark:border-slate-800 dark:bg-[#0A101F]/85">
                        <div className="flex items-center justify-between gap-1">
                          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                            Comments
                          </p>
                          <span className="rounded bg-teal-500/15 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-teal-700 dark:text-teal-300">
                            Verified
                          </span>
                        </div>
                        <p className="mt-1 font-mono text-2xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                          <AnimatedNumber value={singlePlatformStats.totalComments} />
                        </p>
                      </div>
                    )}

                    {singlePlatformStats.availability.hasShares && (
                      <div className="rounded-xl border border-slate-200/90 bg-white/85 p-4 backdrop-blur-xl dark:border-slate-800 dark:bg-[#0A101F]/85">
                        <div className="flex items-center justify-between gap-1">
                          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                            Shares
                          </p>
                          <span className="rounded bg-teal-500/15 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-teal-700 dark:text-teal-300">
                            Verified
                          </span>
                        </div>
                        <p className="mt-1 font-mono text-2xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                          <AnimatedNumber value={singlePlatformStats.totalShares} />
                        </p>
                      </div>
                    )}

                    {singlePlatformStats.availability.hasSaves && (
                      <div className="rounded-xl border border-slate-200/90 bg-white/85 p-4 backdrop-blur-xl dark:border-slate-800 dark:bg-[#0A101F]/85">
                        <div className="flex items-center justify-between gap-1">
                          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                            Saves
                          </p>
                          <span className="rounded bg-teal-500/15 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-teal-700 dark:text-teal-300">
                            Verified
                          </span>
                        </div>
                        <p className="mt-1 font-mono text-2xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                          <AnimatedNumber value={singlePlatformStats.totalSaves} />
                        </p>
                      </div>
                    )}

                    {singlePlatformStats.availability.hasFollowerGain && (
                      <div className="rounded-xl border border-slate-200/90 bg-white/85 p-4 backdrop-blur-xl dark:border-slate-800 dark:bg-[#0A101F]/85">
                        <div className="flex items-center justify-between gap-1">
                          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                            Follower Growth
                          </p>
                          <span className="rounded bg-teal-500/15 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-teal-700 dark:text-teal-300">
                            Verified
                          </span>
                        </div>
                        <p className="mt-1 font-mono text-2xl font-semibold text-teal-700 dark:text-teal-300 tabular-nums">
                          +<AnimatedNumber value={singlePlatformStats.totalFollowerGain} />
                        </p>
                      </div>
                    )}

                    {singlePlatformStats.availability.hasClicks && (
                      <div className="rounded-xl border border-slate-200/90 bg-white/85 p-4 backdrop-blur-xl dark:border-slate-800 dark:bg-[#0A101F]/85">
                        <div className="flex items-center justify-between gap-1">
                          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                            Link Clicks
                          </p>
                          <span className="rounded bg-teal-500/15 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-teal-700 dark:text-teal-300">
                            Verified
                          </span>
                        </div>
                        <p className="mt-1 font-mono text-2xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                          <AnimatedNumber value={singlePlatformStats.totalClicks} />
                        </p>
                      </div>
                    )}

                    {singlePlatformStats.availability.hasWatchTime && (
                      <div className="rounded-xl border border-slate-200/90 bg-white/85 p-4 backdrop-blur-xl dark:border-slate-800 dark:bg-[#0A101F]/85">
                        <div className="flex items-center justify-between gap-1">
                          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                            Watch Time (min)
                          </p>
                          <span className="rounded bg-teal-500/15 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-teal-700 dark:text-teal-300">
                            Verified
                          </span>
                        </div>
                        <p className="mt-1 font-mono text-2xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                          <AnimatedNumber value={singlePlatformStats.totalWatchTimeMinutes} />
                        </p>
                      </div>
                    )}

                    {singlePlatformStats.availability.hasCtr && (
                      <div className="rounded-xl border border-slate-200/90 bg-white/85 p-4 backdrop-blur-xl dark:border-slate-800 dark:bg-[#0A101F]/85">
                        <div className="flex items-center justify-between gap-1">
                          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                            Avg CTR
                          </p>
                          <span className="rounded bg-cyan-500/15 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-cyan-700 dark:text-cyan-300">
                            Derived
                          </span>
                        </div>
                        <p className="mt-1 font-mono text-2xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                          <AnimatedNumber value={singlePlatformStats.avgCtr} decimals={2} suffix="%" />
                        </p>
                      </div>
                    )}
                  </div>

                  {/* Single-Platform Visualizations + Format Breakdown */}
                  <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                    <div className="rounded-xl border border-slate-200/90 bg-white/85 backdrop-blur-xl p-6 lg:col-span-7 dark:border-slate-800/90 dark:bg-[#0A101F]/85">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {singlePlatformStats.platform} Performance Timeline &amp; Trends
                          </h3>
                          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                            Switch between timeline trajectory, efficiency scatter, and format share
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <div className="flex items-center gap-1 rounded-lg bg-slate-100/90 p-1 dark:bg-[#060A15]">
                            {(
                              [
                                { id: 'trajectory', label: 'Trend Line' },
                                { id: 'scatter', label: 'Scatter' },
                                { id: 'share', label: 'Format Share' },
                              ] as const
                            ).map((ct) => {
                              const active = chartType === ct.id;
                              return (
                                <button
                                  key={ct.id}
                                  type="button"
                                  onClick={() => setChartType(ct.id)}
                                  className={`relative rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                                    active
                                      ? 'text-slate-900 dark:text-cyan-200'
                                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                                  }`}
                                >
                                  {active && (
                                    <motion.span
                                      layoutId="single-chart-type"
                                      transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                                      className="absolute inset-0 rounded-md bg-white shadow-xs dark:bg-[#131D35] dark:ring-1 dark:ring-cyan-400/25"
                                    />
                                  )}
                                  <span className="relative z-10">{ct.label}</span>
                                </button>
                              );
                            })}
                          </div>

                          {chartType === 'trajectory' && timelineRows.length >= 2 && (
                            <>
                              <button
                                type="button"
                                onClick={togglePlayback}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-200 whitespace-nowrap"
                              >
                                {isPlaying ? (
                                  <>
                                    <Pause className="h-3 w-3 text-cyan-400" />
                                    <span>Pause</span>
                                  </>
                                ) : (
                                  <>
                                    <Play className="h-3 w-3 text-cyan-400" />
                                    <span>Play</span>
                                  </>
                                )}
                              </button>
                              {playIndex !== null && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setPlayIndex(0);
                                    setIsPlaying(true);
                                  }}
                                  aria-label="Replay timeline"
                                  className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 hover:bg-slate-50 dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-400"
                                >
                                  <RotateCcw className="h-3 w-3" />
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </div>

                      {chartType === 'trajectory' && (
                        <>
                          {timelineRows.length < 2 ? (
                            <div className="mt-6 rounded-xl border border-dashed border-slate-200 p-8 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                              At least 2 posts are needed to render a {singlePlatformStats.platform} timeline chart. Upload additional rows or widen the date filter.
                            </div>
                          ) : (
                            <>
                              <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                                <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100/90 p-1 dark:bg-[#060A15]">
                                  {availableSingleChartMetrics.map((m) => {
                                    const active = chartMetric === m;
                                    return (
                                      <button
                                        key={m}
                                        type="button"
                                        onClick={() => setChartMetric(m)}
                                        className={`relative rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                                          active
                                            ? 'bg-white text-slate-900 shadow-xs dark:bg-[#131D35] dark:text-cyan-200'
                                            : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                                        }`}
                                      >
                                        {METRIC_LABELS[m].label}
                                      </button>
                                    );
                                  })}
                                </div>

                                {focusedPoint && (
                                  <div className="text-right text-xs">
                                    <p className="font-medium text-slate-900 dark:text-slate-100 truncate max-w-[230px]">
                                      {focusedPoint.row.title}
                                    </p>
                                    <p className="font-mono text-cyan-700 dark:text-cyan-400 tabular-nums">
                                      {focusedPoint.row.date} · {focusedPoint.val.toLocaleString()}
                                      {METRIC_LABELS[chartMetric].suffix}
                                    </p>
                                  </div>
                                )}
                              </div>

                              <div className="mt-4">
                                <svg
                                  viewBox={`0 0 ${chartGeom.W} ${chartGeom.H}`}
                                  className="h-56 w-full select-none overflow-visible"
                                  role="img"
                                  aria-label={`${singlePlatformStats.platform} ${METRIC_LABELS[chartMetric].label} timeline`}
                                  onMouseLeave={() => setHoveredIdx(null)}
                                >
                                  <defs>
                                    <linearGradient id="singlePlatArea" x1="0" y1="0" x2="0" y2="1">
                                      <stop offset="0%" stopColor={singleColorHex} stopOpacity="0.28" />
                                      <stop offset="100%" stopColor={singleColorHex} stopOpacity="0.01" />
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
                                          strokeWidth="1"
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
                                    <path d={chartGeom.areaPath} fill="url(#singlePlatArea)" />
                                  )}
                                  {chartGeom.linePath && (
                                    <motion.path
                                      key={`single-line-${singlePlatformStats.platform}-${chartMetric}-${timelineRows.length}`}
                                      d={chartGeom.linePath}
                                      fill="none"
                                      stroke={singleColorHex}
                                      strokeWidth="2.4"
                                      strokeLinecap="round"
                                      strokeLinejoin="round"
                                      initial={{ pathLength: 0 }}
                                      animate={{ pathLength: 1 }}
                                      transition={{ duration: 0.8 }}
                                    />
                                  )}

                                  {focusedPoint && (
                                    <line
                                      x1={focusedPoint.x}
                                      y1={chartGeom.padT}
                                      x2={focusedPoint.x}
                                      y2={chartGeom.padT + chartGeom.plotH}
                                      stroke={singleColorHex}
                                      strokeWidth="1"
                                      strokeDasharray="3 3"
                                      opacity="0.7"
                                    />
                                  )}

                                  {chartGeom.points.map((p, i) => {
                                    const isFocused = focusedPoint?.idx === i;
                                    const showLabel =
                                      chartGeom.points.length <= 8 ||
                                      i === 0 ||
                                      i === chartGeom.points.length - 1 ||
                                      i % Math.ceil(chartGeom.points.length / 6) === 0;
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
                                        <circle
                                          cx={p.x}
                                          cy={p.y}
                                          r={isFocused ? 4.5 : 3}
                                          fill={isFocused ? singleColorHex : '#ffffff'}
                                          stroke={singleColorHex}
                                          strokeWidth="2"
                                        />
                                        {showLabel && (
                                          <text
                                            x={p.x}
                                            y={chartGeom.H - 10}
                                            textAnchor="middle"
                                            className="fill-slate-400 font-mono text-[10px]"
                                          >
                                            {p.row.date.slice(5)}
                                          </text>
                                        )}
                                      </g>
                                    );
                                  })}
                                </svg>
                              </div>
                            </>
                          )}
                        </>
                      )}

                      {chartType === 'scatter' && (
                        <div className="mt-4">
                          {timelineRows.length < 2 || !singlePlatformStats.availability.engagementCalculable ? (
                            <div className="rounded-xl border border-dashed border-slate-200 p-8 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                              Insufficient exposure + interaction columns or fewer than 2 posts to plot an efficiency scatter chart.
                            </div>
                          ) : (
                            <>
                              <div className="mb-2 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                                <span>
                                  X: {singlePlatformStats.primaryExposureLabel} · Y: Engagement Rate (%)
                                </span>
                                {focusedScatter && (
                                  <span className="font-mono text-cyan-700 dark:text-cyan-300 truncate max-w-[240px] tabular-nums">
                                    {focusedScatter.row.title} ({focusedScatter.row.engagementRate}%)
                                  </span>
                                )}
                              </div>
                              <svg
                                viewBox={`0 0 ${scatterGeom.W} ${scatterGeom.H}`}
                                className="h-56 w-full select-none overflow-visible"
                                role="img"
                                aria-label="Post efficiency scatter plot"
                                onMouseLeave={() => setHoveredScatterIdx(null)}
                              >
                                {[0, 0.5, 1].map((t) => {
                                  const y = scatterGeom.padT + scatterGeom.plotH * (1 - t);
                                  return (
                                    <g key={t}>
                                      <line
                                        x1={scatterGeom.padL}
                                        y1={y}
                                        x2={scatterGeom.W - scatterGeom.padR}
                                        y2={y}
                                        stroke="currentColor"
                                        className="text-slate-200 dark:text-slate-800/80"
                                        strokeDasharray={t === 0 ? undefined : '3 4'}
                                      />
                                      <text
                                        x={scatterGeom.padL - 8}
                                        y={y + 3}
                                        textAnchor="end"
                                        className="fill-slate-400 font-mono text-[10px]"
                                      >
                                        {(scatterGeom.maxEr * t).toFixed(1)}%
                                      </text>
                                    </g>
                                  );
                                })}
                                {scatterGeom.points.map((pt, i) => {
                                  const active = focusedScatter?.idx === i;
                                  return (
                                    <circle
                                      key={`${pt.row.title}-${i}`}
                                      cx={pt.x}
                                      cy={pt.y}
                                      r={pt.r}
                                      fill={active ? singleColorHex : '#A78BFA'}
                                      fillOpacity={active ? 0.95 : 0.72}
                                      stroke="#0A101F"
                                      strokeWidth={active ? 2 : 1}
                                      className="cursor-pointer"
                                      onMouseEnter={() => setHoveredScatterIdx(i)}
                                    />
                                  );
                                })}
                              </svg>
                            </>
                          )}
                        </div>
                      )}

                      {chartType === 'share' && (
                        <div className="mt-5 grid grid-cols-1 items-center gap-6 sm:grid-cols-2">
                          <div className="flex justify-center">
                            <svg
                              viewBox="0 0 160 160"
                              className="h-44 w-44"
                              role="img"
                              aria-label="Format interaction share doughnut chart"
                            >
                              <circle
                                cx="80"
                                cy="80"
                                r="56"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="18"
                                className="text-slate-100 dark:text-slate-800/60"
                              />
                              <g transform="rotate(-90 80 80)">
                                {doughnutSlices.map((s, idx) => (
                                  <circle
                                    key={s.label}
                                    cx="80"
                                    cy="80"
                                    r="56"
                                    fill="none"
                                    stroke={s.color}
                                    strokeWidth={hoveredSliceIdx === idx ? 21 : 18}
                                    strokeDasharray={`${s.dash} ${s.circumference}`}
                                    strokeDashoffset={-s.offset}
                                    className="cursor-pointer transition-all"
                                    onMouseEnter={() => setHoveredSliceIdx(idx)}
                                    onMouseLeave={() => setHoveredSliceIdx(null)}
                                  />
                                ))}
                              </g>
                              <text
                                x="80"
                                y="76"
                                textAnchor="middle"
                                className="fill-slate-900 dark:fill-slate-100 font-mono text-sm font-semibold"
                              >
                                {hoveredSliceIdx !== null && doughnutSlices[hoveredSliceIdx]
                                  ? `${doughnutSlices[hoveredSliceIdx].pct}%`
                                  : `${activeBreakdown.length}`}
                              </text>
                              <text
                                x="80"
                                y="94"
                                textAnchor="middle"
                                className="fill-slate-400 text-[10px]"
                              >
                                {hoveredSliceIdx !== null && doughnutSlices[hoveredSliceIdx]
                                  ? doughnutSlices[hoveredSliceIdx].label
                                  : 'Formats'}
                              </text>
                            </svg>
                          </div>

                          <div className="space-y-2">
                            {doughnutSlices.map((s, idx) => (
                              <button
                                key={s.label}
                                type="button"
                                onMouseEnter={() => setHoveredSliceIdx(idx)}
                                onMouseLeave={() => setHoveredSliceIdx(null)}
                                onClick={() =>
                                  setTableFilter((prev) => (prev === s.label ? 'All' : s.label))
                                }
                                className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs hover:bg-slate-50 dark:hover:bg-slate-800/60"
                              >
                                <span className="flex items-center gap-2 font-medium text-slate-800 dark:text-slate-200">
                                  <span
                                    className="h-2.5 w-2.5 rounded-xs"
                                    style={{ backgroundColor: s.color }}
                                  />
                                  <span>{s.label}</span>
                                </span>
                                <span className="font-mono text-slate-600 dark:text-slate-400 tabular-nums">
                                  {s.pct}% · {s.totalInteractions.toLocaleString()}
                                </span>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Right Column: Content Format Analysis + Top Posts */}
                    <div className="space-y-6 lg:col-span-5">
                      <div className="rounded-xl border border-slate-200/90 bg-white/85 backdrop-blur-xl p-6 dark:border-slate-800/90 dark:bg-[#0A101F]/85">
                        <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {singlePlatformStats.platform} Content Format Analysis
                        </h3>
                        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                          Click any format bar to filter rankings below
                        </p>

                        <div className="mt-4 space-y-3">
                          {singlePlatformStats.formatBreakdown.map((item) => {
                            const pct = Math.max(
                              8,
                              Math.round((item.avgEngagementRate / maxBreakdownEr) * 100)
                            );
                            const isFiltered = tableFilter === item.label;
                            return (
                              <button
                                key={item.label}
                                type="button"
                                onClick={() =>
                                  setTableFilter((prev) =>
                                    prev === item.label ? 'All' : item.label
                                  )
                                }
                                className={`block w-full rounded-lg p-2 text-left transition-colors ${
                                  isFiltered
                                    ? 'bg-cyan-50/80 dark:bg-cyan-500/12'
                                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/45'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2 text-xs">
                                  <span className="font-medium text-slate-800 dark:text-slate-200">
                                    {item.label}{' '}
                                    <span className="text-slate-400 tabular-nums">
                                      ({item.posts})
                                    </span>
                                  </span>
                                  <span className="font-mono font-medium text-slate-900 dark:text-slate-100 tabular-nums">
                                    {singlePlatformStats.availability.engagementCalculable
                                      ? `${item.avgEngagementRate}% ER`
                                      : `${item.totalInteractions.toLocaleString()} int.`}
                                  </span>
                                </div>
                                <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-[#060A15]">
                                  <div
                                    className="h-full rounded-full transition-all"
                                    style={{
                                      width: `${pct}%`,
                                      backgroundColor: singleColorHex,
                                    }}
                                  />
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="rounded-xl border border-slate-200/90 bg-white/85 backdrop-blur-xl p-5 dark:border-slate-800/90 dark:bg-[#0A101F]/85">
                        <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                          Top-Performing {singlePlatformStats.platform} Posts
                        </h3>
                        <div className="mt-3 space-y-2">
                          {singlePlatformStats.topPosts.slice(0, 4).map((post, idx) => (
                            <div
                              key={`${post.title}-${idx}`}
                              className="flex items-center justify-between gap-3 rounded-lg border border-slate-200/70 bg-slate-50/70 px-3 py-2 text-xs dark:border-slate-800 dark:bg-[#0D1528]"
                            >
                              <div className="min-w-0">
                                <p className="truncate font-semibold text-slate-900 dark:text-slate-100">
                                  {post.title}
                                </p>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                  {post.date} · {post.format}
                                </p>
                              </div>
                              <div className="shrink-0 text-right font-mono tabular-nums">
                                {singlePlatformStats.availability.engagementCalculable && (
                                  <p className="font-semibold text-cyan-700 dark:text-cyan-300">
                                    {post.engagementRate}%
                                  </p>
                                )}
                                <p className="text-[10px] text-slate-500 dark:text-slate-400">
                                  {(post.likes + post.comments + post.shares + post.saves).toLocaleString()} int.
                                </p>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                </section>
              )}

              {/* ================================================================= */}
              {/* MODE 2: CROSS-PLATFORM DATASET COMPARISON (2+ platforms active)   */}
              {/* ================================================================= */}
              {effectivePlatforms.length >= 2 && crossPlatformComparison && (
                <section className="space-y-6">
                  {/* Comparison Header & Compatibility Notice */}
                  <div className="rounded-xl border border-violet-500/30 bg-white/90 p-5 backdrop-blur-xl space-y-3 dark:border-violet-400/25 dark:bg-[#0A101F]/90">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <GitCompare className="h-4 w-4 text-violet-500" />
                          <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                            Cross-Platform Dataset Comparison
                          </h3>
                          <span className="rounded-md border border-violet-500/30 bg-violet-500/10 px-2 py-0.5 text-[10px] font-semibold text-violet-800 dark:text-violet-300">
                            {effectivePlatforms.join(' vs ')}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                          Comparing compatible interaction, engagement rate, and growth metrics strictly across your selected datasets ({scopedBaseData.rows.length} rows).
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {effectivePlatforms.map((plat) => (
                          <button
                            key={plat}
                            type="button"
                            onClick={() => handleSelectFilterPlatform(plat)}
                            title={`Isolate ${plat} Analytics`}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-cyan-500/50 dark:border-slate-700 dark:bg-[#0D1528] dark:text-slate-200"
                          >
                            <PlatformIcon platform={plat} size={13} />
                            <span>{plat}</span>
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="rounded-lg border border-amber-500/25 bg-amber-50/75 px-3.5 py-2.5 text-xs text-amber-950 space-y-1 dark:border-amber-400/25 dark:bg-amber-950/25 dark:text-amber-200">
                      <p className="font-semibold">
                        Metric Definition, Formula &amp; Cross-Platform Compatibility Disclosure
                      </p>
                      <p>
                        • <strong>Formula:</strong> Engagement Rate = (Likes + Comments + Shares + Saves) ÷ Native Exposure × 100.
                        Direct CSV totals are <strong>VERIFIED</strong>; rates/averages are <strong>DERIVED</strong>; missing columns are <strong>UNAVAILABLE</strong>.
                      </p>
                      <p>
                        • <strong>Compatibility Warning:</strong> Instagram Reach (unique accounts), YouTube Views (playback counts), and LinkedIn Impressions (feed appearances) are not identical 1:1 measurements—compare per-platform rates with their native denominators rather than summing raw exposure blindly.
                      </p>
                      {crossPlatformComparison.metricCompatibilityNotices.map((note, idx) => (
                        <p key={idx}>• {note}</p>
                      ))}
                    </div>
                  </div>

                  {/* Best-Performing Platform By Metric */}
                  {crossPlatformComparison.bestByMetric.length > 0 && (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                      {crossPlatformComparison.bestByMetric.map((best) => (
                        <div
                          key={best.label}
                          className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/90 bg-white/85 px-4 py-3.5 backdrop-blur-xl dark:border-slate-800 dark:bg-[#0A101F]/85"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                              <Award className="h-3.5 w-3.5 text-amber-500" />
                              <span>{best.label}</span>
                            </div>
                            <div className="mt-1.5 flex items-center gap-2">
                              <PlatformIcon platform={best.platform} size={16} />
                              <span className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                                {best.platform}
                              </span>
                            </div>
                          </div>
                          <span className="font-mono text-xs font-semibold text-cyan-700 dark:text-cyan-300 tabular-nums">
                            {best.valueDisplay}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Platform-Wise KPI Comparison Grid */}
                  <div
                    className={`grid grid-cols-1 gap-4 ${
                      crossPlatformComparison.perPlatform.length === 2
                        ? 'md:grid-cols-2'
                        : 'md:grid-cols-3'
                    }`}
                  >
                    {crossPlatformComparison.perPlatform.map((pStats) => (
                      <div
                        key={pStats.platform}
                        className="rounded-xl border border-slate-200/90 bg-white/88 p-5 backdrop-blur-xl space-y-3 dark:border-slate-800 dark:bg-[#0A101F]/88"
                      >
                        <div className="flex items-center justify-between gap-2 border-b border-slate-200/70 pb-3 dark:border-slate-800/80">
                          <div className="flex items-center gap-2">
                            <PlatformIcon platform={pStats.platform} size={18} />
                            <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                              {pStats.platform}
                            </h4>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleSelectFilterPlatform(pStats.platform)}
                            className="text-[11px] font-medium text-cyan-700 hover:underline dark:text-cyan-300"
                          >
                            Focus →
                          </button>
                        </div>

                        {pStats.totalPosts === 0 ? (
                          <p className="py-4 text-xs text-slate-500 dark:text-slate-400">
                            No uploaded CSV rows assigned to {pStats.platform} in this scope.
                          </p>
                        ) : (
                          <div className="grid grid-cols-2 gap-2.5 text-xs">
                            <div className="rounded-lg bg-slate-50/80 p-2.5 dark:bg-[#0D1528]">
                              <div className="flex items-center justify-between gap-1">
                                <p className="text-[10px] text-slate-500 dark:text-slate-400">Posts</p>
                                <span className="text-[9px] font-semibold uppercase text-teal-700 dark:text-teal-300">Verified</span>
                              </div>
                              <p className="mt-0.5 font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                                {pStats.totalPosts}
                              </p>
                            </div>
                            <div className="rounded-lg bg-slate-50/80 p-2.5 dark:bg-[#0D1528]">
                              <div className="flex items-center justify-between gap-1">
                                <p className="text-[10px] text-slate-500 dark:text-slate-400">
                                  {pStats.primaryExposureLabel !== 'None'
                                    ? `${pStats.primaryExposureLabel} (Native)`
                                    : 'Exposure'}
                                </p>
                                <span className={`text-[9px] font-semibold uppercase ${pStats.primaryExposureLabel !== 'None' ? 'text-teal-700 dark:text-teal-300' : 'text-amber-700 dark:text-amber-300'}`}>
                                  {pStats.primaryExposureLabel !== 'None' ? 'Verified' : 'Unavailable'}
                                </span>
                              </div>
                              <p className="mt-0.5 font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                                {pStats.primaryExposureLabel !== 'None'
                                  ? pStats.primaryExposureValue.toLocaleString()
                                  : 'Unavailable'}
                              </p>
                            </div>
                            <div className="rounded-lg bg-slate-50/80 p-2.5 dark:bg-[#0D1528]">
                              <div className="flex items-center justify-between gap-1">
                                <p className="text-[10px] text-slate-500 dark:text-slate-400">
                                  Avg Eng. Rate
                                </p>
                                <span className={`text-[9px] font-semibold uppercase ${pStats.availability.engagementCalculable ? 'text-cyan-700 dark:text-cyan-300' : 'text-amber-700 dark:text-amber-300'}`}>
                                  {pStats.availability.engagementCalculable ? 'Derived' : 'Unavailable'}
                                </span>
                              </div>
                              <p className="mt-0.5 font-mono text-sm font-semibold text-cyan-700 dark:text-cyan-300 tabular-nums">
                                {pStats.availability.engagementCalculable
                                  ? `${pStats.avgEngagementRate}%`
                                  : 'Unavailable'}
                              </p>
                            </div>
                            <div className="rounded-lg bg-slate-50/80 p-2.5 dark:bg-[#0D1528]">
                              <div className="flex items-center justify-between gap-1">
                                <p className="text-[10px] text-slate-500 dark:text-slate-400">
                                  Interactions
                                </p>
                                <span className="text-[9px] font-semibold uppercase text-cyan-700 dark:text-cyan-300">Derived</span>
                              </div>
                              <p className="mt-0.5 font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                                {pStats.totalInteractions.toLocaleString()}
                              </p>
                            </div>
                            <div className="rounded-lg bg-slate-50/80 p-2.5 dark:bg-[#0D1528]">
                              <div className="flex items-center justify-between gap-1">
                                <p className="text-[10px] text-slate-500 dark:text-slate-400">
                                  Saves / Shares
                                </p>
                                <span className={`text-[9px] font-semibold uppercase ${pStats.availability.hasSaves || pStats.availability.hasShares ? 'text-teal-700 dark:text-teal-300' : 'text-amber-700 dark:text-amber-300'}`}>
                                  {pStats.availability.hasSaves || pStats.availability.hasShares ? 'Verified' : 'Unavailable'}
                                </span>
                              </div>
                              <p className="mt-0.5 font-mono text-xs font-medium text-slate-800 dark:text-slate-200 tabular-nums">
                                {pStats.availability.hasSaves ? pStats.totalSaves.toLocaleString() : 'N/A'} /{' '}
                                {pStats.availability.hasShares ? pStats.totalShares.toLocaleString() : 'N/A'}
                              </p>
                            </div>
                            <div className="rounded-lg bg-slate-50/80 p-2.5 dark:bg-[#0D1528]">
                              <div className="flex items-center justify-between gap-1">
                                <p className="text-[10px] text-slate-500 dark:text-slate-400">
                                  Follower Growth
                                </p>
                                <span className={`text-[9px] font-semibold uppercase ${pStats.availability.hasFollowerGain ? 'text-teal-700 dark:text-teal-300' : 'text-amber-700 dark:text-amber-300'}`}>
                                  {pStats.availability.hasFollowerGain ? 'Verified' : 'Unavailable'}
                                </span>
                              </div>
                              <p className="mt-0.5 font-mono text-xs font-semibold text-teal-700 dark:text-teal-300 tabular-nums">
                                {pStats.availability.hasFollowerGain
                                  ? `+${pStats.totalFollowerGain.toLocaleString()}`
                                  : 'Unavailable'}
                              </p>
                            </div>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>

                  {/* Multi-Platform Charts: Metric Comparison Bars + Performance Timeline */}
                  <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                    {/* Bar Comparison Chart */}
                    <div className="rounded-xl border border-slate-200/90 bg-white/88 backdrop-blur-xl p-6 lg:col-span-5 dark:border-slate-800 dark:bg-[#0A101F]/88">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <BarChart3 className="h-4 w-4 text-cyan-500" />
                          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                            Platform Engagement &amp; Growth Comparison
                          </h3>
                        </div>
                      </div>

                      <div className="mt-3 flex flex-wrap gap-1">
                        {CROSS_BAR_METRICS.map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => setCrossBarMetric(m.id)}
                            className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                              crossBarMetric === m.id
                                ? 'bg-cyan-600 text-white dark:bg-cyan-500/20 dark:text-cyan-300 dark:ring-1 dark:ring-cyan-400/40'
                                : 'border border-slate-200 bg-white text-slate-600 dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-400'
                            }`}
                          >
                            {m.label}
                          </button>
                        ))}
                      </div>

                      {activePlatformCountWithData < 2 ? (
                        <div className="mt-6 rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                          Need uploaded datasets for at least 2 selected platforms to plot a cross-platform comparison chart.
                        </div>
                      ) : (
                        <div className="mt-5 space-y-3.5">
                          {(() => {
                            const vals = crossPlatformComparison.perPlatform.map((s) => s[crossBarMetric]);
                            const maxV = Math.max(...vals, 1);
                            const barMeta = CROSS_BAR_METRICS.find((m) => m.id === crossBarMetric)!;
                            return crossPlatformComparison.perPlatform.map((s) => {
                              const isUnavailable =
                                (crossBarMetric === 'avgEngagementRate' && !s.availability.engagementCalculable) ||
                                (crossBarMetric === 'totalSaves' && !s.availability.hasSaves) ||
                                (crossBarMetric === 'totalShares' && !s.availability.hasShares) ||
                                (crossBarMetric === 'totalLikes' && !s.availability.hasLikes) ||
                                (crossBarMetric === 'totalFollowerGain' && !s.availability.hasFollowerGain);
                              const rawVal = s[crossBarMetric];
                              const pct = isUnavailable ? 0 : Math.max(5, Math.round((rawVal / maxV) * 100));
                              const color = getPlatformHex(s.platform);

                              return (
                                <div key={s.platform} className="space-y-1">
                                  <div className="flex items-center justify-between text-xs">
                                    <span className="flex items-center gap-1.5 font-medium text-slate-800 dark:text-slate-200">
                                      <PlatformIcon platform={s.platform} size={13} />
                                      <span>{s.platform}</span>
                                    </span>
                                    <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                                      {s.totalPosts === 0
                                        ? 'No CSV'
                                        : isUnavailable
                                        ? 'Not in CSV'
                                        : `${rawVal.toLocaleString()}${barMeta.suffix}`}
                                    </span>
                                  </div>
                                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-[#060A15]">
                                    {!isUnavailable && s.totalPosts > 0 && (
                                      <div
                                        className="h-full rounded-full transition-all duration-500"
                                        style={{ width: `${pct}%`, backgroundColor: color }}
                                      />
                                    )}
                                  </div>
                                </div>
                              );
                            });
                          })()}
                        </div>
                      )}
                    </div>

                    {/* Multi-Platform Performance Timeline */}
                    <div className="rounded-xl border border-slate-200/90 bg-white/88 backdrop-blur-xl p-6 lg:col-span-7 dark:border-slate-800 dark:bg-[#0A101F]/88">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <TrendingUp className="h-4 w-4 text-violet-500" />
                          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                            Platform-Wise Performance Timeline
                          </h3>
                        </div>

                        <div className="flex items-center gap-1 rounded-lg bg-slate-100/90 p-1 dark:bg-[#060A15]">
                          {(
                            [
                              { id: 'engagementRate', label: 'Eng. Rate %' },
                              { id: 'interactions', label: 'Interactions' },
                              { id: 'followerGain', label: 'Follower Growth' },
                            ] as const
                          ).map((tm) => (
                            <button
                              key={tm.id}
                              type="button"
                              onClick={() => setCrossTimelineMetric(tm.id)}
                              className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                                crossTimelineMetric === tm.id
                                  ? 'bg-white text-slate-900 shadow-xs dark:bg-[#131D35] dark:text-cyan-200'
                                  : 'text-slate-600 dark:text-slate-400'
                              }`}
                            >
                              {tm.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {crossTimelineMetric === 'followerGain' &&
                      !crossPlatformComparison.hasFollowerGrowthComparison ? (
                        <div className="mt-6 rounded-xl border border-dashed border-slate-200 p-8 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                          Follower growth columns are required in at least 2 selected platform CSVs to compare audience growth over time.
                        </div>
                      ) : crossTimelineGeom.dates.length < 2 ? (
                        <div className="mt-6 rounded-xl border border-dashed border-slate-200 p-8 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                          Insufficient dated rows across selected platforms (at least 2 distinct valid dates required) to render a cross-platform performance timeline.
                        </div>
                      ) : (
                        <>
                          <div className="mt-3 flex flex-wrap items-center gap-3 text-[11px]">
                            {crossTimelineGeom.lines.map((ln) => (
                              <span key={ln.platform} className="inline-flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-300">
                                <span
                                  className="h-2.5 w-2.5 rounded-full"
                                  style={{ backgroundColor: ln.color }}
                                />
                                {ln.platform}
                              </span>
                            ))}
                            {hoveredCrossDateIdx !== null && crossTimelineGeom.dates[hoveredCrossDateIdx] && (
                              <span className="ml-auto font-mono text-cyan-700 dark:text-cyan-300">
                                Date: {crossTimelineGeom.dates[hoveredCrossDateIdx]}
                              </span>
                            )}
                          </div>

                          <svg
                            viewBox={`0 0 ${crossTimelineGeom.W} ${crossTimelineGeom.H}`}
                            className="mt-3 h-56 w-full select-none overflow-visible"
                            role="img"
                            aria-label="Multi-platform performance timeline"
                            onMouseLeave={() => setHoveredCrossDateIdx(null)}
                          >
                            {[0, 0.5, 1].map((t) => {
                              const y =
                                crossTimelineGeom.padT + crossTimelineGeom.plotH * (1 - t);
                              const tick = crossTimelineGeom.maxVal * t;
                              return (
                                <g key={t}>
                                  <line
                                    x1={crossTimelineGeom.padL}
                                    y1={y}
                                    x2={crossTimelineGeom.W - crossTimelineGeom.padR}
                                    y2={y}
                                    stroke="currentColor"
                                    className="text-slate-200 dark:text-slate-800"
                                    strokeDasharray={t === 0 ? undefined : '3 4'}
                                  />
                                  <text
                                    x={crossTimelineGeom.padL - 8}
                                    y={y + 3}
                                    textAnchor="end"
                                    className="fill-slate-400 font-mono text-[10px]"
                                  >
                                    {crossTimelineMetric === 'engagementRate'
                                      ? `${tick.toFixed(1)}%`
                                      : Math.round(tick).toLocaleString()}
                                  </text>
                                </g>
                              );
                            })}

                            {crossTimelineGeom.lines.map((ln) => (
                              <g key={ln.platform}>
                                {ln.path && (
                                  <path
                                    d={ln.path}
                                    fill="none"
                                    stroke={ln.color}
                                    strokeWidth="2.4"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                  />
                                )}
                                {ln.points.map((pt) => (
                                  <circle
                                    key={`${ln.platform}-${pt.date}`}
                                    cx={pt.x}
                                    cy={pt.y}
                                    r={hoveredCrossDateIdx === pt.dateIdx ? 4.5 : 3}
                                    fill={ln.color}
                                    stroke="#0A101F"
                                    strokeWidth="1.2"
                                    className="cursor-pointer"
                                    onMouseEnter={() => setHoveredCrossDateIdx(pt.dateIdx)}
                                  />
                                ))}
                              </g>
                            ))}

                            {crossTimelineGeom.dates.map((d, dIdx) => {
                              const show =
                                crossTimelineGeom.dates.length <= 7 ||
                                dIdx === 0 ||
                                dIdx === crossTimelineGeom.dates.length - 1 ||
                                dIdx % Math.ceil(crossTimelineGeom.dates.length / 5) === 0;
                              if (!show) return null;
                              const x =
                                crossTimelineGeom.dates.length === 1
                                  ? crossTimelineGeom.padL + crossTimelineGeom.plotW / 2
                                  : crossTimelineGeom.padL +
                                    (dIdx / (crossTimelineGeom.dates.length - 1)) *
                                      crossTimelineGeom.plotW;
                              return (
                                <text
                                  key={d}
                                  x={x}
                                  y={crossTimelineGeom.H - 10}
                                  textAnchor="middle"
                                  className="fill-slate-400 font-mono text-[10px]"
                                >
                                  {d.slice(5)}
                                </text>
                              );
                            })}
                          </svg>
                        </>
                      )}
                    </div>
                  </div>
                </section>
              )}

              {/* ================================================================= */}
              {/* PLATFORM-AWARE ASK BLOOM AI Q&A                                   */}
              {/* ================================================================= */}
              <CsvAiPromptPanel
                scopeKey={`${scopeId}:analytics:${rawReport.id}:${effectivePlatforms.join(',')}:${scopeMode}:${selectedFileId}:${excludedFileIds.join(',')}:${datePreset}:${tableFilter}`}
                workspaceSection="Analytics Lab"
                datasetName={activeReport.fileName}
                rows={sortedRows.length > 0 ? sortedRows : activeReport.rows}
                totalRowsInCsv={rawReport.rows.length}
                dateFilterLabel={`${datePreset}${tableFilter !== 'All' ? ` · ${tableFilter}` : ''}`}
                brand={brand}
                analysisMode={effectivePlatforms.length === 1 ? 'individual' : 'cross'}
                focusedPlatform={effectivePlatforms.length === 1 ? effectivePlatforms[0] : undefined}
                selectedPlatforms={effectivePlatforms}
                uploadedButUnselectedPlatforms={uploadedButUnselectedPlatforms}
                onIncludePlatform={handleIncludePlatformFromAi}
                aiConfig={aiConfig}
                onUpdateAiConfig={onUpdateAiConfig}
                onOpenAiSettings={onOpenProviders}
                quickPrompts={contextualStarterPrompts}
                extraContext={{
                  goal,
                  selectedPlatforms: effectivePlatforms,
                  allUploadedPlatforms: uploadedPlatforms,
                  selectedDateRange:
                    singlePlatformStats?.dateWindow ||
                    (() => {
                      const ds = scopedBaseData.rows
                        .map((r) => r.date)
                        .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
                        .sort();
                      return ds.length > 0 ? { earliest: ds[0], latest: ds[ds.length - 1] } : null;
                    })(),
                  ...(activeScopeQuality ? { dataQuality: activeScopeQuality } : {}),
                  ...datasetAiMetadata,
                  ...(crossPlatformComparison
                    ? {
                        metricCompatibilityNotices: crossPlatformComparison.metricCompatibilityNotices,
                        perPlatformComparison: crossPlatformComparison.perPlatform.map((s) => ({
                          platform: s.platform,
                          totalPosts: s.totalPosts,
                          primaryExposureMetric: s.primaryExposureLabel,
                          primaryExposureValue: s.primaryExposureValue,
                          avgEngagementRate: s.availability.engagementCalculable
                            ? s.avgEngagementRate
                            : null,
                          totalInteractions: s.totalInteractions,
                          totalFollowerGain: s.availability.hasFollowerGain
                            ? s.totalFollowerGain
                            : null,
                        })),
                      }
                    : {}),
                }}
              />

              {/* Verified Statistical Findings vs AI Estimates */}
              <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
                <div className="rounded-xl border border-slate-200/90 bg-white/85 backdrop-blur-xl p-6 dark:border-slate-800/90 dark:bg-[#0A101F]/85">
                  <p className="text-xs font-medium text-cyan-700 dark:text-cyan-400">
                    Data-Driven Statistical Findings
                  </p>
                  <h3 className="mt-1 font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                    Verified From Uploaded Dataset
                  </h3>
                  <ul className="mt-3 list-disc space-y-2 pl-4 text-sm text-slate-700 dark:text-slate-300">
                    {activeReport.aiInsights.verifiedFindings.map((item, i) => (
                      <li key={i}>{item}</li>
                    ))}
                  </ul>
                </div>

                <div className="rounded-xl border border-slate-200/90 bg-white/85 backdrop-blur-xl p-6 dark:border-slate-800/90 dark:bg-[#0A101F]/85">
                  <p className="text-xs font-medium text-violet-700 dark:text-violet-400">
                    AI-Generated Estimates &amp; Hypotheses
                  </p>
                  <h3 className="mt-1 font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                    Predictive Signals &amp; Next Tests
                  </h3>
                  <ul className="mt-3 list-disc space-y-2 pl-4 text-sm text-slate-700 dark:text-slate-300">
                    {activeReport.aiInsights.aiEstimates.map((item, i) => (
                      <li key={i}>{item}</li>
                    ))}
                  </ul>
                </div>
              </div>

              {/* 4-Phase Growth Roadmap */}
              {activeReport.aiInsights.roadmapPhases?.length > 0 && (
                <div className="rounded-xl border border-slate-200/90 bg-white/85 backdrop-blur-xl p-6 dark:border-slate-800/90 dark:bg-[#0A101F]/85">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                        Interactive 4-Phase Growth Roadmap
                      </h3>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                        Select any phase milestone to inspect deliverables and KPIs
                      </p>
                    </div>
                    <span className="font-mono text-xs text-cyan-700 dark:text-cyan-400 tabular-nums">
                      Phase {activePhaseIdx + 1} of {activeReport.aiInsights.roadmapPhases.length}
                    </span>
                  </div>

                  <div className="relative mt-6">
                    <div className="hidden md:block absolute top-4 left-0 right-0 h-0.5 bg-slate-200 dark:bg-slate-800" />
                    <motion.div
                      className="hidden md:block absolute top-4 left-0 h-0.5 bg-gradient-to-r from-cyan-500 to-violet-500"
                      initial={{ width: '0%' }}
                      animate={{
                        width: `${
                          ((activePhaseIdx + 1) /
                            Math.max(activeReport.aiInsights.roadmapPhases.length, 1)) *
                          100
                        }%`,
                      }}
                      transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
                    />

                    <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
                      {activeReport.aiInsights.roadmapPhases.map((p, i) => {
                        const isSelected = i === activePhaseIdx;
                        const isPassed = i <= activePhaseIdx;
                        return (
                          <button
                            key={i}
                            type="button"
                            onClick={() => setActivePhaseIdx(i)}
                            className={`relative rounded-xl border p-4 text-left transition-colors ${
                              isSelected
                                ? 'border-cyan-500 bg-cyan-50/70 dark:border-cyan-400/60 dark:bg-cyan-500/10'
                                : 'border-slate-200/90 bg-white/90 hover:bg-slate-50 dark:border-slate-800/90 dark:bg-[#0D1528]/85 dark:hover:border-cyan-400/30'
                            }`}
                          >
                            <div className="flex items-center gap-2">
                              <span
                                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full font-mono text-xs font-semibold tabular-nums transition-colors ${
                                  isPassed
                                    ? 'bg-cyan-600 text-white dark:bg-cyan-500 dark:text-slate-950'
                                    : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                                }`}
                              >
                                {i + 1}
                              </span>
                              <span className="text-xs font-medium text-cyan-700 dark:text-cyan-300">
                                {p.timeline}
                              </span>
                            </div>
                            <h4 className="mt-2.5 font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                              {p.phase}
                            </h4>
                            <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                              {p.actions}
                            </p>
                            <p className="mt-2.5 text-xs font-medium text-slate-800 dark:text-slate-200">
                              KPIs: {p.kpis}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {/* Content Performance Rankings Table */}
              <div className="rounded-xl border border-slate-200/90 bg-white/85 backdrop-blur-xl dark:border-slate-800/90 dark:bg-[#0A101F]/85">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
                  <div className="flex items-center gap-3">
                    <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {effectivePlatforms.length === 1
                        ? `${effectivePlatforms[0]} Content Rankings`
                        : 'Platform-Wise Content Rankings'}
                    </h3>
                    {tableFilter !== 'All' && (
                      <button
                        type="button"
                        onClick={() => setTableFilter('All')}
                        className="text-xs font-medium text-cyan-700 hover:underline dark:text-cyan-300"
                      >
                        Clear filter ({tableFilter})
                      </button>
                    )}
                    {effectivePlatforms.length >= 2 && (
                      <div className="flex items-center gap-1 rounded-lg bg-slate-100/90 p-0.5 text-[11px] dark:bg-[#060A15]">
                        {(['platform', 'format'] as const).map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => {
                              setBreakdownMode(m);
                              setTableFilter('All');
                            }}
                            className={`rounded px-2 py-0.5 font-medium capitalize ${
                              breakdownMode === m
                                ? 'bg-white text-slate-900 shadow-xs dark:bg-[#131D35] dark:text-cyan-200'
                                : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {m}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-1 rounded-lg bg-slate-100/90 p-1 dark:bg-[#060A15]">
                    {(
                      [
                        { id: 'engagementRate', label: 'Engagement %' },
                        { id: 'views', label: 'Views / Reach' },
                        { id: 'saves', label: 'Saves' },
                        { id: 'shares', label: 'Shares' },
                      ] as const
                    ).map((s) => {
                      const active = sortBy === s.id;
                      return (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => setSortBy(s.id)}
                          className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                            active
                              ? 'bg-white text-slate-900 shadow-xs dark:bg-[#131D35] dark:text-cyan-200'
                              : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                          }`}
                        >
                          {s.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500 dark:border-slate-800 dark:bg-[#060A15] dark:text-slate-400">
                      <tr>
                        <th className="px-4 py-3 whitespace-nowrap">Date</th>
                        <th className="px-4 py-3 whitespace-nowrap">Platform</th>
                        <th className="px-4 py-3 whitespace-nowrap">Format</th>
                        <th className="px-4 py-3">Post Title</th>
                        {reportFiles.length > 1 && (
                          <th className="px-4 py-3 whitespace-nowrap">Source CSV</th>
                        )}
                        <th className="px-4 py-3 text-right whitespace-nowrap">Exposure</th>
                        <th className="px-4 py-3 text-right whitespace-nowrap">Likes</th>
                        <th className="px-4 py-3 text-right whitespace-nowrap">Saves</th>
                        <th className="px-4 py-3 text-right whitespace-nowrap">Shares</th>
                        <th className="px-4 py-3 text-right whitespace-nowrap">Eng. Rate</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {sortedRows.slice(0, 120).map((row, idx) => (
                        <tr
                          key={`${row.title}-${idx}`}
                          className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                        >
                          <td className="px-4 py-3 font-mono text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap tabular-nums">
                            {row.date}
                          </td>
                          <td className="px-4 py-3 text-xs font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap">
                            <span className="inline-flex items-center gap-1.5">
                              <PlatformIcon platform={row.platform} size={13} />
                              <span>{row.platform}</span>
                            </span>
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap">
                            {row.format}
                          </td>
                          <td className="px-4 py-3 text-xs font-medium text-slate-900 dark:text-slate-100">
                            {row.title}
                          </td>
                          {reportFiles.length > 1 && (
                            <td className="px-4 py-3 text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap max-w-[140px] truncate">
                              {row.sourceFileName || '-'}
                            </td>
                          )}
                          <td className="px-4 py-3 text-right font-mono text-xs text-slate-700 dark:text-slate-300 tabular-nums whitespace-nowrap">
                            {(() => {
                              if (row.reach > 0 && row.views === 0) {
                                return `${row.reach.toLocaleString()} Reach`;
                              }
                              if (row.views > 0 && row.reach === 0) {
                                return `${row.views.toLocaleString()} Views`;
                              }
                              if (row.views > 0 && row.reach > 0) {
                                return `${row.views.toLocaleString()} Views / ${row.reach.toLocaleString()} Reach`;
                              }
                              if ((row.impressions ?? 0) > 0) {
                                return `${(row.impressions || 0).toLocaleString()} Impr.`;
                              }
                              return '—';
                            })()}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs text-slate-700 dark:text-slate-300 tabular-nums">
                            {(row.presentMetrics && !row.presentMetrics.likes) ||
                            (row.missingFields?.includes('likes') && row.likes === 0)
                              ? '—'
                              : row.likes.toLocaleString()}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs text-slate-700 dark:text-slate-300 tabular-nums">
                            {(row.presentMetrics && !row.presentMetrics.saves) ||
                            (row.missingFields?.includes('saves') && row.saves === 0)
                              ? '—'
                              : row.saves.toLocaleString()}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs text-slate-700 dark:text-slate-300 tabular-nums">
                            {(row.presentMetrics && !row.presentMetrics.shares) ||
                            (row.missingFields?.includes('shares') && row.shares === 0)
                              ? '—'
                              : row.shares.toLocaleString()}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-cyan-700 dark:text-cyan-400 tabular-nums">
                            {row.reach === 0 && row.views === 0 && (row.impressions ?? 0) === 0
                              ? '—'
                              : `${row.engagementRate}%`}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </motion.div>
      )}

      {/* Interactive Column Mapping & Platform Assignment Modal */}
      {currentMappingTask && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Map CSV Columns & Platform"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs"
        >
          <div className="flex max-h-[88dvh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-[#0A101F]">
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-slate-800">
              <div>
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  Map CSV Columns &amp; Platform — {currentMappingTask.fileName}
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  {currentMappingTask.totalDataRows} rows detected. Assign the dataset platform and verify column mappings.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPendingMappingQueue([]);
                  setReadyParsedBatch([]);
                }}
                aria-label="Cancel mapping"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto p-6 space-y-6">
              {/* Platform Assignment Inside Mapping Modal */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-4 dark:border-slate-800 dark:bg-[#0D1528]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <label
                      htmlFor="modal-platform-assign"
                      className="block text-xs font-semibold text-slate-900 dark:text-slate-100"
                    >
                      Assigned Social Platform
                    </label>
                    <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      {currentMappingTask.platformIdentificationNote ||
                        'Select which platform this CSV dataset represents (used whenever no Platform column exists).'}
                    </p>
                  </div>
                  <select
                    id="modal-platform-assign"
                    value={currentMappingTask.assignedPlatform}
                    onChange={(e) => {
                      const val = (e.target.value as SocialPlatform | '') || '';
                      setPendingMappingQueue((prev) =>
                        prev.map((item, idx) =>
                          idx === 0
                            ? {
                                ...item,
                                assignedPlatform: val,
                                platformConfidence: val ? 'manual' : 'unidentified',
                              }
                            : item
                        )
                      );
                    }}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-900 dark:border-slate-700 dark:bg-[#0A101F] dark:text-slate-100"
                  >
                    <option value="">Platform not identified — Select Platform</option>
                    {ALL_PLATFORMS.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Column Mapping Selectors */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3">
                {(Object.keys(DATASET_COLUMN_LABELS) as DatasetColumnKey[]).map((key) => {
                  const meta = DATASET_COLUMN_LABELS[key];
                  const val = currentMappingTask.mapping[key];
                  return (
                    <div key={key}>
                      <label className="mb-1 block text-[11px] font-medium text-slate-700 dark:text-slate-300">
                        {meta.label}
                        {meta.requiredHint ? ' *' : ''}
                      </label>
                      <select
                        value={val === null || val === undefined ? '' : String(val)}
                        onChange={(e) => {
                          const nextVal = e.target.value === '' ? null : Number(e.target.value);
                          setPendingMappingQueue((prev) =>
                            prev.map((item, idx) =>
                              idx === 0
                                ? {
                                    ...item,
                                    mapping: { ...item.mapping, [key]: nextVal },
                                  }
                                : item
                            )
                          );
                        }}
                        className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-100"
                      >
                        <option value="">Not present in file</option>
                        {currentMappingTask.headers.map((h, i) => (
                          <option key={`${h}-${i}`} value={i}>
                            {h || `Column ${i + 1}`}
                          </option>
                        ))}
                      </select>
                    </div>
                  );
                })}
              </div>

              {/* Sample Row Preview */}
              {currentMappingTask.previewRows.length > 0 && (
                <div>
                  <p className="mb-2 text-xs font-medium text-slate-600 dark:text-slate-400">
                    CSV Header &amp; Sample Row Preview
                  </p>
                  <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                    <table className="w-full text-left text-[11px]">
                      <thead className="bg-slate-50 text-slate-500 dark:bg-[#060A15] dark:text-slate-400">
                        <tr>
                          {currentMappingTask.headers.map((h, idx) => (
                            <th key={idx} className="px-2.5 py-2 whitespace-nowrap font-medium">
                              {h || `Col ${idx + 1}`}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        {currentMappingTask.previewRows.slice(0, 3).map((r, rIdx) => (
                          <tr key={rIdx}>
                            {currentMappingTask.headers.map((_, cIdx) => (
                              <td
                                key={cIdx}
                                className="max-w-[140px] truncate px-2.5 py-1.5 text-slate-700 dark:text-slate-300"
                              >
                                {r[cIdx] ?? ''}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-3 border-t border-slate-200 px-6 py-4 dark:border-slate-800">
              <button
                type="button"
                onClick={() => {
                  setPendingMappingQueue([]);
                  setReadyParsedBatch([]);
                }}
                className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmCurrentMapping}
                className="rounded-lg bg-cyan-600 px-4 py-2 text-xs font-semibold text-white hover:bg-cyan-500 dark:bg-cyan-500 dark:text-slate-950"
              >
                {pendingMappingQueue.length > 1
                  ? `Apply & Next File (${pendingMappingQueue.length - 1} left)`
                  : 'Apply Mapping & Analyze'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
