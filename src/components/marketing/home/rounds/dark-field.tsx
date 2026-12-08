"use client";

import { useEffect, useRef, useSyncExternalStore, type CSSProperties } from "react";
import { INK_GRID } from "../paper";
import { useCalm } from "../use-calm";
import { DASHES } from "./broke-simple";

export const LOOKS = ["fade", "fadetrace", "pixels", "grid", "scan"] as const;
export type Look = (typeof LOOKS)[number];

/** The look picked with `?dark=` in the address, so each can be compared on the real page. */
export function pickLook(search: string): Look {
  const v = new URLSearchParams(search).get("dark");
  return (LOOKS as readonly string[]).includes(v ?? "") ? (v as Look) : "fade";
}

const useLook = () =>
  useSyncExternalStore(
    () => () => {},
    () => pickLook(window.location.search),
    () => "fade" as Look,
  );

/**
 * The ground of the dark sections: the same dash rows as the proof strip and the step-6 panel, so
 * every dark part of the page reads as one surface.
 */
export const DOTS = DASHES;

const PITCH = 12;

/** Lit pixels: cells of the dot field blink on and fade, cream and now and then yellow, like runs coming in. */
function Pixels() {
  const ref = useRef<HTMLCanvasElement>(null);
  const calm = useCalm();
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    let w = 0, h = 0, raf = 0, seen = false, spawn = 0, last = 0;
    let cells: { x: number; y: number; at: number; life: number; yellow: boolean }[] = [];
    const size = () => {
      const r = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = r.width; h = r.height;
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    const add = (t: number) => cells.push({ x: Math.floor((Math.random() * w) / PITCH), y: Math.floor((Math.random() * h) / PITCH), at: t, life: 1800 + Math.random() * 2600, yellow: Math.random() < 0.14 });
    const draw = (t: number) => {
      ctx.clearRect(0, 0, w, h);
      cells = cells.filter((c) => t - c.at < c.life);
      for (const c of cells) {
        const a = Math.sin(((t - c.at) / c.life) * Math.PI);
        ctx.fillStyle = c.yellow ? `rgba(244,212,77,${a * 0.75})` : `rgba(236,234,227,${a * 0.45})`;
        ctx.fillRect(c.x * PITCH - 1, c.y * PITCH - 1, 3, 3);
      }
    };
    const tick = (t: number) => {
      spawn -= last ? t - last : 0;
      last = t;
      const want = Math.round((w * h) / 9000);
      while (spawn <= 0 && cells.length < want) { add(t); spawn += 60; }
      draw(t);
      raf = seen ? requestAnimationFrame(tick) : 0;
    };
    size();
    if (calm) { for (let i = 0; i < (w * h) / 14000; i++) cells.push({ ...{ x: Math.floor((Math.random() * w) / PITCH), y: Math.floor((Math.random() * h) / PITCH) }, at: -1000, life: 2000, yellow: Math.random() < 0.14 }); draw(0); }
    const ro = new ResizeObserver(size);
    ro.observe(canvas);
    const io = new IntersectionObserver(([e]) => {
      seen = !!e?.isIntersecting;
      if (seen && !calm && !raf) { last = 0; raf = requestAnimationFrame(tick); }
    });
    io.observe(canvas);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); };
  }, [calm]);
  return <canvas ref={ref} aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full" />;
}

const SCANLINES: CSSProperties = { backgroundImage: "repeating-linear-gradient(0deg, rgba(236,234,227,0.045) 0 1px, transparent 1px 4px)" };

/** Scanlines with a faint yellow band sweeping down, like a monitor. */
function Scan() {
  return (
    <span aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden" style={SCANLINES}>
      <style>{"@keyframes dark-sweep{from{transform:translateY(-100%)}to{transform:translateY(100vh)}}"}</style>
      <span className="absolute inset-x-0 top-0 h-[260px] bg-[linear-gradient(180deg,transparent,rgba(244,212,77,0.06)_85%,rgba(244,212,77,0.16)_99%,transparent)] [animation:dark-sweep_9s_linear_infinite] motion-reduce:hidden" />
    </span>
  );
}

function rand(seed: number) { let x = seed; return () => { x = (x * 16807) % 2147483647; return x / 2147483647; }; }

/** Pixel dissolve fade: squares thick at the top and bottom edges, thinning toward the middle. */
function Fade() {
  const r = rand(7);
  const cols = 160, rows = 70, cell = 12;
  const cells: { x: number; y: number; yl: boolean }[] = [];
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    const d = Math.min(y, rows - 1 - y);
    const p = Math.max(0, 0.32 - d * 0.035);
    if (r() < p) cells.push({ x, y, yl: r() < 0.06 });
  }
  return (
    <svg aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full" preserveAspectRatio="none" viewBox={`0 0 ${cols * cell} ${rows * cell}`}>
      {cells.map((c, i) => <rect key={i} x={c.x * cell} y={c.y * cell} width={cell} height={cell} fill={c.yl ? "rgba(244,212,77,0.5)" : "rgba(236,234,227,0.06)"} />)}
    </svg>
  );
}

const PATHS = [
  "M -20 180 H 260 L 300 220 H 620 L 660 140 H 1000 L 1040 260 H 1480",
  "M -20 520 H 180 L 220 460 H 540 L 580 600 H 900 L 940 520 H 1480",
  "M 300 220 V 460",
  "M 1040 260 V 520",
];
const NODES = [[260, 180], [620, 220], [1000, 140], [180, 520], [540, 460], [900, 600], [300, 340], [1040, 400]];

/** Trace paths: faint dashed lines with step nodes, and a yellow dot travelling one path now and then. */
function Trace() {
  return (
    <svg aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full" preserveAspectRatio="xMidYMid slice" viewBox="0 0 1440 720">
      {PATHS.map((d, i) => <path key={i} d={d} fill="none" stroke="rgba(236,234,227,0.1)" strokeWidth={1.5} strokeDasharray="6 6" />)}
      {NODES.map(([x, y], i) => <rect key={i} x={x - 5} y={y - 5} width={10} height={10} fill="#090909" stroke="rgba(236,234,227,0.22)" strokeWidth={1.5} />)}
      <rect width={8} height={8} x={-4} y={-4} fill="#f4d44d">
        <animateMotion dur="9s" repeatCount="indefinite" path={PATHS[0]} />
      </rect>
      <rect width={8} height={8} x={-4} y={-4} fill="#f4d44d" opacity={0.7}>
        <animateMotion dur="11s" begin="4s" repeatCount="indefinite" path={PATHS[1]} />
      </rect>
    </svg>
  );
}


/**
 * The ground of a dark section. Blinking pixels by default; `?dark=grid` or `?dark=scan`
 * in the address shows one of the other looks, to compare them on the real page.
 */
export function DarkField() {
  const look = useLook();
  if (look === "fadetrace") return <><Fade /><Trace /></>;
  if (look === "fade") return <Fade />;
  if (look === "grid") return <span aria-hidden="true" className="absolute inset-0" style={{ ...INK_GRID, backgroundAttachment: "fixed" }} />;
  return (
    <>
      <span aria-hidden="true" className="absolute inset-0" style={DOTS} />
      {look === "pixels" && <Pixels />}
      {look === "scan" && <Scan />}
    </>
  );
}
