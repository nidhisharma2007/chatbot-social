import React from 'react';
import { motion } from 'motion/react';
import { Cpu, Menu, Moon, Plus, Sun } from 'lucide-react';
import { WorkspaceTab } from '../types/bloom';

interface TopBarProps {
  activeTab: WorkspaceTab;
  brandName: string | null;
  theme: 'light' | 'dark';
  aiModelLabel?: string;
  aiStatus?: 'connected' | 'unconfigured' | 'unavailable' | 'local_fallback';
  onOpenProviders?: () => void;
  onToggleTheme: () => void;
  onNewSession: () => void;
  onOpenMobileMenu: () => void;
}

const TAB_TITLES: Record<WorkspaceTab, string> = {
  home: 'Command Home',
  copilot: 'AI Co-Pilot',
  platforms: 'Platform Intelligence',
  visual: 'Visual Audit',
  studio: 'Content Studio',
  calendar: 'Campaign Plan',
  analytics: 'Analytics Lab',
  brand: 'Brand Workspace',
};

export const TopBar: React.FC<TopBarProps> = ({
  activeTab,
  brandName,
  theme,
  aiModelLabel = 'Default Gemini · Gemini 4 Hydrogen',
  aiStatus = 'connected',
  onOpenProviders,
  onToggleTheme,
  onNewSession,
  onOpenMobileMenu,
}) => {
  return (
    <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-slate-200/80 bg-white/82 backdrop-blur-xl px-4 sm:px-6 dark:border-slate-800/80 dark:bg-[#080D1A]/82">
      <div className="flex min-w-0 items-center gap-3">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
          className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-slate-100 lg:hidden"
        >
          <Menu className="h-5 w-5" />
        </button>

        <div className="flex min-w-0 items-center gap-2 text-sm">
          <span className="font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">
            Bloom
          </span>
          <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
            /
          </span>
          <h1 className="truncate font-display font-semibold text-slate-900 dark:text-slate-100">
            {TAB_TITLES[activeTab]}
          </h1>
          <span className="hidden sm:inline text-slate-300 dark:text-slate-700" aria-hidden="true">
            ·
          </span>
          <span className="hidden sm:inline truncate text-xs text-slate-500 dark:text-slate-400">
            {brandName ? brandName : 'No active brand selected'}
          </span>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        {onOpenProviders && (
          <motion.button
            whileTap={{ scale: 0.97 }}
            type="button"
            onClick={onOpenProviders}
            title="Switch AI provider, model, or configure API keys"
            className="inline-flex h-9 max-w-[250px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:border-cyan-500/40 hover:text-cyan-700 dark:border-slate-800 dark:bg-[#0E1629] dark:text-slate-200 dark:hover:border-cyan-400/40 dark:hover:text-cyan-300"
          >
            <span
              className={`h-2 w-2 shrink-0 rounded-full ${
                aiStatus === 'connected'
                  ? 'bg-teal-400'
                  : aiStatus === 'local_fallback'
                  ? 'bg-cyan-400'
                  : aiStatus === 'unavailable'
                  ? 'bg-rose-400'
                  : 'bg-amber-400'
              }`}
              aria-hidden="true"
            />
            <Cpu className="hidden md:block h-3.5 w-3.5 shrink-0 text-cyan-500" />
            <span className="truncate">{aiModelLabel}</span>
          </motion.button>
        )}

        <motion.button
          whileTap={{ scale: 0.94 }}
          type="button"
          onClick={onToggleTheme}
          aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 dark:border-slate-800 dark:bg-[#0E1629] dark:text-slate-300 dark:hover:border-cyan-500/40 dark:hover:text-cyan-300"
        >
          {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </motion.button>

        <motion.button
          whileTap={{ scale: 0.97 }}
          type="button"
          onClick={onNewSession}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-cyan-600 px-3.5 text-xs font-medium text-white transition-colors hover:bg-cyan-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-500 dark:bg-cyan-500 dark:text-slate-950 dark:hover:bg-cyan-400 whitespace-nowrap shrink-0"
        >
          <Plus className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">New Session</span>
        </motion.button>
      </div>
    </header>
  );
};
