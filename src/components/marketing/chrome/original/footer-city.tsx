"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { ArrowRight } from "lucide-react";
import { appHref } from "@/lib/app-links";
import { NewsletterCapture } from "@/components/marketing/newsletter-capture";
import { loopWhileVisible } from "@/components/marketing/landing/dither-ember";
import { FOOTER_GROUPS } from "../links";
import { Legal } from "./footer-takes";
import { PixelWordmark } from "./pixel-wordmark";

const mono = "font-mono text-[10px] uppercase tracking-[0.14em]";
const box = "mx-auto max-w-[1440px] px-5 md:px-8";
const CREAM = "236,234,227";
const YELLOW = "244,212,77";
const W = 360;
const H = 270;

type Painter = (ctx: CanvasRenderingContext2D, t: number, pointer: { x: number; y: number }) => void;

/** A small canvas drawn at low resolution and scaled up, so every art piece keeps the site's hard pixels. */
function PixelArt({ paint, label }: { paint: Painter; label: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    const ctx = c?.getContext("2d");
    if (!c || !ctx) return;
    const pointer = { x: -1e4, y: -1e4 };
    const move = (e: PointerEvent) => {
      const r = c.getBoundingClientRect();
      pointer.x = ((e.clientX - r.left) / r.width) * W;
      pointer.y = ((e.clientY - r.top) / r.height) * H;
    };
    const leave = () => {
      pointer.x = -1e4;
    };
    const frame = (ms: number) => {
      ctx.clearRect(0, 0, W, H);
      paint(ctx, ms / 1000, pointer);
    };
    c.addEventListener("pointermove", move);
    c.addEventListener("pointerleave", leave);
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // Draw once straight away so the piece is never blank, even before it scrolls into view.
    frame(0);
    const stop = still ? () => {} : loopWhileVisible(c, frame);
    return () => {
      stop();
      c.removeEventListener("pointermove", move);
      c.removeEventListener("pointerleave", leave);
    };
  }, [paint]);
  return <canvas ref={ref} width={W} height={H} role="img" aria-label={label} className="block w-full [image-rendering:pixelated]" style={{ aspectRatio: `${W} / ${H}` }} />;
}

const N = 11;
const TW = 15;
const TH = 7;

/** A living city: towers on a tilted grid rise and sink in slow waves, lean toward the pointer, and one of them is lit. */
const paintCity: Painter = (ctx, t, pointer) => {
  const ox = W / 2;
  const oy = 96;
  for (let s = 0; s <= 2 * (N - 1); s++)
    for (let i = Math.max(0, s - N + 1); i <= Math.min(N - 1, s); i++) {
      const j = s - i;
      const x = Math.round(ox + (i - j) * TW);
      const base = Math.round(oy + (i + j) * TH);
      const wave = (Math.sin(i * 0.8 + t * 0.9) + Math.sin(j * 1.1 - t * 0.6) + Math.sin((i + j) * 0.45 + t * 0.35)) / 3;
      const near = Math.max(0, 1 - Math.hypot(x - pointer.x, base - pointer.y) / 70);
      const lit = i === 4 && j === 6;
      const h = Math.round(8 + (wave + 1) * 20 + near * 34 + (lit ? 44 : 0));
      const top = base - h;
      const rgb = lit ? YELLOW : CREAM;
      // Hide whatever stands behind this tower, then draw its edges.
      ctx.fillStyle = "#090909";
      ctx.beginPath();
      ctx.moveTo(x, top - TH);
      ctx.lineTo(x + TW, top);
      ctx.lineTo(x + TW, base);
      ctx.lineTo(x, base + TH);
      ctx.lineTo(x - TW, base);
      ctx.lineTo(x - TW, top);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = `rgba(${rgb},${lit ? 1 : 0.35 + ((wave + 1) / 2) * 0.5 + near * 0.3})`;
      for (let k = 0; k <= TW; k++) {
        const dy = Math.round((k / TW) * TH);
        // The four edges of the roof.
        ctx.fillRect(x - TW + k, top - dy, 1, 1);
        ctx.fillRect(x + k, top - TH + dy, 1, 1);
        ctx.fillRect(x - TW + k, top + dy, 1, 1);
        ctx.fillRect(x + k, top + TH - dy, 1, 1);
      }
      // Dotted walls.
      for (let y = top; y <= base; y += lit ? 1 : 2) {
        ctx.fillRect(x - TW, y, 1, 1);
        ctx.fillRect(x + TW, y, 1, 1);
        ctx.fillRect(x, y + TH, 1, 1);
      }
      if (lit) {
        ctx.fillStyle = `rgba(${YELLOW},0.55)`;
        for (let a = 0; a < 90; a++) {
          const r = 10 + ((a * 37) % 34);
          const ang = a * 2.399 + t * 0.2;
          if ((a + Math.floor(t * 3)) % 3) ctx.fillRect(Math.round(x + Math.cos(ang) * r), Math.round(top - 8 + Math.sin(ang) * r * 0.6), 1, 1);
        }
      }
    }
};

/** A flow of runs: lines of pixels stream left to right, split, and gather again at one lit point, bending away from the pointer. */
const paintFlow: Painter = (ctx, t, pointer) => {
  const LINES = 46;
  for (let l = 0; l < LINES; l++) {
    const spread = (l / (LINES - 1) - 0.5) * 2;
    const hot = l === 17;
    for (let x = 6; x < W - 6; x += 2) {
      const u = x / W;
      // Lines fan out in the middle and pinch together at both ends.
      const fan = Math.sin(u * Math.PI) ** 1.6;
      let y = H / 2 + spread * 112 * fan + Math.sin(u * 9 + l * 0.7 + t * 0.8) * 5 * fan;
      const d = Math.hypot(x - pointer.x, y - pointer.y);
      if (d < 46) y += ((y - pointer.y) / (d || 1)) * (46 - d) * 0.6;
      const dash = (x + Math.floor(t * (26 + (l % 7) * 6)) + l * 13) % 28;
      if (!hot && dash > 15) continue;
      ctx.fillStyle = hot ? `rgba(${YELLOW},1)` : `rgba(${CREAM},${0.2 + (1 - Math.abs(spread)) * 0.55})`;
      ctx.fillRect(x, Math.round(y), hot ? 2 : 1, hot ? 2 : 1);
    }
  }
  ctx.fillStyle = `rgb(${YELLOW})`;
  ctx.fillRect(W - 12, H / 2 - 4, 8, 8);
  ctx.fillStyle = `rgb(${CREAM})`;
  ctx.fillRect(4, H / 2 - 3, 6, 6);
};

/** A turning globe of dots, with one orbit drawn in yellow and a marker travelling along it. */
const paintGlobe: Painter = (ctx, t, pointer) => {
  const cx = W / 2;
  const cy = H / 2;
  const R = 112;
  const tilt = 0.42 + (pointer.x > -1e3 ? (pointer.y / H - 0.5) * 0.5 : 0);
  const spin = t * 0.25 + (pointer.x > -1e3 ? (pointer.x / W - 0.5) * 1.2 : 0);
  const put = (lat: number, lon: number, rgb: string, size = 1, lift = 1) => {
    const x0 = Math.cos(lat) * Math.sin(lon + spin);
    const y0 = Math.sin(lat);
    const z0 = Math.cos(lat) * Math.cos(lon + spin);
    const y = y0 * Math.cos(tilt) - z0 * Math.sin(tilt);
    const z = y0 * Math.sin(tilt) + z0 * Math.cos(tilt);
    ctx.fillStyle = `rgba(${rgb},${z > 0 ? 0.35 + z * 0.65 : 0.1})`;
    ctx.fillRect(Math.round(cx + x0 * R * lift), Math.round(cy - y * R * lift), size, size);
  };
  for (let a = -80; a <= 80; a += 10) for (let b = 0; b < 360; b += 4) put((a * Math.PI) / 180, (b * Math.PI) / 180, CREAM);
  for (let b = 0; b < 360; b += 20) for (let a = -88; a <= 88; a += 3) put((a * Math.PI) / 180, (b * Math.PI) / 180, CREAM);
  for (let b = 0; b < 360; b += 2) put(Math.sin((b * Math.PI) / 180) * 0.5, (b * Math.PI) / 180, YELLOW, 1, 1.16);
  const m = t * 0.9;
  put(Math.sin(m) * 0.5, m, YELLOW, 5, 1.16);
};

const ART = { city: [paintCity, "A pixel city whose towers rise and sink"], flow: [paintFlow, "Lines of pixels streaming to one lit point"], globe: [paintGlobe, "A turning globe of dots with one lit orbit"] } as const;

function Group({ i, align = "left" }: { i: number; align?: "left" | "right" }) {
  const [title, links] = FOOTER_GROUPS[i];
  return (
    <div className={align === "right" ? "lg:text-right" : ""}>
      <p className={`text-white/50 ${mono}`}>
        <span className="text-[#f4d44d]">0{i + 1}</span> / {title}
      </p>
      <ul className="mt-3 grid gap-0.5">
        {links.map(([label, href]) => (
          <li key={href}>
            <Link href={href} className="text-sm leading-7 text-white/65 transition-colors hover:text-[#f4d44d] lg:leading-6">{label}</Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * The chosen footer: a live art piece in the middle with the link groups on either side, then the
 * newsletter and company links, the big logo that gathers from pixels, and the fine print.
 */
function CityFooter({ art }: { art: keyof typeof ART }) {
  const [paint, label] = ART[art];
  return (
    <footer className="overflow-hidden bg-[#090909] text-[#eceae3]">
      <div className={`${box} pt-10`}>
        <nav aria-label="Footer" className="grid grid-cols-2 items-center gap-x-6 gap-y-10 lg:grid-cols-[1fr_minmax(0,620px)_1fr] lg:gap-10">
          <div className="col-span-2 lg:order-2 lg:col-span-1">
            <PixelArt paint={paint} label={label} />
            <div className="flex flex-col items-center gap-6 text-center">
              <p className="font-pixel text-[clamp(2rem,3.2vw,3rem)] leading-[0.95] tracking-[-0.06em]">
                See every step<br className="sm:hidden" /> your agent takes.
              </p>
              <div className="flex flex-wrap justify-center gap-3">
                <Link href={appHref("/sign-up")} className={`group inline-flex h-12 items-center gap-3 bg-[#f4d44d] px-6 text-black hover:bg-[#fff4b5] ${mono}`}>
                  Start free <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
                </Link>
                <Link href="/docs" className={`inline-flex h-12 items-center border border-white/25 px-6 hover:bg-white hover:text-black ${mono}`}>
                  Read the docs
                </Link>
              </div>
            </div>
          </div>
          <div className="contents lg:order-1 lg:grid lg:gap-10">
            <Group i={0} />
            <Group i={1} />
          </div>
          <div className="contents lg:order-3 lg:grid lg:gap-10">
            <Group i={2} align="right" />
            <Group i={3} align="right" />
          </div>
        </nav>

        <div className="mt-14 grid gap-px border border-white/15 bg-white/15 lg:grid-cols-[1.1fr_1fr]">
          <div className="grid gap-4 bg-[#090909] p-6 md:p-8">
            <p className={`text-white/50 ${mono}`}>The dispatch · one email a month</p>
            <p className="max-w-md text-lg leading-7 text-white/85">Notes on debugging agents, plus what shipped.</p>
            <NewsletterCapture />
          </div>
          <div className="flex flex-col justify-between gap-6 bg-[#090909] p-6 md:p-8">
            <p className={`text-white/50 ${mono}`}>
              <span className="text-[#f4d44d]">05</span> / Company
            </p>
            <ul className="grid grid-cols-2 gap-x-6 gap-y-1 sm:grid-cols-3">
              {FOOTER_GROUPS[4][1].map(([label, href]) => (
                <li key={href}>
                  <Link href={href} className="font-pixel text-2xl leading-10 tracking-[-0.05em] text-[#eceae3]/80 transition-colors hover:text-[#f4d44d]">{label}</Link>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <PixelWordmark className="mb-8 mt-12" />
        <Legal />
      </div>
    </footer>
  );
}

export const FooterCityLive = () => <CityFooter art="city" />;
export const FooterCityFlow = () => <CityFooter art="flow" />;
export const FooterCityGlobe = () => <CityFooter art="globe" />;
