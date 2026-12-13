import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowUpRight,
  BarChart3,
  CalendarDays,
  Compass,
  Cpu,
  Eye,
  FileSpreadsheet,
  Globe,
  Home,
  Image as ImageIcon,
  Layers,
  MessageSquare,
  Send,
  Sparkles,
} from 'lucide-react';
import {
  ALL_PLATFORMS,
  AnalyticsReport,
  BrandProfile,
  CalendarPlan,
  ChatSession,
  SocialPlatform,
  StudioDraftRecord,
  VisualAuditRecord,
  WorkspaceTab,
} from '../types/bloom';
import { BloomCore, BloomCoreState } from './BloomCore';
import { PlatformIcon } from './PlatformIcon';

interface HomeViewProps {
  brand: BrandProfile | null;
  sessions: ChatSession[];
  calendars: CalendarPlan[];
  reports: AnalyticsReport[];
  studioDrafts: StudioDraftRecord[];
  visualAudits?: VisualAuditRecord[];
  onNavigateTab: (tab: WorkspaceTab) => void;
  onSelectSession: (id: string) => void;
  onOpenProviders?: () => void;
  onLaunchCommand: (
    prompt: string,
    opts: {
      postCards: boolean;
      grounding: boolean;
      platforms: SocialPlatform[];
      targetTab?: WorkspaceTab | 'auto';
    }
  ) => void;
}

const WORKSPACE_MODULES: {
  id: WorkspaceTab;
  title: string;
  description: string;
  actionLabel: string;
  icon: React.ComponentType<{ className?: string }>;
  accent: string;
}[] = [
  {
    id: 'home',
    title: 'Command Home',
    description:
      'Live KPI overview from your latest uploaded CSV, recent workspace activity, and universal prompt routing.',
    actionLabel: 'Active Workspace',
    icon: Home,
    accent: 'text-cyan-600 dark:text-cyan-400',
  },
  {
    id: 'copilot',
    title: 'AI Co-Pilot',
    description:
      'Multimodal strategy chat with images, audio, video, PDFs, brand comparisons, and optional Web Grounding.',
    actionLabel: 'Open Co-Pilot',
    icon: MessageSquare,
    accent: 'text-cyan-600 dark:text-cyan-400',
  },
  {
    id: 'platforms',
    title: 'Platform Intelligence',
    description:
      'Platform playbooks across 10 networks, individual post deep-dives, and sourced competitor comparisons.',
    actionLabel: 'Explore Platforms',
    icon: Globe,
    accent: 'text-teal-600 dark:text-teal-400',
  },
  {
    id: 'analytics',
    title: 'Analytics Lab',
    description:
      'Upload multiple CSV/TSV files, audit messy data quality, inspect charts, and ask BLOOM questions on exact numbers.',
    actionLabel: 'Open Analytics Lab',
    icon: BarChart3,
    accent: 'text-cyan-600 dark:text-cyan-400',
  },
  {
    id: 'studio',
    title: 'Content Studio',
    description:
      'Creative Context Engine producing scripts, hooks, post cards, AI images, and editable layout previews.',
    actionLabel: 'Open Studio',
    icon: Sparkles,
    accent: 'text-violet-600 dark:text-violet-400',
  },
  {
    id: 'visual',
    title: 'Visual Audit',
    description:
      'Score thumbnails, ads, and carousels across 4 visual craft pillars with platform tweaks and Studio handoff.',
    actionLabel: 'Inspect Visuals',
    icon: Eye,
    accent: 'text-teal-600 dark:text-teal-400',
  },
  {
    id: 'calendar',
    title: 'Campaign Plan',
    description:
      'Build editable 7-, 14-, and 30-day plans with calendar grid, timeline, Gantt, table views, and CSV export.',
    actionLabel: 'Plan Campaign',
    icon: CalendarDays,
    accent: 'text-cyan-600 dark:text-cyan-400',
  },
  {
    id: 'brand',
    title: 'Brand Workspace',
    description:
      'Configure brand identity, color palette, target audience, voice, competitors, and guidelines (optional).',
    actionLabel: 'Manage Brands',
    icon: Layers,
    accent: 'text-violet-600 dark:text-violet-400',
  },
];

const QUICK_LAUNCH_IDEAS = [
  {
    label: '30-day growth strategy',
    prompt:
      'Build a 30-day growth strategy using our uploaded performance data, current platform trends, and brand guidelines.',
    postCards: false,
    grounding: true,
    targetTab: 'copilot' as const,
  },
  {
    label: 'Multi-platform posts + visuals',
    prompt:
      'Create a 3-platform launch series highlighting our core value proposition with platform-native hooks and visuals.',
    postCards: true,
    grounding: false,
    targetTab: 'studio' as const,
  },
  {
    label: 'Build 14-day campaign plan',
    prompt:
      'Create a 14-day multi-platform product awareness and conversion campaign schedule with daily hooks and CTAs.',
    postCards: false,
    grounding: false,
    targetTab: 'calendar' as const,
  },
];

export function detectPromptDestination(text: string): WorkspaceTab {
  const lower = text.toLowerCase();
  if (/(campaign\s*plan|content\s*calendar|schedule|\b(7|14|30)[-\s]?day\s*(calendar|plan|schedule))/i.test(lower)) {
    return 'calendar';
  }
  if (/(storyboard|shot\s*list|script|carousel\s*pack|post\s*pack|content\s*studio|generate\s*image)/i.test(lower)) {
    return 'studio';
  }
  if (/(visual\s*audit|audit\s*(this|my)?\s*(image|thumbnail|ad|creative)|thumbnail\s*review)/i.test(lower)) {
    return 'visual';
  }
  if (/(competitor|playbook|post\s*deep[-\s]?dive|platform\s*intelligence)/i.test(lower)) {
    return 'platforms';
  }
  if (/(upload\s*csv|analytics\s*lab|data\s*quality|engagement\s*rate\s*chart|kpi\s*breakdown)/i.test(lower)) {
    return 'analytics';
  }
  return 'copilot';
}

export const HomeView: React.FC<HomeViewProps> = ({
  brand,
  sessions,
  calendars,
  reports,
  studioDrafts,
  visualAudits = [],
  onNavigateTab,
  onSelectSession,
  onOpenProviders,
  onLaunchCommand,
}) => {
  const [command, setCommand] = useState('');
  const [postCards, setPostCards] = useState(false);
  const [grounding, setGrounding] = useState(false);
  const [routeTarget, setRouteTarget] = useState<WorkspaceTab | 'auto'>('auto');
  const [selectedPlatforms, setSelectedPlatforms] = useState<SocialPlatform[]>(
    brand?.preferredPlatforms && brand.preferredPlatforms.length > 0
      ? brand.preferredPlatforms.slice(0, 4)
      : ['Instagram', 'TikTok']
  );

  const coreState: BloomCoreState =
    command.trim().length > 0 ? 'listening' : grounding ? 'researching' : 'idle';

  const latestReport = reports[0] || null;
  const activeCalendar = calendars[0] || null;
  const latestAudit = visualAudits[0] || null;

  const detectedDestination = useMemo(() => {
    if (routeTarget !== 'auto') return routeTarget;
    return command.trim() ? detectPromptDestination(command) : 'copilot';
  }, [routeTarget, command]);

  const sparklinePath = useMemo(() => {
    if (!latestReport || !Array.isArray(latestReport.rows) || latestReport.rows.length === 0) {
      return '';
    }
    const slice = latestReport.rows.slice(0, 14);
    const maxV = Math.max(...slice.map((r) => r.views), 1);
    const W = 320;
    const H = 64;
    const pts = slice.map((r, i) => {
      const x = slice.length === 1 ? W / 2 : (i / (slice.length - 1)) * W;
      const y = H - 6 - (r.views / maxV) * (H - 12);
      return `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
    });
    return pts.join(' ');
  }, [latestReport]);

  const togglePlatform = (p: SocialPlatform) => {
    setSelectedPlatforms((prev) =>
      prev.includes(p) ? (prev.length > 1 ? prev.filter((x) => x !== p) : prev) : [...prev, p]
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!command.trim()) return;
    onLaunchCommand(command.trim(), {
      postCards,
      grounding,
      platforms: selectedPlatforms,
      targetTab: routeTarget === 'auto' ? detectPromptDestination(command) : routeTarget,
    });
  };

  const totalSavesAndShares = latestReport
    ? latestReport.summary.totalSaves + latestReport.summary.totalShares
    : 0;

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-8 space-y-8">
      {/* Immersive Command Hero */}
      <motion.section
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
        className="relative overflow-hidden rounded-2xl border border-slate-200/90 bg-white/85 backdrop-blur-xl p-6 sm:p-8 dark:border-slate-800/90 dark:bg-[#0A101F]/85"
      >
        <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-5">
            <BloomCore state={coreState} size="lg" className="mt-0.5 hidden sm:inline-flex" />
            <div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span>Active Brand</span>
                <span aria-hidden="true">·</span>
                {brand ? (
                  <>
                    <span className="font-semibold text-cyan-700 dark:text-cyan-300">
                      {brand.name}
                    </span>
                    {brand.industry && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{brand.industry}</span>
                      </>
                    )}
                    {brand.colorPalette && brand.colorPalette.length > 0 && (
                      <span className="inline-flex items-center gap-1 ml-1">
                        {brand.colorPalette.slice(0, 4).map((hex) => (
                          <span
                            key={hex}
                            className="h-2.5 w-2.5 rounded-full border border-white/60"
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                      </span>
                    )}
                  </>
                ) : (
                  <span className="font-medium text-slate-600 dark:text-slate-300">
                    No active brand selected (brandless workspace)
                  </span>
                )}
              </div>
              <h2 className="mt-2 font-display text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900 dark:text-slate-50">
                Adaptive Social Media Command Center
              </h2>
              <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                {brand?.description
                  ? brand.description
                  : 'Inspect verified CSV analytics, launch multimodal strategy chats, create platform-native content packs, audit visuals, and build campaign plans from one workspace.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start shrink-0">
            {onOpenProviders && (
              <button
                type="button"
                onClick={onOpenProviders}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white/80 px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:border-cyan-500/40 hover:text-cyan-700 dark:border-slate-800 dark:bg-[#0F172B] dark:text-slate-300 dark:hover:border-cyan-400/40 dark:hover:text-cyan-300 whitespace-nowrap"
              >
                <Cpu className="h-3.5 w-3.5" />
                <span>AI Models</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onNavigateTab('brand')}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white/80 px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:border-cyan-500/40 hover:text-cyan-700 dark:border-slate-800 dark:bg-[#0F172B] dark:text-slate-300 dark:hover:border-cyan-400/40 dark:hover:text-cyan-300 whitespace-nowrap"
            >
              <Layers className="h-3.5 w-3.5" />
              <span>{brand ? 'Edit Brand' : 'Brand Workspace (Optional)'}</span>
            </button>
          </div>
        </div>

        {/* Universal Prompt Router Bar */}
        <form onSubmit={handleSubmit} className="mt-6 space-y-3">
          <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3 transition-colors focus-within:border-cyan-500 dark:border-slate-800 dark:bg-[#060A15]/90 dark:focus-within:border-cyan-400">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <textarea
                rows={2}
                value={command}
                onChange={(e) => setCommand(e.target.value)}
                placeholder={
                  brand
                    ? `Route any task for ${brand.name} — strategy chat, Content Studio pack, 14-day calendar, or competitor audit...`
                    : 'Enter any strategy question, Content Studio topic, campaign plan brief, or analytics task...'
                }
                className="w-full resize-none bg-transparent px-1 py-1 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-slate-100 dark:placeholder:text-slate-500"
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSubmit(e);
                  }
                }}
              />
              <div className="flex shrink-0 items-center gap-2">
                <select
                  aria-label="Destination workspace"
                  value={routeTarget}
                  onChange={(e) => setRouteTarget(e.target.value as WorkspaceTab | 'auto')}
                  className="h-10 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 focus:border-cyan-500 focus:outline-none dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-200"
                >
                  <option value="auto">Auto-Route ({detectedDestination})</option>
                  <option value="copilot">AI Co-Pilot</option>
                  <option value="studio">Content Studio</option>
                  <option value="calendar">Campaign Plan</option>
                  <option value="platforms">Platform Intel</option>
                  <option value="analytics">Analytics Lab</option>
                  <option value="visual">Visual Audit</option>
                </select>
                <motion.button
                  whileTap={{ scale: 0.97 }}
                  type="submit"
                  disabled={!command.trim()}
                  className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-lg bg-cyan-600 px-4 text-xs font-semibold text-white transition-colors hover:bg-cyan-500 disabled:cursor-not-allowed disabled:opacity-45 dark:bg-cyan-500 dark:text-slate-950 dark:hover:bg-cyan-400 whitespace-nowrap"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>Route Request</span>
                </motion.button>
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200/80 pt-2.5 dark:border-slate-800/80">
              <div className="flex flex-wrap items-center gap-1.5">
                {ALL_PLATFORMS.slice(0, 7).map((p) => {
                  const active = selectedPlatforms.includes(p);
                  return (
                    <button
                      key={p}
                      type="button"
                      onClick={() => togglePlatform(p)}
                      className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-cyan-600 text-white dark:bg-cyan-500/20 dark:text-cyan-300 dark:ring-1 dark:ring-cyan-400/40'
                          : 'text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-slate-200'
                      }`}
                    >
                      <PlatformIcon platform={p} size={13} />
                      <span>{p}</span>
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPostCards((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    postCards
                      ? 'border-cyan-500/60 bg-cyan-50 text-cyan-800 dark:border-cyan-400/50 dark:bg-cyan-500/15 dark:text-cyan-300'
                      : 'border-slate-200 bg-white text-slate-600 hover:text-slate-900 dark:border-slate-800 dark:bg-[#0D1426] dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  <ImageIcon className="h-3.5 w-3.5" />
                  <span>{postCards ? 'Posts + Visuals On' : 'Posts + Visuals'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setGrounding((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    grounding
                      ? 'border-violet-500/60 bg-violet-50 text-violet-800 dark:border-violet-400/50 dark:bg-violet-500/15 dark:text-violet-300'
                      : 'border-slate-200 bg-white text-slate-600 hover:text-slate-900 dark:border-slate-800 dark:bg-[#0D1426] dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  <Globe className="h-3.5 w-3.5" />
                  <span>{grounding ? 'Web Grounding On' : 'Web Grounding'}</span>
                </button>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <span className="text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
              Quick workflows:
            </span>
            {QUICK_LAUNCH_IDEAS.map((idea) => (
              <button
                key={idea.label}
                type="button"
                onClick={() =>
                  onLaunchCommand(idea.prompt, {
                    postCards: idea.postCards,
                    grounding: idea.grounding,
                    platforms: selectedPlatforms,
                    targetTab: idea.targetTab,
                  })
                }
                className="inline-flex items-center gap-1 rounded-md border border-slate-200/80 bg-white/75 px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:border-cyan-500/50 hover:text-cyan-700 dark:border-slate-800 dark:bg-[#0D1426]/80 dark:text-slate-300 dark:hover:border-cyan-400/40 dark:hover:text-cyan-300 whitespace-nowrap"
              >
                <span>{idea.label}</span>
                <ArrowUpRight className="h-3 w-3 opacity-70" />
              </button>
            ))}
          </div>
        </form>
      </motion.section>

      {/* Four Active-Brand Verified Analytics KPI Cards (or Honest Empty State) */}
      <section aria-label="Active brand KPIs" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Latest Performance KPIs {brand ? `— ${brand.name}` : ''}
            </h3>
            {latestReport ? (
              <span className="inline-flex items-center gap-1.5 rounded border border-emerald-500/30 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:border-emerald-400/25 dark:bg-emerald-500/10 dark:text-emerald-300">
                <FileSpreadsheet className="h-3 w-3" />
                Source: {latestReport.fileName} · Updated{' '}
                {new Date(latestReport.createdAt).toLocaleDateString()}
              </span>
            ) : (
              <span className="rounded border border-slate-200 bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-400">
                No analytics CSV uploaded yet
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() => onNavigateTab('analytics')}
            className="inline-flex items-center gap-1 text-xs font-medium text-cyan-700 hover:underline dark:text-cyan-300"
          >
            <span>{latestReport ? 'Inspect Full Analytics' : 'Upload Analytics CSV'}</span>
            <ArrowUpRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-200/90 bg-white/85 p-4 dark:border-slate-800/90 dark:bg-[#0A101F]/80">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Total Views / Reach
              </p>
              <span className="text-[10px] font-semibold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                {latestReport ? 'Verified' : 'Empty'}
              </span>
            </div>
            <p className="mt-1 font-mono text-2xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
              {latestReport ? latestReport.summary.totalViews.toLocaleString() : '—'}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {latestReport
                ? `${latestReport.summary.totalPosts} posts · ${latestReport.summary.totalReach.toLocaleString()} reach`
                : 'Upload a CSV to compute views'}
            </p>
          </div>

          <div className="rounded-xl border border-slate-200/90 bg-white/85 p-4 dark:border-slate-800/90 dark:bg-[#0A101F]/80">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Avg Engagement Rate
              </p>
              <span className="text-[10px] font-semibold uppercase tracking-wider text-cyan-600 dark:text-cyan-400">
                {latestReport ? 'Derived' : 'Empty'}
              </span>
            </div>
            <p className="mt-1 font-mono text-2xl font-semibold text-cyan-600 dark:text-cyan-400 tabular-nums">
              {latestReport ? `${latestReport.summary.avgEngagementRate}%` : '—'}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {latestReport
                ? 'Interactions ÷ Reach/Views × 100'
                : 'Calculated from uploaded CSV'}
            </p>
          </div>

          <div className="rounded-xl border border-slate-200/90 bg-white/85 p-4 dark:border-slate-800/90 dark:bg-[#0A101F]/80">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Total Saves &amp; Shares
              </p>
              <span className="text-[10px] font-semibold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                {latestReport ? 'Verified' : 'Empty'}
              </span>
            </div>
            <p className="mt-1 font-mono text-2xl font-semibold text-violet-600 dark:text-violet-400 tabular-nums">
              {latestReport ? totalSavesAndShares.toLocaleString() : '—'}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {latestReport
                ? `${latestReport.summary.totalSaves.toLocaleString()} saves · ${latestReport.summary.totalShares.toLocaleString()} shares`
                : 'Awaiting CSV upload'}
            </p>
          </div>

          <div className="rounded-xl border border-slate-200/90 bg-white/85 p-4 dark:border-slate-800/90 dark:bg-[#0A101F]/80">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Top Content Format
              </p>
              <span className="text-[10px] font-semibold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                {latestReport ? 'Verified' : 'Empty'}
              </span>
            </div>
            <p className="mt-1 truncate font-display text-lg font-semibold text-teal-600 dark:text-teal-400">
              {latestReport ? latestReport.summary.topFormat || '—' : '—'}
            </p>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {latestReport
                ? `Best post: ${latestReport.summary.bestPostTitle || '—'}`
                : 'Zero fabricated metrics shown'}
            </p>
          </div>
        </div>
      </section>

      {/* Complete Workspace Directory (All 8 Workspaces directly accessible) */}
      <section aria-label="All 8 Workspaces" className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
            All 8 Workspaces
          </h3>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Direct quick-access to every BLOOM tool
          </span>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {WORKSPACE_MODULES.map((mod, idx) => {
            const Icon = mod.icon;
            const isCurrent = mod.id === 'home';
            return (
              <motion.button
                key={mod.id}
                type="button"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.22, delay: idx * 0.03 }}
                whileHover={{ y: -3 }}
                whileTap={{ scale: 0.99 }}
                onClick={() => onNavigateTab(mod.id)}
                className={`group flex flex-col justify-between rounded-xl border p-5 text-left backdrop-blur-md transition-colors ${
                  isCurrent
                    ? 'border-cyan-500/45 bg-cyan-50/40 dark:border-cyan-400/40 dark:bg-cyan-500/10'
                    : 'border-slate-200/90 bg-white/85 hover:border-cyan-500/45 dark:border-slate-800/90 dark:bg-[#0A101F]/80 dark:hover:border-cyan-400/40'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between">
                    <Icon className={`h-5 w-5 ${mod.accent}`} />
                    <ArrowUpRight className="h-4 w-4 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-cyan-400" />
                  </div>
                  <h4 className="mt-3.5 font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {mod.title}
                  </h4>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                    {mod.description}
                  </p>
                </div>
                <span className="mt-4 inline-flex items-center gap-1 text-xs font-medium text-cyan-700 dark:text-cyan-300">
                  {mod.actionLabel}
                </span>
              </motion.button>
            );
          })}
        </div>
      </section>

      {/* Real Activity, Analytics Sparkline & Recent Audits/Drafts/Campaigns */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Analytics Pulse (6 cols) */}
        <div className="rounded-xl border border-slate-200/90 bg-white/85 backdrop-blur-md p-6 lg:col-span-6 dark:border-slate-800/90 dark:bg-[#0A101F]/80">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <BarChart3 className="h-4 w-4 text-cyan-600 dark:text-cyan-400" />
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Performance Data Pulse
              </h3>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('analytics')}
              className="inline-flex items-center gap-1 text-xs font-medium text-cyan-700 hover:underline dark:text-cyan-300 whitespace-nowrap"
            >
              <span>Open Analytics Lab</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {latestReport ? (
            <div className="mt-5 space-y-4">
              {sparklinePath && (
                <div>
                  <div className="mb-1.5 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                    <span className="truncate">{latestReport.fileName}</span>
                    <span className="font-mono tabular-nums">
                      {latestReport.summary.totalPosts} posts · {reports.length} datasets
                    </span>
                  </div>
                  <svg
                    viewBox="0 0 320 64"
                    className="h-16 w-full overflow-visible"
                    role="img"
                    aria-label="Views trend sparkline"
                  >
                    <motion.path
                      d={sparklinePath}
                      fill="none"
                      stroke="#22D3EE"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      initial={{ pathLength: 0 }}
                      animate={{ pathLength: 1 }}
                      transition={{ duration: 0.9, ease: [0.16, 1, 0.3, 1] }}
                    />
                  </svg>
                </div>
              )}

              <div className="border-t border-slate-200/70 pt-3 text-xs text-slate-600 dark:border-slate-800/80 dark:text-slate-400 space-y-1">
                <p>
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    Best Performer:{' '}
                  </span>
                  {latestReport.summary.bestPostTitle || '—'}
                </p>
                <p>
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    Needs Optimization:{' '}
                  </span>
                  {latestReport.summary.weakPostTitle || '—'}
                </p>
              </div>
            </div>
          ) : (
            <div className="mt-5 flex flex-col items-start justify-between gap-4 border-t border-slate-200/70 pt-5 dark:border-slate-800/80 sm:flex-row sm:items-center">
              <p className="text-sm text-slate-600 dark:text-slate-400">
                No analytics uploaded yet{' '}
                {brand ? (
                  <>
                    for{' '}
                    <span className="font-medium text-slate-800 dark:text-slate-200">
                      {brand.name}
                    </span>
                    .
                  </>
                ) : (
                  'for this workspace.'
                )}{' '}
                Upload CSV or TSV exports in Analytics Lab to populate live KPIs and trend charts.
              </p>
              <button
                type="button"
                onClick={() => onNavigateTab('analytics')}
                className="shrink-0 rounded-lg border border-cyan-500/40 bg-cyan-50/70 px-3.5 py-2 text-xs font-medium text-cyan-800 transition-colors hover:bg-cyan-100 dark:bg-cyan-500/10 dark:text-cyan-300 dark:hover:bg-cyan-500/20 whitespace-nowrap"
              >
                Upload CSVs
              </button>
            </div>
          )}
        </div>

        {/* Recent AI Conversations, Drafts, Audits & Campaigns (6 cols) */}
        <div className="rounded-xl border border-slate-200/90 bg-white/85 backdrop-blur-md p-6 lg:col-span-6 dark:border-slate-800/90 dark:bg-[#0A101F]/80 space-y-5">
          {/* Recent Co-Pilot Chats */}
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Compass className="h-4 w-4 text-violet-600 dark:text-violet-400" />
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Recent AI Conversations ({sessions.length})
                </h3>
              </div>
              <button
                type="button"
                onClick={() => onNavigateTab('copilot')}
                className="text-xs font-medium text-cyan-700 hover:underline dark:text-cyan-300 whitespace-nowrap"
              >
                Open Co-Pilot
              </button>
            </div>
            {sessions.length > 0 ? (
              <ul className="mt-2.5 divide-y divide-slate-200/70 dark:divide-slate-800/80">
                {sessions.slice(0, 2).map((s) => (
                  <li key={s.id} className="py-1.5 first:pt-0 last:pb-0">
                    <button
                      type="button"
                      onClick={() => {
                        onSelectSession(s.id);
                        onNavigateTab('copilot');
                      }}
                      className="flex w-full items-center justify-between gap-3 text-left text-xs hover:text-cyan-600 dark:hover:text-cyan-300"
                    >
                      <span className="truncate font-medium text-slate-800 dark:text-slate-200">
                        {s.title}
                      </span>
                      <span className="shrink-0 font-mono text-[11px] text-slate-400 tabular-nums">
                        {s.messages.length} msgs
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                No conversations yet.
              </p>
            )}
          </div>

          {/* Recent Studio Drafts & Visual Audits */}
          <div className="grid grid-cols-1 gap-4 border-t border-slate-200/70 pt-4 sm:grid-cols-2 dark:border-slate-800/80">
            <div>
              <div className="flex items-center justify-between gap-2">
                <h4 className="font-display text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Recent Studio Drafts ({studioDrafts.length})
                </h4>
                <button
                  type="button"
                  onClick={() => onNavigateTab('studio')}
                  className="text-[11px] font-medium text-cyan-700 hover:underline dark:text-cyan-300"
                >
                  Open
                </button>
              </div>
              {studioDrafts.length > 0 ? (
                <p className="mt-1.5 truncate text-xs text-slate-600 dark:text-slate-300">
                  {studioDrafts[0].title}
                </p>
              ) : (
                <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                  No saved drafts yet.
                </p>
              )}
            </div>

            <div>
              <div className="flex items-center justify-between gap-2">
                <h4 className="font-display text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Visual Audits ({visualAudits.length})
                </h4>
                <button
                  type="button"
                  onClick={() => onNavigateTab('visual')}
                  className="text-[11px] font-medium text-cyan-700 hover:underline dark:text-cyan-300"
                >
                  Open
                </button>
              </div>
              {latestAudit ? (
                <p className="mt-1.5 truncate text-xs text-slate-600 dark:text-slate-300">
                  {latestAudit.platform}: {latestAudit.result.redesignedDirection?.conceptTitle || latestAudit.imageName}
                </p>
              ) : (
                <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                  No visual audits saved yet.
                </p>
              )}
            </div>
          </div>

          {/* Active Campaign Plan */}
          <div className="border-t border-slate-200/70 pt-4 dark:border-slate-800/80">
            <div className="flex items-center justify-between gap-2">
              <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Active Campaign Plan ({calendars.length})
              </h4>
              <button
                type="button"
                onClick={() => onNavigateTab('calendar')}
                className="text-xs font-medium text-cyan-700 hover:underline dark:text-cyan-300 whitespace-nowrap"
              >
                Open planner
              </button>
            </div>
            {activeCalendar ? (
              <div className="mt-2 space-y-1.5">
                <p className="text-xs font-medium text-slate-800 dark:text-slate-200">
                  {activeCalendar.title}
                </p>
                {activeCalendar.items.slice(0, 2).map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400"
                  >
                    <span className="inline-flex items-center gap-1.5 truncate">
                      <PlatformIcon platform={item.platform} size={12} />
                      <span className="truncate">
                        {item.platform} · {item.topic}
                      </span>
                    </span>
                    <span className="shrink-0 font-mono text-[11px] tabular-nums">
                      {item.date.slice(5)}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                No campaigns scheduled yet.
              </p>
            )}
          </div>
        </div>
      </section>
    </div>
  );
};
