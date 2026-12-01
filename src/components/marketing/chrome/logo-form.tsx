"use client";

import { useEffect, useRef } from "react";

// The big logo for the footer. It begins as loose dots in uneven drifts and stray specks, with
// most of them still dark. The dots light up yellow in a wave, thin lines join them up, and then
// every dot flies to its place in the logo. Scrolling back above it puts the dots back.

const LOGO_SRC = "/logos/uncoil/uncoil-logo-on-dark.svg";
const YELLOW = "#f4d44d";
const CREAM = "#eceae3";
const RATIO = 218 / 845.5;
/** Extra room above and below the logo for the dots to start in, as a share of the logo's height. */
const ROOM = 0.34;
const TURN = [0.35, 0.85] as const;
const FLY = [0.95, 1.75] as const;
const TOTAL = 2.05;

type Bit = { hx: number; hy: number; sx: number; sy: number; delay: number; yellow: boolean; drift: number; dim: number; ox: number; oy: number; x: number; y: number };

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
    let links: [Bit, Bit][] = [];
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
      // Thin lines join the dots once they have turned yellow, and let go as the logo lands.
      const web = clamp((t - TURN[0]) / 0.35) * (1 - clamp((t - FLY[0] - 0.25) / 0.5));
      if (web > 0) {
        ctx.strokeStyle = `rgba(244,212,77,${0.55 * web})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (const [a, b] of links) {
          if (t < TURN[0] + (Math.max(a.sx, b.sx) / width) * (TURN[1] - TURN[0])) continue;
          ctx.moveTo(Math.round(a.x + size / 2) + 0.5, Math.round(a.y + size / 2) + 0.5);
          ctx.lineTo(Math.round(b.x + size / 2) + 0.5, Math.round(b.y + size / 2) + 0.5);
        }
        ctx.stroke();
      }
      for (const b of bits) {
        const turned = t > TURN[0] + (b.sx / width) * (TURN[1] - TURN[0]);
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
          next.push({ hx: cx, hy: cy + pad, sx, sy, delay: rand() * 0.25, yellow: data[k + 2] < 150, drift: rand() * 6.3, dim: rand() < 0.3 ? 0.9 : 0.12 + rand() * 0.3, ox: 0, oy: 0, x: sx, y: sy });
        }
      bits = next;
      // Join about one dot in five to the dot that starts nearest to its right.
      const picked = next.filter((_, i) => i % 5 === 0).sort((a, b) => a.sx - b.sx);
      links = [];
      for (let i = 0; i < picked.length; i++) {
        let best = -1;
        let bestD = cell * 26;
        for (let j = i + 1; j < Math.min(picked.length, i + 14); j++) {
          const d = Math.hypot(picked[j].sx - picked[i].sx, picked[j].sy - picked[i].sy);
          if (d < bestD) {
            bestD = d;
            best = j;
          }
        }
        if (best > 0) links.push([picked[i], picked[best]]);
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
