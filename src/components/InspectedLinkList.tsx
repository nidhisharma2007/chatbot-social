import React from 'react';
import { ExternalLink, Globe, Link2 } from 'lucide-react';
import { InspectedLinkSummary } from '../types/bloom';

interface InspectedLinkListProps {
  links: InspectedLinkSummary[];
  heading?: string;
}

function safeExternalHref(url?: string): string | null {
  if (!url || typeof url !== 'string') return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

export const InspectedLinkList: React.FC<InspectedLinkListProps> = ({
  links,
  heading = 'Inspected Link Context',
}) => {
  if (!Array.isArray(links) || links.length === 0) return null;

  return (
    <div className="mt-4 border-t border-slate-200 pt-3 dark:border-slate-800">
      <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300">
        <Link2 className="h-3.5 w-3.5 text-cyan-500" />
        <span>
          {heading} ({links.length})
        </span>
      </p>
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        {links.map((link, idx) => {
          const href = safeExternalHref(link.finalUrl || link.url);
          const thumbHref = safeExternalHref(link.thumbnailUrl);
          const statusStyle =
            link.status === 'extracted'
              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
              : link.status === 'partial'
              ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
              : 'bg-rose-500/15 text-rose-700 dark:text-rose-300';
          const statusLabel =
            link.status === 'extracted'
              ? 'Public Content Read'
              : link.status === 'partial'
              ? 'Partial / Limited'
              : link.status === 'blocked'
              ? 'Login / Bot Wall'
              : 'Unreachable';

          return (
            <div
              key={`${link.url}-${idx}`}
              className="flex gap-3 rounded-lg border border-slate-200/80 bg-slate-50/75 p-2.5 text-xs dark:border-slate-800 dark:bg-[#0D1426]/85"
            >
              {thumbHref && (
                <img
                  src={thumbHref}
                  alt={link.title || link.platform}
                  referrerPolicy="no-referrer"
                  className="h-14 w-20 shrink-0 rounded border border-slate-200 object-cover dark:border-slate-700"
                />
              )}
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 font-semibold text-slate-800 dark:text-slate-200">
                    <Globe className="h-3 w-3 text-cyan-500" />
                    <span>{link.platform}</span>
                  </span>
                  <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${statusStyle}`}>
                    {statusLabel}
                  </span>
                </div>

                {href ? (
                  <a
                    href={href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-1 flex items-center gap-1 truncate font-medium text-cyan-700 hover:underline dark:text-cyan-300"
                    title={link.title || link.url}
                  >
                    <span className="truncate">{link.title || link.domain || link.url}</span>
                    <ExternalLink className="h-3 w-3 shrink-0" />
                  </a>
                ) : (
                  <p className="mt-1 truncate font-medium text-slate-800 dark:text-slate-200">
                    {link.title || link.domain || link.url}
                  </p>
                )}

                {link.author && (
                  <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                    By {link.author}
                  </p>
                )}

                <p className="mt-1 line-clamp-2 text-[11px] leading-snug text-slate-500 dark:text-slate-400">
                  {link.notice}
                </p>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
