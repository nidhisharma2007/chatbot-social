import React, { useEffect, useRef } from 'react';
import { motion, useReducedMotion } from 'motion/react';

interface InteractiveBackdropProps {
  theme: 'light' | 'dark';
}

interface NodeParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  baseAlpha: number;
}

export const InteractiveBackdrop: React.FC<InteractiveBackdropProps> = ({ theme }) => {
  const prefersReduced = useReducedMotion();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const glowRef = useRef<HTMLDivElement | null>(null);
  const parallaxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const pointer = { x: width * 0.55, y: height * 0.35, active: false };

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();

    const nodeCount = Math.min(54, Math.max(24, Math.floor((width * height) / 28000)));
    const nodes: NodeParticle[] = Array.from({ length: nodeCount }, () => ({
      x: Math.random() * width,
      y: Math.random() * height,
      vx: (Math.random() - 0.5) * 0.32,
      vy: (Math.random() - 0.5) * 0.32,
      radius: 1.3 + Math.random() * 1.7,
      baseAlpha: 0.24 + Math.random() * 0.34,
    }));

    const onPointerMove = (e: MouseEvent) => {
      pointer.x = e.clientX;
      pointer.y = e.clientY;
      pointer.active = true;
      if (glowRef.current) {
        glowRef.current.style.transform = `translate3d(${e.clientX - 320}px, ${e.clientY - 320}px, 0)`;
        glowRef.current.style.opacity = '1';
      }
      if (parallaxRef.current && !reducedMotion) {
        const nx = (e.clientX / Math.max(width, 1) - 0.5) * 22;
        const ny = (e.clientY / Math.max(height, 1) - 0.5) * 22;
        parallaxRef.current.style.transform = `translate3d(${-nx}px, ${-ny}px, 0)`;
      }
    };

    const onPointerLeave = () => {
      pointer.active = false;
      if (glowRef.current) {
        glowRef.current.style.opacity = '0.45';
      }
    };

    window.addEventListener('resize', resize);
    window.addEventListener('mousemove', onPointerMove, { passive: true });
    document.addEventListener('mouseleave', onPointerLeave);

    let rafId = 0;

    const renderFrame = () => {
      ctx.clearRect(0, 0, width, height);

      const isDark = theme === 'dark';
      const cyanColor = isDark ? '34, 211, 238' : '8, 145, 178';
      const slateColor = isDark ? '148, 163, 184' : '100, 116, 139';
      const maxDist = 150;
      const pointerDist = 200;

      if (!reducedMotion) {
        for (const n of nodes) {
          if (pointer.active) {
            const dx = pointer.x - n.x;
            const dy = pointer.y - n.y;
            const dist = Math.hypot(dx, dy);
            if (dist < pointerDist && dist > 12) {
              const force = (1 - dist / pointerDist) * 0.018;
              n.vx += (dx / dist) * force;
              n.vy += (dy / dist) * force;
            }
          }

          n.vx *= 0.992;
          n.vy *= 0.992;

          const speed = Math.hypot(n.vx, n.vy);
          if (speed < 0.12) {
            n.vx += (Math.random() - 0.5) * 0.025;
            n.vy += (Math.random() - 0.5) * 0.025;
          } else if (speed > 0.85) {
            n.vx = (n.vx / speed) * 0.85;
            n.vy = (n.vy / speed) * 0.85;
          }

          n.x += n.vx;
          n.y += n.vy;

          if (n.x < -20) n.x = width + 20;
          if (n.x > width + 20) n.x = -20;
          if (n.y < -20) n.y = height + 20;
          if (n.y > height + 20) n.y = -20;
        }
      }

      for (let i = 0; i < nodes.length; i++) {
        const a = nodes[i];
        for (let j = i + 1; j < nodes.length; j++) {
          const b = nodes[j];
          const dist = Math.hypot(a.x - b.x, a.y - b.y);
          if (dist < maxDist) {
            const alpha = (1 - dist / maxDist) * (isDark ? 0.13 : 0.12);
            ctx.strokeStyle = `rgba(${slateColor}, ${alpha.toFixed(3)})`;
            ctx.lineWidth = 0.75;
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.stroke();
          }
        }

        if (pointer.active) {
          const pDist = Math.hypot(pointer.x - a.x, pointer.y - a.y);
          if (pDist < pointerDist) {
            const pAlpha = (1 - pDist / pointerDist) * (isDark ? 0.34 : 0.24);
            ctx.strokeStyle = `rgba(${cyanColor}, ${pAlpha.toFixed(3)})`;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(pointer.x, pointer.y);
            ctx.stroke();
          }
        }
      }

      for (const n of nodes) {
        const pDist = pointer.active ? Math.hypot(pointer.x - n.x, pointer.y - n.y) : 9999;
        const nearCursor = pDist < pointerDist;
        const alpha = nearCursor
          ? Math.min(0.85, n.baseAlpha + (1 - pDist / pointerDist) * 0.4)
          : n.baseAlpha;
        ctx.fillStyle = nearCursor
          ? `rgba(${cyanColor}, ${alpha.toFixed(3)})`
          : `rgba(${slateColor}, ${(alpha * 0.72).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(n.x, n.y, nearCursor ? n.radius * 1.35 : n.radius, 0, Math.PI * 2);
        ctx.fill();
      }

      if (!reducedMotion) {
        rafId = window.requestAnimationFrame(renderFrame);
      }
    };

    renderFrame();

    return () => {
      window.removeEventListener('resize', resize);
      window.removeEventListener('mousemove', onPointerMove);
      document.removeEventListener('mouseleave', onPointerLeave);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [theme]);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-gradient-to-br from-slate-50 via-cyan-50/35 to-slate-100 dark:from-[#050811] dark:via-[#081020] dark:to-[#050811]"
    >
      {/* Fine architectural grid + depth parallax */}
      <div
        ref={parallaxRef}
        className="absolute -inset-12 transition-transform duration-300 ease-out"
      >
        <div
          className="absolute inset-0 opacity-45 dark:opacity-30"
          style={{
            backgroundImage:
              theme === 'dark'
                ? 'linear-gradient(to right, rgba(148,163,184,0.06) 1px, transparent 1px), linear-gradient(to bottom, rgba(148,163,184,0.06) 1px, transparent 1px)'
                : 'linear-gradient(to right, rgba(100,116,139,0.08) 1px, transparent 1px), linear-gradient(to bottom, rgba(100,116,139,0.08) 1px, transparent 1px)',
            backgroundSize: '48px 48px',
          }}
        />
      </div>

      {/* Controlled ambient gradients (cyan / teal / subtle violet) */}
      <motion.div
        animate={
          prefersReduced
            ? undefined
            : {
                x: [0, 32, -16, 0],
                y: [0, -22, 16, 0],
                scale: [1, 1.06, 0.97, 1],
              }
        }
        transition={{ duration: 20, repeat: Infinity, ease: 'easeInOut' }}
        className="absolute -top-44 -right-24 h-[560px] w-[560px] rounded-full bg-cyan-400/12 blur-3xl dark:bg-cyan-500/10"
      />
      <motion.div
        animate={
          prefersReduced
            ? undefined
            : {
                x: [0, -26, 18, 0],
                y: [0, 24, -14, 0],
                scale: [1, 0.96, 1.05, 1],
              }
        }
        transition={{ duration: 24, repeat: Infinity, ease: 'easeInOut' }}
        className="absolute -bottom-48 -left-24 h-[560px] w-[560px] rounded-full bg-violet-400/10 blur-3xl dark:bg-violet-500/10"
      />

      {/* Soft cursor-following illumination */}
      <div
        ref={glowRef}
        className="absolute top-0 left-0 h-[640px] w-[640px] rounded-full bg-cyan-500/10 blur-3xl transition-opacity duration-500 dark:bg-cyan-400/10"
        style={{
          transform: 'translate3d(40vw, 25vh, 0)',
          opacity: 0.45,
        }}
      />

      {/* Subtle animated neural constellation */}
      <canvas ref={canvasRef} className="absolute inset-0 block h-full w-full" />
    </div>
  );
};
