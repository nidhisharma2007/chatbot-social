import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  BookmarkCheck,
  BookmarkPlus,
  CalendarPlus,
  Check,
  Copy,
  ExternalLink,
  Globe,
  Image as ImageIcon,
  Pause,
  Pencil,
  Play,
  RefreshCw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  AiSelectionConfig,
  ALL_PLATFORMS,
  AnalysisMode,
  AspectRatioChoice,
  BrandProfile,
  FallbackCandidate,
  GroundingSource,
  PlatformContentPack,
  SocialPlatform,
  StudioDeliverable,
  StudioDraftRecord,
  VisualAssetLabel,
} from '../types/bloom';
import { PLATFORM_SPECS } from '../utils/platformIntel';
import { PlatformPostVisual } from './PlatformPostVisual';
import { PlatformIcon } from './PlatformIcon';
import { BloomCore } from './BloomCore';
import { ResilientErrorBanner } from './ResilientErrorBanner';
import { SafeApiError, safeFetchJson } from '../utils/safeApi';
import { copyTextToClipboard } from '../utils/clipboard';
import { fileToAttachment, IMAGE_FILE_ACCEPT } from '../utils/fileHelpers';
import { buildLocalFallbackStudioDeliverable } from '../utils/visualFallback';

interface ContentStudioViewProps {
  brand: BrandProfile | null;
  scopeId: string;
  aiConfig?: AiSelectionConfig;
  onUpdateAiConfig?: (next: AiSelectionConfig) => void;
  onOpenProviders?: () => void;
  analyticsContext?: string;
  savedDrafts: StudioDraftRecord[];
  onSaveDraft: (draft: StudioDraftRecord) => void;
  onUpdateDraft: (draft: StudioDraftRecord) => void;
  onDeleteDraft: (id: string) => void;
  prefillTopic?: string;
  prefillPlatform?: SocialPlatform | null;
  onSendToCalendar?: (focus: string) => void;
}

const OBJECTIVES = [
  'Engagement & Saves',
  'Follower Growth',
  'Lead Generation',
  'Product Sales & Conversions',
  'Brand Awareness',
];

const DURATIONS = ['30 seconds', '45 seconds', '60 seconds', '90 seconds', '8–10 min YouTube'];

const STUDIO_STEPS = [
  { num: 1, label: 'Brand Context' },
  { num: 2, label: 'Target Platform' },
  { num: 3, label: 'Content Format' },
  { num: 4, label: 'Topic & Objective' },
  { num: 5, label: 'Generate' },
  { num: 6, label: 'Edit & Save' },
];

type OutputTab =
  | 'drafts'
  | 'ideas'
  | 'captions'
  | 'scripts'
  | 'hashtags'
  | 'saved';

export const ContentStudioView: React.FC<ContentStudioViewProps> = ({
  brand,
  scopeId,
  aiConfig,
  onUpdateAiConfig,
  onOpenProviders,
  analyticsContext = '',
  savedDrafts,
  onSaveDraft,
  onUpdateDraft,
  onDeleteDraft,
  prefillTopic,
  prefillPlatform,
  onSendToCalendar,
}) => {
  // Independent local platform scope inside Content Studio
  const [studioMode, setStudioMode] = useState<AnalysisMode>(
    prefillPlatform ? 'individual' : 'cross'
  );
  const [focusedPlatform, setFocusedPlatform] = useState<SocialPlatform>(
    prefillPlatform || brand?.preferredPlatforms?.[0] || 'Instagram'
  );
  const [selectedPlatforms, setSelectedPlatforms] = useState<SocialPlatform[]>(
    prefillPlatform
      ? [prefillPlatform]
      : brand?.preferredPlatforms && brand.preferredPlatforms.length > 0
      ? brand.preferredPlatforms.slice(0, 3)
      : ['Instagram', 'TikTok']
  );

  const [deliverableType, setDeliverableType] = useState<
    'multi_platform_pack' | 'video_storyboard' | 'hooks_seo'
  >('multi_platform_pack');
  const [topic, setTopic] = useState(prefillTopic || '');
  const [objective, setObjective] = useState(OBJECTIVES[0]);
  const [durationTarget, setDurationTarget] = useState(DURATIONS[1]);
  const [conceptsPerPlatform, setConceptsPerPlatform] = useState<number>(1);
  const [preferredAspectRatio, setPreferredAspectRatio] = useState<
    '' | AspectRatioChoice
  >('');
  const [useWebGrounding, setUseWebGrounding] = useState<boolean>(true);
  const [referenceImage, setReferenceImage] = useState<{
    name: string;
    base64Data: string;
    mimeType: string;
    previewUrl: string;
  } | null>(null);
  const [generatingImageIdx, setGeneratingImageIdx] = useState<number | null>(null);
  const [imageFallbackCandidatesByPack, setImageFallbackCandidatesByPack] = useState<
    Record<number, FallbackCandidate[]>
  >({});
  const [studioSources, setStudioSources] = useState<GroundingSource[]>([]);
  const [retrievedAt, setRetrievedAt] = useState<string>('');

  const [isGenerating, setIsGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [studioError, setStudioError] = useState<SafeApiError | null>(null);
  const [result, setResult] = useState<StudioDeliverable | null>(null);
  const [activeDraftId, setActiveDraftId] = useState<string | null>(null);
  const [activeOutputTab, setActiveOutputTab] = useState<OutputTab>(
    savedDrafts.length > 0 ? 'saved' : 'drafts'
  );
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [includeVisuals, setIncludeVisuals] = useState<boolean>(true);
  const [editingPackIndex, setEditingPackIndex] = useState<number | null>(null);

  // Interactive Storyboard Pacing Playback
  const [activeSceneIdx, setActiveSceneIdx] = useState<number>(0);
  const [isPlayingPacing, setIsPlayingPacing] = useState<boolean>(false);

  useEffect(() => {
    if (prefillTopic) setTopic(prefillTopic);
  }, [prefillTopic]);

  useEffect(() => {
    if (prefillPlatform) {
      setStudioMode('individual');
      setFocusedPlatform(prefillPlatform);
      setSelectedPlatforms([prefillPlatform]);
    }
  }, [prefillPlatform]);

  useEffect(() => {
    if (!isPlayingPacing || !result?.storyboard?.length) return;
    const total = result.storyboard.length;
    const timer = window.setInterval(() => {
      setActiveSceneIdx((prev) => {
        if (prev >= total - 1) {
          setIsPlayingPacing(false);
          return 0;
        }
        return prev + 1;
      });
    }, 1800);
    return () => window.clearInterval(timer);
  }, [isPlayingPacing, result?.storyboard?.length]);

  const currentStep = useMemo(() => {
    if (result) return 6;
    if (isGenerating) return 5;
    if (topic.trim()) return 5;
    return 4;
  }, [result, isGenerating, topic]);

  const activeTargetPlatforms = useMemo(
    () => (studioMode === 'individual' ? [focusedPlatform] : selectedPlatforms),
    [studioMode, focusedPlatform, selectedPlatforms]
  );

  const togglePlatform = (p: SocialPlatform) => {
    if (studioMode === 'individual') {
      setFocusedPlatform(p);
      return;
    }
    setSelectedPlatforms((prev) =>
      prev.includes(p) ? (prev.length > 1 ? prev.filter((x) => x !== p) : prev) : [...prev, p]
    );
  };

  const handleReferencePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg('');
    setStudioError(null);
    try {
      const att = await fileToAttachment(file);
      if (!att.base64Data || !att.previewUrl) {
        throw new Error('Please upload an image file (PNG, JPG, WebP, GIF).');
      }
      setReferenceImage({
        name: att.name,
        base64Data: att.base64Data,
        mimeType: att.mimeType,
        previewUrl: att.previewUrl,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load reference image.');
    } finally {
      e.target.value = '';
    }
  };

  const runGeneration = async (configOverride?: AiSelectionConfig) => {
    if (!topic.trim() || isGenerating) return;
    const effectiveConfig = configOverride || aiConfig;
    setIsGenerating(true);
    setErrorMsg('');
    setStudioError(null);
    setIsPlayingPacing(false);

    try {
      const data = await safeFetchJson<
        StudioDeliverable & { sources?: GroundingSource[]; retrievedAt?: string }
      >(
        '/api/bloom/studio',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            topic,
            objective,
            deliverableType,
            platforms: activeTargetPlatforms,
            analysisMode: studioMode,
            focusedPlatform: studioMode === 'individual' ? focusedPlatform : '',
            durationTarget,
            conceptsPerPlatform,
            preferredAspectRatio,
            useWebGrounding,
            analyticsContext,
            referenceImageBase64: referenceImage?.base64Data || '',
            referenceImageMimeType: referenceImage?.mimeType || 'image/jpeg',
            brand,
            aiConfig: effectiveConfig,
          }),
        },
        'Content generation failed.'
      );

      const enrichedPacks = (Array.isArray(data.platformPacks) ? data.platformPacks : []).map(
        (pack) => ({
          ...pack,
          creativeObjective: pack.creativeObjective || objective,
          brandLogoText: pack.brandLogoText || brand?.name || 'BLOOM',
          productImageUrl: pack.productImageUrl || referenceImage?.previewUrl || undefined,
          visualRenderMode:
            pack.visualRenderMode ||
            (pack.imageGenerationStatus === 'generated' && pack.generatedImageUrl
              ? 'ai_image'
              : 'html_css_preview'),
          visualAssetLabel:
            pack.visualAssetLabel ||
            ((pack.imageGenerationStatus === 'generated' && pack.generatedImageUrl
              ? 'AI-generated image'
              : 'Editable HTML/CSS preview') as VisualAssetLabel),
        })
      );

      setResult({ ...data, platformPacks: enrichedPacks });
      setActiveSceneIdx(0);
      setEditingPackIndex(null);
      setActiveDraftId(null);
      setStudioSources(Array.isArray(data.sources) ? data.sources : []);
      setRetrievedAt(data.retrievedAt || '');
      setImageFallbackCandidatesByPack({});

      if (deliverableType === 'video_storyboard') {
        setActiveOutputTab('scripts');
      } else if (deliverableType === 'hooks_seo') {
        setActiveOutputTab('ideas');
      } else {
        setActiveOutputTab('drafts');
      }
    } catch (err) {
      if (err instanceof SafeApiError) {
        setStudioError(err);
        setErrorMsg(err.message);
      } else {
        const msg = err instanceof Error ? err.message : 'Unable to generate studio pack.';
        setStudioError(new SafeApiError(msg, { code: 'UNKNOWN', canRetry: true }));
        setErrorMsg(msg);
      }
    } finally {
      setIsGenerating(false);
    }
  };

  const handleGenerateLocalFallbackPack = (mode: 'html_css_preview' | 'text_concept' = 'html_css_preview') => {
    const localDeliverable = buildLocalFallbackStudioDeliverable({
      topic: topic.trim() || `${brand?.name || 'Brand'} ${objective} campaign`,
      objective,
      deliverableType,
      platforms: activeTargetPlatforms,
      preferredAspectRatio,
      durationTarget,
      brand,
      referenceImageDataUrl: referenceImage?.previewUrl,
      analyticsContext,
      textOnly: mode === 'text_concept',
      reason: studioError?.message || 'AI provider unavailable',
    });
    setResult(localDeliverable);
    setActiveSceneIdx(0);
    setEditingPackIndex(null);
    setActiveDraftId(null);
    setActiveOutputTab('drafts');
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    await runGeneration();
  };

  const handleGeneratePackImage = async (idx: number, imageConfigOverride?: AiSelectionConfig) => {
    if (!result) return;
    const pack = result.platformPacks[idx];
    if (!pack || generatingImageIdx !== null) return;
    setGeneratingImageIdx(idx);
    const effectiveConfig = imageConfigOverride || aiConfig;
    try {
      const promptToUse =
        pack.imageGenerationPrompt ||
        `${pack.visualDirection}. Social media creative for ${brand?.name || 'modern brand'} on ${pack.platform}.`;
      const ratio = pack.aspectRatio || preferredAspectRatio || '4:5';
      const data = await safeFetchJson<{
        generated: boolean;
        imageDataUrl?: string;
        modelId?: string;
        fallbackLevel?: 1 | 2 | 3 | 4;
        assetLabel?: VisualAssetLabel;
        unavailableReason?: string;
        attemptedModels?: string[];
        fallbackCandidates?: FallbackCandidate[];
      }>(
        '/api/bloom/generate-image',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            prompt: promptToUse,
            aspectRatio: ratio,
            referenceImageBase64: referenceImage?.base64Data || '',
            referenceImageMimeType: referenceImage?.mimeType || 'image/jpeg',
            aiConfig: effectiveConfig,
          }),
        },
        'Image generation request failed.'
      );

      if (Array.isArray(data.fallbackCandidates)) {
        setImageFallbackCandidatesByPack((prev) => ({
          ...prev,
          [idx]: data.fallbackCandidates || [],
        }));
      }

      if (data.generated && data.imageDataUrl) {
        updatePackField(idx, {
          generatedImageUrl: data.imageDataUrl,
          generatedImageModel: data.modelId || 'gemini-3.1-flash-lite-image',
          imageGenerationStatus: 'generated',
          visualGenerationLevel: data.fallbackLevel || 1,
          visualAssetLabel: data.assetLabel || 'AI-generated image',
          visualRenderMode: 'ai_image',
          attemptedImageModels: data.attemptedModels,
          imageUnavailableReason: undefined,
        });
      } else {
        const hasAsset = Boolean(pack.productImageUrl || referenceImage?.previewUrl);
        updatePackField(idx, {
          imageGenerationStatus: hasAsset ? 'data_driven' : 'preview_only',
          visualGenerationLevel: hasAsset ? 3 : 2,
          visualAssetLabel: 'Editable HTML/CSS preview',
          visualRenderMode: 'html_css_preview',
          productImageUrl: pack.productImageUrl || referenceImage?.previewUrl,
          attemptedImageModels: data.attemptedModels,
          imageUnavailableReason:
            data.unavailableReason || 'Configured API key does not support image generation.',
        });
      }
    } catch (err) {
      const apiErr = err instanceof SafeApiError ? err : null;
      if (apiErr && apiErr.fallbackCandidates.length > 0) {
        setImageFallbackCandidatesByPack((prev) => ({
          ...prev,
          [idx]: apiErr.fallbackCandidates,
        }));
      }
      const hasAsset = Boolean(pack.productImageUrl || referenceImage?.previewUrl);
      updatePackField(idx, {
        imageGenerationStatus: hasAsset ? 'data_driven' : 'preview_only',
        visualGenerationLevel: hasAsset ? 3 : 2,
        visualAssetLabel: 'Editable HTML/CSS preview',
        visualRenderMode: 'html_css_preview',
        productImageUrl: pack.productImageUrl || referenceImage?.previewUrl,
        attemptedImageModels: apiErr?.attemptedModels,
        imageUnavailableReason:
          err instanceof Error ? err.message : 'Image generation request failed.',
      });
    } finally {
      setGeneratingImageIdx(null);
    }
  };

  const handleSaveCurrentDraft = () => {
    if (!result) return;
    const now = new Date().toISOString();
    const formatLabel =
      deliverableType === 'video_storyboard'
        ? 'Video Script & Storyboard'
        : deliverableType === 'hooks_seo'
        ? 'Hooks & Social SEO'
        : studioMode === 'individual'
        ? `${focusedPlatform} Post Pack`
        : 'Multi-Platform Pack';

    if (activeDraftId) {
      const existing = savedDrafts.find((d) => d.id === activeDraftId);
      if (existing) {
        onUpdateDraft({
          ...existing,
          title: result.title || existing.title,
          topic: topic || existing.topic,
          objective,
          formatLabel,
          platforms: activeTargetPlatforms,
          deliverable: result,
          updatedAt: now,
        });
        return;
      }
    }

    const newDraft: StudioDraftRecord = {
      id: `draft-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      brandId: scopeId,
      title: result.title || topic.slice(0, 48) || 'Studio Draft',
      topic: topic || result.title,
      objective,
      formatLabel,
      platforms: activeTargetPlatforms,
      deliverable: result,
      createdAt: now,
      updatedAt: now,
    };
    onSaveDraft(newDraft);
    setActiveDraftId(newDraft.id);
  };

  const handleLoadSavedDraft = (draft: StudioDraftRecord) => {
    setResult(draft.deliverable);
    setTopic(draft.topic);
    setObjective(draft.objective || OBJECTIVES[0]);
    if (draft.platforms.length === 1) {
      setStudioMode('individual');
      setFocusedPlatform(draft.platforms[0]);
    } else if (draft.platforms.length > 1) {
      setStudioMode('cross');
      setSelectedPlatforms(draft.platforms);
    }
    setActiveDraftId(draft.id);
    setEditingPackIndex(null);
    setActiveOutputTab('drafts');
  };

  const updatePackField = (
    idx: number,
    patch: Partial<PlatformContentPack>
  ) => {
    if (!result) return;
    const nextPacks = result.platformPacks.map((p, i) => (i === idx ? { ...p, ...patch } : p));
    const nextResult: StudioDeliverable = {
      ...result,
      platformPacks: nextPacks,
    };
    setResult(nextResult);
    if (activeDraftId) {
      const existing = savedDrafts.find((d) => d.id === activeDraftId);
      if (existing) {
        onUpdateDraft({
          ...existing,
          deliverable: nextResult,
          updatedAt: new Date().toISOString(),
        });
      }
    }
  };

  const copyText = async (key: string, text: string) => {
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    }
  };

  const activeScene = result?.storyboard?.[activeSceneIdx] || null;
  const platformPacks = Array.isArray(result?.platformPacks) ? result.platformPacks : [];
  const hookVariations = Array.isArray(result?.hookVariations) ? result.hookVariations : [];
  const storyboard = Array.isArray(result?.storyboard) ? result.storyboard : [];
  const bRollSuggestions = Array.isArray(result?.bRollSuggestions) ? result.bRollSuggestions : [];
  const editingInstructions = Array.isArray(result?.editingInstructions)
    ? result.editingInstructions
    : [];

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-8">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200/80 pb-6 dark:border-slate-800/80">
        <div className="flex items-start gap-4">
          <BloomCore
            state={isGenerating ? 'generating' : result ? 'completed' : 'idle'}
            size="md"
            className="hidden sm:inline-flex"
          />
          <div>
            <h2 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
              Content Studio & Asset Generator
            </h2>
            <p className="mt-1 max-w-2xl text-sm text-slate-600 dark:text-slate-400">
              Generate platform-specific post drafts, content ideas, captions, spoken scripts, storyboards, and hashtag packs{brand ? ` tailored to ${brand.name}` : ' ready for any brand or creator workflow'}.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setActiveOutputTab('saved')}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:border-cyan-500/40 dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-200"
        >
          <BookmarkCheck className="h-3.5 w-3.5 text-cyan-500" />
          <span>Saved Drafts ({savedDrafts.length})</span>
        </button>
      </div>

      {/* 6-Step Guided Workflow Bar */}
      <div className="mt-6 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {STUDIO_STEPS.map((step) => {
          const done = step.num < currentStep || (step.num === 6 && Boolean(activeDraftId));
          const active = step.num === currentStep && !done;
          return (
            <div
              key={step.num}
              className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-xs transition-colors ${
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

      {/* Studio Brief Form */}
      <form
        onSubmit={handleGenerate}
        className="mt-6 rounded-xl border border-slate-200/90 bg-white/85 backdrop-blur-xl p-6 space-y-5 dark:border-slate-800/90 dark:bg-[#0A101F]/85"
      >
        {/* Step 1: Creative Context Engine Inputs */}
        <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-3.5 text-xs space-y-3 dark:border-slate-800 dark:bg-[#0D1528]/70">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="font-semibold text-slate-700 dark:text-slate-300">
                1. Creative Context Engine:{' '}
              </span>
              {brand ? (
                <span className="font-medium text-cyan-700 dark:text-cyan-300">
                  {brand.name}
                  {brand.voiceTone ? ` · Voice: ${brand.voiceTone}` : ''}
                </span>
              ) : (
                <span className="text-slate-500 dark:text-slate-400">
                  No active brand selected (brand-agnostic mode)
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {brand?.colorPalette && brand.colorPalette.length > 0 && (
                <div className="flex items-center gap-1" title="Brand color palette connected">
                  {brand.colorPalette.slice(0, 4).map((hex) => (
                    <span
                      key={hex}
                      className="h-3.5 w-3.5 rounded-full border border-white/60 shadow-xs"
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </div>
              )}
              <span
                className={`rounded border px-2 py-0.5 text-[11px] font-medium ${
                  analyticsContext
                    ? 'border-emerald-500/35 bg-emerald-50 text-emerald-700 dark:border-emerald-400/30 dark:bg-emerald-500/10 dark:text-emerald-300'
                    : 'border-slate-200 bg-white text-slate-500 dark:border-slate-700 dark:bg-[#0A101F] dark:text-slate-400'
                }`}
              >
                {analyticsContext ? 'Verified Analytics Linked' : 'No Analytics CSV'}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1 border-t border-slate-200/70 dark:border-slate-800">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:border-cyan-500/40 dark:border-slate-700 dark:bg-[#0A101F] dark:text-slate-200">
              <Upload className="h-3.5 w-3.5 text-cyan-500" />
              <span>{referenceImage ? 'Change Product/Ref Photo' : 'Upload Product / Reference Photo'}</span>
              <input
                type="file"
                accept={IMAGE_FILE_ACCEPT}
                onChange={handleReferencePhotoUpload}
                className="sr-only"
              />
            </label>

            {referenceImage && (
              <div className="inline-flex items-center gap-2 rounded-lg border border-cyan-500/35 bg-cyan-50/70 px-2 py-1 dark:border-cyan-400/30 dark:bg-cyan-500/10">
                <img
                  src={referenceImage.previewUrl}
                  alt={referenceImage.name}
                  className="h-6 w-6 rounded object-cover"
                />
                <span className="max-w-[140px] truncate text-[11px] font-medium text-cyan-900 dark:text-cyan-200">
                  {referenceImage.name}
                </span>
                <button
                  type="button"
                  onClick={() => setReferenceImage(null)}
                  aria-label="Remove reference image"
                  className="text-slate-500 hover:text-rose-500"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => setUseWebGrounding((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
                useWebGrounding
                  ? 'border-cyan-500/50 bg-cyan-50 text-cyan-800 dark:border-cyan-400/40 dark:bg-cyan-500/15 dark:text-cyan-200'
                  : 'border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-[#0A101F] dark:text-slate-400'
              }`}
            >
              <Globe className="h-3.5 w-3.5" />
              <span>Live Web Trends: {useWebGrounding ? 'On (Gemini)' : 'Off'}</span>
            </button>
          </div>
        </div>

        {/* Step 2 & 3: Format + Single/Multi-Platform Focus */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100/90 p-1 dark:bg-[#060A15]">
            {(
              [
                {
                  id: 'multi_platform_pack',
                  label:
                    studioMode === 'individual'
                      ? `${focusedPlatform} Post Drafts`
                      : 'Multi-Platform Post Pack',
                },
                { id: 'video_storyboard', label: 'Video Script & Storyboard' },
                { id: 'hooks_seo', label: 'Content Ideas, Hooks & SEO' },
              ] as const
            ).map((mode) => {
              const active = deliverableType === mode.id;
              return (
                <button
                  key={mode.id}
                  type="button"
                  onClick={() => setDeliverableType(mode.id)}
                  className={`relative rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'text-slate-900 dark:text-cyan-200'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="studio-deliverable-type"
                      transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                      className="absolute inset-0 rounded-md bg-white shadow-xs dark:bg-[#131D35] dark:ring-1 dark:ring-cyan-400/25"
                    />
                  )}
                  <span className="relative z-10">{mode.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1 rounded-lg bg-slate-100/90 p-1 dark:bg-[#060A15]">
            {(
              [
                { id: 'cross', label: 'Multi-Platform Pack' },
                { id: 'individual', label: 'Single Platform Focus' },
              ] as const
            ).map((sm) => {
              const active = studioMode === sm.id;
              return (
                <button
                  key={sm.id}
                  type="button"
                  onClick={() => setStudioMode(sm.id)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-white text-cyan-800 shadow-xs dark:bg-[#131D35] dark:text-cyan-300'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  {sm.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Step 2: Target Platforms */}
        <div>
          <label className="mb-2 block text-xs font-semibold text-slate-800 dark:text-slate-200">
            {studioMode === 'individual'
              ? `2. Focused Platform (${focusedPlatform})`
              : '2. Target Platforms (independent Studio selection — select one or more)'}
          </label>
          <div className="flex flex-wrap gap-2">
            {ALL_PLATFORMS.map((p) => {
              const active =
                studioMode === 'individual'
                  ? focusedPlatform === p
                  : selectedPlatforms.includes(p);
              return (
                <button
                  key={p}
                  type="button"
                  onClick={() => togglePlatform(p)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-cyan-600 text-white dark:bg-cyan-500/20 dark:text-cyan-300 dark:ring-1 dark:ring-cyan-400/40'
                      : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-400 dark:hover:bg-slate-800'
                  }`}
                >
                  <PlatformIcon platform={p} size={14} />
                  <span>{p}</span>
                </button>
              );
            })}
          </div>
        </div>

        {studioMode === 'individual' && PLATFORM_SPECS[focusedPlatform] && (
          <div className="rounded-lg border border-cyan-500/30 bg-cyan-50/70 px-3.5 py-2.5 text-xs text-cyan-900 dark:border-cyan-400/30 dark:bg-cyan-500/10 dark:text-cyan-200">
            <span className="font-semibold">{focusedPlatform} Best Practice: </span>
            {PLATFORM_SPECS[focusedPlatform].studioGuidance}
          </div>
        )}

        {/* Step 4: Topic & Objective */}
        <div>
          <label className="mb-1.5 block text-xs font-semibold text-slate-800 dark:text-slate-200">
            4. Topic, Product Launch, or Campaign Concept
          </label>
          <textarea
            rows={2}
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            placeholder="e.g., 3 costly hydration mistakes outdoor commuters make — and how our insulated bottle fixes them"
            className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-100"
            required
          />
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
              Primary Objective
            </label>
            <select
              value={objective}
              onChange={(e) => setObjective(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-100"
            >
              {OBJECTIVES.map((obj) => (
                <option key={obj} value={obj}>
                  {obj}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
              Video Target Duration
            </label>
            <select
              value={durationTarget}
              onChange={(e) => setDurationTarget(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-100"
            >
              {DURATIONS.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
              Concepts Per Platform
            </label>
            <select
              value={conceptsPerPlatform}
              onChange={(e) => setConceptsPerPlatform(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-100"
            >
              <option value={1}>1 concept / platform</option>
              <option value={2}>2 concepts / platform</option>
              <option value={3}>3 concepts / platform</option>
            </select>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
              Visual Aspect Ratio
            </label>
            <select
              value={preferredAspectRatio}
              onChange={(e) =>
                setPreferredAspectRatio(e.target.value as '' | AspectRatioChoice)
              }
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-100"
            >
              <option value="">Platform Native (Auto)</option>
              <option value="1:1">1:1 Square</option>
              <option value="4:5">4:5 Portrait Feed</option>
              <option value="9:16">9:16 Vertical (Reels / TikTok)</option>
              <option value="16:9">16:9 Landscape (YouTube)</option>
              <option value="2:3">2:3 Pinterest Pin</option>
            </select>
          </div>
        </div>

        {(studioError || errorMsg) && (
          <div className="space-y-2">
            <ResilientErrorBanner
              message={studioError?.message || errorMsg}
              code={studioError?.code}
              retryAfterSec={studioError?.retryAfterSec}
              attemptedModels={studioError?.attemptedModels}
              fallbackCandidates={studioError?.fallbackCandidates}
              canRetry={studioError?.canRetry ?? true}
              aiConfig={aiConfig}
              onRetry={() => runGeneration()}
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
                      runGeneration(nextCfg);
                    }
                  : undefined
              }
              onGenerateLocalPreview={() => handleGenerateLocalFallbackPack('html_css_preview')}
              localPreviewLabel="Generate Editable Visual Preview (Levels 2–3)"
              onOpenAiSettings={onOpenProviders}
            />
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => handleGenerateLocalFallbackPack('text_concept')}
                className="text-[11px] font-medium text-cyan-700 underline underline-offset-2 hover:text-cyan-600 dark:text-cyan-300"
              >
                Or generate Level 4 Text-Only Creative Package offline
              </button>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <button
            type="button"
            onClick={() => setIncludeVisuals((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
              includeVisuals
                ? 'border-cyan-500/60 bg-cyan-50 text-cyan-800 dark:border-cyan-400/45 dark:bg-cyan-500/15 dark:text-cyan-300'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-400'
            }`}
          >
            <ImageIcon className="h-3.5 w-3.5" />
            <span>{includeVisuals ? 'Include Post Visuals: On' : 'Include Post Visuals: Off'}</span>
          </button>

          <motion.button
            whileTap={{ scale: 0.98 }}
            type="submit"
            disabled={isGenerating || !topic.trim()}
            className="rounded-lg bg-cyan-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-cyan-500 disabled:cursor-not-allowed disabled:opacity-45 dark:bg-cyan-500 dark:text-slate-950 dark:hover:bg-cyan-400 whitespace-nowrap"
          >
            {isGenerating ? 'Producing Studio Assets...' : '5. Generate Content Pack'}
          </motion.button>
        </div>
      </form>

      {/* Generating Skeleton */}
      {isGenerating && (
        <div className="mt-8 rounded-xl border border-cyan-500/30 bg-white/85 backdrop-blur-xl p-8 space-y-4 dark:border-cyan-400/25 dark:bg-[#0A101F]/85">
          <div className="h-5 w-1/3 animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
          <div className="h-4 w-2/3 animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
          <div className="h-48 w-full animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
        </div>
      )}

      {/* Structured Output Workspace + Persistent Saved Drafts */}
      {!isGenerating && (result || savedDrafts.length > 0) && (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25 }}
          className="mt-8 space-y-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="min-w-0">
              {result ? (
                <>
                  <h3 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
                    {result.title}
                  </h3>
                  <p className="mt-1 max-w-3xl text-sm text-slate-600 dark:text-slate-400">
                    {result.summary}
                  </p>
                </>
              ) : (
                <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                  Saved Studio Drafts
                </h3>
              )}
            </div>

            {result && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => runGeneration()}
                  disabled={isGenerating}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:border-cyan-500/40 dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-200"
                >
                  <RefreshCw className="h-3.5 w-3.5 text-cyan-500" />
                  <span>Regenerate Pack</span>
                </button>
                <button
                  type="button"
                  onClick={handleSaveCurrentDraft}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                    activeDraftId
                      ? 'border border-emerald-500/40 bg-emerald-50 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300'
                      : 'bg-cyan-600 text-white hover:bg-cyan-500 dark:bg-cyan-500 dark:text-slate-950'
                  }`}
                >
                  {activeDraftId ? (
                    <>
                      <BookmarkCheck className="h-3.5 w-3.5" />
                      <span>Saved (Auto-Syncing Edits)</span>
                    </>
                  ) : (
                    <>
                      <BookmarkPlus className="h-3.5 w-3.5" />
                      <span>Save Draft</span>
                    </>
                  )}
                </button>
              </div>
            )}
          </div>

          {result && studioSources.length > 0 && (
            <div className="rounded-xl border border-cyan-500/25 bg-cyan-50/40 p-3.5 text-xs dark:border-cyan-400/20 dark:bg-cyan-500/10">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <span className="inline-flex items-center gap-1.5 font-semibold text-cyan-800 dark:text-cyan-200">
                  <Globe className="h-3.5 w-3.5" />
                  Live Trend Sources Cited
                </span>
                {retrievedAt && (
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    Retrieved {new Date(retrievedAt).toLocaleString()}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                {studioSources.map((src, i) => (
                  <a
                    key={i}
                    href={src.uri}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-md border border-cyan-500/30 bg-white px-2.5 py-1 text-[11px] font-medium text-cyan-800 hover:border-cyan-500 dark:border-cyan-400/25 dark:bg-[#0A101F] dark:text-cyan-200"
                  >
                    <span className="max-w-[200px] truncate">{src.title || src.domain}</span>
                    {src.domain && (
                      <span className="text-slate-400">({src.domain})</span>
                    )}
                    <ExternalLink className="h-3 w-3 shrink-0" />
                  </a>
                ))}
              </div>
            </div>
          )}

          {/* Organized Output Tabs */}
          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100/90 p-1 w-fit dark:bg-[#060A15]">
            {(
              [
                ...(result
                  ? [
                      { id: 'drafts' as const, label: `Platform Drafts (${platformPacks.length})` },
                      { id: 'ideas' as const, label: `Content Ideas (${hookVariations.length})` },
                      { id: 'captions' as const, label: 'Captions & Copy' },
                      { id: 'scripts' as const, label: 'Scripts & Storyboard' },
                      { id: 'hashtags' as const, label: 'Hashtags & SEO' },
                    ]
                  : []),
                { id: 'saved' as const, label: `Saved Drafts (${savedDrafts.length})` },
              ]
            ).map((tab) => {
              const active = activeOutputTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveOutputTab(tab.id)}
                  className={`relative rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'text-slate-900 dark:text-cyan-200'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="studio-output-tab"
                      transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                      className="absolute inset-0 rounded-md bg-white shadow-xs dark:bg-[#131D35] dark:ring-1 dark:ring-cyan-400/25"
                    />
                  )}
                  <span className="relative z-10">{tab.label}</span>
                </button>
              );
            })}
          </div>

          {/* Tab 1: Platform-Specific Content & Post Drafts (with Inline Edit & Creative Context) */}
          {activeOutputTab === 'drafts' && result && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              {platformPacks.map((pack, idx) => {
                const fullCopy = `${pack.hook}\n\n${pack.body}\n\n${pack.cta}\n\n${(pack.hashtags || []).join(' ')}`;
                const key = `pack-${idx}`;
                const isEditing = editingPackIndex === idx;
                const packSources = pack.trendSources || studioSources;
                return (
                  <motion.div
                    key={key}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.25, delay: idx * 0.04 }}
                    className="flex flex-col justify-between rounded-xl border border-slate-200/90 bg-white/85 backdrop-blur-xl p-6 dark:border-slate-800/90 dark:bg-[#0A101F]/85"
                  >
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800/80">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                            <PlatformIcon platform={pack.platform} size={15} />
                            <span className="font-semibold text-slate-900 dark:text-slate-100">
                              {pack.platform} · {pack.format}
                            </span>
                          </div>
                          {pack.creativeTitle && (
                            <p className="mt-1 truncate text-xs font-medium text-cyan-700 dark:text-cyan-300">
                              {pack.creativeTitle}
                            </p>
                          )}
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {onSendToCalendar && (
                            <button
                              type="button"
                              onClick={() =>
                                onSendToCalendar(
                                  `${pack.platform} (${pack.format}): ${pack.creativeTitle || pack.hook} — ${pack.cta}`
                                )
                              }
                              title="Send concept to Campaign Plan"
                              className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs text-slate-600 hover:bg-slate-100 hover:text-cyan-700 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-cyan-300"
                            >
                              <CalendarPlus className="h-3 w-3" />
                              <span>Plan</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setEditingPackIndex(isEditing ? null : idx)}
                            className={`inline-flex items-center gap-1 rounded px-2 py-1 text-xs ${
                              isEditing
                                ? 'bg-cyan-50 text-cyan-700 dark:bg-cyan-500/15 dark:text-cyan-300'
                                : 'text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800'
                            }`}
                          >
                            <Pencil className="h-3 w-3" />
                            <span>{isEditing ? 'Done' : 'Edit'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => copyText(key, fullCopy)}
                            className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-cyan-300"
                          >
                            {copiedKey === key ? (
                              <>
                                <Check className="h-3.5 w-3.5 text-cyan-400" />
                                <span>Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="h-3.5 w-3.5" />
                                <span>Copy</span>
                              </>
                            )}
                          </button>
                        </div>
                      </div>

                      {isEditing ? (
                        <div className="mt-4 space-y-3 text-xs">
                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <div>
                              <label className="mb-1 block font-medium text-slate-500 dark:text-slate-400">
                                Creative Objective
                              </label>
                              <input
                                type="text"
                                value={pack.creativeObjective || ''}
                                onChange={(e) =>
                                  updatePackField(idx, { creativeObjective: e.target.value })
                                }
                                placeholder={objective}
                                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-slate-700 dark:bg-[#0D1528] dark:text-slate-100"
                              />
                            </div>
                            <div>
                              <label className="mb-1 block font-medium text-slate-500 dark:text-slate-400">
                                Brand Logo Mark
                              </label>
                              <input
                                type="text"
                                value={pack.brandLogoText ?? brand?.name ?? ''}
                                onChange={(e) =>
                                  updatePackField(idx, { brandLogoText: e.target.value })
                                }
                                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-slate-700 dark:bg-[#0D1528] dark:text-slate-100"
                              />
                            </div>
                          </div>
                          <div>
                            <label className="mb-1 block font-medium text-slate-500 dark:text-slate-400">
                              Opening Hook
                            </label>
                            <input
                              type="text"
                              value={pack.hook}
                              onChange={(e) => updatePackField(idx, { hook: e.target.value })}
                              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-slate-700 dark:bg-[#0D1528] dark:text-slate-100"
                            />
                          </div>
                          <div>
                            <label className="mb-1 block font-medium text-slate-500 dark:text-slate-400">
                              Caption / Script Body
                            </label>
                            <textarea
                              rows={4}
                              value={pack.body}
                              onChange={(e) => updatePackField(idx, { body: e.target.value })}
                              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-slate-700 dark:bg-[#0D1528] dark:text-slate-100"
                            />
                          </div>
                          <div>
                            <label className="mb-1 block font-medium text-slate-500 dark:text-slate-400">
                              Call to Action
                            </label>
                            <input
                              type="text"
                              value={pack.cta}
                              onChange={(e) => updatePackField(idx, { cta: e.target.value })}
                              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-slate-700 dark:bg-[#0D1528] dark:text-slate-100"
                            />
                          </div>
                          <div>
                            <label className="mb-1 block font-medium text-slate-500 dark:text-slate-400">
                              Visual Headline / Overlay Copy
                            </label>
                            <input
                              type="text"
                              value={pack.visualHeadline || pack.hook}
                              onChange={(e) =>
                                updatePackField(idx, { visualHeadline: e.target.value })
                              }
                              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-slate-700 dark:bg-[#0D1528] dark:text-slate-100"
                            />
                          </div>
                          <div>
                            <label className="mb-1 block font-medium text-slate-500 dark:text-slate-400">
                              Image-Generation Prompt
                            </label>
                            <textarea
                              rows={2}
                              value={pack.imageGenerationPrompt || ''}
                              onChange={(e) =>
                                updatePackField(idx, { imageGenerationPrompt: e.target.value })
                              }
                              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-slate-700 dark:bg-[#0D1528] dark:text-slate-100"
                            />
                          </div>
                          <div>
                            <label className="mb-1 block font-medium text-slate-500 dark:text-slate-400">
                              Hashtags (space-separated)
                            </label>
                            <input
                              type="text"
                              value={(pack.hashtags || []).join(' ')}
                              onChange={(e) =>
                                updatePackField(idx, {
                                  hashtags: e.target.value
                                    .split(/\s+/)
                                    .map((h) => h.trim())
                                    .filter(Boolean),
                                })
                              }
                              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-slate-700 dark:bg-[#0D1528] dark:text-slate-100"
                            />
                          </div>
                        </div>
                      ) : (
                        <div className="mt-4 space-y-3 text-sm">
                          {(pack.creativeObjective || pack.audienceInsight) && (
                            <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-3 text-xs space-y-1.5 dark:border-slate-800 dark:bg-[#0D1528]/60">
                              {pack.creativeObjective && (
                                <p className="text-slate-700 dark:text-slate-300">
                                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                                    Objective:{' '}
                                  </span>
                                  {pack.creativeObjective}
                                </p>
                              )}
                              {pack.audienceInsight && (
                                <p className="text-slate-600 dark:text-slate-400">
                                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                                    Audience Insight:{' '}
                                  </span>
                                  {pack.audienceInsight}
                                </p>
                              )}
                            </div>
                          )}

                          <div>
                            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                              Opening Hook
                            </span>
                            <p className="mt-0.5 font-medium text-slate-900 dark:text-slate-100">
                              {pack.hook}
                            </p>
                          </div>

                          <div>
                            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                              Caption / Script Body
                            </span>
                            <p className="mt-0.5 whitespace-pre-wrap leading-relaxed text-slate-700 dark:text-slate-300">
                              {pack.body}
                            </p>
                          </div>

                          <div>
                            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                              Call to Action
                            </span>
                            <p className="mt-0.5 text-slate-800 dark:text-slate-200">{pack.cta}</p>
                          </div>

                          <div className="rounded-lg border border-slate-200/80 bg-slate-50/60 p-3 text-xs space-y-1.5 dark:border-slate-800 dark:bg-[#0D1528]/50">
                            <p className="text-slate-700 dark:text-slate-300">
                              <span className="font-semibold text-slate-900 dark:text-slate-100">
                                Visual Direction:{' '}
                              </span>
                              {pack.visualDirection}
                            </p>
                            {pack.compositionInstructions && (
                              <p className="text-slate-600 dark:text-slate-400">
                                <span className="font-semibold text-slate-800 dark:text-slate-200">
                                  Composition:{' '}
                                </span>
                                {pack.compositionInstructions}
                              </p>
                            )}
                            {pack.colorTypographySpec && (
                              <p className="text-slate-600 dark:text-slate-400">
                                <span className="font-semibold text-slate-800 dark:text-slate-200">
                                  Colour & Type:{' '}
                                </span>
                                {pack.colorTypographySpec}
                              </p>
                            )}
                            {pack.whyItFitsPlatform && (
                              <p className="text-slate-600 dark:text-slate-400">
                                <span className="font-semibold text-slate-800 dark:text-slate-200">
                                  Why it fits {pack.platform}:{' '}
                                </span>
                                {pack.whyItFitsPlatform}
                              </p>
                            )}
                          </div>

                          {pack.imageGenerationPrompt && (
                            <div className="rounded-lg border border-slate-200 bg-white/80 p-3 text-xs dark:border-slate-800 dark:bg-[#060A15]">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-semibold text-slate-800 dark:text-slate-200">
                                  Image-Generation Prompt
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    copyText(`img-prompt-${idx}`, pack.imageGenerationPrompt || '')
                                  }
                                  className="inline-flex items-center gap-1 text-[11px] font-medium text-cyan-700 hover:underline dark:text-cyan-300"
                                >
                                  {copiedKey === `img-prompt-${idx}` ? (
                                    <>
                                      <Check className="h-3 w-3" />
                                      <span>Copied</span>
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="h-3 w-3" />
                                      <span>Copy Prompt</span>
                                    </>
                                  )}
                                </button>
                              </div>
                              <p className="mt-1 leading-relaxed text-slate-600 dark:text-slate-400">
                                {pack.imageGenerationPrompt}
                              </p>
                            </div>
                          )}

                          {includeVisuals && (
                            <div className="pt-2">
                              <PlatformPostVisual
                                pack={pack}
                                brand={brand}
                                onUpdatePack={(patch) => updatePackField(idx, patch)}
                                onGenerateImage={() => handleGeneratePackImage(idx)}
                                isGeneratingImage={generatingImageIdx === idx}
                                imageFallbackCandidates={imageFallbackCandidatesByPack[idx] || []}
                                onSelectImageFallback={async (cand) => {
                                  const nextCfg: AiSelectionConfig = {
                                    providerId: aiConfig?.providerId || 'gemini_default',
                                    modelId: aiConfig?.modelId || 'gemini-4-hydrogen',
                                    fallbackMode: aiConfig?.fallbackMode || 'ask',
                                    visionProviderId: aiConfig?.visionProviderId,
                                    visionModelId: aiConfig?.visionModelId,
                                    imageProviderId: cand.providerId,
                                    imageModelId: cand.modelId,
                                  };
                                  onUpdateAiConfig?.(nextCfg);
                                  await handleGeneratePackImage(idx, nextCfg);
                                }}
                                onSendToCalendar={
                                  onSendToCalendar
                                    ? (p) =>
                                        onSendToCalendar(
                                          `${p.platform} (${p.format}, ${p.aspectRatio || 'auto'}): ${p.creativeTitle || p.hook} — ${p.cta}`
                                        )
                                    : undefined
                                }
                              />
                            </div>
                          )}

                          {packSources.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[11px] text-slate-500 dark:text-slate-400">
                              <span className="font-medium">Trend refs:</span>
                              {packSources.slice(0, 3).map((src, sIdx) => (
                                <a
                                  key={sIdx}
                                  href={src.uri}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-cyan-700 hover:underline dark:text-cyan-300"
                                >
                                  <span>{src.domain || src.title}</span>
                                  <ExternalLink className="h-2.5 w-2.5" />
                                </a>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="mt-5 border-t border-slate-100 pt-3 text-xs text-slate-500 dark:border-slate-800/80 dark:text-slate-400 space-y-1">
                      <p>
                        <span className="font-medium text-slate-700 dark:text-slate-300">SEO:</span>{' '}
                        {(pack.seoKeywords || []).join(', ')}
                      </p>
                      <p className="text-cyan-700 dark:text-cyan-300">
                        {(pack.hashtags || []).join(' ')}
                      </p>
                      <p>{pack.postingNote}</p>
                    </div>
                  </motion.div>
                );
              })}
            </div>
          )}

          {/* Tab 2: Content Ideas & Hook Variations */}
          {activeOutputTab === 'ideas' && result && (
            <div className="rounded-xl border border-slate-200/90 bg-white/85 backdrop-blur-xl p-6 dark:border-slate-800/90 dark:bg-[#0A101F]/85">
              <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Content Ideas & Scroll-Stopping Hook Angles
              </h4>
              <div className="mt-4 divide-y divide-slate-200 dark:divide-slate-800">
                {hookVariations.map((h, i) => (
                  <div key={i} className="py-3.5 first:pt-0 last:pb-0">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-xs font-medium text-cyan-700 dark:text-cyan-300">
                          {h.angle}
                        </p>
                        <p className="mt-0.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {h.hook}
                        </p>
                        <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                          {h.whyItWorks}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => copyText(`idea-${i}`, h.hook)}
                        className="shrink-0 rounded p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-cyan-300"
                        aria-label="Copy idea"
                      >
                        {copiedKey === `idea-${i}` ? (
                          <Check className="h-3.5 w-3.5 text-cyan-400" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Tab 3: Captions & Copy */}
          {activeOutputTab === 'captions' && result && (
            <div className="space-y-4">
              {platformPacks.map((pack, idx) => {
                const captionOnly = `${pack.hook}\n\n${pack.body}\n\n${pack.cta}`;
                return (
                  <div
                    key={idx}
                    className="rounded-xl border border-slate-200/90 bg-white/85 backdrop-blur-xl p-5 dark:border-slate-800/90 dark:bg-[#0A101F]/85"
                  >
                    <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                      <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
                        <PlatformIcon platform={pack.platform} size={14} />
                        <span>
                          {pack.platform} · {pack.format} Caption
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => copyText(`cap-${idx}`, captionOnly)}
                        className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        {copiedKey === `cap-${idx}` ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-cyan-400" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" />
                            <span>Copy Caption</span>
                          </>
                        )}
                      </button>
                    </div>
                    <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                      {captionOnly}
                    </p>
                  </div>
                );
              })}
            </div>
          )}

          {/* Tab 4: Scripts & Storyboard */}
          {activeOutputTab === 'scripts' && result && (
            <div className="space-y-6">
              {storyboard.length > 0 && (
                <div className="rounded-xl border border-slate-200/90 bg-white/85 backdrop-blur-xl p-6 dark:border-slate-800/90 dark:bg-[#0A101F]/85">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Interactive Video Script & Pacing Timeline
                      </h4>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                        Preview scene-by-scene rhythm or click any scene block to inspect spoken voiceover cues
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setIsPlayingPacing((p) => !p)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-200 dark:hover:border-cyan-400/40 whitespace-nowrap"
                    >
                      {isPlayingPacing ? (
                        <>
                          <Pause className="h-3.5 w-3.5 text-cyan-500" />
                          <span>Pause Pacing</span>
                        </>
                      ) : (
                        <>
                          <Play className="h-3.5 w-3.5 text-cyan-500" />
                          <span>Preview Pacing</span>
                        </>
                      )}
                    </button>
                  </div>

                  <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4 md:grid-cols-7">
                    {storyboard.map((sc, idx) => {
                      const isActive = idx === activeSceneIdx;
                      return (
                        <button
                          key={sc.sceneNumber}
                          type="button"
                          onClick={() => {
                            setIsPlayingPacing(false);
                            setActiveSceneIdx(idx);
                          }}
                          className={`relative overflow-hidden rounded-lg border p-3 text-left transition-colors ${
                            isActive
                              ? 'border-cyan-500 bg-cyan-50/70 dark:border-cyan-400/60 dark:bg-cyan-500/10'
                              : 'border-slate-200 bg-slate-50/50 hover:bg-slate-100 dark:border-slate-800 dark:bg-[#0D1528]/60 dark:hover:bg-slate-800/60'
                          }`}
                        >
                          <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
                            <span className="font-semibold text-slate-900 dark:text-slate-100">
                              S{String(sc.sceneNumber).padStart(2, '0')}
                            </span>
                            <span className="text-slate-500 dark:text-slate-400">{sc.duration}</span>
                          </div>
                          <p className="mt-1 truncate text-xs text-slate-700 dark:text-slate-300">
                            {sc.onScreenText || sc.cameraAngle}
                          </p>
                          {isActive && (
                            <motion.div
                              layoutId="storyboard-active-bar"
                              className="absolute right-0 bottom-0 left-0 h-0.5 bg-cyan-500 dark:bg-cyan-400"
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {activeScene && (
                    <div className="mt-4 grid grid-cols-1 gap-4 border-t border-slate-100 pt-4 text-xs sm:grid-cols-3 dark:border-slate-800/80">
                      <div>
                        <span className="font-medium text-slate-500 dark:text-slate-400">
                          Visual & Camera ({activeScene.duration})
                        </span>
                        <p className="mt-1 text-sm text-slate-900 dark:text-slate-100">
                          {activeScene.visualDescription}
                        </p>
                        <p className="mt-0.5 text-slate-500 dark:text-slate-400">
                          {activeScene.cameraAngle} · {activeScene.movement}
                        </p>
                      </div>
                      <div>
                        <span className="font-medium text-slate-500 dark:text-slate-400">
                          On-Screen Text & Transition
                        </span>
                        <p className="mt-1 text-sm font-medium text-cyan-700 dark:text-cyan-300">
                          {activeScene.onScreenText}
                        </p>
                        <p className="mt-0.5 text-slate-500 dark:text-slate-400">
                          Transition: {activeScene.transition}
                        </p>
                      </div>
                      <div>
                        <span className="font-medium text-slate-500 dark:text-slate-400">
                          Spoken Voiceover
                        </span>
                        <p className="mt-1 text-sm leading-relaxed text-slate-800 dark:text-slate-200">
                          {activeScene.voiceover}
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div className="overflow-x-auto rounded-xl border border-slate-200/90 bg-white/85 backdrop-blur-xl dark:border-slate-800/90 dark:bg-[#0A101F]/85">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500 dark:border-slate-800 dark:bg-[#060A15] dark:text-slate-400">
                    <tr>
                      <th className="px-4 py-3 whitespace-nowrap">Scene</th>
                      <th className="px-4 py-3 whitespace-nowrap">Duration</th>
                      <th className="px-4 py-3">Visual & Camera Direction</th>
                      <th className="px-4 py-3">On-Screen Text</th>
                      <th className="px-4 py-3">Spoken Script / Voiceover</th>
                      <th className="px-4 py-3 whitespace-nowrap">Transition</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {storyboard.map((sc, idx) => (
                      <tr
                        key={sc.sceneNumber}
                        onClick={() => {
                          setIsPlayingPacing(false);
                          setActiveSceneIdx(idx);
                        }}
                        className={`cursor-pointer align-top transition-colors ${
                          idx === activeSceneIdx
                            ? 'bg-cyan-50/50 dark:bg-cyan-500/10'
                            : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        <td className="px-4 py-3.5 font-mono text-xs font-medium text-slate-900 dark:text-slate-100 tabular-nums">
                          {String(sc.sceneNumber).padStart(2, '0')}
                        </td>
                        <td className="px-4 py-3.5 font-mono text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap tabular-nums">
                          {sc.duration}
                        </td>
                        <td className="px-4 py-3.5 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                          <p className="font-medium text-slate-900 dark:text-slate-100">
                            {sc.visualDescription}
                          </p>
                          <p className="mt-1 text-slate-500 dark:text-slate-400">
                            {sc.cameraAngle} · {sc.movement}
                          </p>
                        </td>
                        <td className="px-4 py-3.5 text-xs font-medium text-slate-800 dark:text-slate-200">
                          {sc.onScreenText}
                        </td>
                        <td className="px-4 py-3.5 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                          {sc.voiceover}
                        </td>
                        <td className="px-4 py-3.5 text-xs text-slate-500 dark:text-slate-400">
                          {sc.transition}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
                <div className="rounded-xl border border-slate-200/90 bg-white/85 backdrop-blur-xl p-5 dark:border-slate-800/90 dark:bg-[#0A101F]/85">
                  <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    B-Roll Shot List
                  </h4>
                  <ul className="mt-3 list-disc space-y-1.5 pl-4 text-sm text-slate-700 dark:text-slate-300">
                    {bRollSuggestions.map((b, i) => (
                      <li key={i}>{b}</li>
                    ))}
                  </ul>
                </div>

                <div className="rounded-xl border border-slate-200/90 bg-white/85 backdrop-blur-xl p-5 dark:border-slate-800/90 dark:bg-[#0A101F]/85">
                  <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Editing & Pacing Notes
                  </h4>
                  <ul className="mt-3 list-disc space-y-1.5 pl-4 text-sm text-slate-700 dark:text-slate-300">
                    {editingInstructions.map((ed, i) => (
                      <li key={i}>{ed}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          )}

          {/* Tab 5: Hashtags & Social SEO */}
          {activeOutputTab === 'hashtags' && result && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="space-y-4 lg:col-span-6">
                <div className="rounded-xl border border-slate-200/90 bg-white/85 backdrop-blur-xl p-6 space-y-4 dark:border-slate-800/90 dark:bg-[#0A101F]/85">
                  <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Platform Hashtag Sets
                  </h4>
                  {platformPacks.map((pack, idx) => {
                    const tags = (pack.hashtags || []).join(' ');
                    return (
                      <div key={idx} className="border-b border-slate-100 pb-3 last:border-0 dark:border-slate-800">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
                            <PlatformIcon platform={pack.platform} size={13} />
                            {pack.platform}
                          </span>
                          <button
                            type="button"
                            onClick={() => copyText(`tags-${idx}`, tags)}
                            className="text-xs text-cyan-700 hover:underline dark:text-cyan-300"
                          >
                            {copiedKey === `tags-${idx}` ? 'Copied' : 'Copy Tags'}
                          </button>
                        </div>
                        <p className="mt-1.5 text-xs leading-relaxed text-cyan-700 dark:text-cyan-300">
                          {tags || 'No hashtags returned'}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="lg:col-span-6">
                <div className="rounded-xl border border-slate-200/90 bg-white/85 backdrop-blur-xl p-6 space-y-4 dark:border-slate-800/90 dark:bg-[#0A101F]/85">
                  <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Social SEO & Discovery Pack
                  </h4>
                  <div>
                    <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      Search Intent
                    </span>
                    <p className="mt-0.5 text-sm text-slate-800 dark:text-slate-200">
                      {result.seoStrategy?.searchIntent || '-'}
                    </p>
                  </div>
                  <div>
                    <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      Primary Keywords
                    </span>
                    <p className="mt-1 text-sm text-slate-800 dark:text-slate-200">
                      {(result.seoStrategy?.primaryKeywords || []).join(' · ')}
                    </p>
                  </div>
                  <div>
                    <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      SEO-Friendly Titles
                    </span>
                    <ul className="mt-1.5 list-disc space-y-1 pl-4 text-sm text-slate-700 dark:text-slate-300">
                      {(result.seoStrategy?.titles || []).map((t, i) => (
                        <li key={i}>{t}</li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      Optimized Description
                    </span>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                      {result.seoStrategy?.metaDescription || '-'}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Tab 6: Saved Drafts Library */}
          {activeOutputTab === 'saved' && (
            <div className="rounded-xl border border-slate-200/90 bg-white/85 backdrop-blur-xl p-6 dark:border-slate-800/90 dark:bg-[#0A101F]/85">
              <div className="flex items-center justify-between gap-2 pb-4 border-b border-slate-100 dark:border-slate-800">
                <div>
                  <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Saved Studio Drafts ({savedDrafts.length})
                  </h4>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    {brand ? `Isolated to ${brand.name}` : 'Unassigned workspace drafts'} — click Load to edit copy, hooks, or visuals.
                  </p>
                </div>
              </div>

              {savedDrafts.length === 0 ? (
                <p className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
                  No saved drafts yet. Generate a content pack above and click Save Draft.
                </p>
              ) : (
                <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
                  {savedDrafts.map((draft) => (
                    <div
                      key={draft.id}
                      className={`rounded-lg border p-4 transition-colors ${
                        activeDraftId === draft.id
                          ? 'border-cyan-500 bg-cyan-50/40 dark:border-cyan-400/50 dark:bg-cyan-500/10'
                          : 'border-slate-200/80 bg-slate-50/60 dark:border-slate-800 dark:bg-[#0D1528]/70'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {draft.title}
                          </p>
                          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                            {draft.formatLabel} · {draft.objective}
                          </p>
                          <div className="mt-2 flex flex-wrap items-center gap-1.5">
                            {draft.platforms.map((p) => (
                              <span
                                key={p}
                                className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-0.5 text-[11px] text-slate-700 dark:border-slate-700 dark:bg-[#0A101F] dark:text-slate-300"
                              >
                                <PlatformIcon platform={p} size={11} />
                                {p}
                              </span>
                            ))}
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleLoadSavedDraft(draft)}
                            className="rounded border border-cyan-500/40 bg-cyan-50 px-2.5 py-1 text-xs font-medium text-cyan-800 hover:bg-cyan-100 dark:bg-cyan-500/15 dark:text-cyan-300"
                          >
                            Load
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (activeDraftId === draft.id) setActiveDraftId(null);
                              onDeleteDraft(draft.id);
                            }}
                            aria-label={`Delete draft ${draft.title}`}
                            className="rounded p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </motion.div>
      )}
    </div>
  );
};
