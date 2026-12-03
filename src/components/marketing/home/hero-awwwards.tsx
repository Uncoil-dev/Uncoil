"use client";

import { appHref } from "@/lib/app-links";
import Link from "next/link";
import { useEffect, useRef } from "react";
import { ArrowRight } from "lucide-react";
import { motion } from "framer-motion";
import { CopyPromptButton } from "./copy-prompt";
import { primary } from "./ui";
import { useCalm } from "./use-calm";
import { useCase } from "./case-state";

// An editorial hero: the headline fills the screen, and its last word is made of pixels that
// shatter when the run breaks, drift away from the pointer and snap back into place, the way
// Uncoil puts a broken run back together. A ticker of agent events runs along the bottom.

type P = { hx: number; hy: number; x: number; y: number; vx: number; vy: number };

const CELL = 7;
const BREAK_EVERY = 7;

function useShatter(wordRef: React.RefObject<HTMLSpanElement | null>, canvasRef: React.RefObject<HTMLCanvasElement | null>, calm: boolean) {
  useEffect(() => {
    const word = wordRef.current;
    const canvas = canvasRef.current;
    const host = canvas?.parentElement;
    const ctx = canvas?.getContext("2d");
    if (!word || !canvas || !host || !ctx) return;
    let parts: P[] = [];
    let raf = 0;
    let mouse = { x: -9999, y: -9999 };
    const start = performance.now();
    let lastBreak = -1;

    const build = () => {
      const dpr = window.devicePixelRatio || 1;
      const box = host.getBoundingClientRect();
      canvas.width = Math.round(box.width * dpr);
      canvas.height = Math.round(box.height * dpr);
      canvas.style.width = `${box.width}px`;
      canvas.style.height = `${box.height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      // Draw the word off screen in its own font, then keep one particle per filled cell.
      const r = word.getBoundingClientRect();
      const cs = getComputedStyle(word);
      const off = document.createElement("canvas");
      off.width = Math.ceil(r.width + parseFloat(cs.fontSize));
      off.height = Math.ceil(r.height);
      const o = off.getContext("2d");
      if (!o) return;
      o.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      // Match the headline's tight tracking, or the drawn word comes out wider than the real one.
      (o as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = cs.letterSpacing;
      o.textBaseline = "alphabetic";
      o.fillStyle = "#fff";
      const m = o.measureText(word.textContent ?? "");
      o.fillText(word.textContent ?? "", 0, (off.height + m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
      const data = o.getImageData(0, 0, off.width, off.height).data;
      const ox = r.left - box.left;
      const oy = r.top - box.top;
      const next: P[] = [];
      for (let y = 0; y < off.height; y += CELL)
        for (let x = 0; x < off.width; x += CELL)
          if (data[((y + (CELL >> 1)) * off.width + x + (CELL >> 1)) * 4 + 3] > 128) {
            const hx = ox + x;
            const hy = oy + y;
            next.push({ hx, hy, x: hx, y: hy, vx: 0, vy: 0 });
          }
      parts = next;
    };

    const frame = (now: number) => {
      const t = (now - start) / 1000;
      const box = host.getBoundingClientRect();
      ctx.clearRect(0, 0, box.width, box.height);
      // Every few seconds the word breaks apart, then pulls itself back together.
      const lap = Math.floor(t / BREAK_EVERY);
      const into = t - lap * BREAK_EVERY;
      if (!calm && lap !== lastBreak && into > 1.2) {
        lastBreak = lap;
        for (const p of parts) {
          const a = Math.random() * Math.PI * 2;
          const f = 6 + Math.random() * 14;
          p.vx += Math.cos(a) * f;
          p.vy += Math.sin(a) * f - 4;
        }
      }
      const broken = !calm && into > 1.2 && into < 2.4;
      const n = parts.length;
      for (let i = 0; i < n; i++) {
        const p = parts[i];
        const dx = p.x - mouse.x;
        const dy = p.y - mouse.y;
        const d2 = dx * dx + dy * dy;
        if (!calm && d2 < 140 * 140) {
          const f = (1 - Math.sqrt(d2) / 140) * 2.2;
          p.vx += (dx / (Math.sqrt(d2) + 0.01)) * f;
          p.vy += (dy / (Math.sqrt(d2) + 0.01)) * f;
        }
        // While broken the pull home is weak, so the pieces hang apart for a moment.
        const k = broken ? 0.004 : 0.06;
        p.vx = (p.vx + (p.hx - p.x) * k) * 0.84;
        p.vy = (p.vy + (p.hy - p.y) * k) * 0.84;
        p.x += p.vx;
        p.y += p.vy;
        const far = Math.abs(p.x - p.hx) + Math.abs(p.y - p.hy);
        ctx.fillStyle = far > 24 && broken ? "#ff4d3d" : "#eceae3";
        ctx.fillRect(Math.round(p.x), Math.round(p.y), CELL - 1, CELL - 1);
      }
      raf = requestAnimationFrame(frame);
    };

    const onMove = (e: PointerEvent) => {
      const box = host.getBoundingClientRect();
      mouse = { x: e.clientX - box.left, y: e.clientY - box.top };
    };
    const onLeave = () => {
      mouse = { x: -9999, y: -9999 };
    };
    const ro = new ResizeObserver(build);
    document.fonts.ready.then(() => {
      build();
      ro.observe(host);
      raf = requestAnimationFrame(frame);
    });
    // The headline slides in on load; measure the word again once it has settled.
    const settle = window.setTimeout(build, 1500);
    host.addEventListener("pointermove", onMove);
    host.addEventListener("pointerleave", onLeave);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(settle);
      ro.disconnect();
      host.removeEventListener("pointermove", onMove);
      host.removeEventListener("pointerleave", onLeave);
    };
  }, [wordRef, canvasRef, calm]);
}

const LINE_IN = (i: number) => ({
  initial: { y: "105%" },
  animate: { y: "0%" },
  transition: { duration: 1, delay: 0.15 + i * 0.12, ease: [0.23, 1, 0.32, 1] as const },
});

export function HeroAwwwards() {
  const calm = useCalm();
  const story = useCase();
  const wordRef = useRef<HTMLSpanElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useShatter(wordRef, canvasRef, calm);
  const s = story.steps;
  const events = [
    `${s[1].name} · ${s[1].note}`,
    `${s[2].name} · ${s[2].note}`,
    `${s[3].name} · ${s[3].note}`,
    `${s[4].name} · ${s[4].note}`,
    `${s[5].name} · ${story.failShort}`,
    `cause found · ${s[story.cause === 6 ? 3 : story.cause - 1].name}`,
  ];

  return (
    <section className="relative isolate flex min-h-[calc(100svh-4rem)] flex-col overflow-hidden bg-[#090909] text-[#eceae3]" aria-labelledby="hero-title">
      <canvas ref={canvasRef} className="pointer-events-none absolute inset-0 z-10" aria-hidden="true" />

      <div className="flex items-start justify-between px-5 pt-6 font-mono text-[10px] uppercase tracking-[0.16em] text-[#eceae3]/60 md:px-10 md:pt-8 md:text-[11px]">
        <span>AI agent observability</span>
        <span className="hidden md:inline">Traces · Cost · Evals · Alerts</span>
        <span>Est. Oslo</span>
      </div>

      <h1 id="hero-title" className="mt-[clamp(1.5rem,5svh,4rem)] px-5 font-pixel text-[clamp(3.6rem,min(16vw,26svh),17rem)] normal-case leading-[0.84] tracking-[-0.075em] md:px-10">
        <span className="block overflow-hidden pb-[0.06em]">
          <motion.span className="block" {...(calm ? {} : LINE_IN(0))}>See the step</motion.span>
        </span>
        <span className="block overflow-hidden pb-[0.06em]">
          <motion.span className="block" {...(calm ? {} : LINE_IN(1))}>
            that <span ref={wordRef} className="text-transparent">broke</span>
            <span className="text-[#f4d44d]">.</span>
          </motion.span>
        </span>
      </h1>

      <div className="mt-[clamp(1.5rem,5svh,3.5rem)] grid gap-8 px-5 md:grid-cols-[minmax(0,1fr)_auto] md:items-end md:px-10">
        <p className="max-w-[28rem] text-base leading-7 text-[#eceae3]/80 md:text-lg md:leading-8">
          Uncoil records every step your AI agent takes and shows you the one that caused the failure.
        </p>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-6">
          <CopyPromptButton label="Copy the setup prompt" className="order-2 inline-flex min-h-11 items-center gap-2 font-mono text-[11px] uppercase tracking-[0.14em] text-[#eceae3]/75 underline decoration-[#eceae3]/30 underline-offset-4 transition-colors hover:text-[#eceae3] sm:order-1" />
          <Link href={appHref("/sign-up")} className={`order-1 sm:order-2 ${primary("ink")}`}>
            Start free <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
          </Link>
        </div>
      </div>

      <div className="mt-auto overflow-hidden border-y-2 border-[#eceae3] py-3 font-mono text-[11px] uppercase tracking-[0.16em]" aria-hidden="true">
        <motion.div className="flex w-max gap-10 whitespace-nowrap" animate={calm ? undefined : { x: ["0%", "-50%"] }} transition={{ duration: 28, ease: "linear", repeat: Infinity }}>
          {[...events, ...events, ...events, ...events].map((e, i) => (
            <span key={i} className={`flex items-center gap-3 ${e.startsWith("cause") ? "text-[#f4d44d]" : e.includes(story.failShort) ? "text-[#ff4d3d]" : "text-[#eceae3]/75"}`}>
              <span className="size-1.5 bg-current" />
              {e}
            </span>
          ))}
        </motion.div>
      </div>
    </section>
  );
}
