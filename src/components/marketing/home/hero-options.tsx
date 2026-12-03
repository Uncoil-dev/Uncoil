"use client";

import { appHref } from "@/lib/app-links";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowRight } from "lucide-react";
import { motion } from "framer-motion";
import { CREAM, INK, LEGS, RED, ROBOT_TOP, YELLOW } from "./pixels";
import { robotInFront } from "./hero-art";
import { useCell, useGridCanvas, type Frame } from "./use-grid";
import { CopyPromptButton } from "./copy-prompt";
import { primary } from "./ui";
import { useCalm } from "./use-calm";
import { two } from "./cases";
import { useCase } from "./case-state";

// Three calmer hero takes, picked with ?hero=1|2|3 while they are compared. Each one shows one
// run of six steps where step 06 fails and the cause is an earlier step, and keeps yellow for
// that cause alone.

/** The story's beats: recording, failed, tracing back, cause found (held). */
type Beat = 0 | 1 | 2 | 3;
const BEATS = [0, 4.2, 5.6, 7.2] as const;
const LOOP = 13;

function beatAt(t: number): Beat {
  const s = t % LOOP;
  return (BEATS.findLastIndex((b) => s >= b) as Beat) ?? 0;
}

/** The beat and the seconds into the loop, driven by one clock; reduced motion holds the last beat. */
function useBeat() {
  const calm = useCalm();
  const [state, setState] = useState<{ beat: Beat; t: number }>({ beat: 0, t: 0 });
  useEffect(() => {
    if (calm) return;
    const start = performance.now();
    let raf = 0;
    const tick = () => {
      const t = (performance.now() - start) / 1000;
      setState((p) => (Math.floor(p.t * 10) === Math.floor(t * 10) ? p : { beat: beatAt(t), t }));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [calm]);
  return calm ? { beat: 3 as Beat, t: BEATS[3] + 1, calm } : { ...state, calm };
}

const SUB = "Uncoil records every step your AI agent takes. When a run fails, it shows you the step that caused it, what it cost, and how to fix it.";

function Actions({ center = false }: { center?: boolean }) {
  return (
    <div className={`mt-8 flex flex-col gap-4 sm:flex-row sm:items-center ${center ? "sm:justify-center" : ""}`}>
      <Link href={appHref("/sign-up")} className={`w-full sm:w-auto ${primary("ink")}`}>
        Start free <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
      </Link>
      <CopyPromptButton label="Or copy the setup prompt" className="inline-flex min-h-11 items-center gap-2 px-2 font-mono text-[11px] uppercase tracking-[0.14em] text-[#eceae3]/75 underline decoration-[#eceae3]/30 underline-offset-4 transition-colors hover:text-[#eceae3] focus-visible:outline-2 focus-visible:outline-[#eceae3]" />
    </div>
  );
}

const TITLE = "font-pixel normal-case leading-[0.88] tracking-[-0.07em]";

/** A pixel sprite as an SVG, one sprite pixel per `cell` CSS px. */
function Sprite({ rows, cell, colors }: { rows: readonly string[]; cell: number; colors: Record<string, string> }) {
  const paths: Record<string, string> = {};
  rows.forEach((row, y) => [...row].forEach((ch, x) => {
    if (colors[ch]) paths[ch] = (paths[ch] ?? "") + `M${x} ${y}h1v1h-1z`;
  }));
  const w = Math.max(...rows.map((r) => r.length));
  return (
    <svg viewBox={`0 0 ${w} ${rows.length}`} width={w * cell} height={rows.length * cell} shapeRendering="crispEdges" aria-hidden="true">
      {Object.entries(paths).map(([ch, d]) => <path key={ch} d={d} fill={colors[ch]} />)}
    </svg>
  );
}

const ROBOT_COLORS = { C: "#eceae3", K: "#090909", Y: "#f4d44d" };

function Robot({ cell, frame = 0, alert = false }: { cell: number; frame?: number; alert?: boolean }) {
  return (
    <div className="relative" aria-hidden="true">
      {alert && <span className="absolute -top-[2.1em] left-1/2 grid size-[1.6em] -translate-x-1/2 place-items-center bg-[#eceae3] font-mono text-[13px] font-bold text-black">!</span>}
      <Sprite rows={[...ROBOT_TOP, ...LEGS[frame % 4]]} cell={cell} colors={ROBOT_COLORS} />
    </div>
  );
}

/** Step label under or beside the art: number, name and the one fact that matters. */
function stepTone(i: number, cause: number, beat: Beat) {
  if (i === 5 && beat >= 1) return "failed";
  if (i === cause - 1 && beat >= 3) return "cause";
  return "plain";
}

// ── 1. Path: the pixel path, stripped to one row of six labelled stones ─────────────────────

export function HeroPath() {
  const story = useCase();
  const { beat, t, calm } = useBeat();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const tRef = useRef(t);
  useEffect(() => {
    tRef.current = t;
  }, [t]);
  const cause = story.cause === 6 ? 4 : story.cause;

  useGridCanvas(
    canvasRef,
    ({ px }: Frame) => {
      const tt = tRef.current % LOOP;
      const b = calm ? 3 : beatAt(tt);
      const groundY = px.h - 3;
      const col = (i: number) => Math.round(((i + 0.5) / 6) * px.w);
      px.clear(INK);
      px.rect(0, groundY, px.w, 1, CREAM);
      // Each step is a block as tall as the time it took, so the slow retry stands out.
      const colW = px.w / 6;
      const bw = Math.max(8, Math.round(colW) - 6);
      const left = (i: number) => Math.round(i * colW) + 3;
      const tall = (i: number) => Math.round((TALL[i] / 22) * (groundY - 15));
      for (let i = 0; i < 6; i++) {
        const tone = stepTone(i, cause, b as Beat);
        const x = left(i);
        const h = tall(i);
        if (tone === "failed") {
          // Step 06's block has snapped and fallen into a heap.
          px.rect(x, groundY - 4, Math.round(bw * 0.45), 4, RED);
          px.rect(x + Math.round(bw * 0.55), groundY - 2, Math.round(bw * 0.4), 2, RED);
          px.rect(x + Math.round(bw * 0.3), groundY - 7, 4, 3, RED);
          continue;
        }
        const c = tone === "cause" ? YELLOW : CREAM;
        px.rect(x, groundY - h, bw, 2, c);
        px.rect(x, groundY - h, 2, h, c);
        px.rect(x + bw - 2, groundY - h, 2, h, c);
        if (tone === "cause") px.rect(x, groundY - h, bw, h, YELLOW);
      }
      // The scan: a yellow line running back along the ground from 06 to the cause.
      const from = left(5) + bw;
      const to = left(cause - 1);
      if (b === 2) {
        const k = Math.min(1, (tt - BEATS[2]) / (BEATS[3] - BEATS[2]));
        const x = Math.round(from + (to - from) * k);
        px.rect(x, groundY, from - x, 1, YELLOW);
      }
      if (b === 3) px.rect(to, groundY, from - to, 1, YELLOW);
      // The robot walks along the block tops and stops at the edge of 06.
      const walk = Math.min(1, tt / BEATS[1]);
      const rx = b === 0 ? Math.round(left(0) + 6 + (left(5) - 6 - left(0)) * walk) : left(5) - 6;
      const over = Math.min(4, Math.max(0, Math.floor((rx - 3) / colW)));
      robotInFront(px, rx, groundY - tall(over), b === 0 ? Math.floor(tt * 8) : 0, b === 1 || b === 2);
    },
    { still: calm, redraw: story.id },
  );

  return (
    <section className="relative flex min-h-[calc(100svh-4rem)] flex-col overflow-hidden bg-[#090909] text-[#eceae3]" aria-labelledby="hero-title">
      <div className="mx-auto w-full max-w-[1360px] px-5 pt-[clamp(1.5rem,6svh,4.5rem)] md:px-10">
        <h1 id="hero-title" className={`${TITLE} max-w-[12ch] text-[clamp(3rem,min(8.6vw,13svh),8rem)]`}>See the step that broke.</h1>
        <p className="mt-6 max-w-[36rem] text-base leading-7 text-[#eceae3]/80 md:text-lg md:leading-8">{SUB}</p>
        <Actions />
      </div>
      <div className="mt-auto w-full pt-6">
        <p className="mx-auto w-full max-w-[1360px] px-5 pb-3 font-mono text-[10px] uppercase tracking-[0.14em] text-[#eceae3]/55 md:px-10">Example run · {story.agent} · each block is as tall as the time that step took</p>
        <div className="relative h-[clamp(8rem,22svh,13rem)]">
          <canvas ref={canvasRef} className="block [image-rendering:pixelated]" aria-hidden="true" />
        </div>
        <ol className="grid grid-cols-6 border-t-2 border-[#eceae3] font-mono text-[10px] uppercase tracking-[0.12em] md:text-[11px]" aria-label={`Example run: ${story.agent}`}>
          {story.steps.map((s, i) => {
            const tone = stepTone(i, cause, beat);
            return (
              <li key={i} className={`min-h-20 border-r border-[#eceae3]/20 px-2 py-3 transition-colors duration-500 last:border-r-0 md:px-4 ${tone === "cause" ? "bg-[#f4d44d] text-black" : ""}`}>
                <p className={tone === "failed" ? "text-[#ff4d3d]" : tone === "cause" ? "" : "text-[#eceae3]/55"}>
                  {two(i + 1)} {tone === "failed" ? "· failed" : tone === "cause" ? "· the cause" : ""}
                </p>
                <p className="mt-1 truncate normal-case tracking-normal md:text-[13px]">{s.name}</p>
                <p className={`mt-0.5 hidden truncate normal-case tracking-normal sm:block ${tone === "cause" ? "text-black/70" : "text-[#eceae3]/55"}`}>{i === 5 ? story.failShort : s.note}</p>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}

// ── 2. Trace: the product's own trace view is the picture ───────────────────────────────────

/** Block heights for the path take, out of 24: roughly how long each step ran. */
const TALL = [4, 9, 5, 6, 22, 4];

const BARS = [[0, 100], [2, 9], [11, 4], [16, 7], [24, 66], [91, 9]] as const;

export function HeroTrace() {
  const story = useCase();
  const { beat, t } = useBeat();
  const cell = useCell();
  const cause = story.cause === 6 ? 4 : story.cause;
  const shown = beat === 0 ? Math.min(6, Math.floor((t % LOOP) / (BEATS[1] / 6)) + 1) : 6;
  const rowH = 56;
  // The trace line runs from row 06 up to the cause row.
  const span = (6 - cause) * rowH;

  return (
    <section className="relative flex min-h-[calc(100svh-4rem)] items-center overflow-hidden bg-[#090909] text-[#eceae3]" aria-labelledby="hero-title">
      <div className="mx-auto grid w-full max-w-[1360px] items-center gap-12 px-5 py-14 md:px-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:gap-16">
        <div>
          <h1 id="hero-title" className={`${TITLE} max-w-[10ch] text-[clamp(3rem,min(7vw,13svh),7rem)]`}>See the step that broke.</h1>
          <p className="mt-6 max-w-[32rem] text-base leading-7 text-[#eceae3]/80 md:text-lg md:leading-8">{SUB}</p>
          <Actions />
        </div>

        <figure className="relative" aria-label={`Example trace: ${story.agent} failed at step 06; the cause was step ${two(cause)}`}>
          <div className="absolute -top-[calc(var(--c)*15)] right-10" style={{ ["--c" as string]: `${cell}px` }}>
            <Robot cell={cell} alert={beat === 1 || beat === 2} />
          </div>
          <div className="border-2 border-[#eceae3] bg-[#090909] shadow-[10px_10px_0_0_#eceae3]">
            <div className="flex items-center justify-between gap-4 border-b-2 border-[#eceae3] px-5 py-3 font-mono text-[11px] uppercase tracking-[0.14em]">
              <span>{story.agent} · {story.runId}</span>
              <span className="flex items-center gap-2">
                <span className={`size-2 ${beat === 0 ? "animate-pulse bg-[#eceae3]" : beat === 3 ? "bg-[#f4d44d]" : "bg-[#ff4d3d]"}`} />
                {beat === 0 ? "Recording" : beat === 1 ? "Failed at 06" : beat === 2 ? "Tracing back" : `Cause · step ${two(cause)}`}
              </span>
            </div>
            <ol className="relative py-2 font-mono text-[12px]">
              {story.steps.map((s, i) => {
                const tone = stepTone(i, cause, beat);
                const [x, w] = BARS[i];
                return (
                  <motion.li
                    key={i}
                    initial={false}
                    animate={{ opacity: i < shown ? 1 : 0, y: i < shown ? 0 : 6 }}
                    transition={{ duration: 0.3 }}
                    className={`relative grid h-14 grid-cols-[2.5rem_minmax(0,11rem)_minmax(0,1fr)] items-center gap-3 pl-10 pr-5 transition-colors duration-500 ${tone === "cause" ? "bg-[#f4d44d] text-black" : ""}`}
                  >
                    <span className={tone === "failed" ? "text-[#ff4d3d]" : tone === "cause" ? "" : "text-[#eceae3]/50"}>{two(i + 1)}</span>
                    <span className="min-w-0">
                      <span className="block truncate">{s.name}</span>
                      <span className={`block truncate text-[11px] ${tone === "failed" ? "text-[#ff4d3d]" : tone === "cause" ? "text-black/70" : "text-[#eceae3]/50"}`}>
                        {tone === "cause" ? `${story.causeShort} · the cause` : i === 5 && beat >= 1 ? story.failShort : s.note}
                      </span>
                    </span>
                    <span className="relative h-3">
                      <span className={`absolute inset-y-0 ${tone === "failed" ? "bg-[#ff4d3d]" : tone === "cause" ? "bg-black" : "bg-[#eceae3]/70"}`} style={{ left: `${x}%`, width: `${w}%` }} />
                    </span>
                  </motion.li>
                );
              })}
              {beat >= 2 && (
                <motion.span
                  aria-hidden="true"
                  className="absolute left-4 w-[3px] origin-bottom bg-[#f4d44d]"
                  style={{ bottom: 8 + rowH / 2, height: span }}
                  initial={{ scaleY: 0 }}
                  animate={{ scaleY: 1 }}
                  transition={{ duration: BEATS[3] - BEATS[2], ease: "linear" }}
                />
              )}
            </ol>
          </div>
        </figure>
      </div>
    </section>
  );
}

// ── 3. Poster: the headline is the picture, the run is one line under it ───────────────────

export function HeroPoster() {
  const story = useCase();
  const { beat, t } = useBeat();
  const cell = useCell();
  const cause = story.cause === 6 ? 4 : story.cause;
  const drawn = beat === 0 ? Math.min(1, (t % LOOP) / BEATS[1]) : 1;

  return (
    <section className="relative flex min-h-[calc(100svh-4rem)] flex-col overflow-hidden bg-[#090909] text-[#eceae3]" aria-labelledby="hero-title">
      <div className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col items-center px-5 pt-[clamp(2rem,7svh,5rem)] text-center md:px-10">
        <h1 id="hero-title" className={`${TITLE} text-[clamp(3.4rem,min(11.5vw,17svh),11rem)]`}>
          See the step<br />that <span className="relative inline-block">bro<span className="inline-block translate-y-[0.08em] rotate-[8deg]">ke.</span></span>
        </h1>
        <p className="mx-auto mt-6 max-w-[38rem] text-base leading-7 text-[#eceae3]/80 md:text-lg md:leading-8">{SUB}</p>
        <Actions center />
      </div>

      <div className="mx-auto mt-12 w-full max-w-[1440px] px-5 pb-10 md:px-10" aria-label={`Example run: ${story.agent} failed at step 06; the cause was step ${two(cause)}`} role="img">
        <div className="relative grid grid-cols-6 gap-2">
          <div className="absolute bottom-full mb-2 -translate-x-1/2" style={{ left: `${(beat === 0 ? drawn : 1) * (5 / 6) * 100}%` }}>
            <Robot cell={cell} frame={beat === 0 ? Math.floor(t * 8) : 0} alert={beat === 1 || beat === 2} />
          </div>
          {story.steps.map((s, i) => {
            const tone = stepTone(i, cause, beat);
            const fill = Math.max(0, Math.min(1, drawn * 6 - i));
            return (
              <div key={i} className="relative">
                {tone === "failed" ? (
                  <div className="flex h-4 gap-3" aria-hidden="true">
                    <span className="h-4 flex-1 bg-[#ff4d3d]" />
                    <span className="mt-2 h-4 flex-1 rotate-[6deg] bg-[#ff4d3d]" />
                  </div>
                ) : (
                  <div className="h-4 bg-[#eceae3]/15" aria-hidden="true">
                    <div className={`h-full transition-colors duration-500 ${tone === "cause" ? "bg-[#f4d44d]" : "bg-[#eceae3]"}`} style={{ width: `${fill * 100}%` }} />
                  </div>
                )}
                <p className={`mt-3 text-left font-mono text-[10px] uppercase tracking-[0.12em] md:text-[11px] ${tone === "failed" ? "text-[#ff4d3d]" : tone === "cause" ? "text-[#f4d44d]" : "text-[#eceae3]/55"}`}>
                  {two(i + 1)} · {tone === "failed" ? "failed" : tone === "cause" ? "the cause" : "ok"}
                </p>
                <p className="mt-1 truncate text-left font-mono text-[12px] md:text-[13px]">{s.name}</p>
              </div>
            );
          })}
          {beat === 2 && (
            <motion.span
              aria-hidden="true"
              className="absolute top-0 h-4 w-4 bg-[#f4d44d]"
              initial={{ left: `${(5 / 6) * 100}%` }}
              animate={{ left: `${((cause - 1) / 6) * 100}%` }}
              transition={{ duration: BEATS[3] - BEATS[2], ease: "linear" }}
            />
          )}
        </div>
      </div>
    </section>
  );
}
