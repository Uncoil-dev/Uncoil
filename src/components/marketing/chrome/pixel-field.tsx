"use client";

import { useEffect, useRef } from "react";

type Source = { text: string } | { svg: string };
type Dot = { hx: number; hy: number; x: number; y: number; vx: number; vy: number; c: 0 | 1; seed: number; delay: number };

const CREAM = "#eceae3";
const INK = "#090909";
const YELLOW = "#f4d44d";

function rand(n: number) {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/** Samples a source onto a grid `cols` cells wide and returns the inked cells, plus which ones are yellow. */
async function sample(source: Source, cols: number, family: string): Promise<{ pts: { x: number; y: number; c: 0 | 1 }[]; rows: number }> {
  const c = document.createElement("canvas");
  const ctx = c.getContext("2d", { willReadFrequently: true });
  if (!ctx) return { pts: [], rows: 0 };
  if ("svg" in source) {
    const img = new Image();
    img.src = source.svg;
    await img.decode();
    const rows = Math.round((cols * img.naturalHeight) / img.naturalWidth);
    c.width = cols;
    c.height = rows;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, 0, 0, cols, rows);
    const d = ctx.getImageData(0, 0, cols, rows).data;
    const pts: { x: number; y: number; c: 0 | 1 }[] = [];
    for (let y = 0; y < rows; y++)
      for (let x = 0; x < cols; x++) {
        const i = (y * cols + x) * 4;
        if (d[i + 3] < 128) continue;
        pts.push({ x, y, c: d[i] > 200 && d[i + 2] < 140 ? 1 : 0 });
      }
    return { pts, rows };
  }
  const size = 100;
  ctx.font = `${size}px ${family}`;
  const w = ctx.measureText(source.text).width;
  const scale = cols / w;
  const rows = Math.ceil(size * 0.82 * scale);
  c.width = cols;
  c.height = rows;
  ctx.font = `${size * scale}px ${family}`;
  ctx.textBaseline = "alphabetic";
  ctx.fillText(source.text, 0, rows - 1);
  const d = ctx.getImageData(0, 0, cols, rows).data;
  const pts: { x: number; y: number; c: 0 | 1 }[] = [];
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) if (d[(y * cols + x) * 4 + 3] > 127) pts.push({ x, y, c: 0 });
  return { pts, rows };
}

/**
 * A word or the logo drawn as loose pixels. They gather into place the first time the field is
 * seen, lift away from the pointer and settle back. With `crumble`, pixels at the right edge keep
 * breaking off and falling as dust, which is how the error pages show a run that stopped.
 */
export function PixelField({
  source,
  cols,
  label,
  tone = "cream",
  crumble = false,
  gap = false,
  crumbleFrom = 0.72,
  className = "",
}: {
  source: Source;
  cols: number;
  label: string;
  tone?: "cream" | "ink";
  crumble?: boolean;
  gap?: boolean;
  crumbleFrom?: number;
  className?: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let dots: Dot[] = [];
    let rows = 0;
    let cell = 4;
    let raf = 0;
    let started = 0;
    let seen = false;
    let alive = true;
    const pointer = { x: -1e4, y: -1e4 };

    const fit = () => {
      const w = canvas.clientWidth;
      cell = w / cols;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(rows * cell * dpr);
      canvas.style.height = `${rows * cell}px`;
      canvas.getContext("2d")?.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const draw = (now: number) => {
      const ctx = canvas.getContext("2d");
      if (!ctx || !alive) return;
      const t = seen ? (now - started) / 1000 : 0;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const base = tone === "ink" ? INK : CREAM;
      let moving = false;
      for (const d of dots) {
        if (!seen && !reduce) continue;
        const local = reduce ? 1 : Math.min(1, Math.max(0, (t - d.delay) / 0.9));
        if (local <= 0) {
          moving = true;
          continue;
        }
        // Pull toward home with a spring; push away from the pointer.
        const dx = d.x - pointer.x / cell;
        const dy = d.y - pointer.y / cell;
        const dist2 = dx * dx + dy * dy;
        if (dist2 < 36 && !reduce) {
          const f = (36 - dist2) / 36;
          d.vx += (dx / Math.sqrt(dist2 + 0.01)) * f * 0.9;
          d.vy += (dy / Math.sqrt(dist2 + 0.01)) * f * 0.9;
        }
        d.vx += (d.hx - d.x) * 0.08;
        d.vy += (d.hy - d.y) * 0.08;
        d.vx *= 0.78;
        d.vy *= 0.78;
        d.x += d.vx;
        d.y += d.vy;
        if (crumble && !reduce && d.hx > cols * crumbleFrom) {
          // Pixels past the break drift off and fall, then return to start again.
          const k = ((t * 0.18 + d.seed) % 1) * ((d.hx - cols * crumbleFrom) / (cols * (1 - crumbleFrom)));
          const ox = k * 18 * (0.5 + d.seed);
          const oy = k * k * rows * 1.4;
          if (k > 0.02 && rand(d.hx * 31 + d.hy) < k * 1.4) {
            ctx.fillStyle = tone === "ink" ? INK : YELLOW;
            ctx.globalAlpha = Math.max(0, 1 - k * 1.3);
            ctx.fillRect(Math.round(d.x + ox) * cell, Math.round(d.y + oy) * cell, cell - (gap && cell > 3 ? 1 : 0), cell - (gap && cell > 3 ? 1 : 0));
            ctx.globalAlpha = 1;
            continue;
          }
        }
        const speed = Math.abs(d.vx) + Math.abs(d.vy);
        if (speed > 0.05) moving = true;
        ctx.fillStyle = d.c === 1 ? YELLOW : speed > 0.12 || local < 1 ? YELLOW : base;
        const g = gap && cell > 3 ? 1 : 0;
        ctx.fillRect(Math.round(d.x * cell), Math.round(d.y * cell), Math.ceil(cell) - g, Math.ceil(cell) - g);
      }
      if (moving || crumble || pointer.x > -1e3) raf = requestAnimationFrame(draw);
      else raf = 0;
    };
    const kick = () => {
      if (!raf) raf = requestAnimationFrame(draw);
    };

    const family = getComputedStyle(canvas).fontFamily;
    document.fonts.ready
      .then(() => sample(source, cols, family))
      .then((res) => {
        if (!alive) return;
        rows = res.rows;
        dots = res.pts.map((p, i) => {
          const seed = rand(i + 1);
          const fromX = p.x + (seed - 0.5) * 24;
          const fromY = p.y + rows * (0.6 + rand(i + 7) * 1.2);
          return { hx: p.x, hy: p.y, x: fromX, y: fromY, vx: 0, vy: 0, c: p.c, seed, delay: (p.x / cols) * 0.9 + rand(i + 3) * 0.25 };
        });
        fit();
        kick();
      });

    const io = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting && !seen) {
          seen = true;
          started = performance.now();
          kick();
        }
      },
      { threshold: 0.25 },
    );
    io.observe(canvas);
    const move = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      pointer.x = e.clientX - r.left;
      pointer.y = e.clientY - r.top;
      kick();
    };
    const leave = () => {
      pointer.x = pointer.y = -1e4;
      kick();
    };
    canvas.addEventListener("pointermove", move);
    canvas.addEventListener("pointerleave", leave);
    const ro = new ResizeObserver(() => {
      if (rows) {
        fit();
        kick();
      }
    });
    ro.observe(canvas);
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      io.disconnect();
      ro.disconnect();
      canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerleave", leave);
    };
  }, [source, cols, tone, crumble, gap, crumbleFrom]);

  return <canvas ref={ref} role="img" aria-label={label} className={`block w-full font-pixel ${className}`} />;
}
