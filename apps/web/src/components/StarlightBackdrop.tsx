"use client";

import { useEffect, useRef } from "react";

interface StarParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  phase: number;
  speed: number;
  bright: boolean;
}

/**
 * Crisp, zero-blotch Warm Ivory starlight & constellation canvas.
 * Keeps #FAF7F2 spotless while rendering sharp golden starlight motes.
 */
export function StarlightBackdrop() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const count = Math.min(72, Math.max(36, Math.floor((width * height) / 24000)));
    const stars: StarParticle[] = Array.from({ length: count }, (_, i) => ({
      x: Math.random() * width,
      y: Math.random() * height,
      vx: (Math.random() - 0.5) * 0.16,
      vy: -0.06 - Math.random() * 0.14,
      r: i % 6 === 0 ? 1.9 : 0.9 + Math.random() * 0.8,
      phase: Math.random() * Math.PI * 2,
      speed: 0.015 + Math.random() * 0.025,
      bright: i % 5 === 0,
    }));

    let mouseX = -9999;
    let mouseY = -9999;
    const onPointerMove = (e: PointerEvent) => {
      mouseX = e.clientX;
      mouseY = e.clientY;
    };
    const onPointerLeave = () => {
      mouseX = -9999;
      mouseY = -9999;
    };

    window.addEventListener("resize", resize);
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("pointerleave", onPointerLeave);

    let rafId = 0;

    const draw = () => {
      ctx.clearRect(0, 0, width, height);

      for (let i = 0; i < stars.length; i++) {
        const s = stars[i];
        if (!prefersReduced) {
          s.x += s.vx;
          s.y += s.vy;
          s.phase += s.speed;
          if (s.y < -10) s.y = height + 10;
          if (s.x < -10) s.x = width + 10;
          if (s.x > width + 10) s.x = -10;
        }

        const twinkle = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(s.phase));
        const alpha = s.bright ? 0.55 * twinkle : 0.32 * twinkle;

        // Subtle constellation line near pointer
        const dxM = s.x - mouseX;
        const dyM = s.y - mouseY;
        const distM = Math.hypot(dxM, dyM);
        if (distM < 135) {
          ctx.beginPath();
          ctx.moveTo(s.x, s.y);
          ctx.lineTo(mouseX, mouseY);
          ctx.strokeStyle = `rgba(180, 120, 32, ${(1 - distM / 135) * 0.16})`;
          ctx.lineWidth = 0.7;
          ctx.stroke();
        }

        // Crisp 4-point starlight on bright motes, sharp circle on fine motes
        if (s.bright) {
          ctx.save();
          ctx.translate(s.x, s.y);
          ctx.fillStyle = `rgba(196, 134, 34, ${alpha})`;
          ctx.beginPath();
          const arm = s.r * 2.4;
          const inner = s.r * 0.45;
          ctx.moveTo(0, -arm);
          ctx.lineTo(inner, -inner);
          ctx.lineTo(arm, 0);
          ctx.lineTo(inner, inner);
          ctx.lineTo(0, arm);
          ctx.lineTo(-inner, inner);
          ctx.lineTo(-arm, 0);
          ctx.lineTo(-inner, -inner);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        } else {
          ctx.beginPath();
          ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(180, 120, 32, ${alpha})`;
          ctx.fill();
        }
      }

      if (!prefersReduced) {
        rafId = requestAnimationFrame(draw);
      }
    };

    draw();

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerleave", onPointerLeave);
    };
  }, []);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 -z-10 overflow-hidden select-none"
    >
      {/* Silky Warm Ivory ambient glow */}
      <div className="animate-float-slow absolute -top-28 left-1/4 h-[28rem] w-[28rem] rounded-full bg-amber-200/15 blur-3xl" />
      <div
        className="animate-float-slow absolute -bottom-28 right-1/4 h-[24rem] w-[24rem] rounded-full bg-orange-100/20 blur-3xl"
        style={{ animationDelay: "3s" }}
      />
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />
    </div>
  );
}
