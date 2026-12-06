"use client";

import { appHref } from "@/lib/app-links";
import { plans } from "@/lib/pricing-plans";
import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import { motion } from "framer-motion";
import { UncoilMark } from "@/components/brand/uncoil-mark";
import { CopyPromptButton } from "./copy-prompt";
import { useCase } from "./case-state";
import { sparkTags, type SparkTag as Tag } from "./cases";
import { EASE, primary } from "./ui";
import { useCalm } from "./use-calm";

const FREE_SPANS = plans.find((p) => p.id === "free")!.spanLimit.toLocaleString("en-US");

// The homepage hero: a big plain headline, thin streaks of light on the right with a spark
// running up each one, and the real demo dashboard underneath. Each spark carries the name of a
// step from the example run: ordinary steps in cream, the failed step in red, the cause in
// yellow. On touch screens the dashboard frame does not take the finger, so the page still
// scrolls; a tap opens the demo full screen instead.

const TABS = [
  ["Traces", "/demo/project/tracing"],
  ["Costs", "/demo/project/costs"],
  ["Overview", "/demo/project"],
] as const;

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

/** The live demo dashboard, framed, with tabs for three of its pages. */
function LiveDashboard() {
  const coarse = useCoarse();
  const [tab, setTab] = useState(0);
  const src = appHref(TABS[tab][1]);
  return (
    <div className="border-2 border-[#eceae3]/20 bg-[#0c0c0b] shadow-[0_40px_120px_-30px_rgba(0,0,0,0.95)]">
      <div className="flex items-center justify-between gap-3 border-b-2 border-[#eceae3]/15 pr-3">
        <div role="tablist" aria-label="Demo page" className="flex">
          <span className="flex items-center border-r-2 border-[#eceae3]/15 px-4" aria-hidden="true"><UncoilMark className="h-3" /></span>
          {TABS.map(([name], i) => (
            <button key={name} type="button" role="tab" aria-selected={i === tab} onClick={() => setTab(i)} className={`relative min-h-11 px-3 font-mono text-[11px] uppercase tracking-[0.14em] transition-colors focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-[#f4d44d] sm:px-4 ${i === tab ? "text-[#eceae3]" : "text-[#eceae3]/50 hover:text-[#eceae3]"}`}>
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
        <iframe key={src} src={src} title="Uncoil live demo dashboard" loading="lazy" tabIndex={coarse ? -1 : 0} className={`block h-[60svh] w-full md:h-[min(80svh,780px)] bg-[#090909] ${coarse ? "pointer-events-none" : ""}`} />
        {coarse && (
          <a href={src} className="absolute inset-0 flex items-end justify-center bg-gradient-to-t from-[#090909] via-transparent pb-8">
            <span className="border-2 border-[#eceae3] bg-[#090909] px-4 py-2.5 font-mono text-[11px] uppercase tracking-[0.14em] text-[#eceae3]">Tap to open the live demo</span>
          </a>
        )}
      </div>
    </div>
  );
}

/** Draws the streaks and their sparks, each spark with its tag, for one frame. */
function drawStreaks(ctx: CanvasRenderingContext2D, w: number, h: number, t: number, tags: readonly Tag[]) {
  ctx.clearRect(0, 0, w, h);
  const run = Math.min(h * 0.75, 560);
  const wide = w >= 1024;
  ctx.font = "11px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.textBaseline = "middle";
  for (let i = 0; i < tags.length; i++) {
    const x0 = w * 0.5 + i * 70;
    const y0 = run + i * 26;
    const x1 = x0 + run * 0.95;
    const y1 = y0 - run;
    const line = ctx.createLinearGradient(x0, y0, x1, y1);
    line.addColorStop(0, "rgba(244,212,77,0)");
    line.addColorStop(0.55, `rgba(244,212,77,${0.18 + (i % 2) * 0.1})`);
    line.addColorStop(1, "rgba(244,212,77,0)");
    ctx.strokeStyle = line;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();

    // The spark loops at its own pace, so the tags never arrive in step.
    const p = ((t * (0.12 + i * 0.025) + i * 0.37) % 1.4) - 0.2;
    if (p < 0 || p > 1) continue;
    const sx = x0 + (x1 - x0) * p;
    const sy = y0 + (y1 - y0) * p;
    const rgb = tags[i].color === "#ff4d3d" ? "255,77,61" : "255,244,181";
    const glow = ctx.createRadialGradient(sx, sy, 0, sx, sy, 60);
    glow.addColorStop(0, `rgba(${rgb},0.3)`);
    glow.addColorStop(1, `rgba(${rgb},0)`);
    ctx.fillStyle = glow;
    ctx.fillRect(sx - 60, sy - 60, 120, 120);
    const tx = x0 + (x1 - x0) * Math.max(0, p - 0.06);
    const ty = y0 + (y1 - y0) * Math.max(0, p - 0.06);
    const dash = ctx.createLinearGradient(tx, ty, sx, sy);
    dash.addColorStop(0, `rgba(${rgb},0)`);
    dash.addColorStop(1, `rgba(${rgb},1)`);
    ctx.strokeStyle = dash;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(tx, ty);
    ctx.lineTo(sx, sy);
    ctx.stroke();

    if (!wide) continue;
    const text = tags[i].text.toUpperCase();
    const tw = ctx.measureText(text).width;
    const x = sx + 16;
    const y = sy - 4;
    ctx.fillStyle = "rgba(9,9,9,0.85)";
    ctx.fillRect(x - 6, y - 10, tw + 20, 20);
    ctx.globalAlpha = 0.55;
    ctx.strokeStyle = tags[i].color;
    ctx.lineWidth = 1;
    ctx.strokeRect(x - 6.5, y - 10.5, tw + 21, 21);
    ctx.globalAlpha = 1;
    ctx.fillStyle = tags[i].color;
    ctx.fillRect(x - 1, y - 2, 4, 4);
    ctx.fillText(text, x + 8, y + 1);
  }
}

/** Runs the streak drawing on a canvas that fills its parent; reduced motion draws one still frame. */
function useStreaks(ref: React.RefObject<HTMLCanvasElement | null>, tags: readonly Tag[], calm: boolean) {
  const tagsRef = useRef(tags);
  useEffect(() => {
    tagsRef.current = tags;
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
    // The still frame is chosen so that every spark, and so every tag, is in view.
    const frame = () => {
      drawStreaks(ctx, w, h, calm ? 2.6 : (performance.now() - start) / 1000, tagsRef.current);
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

export function Hero() {
  const calm = useCalm();
  const story = useCase();
  const ref = useRef<HTMLCanvasElement>(null);
  useStreaks(ref, sparkTags(story), calm);
  const fade = (d: number) => (calm ? {} : { initial: { opacity: 0, y: 18 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.9, delay: d, ease: EASE } });

  return (
    <section className="relative isolate overflow-hidden bg-[#090909] text-[#eceae3]" aria-labelledby="hero-title">
      <canvas ref={ref} className="pointer-events-none absolute inset-0 -z-10" aria-hidden="true" />
      <div className="relative mx-auto w-full max-w-[1360px] px-5 pt-16 md:px-10 md:pt-24">
        <motion.h1 {...fade(0.05)} id="hero-title" className="max-w-[12ch] font-pixel text-[clamp(3rem,7vw,7rem)] normal-case leading-[0.88] tracking-[-0.07em]">
          See the step that broke<span className="text-[#f4d44d]">.</span>
        </motion.h1>
        <motion.p {...fade(0.18)} className="mt-6 max-w-[34rem] text-base leading-7 text-[#eceae3]/70 md:text-lg md:leading-8">
          Uncoil records every step your AI agent takes, then points at the one that caused the failure, what it cost, and how to fix it.
        </motion.p>
        <motion.div {...fade(0.28)} className="mt-8 flex flex-col gap-4 sm:flex-row sm:items-center">
          <Link href={appHref("/sign-up")} className={`w-full sm:w-auto ${primary("ink")}`}>
            Start free <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
          </Link>
          <CopyPromptButton label="Or copy the setup prompt" className="inline-flex min-h-11 items-center gap-2 px-2 font-mono text-[11px] uppercase tracking-[0.14em] text-[#eceae3]/75 underline decoration-[#eceae3]/30 underline-offset-4 transition-colors hover:text-[#eceae3] focus-visible:outline-2 focus-visible:outline-[#eceae3]" />
        </motion.div>
        <motion.p {...fade(0.34)} className="mt-4 text-sm leading-6 text-[#eceae3]/75">
          Free for {FREE_SPANS} spans a month. No card.
        </motion.p>
      </div>
      <motion.div
        initial={calm ? false : { opacity: 0, y: 60 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 1.1, delay: 0.45, ease: EASE }}
        className="relative mx-auto mt-14 w-full max-w-[1360px] px-5 md:px-10"
      >
        <LiveDashboard />
      </motion.div>
    </section>
  );
}
