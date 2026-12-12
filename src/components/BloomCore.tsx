import React from 'react';
import { motion, useReducedMotion } from 'motion/react';

export type BloomCoreState =
  | 'idle'
  | 'listening'
  | 'thinking'
  | 'researching'
  | 'analysing'
  | 'generating'
  | 'completed';

interface BloomCoreProps {
  state?: BloomCoreState;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_MAP = {
  xs: 22,
  sm: 32,
  md: 48,
  lg: 72,
};

export const BloomCore: React.FC<BloomCoreProps> = ({
  state = 'idle',
  size = 'md',
  className = '',
}) => {
  const prefersReduced = useReducedMotion();
  const px = SIZE_MAP[size];

  const isActive = state !== 'idle' && state !== 'completed';
  const outerDuration =
    state === 'generating'
      ? 3.2
      : state === 'thinking' || state === 'researching'
      ? 4.5
      : state === 'analysing'
      ? 6
      : 14;

  const innerDuration =
    state === 'generating'
      ? 2.4
      : state === 'listening'
      ? 1.6
      : state === 'thinking' || state === 'researching'
      ? 3.2
      : 10;

  return (
    <div
      className={`relative inline-flex shrink-0 items-center justify-center ${className}`}
      style={{ width: px, height: px }}
      aria-hidden="true"
    >
      {/* Subtle reactive aura on active processing states */}
      {!prefersReduced && (
        <motion.div
          animate={
            state === 'listening'
              ? { scale: [1, 1.32, 1], opacity: [0.35, 0.72, 0.35] }
              : state === 'generating' || state === 'thinking' || state === 'researching'
              ? { scale: [0.95, 1.18, 0.95], opacity: [0.25, 0.55, 0.25] }
              : state === 'completed'
              ? { scale: [1, 1.25, 1], opacity: [0.5, 0.2, 0.28] }
              : { scale: [1, 1.08, 1], opacity: [0.16, 0.28, 0.16] }
          }
          transition={{
            duration: state === 'listening' ? 1.4 : isActive ? 2.2 : 5,
            repeat: state === 'completed' ? 0 : Infinity,
            ease: 'easeInOut',
          }}
          className={`absolute inset-0 rounded-full blur-md ${
            state === 'listening'
              ? 'bg-teal-400/45 dark:bg-teal-400/40'
              : state === 'researching' || state === 'thinking'
              ? 'bg-violet-500/40 dark:bg-violet-400/35'
              : 'bg-cyan-500/35 dark:bg-cyan-400/30'
          }`}
        />
      )}

      <svg
        width={px}
        height={px}
        viewBox="0 0 64 64"
        fill="none"
        className="relative z-10 overflow-visible"
      >
        <defs>
          <linearGradient id="bloomCoreGradA" x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#22D3EE" />
            <stop offset="55%" stopColor="#2DD4BF" />
            <stop offset="100%" stopColor="#A78BFA" />
          </linearGradient>
          <linearGradient id="bloomCoreGradB" x1="64" y1="0" x2="0" y2="64" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#A78BFA" />
            <stop offset="100%" stopColor="#06B6D4" />
          </linearGradient>
        </defs>

        {/* Outer geometric orbital ring */}
        <motion.g
          style={{ originX: '32px', originY: '32px' }}
          animate={prefersReduced ? undefined : { rotate: 360 }}
          transition={{ duration: outerDuration, repeat: Infinity, ease: 'linear' }}
        >
          <circle
            cx="32"
            cy="32"
            r="27"
            stroke="url(#bloomCoreGradA)"
            strokeWidth="1.4"
            strokeDasharray={
              state === 'analysing'
                ? '12 6 4 6'
                : state === 'researching'
                ? '20 10'
                : '38 14 8 14'
            }
            strokeLinecap="round"
            opacity={isActive ? 0.92 : 0.58}
          />
          {isActive && (
            <circle cx="32" cy="5" r="2.1" fill="#22D3EE" />
          )}
        </motion.g>

        {/* Counter-rotating hexagonal / orbital lens */}
        <motion.g
          style={{ originX: '32px', originY: '32px' }}
          animate={
            prefersReduced
              ? undefined
              : {
                  rotate: -360,
                  scale: state === 'listening' ? [1, 1.09, 1] : 1,
                }
          }
          transition={{
            rotate: { duration: innerDuration, repeat: Infinity, ease: 'linear' },
            scale: { duration: 1.2, repeat: Infinity, ease: 'easeInOut' },
          }}
        >
          <ellipse
            cx="32"
            cy="32"
            rx="19"
            ry="13"
            transform="rotate(30 32 32)"
            stroke="url(#bloomCoreGradB)"
            strokeWidth="1.25"
            opacity={isActive ? 0.85 : 0.45}
          />
          <ellipse
            cx="32"
            cy="32"
            rx="19"
            ry="13"
            transform="rotate(-30 32 32)"
            stroke="url(#bloomCoreGradA)"
            strokeWidth="1.25"
            opacity={isActive ? 0.85 : 0.45}
          />
        </motion.g>

        {/* Center intelligence prism */}
        <motion.g
          style={{ originX: '32px', originY: '32px' }}
          animate={
            prefersReduced
              ? undefined
              : state === 'thinking' || state === 'generating'
              ? { scale: [0.9, 1.12, 0.9] }
              : state === 'listening'
              ? { scale: [1, 1.2, 1] }
              : { scale: [0.97, 1.04, 0.97] }
          }
          transition={{
            duration: state === 'listening' ? 0.9 : isActive ? 1.8 : 4,
            repeat: Infinity,
            ease: 'easeInOut',
          }}
        >
          <path
            d="M32 20L40 32L32 44L24 32Z"
            fill="url(#bloomCoreGradA)"
            fillOpacity={isActive ? 0.35 : 0.2}
            stroke="url(#bloomCoreGradA)"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <circle cx="32" cy="32" r="3.4" fill="#22D3EE" />
        </motion.g>
      </svg>
    </div>
  );
};
