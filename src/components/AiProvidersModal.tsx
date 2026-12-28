import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  Check,
  Cpu,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import {
  AiModelInfo,
  AiProviderId,
  AiSelectionConfig,
  CustomProviderApiFormat,
  FallbackMode,
  ProviderSummary,
} from '../types/bloom';
import { safeFetchJson, safeJsonParse } from '../utils/safeApi';

interface AiProvidersModalProps {
  open: boolean;
  onClose: () => void;
  providers: ProviderSummary[];
  aiConfig: AiSelectionConfig;
  onUpdateConfig: (next: AiSelectionConfig) => void;
  onRefreshProviders: () => Promise<void>;
}

interface ProviderPreset {
  id: string;
  label: string;
  name: string;
  apiFormat: CustomProviderApiFormat;
  baseUrl: string;
  defaultModelId: string;
  supportsVision: boolean;
  requiresKey: boolean;
}

const CUSTOM_PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: 'openai',
    label: 'OpenAI',
    name: 'OpenAI',
    apiFormat: 'openai_compatible',
    baseUrl: 'https://api.openai.com/v1',
    defaultModelId: 'gpt-4o-mini',
    supportsVision: true,
    requiresKey: true,
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    name: 'DeepSeek',
    apiFormat: 'openai_compatible',
    baseUrl: 'https://api.deepseek.com/v1',
    defaultModelId: 'deepseek-chat',
    supportsVision: false,
    requiresKey: true,
  },
  {
    id: 'mistral',
    label: 'Mistral AI',
    name: 'Mistral AI',
    apiFormat: 'openai_compatible',
    baseUrl: 'https://api.mistral.ai/v1',
    defaultModelId: 'mistral-small-latest',
    supportsVision: false,
    requiresKey: true,
  },
  {
    id: 'together',
    label: 'Together AI',
    name: 'Together AI',
    apiFormat: 'openai_compatible',
    baseUrl: 'https://api.together.xyz/v1',
    defaultModelId: 'meta-llama/Llama-3.3-70B-Instruct-Turbo',
    supportsVision: false,
    requiresKey: true,
  },
  {
    id: 'xai',
    label: 'xAI Grok',
    name: 'xAI Grok',
    apiFormat: 'openai_compatible',
    baseUrl: 'https://api.x.ai/v1',
    defaultModelId: 'grok-3-mini',
    supportsVision: false,
    requiresKey: true,
  },
  {
    id: 'fireworks',
    label: 'Fireworks AI',
    name: 'Fireworks AI',
    apiFormat: 'openai_compatible',
    baseUrl: 'https://api.fireworks.ai/inference/v1',
    defaultModelId: 'accounts/fireworks/models/llama-v3p3-70b-instruct',
    supportsVision: false,
    requiresKey: true,
  },
  {
    id: 'gemini_any',
    label: 'Gemini Custom Model',
    name: 'Google Gemini (Custom Model)',
    apiFormat: 'gemini',
    baseUrl: 'https://generativelanguage.googleapis.com',
    defaultModelId: 'gemini-3.5-flash-lite',
    supportsVision: true,
    requiresKey: true,
  },
  {
    id: 'ollama',
    label: 'Local (Ollama)',
    name: 'Ollama Local',
    apiFormat: 'openai_compatible',
    baseUrl: 'http://localhost:11434/v1',
    defaultModelId: 'llama3.2',
    supportsVision: false,
    requiresKey: false,
  },
  {
    id: 'custom',
    label: 'Custom Endpoint',
    name: '',
    apiFormat: 'openai_compatible',
    baseUrl: '',
    defaultModelId: '',
    supportsVision: false,
    requiresKey: true,
  },
];

const TIER_LABELS: Record<AiModelInfo['tier'], { label: string; className: string }> = {
  default: {
    label: 'Default Included',
    className: 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border-cyan-500/30',
  },
  free: {
    label: 'Free ($0/$0)',
    className: 'bg-teal-500/15 text-teal-700 dark:text-teal-300 border-teal-500/30',
  },
  'free-tier': {
    label: 'Free Tier',
    className: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30',
  },
  paid: {
    label: 'Paid Model',
    className: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30',
  },
};

export const AiProvidersModal: React.FC<AiProvidersModalProps> = ({
  open,
  onClose,
  providers,
  aiConfig,
  onUpdateConfig,
  onRefreshProviders,
}) => {
  const [keyInputs, setKeyInputs] = useState<Partial<Record<AiProviderId, string>>>({});
  const [showKeyText, setShowKeyText] = useState<Partial<Record<AiProviderId, boolean>>>({});
  const [selectedModelByProvider, setSelectedModelByProvider] = useState<
    Partial<Record<AiProviderId, string>>
  >({});
  const [customModelDrafts, setCustomModelDrafts] = useState<
    Partial<Record<AiProviderId, string>>
  >({});
  const [showPaidByProvider, setShowPaidByProvider] = useState<
    Partial<Record<AiProviderId, boolean>>
  >({});
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [feedbackByProvider, setFeedbackByProvider] = useState<
    Partial<Record<AiProviderId, { ok: boolean; text: string }>>
  >({});

  // Universal Custom AI Provider & Key Form State
  const [showAddCustom, setShowAddCustom] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customFormat, setCustomFormat] = useState<CustomProviderApiFormat>('openai_compatible');
  const [customBaseUrl, setCustomBaseUrl] = useState('https://api.openai.com/v1');
  const [customModelId, setCustomModelId] = useState('gpt-4o-mini');
  const [customApiKey, setCustomApiKey] = useState('');
  const [showCustomApiKey, setShowCustomApiKey] = useState(false);
  const [customSupportsVision, setCustomSupportsVision] = useState(false);
  const [customRequiresKey, setCustomRequiresKey] = useState(true);
  const [customFeedback, setCustomFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const activeProvider = useMemo(
    () => providers.find((p) => p.id === aiConfig.providerId) || providers[0],
    [providers, aiConfig.providerId]
  );

  const activeModel = useMemo(
    () =>
      activeProvider?.models.find((m) => m.id === aiConfig.modelId) ||
      activeProvider?.models[0],
    [activeProvider, aiConfig.modelId]
  );

  const visionModelOptions = useMemo(() => {
    const out: { value: string; label: string }[] = [];
    for (const p of providers) {
      for (const m of p.models) {
        if (m.supportsVision) {
          out.push({
            value: `${p.id}::${m.id}`,
            label: `${p.name} · ${m.name}${p.status === 'connected' ? '' : ' (Key needed)'}`,
          });
        }
      }
    }
    return out;
  }, [providers]);

  const imageModelOptions = useMemo(() => {
    const out: { value: string; label: string }[] = [];
    for (const p of providers) {
      for (const m of p.models) {
        if (m.supportsImageGeneration) {
          out.push({
            value: `${p.id}::${m.id}`,
            label: `${p.name} · ${m.name}${p.status === 'connected' ? '' : ' (Key needed)'}`,
          });
        }
      }
    }
    return out;
  }, [providers]);

  const getChosenModelId = (provider: ProviderSummary): string => {
    const manualDraft = (customModelDrafts[provider.id] || '').trim();
    if (manualDraft) {
      return manualDraft;
    }
    if (selectedModelByProvider[provider.id]) {
      return selectedModelByProvider[provider.id] as string;
    }
    if (aiConfig.providerId === provider.id) {
      return aiConfig.modelId;
    }
    return provider.defaultModelId || provider.models[0]?.id || '';
  };

  const applyPreset = (preset: ProviderPreset) => {
    setCustomName(preset.name);
    setCustomFormat(preset.apiFormat);
    setCustomBaseUrl(preset.baseUrl);
    setCustomModelId(preset.defaultModelId);
    setCustomSupportsVision(preset.supportsVision);
    setCustomRequiresKey(preset.requiresKey);
    setCustomFeedback(null);
  };

  const handleCreateCustomProvider = async (validateFirst: boolean) => {
    if (!customName.trim() || !customModelId.trim()) {
      setCustomFeedback({ ok: false, text: 'Enter a provider name and model ID.' });
      return;
    }
    if (customRequiresKey && !customApiKey.trim()) {
      setCustomFeedback({ ok: false, text: 'Paste an API key (or uncheck key requirement for localhost).' });
      return;
    }

    setBusyAction('add-custom');
    setCustomFeedback(null);

    try {
      const data = await safeFetchJson<{
        ok?: boolean;
        message?: string;
        error?: string;
        provider?: ProviderSummary;
      }>(
        '/api/bloom/providers/custom',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: customName.trim(),
            apiFormat: customFormat,
            baseUrl: customBaseUrl.trim(),
            defaultModelId: customModelId.trim(),
            apiKey: customApiKey.trim(),
            supportsVision: customSupportsVision,
            requiresKey: customRequiresKey,
            validateFirst,
          }),
        },
        'Could not add custom AI provider.'
      );

      if (!data.ok || !data.provider) {
        setCustomFeedback({
          ok: false,
          text: data.error || 'Could not validate custom AI provider.',
        });
        return;
      }

      setCustomApiKey('');
      setShowCustomApiKey(false);
      await onRefreshProviders();
      onUpdateConfig({
        ...aiConfig,
        providerId: data.provider.id,
        modelId: data.provider.defaultModelId,
      });
      setCustomFeedback({
        ok: true,
        text: `${data.message || 'Custom provider saved.'} Activated automatically.`,
      });
      setShowAddCustom(false);
    } catch (err) {
      setCustomFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Unable to add custom AI provider.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeleteCustomProvider = async (providerId: AiProviderId) => {
    setBusyAction(`delete-${providerId}`);
    setFeedbackByProvider((prev) => ({ ...prev, [providerId]: undefined }));

    try {
      await safeFetchJson<{ ok?: boolean; error?: string }>(
        `/api/bloom/providers/custom/${providerId}`,
        { method: 'DELETE' },
        'Failed to delete custom provider.'
      );

      if (aiConfig.providerId === providerId) {
        onUpdateConfig({
          ...aiConfig,
          providerId: 'gemini_default',
          modelId: 'gemini-4-hydrogen',
        });
      }
      await onRefreshProviders();
    } catch (err) {
      setFeedbackByProvider((prev) => ({
        ...prev,
        [providerId]: {
          ok: false,
          text: err instanceof Error ? err.message : 'Unable to delete custom provider.',
        },
      }));
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveKey = async (providerId: AiProviderId) => {
    const rawKey = (keyInputs[providerId] || '').trim();
    if (!rawKey) {
      setFeedbackByProvider((prev) => ({
        ...prev,
        [providerId]: { ok: false, text: 'Enter an API key first.' },
      }));
      return;
    }

    setBusyAction(`save-${providerId}`);
    setFeedbackByProvider((prev) => ({ ...prev, [providerId]: undefined }));

    try {
      const data = await safeFetchJson<{ ok?: boolean; message?: string; error?: string }>(
        '/api/bloom/providers/key',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ providerId, apiKey: rawKey, validateFirst: true }),
        },
        'Key validation failed.'
      );
      if (!data.ok) {
        setFeedbackByProvider((prev) => ({
          ...prev,
          [providerId]: { ok: false, text: data.error || 'Key validation failed.' },
        }));
        return;
      }

      setKeyInputs((prev) => ({ ...prev, [providerId]: '' }));
      setShowKeyText((prev) => ({ ...prev, [providerId]: false }));
      setFeedbackByProvider((prev) => ({
        ...prev,
        [providerId]: { ok: true, text: data.message || 'API key validated and stored.' },
      }));
      await onRefreshProviders();
    } catch (err) {
      setFeedbackByProvider((prev) => ({
        ...prev,
        [providerId]: {
          ok: false,
          text: err instanceof Error ? err.message : 'Unable to save key.',
        },
      }));
    } finally {
      setBusyAction(null);
    }
  };

  const handleTestConnection = async (providerId: AiProviderId) => {
    const draftKey = (keyInputs[providerId] || '').trim();
    setBusyAction(`test-${providerId}`);
    setFeedbackByProvider((prev) => ({ ...prev, [providerId]: undefined }));

    try {
      const res = await fetch('/api/bloom/providers/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          providerId,
          ...(draftKey ? { apiKey: draftKey } : {}),
        }),
      });
      const rawText = await res.text();
      const parsed = safeJsonParse<{ ok?: boolean; message?: string; error?: string }>(rawText);
      const data = parsed.ok ? parsed.data : {};
      setFeedbackByProvider((prev) => ({
        ...prev,
        [providerId]: {
          ok: Boolean(res.ok && data.ok),
          text:
            data.message ||
            data.error ||
            (!parsed.ok ? parsed.error : '') ||
            (data.ok ? 'Connected.' : 'Connection failed.'),
        },
      }));
      await onRefreshProviders();
    } catch (err) {
      setFeedbackByProvider((prev) => ({
        ...prev,
        [providerId]: {
          ok: false,
          text: err instanceof Error ? err.message : 'Connection test error.',
        },
      }));
    } finally {
      setBusyAction(null);
    }
  };

  const handleRemoveKey = async (providerId: AiProviderId) => {
    setBusyAction(`remove-${providerId}`);
    setFeedbackByProvider((prev) => ({ ...prev, [providerId]: undefined }));

    try {
      await safeFetchJson<{ ok?: boolean; error?: string }>(
        `/api/bloom/providers/key/${providerId}`,
        { method: 'DELETE' },
        'Failed to remove key.'
      );

      setKeyInputs((prev) => ({ ...prev, [providerId]: '' }));
      setFeedbackByProvider((prev) => ({
        ...prev,
        [providerId]: { ok: true, text: 'Saved API key removed from server vault.' },
      }));

      // If user removed the active provider key, revert safely to Default Gemini
      if (aiConfig.providerId === providerId) {
        onUpdateConfig({
          ...aiConfig,
          providerId: 'gemini_default',
          modelId: 'gemini-4-hydrogen',
        });
      }
      await onRefreshProviders();
    } catch (err) {
      setFeedbackByProvider((prev) => ({
        ...prev,
        [providerId]: {
          ok: false,
          text: err instanceof Error ? err.message : 'Could not remove key.',
        },
      }));
    } finally {
      setBusyAction(null);
    }
  };

  const handleRefreshModels = async (providerId: AiProviderId) => {
    setBusyAction(`models-${providerId}`);
    setFeedbackByProvider((prev) => ({ ...prev, [providerId]: undefined }));
    try {
      const data = await safeFetchJson<{ models?: unknown[]; error?: string }>(
        `/api/bloom/providers/${providerId}/models?refresh=true`,
        undefined,
        'Unable to fetch models.'
      );
      setFeedbackByProvider((prev) => ({
        ...prev,
        [providerId]: {
          ok: true,
          text: `Loaded ${Array.isArray(data.models) ? data.models.length : 0} live models.`,
        },
      }));
      await onRefreshProviders();
    } catch (err) {
      setFeedbackByProvider((prev) => ({
        ...prev,
        [providerId]: {
          ok: false,
          text: err instanceof Error ? err.message : 'Model list refresh failed.',
        },
      }));
    } finally {
      setBusyAction(null);
    }
  };

  const handleActivateProvider = (provider: ProviderSummary) => {
    if (provider.requiresKey && !provider.keyConfigured) {
      setFeedbackByProvider((prev) => ({
        ...prev,
        [provider.id]: {
          ok: false,
          text: 'Save & validate an API key for this provider before activating it.',
        },
      }));
      return;
    }
    const chosenId = getChosenModelId(provider);
    if (!chosenId) {
      setFeedbackByProvider((prev) => ({
        ...prev,
        [provider.id]: { ok: false, text: 'Select or enter a Model ID first.' },
      }));
      return;
    }
    onUpdateConfig({
      ...aiConfig,
      providerId: provider.id,
      modelId: chosenId,
    });
    onClose();
  };

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ai-providers-modal-title"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-slate-950/70 backdrop-blur-xs"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.98, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.98, y: 8 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="relative z-10 flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-[#080E1C]"
          >
            {/* Modal Header */}
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4 dark:border-slate-800">
              <div>
                <div className="flex items-center gap-2">
                  <Cpu className="h-4 w-4 text-cyan-500" />
                  <h2
                    id="ai-providers-modal-title"
                    className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100"
                  >
                    AI Providers, Custom Models & Any API Key
                  </h2>
                </div>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Use Default Gemini out of the box, or connect any AI model and API key you wish (OpenAI, DeepSeek, Mistral, Together, xAI, OpenRouter, Groq, Cerebras, Gemini, or any custom endpoint).
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close AI provider settings"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
              {/* Active Routing & Fallback Controls */}
              <div className="space-y-4 rounded-xl border border-cyan-500/25 bg-cyan-50/50 p-4 dark:border-cyan-400/20 dark:bg-[#0C172B]/80">
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div>
                    <p className="text-[11px] font-medium uppercase tracking-wide text-cyan-700 dark:text-cyan-300">
                      Primary Text / Strategy Target
                    </p>
                    <p className="mt-1 font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {activeProvider?.name || 'Default Gemini'} ·{' '}
                      <span className="font-mono text-xs text-cyan-700 dark:text-cyan-300">
                        {activeModel?.name || aiConfig.modelId}
                      </span>
                    </p>
                    <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                      Status:{' '}
                      <span className="font-medium text-slate-800 dark:text-slate-200">
                        {activeProvider?.status === 'connected'
                          ? 'Connected'
                          : activeProvider?.id === 'gemini_default' &&
                            activeProvider?.status === 'unavailable'
                          ? 'Unavailable · Auto-shifted to Local Rule Nodes'
                          : activeProvider?.status === 'unavailable'
                          ? 'Unavailable'
                          : 'Key needed'}
                      </span>
                      {activeModel?.tier && (
                        <> · {TIER_LABELS[activeModel.tier].label}</>
                      )}
                    </p>
                  </div>

                  <div>
                    <label
                      htmlFor="fallback-mode-select"
                      className="block text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400"
                    >
                      Intelligent Free Fallback Policy
                    </label>
                    <select
                      id="fallback-mode-select"
                      value={aiConfig.fallbackMode}
                      onChange={(e) =>
                        onUpdateConfig({
                          ...aiConfig,
                          fallbackMode: e.target.value as FallbackMode,
                        })
                      }
                      className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-slate-700 dark:bg-[#080E1C] dark:text-slate-100"
                    >
                      <option value="ask">Ask before switching (Recommended)</option>
                      <option value="auto_free">Auto-fallback to configured free-tier provider</option>
                      <option value="off">Strict (Never switch providers automatically)</option>
                    </select>
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      Never silently switches to a paid model or uses unconfigured keys.
                    </p>
                  </div>
                </div>

                {/* Separate Capability Routing: Vision & Image Generation */}
                <div className="grid grid-cols-1 gap-3 border-t border-cyan-500/20 pt-3 md:grid-cols-2 dark:border-cyan-400/15">
                  <div>
                    <label
                      htmlFor="vision-routing-select"
                      className="block text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400"
                    >
                      Vision / Multimodal Override
                    </label>
                    <select
                      id="vision-routing-select"
                      value={
                        aiConfig.visionProviderId && aiConfig.visionModelId
                          ? `${aiConfig.visionProviderId}::${aiConfig.visionModelId}`
                          : ''
                      }
                      onChange={(e) => {
                        const val = e.target.value;
                        if (!val) {
                          onUpdateConfig({
                            ...aiConfig,
                            visionProviderId: undefined,
                            visionModelId: undefined,
                          });
                          return;
                        }
                        const [pId, ...rest] = val.split('::');
                        onUpdateConfig({
                          ...aiConfig,
                          visionProviderId: pId as AiProviderId,
                          visionModelId: rest.join('::'),
                        });
                      }}
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-slate-700 dark:bg-[#080E1C] dark:text-slate-100"
                    >
                      <option value="">Auto (Use primary if vision-capable, else Gemini Vision)</option>
                      {visionModelOptions.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="image-routing-select"
                      className="block text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400"
                    >
                      Image Generation Model Override
                    </label>
                    <select
                      id="image-routing-select"
                      value={
                        aiConfig.imageProviderId && aiConfig.imageModelId
                          ? `${aiConfig.imageProviderId}::${aiConfig.imageModelId}`
                          : ''
                      }
                      onChange={(e) => {
                        const val = e.target.value;
                        if (!val) {
                          onUpdateConfig({
                            ...aiConfig,
                            imageProviderId: undefined,
                            imageModelId: undefined,
                          });
                          return;
                        }
                        const [pId, ...rest] = val.split('::');
                        onUpdateConfig({
                          ...aiConfig,
                          imageProviderId: pId as AiProviderId,
                          imageModelId: rest.join('::'),
                        });
                      }}
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-slate-700 dark:bg-[#080E1C] dark:text-slate-100"
                    >
                      <option value="">Auto (Try Gemini Image chain → Editable HTML/SVG Fallback)</option>
                      {imageModelOptions.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {/* Universal Custom AI Provider & Any API Key Builder */}
              <div className="rounded-xl border border-violet-500/30 bg-violet-50/40 p-4 dark:border-violet-400/25 dark:bg-[#11152B]/75">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <Globe className="mt-0.5 h-4 w-4 shrink-0 text-violet-500" />
                    <div>
                      <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Use Any AI Model & API Key
                      </h3>
                      <p className="text-xs text-slate-600 dark:text-slate-400">
                        Add any OpenAI-compatible or Gemini API endpoint, model ID, and API key without restriction.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setShowAddCustom((v) => !v);
                      setCustomFeedback(null);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-violet-500 dark:bg-violet-500 dark:text-slate-950 dark:hover:bg-violet-400 whitespace-nowrap"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{showAddCustom ? 'Hide Custom Form' : 'Add Custom Provider / Key'}</span>
                  </button>
                </div>

                {showAddCustom && (
                  <div className="mt-4 space-y-4 border-t border-violet-200/70 pt-4 dark:border-violet-800/50">
                    {/* Quick Endpoint Presets */}
                    <div>
                      <p className="mb-1.5 text-[11px] font-medium text-slate-600 dark:text-slate-400">
                        Quick Endpoint Presets (editable):
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {CUSTOM_PROVIDER_PRESETS.map((preset) => (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() => applyPreset(preset)}
                            className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:border-violet-400 hover:text-violet-700 dark:border-slate-700 dark:bg-[#080E1C] dark:text-slate-300 dark:hover:border-violet-400"
                          >
                            {preset.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                          Provider Label
                        </label>
                        <input
                          type="text"
                          value={customName}
                          onChange={(e) => setCustomName(e.target.value)}
                          placeholder="e.g., OpenAI, DeepSeek, My Gateway"
                          className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-violet-500 focus:outline-none dark:border-slate-700 dark:bg-[#060A15] dark:text-slate-100"
                        />
                      </div>

                      <div>
                        <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                          API Protocol
                        </label>
                        <select
                          value={customFormat}
                          onChange={(e) =>
                            setCustomFormat(e.target.value as CustomProviderApiFormat)
                          }
                          className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-violet-500 focus:outline-none dark:border-slate-700 dark:bg-[#060A15] dark:text-slate-100"
                        >
                          <option value="openai_compatible">OpenAI-Compatible (/chat/completions)</option>
                          <option value="gemini">Google Gemini SDK / Gateway</option>
                        </select>
                      </div>

                      <div>
                        <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                          API Base URL
                        </label>
                        <input
                          type="url"
                          value={customBaseUrl}
                          onChange={(e) => setCustomBaseUrl(e.target.value)}
                          placeholder="https://api.openai.com/v1"
                          className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-violet-500 focus:outline-none dark:border-slate-700 dark:bg-[#060A15] dark:text-slate-100"
                        />
                      </div>

                      <div>
                        <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                          Model ID (Any model supported by your key)
                        </label>
                        <input
                          type="text"
                          value={customModelId}
                          onChange={(e) => setCustomModelId(e.target.value)}
                          placeholder="e.g., gpt-4o-mini, deepseek-chat, claude-3-5-sonnet"
                          className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-violet-500 focus:outline-none dark:border-slate-700 dark:bg-[#060A15] dark:text-slate-100"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                        API Key (Any provider/model key format)
                      </label>
                      <div className="relative">
                        <KeyRound className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                        <input
                          type={showCustomApiKey ? 'text' : 'password'}
                          value={customApiKey}
                          onChange={(e) => setCustomApiKey(e.target.value)}
                          disabled={!customRequiresKey}
                          autoComplete="off"
                          spellCheck={false}
                          placeholder={
                            customRequiresKey
                              ? 'Paste any API key from your AI provider...'
                              : 'No key required for localhost endpoint'
                          }
                          className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pr-9 pl-8 font-mono text-xs text-slate-900 placeholder:font-sans focus:border-violet-500 focus:outline-none disabled:opacity-50 dark:border-slate-700 dark:bg-[#060A15] dark:text-slate-100"
                        />
                        <button
                          type="button"
                          onClick={() => setShowCustomApiKey((v) => !v)}
                          aria-label={showCustomApiKey ? 'Hide key' : 'Show key'}
                          className="absolute top-1/2 right-2.5 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                        >
                          {showCustomApiKey ? (
                            <EyeOff className="h-3.5 w-3.5" />
                          ) : (
                            <Eye className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 dark:text-slate-300">
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={customSupportsVision}
                            onChange={(e) => setCustomSupportsVision(e.target.checked)}
                            className="rounded border-slate-300 accent-violet-500"
                          />
                          <span>Supports Vision / Images</span>
                        </label>
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={!customRequiresKey}
                            onChange={(e) => setCustomRequiresKey(!e.target.checked)}
                            className="rounded border-slate-300 accent-violet-500"
                          />
                          <span>Local endpoint without API key</span>
                        </label>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={busyAction === 'add-custom'}
                          onClick={() => handleCreateCustomProvider(false)}
                          className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-[#080E1C] dark:text-slate-200"
                        >
                          Save Without Testing
                        </button>
                        <button
                          type="button"
                          disabled={busyAction === 'add-custom'}
                          onClick={() => handleCreateCustomProvider(true)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-violet-500 disabled:opacity-50 dark:bg-violet-500 dark:text-slate-950"
                        >
                          <Check className="h-3.5 w-3.5" />
                          <span>
                            {busyAction === 'add-custom'
                              ? 'Connecting...'
                              : 'Validate, Save & Activate'}
                          </span>
                        </button>
                      </div>
                    </div>

                    {customFeedback && (
                      <div
                        className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs ${
                          customFeedback.ok
                            ? 'border-teal-500/30 bg-teal-500/10 text-teal-800 dark:text-teal-200'
                            : 'border-rose-500/30 bg-rose-500/10 text-rose-800 dark:text-rose-200'
                        }`}
                      >
                        {customFeedback.ok ? (
                          <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        ) : (
                          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        )}
                        <span>{customFeedback.text}</span>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Security Transparency Note */}
              <div className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50/80 px-4 py-3 text-xs text-slate-600 dark:border-slate-800 dark:bg-[#0B1222] dark:text-slate-400">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-teal-500" />
                <p className="leading-relaxed">
                  All user-supplied API keys (built-in or custom endpoints) are encrypted with AES-256-GCM and stored exclusively on the BLOOM server—never hardcoded, logged, printed in error responses, or stored in browser storage.
                </p>
              </div>

              {/* Provider Cards */}
              <div className="space-y-4">
                {providers.map((provider) => {
                  const isActive = aiConfig.providerId === provider.id;
                  const chosenModelId = getChosenModelId(provider);
                  const showPaid = Boolean(showPaidByProvider[provider.id]);
                  const hasPaidModels = provider.models.some((m) => m.isPaid);
                  const selectedPaidModel = provider.models.find((m) => m.id === chosenModelId);
                  const baseVisibleModels = showPaid
                    ? provider.models
                    : provider.models.filter((m) => !m.isPaid);
                  const visibleModels =
                    !showPaid &&
                    selectedPaidModel &&
                    !baseVisibleModels.some((m) => m.id === selectedPaidModel.id)
                      ? [selectedPaidModel, ...baseVisibleModels]
                      : baseVisibleModels;
                  const chosenModelObj =
                    selectedPaidModel || visibleModels[0];
                  const feedback = feedbackByProvider[provider.id];
                  const isBusy =
                    busyAction === `save-${provider.id}` ||
                    busyAction === `test-${provider.id}` ||
                    busyAction === `remove-${provider.id}` ||
                    busyAction === `delete-${provider.id}` ||
                    busyAction === `models-${provider.id}`;

                  return (
                    <div
                      key={provider.id}
                      className={`rounded-xl border p-5 transition-colors ${
                        isActive
                          ? 'border-cyan-500/60 bg-cyan-50/20 dark:border-cyan-400/50 dark:bg-[#0C172B]/70'
                          : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-[#0B1222]/85'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                              {provider.name}
                            </h3>
                            {provider.isCustom && (
                              <span className="rounded-md border border-violet-500/30 bg-violet-500/10 px-2 py-0.5 text-[11px] font-medium text-violet-700 dark:text-violet-300">
                                Custom Provider
                              </span>
                            )}
                            <span
                              className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                                provider.status === 'connected'
                                  ? 'border-teal-500/30 bg-teal-500/10 text-teal-700 dark:text-teal-300'
                                  : provider.status === 'unavailable'
                                  ? 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300'
                                  : 'border-slate-300 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                              }`}
                            >
                              {provider.status === 'connected'
                                ? 'Connected'
                                : provider.status === 'unavailable'
                                ? 'Unavailable'
                                : 'Not Configured'}
                            </span>
                            {isActive && (
                              <span className="rounded-md bg-cyan-600 px-2 py-0.5 text-[11px] font-semibold text-white dark:bg-cyan-500 dark:text-slate-950">
                                Active
                              </span>
                            )}
                          </div>
                          <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                            {provider.description}
                          </p>
                          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                            Key status:{' '}
                            <span className="font-mono text-slate-700 dark:text-slate-300">
                              {provider.keyConfigured
                                ? provider.maskedKey || 'Configured'
                                : 'None saved'}
                            </span>
                            {' · '}
                            {provider.statusReason}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleTestConnection(provider.id)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-[#0E1629] dark:text-slate-200 dark:hover:border-cyan-400/40 whitespace-nowrap"
                          >
                            <Zap className="h-3.5 w-3.5 text-cyan-500" />
                            <span>
                              {busyAction === `test-${provider.id}` ? 'Testing...' : 'Test Connection'}
                            </span>
                          </button>

                          <button
                            type="button"
                            disabled={isBusy || (provider.requiresKey && !provider.keyConfigured)}
                            onClick={() => handleActivateProvider(provider)}
                            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-45 ${
                              isActive
                                ? 'bg-cyan-600 text-white dark:bg-cyan-500 dark:text-slate-950'
                                : 'bg-slate-900 text-white hover:bg-slate-800 dark:bg-cyan-500/20 dark:text-cyan-300 dark:hover:bg-cyan-500/30'
                            }`}
                          >
                            {isActive ? 'Apply Model' : 'Use This Provider'}
                          </button>

                          {provider.isCustom && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleDeleteCustomProvider(provider.id)}
                              aria-label={`Delete ${provider.name}`}
                              className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50/70 px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-100 disabled:opacity-50 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* API Key Controls (for user-configurable providers) */}
                      {provider.requiresKey && (
                        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3.5 dark:border-slate-800/80">
                          <div className="relative flex-1 min-w-[220px]">
                            <KeyRound className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                            <input
                              type={showKeyText[provider.id] ? 'text' : 'password'}
                              value={keyInputs[provider.id] || ''}
                              onChange={(e) =>
                                setKeyInputs((prev) => ({
                                  ...prev,
                                  [provider.id]: e.target.value,
                                }))
                              }
                              autoComplete="off"
                              spellCheck={false}
                              placeholder={
                                provider.keyConfigured
                                  ? `Replace stored key (${provider.maskedKey})...`
                                  : `Paste any API key for ${provider.name}...`
                              }
                              className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pr-9 pl-8 font-mono text-xs text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-cyan-500 focus:outline-none dark:border-slate-700 dark:bg-[#060A15] dark:text-slate-100"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setShowKeyText((prev) => ({
                                  ...prev,
                                  [provider.id]: !prev[provider.id],
                                }))
                              }
                              aria-label={showKeyText[provider.id] ? 'Hide key' : 'Reveal draft key'}
                              className="absolute top-1/2 right-2.5 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                            >
                              {showKeyText[provider.id] ? (
                                <EyeOff className="h-3.5 w-3.5" />
                              ) : (
                                <Eye className="h-3.5 w-3.5" />
                              )}
                            </button>
                          </div>

                          <button
                            type="button"
                            disabled={isBusy || !(keyInputs[provider.id] || '').trim()}
                            onClick={() => handleSaveKey(provider.id)}
                            className="inline-flex items-center gap-1 rounded-lg bg-cyan-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-cyan-500 disabled:cursor-not-allowed disabled:opacity-45 dark:bg-cyan-500 dark:text-slate-950 whitespace-nowrap"
                          >
                            <Check className="h-3.5 w-3.5" />
                            <span>
                              {busyAction === `save-${provider.id}` ? 'Validating...' : 'Save & Validate'}
                            </span>
                          </button>

                          {provider.keyConfigured && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleRemoveKey(provider.id)}
                              className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50/70 px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-100 disabled:opacity-50 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300 whitespace-nowrap"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              <span>Remove Key</span>
                            </button>
                          )}
                        </div>
                      )}

                      {/* Model Selector & Arbitrary Custom Model ID Override */}
                      <div className="mt-3.5 border-t border-slate-100 pt-3.5 dark:border-slate-800/80 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label
                            htmlFor={`model-select-${provider.id}`}
                            className="text-xs font-medium text-slate-700 dark:text-slate-300"
                          >
                            Model Selection ({visibleModels.length} shown)
                          </label>

                          <div className="flex items-center gap-2">
                            {hasPaidModels && (
                              <button
                                type="button"
                                onClick={() =>
                                  setShowPaidByProvider((prev) => ({
                                    ...prev,
                                    [provider.id]: !prev[provider.id],
                                  }))
                                }
                                className="text-[11px] font-medium text-slate-500 underline-offset-2 hover:text-cyan-600 hover:underline dark:text-slate-400 dark:hover:text-cyan-300"
                              >
                                {showPaid ? 'Show Free/Default Only' : 'Include Paid Models'}
                              </button>
                            )}

                            {provider.supportsDynamicModels && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleRefreshModels(provider.id)}
                                className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium text-cyan-700 hover:bg-cyan-50 dark:text-cyan-300 dark:hover:bg-cyan-500/10"
                              >
                                <RefreshCw
                                  className={`h-3 w-3 ${
                                    busyAction === `models-${provider.id}` ? 'animate-spin' : ''
                                  }`}
                                />
                                <span>Refresh Live Models</span>
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                          <select
                            id={`model-select-${provider.id}`}
                            value={
                              provider.models.some((m) => m.id === chosenModelId)
                                ? chosenModelId
                                : visibleModels[0]?.id || ''
                            }
                            onChange={(e) => {
                              const nextModel = e.target.value;
                              setCustomModelDrafts((prev) => ({ ...prev, [provider.id]: '' }));
                              setSelectedModelByProvider((prev) => ({
                                ...prev,
                                [provider.id]: nextModel,
                              }));
                              if (isActive) {
                                onUpdateConfig({
                                  ...aiConfig,
                                  modelId: nextModel,
                                });
                              }
                            }}
                            className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-slate-700 dark:bg-[#060A15] dark:text-slate-100"
                          >
                            {visibleModels.map((m) => (
                              <option key={m.id} value={m.id}>
                                {m.name} [{TIER_LABELS[m.tier].label}]
                                {m.supportsImageGeneration ? ' · Image Gen' : ''}
                                {m.speedHint === 'ultra-fast' ? ' · Ultra-Fast' : ''}
                              </option>
                            ))}
                          </select>

                          {chosenModelObj && (
                            <div className="flex shrink-0 items-center gap-1">
                              {chosenModelObj.supportsImageGeneration && (
                                <span className="inline-flex items-center rounded-md border border-violet-500/35 bg-violet-500/12 px-2 py-1 text-[11px] font-medium text-violet-700 dark:text-violet-300 whitespace-nowrap">
                                  Image Gen
                                </span>
                              )}
                              <span
                                className={`inline-flex items-center rounded-md border px-2.5 py-1 text-[11px] font-medium whitespace-nowrap ${
                                  TIER_LABELS[chosenModelObj.tier].className
                                }`}
                              >
                                {TIER_LABELS[chosenModelObj.tier].label}
                              </span>
                            </div>
                          )}
                        </div>

                        {provider.allowCustomModelId && (
                          <div className="flex flex-wrap items-center gap-2">
                            <input
                              type="text"
                              value={customModelDrafts[provider.id] ?? ''}
                              onChange={(e) => {
                                const val = e.target.value;
                                setCustomModelDrafts((prev) => ({ ...prev, [provider.id]: val }));
                                if (isActive && val.trim()) {
                                  onUpdateConfig({ ...aiConfig, modelId: val.trim() });
                                }
                              }}
                              placeholder={`Or type any ${provider.name} model ID manually (e.g. custom/latest model)...`}
                              className="flex-1 min-w-[200px] rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-[11px] text-slate-900 placeholder:font-sans focus:border-cyan-500 focus:outline-none dark:border-slate-700 dark:bg-[#060A15] dark:text-slate-100"
                            />
                            {isActive && (customModelDrafts[provider.id] || '').trim() && (
                              <span className="text-[11px] font-medium text-cyan-700 dark:text-cyan-300">
                                Using custom model ID
                              </span>
                            )}
                          </div>
                        )}

                        {chosenModelObj && (
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            {chosenModelObj.note || 'Available model'}
                            {' · '}
                            {chosenModelObj.supportsImageGeneration
                              ? 'Image Generation'
                              : chosenModelObj.supportsVision
                              ? 'Vision + Text'
                              : 'Text & Structured JSON'}
                            {chosenModelObj.contextLength
                              ? ` · ${Math.round(chosenModelObj.contextLength / 1000)}k context`
                              : ''}
                          </p>
                        )}
                      </div>

                      {feedback && (
                        <div
                          className={`mt-3 flex items-start gap-2 rounded-lg border px-3 py-2 text-xs ${
                            feedback.ok
                              ? 'border-teal-500/30 bg-teal-500/10 text-teal-800 dark:text-teal-200'
                              : 'border-rose-500/30 bg-rose-500/10 text-rose-800 dark:text-rose-200'
                          }`}
                        >
                          {feedback.ok ? (
                            <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                          ) : (
                            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                          )}
                          <span>{feedback.text}</span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
