"use client";

import { appHref } from "@/lib/app-links";
import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import { motion, useScroll, useTransform } from "framer-motion";
import { UncoilMark } from "@/components/brand/uncoil-mark";
import { CopyPromptButton } from "./copy-prompt";
import { useCase } from "./case-state";
import { sparkTags, type SparkTag as Tag } from "./cases";
import { GRAIN } from "./paper";
import { primary } from "./ui";
import { useCalm } from "./use-calm";

// The homepage hero, drawn on a drafting sheet: a big plain headline, pencilled construction
// lines on the right with a spark running up each one, and the real demo dashboard underneath on a
// yellow hard shadow. Each spark carries a small paper tag naming a step from the example run:
// ordinary steps in ink, the failed step in red, the fix prompt on a yellow card. On touch screens the
// dashboard frame does not take the finger, so the page still scrolls; a tap opens the demo full
// screen instead.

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

/** A pixel padlock on the page's square grid. */
function Lock({ body = "#f4d44d" }: { body?: string }) {
  return (
    <svg viewBox="0 0 9 10" shapeRendering="crispEdges" className="size-5" aria-hidden="true">
      <path d="M2 0h5v1h-5z M1 1h1v3h-1z M7 1h1v3h-1z" fill="currentColor" />
      <path d="M0 4h9v6h-9z" fill={body} />
      <path d="M4 6h1v2h-1z" fill={body === "#090909" ? "#f4d44d" : "#090909"} />
    </svg>
  );
}

/** The live demo dashboard, framed, with tabs for some of its pages (the homepage's three unless given). */
export function LiveDashboard({ tabs = TABS }: { tabs?: readonly (readonly [string, string])[] }) {
  const coarse = useCoarse();
  const [tab, setTab] = useState(0);
  // Locked until clicked, so a scroll over the hero moves the page, not the demo inside it.
  const [open, setOpen] = useState(false);
  const locked = !coarse && !open;
  // Escape locks it again too, for keyboard users and anyone whose mouse is still over it.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  const src = appHref(tabs[tab][1]);
  // The demo is a whole app (over 1 MB), so it waits until the page itself has loaded and a quarter
  // of the frame is on screen. Unlocking it or picking a tab loads it at once, and it then stays.
  const frame = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = frame.current;
    if (!el || seen) return;
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setSeen(true), { threshold: 0.25 });
    const watch = () => io.observe(el);
    if (document.readyState === "complete") watch();
    else window.addEventListener("load", watch, { once: true });
    return () => {
      window.removeEventListener("load", watch);
      io.disconnect();
    };
  }, [seen]);
  return (
    // It locks again as soon as the pointer leaves it, so the page always scrolls past it.
    <div onMouseLeave={() => setOpen(false)} className="border-2 border-[#090909] bg-[#0c0c0b] shadow-[10px_10px_0_0_#f4d44d] md:shadow-[14px_14px_0_0_#f4d44d]">
      <div className="flex items-center justify-between gap-3 border-b-2 border-[#eceae3]/15 pr-3">
        <div role="tablist" aria-label="Demo page" className="flex">
          <span className="flex items-center border-r-2 border-[#eceae3]/15 px-4" aria-hidden="true"><UncoilMark className="h-3" /></span>
          {tabs.map(([name], i) => (
            <button key={name} type="button" role="tab" aria-selected={i === tab} onClick={() => { setTab(i); setSeen(true); }} className={`relative min-h-11 px-3 font-mono text-[11px] uppercase tracking-[0.14em] transition-colors focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-[#f4d44d] sm:px-4 ${i === tab ? "text-[#eceae3]" : "text-[#eceae3]/50 hover:text-[#eceae3]"}`}>
              {name}
              {i === tab && <span className="absolute inset-x-3 -bottom-[2px] h-[2px] bg-[#f4d44d]" />}
            </button>
          ))}
        </div>
        {open && !coarse ? (
          <button type="button" onClick={() => setOpen(false)} className="inline-flex min-h-9 items-center gap-2 bg-[#f4d44d] px-3 font-mono text-[10px] uppercase tracking-[0.16em] text-[#090909] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#eceae3]">
            <Lock body="#090909" /> Done, back to scrolling
          </button>
        ) : (
          <a href={src} className="hidden items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.16em] text-[#eceae3]/60 hover:text-[#f4d44d] sm:inline-flex">
            <span className="size-1.5 animate-pulse bg-[#f4d44d]" />Live demo, click around <ArrowUpRight className="size-3.5" aria-hidden="true" />
          </a>
        )}
      </div>
      <div ref={frame} className="relative h-[60svh] bg-[#090909] md:h-[min(72svh,720px)]">
        {seen && <iframe key={src} src={src} title="Uncoil live demo dashboard" tabIndex={coarse || locked ? -1 : 0} className={`block size-full bg-[#090909] ${coarse || locked ? "pointer-events-none" : ""}`} />}
        {locked && (
          <button
            type="button"
            onClick={() => { setOpen(true); setSeen(true); }}
            className="group absolute inset-0 flex cursor-pointer items-center justify-center bg-[#090909]/25 transition-colors duration-300 hover:bg-[#090909]/45 focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-[#f4d44d]"
          >
            <span className="flex items-center gap-3 border-2 border-[#090909] bg-[#eceae3] px-5 py-3 font-mono text-[11px] uppercase tracking-[0.14em] text-[#090909] shadow-[6px_6px_0_0_#f4d44d] transition-transform duration-200 group-hover:-translate-x-0.5 group-hover:-translate-y-0.5">
              <Lock />
              Click to use the live demo
            </span>
          </button>
        )}
        {coarse && (
          <a href={src} className="absolute inset-0 flex items-end justify-center bg-gradient-to-t from-[#090909] via-transparent pb-8">
            <span className="border-2 border-[#eceae3] bg-[#090909] px-4 py-2.5 font-mono text-[11px] uppercase tracking-[0.14em] text-[#eceae3]">Tap to open the live demo</span>
          </a>
        )}
      </div>
    </div>
  );
}

/** Draws the construction lines and their sparks, each spark with its tag, for one frame. */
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
    // A pencilled construction line with a tick at each end, as on a drafting sheet.
    ctx.strokeStyle = `rgba(9,9,9,${0.16 + (i % 2) * 0.06})`;
    ctx.lineWidth = 1;
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(x0 - 5, y0 - 5);
    ctx.lineTo(x0 + 5, y0 + 5);
    ctx.moveTo(x1 - 5, y1 - 5);
    ctx.lineTo(x1 + 5, y1 + 5);
    ctx.stroke();

    // The spark loops at its own pace, so the tags never arrive in step.
    const p = ((t * (0.12 + i * 0.025) + i * 0.37) % 1.4) - 0.2;
    if (p < 0 || p > 1) continue;
    const sx = x0 + (x1 - x0) * p;
    const sy = y0 + (y1 - y0) * p;
    const tone = tags[i].color === "#eceae3" ? "#090909" : tags[i].color;
    const tx = x0 + (x1 - x0) * Math.max(0, p - 0.08);
    const ty = y0 + (y1 - y0) * Math.max(0, p - 0.08);
    ctx.strokeStyle = tone === "#f4d44d" ? "#090909" : tone;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(tx, ty);
    ctx.lineTo(sx, sy);
    ctx.stroke();
    ctx.fillStyle = tone;
    ctx.fillRect(sx - 3, sy - 3, 6, 6);
    ctx.strokeRect(sx - 3, sy - 3, 6, 6);

    if (!wide) continue;
    const text = tags[i].text.toUpperCase();
    const tw = ctx.measureText(text).width;
    // A tag that would run off the right edge sits on the left of its spark instead.
    const x = sx + 16 + tw + 24 > w ? sx - 22 - tw - 14 : sx + 16;
    const y = sy - 4;
    const fix = tone === "#f4d44d";
    // Tags are small paper cards with an ink rule and a hard ink shadow; the fix card is yellow.
    ctx.fillStyle = "#090909";
    ctx.fillRect(x - 3, y - 7, tw + 20, 20);
    ctx.fillStyle = fix ? "#f4d44d" : "#f3f1ea";
    ctx.fillRect(x - 6, y - 10, tw + 20, 20);
    ctx.strokeStyle = "#090909";
    ctx.lineWidth = 1;
    ctx.strokeRect(x - 6.5, y - 10.5, tw + 21, 21);
    ctx.fillStyle = fix ? "#090909" : tone;
    ctx.fillRect(x - 1, y - 2, 4, 4);
    ctx.fillStyle = tone === "#ff4d3d" ? "#c42b1d" : "#090909";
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

/** The drafting sheet the hero sits on: the 12px and 96px grid, drawn a touch stronger than below. */
export const PAPER: React.CSSProperties = {
  backgroundColor: "#eceae3",
  backgroundImage: [
    "linear-gradient(rgba(9,9,9,0.065) 1px, transparent 1px)",
    "linear-gradient(90deg, rgba(9,9,9,0.065) 1px, transparent 1px)",
    "linear-gradient(rgba(9,9,9,0.025) 1px, transparent 1px)",
    "linear-gradient(90deg, rgba(9,9,9,0.025) 1px, transparent 1px)",
  ].join(","),
  backgroundSize: "96px 96px, 96px 96px, 12px 12px, 12px 12px",
  backgroundPosition: "center top",
};

/** The hero's own drafting marks: a ruler along the top edge, the column guides and a hatched wedge. */
export function HeroMarks() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 hidden md:block">
      <svg className="absolute left-0 top-0 h-3 w-full" preserveAspectRatio="none">
        <defs>
          <pattern id="hero-ruler" width="24" height="12" patternUnits="userSpaceOnUse">
            <path d="M0.5 0 V12 M12.5 0 V5" stroke="rgba(9,9,9,0.28)" />
          </pattern>
        </defs>
        <rect width="100%" height="12" fill="url(#hero-ruler)" />
      </svg>
      <span className="absolute inset-x-0 top-3 h-px bg-[#090909]/25" />
      <div className="absolute left-1/2 top-0 h-full w-full max-w-[1362px] -translate-x-1/2 border-x border-[#090909]/[0.09]" />
      <svg className="absolute right-[3%] top-10 w-[300px]" viewBox="0 0 100 60">
        <defs>
          <pattern id="hero-hatch" width="3" height="3" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="3" stroke="rgba(9,9,9,0.1)" strokeWidth="0.6" />
          </pattern>
        </defs>
        <path d="M0 0 H100 V60 Z" fill="url(#hero-hatch)" />
        <path d="M0 0 H100 V60" fill="none" stroke="rgba(9,9,9,0.2)" strokeWidth="0.4" />
      </svg>
    </div>
  );
}

export function Hero() {
  const calm = useCalm();
  const story = useCase();
  const ref = useRef<HTMLCanvasElement>(null);
  useStreaks(ref, sparkTags(story), calm);
  // The dashboard starts at about the text column's width and grows to almost the full screen as it scrolls up into view.
  const grow = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: grow, offset: ["start end", "start 0.15"] });
  const scale = useTransform(scrollYProgress, [0, 1], [0.8, 1]);

  return (
    <section className="relative isolate overflow-hidden text-[#090909]" style={PAPER} aria-labelledby="hero-title">
      <span aria-hidden="true" className="pointer-events-none absolute inset-0 -z-20" style={GRAIN} />
      <HeroMarks />
      <canvas ref={ref} className="pointer-events-none absolute inset-0 -z-10" aria-hidden="true" />
      <div className="relative mx-auto w-full max-w-[1360px] px-5 pt-16 md:px-10 md:pt-24">
        <h1 id="hero-title" className="hero-rise [--rise-delay:50ms] max-w-[12ch] font-pixel text-[clamp(3rem,7vw,7rem)] normal-case leading-[0.88] tracking-[-0.07em]">
          {/* The small line names the product for readers and search engines; the big line is the promise. */}
          <span className="mb-5 block font-mono text-[11px] uppercase leading-none tracking-[0.14em] text-[#090909]/70 md:text-xs">Uncoil · AI agent observability</span>
          See the step that broke<span className="text-[#f4d44d] [text-shadow:3px_3px_0_#090909]">.</span>
        </h1>
        <p className="hero-rise [--rise-delay:180ms] mt-6 max-w-[34rem] text-base leading-7 text-[#090909]/75 md:text-lg md:leading-8">
          Uncoil records every step your AI agent takes. A failed run opens on the step that failed, with the error, the cost and a fix prompt.
        </p>
        <div className="hero-rise [--rise-delay:280ms] mt-8 flex flex-col gap-4 sm:flex-row sm:items-center">
          <Link href={appHref("/sign-up")} className={`w-full sm:w-auto ${primary("cream")}`}>
            Start free <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
          </Link>
          <CopyPromptButton label="Or copy the setup prompt" className="inline-flex min-h-11 items-center gap-2 px-2 font-mono text-[11px] uppercase tracking-[0.14em] text-[#090909]/75 underline decoration-[#090909]/30 underline-offset-4 transition-colors hover:text-[#090909] focus-visible:outline-2 focus-visible:outline-[#090909]" />
        </div>
      </div>
      <div className="hero-rise relative mx-auto mt-14 w-full px-5 pb-16 [--rise:60px] [--rise-delay:450ms] [--rise-time:1.1s] md:px-6 md:pb-24">
        <motion.div ref={grow} style={calm ? undefined : { scale, transformOrigin: "50% 0%" }}>
          <LiveDashboard />
        </motion.div>
      </div>
    </section>
  );
}
