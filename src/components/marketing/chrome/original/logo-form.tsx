"use client";

import { useEffect, useRef } from "react";

// The big logo for the footer. It starts as a mess of loose pixels riding along thin lines, then
// every pixel takes a square-cornered route to its place and the Uncoil logo is there.

const LOGO_SRC = "/logos/uncoil/uncoil-logo-on-dark.svg";
const YELLOW = "#f4d44d";
const CREAM = "#eceae3";
const RATIO = 218 / 845.5;
const LINES = 13;
const FLIGHT = 1.15;

type Bit = { hx: number; hy: number; sx: number; row: number; speed: number; delay: number; yellow: boolean; ox: number; oy: number };

const ease = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2);

/** `hold` keeps the logo at one moment of the animation (0 = all mess, 1 = finished), for still pictures. */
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
    let total = 3;
    const pointer = { x: -1e4, y: -1e4, on: false };
    const rowY = (row: number) => Math.round(((row + 0.5) / LINES) * height);

    const draw = (now: number) => {
      const t = still ? 99 : hold !== undefined ? hold * total : (now - started) / 1000;
      ctx.clearRect(0, 0, width, height);
      const fade = Math.max(0, 1 - t / (total * 0.85));
      // The thin lines the loose pixels ride on. They fade as the logo comes together.
      if (fade > 0) {
        ctx.fillStyle = `rgba(236,234,227,${0.28 * fade})`;
        for (let r = 0; r < LINES; r++) ctx.fillRect(0, rowY(r), width, 1);
      }
      const size = cell - 1;
      const radius = cell * 14;
      for (const b of bits) {
        const k = Math.min(1, Math.max(0, (t - b.delay) / FLIGHT));
        let x: number;
        let y: number;
        if (k <= 0) {
          x = (((b.sx + t * b.speed) % width) + width) % width;
          y = rowY(b.row) - size / 2;
        } else {
          // Leave the line at a right angle: slide along it to the home column, then drop into place.
          const from = (((b.sx + b.delay * b.speed) % width) + width) % width;
          const a = ease(Math.min(1, k / 0.55));
          const c = ease(Math.max(0, (k - 0.45) / 0.55));
          x = from + (b.hx - from) * a;
          y = rowY(b.row) - size / 2 + (b.hy - (rowY(b.row) - size / 2)) * c;
          if (k < 1 && (b.hx / cell) % 5 < 1) {
            ctx.fillStyle = `rgba(${b.yellow ? "244,212,77" : "236,234,227"},0.3)`;
            ctx.fillRect(Math.round(b.hx + size / 2), Math.min(y, b.hy), 1, Math.abs(b.hy - y));
          }
        }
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
        ctx.fillStyle = b.yellow ? YELLOW : CREAM;
        ctx.fillRect(Math.round(x + b.ox), Math.round(y + b.oy), size, size);
      }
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
      height = Math.round(width * RATIO);
      if (!width || !height) return;
      cell = Math.max(3, Math.round(width / 260));
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const off = document.createElement("canvas");
      off.width = width;
      off.height = height;
      const o = off.getContext("2d", { willReadFrequently: true });
      if (!o) return;
      o.drawImage(logo, 0, 0, width, height);
      const data = o.getImageData(0, 0, width, height).data;
      const next: Bit[] = [];
      let seed = 7;
      const rand = () => {
        seed = (seed * 16807) % 2147483647;
        return seed / 2147483647;
      };
      for (let cy = 0; cy < height; cy += cell)
        for (let cx = 0; cx < width; cx += cell) {
          const px = Math.min(width - 1, Math.round(cx + cell / 2));
          const py = Math.min(height - 1, Math.round(cy + cell / 2));
          const k = (py * width + px) * 4;
          if (data[k + 3] < 110) continue;
          const row = Math.floor(rand() * LINES);
          next.push({ hx: cx, hy: cy, sx: rand() * width, row, speed: (row % 2 ? -1 : 1) * (40 + rand() * 160), delay: 0.5 + (cx / width) * 1.3 + rand() * 0.5, yellow: data[k + 2] < 150, ox: 0, oy: 0 });
        }
      bits = next;
      total = 0.5 + 1.3 + 0.5 + FLIGHT;
      draw(performance.now());
      if (visible && !raf) raf = requestAnimationFrame(loop);
    };

    const io = new IntersectionObserver(
      ([entry]) => {
        const was = visible;
        visible = entry.isIntersecting;
        // Replay the whole thing every time the logo comes back on screen.
        if (visible && !was) {
          started = performance.now();
          if (!raf) raf = requestAnimationFrame(loop);
        }
      },
      { threshold: 0.25 },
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
    <div ref={wrapRef} className={`relative w-full select-none ${className}`} style={{ aspectRatio: `1 / ${RATIO}` }} aria-hidden="true">
      <canvas ref={canvasRef} className="absolute inset-0 size-full" />
    </div>
  );
}
