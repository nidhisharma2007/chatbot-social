import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  Check,
  Copy,
  FileUp,
  Globe,
  Layers,
  Pencil,
  Plus,
  Trash2,
  Upload,
  UserX,
} from 'lucide-react';
import { ALL_PLATFORMS, BrandProfile, SocialPlatform } from '../types/bloom';
import { PlatformIcon } from './PlatformIcon';

export interface BrandWorkspaceCounts {
  sessions: number;
  reports: number;
  calendars: number;
  studioDrafts: number;
  postAudits: number;
  competitorIntel: number;
}

interface BrandKitViewProps {
  brands: BrandProfile[];
  activeBrand: BrandProfile | null;
  brandStats: Record<string, BrandWorkspaceCounts>;
  onSaveBrand: (brand: BrandProfile) => void;
  onCreateBrand: (name: string, industry: string, initialFields?: Partial<BrandProfile>) => void;
  onDuplicateBrand: (id: string) => void;
  onDeleteBrand: (id: string) => void;
  onSelectBrand: (id: string) => void;
  onClearActiveBrand: () => void;
}

function parseImportedBrandText(raw: string, fileName: string): Partial<BrandProfile> {
  const trimmed = raw.trim();
  // Try JSON first
  if (trimmed.startsWith('{')) {
    try {
      const obj = JSON.parse(trimmed) as Record<string, unknown>;
      return {
        name: typeof obj.name === 'string' ? obj.name : undefined,
        industry: typeof obj.industry === 'string' ? obj.industry : undefined,
        description: typeof obj.description === 'string' ? obj.description : undefined,
        websiteUrl: typeof obj.websiteUrl === 'string' ? obj.websiteUrl : undefined,
        products: typeof obj.products === 'string' ? obj.products : undefined,
        targetAudience: typeof obj.targetAudience === 'string' ? obj.targetAudience : undefined,
        targetLocations: typeof obj.targetLocations === 'string' ? obj.targetLocations : undefined,
        voiceTone: typeof obj.voiceTone === 'string' ? obj.voiceTone : undefined,
        goals: typeof obj.goals === 'string' ? obj.goals : undefined,
        competitors: typeof obj.competitors === 'string' ? obj.competitors : undefined,
        contentThemes: typeof obj.contentThemes === 'string' ? obj.contentThemes : undefined,
        keywordsAndHashtags:
          typeof obj.keywordsAndHashtags === 'string' ? obj.keywordsAndHashtags : undefined,
        visualIdentity: typeof obj.visualIdentity === 'string' ? obj.visualIdentity : undefined,
        guidelinesText:
          typeof obj.guidelinesText === 'string' ? obj.guidelinesText : trimmed.slice(0, 5000),
      };
    } catch {
      // Fall through to plain text/markdown parser
    }
  }

  // Parse labeled markdown/text sections if present
  const extractField = (patterns: RegExp[]): string => {
    for (const pat of patterns) {
      const m = trimmed.match(pat);
      if (m?.[1]?.trim()) return m[1].trim();
    }
    return '';
  };

  const baseName = fileName.replace(/\.(txt|md|json|csv)$/i, '').replace(/[_-]+/g, ' ').trim();
  const parsedName = extractField([/(?:brand\s*name|name)\s*[:\-]\s*(.+)/i]) || baseName;

  return {
    name: parsedName || undefined,
    industry: extractField([/(?:industry|niche|category)\s*[:\-]\s*(.+)/i]) || undefined,
    websiteUrl: extractField([/(?:website|url)\s*[:\-]\s*(https?:\/\/\S+)/i]) || undefined,
    targetAudience: extractField([/(?:target\s*audience|audience)\s*[:\-]\s*(.+)/i]) || undefined,
    voiceTone: extractField([/(?:voice|tone|brand\s*voice)\s*[:\-]\s*(.+)/i]) || undefined,
    products: extractField([/(?:products|services|offer)\s*[:\-]\s*(.+)/i]) || undefined,
    competitors: extractField([/(?:competitors)\s*[:\-]\s*(.+)/i]) || undefined,
    goals: extractField([/(?:goals|objectives|positioning)\s*[:\-]\s*(.+)/i]) || undefined,
    description: extractField([/(?:overview|description|about)\s*[:\-]\s*(.+)/i]) || undefined,
    guidelinesText: trimmed.slice(0, 6000),
  };
}

export const BrandKitView: React.FC<BrandKitViewProps> = ({
  brands,
  activeBrand,
  brandStats,
  onSaveBrand,
  onCreateBrand,
  onDuplicateBrand,
  onDeleteBrand,
  onSelectBrand,
  onClearActiveBrand,
}) => {
  const [draft, setDraft] = useState<BrandProfile | null>(activeBrand);
  const [savedNotice, setSavedNotice] = useState(false);
  const [importNotice, setImportNotice] = useState('');

  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newBrandName, setNewBrandName] = useState('');
  const [newBrandIndustry, setNewBrandIndustry] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const editorRef = useRef<HTMLFormElement | null>(null);

  useEffect(() => {
    setDraft(activeBrand);
    setSavedNotice(false);
    setConfirmDeleteId(null);
  }, [activeBrand]);

  const togglePlatform = (platform: SocialPlatform) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const exists = prev.preferredPlatforms.includes(platform);
      return {
        ...prev,
        preferredPlatforms: exists
          ? prev.preferredPlatforms.filter((p) => p !== platform)
          : [...prev.preferredPlatforms, platform],
      };
    });
  };

  const handleSocialLinkChange = (platform: SocialPlatform, value: string) => {
    setDraft((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        socialLinks: {
          ...(prev.socialLinks || {}),
          [platform]: value,
        },
      };
    });
  };

  const handleColorChange = (index: number, color: string) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const next = [...prev.colorPalette];
      next[index] = color;
      return { ...prev, colorPalette: next };
    });
  };

  const handleImportBrandFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const imported = parseImportedBrandText(text, file.name);
      if (draft) {
        setDraft((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            name: imported.name || prev.name,
            industry: imported.industry || prev.industry,
            websiteUrl: imported.websiteUrl || prev.websiteUrl,
            description: imported.description || prev.description,
            products: imported.products || prev.products,
            targetAudience: imported.targetAudience || prev.targetAudience,
            targetLocations: imported.targetLocations || prev.targetLocations,
            voiceTone: imported.voiceTone || prev.voiceTone,
            goals: imported.goals || prev.goals,
            competitors: imported.competitors || prev.competitors,
            contentThemes: imported.contentThemes || prev.contentThemes,
            keywordsAndHashtags: imported.keywordsAndHashtags || prev.keywordsAndHashtags,
            visualIdentity: imported.visualIdentity || prev.visualIdentity,
            guidelinesText: imported.guidelinesText || prev.guidelinesText,
          };
        });
        setImportNotice(`Imported brand context from ${file.name}. Review and click Save Brand.`);
      } else {
        onCreateBrand(
          imported.name || file.name.replace(/\.[^.]+$/, ''),
          imported.industry || '',
          imported
        );
        setImportNotice(`Created new Brand Workspace from ${file.name}.`);
      }
      setTimeout(() => setImportNotice(''), 4000);
    } catch {
      setImportNotice('Could not read the selected brand file.');
    } finally {
      e.target.value = '';
    }
  };

  const handleGuidelinesImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      setDraft((prev) => (prev ? { ...prev, guidelinesText: text.slice(0, 4000) } : prev));
    } catch {
      // Ignore read failure
    } finally {
      e.target.value = '';
    }
  };

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newBrandName.trim()) return;
    onCreateBrand(newBrandName.trim(), newBrandIndustry.trim());
    setNewBrandName('');
    setNewBrandIndustry('');
    setShowCreateForm(false);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft) return;
    onSaveBrand({
      ...draft,
      name: draft.name.trim() || 'Untitled Brand',
      updatedAt: new Date().toISOString(),
    });
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2500);
  };

  const scrollToEditor = () => {
    editorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const socialPlatformsToConfigure =
    draft && draft.preferredPlatforms.length > 0
      ? draft.preferredPlatforms
      : (['Instagram', 'YouTube'] as SocialPlatform[]);

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-8 space-y-8">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200/80 pb-6 dark:border-slate-800/80">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-cyan-700 dark:text-cyan-300">
            <Layers className="h-3.5 w-3.5" />
            <span className="font-semibold">Optional Multi-Brand Context &amp; Data Isolation</span>
          </div>
          <h2 className="mt-1 font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Brand Workspace
          </h2>
          <p className="mt-1 max-w-2xl text-sm text-slate-600 dark:text-slate-400">
            Manage your brand identity, audience, positioning, voice, and marketing context in one place.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:border-cyan-500/40 hover:bg-slate-50 dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-200 whitespace-nowrap">
            <FileUp className="h-3.5 w-3.5 text-cyan-500" />
            <span>Import Brand Information</span>
            <input
              type="file"
              accept=".txt,.md,.markdown,.json,text/plain,text/markdown,application/json"
              onChange={handleImportBrandFile}
              className="sr-only"
            />
          </label>

          {activeBrand && (
            <button
              type="button"
              onClick={scrollToEditor}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:border-cyan-500/40 hover:bg-slate-50 dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-200 whitespace-nowrap"
            >
              <Pencil className="h-3.5 w-3.5" />
              <span>Edit Brand</span>
            </button>
          )}

          {activeBrand && (
            <button
              type="button"
              onClick={() => onDuplicateBrand(activeBrand.id)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:border-cyan-500/40 hover:bg-slate-50 dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-200 whitespace-nowrap"
            >
              <Copy className="h-3.5 w-3.5" />
              <span>Duplicate</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowCreateForm((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-cyan-500 dark:bg-cyan-500 dark:text-slate-950 dark:hover:bg-cyan-400 whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Brand</span>
          </button>
        </div>
      </div>

      {/* Active Brand Context Banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/90 bg-white/85 px-5 py-4 backdrop-blur-xl dark:border-slate-800/90 dark:bg-[#0A101F]/85">
        {activeBrand ? (
          <>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-slate-500 dark:text-slate-400">Active Brand:</span>
                <span className="font-display text-sm font-semibold text-cyan-700 dark:text-cyan-300">
                  {activeBrand.name}
                </span>
                {activeBrand.industry && (
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    · {activeBrand.industry}
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Conversations, uploaded analytics datasets, drafts, and campaign plans stay isolated to{' '}
                {activeBrand.name}.
              </p>
            </div>
            <button
              type="button"
              onClick={onClearActiveBrand}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:border-slate-300 hover:text-slate-900 dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-300"
            >
              <UserX className="h-3.5 w-3.5" />
              <span>Work Without Active Brand</span>
            </button>
          </>
        ) : (
          <div className="flex w-full flex-wrap items-center justify-between gap-3">
            <div>
              <p className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                No active brand selected.
              </p>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Brand creation is completely optional. You can use AI Co-Pilot, Platform Intelligence, Analytics Lab, Content Studio, Visual Audit, and Campaign Plan without a brand — or add/select a brand below to tailor outputs.
              </p>
            </div>
            {brands.length > 0 && (
              <button
                type="button"
                onClick={() => onSelectBrand(brands[0].id)}
                className="rounded-lg border border-cyan-500/40 bg-cyan-50/70 px-3.5 py-2 text-xs font-medium text-cyan-800 hover:bg-cyan-100 dark:bg-cyan-500/12 dark:text-cyan-300 whitespace-nowrap"
              >
                Switch Active Brand
              </button>
            )}
          </div>
        )}
      </div>

      {importNotice && (
        <div className="rounded-xl border border-cyan-500/35 bg-cyan-50/80 px-4 py-3 text-xs font-medium text-cyan-900 dark:border-cyan-400/30 dark:bg-cyan-950/30 dark:text-cyan-200">
          {importNotice}
        </div>
      )}

      {/* Inline Add Brand Panel */}
      {showCreateForm && (
        <motion.form
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          onSubmit={handleCreateSubmit}
          className="rounded-xl border border-cyan-500/40 bg-cyan-50/40 backdrop-blur-xl p-5 dark:border-cyan-400/30 dark:bg-cyan-950/20"
        >
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
            Add New Brand Workspace
          </h3>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
            New brands start clean with isolated datasets, calendars, drafts, strategy sessions, and competitor briefs.
          </p>
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-12 items-end">
            <div className="sm:col-span-5">
              <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Brand Name
              </label>
              <input
                type="text"
                value={newBrandName}
                onChange={(e) => setNewBrandName(e.target.value)}
                placeholder="e.g., Northstar Coffee Roasters"
                required
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-100"
              />
            </div>
            <div className="sm:col-span-4">
              <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Industry / Niche (optional)
              </label>
              <input
                type="text"
                value={newBrandIndustry}
                onChange={(e) => setNewBrandIndustry(e.target.value)}
                placeholder="e.g., Specialty Coffee & Subscriptions"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-100"
              />
            </div>
            <div className="sm:col-span-3 flex items-center gap-2">
              <button
                type="submit"
                className="flex-1 rounded-lg bg-cyan-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-cyan-500 dark:bg-cyan-500 dark:text-slate-950"
              >
                Create &amp; Activate
              </button>
              <button
                type="button"
                onClick={() => setShowCreateForm(false)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-300"
              >
                Cancel
              </button>
            </div>
          </div>
        </motion.form>
      )}

      {/* Brand Profiles Grid */}
      <section aria-label="Saved brand profiles" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
            Saved Brand Workspaces ({brands.length})
          </h3>
          {brands.length > 0 && (
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Select a brand card to switch active brand context
            </span>
          )}
        </div>

        {brands.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white/70 p-8 text-center dark:border-slate-800 dark:bg-[#0A101F]/70">
            <p className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              No brands added yet
            </p>
            <p className="mx-auto mt-1.5 max-w-md text-xs text-slate-500 dark:text-slate-400">
              Create a Brand Workspace when you want BLOOM to automatically apply brand voice, products, audience, and competitors — or continue working brand-free across all workspaces.
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <button
                type="button"
                onClick={() => setShowCreateForm(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-600 px-4 py-2 text-xs font-semibold text-white hover:bg-cyan-500 dark:bg-cyan-500 dark:text-slate-950"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add Brand</span>
              </button>
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:border-cyan-500/40 dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-200">
                <FileUp className="h-3.5 w-3.5 text-cyan-500" />
                <span>Import Brand Information</span>
                <input
                  type="file"
                  accept=".txt,.md,.markdown,.json,text/plain,text/markdown,application/json"
                  onChange={handleImportBrandFile}
                  className="sr-only"
                />
              </label>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {brands.map((b) => {
              const isActive = activeBrand?.id === b.id;
              const counts = brandStats[b.id] || {
                sessions: 0,
                reports: 0,
                calendars: 0,
                studioDrafts: 0,
                postAudits: 0,
                competitorIntel: 0,
              };
              const isConfirmingDelete = confirmDeleteId === b.id;

              return (
                <div
                  key={b.id}
                  className={`flex flex-col justify-between rounded-xl border p-4 backdrop-blur-xl transition-colors ${
                    isActive
                      ? 'border-cyan-500 bg-cyan-50/45 dark:border-cyan-400/70 dark:bg-cyan-500/10'
                      : 'border-slate-200/90 bg-white/85 hover:border-slate-300 dark:border-slate-800/90 dark:bg-[#0A101F]/85 dark:hover:border-cyan-400/35'
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onSelectBrand(b.id)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {b.name}
                          </span>
                          {isActive && (
                            <span className="rounded bg-cyan-600 px-1.5 py-0.5 text-[10px] font-semibold text-white dark:bg-cyan-400 dark:text-slate-950">
                              Active
                            </span>
                          )}
                        </div>
                        <p className="mt-1 truncate text-xs text-slate-500 dark:text-slate-400">
                          {b.industry || 'Industry not set'}
                        </p>
                      </button>

                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onDuplicateBrand(b.id)}
                          aria-label={`Duplicate ${b.name}`}
                          title="Duplicate brand"
                          className="rounded p-1.5 text-slate-400 hover:bg-slate-100 hover:text-cyan-600 dark:hover:bg-slate-800 dark:hover:text-cyan-300"
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </button>
                        {!isConfirmingDelete && (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(b.id)}
                            aria-label={`Delete ${b.name}`}
                            title="Delete brand"
                            className="rounded p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/70 pt-3 text-[11px] text-slate-500 dark:border-slate-800/80 dark:text-slate-400">
                      <span className="font-mono tabular-nums">
                        {counts.sessions} chats · {counts.reports} CSVs · {counts.studioDrafts} drafts ·{' '}
                        {counts.calendars} plans
                      </span>
                      <div className="flex items-center gap-1">
                        {(b.colorPalette || []).slice(0, 4).map((hex, i) => (
                          <span
                            key={i}
                            className="h-2.5 w-2.5 rounded-full border border-slate-300 dark:border-slate-700"
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                      </div>
                    </div>
                  </div>

                  {isConfirmingDelete ? (
                    <div className="mt-3 flex items-center justify-between gap-2 rounded-lg border border-rose-300 bg-rose-50/90 px-2.5 py-2 text-xs dark:border-rose-900/60 dark:bg-rose-950/40">
                      <span className="font-medium text-rose-800 dark:text-rose-200">
                        Delete brand &amp; data?
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            onDeleteBrand(b.id);
                            setConfirmDeleteId(null);
                          }}
                          className="rounded bg-rose-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-rose-500"
                        >
                          Delete Brand
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    !isActive && (
                      <button
                        type="button"
                        onClick={() => onSelectBrand(b.id)}
                        className="mt-3 w-full rounded-lg border border-slate-200 bg-white/80 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-cyan-500/40 hover:text-cyan-700 dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-200 dark:hover:text-cyan-300"
                      >
                        Switch Active Brand
                      </button>
                    )
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 9-Section Structured Brand Editor (when a brand is active) */}
      {draft && (
        <form
          ref={editorRef}
          onSubmit={handleSubmit}
          className="rounded-xl border border-slate-200/90 bg-white/85 backdrop-blur-xl p-6 sm:p-8 space-y-8 dark:border-slate-800/90 dark:bg-[#0A101F]/85"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 pb-4 dark:border-slate-800/80">
            <div>
              <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                Editing Brand: {draft.name || 'Untitled Brand'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Organized into 9 structured sections that guide BLOOM AI outputs strictly for this brand.
              </p>
            </div>
            {savedNotice && (
              <span className="inline-flex items-center gap-1 text-xs font-medium text-cyan-700 dark:text-cyan-300">
                <Check className="h-3.5 w-3.5" />
                Brand profile saved
              </span>
            )}
          </div>

          {/* 1. Brand Overview */}
          <section className="space-y-4">
            <h4 className="font-display text-sm font-semibold text-cyan-700 dark:text-cyan-300">
              1. Brand Overview
            </h4>
            <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Brand Name
                </label>
                <input
                  type="text"
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-100"
                  required
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Industry &amp; Niche
                </label>
                <input
                  type="text"
                  value={draft.industry}
                  onChange={(e) => setDraft({ ...draft, industry: e.target.value })}
                  placeholder="e.g., B2B SaaS, Specialty Coffee, Clean Skincare"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-100"
                />
              </div>
              <div>
                <label className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300">
                  <Globe className="h-3.5 w-3.5 text-cyan-500" />
                  <span>Website URL</span>
                </label>
                <input
                  type="url"
                  value={draft.websiteUrl}
                  onChange={(e) => setDraft({ ...draft, websiteUrl: e.target.value })}
                  placeholder="https://yourbrand.com"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-100"
                />
              </div>
            </div>

            <div>
              <label className="mb-2 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Active Social Media Platforms &amp; Handles
              </label>
              <div className="flex flex-wrap gap-2">
                {ALL_PLATFORMS.map((platform) => {
                  const selected = draft.preferredPlatforms.includes(platform);
                  return (
                    <button
                      key={platform}
                      type="button"
                      onClick={() => togglePlatform(platform)}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                        selected
                          ? 'bg-cyan-600 text-white dark:bg-cyan-500/20 dark:text-cyan-300 dark:ring-1 dark:ring-cyan-400/40'
                          : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-300 dark:hover:bg-slate-800'
                      }`}
                    >
                      <PlatformIcon platform={platform} size={13} />
                      <span>{platform}</span>
                    </button>
                  );
                })}
              </div>

              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {socialPlatformsToConfigure.map((platform) => (
                  <div key={platform}>
                    <span className="mb-1 flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                      <PlatformIcon platform={platform} size={12} />
                      <span>{platform} Handle / URL</span>
                    </span>
                    <input
                      type="text"
                      value={draft.socialLinks?.[platform] || ''}
                      onChange={(e) => handleSocialLinkChange(platform, e.target.value)}
                      placeholder={`@handle or URL`}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-100"
                    />
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* 2. Brand Identity */}
          <section className="space-y-4 border-t border-slate-200/80 pt-6 dark:border-slate-800/80">
            <h4 className="font-display text-sm font-semibold text-cyan-700 dark:text-cyan-300">
              2. Brand Identity
            </h4>
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Core Story, Mission &amp; Brand Summary
                </label>
                <textarea
                  rows={3}
                  value={draft.description}
                  onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                  placeholder="Summarize what the brand stands for, its story, and core values."
                  className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-100"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Core Keywords &amp; Branded Hashtags
                </label>
                <textarea
                  rows={3}
                  value={draft.keywordsAndHashtags}
                  onChange={(e) => setDraft({ ...draft, keywordsAndHashtags: e.target.value })}
                  placeholder="Core SEO terms, branded hashtags, and niche tags"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-100"
                />
              </div>
            </div>
          </section>

          {/* 3. Target Audience */}
          <section className="space-y-4 border-t border-slate-200/80 pt-6 dark:border-slate-800/80">
            <h4 className="font-display text-sm font-semibold text-cyan-700 dark:text-cyan-300">
              3. Target Audience
            </h4>
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Audience Personas &amp; Pain Points
                </label>
                <textarea
                  rows={3}
                  value={draft.targetAudience}
                  onChange={(e) => setDraft({ ...draft, targetAudience: e.target.value })}
                  placeholder="Demographics, buyer motivations, objections, and daily frustrations."
                  className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-100"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Target Locations &amp; Markets
                </label>
                <textarea
                  rows={3}
                  value={draft.targetLocations}
                  onChange={(e) => setDraft({ ...draft, targetLocations: e.target.value })}
                  placeholder="e.g., United States, Canada, UK, Southeast Asia, local metro cities"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-100"
                />
              </div>
            </div>
          </section>

          {/* 4. Brand Positioning */}
          <section className="space-y-4 border-t border-slate-200/80 pt-6 dark:border-slate-800/80">
            <h4 className="font-display text-sm font-semibold text-cyan-700 dark:text-cyan-300">
              4. Brand Positioning
            </h4>
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Marketing Objectives &amp; Positioning KPIs
                </label>
                <textarea
                  rows={3}
                  value={draft.goals}
                  onChange={(e) => setDraft({ ...draft, goals: e.target.value })}
                  placeholder="e.g., Increase newsletter signups, grow LinkedIn leads, improve Reels save-rate"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-100"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Content Pillars &amp; Strategic Themes
                </label>
                <textarea
                  rows={3}
                  value={draft.contentThemes}
                  onChange={(e) => setDraft({ ...draft, contentThemes: e.target.value })}
                  placeholder="e.g., Behind-the-scenes R&D, customer spotlights, weekly how-to teardowns"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-100"
                />
              </div>
            </div>
          </section>

          {/* 5. Brand Voice & Tone */}
          <section className="space-y-3 border-t border-slate-200/80 pt-6 dark:border-slate-800/80">
            <h4 className="font-display text-sm font-semibold text-cyan-700 dark:text-cyan-300">
              5. Brand Voice &amp; Tone
            </h4>
            <textarea
              rows={3}
              value={draft.voiceTone}
              onChange={(e) => setDraft({ ...draft, voiceTone: e.target.value })}
              placeholder="e.g., Crisp, data-backed, conversational, authoritative without jargon"
              className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-100"
            />
          </section>

          {/* 6. Products and Services */}
          <section className="space-y-3 border-t border-slate-200/80 pt-6 dark:border-slate-800/80">
            <h4 className="font-display text-sm font-semibold text-cyan-700 dark:text-cyan-300">
              6. Products and Services
            </h4>
            <textarea
              rows={3}
              value={draft.products}
              onChange={(e) => setDraft({ ...draft, products: e.target.value })}
              placeholder="Describe flagship products, services, price tiers, or key conversion offers."
              className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-100"
            />
          </section>

          {/* 7. Competitor Information */}
          <section className="space-y-3 border-t border-slate-200/80 pt-6 dark:border-slate-800/80">
            <h4 className="font-display text-sm font-semibold text-cyan-700 dark:text-cyan-300">
              7. Competitor Information
            </h4>
            <textarea
              rows={3}
              value={draft.competitors}
              onChange={(e) => setDraft({ ...draft, competitors: e.target.value })}
              placeholder="List competitor brands, handles, or benchmark channels (comma-separated)"
              className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-100"
            />
          </section>

          {/* 8. Visual Identity */}
          <section className="space-y-4 border-t border-slate-200/80 pt-6 dark:border-slate-800/80">
            <h4 className="font-display text-sm font-semibold text-cyan-700 dark:text-cyan-300">
              8. Visual Identity
            </h4>
            <textarea
              rows={3}
              value={draft.visualIdentity}
              onChange={(e) => setDraft({ ...draft, visualIdentity: e.target.value })}
              placeholder="Photography lighting, typography feel, framing, and mood references"
              className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-100"
            />
            <div>
              <label className="mb-2 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Brand Color Palette
              </label>
              <div className="flex flex-wrap items-center gap-4">
                {draft.colorPalette.map((hex, i) => (
                  <div
                    key={i}
                    className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 dark:border-slate-800 dark:bg-[#0D1528]"
                  >
                    <input
                      type="color"
                      value={hex}
                      onChange={(e) => handleColorChange(i, e.target.value)}
                      aria-label={`Brand color ${i + 1}`}
                      className="h-6 w-6 cursor-pointer rounded border-0 bg-transparent p-0"
                    />
                    <span className="font-mono text-xs text-slate-700 dark:text-slate-300 uppercase tabular-nums">
                      {hex}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* 9. Brand Guidelines */}
          <section className="space-y-3 border-t border-slate-200/80 pt-6 dark:border-slate-800/80">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="font-display text-sm font-semibold text-cyan-700 dark:text-cyan-300">
                9. Brand Guidelines
              </h4>
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-300 dark:hover:border-cyan-400/40">
                <Upload className="h-3.5 w-3.5" />
                <span>Import Guidelines (.txt / .md)</span>
                <input
                  type="file"
                  accept=".txt,.md,.markdown,.csv,.json,text/plain,text/markdown,text/csv,application/json"
                  onChange={handleGuidelinesImport}
                  className="sr-only"
                />
              </label>
            </div>
            <textarea
              rows={4}
              maxLength={4000}
              value={draft.guidelinesText}
              onChange={(e) =>
                setDraft({ ...draft, guidelinesText: e.target.value.slice(0, 4000) })
              }
              placeholder="Paste brand-specific instructions, messaging dos/don'ts, compliance rules, or banned words..."
              className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-slate-800 dark:bg-[#0D1528] dark:text-slate-100"
            />
            <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
              <span>Included verbatim in AI brand context up to 4,000 characters.</span>
              <span
                className={`font-mono tabular-nums ${
                  (draft.guidelinesText || '').length >= 3800
                    ? 'font-semibold text-amber-600 dark:text-amber-400'
                    : ''
                }`}
              >
                {(draft.guidelinesText || '').length.toLocaleString()} / 4,000 chars
              </span>
            </div>
          </section>

          <div className="flex items-center justify-between border-t border-slate-200/80 pt-6 dark:border-slate-800/80">
            <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              Last updated {new Date(draft.updatedAt).toLocaleDateString()}
            </p>
            <div className="flex items-center gap-3">
              {savedNotice && (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-cyan-700 dark:text-cyan-300">
                  <Check className="h-3.5 w-3.5" />
                  Brand profile saved
                </span>
              )}
              <motion.button
                type="submit"
                whileTap={{ scale: 0.97 }}
                className="rounded-lg bg-cyan-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-cyan-500 dark:bg-cyan-500 dark:text-slate-950 dark:hover:bg-cyan-400 whitespace-nowrap"
              >
                Save Brand Profile
              </motion.button>
            </div>
          </div>
        </form>
      )}
    </div>
  );
};
