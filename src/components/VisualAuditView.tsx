import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  ArrowUpRight,
  Check,
  Copy,
  Eye,
  History,
  Info,
  Lightbulb,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  AiSelectionConfig,
  ALL_PLATFORMS,
  BrandProfile,
  InspectedLinkSummary,
  SocialPlatform,
  VisualAuditRecord,
  VisualAuditResult,
} from '../types/bloom';
import { fileToAttachment, IMAGE_FILE_ACCEPT } from '../utils/fileHelpers';
import { BloomCore } from './BloomCore';
import { PlatformIcon } from './PlatformIcon';
import { ResilientErrorBanner } from './ResilientErrorBanner';
import { InspectedLinkList } from './InspectedLinkList';
import { SafeApiError, safeFetchJson } from '../utils/safeApi';
import { copyTextToClipboard } from '../utils/clipboard';

interface VisualAuditViewProps {
  brand: BrandProfile | null;
  scopeId?: string;
  aiConfig?: AiSelectionConfig;
  onUpdateAiConfig?: (next: AiSelectionConfig) => void;
  onOpenProviders?: () => void;
  audits?: VisualAuditRecord[];
  onSaveAudit?: (record: VisualAuditRecord) => void;
  onDeleteAudit?: (id: string) => void;
  onSendToStudio?: (topic: string, platform: SocialPlatform) => void;
}

const WORKFLOW_STEPS = [
  { num: 1, label: 'Upload Creative' },
  { num: 2, label: 'Brand Context (Optional)' },
  { num: 3, label: 'Target Platform' },
  { num: 4, label: 'Run Audit' },
  { num: 5, label: 'Review & Redesign' },
];

export const VisualAuditView: React.FC<VisualAuditViewProps> = ({
  brand,
  scopeId = 'brandless',
  aiConfig,
  onUpdateAiConfig,
  onOpenProviders,
  audits = [],
  onSaveAudit,
  onDeleteAudit,
  onSendToStudio,
}) => {
  const prefersReduced = useReducedMotion();
  const [previewUrl, setPreviewUrl] = useState<string>('');
  const [imageBase64, setImageBase64] = useState<string>('');
  const [mimeType, setMimeType] = useState<string>('image/jpeg');
  const [fileName, setFileName] = useState<string>('');
  const [sourceUrl, setSourceUrl] = useState<string>('');
  const [inspectedLinkPreview, setInspectedLinkPreview] = useState<InspectedLinkSummary | null>(null);
  const [isInspectingLink, setIsInspectingLink] = useState(false);
  const [targetPlatform, setTargetPlatform] = useState<SocialPlatform>(
    brand?.preferredPlatforms?.[0] || 'Instagram'
  );
  const [contextNotes, setContextNotes] = useState<string>('');
  const [activeSubTab, setActiveSubTab] = useState<
    'hierarchy_layout' | 'brand_type_color' | 'platform_recommendations'
  >('hierarchy_layout');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [auditError, setAuditError] = useState<SafeApiError | null>(null);
  const [result, setResult] = useState<VisualAuditResult | null>(null);
  const [activeAuditId, setActiveAuditId] = useState<string | null>(null);
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [showHistory, setShowHistory] = useState(false);

  const hasCreativeInput = Boolean(imageBase64 || sourceUrl.trim());

  const currentStep = useMemo(() => {
    if (result) return 5;
    if (isAnalyzing) return 4;
    if (!hasCreativeInput) return 1;
    if (!targetPlatform) return 3;
    return 4;
  }, [result, isAnalyzing, hasCreativeInput, targetPlatform]);

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg('');
    setAuditError(null);
    try {
      const att = await fileToAttachment(file);
      if (!att.base64Data || !att.previewUrl) {
        throw new Error('Please upload a PNG, JPG, WebP, GIF, HEIC, or AVIF image file.');
      }
      setImageBase64(att.base64Data);
      setMimeType(att.mimeType);
      setPreviewUrl(att.previewUrl);
      setFileName(att.name);
      setResult(null);
      setActiveAuditId(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load image.');
    } finally {
      e.target.value = '';
    }
  };

  const handleInspectLink = async () => {
    const trimmed = sourceUrl.trim();
    if (!trimmed || isInspectingLink) return;
    setIsInspectingLink(true);
    setErrorMsg('');
    setAuditError(null);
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
        setInspectedLinkPreview(data.link);
        if (!imageBase64 && data.link.thumbnailUrl) {
          setPreviewUrl(data.link.thumbnailUrl);
          setFileName(data.link.title || `${data.link.platform} Preview`);
        }
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to inspect link.');
    } finally {
      setIsInspectingLink(false);
    }
  };

  const runAudit = async (configOverride?: AiSelectionConfig) => {
    if ((!imageBase64 && !sourceUrl.trim()) || isAnalyzing) return;
    const effectiveConfig = configOverride || aiConfig;
    setIsAnalyzing(true);
    setErrorMsg('');
    setAuditError(null);
    try {
      const data = await safeFetchJson<VisualAuditResult>(
        '/api/bloom/visual-audit',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            imageBase64: imageBase64 || undefined,
            mimeType,
            sourceUrl: sourceUrl.trim() || undefined,
            contextNotes,
            targetPlatform,
            brand,
            aiConfig: effectiveConfig,
          }),
        },
        'Visual audit failed.'
      );
      setResult(data);
      if (data.inspectedLink) {
        setInspectedLinkPreview(data.inspectedLink);
        if (!previewUrl && data.inspectedLink.thumbnailUrl) {
          setPreviewUrl(data.inspectedLink.thumbnailUrl);
        }
      }
      const record: VisualAuditRecord = {
        id: `va-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        brandId: scopeId,
        platform: targetPlatform,
        creativeGoal: contextNotes,
        imageName: fileName || data.inspectedLink?.title || sourceUrl.trim() || 'creative.png',
        imagePreviewUrl: previewUrl || data.inspectedLink?.thumbnailUrl || undefined,
        createdAt: new Date().toISOString(),
        result: data,
      };
      setActiveAuditId(record.id);
      onSaveAudit?.(record);
    } catch (err) {
      if (err instanceof SafeApiError) {
        setAuditError(err);
        setErrorMsg(err.message);
      } else {
        const msg = err instanceof Error ? err.message : 'Failed to analyze visual.';
        setAuditError(new SafeApiError(msg, { code: 'UNKNOWN', canRetry: true }));
        setErrorMsg(msg);
      }
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleLoadSavedAudit = (rec: VisualAuditRecord) => {
    setResult(rec.result);
    setTargetPlatform(rec.platform);
    setContextNotes(rec.creativeGoal || '');
    setFileName(rec.imageName);
    setPreviewUrl(rec.imagePreviewUrl || '');
    setImageBase64('');
    setActiveAuditId(rec.id);
    setShowHistory(false);
    setErrorMsg('');
    setAuditError(null);
  };

  const handleCopyPrompt = async () => {
    if (!result?.imageGenerationPrompt) return;
    const ok = await copyTextToClipboard(result.imageGenerationPrompt);
    if (ok) {
      setCopiedPrompt(true);
      window.setTimeout(() => setCopiedPrompt(false), 1800);
    }
  };

  const handleSendRedesignToStudio = () => {
    if (!result || !onSendToStudio) return;
    const conceptTitle = result.redesignedDirection?.conceptTitle || result.creativeType;
    const direction = result.redesignedDirection?.creativeDirection || '';
    const promptNote = result.imageGenerationPrompt
      ? ` Image Direction: ${result.imageGenerationPrompt}`
      : '';
    const topicText = `Redesign concept from Visual Audit — ${conceptTitle}. ${direction}${promptNote}`.trim();
    onSendToStudio(topicText, targetPlatform);
  };

  const strengths = Array.isArray(result?.strengths) ? result.strengths : [];
  const weaknesses = Array.isArray(result?.weaknesses) ? result.weaknesses : [];
  const recommendedChanges = Array.isArray(result?.recommendedChanges)
    ? result.recommendedChanges
    : [];
  const improvementOpportunities = Array.isArray(result?.improvementOpportunities)
    ? result.improvementOpportunities
    : [];
  const platformImprovements = Array.isArray(result?.platformImprovements)
    ? result.platformImprovements
    : [];

  const pillarList = result?.pillarScores
    ? [
        { key: 'thumbstop', label: '1. Thumbstop / Scroll-Stop', data: result.pillarScores.thumbstop },
        {
          key: 'compositionHierarchy',
          label: '2. Composition & Hierarchy',
          data: result.pillarScores.compositionHierarchy,
        },
        {
          key: 'colorTypography',
          label: '3. Colour & Typography',
          data: result.pillarScores.colorTypography,
        },
        { key: 'brandFit', label: '4. Brand Fit', data: result.pillarScores.brandFit },
      ]
    : [];

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-8">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200/80 pb-6 dark:border-slate-800/80">
        <div className="flex items-start gap-4">
          <BloomCore
            state={isAnalyzing ? 'analysing' : result ? 'completed' : 'idle'}
            size="md"
            className="hidden sm:inline-flex"
          />
          <div>
            <h2 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
              Visual Audit & Creative Review
            </h2>
            <p className="mt-1 max-w-2xl text-sm text-slate-600 dark:text-slate-400">
              Upload one thumbnail, ad, carousel cover, product photo, or video frame. Bloom scores four visual pillars, breaks down platform improvements, and prepares a redesign prompt ready for Content Studio.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowHistory((s) => !s)}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:border-cyan-500/40 dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-200"
        >
          <History className="h-3.5 w-3.5 text-cyan-500" />
          <span>Saved Audits ({audits.length})</span>
        </button>
      </div>

      {/* Saved Visual Audits History Drawer */}
      {showHistory && (
        <div className="mt-5 rounded-xl border border-slate-200/90 bg-white/90 p-5 dark:border-slate-800 dark:bg-[#0A101F]/90">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Saved Visual Audits {brand ? `for ${brand.name}` : ''}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Click any past creative review to inspect its scores, platform notes, and redesign concept.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowHistory(false)}
              className="text-xs text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
            >
              Close
            </button>
          </div>

          {audits.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
              No saved visual audits yet for this workspace.
            </p>
          ) : (
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {audits.map((rec) => (
                <div
                  key={rec.id}
                  className={`flex items-start justify-between gap-3 rounded-lg border p-3 transition-colors ${
                    activeAuditId === rec.id
                      ? 'border-cyan-500 bg-cyan-50/50 dark:border-cyan-400/50 dark:bg-cyan-500/10'
                      : 'border-slate-200 bg-slate-50/60 dark:border-slate-800 dark:bg-[#0D1528]/70'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleLoadSavedAudit(rec)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="flex items-center gap-1.5 text-[11px] font-medium text-cyan-700 dark:text-cyan-300">
                      <PlatformIcon platform={rec.platform} size={12} />
                      <span>{rec.platform}</span>
                      <span aria-hidden="true">·</span>
                      <span className="text-slate-500 dark:text-slate-400">
                        {new Date(rec.createdAt).toLocaleDateString()}
                      </span>
                    </div>
                    <p className="mt-1 truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {rec.result.redesignedDirection?.conceptTitle || rec.imageName}
                    </p>
                    <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                      {rec.imageName}
                    </p>
                  </button>
                  {onDeleteAudit && (
                    <button
                      type="button"
                      onClick={() => {
                        if (activeAuditId === rec.id) setActiveAuditId(null);
                        onDeleteAudit(rec.id);
                      }}
                      aria-label={`Delete audit ${rec.imageName}`}
                      className="shrink-0 rounded p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 5-Step Guided Workflow Bar */}
      <div className="mt-6 grid grid-cols-2 gap-2 sm:grid-cols-5">
        {WORKFLOW_STEPS.map((step) => {
          const done = step.num < currentStep || (step.num === 5 && Boolean(result));
          const active = step.num === currentStep && !done;
          return (
            <div
              key={step.num}
              className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs transition-colors ${
                done
                  ? 'border-emerald-500/35 bg-emerald-50/70 text-emerald-800 dark:border-emerald-400/30 dark:bg-emerald-500/10 dark:text-emerald-300'
                  : active
                  ? 'border-cyan-500/50 bg-cyan-50/80 text-cyan-900 dark:border-cyan-400/40 dark:bg-cyan-500/12 dark:text-cyan-200'
                  : 'border-slate-200/80 bg-white/70 text-slate-500 dark:border-slate-800/80 dark:bg-[#0A101F]/70 dark:text-slate-400'
              }`}
            >
              <span
                className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full font-mono text-[11px] font-semibold tabular-nums ${
                  done
                    ? 'bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950'
                    : active
                    ? 'bg-cyan-600 text-white dark:bg-cyan-500 dark:text-slate-950'
                    : 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                }`}
              >
                {done ? <Check className="h-3 w-3" /> : step.num}
              </span>
              <span className="truncate font-medium">{step.label}</span>
            </div>
          );
        })}
      </div>

      <div className="mt-6 grid grid-cols-1 gap-8 lg:grid-cols-12 items-start">
        {/* Left Column: Steps 1-4 */}
        <div className="space-y-5 lg:col-span-5">
          {/* Step 1: Creative Upload */}
          <div className="rounded-xl border border-slate-200/90 bg-white/85 backdrop-blur-xl p-5 dark:border-slate-800/90 dark:bg-[#0A101F]/85">
            <div className="mb-3 flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                1. Creative Asset (1 image per audit)
              </span>
              {fileName && (
                <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                  Loaded
                </span>
              )}
            </div>

            {previewUrl ? (
              <div className="space-y-3">
                <div className="relative overflow-hidden rounded-lg border border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-[#060A15]">
                  <img
                    src={previewUrl}
                    alt={fileName || 'Uploaded creative'}
                    referrerPolicy="no-referrer"
                    className="max-h-72 w-full object-contain"
                  />
                  <AnimatePresence>
                    {isAnalyzing && (
                      <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        className="pointer-events-none absolute inset-0 bg-cyan-950/20 backdrop-blur-[1px]"
                      >
                        <div className="absolute top-3 left-3 h-4 w-4 border-t-2 border-l-2 border-cyan-400" />
                        <div className="absolute top-3 right-3 h-4 w-4 border-t-2 border-r-2 border-cyan-400" />
                        <div className="absolute bottom-3 left-3 h-4 w-4 border-b-2 border-l-2 border-cyan-400" />
                        <div className="absolute bottom-3 right-3 h-4 w-4 border-b-2 border-r-2 border-cyan-400" />
                        {!prefersReduced && (
                          <motion.div
                            initial={{ top: '6%' }}
                            animate={{ top: ['6%', '90%', '6%'] }}
                            transition={{
                              duration: 2.1,
                              repeat: Infinity,
                              ease: 'easeInOut',
                            }}
                            className="absolute right-3 left-3 h-0.5 bg-gradient-to-r from-transparent via-cyan-400 to-transparent shadow-[0_0_12px_rgba(34,211,238,0.85)]"
                          />
                        )}
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
                <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                  <span className="truncate">{fileName}</span>
                  <label className="cursor-pointer font-medium text-cyan-700 hover:underline dark:text-cyan-300 whitespace-nowrap">
                    Replace Image
                    <input
                      type="file"
                      accept={IMAGE_FILE_ACCEPT}
                      onChange={handleImageUpload}
                      className="sr-only"
                    />
                  </label>
                </div>
              </div>
            ) : (
              <label className="flex cursor-pointer flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 bg-slate-50/70 px-6 py-10 text-center transition-colors hover:border-cyan-500 dark:border-slate-700 dark:bg-[#0D1528]/60 dark:hover:border-cyan-400">
                <Upload className="h-6 w-6 text-cyan-500" />
                <span className="mt-3 text-sm font-medium text-slate-800 dark:text-slate-200">
                  {activeAuditId
                    ? 'Preview unavailable for older saved audit — upload image to re-run'
                    : 'Upload creative or screenshot'}
                </span>
                <span className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  PNG, JPG, WebP, GIF, HEIC, or AVIF up to 20 MB
                </span>
                <input
                  type="file"
                  accept={IMAGE_FILE_ACCEPT}
                  onChange={handleImageUpload}
                  className="sr-only"
                />
              </label>
            )}

            <div className="mt-4 border-t border-slate-200/80 pt-3.5 dark:border-slate-800">
              <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Or Paste a Public Post / Video URL
              </label>
              <div className="flex gap-2">
                <input
                  type="url"
                  value={sourceUrl}
                  onChange={(e) => {
                    setSourceUrl(e.target.value);
                    if (inspectedLinkPreview) setInspectedLinkPreview(null);
                  }}
                  placeholder="https://youtube.com/watch?v=... or public post URL"
                  className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-100"
                />
                <button
                  type="button"
                  onClick={handleInspectLink}
                  disabled={!sourceUrl.trim() || isInspectingLink}
                  className="shrink-0 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-cyan-700 hover:border-cyan-500/40 disabled:opacity-50 dark:border-slate-800 dark:bg-[#0D1528] dark:text-cyan-300"
                >
                  {isInspectingLink ? 'Reading...' : 'Fetch'}
                </button>
              </div>
              {inspectedLinkPreview && (
                <InspectedLinkList links={[inspectedLinkPreview]} heading="Link Preview" />
              )}
            </div>
          </div>

          {/* Steps 2-4: Brand Context, Target Platform, Context & Run */}
          <div className="rounded-xl border border-slate-200/90 bg-white/85 backdrop-blur-xl p-5 space-y-4 dark:border-slate-800/90 dark:bg-[#0A101F]/85">
            <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5 text-xs dark:border-slate-800 dark:bg-[#0D1528]/70">
              <span className="font-semibold text-slate-700 dark:text-slate-300">
                2. Brand Context:{' '}
              </span>
              {brand ? (
                <span className="text-cyan-700 dark:text-cyan-300 font-medium">
                  {brand.name}
                  {brand.visualIdentity
                    ? ` — ${brand.visualIdentity.slice(0, 80)}${
                        brand.visualIdentity.length > 80 ? '...' : ''
                      }`
                    : ''}
                </span>
              ) : (
                <span className="text-slate-500 dark:text-slate-400">
                  No active brand selected (auditing against platform visual best practices)
                </span>
              )}
            </div>

            <div>
              <label className="mb-2 block text-xs font-semibold text-slate-800 dark:text-slate-200">
                3. Target Platform
              </label>
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-2">
                {ALL_PLATFORMS.map((p) => {
                  const active = targetPlatform === p;
                  return (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setTargetPlatform(p)}
                      className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left text-xs font-medium transition-colors ${
                        active
                          ? 'border-cyan-500 bg-cyan-50 text-cyan-900 dark:border-cyan-400/60 dark:bg-cyan-500/15 dark:text-cyan-200'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-400 dark:hover:bg-slate-800'
                      }`}
                    >
                      <PlatformIcon platform={p} size={14} className="shrink-0" />
                      <span className="truncate">{p}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Goal or Audit Focus (Optional)
              </label>
              <textarea
                rows={3}
                value={contextNotes}
                onChange={(e) => setContextNotes(e.target.value)}
                placeholder="e.g., This is a Reels cover or YouTube thumbnail—what should we change to improve readability and scroll-stop?"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-100"
              />
            </div>

            {(auditError || errorMsg) && (
              <ResilientErrorBanner
                message={auditError?.message || errorMsg}
                code={auditError?.code}
                retryAfterSec={auditError?.retryAfterSec}
                attemptedModels={auditError?.attemptedModels}
                fallbackCandidates={auditError?.fallbackCandidates}
                canRetry={auditError?.canRetry ?? true}
                aiConfig={aiConfig}
                onRetry={hasCreativeInput ? () => runAudit() : undefined}
                onSelectFallback={
                  onUpdateAiConfig && hasCreativeInput
                    ? (cand) => {
                        const nextCfg: AiSelectionConfig = {
                          providerId: cand.providerId,
                          modelId: cand.modelId,
                          fallbackMode: aiConfig?.fallbackMode || 'ask',
                          visionProviderId: cand.providerId,
                          visionModelId: cand.modelId,
                          imageProviderId: aiConfig?.imageProviderId,
                          imageModelId: aiConfig?.imageModelId,
                        };
                        onUpdateAiConfig(nextCfg);
                        runAudit(nextCfg);
                      }
                    : undefined
                }
                onOpenAiSettings={onOpenProviders}
              />
            )}

            <motion.button
              whileTap={{ scale: 0.98 }}
              type="button"
              onClick={() => runAudit()}
              disabled={!hasCreativeInput || isAnalyzing}
              className="w-full rounded-lg bg-cyan-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-cyan-500 disabled:cursor-not-allowed disabled:opacity-45 dark:bg-cyan-500 dark:text-slate-950 dark:hover:bg-cyan-400"
            >
              {isAnalyzing ? 'Analyzing Creative...' : '4. Run Visual Audit'}
            </motion.button>
          </div>
        </div>

        {/* Right Column: Step 5 Structured Visual Evaluation */}
        <div className="lg:col-span-7">
          {!result && !isAnalyzing && (
            <div className="rounded-xl border border-slate-200/90 bg-white/85 backdrop-blur-xl p-10 text-center dark:border-slate-800/90 dark:bg-[#0A101F]/85">
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                No visual audit yet
              </h3>
              <p className="mx-auto mt-2 max-w-md text-sm text-slate-500 dark:text-slate-400">
                Upload a creative asset on the left, pick your target platform, and click Run Visual Audit to get 4-pillar creative craft scores, strengths/weaknesses, platform-specific improvements, and a Content Studio redesign handoff.
              </p>
            </div>
          )}

          {isAnalyzing && (
            <div className="rounded-xl border border-cyan-500/30 bg-white/85 backdrop-blur-xl p-8 space-y-4 dark:border-cyan-400/25 dark:bg-[#0A101F]/85">
              <div className="h-5 w-1/3 animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
              <div className="h-4 w-full animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
              <div className="h-4 w-5/6 animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
              <div className="h-32 w-full animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
            </div>
          )}

          {result && !isAnalyzing && (
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
              className="space-y-6"
            >
              {/* Overall Evaluation + Send to Studio CTA */}
              <div className="rounded-xl border border-slate-200/90 bg-white/85 backdrop-blur-xl p-6 dark:border-slate-800/90 dark:bg-[#0A101F]/85">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-medium text-cyan-700 dark:text-cyan-300">
                      {result.creativeType}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-300">
                      <PlatformIcon platform={targetPlatform} size={13} />
                      {targetPlatform}
                    </span>
                    {brand && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>Brand: {brand.name}</span>
                      </>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 rounded border border-emerald-500/30 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300">
                      <Eye className="h-3 w-3" />
                      Observed Visual Critique
                    </span>
                    {onSendToStudio && (
                      <button
                        type="button"
                        onClick={handleSendRedesignToStudio}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-cyan-500 dark:bg-cyan-500 dark:text-slate-950 dark:hover:bg-cyan-400"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        <span>Send to Content Studio</span>
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
                <h3 className="mt-2 font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                  Overall Creative Evaluation
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                  {result.overallEvaluation}
                </p>
                {result.inspectedLink && (
                  <InspectedLinkList
                    links={[result.inspectedLink]}
                    heading="Inspected Source Link"
                  />
                )}
              </div>

              {/* 4-Pillar Subjective Craft Scores */}
              {pillarList.length > 0 && (
                <div className="rounded-xl border border-slate-200/90 bg-white/85 backdrop-blur-xl p-6 dark:border-slate-800/90 dark:bg-[#0A101F]/85">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                        4-Pillar Creative Audit Scores
                      </h4>
                      <p className="mt-0.5 flex items-center gap-1.5 text-[11px] text-amber-700 dark:text-amber-300">
                        <Info className="h-3.5 w-3.5 shrink-0" />
                        <span>
                          {result.subjectiveScoringDisclaimer ||
                            'Subjective Creative Craft Scores — Not Measured Engagement Performance.'}
                        </span>
                      </p>
                    </div>
                  </div>

                  <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                    {pillarList.map(({ key, label, data }) => {
                      const pct = Math.max(10, Math.min(100, data.score * 10));
                      const barTone =
                        data.score >= 8
                          ? 'bg-emerald-500'
                          : data.score >= 6
                          ? 'bg-cyan-500'
                          : 'bg-amber-500';
                      return (
                        <div
                          key={key}
                          className="rounded-lg border border-slate-200/80 bg-slate-50/60 p-4 dark:border-slate-800 dark:bg-[#0D1528]/70"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                              {label}
                            </span>
                            <span className="font-mono text-sm font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                              {data.score}/10
                            </span>
                          </div>
                          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                            <div
                              className={`h-full rounded-full transition-all ${barTone}`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <p className="mt-2.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                            {data.explanation}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Structured Deep Critique Tabs */}
              <div className="rounded-xl border border-slate-200/90 bg-white/85 backdrop-blur-xl p-6 dark:border-slate-800/90 dark:bg-[#0A101F]/85">
                <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100/90 p-1 dark:bg-[#060A15]">
                  {(
                    [
                      { id: 'hierarchy_layout', label: 'Hierarchy & Layout' },
                      { id: 'brand_type_color', label: 'Brand, Type & Color' },
                      { id: 'platform_recommendations', label: 'Platform Suitability' },
                    ] as const
                  ).map((tab) => {
                    const active = activeSubTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setActiveSubTab(tab.id)}
                        className={`relative flex-1 rounded-md px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                          active
                            ? 'text-slate-900 dark:text-cyan-200'
                            : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                        }`}
                      >
                        {active && (
                          <motion.span
                            layoutId="visual-audit-tab"
                            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                            className="absolute inset-0 rounded-md bg-white shadow-xs dark:bg-[#131D35] dark:ring-1 dark:ring-cyan-400/25"
                          />
                        )}
                        <span className="relative z-10">{tab.label}</span>
                      </button>
                    );
                  })}
                </div>

                <AnimatePresence mode="wait">
                  <motion.dl
                    key={activeSubTab}
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.16 }}
                    className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2"
                  >
                    {activeSubTab === 'hierarchy_layout' &&
                      [
                        ['Visual Hierarchy', result.composition?.visualHierarchy || 'Not specified'],
                        ['Layout Structure', result.design?.layout || 'Not specified'],
                        ['Subject Placement', result.composition?.subjectPlacement || 'Not specified'],
                        ['Framing', result.composition?.framing || 'Not specified'],
                        [
                          'Balance & Negative Space',
                          result.composition?.balanceNegativeSpace || 'Not specified',
                        ],
                        ['Background', result.composition?.background || 'Not specified'],
                      ].map(([k, v]) => (
                        <div key={k} className="border-b border-slate-100 pb-3 dark:border-slate-800/80">
                          <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">{k}</dt>
                          <dd className="mt-1 text-sm text-slate-800 dark:text-slate-200">{v}</dd>
                        </div>
                      ))}

                    {activeSubTab === 'brand_type_color' &&
                      [
                        ['Brand Consistency', result.design?.brandingConsistency || 'Not specified'],
                        [
                          'Typography & Readability',
                          result.design?.typographyReadability || 'Not specified',
                        ],
                        ['Color Usage & Palette', result.design?.colorPalette || 'Not specified'],
                        ['Lighting & Contrast', result.composition?.lightingContrast || 'Not specified'],
                      ].map(([k, v]) => (
                        <div key={k} className="border-b border-slate-100 pb-3 dark:border-slate-800/80">
                          <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">{k}</dt>
                          <dd className="mt-1 text-sm text-slate-800 dark:text-slate-200">{v}</dd>
                        </div>
                      ))}

                    {activeSubTab === 'platform_recommendations' &&
                      [
                        [
                          `${targetPlatform} Suitability & First Impression`,
                          result.marketingEffectiveness?.firstImpression || 'Not specified',
                        ],
                        [
                          'Scroll-Stop & Attention Potential',
                          result.marketingEffectiveness?.attentionPotential || 'Not specified',
                        ],
                        ['Message Clarity', result.marketingEffectiveness?.messageClarity || 'Not specified'],
                        [
                          'Audience Relevance',
                          result.marketingEffectiveness?.audienceRelevance || 'Not specified',
                        ],
                        [
                          'Visual Storytelling',
                          result.marketingEffectiveness?.visualStorytelling || 'Not specified',
                        ],
                        [
                          'Call-to-Action Visibility',
                          result.marketingEffectiveness?.ctaVisibility || 'Not specified',
                        ],
                      ].map(([k, v]) => (
                        <div key={k} className="border-b border-slate-100 pb-3 dark:border-slate-800/80">
                          <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">{k}</dt>
                          <dd className="mt-1 text-sm text-slate-800 dark:text-slate-200">{v}</dd>
                        </div>
                      ))}
                  </motion.dl>
                </AnimatePresence>
              </div>

              {/* Strengths & Weaknesses */}
              <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
                <div className="rounded-xl border border-emerald-500/25 bg-white/85 backdrop-blur-xl p-5 dark:border-emerald-400/20 dark:bg-[#0A101F]/85">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="font-display text-sm font-semibold text-emerald-700 dark:text-emerald-300">
                      Observed Strengths
                    </h4>
                    <span className="text-[10px] font-medium uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                      Visual Craft
                    </span>
                  </div>
                  <ul className="mt-3 space-y-2 text-sm text-slate-700 dark:text-slate-300 list-disc pl-4">
                    {strengths.map((s, i) => (
                      <li key={i}>{s}</li>
                    ))}
                  </ul>
                </div>

                <div className="rounded-xl border border-amber-500/25 bg-white/85 backdrop-blur-xl p-5 dark:border-amber-400/20 dark:bg-[#0A101F]/85">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="font-display text-sm font-semibold text-amber-700 dark:text-amber-300">
                      Observed Weaknesses & Gaps
                    </h4>
                    <span className="text-[10px] font-medium uppercase tracking-wider text-amber-600 dark:text-amber-400">
                      Visual Craft
                    </span>
                  </div>
                  <ul className="mt-3 space-y-2 text-sm text-slate-700 dark:text-slate-300 list-disc pl-4">
                    {weaknesses.map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                </div>
              </div>

              {/* Platform-Specific Improvements & Redesign Suggestions */}
              <div className="rounded-xl border border-violet-500/25 bg-white/85 backdrop-blur-xl p-6 space-y-4 dark:border-violet-400/20 dark:bg-[#0A101F]/85">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {targetPlatform}-Specific Improvements & Redesign Checklist
                  </h4>
                  <span className="inline-flex items-center gap-1 rounded border border-violet-500/30 bg-violet-50 px-2 py-0.5 text-[11px] font-medium text-violet-700 dark:bg-violet-500/10 dark:text-violet-300">
                    <Lightbulb className="h-3 w-3" />
                    AI Suggestion
                  </span>
                </div>

                {platformImprovements.length > 0 && (
                  <div className="rounded-lg border border-cyan-500/25 bg-cyan-50/50 p-4 dark:border-cyan-400/20 dark:bg-cyan-500/10">
                    <p className="text-xs font-semibold text-cyan-800 dark:text-cyan-300">
                      Platform Tweaks for {targetPlatform}
                    </p>
                    <ul className="mt-2 space-y-1.5 text-sm text-slate-700 dark:text-slate-300 list-disc pl-4">
                      {platformImprovements.map((item, i) => (
                        <li key={i}>{item}</li>
                      ))}
                    </ul>
                  </div>
                )}

                <ul className="space-y-2 text-sm text-slate-700 dark:text-slate-300 list-decimal pl-4">
                  {[...recommendedChanges, ...improvementOpportunities].map((item, i) => (
                    <li key={i}>{item}</li>
                  ))}
                </ul>
              </div>

              {/* Redesigned Creative Direction + Image Prompt + Send to Studio */}
              {result.redesignedDirection && (
                <div className="rounded-xl border border-cyan-500/25 bg-white/85 backdrop-blur-xl p-6 space-y-4 dark:border-cyan-400/20 dark:bg-[#0A101F]/85">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-medium text-cyan-700 dark:text-cyan-300">
                        Redesigned Creative Direction
                      </p>
                      <h4 className="mt-0.5 font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                        {result.redesignedDirection.conceptTitle}
                      </h4>
                    </div>
                    <span className="inline-flex items-center gap-1 rounded border border-cyan-500/30 bg-cyan-50 px-2 py-0.5 text-[11px] font-medium text-cyan-700 dark:bg-cyan-500/10 dark:text-cyan-300">
                      <Sparkles className="h-3 w-3" />
                      AI Redesign Suggestion
                    </span>
                  </div>

                  <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    {[
                      ['Creative Direction', result.redesignedDirection.creativeDirection],
                      ['Composition & Layout', result.redesignedDirection.compositionLayout],
                      ['Color Palette', result.redesignedDirection.colorPalette],
                      ['Typography', result.redesignedDirection.typography],
                      ['Text Overlay', result.redesignedDirection.textOverlay],
                      ['Visual Storytelling', result.redesignedDirection.visualStorytelling],
                      ['Editing Notes', result.redesignedDirection.editingNotes],
                    ].map(([label, val]) => (
                      <div key={label}>
                        <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">
                          {label}
                        </dt>
                        <dd className="mt-1 text-sm text-slate-800 dark:text-slate-200">{val}</dd>
                      </div>
                    ))}
                  </dl>

                  {result.imageGenerationPrompt && (
                    <div className="rounded-lg border border-slate-200 bg-slate-50/80 p-4 dark:border-slate-800 dark:bg-[#0D1528]/80">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                          Improved Image-Generation Prompt
                        </span>
                        <button
                          type="button"
                          onClick={handleCopyPrompt}
                          className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs text-cyan-700 hover:bg-cyan-50 dark:text-cyan-300 dark:hover:bg-slate-800"
                        >
                          {copiedPrompt ? (
                            <>
                              <Check className="h-3.5 w-3.5" />
                              <span>Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3.5 w-3.5" />
                              <span>Copy Prompt</span>
                            </>
                          )}
                        </button>
                      </div>
                      <p className="mt-2 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                        {result.imageGenerationPrompt}
                      </p>
                    </div>
                  )}

                  {onSendToStudio && (
                    <div className="flex justify-end pt-1">
                      <button
                        type="button"
                        onClick={handleSendRedesignToStudio}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-600 px-4 py-2 text-xs font-semibold text-white hover:bg-cyan-500 dark:bg-cyan-500 dark:text-slate-950 dark:hover:bg-cyan-400"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        <span>Send to Content Studio ({targetPlatform})</span>
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              )}
            </motion.div>
          )}
        </div>
      </div>
    </div>
  );
};
