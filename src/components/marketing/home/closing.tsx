"use client";

import { useEffect, useRef, useState } from "react";
import { useCase } from "./case-state";
import { CopyPromptButton } from "./copy-prompt";
import { MAIL } from "./founder";
import { BODY, LABEL, primary, secondary } from "./ui";
import { INK_GRID, InkMarks } from "./paper";
import { useCalm } from "./use-calm";

// The closing scene is a thing to do, not another headline: a field of square cells shaped like
// the logo's dissolve, recorded by a playhead like a run. One cell fails and pulses. The visitor
// clicks it, a yellow line walks back to the cell that caused it, and the answer appears. Left
// alone, it solves itself after a few seconds. The one call to start is the footer's, right below.


const ROWS = 6;
/** Seconds after the field comes into view: the playhead records, then the failure shows. */
const REC = 2.8;
/** Left alone this long after the failure shows, the scene finds the cause by itself. */
const AUTO = 3;
const FADE = "radial-gradient(ellipse 50% 58% at 50% 50%, black 58%, transparent 100%)";
const two = (n: number) => String(n).padStart(2, "0");

/** A small seeded random, so every visit draws the same field. */
function rng(seed: number) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}

/** The logo's dissolve: dense at the bottom and centre, thinning up and out. */
function build(cols: number, keep: number[]) {
  const rand = rng(11);
  const cells: number[] = [];
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < cols; c++) {
      const up = (r + 1) / ROWS;
      const mid = 1 - Math.abs(c - (cols - 1) / 2) / (cols / 2);
      cells.push(rand() < up * up * (0.45 + 0.55 * mid) ? 0.05 + rand() * 0.16 : 0);
    }
  }
  keep.forEach((i) => (cells[i] = Math.max(cells[i], 0.12)));
  return cells;
}

const ease = (x: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);
const spots = (cols: number, self: boolean) => ({ fail: { r: 2, c: Math.round(cols * 0.7) }, cause: self ? { r: 2, c: Math.round(cols * 0.7) } : { r: 4, c: Math.round(cols * 0.34) } });

function Field({ solved, onSolve, onSeen, failTag, causeTag, self, round }: { solved: boolean; onSolve: () => void; onSeen: () => void; failTag: string; causeTag: string; self: boolean; round: number }) {
  const calm = useCalm();
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [cols, setCols] = useState(24);
  // The draw loop reads these without restarting.
  const live = useRef({ solvedAt: solved ? 0 : -1, failTag, causeTag, self });
  const solve = useRef(onSolve);
  const seen = useRef(onSeen);
  useEffect(() => {
    solve.current = onSolve;
    seen.current = onSeen;
  }, [onSolve, onSeen]);
  useEffect(() => {
    live.current = { ...live.current, failTag, causeTag, self };
  }, [failTag, causeTag, self]);
  useEffect(() => {
    live.current.solvedAt = solved ? performance.now() : -1;
  }, [solved]);

  useEffect(() => {
    const box = wrap.current;
    const cv = canvas.current;
    const ctx = cv?.getContext("2d");
    if (!box || !cv || !ctx) return;

    let n = 24;
    let size = 40;
    let cells: number[] = [];
    let at = spots(n, false);
    let pointer: { x: number; y: number } | null = null;
    let raf = 0;
    let start = -1;
    let auto: ReturnType<typeof setTimeout> | undefined;

    const layout = () => {
      const w = box.clientWidth;
      n = w < 640 ? 12 : 24;
      setCols(n);
      size = w / n;
      at = spots(n, live.current.self);
      cells = build(n, [at.fail.r * n + at.fail.c, at.cause.r * n + at.cause.c]);
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(size * ROWS * dpr);
      cv.style.height = `${size * ROWS}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const tag = (text: string, x: number, y: number, bg: string) => {
      ctx.font = "600 10px ui-monospace, SFMono-Regular, Menlo, monospace";
      const w = ctx.measureText(text).width + 12;
      const left = Math.min(x, n * size - w - 2);
      ctx.fillStyle = bg;
      ctx.fillRect(left, y - 18, w, 16);
      ctx.fillStyle = "#090909";
      ctx.fillText(text, left + 6, y - 6.5);
    };

    const draw = (now: number) => {
      at = spots(n, live.current.self);
      const t = calm ? 99 : start < 0 ? 0 : (now - start) / 1000;
      const head = ease(t / REC) * n;
      const failed = t >= REC;
      const s = live.current.solvedAt;
      const walk = s < 0 ? 0 : calm ? 1 : ease((now - s) / 900);
      ctx.clearRect(0, 0, n * size, size * ROWS);

      for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < n; c++) {
          const x = c * size;
          const y = r * size;
          // Grid lines on every cell, so the field reads as a ruled sheet even where it is dark.
          ctx.strokeStyle = "rgba(236,234,227,0.07)";
          ctx.lineWidth = 1;
          ctx.strokeRect(x + 0.5, y + 0.5, size, size);
          if (c >= head) continue;
          let a = cells[r * n + c];
          if (!failed && c >= head - 1 && a > 0) a += 0.18; // the column being recorded flashes
          if (pointer) {
            const d = Math.hypot(pointer.x - (x + size / 2), pointer.y - (y + size / 2)) / size;
            if (d < 2.4) a = Math.max(a, 0.05) + (2.4 - d) * 0.09;
          }
          const isFail = failed && r === at.fail.r && c === at.fail.c;
          const isCause = walk >= 1 && r === at.cause.r && c === at.cause.c;
          ctx.fillStyle = isCause ? "#f4d44d" : isFail ? "#eceae3" : `rgba(236,234,227,${Math.min(a, 0.5)})`;
          ctx.fillRect(x + 1, y + 1, size - 1, size - 1);
        }
      }

      // The playhead, while the run is being recorded.
      if (!failed) {
        const x = head * size;
        const g = ctx.createLinearGradient(x - size, 0, x, 0);
        g.addColorStop(0, "rgba(236,234,227,0)");
        g.addColorStop(1, "rgba(236,234,227,0.12)");
        ctx.fillStyle = g;
        ctx.fillRect(x - size, 0, size, size * ROWS);
        ctx.fillStyle = "rgba(236,234,227,0.7)";
        ctx.fillRect(x - 1, 0, 2, size * ROWS);
        return;
      }

      const fx = at.fail.c * size;
      const fy = at.fail.r * size;
      // Until it is clicked, the failed cell sends out a yellow ring: this is the thing to press.
      if (s < 0 && !calm) {
        const k = ((now / 1000) % 1.4) / 1.4;
        ctx.strokeStyle = `rgba(244,212,77,${0.9 * (1 - k)})`;
        ctx.lineWidth = 2;
        const g = 3 + k * size * 0.45;
        ctx.strokeRect(fx - g, fy - g, size + g * 2, size + g * 2);
      }

      // The walk back: up from the failed cell, along, and down into its cause.
      if (walk > 0 && !live.current.self) {
        const ax = fx + size / 2;
        const cx = (at.cause.c + 0.5) * size;
        const cy = at.cause.r * size;
        const top = (at.fail.r - 0.5) * size;
        const legs = [
          [ax, fy, ax, top],
          [ax, top, cx, top],
          [cx, top, cx, cy],
        ];
        const lens = legs.map(([a, b, c2, d]) => Math.hypot(c2 - a, d - b));
        let left = walk * lens.reduce((sum, v) => sum + v, 0);
        ctx.strokeStyle = "#f4d44d";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(ax, fy);
        legs.forEach(([a, b, c2, d], k) => {
          if (left <= 0) return;
          const f = Math.min(1, left / lens[k]);
          ctx.lineTo(a + (c2 - a) * f, b + (d - b) * f);
          left -= lens[k];
        });
        ctx.stroke();
      }
      if (!(live.current.self && walk >= 1)) tag(live.current.failTag, fx + 4, fy + size - 4, "#eceae3");
      if (walk >= 1) tag(live.current.causeTag, at.cause.c * size + 4, at.cause.r * size + size - 4, "#f4d44d");
    };

    const frame = (now: number) => {
      draw(now);
      raf = requestAnimationFrame(frame);
    };

    layout();
    draw(performance.now());

    // Records once each time it comes into view (or each replay), then keeps drawing for the pulse.
    const io = new IntersectionObserver(
      ([e]) => {
        cancelAnimationFrame(raf);
        if (!e.isIntersecting) return;
        if (start < 0) {
          start = performance.now();
          // Left alone, it finds the cause by itself, timed from when it is first seen, so nobody
          // is left looking at an unsolved puzzle and nobody arrives to find it already solved.
          auto = setTimeout(() => solve.current(), (REC + AUTO) * 1000);
          seen.current();
        }
        if (calm) draw(performance.now());
        else raf = requestAnimationFrame(frame);
      },
      { threshold: 0.35 },
    );
    io.observe(box);
    const ro = new ResizeObserver(() => {
      layout();
      draw(performance.now());
    });
    ro.observe(box);
    const move = (e: PointerEvent) => {
      const r = cv.getBoundingClientRect();
      pointer = { x: e.clientX - r.left, y: e.clientY - r.top };
      if (calm) draw(performance.now());
    };
    const leave = () => {
      pointer = null;
      if (calm) draw(performance.now());
    };
    box.addEventListener("pointermove", move);
    box.addEventListener("pointerleave", leave);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(auto);
      io.disconnect();
      ro.disconnect();
      box.removeEventListener("pointermove", move);
      box.removeEventListener("pointerleave", leave);
    };
  }, [calm, round]);


  const at = spots(cols, self);
  return (
    <div
      ref={wrap}
      className="relative mx-auto mt-4 w-full max-w-[1280px] md:mt-6"
      // One elliptical mask fades the field into the ground on every side; a single mask needs no
      // compositing, which some browsers lack, so the edge never shows hard.
      style={{ maskImage: FADE, WebkitMaskImage: FADE }}
    >
      {/* The low yellow glow the field sits in. */}
      <span aria-hidden="true" className="absolute inset-0" style={{ background: "radial-gradient(ellipse 55% 80% at 50% 100%, rgba(244,212,77,0.18), rgba(244,212,77,0.05) 55%, transparent 75%)" }} />
      <canvas ref={canvas} aria-hidden="true" className="relative block w-full" />
      {/* The failed cell is a real button, so the scene works by keyboard too. */}
      <button
        type="button"
        onClick={onSolve}
        disabled={solved}
        aria-label="Find what caused the failed step"
        className="absolute cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f4d44d] disabled:cursor-default"
        style={{ left: `${(at.fail.c / cols) * 100}%`, top: `${(at.fail.r / ROWS) * 100}%`, width: `${100 / cols}%`, height: `${100 / ROWS}%` }}
      />
    </div>
  );
}

/**
 * The agent's clock under the headline: it runs from 2:00 a.m. while the run records, fast, and
 * stops at 2:01, in yellow, the moment the cause is found.
 */
function Clock({ seenAt, solved }: { seenAt: number | null; solved: boolean }) {
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (seenAt === null || solved) return;
    const t = setInterval(() => setNow(performance.now()), 120);
    return () => clearInterval(t);
  }, [seenAt, solved]);
  const secs = seenAt === null ? 0 : Math.min(55, Math.max(0, Math.floor(((now - seenAt) / 1000) * 6)));
  return (
    <p aria-hidden="true" className={`mt-6 flex items-baseline justify-center gap-3 transition-colors duration-300 ${solved ? "text-[#f4d44d]" : "text-[#eceae3]/75"}`}>
      <span className="font-pixel text-[clamp(1.75rem,3vw,2.5rem)] tabular-nums leading-none tracking-[-0.04em]">{solved ? "02:01:00" : `02:00:${two(secs)}`}</span>
      <span className={LABEL}>{solved ? "cause found" : "a.m. · agent running"}</span>
    </p>
  );
}

export function Closing() {
  const c = useCase();
  const [solved, setSolved] = useState(false);
  const [round, setRound] = useState(0);
  const [seenAt, setSeenAt] = useState<number | null>(null);
  const self = c.cause === 6;
  const cause = c.steps[c.cause - 1];
  const fail = c.steps[5];

  return (
    <section id="close" data-doc-grid="" style={INK_GRID} className="relative isolate overflow-hidden px-5 pb-10 pt-14 text-[#eceae3] md:px-10 md:pb-16 md:pt-20" aria-labelledby="close-title">
      {/* The light sheets' drafting grid, grain and marks, drawn in cream; the footer below shares them. */}
      <InkMarks marks="close" />
      <div className="relative z-10 mx-auto flex max-w-[1200px] flex-col items-center text-center">
        <p className={`text-[#eceae3]/55 ${LABEL}`}>Your next failed run</p>
        <h2 id="close-title" className="mt-5 font-pixel text-[clamp(2.8rem,7vw,6.5rem)] leading-[0.88] tracking-[-0.07em]">
          It breaks at 2 a.m.
          <span className="block text-[#eceae3]/40">You know why by 2:01.</span>
        </h2>
        <Clock seenAt={seenAt} solved={solved} />
      </div>

      <Field
        key={round}
        round={round}
        solved={solved}
        onSolve={() => setSolved(true)}
        onSeen={() => setSeenAt(performance.now())}
        self={self}
        failTag={`06 · FAILED`}
        causeTag={self ? "06 · FAILED AND CAUSE" : `${two(c.cause)} · CAUSE`}
      />

      {/* Under the field: what to do before the click, the answer after it. Both share one cell, so
          the room never changes and the page below never jumps; the buttons are there all along. */}
      <div className="mx-auto mt-2 flex max-w-[760px] flex-col items-center text-center">
        <div aria-live="polite" className="grid [&>*]:[grid-area:1/1]">
          <div aria-hidden={solved} className={`transition-opacity duration-500 ${solved ? "invisible opacity-0" : "opacity-100"}`}>
            <p className={`text-[#eceae3]/55 ${LABEL}`}>Your turn</p>
            <p className="mt-3 font-pixel text-[clamp(1.5rem,2.6vw,2.25rem)] leading-tight tracking-[-0.05em] text-balance">Click the pulsing square to find what broke it.</p>
            <p className={`mt-3 text-[#eceae3]/70 ${BODY}`}>Or wait a second. Uncoil finds it either way.</p>
          </div>
          <div aria-hidden={!solved} className={`transition-opacity duration-500 ${solved ? "opacity-100" : "invisible opacity-0"}`}>
            <p className={`text-[#f4d44d] ${LABEL}`}>Found at 2:01 · {fail.name} failed</p>
            <p className="mt-3 font-pixel text-[clamp(1.5rem,2.6vw,2.25rem)] leading-tight tracking-[-0.05em]">
              {self ? `It caused itself: ${c.failShort}.` : `Cause: step ${two(c.cause)}, ${cause.name}, ${c.causeShort}.`}
            </p>
            <p className={`mt-3 text-[#eceae3]/70 ${BODY}`}>
              That is what Uncoil shows on every run of your own agent.{" "}
              <button
                type="button"
                tabIndex={solved ? 0 : -1}
                onClick={() => {
                  setSolved(false);
                  setRound((r) => r + 1);
                }}
                className="whitespace-nowrap text-[#eceae3] underline underline-offset-4 hover:text-[#f4d44d] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f4d44d]"
              >
                Play it again
              </button>
            </p>
          </div>
        </div>
        <div className="mt-8 grid w-full gap-4 sm:flex sm:w-fit sm:flex-wrap sm:justify-center">
          <CopyPromptButton wide label="Copy the setup prompt" className={primary("ink")} />
          {/* While there are no customers yet, the founder sets it up with you: the fastest real start. */}
          <a href={`mailto:${MAIL}?subject=${encodeURIComponent("Set up Uncoil with me")}`} className={secondary("ink")}>
            Email me, I&apos;ll set it up with you
          </a>
        </div>
      </div>
    </section>
  );
}
