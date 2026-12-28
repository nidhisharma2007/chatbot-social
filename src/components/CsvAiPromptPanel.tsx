import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertCircle,
  BarChart3,
  Check,
  CheckCircle2,
  Copy,
  Loader2,
  RefreshCw,
  Send,
  Sparkles,
  Square,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import {
  AiSelectionConfig,
  ALL_PLATFORMS,
  AnalysisMode,
  AnalyticsRow,
  BrandProfile,
  CsvAiChartSpec,
  CsvAiConversationItem,
  CsvAiPromptResponse,
  FallbackCandidate,
  SocialPlatform,
} from '../types/bloom';
import { buildCsvPromptContext } from '../utils/csvAnalytics';
import { extractSseEvents, readResponseError, SafeApiError } from '../utils/safeApi';
import { copyTextToClipboard } from '../utils/clipboard';
import { PlatformIcon } from './PlatformIcon';
import { ResilientErrorBanner } from './ResilientErrorBanner';

interface CsvAiPromptPanelProps {
  scopeKey: string;
  workspaceSection: string;
  datasetName: string;
  rows: AnalyticsRow[];
  totalRowsInCsv?: number;
  dateFilterLabel?: string;
  brand: BrandProfile | null;
  analysisMode: AnalysisMode;
  focusedPlatform?: string;
  selectedPlatforms?: SocialPlatform[];
  uploadedButUnselectedPlatforms?: SocialPlatform[];
  onIncludePlatform?: (platform: SocialPlatform) => void;
  aiConfig?: AiSelectionConfig;
  onUpdateAiConfig?: (next: AiSelectionConfig) => void;
  onOpenAiSettings?: () => void;
  extraContext?: Record<string, unknown>;
  quickPrompts?: string[];
}

const DEFAULT_QUICK_PROMPTS = [
  'What drove the highest engagement rate and saves in this CSV?',
  'Compare performance across formats with a chart and ranked table.',
  'Identify weak posts and suggest a 14-day optimization plan.',
  'Project potential growth estimates over the next 30 days based on top formats.',
];

const ChartCard: React.FC<{ chart: CsvAiChartSpec }> = ({ chart }) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const maxPrimary = Math.max(
    ...chart.items.map((i) => Math.max(0, Number(i.value) || 0)),
    ...chart.items.map((i) => Math.max(0, Number(i.secondaryValue) || 0)),
    1
  );

  // Line chart geometry
  const lineGeom = useMemo(() => {
    const W = 540;
    const H = 170;
    const padL = 38;
    const padR = 18;
    const padT = 18;
    const padB = 30;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const pts = chart.items.map((item, idx) => {
      const val = Math.max(0, Number(item.value) || 0);
      const x =
        chart.items.length === 1
          ? padL + plotW / 2
          : padL + (idx / (chart.items.length - 1)) * plotW;
      const y = padT + plotH - (val / maxPrimary) * plotH;
      return { x, y, val, item, idx };
    });
    const path = pts
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
      .join(' ');
    const area =
      pts.length > 0
        ? `${path} L ${pts[pts.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${pts[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`
        : '';
    return { W, H, padL, padR, padT, padB, plotW, plotH, pts, path, area };
  }, [chart.items, maxPrimary]);

  const focusedPoint =
    hoverIdx !== null
      ? lineGeom.pts[hoverIdx] || null
      : lineGeom.pts[lineGeom.pts.length - 1] || null;

  const suffix = chart.unit ? ` ${chart.unit}` : '';

  return (
    <div className="rounded-xl border border-slate-200/85 bg-slate-50/75 p-4 dark:border-slate-800 dark:bg-[#060B16]/90">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <TrendingUp className="h-3.5 w-3.5 text-cyan-500" />
            <h5 className="font-display text-xs font-semibold text-slate-900 dark:text-slate-100">
              {chart.title}
            </h5>
          </div>
          {chart.subtitle && (
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              {chart.subtitle}
            </p>
          )}
        </div>
        <span
          className={`rounded px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
            chart.isEstimate
              ? 'border border-amber-400/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'
              : 'border border-cyan-500/30 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300'
          }`}
        >
          {chart.isEstimate ? 'Estimated' : 'Verified / Derived CSV'}
        </span>
      </div>

      {chart.type === 'line' ? (
        <div className="mt-3">
          {focusedPoint && (
            <div className="mb-1.5 flex items-center justify-between text-[11px]">
              <span className="font-medium text-slate-700 dark:text-slate-300 truncate max-w-[65%]">
                {focusedPoint.item.label}
                {focusedPoint.item.note ? ` · ${focusedPoint.item.note}` : ''}
              </span>
              <span className="font-mono font-semibold text-cyan-700 dark:text-cyan-300 tabular-nums">
                {focusedPoint.val.toLocaleString()}
                {suffix}
              </span>
            </div>
          )}
          <svg
            viewBox={`0 0 ${lineGeom.W} ${lineGeom.H}`}
            className="h-40 w-full select-none overflow-visible"
            onMouseLeave={() => setHoverIdx(null)}
          >
            <defs>
              <linearGradient id={`csvChartGrad-${chart.id}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={chart.isEstimate ? '#A78BFA' : '#22D3EE'} stopOpacity="0.25" />
                <stop offset="100%" stopColor="#06B6D4" stopOpacity="0.01" />
              </linearGradient>
            </defs>
            {[0, 0.5, 1].map((t) => {
              const y = lineGeom.padT + lineGeom.plotH * (1 - t);
              const val = Math.round(maxPrimary * t);
              return (
                <g key={t}>
                  <line
                    x1={lineGeom.padL}
                    y1={y}
                    x2={lineGeom.W - lineGeom.padR}
                    y2={y}
                    stroke="currentColor"
                    className="text-slate-200 dark:text-slate-800"
                    strokeDasharray={t === 0 ? undefined : '3 4'}
                  />
                  <text
                    x={lineGeom.padL - 6}
                    y={y + 3}
                    textAnchor="end"
                    className="fill-slate-400 font-mono text-[9px]"
                  >
                    {val >= 1000 ? `${(val / 1000).toFixed(0)}k` : val}
                  </text>
                </g>
              );
            })}
            {lineGeom.area && (
              <path d={lineGeom.area} fill={`url(#csvChartGrad-${chart.id})`} />
            )}
            {lineGeom.path && (
              <motion.path
                d={lineGeom.path}
                fill="none"
                stroke={chart.isEstimate ? '#A78BFA' : '#06B6D4'}
                strokeWidth="2.2"
                strokeDasharray={chart.isEstimate ? '5 3' : undefined}
                initial={{ pathLength: 0 }}
                animate={{ pathLength: 1 }}
                transition={{ duration: 0.65 }}
              />
            )}
            {lineGeom.pts.map((p, idx) => {
              const active = focusedPoint?.idx === idx;
              return (
                <g
                  key={`${p.item.label}-${idx}`}
                  className="cursor-pointer"
                  onMouseEnter={() => setHoverIdx(idx)}
                >
                  <circle cx={p.x} cy={p.y} r="12" fill="transparent" />
                  <circle
                    cx={p.x}
                    cy={p.y}
                    r={active ? 4.2 : 3}
                    className={
                      active
                        ? 'fill-cyan-400 stroke-white dark:stroke-[#060B16]'
                        : 'fill-white stroke-cyan-500 dark:fill-[#060B16]'
                    }
                    strokeWidth="2"
                  />
                  <text
                    x={p.x}
                    y={lineGeom.H - 8}
                    textAnchor="middle"
                    className="fill-slate-400 font-mono text-[9px]"
                  >
                    {p.item.label.slice(0, 10)}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      ) : (
        <div className="mt-3 space-y-2.5">
          {chart.items.map((item, idx) => {
            const pct = Math.max(4, Math.round((Math.max(0, item.value) / maxPrimary) * 100));
            const secPct =
              item.secondaryValue !== undefined
                ? Math.max(4, Math.round((Math.max(0, item.secondaryValue) / maxPrimary) * 100))
                : null;
            const hovered = hoverIdx === idx;

            return (
              <div
                key={`${item.label}-${idx}`}
                onMouseEnter={() => setHoverIdx(idx)}
                onMouseLeave={() => setHoverIdx(null)}
                className={`rounded-lg px-2 py-1 transition-colors ${
                  hovered ? 'bg-white/80 dark:bg-[#0D1528]' : ''
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                    {item.label}
                  </span>
                  <span className="font-mono text-slate-700 dark:text-cyan-300 tabular-nums whitespace-nowrap">
                    {item.value.toLocaleString()}
                    {suffix}
                    {item.secondaryValue !== undefined && (
                      <span className="ml-1.5 text-violet-600 dark:text-violet-300">
                        vs {item.secondaryValue.toLocaleString()}
                        {suffix}
                        {item.secondaryLabel ? ` (${item.secondaryLabel})` : ''}
                      </span>
                    )}
                  </span>
                </div>
                <div className="mt-1 space-y-1">
                  <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200/80 dark:bg-slate-800">
                    <motion.div
                      initial={{ width: 0 }}
                      animate={{ width: `${pct}%` }}
                      transition={{ duration: 0.5, delay: idx * 0.04 }}
                      className={`h-full rounded-full ${
                        chart.isEstimate
                          ? 'bg-gradient-to-r from-amber-400 to-violet-500'
                          : 'bg-gradient-to-r from-cyan-500 to-violet-500'
                      }`}
                    />
                  </div>
                  {secPct !== null && (
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200/70 dark:bg-slate-800">
                      <motion.div
                        initial={{ width: 0 }}
                        animate={{ width: `${secPct}%` }}
                        transition={{ duration: 0.5, delay: idx * 0.04 + 0.06 }}
                        className="h-full rounded-full bg-violet-500/85"
                      />
                    </div>
                  )}
                </div>
                {item.note && hovered && (
                  <p className="mt-1 text-[10px] text-slate-500 dark:text-slate-400">
                    {item.note}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export const CsvAiPromptPanel: React.FC<CsvAiPromptPanelProps> = ({
  scopeKey,
  workspaceSection,
  datasetName,
  rows,
  totalRowsInCsv,
  dateFilterLabel,
  brand,
  analysisMode,
  focusedPlatform,
  selectedPlatforms = [],
  uploadedButUnselectedPlatforms = [],
  onIncludePlatform,
  aiConfig,
  onUpdateAiConfig,
  onOpenAiSettings,
  extraContext,
  quickPrompts = DEFAULT_QUICK_PROMPTS,
}) => {
  const [conversationsByScope, setConversationsByScope] = useState<
    Record<string, CsvAiConversationItem[]>
  >({});
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [loadingStage, setLoadingStage] = useState('Analyzing uploaded CSV data...');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const requestSeqRef = useRef<number>(0);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const messages = conversationsByScope[scopeKey] || [];

  useEffect(() => {
    requestSeqRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    setIsLoading(false);
    return () => {
      requestSeqRef.current += 1;
      abortRef.current?.abort();
    };
  }, [scopeKey]);

  // Detect if draft input mentions any social platform NOT currently in selectedPlatforms
  const mentionedUnselectedPlatforms = useMemo(() => {
    const q = input.toLowerCase();
    if (!q.trim() || selectedPlatforms.length === 0) return [];
    const activeSet = new Set(selectedPlatforms.map((p) => p.toLowerCase()));
    const matches: SocialPlatform[] = [];
    for (const p of ALL_PLATFORMS) {
      if (activeSet.has(p.toLowerCase())) continue;
      if (p === 'YouTube Shorts') {
        if (/\byoutube shorts\b|\byt shorts\b|\bshorts\b/i.test(q)) matches.push(p);
      } else if (p === 'YouTube') {
        if (/\byoutube\b/i.test(q) && !/\byoutube shorts\b/i.test(q)) matches.push(p);
      } else if (p === 'X') {
        if (/\btwitter\b|\bx\.com\b|\bon x\b|\bx platform\b|\bcompare x\b/i.test(q)) matches.push(p);
      } else {
        const rx = new RegExp(`\\b${p.toLowerCase()}\\b`, 'i');
        if (rx.test(q)) matches.push(p);
      }
    }
    return matches;
  }, [input, selectedPlatforms]);

  const csvPayload = useMemo(
    () =>
      buildCsvPromptContext(rows, {
        datasetName,
        scopeLabel: workspaceSection,
        totalRowsInCsv: totalRowsInCsv ?? rows.length,
        dateFilterLabel: dateFilterLabel || 'All dates',
        extraContext: {
          ...extraContext,
          selectedPlatforms:
            selectedPlatforms.length > 0
              ? selectedPlatforms
              : focusedPlatform
              ? [focusedPlatform]
              : [],
          uploadedButUnselectedPlatforms,
        },
      }),
    [
      rows,
      datasetName,
      workspaceSection,
      totalRowsInCsv,
      dateFilterLabel,
      extraContext,
      selectedPlatforms,
      focusedPlatform,
      uploadedButUnselectedPlatforms,
    ]
  );

  const handleCancel = () => {
    requestSeqRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    setIsLoading(false);
  };

  const submitPrompt = async (promptOverride?: string, aiConfigOverride?: AiSelectionConfig) => {
    const cleanPrompt = (promptOverride ?? input).trim();
    if (!cleanPrompt || isLoading || rows.length === 0) return;

    const effectiveAiConfig = aiConfigOverride ?? aiConfig;
    const itemId = `csv-ai-${Date.now()}`;
    const newItem: CsvAiConversationItem = {
      id: itemId,
      prompt: cleanPrompt,
      timestamp: new Date().toISOString(),
    };

    if (!promptOverride) setInput('');
    setIsLoading(true);
    setLoadingStage(`Inspecting ${rows.length} CSV rows with BLOOM AI...`);

    const priorHistory = messages
      .filter((m) => m.response?.answerMarkdown)
      .slice(-4)
      .map((m) => ({
        prompt: m.prompt,
        answer: m.response?.answerMarkdown || '',
      }));

    setConversationsByScope((prev) => ({
      ...prev,
      [scopeKey]: [...(prev[scopeKey] || []), newItem],
    }));

    const requestSeq = ++requestSeqRef.current;
    const controller = new AbortController();
    abortRef.current = controller;

    const patchItem = (patch: Partial<CsvAiConversationItem>) => {
      if (requestSeq !== requestSeqRef.current) return;
      setConversationsByScope((prev) => ({
        ...prev,
        [scopeKey]: (prev[scopeKey] || []).map((it) =>
          it.id === itemId ? { ...it, ...patch } : it
        ),
      }));
    };

    try {
      const res = await fetch('/api/bloom/csv-prompt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          prompt: cleanPrompt,
          workspaceSection,
          analysisMode,
          focusedPlatform,
          selectedPlatforms,
          brand,
          csvContext: csvPayload,
          history: priorHistory,
          aiConfig: effectiveAiConfig,
        }),
      });

      if (!res.ok) {
        const errObj = await readResponseError(res, 'Unable to analyze uploaded CSV data.');
        patchItem({
          error: errObj.message,
          errorCode: errObj.code,
          retryAfterSec: errObj.retryAfterSec,
          attemptedModels: errObj.attemptedModels,
          canRetry: errObj.canRetry,
          fallbackCandidates: errObj.fallbackCandidates,
        });
        return;
      }

      const reader = res.body?.getReader();
      if (!reader) {
        patchItem({ error: 'Streaming response body unavailable.', canRetry: true });
        return;
      }

      const decoder = new TextDecoder();
      let buffer = '';
      let activeModelLabel = effectiveAiConfig?.modelId || 'Default Gemini';
      let receivedResult = false;

      const processEvent = (ev: Record<string, unknown>) => {
        if (ev.type === 'status') {
          if (typeof ev.stage === 'string' && ev.stage) {
            setLoadingStage(ev.stage);
          }
          if (typeof ev.modelId === 'string' && ev.modelId) {
            activeModelLabel = String(ev.modelId);
          }
        } else if (ev.type === 'fallback') {
          activeModelLabel =
            ev.toProvider === 'local_rules' || ev.toModel === 'bloom-rule-nodes'
              ? 'Local Rule Nodes'
              : `${String(ev.toProvider || '')} · ${String(ev.toModel || '')}`;
        } else if (ev.type === 'result' && ev.result && typeof ev.result === 'object') {
          receivedResult = true;
          const modelStr =
            ev.providerId === 'local_rules' || ev.modelId === 'bloom-rule-nodes'
              ? 'Local Rule Nodes'
              : typeof ev.modelId === 'string' && ev.modelId
              ? ev.modelId
              : activeModelLabel;
          patchItem({
            response: ev.result as CsvAiPromptResponse,
            modelLabel: modelStr,
          });
        } else if (ev.type === 'error') {
          const errCode = typeof ev.code === 'string' ? ev.code : undefined;
          const isAuthOrQuota =
            errCode === 'AUTH_INVALID' ||
            errCode === 'QUOTA_EXHAUSTED' ||
            errCode === 'NOT_CONFIGURED';
          patchItem({
            error:
              typeof ev.error === 'string' && ev.error
                ? ev.error
                : 'AI prompt analysis failed.',
            errorCode: errCode,
            retryAfterSec: typeof ev.retryAfterSec === 'number' ? ev.retryAfterSec : undefined,
            attemptedModels: Array.isArray(ev.attemptedModels)
              ? (ev.attemptedModels as string[])
              : undefined,
            canRetry: typeof ev.canRetry === 'boolean' ? ev.canRetry : !isAuthOrQuota,
            fallbackCandidates: Array.isArray(ev.fallbackCandidates)
              ? (ev.fallbackCandidates as FallbackCandidate[])
              : [],
          });
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const { events, remainder } = extractSseEvents(buffer);
        buffer = remainder;

        for (const ev of events) {
          processEvent(ev);
        }
      }

      buffer += decoder.decode();
      if (buffer.trim()) {
        const { events } = extractSseEvents(`${buffer}\n\n`);
        for (const ev of events) {
          processEvent(ev);
        }
      }

      if (requestSeq === requestSeqRef.current && !receivedResult) {
        setConversationsByScope((prev) => ({
          ...prev,
          [scopeKey]: (prev[scopeKey] || []).map((it) =>
            it.id === itemId && !it.error && !it.response
              ? {
                  ...it,
                  error: 'AI stream ended before returning a visual analysis.',
                  errorCode: 'MALFORMED',
                  canRetry: true,
                }
              : it
          ),
        }));
      }
    } catch (err) {
      if (requestSeq !== requestSeqRef.current) return;
      if ((err as { name?: string })?.name === 'AbortError') {
        patchItem({ error: 'Analysis cancelled.', errorCode: 'CANCELLED', canRetry: true });
      } else if (err instanceof SafeApiError) {
        patchItem({
          error: err.message,
          errorCode: err.code,
          retryAfterSec: err.retryAfterSec,
          attemptedModels: err.attemptedModels,
          canRetry: err.canRetry,
          fallbackCandidates: err.fallbackCandidates,
        });
      } else {
        patchItem({
          error: err instanceof Error ? err.message : 'Unable to reach CSV AI engine.',
          errorCode: 'NETWORK',
          canRetry: true,
        });
      }
    } finally {
      if (requestSeq === requestSeqRef.current) {
        abortRef.current = null;
        setIsLoading(false);
        setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 80);
      }
    }
  };

  if (rows.length === 0) return null;

  return (
    <div className="rounded-xl border border-cyan-500/30 bg-white/90 backdrop-blur-xl p-5 sm:p-6 space-y-4 dark:border-cyan-400/25 dark:bg-[#0A101F]/90">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200/80 pb-3.5 dark:border-slate-800/80">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Sparkles className="h-4 w-4 text-cyan-500" />
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Ask BLOOM AI About Your Uploaded Data
            </h3>
            <span className="rounded-md border border-cyan-500/30 bg-cyan-500/10 px-2 py-0.5 font-mono text-[11px] font-medium text-cyan-700 dark:text-cyan-300 tabular-nums">
              {rows.length.toLocaleString()} rows · {workspaceSection}
            </span>
            {selectedPlatforms.length > 0 && (
              <div className="flex flex-wrap items-center gap-1">
                {selectedPlatforms.map((plat) => (
                  <span
                    key={plat}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-medium text-slate-700 dark:border-slate-700 dark:bg-[#0D1528] dark:text-slate-200"
                  >
                    <PlatformIcon platform={plat} size={11} />
                    {plat}
                  </span>
                ))}
              </div>
            )}
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Interactive Q&amp;A grounded strictly in <span className="font-medium text-slate-700 dark:text-slate-300">{datasetName}</span>
            {brand ? (
              <>
                {' '}for <span className="font-medium text-slate-700 dark:text-slate-300">{brand.name}</span>
              </>
            ) : (
              ' (No active brand selected)'
            )}
            {focusedPlatform ? ` · ${focusedPlatform}` : ''} · Filter: {dateFilterLabel || 'All dates'}
          </p>
        </div>

        {messages.length > 0 && (
          <button
            type="button"
            onClick={() =>
              setConversationsByScope((prev) => ({
                ...prev,
                [scopeKey]: [],
              }))
            }
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-500 hover:text-rose-500 dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-400"
          >
            <Trash2 className="h-3 w-3" />
            <span>Clear Thread</span>
          </button>
        )}
      </div>

      {/* Starter Prompt Chips */}
      <div className="flex flex-wrap gap-1.5">
        {quickPrompts.map((qp) => (
          <button
            key={qp}
            type="button"
            disabled={isLoading}
            onClick={() => submitPrompt(qp)}
            className="rounded-lg border border-slate-200 bg-slate-50/90 px-2.5 py-1 text-left text-[11px] font-medium text-slate-700 transition-colors hover:border-cyan-500/45 hover:bg-cyan-50/70 disabled:opacity-50 dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-300 dark:hover:border-cyan-400/40 dark:hover:text-cyan-200"
          >
            {qp}
          </button>
        ))}
      </div>

      {/* Conversational Thread */}
      {messages.length > 0 && (
        <div className="space-y-5 pt-1">
          {messages.map((item) => (
            <div
              key={item.id}
              className="space-y-3 rounded-xl border border-slate-200/80 bg-white/80 p-4 dark:border-slate-800 dark:bg-[#080D1A]/90"
            >
              {/* User Question */}
              <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-2.5 dark:border-slate-800/80">
                <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  &ldquo;{item.prompt}&rdquo;
                </p>
                <div className="flex shrink-0 items-center gap-1.5">
                  {item.response && (
                    <button
                      type="button"
                      onClick={async () => {
                        const ok = await copyTextToClipboard(item.response?.answerMarkdown || '');
                        if (ok) {
                          setCopiedId(item.id);
                          setTimeout(() => setCopiedId((prev) => (prev === item.id ? null : prev)), 1500);
                        }
                      }}
                      className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-medium text-slate-600 hover:border-cyan-500/40 dark:border-slate-700 dark:bg-[#0D1528] dark:text-slate-300"
                    >
                      {copiedId === item.id ? (
                        <Check className="h-3 w-3 text-teal-500" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      <span>{copiedId === item.id ? 'Copied' : 'Copy'}</span>
                    </button>
                  )}
                  {item.modelLabel && (
                    <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[10px] text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                      {item.modelLabel}
                    </span>
                  )}
                </div>
              </div>

              {item.error && (
                <ResilientErrorBanner
                  message={item.error}
                  code={item.errorCode}
                  retryAfterSec={item.retryAfterSec}
                  attemptedModels={item.attemptedModels}
                  fallbackCandidates={item.fallbackCandidates}
                  canRetry={!isLoading && (item.canRetry ?? true)}
                  aiConfig={aiConfig}
                  onRetry={() => submitPrompt(item.prompt)}
                  onSelectFallback={
                    onUpdateAiConfig
                      ? (cand) => {
                          const nextConfig: AiSelectionConfig = {
                            providerId: cand.providerId,
                            modelId: cand.modelId,
                            fallbackMode: aiConfig?.fallbackMode || 'ask',
                            visionProviderId: aiConfig?.visionProviderId,
                            visionModelId: aiConfig?.visionModelId,
                            imageProviderId: aiConfig?.imageProviderId,
                            imageModelId: aiConfig?.imageModelId,
                          };
                          onUpdateAiConfig(nextConfig);
                          submitPrompt(item.prompt, nextConfig);
                        }
                      : undefined
                  }
                  onOpenAiSettings={onOpenAiSettings}
                />
              )}

              {!item.response && !item.error && (
                <div className="flex items-center gap-2 py-2 text-xs text-cyan-700 dark:text-cyan-300">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>{loadingStage}</span>
                </div>
              )}

              {item.response && (
                <div className="space-y-4">
                  {/* Narrative Answer */}
                  <div className="whitespace-pre-line text-xs leading-relaxed text-slate-700 dark:text-slate-200">
                    {item.response.answerMarkdown}
                  </div>

                  {/* Verified vs Unavailable Data Scope Notice */}
                  {item.response.verifiedDataNote && (
                    <div className="flex items-start gap-2 rounded-lg border border-cyan-500/25 bg-cyan-50/60 px-3 py-2 text-[11px] text-cyan-900 dark:border-cyan-400/20 dark:bg-cyan-950/25 dark:text-cyan-200">
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-cyan-500" />
                      <span>{item.response.verifiedDataNote}</span>
                    </div>
                  )}

                  {/* Metric Breakdown Cards */}
                  {Array.isArray(item.response.metrics) && item.response.metrics.length > 0 && (
                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                      {item.response.metrics.map((m, idx) => {
                        const provenance =
                          m.status === 'estimate'
                            ? 'ESTIMATED'
                            : /%|rate|ctr|avg|average|ratio|per\s/i.test(`${m.label} ${m.value} ${m.context || ''}`)
                            ? 'DERIVED'
                            : 'VERIFIED';
                        const badgeClass =
                          provenance === 'ESTIMATED'
                            ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                            : provenance === 'DERIVED'
                            ? 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300'
                            : 'bg-teal-500/15 text-teal-700 dark:text-teal-300';
                        return (
                          <div
                            key={`${m.label}-${idx}`}
                            className="rounded-lg border border-slate-200/80 bg-slate-50/75 p-3 dark:border-slate-800 dark:bg-[#0D1528]"
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 truncate">
                                {m.label}
                              </span>
                              <span className={`rounded px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide ${badgeClass}`}>
                                {provenance}
                              </span>
                            </div>
                            <p className="mt-1 font-mono text-base font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                              {m.value}
                            </p>
                            {m.context && (
                              <p className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                                {m.context}
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Interactive Visual Charts */}
                  {Array.isArray(item.response.charts) && item.response.charts.length > 0 && (
                    <div
                      className={`grid grid-cols-1 gap-3 ${
                        item.response.charts.length > 1 ? 'lg:grid-cols-2' : ''
                      }`}
                    >
                      {item.response.charts.map((chart) => (
                        <ChartCard key={chart.id} chart={chart} />
                      ))}
                    </div>
                  )}

                  {/* Ranked Data Table */}
                  {item.response.rankedTable &&
                    Array.isArray(item.response.rankedTable.columns) &&
                    item.response.rankedTable.columns.length > 0 &&
                    Array.isArray(item.response.rankedTable.rows) &&
                    item.response.rankedTable.rows.length > 0 && (
                      <div className="overflow-hidden rounded-xl border border-slate-200/85 dark:border-slate-800">
                        <div className="flex items-center gap-2 border-b border-slate-200 bg-slate-50 px-3.5 py-2 dark:border-slate-800 dark:bg-[#060A15]">
                          <BarChart3 className="h-3.5 w-3.5 text-cyan-500" />
                          <h5 className="font-display text-xs font-semibold text-slate-900 dark:text-slate-100">
                            {item.response.rankedTable.title}
                          </h5>
                        </div>
                        <div className="overflow-x-auto">
                          <table className="w-full text-left text-[11px]">
                            <thead className="border-b border-slate-200 bg-slate-50/70 text-slate-500 dark:border-slate-800 dark:bg-[#080E1C] dark:text-slate-400">
                              <tr>
                                {item.response.rankedTable.columns.map((col, ci) => (
                                  <th key={ci} className="px-3 py-2 font-medium whitespace-nowrap">
                                    {col}
                                  </th>
                                ))}
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                              {item.response.rankedTable.rows.map((row, ri) => (
                                <tr
                                  key={ri}
                                  className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30"
                                >
                                  {row.map((cell, ci) => (
                                    <td
                                      key={ci}
                                      className="px-3 py-2 text-slate-700 dark:text-slate-300 tabular-nums"
                                    >
                                      {cell}
                                    </td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}

                  {/* Timeline / Action Plan Visualization */}
                  {Array.isArray(item.response.timelineSteps) && item.response.timelineSteps.length > 0 && (
                    <div className="space-y-2">
                      <h5 className="font-display text-xs font-semibold text-slate-900 dark:text-slate-100">
                        Action Timeline & Execution Plan
                      </h5>
                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                        {item.response.timelineSteps.map((step, idx) => (
                          <div
                            key={idx}
                            className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-[#0D1528]"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono text-[10px] font-semibold text-cyan-700 dark:text-cyan-300">
                                {step.timeframe}
                              </span>
                              <span className="font-mono text-[10px] text-slate-400">
                                #{idx + 1}
                              </span>
                            </div>
                            <p className="mt-1 text-xs font-semibold text-slate-900 dark:text-slate-100">
                              {step.step}
                            </p>
                            <p className="mt-1 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                              {step.action}
                            </p>
                            {step.targetMetric && (
                              <p className="mt-1.5 text-[10px] font-medium text-violet-700 dark:text-violet-300">
                                Target: {step.targetMetric}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Recommendations */}
                  {Array.isArray(item.response.recommendations) && item.response.recommendations.length > 0 && (
                    <div className="rounded-lg border border-slate-200/75 bg-slate-50/60 p-3 dark:border-slate-800 dark:bg-[#060B16]/75">
                      <p className="text-[11px] font-semibold text-slate-800 dark:text-slate-200">
                        Actionable Recommendations
                      </p>
                      <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                        {item.response.recommendations.map((rec, ri) => (
                          <li key={ri}>{rec}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}
          <div ref={bottomRef} />
        </div>
      )}

      {/* Unselected platform confirmation helper */}
      {mentionedUnselectedPlatforms.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300/70 bg-amber-50/80 px-3.5 py-2.5 text-xs text-amber-950 dark:border-amber-500/35 dark:bg-amber-950/35 dark:text-amber-200">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>
              <strong>{mentionedUnselectedPlatforms.join(', ')}</strong> {mentionedUnselectedPlatforms.length === 1 ? 'is' : 'are'} not currently included in your selected platforms. Would you like to include{' '}
              {mentionedUnselectedPlatforms.length === 1 ? 'it' : 'them'}?
            </span>
          </div>
          {onIncludePlatform && (
            <div className="flex flex-wrap items-center gap-1.5">
              {mentionedUnselectedPlatforms.map((plat) => {
                const hasUploadedData = uploadedButUnselectedPlatforms.includes(plat);
                return (
                  <button
                    key={plat}
                    type="button"
                    onClick={() => onIncludePlatform(plat)}
                    className="inline-flex items-center gap-1 rounded-lg border border-amber-400/60 bg-white px-2.5 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-100 dark:border-amber-500/40 dark:bg-[#0D1528] dark:text-amber-200"
                  >
                    <PlatformIcon platform={plat} size={11} />
                    <span>
                      Include {plat}
                      {hasUploadedData ? ' (Dataset Ready)' : ''}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Prompt Input Bar */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submitPrompt();
        }}
        className="flex flex-col gap-2 sm:flex-row sm:items-end"
      >
        <div className="relative flex-1">
          <textarea
            rows={2}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                if (!isLoading) submitPrompt();
              }
            }}
            placeholder="Ask BLOOM about your uploaded data..."
            className="w-full resize-none rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-cyan-500 focus:outline-none dark:border-slate-700 dark:bg-[#060A15] dark:text-slate-100"
          />
        </div>

        <div className="flex items-center gap-2 self-end">
          {isLoading ? (
            <button
              type="button"
              onClick={handleCancel}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300 whitespace-nowrap"
            >
              <Square className="h-3.5 w-3.5" />
              <span>Stop</span>
            </button>
          ) : (
            <button
              type="submit"
              disabled={!input.trim()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-600 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-cyan-500 disabled:cursor-not-allowed disabled:opacity-45 dark:bg-cyan-500 dark:text-slate-950 dark:hover:bg-cyan-400 whitespace-nowrap"
            >
              <Send className="h-3.5 w-3.5" />
              <span>Send</span>
            </button>
          )}
        </div>
      </form>
    </div>
  );
};
