import React from 'react';
import { AlertTriangle, RefreshCw, Settings2, Sparkles, Wand2 } from 'lucide-react';
import { AiSelectionConfig, FallbackCandidate } from '../types/bloom';

interface ResilientErrorBannerProps {
  title?: string;
  message: string;
  code?: string;
  retryAfterSec?: number;
  attemptedModels?: string[];
  fallbackCandidates?: FallbackCandidate[];
  canRetry?: boolean;
  onRetry?: () => void;
  onSelectFallback?: (cand: FallbackCandidate) => void;
  onGenerateLocalPreview?: () => void;
  localPreviewLabel?: string;
  onOpenAiSettings?: () => void;
  aiConfig?: AiSelectionConfig;
  className?: string;
}

export const ResilientErrorBanner: React.FC<ResilientErrorBannerProps> = ({
  title,
  message,
  code,
  retryAfterSec,
  attemptedModels,
  fallbackCandidates = [],
  canRetry = true,
  onRetry,
  onSelectFallback,
  onGenerateLocalPreview,
  localPreviewLabel = 'Generate Editable Preview',
  onOpenAiSettings,
  aiConfig,
  className = '',
}) => {
  if (!message) return null;

  const isAuthOrQuota = code === 'AUTH_INVALID' || code === 'QUOTA_EXHAUSTED' || code === 'NOT_CONFIGURED';
  const showRetry = canRetry && Boolean(onRetry) && !isAuthOrQuota;

  const resolvedTitle =
    title ||
    (code === 'RATE_LIMIT'
      ? 'AI provider rate limit reached'
      : code === 'UNAVAILABLE'
        ? 'AI model temporarily overloaded or unavailable'
        : code === 'QUOTA_EXHAUSTED'
          ? 'Provider quota or billing limit reached'
          : code === 'AUTH_INVALID'
            ? 'Invalid or expired API key'
            : code === 'TIMEOUT'
              ? 'AI request timed out'
              : 'AI generation could not complete');

  return (
    <div
      role="alert"
      className={`rounded-xl border border-amber-300/80 bg-amber-50/90 p-4 text-xs text-amber-950 shadow-xs dark:border-amber-500/35 dark:bg-amber-950/35 dark:text-amber-100 ${className}`}
    >
      <div className="flex items-start gap-2.5">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
        <div className="min-w-0 flex-1 space-y-2">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-semibold text-amber-950 dark:text-amber-100">{resolvedTitle}</p>
              {code && (
                <span className="rounded bg-amber-200/70 px-1.5 py-0.5 font-mono text-[10px] font-medium text-amber-900 dark:bg-amber-500/20 dark:text-amber-200">
                  {code}
                </span>
              )}
              {typeof retryAfterSec === 'number' && retryAfterSec > 0 && (
                <span className="rounded bg-white/80 px-1.5 py-0.5 font-mono text-[10px] text-amber-800 dark:bg-slate-900/60 dark:text-amber-200">
                  Retry after ~{retryAfterSec}s
                </span>
              )}
            </div>
            <p className="mt-1 leading-relaxed text-amber-900/90 dark:text-amber-200/90">
              {message}
            </p>
            <p className="mt-1 text-[11px] text-amber-800/80 dark:text-amber-300/80">
              Your prompt, brand kit, uploaded files, and prior outputs are preserved.
            </p>
            {attemptedModels && attemptedModels.length > 0 && (
              <p className="mt-1 font-mono text-[10px] text-amber-800/75 dark:text-amber-300/70">
                Attempted: {attemptedModels.slice(0, 4).join(' → ')}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            {showRetry && onRetry && (
              <button
                type="button"
                onClick={onRetry}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-700 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-amber-600 dark:bg-amber-500 dark:text-slate-950 dark:hover:bg-amber-400"
              >
                <RefreshCw className="h-3 w-3" />
                <span>Retry{aiConfig?.modelId ? ` (${aiConfig.modelId})` : ''}</span>
              </button>
            )}

            {onSelectFallback &&
              fallbackCandidates.slice(0, 2).map((cand) => (
                <button
                  key={`${cand.providerId}:${cand.modelId}`}
                  type="button"
                  onClick={() => onSelectFallback(cand)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/70 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-amber-950 hover:bg-amber-100/70 dark:border-amber-400/40 dark:bg-slate-900 dark:text-amber-100 dark:hover:bg-amber-500/20"
                >
                  <Sparkles className="h-3 w-3 text-amber-600 dark:text-amber-400" />
                  <span>
                    Use Alternative: {cand.modelName} ({cand.providerName})
                  </span>
                </button>
              ))}

            {onGenerateLocalPreview && (
              <button
                type="button"
                onClick={onGenerateLocalPreview}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/45 bg-emerald-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-500 dark:bg-emerald-500 dark:text-slate-950 dark:hover:bg-emerald-400"
              >
                <Wand2 className="h-3 w-3" />
                <span>{localPreviewLabel}</span>
              </button>
            )}

            {onOpenAiSettings && (
              <button
                type="button"
                onClick={onOpenAiSettings}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-white/80 px-2.5 py-1.5 text-[11px] font-medium text-amber-900 hover:bg-white dark:border-amber-500/30 dark:bg-slate-900/70 dark:text-amber-200"
              >
                <Settings2 className="h-3 w-3" />
                <span>AI Settings</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
