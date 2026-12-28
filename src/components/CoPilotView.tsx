import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { motion, useReducedMotion } from 'motion/react';
import {
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  CalendarDays,
  Check,
  Copy,
  Cpu,
  FileText,
  Globe,
  Image as ImageIcon,
  Layers,
  Mic,
  Paperclip,
  RefreshCw,
  Send,
  SlidersHorizontal,
  Square,
  TrendingUp,
  X,
} from 'lucide-react';
import { PlatformPostVisual } from './PlatformPostVisual';
import { PlatformIcon } from './PlatformIcon';
import { BloomCore, BloomCoreState } from './BloomCore';
import { InspectedLinkList } from './InspectedLinkList';
import {
  AiProviderId,
  AiSelectionConfig,
  ALL_PLATFORMS,
  AnalysisMode,
  AttachmentFile,
  BloomMode,
  BrandProfile,
  ChatMessage,
  ChatSession,
  FallbackCandidate,
  GroundingSource,
  InspectedLinkSummary,
  ProviderSummary,
  SocialPlatform,
} from '../types/bloom';
import {
  COPILOT_FILE_ACCEPT,
  fileToAttachment,
  formatFileSize,
} from '../utils/fileHelpers';
import {
  extractSseEvents,
  readResponseError,
  SafeApiError,
  safeFetchJson,
} from '../utils/safeApi';
import { copyTextToClipboard } from '../utils/clipboard';

export interface PendingCoPilotLaunch {
  prompt: string;
  postCards: boolean;
  grounding: boolean;
  platforms: SocialPlatform[];
  nonce: number;
}

interface CoPilotViewProps {
  session: ChatSession;
  brand: BrandProfile | null;
  scopeId: string;
  allBrands?: BrandProfile[];
  getBrandAnalyticsContext?: (targetBrand: BrandProfile) => string;
  analyticsContext: string;
  aiConfig: AiSelectionConfig;
  providers: ProviderSummary[];
  onUpdateAiConfig: (next: AiSelectionConfig) => void;
  onOpenProviders: () => void;
  pendingLaunch?: PendingCoPilotLaunch | null;
  onConsumePendingLaunch?: () => void;
  onCoreStateChange?: (state: BloomCoreState) => void;
  onUpdateSession: (updated: ChatSession) => void;
  onSendToStudio: (topic: string, platform: SocialPlatform) => void;
  onSendToCalendar: (focus: string) => void;
}

interface FailedAttemptState {
  message: string;
  code?: string;
  retryAfterSec?: number;
  attemptedModels?: string[];
  canRetry?: boolean;
  candidates: FallbackCandidate[];
  retryText: string;
  retryPostCards: boolean;
  retryAttachments: AttachmentFile[];
  retryPlatforms: SocialPlatform[];
  retryAnalysisMode: AnalysisMode;
  retryFocusedPlatform: SocialPlatform;
  retryGrounding: boolean;
  baseSession: ChatSession;
}

const CAPABILITY_CATEGORIES = [
  {
    category: 'Strategy & Research',
    title: 'Growth Strategy & Positioning',
    prompt:
      'Build a complete social growth strategy with target audience pain points, content pillars, competitor gap opportunities, and a 4-phase action plan.',
    icon: TrendingUp,
    postCards: false,
  },
  {
    category: 'Content Creation',
    title: 'Multi-Platform Posts + Visuals',
    prompt:
      'Turn our core message into platform-native post concepts with hooks, captions, and visuals tailored for Instagram, TikTok, and LinkedIn.',
    icon: Layers,
    postCards: true,
  },
  {
    category: 'Analytics & Insights',
    title: 'Performance & Dataset Audit',
    prompt:
      'Evaluate our recent content performance, identify top-performing formats and retention drops, and recommend data-backed next steps.',
    icon: BarChart3,
    postCards: false,
  },
  {
    category: 'Campaign Planning',
    title: '14-Day Launch Campaign Plan',
    prompt:
      'Design a structured 14-day multi-platform campaign plan with weekly themes, publishing cadence, and launch deliverables.',
    icon: CalendarDays,
    postCards: false,
  },
];

function extractModesAndBody(raw: string): { modes: BloomMode[]; body: string } {
  const validModes: BloomMode[] = ['Strategy', 'Creator', 'Analyst', 'Visual', 'Planner'];
  const lines = raw.split('\n');
  const firstLine = lines[0]?.trim() || '';
  const match = firstLine.match(/^Active Modes:\s*(.+)$/i);
  if (!match) {
    return { modes: [], body: raw };
  }
  const detected = match[1]
    .split(/[,·/|]/)
    .map((s) => s.trim())
    .filter((s): s is BloomMode =>
      validModes.some((vm) => vm.toLowerCase() === s.toLowerCase())
    )
    .map(
      (s) => validModes.find((vm) => vm.toLowerCase() === s.toLowerCase()) as BloomMode
    );

  const rest = lines.slice(1).join('\n').replace(/^\s+/, '');
  return { modes: Array.from(new Set(detected)), body: rest };
}

interface CoPilotMessageCardProps {
  msg: ChatMessage;
  brand: BrandProfile | null;
  isLatestAssistant: boolean;
  coreState: BloomCoreState;
  fallbackPlatform: SocialPlatform;
  onSendToStudio: (topic: string, platform: SocialPlatform) => void;
  onSendToCalendar: (focus: string) => void;
}

const CoPilotMessageCard = React.memo<CoPilotMessageCardProps>(
  ({
    msg,
    brand,
    isLatestAssistant,
    coreState,
    fallbackPlatform,
    onSendToStudio,
    onSendToCalendar,
  }) => {
    const [copiedKey, setCopiedKey] = useState<string | null>(null);
    const isUser = msg.role === 'user';

    const handleLocalCopy = async (key: string, text: string) => {
      const ok = await copyTextToClipboard(text);
      if (ok) {
        setCopiedKey(key);
        setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
      }
    };

    return (
      <motion.div
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.22 }}
        className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
      >
        <div
          className={`w-full rounded-2xl border px-5 py-4 backdrop-blur-xl ${
            isUser
              ? 'max-w-2xl border-cyan-500/25 bg-slate-100/90 text-slate-900 dark:border-cyan-400/20 dark:bg-[#0F1A2E]/90 dark:text-slate-100'
              : 'border-slate-200/90 bg-white/88 text-slate-900 dark:border-slate-800/90 dark:bg-[#0A101F]/88 dark:text-slate-100'
          }`}
        >
          {/* Clean Metadata Line with integrated BloomCore */}
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
            <div className="flex flex-wrap items-center gap-2">
              {!isUser && (
                <BloomCore state={isLatestAssistant ? coreState : 'idle'} size="xs" />
              )}
              <span className="font-medium text-slate-800 dark:text-slate-200">
                {isUser ? 'You' : 'Bloom'}
              </span>
              {msg.modes && msg.modes.length > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-cyan-700 dark:text-cyan-300">
                    {msg.modes.join(' / ')} Mode
                  </span>
                </>
              )}
              {msg.modelLabel && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-slate-500 dark:text-slate-400">{msg.modelLabel}</span>
                </>
              )}
              {msg.platforms && msg.platforms.length > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{msg.platforms.join(', ')}</span>
                </>
              )}
            </div>

            {!isUser && (
              <button
                type="button"
                onClick={() => handleLocalCopy(msg.id, msg.content)}
                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-cyan-300"
              >
                {copiedKey === msg.id ? (
                  <>
                    <Check className="h-3 w-3 text-cyan-500" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" />
                    <span>Copy</span>
                  </>
                )}
              </button>
            )}
          </div>

          {/* Attachments Preview */}
          {msg.attachments && msg.attachments.length > 0 && (
            <div className="mb-3 flex flex-wrap gap-2.5">
              {msg.attachments.map((att, idx) =>
                att.kind === 'image' && att.previewUrl ? (
                  <img
                    key={idx}
                    src={att.previewUrl}
                    alt={att.name}
                    referrerPolicy="no-referrer"
                    className="h-24 w-24 rounded-lg border border-slate-200 object-cover dark:border-slate-700"
                  />
                ) : att.kind === 'audio' && att.previewUrl ? (
                  <div
                    key={idx}
                    className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 dark:border-slate-800 dark:bg-[#0D1426] dark:text-slate-300"
                  >
                    <Mic className="h-3.5 w-3.5 shrink-0 text-cyan-500" />
                    <audio controls src={att.previewUrl} className="h-7 max-w-[200px]" />
                  </div>
                ) : (
                  <div
                    key={idx}
                    className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 dark:border-slate-800 dark:bg-[#0D1426] dark:text-slate-300"
                  >
                    {att.kind === 'audio' ? (
                      <Mic className="h-3.5 w-3.5 text-cyan-500" />
                    ) : (
                      <FileText className="h-3.5 w-3.5 text-cyan-500" />
                    )}
                    <span className="max-w-[180px] truncate">{att.name}</span>
                  </div>
                )
              )}
            </div>
          )}

          {/* Message Body */}
          {isUser ? (
            <p className="whitespace-pre-wrap text-[15px] leading-relaxed">{msg.content}</p>
          ) : (
            <div className="bloom-prose overflow-x-auto">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{msg.content}</ReactMarkdown>
            </div>
          )}

          {/* Platform Post Cards + Visual Graphics */}
          {msg.postCards && msg.postCards.length > 0 && (
            <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-2">
              {msg.postCards.map((pack, pIdx) => {
                const cardCopy = `${pack.hook}\n\n${pack.body}\n\n${pack.cta}\n\n${pack.hashtags.join(' ')}`;
                const cardKey = `${msg.id}-card-${pIdx}`;
                return (
                  <div
                    key={cardKey}
                    className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-[#0D1528]/85"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 border-b border-slate-200/80 pb-2.5 dark:border-slate-800">
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          <span className="font-semibold text-slate-900 dark:text-slate-100">
                            {pack.platform}
                          </span>
                          <span className="mx-1.5" aria-hidden="true">
                            ·
                          </span>
                          <span>{pack.format}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleLocalCopy(cardKey, cardCopy)}
                          className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-cyan-300"
                        >
                          {copiedKey === cardKey ? (
                            <>
                              <Check className="h-3 w-3 text-cyan-400" />
                              <span>Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" />
                              <span>Copy</span>
                            </>
                          )}
                        </button>
                      </div>

                      <div className="mt-3 space-y-2.5 text-xs">
                        <p className="font-semibold text-slate-900 dark:text-slate-100">
                          {pack.hook}
                        </p>
                        <p className="whitespace-pre-wrap leading-relaxed text-slate-700 dark:text-slate-300">
                          {pack.body}
                        </p>
                        <p className="font-medium text-cyan-700 dark:text-cyan-300">{pack.cta}</p>
                        <p className="text-slate-500 dark:text-slate-400">
                          {pack.hashtags.join(' ')}
                        </p>
                      </div>

                      <div className="mt-4">
                        <PlatformPostVisual pack={pack} brand={brand} />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Inspected Platform / Web Links */}
          {msg.inspectedLinks && msg.inspectedLinks.length > 0 && (
            <InspectedLinkList
              links={msg.inspectedLinks}
              heading="Analyzed Platform & Web Links"
            />
          )}

          {/* Grounding Sources */}
          {msg.sources && msg.sources.length > 0 && (
            <div className="mt-4 border-t border-slate-200 pt-3 dark:border-slate-800">
              <p className="mb-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
                Live Web Research Sources ({msg.sources.length})
              </p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {msg.sources.map((src, i) => (
                  <a
                    key={i}
                    href={src.uri}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block rounded-lg border border-slate-200/80 bg-slate-50/70 p-2.5 text-xs transition-colors hover:border-cyan-500/50 dark:border-slate-800 dark:bg-[#0D1426]/80 dark:hover:border-cyan-400/40"
                  >
                    <p className="truncate font-medium text-cyan-700 dark:text-cyan-300">
                      {src.title}
                    </p>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                      {src.domain && <span>{src.domain}</span>}
                      {src.publishedDate && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>Published {src.publishedDate}</span>
                        </>
                      )}
                      {src.retrievedAt && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>Retrieved {new Date(src.retrievedAt).toLocaleDateString()}</span>
                        </>
                      )}
                    </div>
                    {src.snippet && (
                      <p className="mt-1 line-clamp-2 text-[11px] text-slate-600 dark:text-slate-400">
                        {src.snippet}
                      </p>
                    )}
                  </a>
                ))}
              </div>
            </div>
          )}

          {/* Cross-Module Quick Handoffs */}
          {!isUser && !msg.id.startsWith('msg-intro-') && (
            <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-3 text-xs dark:border-slate-800/80">
              <button
                type="button"
                onClick={() =>
                  onSendToStudio(
                    msg.content.slice(0, 260).replace(/\s+/g, ' '),
                    fallbackPlatform
                  )
                }
                className="inline-flex items-center gap-1 font-medium text-cyan-700 hover:underline dark:text-cyan-300"
              >
                <span>Produce Scripts in Content Studio</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </button>
              <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                ·
              </span>
              <button
                type="button"
                onClick={() =>
                  onSendToCalendar(msg.content.slice(0, 140).replace(/\s+/g, ' '))
                }
                className="inline-flex items-center gap-1 font-medium text-slate-600 hover:text-slate-900 hover:underline dark:text-slate-400 dark:hover:text-violet-300"
              >
                <span>Build Campaign Calendar</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
      </motion.div>
    );
  }
);


export const CoPilotView: React.FC<CoPilotViewProps> = ({
  session,
  brand,
  scopeId,
  allBrands = [],
  getBrandAnalyticsContext,
  analyticsContext,
  aiConfig,
  providers,
  onUpdateAiConfig,
  onOpenProviders,
  pendingLaunch,
  onConsumePendingLaunch,
  onCoreStateChange,
  onUpdateSession,
  onSendToStudio,
  onSendToCalendar,
}) => {
  const prefersReduced = useReducedMotion();
  const [input, setInput] = useState('');
  const [attachments, setAttachments] = useState<AttachmentFile[]>([]);
  const [analysisMode, setAnalysisMode] = useState<AnalysisMode>(
    session.analysisMode || 'cross'
  );
  const [focusedPlatform, setFocusedPlatform] = useState<SocialPlatform>(
    session.platforms?.[0] || brand?.preferredPlatforms?.[0] || 'Instagram'
  );
  const [selectedPlatforms, setSelectedPlatforms] = useState<SocialPlatform[]>(
    session.platforms && session.platforms.length > 0
      ? session.platforms
      : brand?.preferredPlatforms && brand.preferredPlatforms.length > 0
      ? brand.preferredPlatforms
      : ['Instagram', 'TikTok']
  );
  const [useSearchGrounding, setUseSearchGrounding] = useState(false);
  const [postCardsMode, setPostCardsMode] = useState(false);
  const [compareOpen, setCompareOpen] = useState(false);
  const [compareBrandIds, setCompareBrandIds] = useState<string[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const [streamingStatus, setStreamingStatus] = useState('');
  const [fallbackNotice, setFallbackNotice] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [failedAttempt, setFailedAttempt] = useState<FailedAttemptState | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [justCompleted, setJustCompleted] = useState(false);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recordingTimerRef = useRef<number | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const consumedNonceRef = useRef<number>(0);
  const abortControllerRef = useRef<AbortController | null>(null);
  const activeRequestSeqRef = useRef<number>(0);
  const recordingScopeTokenRef = useRef<number>(0);
  const streamBufferRef = useRef<string>('');
  const rafFlushRef = useRef<number | null>(null);

  const coreState: BloomCoreState = isRecording
    ? 'listening'
    : isStreaming
    ? streamingText
      ? 'generating'
      : useSearchGrounding
      ? 'researching'
      : 'thinking'
    : justCompleted
    ? 'completed'
    : 'idle';

  useEffect(() => {
    onCoreStateChange?.(coreState);
  }, [coreState, onCoreStateChange]);

  // Cancel active stream & voice recording cleanly and sync scope/platform state when switching brands or sessions
  useEffect(() => {
    activeRequestSeqRef.current += 1;
    recordingScopeTokenRef.current += 1;
    if (rafFlushRef.current !== null) {
      cancelAnimationFrame(rafFlushRef.current);
      rafFlushRef.current = null;
    }
    if (recordingTimerRef.current !== null) {
      window.clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // Ignore stop error on session switch
      }
    }
    mediaRecorderRef.current = null;
    mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
    mediaStreamRef.current = null;
    setIsRecording(false);
    setRecordingSeconds(0);
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    streamBufferRef.current = '';
    setIsStreaming(false);
    setStreamingText('');
    setStreamingStatus('');
    setErrorMsg('');
    setFailedAttempt(null);
    setFallbackNotice('');
    setJustCompleted(false);
    setAttachments([]);
    if (!pendingLaunch || pendingLaunch.nonce === consumedNonceRef.current) {
      setInput('');
    }
    const nextMode: AnalysisMode = session.analysisMode || 'cross';
    const nextPlatforms: SocialPlatform[] =
      session.platforms && session.platforms.length > 0
        ? session.platforms
        : brand?.preferredPlatforms && brand.preferredPlatforms.length > 0
        ? brand.preferredPlatforms
        : ['Instagram', 'TikTok'];
    setAnalysisMode(nextMode);
    setSelectedPlatforms(nextPlatforms);
    setFocusedPlatform(nextPlatforms[0] || 'Instagram');
  }, [session.id, scopeId]);

  useEffect(() => {
    setCompareBrandIds([]);
    setCompareOpen(false);
  }, [scopeId]);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (!isStreaming || distanceFromBottom < 180) {
      messagesEndRef.current?.scrollIntoView({ behavior: isStreaming ? 'auto' : 'smooth' });
    }
  }, [session.messages.length, streamingText, isStreaming]);

  useEffect(() => {
    return () => {
      activeRequestSeqRef.current += 1;
      recordingScopeTokenRef.current += 1;
      if (rafFlushRef.current !== null) {
        cancelAnimationFrame(rafFlushRef.current);
      }
      if (recordingTimerRef.current !== null) {
        window.clearInterval(recordingTimerRef.current);
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // Ignore stop error on unmount
        }
      }
      mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
      abortControllerRef.current?.abort();
    };
  }, []);

  // Build quick-select model options from connected providers (plus Default Gemini)
  const quickModelOptions = useMemo(() => {
    const options: { value: string; label: string; providerId: AiProviderId; modelId: string }[] = [];
    for (const p of providers) {
      if (p.requiresKey && !p.keyConfigured) continue;
      if (p.status === 'unavailable' && p.id === 'gemini_default') continue;
      const freeOrDefault = p.models.filter((m) => !m.isPaid);
      const selectedAlready = p.models.find(
        (m) => aiConfig.providerId === p.id && m.id === aiConfig.modelId
      );
      const list = [...freeOrDefault.slice(0, 8)];
      if (selectedAlready && !list.some((m) => m.id === selectedAlready.id)) {
        list.unshift(selectedAlready);
      }
      for (const m of list) {
        options.push({
          value: `${p.id}::${m.id}`,
          label: `${p.name} · ${m.name}${m.speedHint === 'ultra-fast' ? ' (Fast)' : m.isPaid ? ' (Paid)' : ''}`,
          providerId: p.id,
          modelId: m.id,
        });
      }
    }
    if (options.length === 0) {
      options.push({
        value: 'gemini_default::gemini-4-hydrogen',
        label: 'Default Gemini · Gemini 4 Hydrogen',
        providerId: 'gemini_default',
        modelId: 'gemini-4-hydrogen',
      });
    }
    return options;
  }, [providers, aiConfig.providerId, aiConfig.modelId]);

  const resolveModelLabel = (providerId: AiProviderId, modelId: string): string => {
    if (providerId === 'local_rules' || modelId === 'bloom-rule-nodes') {
      return 'Local Rule Nodes';
    }
    const p = providers.find((x) => x.id === providerId);
    const m = p?.models.find((x) => x.id === modelId);
    return `${p?.name || providerId} · ${m?.name || modelId}`;
  };

  const buildConnectedFallbackCandidates = (
    excludeProvider: AiProviderId,
    excludeModel: string
  ): FallbackCandidate[] => {
    const candidates: FallbackCandidate[] = [];
    for (const p of providers) {
      if (p.status !== 'connected') continue;
      if (p.requiresKey && !p.keyConfigured) continue;
      const candidateModel =
        p.models.find((m) => !m.isPaid && !(p.id === excludeProvider && m.id === excludeModel)) ||
        p.models.find((m) => !(p.id === excludeProvider && m.id === excludeModel));
      if (!candidateModel) continue;
      candidates.push({
        providerId: p.id,
        providerName: p.name,
        modelId: candidateModel.id,
        modelName: candidateModel.name,
        tier: candidateModel.tier,
      });
      if (candidates.length >= 3) break;
    }
    return candidates;
  };

  const activeProviderSummary = useMemo(
    () => providers.find((p) => p.id === aiConfig.providerId) || null,
    [providers, aiConfig.providerId]
  );

  const activeModelSummary = useMemo(
    () => activeProviderSummary?.models.find((m) => m.id === aiConfig.modelId) || null,
    [activeProviderSummary, aiConfig.modelId]
  );

  const connectedGeminiConfig = useMemo<AiSelectionConfig | null>(() => {
    const geminiProvider = providers.find(
      (p) =>
        (p.id === 'gemini_custom' || p.id === 'gemini_default') &&
        p.status === 'connected' &&
        (!p.requiresKey || p.keyConfigured)
    );
    if (!geminiProvider) return null;
    const defaultModel =
      geminiProvider.models.find((m) => m.id === geminiProvider.defaultModelId) ||
      geminiProvider.models[0];
    if (!defaultModel) return null;
    return {
      ...aiConfig,
      providerId: geminiProvider.id,
      modelId: defaultModel.id,
    };
  }, [providers, aiConfig]);

  const connectedVisionConfig = useMemo<AiSelectionConfig | null>(() => {
    if (connectedGeminiConfig) return connectedGeminiConfig;
    for (const p of providers) {
      if (p.status !== 'connected' || (p.requiresKey && !p.keyConfigured)) continue;
      const visionModel = p.models.find((m) => m.supportsVision && !m.isPaid) || p.models.find((m) => m.supportsVision);
      if (visionModel) {
        return {
          ...aiConfig,
          providerId: p.id,
          modelId: visionModel.id,
        };
      }
    }
    return null;
  }, [providers, aiConfig, connectedGeminiConfig]);

  const hasAnyConnectedProvider = useMemo(
    () => providers.some((p) => p.status === 'connected' && (!p.requiresKey || p.keyConfigured)),
    [providers]
  );

  const isGeminiActive =
    aiConfig.providerId === 'gemini_default' ||
    aiConfig.providerId === 'gemini_custom' ||
    activeProviderSummary?.apiFormat === 'gemini';
  const hasBinaryMediaAttachments = attachments.some(
    (a) =>
      a.kind === 'audio' ||
      a.kind === 'video' ||
      a.mimeType === 'application/pdf' ||
      (a.kind === 'document' && Boolean(a.base64Data))
  );
  const hasImageAttachments = attachments.some((a) => a.kind === 'image');
  const activeSupportsVision = activeModelSummary ? activeModelSummary.supportsVision : isGeminiActive;
  const totalBinaryPayloadBytes = attachments.reduce(
    (sum, a) => sum + (a.base64Data ? a.size : 0),
    0
  );
  const exceedsSafeBinaryPayload = totalBinaryPayloadBytes > 14 * 1024 * 1024;

  const togglePlatform = (platform: SocialPlatform) => {
    if (analysisMode === 'individual') {
      setFocusedPlatform(platform);
      return;
    }
    setSelectedPlatforms((prev) =>
      prev.includes(platform) ? (prev.length > 1 ? prev.filter((p) => p !== platform) : prev) : [...prev, platform]
    );
  };

  const attachFiles = async (files: File[]) => {
    if (files.length === 0) return;
    setErrorMsg('');
    try {
      const converted = await Promise.all(files.map(fileToAttachment));
      setAttachments((prev) => [...prev, ...converted]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to read selected file.');
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    await attachFiles(files);
    e.target.value = '';
  };

  const removeAttachment = (id: string) => {
    setAttachments((prev) => prev.filter((a) => a.id !== id));
  };

  const toggleVoiceNote = async () => {
    if (isRecording && mediaRecorderRef.current) {
      if (recordingTimerRef.current !== null) {
        window.clearInterval(recordingTimerRef.current);
        recordingTimerRef.current = null;
      }
      if (mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
      setIsRecording(false);
      return;
    }

    if (!window.isSecureContext) {
      setErrorMsg(
        'Live voice recording requires an HTTPS connection. Open the deployed HTTPS URL or upload an audio file (.mp3, .wav, .m4a, .webm) instead.'
      );
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setErrorMsg(
        'Voice recording is not supported in this browser or embed. You can upload an audio file (.mp3, .wav, .m4a, .webm) instead.'
      );
      return;
    }

    try {
      setErrorMsg('');
      if (navigator.permissions?.query) {
        try {
          const perm = await navigator.permissions.query({ name: 'microphone' as PermissionName });
          if (perm.state === 'denied') {
            setErrorMsg(
              'Microphone access is blocked for this site. Enable microphone permission in your browser site settings (lock icon) or upload an audio file instead.'
            );
            return;
          }
        } catch {
          // Permissions API for 'microphone' is unsupported in some browsers/iframes; fall through to getUserMedia
        }
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recToken = recordingScopeTokenRef.current;
      mediaStreamRef.current = stream;

      const preferredMimeTypes = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/mp4',
        'audio/ogg;codecs=opus',
        'audio/ogg',
      ];
      const supportedMime =
        typeof MediaRecorder.isTypeSupported === 'function'
          ? preferredMimeTypes.find((type) => MediaRecorder.isTypeSupported(type))
          : undefined;

      let recorder: MediaRecorder;
      if (supportedMime) {
        try {
          recorder = new MediaRecorder(stream, { mimeType: supportedMime });
        } catch {
          recorder = new MediaRecorder(stream);
        }
      } else {
        recorder = new MediaRecorder(stream);
      }

      audioChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (recordingScopeTokenRef.current !== recToken) return;
        if (ev.data && ev.data.size > 0) {
          audioChunksRef.current.push(ev.data);
        }
      };
      recorder.onerror = () => {
        if (recordingTimerRef.current !== null) {
          window.clearInterval(recordingTimerRef.current);
          recordingTimerRef.current = null;
        }
        stream.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
        mediaRecorderRef.current = null;
        setIsRecording(false);
        setRecordingSeconds(0);
        if (recordingScopeTokenRef.current !== recToken) return;
        setErrorMsg('Voice recording encountered a browser audio error. Please try again or upload an audio file.');
      };
      recorder.onstop = async () => {
        if (recordingTimerRef.current !== null) {
          window.clearInterval(recordingTimerRef.current);
          recordingTimerRef.current = null;
        }
        stream.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
        mediaRecorderRef.current = null;
        setIsRecording(false);
        setRecordingSeconds(0);
        if (recordingScopeTokenRef.current !== recToken) return;

        const rawMime = recorder.mimeType || supportedMime || 'audio/webm';
        const baseMime = rawMime.split(';')[0].trim().toLowerCase() || 'audio/webm';
        const cleanMime = baseMime.startsWith('video/')
          ? baseMime.replace(/^video\//, 'audio/')
          : baseMime;
        const blob = new Blob(audioChunksRef.current, { type: cleanMime });
        if (blob.size === 0) {
          setErrorMsg('No audio was captured. Hold/record for at least 1 second and verify your microphone input.');
          return;
        }
        const ext = cleanMime.includes('mp4')
          ? 'm4a'
          : cleanMime.includes('ogg')
          ? 'ogg'
          : cleanMime.includes('wav')
          ? 'wav'
          : 'webm';
        const file = new File([blob], `voice-note-${Date.now()}.${ext}`, {
          type: cleanMime,
        });
        try {
          const att = await fileToAttachment(file);
          if (recordingScopeTokenRef.current !== recToken) return;
          setAttachments((prev) => [...prev, att]);
        } catch (err) {
          if (recordingScopeTokenRef.current !== recToken) return;
          setErrorMsg(err instanceof Error ? err.message : 'Failed to attach voice note.');
        }
      };

      mediaRecorderRef.current = recorder;
      setRecordingSeconds(0);
      recorder.start(250);
      setIsRecording(true);
      recordingTimerRef.current = window.setInterval(() => {
        setRecordingSeconds((s) => s + 1);
      }, 1000);
    } catch (err) {
      const errName = err instanceof DOMException ? err.name : '';
      if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
        setErrorMsg('No microphone device was detected. Connect a microphone or upload an audio file instead.');
      } else if (errName === 'NotReadableError' || errName === 'TrackStartError') {
        setErrorMsg('Your microphone is currently busy in another app or tab.');
      } else if (errName === 'SecurityError') {
        setErrorMsg(
          'Microphone capture is blocked by this embedded frame or security policy. Open the app in a dedicated HTTPS tab or upload an audio file instead.'
        );
      } else if (errName === 'AbortError') {
        setErrorMsg('Microphone initialization was interrupted. Please try again or upload an audio file.');
      } else {
        setErrorMsg(
          'Microphone permission was denied or blocked. Allow microphone access in your browser site settings and reload, or attach an audio file (.mp3, .wav, .m4a, .webm).'
        );
      }
    }
  };

  const stopGeneration = () => {
    abortControllerRef.current?.abort();
  };

  const scheduleFlushStream = (nextText: string) => {
    streamBufferRef.current = nextText;
    if (rafFlushRef.current !== null) return;
    rafFlushRef.current = requestAnimationFrame(() => {
      rafFlushRef.current = null;
      setStreamingText(streamBufferRef.current);
    });
  };

  const sendMessage = async (
    overrideText?: string,
    forcePostCards?: boolean,
    overrideOptions?: {
      platforms?: SocialPlatform[];
      analysisMode?: AnalysisMode;
      focusedPlatform?: SocialPlatform;
      grounding?: boolean;
      aiConfigOverride?: AiSelectionConfig;
      retrySnapshot?: FailedAttemptState;
    }
  ) => {
    const retrySnap = overrideOptions?.retrySnapshot;
    const textToSend = (retrySnap ? retrySnap.retryText : overrideText ?? input).trim();
    const currentAttachments = retrySnap ? retrySnap.retryAttachments : [...attachments];

    if ((!textToSend && currentAttachments.length === 0) || isStreaming) return;

    const activeAnalysisMode = retrySnap
      ? retrySnap.retryAnalysisMode
      : overrideOptions?.analysisMode ?? analysisMode;
    const activeFocusedPlatform = retrySnap
      ? retrySnap.retryFocusedPlatform
      : overrideOptions?.focusedPlatform ?? focusedPlatform;
    const activePlatforms = retrySnap
      ? retrySnap.retryPlatforms
      : overrideOptions?.platforms
      ? overrideOptions.platforms
      : activeAnalysisMode === 'individual'
      ? [activeFocusedPlatform]
      : selectedPlatforms;
    const activeGrounding = retrySnap
      ? retrySnap.retryGrounding
      : overrideOptions?.grounding ?? useSearchGrounding;
    const effectiveAiConfig = overrideOptions?.aiConfigOverride ?? aiConfig;
    const effectivePostCards = retrySnap
      ? retrySnap.retryPostCards
      : Boolean(forcePostCards ?? postCardsMode);

    setErrorMsg('');
    setFailedAttempt(null);
    setFallbackNotice('');
    setJustCompleted(false);

    let updatedWithUser: ChatSession;
    if (retrySnap) {
      updatedWithUser = retrySnap.baseSession;
    } else {
      const userMsg: ChatMessage = {
        id: `msg-u-${Date.now()}`,
        role: 'user',
        content: textToSend || 'Please analyze the attached file(s).',
        platforms: activePlatforms,
        analysisMode: activeAnalysisMode,
        attachments: currentAttachments.map((a) => ({
          name: a.name,
          kind: a.kind,
          mimeType: a.mimeType,
          previewUrl: a.previewUrl,
        })),
        timestamp: new Date().toISOString(),
      };

      const nextTitle =
        session.messages.length <= 1 && textToSend
          ? textToSend.slice(0, 44) + (textToSend.length > 44 ? '...' : '')
          : session.title;

      updatedWithUser = {
        ...session,
        title: nextTitle,
        platforms: activePlatforms,
        analysisMode: activeAnalysisMode,
        modelLabel: resolveModelLabel(effectiveAiConfig.providerId, effectiveAiConfig.modelId),
        messages: [...session.messages, userMsg],
        updatedAt: new Date().toISOString(),
      };

      onUpdateSession(updatedWithUser);
      if (!overrideText) setInput('');
      setAttachments([]);
    }

    const requestSeq = ++activeRequestSeqRef.current;
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setIsStreaming(true);
    setStreamingText('');
    streamBufferRef.current = '';
    setStreamingStatus(
      effectiveAiConfig.providerId === 'gemini_default' &&
        activeProviderSummary?.status === 'unavailable'
        ? 'Generating via Local Rule Nodes...'
        : `Connecting to ${resolveModelLabel(effectiveAiConfig.providerId, effectiveAiConfig.modelId)}...`
    );
    requestAnimationFrame(() => {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    });

    try {
      const shouldGeneratePostCards =
        effectivePostCards && currentAttachments.length === 0 && Boolean(textToSend);

      if (shouldGeneratePostCards) {
        let data: {
          overviewMarkdown?: string;
          platformPacks?: ChatMessage['postCards'];
          _aiMeta?: {
            providerId: AiProviderId;
            modelId: string;
            usedFallback?: { toProvider: AiProviderId; toModel: string; reason: string };
          };
        };
        try {
          data = await safeFetchJson(
            '/api/bloom/quick-posts',
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              signal: controller.signal,
              body: JSON.stringify({
                topic: textToSend,
                platforms: activePlatforms.length > 0 ? activePlatforms : ['Instagram', 'LinkedIn', 'X'],
                analysisMode: activeAnalysisMode,
                focusedPlatform: activeAnalysisMode === 'individual' ? activeFocusedPlatform : '',
                includeVisuals: true,
                brand,
                analyticsContext,
                recentMessages: updatedWithUser.messages
                  .slice(0, -1)
                  .filter((m) => !m.id.startsWith('msg-intro-'))
                  .slice(-4)
                  .map((m) => ({ role: m.role, content: m.content })),
                aiConfig: effectiveAiConfig,
              }),
            },
            'Quick post generation failed.'
          );
        } catch (err) {
          const apiErr = err instanceof SafeApiError ? err : null;
          const msg = err instanceof Error ? err.message : 'Request failed.';
          setFailedAttempt({
            message: msg,
            code: apiErr?.code,
            retryAfterSec: apiErr?.retryAfterSec,
            attemptedModels: apiErr?.attemptedModels,
            canRetry: apiErr?.canRetry ?? true,
            candidates: apiErr ? apiErr.fallbackCandidates : [],
            retryText: textToSend,
            retryPostCards: effectivePostCards,
            retryAttachments: currentAttachments,
            retryPlatforms: activePlatforms,
            retryAnalysisMode: activeAnalysisMode,
            retryFocusedPlatform: activeFocusedPlatform,
            retryGrounding: activeGrounding,
            baseSession: updatedWithUser,
          });
          setErrorMsg(msg);
          return;
        }

        const meta = data._aiMeta;
        if (meta?.usedFallback) {
          setFallbackNotice(
            `Switched to ${resolveModelLabel(meta.usedFallback.toProvider, meta.usedFallback.toModel)} after temporary primary issue.`
          );
        }
        const resolvedLabel = meta
          ? resolveModelLabel(meta.providerId, meta.modelId)
          : resolveModelLabel(effectiveAiConfig.providerId, effectiveAiConfig.modelId);
        const assistantMsg: ChatMessage = {
          id: `msg-a-${Date.now()}`,
          role: 'assistant',
          content: data.overviewMarkdown || `Generated platform-native posts and visuals for **${textToSend}**.`,
          modes: ['Creator', 'Visual'],
          platforms: activePlatforms,
          analysisMode: activeAnalysisMode,
          modelLabel: resolvedLabel,
          postCards: Array.isArray(data.platformPacks) ? data.platformPacks : [],
          timestamp: new Date().toISOString(),
        };
        onUpdateSession({
          ...updatedWithUser,
          modelLabel: resolvedLabel,
          platforms: activePlatforms,
          analysisMode: activeAnalysisMode,
          messages: [...updatedWithUser.messages, assistantMsg],
          updatedAt: new Date().toISOString(),
        });
        setJustCompleted(true);
        setTimeout(() => setJustCompleted(false), 1800);
        return;
      }

      const otherCompareBrands = brand
        ? allBrands
            .filter((b) => b.id !== brand.id && compareBrandIds.includes(b.id))
            .map((b) => ({
              brand: b,
              analyticsContext: getBrandAnalyticsContext ? getBrandAnalyticsContext(b) : '',
            }))
        : [];

      const response = await fetch('/api/bloom/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          messages: updatedWithUser.messages
            .slice(0, -1)
            .filter((m) => !m.id.startsWith('msg-intro-'))
            .map((m) => ({ role: m.role, content: m.content })),
          userMessage: textToSend,
          attachments: currentAttachments.map((a) => ({
            name: a.name,
            mimeType: a.mimeType,
            kind: a.kind,
            base64Data: a.base64Data,
            textContent: a.textContent,
          })),
          platforms: activePlatforms,
          analysisMode: activeAnalysisMode,
          focusedPlatform: activeAnalysisMode === 'individual' ? activeFocusedPlatform : '',
          brand,
          comparisonBrands: otherCompareBrands,
          analyticsContext,
          useSearchGrounding: activeGrounding,
          aiConfig: effectiveAiConfig,
        }),
      });

      if (!response.ok) {
        const apiErr = await readResponseError(response, `Request failed (${response.status})`);
        setFailedAttempt({
          message: apiErr.message,
          code: apiErr.code,
          retryAfterSec: apiErr.retryAfterSec,
          attemptedModels: apiErr.attemptedModels,
          canRetry: apiErr.canRetry,
          candidates: apiErr.fallbackCandidates,
          retryText: textToSend,
          retryPostCards: effectivePostCards,
          retryAttachments: currentAttachments,
          retryPlatforms: activePlatforms,
          retryAnalysisMode: activeAnalysisMode,
          retryFocusedPlatform: activeFocusedPlatform,
          retryGrounding: activeGrounding,
          baseSession: updatedWithUser,
        });
        setErrorMsg(apiErr.message);
        return;
      }

      const reader = response.body?.getReader();
      if (!reader) throw new Error('Streaming response unavailable.');

      const decoder = new TextDecoder();
      let buffer = '';
      let accumulated = '';
      let sources: GroundingSource[] = [];
      let inspectedLinks: InspectedLinkSummary[] = [];
      let actualProvider = effectiveAiConfig.providerId;
      let actualModel = effectiveAiConfig.modelId;

      const handleSsePayload = (payload: Record<string, unknown>) => {
        if (payload.type === 'status') {
          if (typeof payload.providerId === 'string') {
            actualProvider = payload.providerId as AiProviderId;
          }
          if (typeof payload.modelId === 'string') {
            actualModel = payload.modelId;
          }
          setStreamingStatus(
            typeof payload.note === 'string' && payload.note
              ? payload.note
              : `Streaming via ${resolveModelLabel(actualProvider, actualModel)}`
          );
        } else if (payload.type === 'chunk' && typeof payload.text === 'string' && payload.text) {
          accumulated += payload.text;
          scheduleFlushStream(accumulated);
        } else if (payload.type === 'links' && Array.isArray(payload.links)) {
          inspectedLinks = payload.links as InspectedLinkSummary[];
        } else if (payload.type === 'sources' && Array.isArray(payload.sources)) {
          sources = payload.sources as GroundingSource[];
        } else if (payload.type === 'fallback') {
          if (typeof payload.toProvider === 'string') {
            actualProvider = payload.toProvider as AiProviderId;
          }
          if (typeof payload.toModel === 'string') {
            actualModel = payload.toModel;
          }
          const reason = typeof payload.reason === 'string' ? payload.reason : 'temporary issue';
          if (actualProvider === 'local_rules' || actualModel === 'bloom-rule-nodes') {
            setFallbackNotice(
              'Running on Local Rule Nodes while Default Gemini key is unavailable. Switch or add a live API key anytime in AI Providers.'
            );
          } else {
            setFallbackNotice(
              `Auto-switched to ${resolveModelLabel(actualProvider, actualModel)} (${reason})`
            );
          }
        } else if (payload.type === 'done') {
          if (typeof payload.providerId === 'string') {
            actualProvider = payload.providerId as AiProviderId;
          }
          if (typeof payload.modelId === 'string') {
            actualModel = payload.modelId;
          }
        } else if (payload.type === 'error') {
          const errMsg =
            typeof payload.error === 'string' && payload.error
              ? payload.error
              : 'Error during strategy generation.';
          const errCode = typeof payload.code === 'string' ? payload.code : undefined;
          const isAuthOrQuota =
            errCode === 'AUTH_INVALID' ||
            errCode === 'QUOTA_EXHAUSTED' ||
            errCode === 'NOT_CONFIGURED';
          setFailedAttempt({
            message: errMsg,
            code: errCode,
            retryAfterSec:
              typeof payload.retryAfterSec === 'number' ? payload.retryAfterSec : undefined,
            attemptedModels: Array.isArray(payload.attemptedModels)
              ? (payload.attemptedModels as string[])
              : undefined,
            canRetry: typeof payload.canRetry === 'boolean' ? payload.canRetry : !isAuthOrQuota,
            candidates: Array.isArray(payload.fallbackCandidates)
              ? (payload.fallbackCandidates as FallbackCandidate[])
              : [],
            retryText: textToSend,
            retryPostCards: effectivePostCards,
            retryAttachments: currentAttachments,
            retryPlatforms: activePlatforms,
            retryAnalysisMode: activeAnalysisMode,
            retryFocusedPlatform: activeFocusedPlatform,
            retryGrounding: activeGrounding,
            baseSession: updatedWithUser,
          });
          throw new Error(errMsg);
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const extracted = extractSseEvents(buffer);
        buffer = extracted.remainder;
        for (const payload of extracted.events) {
          handleSsePayload(payload);
        }
      }

      // Flush final buffered SSE tail if stream ended without double newline
      buffer += decoder.decode();
      if (buffer.trim()) {
        const tail = extractSseEvents(`${buffer}\n\n`);
        for (const payload of tail.events) {
          handleSsePayload(payload);
        }
      }

      if (requestSeq !== activeRequestSeqRef.current) return;

      if (accumulated.trim()) {
        const { modes, body } = extractModesAndBody(accumulated);
        const resolvedLabel = resolveModelLabel(actualProvider, actualModel);
        const assistantMsg: ChatMessage = {
          id: `msg-a-${Date.now()}`,
          role: 'assistant',
          content: body || accumulated,
          modes,
          platforms: activePlatforms,
          analysisMode: activeAnalysisMode,
          modelLabel: resolvedLabel,
          sources: sources.length > 0 ? sources : undefined,
          inspectedLinks: inspectedLinks.length > 0 ? inspectedLinks : undefined,
          timestamp: new Date().toISOString(),
        };

        onUpdateSession({
          ...updatedWithUser,
          modelLabel: resolvedLabel,
          platforms: activePlatforms,
          analysisMode: activeAnalysisMode,
          messages: [...updatedWithUser.messages, assistantMsg],
          updatedAt: new Date().toISOString(),
        });
        setJustCompleted(true);
        setTimeout(() => setJustCompleted(false), 1800);
      } else {
        const emptyMsg =
          'The AI model finished without generating a text response. Please retry or switch to another connected model.';
        setFailedAttempt({
          message: emptyMsg,
          candidates: buildConnectedFallbackCandidates(actualProvider, actualModel),
          retryText: textToSend,
          retryPostCards: effectivePostCards,
          retryAttachments: currentAttachments,
          retryPlatforms: activePlatforms,
          retryAnalysisMode: activeAnalysisMode,
          retryFocusedPlatform: activeFocusedPlatform,
          retryGrounding: activeGrounding,
          baseSession: updatedWithUser,
        });
        setErrorMsg(emptyMsg);
      }
    } catch (err) {
      if (requestSeq !== activeRequestSeqRef.current) return;
      if (err instanceof DOMException && err.name === 'AbortError') {
        if (streamBufferRef.current.trim()) {
          const { modes, body } = extractModesAndBody(streamBufferRef.current);
          const partialMsg: ChatMessage = {
            id: `msg-a-${Date.now()}`,
            role: 'assistant',
            content: `${body || streamBufferRef.current}\n\n*[Generation stopped]*`,
            modes,
            modelLabel: resolveModelLabel(effectiveAiConfig.providerId, effectiveAiConfig.modelId),
            timestamp: new Date().toISOString(),
          };
          onUpdateSession({
            ...updatedWithUser,
            messages: [...updatedWithUser.messages, partialMsg],
            updatedAt: new Date().toISOString(),
          });
        }
        return;
      }
      setErrorMsg(err instanceof Error ? err.message : 'Unable to reach Bloom server.');
    } finally {
      if (requestSeq === activeRequestSeqRef.current) {
        if (rafFlushRef.current !== null) {
          cancelAnimationFrame(rafFlushRef.current);
          rafFlushRef.current = null;
        }
        abortControllerRef.current = null;
        setIsStreaming(false);
        setStreamingText('');
        setStreamingStatus('');
      }
    }
  };

  useEffect(() => {
    if (!pendingLaunch || pendingLaunch.nonce === consumedNonceRef.current) return;
    consumedNonceRef.current = pendingLaunch.nonce;
    const launchPlatforms =
      pendingLaunch.platforms.length > 0 ? pendingLaunch.platforms : selectedPlatforms;
    const nextMode: AnalysisMode = launchPlatforms.length === 1 ? 'individual' : 'cross';
    setPostCardsMode(pendingLaunch.postCards);
    setUseSearchGrounding(pendingLaunch.grounding);
    setAnalysisMode(nextMode);
    if (launchPlatforms.length > 0) {
      setSelectedPlatforms(launchPlatforms);
      setFocusedPlatform(launchPlatforms[0]);
    }
    onConsumePendingLaunch?.();
    sendMessage(pendingLaunch.prompt, pendingLaunch.postCards, {
      platforms: launchPlatforms,
      analysisMode: nextMode,
      focusedPlatform: launchPlatforms[0] || focusedPlatform,
      grounding: pendingLaunch.grounding,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingLaunch]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (!isStreaming) {
        sendMessage();
      }
    }
  };

  const fallbackTargetPlatform: SocialPlatform = selectedPlatforms[0] || 'Instagram';
  const stableSendToStudio = useCallback(
    (topic: string, platform: SocialPlatform) => onSendToStudio(topic, platform),
    [onSendToStudio]
  );
  const stableSendToCalendar = useCallback(
    (focus: string) => onSendToCalendar(focus),
    [onSendToCalendar]
  );

  const previewParsed = streamingText ? extractModesAndBody(streamingText) : null;
  const activeModelSelectValue = `${aiConfig.providerId}::${aiConfig.modelId}`;

  return (
    <div
      className="relative flex h-full flex-col"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={async (e) => {
        e.preventDefault();
        setIsDragging(false);
        const dropped = Array.from(e.dataTransfer.files || []);
        await attachFiles(dropped);
      }}
    >
      {/* Drag-and-drop overlay */}
      {isDragging && (
        <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center border-2 border-dashed border-cyan-400 bg-cyan-950/30 backdrop-blur-xs">
          <div className="rounded-xl border border-cyan-400/50 bg-[#0A101F]/95 px-6 py-4 text-center">
            <p className="font-display text-sm font-semibold text-cyan-200">
              Drop creatives, CSV exports, briefs, or media to attach
            </p>
          </div>
        </div>
      )}

      {/* Platform Target, Scope, Quick Model Switcher & Context Bar */}
      <div className="border-b border-slate-200/80 bg-white/82 backdrop-blur-xl px-4 py-2.5 sm:px-6 dark:border-slate-800/80 dark:bg-[#080D1A]/82">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="mr-1.5 inline-flex items-center rounded-md bg-slate-100/90 p-0.5 dark:bg-[#060A15]">
              {(
                [
                  { id: 'cross', label: 'Multi-Platform' },
                  { id: 'individual', label: 'Single Platform' },
                ] as const
              ).map((m) => {
                const isSelected = analysisMode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setAnalysisMode(m.id)}
                    className={`rounded px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                      isSelected
                        ? 'bg-white text-slate-900 shadow-xs dark:bg-[#131D35] dark:text-cyan-200'
                        : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                    }`}
                  >
                    {m.label}
                  </button>
                );
              })}
            </div>

            {ALL_PLATFORMS.map((platform) => {
              const active =
                analysisMode === 'individual'
                  ? focusedPlatform === platform
                  : selectedPlatforms.includes(platform);
              return (
                <motion.button
                  key={platform}
                  type="button"
                  whileTap={{ scale: 0.95 }}
                  onClick={() => togglePlatform(platform)}
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-cyan-600 text-white dark:bg-cyan-500/20 dark:text-cyan-300 dark:ring-1 dark:ring-cyan-400/40'
                      : 'bg-slate-100/90 text-slate-600 hover:bg-slate-200 dark:bg-[#0E1629] dark:text-slate-400 dark:hover:bg-slate-800'
                  }`}
                >
                  <PlatformIcon platform={platform} size={12} />
                  <span>{platform}</span>
                </motion.button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {/* Inline Model Quick Switcher */}
            <div className="flex items-center gap-1 rounded-md border border-slate-200 bg-white/90 pl-2 pr-1 py-0.5 dark:border-slate-800 dark:bg-[#0E1629]">
              <Cpu className="h-3.5 w-3.5 shrink-0 text-cyan-500" />
              <select
                aria-label="Select active AI model"
                value={
                  quickModelOptions.some((o) => o.value === activeModelSelectValue)
                    ? activeModelSelectValue
                    : quickModelOptions[0]?.value
                }
                onChange={(e) => {
                  const chosen = quickModelOptions.find((o) => o.value === e.target.value);
                  if (chosen) {
                    onUpdateAiConfig({
                      ...aiConfig,
                      providerId: chosen.providerId,
                      modelId: chosen.modelId,
                    });
                  }
                }}
                className="max-w-[205px] truncate bg-transparent py-0.5 text-xs font-medium text-slate-700 focus:outline-none dark:text-slate-200"
              >
                {quickModelOptions.map((opt) => (
                  <option
                    key={opt.value}
                    value={opt.value}
                    className="bg-white text-slate-900 dark:bg-[#0B1222] dark:text-slate-100"
                  >
                    {opt.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={onOpenProviders}
                title="Manage AI Providers & API Keys"
                className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-cyan-600 dark:hover:bg-slate-800 dark:hover:text-cyan-300"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => setPostCardsMode((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                postCardsMode
                  ? 'border-cyan-500/60 bg-cyan-50 text-cyan-800 dark:border-cyan-400/50 dark:bg-cyan-500/15 dark:text-cyan-300'
                  : 'border-slate-200 bg-white/90 text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-[#0E1629] dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <ImageIcon className="h-3.5 w-3.5" />
              <span>{postCardsMode ? 'Posts + Visuals On' : 'Posts + Visuals'}</span>
            </button>

            <button
              type="button"
              onClick={() => setUseSearchGrounding((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                useSearchGrounding
                  ? 'border-violet-500/60 bg-violet-50 text-violet-800 dark:border-violet-400/50 dark:bg-violet-500/15 dark:text-violet-300'
                  : 'border-slate-200 bg-white/90 text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-[#0E1629] dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <Globe className="h-3.5 w-3.5" />
              <span>{useSearchGrounding ? 'Web Grounding On' : 'Web Grounding'}</span>
            </button>

            {brand && allBrands.length > 1 && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setCompareOpen((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    compareBrandIds.length > 0
                      ? 'border-amber-500/60 bg-amber-50 text-amber-800 dark:border-amber-400/50 dark:bg-amber-500/15 dark:text-amber-300'
                      : 'border-slate-200 bg-white/90 text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-[#0E1629] dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  <Layers className="h-3.5 w-3.5" />
                  <span>
                    {compareBrandIds.length > 0
                      ? `Comparing (+${compareBrandIds.length})`
                      : 'Compare Brands'}
                  </span>
                </button>

                {compareOpen && (
                  <div className="absolute right-0 z-30 mt-2 w-64 rounded-xl border border-slate-200 bg-white p-3 shadow-xl dark:border-slate-800 dark:bg-[#0B1222]">
                    <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
                      <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                        Compare with {brand.name}
                      </span>
                      <button
                        type="button"
                        onClick={() => setCompareOpen(false)}
                        className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
                      Compare up to 4 brands total ({1 + compareBrandIds.length}/4 selected). Brands stay isolated unless checked:
                    </p>
                    <div className="mt-2 space-y-1.5 max-h-48 overflow-y-auto">
                      {allBrands
                        .filter((b) => b.id !== brand.id)
                        .map((other) => {
                          const checked = compareBrandIds.includes(other.id);
                          const atLimit = !checked && compareBrandIds.length >= 3;
                          return (
                            <label
                              key={other.id}
                              className={`flex items-center gap-2 rounded-lg px-2 py-1.5 text-xs ${
                                atLimit
                                  ? 'cursor-not-allowed opacity-50'
                                  : 'cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/60'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={atLimit}
                                onChange={() =>
                                  setCompareBrandIds((prev) =>
                                    prev.includes(other.id)
                                      ? prev.filter((id) => id !== other.id)
                                      : prev.length < 3
                                      ? [...prev, other.id]
                                      : prev
                                  )
                                }
                                className="rounded border-slate-300 text-cyan-600 focus:ring-cyan-500"
                              />
                              <span className="truncate font-medium text-slate-800 dark:text-slate-200">
                                {other.name}
                              </span>
                            </label>
                          );
                        })}
                    </div>
                    {compareBrandIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setCompareBrandIds([])}
                        className="mt-2 w-full rounded-md border border-slate-200 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                      >
                        Return to Single-Brand Isolation
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Clear Active Context Strip */}
        <div className="mx-auto mt-2 flex max-w-5xl flex-wrap items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
          <span>
            <span className="font-semibold text-slate-700 dark:text-slate-300">Brand:</span>{' '}
            {brand ? brand.name : 'No active brand selected'}
          </span>
          <span aria-hidden="true">·</span>
          <span>
            <span className="font-semibold text-slate-700 dark:text-slate-300">Platform Scope:</span>{' '}
            {analysisMode === 'individual' ? focusedPlatform : selectedPlatforms.join(', ')}
          </span>
          <span aria-hidden="true">·</span>
          <span>
            <span className="font-semibold text-slate-700 dark:text-slate-300">Model:</span>{' '}
            {activeProviderSummary?.id === 'gemini_default' &&
            activeProviderSummary?.status === 'unavailable'
              ? 'Local Rule Nodes (Default Gemini unavailable)'
              : resolveModelLabel(aiConfig.providerId, aiConfig.modelId)}
          </span>
        </div>

        {brand && compareBrandIds.length > 0 && (
          <div className="mx-auto mt-2 flex max-w-5xl items-center justify-between gap-2 rounded-lg border border-amber-400/35 bg-amber-50/75 px-3 py-1.5 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-950/25 dark:text-amber-200">
            <span>
              Explicit Comparison Active: <span className="font-semibold">{brand.name}</span> vs{' '}
              <span className="font-semibold">
                {allBrands
                  .filter((b) => compareBrandIds.includes(b.id))
                  .map((b) => b.name)
                  .join(', ')}
              </span>
            </span>
            <button
              type="button"
              onClick={() => setCompareBrandIds([])}
              className="font-medium underline-offset-2 hover:underline"
            >
              Clear
            </button>
          </div>
        )}
      </div>

      {/* Conversation Intelligence Stream */}
      <div ref={scrollContainerRef} className="flex-1 overflow-y-auto px-4 py-6 sm:px-6">
        <div className="mx-auto max-w-5xl space-y-6">
          {session.messages.map((msg, msgIdx) => (
            <CoPilotMessageCard
              key={msg.id}
              msg={msg}
              brand={brand}
              isLatestAssistant={msg.role !== 'user' && msgIdx === session.messages.length - 1}
              coreState={coreState}
              fallbackPlatform={fallbackTargetPlatform}
              onSendToStudio={stableSendToStudio}
              onSendToCalendar={stableSendToCalendar}
            />
          ))}

          {/* 4 Capability Categories on fresh session */}
          {session.messages.length === 1 && !isStreaming && (
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.28 }}
              className="pt-2 space-y-3"
            >
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Core capabilities{brand ? ` for ${brand.name}` : ''} — choose a workflow or type any prompt below
              </p>
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
                {CAPABILITY_CATEGORIES.map((item, idx) => {
                  const Icon = item.icon;
                  return (
                    <motion.button
                      key={item.category}
                      type="button"
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.25, delay: idx * 0.05 }}
                      whileHover={{ y: -3 }}
                      whileTap={{ scale: 0.985 }}
                      onClick={() => {
                        if (item.postCards) {
                          setPostCardsMode(true);
                          sendMessage(item.prompt, true);
                        } else {
                          sendMessage(item.prompt);
                        }
                      }}
                      className="group flex flex-col items-start rounded-xl border border-slate-200/90 bg-white/85 p-4 text-left backdrop-blur-md transition-colors hover:border-cyan-500/55 hover:bg-white dark:border-slate-800/90 dark:bg-[#0A101F]/80 dark:hover:border-cyan-400/45 dark:hover:bg-[#0E1629]"
                    >
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-cyan-700 dark:text-cyan-400">
                        {item.category}
                      </span>
                      <div className="mt-2 flex items-center gap-2">
                        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-cyan-50 text-cyan-700 transition-transform group-hover:scale-105 dark:bg-cyan-500/15 dark:text-cyan-300">
                          <Icon className="h-3.5 w-3.5" />
                        </span>
                        <span className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {item.title}
                        </span>
                      </div>
                      <span className="mt-2 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                        {item.prompt}
                      </span>
                    </motion.button>
                  );
                })}
              </div>
            </motion.div>
          )}

          {fallbackNotice && (
            <div className="rounded-xl border border-cyan-500/30 bg-cyan-50/70 px-4 py-2.5 text-xs text-cyan-800 dark:border-cyan-400/25 dark:bg-cyan-950/30 dark:text-cyan-200">
              {fallbackNotice}
            </div>
          )}

          {/* Active Stream Preview */}
          {isStreaming && (
            <motion.div
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.2 }}
              className="rounded-2xl border border-cyan-500/30 bg-white/90 px-5 py-4 backdrop-blur-xl dark:border-cyan-400/25 dark:bg-[#0A101F]/90"
            >
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                <div className="flex items-center gap-2.5">
                  <BloomCore state={coreState} size="xs" />
                  <span className="font-medium text-slate-800 dark:text-slate-200">Bloom</span>
                  {previewParsed?.modes && previewParsed.modes.length > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-cyan-700 dark:text-cyan-300">
                        {previewParsed.modes.join(' / ')} Mode
                      </span>
                    </>
                  )}
                  <span aria-hidden="true">·</span>
                  <span>
                    {streamingStatus ||
                      (streamingText
                        ? 'Synthesizing strategy'
                        : useSearchGrounding
                        ? 'Researching web signals'
                        : 'Analyzing request')}
                  </span>
                  {!prefersReduced && (
                    <span className="inline-flex items-end gap-0.5 h-3 ml-0.5" aria-hidden="true">
                      {[0, 1, 2, 3].map((bar) => (
                        <motion.span
                          key={bar}
                          animate={{ height: ['25%', '100%', '35%'] }}
                          transition={{
                            duration: 0.85,
                            repeat: Infinity,
                            delay: bar * 0.14,
                            ease: 'easeInOut',
                          }}
                          className="w-0.5 rounded-full bg-cyan-500 dark:bg-cyan-400"
                        />
                      ))}
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={stopGeneration}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:border-rose-400/50 hover:text-rose-600 dark:border-slate-700 dark:bg-[#0E1629] dark:text-slate-300 dark:hover:text-rose-300"
                >
                  <Square className="h-2.5 w-2.5" />
                  <span>Stop</span>
                </button>
              </div>
              {previewParsed?.body ? (
                <div className="bloom-prose">
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>{previewParsed.body}</ReactMarkdown>
                </div>
              ) : (
                <div className="space-y-2 py-1">
                  <div className="h-3.5 w-3/4 animate-pulse rounded bg-slate-100 dark:bg-slate-800/80" />
                  <div className="h-3.5 w-1/2 animate-pulse rounded bg-slate-100 dark:bg-slate-800/80" />
                </div>
              )}
            </motion.div>
          )}

          {/* Error & Intelligent Fallback Recovery Banner */}
          {errorMsg && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3.5 text-xs text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/35 dark:text-rose-200 space-y-3"
            >
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" />
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-rose-950 dark:text-rose-100">
                      {failedAttempt?.code === 'AUTH_INVALID'
                        ? 'Invalid or rejected API key'
                        : failedAttempt?.code === 'QUOTA_EXHAUSTED'
                        ? 'Provider quota or billing limit reached'
                        : failedAttempt?.code === 'NOT_CONFIGURED'
                        ? 'AI provider not configured'
                        : 'AI request could not complete'}
                    </span>
                    {failedAttempt?.code && (
                      <span className="rounded bg-rose-200/70 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-rose-900 dark:bg-rose-500/20 dark:text-rose-200">
                        {failedAttempt.code}
                      </span>
                    )}
                    {typeof failedAttempt?.retryAfterSec === 'number' &&
                      failedAttempt.retryAfterSec > 0 && (
                        <span className="rounded bg-white/80 px-1.5 py-0.5 font-mono text-[10px] text-rose-800 dark:bg-slate-900/60 dark:text-rose-200">
                          Retry after ~{failedAttempt.retryAfterSec}s
                        </span>
                      )}
                  </div>
                  <p className="leading-relaxed">{errorMsg}</p>
                  {failedAttempt?.attemptedModels && failedAttempt.attemptedModels.length > 0 && (
                    <p className="font-mono text-[10px] text-rose-800/80 dark:text-rose-300/75">
                      Attempted: {failedAttempt.attemptedModels.slice(0, 4).join(' → ')}
                    </p>
                  )}
                </div>
              </div>

              {failedAttempt && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {failedAttempt.canRetry !== false && (
                    <button
                      type="button"
                      onClick={() =>
                        sendMessage(undefined, undefined, { retrySnapshot: failedAttempt })
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-3 py-1.5 font-medium text-rose-800 hover:bg-rose-100 dark:border-rose-800 dark:bg-[#0E1629] dark:text-rose-200"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      <span>Retry Current Model</span>
                    </button>
                  )}

                  {failedAttempt.candidates.map((cand) => (
                    <button
                      key={`${cand.providerId}-${cand.modelId}`}
                      type="button"
                      onClick={() => {
                        const nextConfig: AiSelectionConfig = {
                          ...aiConfig,
                          providerId: cand.providerId,
                          modelId: cand.modelId,
                        };
                        onUpdateAiConfig(nextConfig);
                        sendMessage(undefined, undefined, {
                          aiConfigOverride: nextConfig,
                          retrySnapshot: failedAttempt,
                        });
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-600 px-3 py-1.5 font-semibold text-white hover:bg-cyan-500 dark:bg-cyan-500 dark:text-slate-950"
                    >
                      <Cpu className="h-3.5 w-3.5" />
                      <span>
                        Continue with {cand.providerName} ({cand.modelName})
                      </span>
                    </button>
                  ))}

                  <button
                    type="button"
                    onClick={onOpenProviders}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white/80 px-3 py-1.5 font-medium text-slate-700 hover:bg-white dark:border-slate-700 dark:bg-[#0E1629] dark:text-slate-300"
                  >
                    <span>Provider Settings</span>
                  </button>
                </div>
              )}
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>
      </div>

      {/* Multimodal Composer */}
      <div className="border-t border-slate-200/80 bg-white/85 backdrop-blur-xl px-4 py-3.5 sm:px-6 dark:border-slate-800/80 dark:bg-[#080D1A]/85">
        <div className="mx-auto max-w-5xl">
          {providers.length > 0 && !hasAnyConnectedProvider && (
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300/80 bg-amber-50/90 px-3 py-2 text-xs text-amber-900 dark:border-amber-500/35 dark:bg-amber-950/35 dark:text-amber-200">
              <span>
                No AI provider is connected yet. Connect a free or custom API key (or configure <code className="font-mono">GEMINI_API_KEY</code> on the server) to enable chat responses.
              </span>
              <button
                type="button"
                onClick={onOpenProviders}
                className="rounded-md bg-amber-600 px-2.5 py-1 font-semibold text-white hover:bg-amber-500"
              >
                Open AI Providers
              </button>
            </div>
          )}

          {useSearchGrounding && !isGeminiActive && (
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-violet-300/80 bg-violet-50/90 px-3 py-2 text-xs text-violet-900 dark:border-violet-500/35 dark:bg-violet-950/35 dark:text-violet-200">
              <span>
                Live Web Grounding only runs on Gemini models. Responses on {activeProviderSummary?.name || aiConfig.providerId} will not include live web citations.
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {connectedGeminiConfig && (
                  <button
                    type="button"
                    onClick={() => onUpdateAiConfig(connectedGeminiConfig)}
                    className="rounded-md bg-violet-600 px-2.5 py-1 font-semibold text-white hover:bg-violet-500"
                  >
                    Switch to Gemini
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setUseSearchGrounding(false)}
                  className="rounded-md border border-violet-300 bg-white px-2.5 py-1 font-medium text-violet-800 hover:bg-violet-100 dark:border-violet-700 dark:bg-[#0E1629] dark:text-violet-200"
                >
                  Turn Off
                </button>
              </div>
            </div>
          )}

          {(hasBinaryMediaAttachments && !isGeminiActive) || (hasImageAttachments && !activeSupportsVision) ? (
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-cyan-300/80 bg-cyan-50/90 px-3 py-2 text-xs text-cyan-900 dark:border-cyan-500/35 dark:bg-cyan-950/35 dark:text-cyan-200">
              <span>
                {hasBinaryMediaAttachments && !isGeminiActive
                  ? 'Audio, video, and PDF files require a Gemini model for direct analysis.'
                  : `${activeModelSummary?.name || aiConfig.modelId} does not support image attachments.`}
              </span>
              {((hasBinaryMediaAttachments ? connectedGeminiConfig : connectedVisionConfig) || null) ? (
                <button
                  type="button"
                  onClick={() => {
                    const target = hasBinaryMediaAttachments ? connectedGeminiConfig : connectedVisionConfig;
                    if (target) onUpdateAiConfig(target);
                  }}
                  className="rounded-md bg-cyan-600 px-2.5 py-1 font-semibold text-white hover:bg-cyan-500"
                >
                  {hasBinaryMediaAttachments ? 'Switch to Gemini' : 'Switch to Vision Model'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onOpenProviders}
                  className="rounded-md bg-cyan-600 px-2.5 py-1 font-semibold text-white hover:bg-cyan-500"
                >
                  Configure Gemini
                </button>
              )}
            </div>
          ) : null}

          {postCardsMode && attachments.length > 0 && (
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-300/80 bg-slate-100/90 px-3 py-2 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-900/80 dark:text-slate-300">
              <span>
                Visual Post Cards only run on text prompts. Sending with attached files will analyze your files in standard chat mode instead.
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setAttachments([])}
                  className="rounded-md border border-slate-300 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-[#0E1629] dark:text-slate-200"
                >
                  Clear Files
                </button>
                <button
                  type="button"
                  onClick={() => setPostCardsMode(false)}
                  className="rounded-md border border-slate-300 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-[#0E1629] dark:text-slate-200"
                >
                  Turn Off Visual Cards
                </button>
              </div>
            </div>
          )}

          {exceedsSafeBinaryPayload && (
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300/80 bg-amber-50/90 px-3 py-2 text-xs text-amber-900 dark:border-amber-500/35 dark:bg-amber-950/35 dark:text-amber-200">
              <span>
                Combined media size ({(totalBinaryPayloadBytes / (1024 * 1024)).toFixed(1)} MB) is close to the 20 MB inline upload ceiling after encoding. Split larger video/audio files into separate messages if sending fails.
              </span>
            </div>
          )}

          {isRecording && (
            <div className="mb-2.5 flex items-center justify-between gap-2 rounded-lg border border-rose-300 bg-rose-50 px-3 py-1.5 text-xs text-rose-800 dark:border-rose-500/40 dark:bg-rose-950/40 dark:text-rose-200">
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 animate-pulse rounded-full bg-rose-500" />
                <span className="font-medium">
                  Recording voice note ({Math.floor(recordingSeconds / 60)}:
                  {String(recordingSeconds % 60).padStart(2, '0')})
                </span>
              </div>
              <button
                type="button"
                onClick={toggleVoiceNote}
                className="font-semibold underline underline-offset-2 hover:text-rose-950 dark:hover:text-white"
              >
                Stop &amp; Attach
              </button>
            </div>
          )}

          {attachments.length > 0 && (
            <div className="mb-2.5 flex flex-wrap gap-2">
              {attachments.map((att) => (
                <div
                  key={att.id}
                  className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-800 dark:bg-[#0E1629]"
                >
                  {att.kind === 'image' && att.previewUrl ? (
                    <img
                      src={att.previewUrl}
                      alt={att.name}
                      className="h-6 w-6 rounded object-cover"
                    />
                  ) : att.kind === 'audio' && att.previewUrl ? (
                    <>
                      <Mic className="h-3.5 w-3.5 shrink-0 text-cyan-500" />
                      <audio controls src={att.previewUrl} className="h-7 max-w-[175px]" />
                    </>
                  ) : (
                    <FileText className="h-3.5 w-3.5 text-cyan-500" />
                  )}
                  <span className="max-w-[160px] truncate text-slate-700 dark:text-slate-300">
                    {att.name}
                  </span>
                  <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                    {formatFileSize(att.size)}
                  </span>
                  <button
                    type="button"
                    onClick={() => removeAttachment(att.id)}
                    aria-label={`Remove ${att.name}`}
                    className="text-slate-400 hover:text-rose-500"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="flex items-end gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-2 transition-colors focus-within:border-cyan-500 dark:border-slate-800 dark:bg-[#0B1222]/90 dark:focus-within:border-cyan-400">
            <label
              title="Attach images, screenshots, PDFs, CSV/TSV, Markdown, JSON, TXT, audio, or video"
              className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-cyan-300"
            >
              <Paperclip className="h-4 w-4" />
              <input
                type="file"
                multiple
                accept={COPILOT_FILE_ACCEPT}
                onChange={handleFileChange}
                className="sr-only"
              />
            </label>

            <button
              type="button"
              onClick={toggleVoiceNote}
              title={isRecording ? 'Stop voice recording' : 'Record spoken idea'}
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition-colors ${
                isRecording
                  ? 'bg-rose-600 text-white'
                  : 'text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-cyan-300'
              }`}
            >
              {isRecording ? <Square className="h-3.5 w-3.5" /> : <Mic className="h-4 w-4" />}
            </button>

            <textarea
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={
                brand
                  ? `Ask Bloom to build a strategy, script a campaign, or analyze uploaded media for ${brand.name}...`
                  : 'Ask Bloom to build a strategy, create content, analyze CSV metrics, or plan a campaign...'
              }
              className="max-h-40 min-h-[36px] flex-1 resize-none bg-transparent py-1.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-slate-100 dark:placeholder:text-slate-500"
            />

            {isStreaming ? (
              <motion.button
                whileTap={{ scale: 0.96 }}
                type="button"
                onClick={stopGeneration}
                className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-rose-400/50 bg-rose-500/15 px-3.5 text-xs font-semibold text-rose-600 transition-colors hover:bg-rose-500/25 dark:text-rose-300 whitespace-nowrap"
              >
                <Square className="h-3 w-3" />
                <span>Stop</span>
              </motion.button>
            ) : (
              <motion.button
                whileTap={{ scale: 0.96 }}
                type="button"
                onClick={() => sendMessage()}
                disabled={!input.trim() && attachments.length === 0}
                className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-cyan-600 px-3.5 text-xs font-semibold text-white transition-colors hover:bg-cyan-500 disabled:cursor-not-allowed disabled:opacity-45 dark:bg-cyan-500 dark:text-slate-950 dark:hover:bg-cyan-400 whitespace-nowrap"
              >
                <Send className="h-3.5 w-3.5" />
                <span>Send</span>
              </motion.button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
