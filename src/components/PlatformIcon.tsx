import React from 'react';
import { SocialPlatform } from '../types/bloom';

interface PlatformIconProps {
  platform: SocialPlatform | string;
  size?: number;
  className?: string;
}

export const PLATFORM_ACCENTS: Record<
  SocialPlatform,
  { badge: string; dot: string; hex: string }
> = {
  Instagram: {
    badge: 'text-pink-600 dark:text-pink-300 border-pink-500/30 bg-pink-500/10',
    dot: 'bg-pink-500',
    hex: '#EC4899',
  },
  YouTube: {
    badge: 'text-red-600 dark:text-red-300 border-red-500/30 bg-red-500/10',
    dot: 'bg-red-500',
    hex: '#EF4444',
  },
  'YouTube Shorts': {
    badge: 'text-rose-600 dark:text-rose-300 border-rose-500/30 bg-rose-500/10',
    dot: 'bg-rose-500',
    hex: '#F43F5E',
  },
  TikTok: {
    badge: 'text-cyan-700 dark:text-cyan-300 border-cyan-500/30 bg-cyan-500/10',
    dot: 'bg-cyan-400',
    hex: '#06B6D4',
  },
  LinkedIn: {
    badge: 'text-blue-700 dark:text-blue-300 border-blue-500/30 bg-blue-500/10',
    dot: 'bg-blue-500',
    hex: '#3B82F6',
  },
  Facebook: {
    badge: 'text-indigo-700 dark:text-indigo-300 border-indigo-500/30 bg-indigo-500/10',
    dot: 'bg-indigo-500',
    hex: '#6366F1',
  },
  X: {
    badge: 'text-slate-700 dark:text-slate-200 border-slate-500/30 bg-slate-500/10',
    dot: 'bg-slate-400',
    hex: '#94A3B8',
  },
  Pinterest: {
    badge: 'text-red-700 dark:text-red-300 border-red-500/30 bg-red-500/10',
    dot: 'bg-red-600',
    hex: '#DC2626',
  },
  Threads: {
    badge: 'text-emerald-700 dark:text-emerald-300 border-emerald-500/30 bg-emerald-500/10',
    dot: 'bg-emerald-500',
    hex: '#10B981',
  },
  Snapchat: {
    badge: 'text-amber-700 dark:text-amber-300 border-amber-500/30 bg-amber-500/10',
    dot: 'bg-amber-400',
    hex: '#F59E0B',
  },
};

export function getPlatformHex(platform: SocialPlatform | string): string {
  return (PLATFORM_ACCENTS as Record<string, { hex: string }>)[platform]?.hex || '#06B6D4';
}

export const PlatformIcon: React.FC<PlatformIconProps> = ({
  platform,
  size = 16,
  className = '',
}) => {
  const norm = platform.trim().toLowerCase();

  if (norm === 'instagram') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className={className}
      >
        <rect x="3" y="3" width="18" height="18" rx="5" stroke="#EC4899" strokeWidth="2" />
        <circle cx="12" cy="12" r="4" stroke="#EC4899" strokeWidth="2" />
        <circle cx="17.5" cy="6.5" r="1.2" fill="#EC4899" />
      </svg>
    );
  }

  if (norm === 'youtube') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className={className}
      >
        <rect x="2.5" y="5" width="19" height="14" rx="4" fill="#EF4444" />
        <path d="M10 9L15.5 12L10 15V9Z" fill="white" />
      </svg>
    );
  }

  if (norm === 'youtube shorts') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className={className}
      >
        <path
          d="M15.8 3.6C14.3 2.7 12.4 3.1 11.4 4.5L7.1 10.7C6.2 12 6.5 13.8 7.8 14.7L8.4 15.1L7.3 16.6C6.4 17.9 6.7 19.7 8 20.6C9.5 21.6 11.5 21.1 12.5 19.7L16.9 13.4C17.8 12.1 17.5 10.3 16.2 9.4L15.6 9L16.7 7.4C17.6 6.1 17.2 4.4 15.8 3.6Z"
          fill="#F43F5E"
        />
        <path d="M10.5 9.6L14.3 12L10.5 14.4V9.6Z" fill="white" />
      </svg>
    );
  }

  if (norm === 'tiktok') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className={className}
      >
        <path
          d="M14.5 3V14.5C14.5 16.7 12.7 18.5 10.5 18.5C8.3 18.5 6.5 16.7 6.5 14.5C6.5 12.4 8.1 10.7 10.2 10.5V13.2C9.6 13.4 9.1 13.9 9.1 14.5C9.1 15.3 9.7 15.9 10.5 15.9C11.3 15.9 11.9 15.3 11.9 14.5V3H14.5Z"
          fill="#22D3EE"
        />
        <path
          d="M14.5 3C15.1 5.6 16.9 7.3 19.5 7.7V10.4C17.4 10.2 15.7 9.4 14.5 8.1V3Z"
          fill="#EC4899"
        />
      </svg>
    );
  }

  if (norm === 'linkedin') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className={className}
      >
        <rect x="3" y="3" width="18" height="18" rx="4" fill="#2563EB" />
        <circle cx="7.5" cy="8" r="1.2" fill="white" />
        <rect x="6.5" y="10.5" width="2" height="6.5" fill="white" />
        <path
          d="M11 10.5H13V11.6C13.5 10.9 14.4 10.4 15.5 10.4C17.2 10.4 18 11.5 18 13.3V17H16V13.7C16 12.7 15.5 12.1 14.6 12.1C13.7 12.1 13 12.8 13 13.8V17H11V10.5Z"
          fill="white"
        />
      </svg>
    );
  }

  if (norm === 'facebook') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className={className}
      >
        <circle cx="12" cy="12" r="9.5" fill="#4F46E5" />
        <path
          d="M13.3 20.5V13.2H15.7L16.1 10.4H13.3V8.7C13.3 7.9 13.6 7.3 14.7 7.3H16.2V4.8C15.9 4.8 14.9 4.7 13.8 4.7C11.6 4.7 10.3 6 10.3 8.4V10.4H8V13.2H10.3V20.5H13.3Z"
          fill="white"
        />
      </svg>
    );
  }

  if (norm === 'x' || norm === 'twitter') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className={className}
      >
        <rect x="3" y="3" width="18" height="18" rx="4" fill="#0F172A" stroke="#64748B" strokeWidth="1.2" />
        <path
          d="M7.5 7H10.1L12.5 10.4L15.4 7H16.9L13.2 11.3L17.2 17H14.6L11.9 13.2L8.6 17H7.1L11.2 12.2L7.5 7Z"
          fill="white"
        />
      </svg>
    );
  }

  if (norm === 'pinterest') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className={className}
      >
        <circle cx="12" cy="12" r="9.5" fill="#DC2626" />
        <path
          d="M11.6 14.2L10.7 17.8C10.5 18.5 9.8 18.3 9.8 17.6L10.3 13.5C9.5 12.9 9.2 11.7 9.6 10.5C10.1 8.9 11.9 8.2 13.4 8.7C15 9.2 15.8 10.8 15.3 12.5C14.8 14.2 13.1 15.1 11.6 14.2Z"
          stroke="white"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  if (norm === 'threads') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className={className}
      >
        <circle cx="12" cy="12" r="9" stroke="#10B981" strokeWidth="2" />
        <path
          d="M14.5 11.5C14.5 13.2 13.3 14.4 11.7 14.4C10.1 14.4 9 13.3 9 11.8C9 10.2 10.1 9.1 11.8 9.1C13.5 9.1 14.7 10.3 14.7 12.3C14.7 14.5 13.2 15.8 11.2 15.8"
          stroke="#10B981"
          strokeWidth="1.9"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  // Snapchat / fallback
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <circle cx="12" cy="12" r="9.5" fill="#FACC15" />
      <path
        d="M12 6.5C10 6.5 8.8 7.8 8.8 9.6V11.3C8.2 11.6 7.7 12 8.2 12.5C8.5 12.8 9 12.9 9 13.4C8.9 14.1 7.8 15 6.8 15.3C7.6 16.2 9.1 16.3 10.1 16.7C10.8 17 11.2 17.5 12 17.5C12.8 17.5 13.2 17 13.9 16.7C14.9 16.3 16.4 16.2 17.2 15.3C16.2 15 15.1 14.1 15 13.4C15 12.9 15.5 12.8 15.8 12.5C16.3 12 15.8 11.6 15.2 11.3V9.6C15.2 7.8 14 6.5 12 6.5Z"
        fill="white"
        stroke="#0F172A"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
    </svg>
  );
};
