import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AiSelectionConfig,
  AnalysisMode,
  AnalyticsLabWorkspaceState,
  AnalyticsReport,
  BrandProfile,
  CalendarPlan,
  ChatSession,
  PlatformCompetitorRecord,
  PostDeepDiveRecord,
  ProviderSummary,
  SaveStatus,
  SocialPlatform,
  StudioDraftRecord,
  VisualAuditRecord,
  WorkspaceTab,
} from './types/bloom';
import {
  BRANDLESS_SCOPE_ID,
  createBlankBrand,
  createInitialSession,
  duplicateBrandProfile,
  loadActiveBrandId,
  loadActiveSessionId,
  loadAiConfig,
  loadAllAnalyticsLabPrefs,
  loadAnalyticsReports,
  loadBrands,
  loadBrandScopes,
  loadCalendars,
  loadCompetitorIntel,
  loadPostAnalyses,
  loadSessions,
  loadStudioDrafts,
  loadTheme,
  loadVisualAudits,
  normalizeBrand,
  saveActiveBrandId,
  saveActiveSessionId,
  saveAiConfig,
  saveAllAnalyticsLabPrefs,
  saveAnalyticsReports,
  saveBrands,
  saveBrandScopes,
  saveCalendars,
  saveCompetitorIntel,
  savePostAnalyses,
  saveSessions,
  saveStudioDrafts,
  saveTheme,
  saveVisualAudits,
  StoredAnalysisScope,
} from './utils/storage';
import { computePlatformStats } from './utils/platformIntel';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { InteractiveBackdrop } from './components/InteractiveBackdrop';
import { HomeView } from './components/HomeView';
import { CoPilotView, PendingCoPilotLaunch } from './components/CoPilotView';
import { PlatformWorkspaceView } from './components/PlatformWorkspaceView';
import { VisualAuditView } from './components/VisualAuditView';
import { ContentStudioView } from './components/ContentStudioView';
import { CalendarView } from './components/CalendarView';
import { AnalyticsView } from './components/AnalyticsView';
import { BrandKitView, BrandWorkspaceCounts } from './components/BrandKitView';
import { BloomCoreState } from './components/BloomCore';
import { AiProvidersModal } from './components/AiProvidersModal';
import { ModuleErrorBoundary } from './components/ModuleErrorBoundary';
import { safeFetchJson } from './utils/safeApi';

export default function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => loadTheme());
  const [brands, setBrands] = useState<BrandProfile[]>(() => loadBrands());
  const [activeBrandId, setActiveBrandId] = useState<string>(() =>
    loadActiveBrandId(loadBrands())
  );

  const initialScopeId = useMemo(() => {
    const initialBrands = loadBrands();
    const initialId = loadActiveBrandId(initialBrands);
    return initialId || BRANDLESS_SCOPE_ID;
  }, []);

  const [sessions, setSessions] = useState<ChatSession[]>(() => {
    const initialBrands = loadBrands();
    const initialId = loadActiveBrandId(initialBrands);
    const initialBrand = initialId ? initialBrands.find((b) => b.id === initialId) : undefined;
    return loadSessions(initialId || BRANDLESS_SCOPE_ID, initialBrand?.name);
  });

  const [activeSessionId, setActiveSessionId] = useState<string>(() => {
    const initialBrands = loadBrands();
    const initialId = loadActiveBrandId(initialBrands);
    const initialBrand = initialId ? initialBrands.find((b) => b.id === initialId) : undefined;
    const scopeKey = initialId || BRANDLESS_SCOPE_ID;
    const allSess = loadSessions(scopeKey, initialBrand?.name);
    const scoped = allSess.filter((s) => s.brandId === scopeKey);
    return loadActiveSessionId(scoped.length > 0 ? scoped : allSess);
  });

  const [calendars, setCalendars] = useState<CalendarPlan[]>(() =>
    loadCalendars(initialScopeId)
  );
  const [analyticsReports, setAnalyticsReports] = useState<AnalyticsReport[]>(() =>
    loadAnalyticsReports(initialScopeId)
  );
  const [studioDrafts, setStudioDrafts] = useState<StudioDraftRecord[]>(() =>
    loadStudioDrafts(initialScopeId)
  );
  const [postAnalyses, setPostAnalyses] = useState<PostDeepDiveRecord[]>(() =>
    loadPostAnalyses(initialScopeId)
  );
  const [competitorIntel, setCompetitorIntel] = useState<PlatformCompetitorRecord[]>(() =>
    loadCompetitorIntel(initialScopeId)
  );
  const [visualAudits, setVisualAudits] = useState<VisualAuditRecord[]>(() =>
    loadVisualAudits(initialScopeId)
  );
  const [brandScopes, setBrandScopes] = useState<Record<string, StoredAnalysisScope>>(() =>
    loadBrandScopes(initialScopeId)
  );
  const [analyticsLabPrefs, setAnalyticsLabPrefs] = useState<
    Record<string, AnalyticsLabWorkspaceState>
  >(() => loadAllAnalyticsLabPrefs());

  const [aiConfig, setAiConfig] = useState<AiSelectionConfig>(() => loadAiConfig());
  const [providers, setProviders] = useState<ProviderSummary[]>([]);
  const [providersModalOpen, setProvidersModalOpen] = useState(false);

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('home');
  const [mobileOpen, setMobileOpen] = useState(false);
  const [coreState, setCoreState] = useState<BloomCoreState>('idle');
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('saved');
  const saveTimerRef = useRef<number | null>(null);

  const [pendingLaunch, setPendingLaunch] = useState<PendingCoPilotLaunch | null>(null);
  const [studioPrefill, setStudioPrefill] = useState<{
    topic: string;
    platform: SocialPlatform | null;
  }>({ topic: '', platform: null });
  const [calendarPrefill, setCalendarPrefill] = useState<string>('');

  const refreshProviders = useCallback(async (): Promise<boolean> => {
    try {
      const data = await safeFetchJson<{ providers?: ProviderSummary[] }>(
        '/api/bloom/providers',
        undefined,
        'Failed to load AI providers.'
      );
      if (Array.isArray(data.providers)) {
        const list = data.providers;
        setProviders(list);

        setAiConfig((prev) => {
          const matched = list.find((p) => p.id === prev.providerId);
          const isMatchedUsable =
            Boolean(matched) &&
            matched!.status !== 'unavailable' &&
            (!matched!.requiresKey || matched!.keyConfigured);

          if (!isMatchedUsable) {
            const firstReady =
              list.find(
                (p) =>
                  p.id === 'gemini_default' && p.status === 'connected'
              ) ||
              list.find(
                (p) =>
                  p.status === 'connected' && (!p.requiresKey || p.keyConfigured)
              );
            if (firstReady) {
              return {
                ...prev,
                providerId: firstReady.id,
                modelId: firstReady.defaultModelId || firstReady.models[0]?.id || prev.modelId,
              };
            }
          } else if (
            matched &&
            !matched.allowCustomModelId &&
            matched.models.length > 0 &&
            !matched.models.some((m) => m.id === prev.modelId)
          ) {
            return {
              ...prev,
              modelId: matched.defaultModelId || matched.models[0].id,
            };
          }

          return prev;
        });
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    let retryTimer: number | null = null;
    refreshProviders().then((ok) => {
      if (!ok && !cancelled) {
        retryTimer = window.setTimeout(() => {
          if (!cancelled) refreshProviders();
        }, 2000);
      }
    });
    return () => {
      cancelled = true;
      if (retryTimer !== null) window.clearTimeout(retryTimer);
    };
  }, [refreshProviders]);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    saveTheme(theme);
  }, [theme]);

  useEffect(() => {
    saveBrands(brands);
  }, [brands]);

  useEffect(() => {
    saveActiveBrandId(activeBrandId);
  }, [activeBrandId]);

  useEffect(() => {
    setSaveStatus('saving');
    const res = saveSessions(sessions);
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
    }
    saveTimerRef.current = window.setTimeout(() => {
      setSaveStatus(res.ok ? 'saved' : 'error');
    }, 180);
    return () => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
    };
  }, [sessions]);

  useEffect(() => {
    saveActiveSessionId(activeSessionId);
  }, [activeSessionId]);

  useEffect(() => {
    saveCalendars(calendars);
  }, [calendars]);

  useEffect(() => {
    saveAnalyticsReports(analyticsReports);
  }, [analyticsReports]);

  useEffect(() => {
    saveStudioDrafts(studioDrafts);
  }, [studioDrafts]);

  useEffect(() => {
    savePostAnalyses(postAnalyses);
  }, [postAnalyses]);

  useEffect(() => {
    saveCompetitorIntel(competitorIntel);
  }, [competitorIntel]);

  useEffect(() => {
    saveVisualAudits(visualAudits);
  }, [visualAudits]);

  useEffect(() => {
    saveAiConfig(aiConfig);
  }, [aiConfig]);

  useEffect(() => {
    saveBrandScopes(brandScopes);
  }, [brandScopes]);

  useEffect(() => {
    saveAllAnalyticsLabPrefs(analyticsLabPrefs);
  }, [analyticsLabPrefs]);

  // Active brand is strictly optional (null when working without a brand)
  const activeBrand = useMemo(
    () => (activeBrandId ? brands.find((b) => b.id === activeBrandId) || null : null),
    [brands, activeBrandId]
  );

  const effectiveScopeId = activeBrand ? activeBrand.id : BRANDLESS_SCOPE_ID;
  const activeBrandNameSafe = activeBrand?.name || undefined;
  const activeBrandDefaultPlatform: SocialPlatform =
    activeBrand?.preferredPlatforms?.[0] || 'Instagram';

  // Per-scope Platform Intelligence settings (isolated from Content Studio, Co-Pilot, etc.)
  const currentBrandScope: StoredAnalysisScope = useMemo(() => {
    const existing = brandScopes[effectiveScopeId];
    if (existing) return existing;
    return {
      mode: 'cross',
      focusedPlatform: activeBrandDefaultPlatform,
      comparisonPlatforms:
        activeBrand?.preferredPlatforms && activeBrand.preferredPlatforms.length >= 2
          ? activeBrand.preferredPlatforms.slice(0, 3)
          : ['Instagram', 'TikTok'],
    };
  }, [brandScopes, effectiveScopeId, activeBrandDefaultPlatform, activeBrand?.preferredPlatforms]);

  const platformIntelMode = currentBrandScope.mode;
  const focusedPlatform = currentBrandScope.focusedPlatform;
  const comparisonPlatforms: SocialPlatform[] =
    currentBrandScope.comparisonPlatforms && currentBrandScope.comparisonPlatforms.length >= 2
      ? currentBrandScope.comparisonPlatforms
      : (['Instagram', 'TikTok'] as SocialPlatform[]);

  const setPlatformIntelMode = useCallback(
    (mode: AnalysisMode) => {
      setBrandScopes((prev) => ({
        ...prev,
        [effectiveScopeId]: {
          ...prev[effectiveScopeId],
          mode,
          focusedPlatform:
            prev[effectiveScopeId]?.focusedPlatform || activeBrandDefaultPlatform,
        },
      }));
    },
    [effectiveScopeId, activeBrandDefaultPlatform]
  );

  const setFocusedPlatform = useCallback(
    (platform: SocialPlatform) => {
      setBrandScopes((prev) => ({
        ...prev,
        [effectiveScopeId]: {
          ...prev[effectiveScopeId],
          mode: prev[effectiveScopeId]?.mode || 'individual',
          focusedPlatform: platform,
        },
      }));
    },
    [effectiveScopeId]
  );

  const setComparisonPlatforms = useCallback(
    (nextPlatforms: SocialPlatform[]) => {
      setBrandScopes((prev) => ({
        ...prev,
        [effectiveScopeId]: {
          mode: prev[effectiveScopeId]?.mode || 'cross',
          focusedPlatform:
            prev[effectiveScopeId]?.focusedPlatform || activeBrandDefaultPlatform,
          comparisonPlatforms: nextPlatforms,
        },
      }));
    },
    [effectiveScopeId, activeBrandDefaultPlatform]
  );

  // Strictly Scope-Isolated Workspace Collections (works for created brands AND brandless scope)
  const scopedSessions = useMemo(
    () => sessions.filter((s) => s.brandId === effectiveScopeId),
    [sessions, effectiveScopeId]
  );

  const scopedCalendars = useMemo(
    () => calendars.filter((c) => c.brandId === effectiveScopeId),
    [calendars, effectiveScopeId]
  );

  const scopedReports = useMemo(
    () => analyticsReports.filter((r) => r.brandId === effectiveScopeId),
    [analyticsReports, effectiveScopeId]
  );

  const scopedDrafts = useMemo(
    () => studioDrafts.filter((d) => d.brandId === effectiveScopeId),
    [studioDrafts, effectiveScopeId]
  );

  const scopedPostAnalyses = useMemo(
    () => postAnalyses.filter((r) => r.brandId === effectiveScopeId),
    [postAnalyses, effectiveScopeId]
  );

  const scopedCompetitorIntel = useMemo(
    () => competitorIntel.filter((r) => r.brandId === effectiveScopeId),
    [competitorIntel, effectiveScopeId]
  );

  const scopedVisualAudits = useMemo(
    () => visualAudits.filter((v) => v.brandId === effectiveScopeId),
    [visualAudits, effectiveScopeId]
  );

  // Guarantee the active scope always has at least one session
  useEffect(() => {
    if (scopedSessions.length === 0) {
      const fresh = createInitialSession(effectiveScopeId, activeBrandNameSafe);
      setSessions((prev) => [fresh, ...prev]);
      setActiveSessionId(fresh.id);
    } else if (!scopedSessions.some((s) => s.id === activeSessionId)) {
      setActiveSessionId(scopedSessions[0].id);
    }
  }, [effectiveScopeId, activeBrandNameSafe, scopedSessions, activeSessionId]);

  const activeSession = useMemo(() => {
    return (
      scopedSessions.find((s) => s.id === activeSessionId) ||
      scopedSessions[0] ||
      createInitialSession(effectiveScopeId, activeBrandNameSafe)
    );
  }, [scopedSessions, activeSessionId, effectiveScopeId, activeBrandNameSafe]);

  // Summary counts per brand for Brand Workspace cards
  const brandStats = useMemo(() => {
    const map: Record<string, BrandWorkspaceCounts> = {};
    for (const b of brands) {
      map[b.id] = {
        sessions: sessions.filter((s) => s.brandId === b.id).length,
        reports: analyticsReports.filter((r) => r.brandId === b.id).length,
        calendars: calendars.filter((c) => c.brandId === b.id).length,
        studioDrafts: studioDrafts.filter((d) => d.brandId === b.id).length,
        postAudits: postAnalyses.filter((p) => p.brandId === b.id).length,
        competitorIntel: competitorIntel.filter((c) => c.brandId === b.id).length,
      };
    }
    return map;
  }, [brands, sessions, analyticsReports, calendars, studioDrafts, postAnalyses, competitorIntel]);

  const activeProviderSummary = useMemo(
    () => providers.find((p) => p.id === aiConfig.providerId) || providers[0],
    [providers, aiConfig.providerId]
  );

  const isUsingLocalRuleFallback =
    activeProviderSummary?.id === 'gemini_default' &&
    activeProviderSummary?.status === 'unavailable';

  const activeModelLabel = useMemo(() => {
    if (isUsingLocalRuleFallback) return 'Local Rule Nodes · Active';
    if (!activeProviderSummary) return `Default Gemini · ${aiConfig.modelId}`;
    const m = activeProviderSummary.models.find((x) => x.id === aiConfig.modelId);
    return `${activeProviderSummary.name} · ${m?.name || aiConfig.modelId}`;
  }, [activeProviderSummary, aiConfig.modelId, isUsingLocalRuleFallback]);

  const formatAnalyticsSummaryForScope = useCallback(
    (
      scopeId: string,
      labelName: string,
      mode: AnalysisMode,
      platform: SocialPlatform
    ): string => {
      const rep = analyticsReports.find((r) => r.brandId === scopeId);
      if (!rep) return '';
      if (mode === 'individual') {
        const stats = computePlatformStats(rep.rows, platform);
        if (stats.totalPosts === 0) {
          return `Dataset ${rep.fileName} loaded for ${labelName}, but contains 0 rows for ${platform}.`;
        }
        return `${platform}-only metrics for ${labelName} from ${rep.fileName}: ${stats.totalPosts} posts, ${stats.totalViews} views, ${stats.avgEngagementRate}% avg engagement, ${stats.totalSaves} saves, ${stats.totalShares} shares, Best post: ${stats.bestPost?.title || '-'}`;
      }
      return `Report for ${labelName}: ${rep.fileName} (${rep.summary.totalPosts} posts, ${rep.summary.totalViews} total views, ${rep.summary.avgEngagementRate}% avg engagement, Top Format: ${rep.summary.topFormat}, Best Post: ${rep.summary.bestPostTitle}, Weakest Post: ${rep.summary.weakPostTitle})`;
    },
    [analyticsReports]
  );

  const latestAnalyticsContext = useMemo(
    () =>
      formatAnalyticsSummaryForScope(
        effectiveScopeId,
        activeBrand ? activeBrand.name : 'Current Workspace',
        'cross',
        activeBrandDefaultPlatform
      ),
    [formatAnalyticsSummaryForScope, effectiveScopeId, activeBrand, activeBrandDefaultPlatform]
  );

  const switchBrandContext = useCallback((nextId: string) => {
    setActiveBrandId(nextId);
    setPendingLaunch(null);
    setStudioPrefill({ topic: '', platform: null });
    setCalendarPrefill('');
  }, []);

  const handleNewSession = () => {
    const fresh = createInitialSession(effectiveScopeId, activeBrandNameSafe, {
      modelLabel: activeModelLabel,
    });
    setSessions((prev) => [fresh, ...prev]);
    setActiveSessionId(fresh.id);
    setActiveTab('copilot');
  };

  const handleLaunchCommand = (
    prompt: string,
    opts: {
      postCards: boolean;
      grounding: boolean;
      platforms: SocialPlatform[];
      targetTab?: WorkspaceTab | 'auto';
    }
  ) => {
    const target = opts.targetTab && opts.targetTab !== 'auto' ? opts.targetTab : 'copilot';
    if (target === 'studio') {
      setStudioPrefill({
        topic: prompt,
        platform: opts.platforms.length === 1 ? opts.platforms[0] : null,
      });
      setActiveTab('studio');
      return;
    }
    if (target === 'calendar') {
      setCalendarPrefill(prompt);
      setActiveTab('calendar');
      return;
    }
    if (target === 'platforms' || target === 'analytics' || target === 'visual' || target === 'brand') {
      if (target === 'platforms' && opts.platforms.length === 1) {
        setFocusedPlatform(opts.platforms[0]);
        setPlatformIntelMode('individual');
      }
      setActiveTab(target);
      return;
    }

    const fresh = createInitialSession(effectiveScopeId, activeBrandNameSafe, {
      modelLabel: activeModelLabel,
      platforms: opts.platforms,
    });
    setSessions((prev) => [fresh, ...prev]);
    setActiveSessionId(fresh.id);
    setPendingLaunch({
      prompt,
      postCards: opts.postCards,
      grounding: opts.grounding,
      platforms: opts.platforms,
      nonce: Date.now(),
    });
    setActiveTab('copilot');
  };

  const handleRenameSession = (id: string, title: string) => {
    const clean = title.trim();
    if (!clean) return;
    setSessions((prev) =>
      prev.map((s) =>
        s.id === id ? { ...s, title: clean, updatedAt: new Date().toISOString() } : s
      )
    );
  };

  const handleDeleteSession = (id: string) => {
    setSessions((prev) => {
      const remainingAll = prev.filter((s) => s.id !== id);
      const remainingForScope = remainingAll.filter((s) => s.brandId === effectiveScopeId);
      if (remainingForScope.length === 0) {
        const fresh = createInitialSession(effectiveScopeId, activeBrandNameSafe);
        setActiveSessionId(fresh.id);
        return [fresh, ...remainingAll];
      }
      if (activeSessionId === id) {
        setActiveSessionId(remainingForScope[0].id);
      }
      return remainingAll;
    });
  };

  const handleUpdateSession = (updated: ChatSession) => {
    setSessions((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
  };

  const handleSaveBrand = (updated: BrandProfile) => {
    setBrands((prev) => prev.map((b) => (b.id === updated.id ? updated : b)));
  };

  const handleCreateBrand = (
    name: string,
    industry: string,
    initialFields?: Partial<BrandProfile>
  ) => {
    const base = createBlankBrand(name, industry);
    const newBrand = initialFields
      ? normalizeBrand({
          ...base,
          ...initialFields,
          id: base.id,
          name: initialFields.name?.trim() || base.name,
          industry: initialFields.industry?.trim() || base.industry,
          updatedAt: new Date().toISOString(),
        })
      : base;
    const freshSession = createInitialSession(newBrand.id, newBrand.name);
    setBrands((prev) => [...prev, newBrand]);
    setSessions((prev) => [freshSession, ...prev]);
    setActiveSessionId(freshSession.id);
    switchBrandContext(newBrand.id);
  };

  const handleDuplicateBrand = (sourceId: string) => {
    const source = brands.find((b) => b.id === sourceId);
    if (!source) return;
    const dup = duplicateBrandProfile(
      source,
      brands.map((b) => b.name)
    );
    const freshSession = createInitialSession(dup.id, dup.name);
    setBrands((prev) => [...prev, dup]);
    setSessions((prev) => [freshSession, ...prev]);
    setActiveSessionId(freshSession.id);
    switchBrandContext(dup.id);
  };

  const handleDeleteBrand = (id: string) => {
    const remaining = brands.filter((b) => b.id !== id);
    setBrands(remaining);
    // Cleanly cascade-remove only data belonging to the deleted brand
    setSessions((prev) => prev.filter((s) => s.brandId !== id));
    setCalendars((prev) => prev.filter((c) => c.brandId !== id));
    setAnalyticsReports((prev) => prev.filter((r) => r.brandId !== id));
    setStudioDrafts((prev) => prev.filter((d) => d.brandId !== id));
    setPostAnalyses((prev) => prev.filter((p) => p.brandId !== id));
    setCompetitorIntel((prev) => prev.filter((c) => c.brandId !== id));
    setVisualAudits((prev) => prev.filter((v) => v.brandId !== id));
    setBrandScopes((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    setAnalyticsLabPrefs((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    if (remaining.length === 0) {
      switchBrandContext('');
    } else if (activeBrandId === id) {
      switchBrandContext(remaining[0].id);
    }
  };

  const handleSendToStudio = (topic: string, platform: SocialPlatform) => {
    setStudioPrefill({ topic, platform });
    setActiveTab('studio');
  };

  const handleSendToCalendar = (focus: string) => {
    setCalendarPrefill(focus);
    setActiveTab('calendar');
  };

  const handleOpenPlatformIntelligence = (platform?: SocialPlatform) => {
    if (platform) {
      setFocusedPlatform(platform);
      setPlatformIntelMode('individual');
    }
    setActiveTab('platforms');
  };

  return (
    <div className="relative flex h-dvh overflow-hidden text-slate-900 dark:text-slate-100">
      <InteractiveBackdrop theme={theme} />

      <div className="relative z-10 flex h-full w-full overflow-hidden">
        <Sidebar
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          brands={brands}
          activeBrandId={activeBrand?.id || ''}
          onSelectBrand={switchBrandContext}
          sessions={scopedSessions}
          activeSessionId={activeSession.id}
          onSelectSession={setActiveSessionId}
          onNewSession={handleNewSession}
          onRenameSession={handleRenameSession}
          onDeleteSession={handleDeleteSession}
          saveStatus={saveStatus}
          mobileOpen={mobileOpen}
          onCloseMobile={() => setMobileOpen(false)}
          coreState={coreState}
        />

        <div className="flex min-w-0 flex-1 flex-col">
          <TopBar
            activeTab={activeTab}
            brandName={activeBrand?.name || null}
            theme={theme}
            aiModelLabel={activeModelLabel}
            aiStatus={
              isUsingLocalRuleFallback
                ? 'local_fallback'
                : activeProviderSummary?.status || 'connected'
            }
            onOpenProviders={() => {
              refreshProviders();
              setProvidersModalOpen(true);
            }}
            onToggleTheme={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
            onNewSession={handleNewSession}
            onOpenMobileMenu={() => setMobileOpen(true)}
          />

          <main className="min-h-0 flex-1 overflow-y-auto">
            <AnimatePresence mode="wait">
              <motion.div
                key={`${activeTab}-${effectiveScopeId}`}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                className="h-full"
              >
                <ModuleErrorBoundary moduleName={`Workspace (${activeTab})`}>
                  {activeTab === 'home' && (
                    <HomeView
                      key={effectiveScopeId}
                      brand={activeBrand}
                      sessions={scopedSessions}
                      calendars={scopedCalendars}
                      reports={scopedReports}
                      studioDrafts={scopedDrafts}
                      visualAudits={scopedVisualAudits}
                      onNavigateTab={setActiveTab}
                      onSelectSession={setActiveSessionId}
                      onOpenProviders={() => {
                        refreshProviders();
                        setProvidersModalOpen(true);
                      }}
                      onLaunchCommand={handleLaunchCommand}
                    />
                  )}

                  {activeTab === 'copilot' && (
                    <CoPilotView
                      key={effectiveScopeId}
                      session={activeSession}
                      brand={activeBrand}
                      scopeId={effectiveScopeId}
                      allBrands={brands}
                      getBrandAnalyticsContext={(b) =>
                        formatAnalyticsSummaryForScope(
                          b.id,
                          b.name,
                          'cross',
                          b.preferredPlatforms?.[0] || 'Instagram'
                        )
                      }
                      analyticsContext={latestAnalyticsContext}
                      aiConfig={aiConfig}
                      providers={providers}
                      onUpdateAiConfig={setAiConfig}
                      onOpenProviders={() => {
                        refreshProviders();
                        setProvidersModalOpen(true);
                      }}
                      pendingLaunch={pendingLaunch}
                      onConsumePendingLaunch={() => setPendingLaunch(null)}
                      onCoreStateChange={setCoreState}
                      onUpdateSession={handleUpdateSession}
                      onSendToStudio={handleSendToStudio}
                      onSendToCalendar={handleSendToCalendar}
                    />
                  )}

                  {activeTab === 'platforms' && (
                    <PlatformWorkspaceView
                      key={effectiveScopeId}
                      brand={activeBrand}
                      scopeId={effectiveScopeId}
                      aiConfig={aiConfig}
                      onUpdateAiConfig={setAiConfig}
                      onOpenProviders={() => {
                        refreshProviders();
                        setProvidersModalOpen(true);
                      }}
                      mode={platformIntelMode}
                      onChangeMode={setPlatformIntelMode}
                      focusedPlatform={focusedPlatform}
                      onChangeFocusedPlatform={setFocusedPlatform}
                      comparisonPlatforms={comparisonPlatforms}
                      onChangeComparisonPlatforms={setComparisonPlatforms}
                      reports={scopedReports}
                      onAddReport={(rep) =>
                        setAnalyticsReports((prev) => [{ ...rep, brandId: effectiveScopeId }, ...prev])
                      }
                      postAnalyses={scopedPostAnalyses}
                      onAddPostAnalysis={(rec) =>
                        setPostAnalyses((prev) => [{ ...rec, brandId: effectiveScopeId }, ...prev])
                      }
                      onDeletePostAnalysis={(id) =>
                        setPostAnalyses((prev) => prev.filter((r) => r.id !== id))
                      }
                      competitorIntel={scopedCompetitorIntel}
                      onAddCompetitorIntel={(rec) =>
                        setCompetitorIntel((prev) => [{ ...rec, brandId: effectiveScopeId }, ...prev])
                      }
                      onDeleteCompetitorIntel={(id) =>
                        setCompetitorIntel((prev) => prev.filter((r) => r.id !== id))
                      }
                      onOpenPlatformCoPilot={(platform, mode, platforms) => {
                        const fresh = createInitialSession(effectiveScopeId, activeBrandNameSafe, {
                          modelLabel: activeModelLabel,
                          analysisMode: mode,
                          platforms: mode === 'individual' ? [platform] : platforms,
                        });
                        setSessions((prev) => [fresh, ...prev]);
                        setActiveSessionId(fresh.id);
                        setActiveTab('copilot');
                      }}
                      onOpenPlatformStudio={(platform, topic) => {
                        setStudioPrefill({ topic: topic || '', platform });
                        setActiveTab('studio');
                      }}
                    />
                  )}

                  {activeTab === 'visual' && (
                    <VisualAuditView
                      key={effectiveScopeId}
                      brand={activeBrand}
                      scopeId={effectiveScopeId}
                      aiConfig={aiConfig}
                      onUpdateAiConfig={setAiConfig}
                      onOpenProviders={() => {
                        refreshProviders();
                        setProvidersModalOpen(true);
                      }}
                      audits={scopedVisualAudits}
                      onSaveAudit={(rec) =>
                        setVisualAudits((prev) => [{ ...rec, brandId: effectiveScopeId }, ...prev])
                      }
                      onDeleteAudit={(id) =>
                        setVisualAudits((prev) => prev.filter((v) => v.id !== id))
                      }
                      onSendToStudio={handleSendToStudio}
                    />
                  )}

                  {activeTab === 'studio' && (
                    <ContentStudioView
                      key={effectiveScopeId}
                      brand={activeBrand}
                      scopeId={effectiveScopeId}
                      aiConfig={aiConfig}
                      onUpdateAiConfig={setAiConfig}
                      onOpenProviders={() => {
                        refreshProviders();
                        setProvidersModalOpen(true);
                      }}
                      analyticsContext={latestAnalyticsContext}
                      savedDrafts={scopedDrafts}
                      onSaveDraft={(draft) =>
                        setStudioDrafts((prev) => [{ ...draft, brandId: effectiveScopeId }, ...prev])
                      }
                      onUpdateDraft={(draft) =>
                        setStudioDrafts((prev) =>
                          prev.map((d) => (d.id === draft.id ? { ...draft, brandId: effectiveScopeId } : d))
                        )
                      }
                      onDeleteDraft={(id) =>
                        setStudioDrafts((prev) => prev.filter((d) => d.id !== id))
                      }
                      prefillTopic={studioPrefill.topic}
                      prefillPlatform={studioPrefill.platform}
                      onSendToCalendar={handleSendToCalendar}
                    />
                  )}

                  {activeTab === 'calendar' && (
                    <CalendarView
                      key={effectiveScopeId}
                      brand={activeBrand}
                      scopeId={effectiveScopeId}
                      aiConfig={aiConfig}
                      onUpdateAiConfig={setAiConfig}
                      onOpenProviders={() => {
                        refreshProviders();
                        setProvidersModalOpen(true);
                      }}
                      calendars={scopedCalendars}
                      reports={scopedReports}
                      prefillFocus={calendarPrefill}
                      onAddCalendar={(plan) =>
                        setCalendars((prev) => [{ ...plan, brandId: effectiveScopeId }, ...prev])
                      }
                      onUpdateCalendar={(plan) =>
                        setCalendars((prev) => prev.map((c) => (c.id === plan.id ? plan : c)))
                      }
                      onDeleteCalendar={(id) =>
                        setCalendars((prev) => prev.filter((c) => c.id !== id))
                      }
                      onSendItemToStudio={handleSendToStudio}
                    />
                  )}

                  {activeTab === 'analytics' && (
                    <AnalyticsView
                      key={effectiveScopeId}
                      brand={activeBrand}
                      scopeId={effectiveScopeId}
                      aiConfig={aiConfig}
                      onUpdateAiConfig={setAiConfig}
                      onOpenProviders={() => {
                        refreshProviders();
                        setProvidersModalOpen(true);
                      }}
                      reports={scopedReports}
                      labState={analyticsLabPrefs[effectiveScopeId]}
                      onUpdateLabState={(next) =>
                        setAnalyticsLabPrefs((prev) => ({
                          ...prev,
                          [effectiveScopeId]: next,
                        }))
                      }
                      onAddReport={(rep) =>
                        setAnalyticsReports((prev) => [{ ...rep, brandId: effectiveScopeId }, ...prev])
                      }
                      onUpdateReport={(rep) =>
                        setAnalyticsReports((prev) =>
                          prev.map((r) => (r.id === rep.id ? { ...rep, brandId: effectiveScopeId } : r))
                        )
                      }
                      onDeleteReport={(id) =>
                        setAnalyticsReports((prev) => prev.filter((r) => r.id !== id))
                      }
                      onInspectPlatform={handleOpenPlatformIntelligence}
                    />
                  )}

                  {activeTab === 'brand' && (
                    <BrandKitView
                      brands={brands}
                      activeBrand={activeBrand}
                      brandStats={brandStats}
                      onSaveBrand={handleSaveBrand}
                      onCreateBrand={handleCreateBrand}
                      onDuplicateBrand={handleDuplicateBrand}
                      onDeleteBrand={handleDeleteBrand}
                      onSelectBrand={switchBrandContext}
                      onClearActiveBrand={() => switchBrandContext('')}
                    />
                  )}
                </ModuleErrorBoundary>
              </motion.div>
            </AnimatePresence>
          </main>
        </div>
      </div>

      <AiProvidersModal
        open={providersModalOpen}
        onClose={() => setProvidersModalOpen(false)}
        providers={providers}
        aiConfig={aiConfig}
        onUpdateConfig={setAiConfig}
        onRefreshProviders={async () => {
          await refreshProviders();
        }}
      />
    </div>
  );
}
