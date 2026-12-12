import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertCircle,
  BarChart3,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Compass,
  Eye,
  Globe,
  Layers,
  MessageSquare,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { BrandProfile, ChatSession, SaveStatus, WorkspaceTab } from '../types/bloom';
import { BloomCore, BloomCoreState } from './BloomCore';

interface SidebarProps {
  activeTab: WorkspaceTab;
  onSelectTab: (tab: WorkspaceTab) => void;
  brands: BrandProfile[];
  activeBrandId: string;
  onSelectBrand: (id: string) => void;
  sessions: ChatSession[];
  activeSessionId: string;
  onSelectSession: (id: string) => void;
  onNewSession: () => void;
  onRenameSession: (id: string, title: string) => void;
  onDeleteSession: (id: string) => void;
  saveStatus?: SaveStatus;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  coreState?: BloomCoreState;
}

const NAV_GROUPS: {
  label: string;
  items: { id: WorkspaceTab; label: string; icon: React.ComponentType<{ className?: string }> }[];
}[] = [
  {
    label: 'Intelligence',
    items: [
      { id: 'home', label: 'Command Home', icon: Compass },
      { id: 'copilot', label: 'AI Co-Pilot', icon: MessageSquare },
      { id: 'platforms', label: 'Platform Intelligence', icon: Globe },
      { id: 'analytics', label: 'Analytics Lab', icon: BarChart3 },
    ],
  },
  {
    label: 'Creative & Planning',
    items: [
      { id: 'studio', label: 'Content Studio', icon: Sparkles },
      { id: 'visual', label: 'Visual Audit', icon: Eye },
      { id: 'calendar', label: 'Campaign Plan', icon: CalendarDays },
    ],
  },
  {
    label: 'Identity',
    items: [{ id: 'brand', label: 'Brand Workspace', icon: Layers }],
  },
];

function formatShortTimestamp(iso?: string): string {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  } catch {
    return '';
  }
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  onSelectTab,
  brands,
  activeBrandId,
  onSelectBrand,
  sessions,
  activeSessionId,
  onSelectSession,
  onNewSession,
  onRenameSession,
  onDeleteSession,
  saveStatus = 'saved',
  mobileOpen,
  onCloseMobile,
  coreState = 'idle',
}) => {
  const [collapsed, setCollapsed] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const filteredSessions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return sessions;
    return sessions.filter((s) => {
      if (s.title.toLowerCase().includes(q)) return true;
      if (s.modelLabel?.toLowerCase().includes(q)) return true;
      if (s.platforms?.some((p) => p.toLowerCase().includes(q))) return true;
      return s.messages.some((m) => m.content.toLowerCase().includes(q));
    });
  }, [sessions, searchQuery]);

  const startRename = (session: ChatSession) => {
    setConfirmDeleteId(null);
    setEditingSessionId(session.id);
    setEditingTitle(session.title);
  };

  const commitRename = (id: string) => {
    const trimmed = editingTitle.trim();
    if (trimmed) {
      onRenameSession(id, trimmed);
    }
    setEditingSessionId(null);
    setEditingTitle('');
  };

  const renderContent = (isMobileDrawer: boolean) => {
    const isCompact = collapsed && !isMobileDrawer;

    return (
      <aside
        className={`flex h-full flex-col border-r border-slate-200/80 bg-white/85 backdrop-blur-xl transition-[width] duration-200 dark:border-slate-800/80 dark:bg-[#080D1A]/85 ${
          isCompact ? 'w-[74px]' : 'w-[272px]'
        }`}
      >
        {/* Brand Wordmark & Collapse Control */}
        <div
          className={`flex h-14 shrink-0 items-center border-b border-slate-200/80 dark:border-slate-800/80 ${
            isCompact ? 'justify-center px-2' : 'justify-between px-4'
          }`}
        >
          <button
            type="button"
            onClick={() => {
              onSelectTab('home');
              onCloseMobile();
            }}
            className="flex items-center gap-2.5 text-left focus:outline-none"
            title="Bloom Command Home"
          >
            <BloomCore state={coreState} size="xs" />
            {!isCompact && (
              <span className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap">
                Bloom
              </span>
            )}
          </button>

          {!isMobileDrawer && (
            <button
              type="button"
              onClick={() => setCollapsed((c) => !c)}
              aria-label={isCompact ? 'Expand sidebar' : 'Collapse sidebar'}
              title={isCompact ? 'Expand navigation' : 'Collapse navigation'}
              className={`hidden lg:flex h-7 w-7 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-cyan-300 ${
                isCompact ? 'ml-1' : ''
              }`}
            >
              {isCompact ? (
                <ChevronRight className="h-4 w-4" />
              ) : (
                <ChevronLeft className="h-4 w-4" />
              )}
            </button>
          )}

          {isMobileDrawer && (
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Close navigation"
              className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 lg:hidden"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Unified Independently Scrollable Sidebar Region */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain flex flex-col">
          {/* Active Brand Switcher (Optional) */}
          {!isCompact && (
            <div className="shrink-0 border-b border-slate-200/80 px-4 py-3.5 dark:border-slate-800/80">
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <label
                  htmlFor={isMobileDrawer ? 'sidebar-brand-select-mobile' : 'sidebar-brand-select'}
                  className="text-xs font-medium text-slate-500 dark:text-slate-400"
                >
                  Active brand (optional)
                </label>
                <button
                  type="button"
                  onClick={() => {
                    onSelectTab('brand');
                    onCloseMobile();
                  }}
                  className="text-[11px] font-medium text-cyan-700 hover:underline dark:text-cyan-300"
                >
                  {brands.length === 0 ? 'Add brand' : 'Manage'}
                </button>
              </div>
              <select
                id={isMobileDrawer ? 'sidebar-brand-select-mobile' : 'sidebar-brand-select'}
                value={activeBrandId}
                onChange={(e) => onSelectBrand(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-slate-50/90 px-3 py-2 text-xs font-medium text-slate-900 transition-colors focus:border-cyan-500 focus:outline-none dark:border-slate-800 dark:bg-[#0D1426] dark:text-slate-100"
              >
                <option value="">No active brand selected</option>
                {brands.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Grouped Workspace Navigation */}
          <nav aria-label="Workspace modules" className="shrink-0 px-2.5 py-3 space-y-4">
            {NAV_GROUPS.map((group) => (
              <div key={group.label} className="space-y-1">
                {!isCompact && (
                  <p className="px-2.5 text-[11px] font-medium text-slate-400 dark:text-slate-500">
                    {group.label}
                  </p>
                )}
                <div className="space-y-0.5">
                  {group.items.map((item) => {
                    const Icon = item.icon;
                    const isActive = activeTab === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        title={item.label}
                        onClick={() => {
                          onSelectTab(item.id);
                          onCloseMobile();
                        }}
                        className={`group relative flex w-full items-center rounded-lg py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                          isCompact ? 'justify-center px-2' : 'gap-3 px-3'
                        } ${
                          isActive
                            ? 'text-cyan-800 dark:text-cyan-300'
                            : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                        }`}
                      >
                        {isActive && (
                          <motion.div
                            layoutId={isMobileDrawer ? 'sidebar-active-mobile' : 'sidebar-active-bg'}
                            transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                            className="absolute inset-0 rounded-lg border border-cyan-500/25 bg-cyan-50/90 dark:border-cyan-400/25 dark:bg-cyan-500/10"
                          />
                        )}
                        <Icon
                          className={`relative z-10 h-4 w-4 shrink-0 transition-transform duration-150 group-hover:scale-105 ${
                            isActive ? 'text-cyan-600 dark:text-cyan-300' : ''
                          }`}
                        />
                        {!isCompact && <span className="relative z-10 truncate">{item.label}</span>}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </nav>

          {/* Strategy Sessions History + Search + Rename + Confirm Delete */}
          {!isCompact && (
            <div className="mt-1 flex flex-col border-t border-slate-200/80 px-3 pt-3 pb-4 dark:border-slate-800/80">
              <div className="mb-2 flex items-center justify-between px-1.5">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Strategy sessions
                  </span>
                  {saveStatus === 'error' ? (
                    <span
                      title="Session save failed (browser storage full)"
                      className="inline-flex items-center gap-1 text-[10px] font-medium text-rose-500"
                    >
                      <AlertCircle className="h-2.5 w-2.5" />
                      Save failed
                    </span>
                  ) : saveStatus === 'saving' ? (
                    <span className="text-[10px] text-amber-600 dark:text-amber-300">Saving...</span>
                  ) : (
                    <span className="text-[10px] text-slate-400 dark:text-slate-500">Saved</span>
                  )}
                </div>

                <motion.button
                  whileTap={{ scale: 0.9 }}
                  type="button"
                  onClick={() => {
                    onNewSession();
                    onSelectTab('copilot');
                    onCloseMobile();
                  }}
                  title="Start new strategy session"
                  aria-label="Start new strategy session"
                  className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-cyan-300"
                >
                  <Plus className="h-3.5 w-3.5" />
                </motion.button>
              </div>

              {/* Search Conversations */}
              <div className="relative mb-2">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3 w-3 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search conversations..."
                  aria-label="Search strategy sessions"
                  className="w-full rounded-lg border border-slate-200/80 bg-slate-50/80 py-1.5 pl-7 pr-7 text-[11px] text-slate-800 placeholder:text-slate-400 focus:border-cyan-500 focus:outline-none dark:border-slate-800 dark:bg-[#0D1426] dark:text-slate-200"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Clear session search"
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>

              <div className="space-y-1">
                {filteredSessions.length === 0 ? (
                  <p className="px-2 py-2 text-[11px] text-slate-400 dark:text-slate-500">
                    No matching sessions.
                  </p>
                ) : (
                  filteredSessions.map((session) => {
                    const isSelected = session.id === activeSessionId && activeTab === 'copilot';
                    const isEditing = editingSessionId === session.id;
                    const isConfirmingDelete = confirmDeleteId === session.id;
                    const platHint =
                      session.platforms && session.platforms.length > 0
                        ? session.platforms.slice(0, 2).join(', ')
                        : '';
                    const dateLabel = formatShortTimestamp(session.updatedAt);

                    return (
                      <div
                        key={session.id}
                        className={`group rounded-lg px-2.5 py-2 text-sm transition-colors ${
                          isSelected
                            ? 'bg-slate-100/90 text-slate-900 dark:bg-slate-800/75 dark:text-slate-100'
                            : 'text-slate-600 hover:bg-slate-50/80 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/45 dark:hover:text-slate-200'
                        }`}
                      >
                        {isEditing ? (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              commitRename(session.id);
                            }}
                            className="flex items-center gap-1"
                          >
                            <input
                              type="text"
                              value={editingTitle}
                              onChange={(e) => setEditingTitle(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Escape') {
                                  setEditingSessionId(null);
                                }
                              }}
                              autoFocus
                              aria-label="Rename strategy session"
                              className="min-w-0 flex-1 rounded border border-cyan-500 bg-white px-2 py-1 text-xs text-slate-900 focus:outline-none dark:bg-[#080D1A] dark:text-slate-100"
                            />
                            <button
                              type="submit"
                              aria-label="Save session name"
                              className="rounded p-1 text-teal-600 hover:bg-teal-50 dark:text-teal-400 dark:hover:bg-teal-950/50"
                            >
                              <Check className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingSessionId(null)}
                              aria-label="Cancel rename"
                              className="rounded p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </form>
                        ) : isConfirmingDelete ? (
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate text-[11px] font-medium text-rose-600 dark:text-rose-300">
                              Delete session?
                            </span>
                            <div className="flex shrink-0 items-center gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  onDeleteSession(session.id);
                                  setConfirmDeleteId(null);
                                }}
                                className="rounded bg-rose-600 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-rose-500"
                              >
                                Delete
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="rounded border border-slate-300 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-start justify-between gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                onSelectSession(session.id);
                                onSelectTab('copilot');
                                onCloseMobile();
                              }}
                              className="min-w-0 flex-1 text-left"
                            >
                              <p className="truncate text-xs font-medium">{session.title}</p>
                              <p className="mt-0.5 truncate text-[10px] text-slate-400 dark:text-slate-500 tabular-nums">
                                {session.messages.length}{' '}
                                {session.messages.length === 1 ? 'msg' : 'msgs'}
                                {platHint ? ` · ${platHint}` : ''}
                                {dateLabel ? ` · ${dateLabel}` : ''}
                              </p>
                            </button>
                            <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  startRename(session);
                                }}
                                title="Rename session"
                                aria-label={`Rename session ${session.title}`}
                                className="rounded p-1 text-slate-400 hover:text-cyan-600 dark:hover:text-cyan-300"
                              >
                                <Pencil className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setConfirmDeleteId(session.id);
                                }}
                                title="Delete session"
                                aria-label={`Delete session ${session.title}`}
                                className="rounded p-1 text-slate-400 hover:text-rose-500"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>
      </aside>
    );
  };

  return (
    <>
      <div className="hidden lg:block lg:h-dvh lg:shrink-0">{renderContent(false)}</div>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full">{renderContent(true)}</div>
        </div>
      )}
    </>
  );
};
