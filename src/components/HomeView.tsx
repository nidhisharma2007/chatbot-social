import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowUpRight,
  BarChart3,
  CalendarDays,
  Compass,
  Eye,
  Globe,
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
  onNavigateTab: (tab: WorkspaceTab) => void;
  onSelectSession: (id: string) => void;
  onLaunchCommand: (
    prompt: string,
    opts: { postCards: boolean; grounding: boolean; platforms: SocialPlatform[] }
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
    id: 'copilot',
    title: 'AI Co-Pilot',
    description:
      'Strategy & research, content ideation, analytics interpretation, and campaign brainstorming in one conversational thread.',
    actionLabel: 'Open Co-Pilot',
    icon: MessageSquare,
    accent: 'text-cyan-600 dark:text-cyan-400',
  },
  {
    id: 'platforms',
    title: 'Platform Intelligence',
    description:
      'Focus deeply on a single social network or compare performance, growth, and content rankings across multiple platforms.',
    actionLabel: 'Explore Platforms',
    icon: Globe,
    accent: 'text-teal-600 dark:text-teal-400',
  },
  {
    id: 'analytics',
    title: 'Analytics Lab',
    description:
      'Upload one or multiple CSV performance exports, verify metrics, compare formats, and ask BLOOM questions on real numbers.',
    actionLabel: 'Open Analytics Lab',
    icon: BarChart3,
    accent: 'text-cyan-600 dark:text-cyan-400',
  },
  {
    id: 'studio',
    title: 'Content Studio',
    description:
      'Build platform-specific post drafts, hooks, captions, video scripts, hashtags, and storyboards with persistent draft saving.',
    actionLabel: 'Open Studio',
    icon: Sparkles,
    accent: 'text-violet-600 dark:text-violet-400',
  },
  {
    id: 'visual',
    title: 'Visual Audit',
    description:
      'Audit thumbnails, carousels, and ad creatives across hierarchy, typography, color, layout, and platform fit.',
    actionLabel: 'Inspect Visuals',
    icon: Eye,
    accent: 'text-teal-600 dark:text-teal-400',
  },
  {
    id: 'calendar',
    title: 'Campaign Plan',
    description:
      'Plan multi-platform timelines with objectives, target audience, interactive milestones, Gantt views, and CSV exports.',
    actionLabel: 'Plan Campaign',
    icon: CalendarDays,
    accent: 'text-cyan-600 dark:text-cyan-400',
  },
  {
    id: 'brand',
    title: 'Brand Workspace',
    description:
      'Manage brand overview, identity, target audience, voice, products, competitors, visual palette, and guidelines (optional).',
    actionLabel: 'Manage Brands',
    icon: Layers,
    accent: 'text-violet-600 dark:text-violet-400',
  },
];

const QUICK_LAUNCH_IDEAS = [
  {
    label: 'Multi-platform campaign with visuals',
    prompt:
      'Create a 3-platform launch series highlighting our core value proposition with platform-native hooks and visuals.',
    postCards: true,
    grounding: false,
  },
  {
    label: 'Competitor gap & positioning audit',
    prompt:
      'Identify content gaps, audience positioning angles, and high-retention topics we can own on our selected platforms.',
    postCards: false,
    grounding: true,
  },
  {
    label: 'Audience pain points & 4-pillar roadmap',
    prompt:
      'Map audience pain points into 4 distinct content pillars, creative formats, and weekly KPI benchmarks.',
    postCards: false,
    grounding: false,
  },
];

export const HomeView: React.FC<HomeViewProps> = ({
  brand,
  sessions,
  calendars,
  reports,
  studioDrafts,
  onNavigateTab,
  onSelectSession,
  onLaunchCommand,
}) => {
  const [command, setCommand] = useState('');
  const [postCards, setPostCards] = useState(false);
  const [grounding, setGrounding] = useState(false);
  const [selectedPlatforms, setSelectedPlatforms] = useState<SocialPlatform[]>(
    brand?.preferredPlatforms && brand.preferredPlatforms.length > 0
      ? brand.preferredPlatforms.slice(0, 4)
      : ['Instagram', 'YouTube']
  );

  const coreState: BloomCoreState =
    command.trim().length > 0 ? 'listening' : grounding ? 'researching' : 'idle';

  const latestReport = reports[0] || null;
  const activeCalendar = calendars[0] || null;
  const totalUploadedRows = useMemo(
    () => reports.reduce((sum, r) => sum + (Array.isArray(r.rows) ? r.rows.length : 0), 0),
    [reports]
  );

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
    onLaunchCommand(command.trim(), { postCards, grounding, platforms: selectedPlatforms });
  };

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
                <span>Brand Context</span>
                <span aria-hidden="true">·</span>
                {brand ? (
                  <>
                    <span className="font-medium text-cyan-700 dark:text-cyan-300">
                      {brand.name}
                    </span>
                    {brand.industry && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{brand.industry}</span>
                      </>
                    )}
                  </>
                ) : (
                  <span className="font-medium text-slate-600 dark:text-slate-300">
                    No active brand selected.
                  </span>
                )}
              </div>
              <h2 className="mt-2 font-display text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900 dark:text-slate-50">
                Adaptive Social Media Command Center
              </h2>
              <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                Launch strategy conversations, inspect platform metrics, generate platform-native content drafts, audit visual assets, and build campaign timelines from one workspace — with or without a brand profile.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigateTab('brand')}
            className="inline-flex shrink-0 items-center gap-2 self-start rounded-lg border border-slate-200 bg-white/80 px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:border-cyan-500/40 hover:text-cyan-700 dark:border-slate-800 dark:bg-[#0F172B] dark:text-slate-300 dark:hover:border-cyan-400/40 dark:hover:text-cyan-300 whitespace-nowrap"
          >
            <Layers className="h-3.5 w-3.5" />
            <span>{brand ? 'Open Brand Workspace' : 'Brand Workspace (Optional)'}</span>
          </button>
        </div>

        {/* Prominent AI Command Input */}
        <form onSubmit={handleSubmit} className="mt-6 space-y-3">
          <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3 transition-colors focus-within:border-cyan-500 dark:border-slate-800 dark:bg-[#060A15]/90 dark:focus-within:border-cyan-400">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <textarea
                rows={2}
                value={command}
                onChange={(e) => setCommand(e.target.value)}
                placeholder={
                  brand
                    ? `Give Bloom a topic, campaign goal, or question for ${brand.name}...`
                    : 'Give Bloom a topic, campaign goal, or platform question to launch immediately...'
                }
                className="w-full resize-none bg-transparent px-1 py-1 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-slate-100 dark:placeholder:text-slate-500"
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSubmit(e);
                  }
                }}
              />
              <motion.button
                whileTap={{ scale: 0.97 }}
                type="submit"
                disabled={!command.trim()}
                className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-lg bg-cyan-600 px-4 text-xs font-semibold text-white transition-colors hover:bg-cyan-500 disabled:cursor-not-allowed disabled:opacity-45 dark:bg-cyan-500 dark:text-slate-950 dark:hover:bg-cyan-400 whitespace-nowrap"
              >
                <Send className="h-3.5 w-3.5" />
                <span>Launch in Co-Pilot</span>
              </motion.button>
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
              Try a workflow:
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

      {/* Real Workspace Activity Totals (zero fake metrics) */}
      <section aria-label="Workspace metrics" className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <div className="rounded-xl border border-slate-200/90 bg-white/85 p-4 dark:border-slate-800/90 dark:bg-[#0A101F]/80">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Uploaded CSV Rows
          </p>
          <p className="mt-1 font-mono text-2xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
            {totalUploadedRows.toLocaleString()}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            {reports.length} {reports.length === 1 ? 'dataset' : 'datasets'} saved
          </p>
        </div>

        <div className="rounded-xl border border-slate-200/90 bg-white/85 p-4 dark:border-slate-800/90 dark:bg-[#0A101F]/80">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Strategy Sessions
          </p>
          <p className="mt-1 font-mono text-2xl font-semibold text-cyan-600 dark:text-cyan-400 tabular-nums">
            {sessions.length}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            Active scope threads
          </p>
        </div>

        <div className="rounded-xl border border-slate-200/90 bg-white/85 p-4 dark:border-slate-800/90 dark:bg-[#0A101F]/80">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Saved Content Drafts
          </p>
          <p className="mt-1 font-mono text-2xl font-semibold text-violet-600 dark:text-violet-400 tabular-nums">
            {studioDrafts.length}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            Content Studio library
          </p>
        </div>

        <div className="rounded-xl border border-slate-200/90 bg-white/85 p-4 dark:border-slate-800/90 dark:bg-[#0A101F]/80">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Campaign Plans
          </p>
          <p className="mt-1 font-mono text-2xl font-semibold text-teal-600 dark:text-teal-400 tabular-nums">
            {calendars.length}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            {activeCalendar ? `${activeCalendar.items.length} scheduled posts` : 'None created'}
          </p>
        </div>
      </section>

      {/* Complete Workspace Directory (All 7 modules directly accessible) */}
      <section aria-label="Workspaces" className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
            Workspaces
          </h3>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Open any module directly
          </span>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {WORKSPACE_MODULES.map((mod, idx) => {
            const Icon = mod.icon;
            return (
              <motion.button
                key={mod.id}
                type="button"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.22, delay: idx * 0.035 }}
                whileHover={{ y: -3 }}
                whileTap={{ scale: 0.99 }}
                onClick={() => onNavigateTab(mod.id)}
                className="group flex flex-col justify-between rounded-xl border border-slate-200/90 bg-white/85 backdrop-blur-md p-5 text-left transition-colors hover:border-cyan-500/45 dark:border-slate-800/90 dark:bg-[#0A101F]/80 dark:hover:border-cyan-400/40"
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

      {/* Real Activity & Intelligence Pulse */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Analytics Pulse (7 cols) */}
        <div className="rounded-xl border border-slate-200/90 bg-white/85 backdrop-blur-md p-6 lg:col-span-7 dark:border-slate-800/90 dark:bg-[#0A101F]/80">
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
            <div className="mt-5 space-y-5">
              <div className="grid grid-cols-3 gap-4 border-b border-slate-200/70 pb-4 dark:border-slate-800/80">
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Total Views</p>
                  <p className="mt-1 font-mono text-xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                    {latestReport.summary.totalViews.toLocaleString()}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Avg Engagement</p>
                  <p className="mt-1 font-mono text-xl font-semibold text-cyan-600 dark:text-cyan-400 tabular-nums">
                    {latestReport.summary.avgEngagementRate}%
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Top Format</p>
                  <p className="mt-1 truncate text-base font-semibold text-slate-900 dark:text-slate-100">
                    {latestReport.summary.topFormat}
                  </p>
                </div>
              </div>

              {sparklinePath && (
                <div>
                  <div className="mb-1.5 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                    <span className="truncate">{latestReport.fileName}</span>
                    <span className="font-mono tabular-nums">
                      {latestReport.summary.totalPosts} posts analyzed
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
            </div>
          ) : (
            <div className="mt-5 flex flex-col items-start justify-between gap-4 border-t border-slate-200/70 pt-5 dark:border-slate-800/80 sm:flex-row sm:items-center">
              <p className="text-sm text-slate-600 dark:text-slate-400">
                No performance data available. Upload CSV exports in Analytics Lab{' '}
                {brand ? (
                  <>
                    for{' '}
                    <span className="font-medium text-slate-800 dark:text-slate-200">
                      {brand.name}
                    </span>
                    .
                  </>
                ) : (
                  'to explore metrics across platforms.'
                )}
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

        {/* Upcoming Campaign & Recent Sessions (5 cols) */}
        <div className="rounded-xl border border-slate-200/90 bg-white/85 backdrop-blur-md p-6 lg:col-span-5 dark:border-slate-800/90 dark:bg-[#0A101F]/80 space-y-5">
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Compass className="h-4 w-4 text-violet-600 dark:text-violet-400" />
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Recent Strategy Sessions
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
              <ul className="mt-3 divide-y divide-slate-200/70 dark:divide-slate-800/80">
                {sessions.slice(0, 3).map((s) => (
                  <li key={s.id} className="py-2 first:pt-0 last:pb-0">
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
                No strategy sessions yet. Launch a prompt above to begin.
              </p>
            )}
          </div>

          <div className="border-t border-slate-200/70 pt-4 dark:border-slate-800/80">
            <div className="flex items-center justify-between gap-2">
              <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Active Campaign Plan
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
              <div className="mt-2.5 space-y-2">
                <p className="text-xs font-medium text-slate-800 dark:text-slate-200">
                  {activeCalendar.title}
                </p>
                <div className="space-y-1.5">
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
              </div>
            ) : (
              <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                No campaigns scheduled. Create a campaign in Campaign Plan.
              </p>
            )}
          </div>
        </div>
      </section>
    </div>
  );
};
