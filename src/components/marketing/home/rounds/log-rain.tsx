"use client";

import { useEffect, useRef } from "react";
import { useCalm } from "../use-calm";

/** Log lines in the product's own words: steps of agent runs as they arrive. */
const STEPS = [
  ["order-status", "agent", "5.42s", "ok"],
  ["lookup_order", "tool", "4.00s", "ValidationError"],
  ["gpt-4.1", "llm", "749ms", "$0.0032"],
  ["gpt-4.1-mini", "llm", "424ms", "$0.0003"],
  ["get_customer", "tool", "166ms", "ok"],
  ["search_kb", "tool", "1.21s", "ConnectionError"],
  ["refund-agent", "agent", "2.87s", "ok"],
  ["support-agent", "agent", "3.10s", "ok"],
  ["claude-sonnet", "llm", "1.02s", "$0.0041"],
] as const;

/** Line `i` of the endless log, the same on every visit. */
export function logLine(i: number) {
  const n = Math.abs(Math.imul(i + 1, 2654435761)) >>> 0;
  const [name, kind, took, end] = STEPS[n % STEPS.length]!;
  const s = (7 + i * 3) % 60;
  const ms = n % 1000;
  const time = `02:${String(14 + Math.floor(i / 20) % 6).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(ms).padStart(3, "0")}`;
  return `${time}  run_${(n % 0xffffff).toString(16).padStart(6, "0")}  ${kind.padEnd(5)}  ${name.padEnd(14)}  ${took.padStart(6)}  ${end}`;
}

const ROW = 22;
const SPEED = 9; // px a second
const FLASH = 1800; // ms one line stays lit

/**
 * A log rain behind a dark section: very faint mono lines drift up slowly, the way spans arrive,
 * and now and then one lights up yellow. Still for visitors who ask for less motion, and paused
 * while off screen.
 */
export function LogRain({ className = "" }: { className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const calm = useCalm();

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const font = getComputedStyle(canvas).fontFamily || "ui-monospace, monospace";
    let w = 0, h = 0, raf = 0, seen = false, last = 0, y = 0;
    let lit = { row: -1, at: 0 };
    let next = 900;

    const size = () => {
      const r = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = r.width; h = r.height;
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const draw = (t: number) => {
      ctx.clearRect(0, 0, w, h);
      ctx.font = `11px ${font}`;
      ctx.textBaseline = "middle";
      const first = Math.floor(y / ROW);
      const rows = Math.ceil(h / ROW) + 1;
      for (let k = 0; k < rows; k++) {
        const i = first + k;
        const top = i * ROW - y;
        const text = logLine(i);
        const tw = ctx.measureText(text).width + 64;
        let glow = 0;
        if (i === lit.row) {
          const p = (t - lit.at) / FLASH;
          if (p >= 0 && p < 1) glow = Math.sin(p * Math.PI);
        }
        ctx.fillStyle = glow ? `rgba(244,212,77,${0.06 + glow * 0.4})` : "rgba(236,234,227,0.065)";
        // Each row repeats across the width, offset so the columns don't line up into a table.
        for (let x = -((i * 137) % tw); x < w; x += tw) ctx.fillText(text, x, top + ROW / 2);
      }
    };

    const tick = (t: number) => {
      const dt = last ? Math.min(t - last, 64) : 0;
      last = t;
      y += (SPEED * dt) / 1000;
      next -= dt;
      if (next <= 0) {
        // Light a line in the middle band, where the eye is.
        const visible = Math.floor(h / ROW);
        lit = { row: Math.floor(y / ROW) + Math.floor(visible * (0.2 + Math.random() * 0.6)), at: t };
        next = 2200 + Math.random() * 1800;
      }
      draw(t);
      raf = seen ? requestAnimationFrame(tick) : 0;
    };

    size();
    draw(0);
    const ro = new ResizeObserver(() => { size(); draw(last); });
    ro.observe(canvas);
    const io = new IntersectionObserver(([e]) => {
      seen = !!e?.isIntersecting;
      if (seen && !calm && !raf) { last = 0; raf = requestAnimationFrame(tick); }
    });
    io.observe(canvas);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); };
  }, [calm]);

  return <canvas ref={ref} aria-hidden="true" className={`pointer-events-none absolute inset-0 h-full w-full font-mono ${className}`} />;
}
