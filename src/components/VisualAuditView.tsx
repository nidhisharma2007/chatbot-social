import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Check, Eye, Lightbulb, Sparkles, Upload } from 'lucide-react';
import {
  AiSelectionConfig,
  ALL_PLATFORMS,
  BrandProfile,
  SocialPlatform,
  VisualAuditResult,
} from '../types/bloom';
import { fileToAttachment } from '../utils/fileHelpers';
import { BloomCore } from './BloomCore';
import { PlatformIcon } from './PlatformIcon';
import { safeFetchJson } from '../utils/safeApi';

interface VisualAuditViewProps {
  brand: BrandProfile | null;
  aiConfig?: AiSelectionConfig;
}

const WORKFLOW_STEPS = [
  { num: 1, label: 'Upload Creative' },
  { num: 2, label: 'Brand Context (Optional)' },
  { num: 3, label: 'Target Platform' },
  { num: 4, label: 'Run Audit' },
  { num: 5, label: 'Review & Redesign' },
];

export const VisualAuditView: React.FC<VisualAuditViewProps> = ({ brand, aiConfig }) => {
  const prefersReduced = useReducedMotion();
  const [previewUrl, setPreviewUrl] = useState<string>('');
  const [imageBase64, setImageBase64] = useState<string>('');
  const [mimeType, setMimeType] = useState<string>('image/jpeg');
  const [fileName, setFileName] = useState<string>('');
  const [targetPlatform, setTargetPlatform] = useState<SocialPlatform>(
    brand?.preferredPlatforms?.[0] || 'Instagram'
  );
  const [contextNotes, setContextNotes] = useState<string>('');
  const [activeSubTab, setActiveSubTab] = useState<'hierarchy_layout' | 'brand_type_color' | 'platform_recommendations'>(
    'hierarchy_layout'
  );
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [result, setResult] = useState<VisualAuditResult | null>(null);

  const currentStep = useMemo(() => {
    if (result) return 5;
    if (isAnalyzing) return 4;
    if (!imageBase64) return 1;
    if (!targetPlatform) return 3;
    return 4;
  }, [result, isAnalyzing, imageBase64, targetPlatform]);

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg('');
    try {
      const att = await fileToAttachment(file);
      if (!att.base64Data || !att.previewUrl) {
        throw new Error('Please upload a PNG, JPG, or WebP image file.');
      }
      setImageBase64(att.base64Data);
      setMimeType(att.mimeType);
      setPreviewUrl(att.previewUrl);
      setFileName(att.name);
      setResult(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load image.');
    } finally {
      e.target.value = '';
    }
  };

  const runAudit = async () => {
    if (!imageBase64 || isAnalyzing) return;
    setIsAnalyzing(true);
    setErrorMsg('');
    try {
      const data = await safeFetchJson<VisualAuditResult>(
        '/api/bloom/visual-audit',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            imageBase64,
            mimeType,
            targetPlatform,
            contextNotes,
            brand,
            aiConfig,
          }),
        },
        'Visual audit failed.'
      );
      setResult(data);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to analyze visual.');
    } finally {
      setIsAnalyzing(false);
    }
  };

  const strengths = Array.isArray(result?.strengths) ? result.strengths : [];
  const weaknesses = Array.isArray(result?.weaknesses) ? result.weaknesses : [];
  const recommendedChanges = Array.isArray(result?.recommendedChanges) ? result.recommendedChanges : [];
  const improvementOpportunities = Array.isArray(result?.improvementOpportunities)
    ? result.improvementOpportunities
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
              Upload a social post, thumbnail, carousel frame, or ad creative. Bloom evaluates visual hierarchy, brand consistency, typography, color, layout, and platform suitability with concrete redesign suggestions.
            </p>
          </div>
        </div>
      </div>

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
                1. Creative Asset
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
                      accept="image/*"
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
                  Upload creative or screenshot
                </span>
                <span className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  PNG, JPG, WebP up to 20 MB
                </span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleImageUpload}
                  className="sr-only"
                />
              </label>
            )}
          </div>

          {/* Steps 2-4: Brand Context, Target Platform, Context & Run */}
          <div className="rounded-xl border border-slate-200/90 bg-white/85 backdrop-blur-xl p-5 space-y-4 dark:border-slate-800/90 dark:bg-[#0A101F]/85">
            {/* Step 2: Brand Context */}
            <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5 text-xs dark:border-slate-800 dark:bg-[#0D1528]/70">
              <span className="font-semibold text-slate-700 dark:text-slate-300">
                2. Brand Context:{' '}
              </span>
              {brand ? (
                <span className="text-cyan-700 dark:text-cyan-300 font-medium">
                  {brand.name}
                  {brand.visualIdentity ? ` — ${brand.visualIdentity.slice(0, 80)}${brand.visualIdentity.length > 80 ? '...' : ''}` : ''}
                </span>
              ) : (
                <span className="text-slate-500 dark:text-slate-400">
                  No active brand selected (auditing against platform visual best practices)
                </span>
              )}
            </div>

            {/* Step 3: Target Platform */}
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
                placeholder="e.g., This is a Reels cover or YouTube thumbnail—what should we change to improve readability and CTR?"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-100"
              />
            </div>

            {errorMsg && (
              <div
                role="alert"
                className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200"
              >
                {errorMsg}
              </div>
            )}

            <motion.button
              whileTap={{ scale: 0.98 }}
              type="button"
              onClick={runAudit}
              disabled={!imageBase64 || isAnalyzing}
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
                Upload a creative asset on the left, pick your target platform, and click Run Visual Audit to inspect Visual Hierarchy, Brand Consistency, Typography, Color Usage, Layout, Platform Suitability, and Redesign Suggestions.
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
              {/* Overall Evaluation (Observed Assessment) */}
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
                  <span className="inline-flex items-center gap-1 rounded border border-emerald-500/30 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300">
                    <Eye className="h-3 w-3" />
                    Observed Visual Facts
                  </span>
                </div>
                <h3 className="mt-2 font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                  Overall Creative Evaluation
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                  {result.overallEvaluation}
                </p>
              </div>

              {/* Structured 7-Pillar Critique Tabs */}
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
                        ['Balance & Negative Space', result.composition?.balanceNegativeSpace || 'Not specified'],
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
                        ['Typography & Readability', result.design?.typographyReadability || 'Not specified'],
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
                        [`${targetPlatform} Suitability & First Impression`, result.marketingEffectiveness?.firstImpression || 'Not specified'],
                        ['Scroll-Stop & Attention Potential', result.marketingEffectiveness?.attentionPotential || 'Not specified'],
                        ['Message Clarity', result.marketingEffectiveness?.messageClarity || 'Not specified'],
                        ['Audience Relevance', result.marketingEffectiveness?.audienceRelevance || 'Not specified'],
                        ['Visual Storytelling', result.marketingEffectiveness?.visualStorytelling || 'Not specified'],
                        ['Call-to-Action Visibility', result.marketingEffectiveness?.ctaVisibility || 'Not specified'],
                      ].map(([k, v]) => (
                        <div key={k} className="border-b border-slate-100 pb-3 dark:border-slate-800/80">
                          <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">{k}</dt>
                          <dd className="mt-1 text-sm text-slate-800 dark:text-slate-200">{v}</dd>
                        </div>
                      ))}
                  </motion.dl>
                </AnimatePresence>
              </div>

              {/* Explicit Separation: Observed Visual Facts vs AI Improvement Suggestions */}
              <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
                <div className="rounded-xl border border-emerald-500/25 bg-white/85 backdrop-blur-xl p-5 dark:border-emerald-400/20 dark:bg-[#0A101F]/85">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="font-display text-sm font-semibold text-emerald-700 dark:text-emerald-300">
                      Observed Strengths
                    </h4>
                    <span className="text-[10px] font-medium uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                      Observed Fact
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
                      Observed Fact
                    </span>
                  </div>
                  <ul className="mt-3 space-y-2 text-sm text-slate-700 dark:text-slate-300 list-disc pl-4">
                    {weaknesses.map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                </div>
              </div>

              {/* AI Improvement Recommendations */}
              <div className="rounded-xl border border-violet-500/25 bg-white/85 backdrop-blur-xl p-6 dark:border-violet-400/20 dark:bg-[#0A101F]/85">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Improvement Recommendations
                  </h4>
                  <span className="inline-flex items-center gap-1 rounded border border-violet-500/30 bg-violet-50 px-2 py-0.5 text-[11px] font-medium text-violet-700 dark:bg-violet-500/10 dark:text-violet-300">
                    <Lightbulb className="h-3 w-3" />
                    AI Suggestion
                  </span>
                </div>
                <ul className="mt-3 space-y-2 text-sm text-slate-700 dark:text-slate-300 list-decimal pl-4">
                  {[...recommendedChanges, ...improvementOpportunities].map((item, i) => (
                    <li key={i}>{item}</li>
                  ))}
                </ul>
              </div>

              {/* Redesigned Creative Direction (AI Suggestion) */}
              {result.redesignedDirection && (
                <div className="rounded-xl border border-cyan-500/25 bg-white/85 backdrop-blur-xl p-6 dark:border-cyan-400/20 dark:bg-[#0A101F]/85">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-medium text-cyan-700 dark:text-cyan-300">
                      Redesigned Creative Direction
                    </p>
                    <span className="inline-flex items-center gap-1 rounded border border-cyan-500/30 bg-cyan-50 px-2 py-0.5 text-[11px] font-medium text-cyan-700 dark:bg-cyan-500/10 dark:text-cyan-300">
                      <Sparkles className="h-3 w-3" />
                      AI Redesign Suggestion
                    </span>
                  </div>
                  <h4 className="mt-1 font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                    {result.redesignedDirection.conceptTitle}
                  </h4>
                  <dl className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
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
                        <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">{label}</dt>
                        <dd className="mt-1 text-sm text-slate-800 dark:text-slate-200">{val}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
              )}
            </motion.div>
          )}
        </div>
      </div>
    </div>
  );
};
