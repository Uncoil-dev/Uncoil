"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { appHref } from "@/lib/app-links";
import { CopyPromptButton } from "./copy-prompt";
import { BODY, LABEL, primary, secondary } from "./ui";
import { useCalm } from "./use-calm";

// The closing scene: one big centered line and the two ways to start, over a field of square
// cells shaped like the logo's dissolve, dense at the bottom and scattering upward. A playhead
// sweeps across and records the field like a run, one cell fails and flashes cream, then a yellow
// line walks back to the cell that caused it, which turns yellow. The field dissolves and the run
// plays again. Cells near the pointer brighten, so the field answers the visitor.

/** The faint scanlines on the closing panel; the seam above it draws them too. */
export const SCANLINES = { backgroundImage: "repeating-linear-gradient(0deg, rgba(236,234,227,0.035) 0 1px, transparent 1px 6px)" } as const;

const ROWS = 8;
/** One run, in seconds: record, fail, walk back, hold, dissolve. */
const T = { rec: 3.6, fail: 3.8, walk: 4.2, walked: 5.2, hold: 8.2, gone: 9.6, loop: 10 } as const;

/** A small seeded random, so every visit draws the same field. */
function rng(seed: number) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}

type Cell = { lit: number; out: number };

/** The logo's dissolve: dense at the bottom and centre, thinning up and out. */
function build(cols: number, fail: number, cause: number) {
  const rand = rng(11);
  const cells: Cell[] = [];
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < cols; c++) {
      const up = (r + 1) / ROWS;
      const mid = 1 - Math.abs(c - (cols - 1) / 2) / (cols / 2);
      const on = rand() < up * up * (0.45 + 0.55 * mid);
      cells.push({ lit: on ? 0.05 + rand() * 0.16 : 0, out: rand() });
    }
  }
  // The two cells the story needs are always there.
  cells[fail].lit = Math.max(cells[fail].lit, 0.12);
  cells[cause].lit = Math.max(cells[cause].lit, 0.12);
  return cells;
}

const ease = (x: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);

function Field() {
  const calm = useCalm();
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const box = wrap.current;
    const cv = canvas.current;
    const ctx = cv?.getContext("2d");
    if (!box || !cv || !ctx) return;

    let cols = 24;
    let size = 40;
    let cells: Cell[] = [];
    let failAt = { r: 4, c: 16 };
    let causeAt = { r: 6, c: 9 };
    let pointer: { x: number; y: number } | null = null;
    let raf = 0;
    let start = performance.now();
    let seen = false;

    const layout = () => {
      const w = box.clientWidth;
      cols = w < 640 ? 12 : 24;
      size = w / cols;
      failAt = { r: 4, c: Math.round(cols * 0.7) };
      causeAt = { r: 6, c: Math.round(cols * 0.36) };
      cells = build(cols, failAt.r * cols + failAt.c, causeAt.r * cols + causeAt.c);
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(size * ROWS * dpr);
      cv.style.height = `${size * ROWS}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const tag = (text: string, x: number, y: number, bg: string) => {
      ctx.font = "600 10px ui-monospace, SFMono-Regular, Menlo, monospace";
      const w = ctx.measureText(text).width + 12;
      ctx.fillStyle = bg;
      ctx.fillRect(x, y - 18, w, 16);
      ctx.fillStyle = "#090909";
      ctx.fillText(text, x + 6, y - 6.5);
    };

    const draw = (t: number) => {
      const w = cols * size;
      ctx.clearRect(0, 0, w, size * ROWS);
      const head = calm ? cols : ease(t / T.rec) * (failAt.c + 1);
      const failed = calm || t >= T.fail;
      const walk = calm ? 1 : ease((t - T.walk) / (T.walked - T.walk));
      const fade = calm ? 0 : Math.max(0, (t - T.hold) / (T.gone - T.hold));
      const after = Math.max(0, (t - T.rec) / 2.5); // the rest of the row records after the failure, faster
      const reach = failed ? failAt.c + 1 + after * cols : head;

      for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < cols; c++) {
          const i = r * cols + c;
          const cell = cells[i];
          const x = c * size;
          const y = r * size;
          // Grid lines on every cell, so the field reads as a ruled sheet even where it is dark.
          ctx.strokeStyle = "rgba(236,234,227,0.07)";
          ctx.lineWidth = 1;
          ctx.strokeRect(x + 0.5, y + 0.5, size, size);
          if (c >= reach || cell.out < fade) continue;
          let a = cell.lit;
          // The column the playhead is on flashes as it is recorded.
          if (!calm && !failed && c >= head - 1 && c < head && a > 0) a += 0.18;
          if (pointer) {
            const d = Math.hypot(pointer.x - (x + size / 2), pointer.y - (y + size / 2)) / size;
            if (d < 2.4) a = Math.max(a, 0.05) + (2.4 - d) * 0.09;
          }
          const isFail = failed && r === failAt.r && c === failAt.c;
          const isCause = walk >= 1 && r === causeAt.r && c === causeAt.c;
          ctx.fillStyle = isCause ? "#f4d44d" : isFail ? "#eceae3" : `rgba(236,234,227,${Math.min(a, 0.5)})`;
          ctx.fillRect(x + 1, y + 1, size - 1, size - 1);
        }
      }

      // The playhead, while the run is being recorded.
      if (!calm && !failed) {
        const x = head * size;
        const g = ctx.createLinearGradient(x - size, 0, x, 0);
        g.addColorStop(0, "rgba(236,234,227,0)");
        g.addColorStop(1, "rgba(236,234,227,0.12)");
        ctx.fillStyle = g;
        ctx.fillRect(x - size, 0, size, size * ROWS);
        ctx.fillStyle = "rgba(236,234,227,0.7)";
        ctx.fillRect(x - 1, 0, 2, size * ROWS);
      }

      if (fade < 1 && failed) {
        ctx.globalAlpha = 1 - fade;
        // The walk back: up from the failed cell, along, and down into its cause.
        if (walk > 0) {
          const fx = (failAt.c + 0.5) * size;
          const fy = failAt.r * size;
          const cx = (causeAt.c + 0.5) * size;
          const cy = causeAt.r * size;
          const top = (failAt.r - 0.5) * size;
          const legs = [
            [fx, fy, fx, top],
            [fx, top, cx, top],
            [cx, top, cx, cy],
          ];
          const lens = legs.map(([a, b, c2, d]) => Math.hypot(c2 - a, d - b));
          let left = walk * lens.reduce((s, n) => s + n, 0);
          ctx.strokeStyle = "#f4d44d";
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.moveTo(fx, fy);
          legs.forEach(([a, b, c2, d], k) => {
            if (left <= 0) return;
            const f = Math.min(1, left / lens[k]);
            ctx.lineTo(a + (c2 - a) * f, b + (d - b) * f);
            left -= lens[k];
          });
          ctx.stroke();
        }
        tag("FAILED", failAt.c * size + 4, failAt.r * size + size - 4, "#eceae3");
        if (walk >= 1) tag("CAUSE", causeAt.c * size + 4, causeAt.r * size + size - 4, "#f4d44d");
        ctx.globalAlpha = 1;
      }
    };

    const frame = (now: number) => {
      const t = ((now - start) / 1000) % T.loop;
      draw(t);
      raf = requestAnimationFrame(frame);
    };

    layout();
    draw(calm ? T.hold : 0);

    // Plays only while on screen, from the top of the run each time it comes into view.
    const io = new IntersectionObserver(
      ([e]) => {
        if (calm) return;
        if (e.isIntersecting && !seen) {
          seen = true;
          start = performance.now();
          raf = requestAnimationFrame(frame);
        } else if (!e.isIntersecting && seen) {
          seen = false;
          cancelAnimationFrame(raf);
        }
      },
      { threshold: 0.35 },
    );
    io.observe(box);
    const ro = new ResizeObserver(() => {
      layout();
      if (calm || !seen) draw(calm ? T.hold : 0);
    });
    ro.observe(box);
    const move = (e: PointerEvent) => {
      const r = cv.getBoundingClientRect();
      pointer = { x: e.clientX - r.left, y: e.clientY - r.top };
      if (calm) draw(T.hold);
    };
    const leave = () => {
      pointer = null;
      if (calm) draw(T.hold);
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
  }, [calm]);

  return (
    <div
      ref={wrap}
      aria-hidden="true"
      className="relative mx-auto -mt-4 w-full max-w-[1280px] md:-mt-8"
      style={{
        maskImage: "linear-gradient(180deg, transparent 0%, black 30%, black 82%, transparent 100%), linear-gradient(90deg, transparent 0%, black 14%, black 86%, transparent 100%)",
        maskComposite: "intersect",
        WebkitMaskComposite: "source-in",
      }}
    >
      {/* The low yellow glow the field sits in. */}
      <span className="absolute inset-0" style={{ background: "radial-gradient(ellipse 55% 80% at 50% 100%, rgba(244,212,77,0.2), rgba(244,212,77,0.05) 55%, transparent 75%)" }} />
      <canvas ref={canvas} className="relative block w-full" />
    </div>
  );
}

export function Closing() {
  return (
    <section id="close" className="relative isolate overflow-hidden bg-[#090909] px-5 pt-20 text-[#eceae3] md:px-10 md:pt-28" aria-labelledby="close-title">
      {/* Faint scanlines, the same texture as the other ink panels on the page. */}
      <span aria-hidden="true" className="absolute inset-0 -z-10 opacity-60" style={SCANLINES} />
      <div className="relative z-10 mx-auto flex max-w-[1200px] flex-col items-center text-center">
        <p className={`text-[#eceae3]/55 ${LABEL}`}>Your next failed run</p>
        <h2 id="close-title" className="mt-6 font-pixel text-[clamp(2.8rem,7vw,6.5rem)] leading-[0.88] tracking-[-0.07em]">
          Know which step broke.
          <span className="block text-[#eceae3]/40">Before your users do.</span>
        </h2>
        <p className={`mt-6 max-w-lg text-balance text-[#eceae3]/70 ${BODY}`}>Every run recorded, the step that caused a failure marked. Free to start, about five minutes to set up.</p>
        <div className="mt-8 grid w-full gap-4 sm:flex sm:w-fit sm:flex-wrap sm:justify-center">
          <Link href={appHref("/sign-up")} className={`w-full sm:w-auto ${primary("ink")}`}>
            Start tracing free <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
          </Link>
          <CopyPromptButton wide className={secondary("ink")} />
        </div>
      </div>
      <Field />
    </section>
  );
}
