"use client";

import { useEffect, useRef, type ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { motion, useMotionValueEvent, useScroll, useTransform, type MotionValue } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { appHref } from "@/lib/app-links";
import { plans } from "@/lib/pricing-plans";
import { CopyPromptButton } from "../copy-prompt";
import { clamp01, easeInOut, hash, segment } from "../math";
import { useCalm } from "../use-calm";
import { BODY, LABEL, primary, secondary } from "../ui";

const free = plans.find((p) => p.id === "free")!;
/** The free plan in plain facts, read from the pricing data so they never drift. */
const FACTS = `${free.spans} spans a month · ${free.retention} kept · no card`;
const PIXEL = "font-pixel normal-case leading-[0.86] tracking-[-0.07em]";

/** A closing take's section: transparent, so the shared paper ground shows through. */
function Ground({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`relative isolate text-[#090909] ${className}`}>{children}</section>;
}

function Actions({ center }: { center?: boolean }) {
  return (
    <div className={`flex flex-col gap-4 ${center ? "items-center" : ""}`}>
      <div className={`grid w-full gap-4 sm:flex sm:w-auto ${center ? "sm:justify-center" : ""}`}>
        <Link href={appHref("/sign-up")} className={`w-full sm:w-auto ${primary("cream")}`}>
          Start tracing free <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
        </Link>
        <CopyPromptButton wide className={secondary("cream")} />
      </div>
      <p className={`text-black/60 ${LABEL}`}>{FACTS}</p>
    </div>
  );
}

type Offset = NonNullable<Parameters<typeof useScroll>[0]>["offset"];

/** Scroll progress through a section, or 1 when the visitor asked for reduced motion. */
function useTrack(offset: Offset = ["start start", "end end"]) {
  const ref = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset });
  const calm = useCalm();
  const p = useTransform(scrollYProgress, (v) => (calm ? 1 : v));
  return { ref, p };
}

// ── 1 · Dust ────────────────────────────────────────────────────────────────────────────────

const CELL = 9;
type Grain = { sx: number; sy: number; tx: number; ty: number; d: number };

function paintDust(c: HTMLCanvasElement | null, grains: readonly Grain[], t: number) {
  const ctx = c?.getContext("2d");
  if (!c || !ctx) return;
  ctx.clearRect(0, 0, c.width, c.height);
  ctx.fillStyle = "#090909";
  for (const g of grains) {
    const e = easeInOut(clamp01((t - g.d * 0.45) / 0.55));
    const x = g.sx + (g.tx - g.sx) * e;
    const y = g.sy + (g.ty - g.sy) * e - Math.sin(Math.PI * e) * 40 * g.d;
    ctx.fillRect(Math.round(x), Math.round(y), CELL - 1, CELL - 1);
  }
}

/** Rasterises "START FREE" onto the button's cell grid and scatters one grain per inked cell across the section. */
function buildGrains(c: HTMLCanvasElement, b: HTMLElement): Grain[] {
  const box = c.getBoundingClientRect();
  c.width = box.width;
  c.height = box.height;
  const r = b.getBoundingClientRect();
  const w = Math.floor((r.width - 80) / CELL);
  const h = Math.floor((r.height - 40) / CELL);
  const t = document.createElement("canvas");
  t.width = w;
  t.height = h;
  const tc = t.getContext("2d");
  if (!tc || w < 1 || h < 1) return [];
  tc.font = `${Math.floor(h * 0.95)}px ${getComputedStyle(b).fontFamily}`;
  tc.textAlign = "center";
  tc.textBaseline = "middle";
  tc.fillText("START FREE", w / 2, h / 2 + 1, w);
  const px = tc.getImageData(0, 0, w, h).data;
  const ox = r.left - box.left + (r.width - w * CELL) / 2;
  const oy = r.top - box.top + (r.height - h * CELL) / 2;
  const out: Grain[] = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (px[(y * w + x) * 4 + 3] < 110) continue;
      const n = out.length;
      out.push({ sx: hash(n, 3) * box.width, sy: hash(n, 7) * box.height, tx: ox + x * CELL, ty: oy + y * CELL, d: hash(n, 11) });
    }
  }
  return out;
}

/** One giant button. As the section scrolls in, loose ink dust from all over it flies together and sets "START FREE" on the yellow block. */
function Dust() {
  const { ref, p } = useTrack(["start end", "center center"]);
  const canvas = useRef<HTMLCanvasElement>(null);
  const target = useRef<HTMLAnchorElement>(null);
  const grains = useRef<Grain[]>([]);

  useEffect(() => {
    let off = false;
    const build = () => {
      if (!canvas.current || !target.current) return;
      grains.current = buildGrains(canvas.current, target.current);
      paintDust(canvas.current, grains.current, p.get());
    };
    document.fonts.ready.then(() => !off && build());
    window.addEventListener("resize", build);
    return () => {
      off = true;
      window.removeEventListener("resize", build);
    };
  }, [p]);
  useMotionValueEvent(p, "change", (t) => paintDust(canvas.current, grains.current, t));

  return (
    <Ground className="overflow-hidden px-5 py-20 md:px-10 md:py-28">
      <div ref={ref} className="relative mx-auto max-w-[1360px]">
        <h2 className={`text-center text-black/60 ${LABEL}`}>Your next failed run is coming. Be there when it does.</h2>
        <Link ref={target} href={appHref("/sign-up")} aria-label="Start tracing free"
          className="group relative mx-auto mt-10 block h-[clamp(9rem,18vw,17rem)] w-full max-w-[1200px] border-[3px] border-[#090909] bg-[#f4d44d] font-pixel shadow-[14px_14px_0_0_#090909] transition-[transform,box-shadow] duration-200 hover:-translate-x-1 hover:-translate-y-1 hover:shadow-[20px_20px_0_0_#090909] active:translate-x-2 active:translate-y-2 active:shadow-[4px_4px_0_0_#090909] focus-visible:outline-4 focus-visible:outline-offset-8 focus-visible:outline-[#090909]">
          <ArrowRight className="absolute bottom-5 right-6 size-8 transition-transform group-hover:translate-x-2" aria-hidden="true" />
        </Link>
        <div className="mt-14 flex flex-col items-center gap-4 text-center">
          <p className={`max-w-md text-black/75 ${BODY}`}>Every run recorded. The step that broke, marked, with its error and input.</p>
          <CopyPromptButton className={secondary("cream")} label="Or copy the setup prompt" />
          <p className={`text-black/60 ${LABEL}`}>{FACTS}</p>
        </div>
      </div>
      <canvas ref={canvas} aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full" />
    </Ground>
  );
}

// ── 2 · Count ───────────────────────────────────────────────────────────────────────────────

// Where each row of the real trace tree ends in the picture, top to bottom, in percent.
const ROWS = [45, 58, 71, 84, 97] as const;
const BROKE = 3;
const stepAt = (v: number) => Math.min(BROKE, Math.floor(v * (BROKE + 0.999)));

/** The run plays back: a giant counter climbs Step 1 to Step 4 while the real tree reveals row by row, and stops on the step that broke. */
function Count() {
  const { ref, p } = useTrack();
  const reveal = useTransform(p, (v) => segment(v, 0.05, 0.7));
  const step = useTransform(reveal, stepAt);
  const clip = useTransform(reveal, (v) => `inset(0 0 ${100 - ROWS[stepAt(v)]}% 0)`);
  const ring = useTransform(reveal, (v) => (v >= 0.99 ? 1 : 0));
  const after = useTransform(p, [0.7, 0.82], [0, 1]);
  return (
    <Ground className="h-[260vh]">
      <div ref={ref} className="absolute inset-0" />
      <div className="sticky top-0 flex min-h-screen items-center px-5 py-16 md:px-10">
        <div className="mx-auto grid w-full max-w-[1360px] items-center gap-10 lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)]">
          <div>
            <p className={`text-black/60 ${LABEL}`}>One run, played back</p>
            <p className={`mt-4 ${PIXEL} text-[clamp(5rem,12vw,12rem)]`} aria-hidden="true">Step&nbsp;<Digit step={step} /></p>
            <h2 className={`mt-4 max-w-[16ch] ${PIXEL} text-[clamp(2rem,3.6vw,3.5rem)]`}><span className="sr-only">Step 4 </span>broke. Uncoil stops right there.</h2>
            <motion.div style={{ opacity: after }} className="mt-10"><Actions /></motion.div>
          </div>
          <div className="relative border-2 border-[#090909] bg-[#090909] shadow-[14px_14px_0_0_#090909]">
            <div className="relative">
              <motion.div style={{ clipPath: clip }}>
                <Image src="/images/product-screens/trace-tree-2.webp" alt="The tree of steps in one run: two model calls, get_customer, then lookup_order marked red with a validation error." width={1263} height={691} sizes="(min-width: 1280px) 700px, 100vw" className="block h-auto w-full" />
              </motion.div>
              <motion.div aria-hidden="true" style={{ opacity: ring, top: `${ROWS[BROKE - 1]}%`, height: `${ROWS[BROKE] - ROWS[BROKE - 1]}%` }} className="absolute inset-x-1 outline-[3px] outline-[#eceae3]" />
            </div>
            <p className={`border-t border-[#eceae3]/20 px-4 py-3 text-[#eceae3]/55 ${LABEL}`}>The trace tree · example data</p>
          </div>
        </div>
      </div>
    </Ground>
  );
}

function Digit({ step }: { step: MotionValue<number> }) {
  const span = useRef<HTMLSpanElement>(null);
  useMotionValueEvent(step, "change", (n) => {
    if (span.current) span.current.textContent = String(n + 1);
  });
  return <span ref={span}>1</span>;
}

// ── 3 · Zoom ────────────────────────────────────────────────────────────────────────────────

/** The whole real trace view flies at you until the one red row fills the screen, and the way in lands under it. */
function Zoom() {
  const { ref, p } = useTrack();
  const scale = useTransform(p, [0, 0.7], [0.62, 2]);
  const ring = useTransform(p, [0.62, 0.72], [0, 1]);
  const words = useTransform(p, [0.6, 0.8], [0, 1]);
  const lift = useTransform(p, [0.6, 0.8], [40, 0]);
  return (
    <Ground className="h-[280vh]">
      <div ref={ref} className="absolute inset-0" />
      <div className="sticky top-0 h-screen overflow-hidden">
        <div className="absolute left-1/2 top-[42%] w-[min(1100px,92vw)] -translate-x-1/2 -translate-y-1/2">
          <motion.div style={{ scale }} className="relative origin-[15%_70%] border-2 border-[#090909] bg-[#090909] shadow-[12px_12px_0_0_#090909]">
            <Image src="/images/product-screens/trace-2.webp" alt="A failed run in the trace viewer, with lookup_order marked red." width={2000} height={958} sizes="100vw" quality={90} className="block h-auto w-full" />
            <motion.div aria-hidden="true" style={{ opacity: ring }} className="absolute left-[0.4%] top-[66%] h-[10.5%] w-[53%] outline-2 outline-[#eceae3]" />
          </motion.div>
        </div>
        <motion.div style={{ opacity: words, y: lift }} className="absolute inset-x-0 bottom-0 border-t-[3px] border-[#090909] bg-[#eceae3] px-5 pb-10 pt-8 md:px-10">
          <div className="mx-auto flex max-w-[1360px] flex-col justify-between gap-8 lg:flex-row lg:items-end">
            <h2 className={`max-w-[14ch] ${PIXEL} text-[clamp(2.8rem,6vw,6rem)]`}>That one. Found for you.</h2>
            <Actions />
          </div>
        </motion.div>
      </div>
    </Ground>
  );
}

// ── 4 · Errors ──────────────────────────────────────────────────────────────────────────────

// Error groups from the demo project's runs page, shortened to read at this size.
const ERRORS = [
  "search_kb · ConnectionError: could not reach the knowledge index",
  "lookup_order · ValidationError: order not found for customer",
  "gpt-4.1 · RateLimitError: rate limit reached",
] as const;

/** Real error lines from the demo project slide past in giant type, both ways, around the one promise. */
function Errors() {
  const { ref, p } = useTrack(["start end", "end start"]);
  const a = useTransform(p, [0, 1], ["0%", "-40%"]);
  const b = useTransform(p, [0, 1], ["-40%", "0%"]);
  const row = (text: string, x: MotionValue<string>, tone: string) => (
    <motion.p aria-hidden="true" style={{ x }} className={`whitespace-nowrap ${PIXEL} text-[clamp(3.5rem,8vw,8rem)] ${tone}`}>
      {text}&nbsp;&nbsp;/&nbsp;&nbsp;{text}
    </motion.p>
  );
  return (
    <Ground className="overflow-hidden py-16 md:py-24">
      <div ref={ref}>
        {row(ERRORS[0], a, "text-black/15")}
        {row(ERRORS[1], b, "text-black/90")}
        <div className="relative z-10 mx-5 my-10 border-[3px] border-[#090909] bg-[#eceae3] px-6 py-10 shadow-[14px_14px_0_0_#090909] md:mx-auto md:max-w-[1100px] md:px-12 md:py-14">
          <div className="flex flex-col gap-8">
            <h2 className={`${PIXEL} text-[clamp(2.6rem,5vw,5rem)]`}>Every one of these, explained.</h2>
            <Actions />
          </div>
          <p className={`mt-8 text-black/55 ${LABEL}`}>The lines around this box are error groups from the demo project</p>
        </div>
        {row(ERRORS[2], a, "text-black/15")}
      </div>
    </Ground>
  );
}

// ── 5 · Deal ────────────────────────────────────────────────────────────────────────────────

const DECK = [
  { src: "/images/product-screens/tracing-2.webp", name: "Runs", h: 985, at: { x: -78, y: -14, r: -9 } },
  { src: "/images/product-screens/costs-2.webp", name: "Costs", h: 1101, at: { x: -40, y: 22, r: -4 } },
  { src: "/images/product-screens/trace-2.webp", name: "Trace", h: 958, at: { x: 0, y: -22, r: 1 } },
  { src: "/images/product-screens/alerts-2.webp", name: "Alerts", h: 952, at: { x: 40, y: 20, r: 5 } },
  { src: "/images/product-screens/topics-2.webp", name: "Topics", h: 1043, at: { x: 78, y: -12, r: 9 } },
] as const;

/** The five real screens are dealt out of one pile across the screen as you scroll, each named, and the way in lands in front. */
function Deal() {
  const { ref, p } = useTrack();
  const spread = useTransform(p, [0.05, 0.6], [0, 1]);
  const words = useTransform(p, [0.55, 0.75], [0, 1]);
  return (
    <Ground className="h-[240vh]">
      <div ref={ref} className="absolute inset-0" />
      <div className="sticky top-0 h-screen overflow-hidden">
        <h2 className={`absolute inset-x-0 top-[6vh] text-center ${PIXEL} text-[clamp(3rem,8vw,8rem)]`}>All of it. Free to start.</h2>
        {DECK.map((c, i) => <Card key={c.name} card={c} i={i} spread={spread} />)}
        <motion.div style={{ opacity: words }} className="absolute bottom-[5vh] left-1/2 z-30 w-[min(92vw,640px)] -translate-x-1/2 border-[3px] border-[#090909] bg-[#eceae3] px-6 py-6 shadow-[10px_10px_0_0_#090909]">
          <Actions center />
        </motion.div>
      </div>
    </Ground>
  );
}

function Card({ card, i, spread }: { card: (typeof DECK)[number]; i: number; spread: MotionValue<number> }) {
  const x = useTransform(spread, (s) => `calc(-50% + ${card.at.x * s * 0.42}vw)`);
  const y = useTransform(spread, (s) => `calc(-50% + ${card.at.y * s * 0.4}vh)`);
  const rotate = useTransform(spread, (s) => (i - 2) * 1.5 * (1 - s) + card.at.r * s);
  return (
    <motion.figure style={{ x, y, rotate, zIndex: i === 2 ? 20 : 10 + i }} className="absolute left-1/2 top-[50%] w-[min(34vw,460px)] border-2 border-[#090909] bg-[#090909] shadow-[8px_8px_0_0_#090909]">
      <Image src={card.src} alt={`The ${card.name} page of the product`} width={2000} height={card.h} sizes="460px" className="block h-auto w-full" />
      <figcaption className={`flex justify-between px-3 py-2 text-[#eceae3] ${LABEL}`}><span>{card.name}</span><span className="text-[#eceae3]/50">Example data</span></figcaption>
    </motion.figure>
  );
}

export const CLOSING_TAKES = [Dust, Count, Zoom, Errors, Deal] as const;
export const CLOSING_NAMES = ["Dust button", "Step counter", "Zoom to the red row", "Error lines", "Dealt screens"] as const;
