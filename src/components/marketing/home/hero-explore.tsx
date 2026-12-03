"use client";

import { appHref } from "@/lib/app-links";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import { CopyPromptButton } from "./copy-prompt";
import { primary } from "./ui";
import { useCalm } from "./use-calm";
import { noise } from "./math";
import { useCase } from "./case-state";
import { Robot } from "./hero-options";
import { useCell } from "./use-grid";

// Four more hero directions, picked with ?hero=12..15 while they are compared: the Dissolve mark
// as living pixels, a terminal that types a run and explains it, a heartbeat monitor of the
// run, and tools orbiting the agent. Colours stay ink, cream and yellow, with red for the failure.

const INK = "#090909";
const CREAM = "#eceae3";
const YELLOW = "#f4d44d";
const RED = "#ff4d3d";

type Draw = (ctx: CanvasRenderingContext2D, w: number, h: number, t: number, mouse: { x: number; y: number }) => void;

/** Sizes a canvas to its parent and calls `draw` every frame with the pointer in canvas px. */
function useLoop(ref: React.RefObject<HTMLCanvasElement | null>, draw: Draw, calm: boolean) {
  const drawRef = useRef(draw);
  useEffect(() => {
    drawRef.current = draw;
  });
  useEffect(() => {
    const canvas = ref.current;
    const host = canvas?.parentElement;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !host || !ctx) return;
    let w = 0;
    let h = 0;
    let raf = 0;
    let mouse = { x: -9999, y: -9999 };
    const start = performance.now();
    const size = () => {
      const dpr = window.devicePixelRatio || 1;
      const b = host.getBoundingClientRect();
      w = b.width;
      h = b.height;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    const frame = (now: number) => {
      ctx.fillStyle = INK;
      ctx.fillRect(0, 0, w, h);
      drawRef.current(ctx, w, h, calm ? 60 : (now - start) / 1000, mouse);
      if (!calm) raf = requestAnimationFrame(frame);
    };
    const onMove = (e: PointerEvent) => {
      const b = host.getBoundingClientRect();
      mouse = { x: e.clientX - b.left, y: e.clientY - b.top };
    };
    const onLeave = () => {
      mouse = { x: -9999, y: -9999 };
    };
    size();
    const ro = new ResizeObserver(size);
    ro.observe(host);
    window.addEventListener("pointermove", onMove);
    document.addEventListener("pointerleave", onLeave);
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerleave", onLeave);
    };
  }, [ref, calm]);
}

function Actions() {
  return (
    <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-6">
      <Link href={appHref("/sign-up")} className={primary("ink")}>
        Start free <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
      </Link>
      <CopyPromptButton label="Or copy the setup prompt" className="inline-flex min-h-11 items-center gap-2 font-mono text-[11px] uppercase tracking-[0.14em] text-[#eceae3]/75 underline decoration-[#eceae3]/30 underline-offset-4 transition-colors hover:text-[#eceae3]" />
    </div>
  );
}

/** Copy on the left, the art filling the right; on phones the art sits under the copy. */
function Split({ eyebrow, children }: { eyebrow: string; children: ReactNode }) {
  return (
    <section className="relative isolate flex min-h-[calc(100svh-4rem)] items-center overflow-hidden bg-[#090909] text-[#eceae3]" aria-labelledby="hero-title">
      <div className="mx-auto grid w-full max-w-[1440px] items-center gap-10 px-5 py-12 md:px-10 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
        <div className="relative z-10">
          <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#eceae3]/60 md:text-[11px]">{eyebrow}</p>
          <h1 id="hero-title" className="mt-5 max-w-[10ch] font-pixel text-[clamp(3.2rem,min(7.4vw,13svh),7.75rem)] normal-case leading-[0.86] tracking-[-0.07em]">
            See the step that broke<span className="text-[#f4d44d]">.</span>
          </h1>
          <p className="mt-6 max-w-[28rem] text-base leading-7 text-[#eceae3]/80 md:text-lg md:leading-8">Uncoil records every step your AI agent takes and shows you the one that caused the failure.</p>
          <Actions />
        </div>
        {children}
      </div>
    </section>
  );
}

// ── 12. Mark: the Dissolve logo as a living thing that breaks and puts itself back ──────────

const BARS = [
  { y: 0, w: 50 },
  { y: 14, w: 26 },
  { y: 28, w: 18 },
];
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const MARK: { x: number; y: number; bar: number }[] = [];
BARS.forEach(({ y: y0, w }, bar) => {
  for (let y = y0; y < y0 + 10; y++)
    for (let x = 50 - w; x < 50; x++) {
      const f = (x - (50 - w) + 0.5) / w;
      if (BAYER[(y % 4) * 4 + (x % 4)] / 16 < f * 1.9 - 0.15) MARK.push({ x, y, bar });
    }
});

export function HeroMark() {
  const calm = useCalm();
  const ref = useRef<HTMLCanvasElement>(null);
  const parts = useRef<{ x: number; y: number; vx: number; vy: number }[]>([]);
  useLoop(
    ref,
    (ctx, w, h, t, mouse) => {
      const cell = Math.max(4, Math.floor(Math.min((w * 0.86) / 50, (h * 0.8) / 38)));
      const ox = Math.round((w - cell * 50) / 2);
      const oy = Math.round((h - cell * 38) / 2);
      if (parts.current.length !== MARK.length) parts.current = MARK.map(() => ({ x: Math.random() * w, y: Math.random() * h, vx: 0, vy: 0 }));
      const L = 9;
      const s = t % L;
      // 0-2.4 the mark streams together from dust, left to right; 4.6 the middle bar fails and
      // drops; 6.2 it is pulled back up, lit; 8.2 it all scatters into dust again.
      MARK.forEach((m, i) => {
        const p = parts.current[i];
        const homeX = ox + m.x * cell;
        const homeY = oy + m.y * cell;
        const arrive = (m.x / 50) * 1.4;
        let tx = homeX;
        let ty = homeY;
        let k = s > arrive ? 0.12 : 0;
        const failed = m.bar === 1 && s > 4.6 && s < 6.2;
        if (failed) {
          ty = homeY + cell * 14 + (noise(i * 0.7, 4) - 0.5) * cell * 10;
          tx = homeX + (noise(i * 0.3, 9) - 0.5) * cell * 12;
          k = 0.05;
        }
        if (s > 8.2) {
          tx = homeX + (noise(i * 0.13, 2) - 0.5) * w * 0.9;
          ty = homeY + (noise(i * 0.17, 6) - 0.5) * h * 0.9;
          k = 0.02;
        }
        if (s < arrive) {
          p.vx += (noise(i * 0.1 + t * 0.4, 1) - 0.5) * 0.6;
          p.vy += (noise(i * 0.1 + t * 0.4, 3) - 0.5) * 0.6;
        }
        const dx = p.x - mouse.x;
        const dy = p.y - mouse.y;
        const d = Math.hypot(dx, dy);
        if (d < 120 && d > 0) {
          p.vx += (dx / d) * (1 - d / 120) * 5;
          p.vy += (dy / d) * (1 - d / 120) * 5;
        }
        p.vx = (p.vx + (tx - p.x) * k) * 0.82;
        p.vy = (p.vy + (ty - p.y) * k) * 0.82;
        p.x += p.vx;
        p.y += p.vy;
        const lit = m.bar === 1 && s > 6.2 && s < 8.2;
        ctx.fillStyle = failed ? RED : lit ? CREAM : YELLOW;
        ctx.fillRect(Math.round(p.x / 2) * 2, Math.round(p.y / 2) * 2, cell - 1, cell - 1);
      });
    },
    calm,
  );
  return (
    <Split eyebrow="AI agent observability">
      <div className="relative h-[clamp(20rem,62svh,40rem)]">
        <canvas ref={ref} className="absolute inset-0" aria-hidden="true" />
      </div>
    </Split>
  );
}

// ── 13. Terminal: a run types itself out, fails, and Uncoil explains it ─────────────────────

export function HeroTerminal() {
  const calm = useCalm();
  const story = useCase();
  const cell = useCell();
  const [t, setT] = useState(calm ? 99 : 0);
  useEffect(() => {
    if (calm) return;
    const start = performance.now();
    const id = window.setInterval(() => setT(((performance.now() - start) / 1000) % 15), 60);
    return () => window.clearInterval(id);
  }, [calm]);
  const s = story.steps;
  const ci = story.cause === 6 ? 3 : story.cause - 1;
  const lines: { at: number; text: string; tone?: "red" | "dim" | "yellow" | "cmd" }[] = [
    { at: 0, text: `$ run ${story.agent}`, tone: "cmd" },
    { at: 0.9, text: `  ${s[1].name.padEnd(18)} ${s[1].note}` },
    { at: 1.6, text: `  ${s[2].name.padEnd(18)} ${s[2].note}` },
    { at: 2.3, text: `  ${s[3].name.padEnd(18)} ${s[3].note}` },
    { at: 3.0, text: `  ${s[4].name.padEnd(18)} ${s[4].note}` },
    { at: 3.8, text: `✗ ${s[5].name.padEnd(18)} ${story.failShort}`, tone: "red" },
    { at: 5.2, text: `$ uncoil why`, tone: "cmd" },
    { at: 6.4, text: `  failed at   ${s[5].name}`, tone: "dim" },
    { at: 7.0, text: `  caused by   ${s[ci].name} · ${story.causeShort}`, tone: "yellow" },
    { at: 7.6, text: `  cost        ${story.fix.before}`, tone: "dim" },
  ];
  const typed = (l: (typeof lines)[number]) => {
    if (l.tone !== "cmd") return l.text;
    const n = Math.max(0, Math.floor((t - l.at) * 22));
    return l.text.slice(0, n);
  };
  const lit = t > 7;
  return (
    <Split eyebrow="Trace every agent run">
      <figure className="relative" aria-label={`Terminal: ${story.agent} failed at ${s[5].name}; Uncoil says the cause was ${s[ci].name}`}>
        <div className="absolute -top-[calc(var(--c)*13)] right-8" style={{ ["--c" as string]: `${cell}px` }}>
          <Robot cell={cell} alert={t > 3.8 && t < 7} />
        </div>
        <div className="border-2 border-[#eceae3] bg-[#090909] shadow-[12px_12px_0_0_#f4d44d]">
          <div className="flex items-center gap-2 border-b-2 border-[#eceae3] px-4 py-2.5 font-mono text-[11px] uppercase tracking-[0.14em] text-[#eceae3]/70">
            <span className="size-2.5 bg-[#eceae3]" />
            <span className="size-2.5 border border-[#eceae3]" />
            <span className="size-2.5 border border-[#eceae3]" />
            <span className="ml-3">~/agents · uncoil</span>
          </div>
          <pre className="min-h-[22rem] whitespace-pre-wrap px-5 py-5 font-mono text-[13px] leading-[1.9] md:text-[14px]">
            {lines
              .filter((l) => t >= l.at)
              .map((l, i) => {
                const cause = lit && l.text.includes(s[ci].name) && !l.tone;
                return (
                  <div key={i} className={`${l.tone === "red" ? "text-[#ff4d3d]" : l.tone === "yellow" ? "text-[#f4d44d]" : l.tone === "dim" ? "text-[#eceae3]/70" : ""} ${cause ? "bg-[#f4d44d] text-black" : ""} transition-colors duration-500`}>
                    {typed(l)}
                  </div>
                );
              })}
            <span className="inline-block h-[1.1em] w-[0.6em] translate-y-[0.2em] animate-pulse bg-[#eceae3]" />
          </pre>
        </div>
      </figure>
    </Split>
  );
}

// ── 14. Pulse: the run as a heartbeat on a monitor that flatlines where it failed ───────────

export function HeroPulse() {
  const calm = useCalm();
  const story = useCase();
  const ref = useRef<HTMLCanvasElement>(null);
  const ci = story.cause === 6 ? 3 : story.cause - 1;
  useLoop(
    ref,
    (ctx, w, h, t) => {
      const C = 5;
      const base = Math.round(h * 0.55 / C) * C;
      const L = 10;
      const s = t % L;
      const beats = 6;
      const span = w / (beats + 1.2);
      // Height of each beat's spike: the cause is a short, wrong-way blip; the failure is a flatline.
      const shape = (x: number) => {
        const i = Math.floor(x / span - 0.6);
        const f = x / span - 0.6 - i;
        if (i < 0 || i >= beats) return 0;
        if (i === 5) return 0;
        const amp = i === ci ? -0.35 : 1;
        if (f > 0.4 && f < 0.48) return amp * ((f - 0.4) / 0.08);
        if (f >= 0.48 && f < 0.56) return amp * (1 - (f - 0.48) / 0.08) * 1.6 - amp * 0.6;
        if (f >= 0.56 && f < 0.62) return -amp * 0.6 * (1 - (f - 0.56) / 0.06);
        return 0;
      };
      const head = Math.min(w, (s / 6) * w);
      ctx.font = `11px ${getComputedStyle(ctx.canvas).fontFamily}`;
      for (let x = 0; x < head; x += C) {
        const y = base - Math.round((shape(x) * h * 0.28) / C) * C;
        const age = (head - x) / w;
        const failZone = x > span * 5.6;
        ctx.fillStyle = failZone && s > 5 ? RED : age < 0.08 ? CREAM : `rgba(236,234,227,${Math.max(0.35, 1 - age)})`;
        ctx.fillRect(x, y, C - 1, C - 1);
        // Fill vertical gaps so the line stays one stroke.
        const ny = base - Math.round((shape(x + C) * h * 0.28) / C) * C;
        for (let yy = Math.min(y, ny); yy < Math.max(y, ny); yy += C) ctx.fillRect(x, yy, C - 1, C - 1);
      }
      // Step names over each beat.
      for (let i = 0; i < beats; i++) {
        const x = (i + 0.6 + 0.48) * span;
        if (x > head) continue;
        const cause = i === ci && s > 7;
        ctx.fillStyle = i === 5 ? RED : cause ? YELLOW : "rgba(236,234,227,0.6)";
        ctx.fillText(story.steps[i].name, x - 30, base - h * 0.34);
        if (cause) {
          ctx.strokeStyle = YELLOW;
          ctx.lineWidth = 3;
          ctx.strokeRect(x - 40, base - h * 0.3, 80, h * 0.4);
        }
      }
      if (s > 6 && s < 7) {
        // The trace back: a yellow head sweeping from the flatline to the cause.
        const k = s - 6;
        const x = span * 5.6 + ((ci + 0.6 + 0.48) * span - span * 5.6) * k;
        ctx.fillStyle = YELLOW;
        ctx.fillRect(x, base - 10, 10, 20);
      }
      ctx.fillStyle = s > 5 ? RED : CREAM;
      ctx.fillText(s > 5 ? `${story.steps[5].name} · ${story.failShort}` : `recording · ${story.agent}`, 0, h - 14);
      if (s > 7) {
        ctx.fillStyle = YELLOW;
        ctx.fillText(`the cause · ${story.steps[ci].name} · ${story.causeShort}`, 0, h - 34);
      }
    },
    calm,
  );
  return (
    <Split eyebrow="Your agent's vital signs">
      <div className="relative h-[clamp(18rem,52svh,34rem)] border-2 border-[#eceae3] p-0">
        <div className="absolute inset-4">
          <canvas ref={ref} className="absolute inset-0 font-mono" aria-hidden="true" />
        </div>
      </div>
    </Split>
  );
}

// ── 15. Orbit: the agent at the centre, its tools circling, calls flying between them ──────

export function HeroOrbit() {
  const calm = useCalm();
  const story = useCase();
  const ref = useRef<HTMLCanvasElement>(null);
  const ci = story.cause === 6 ? 3 : story.cause - 1;
  useLoop(
    ref,
    (ctx, w, h, t, mouse) => {
      const cx = w / 2;
      const cy = h / 2;
      const tilt = 0.42 + (mouse.y > -999 ? (mouse.y / h - 0.5) * 0.25 : 0);
      const L = 12;
      const s = t % L;
      const tools = story.steps.slice(1);
      ctx.font = `11px ${getComputedStyle(ctx.canvas).fontFamily}`;
      const R = Math.min(w, h / tilt) * 0.44;
      const pos = tools.map((_, i) => {
        const r = R * (0.42 + i * 0.14);
        const a = t * (0.35 - i * 0.04) + i * 1.3;
        return { x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r * tilt, r, depth: Math.sin(a) };
      });
      // Orbits as pixel ellipses.
      ctx.fillStyle = "rgba(236,234,227,0.28)";
      pos.forEach(({ r }) => {
        for (let k = 0; k < 160; k++) {
          const a = (k / 160) * Math.PI * 2;
          ctx.fillRect(Math.round(cx + Math.cos(a) * r), Math.round(cy + Math.sin(a) * r * tilt), 2, 2);
        }
      });
      // The agent: a pixel core that pulses.
      const core = 22 + Math.round(Math.sin(t * 3) * 2);
      ctx.fillStyle = CREAM;
      ctx.fillRect(cx - core / 2, cy - core / 2, core, core);
      ctx.fillStyle = INK;
      ctx.fillRect(cx - 6, cy - 4, 4, 4);
      ctx.fillRect(cx + 2, cy - 4, 4, 4);
      // Calls: one at a time, out to each tool in order, the last one fails.
      const active = Math.min(4, Math.floor(s / 1.4));
      const k = (s % 1.4) / 1.4;
      const failed = s > 7;
      tools.forEach((tool, i) => {
        const p = pos[i];
        const isCause = i + 1 === ci && s > 9;
        const isFail = i === 4 && failed;
        const size = 10 + Math.round(p.depth * 3);
        ctx.fillStyle = isFail ? RED : isCause ? YELLOW : CREAM;
        const jx = isFail && s < 7.6 ? Math.round(Math.sin(t * 60) * 3) : 0;
        ctx.fillRect(p.x - size / 2 + jx, p.y - size / 2, size, size);
        if (isCause) {
          ctx.strokeStyle = YELLOW;
          ctx.lineWidth = 2;
          ctx.strokeRect(p.x - size, p.y - size, size * 2, size * 2);
        }
        ctx.fillStyle = isFail ? RED : isCause ? YELLOW : "rgba(236,234,227,0.75)";
        ctx.fillText(isCause ? `${tool.name} · the cause` : isFail ? `${tool.name} · failed` : tool.name, p.x + size, p.y - size);
      });
      if (!failed && s < 7) {
        const p = pos[active];
        const out = k < 0.5;
        const f = out ? k * 2 : 2 - k * 2;
        ctx.fillStyle = active === 4 && !out ? RED : CREAM;
        ctx.fillRect(cx + (p.x - cx) * f - 3, cy + (p.y - cy) * f - 3, 6, 6);
      }
      if (s > 7.6 && s < 9) {
        // The trace back: a yellow spark from the failed tool to the cause.
        const a = pos[4];
        const b = pos[ci - 1] ?? pos[0];
        const f = (s - 7.6) / 1.4;
        ctx.fillStyle = YELLOW;
        ctx.fillRect(a.x + (b.x - a.x) * f - 4, a.y + (b.y - a.y) * f - 4, 8, 8);
      }
    },
    calm,
  );
  return (
    <Split eyebrow="Every tool call, traced">
      <div className="relative h-[clamp(20rem,62svh,40rem)]">
        <canvas ref={ref} className="absolute inset-0 font-mono" aria-hidden="true" />
      </div>
    </Split>
  );
}
