"use client";

import { useEffect, useRef } from "react";

// The big logo for the footer. It begins as loose dots in uneven drifts and stray specks, with
// most of them still dark. One dot turns yellow, then the yellow spreads: each yellow dot draws a
// thin line out to the nearest dark dots and turns them yellow too, until every dot is lit. Then
// every dot flies to its place in the logo. Scrolling back above it puts the dots back.

const LOGO_SRC = "/logos/uncoil/uncoil-logo-on-dark.svg";
const YELLOW = "#f4d44d";
const CREAM = "#eceae3";
const RATIO = 218 / 845.5;
/** Extra room above and below the logo for the dots to start in, as a share of the logo's height. */
const ROOM = 0.34;
/** When the first dot turns yellow and when the last one does. */
const TURN = [0.2, 0.85] as const;
/** How far a yellow dot reaches for a dark one, in dots. */
const REACH = 9;
const FLY = [0.95, 1.75] as const;
const TOTAL = 2.05;

type Bit = { hx: number; hy: number; sx: number; sy: number; delay: number; yellow: boolean; drift: number; dim: number; ox: number; oy: number; x: number; y: number; at: number; from: Bit | null };

type Point = { x: number; y: number };

/**
 * Works out how the yellow spreads through the dots, one generation at a time. `start` turns
 * first and reaches the one dark dot nearest to it. After that every yellow dot reaches the two
 * nearest dark dots within `reach`, and a yellow dot with none left nearby stops. When the spread
 * stalls with dots still dark (a stray speck far from the rest), the nearest yellow dot reaches
 * out to it, so every dot is lit in the end. Returns each dot's generation and the dot it caught
 * the yellow from (-1 for the first).
 */
export function spreadFrom(points: readonly Point[], start: number, reach: number) {
  const n = points.length;
  const gen = new Int32Array(n).fill(-1);
  const parent = new Int32Array(n).fill(-1);
  if (!n) return { gen, parent, generations: 0 };
  const size = Math.max(1, reach);
  const w = Math.floor(Math.max(...points.map((p) => p.x)) / size) + 1;
  const h = Math.floor(Math.max(...points.map((p) => p.y)) / size) + 1;
  const maxRing = Math.max(w, h);
  const grid = new Map<number, number[]>();
  points.forEach((p, i) => {
    const k = Math.floor(p.y / size) * w + Math.floor(p.x / size);
    const cell = grid.get(k);
    if (cell) cell.push(i);
    else grid.set(k, [i]);
  });
  /** The nearest dot to `from` that passes `ok`, no further than `limit`. */
  const nearest = (from: Point, ok: (i: number) => boolean, limit: number) => {
    const cx = Math.floor(from.x / size);
    const cy = Math.floor(from.y / size);
    let best = -1;
    let bestD = limit;
    for (let r = 0; r <= maxRing && (r - 1) * size <= bestD; r++)
      for (let y = cy - r; y <= cy + r; y++)
        for (let x = cx - r; x <= cx + r; x++) {
          if (x < 0 || x >= w || (Math.abs(y - cy) !== r && Math.abs(x - cx) !== r)) continue;
          for (const i of grid.get(y * w + x) ?? []) {
            if (!ok(i)) continue;
            const d = Math.hypot(points[i].x - from.x, points[i].y - from.y);
            if (d <= bestD) {
              bestD = d;
              best = i;
            }
          }
        }
    return best;
  };
  const dark = (i: number) => gen[i] < 0;
  const lit = (i: number) => gen[i] >= 0;
  gen[start] = 0;
  let left = n - 1;
  let active = [start];
  let g = 0;
  while (left > 0) {
    g++;
    const next: number[] = [];
    const keep: number[] = [];
    for (const p of active) {
      let caught = 0;
      for (; caught < (g === 1 ? 1 : 2) && left > 0; caught++) {
        const q = nearest(points[p], dark, reach);
        if (q < 0) break;
        gen[q] = g;
        parent[q] = p;
        next.push(q);
        left--;
      }
      if (caught > 0) keep.push(p);
    }
    if (!next.length) {
      const q = gen.findIndex((v) => v < 0);
      const p = nearest(points[q], lit, Infinity);
      gen[q] = g;
      parent[q] = p;
      next.push(q);
      left--;
    }
    active = [...keep, ...next];
  }
  return { gen, parent, generations: g };
}

const ease = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2);
const clamp = (v: number) => Math.min(1, Math.max(0, v));

/** `hold` keeps the logo at one moment of the animation (0 = loose dots, 1 = finished), for still pictures. */
export function LogoForm({ className = "", hold }: { className?: string; hold?: number }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!wrap || !canvas || !ctx) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let bits: Bit[] = [];
    let width = 0;
    let height = 0;
    let cell = 6;
    let raf = 0;
    let visible = false;
    let disposed = false;
    let started = 0;
    const pointer = { x: -1e4, y: -1e4, on: false };

    const draw = (now: number) => {
      const t = still ? 99 : hold !== undefined ? hold * TOTAL : (now - started) / 1000;
      ctx.clearRect(0, 0, width, height);
      const size = cell - 1;
      const radius = cell * 14;
      for (const b of bits) {
        const k = ease(clamp((t - FLY[0] - b.delay) / (FLY[1] - FLY[0] - 0.25)));
        const wob = k < 1 ? Math.sin(t * 2.2 + b.drift) * cell * 0.8 * (1 - k) : 0;
        let tx = 0;
        let ty = 0;
        if (pointer.on && k >= 1) {
          const dx = b.hx - pointer.x;
          const dy = b.hy - pointer.y;
          const d = Math.hypot(dx, dy) || 1;
          if (d < radius) {
            tx = (dx / d) * (1 - d / radius) * cell * 5;
            ty = (dy / d) * (1 - d / radius) * cell * 5;
          }
        }
        b.ox += (tx - b.ox) * 0.18;
        b.oy += (ty - b.oy) * 0.18;
        b.x = b.sx + (b.hx - b.sx) * k + wob + b.ox;
        b.y = b.sy + (b.hy - b.sy) * k + b.oy;
      }
      // Each dot draws a thin line out to the dot it turns yellow, then the line fades. All the
      // lines let go as the logo lands.
      const web = 1 - clamp((t - FLY[0] - 0.25) / 0.5);
      if (web > 0) {
        ctx.lineWidth = 1;
        for (const fade of [1, 0.5]) {
          ctx.strokeStyle = `rgba(244,212,77,${0.6 * fade * web})`;
          ctx.beginPath();
          for (const b of bits) {
            const a = b.from;
            if (!a || t < a.at) continue;
            const left = 1 - clamp((t - b.at) / 0.35);
            if (left <= 0 || (left > 0.5) !== (fade === 1)) continue;
            const k = clamp((t - a.at) / Math.max(0.001, b.at - a.at));
            const ax = a.x + size / 2;
            const ay = a.y + size / 2;
            ctx.moveTo(Math.round(ax) + 0.5, Math.round(ay) + 0.5);
            ctx.lineTo(Math.round(ax + (b.x + size / 2 - ax) * k) + 0.5, Math.round(ay + (b.y + size / 2 - ay) * k) + 0.5);
          }
          ctx.stroke();
        }
      }
      for (const b of bits) {
        const turned = t >= b.at;
        const landed = t > FLY[1] + b.delay - 0.2;
        ctx.fillStyle = landed ? (b.yellow ? YELLOW : CREAM) : turned ? YELLOW : CREAM;
        // Before the wave reaches it, a loose dot is faint and flickers, so the start reads as dust.
        ctx.globalAlpha = turned ? 1 : b.dim * (0.75 + 0.25 * Math.sin(t * 5 + b.drift * 3));
        ctx.fillRect(Math.round(b.x), Math.round(b.y), size, size);
      }
      ctx.globalAlpha = 1;
    };

    const loop = (now: number) => {
      raf = 0;
      if (disposed) return;
      draw(now);
      if (visible && !still && hold === undefined) raf = requestAnimationFrame(loop);
    };

    const build = async () => {
      const logo = await new Promise<HTMLImageElement | null>((resolve) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => resolve(null);
        img.src = LOGO_SRC;
      });
      if (disposed || !logo) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = wrap.clientWidth;
      const logoH = Math.round(width * RATIO);
      const pad = Math.round(logoH * ROOM);
      height = logoH + pad * 2;
      if (!width || !logoH) return;
      cell = Math.max(3, Math.round(width / 260));
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const off = document.createElement("canvas");
      off.width = width;
      off.height = logoH;
      const o = off.getContext("2d", { willReadFrequently: true });
      if (!o) return;
      o.drawImage(logo, 0, 0, width, logoH);
      const data = o.getImageData(0, 0, width, logoH).data;
      const next: Bit[] = [];
      let seed = 7;
      const rand = () => {
        seed = (seed * 16807) % 2147483647;
        return seed / 2147483647;
      };
      // The dots start in a handful of uneven drifts of different sizes, with one in six thrown
      // anywhere, so the start never reads as a filled box.
      const gauss = () => (rand() + rand() + rand() + rand() - 2) / 2;
      const drifts = Array.from({ length: 9 }, () => ({ x: rand() * width, y: height * (0.15 + rand() * 0.7), rx: width * (0.04 + rand() * 0.16), ry: height * (0.1 + rand() * 0.32), tilt: (rand() - 0.5) * 0.9 }));
      const snap = (v: number, max: number) => Math.round(Math.min(max - cell, Math.max(0, v)) / cell) * cell;
      for (let cy = 0; cy < logoH; cy += cell)
        for (let cx = 0; cx < width; cx += cell) {
          const px = Math.min(width - 1, Math.round(cx + cell / 2));
          const py = Math.min(logoH - 1, Math.round(cy + cell / 2));
          const k = (py * width + px) * 4;
          if (data[k + 3] < 110) continue;
          let sx = rand() * width;
          let sy = rand() * height;
          if (rand() > 0.16) {
            const d = drifts[Math.floor(rand() * drifts.length)];
            const gx = gauss() * d.rx;
            const gy = gauss() * d.ry;
            sx = d.x + gx + gy * d.tilt;
            sy = d.y + gy - gx * d.tilt * 0.4;
          }
          sx = snap(sx, width);
          sy = snap(sy, height);
          next.push({ hx: cx, hy: cy + pad, sx, sy, delay: rand() * 0.25, yellow: data[k + 2] < 150, drift: rand() * 6.3, dim: rand() < 0.3 ? 0.9 : 0.12 + rand() * 0.3, ox: 0, oy: 0, x: sx, y: sy, at: 0, from: null });
        }
      bits = next;
      // The yellow starts at the dot nearest a spot left of centre and spreads out from there.
      // Early generations get more of the time, so the first few lines can be seen being drawn.
      if (next.length) {
        const points = next.map((b) => ({ x: b.sx, y: b.sy }));
        let start = 0;
        points.forEach((p, i) => {
          if (Math.hypot(p.x - width * 0.38, p.y - height / 2) < Math.hypot(points[start].x - width * 0.38, points[start].y - height / 2)) start = i;
        });
        const { gen, parent, generations } = spreadFrom(points, start, cell * REACH);
        next.forEach((b, i) => {
          b.at = TURN[0] + (TURN[1] - TURN[0]) * (gen[i] / Math.max(1, generations)) ** 0.55;
          b.from = parent[i] >= 0 ? next[parent[i]] : null;
        });
      }
      draw(performance.now());
      if (visible && !raf) raf = requestAnimationFrame(loop);
    };

    const io = new IntersectionObserver(
      ([entry]) => {
        const was = visible;
        visible = entry.intersectionRatio >= 0.3;
        if (visible && !was) {
          started = performance.now();
          if (!raf) raf = requestAnimationFrame(loop);
        } else if (entry.intersectionRatio === 0 && !still && hold === undefined) {
          // Once the logo is fully off screen the dots go back to loose, so it forms again from
          // the start the next time it scrolls into view.
          started = performance.now();
          draw(started);
        }
      },
      { threshold: [0, 0.3] },
    );
    io.observe(wrap);
    const ro = new ResizeObserver(() => {
      if (wrap.clientWidth !== width) build();
    });
    ro.observe(wrap);
    const move = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      pointer.x = e.clientX - r.left;
      pointer.y = e.clientY - r.top;
      pointer.on = true;
    };
    const leave = () => {
      pointer.on = false;
    };
    const replay = () => {
      started = performance.now();
    };
    canvas.addEventListener("pointermove", move);
    canvas.addEventListener("pointerleave", leave);
    canvas.addEventListener("click", replay);
    return () => {
      disposed = true;
      io.disconnect();
      ro.disconnect();
      if (raf) cancelAnimationFrame(raf);
      canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerleave", leave);
      canvas.removeEventListener("click", replay);
    };
  }, [hold]);

  return (
    <div ref={wrapRef} className={`relative w-full select-none ${className}`} style={{ aspectRatio: `1 / ${RATIO * (1 + ROOM * 2)}` }} aria-hidden="true">
      <canvas ref={canvasRef} className="absolute inset-0 size-full" />
    </div>
  );
}
