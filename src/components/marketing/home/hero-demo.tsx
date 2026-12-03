"use client";

import { appHref } from "@/lib/app-links";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { UncoilMark, dissolveCells } from "@/components/brand/uncoil-mark";
import { ArrowUpRight } from "lucide-react";
import { motion } from "framer-motion";
import { useCalm } from "./use-calm";
import { Actions, TITLE, useBeat } from "./hero-options";
import { useCase } from "./case-state";
import { BEATS, HERO_BEAT_LOOP, stepTone } from "./hero-clock";
import { EASE } from "./ui";

// Two heroes that show the real product: the live demo dashboard, framed in a window under
// the headline. On touch screens the frame does not take the finger, so the page still
// scrolls; a tap opens the demo full screen instead.

const DEMO = "/demo/project/tracing";

const COARSE = "(pointer: coarse)";
function useCoarse() {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia(COARSE);
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    },
    () => window.matchMedia(COARSE).matches,
    () => false,
  );
}

/** The live demo dashboard in a window frame. */
function DemoWindow({ glow }: { glow?: boolean }) {
  const coarse = useCoarse();
  const src = appHref(DEMO);
  return (
    <div className={`relative border-2 border-[#eceae3]/30 bg-[#090909] ${glow ? "shadow-[0_-40px_140px_-30px_rgba(244,212,77,0.45)]" : "shadow-[0_30px_120px_-20px_rgba(0,0,0,0.9)]"}`}>
      <div className="flex items-center justify-between gap-4 border-b-2 border-[#eceae3]/20 px-4 py-2.5 font-mono text-[10px] uppercase tracking-[0.16em] text-[#eceae3]/65">
        <span className="flex items-center gap-2"><span className="size-2 animate-pulse bg-[#f4d44d]" />Live demo · sample support agent</span>
        <a href={src} className="inline-flex items-center gap-1.5 hover:text-[#f4d44d]">Open full screen <ArrowUpRight className="size-3.5" aria-hidden="true" /></a>
      </div>
      <div className="relative">
        <iframe src={src} title="Uncoil live demo dashboard" loading="lazy" tabIndex={coarse ? -1 : 0} className={`block h-[min(78svh,760px)] w-full bg-[#090909] ${coarse ? "pointer-events-none" : ""}`} />
        {coarse && (
          <a href={src} className="absolute inset-0 flex items-end justify-center bg-gradient-to-t from-[#090909] via-transparent pb-8">
            <span className="border-2 border-[#eceae3] bg-[#090909] px-4 py-2.5 font-mono text-[11px] uppercase tracking-[0.14em] text-[#eceae3]">Tap to open the live demo</span>
          </a>
        )}
      </div>
    </div>
  );
}

/** A canvas that fills its parent at device pixels and calls `draw` every frame (once when calm). */
function useCanvas(ref: React.RefObject<HTMLCanvasElement | null>, draw: (ctx: CanvasRenderingContext2D, w: number, h: number, t: number) => void, calm: boolean) {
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
    const start = performance.now();
    const size = () => {
      const dpr = window.devicePixelRatio || 1;
      w = host.clientWidth;
      h = host.clientHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    const frame = () => {
      drawRef.current(ctx, w, h, (performance.now() - start) / 1000);
      if (!calm) raf = requestAnimationFrame(frame);
    };
    size();
    const ro = new ResizeObserver(() => {
      size();
      if (calm) frame();
    });
    ro.observe(host);
    frame();
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [ref, calm]);
}

const hash = (n: number) => {
  const s = Math.sin(n * 127.1) * 43758.5453;
  return s - Math.floor(s);
};

// ── 17. Beam: giant headline split by a shaft of yellow light that lands on the dashboard ──

export function HeroBeam() {
  const calm = useCalm();
  const ref = useRef<HTMLCanvasElement>(null);
  useCanvas(ref, (ctx, w, h, t) => {
    ctx.clearRect(0, 0, w, h);
    const cx = w * 0.5;
    const land = Math.min(h * 0.62, 640);
    // Wide soft halo where the beam meets the dashboard.
    const halo = ctx.createRadialGradient(cx, land, 0, cx, land, w * 0.45);
    halo.addColorStop(0, "rgba(244,212,77,0.40)");
    halo.addColorStop(0.35, "rgba(244,212,77,0.10)");
    halo.addColorStop(1, "rgba(244,212,77,0)");
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, w, h);
    // The beam: built from square pixels, dense in the core and breaking up at its edges.
    const cell = 6;
    const half = 54;
    for (let y = 0; y < land; y += cell) {
      const f = y / land;
      const spread = half * (0.35 + f * 0.9);
      for (let x = -spread; x <= spread; x += cell) {
        const d = Math.abs(x) / spread;
        const flicker = hash(Math.floor((x + 500) / cell) * 91 + Math.floor(y / cell) * 7 + Math.floor(t * 6));
        const a = (1 - d) ** 1.6 * (0.25 + f * 0.75);
        if (flicker > a * 1.25) continue;
        ctx.fillStyle = d < 0.18 ? `rgba(255,244,181,${0.55 + f * 0.45})` : `rgba(244,212,77,${0.25 + a * 0.6})`;
        ctx.fillRect(Math.round(cx + x), y, cell - 1, cell - 1);
      }
    }
    // A bright line where the light hits the frame.
    const g = ctx.createLinearGradient(cx - w * 0.3, 0, cx + w * 0.3, 0);
    g.addColorStop(0, "rgba(255,244,181,0)");
    g.addColorStop(0.5, "rgba(255,244,181,0.95)");
    g.addColorStop(1, "rgba(255,244,181,0)");
    ctx.fillStyle = g;
    ctx.fillRect(cx - w * 0.3, land - 1, w * 0.6, 2);
  }, calm);

  const fade = (d: number) => (calm ? {} : { initial: { opacity: 0, y: 24 }, animate: { opacity: 1, y: 0 }, transition: { duration: 1, delay: d, ease: EASE } });

  return (
    <section className="relative isolate overflow-hidden bg-[#090909] text-[#eceae3]" aria-labelledby="hero-title">
      <canvas ref={ref} className="pointer-events-none absolute inset-0 -z-10" aria-hidden="true" />
      <div className="mx-auto w-full max-w-[1440px] px-5 pt-10 md:px-10 md:pt-14">
        <h1 id="hero-title" className={`${TITLE} grid text-[clamp(3.2rem,10.5vw,10.5rem)] leading-[0.86]`}>
          <motion.span {...fade(0.05)} className="justify-self-start">See the step</motion.span>
          <motion.span {...fade(0.2)} className="justify-self-end">that broke<span className="text-[#f4d44d]">.</span></motion.span>
        </h1>
        <motion.div {...fade(0.4)} className="mt-6 flex flex-col items-start justify-between gap-2 md:flex-row md:items-end">
          <p className="max-w-[26rem] text-base leading-7 text-[#eceae3]/75 md:text-lg">Uncoil records every step your AI agent takes and points at the one that caused the failure.</p>
          <div className="-mt-6 md:mt-0"><Actions /></div>
        </motion.div>
      </div>
      <motion.div
        initial={calm ? false : { opacity: 0, y: 120 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 1.3, delay: 0.55, ease: EASE }}
        className="relative mx-auto mt-12 w-full max-w-[1320px] px-5 md:px-10"
      >
        <DemoWindow glow />
      </motion.div>
    </section>
  );
}

// ── 18. Night sky: a pixel night with the live dashboard rising out of it ───────────────────

export function HeroSky() {
  const calm = useCalm();
  const ref = useRef<HTMLCanvasElement>(null);
  useCanvas(ref, (ctx, w, h, t) => {
    const cell = 4;
    ctx.fillStyle = "#090909";
    ctx.fillRect(0, 0, w, h);
    // Stars: fixed places, each twinkling on its own beat; a few in yellow.
    const n = Math.round((w * h) / 5200);
    for (let i = 0; i < n; i++) {
      const x = Math.floor((hash(i + 1) * w) / cell) * cell;
      const y = Math.floor((hash(i + 7.3) * h * 0.8) / cell) * cell;
      // Keep the sky behind the headline and buttons clear.
      if (x > w * 0.22 && x < w * 0.78 && y > h * 0.12 && y < h * 0.42) continue;
      const tw = 0.5 + 0.5 * Math.sin(t * (0.6 + hash(i + 3) * 1.6) + i);
      const big = hash(i + 11) > 0.93;
      ctx.fillStyle = hash(i + 19) > 0.96 ? `rgba(244,212,77,${0.4 + tw * 0.6})` : `rgba(236,234,227,${0.15 + tw * 0.6})`;
      ctx.fillRect(x, y, big ? cell * 2 : cell, big ? cell * 2 : cell);
    }
    // Slow cloud banks: dithered cream bands that drift across.
    for (let b = 0; b < 4; b++) {
      const by = h * (0.18 + b * 0.16);
      const drift = (t * (6 + b * 3) + b * 300) % (w + 600);
      for (let x = -600; x < w + 600; x += cell) {
        const wx = x + drift - 600;
        const bump = Math.sin(x * 0.006 + b) * 30 + Math.sin(x * 0.017 + b * 2) * 14;
        const th = 26 + Math.sin(x * 0.01 + b * 5) * 18;
        if (th < 8) continue;
        for (let y = 0; y < th; y += cell) {
          const edge = Math.min(y, th - y) / (th / 2);
          if (hash(Math.floor(x / cell) * 13 + y + b * 1000) > edge * 0.5) continue;
          ctx.fillStyle = `rgba(236,234,227,${0.03 + edge * 0.05})`;
          ctx.fillRect(Math.round(wx / cell) * cell, Math.round((by + bump + y) / cell) * cell, cell, cell);
        }
      }
    }
    // A low moon behind the headline.
    const mx = w * 0.5;
    const my = h * 0.12;
    const mg = ctx.createRadialGradient(mx, my, 0, mx, my, 320);
    mg.addColorStop(0, "rgba(244,212,77,0.22)");
    mg.addColorStop(1, "rgba(244,212,77,0)");
    ctx.fillStyle = mg;
    ctx.fillRect(0, 0, w, h);
  }, calm);

  const fade = (d: number) => (calm ? {} : { initial: { opacity: 0, y: 20 }, animate: { opacity: 1, y: 0 }, transition: { duration: 1, delay: d, ease: EASE } });

  return (
    <section className="relative isolate overflow-hidden bg-[#090909] px-3 pt-3 text-[#eceae3] md:px-5 md:pt-5" aria-labelledby="hero-title">
      <div className="relative isolate overflow-hidden border-2 border-[#eceae3]/15">
        <canvas ref={ref} className="pointer-events-none absolute inset-0 -z-10" aria-hidden="true" />
        <div className="mx-auto flex max-w-[1100px] flex-col items-center px-5 pt-20 text-center md:pt-28">
          <motion.h1 {...fade(0.05)} id="hero-title" className={`${TITLE} max-w-[14ch] text-[clamp(3rem,7.4vw,7.5rem)]`}>
            See the step that broke<span className="text-[#f4d44d]">.</span>
          </motion.h1>
          <motion.p {...fade(0.2)} className="mt-6 max-w-[32rem] text-base leading-7 text-[#eceae3]/80 md:text-lg md:leading-8">
            Uncoil records every step your AI agent takes and points at the one that caused the failure.
          </motion.p>
          <motion.div {...fade(0.3)}><Actions center /></motion.div>
        </div>
        <motion.div
          initial={calm ? false : { opacity: 0, y: 140 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 1.3, delay: 0.5, ease: EASE }}
          className="relative mx-auto mt-16 w-full max-w-[1240px] px-4 md:px-10"
        >
          <DemoWindow />
        </motion.div>
      </div>
    </section>
  );
}

// ── 19. Streaks: a big plain headline, thin streaks of light, and the live dashboard below ──

const TABS = [
  ["Traces", "/demo/project/tracing"],
  ["Costs", "/demo/project/costs"],
  ["Overview", "/demo/project"],
] as const;

function TabbedDemo() {
  const coarse = useCoarse();
  const [tab, setTab] = useState(0);
  const src = appHref(TABS[tab][1]);
  return (
    <div className="border-2 border-[#eceae3]/20 bg-[#0c0c0b] shadow-[0_40px_120px_-30px_rgba(0,0,0,0.95)]">
      <div className="flex items-center justify-between gap-3 border-b-2 border-[#eceae3]/15 pr-3">
        <div role="tablist" aria-label="Demo page" className="flex">
          <span className="flex items-center border-r-2 border-[#eceae3]/15 px-4" aria-hidden="true"><UncoilMark className="h-3" /></span>
          {TABS.map(([name], i) => (
            <button key={name} type="button" role="tab" aria-selected={i === tab} onClick={() => setTab(i)} className={`relative min-h-11 px-4 font-mono text-[11px] uppercase tracking-[0.14em] transition-colors ${i === tab ? "text-[#eceae3]" : "text-[#eceae3]/50 hover:text-[#eceae3]"}`}>
              {name}
              {i === tab && <span className="absolute inset-x-3 -bottom-[2px] h-[2px] bg-[#f4d44d]" />}
            </button>
          ))}
        </div>
        <a href={src} className="hidden items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.16em] text-[#eceae3]/60 hover:text-[#f4d44d] sm:inline-flex">
          <span className="size-1.5 animate-pulse bg-[#f4d44d]" />Live demo, click around <ArrowUpRight className="size-3.5" aria-hidden="true" />
        </a>
      </div>
      <div className="relative">
        <iframe key={src} src={src} title="Uncoil live demo dashboard" loading="lazy" tabIndex={coarse ? -1 : 0} className={`block h-[min(80svh,780px)] w-full bg-[#090909] ${coarse ? "pointer-events-none" : ""}`} />
        {coarse && (
          <a href={src} className="absolute inset-0 flex items-end justify-center bg-gradient-to-t from-[#090909] via-transparent pb-8">
            <span className="border-2 border-[#eceae3] bg-[#090909] px-4 py-2.5 font-mono text-[11px] uppercase tracking-[0.14em] text-[#eceae3]">Tap to open the live demo</span>
          </a>
        )}
      </div>
    </div>
  );
}

type Spark = { x: number; y: number; i: number };

/** The tag each streak's spark carries in the labelled take: one ordinary step, the failure, the cause. */
const SPARK_TAGS = [
  { text: "llm.chat · 820 ms", color: "#eceae3" },
  { text: "order.lookup · 140 ms", color: "#eceae3" },
  { text: "refund.issue · 422", color: "#ff4d3d" },
  { text: "cause found · docs.search", color: "#f4d44d" },
  { text: "llm.chat · 3,500 tok", color: "#eceae3" },
] as const;

const MARK_CELLS = dissolveCells();

/** Thin streaks with a spark running up each; returns where each visible spark is this frame. */
function drawStreaks(ctx: CanvasRenderingContext2D, w: number, h: number, t: number, sparkColor: (i: number) => string = () => "255,244,181") {
  const sparks: Spark[] = [];
  const run = Math.min(h * 0.75, 560);
  for (let i = 0; i < 5; i++) {
    const x0 = w * 0.5 + i * 70;
    const y0 = run + i * 26;
    const x1 = x0 + run * 0.95;
    const y1 = y0 - run;
    const g = ctx.createLinearGradient(x0, y0, x1, y1);
    g.addColorStop(0, "rgba(244,212,77,0)");
    g.addColorStop(0.55, `rgba(244,212,77,${0.18 + (i % 2) * 0.1})`);
    g.addColorStop(1, "rgba(244,212,77,0)");
    ctx.strokeStyle = g;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
    // The spark: a short bright dash with a soft glow, looping at its own pace.
    const p = ((t * (0.12 + i * 0.025) + i * 0.37) % 1.4) - 0.2;
    if (p < 0 || p > 1) continue;
    const sx = x0 + (x1 - x0) * p;
    const sy = y0 + (y1 - y0) * p;
    const c = sparkColor(i);
    const glow = ctx.createRadialGradient(sx, sy, 0, sx, sy, 60);
    glow.addColorStop(0, `rgba(${c},0.3)`);
    glow.addColorStop(1, `rgba(${c},0)`);
    ctx.fillStyle = glow;
    ctx.fillRect(sx - 60, sy - 60, 120, 120);
    const tx = x0 + (x1 - x0) * Math.max(0, p - 0.06);
    const ty = y0 + (y1 - y0) * Math.max(0, p - 0.06);
    const sg = ctx.createLinearGradient(tx, ty, sx, sy);
    sg.addColorStop(0, `rgba(${c},0)`);
    sg.addColorStop(1, `rgba(${c},1)`);
    ctx.strokeStyle = sg;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(tx, ty);
    ctx.lineTo(sx, sy);
    ctx.stroke();
    sparks.push({ x: sx, y: sy, i });
  }
  return sparks;
}

/** A small run on the right that records, fails, and is traced back to its cause, on a loop. */
function RunCard() {
  const story = useCase();
  const { beat, t } = useBeat();
  const cause = story.cause === 6 ? 4 : story.cause;
  const shown = beat === 0 ? Math.min(6, Math.floor((t % HERO_BEAT_LOOP) / (BEATS[1] / 6)) + 1) : 6;
  const BARS = [[0, 100], [2, 9], [11, 4], [16, 7], [24, 66], [91, 9]] as const;
  return (
    <div className="w-[22rem] border-2 border-[#eceae3]/20 bg-[#090909]/90 font-mono text-[11px] backdrop-blur" aria-hidden="true">
      <div className="flex items-center justify-between border-b-2 border-[#eceae3]/15 px-3 py-2 uppercase tracking-[0.14em] text-[#eceae3]/60">
        <span>{story.agent}</span>
        <span className={`flex items-center gap-1.5 ${beat === 0 ? "" : beat === 3 ? "text-[#f4d44d]" : "text-[#ff4d3d]"}`}>
          <span className={`size-1.5 ${beat === 0 ? "animate-pulse bg-[#eceae3]" : beat === 3 ? "bg-[#f4d44d]" : "bg-[#ff4d3d]"}`} />
          {beat === 0 ? "Recording" : beat === 3 ? "Cause found" : "Failed"}
        </span>
      </div>
      <ul className="py-1.5">
        {story.steps.map((s, i) => {
          const tone = stepTone(i, cause, beat);
          const [x, bw] = BARS[i];
          return (
            <li key={i} className={`grid h-7 grid-cols-[8rem_minmax(0,1fr)] items-center gap-3 px-3 transition-[opacity,background-color] duration-500 ${i < shown ? "opacity-100" : "opacity-0"} ${tone === "cause" ? "bg-[#f4d44d] text-black" : ""}`}>
              <span className={`truncate ${tone === "failed" ? "text-[#ff4d3d]" : tone === "cause" ? "" : "text-[#eceae3]/75"}`}>{s.name}</span>
              <span className="relative h-1.5">
                <span className={`absolute inset-y-0 ${tone === "failed" ? "bg-[#ff4d3d]" : tone === "cause" ? "bg-black" : "bg-[#eceae3]/35"}`} style={{ left: `${x}%`, width: `${bw}%` }} />
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** The right side of the streak hero: 0 plain streaks, 1 labelled sparks, 2 the logo lit by the sparks, 3 a small live run card. */
function useRightTake() {
  return useSyncExternalStore(
    () => () => {},
    () => Number(new URLSearchParams(window.location.search).get("right") ?? 0),
    () => 0,
  );
}

export function HeroStreak() {
  const calm = useCalm();
  const right = useRightTake();
  const ref = useRef<HTMLCanvasElement>(null);
  useCanvas(ref, (ctx, w, h, t) => {
    ctx.clearRect(0, 0, w, h);
    const wide = w >= 1024;
    if (right === 2 && wide) {
      // The Dissolve mark, faint until a spark passes near and lights the pixels around it.
      const k = Math.max(6, Math.floor(Math.min(w * 0.3, 460) / 50));
      const ox = Math.round(w * 0.78 - 25 * k);
      const oy = Math.round(Math.min(h * 0.32, 300) - 19 * k);
      const sparks = drawStreaks(ctx, w, h, t);
      for (const [cx, cy] of MARK_CELLS) {
        const x = ox + cx * k;
        const y = oy + cy * k;
        let lit = 0;
        for (const s of sparks) lit = Math.max(lit, 1 - Math.hypot(s.x - x, s.y - y) / 220);
        const a = 0.1 + Math.max(0, lit) * 0.85 + Math.sin(t * 0.7 + cx * 0.15) * 0.03;
        ctx.fillStyle = lit > 0.55 ? `rgba(255,244,181,${a})` : `rgba(244,212,77,${a})`;
        ctx.fillRect(x, y, k - 1, k - 1);
      }
      return;
    }
    const sparks = drawStreaks(ctx, w, h, t, right === 1 ? (i) => (i === 2 ? "255,77,61" : "255,244,181") : undefined);
    if (right === 1 && wide) {
      // Each spark carries the name of the step it stands for.
      ctx.font = "11px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.textBaseline = "middle";
      for (const s of sparks) {
        const tag = SPARK_TAGS[s.i];
        const tw = ctx.measureText(tag.text.toUpperCase()).width;
        const x = s.x + 16;
        const y = s.y - 4;
        ctx.fillStyle = "rgba(9,9,9,0.85)";
        ctx.fillRect(x - 6, y - 10, tw + 20, 20);
        ctx.strokeStyle = tag.color;
        ctx.globalAlpha = 0.55;
        ctx.strokeRect(x - 6.5, y - 10.5, tw + 21, 21);
        ctx.globalAlpha = 1;
        ctx.fillStyle = tag.color;
        ctx.fillRect(x - 1, y - 2, 4, 4);
        ctx.fillText(tag.text.toUpperCase(), x + 8, y + 1);
      }
    }
  }, calm);

  const fade = (d: number) => (calm ? {} : { initial: { opacity: 0, y: 18 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.9, delay: d, ease: EASE } });

  return (
    <section className="relative isolate overflow-hidden bg-[#090909] text-[#eceae3]" aria-labelledby="hero-title">
      <canvas ref={ref} className="pointer-events-none absolute inset-0 -z-10" aria-hidden="true" />
      <div className="relative mx-auto w-full max-w-[1360px] px-5 pt-16 md:px-10 md:pt-24">
        <motion.h1 {...fade(0.05)} id="hero-title" className={`${TITLE} max-w-[12ch] text-[clamp(3rem,7vw,7rem)]`}>
          See the step that broke<span className="text-[#f4d44d]">.</span>
        </motion.h1>
        <motion.p {...fade(0.18)} className="mt-6 max-w-[34rem] text-base leading-7 text-[#eceae3]/70 md:text-lg md:leading-8">
          Uncoil records every step your AI agent takes, then points at the one that caused the failure, what it cost, and how to fix it.
        </motion.p>
        <motion.div {...fade(0.28)}><Actions /></motion.div>
        {right === 3 && (
          <motion.div {...fade(0.5)} className="absolute right-10 top-24 hidden lg:block xl:right-24">
            <RunCard />
          </motion.div>
        )}
      </div>
      <motion.div
        initial={calm ? false : { opacity: 0, y: 60 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 1.1, delay: 0.45, ease: EASE }}
        className="relative mx-auto mt-14 w-full max-w-[1360px] px-5 md:px-10"
      >
        <TabbedDemo />
      </motion.div>
    </section>
  );
}
