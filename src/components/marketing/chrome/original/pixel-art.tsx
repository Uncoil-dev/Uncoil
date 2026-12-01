"use client";

import { useEffect, useRef } from "react";
import { loopWhileVisible } from "@/components/marketing/landing/dither-ember";

const CREAM = "236,234,227";
const YELLOW = "244,212,77";
const INK = "#090909";

type Pointer = { x: number; y: number; on: boolean };
export type Painter = (ctx: CanvasRenderingContext2D, t: number, p: Pointer, w: number, h: number) => void;

/** A canvas drawn at low resolution and scaled up, so every art piece keeps the site's hard pixels. */
export function PixelArt({ paint, label, w = 360, h = 270, className = "block w-full" }: { paint: Painter; label: string; w?: number; h?: number; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    const ctx = c?.getContext("2d");
    if (!c || !ctx) return;
    const p: Pointer = { x: w / 2, y: h / 2, on: false };
    // Listen on the window so the art still follows the pointer when links or words sit on top of it.
    const move = (e: PointerEvent) => {
      const r = c.getBoundingClientRect();
      p.on = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
      if (!p.on) return;
      p.x = ((e.clientX - r.left) / r.width) * w;
      p.y = ((e.clientY - r.top) / r.height) * h;
    };
    const frame = (ms: number) => {
      ctx.clearRect(0, 0, w, h);
      paint(ctx, ms / 1000, p, w, h);
    };
    window.addEventListener("pointermove", move, { passive: true });
    // Draw once straight away so the piece is never blank, even before it scrolls into view.
    frame(0);
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const stop = still ? () => {} : loopWhileVisible(c, frame);
    return () => {
      stop();
      window.removeEventListener("pointermove", move);
    };
  }, [paint, w, h]);
  return <canvas ref={ref} width={w} height={h} role="img" aria-label={label} className={`[image-rendering:pixelated] ${className}`} style={{ aspectRatio: `${w} / ${h}` }} />;
}

const dot = (ctx: CanvasRenderingContext2D, x: number, y: number, s = 1) => ctx.fillRect(Math.round(x), Math.round(y), s, s);

/** Towers on a tilted grid rise and sink in slow waves, rise toward the pointer, and one of them is lit. */
export const paintCity: Painter = (ctx, t, p, w, h) => {
  const TW = 15;
  const TH = 7;
  const N = Math.max(7, Math.min(17, Math.floor(Math.min(w / (TW * 2), (h - 60) / (TH * 2)))));
  const ox = w / 2;
  const oy = h - N * TH * 2 - 14;
  for (let s = 0; s <= 2 * (N - 1); s++)
    for (let i = Math.max(0, s - N + 1); i <= Math.min(N - 1, s); i++) {
      const j = s - i;
      const x = Math.round(ox + (i - j) * TW);
      const base = Math.round(oy + (i + j) * TH);
      const wave = (Math.sin(i * 0.8 + t * 0.9) + Math.sin(j * 1.1 - t * 0.6) + Math.sin((i + j) * 0.45 + t * 0.35)) / 3;
      const near = p.on ? Math.max(0, 1 - Math.hypot(x - p.x, base - p.y) / 70) : 0;
      const lit = i === Math.floor(N * 0.4) && j === Math.floor(N * 0.55);
      const top = base - Math.round(8 + (wave + 1) * 20 + near * 34 + (lit ? 44 : 0));
      ctx.fillStyle = INK;
      ctx.beginPath();
      ctx.moveTo(x, top - TH);
      ctx.lineTo(x + TW, top);
      ctx.lineTo(x + TW, base);
      ctx.lineTo(x, base + TH);
      ctx.lineTo(x - TW, base);
      ctx.lineTo(x - TW, top);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = `rgba(${lit ? YELLOW : CREAM},${lit ? 1 : 0.35 + ((wave + 1) / 2) * 0.5 + near * 0.3})`;
      for (let k = 0; k <= TW; k++) {
        const dy = Math.round((k / TW) * TH);
        ctx.fillRect(x - TW + k, top - dy, 1, 1);
        ctx.fillRect(x + k, top - TH + dy, 1, 1);
        ctx.fillRect(x - TW + k, top + dy, 1, 1);
        ctx.fillRect(x + k, top + TH - dy, 1, 1);
      }
      for (let y = top; y <= base; y += lit ? 1 : 2) {
        ctx.fillRect(x - TW, y, 1, 1);
        ctx.fillRect(x + TW, y, 1, 1);
        ctx.fillRect(x, y + TH, 1, 1);
      }
    }
};

/** Lines of pixels stream left to right, fan out and gather again at one lit point, bending away from the pointer. */
export const paintFlow: Painter = (ctx, t, p, w, h) => {
  const LINES = 46;
  for (let l = 0; l < LINES; l++) {
    const spread = (l / (LINES - 1) - 0.5) * 2;
    const hot = l === 17;
    for (let x = 6; x < w - 6; x += 2) {
      const u = x / w;
      const fan = Math.sin(u * Math.PI) ** 1.6;
      let y = h / 2 + spread * h * 0.42 * fan + Math.sin(u * 9 + l * 0.7 + t * 0.8) * 5 * fan;
      const d = Math.hypot(x - p.x, y - p.y);
      if (p.on && d < 46) y += ((y - p.y) / (d || 1)) * (46 - d) * 0.6;
      if (!hot && (x + Math.floor(t * (26 + (l % 7) * 6)) + l * 13) % 28 > 15) continue;
      ctx.fillStyle = hot ? `rgb(${YELLOW})` : `rgba(${CREAM},${0.2 + (1 - Math.abs(spread)) * 0.55})`;
      dot(ctx, x, y, hot ? 2 : 1);
    }
  }
  ctx.fillStyle = `rgb(${YELLOW})`;
  ctx.fillRect(w - 12, h / 2 - 4, 8, 8);
  ctx.fillStyle = `rgb(${CREAM})`;
  ctx.fillRect(4, h / 2 - 3, 6, 6);
};

/** A turning globe of dots, with one orbit drawn in yellow and a marker travelling along it. */
export const paintGlobe: Painter = (ctx, t, p, w, h) => {
  const R = Math.min(w, h) * 0.42;
  const tilt = 0.42 + (p.on ? (p.y / h - 0.5) * 0.5 : 0);
  const spin = t * 0.25 + (p.on ? (p.x / w - 0.5) * 1.2 : 0);
  const put = (lat: number, lon: number, rgb: string, size = 1, lift = 1) => {
    const x0 = Math.cos(lat) * Math.sin(lon + spin);
    const y0 = Math.sin(lat);
    const z0 = Math.cos(lat) * Math.cos(lon + spin);
    const y = y0 * Math.cos(tilt) - z0 * Math.sin(tilt);
    const z = y0 * Math.sin(tilt) + z0 * Math.cos(tilt);
    ctx.fillStyle = `rgba(${rgb},${z > 0 ? 0.4 + z * 0.6 : 0.14})`;
    dot(ctx, w / 2 + x0 * R * lift, h / 2 - y * R * lift, size);
  };
  const rad = Math.PI / 180;
  for (let a = -80; a <= 80; a += 10) for (let b = 0; b < 360; b += 3) put(a * rad, b * rad, CREAM);
  for (let b = 0; b < 360; b += 20) for (let a = -88; a <= 88; a += 2) put(a * rad, b * rad, CREAM);
  for (let b = 0; b < 360; b += 1) put(Math.sin(b * rad) * 0.5, b * rad, YELLOW, 1, 1.16);
  put(Math.sin(t * 0.9) * 0.5, t * 0.9, YELLOW, 5, 1.16);
};

/** Mountain ridges drawn as stacked lines, front ones hiding the ones behind. They drift, and swell under the pointer. */
export const paintRidges: Painter = (ctx, t, p, w, h) => {
  const L = 30;
  const peak = p.on ? p.x : w / 2;
  for (let l = 0; l < L; l++) {
    const y0 = h * 0.3 + (l / L) * h * 0.68;
    const hot = l === 19;
    for (let x = 0; x < w; x++) {
      const env = Math.exp(-(((x - peak) / (w * 0.2)) ** 2)) + 0.5 * Math.exp(-(((x - w * 0.5) / (w * 0.4)) ** 2));
      const n = Math.abs(Math.sin(x * 0.045 + l * 1.3 + t * 0.5) * Math.sin(x * 0.019 - l * 0.7 + t * 0.3)) + 0.3 * Math.abs(Math.sin(x * 0.13 + l * 2.1 - t * 0.8));
      const y = Math.round(y0 - env * n * h * 0.24);
      ctx.fillStyle = INK;
      ctx.fillRect(x, y, 1, h - y);
      ctx.fillStyle = hot ? `rgb(${YELLOW})` : `rgba(${CREAM},${0.18 + (l / L) * 0.7})`;
      if (hot || (x + l) % 2 === 0 || l > L * 0.6) ctx.fillRect(x, y, 1, 1);
    }
  }
};

/** A tunnel of dotted frames flying toward you, with a lit doorway at the end. It leans away from the pointer. */
export const paintTunnel: Painter = (ctx, t, p, w, h) => {
  const K = 13;
  const lx = p.on ? (p.x / w - 0.5) * 60 : 0;
  const ly = p.on ? (p.y / h - 0.5) * 40 : 0;
  for (let k = 0; k < K; k++) {
    const s = (((k + t * 0.35) % K) / K) ** 2.2;
    const cx = w / 2 - lx * (1 - s);
    const cy = h / 2 - ly * (1 - s);
    const rw = 14 + s * w * 0.62;
    const rh = 20 + s * h * 0.62;
    const step = s < 0.12 ? 1 : s < 0.4 ? 2 : 3;
    ctx.fillStyle = `rgba(${CREAM},${0.25 + (1 - s) * 0.7})`;
    for (let x = -rw; x <= rw; x += step) {
      dot(ctx, cx + x, cy - rh);
      dot(ctx, cx + x, cy + rh);
    }
    for (let y = -rh; y <= rh; y += step) {
      dot(ctx, cx - rw, cy + y);
      dot(ctx, cx + rw, cy + y);
    }
  }
  const cx = w / 2 - lx;
  const cy = h / 2 - ly;
  for (let y = -18; y <= 18; y++)
    for (let x = -12; x <= 12; x++) {
      const edge = Math.max(Math.abs(x) / 12, Math.abs(y) / 18);
      if (edge < 0.6 ? (x + y + Math.floor(t * 4)) % 5 !== 0 : (x * 7 + y * 13) % 3 === 0) {
        ctx.fillStyle = `rgba(${YELLOW},${1 - edge * 0.5})`;
        dot(ctx, cx + x, cy + y);
      }
    }
};

/** A slow whirlpool of dots turning around a lit core, seen at a tilt. */
export const paintVortex: Painter = (ctx, t, p, w, h) => {
  const cx = w / 2 + (p.on ? (p.x - w / 2) * 0.15 : 0);
  const cy = h / 2 + (p.on ? (p.y - h / 2) * 0.15 : 0);
  const R = Math.min(w * 0.48, h * 0.9);
  const M = 2200;
  for (let i = 0; i < M; i++) {
    const u = i / M;
    const r = u ** 0.7 * R;
    const ang = i * 0.61 + t * (0.5 - u * 0.4) - r * 0.035;
    const lift = Math.sin(ang * 3 + t) * (1 - u) * 6;
    ctx.fillStyle = u < 0.05 ? `rgb(${YELLOW})` : `rgba(${CREAM},${0.9 - u * 0.75})`;
    dot(ctx, cx + Math.cos(ang) * r, cy + Math.sin(ang) * r * 0.42 - lift, u < 0.05 ? 2 : 1);
  }
  ctx.fillStyle = `rgba(${YELLOW},0.9)`;
  for (let i = 0; i < 160; i++) {
    const ang = i * 0.039 + t * 0.6;
    dot(ctx, cx + Math.cos(ang) * R * 0.72, cy + Math.sin(ang) * R * 0.72 * 0.42);
  }
};

/** A field of dots stretching to the horizon, rolling like a sea. A lit wave travels toward you. */
export const paintWaves: Painter = (ctx, t, p, w, h) => {
  const ROWS = 46;
  const hot = ROWS - 1 - (Math.floor(t * 5) % ROWS);
  for (let r = 0; r < ROWS; r++) {
    const z = 1 + r * 0.22;
    const yBase = h * 0.16 + (h * 0.95) / z;
    const gap = (w * 0.06) / z;
    const n = Math.ceil(w / 2 / gap) + 1;
    for (let c = -n; c <= n; c++) {
      const x = w / 2 + c * gap;
      const near = p.on ? Math.max(0, 1 - Math.hypot(x - p.x, yBase - p.y) / 60) : 0;
      const lift = (Math.sin(c * 0.5 + t * 1.1) * Math.cos(r * 0.45 - t * 0.8) * 9 + near * 22) / z;
      ctx.fillStyle = r === hot ? `rgb(${YELLOW})` : `rgba(${CREAM},${Math.min(1, 0.15 + 1.1 / z)})`;
      dot(ctx, x, yBase - lift, z < 2.2 ? 2 : 1);
    }
  }
};

const LAYERS = [1, 3, 5, 6, 5, 6, 4, 3, 1];

/** A map of steps in columns, every step joined to the next ones by dotted lines. A lit signal keeps finding a new route across. */
export const paintGraph: Painter = (ctx, t, p, w, h) => {
  const at = (c: number, r: number) => {
    const n = LAYERS[c];
    return [w * 0.06 + (c / (LAYERS.length - 1)) * w * 0.88, h / 2 + (r - (n - 1) / 2) * ((h * 0.78) / 6) + Math.sin(t * 0.6 + c * 1.7 + r * 2.3) * 3] as const;
  };
  const line = (a: readonly [number, number], b: readonly [number, number], style: string, step: number, upTo = 1) => {
    const n = Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]));
    ctx.fillStyle = style;
    for (let k = 0; k <= n * upTo; k += step) dot(ctx, a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n);
  };
  for (let c = 0; c < LAYERS.length - 1; c++) for (let r = 0; r < LAYERS[c]; r++) for (let q = 0; q < LAYERS[c + 1]; q++) line(at(c, r), at(c + 1, q), `rgba(${CREAM},0.22)`, 3);
  const span = LAYERS.length + 1;
  const run = Math.floor((t * 1.6) / span);
  const pos = (t * 1.6) % span;
  const pickRow = (c: number) => {
    const a = Math.sin((run + 1) * 91.3 + c * 47.7) * 9973;
    return Math.floor((a - Math.floor(a)) * LAYERS[c]);
  };
  for (let c = 0; c < LAYERS.length - 1 && c < pos; c++) line(at(c, pickRow(c)), at(c + 1, pickRow(c + 1)), `rgb(${YELLOW})`, 1, Math.min(1, pos - c));
  for (let c = 0; c < LAYERS.length; c++)
    for (let r = 0; r < LAYERS[c]; r++) {
      const [x, y] = at(c, r);
      const lit = (c <= pos && pickRow(c) === r) || (p.on && Math.hypot(x - p.x, y - p.y) < 26);
      ctx.fillStyle = INK;
      ctx.fillRect(Math.round(x) - 4, Math.round(y) - 4, 9, 9);
      ctx.fillStyle = lit ? `rgb(${YELLOW})` : `rgb(${CREAM})`;
      ctx.fillRect(Math.round(x) - 3, Math.round(y) - 3, 7, 7);
      if (!lit) {
        ctx.fillStyle = INK;
        ctx.fillRect(Math.round(x) - 2, Math.round(y) - 2, 5, 5);
      }
    }
};

/** The steps of a run laid out like the trace view. A lit line sweeps across and each step fills in as it passes. */
export const paintBars: Painter = (ctx, t, p, w, h) => {
  const ROWS = Math.floor(h / 9);
  const sweep = ((t * 0.16 + 0.55) % 1.15) * w;
  ctx.fillStyle = `rgba(${CREAM},0.12)`;
  for (let x = 0; x < w; x += Math.round(w / 12)) for (let y = 0; y < h; y += 3) ctx.fillRect(x, y, 1, 1);
  for (let r = 0; r < ROWS; r++) {
    const a = Math.sin(r * 91.7) * 9999;
    const start = Math.round(((r / ROWS) * 0.74 + (a - Math.floor(a)) * 0.06) * w);
    const end = start + Math.round((0.07 + (Math.sin(r * 12.9) * 0.5 + 0.5) * 0.22) * w);
    const y = 3 + r * 9;
    const hot = r === Math.floor(ROWS * 0.6);
    const under = p.on && Math.abs(p.y - y - 2) < 5;
    for (let x = start; x < end; x++) {
      const done = x < sweep;
      ctx.fillStyle = hot && done ? `rgb(${YELLOW})` : `rgba(${CREAM},${under ? 1 : done ? 0.75 : 0.22})`;
      for (let k = 0; k < 5; k++) if ((done && (hot || under)) || (x + k + r) % 2 === 0) ctx.fillRect(x, y + k, 1, 1);
    }
  }
  ctx.fillStyle = `rgb(${YELLOW})`;
  ctx.fillRect(Math.round(Math.min(w - 1, sweep)), 0, 1, h);
};

/** A tight coil of dots on the left that loosens and runs out into one straight lit line on the right. */
export const paintCoil: Painter = (ctx, t, p, w, h) => {
  const M = 5200;
  for (let i = 0; i < M; i++) {
    const u = i / M;
    const near = p.on ? Math.max(0, 1 - Math.abs(u * w - p.x) / 90) : 0;
    const R = h * 0.4 * (1 - u) ** 1.7 + near * 14 * (1 - u);
    const phase = 150 * u ** 0.55 - t * 1.4;
    const z = Math.cos(phase);
    const x = u * w * 0.94 + w * 0.03 + z * R * 0.3;
    const y = h / 2 + Math.sin(phase) * R;
    ctx.fillStyle = u > 0.8 ? `rgba(${YELLOW},${0.5 + (u - 0.8) * 2.5})` : `rgba(${CREAM},${0.22 + (z + 1) * 0.39})`;
    dot(ctx, x, y, z > 0.6 && u < 0.8 ? 2 : 1);
  }
  const m = ((t * 0.12) % 1) ** 1.2;
  const R = h * 0.4 * (1 - m) ** 1.7;
  const phase = 150 * m ** 0.55 - t * 1.4;
  ctx.fillStyle = `rgb(${YELLOW})`;
  ctx.fillRect(Math.round(m * w * 0.94 + w * 0.03 + Math.cos(phase) * R * 0.3) - 3, Math.round(h / 2 + Math.sin(phase) * R) - 3, 7, 7);
  ctx.fillRect(Math.round(w * 0.97), Math.round(h / 2) - 4, 8, 8);
};

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

/** Soft shapes drifting into each other, drawn only with the coarse dot patterns old screens used for shading. */
export const paintBlob: Painter = (ctx, t, p, w, h) => {
  const S = 3;
  const balls = [
    [w * (0.5 + Math.sin(t * 0.31) * 0.3), h * (0.5 + Math.cos(t * 0.43) * 0.28), h * 0.42],
    [w * (0.5 + Math.cos(t * 0.23 + 2) * 0.34), h * (0.5 + Math.sin(t * 0.37 + 1) * 0.3), h * 0.34],
    [w * (0.5 + Math.sin(t * 0.19 + 4) * 0.22), h * (0.5 + Math.cos(t * 0.29 + 3) * 0.2), h * 0.26],
  ];
  if (p.on) balls.push([p.x, p.y, h * 0.24]);
  for (let y = 0; y < h; y += S)
    for (let x = 0; x < w; x += S) {
      let f = 0;
      for (const [bx, by, r] of balls) f += (r * r) / ((x - bx) ** 2 + (y - by) ** 2 + 1);
      const level = Math.min(1, f * 0.42);
      if (level * 16 <= BAYER[((y / S) % 4) * 4 + ((x / S) % 4)] + 0.5) continue;
      ctx.fillStyle = f > 2.6 ? `rgb(${YELLOW})` : `rgba(${CREAM},${0.35 + level * 0.6})`;
      ctx.fillRect(x, y, S - 1, S - 1);
    }
};

/** A box of dotted lines turning slowly in space, with a smaller lit box held inside it. */
export const paintCube: Painter = (ctx, t, p, w, h) => {
  const ry = t * 0.35 + (p.on ? (p.x / w - 0.5) * 1.6 : 0);
  const rx = 0.5 + Math.sin(t * 0.2) * 0.2 + (p.on ? (p.y / h - 0.5) * 1.2 : 0);
  const S = Math.min(w, h) * 0.3;
  const put = (x: number, y: number, z: number, k: number, rgb: string, size = 1) => {
    const x1 = x * Math.cos(ry) + z * Math.sin(ry);
    const z1 = -x * Math.sin(ry) + z * Math.cos(ry);
    const y2 = y * Math.cos(rx) - z1 * Math.sin(rx);
    const z2 = y * Math.sin(rx) + z1 * Math.cos(rx);
    const f = 3.4 / (3.4 + z2 * k);
    ctx.fillStyle = `rgba(${rgb},${Math.max(0.12, 0.62 - z2 * 0.42)})`;
    dot(ctx, w / 2 + x1 * S * k * f, h / 2 + y2 * S * k * f, size);
  };
  const box = (k: number, rgb: string, lines: number, step: number) => {
    for (let a = 0; a < 3; a++)
      for (const side of [-1, 1])
        for (let l = 0; l <= lines; l++) {
          const c = -1 + (2 * l) / lines;
          for (let d = -1; d <= 1.0001; d += step) {
            const q = [
              [side, c, d],
              [side, d, c],
            ];
            for (const v of q) put(v[a % 3], v[(a + 1) % 3], v[(a + 2) % 3], k, rgb);
          }
        }
  };
  box(1, CREAM, 6, 0.045);
  box(0.42, YELLOW, 2, 0.05);
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) for (let k = 0.42; k <= 1; k += 0.03) put(sx, sy, sz, k, CREAM);
};

/** Wind drawn as thousands of short strokes, all leaning the way the air moves, with one lit gust passing through. */
export const paintWind: Painter = (ctx, t, p, w, h) => {
  const G = 9;
  const gust = ((t * 0.18) % 1.3) * w;
  for (let gy = 4; gy < h; gy += G)
    for (let gx = 4; gx < w; gx += G) {
      let a = Math.sin(gx * 0.011 + t * 0.4) * 1.1 + Math.cos(gy * 0.023 - t * 0.3) * 0.9 + Math.sin((gx + gy) * 0.007 + t * 0.2);
      if (p.on) {
        const d = Math.hypot(gx - p.x, gy - p.y);
        if (d < 90) a += (1 - d / 90) * 2.6;
      }
      const strength = (Math.sin(gx * 0.02 - t * 0.5 + gy * 0.013) + 1) / 2;
      const hot = Math.abs(gx - gust + Math.sin(gy * 0.05) * 30) < 14;
      ctx.fillStyle = hot ? `rgb(${YELLOW})` : `rgba(${CREAM},${0.14 + strength * 0.6})`;
      const len = 2 + Math.round(strength * 5);
      for (let k = 0; k < len; k++) dot(ctx, gx + Math.cos(a) * k, gy + Math.sin(a) * k * 0.7);
    }
};

/** Rings of dots spreading out from one point like sonar, with a lit sweep going round. */
export const paintRings: Painter = (ctx, t, p, w, h) => {
  const cx = w / 2 + (p.on ? (p.x - w / 2) * 0.2 : 0);
  const cy = h / 2 + (p.on ? (p.y - h / 2) * 0.2 : 0);
  const max = Math.hypot(w, h) / 2;
  const gap = 13;
  const sweep = t * 0.7;
  for (let k = 0; k * gap < max + gap; k++) {
    const r = (k + ((t * 0.35) % 1)) * gap;
    const n = Math.max(8, Math.floor((r * Math.PI * 2) / 5));
    const hot = (k - Math.floor(t * 0.35)) % 7 === 0;
    for (let i = 0; i < n; i++) {
      const ang = (i / n) * Math.PI * 2 + k * 0.4;
      const lag = (((sweep - ang) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
      const glow = Math.max(0, 1 - lag / 1.1);
      ctx.fillStyle = hot || glow > 0.85 ? `rgba(${YELLOW},${Math.max(0.25, 1 - r / max)})` : `rgba(${CREAM},${Math.max(0.2, (1 - r / max) * 0.8 + glow * 0.4)})`;
      dot(ctx, cx + Math.cos(ang) * r, cy + Math.sin(ang) * r * 0.62, glow > 0.5 ? 2 : 1);
    }
  }
  ctx.fillStyle = `rgb(${YELLOW})`;
  ctx.fillRect(Math.round(cx) - 3, Math.round(cy) - 3, 7, 7);
};

export const PAINTERS = [paintCity, paintFlow, paintGlobe, paintRidges, paintTunnel, paintVortex, paintWaves, paintGraph, paintBars, paintCoil, paintBlob, paintCube, paintWind, paintRings] as const;
