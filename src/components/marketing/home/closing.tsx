"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { useCase } from "./case-state";
import { CopyPromptButton } from "./copy-prompt";
import { BODY, LABEL, primary, secondary } from "./ui";
import { useCalm } from "./use-calm";

// The closing scene is a thing to do, not another headline: a field of square cells shaped like
// the logo's dissolve, recorded by a playhead like a run. One cell fails and pulses. The visitor
// clicks it, a yellow line walks back to the cell that caused it, and the answer appears with the
// one step that puts Uncoil on their own agent. Left alone, it solves itself after a few seconds.

/** The faint scanlines on the closing panel; the seam above it draws them too. */
export const SCANLINES = { backgroundImage: "repeating-linear-gradient(0deg, rgba(236,234,227,0.035) 0 1px, transparent 1px 6px)" } as const;

const ROWS = 8;
/** Seconds after the field comes into view: the playhead records, then the failure shows. */
const REC = 2.8;
/** Left alone this long after the failure shows, the scene finds the cause by itself. */
const AUTO = 7;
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
const spots = (cols: number, self: boolean) => ({ fail: { r: 3, c: Math.round(cols * 0.7) }, cause: self ? { r: 3, c: Math.round(cols * 0.7) } : { r: 5, c: Math.round(cols * 0.34) } });

function Field({ solved, onSolve, failTag, causeTag, self, round }: { solved: boolean; onSolve: () => void; failTag: string; causeTag: string; self: boolean; round: number }) {
  const calm = useCalm();
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [cols, setCols] = useState(24);
  // The draw loop reads these without restarting.
  const live = useRef({ solvedAt: solved ? 0 : -1, failTag, causeTag, self });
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
        if (start < 0) start = performance.now();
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
      io.disconnect();
      ro.disconnect();
      box.removeEventListener("pointermove", move);
      box.removeEventListener("pointerleave", leave);
    };
  }, [calm, round]);

  // Left alone, it finds the cause by itself, so nobody is left looking at an unsolved puzzle.
  useEffect(() => {
    if (solved) return;
    const t = setTimeout(onSolve, (REC + AUTO) * 1000);
    return () => clearTimeout(t);
  }, [solved, onSolve, round]);

  const at = spots(cols, self);
  return (
    <div
      ref={wrap}
      className="relative mx-auto mt-8 w-full max-w-[1280px] md:mt-10"
      style={{
        maskImage: "linear-gradient(180deg, transparent 0%, black 22%, black 84%, transparent 100%), linear-gradient(90deg, transparent 0%, black 14%, black 86%, transparent 100%)",
        maskComposite: "intersect",
        WebkitMaskComposite: "source-in",
      }}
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

export function Closing() {
  const c = useCase();
  const [solved, setSolved] = useState(false);
  const [round, setRound] = useState(0);
  const self = c.cause === 6;
  const cause = c.steps[c.cause - 1];
  const fail = c.steps[5];

  return (
    <section id="close" className="relative isolate overflow-hidden bg-[#090909] px-5 pb-16 pt-20 text-[#eceae3] md:px-10 md:pb-24 md:pt-28" aria-labelledby="close-title">
      {/* Faint scanlines, the same texture as the other ink panels on the page. */}
      <span aria-hidden="true" className="absolute inset-0 -z-10 opacity-60" style={SCANLINES} />
      <div className="relative z-10 mx-auto flex max-w-[1200px] flex-col items-center text-center">
        <p className={`text-[#eceae3]/55 ${LABEL}`}>Try it</p>
        <h2 id="close-title" className="mt-6 font-pixel text-[clamp(2.6rem,6vw,5.5rem)] leading-[0.88] tracking-[-0.07em]">
          A run just failed.
          <span className="block text-[#eceae3]/40">Click it. Find the cause.</span>
        </h2>
      </div>

      <Field
        key={round}
        round={round}
        solved={solved}
        onSolve={() => setSolved(true)}
        self={self}
        failTag={`06 · FAILED`}
        causeTag={self ? "06 · FAILED AND CAUSE" : `${two(c.cause)} · CAUSE`}
      />

      {/* The answer. It always takes its room, so the page below never jumps when it appears. */}
      <div aria-live="polite" className={`mx-auto mt-6 flex max-w-[760px] flex-col items-center text-center transition-opacity duration-500 ${solved ? "opacity-100" : "pointer-events-none opacity-0"}`} inert={!solved}>
        <p className={`text-[#f4d44d] ${LABEL}`}>Found in one click</p>
        <p className="mt-3 font-pixel text-[clamp(1.5rem,2.6vw,2.25rem)] leading-tight tracking-[-0.05em]">
          {fail.name} failed. {self ? "It caused it too." : `Step ${two(c.cause)}, ${cause.name}, caused it: ${c.causeShort}.`}
        </p>
        <p className={`mt-3 text-[#eceae3]/70 ${BODY}`}>That is what Uncoil shows on every run of your own agent.</p>
        <div className="mt-7 grid w-full gap-4 sm:flex sm:w-fit sm:flex-wrap sm:justify-center">
          <CopyPromptButton wide label="Copy the setup prompt" className={primary("ink")} />
          <button
            type="button"
            onClick={() => {
              setSolved(false);
              setRound((r) => r + 1);
            }}
            className={secondary("ink")}
          >
            Play it again
          </button>
          <Link href="/demo/project" className="inline-flex min-h-11 items-center justify-center gap-2 text-[15px] text-[#eceae3]/75 underline underline-offset-4 hover:text-[#f4d44d]">
            Open the full demo <ArrowRight aria-hidden="true" className="size-4" />
          </Link>
        </div>
      </div>
    </section>
  );
}
