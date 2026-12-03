"use client";

import { useRef, useEffect, type CSSProperties } from "react";
import { motion } from "framer-motion";
import { CREAM, INK, RED, YELLOW } from "./pixels";
import { robotInFront } from "./hero-art";
import { hash, noise } from "./math";
import { board, BOARD } from "./steps-art";
import { useCell, useGridCanvas, type Frame } from "./use-grid";
import { two, type Case } from "./cases";
import { useCase } from "./case-state";
import { BEATS, HERO_BEAT_LOOP, beatAt, stepTone, type Beat } from "./hero-clock";
import { Actions, TITLE, useBeat } from "./hero-options";

// Three more hero ideas, each one big piece of pixel art with one focus: the robot pulling the
// run out of a coil, a big robot showing the run on its chest, and a magnifier reading a row of
// closed boxes. Picked with ?hero=6|7|8 while they are compared.

const LINE = "Uncoil records every step your AI agent takes and shows you the one that caused the failure.";

function Copy({ center = false, narrow = false }: { center?: boolean; narrow?: boolean }) {
  return (
    <div className={center ? "text-center" : ""}>
      <h1 id="hero-title" className={`${TITLE} ${narrow ? "max-w-[9ch] text-[clamp(3rem,min(7vw,13svh),7rem)]" : "max-w-[12ch] text-[clamp(3rem,min(8.6vw,13svh),8rem)]"} ${center ? "mx-auto" : ""}`}>See the step that broke.</h1>
      <p className={`mt-6 max-w-[30rem] text-base leading-7 text-[#eceae3]/80 md:text-lg md:leading-8 ${center ? "mx-auto" : ""}`}>{LINE}</p>
      <Actions center={center} />
    </div>
  );
}

/** One plain line that says what the picture is doing right now. */
function status(c: Case, beat: Beat, cause: number) {
  const s = c.steps[cause - 1];
  return [
    `Recording ${c.agent}, step by step`,
    `${c.steps[5].name} failed · ${c.failShort}`,
    `Reading the run back`,
    `The cause · ${s.name} · ${c.causeShort}`,
  ][beat];
}

function Status({ beat, story, cause, className = "" }: { beat: Beat; story: Case; cause: number; className?: string }) {
  return (
    <p className={`flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.14em] md:text-[11px] ${className}`} aria-live="off">
      <span className={`size-2 shrink-0 ${beat === 0 ? "animate-pulse bg-[#eceae3]" : beat === 3 ? "bg-[#f4d44d]" : "bg-[#ff4d3d]"}`} />
      <span className={beat === 3 ? "text-[#f4d44d]" : "text-[#eceae3]/80"}>{status(story, beat, cause)}</span>
    </p>
  );
}

const TONE = {
  plain: { rim: CREAM, fill: INK, ink: CREAM },
  failed: { rim: CREAM, fill: RED, ink: CREAM },
  cause: { rim: CREAM, fill: YELLOW, ink: INK },
};

// ── 6. Uncoil: the robot pulls the run out of a tangled coil, one step at a time ────────────

export function HeroUncoil() {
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
      const tt = tRef.current % HERO_BEAT_LOOP;
      const b: Beat = calm ? 3 : beatAt(tt);
      const groundY = px.h - 4;
      const R = Math.max(8, Math.min(Math.round(px.h * 0.36), Math.round(px.w * 0.085)));
      const cx = R + 4;
      const cy = groundY - 3 - R;
      const x0 = cx + R + 10;
      const x1 = px.w - 10;
      const beadX = (i: number) => Math.round(x0 + ((x1 - x0) * i) / 5);
      const walk = b === 0 ? Math.min(1, tt / BEATS[1]) : 1;
      const rx = Math.round(x0 - 6 + (beadX(5) - 4 - (x0 - 6)) * walk);

      px.clear(INK);
      px.rect(0, groundY, px.w, 1, CREAM);

      // The coil: a tight spiral that loosens as the run is pulled out of it. Its outer end
      // leaves at the bottom and becomes the cable on the ground.
      const turns = 5 - 3 * walk;
      const steps = Math.ceil(turns * 140);
      for (let k = 0; k <= steps; k++) {
        const th = (k / steps) * turns * Math.PI * 2;
        const r = R * (0.12 + (0.88 * k) / steps);
        const a = th - turns * Math.PI * 2 + Math.PI / 2;
        px.rect(cx + Math.cos(a) * r, cy + 3 + Math.sin(a) * r - 2, 2, 2, CREAM);
      }

      // The cable from the coil to the robot's hand, snapped just before step 06 once it fails.
      const snapAt = beadX(5) - 9;
      const end = b === 0 ? rx - 4 : beadX(5) + 4;
      if (b === 0 || end < snapAt) px.rect(cx, groundY - 3, end - cx, 2, CREAM);
      else {
        px.rect(cx, groundY - 3, snapAt - cx, 2, CREAM);
        px.rect(snapAt + 4, groundY - 3, end - snapAt - 4, 2, CREAM);
        px.rect(snapAt, groundY - 4, 1, 1, RED);
        px.rect(snapAt + 3, groundY - 2, 1, 1, RED);
      }

      // The trace back: a yellow pulse running along the cable from 06 to the cause.
      const causeX = beadX(cause - 1);
      if (b === 2) {
        const k = Math.min(1, (tt - BEATS[2]) / (BEATS[3] - BEATS[2]));
        const x = Math.round(snapAt + (causeX - snapAt) * k);
        px.rect(x, groundY - 3, 6, 2, YELLOW);
      }

      // A numbered board for each step the robot has pulled out so far.
      for (let i = 0; i < 6; i++) {
        const bx = beadX(i);
        if (b === 0 && rx < bx - 2) continue;
        const tone = stepTone(i, cause, b);
        px.rect(bx, groundY - 7, 1, 4, tone === "cause" ? YELLOW : CREAM);
        board(px, i + 1, bx - Math.floor(BOARD.w / 2), groundY - 7 - BOARD.h, TONE[tone]);
      }

      robotInFront(px, b === 0 ? rx : beadX(5) - 2, groundY - 3, b === 0 ? Math.floor(tt * 8) : 0, b === 1 || b === 2);
    },
    { still: calm, redraw: story.id },
  );

  return (
    <section className="relative flex min-h-[calc(100svh-4rem)] flex-col overflow-hidden bg-[#090909] text-[#eceae3]" aria-labelledby="hero-title">
      <div className="mx-auto w-full max-w-[1360px] px-5 pt-[clamp(1.5rem,6svh,4.5rem)] md:px-10">
        <Copy />
      </div>
      <div className="relative mt-auto w-full pt-8">
        <p className="absolute left-5 top-0 font-mono text-[10px] uppercase tracking-[0.14em] text-[#eceae3]/60">
          Your agent&apos;s run
        </p>
        <div className="relative h-[clamp(9rem,26svh,15rem)]">
          <canvas ref={canvasRef} className="block [image-rendering:pixelated]" aria-hidden="true" />
        </div>
        <div className="border-t-2 border-[#eceae3]">
          <div className="mx-auto w-full max-w-[1360px] px-5 py-4 md:px-10">
            <Status beat={beat} story={story} cause={cause} />
          </div>
        </div>
      </div>
    </section>
  );
}

// ── 7. Big robot: the agent itself, with the run on its chest screen ────────────────────────

/** The big robot drawn in cells: [x, y, w, h, colour]. 48 cells wide, 60 tall. */
const BODY: readonly (readonly [number, number, number, number, string])[] = [
  [23, 0, 2, 5, "c"], [21, 0, 6, 2, "c"],
  [8, 5, 32, 17, "c"], [10, 7, 28, 13, "k"],
  [20, 22, 8, 3, "c"],
  [2, 25, 44, 29, "c"], [4, 27, 40, 25, "k"],
  [0, 28, 2, 18, "c"], [46, 28, 2, 18, "c"],
  [12, 54, 7, 6, "c"], [29, 54, 7, 6, "c"],
];

export function HeroBigRobot() {
  const story = useCase();
  const { beat, t } = useBeat();
  const cause = story.cause === 6 ? 4 : story.cause;
  const shown = beat === 0 ? Math.min(6, Math.floor((t % HERO_BEAT_LOOP) / (BEATS[1] / 6)) + 1) : 6;
  const blink = Math.floor(t * 10) % 40 === 0;
  const shake = beat === 1 && (t % HERO_BEAT_LOOP) - BEATS[1] < 0.5;
  const colors: Record<string, string> = { c: "#eceae3", k: "#090909" };

  return (
    <section className="relative flex min-h-[calc(100svh-4rem)] items-center overflow-hidden bg-[#090909] text-[#eceae3]" aria-labelledby="hero-title">
      <div className="mx-auto grid w-full max-w-[1360px] items-center gap-10 px-5 py-12 md:px-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Copy narrow />
        <figure className="relative mx-auto w-full max-w-[34rem]" aria-label={`Your agent: ${story.agent} failed at step 06; the cause was step ${two(cause)}`}>
          <motion.div animate={shake ? { x: [0, -6, 6, -4, 4, 0] } : { x: 0 }} transition={{ duration: 0.45 }} className="relative" style={{ aspectRatio: "48 / 60" }}>
            <svg viewBox="0 0 48 60" className="absolute inset-0 size-full" shapeRendering="crispEdges" aria-hidden="true">
              {BODY.map(([x, y, w, h, c], i) => <rect key={i} x={x} y={y} width={w} height={h} fill={colors[c]} />)}
              {/* Eyes: square and steady, crossed out while the run is failing. */}
              {beat === 1 || beat === 2 ? (
                <>
                  <path d="M15 10h2v2h-2zM19 10h2v2h-2zM17 12h2v2h-2zM15 14h2v2h-2zM19 14h2v2h-2z" fill="#ff4d3d" />
                  <path d="M27 10h2v2h-2zM31 10h2v2h-2zM29 12h2v2h-2zM27 14h2v2h-2zM31 14h2v2h-2z" fill="#ff4d3d" />
                </>
              ) : (
                <>
                  <rect x={15} y={blink ? 12 : 10} width={6} height={blink ? 1 : 5} fill="#eceae3" />
                  <rect x={27} y={blink ? 12 : 10} width={6} height={blink ? 1 : 5} fill="#eceae3" />
                </>
              )}
            </svg>
            {/* The chest screen: the run, one row per step. Sits on the screen cells 6..42 x 29..50. */}
            <ol className="absolute flex flex-col justify-center font-mono text-[11px] leading-none md:text-[12px]" style={{ left: `${(6 / 48) * 100}%`, top: `${(29 / 60) * 100}%`, width: `${(36 / 48) * 100}%`, height: `${(21 / 60) * 100}%` } as CSSProperties}>
              {story.steps.map((s, i) => {
                const tone = stepTone(i, cause, beat);
                return (
                  <li key={i} className={`flex flex-1 items-center gap-3 px-2 transition-[opacity,background-color] duration-500 ${i < shown ? "opacity-100" : "opacity-0"} ${tone === "cause" ? "bg-[#f4d44d] text-black" : tone === "failed" ? "text-[#ff4d3d]" : ""}`}>
                    <span className={tone === "plain" ? "text-[#eceae3]/50" : ""}>{two(i + 1)}</span>
                    <span className="min-w-0 flex-1 truncate">{s.name}</span>
                    <span className="hidden truncate text-[10px] uppercase tracking-[0.1em] sm:inline">{tone === "cause" ? "the cause" : tone === "failed" ? "failed" : ""}</span>
                  </li>
                );
              })}
              {beat === 2 && (
                <motion.span aria-hidden="true" className="absolute inset-x-0 h-[2px] bg-[#f4d44d]" initial={{ top: "95%" }} animate={{ top: `${((cause - 0.5) / 6) * 100}%` }} transition={{ duration: BEATS[3] - BEATS[2], ease: "linear" }} />
              )}
            </ol>
          </motion.div>
          <figcaption className="mt-5 flex justify-center">
            <Status beat={beat} story={story} cause={cause} />
          </figcaption>
        </figure>
      </div>
    </section>
  );
}

// ── 8. Lens: the run is a row of closed boxes until a magnifier reads them ─────────────────

/** A pixel magnifier, 16 x 16 cells: a ring and a handle down to the right. */
const LENS = [
  "....######......",
  "..##......##....",
  ".#..........#...",
  ".#..........#...",
  "#............#..",
  "#............#..",
  "#............#..",
  "#............#..",
  ".#..........#...",
  ".#..........#...",
  "..##......###...",
  "....######.###..",
  "............###.",
  ".............###",
  "..............##",
  "................",
];

export function HeroLens() {
  const story = useCase();
  const { beat, t, calm } = useBeat();
  const cell = useCell();
  const cause = story.cause === 6 ? 4 : story.cause;
  const s = t % HERO_BEAT_LOOP;
  // Where the lens sits, in steps: it reads 01 to 06, then goes back to the cause.
  const at = calm || beat === 3 ? cause - 1 : beat === 0 ? Math.min(5, (s / BEATS[1]) * 5.4) : beat === 1 ? 5 : 5 - (5 - (cause - 1)) * Math.min(1, (s - BEATS[2]) / (BEATS[3] - BEATS[2]));
  const lensPath = LENS.map((row, y) => [...row].map((ch, x) => (ch === "#" ? `M${x} ${y}h1v1h-1z` : "")).join("")).join("");

  return (
    <section className="relative flex min-h-[calc(100svh-4rem)] flex-col overflow-hidden bg-[#090909] text-[#eceae3]" aria-labelledby="hero-title">
      <div className="mx-auto w-full max-w-[1360px] px-5 pt-[clamp(1.5rem,6svh,4.5rem)] md:px-10">
        <Copy />
      </div>
      <div className="mx-auto mt-auto w-full max-w-[1360px] px-5 pb-10 pt-14 md:px-10" role="img" aria-label={`Example run: ${story.agent} failed at step 06; the cause was step ${two(cause)}`}>
        <p className="mb-4 font-mono text-[10px] uppercase tracking-[0.14em] text-[#eceae3]/60">Your agent&apos;s run · six steps, closed boxes until Uncoil reads them</p>
        <div className="relative grid grid-cols-6 gap-3">
          {story.steps.map((st, i) => {
            const tone = stepTone(i, cause, beat);
            const read = beat > 0 || calm || at >= i - 0.3;
            const under = Math.abs(at - i) < 0.5;
            return (
              <div key={i} className={`relative h-28 border-2 p-3 font-mono transition-colors duration-500 md:h-32 ${tone === "cause" ? "border-[#f4d44d] bg-[#f4d44d] text-black" : tone === "failed" ? "border-[#ff4d3d] text-[#ff4d3d]" : "border-[#eceae3] text-[#eceae3]"}`}>
                <p className={`text-[11px] ${tone === "plain" ? "text-[#eceae3]/55" : ""}`}>{two(i + 1)}</p>
                {read ? (
                  <>
                    <p className={`mt-2 truncate text-[12px] md:text-[13px] ${under || tone !== "plain" ? "" : "opacity-70"}`}>{st.name}</p>
                    <p className={`mt-1 truncate text-[10px] uppercase tracking-[0.1em] ${tone === "cause" ? "text-black/70" : tone === "failed" ? "" : "text-[#eceae3]/50"}`}>
                      {tone === "cause" ? "the cause" : tone === "failed" ? "failed" : st.note}
                    </p>
                  </>
                ) : (
                  <div className="mt-3 space-y-2" aria-hidden="true">
                    <span className="block h-2 w-3/4 bg-[#eceae3]/20" />
                    <span className="block h-2 w-1/2 bg-[#eceae3]/20" />
                  </div>
                )}
              </div>
            );
          })}
          <svg
            aria-hidden="true"
            viewBox="0 0 16 16"
            width={16 * cell * 1.5}
            height={16 * cell * 1.5}
            shapeRendering="crispEdges"
            className="pointer-events-none absolute -top-10 transition-[left] duration-100 ease-linear"
            style={{ left: `calc(${((at + 0.5) / 6) * 100}% - ${16 * cell * 0.62}px)` }}
          >
            <path d={lensPath} fill={beat === 3 ? "#f4d44d" : "#eceae3"} />
          </svg>
        </div>
        <Status beat={beat} story={story} cause={cause} className="mt-6" />
      </div>
    </section>
  );
}

// ── 9. Road: one big night scene, the run as a road running to the horizon ─────────────────

export function HeroRoad() {
  const story = useCase();
  const { beat, t, calm } = useBeat();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const tRef = useRef(t);
  const mouse = useRef(0);
  useEffect(() => {
    tRef.current = t;
  }, [t]);
  useEffect(() => {
    const move = (e: PointerEvent) => {
      mouse.current = e.clientX / window.innerWidth - 0.5;
    };
    window.addEventListener("pointermove", move);
    return () => window.removeEventListener("pointermove", move);
  }, []);
  // Depth along the road, 0 at the horizon and 1 at the bottom edge: the cause sits far off,
  // the failure nearer, so the scan runs up the road into the distance.
  const CAUSE_D = 0.34;
  const CRACK_D = 0.66;

  useGridCanvas(
    canvasRef,
    ({ px, seconds }: Frame) => {
      const tt = tRef.current % HERO_BEAT_LOOP;
      const b: Beat = calm ? 3 : beatAt(tt);
      const { w, h } = px;
      const hz = Math.round(h * 0.66);
      const vx = Math.round(w / 2 + mouse.current * -6);
      const rowOf = (d: number) => Math.round(hz + d * (h - hz));
      const half = (d: number) => 1 + d * w * 0.42;
      px.clear(INK);

      // Sky: a few stars that twinkle slowly, none behind the headline band.
      for (let i = 0; i < 46; i++) {
        const x = Math.floor(hash(i, 3) * w);
        const y = Math.floor(hash(i, 7) * hz * 0.9);
        if (y < h * 0.34 && x > w * 0.2 && x < w * 0.8) continue;
        if (hash(i + Math.floor(seconds * 0.8), 11) > 0.9) continue;
        px.set(x, y, CREAM);
      }

      // A big banded moon sinking behind the horizon, right where the road ends.
      const mr = Math.round(Math.min(w * 0.11, h * 0.2));
      const my = hz - Math.round(mr * 0.1);
      for (let y = -mr; y <= mr; y++) {
        if (my + y >= hz) break;
        // Bands cut through its lower half, thicker toward the horizon.
        if (y > -mr * 0.5 && (y + mr) % (y > -mr * 0.2 ? 3 : 5) === 0) continue;
        const span = Math.floor(Math.sqrt(mr * mr - y * y));
        px.rect(vx - span, my + y, span * 2 + 1, 1, CREAM);
      }

      // Mountains frame the road: low in the middle, rising toward both edges. Two layers,
      // the nearer one moves more under the pointer.
      ([[0.5, 21, 3], [1, 5, 8]] as const).forEach(([near, seed, shift]) => {
        for (let x = 0; x < w; x++) {
          const wx = x + mouse.current * shift * 4;
          const edge = Math.min(1, Math.abs(x - vx) / (w * 0.5));
          const peak = h * (0.05 + 0.13 * near) * Math.pow(edge, 1.3) * (0.5 + 0.8 * noise(wx * 0.035, seed));
          const top = Math.round(hz - peak);
          if (top >= hz) continue;
          px.rect(x, top, 1, hz - top, INK);
          px.rect(x, top, 1, 2, CREAM);
        }
      });
      px.rect(0, hz, w, 1, CREAM);

      // The ground: a perspective grid that rolls toward you while the run records.
      const roll = b === 0 ? seconds * 0.9 : 0;
      for (let k = 0; k < 5; k++) {
        const z = ((k - (roll % 1) + 5) % 5) + 1;
        const y = Math.round(hz + (h - hz) * (1.1 / z));
        if (y > hz + 4 && y < h) px.rect(0, y, w, 1, CREAM);
      }

      // The road itself: a dark lane over the grid with a bright double edge.
      for (let y = hz + 1; y < h; y++) {
        const d = (y - hz) / (h - hz);
        const hw = half(d);
        px.rect(vx - hw, y, hw * 2 + 1, 1, INK);
        px.rect(vx - hw - 2, y, 2, 1, CREAM);
        px.rect(vx + hw + 1, y, 2, 1, CREAM);
        if (Math.floor(4 / (d + 0.05) - roll * 6) % 2 === 0) px.rect(vx - Math.round(d * 2), y, Math.max(1, Math.round(d * 4)), 1, CREAM);
      }

      // The failure: a jagged chasm across the road, with red edges.
      if (b >= 1) {
        const y = rowOf(CRACK_D);
        const hw = half(CRACK_D);
        for (let x = Math.round(vx - hw - 2); x <= vx + hw + 2; x++) {
          const top = y - 1 - Math.round(noise(x * 0.3, 2) * 2);
          const bot = y + 2 + Math.round(noise(x * 0.3, 8) * 3);
          px.rect(x, top, 1, bot - top, INK);
          px.set(x, top, RED);
          px.set(x, bot, RED);
        }
      }

      // The scan: a yellow band climbing the road from the crack to the cause.
      if (b === 2) {
        const k = Math.min(1, (tt - BEATS[2]) / (BEATS[3] - BEATS[2]));
        const d = CRACK_D + (CAUSE_D - CRACK_D) * k;
        const y = rowOf(d);
        const hw = half(d);
        px.rect(vx - hw, y, hw * 2 + 1, 1, YELLOW);
      }

      // The cause: a lantern beside the road that lights once the scan reaches it.
      const ly = rowOf(CAUSE_D);
      const lx = Math.round(vx + half(CAUSE_D) + 4);
      px.rect(lx, ly - 14, 1, 14, CREAM);
      px.rect(lx - 2, ly - 18, 5, 4, b === 3 ? YELLOW : CREAM);
      px.rect(lx - 1, ly - 17, 3, 2, b === 3 ? YELLOW : INK);
      if (b === 3) {
        px.rect(vx - half(CAUSE_D), ly, half(CAUSE_D) * 2 + 1, 1, YELLOW);
        for (let r = 0; r < 3; r++) px.set(lx - 4 - r * 2, ly - 16 + r, YELLOW);
      }

      // The robot walks up the road toward the crack, and stops at its edge.
      const walk = b === 0 ? Math.min(1, tt / BEATS[1]) : 1;
      const rd = 0.98 - (0.98 - CRACK_D - 0.06) * walk;
      robotInFront(px, vx - 2, rowOf(rd), b === 0 ? Math.floor(tt * 8) : 0, b === 1 || b === 2);
    },
    { still: calm, redraw: story.id },
  );

  return (
    <section className="relative isolate flex min-h-[calc(100svh-4rem)] flex-col overflow-hidden bg-[#090909] text-[#eceae3]" aria-labelledby="hero-title">
      <div className="absolute inset-0 -z-10" aria-hidden="true">
        <canvas ref={canvasRef} className="block [image-rendering:pixelated]" />
      </div>
      <div className="mx-auto w-full max-w-[1360px] px-5 pt-[clamp(1.5rem,5svh,4rem)] text-center md:px-10">
        <h1 id="hero-title" className={`${TITLE} mx-auto text-[clamp(3rem,min(8vw,12svh),7.5rem)]`}>See the step that broke.</h1>
        <p className="mx-auto mt-5 max-w-[30rem] text-base leading-7 text-[#eceae3]/80 md:text-lg md:leading-8">{LINE}</p>
        <Actions center />
      </div>
      <div className="pointer-events-none absolute inset-x-0 bottom-6 flex justify-center px-5">
        <Status beat={beat} story={story} cause={story.cause === 6 ? 4 : story.cause} className="border border-[#eceae3]/30 bg-[#090909] px-3 py-2" />
      </div>
    </section>
  );
}
