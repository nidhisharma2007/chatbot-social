import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  AlertTriangle,
  Check,
  Columns3,
  FileSpreadsheet,
  GitCompare,
  Layers,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  AiSelectionConfig,
  ALL_PLATFORMS,
  AnalyticsAiInsights,
  AnalyticsColumnMapping,
  AnalyticsDatasetFile,
  AnalyticsReport,
  AnalyticsRow,
  BrandProfile,
  DatasetColumnKey,
  SocialPlatform,
} from '../types/bloom';
import {
  DATASET_COLUMN_LABELS,
  inspectCsvHeaders,
  mergeAnalyticsDatasets,
  parseAnalyticsCsvAsync,
  summarizeAnalyticsRows,
} from '../utils/csvAnalytics';
import { BloomCore } from './BloomCore';
import { PlatformIcon } from './PlatformIcon';
import { safeFetchJson } from '../utils/safeApi';
import { CsvAiPromptPanel } from './CsvAiPromptPanel';

interface AnalyticsViewProps {
  brand: BrandProfile | null;
  scopeId: string;
  aiConfig?: AiSelectionConfig;
  reports: AnalyticsReport[];
  onAddReport: (report: AnalyticsReport) => void;
  onUpdateReport?: (report: AnalyticsReport) => void;
  onDeleteReport: (id: string) => void;
  onInspectPlatform?: (platform: SocialPlatform) => void;
}

type ChartMetric = 'views' | 'engagementRate' | 'saves' | 'shares';
type ChartType = 'trajectory' | 'scatter' | 'share';
type DatasetScopeMode = 'all' | 'single' | 'compare';

interface PendingCsvMappingTask {
  fileId: string;
  fileName: string;
  sizeBytes: number;
  csvText: string;
  headers: string[];
  previewRows: string[][];
  totalDataRows: number;
  mapping: AnalyticsColumnMapping;
  replaceReportFileId?: string;
}

const ANALYTICS_STARTER_PROMPTS = [
  'Analyze all uploaded CSVs together and summarize key performance drivers',
  'Which platform is performing best and why?',
  'Compare Instagram vs YouTube vs TikTok vs LinkedIn',
  'What are my top 10 best performing posts?',
  'Which content formats bring the highest engagement?',
  'Show declining metrics or downward trends',
  'Suggest a 30-day strategy based on my data',
  'What content themes work best?',
  'Compare last 30 days vs previous 30 days',
  'Detect unusual performance patterns',
];

const METRIC_LABELS: Record<ChartMetric, { label: string; suffix: string }> = {
  views: { label: 'Views', suffix: '' },
  engagementRate: { label: 'Engagement Rate', suffix: '%' },
  saves: { label: 'Saves', suffix: '' },
  shares: { label: 'Shares', suffix: '' },
};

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
    const duration = 620;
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

export const AnalyticsView: React.FC<AnalyticsViewProps> = ({
  brand,
  scopeId,
  aiConfig,
  reports,
  onAddReport,
  onUpdateReport,
  onDeleteReport,
  onInspectPlatform,
}) => {
  const [selectedId, setSelectedId] = useState<string>(reports[0]?.id || '');
  const [scopeMode, setScopeMode] = useState<DatasetScopeMode>('all');
  const [selectedFileId, setSelectedFileId] = useState<string>('');
  const [excludedFileIds, setExcludedFileIds] = useState<string[]>([]);
  const [selectedPlatformsFilter, setSelectedPlatformsFilter] = useState<string[]>([]);
  const [compareLeftKey, setCompareLeftKey] = useState<string>('');
  const [compareRightKey, setCompareRightKey] = useState<string>('');

  const [sortBy, setSortBy] = useState<'engagementRate' | 'views' | 'saves' | 'shares'>(
    'engagementRate'
  );
  const [chartType, setChartType] = useState<ChartType>('trajectory');
  const [chartMetric, setChartMetric] = useState<ChartMetric>('views');
  const [breakdownMode, setBreakdownMode] = useState<'format' | 'platform'>('platform');
  const [tableFilter, setTableFilter] = useState<string>('All');
  const [datePreset, setDatePreset] = useState<'all' | '7d' | '14d' | '30d' | '90d'>('all');
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [hoveredScatterIdx, setHoveredScatterIdx] = useState<number | null>(null);
  const [hoveredSliceIdx, setHoveredSliceIdx] = useState<number | null>(null);
  const [activePhaseIdx, setActivePhaseIdx] = useState<number>(0);

  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [playIndex, setPlayIndex] = useState<number | null>(null);

  const [goal, setGoal] = useState('Engagement, Saves & Sustainable Follower Growth');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [aiWarning, setAiWarning] = useState('');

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

  // Normalize files list for legacy single-file reports too
  const reportFiles: AnalyticsDatasetFile[] = useMemo(() => {
    if (!rawReport) return [];
    if (rawReport.files && rawReport.files.length > 0) return rawReport.files;
    const platforms = Array.from(new Set(rawReport.rows.map((r) => r.platform).filter(Boolean)));
    const validDates = rawReport.rows
      .map((r) => ({ d: r.date, ts: Date.parse(r.date) }))
      .filter((x) => Number.isFinite(x.ts) && /^\d{4}-\d{2}-\d{2}$/.test(x.d))
      .sort((a, b) => a.ts - b.ts);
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
        platforms,
        headers: [],
        columnMapping: {},
        presentMetrics: rawReport.presentMetrics || {},
        warnings: rawReport.warnings || [],
      },
    ];
  }, [rawReport]);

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

  // Available platforms across active report
  const availablePlatforms = useMemo(() => {
    if (!rawReport) return [];
    return Array.from(new Set(rawReport.rows.map((r) => r.platform).filter(Boolean)));
  }, [rawReport]);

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

      // Also offer Last 30d vs Previous 30d slices if dates span cleanly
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

  // Scoped Report applying File Scope + Multi-File Selection + Platform Filter + Date Preset
  const activeReport = useMemo(() => {
    if (!rawReport) return null;
    let rows = rawReport.rows;

    if (scopeMode === 'single' && selectedFileId && rawReport.files?.length) {
      rows = rows.filter((r) => r.sourceFileId === selectedFileId);
    } else if (scopeMode === 'all' && excludedFileIds.length > 0 && rawReport.files?.length) {
      rows = rows.filter((r) => !r.sourceFileId || !excludedFileIds.includes(r.sourceFileId));
    }

    if (selectedPlatformsFilter.length > 0) {
      rows = rows.filter((r) => selectedPlatformsFilter.includes(r.platform));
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

    const recomputed = summarizeAnalyticsRows(rows);
    const activeFileObj =
      scopeMode === 'single' ? reportFiles.find((f) => f.id === selectedFileId) : null;

    return {
      ...rawReport,
      fileName: activeFileObj ? activeFileObj.fileName : rawReport.fileName,
      rows,
      summary: recomputed.summary,
      platformBreakdown: recomputed.platformBreakdown,
      formatBreakdown: recomputed.formatBreakdown,
    };
  }, [rawReport, scopeMode, selectedFileId, excludedFileIds, selectedPlatformsFilter, datePreset, reportFiles]);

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

  const finalizeMergedReport = async (
    items: { file: AnalyticsDatasetFile; rows: AnalyticsRow[] }[],
    options?: { targetExistingReport?: AnalyticsReport | null }
  ) => {
    setIsAnalyzing(true);
    setErrorMsg('');
    setAiWarning('');

    try {
      const merged = mergeAnalyticsDatasets(items);
      if (merged.rows.length === 0) {
        throw new Error('No valid data rows remained after parsing the uploaded CSV files.');
      }

      let aiData: AnalyticsAiInsights = {
        verifiedFindings: [
          `Parsed ${merged.summary.totalPosts} rows across ${merged.files.length} file(s) (${merged.duplicatesRemoved} duplicate rows removed).`,
        ],
        aiEstimates: [
          'Ask BLOOM a question below or rerun evaluation to generate strategic predictions.',
        ],
        contentRankingsSummary: `Top post: ${merged.summary.bestPostTitle} (${merged.summary.topFormat}).`,
        audienceAndFormatPatterns: `Highest engagement format: ${merged.summary.topFormat}.`,
        nextActions: ['Inspect platform and format breakdowns or ask BLOOM in the Analytics Assistant below.'],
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
              brand,
              aiConfig,
            }),
          },
          'Analytics AI interpretation unavailable.'
        );
      } catch (aiErr) {
        setAiWarning(
          aiErr instanceof Error
            ? `Dataset parsed & merged cleanly, but initial AI summary encountered an error: ${aiErr.message}`
            : 'Dataset parsed & merged cleanly, but initial AI summary could not complete.'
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
          summary: merged.summary,
          platformBreakdown: merged.platformBreakdown,
          formatBreakdown: merged.formatBreakdown,
          rows: merged.rows,
          aiInsights: aiData,
        };
        onUpdateReport(updated);
        setSelectedId(updated.id);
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
          summary: merged.summary,
          platformBreakdown: merged.platformBreakdown,
          formatBreakdown: merged.formatBreakdown,
          rows: merged.rows,
          aiInsights: aiData,
        };
        onAddReport(report);
        setSelectedId(report.id);
      }

      setExcludedFileIds([]);
      setTableFilter('All');
      setSelectedPlatformsFilter([]);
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
        const fileId = opts?.replaceReportFileId || `file-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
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
            replaceReportFileId: opts?.replaceReportFileId,
          });
        } else {
          const parsed = await parseAnalyticsCsvAsync(text, {
            mapping: inspection.suggestedMapping,
            fileId,
            fileName: file.name,
            sizeBytes: file.size,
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
    await finalizeMergedReport(remaining, { targetExistingReport: rawReport });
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
      await handleIngestFiles(e.dataTransfer.files, { appendToActive: Boolean(rawReport && onUpdateReport) });
    }
  };

  const togglePlatformFilter = (platform: string) => {
    setSelectedPlatformsFilter((prev) =>
      prev.includes(platform) ? prev.filter((p) => p !== platform) : [...prev, platform]
    );
  };

  const activeBreakdown = useMemo(() => {
    if (!activeReport) return [];
    return breakdownMode === 'format'
      ? activeReport.formatBreakdown
      : activeReport.platformBreakdown;
  }, [activeReport, breakdownMode]);

  const maxBreakdownEr = useMemo(() => {
    if (activeBreakdown.length === 0) return 1;
    return Math.max(...activeBreakdown.map((f) => f.avgEngagementRate), 1);
  }, [activeBreakdown]);

  const sortedRows = useMemo(() => {
    if (!activeReport) return [];
    const base =
      tableFilter === 'All'
        ? activeReport.rows
        : activeReport.rows.filter(
            (r) =>
              (breakdownMode === 'format' ? r.format : r.platform) === tableFilter
          );
    return [...base].sort((a, b) => b[sortBy] - a[sortBy]);
  }, [activeReport, sortBy, tableFilter, breakdownMode]);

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

    const values = timelineRows.map((r) => Number(r[chartMetric]) || 0);
    const maxVal = Math.max(...values, 1);

    const points = timelineRows.map((row, idx) => {
      const x =
        timelineRows.length === 1
          ? padL + plotW / 2
          : padL + (idx / (timelineRows.length - 1)) * plotW;
      const val = Number(row[chartMetric]) || 0;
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
        accept=".csv,.tsv,.txt"
        onChange={handleReplaceFileInput}
        className="sr-only"
      />

      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200/80 pb-6 dark:border-slate-800/80">
        <div className="flex items-start gap-4">
          <BloomCore
            state={isAnalyzing ? 'analysing' : isPlaying ? 'generating' : activeReport ? 'completed' : 'idle'}
            size="md"
            className="hidden sm:inline-flex"
          />
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-cyan-700 dark:text-cyan-300">
              <span className="font-semibold">Multi-CSV Analytics Lab</span>
              {onInspectPlatform && (
                <>
                  <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                    ·
                  </span>
                  <button
                    type="button"
                    onClick={() => onInspectPlatform(brand?.preferredPlatforms?.[0] || 'Instagram')}
                    className="underline-offset-2 hover:underline"
                  >
                    Inspect in Platform Intelligence →
                  </button>
                </>
              )}
            </div>
            <h2 className="mt-1 font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
              Analytics Lab & Dataset Explorer
            </h2>
            <p className="mt-1 max-w-2xl text-sm text-slate-600 dark:text-slate-400">
              Upload one or multiple CSV exports, combine or toggle individual files without losing existing data, compare time windows side-by-side, and ask BLOOM questions directly on verified metrics.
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
                accept=".csv,.tsv,.txt"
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
              accept=".csv,.tsv,.txt"
              onChange={(e) => handleFileInput(e, false)}
              className="sr-only"
            />
          </label>
        </div>
      </div>

      {/* Goal & Date Controls */}
      <div className="mt-6 flex flex-wrap items-center justify-between gap-4">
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
                  onClick={() => setDatePreset(dp.id)}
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
                  setSelectedId(e.target.value);
                  setTableFilter('All');
                  setSelectedPlatformsFilter([]);
                  setPlayIndex(null);
                  setIsPlaying(false);
                }}
                aria-label="Select analytics report"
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
              title="Clear active dataset"
              aria-label="Clear active dataset"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-500 hover:text-rose-600 dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-400 dark:hover:text-rose-400"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Clear All</span>
            </button>
          </div>
        )}
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="mt-6 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200"
        >
          {errorMsg}
        </div>
      )}

      {aiWarning && (
        <div className="mt-4 flex items-center gap-2 rounded-xl border border-amber-300/60 bg-amber-50/75 px-4 py-2.5 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-950/30 dark:text-amber-200">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{aiWarning}</span>
        </div>
      )}

      {isAnalyzing && (
        <div className="mt-8 rounded-xl border border-cyan-500/30 bg-white/85 backdrop-blur-xl p-8 space-y-4 dark:border-cyan-400/25 dark:bg-[#0A101F]/85">
          <p className="text-xs font-medium text-cyan-700 dark:text-cyan-300">
            Parsing, deduplicating, and normalizing uploaded CSV datasets...
          </p>
          <div className="h-5 w-1/4 animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
          <div className="h-24 w-full animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
          <div className="h-48 w-full animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
        </div>
      )}

      {/* Empty State + Multi-File Drag-and-Drop Zone */}
      {!isAnalyzing && !activeReport && (
        <label
          className={`mt-8 flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed p-12 text-center transition-colors backdrop-blur-xl ${
            isDragging
              ? 'border-cyan-500 bg-cyan-50/60 dark:border-cyan-400 dark:bg-cyan-500/10'
              : 'border-slate-300/90 bg-white/85 hover:border-cyan-500/60 dark:border-slate-800 dark:bg-[#0A101F]/85 dark:hover:border-cyan-400/50'
          }`}
        >
          <Upload className="h-8 w-8 text-cyan-500" />
          <h3 className="mt-4 font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            No performance data available. Upload your CSV exports to begin analysis.
          </h3>
          <p className="mx-auto mt-2 max-w-lg text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            Drag and drop one or multiple CSV/TSV analytics exports from Instagram, TikTok, YouTube, LinkedIn, Facebook, or X{brand ? <> for <span className="font-medium text-slate-700 dark:text-slate-300">{brand.name}</span></> : ' (works with or without an active brand)'}. BLOOM normalizes dates, detects available metrics, removes duplicates, and lets you map custom columns.
          </p>
          <span className="mt-5 inline-flex items-center gap-2 rounded-lg bg-cyan-600 px-4 py-2 text-xs font-semibold text-white dark:bg-cyan-500 dark:text-slate-950">
            <Upload className="h-3.5 w-3.5" />
            <span>Select CSV Files</span>
          </span>
          <input
            type="file"
            multiple
            accept=".csv,.tsv,.txt"
            onChange={(e) => handleFileInput(e, false)}
            className="sr-only"
          />
        </label>
      )}

      {!isAnalyzing && activeReport && rawReport && (
        <motion.div
          key={rawReport.id}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25 }}
          className="mt-8 space-y-8"
        >
          {/* Multi-CSV Dataset Manager & Scope Selector */}
          <section className="rounded-xl border border-slate-200/90 bg-white/85 backdrop-blur-xl p-5 space-y-4 dark:border-slate-800/90 dark:bg-[#0A101F]/85">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/70 pb-3.5 dark:border-slate-800/80">
              <div className="flex flex-wrap items-center gap-2">
                <Layers className="h-4 w-4 text-cyan-500" />
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Dataset Manager ({reportFiles.length} {reportFiles.length === 1 ? 'File' : 'Files'} ·{' '}
                  <span className="font-mono tabular-nums">{rawReport.rows.length}</span> unique rows)
                </h3>
                {(rawReport.duplicatesRemoved ?? 0) > 0 && (
                  <span className="rounded border border-cyan-500/35 bg-cyan-50/70 px-2 py-0.5 text-[11px] font-medium text-cyan-800 dark:bg-cyan-500/10 dark:text-cyan-300 tabular-nums">
                    {rawReport.duplicatesRemoved} duplicate{rawReport.duplicatesRemoved === 1 ? '' : 's'} removed
                  </span>
                )}
              </div>

              {/* Scope Selector */}
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1 rounded-lg bg-slate-100/90 p-1 dark:bg-[#060A15]">
                  {(
                    [
                      { id: 'all', label: 'All Merged Files' },
                      ...(reportFiles.length > 1 ? [{ id: 'single', label: 'Single File' }] : []),
                      ...(comparisonOptions.length >= 2
                        ? [{ id: 'compare', label: 'Compare Datasets' }]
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

            {/* Platform Filter Pills */}
            {availablePlatforms.length > 1 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mr-1">
                  Platform Filter:
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedPlatformsFilter([])}
                  className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                    selectedPlatformsFilter.length === 0
                      ? 'bg-cyan-600 text-white dark:bg-cyan-500/20 dark:text-cyan-300 dark:ring-1 dark:ring-cyan-400/40'
                      : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-400'
                  }`}
                >
                  All ({availablePlatforms.length})
                </button>
                {availablePlatforms.map((plat) => {
                  const active = selectedPlatformsFilter.includes(plat);
                  return (
                    <button
                      key={plat}
                      type="button"
                      onClick={() => togglePlatformFilter(plat)}
                      className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                        active
                          ? 'bg-cyan-600 text-white dark:bg-cyan-500/20 dark:text-cyan-300 dark:ring-1 dark:ring-cyan-400/40'
                          : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-400'
                      }`}
                    >
                      {plat}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Uploaded Files List */}
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {reportFiles.map((f) => {
                const isIsolated = scopeMode === 'single' && selectedFileId === f.id;
                const isIncluded =
                  scopeMode === 'single'
                    ? selectedFileId === f.id
                    : !excludedFileIds.includes(f.id);
                const presentKeys = Object.entries(f.presentMetrics || {})
                  .filter(([, present]) => present)
                  .map(([k]) => k);
                const hasWarnings = f.warnings.length > 0;
                return (
                  <div
                    key={f.id}
                    className={`rounded-lg border p-3.5 text-xs transition-colors ${
                      isIsolated
                        ? 'border-cyan-500/60 bg-cyan-50/40 dark:border-cyan-400/50 dark:bg-cyan-500/10'
                        : isIncluded
                        ? 'border-slate-200/80 bg-slate-50/60 dark:border-slate-800/80 dark:bg-[#0D1528]/65'
                        : 'border-slate-200/50 bg-slate-100/40 opacity-65 dark:border-slate-800/40 dark:bg-[#080D1A]/50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          {reportFiles.length > 1 && scopeMode === 'all' && (
                            <button
                              type="button"
                              onClick={() =>
                                setExcludedFileIds((prev) =>
                                  prev.includes(f.id)
                                    ? prev.filter((id) => id !== f.id)
                                    : prev.length < reportFiles.length - 1
                                    ? [...prev, f.id]
                                    : prev
                                )
                              }
                              title={isIncluded ? 'Exclude file from active metrics' : 'Include file in active metrics'}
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
                              hasWarnings
                                ? 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300'
                                : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300'
                            }`}
                          >
                            {hasWarnings ? 'Needs Review' : 'Ready'}
                          </span>
                        </div>
                        <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          {f.rowCount} records
                          {f.sizeBytes > 0 ? ` · ${formatBytes(f.sizeBytes)}` : ''}
                          {f.duplicatesRemoved > 0 ? ` · ${f.duplicatesRemoved} dupes skipped` : ''}
                          {f.dateWindow ? ` · ${f.dateWindow.earliest} → ${f.dateWindow.latest}` : ' · No date range'}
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

                    {f.platforms.length > 0 && (
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        {f.platforms.map((plat) => (
                          <span
                            key={plat}
                            className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-700 dark:border-slate-700 dark:bg-[#0A101F] dark:text-slate-300"
                          >
                            <PlatformIcon platform={plat} size={11} />
                            {plat}
                          </span>
                        ))}
                      </div>
                    )}

                    {presentKeys.length > 0 && (
                      <p className="mt-1.5 truncate text-[10px] text-slate-500 dark:text-slate-400">
                        Available metrics: {presentKeys.join(', ')}
                      </p>
                    )}

                    {f.warnings.length > 0 && (
                      <p className="mt-1.5 text-[11px] text-amber-700 dark:text-amber-300">
                        {f.warnings[0]}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          {/* Compare Datasets Side-by-Side Panel */}
          {scopeMode === 'compare' && comparisonOptions.length >= 2 && (
            <section className="rounded-xl border border-violet-500/35 bg-white/88 backdrop-blur-xl p-6 space-y-5 dark:border-violet-400/30 dark:bg-[#0A101F]/88">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 pb-4 dark:border-slate-800/80">
                <div className="flex items-center gap-2">
                  <GitCompare className="h-4 w-4 text-violet-500" />
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Side-by-Side Dataset Comparison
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

          {/* 4-Column KPI Strip */}
          <div className="grid grid-cols-2 divide-y divide-slate-200 rounded-xl border border-slate-200/90 bg-white/85 backdrop-blur-xl sm:grid-cols-4 sm:divide-x sm:divide-y-0 dark:divide-slate-800 dark:border-slate-800/90 dark:bg-[#0A101F]/85">
            <div className="p-5">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Total Views</p>
              <p className="mt-1.5 font-mono text-2xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                <AnimatedNumber value={activeReport.summary.totalViews} />
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                Across {activeReport.summary.totalPosts} posts
              </p>
            </div>

            <div className="p-5">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Avg Engagement Rate
              </p>
              <p className="mt-1.5 font-mono text-2xl font-semibold text-cyan-700 dark:text-cyan-400 tabular-nums">
                <AnimatedNumber value={activeReport.summary.avgEngagementRate} decimals={2} suffix="%" />
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Interactions / reach
              </p>
            </div>

            <div className="p-5">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Total Saves</p>
              <p className="mt-1.5 font-mono text-2xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                <AnimatedNumber value={activeReport.summary.totalSaves} />
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Top format: {activeReport.summary.topFormat}
              </p>
            </div>

            <div className="p-5">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Total Shares</p>
              <p className="mt-1.5 font-mono text-2xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                <AnimatedNumber value={activeReport.summary.totalShares} />
              </p>
              <p className="mt-1 truncate text-xs text-slate-500 dark:text-slate-400">
                Lead: {activeReport.summary.bestPostTitle}
              </p>
            </div>
          </div>

          {/* Interactive Multi-Chart Lab + Format/Platform Breakdown */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Multi-Chart Canvas */}
            <div className="rounded-xl border border-slate-200/90 bg-white/85 backdrop-blur-xl p-6 lg:col-span-7 dark:border-slate-800/90 dark:bg-[#0A101F]/85">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Interactive Visualization Lab
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Switch between timeline trajectory, scatter efficiency, and interaction share
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1 rounded-lg bg-slate-100/90 p-1 dark:bg-[#060A15]">
                    {(
                      [
                        { id: 'trajectory', label: 'Line & Area' },
                        { id: 'scatter', label: 'Scatter' },
                        { id: 'share', label: 'Share Ring' },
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
                              layoutId="analytics-chart-type"
                              transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                              className="absolute inset-0 rounded-md bg-white shadow-xs dark:bg-[#131D35] dark:ring-1 dark:ring-cyan-400/25"
                            />
                          )}
                          <span className="relative z-10">{ct.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  {chartType === 'trajectory' && (
                    <>
                      <button
                        type="button"
                        onClick={togglePlayback}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-200 dark:hover:border-cyan-400/40 whitespace-nowrap"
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
                          aria-label="Replay timeline analysis"
                          className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 hover:bg-slate-50 hover:text-slate-900 dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-400"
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
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-1 rounded-lg bg-slate-100/90 p-1 dark:bg-[#060A15]">
                      {(Object.keys(METRIC_LABELS) as ChartMetric[]).map((m) => {
                        const active = chartMetric === m;
                        return (
                          <button
                            key={m}
                            type="button"
                            onClick={() => setChartMetric(m)}
                            className={`relative rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                              active
                                ? 'text-slate-900 dark:text-cyan-200'
                                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                            }`}
                          >
                            {active && (
                              <motion.span
                                layoutId="analytics-chart-metric"
                                transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                                className="absolute inset-0 rounded-md bg-white shadow-xs dark:bg-[#131D35] dark:ring-1 dark:ring-cyan-400/25"
                              />
                            )}
                            <span className="relative z-10">{METRIC_LABELS[m].label}</span>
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
                      aria-label={`Animated ${METRIC_LABELS[chartMetric].label} timeline chart`}
                      onMouseLeave={() => setHoveredIdx(null)}
                    >
                      <defs>
                        <linearGradient id="bloomAreaGrad" x1="0" y1="0" x2="0" y2="1">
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
                        <motion.path
                          key={`area-${activeReport.id}-${chartMetric}-${timelineRows.length}`}
                          d={chartGeom.areaPath}
                          fill="url(#bloomAreaGrad)"
                          initial={{ opacity: 0 }}
                          animate={{ opacity: 1 }}
                          transition={{ duration: 0.6 }}
                        />
                      )}

                      {chartGeom.linePath && (
                        <motion.path
                          key={`line-${activeReport.id}-${chartMetric}-${timelineRows.length}`}
                          d={chartGeom.linePath}
                          fill="none"
                          stroke="#06B6D4"
                          strokeWidth="2.25"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          initial={{ pathLength: 0 }}
                          animate={{ pathLength: 1 }}
                          transition={{ duration: 1.0, ease: [0.16, 1, 0.3, 1] }}
                        />
                      )}

                      {focusedPoint && (
                        <line
                          x1={focusedPoint.x}
                          y1={chartGeom.padT}
                          x2={focusedPoint.x}
                          y2={chartGeom.padT + chartGeom.plotH}
                          stroke="#22D3EE"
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
                            {isFocused && (
                              <circle
                                cx={p.x}
                                cy={p.y}
                                r="9"
                                fill="#22D3EE"
                                opacity="0.22"
                              />
                            )}
                            <circle
                              cx={p.x}
                              cy={p.y}
                              r={isFocused ? 4.5 : 3}
                              className={
                                isFocused
                                  ? 'fill-cyan-400 stroke-white dark:stroke-[#0A101F]'
                                  : 'fill-white stroke-cyan-500 dark:fill-[#0A101F]'
                              }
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

                  {focusedPoint && (
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3 text-xs dark:border-slate-800/80">
                      <div className="flex items-center gap-2 text-slate-600 dark:text-slate-400">
                        <span className="font-medium text-slate-900 dark:text-slate-100">
                          {focusedPoint.row.platform}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{focusedPoint.row.format}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums text-cyan-700 dark:text-cyan-300">
                          {focusedPoint.row.engagementRate}% ER
                        </span>
                      </div>
                      <div className="flex items-center gap-4 font-mono text-slate-600 dark:text-slate-400 tabular-nums">
                        <span>{focusedPoint.row.likes.toLocaleString()} likes</span>
                        <span>{focusedPoint.row.saves.toLocaleString()} saves</span>
                        <span>{focusedPoint.row.shares.toLocaleString()} shares</span>
                      </div>
                    </div>
                  )}
                </>
              )}

              {chartType === 'scatter' && (
                <div className="mt-4">
                  <div className="mb-2 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                    <span>X: Views · Y: Engagement Rate (%) · Radius: Saves</span>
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
                    aria-label="Views versus engagement rate scatter plot"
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
                        <motion.circle
                          key={`${pt.row.title}-${i}`}
                          cx={pt.x}
                          cy={pt.y}
                          initial={{ scale: 0, opacity: 0 }}
                          animate={{ scale: 1, opacity: active ? 0.95 : 0.72 }}
                          transition={{ duration: 0.35, delay: i * 0.025 }}
                          r={pt.r}
                          fill={active ? '#22D3EE' : '#A78BFA'}
                          stroke="#0A101F"
                          strokeWidth={active ? 2 : 1}
                          className="cursor-pointer"
                          onMouseEnter={() => setHoveredScatterIdx(i)}
                        />
                      );
                    })}

                    <text
                      x={scatterGeom.padL}
                      y={scatterGeom.H - 8}
                      className="fill-slate-400 font-mono text-[10px]"
                    >
                      0 views
                    </text>
                    <text
                      x={scatterGeom.W - scatterGeom.padR}
                      y={scatterGeom.H - 8}
                      textAnchor="end"
                      className="fill-slate-400 font-mono text-[10px]"
                    >
                      {Math.round(scatterGeom.maxViews).toLocaleString()} views
                    </text>
                  </svg>
                </div>
              )}

              {chartType === 'share' && (
                <div className="mt-5 grid grid-cols-1 items-center gap-6 sm:grid-cols-2">
                  <div className="flex justify-center">
                    <svg viewBox="0 0 160 160" className="h-44 w-44" role="img" aria-label="Interaction share doughnut chart">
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
                          <motion.circle
                            key={s.label}
                            cx="80"
                            cy="80"
                            r="56"
                            fill="none"
                            stroke={s.color}
                            strokeWidth={hoveredSliceIdx === idx ? 21 : 18}
                            strokeDasharray={`${s.dash} ${s.circumference}`}
                            strokeDashoffset={-s.offset}
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            transition={{ duration: 0.45, delay: idx * 0.07 }}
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
                          : breakdownMode === 'format'
                          ? 'Formats'
                          : 'Platforms'}
                      </text>
                    </svg>
                  </div>

                  <div className="space-y-2.5">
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

            {/* Interactive Animated Breakdown Bars */}
            <div className="rounded-xl border border-slate-200/90 bg-white/85 backdrop-blur-xl p-6 lg:col-span-5 dark:border-slate-800/90 dark:bg-[#0A101F]/85">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Engagement Breakdown
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Click a bar to filter rankings below
                  </p>
                </div>

                <div className="flex items-center gap-1 rounded-lg bg-slate-100/90 p-1 dark:bg-[#060A15]">
                  {(['format', 'platform'] as const).map((mode) => {
                    const active = breakdownMode === mode;
                    return (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => {
                          setBreakdownMode(mode);
                          setTableFilter('All');
                        }}
                        className={`relative rounded-md px-2.5 py-1 text-xs font-medium capitalize transition-colors whitespace-nowrap ${
                          active
                            ? 'text-slate-900 dark:text-cyan-200'
                            : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                        }`}
                      >
                        {active && (
                          <motion.span
                            layoutId="analytics-breakdown-mode"
                            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                            className="absolute inset-0 rounded-md bg-white shadow-xs dark:bg-[#131D35] dark:ring-1 dark:ring-cyan-400/25"
                          />
                        )}
                        <span className="relative z-10">{mode}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="mt-5 space-y-3.5">
                {activeBreakdown.map((item, idx) => {
                  const pct = Math.max(6, Math.round((item.avgEngagementRate / maxBreakdownEr) * 100));
                  const isFiltered = tableFilter === item.label;
                  const matchingPlatform = ALL_PLATFORMS.find(
                    (p) => p.toLowerCase() === item.label.toLowerCase()
                  );
                  return (
                    <div
                      key={item.label}
                      className={`rounded-lg p-2 transition-colors ${
                        isFiltered
                          ? 'bg-cyan-50/80 dark:bg-cyan-500/12'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/45'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <button
                          type="button"
                          onClick={() =>
                            setTableFilter((prev) => (prev === item.label ? 'All' : item.label))
                          }
                          className="font-medium text-slate-800 dark:text-slate-200 text-left"
                        >
                          {item.label}{' '}
                          <span className="text-slate-400 dark:text-slate-500 tabular-nums">
                            ({item.posts})
                          </span>
                        </button>
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-medium text-slate-900 dark:text-slate-100 tabular-nums">
                            {item.avgEngagementRate}% · {item.avgViews.toLocaleString()} views
                          </span>
                          {breakdownMode === 'platform' && onInspectPlatform && matchingPlatform && (
                            <button
                              type="button"
                              onClick={() => onInspectPlatform(matchingPlatform)}
                              className="rounded border border-cyan-500/40 bg-cyan-50/70 px-1.5 py-0.5 text-[10px] font-medium text-cyan-800 hover:bg-cyan-100 dark:bg-cyan-500/12 dark:text-cyan-300"
                            >
                              Inspect
                            </button>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setTableFilter((prev) => (prev === item.label ? 'All' : item.label))
                        }
                        aria-label={`Filter by ${item.label}`}
                        className="mt-1.5 block h-2.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-[#060A15]"
                      >
                        <motion.div
                          key={`${activeReport.id}-${breakdownMode}-${item.label}`}
                          initial={{ width: 0 }}
                          animate={{ width: `${pct}%` }}
                          transition={{
                            duration: 0.7,
                            delay: idx * 0.08,
                            ease: [0.16, 1, 0.3, 1],
                          }}
                          className={`h-full rounded-full ${
                            isFiltered
                              ? 'bg-cyan-500 dark:bg-cyan-300'
                              : 'bg-gradient-to-r from-cyan-500 to-violet-500'
                          }`}
                        />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Interactive CSV AI Prompt Workspace */}
          <CsvAiPromptPanel
            scopeKey={`${scopeId}:analytics:${rawReport.id}:${scopeMode}:${selectedFileId}:${excludedFileIds.join(',')}:${datePreset}:${tableFilter}:${selectedPlatformsFilter.join(',')}`}
            workspaceSection="Analytics Lab"
            datasetName={activeReport.fileName}
            rows={sortedRows.length > 0 ? sortedRows : activeReport.rows}
            totalRowsInCsv={rawReport.rows.length}
            dateFilterLabel={`${datePreset}${tableFilter !== 'All' ? ` · ${tableFilter}` : ''}${selectedPlatformsFilter.length > 0 ? ` · ${selectedPlatformsFilter.join(', ')}` : ''}`}
            brand={brand}
            analysisMode="cross"
            aiConfig={aiConfig}
            quickPrompts={ANALYTICS_STARTER_PROMPTS}
            extraContext={{
              goal,
              breakdownMode,
              tableFilter,
              scopeMode,
              filesSummary: reportFiles.map((f) => ({
                fileName: f.fileName,
                rowCount: f.rowCount,
                duplicatesRemoved: f.duplicatesRemoved,
                dateWindow: f.dateWindow,
                platforms: f.platforms,
                presentMetrics: Object.entries(f.presentMetrics || {})
                  .filter(([, ok]) => ok)
                  .map(([k]) => k),
              })),
              ...(scopeMode === 'compare' && compareLeft && compareRight && compareLeftStats && compareRightStats
                ? {
                    comparisonDataset: {
                      leftLabel: compareLeft.label,
                      leftSummary: compareLeftStats.summary,
                      rightLabel: compareRight.label,
                      rightSummary: compareRightStats.summary,
                    },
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
                AI-Generated Estimates & Hypotheses
              </p>
              <h3 className="mt-1 font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Predictive Signals & Next Tests
              </h3>
              <ul className="mt-3 list-disc space-y-2 pl-4 text-sm text-slate-700 dark:text-slate-300">
                {activeReport.aiInsights.aiEstimates.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            </div>
          </div>

          {/* Interactive Animated 4-Phase Goal-Based Strategy Roadmap Timeline */}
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
                      <motion.button
                        key={i}
                        type="button"
                        whileHover={{ y: -2 }}
                        whileTap={{ scale: 0.99 }}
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
                      </motion.button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* Content Rankings Table */}
          <div className="rounded-xl border border-slate-200/90 bg-white/85 backdrop-blur-xl dark:border-slate-800/90 dark:bg-[#0A101F]/85">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
              <div className="flex items-center gap-3">
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Content Performance Rankings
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
              </div>

              <div className="flex items-center gap-1 rounded-lg bg-slate-100/90 p-1 dark:bg-[#060A15]">
                {(
                  [
                    { id: 'engagementRate', label: 'Engagement %' },
                    { id: 'views', label: 'Views' },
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
                      className={`relative rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                        active
                          ? 'text-slate-900 dark:text-cyan-200'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="analytics-sort-tab"
                          transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                          className="absolute inset-0 rounded-md bg-white shadow-xs dark:bg-[#131D35] dark:ring-1 dark:ring-cyan-400/25"
                        />
                      )}
                      <span className="relative z-10">{s.label}</span>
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
                      <th className="px-4 py-3 whitespace-nowrap">Source</th>
                    )}
                    <th className="px-4 py-3 text-right whitespace-nowrap">Views</th>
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
                        {row.platform}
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
                      <td className="px-4 py-3 text-right font-mono text-xs text-slate-700 dark:text-slate-300 tabular-nums">
                        {row.views.toLocaleString()}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs text-slate-700 dark:text-slate-300 tabular-nums">
                        {row.saves.toLocaleString()}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs text-slate-700 dark:text-slate-300 tabular-nums">
                        {row.shares.toLocaleString()}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-cyan-700 dark:text-cyan-400 tabular-nums">
                        {row.engagementRate}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </motion.div>
      )}

      {/* Interactive Column Mapping Modal */}
      {currentMappingTask && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Map CSV Columns"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs"
        >
          <div className="flex max-h-[88dvh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-[#0A101F]">
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-slate-800">
              <div>
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  Map CSV Columns — {currentMappingTask.fileName}
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  {currentMappingTask.totalDataRows} rows detected. Confirm which CSV headers map to BLOOM metrics.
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
              {/* Mapping Selectors */}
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
                    CSV Header & Sample Row Preview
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
