import React, { useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  ArrowUpRight,
  CalendarDays,
  Check,
  CheckSquare,
  Download,
  Pencil,
  Plus,
  Save,
  Square,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  AiSelectionConfig,
  ALL_PLATFORMS,
  AnalyticsReport,
  AnalyticsRow,
  BrandProfile,
  CalendarItem,
  CalendarItemStatus,
  CalendarMilestone,
  CalendarPlan,
  SocialPlatform,
} from '../types/bloom';
import { BloomCore } from './BloomCore';
import { PlatformIcon } from './PlatformIcon';
import { ResilientErrorBanner } from './ResilientErrorBanner';
import { SafeApiError, safeFetchJson } from '../utils/safeApi';
import {
  buildCsvPromptContext,
  mergeAnalyticsDatasets,
  parseAnalyticsCsvWithMapping,
} from '../utils/csvAnalytics';
import { CsvAiPromptPanel } from './CsvAiPromptPanel';
import { CSV_FILE_ACCEPT } from '../utils/fileHelpers';

interface CalendarViewProps {
  brand: BrandProfile | null;
  scopeId: string;
  aiConfig?: AiSelectionConfig;
  onUpdateAiConfig?: (next: AiSelectionConfig) => void;
  onOpenProviders?: () => void;
  calendars: CalendarPlan[];
  reports?: AnalyticsReport[];
  prefillFocus?: string;
  onAddCalendar: (plan: CalendarPlan) => void;
  onUpdateCalendar: (plan: CalendarPlan) => void;
  onDeleteCalendar: (id: string) => void;
  onSendItemToStudio: (topic: string, platform: SocialPlatform) => void;
}

const GOALS = [
  'Follower Growth & Discovery',
  'Engagement & Saves',
  'Lead Generation & Traffic',
  'Product Launch & Conversions',
  'Brand Authority & Awareness',
];

const STATUSES: CalendarItemStatus[] = ['Planned', 'Drafting', 'Ready', 'Published'];

const CAMPAIGN_STEPS = [
  { num: 1, label: 'Overview' },
  { num: 2, label: 'Objectives' },
  { num: 3, label: 'Target Audience' },
  { num: 4, label: 'Platforms' },
  { num: 5, label: 'Timeline' },
  { num: 6, label: 'Milestones' },
  { num: 7, label: 'Calendar & Export' },
];

export const CalendarView: React.FC<CalendarViewProps> = ({
  brand,
  scopeId,
  aiConfig,
  onUpdateAiConfig,
  onOpenProviders,
  calendars,
  reports = [],
  prefillFocus,
  onAddCalendar,
  onUpdateCalendar,
  onDeleteCalendar,
  onSendItemToStudio,
}) => {
  const [selectedId, setSelectedId] = useState<string>(calendars[0]?.id || '');
  const [viewMode, setViewMode] = useState<'timeline' | 'calendar' | 'gantt' | 'table'>('timeline');
  const [inspectedItem, setInspectedItem] = useState<CalendarItem | null>(null);
  const [isEditingItem, setIsEditingItem] = useState(false);
  const [editDraft, setEditDraft] = useState<CalendarItem | null>(null);
  const [showAddPostForm, setShowAddPostForm] = useState(false);
  const [newPostDate, setNewPostDate] = useState<string>(new Date().toISOString().slice(0, 10));
  const [newPostPlatform, setNewPostPlatform] = useState<SocialPlatform>(
    brand?.preferredPlatforms?.[0] || 'Instagram'
  );
  const [newPostFormat, setNewPostFormat] = useState('Carousel');
  const [newPostPillar, setNewPostPillar] = useState('Education');
  const [newPostTopic, setNewPostTopic] = useState('');
  const [newPostHook, setNewPostHook] = useState('');
  const [newPostDirection, setNewPostDirection] = useState('');
  const [newPostCaptionBrief, setNewPostCaptionBrief] = useState('');
  const [newPostCta, setNewPostCta] = useState('');
  const [newPostTime, setNewPostTime] = useState('10:00 AM');
  const [durationDays, setDurationDays] = useState<7 | 14 | 30>(14);
  const [postsPerWeek, setPostsPerWeek] = useState<number>(5);
  const [startDate, setStartDate] = useState<string>(new Date().toISOString().slice(0, 10));
  const [goal, setGoal] = useState<string>(GOALS[0]);
  const [campaignFocus, setCampaignFocus] = useState<string>(prefillFocus || '');
  const [targetAudience, setTargetAudience] = useState<string>(brand?.targetAudience || '');
  const [performanceGoalsText, setPerformanceGoalsText] = useState<string>('');
  const [campaignRequirements, setCampaignRequirements] = useState<string>('');
  const [platforms, setPlatforms] = useState<SocialPlatform[]>(
    brand?.preferredPlatforms && brand.preferredPlatforms.length > 0
      ? brand.preferredPlatforms.slice(0, 3)
      : ['Instagram', 'TikTok']
  );
  const [platformFilter, setPlatformFilter] = useState<string>('All');
  const [isGenerating, setIsGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [calendarError, setCalendarError] = useState<SafeApiError | null>(null);
  const [selectedCsvReportId, setSelectedCsvReportId] = useState<string>(reports[0]?.id || '');
  const [uploadedCampaignCsv, setUploadedCampaignCsv] = useState<{
    fileName: string;
    rows: AnalyticsRow[];
  } | null>(null);

  // New milestone input for active plan
  const [newMilestoneTitle, setNewMilestoneTitle] = useState('');
  const [newMilestoneDue, setNewMilestoneDue] = useState(startDate);

  useEffect(() => {
    if (prefillFocus) {
      setCampaignFocus(prefillFocus);
    }
  }, [prefillFocus]);

  const selectedBrandReport = reports.find((r) => r.id === selectedCsvReportId) || null;
  const calendarCsvRows = uploadedCampaignCsv?.rows || selectedBrandReport?.rows || [];
  const calendarCsvName =
    uploadedCampaignCsv?.fileName || selectedBrandReport?.fileName || '';

  const activePlan = calendars.find((c) => c.id === selectedId) || calendars[0] || null;

  const currentStep = useMemo(() => {
    if (activePlan) return 7;
    if (isGenerating) return 6;
    if (campaignFocus.trim()) return 5;
    return 1;
  }, [activePlan, isGenerating, campaignFocus]);

  const togglePlatform = (p: SocialPlatform) => {
    setPlatforms((prev) =>
      prev.includes(p) ? (prev.length > 1 ? prev.filter((x) => x !== p) : prev) : [...prev, p]
    );
  };

  const runCalendarGeneration = async (configOverride?: AiSelectionConfig) => {
    if (!campaignFocus.trim() || isGenerating) return;
    const effectiveConfig = configOverride || aiConfig;
    setIsGenerating(true);
    setErrorMsg('');
    setCalendarError(null);

    const parsedGoals = performanceGoalsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const enrichedNotes = [
      campaignRequirements.trim(),
      targetAudience.trim() ? `Target Audience: ${targetAudience.trim()}` : '',
      parsedGoals.length > 0 ? `Performance KPIs: ${parsedGoals.join(', ')}` : '',
    ]
      .filter(Boolean)
      .join(' | ');

    try {
      const data = await safeFetchJson<{
        title?: string;
        weeklyThemes?: string[];
        batchingRecommendations?: string[];
        repurposingOpportunities?: string[];
        items?: Record<string, unknown>[];
      }>(
        '/api/bloom/calendar',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            goal,
            campaignFocus,
            campaignRequirements: enrichedNotes || undefined,
            durationDays,
            startDate,
            platforms,
            postsPerWeek,
            brand,
            csvContext:
              calendarCsvRows.length > 0
                ? buildCsvPromptContext(calendarCsvRows, {
                    datasetName: calendarCsvName,
                    scopeLabel: 'Campaign Planning',
                    extraContext: {
                      goal,
                      campaignFocus,
                      targetAudience: targetAudience.trim() || undefined,
                      performanceGoals: parsedGoals,
                      campaignRequirements: campaignRequirements.trim() || undefined,
                      platforms,
                      durationDays,
                    },
                  })
                : null,
            aiConfig: effectiveConfig,
          }),
        },
        'Calendar generation failed.'
      );

      const startTs = Date.parse(startDate) || Date.now();
      const fmtOffsetDate = (days: number) =>
        new Date(startTs + days * 86400000).toISOString().slice(0, 10);

      const seededMilestones: CalendarMilestone[] = [
        {
          id: `ms-${Date.now()}-1`,
          title: 'Finalize creative briefs, hooks & platform assets',
          dueDate: fmtOffsetDate(0),
          done: false,
        },
        {
          id: `ms-${Date.now()}-2`,
          title: 'Batch shoot & schedule Week 1 deliverables',
          dueDate: fmtOffsetDate(Math.max(1, Math.floor(durationDays * 0.25))),
          done: false,
        },
        {
          id: `ms-${Date.now()}-3`,
          title: 'Mid-campaign engagement & retention check-in',
          dueDate: fmtOffsetDate(Math.max(2, Math.floor(durationDays * 0.5))),
          done: false,
        },
        {
          id: `ms-${Date.now()}-4`,
          title: 'Campaign wrap-up & KPI retrospective',
          dueDate: fmtOffsetDate(durationDays),
          done: false,
        },
      ];

      const newPlan: CalendarPlan = {
        id: `cal-${Date.now()}`,
        brandId: scopeId,
        title: data.title || `${durationDays}-Day Campaign Plan`,
        durationDays,
        goal,
        platforms: [...platforms],
        targetAudience: targetAudience.trim() || brand?.targetAudience || '',
        performanceGoals: parsedGoals,
        milestones: seededMilestones,
        campaignRequirements: campaignRequirements.trim() || undefined,
        weeklyThemes: Array.isArray(data.weeklyThemes) ? data.weeklyThemes : [],
        batchingRecommendations: Array.isArray(data.batchingRecommendations)
          ? data.batchingRecommendations
          : [],
        repurposingOpportunities: Array.isArray(data.repurposingOpportunities)
          ? data.repurposingOpportunities
          : [],
        items: (Array.isArray(data.items) ? data.items : []).map((item, idx) => ({
          id: `item-${Date.now()}-${idx}`,
          date: String(item.date || startDate),
          dayLabel: String(item.dayLabel || `Day ${idx + 1}`),
          platform: (item.platform as SocialPlatform) || platforms[0],
          contentPillar: String(item.contentPillar || ''),
          topic: String(item.topic || ''),
          format: String(item.format || ''),
          hook: String(item.hook || ''),
          creativeDirection: String(item.creativeDirection || ''),
          captionBrief: String(item.captionBrief || ''),
          cta: String(item.cta || ''),
          objective: String(item.objective || goal),
          recommendedTime: String(item.recommendedTime || ''),
          status: 'Planned' as CalendarItemStatus,
        })),
        createdAt: new Date().toISOString(),
      };

      onAddCalendar(newPlan);
      setSelectedId(newPlan.id);
      setPlatformFilter('All');
      setInspectedItem(null);
    } catch (err) {
      if (err instanceof SafeApiError) {
        setCalendarError(err);
        setErrorMsg(err.message);
      } else {
        const msg = err instanceof Error ? err.message : 'Unable to generate calendar.';
        setCalendarError(new SafeApiError(msg, { code: 'UNKNOWN', canRetry: true }));
        setErrorMsg(msg);
      }
    } finally {
      setIsGenerating(false);
    }
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    await runCalendarGeneration();
  };

  const updateItemStatus = (itemId: string, status: CalendarItemStatus) => {
    if (!activePlan) return;
    const updated = {
      ...activePlan,
      items: activePlan.items.map((it) => (it.id === itemId ? { ...it, status } : it)),
    };
    onUpdateCalendar(updated);
    if (inspectedItem?.id === itemId) {
      setInspectedItem({ ...inspectedItem, status });
    }
  };

  const openInspector = (item: CalendarItem, startEditing = false) => {
    setInspectedItem(item);
    setEditDraft({ ...item });
    setIsEditingItem(startEditing);
  };

  const handleSaveEditedItem = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePlan || !editDraft || !editDraft.topic.trim()) return;
    const cleaned: CalendarItem = {
      ...editDraft,
      topic: editDraft.topic.trim(),
      format: editDraft.format.trim() || 'Post',
      contentPillar: editDraft.contentPillar.trim() || 'Core',
      hook: editDraft.hook.trim(),
      creativeDirection: editDraft.creativeDirection.trim(),
      captionBrief: editDraft.captionBrief.trim(),
      cta: editDraft.cta.trim(),
      objective: editDraft.objective.trim() || activePlan.goal,
      recommendedTime: editDraft.recommendedTime.trim(),
    };
    const nextItems = activePlan.items
      .map((it) => (it.id === cleaned.id ? cleaned : it))
      .sort((a, b) => a.date.localeCompare(b.date));
    onUpdateCalendar({ ...activePlan, items: nextItems });
    setInspectedItem(cleaned);
    setEditDraft(cleaned);
    setIsEditingItem(false);
  };

  const handleDeleteItem = (itemId: string) => {
    if (!activePlan) return;
    onUpdateCalendar({
      ...activePlan,
      items: activePlan.items.filter((it) => it.id !== itemId),
    });
    if (inspectedItem?.id === itemId) {
      setInspectedItem(null);
      setEditDraft(null);
      setIsEditingItem(false);
    }
  };

  const handleAddManualPost = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePlan || !newPostTopic.trim()) return;
    const dayDate = newPostDate || startDate;
    const parsedDay = new Date(`${dayDate}T00:00:00Z`);
    const weekday = Number.isNaN(parsedDay.getTime())
      ? `Day ${activePlan.items.length + 1}`
      : parsedDay.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });
    const created: CalendarItem = {
      id: `item-${Date.now()}`,
      date: dayDate,
      dayLabel: weekday,
      platform: newPostPlatform,
      contentPillar: newPostPillar.trim() || 'Core Pillar',
      topic: newPostTopic.trim(),
      format: newPostFormat.trim() || 'Post',
      hook: newPostHook.trim() || 'Lead with clear audience tension or key takeaway.',
      creativeDirection: newPostDirection.trim() || 'Brand-aligned visual layout.',
      captionBrief: newPostCaptionBrief.trim() || 'Draft concise platform-native copy.',
      cta: newPostCta.trim() || 'Save & share',
      objective: activePlan.goal,
      recommendedTime: newPostTime.trim() || '10:00 AM',
      status: 'Planned',
    };
    const nextItems = [...activePlan.items, created].sort((a, b) =>
      a.date.localeCompare(b.date)
    );
    onUpdateCalendar({ ...activePlan, items: nextItems });
    setNewPostTopic('');
    setNewPostHook('');
    setNewPostDirection('');
    setNewPostCaptionBrief('');
    setNewPostCta('');
    setShowAddPostForm(false);
    openInspector(created, false);
  };

  const toggleMilestone = (milestoneId: string) => {
    if (!activePlan) return;
    const current = activePlan.milestones || [];
    onUpdateCalendar({
      ...activePlan,
      milestones: current.map((m) => (m.id === milestoneId ? { ...m, done: !m.done } : m)),
    });
  };

  const handleAddMilestone = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePlan || !newMilestoneTitle.trim()) return;
    const next: CalendarMilestone = {
      id: `ms-${Date.now()}`,
      title: newMilestoneTitle.trim(),
      dueDate: newMilestoneDue || startDate,
      done: false,
    };
    onUpdateCalendar({
      ...activePlan,
      milestones: [...(activePlan.milestones || []), next],
    });
    setNewMilestoneTitle('');
  };

  const deleteMilestone = (milestoneId: string) => {
    if (!activePlan) return;
    onUpdateCalendar({
      ...activePlan,
      milestones: (activePlan.milestones || []).filter((m) => m.id !== milestoneId),
    });
  };

  const exportCsv = () => {
    if (!activePlan) return;
    const headers = [
      'Campaign Title',
      'Date',
      'Day',
      'Platform',
      'Status',
      'Content Pillar',
      'Topic',
      'Format',
      'Hook',
      'Creative Direction',
      'Caption Brief',
      'CTA',
      'Objective',
      'Recommended Time',
    ];
    const escape = (val: string) => `"${String(val || '').replace(/"/g, '""')}"`;
    const sorted = [...activePlan.items].sort((a, b) => a.date.localeCompare(b.date));
    const rows = sorted.map((it) =>
      [
        activePlan.title,
        it.date,
        it.dayLabel,
        it.platform,
        it.status,
        it.contentPillar,
        it.topic,
        it.format,
        it.hook,
        it.creativeDirection,
        it.captionBrief,
        it.cta,
        it.objective,
        it.recommendedTime,
      ]
        .map(escape)
        .join(',')
    );
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${activePlan.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const filteredItems = useMemo(() => {
    if (!activePlan) return [];
    return activePlan.items
      .filter((it) => platformFilter === 'All' || it.platform === platformFilter)
      .sort((a, b) => a.date.localeCompare(b.date));
  }, [activePlan, platformFilter]);

  const calendarWeeks = useMemo(() => {
    if (filteredItems.length === 0) return [];
    const byDate = new Map<string, CalendarItem[]>();
    const validDates: number[] = [];
    for (const it of filteredItems) {
      const list = byDate.get(it.date) || [];
      list.push(it);
      byDate.set(it.date, list);
      const ts = Date.parse(`${it.date}T00:00:00Z`);
      if (Number.isFinite(ts)) validDates.push(ts);
    }
    if (validDates.length === 0) return [];
    const minTs = Math.min(...validDates);
    const maxTs = Math.max(...validDates);
    const first = new Date(minTs);
    const dayOfWeek = (first.getUTCDay() + 6) % 7; // Mon=0..Sun=6
    const gridStartTs = minTs - dayOfWeek * 86400000;
    const last = new Date(maxTs);
    const endDow = (last.getUTCDay() + 6) % 7;
    const gridEndTs = maxTs + (6 - endDow) * 86400000;

    const weeks: { date: string; dayNum: number; monthShort: string; items: CalendarItem[] }[][] = [];
    let currentWeek: { date: string; dayNum: number; monthShort: string; items: CalendarItem[] }[] = [];
    for (let ts = gridStartTs; ts <= gridEndTs && weeks.length < 8; ts += 86400000) {
      const d = new Date(ts);
      const iso = d.toISOString().slice(0, 10);
      currentWeek.push({
        date: iso,
        dayNum: d.getUTCDate(),
        monthShort: d.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' }),
        items: byDate.get(iso) || [],
      });
      if (currentWeek.length === 7) {
        weeks.push(currentWeek);
        currentWeek = [];
      }
    }
    if (currentWeek.length > 0) weeks.push(currentWeek);
    return weeks;
  }, [filteredItems]);

  const availablePlatformsInPlan = activePlan
    ? Array.from(new Set(activePlan.items.map((it) => it.platform)))
    : [];

  const completedCount = activePlan
    ? activePlan.items.filter((i) => i.status === 'Ready' || i.status === 'Published').length
    : 0;
  const progressPct =
    activePlan && activePlan.items.length > 0
      ? Math.round((completedCount / activePlan.items.length) * 100)
      : 0;

  const ganttDates = useMemo(() => {
    if (filteredItems.length === 0) return [];
    return Array.from(new Set(filteredItems.map((i) => i.date))).sort();
  }, [filteredItems]);

  const activeMilestones = activePlan?.milestones || [];
  const activePlanPlatforms =
    activePlan?.platforms && activePlan.platforms.length > 0
      ? activePlan.platforms
      : availablePlatformsInPlan;

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-8">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200/80 pb-6 dark:border-slate-800/80">
        <div className="flex items-start gap-4">
          <BloomCore
            state={isGenerating ? 'generating' : activePlan ? 'completed' : 'idle'}
            size="md"
            className="hidden sm:inline-flex"
          />
          <div>
            <h2 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
              Campaign Plan & Publishing Calendar
            </h2>
            <p className="mt-1 max-w-2xl text-sm text-slate-600 dark:text-slate-400">
              Plan structured 7-day, 14-day, or 30-day campaigns{brand ? ` for ${brand.name}` : ' (no active brand selected)'}, track milestones and deliverables, inspect Gantt timelines, and send items directly to Content Studio.
            </p>
          </div>
        </div>
      </div>

      {/* 7-Step Campaign Workflow Bar */}
      <div className="mt-6 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
        {CAMPAIGN_STEPS.map((step) => {
          const done = step.num < currentStep || (step.num === 7 && Boolean(activePlan));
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

      {/* Generator Form */}
      <form
        onSubmit={handleGenerate}
        className="mt-6 rounded-xl border border-slate-200/90 bg-white/85 backdrop-blur-xl p-6 space-y-5 dark:border-slate-800/90 dark:bg-[#0A101F]/85"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5 text-xs dark:border-slate-800 dark:bg-[#0D1528]/70">
          <span>
            <span className="font-semibold text-slate-700 dark:text-slate-300">
              Campaign Owner:{' '}
            </span>
            <span className={brand ? 'font-medium text-cyan-700 dark:text-cyan-300' : 'text-slate-500 dark:text-slate-400'}>
              {brand ? brand.name : 'No active brand selected'}
            </span>
          </span>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            Campaigns saved here remain isolated to this workspace.
          </span>
        </div>

        {/* Step 1 & 5: Focus, Duration, Start Date */}
        <div className="grid grid-cols-1 gap-5 md:grid-cols-4">
          <div className="md:col-span-2">
            <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
              1. Campaign Overview & Core Theme
            </label>
            <input
              type="text"
              value={campaignFocus}
              onChange={(e) => setCampaignFocus(e.target.value)}
              placeholder="e.g., Q4 Product Launch & Community Growth Campaign"
              className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-100"
              required
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
              5. Duration
            </label>
            <select
              value={durationDays}
              onChange={(e) => setDurationDays(Number(e.target.value) as 7 | 14 | 30)}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-100"
            >
              <option value={7}>7-Day Sprint</option>
              <option value={14}>14-Day Campaign</option>
              <option value={30}>30-Day Monthly Plan</option>
            </select>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
              Start Date
            </label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-mono text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-100 tabular-nums"
            />
          </div>
        </div>

        {/* Step 2 & 3: Objectives, Performance Goals, Target Audience, Cadence */}
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
              2. Marketing Objective
            </label>
            <select
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-100"
            >
              {GOALS.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
              Cadence (Posts per Week)
            </label>
            <select
              value={postsPerWeek}
              onChange={(e) => setPostsPerWeek(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-100"
            >
              <option value={3}>3 posts / week</option>
              <option value={5}>5 posts / week</option>
              <option value={7}>7 posts / week (daily)</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
              3. Target Audience <span className="font-normal text-slate-400">(optional)</span>
            </label>
            <input
              type="text"
              value={targetAudience}
              onChange={(e) => setTargetAudience(e.target.value)}
              placeholder="e.g., Independent creators & SaaS founders aged 24–40"
              className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-100"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
              Performance Goals / KPIs <span className="font-normal text-slate-400">(comma-separated)</span>
            </label>
            <input
              type="text"
              value={performanceGoalsText}
              onChange={(e) => setPerformanceGoalsText(e.target.value)}
              placeholder="e.g., +25% saves, 50k monthly views, 150 waitlist signups"
              className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-100"
            />
          </div>
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
            Campaign Requirements / Special Notes <span className="font-normal text-slate-400">(optional)</span>
          </label>
          <textarea
            rows={2}
            value={campaignRequirements}
            onChange={(e) => setCampaignRequirements(e.target.value)}
            placeholder="e.g., Include 2 educational carousels per week, highlight customer proof, and keep weekends light..."
            className="w-full resize-none rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-100"
          />
        </div>

        {/* Step 4: Platforms */}
        <div>
          <label className="mb-2 block text-xs font-medium text-slate-700 dark:text-slate-300">
            4. Distribution Platforms
          </label>
          <div className="flex flex-wrap gap-2">
            {ALL_PLATFORMS.map((p) => {
              const active = platforms.includes(p);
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

        {(calendarError || errorMsg) && (
          <ResilientErrorBanner
            message={calendarError?.message || errorMsg}
            code={calendarError?.code}
            retryAfterSec={calendarError?.retryAfterSec}
            attemptedModels={calendarError?.attemptedModels}
            fallbackCandidates={calendarError?.fallbackCandidates}
            canRetry={calendarError?.canRetry ?? true}
            aiConfig={aiConfig}
            onRetry={campaignFocus.trim() ? () => runCalendarGeneration() : undefined}
            onSelectFallback={
              onUpdateAiConfig && campaignFocus.trim()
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
                    runCalendarGeneration(nextCfg);
                  }
                : undefined
            }
            onOpenAiSettings={onOpenProviders}
          />
        )}

        <div className="rounded-xl border border-slate-200/80 bg-slate-50/80 p-3.5 dark:border-slate-800 dark:bg-[#0D1528]/70">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-medium text-slate-800 dark:text-slate-200">
                Historical CSV Data for Campaign Grounding (Optional)
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                Ground scheduled formats and themes in uploaded CSV performance and unlock AI campaign Q&A below.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {reports.length > 0 && !uploadedCampaignCsv && (
                <select
                  aria-label="Choose uploaded analytics dataset"
                  value={selectedCsvReportId}
                  onChange={(e) => setSelectedCsvReportId(e.target.value)}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 dark:border-slate-800 dark:bg-[#060A15] dark:text-slate-200"
                >
                  <option value="">No CSV selected</option>
                  {reports.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.fileName} ({r.summary.totalPosts} posts)
                    </option>
                  ))}
                </select>
              )}
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:border-cyan-500/40 dark:border-slate-800 dark:bg-[#060A15] dark:text-slate-200">
                <Upload className="h-3.5 w-3.5 text-cyan-500" />
                <span>{uploadedCampaignCsv ? 'Replace CSV(s)' : 'Upload Campaign CSV(s)'}</span>
                <input
                  type="file"
                  accept={CSV_FILE_ACCEPT}
                  multiple
                  onChange={async (e) => {
                    const files = Array.from(e.target.files || []);
                    if (files.length === 0) return;
                    try {
                      const datasets = await Promise.all(
                        files.map(async (f, idx) => {
                          const text = await f.text();
                          const parsed = parseAnalyticsCsvWithMapping(text, {
                            fileId: `cal-csv-${Date.now()}-${idx}`,
                            fileName: f.name,
                            sizeBytes: f.size,
                          });
                          return { file: parsed.fileMeta, rows: parsed.rows };
                        })
                      );
                      const merged = mergeAnalyticsDatasets(datasets);
                      const label =
                        files.length === 1
                          ? files[0].name
                          : `${files.length} files (${files[0].name} +${files.length - 1} more)`;
                      setUploadedCampaignCsv({ fileName: label, rows: merged.rows });
                      setErrorMsg('');
                    } catch (err) {
                      setErrorMsg(
                        err instanceof Error ? err.message : 'Unable to parse campaign CSV.'
                      );
                    } finally {
                      e.target.value = '';
                    }
                  }}
                  className="sr-only"
                />
              </label>
              {uploadedCampaignCsv && (
                <button
                  type="button"
                  onClick={() => setUploadedCampaignCsv(null)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] text-slate-500 hover:text-rose-500 dark:border-slate-800 dark:bg-[#060A15] dark:text-slate-400"
                >
                  <Trash2 className="h-3 w-3" />
                  <span>{uploadedCampaignCsv.fileName}</span>
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="flex justify-end">
          <motion.button
            whileTap={{ scale: 0.98 }}
            type="submit"
            disabled={isGenerating || !campaignFocus.trim()}
            className="rounded-lg bg-cyan-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-cyan-500 disabled:cursor-not-allowed disabled:opacity-45 dark:bg-cyan-500 dark:text-slate-950 dark:hover:bg-cyan-400 whitespace-nowrap"
          >
            {isGenerating ? 'Building Campaign Plan...' : 'Generate Campaign Plan'}
          </motion.button>
        </div>
      </form>

      {calendarCsvRows.length > 0 && (
        <div className="mt-6">
          <CsvAiPromptPanel
            scopeKey={`${scopeId}:calendar:${calendarCsvName}`}
            workspaceSection="Campaign Planning"
            datasetName={calendarCsvName}
            rows={calendarCsvRows}
            totalRowsInCsv={calendarCsvRows.length}
            dateFilterLabel={`${durationDays}-day campaign window`}
            brand={brand}
            analysisMode="cross"
            aiConfig={aiConfig}
            onUpdateAiConfig={onUpdateAiConfig}
            onOpenAiSettings={onOpenProviders}
            extraContext={{
              goal,
              campaignFocus,
              targetAudience: targetAudience.trim() || undefined,
              campaignRequirements: campaignRequirements.trim() || undefined,
              targetPlatforms: platforms,
              durationDays,
              postsPerWeek,
            }}
            quickPrompts={[
              `Which formats and topics from this CSV should anchor our next ${durationDays}-day campaign?`,
              `Generate a data-backed posting cadence across ${platforms.join(', ')} with a visual timeline.`,
              `Forecast 30-day campaign growth estimates if we prioritize our top CSV formats.`,
            ]}
          />
        </div>
      )}

      {/* Active Plan Display */}
      {isGenerating && (
        <div className="mt-8 rounded-xl border border-cyan-500/30 bg-white/85 backdrop-blur-xl p-8 space-y-3 dark:border-cyan-400/25 dark:bg-[#0A101F]/85">
          <div className="h-5 w-1/3 animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
          <div className="h-40 w-full animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
        </div>
      )}

      {!isGenerating && activePlan && (
        <div className="mt-8 space-y-6">
          {/* Ownership, Audience & Performance Goals Header */}
          <div className="rounded-xl border border-slate-200/90 bg-white/85 backdrop-blur-xl p-5 space-y-4 dark:border-slate-800/90 dark:bg-[#0A101F]/85">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-3">
                {calendars.length > 1 && (
                  <select
                    value={activePlan.id}
                    onChange={(e) => {
                      setSelectedId(e.target.value);
                      setPlatformFilter('All');
                      setInspectedItem(null);
                    }}
                    aria-label="Select saved campaign plan"
                    className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-900 dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-100"
                  >
                    {calendars.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.title}
                      </option>
                    ))}
                  </select>
                )}
                <div>
                  <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                    {activePlan.title}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    Brand: {brand ? brand.name : 'Unassigned'} · {activePlan.durationDays} days ·{' '}
                    {activePlan.items.length} deliverables · {progressPct}% ready/published
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1 rounded-lg bg-slate-100/90 p-1 dark:bg-[#060A15]">
                  {(
                    [
                      { id: 'timeline', label: 'Visual Timeline' },
                      { id: 'calendar', label: 'Calendar Grid' },
                      { id: 'gantt', label: 'Campaign Gantt' },
                      { id: 'table', label: 'Schedule Table' },
                    ] as const
                  ).map((m) => {
                    const active = viewMode === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setViewMode(m.id)}
                        className={`relative rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                          active
                            ? 'text-slate-900 dark:text-cyan-200'
                            : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                        }`}
                      >
                        {active && (
                          <motion.span
                            layoutId="calendar-view-mode"
                            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                            className="absolute inset-0 rounded-md bg-white shadow-xs dark:bg-[#131D35] dark:ring-1 dark:ring-cyan-400/25"
                          />
                        )}
                        <span className="relative z-10">{m.label}</span>
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setNewPostDate(activePlan.items[0]?.date || startDate);
                    setNewPostPlatform(activePlanPlatforms[0] || platforms[0] || 'Instagram');
                    setShowAddPostForm((v) => !v);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-cyan-500/40 bg-cyan-50/70 px-3 py-1.5 text-xs font-semibold text-cyan-800 hover:bg-cyan-100 dark:bg-cyan-500/15 dark:text-cyan-200 whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add Post</span>
                </button>

                <button
                  type="button"
                  onClick={exportCsv}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-300 dark:hover:border-cyan-400/40 whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Download CSV</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onDeleteCalendar(activePlan.id);
                    setSelectedId('');
                    setInspectedItem(null);
                  }}
                  aria-label="Delete calendar"
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-500 hover:text-rose-500 dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-400"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {showAddPostForm && (
              <form
                onSubmit={handleAddManualPost}
                className="rounded-xl border border-cyan-500/35 bg-cyan-50/40 p-4 space-y-3 text-xs dark:border-cyan-400/25 dark:bg-[#0D1528]"
              >
                <div className="flex items-center justify-between">
                  <span className="font-display font-semibold text-slate-900 dark:text-slate-100">
                    Add Scheduled Deliverable to {activePlan.title}
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowAddPostForm(false)}
                    className="rounded p-1 text-slate-400 hover:text-slate-700"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                  <input
                    type="date"
                    value={newPostDate}
                    onChange={(e) => setNewPostDate(e.target.value)}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono dark:border-slate-700 dark:bg-[#060A15] dark:text-slate-100"
                  />
                  <select
                    value={newPostPlatform}
                    onChange={(e) => setNewPostPlatform(e.target.value as SocialPlatform)}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-[#060A15] dark:text-slate-100"
                  >
                    {ALL_PLATFORMS.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={newPostFormat}
                    onChange={(e) => setNewPostFormat(e.target.value)}
                    placeholder="Format (e.g., Reel, Carousel)"
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-[#060A15] dark:text-slate-100"
                  />
                  <input
                    type="text"
                    value={newPostTime}
                    onChange={(e) => setNewPostTime(e.target.value)}
                    placeholder="Window (e.g., 10:00 AM)"
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-[#060A15] dark:text-slate-100"
                  />
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <input
                    type="text"
                    required
                    value={newPostTopic}
                    onChange={(e) => setNewPostTopic(e.target.value)}
                    placeholder="Post topic / title *"
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-[#060A15] dark:text-slate-100 sm:col-span-2"
                  />
                  <input
                    type="text"
                    value={newPostPillar}
                    onChange={(e) => setNewPostPillar(e.target.value)}
                    placeholder="Content pillar"
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-[#060A15] dark:text-slate-100"
                  />
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <input
                    type="text"
                    value={newPostHook}
                    onChange={(e) => setNewPostHook(e.target.value)}
                    placeholder="Opening hook (optional)"
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-[#060A15] dark:text-slate-100"
                  />
                  <input
                    type="text"
                    value={newPostCta}
                    onChange={(e) => setNewPostCta(e.target.value)}
                    placeholder="Call to action (optional)"
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-[#060A15] dark:text-slate-100"
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowAddPostForm(false)}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-slate-600 dark:border-slate-700 dark:bg-[#060A15] dark:text-slate-300"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={!newPostTopic.trim()}
                    className="rounded-lg bg-cyan-600 px-3.5 py-1.5 font-semibold text-white hover:bg-cyan-500 disabled:opacity-45 dark:bg-cyan-500 dark:text-slate-950"
                  >
                    Save Scheduled Post
                  </button>
                </div>
              </form>
            )}

            {/* Ownership Metadata Strip */}
            <div className="grid grid-cols-1 gap-3 border-t border-slate-100 pt-3.5 text-xs sm:grid-cols-3 dark:border-slate-800/80">
              <div>
                <span className="font-medium text-slate-500 dark:text-slate-400">
                  Target Platforms
                </span>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {activePlanPlatforms.map((p) => (
                    <span
                      key={p}
                      className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700 dark:border-slate-700 dark:bg-[#0D1528] dark:text-slate-200"
                    >
                      <PlatformIcon platform={p} size={11} />
                      {p}
                    </span>
                  ))}
                </div>
              </div>
              <div>
                <span className="font-medium text-slate-500 dark:text-slate-400">
                  Target Audience (Planning Scope)
                </span>
                <p className="mt-1 text-slate-800 dark:text-slate-200">
                  {activePlan.targetAudience || brand?.targetAudience || 'General audience'}
                </p>
              </div>
              <div>
                <span className="font-medium text-slate-500 dark:text-slate-400">
                  Campaign Planning Targets (Not Historical CSV Data)
                </span>
                <p className="mt-1 text-slate-800 dark:text-slate-200">
                  {activePlan.performanceGoals && activePlan.performanceGoals.length > 0
                    ? activePlan.performanceGoals.join(' · ')
                    : activePlan.goal}
                </p>
              </div>
            </div>
          </div>

          {/* Tasks & Milestones Checklist (Step 6) */}
          <div className="rounded-xl border border-slate-200/90 bg-white/85 backdrop-blur-xl p-5 dark:border-slate-800/90 dark:bg-[#0A101F]/85">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3 dark:border-slate-800">
              <div>
                <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Campaign Tasks & Milestones
                </h4>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Track pre-launch, batch production, and review checkpoints.
                </p>
              </div>
              <span className="font-mono text-xs text-cyan-700 dark:text-cyan-300 tabular-nums">
                {activeMilestones.filter((m) => m.done).length}/{activeMilestones.length} completed
              </span>
            </div>

            {activeMilestones.length > 0 && (
              <div className="mt-3 space-y-2">
                {activeMilestones.map((m) => (
                  <div
                    key={m.id}
                    className="flex items-center justify-between gap-3 rounded-lg border border-slate-200/70 bg-slate-50/60 px-3 py-2 text-xs dark:border-slate-800 dark:bg-[#0D1528]/60"
                  >
                    <button
                      type="button"
                      onClick={() => toggleMilestone(m.id)}
                      className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                    >
                      {m.done ? (
                        <CheckSquare className="h-4 w-4 shrink-0 text-emerald-500" />
                      ) : (
                        <Square className="h-4 w-4 shrink-0 text-slate-400" />
                      )}
                      <span
                        className={`truncate font-medium ${
                          m.done
                            ? 'line-through text-slate-400 dark:text-slate-500'
                            : 'text-slate-800 dark:text-slate-200'
                        }`}
                      >
                        {m.title}
                      </span>
                    </button>
                    <div className="flex items-center gap-2 shrink-0">
                      {m.dueDate && (
                        <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          {m.dueDate}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => deleteMilestone(m.id)}
                        aria-label={`Remove milestone ${m.title}`}
                        className="rounded p-1 text-slate-400 hover:text-rose-500"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <form onSubmit={handleAddMilestone} className="mt-3 flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={newMilestoneTitle}
                onChange={(e) => setNewMilestoneTitle(e.target.value)}
                placeholder="Add campaign task or milestone..."
                className="min-w-[200px] flex-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-100"
              />
              <input
                type="date"
                value={newMilestoneDue}
                onChange={(e) => setNewMilestoneDue(e.target.value)}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-800 dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-200"
              />
              <button
                type="submit"
                disabled={!newMilestoneTitle.trim()}
                className="inline-flex items-center gap-1 rounded-lg border border-cyan-500/40 bg-cyan-50 px-3 py-1.5 text-xs font-medium text-cyan-800 hover:bg-cyan-100 disabled:opacity-40 dark:bg-cyan-500/15 dark:text-cyan-300"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add Milestone</span>
              </button>
            </form>
          </div>

          {/* Readiness Progress Bar + Platform Filter */}
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100/90 p-1 w-fit dark:bg-[#060A15]">
              {['All', ...availablePlatformsInPlan].map((plat) => {
                const active = platformFilter === plat;
                return (
                  <button
                    key={plat}
                    type="button"
                    onClick={() => setPlatformFilter(plat)}
                    className={`relative inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      active
                        ? 'text-slate-900 dark:text-cyan-200'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="calendar-platform-filter"
                        transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                        className="absolute inset-0 rounded-md bg-white shadow-xs dark:bg-[#131D35] dark:ring-1 dark:ring-cyan-400/25"
                      />
                    )}
                    <span className="relative z-10 inline-flex items-center gap-1.5">
                      {plat !== 'All' && <PlatformIcon platform={plat} size={12} />}
                      <span>{plat}</span>
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-3 min-w-[200px]">
              <span className="text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                Production progress
              </span>
              <div className="h-2 w-28 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                <motion.div
                  className="h-full rounded-full bg-gradient-to-r from-cyan-500 to-violet-500"
                  initial={{ width: 0 }}
                  animate={{ width: `${progressPct}%` }}
                  transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
                />
              </div>
              <span className="font-mono text-xs font-medium text-slate-800 dark:text-slate-200 tabular-nums">
                {progressPct}%
              </span>
            </div>
          </div>

          {/* Visual Timeline Mode */}
          {viewMode === 'timeline' && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
              <div className={`relative space-y-4 ${inspectedItem ? 'lg:col-span-7' : 'lg:col-span-12'}`}>
                <div className="absolute top-3 bottom-3 left-4 w-px bg-slate-200 dark:bg-slate-800" />
                <motion.div
                  key={`spine-${activePlan.id}-${filteredItems.length}`}
                  initial={{ scaleY: 0 }}
                  animate={{ scaleY: 1 }}
                  transition={{ duration: 0.85, ease: [0.16, 1, 0.3, 1] }}
                  style={{ transformOrigin: 'top' }}
                  className="absolute top-3 bottom-3 left-4 w-px bg-gradient-to-b from-cyan-400 to-violet-500/60"
                />

                {filteredItems.map((item, idx) => {
                  const isSelected = inspectedItem?.id === item.id;
                  const isDone = item.status === 'Ready' || item.status === 'Published';
                  return (
                    <motion.div
                      key={item.id}
                      initial={{ opacity: 0, x: -8 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ duration: 0.3, delay: Math.min(idx * 0.04, 0.4) }}
                      className="relative pl-10"
                    >
                      <span
                        className={`absolute top-5 left-[11px] h-2.5 w-2.5 rounded-full border-2 ${
                          isDone
                            ? 'border-cyan-400 bg-cyan-400'
                            : 'border-cyan-500 bg-white dark:bg-[#0A101F]'
                        }`}
                      />

                      <motion.div
                        onClick={() => openInspector(item, false)}
                        whileHover={{ y: -1 }}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            openInspector(item, false);
                          }
                        }}
                        className={`cursor-pointer rounded-xl border p-4 backdrop-blur-xl transition-colors ${
                          isSelected
                            ? 'border-cyan-500 bg-cyan-50/60 dark:border-cyan-400/60 dark:bg-cyan-500/10'
                            : 'border-slate-200/90 bg-white/85 hover:border-slate-300 dark:border-slate-800/90 dark:bg-[#0A101F]/85 dark:hover:border-cyan-400/35'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                            <span className="font-mono font-medium text-slate-900 dark:text-slate-100 tabular-nums">
                              {item.date}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-1 font-semibold text-cyan-700 dark:text-cyan-300">
                              <PlatformIcon platform={item.platform} size={12} />
                              {item.platform}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{item.format}</span>
                            <span aria-hidden="true">·</span>
                            <span>{item.contentPillar}</span>
                          </div>

                          <div
                            className="flex items-center gap-2"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <select
                              value={item.status}
                              onChange={(e) =>
                                updateItemStatus(item.id, e.target.value as CalendarItemStatus)
                              }
                              aria-label={`Status for ${item.topic}`}
                              className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-700 focus:border-cyan-500 focus:outline-none dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-200"
                            >
                              {STATUSES.map((s) => (
                                <option key={s} value={s}>
                                  {s}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>

                        <h4 className="mt-2 font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {item.topic}
                        </h4>
                        <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                          Hook: {item.hook}
                        </p>
                      </motion.div>
                    </motion.div>
                  );
                })}
              </div>

              {/* Interactive Deliverable Inspector Panel */}
              <AnimatePresence>
                {inspectedItem && (
                  <motion.div
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 8 }}
                    transition={{ duration: 0.2 }}
                    className="sticky top-6 rounded-xl border border-cyan-500/30 bg-white/90 backdrop-blur-xl p-6 space-y-4 lg:col-span-5 dark:border-cyan-400/25 dark:bg-[#0A101F]/92"
                  >
                    <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800/80">
                      <div>
                        <p className="flex items-center gap-1.5 font-mono text-xs text-cyan-700 dark:text-cyan-300 tabular-nums">
                          <PlatformIcon platform={inspectedItem.platform} size={13} />
                          <span>
                            {inspectedItem.date} · {inspectedItem.platform} · {inspectedItem.format}
                          </span>
                        </p>
                        <h4 className="mt-1 font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                          {inspectedItem.topic}
                        </h4>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            if (isEditingItem) {
                              setIsEditingItem(false);
                            } else {
                              setEditDraft({ ...inspectedItem });
                              setIsEditingItem(true);
                            }
                          }}
                          aria-label="Edit deliverable"
                          className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-cyan-600 dark:hover:bg-slate-800"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteItem(inspectedItem.id)}
                          aria-label="Remove deliverable"
                          className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-rose-500 dark:hover:bg-slate-800"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setInspectedItem(null);
                            setIsEditingItem(false);
                          }}
                          aria-label="Close inspector"
                          className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-800 dark:hover:bg-slate-800"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    {isEditingItem && editDraft ? (
                      <form onSubmit={handleSaveEditedItem} className="space-y-2.5 text-xs">
                        <div className="grid grid-cols-2 gap-2">
                          <input
                            type="date"
                            value={editDraft.date}
                            onChange={(e) => setEditDraft({ ...editDraft, date: e.target.value })}
                            className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 font-mono dark:border-slate-700 dark:bg-[#0D1528]"
                          />
                          <select
                            value={editDraft.platform}
                            onChange={(e) =>
                              setEditDraft({ ...editDraft, platform: e.target.value as SocialPlatform })
                            }
                            className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-[#0D1528]"
                          >
                            {ALL_PLATFORMS.map((p) => (
                              <option key={p} value={p}>
                                {p}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <input
                            type="text"
                            value={editDraft.format}
                            onChange={(e) => setEditDraft({ ...editDraft, format: e.target.value })}
                            placeholder="Format"
                            className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-[#0D1528]"
                          />
                          <input
                            type="text"
                            value={editDraft.recommendedTime}
                            onChange={(e) =>
                              setEditDraft({ ...editDraft, recommendedTime: e.target.value })
                            }
                            placeholder="Window"
                            className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-[#0D1528]"
                          />
                        </div>
                        <input
                          type="text"
                          required
                          value={editDraft.topic}
                          onChange={(e) => setEditDraft({ ...editDraft, topic: e.target.value })}
                          placeholder="Topic"
                          className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-[#0D1528]"
                        />
                        <input
                          type="text"
                          value={editDraft.hook}
                          onChange={(e) => setEditDraft({ ...editDraft, hook: e.target.value })}
                          placeholder="Opening hook"
                          className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-[#0D1528]"
                        />
                        <textarea
                          rows={2}
                          value={editDraft.creativeDirection}
                          onChange={(e) =>
                            setEditDraft({ ...editDraft, creativeDirection: e.target.value })
                          }
                          placeholder="Creative direction"
                          className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-[#0D1528]"
                        />
                        <textarea
                          rows={2}
                          value={editDraft.captionBrief}
                          onChange={(e) =>
                            setEditDraft({ ...editDraft, captionBrief: e.target.value })
                          }
                          placeholder="Caption brief"
                          className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-[#0D1528]"
                        />
                        <input
                          type="text"
                          value={editDraft.cta}
                          onChange={(e) => setEditDraft({ ...editDraft, cta: e.target.value })}
                          placeholder="Call to action"
                          className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-[#0D1528]"
                        />
                        <div className="flex justify-end gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => setIsEditingItem(false)}
                            className="rounded-md border border-slate-200 px-3 py-1.5 text-slate-600 dark:border-slate-700 dark:text-slate-300"
                          >
                            Cancel
                          </button>
                          <button
                            type="submit"
                            className="inline-flex items-center gap-1 rounded-md bg-cyan-600 px-3 py-1.5 font-semibold text-white hover:bg-cyan-500 dark:bg-cyan-500 dark:text-slate-950"
                          >
                            <Save className="h-3 w-3" />
                            <span>Save</span>
                          </button>
                        </div>
                      </form>
                    ) : (
                      <>
                        <div className="space-y-3 text-sm">
                          <div>
                            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                              Opening Hook
                            </span>
                            <p className="mt-0.5 font-medium text-slate-900 dark:text-slate-100">
                              {inspectedItem.hook}
                            </p>
                          </div>
                          <div>
                            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                              Creative Direction
                            </span>
                            <p className="mt-0.5 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                              {inspectedItem.creativeDirection}
                            </p>
                          </div>
                          <div>
                            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                              Caption / Script Brief
                            </span>
                            <p className="mt-0.5 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                              {inspectedItem.captionBrief}
                            </p>
                          </div>
                          <div className="grid grid-cols-2 gap-3 pt-1">
                            <div>
                              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                                Call to Action
                              </span>
                              <p className="mt-0.5 text-xs font-medium text-slate-800 dark:text-slate-200">
                                {inspectedItem.cta}
                              </p>
                            </div>
                            <div>
                              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                                Publishing Window
                              </span>
                              <p className="mt-0.5 text-xs text-slate-700 dark:text-slate-300">
                                {inspectedItem.recommendedTime}
                              </p>
                            </div>
                          </div>
                        </div>

                        <div className="border-t border-slate-100 pt-4 dark:border-slate-800/80">
                          <button
                            type="button"
                            onClick={() =>
                              onSendItemToStudio(
                                `${inspectedItem.topic} — Hook idea: ${inspectedItem.hook}. Direction: ${inspectedItem.creativeDirection}`,
                                inspectedItem.platform
                              )
                            }
                            className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-cyan-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-cyan-500 dark:bg-cyan-500 dark:text-slate-950 dark:hover:bg-cyan-400"
                          >
                            <span>Generate Full Script &amp; Hooks in Studio</span>
                            <ArrowUpRight className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          )}

          {/* Calendar Grid Mode (Chronological 7-Column Grid) */}
          {viewMode === 'calendar' && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
              <div
                className={`overflow-x-auto rounded-xl border border-slate-200/90 bg-white/85 backdrop-blur-xl p-4 dark:border-slate-800/90 dark:bg-[#0A101F]/85 ${
                  inspectedItem ? 'lg:col-span-7' : 'lg:col-span-12'
                }`}
              >
                <div className="mb-3 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-200">
                    <CalendarDays className="h-4 w-4 text-cyan-500" />
                    <span>Chronological Weekly Grid</span>
                  </span>
                  <span>Click any scheduled post card to edit or hand off to Studio</span>
                </div>

                {calendarWeeks.length === 0 ? (
                  <p className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                    No valid dated items match the current platform filter.
                  </p>
                ) : (
                  <div className="min-w-[680px]">
                    <div className="grid grid-cols-7 gap-1.5 pb-1.5 text-center text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                      {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
                        <div key={d}>{d}</div>
                      ))}
                    </div>
                    <div className="space-y-1.5">
                      {calendarWeeks.map((week, wIdx) => (
                        <div key={wIdx} className="grid grid-cols-7 gap-1.5">
                          {week.map((cell) => (
                            <div
                              key={cell.date}
                              className={`min-h-[104px] rounded-lg border p-2 ${
                                cell.items.length > 0
                                  ? 'border-slate-200 bg-slate-50/75 dark:border-slate-800 dark:bg-[#0D1528]/85'
                                  : 'border-slate-100 bg-white/40 dark:border-slate-800/40 dark:bg-[#060A15]/40'
                              }`}
                            >
                              <p className="font-mono text-[10px] font-medium text-slate-400">
                                {cell.monthShort} {cell.dayNum}
                              </p>
                              <div className="mt-1.5 space-y-1">
                                {cell.items.map((it) => {
                                  const selected = inspectedItem?.id === it.id;
                                  return (
                                    <button
                                      key={it.id}
                                      type="button"
                                      onClick={() => openInspector(it, false)}
                                      className={`w-full rounded-md border p-1.5 text-left text-[11px] transition-colors ${
                                        selected
                                          ? 'border-cyan-500 bg-cyan-50 dark:border-cyan-400 dark:bg-cyan-500/15'
                                          : 'border-slate-200 bg-white hover:border-cyan-500/40 dark:border-slate-700 dark:bg-[#0A101F]'
                                      }`}
                                    >
                                      <div className="flex items-center justify-between gap-1">
                                        <span className="inline-flex items-center gap-1 font-semibold text-cyan-700 dark:text-cyan-300">
                                          <PlatformIcon platform={it.platform} size={10} />
                                          <span className="truncate">{it.format}</span>
                                        </span>
                                        <span className="text-[9px] text-slate-400">{it.status}</span>
                                      </div>
                                      <p className="mt-0.5 line-clamp-2 font-medium text-slate-800 dark:text-slate-200">
                                        {it.topic}
                                      </p>
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          ))}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {inspectedItem && (
                <div className="sticky top-6 rounded-xl border border-cyan-500/30 bg-white/90 backdrop-blur-xl p-5 space-y-4 lg:col-span-5 dark:border-cyan-400/25 dark:bg-[#0A101F]/92">
                  <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800/80">
                    <div>
                      <p className="flex items-center gap-1.5 font-mono text-xs text-cyan-700 dark:text-cyan-300">
                        <PlatformIcon platform={inspectedItem.platform} size={13} />
                        <span>
                          {inspectedItem.date} · {inspectedItem.platform} · {inspectedItem.format}
                        </span>
                      </p>
                      <h4 className="mt-1 font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {inspectedItem.topic}
                      </h4>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openInspector(inspectedItem, !isEditingItem)}
                        aria-label="Toggle edit mode"
                        className="rounded p-1 text-slate-400 hover:text-cyan-600"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteItem(inspectedItem.id)}
                        aria-label="Remove deliverable"
                        className="rounded p-1 text-slate-400 hover:text-rose-500"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setInspectedItem(null);
                          setIsEditingItem(false);
                        }}
                        className="rounded p-1 text-slate-400 hover:text-slate-700"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  {isEditingItem && editDraft ? (
                    <form onSubmit={handleSaveEditedItem} className="space-y-2 text-xs">
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="date"
                          value={editDraft.date}
                          onChange={(e) => setEditDraft({ ...editDraft, date: e.target.value })}
                          className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 font-mono dark:border-slate-700 dark:bg-[#0D1528]"
                        />
                        <select
                          value={editDraft.status}
                          onChange={(e) =>
                            setEditDraft({
                              ...editDraft,
                              status: e.target.value as CalendarItemStatus,
                            })
                          }
                          className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-[#0D1528]"
                        >
                          {STATUSES.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                      </div>
                      <input
                        type="text"
                        required
                        value={editDraft.topic}
                        onChange={(e) => setEditDraft({ ...editDraft, topic: e.target.value })}
                        className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-[#0D1528]"
                      />
                      <input
                        type="text"
                        value={editDraft.hook}
                        onChange={(e) => setEditDraft({ ...editDraft, hook: e.target.value })}
                        placeholder="Hook"
                        className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-[#0D1528]"
                      />
                      <textarea
                        rows={2}
                        value={editDraft.captionBrief}
                        onChange={(e) =>
                          setEditDraft({ ...editDraft, captionBrief: e.target.value })
                        }
                        placeholder="Caption brief"
                        className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-[#0D1528]"
                      />
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setIsEditingItem(false)}
                          className="rounded border border-slate-200 px-2.5 py-1 dark:border-slate-700"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          className="rounded bg-cyan-600 px-3 py-1 font-semibold text-white dark:bg-cyan-500 dark:text-slate-950"
                        >
                          Save
                        </button>
                      </div>
                    </form>
                  ) : (
                    <div className="space-y-2.5 text-xs">
                      <p className="font-medium text-slate-900 dark:text-slate-100">
                        Hook: {inspectedItem.hook}
                      </p>
                      <p className="text-slate-600 dark:text-slate-300">
                        {inspectedItem.captionBrief}
                      </p>
                      <p className="text-cyan-700 dark:text-cyan-300">
                        CTA: {inspectedItem.cta} · Window: {inspectedItem.recommendedTime}
                      </p>
                      <button
                        type="button"
                        onClick={() =>
                          onSendItemToStudio(
                            `${inspectedItem.topic} — Hook idea: ${inspectedItem.hook}. Direction: ${inspectedItem.creativeDirection}`,
                            inspectedItem.platform
                          )
                        }
                        className="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-cyan-600 px-4 py-2 font-semibold text-white hover:bg-cyan-500 dark:bg-cyan-500 dark:text-slate-950"
                      >
                        <span>Generate Full Script &amp; Hooks in Studio</span>
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Campaign Gantt Mode */}
          {viewMode === 'gantt' && (
            <div className="overflow-x-auto rounded-xl border border-slate-200/90 bg-white/85 backdrop-blur-xl p-5 dark:border-slate-800/90 dark:bg-[#0A101F]/85">
              <div className="min-w-[720px] space-y-3">
                <div className="grid grid-cols-[180px_1fr] items-center gap-4 border-b border-slate-200 pb-2 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  <span className="font-medium">Channel & Deliverable</span>
                  <div className="flex justify-between font-mono text-[11px] tabular-nums">
                    {ganttDates.map((d) => (
                      <span key={d}>{d.slice(5)}</span>
                    ))}
                  </div>
                </div>

                {filteredItems.map((item, idx) => {
                  const dateIdx = Math.max(0, ganttDates.indexOf(item.date));
                  const leftPct =
                    ganttDates.length <= 1 ? 0 : (dateIdx / ganttDates.length) * 100;
                  const widthPct = Math.max(12, 100 / Math.max(ganttDates.length, 1));
                  const isDone = item.status === 'Ready' || item.status === 'Published';
                  return (
                    <div
                      key={item.id}
                      className="grid grid-cols-[180px_1fr] items-center gap-4 py-1"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-xs font-medium text-slate-900 dark:text-slate-100">
                          {item.topic}
                        </p>
                        <p className="flex items-center gap-1 truncate text-[11px] text-slate-500 dark:text-slate-400">
                          <PlatformIcon platform={item.platform} size={11} />
                          <span>
                            {item.platform} · {item.format}
                          </span>
                        </p>
                      </div>
                      <div className="relative h-7 rounded-lg bg-slate-100/80 dark:bg-[#060A15]">
                        <motion.button
                          type="button"
                          initial={{ scaleX: 0 }}
                          animate={{ scaleX: 1 }}
                          transition={{ duration: 0.35, delay: Math.min(idx * 0.03, 0.3) }}
                          style={{
                            left: `${Math.min(leftPct, 88)}%`,
                            width: `${widthPct}%`,
                            transformOrigin: 'left',
                          }}
                          onClick={() => {
                            setViewMode('timeline');
                            openInspector(item, false);
                          }}
                          className={`absolute top-1 bottom-1 truncate rounded-md px-2 text-left text-[11px] font-medium transition-opacity hover:opacity-90 ${
                            isDone
                              ? 'bg-cyan-500 text-slate-950'
                              : 'bg-gradient-to-r from-cyan-600/85 to-violet-600/85 text-white'
                          }`}
                          title={`${item.date}: ${item.topic} (${item.status})`}
                        >
                          {item.status}
                        </motion.button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Schedule Table Mode */}
          {viewMode === 'table' && (
            <div className="overflow-x-auto rounded-xl border border-slate-200/90 bg-white/85 backdrop-blur-xl dark:border-slate-800/90 dark:bg-[#0A101F]/85">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500 dark:border-slate-800 dark:bg-[#060A15] dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-3 whitespace-nowrap">Date & Window</th>
                    <th className="px-4 py-3 whitespace-nowrap">Platform & Format</th>
                    <th className="px-4 py-3">Topic, Hook & Direction</th>
                    <th className="px-4 py-3">CTA & Objective</th>
                    <th className="px-4 py-3 whitespace-nowrap">Status & Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {filteredItems.map((item) => (
                    <tr key={item.id} className="align-top hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-4 whitespace-nowrap">
                        <p className="font-mono text-xs font-medium text-slate-900 dark:text-slate-100 tabular-nums">
                          {item.date}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                          {item.dayLabel}
                        </p>
                        <p className="mt-1 text-[11px] text-slate-400 dark:text-slate-500">
                          {item.recommendedTime}
                        </p>
                      </td>
                      <td className="px-4 py-4 whitespace-nowrap">
                        <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                          <PlatformIcon platform={item.platform} size={13} />
                          <span>{item.platform}</span>
                        </p>
                        <p className="mt-0.5 text-xs text-cyan-700 dark:text-cyan-300">
                          {item.format}
                        </p>
                        <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                          {item.contentPillar}
                        </p>
                      </td>
                      <td className="px-4 py-4 min-w-[280px]">
                        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {item.topic}
                        </p>
                        <p className="mt-1 text-xs font-medium text-slate-700 dark:text-slate-300">
                          Hook: {item.hook}
                        </p>
                        <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                          {item.creativeDirection} · {item.captionBrief}
                        </p>
                      </td>
                      <td className="px-4 py-4 min-w-[180px] text-xs">
                        <p className="font-medium text-slate-800 dark:text-slate-200">{item.cta}</p>
                        <p className="mt-1 text-slate-500 dark:text-slate-400">{item.objective}</p>
                      </td>
                      <td className="px-4 py-4 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <select
                            value={item.status}
                            onChange={(e) =>
                              updateItemStatus(item.id, e.target.value as CalendarItemStatus)
                            }
                            aria-label={`Status for ${item.topic}`}
                            className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 focus:border-cyan-500 focus:outline-none dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-200"
                          >
                            {STATUSES.map((s) => (
                              <option key={s} value={s}>
                                {s}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            onClick={() => {
                              setViewMode('timeline');
                              openInspector(item, true);
                            }}
                            aria-label={`Edit ${item.topic}`}
                            className="rounded border border-slate-200 p-1 text-slate-500 hover:text-cyan-600 dark:border-slate-800"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteItem(item.id)}
                            aria-label={`Remove ${item.topic}`}
                            className="rounded border border-slate-200 p-1 text-slate-400 hover:text-rose-500 dark:border-slate-800"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Weekly Themes, Batching, Repurposing */}
          <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
            <div className="rounded-xl border border-slate-200/90 bg-white/85 backdrop-blur-xl p-5 dark:border-slate-800/90 dark:bg-[#0A101F]/85">
              <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Weekly Themes
              </h4>
              <ul className="mt-3 list-disc space-y-1.5 pl-4 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                {activePlan.weeklyThemes.map((t, i) => (
                  <li key={i}>{t}</li>
                ))}
              </ul>
            </div>

            <div className="rounded-xl border border-slate-200/90 bg-white/85 backdrop-blur-xl p-5 dark:border-slate-800/90 dark:bg-[#0A101F]/85">
              <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Batching Workflow
              </h4>
              <ul className="mt-3 list-disc space-y-1.5 pl-4 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                {activePlan.batchingRecommendations.map((b, i) => (
                  <li key={i}>{b}</li>
                ))}
              </ul>
            </div>

            <div className="rounded-xl border border-slate-200/90 bg-white/85 backdrop-blur-xl p-5 dark:border-slate-800/90 dark:bg-[#0A101F]/85">
              <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Repurposing Opportunities
              </h4>
              <ul className="mt-3 list-disc space-y-1.5 pl-4 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                {activePlan.repurposingOpportunities.map((r, i) => (
                  <li key={i}>{r}</li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}

      {!isGenerating && !activePlan && (
        <div className="mt-8 rounded-xl border border-slate-200/90 bg-white/85 backdrop-blur-xl p-10 text-center dark:border-slate-800/90 dark:bg-[#0A101F]/85">
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            No campaigns scheduled. Create your first campaign.
          </h3>
          <p className="mx-auto mt-2 max-w-md text-sm text-slate-500 dark:text-slate-400">
            Complete the campaign steps above and select Generate Campaign Plan to build your timeline, milestones, and Gantt schedule.
          </p>
        </div>
      )}
    </div>
  );
};
