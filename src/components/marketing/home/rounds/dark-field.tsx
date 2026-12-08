"use client";

import { useEffect, useRef, useSyncExternalStore, type CSSProperties } from "react";
import { INK_GRID } from "../paper";
import { useCalm } from "../use-calm";
import { LogRain } from "./log-rain";

export const LOOKS = ["rain", "grid", "pixels", "scan"] as const;
export type Look = (typeof LOOKS)[number];

/** The look picked with `?dark=` in the address, so each can be compared on the real page. */
export function pickLook(search: string): Look {
  const v = new URLSearchParams(search).get("dark");
  return (LOOKS as readonly string[]).includes(v ?? "") ? (v as Look) : "rain";
}

const useLook = () =>
  useSyncExternalStore(
    () => () => {},
    () => pickLook(window.location.search),
    () => "rain" as Look,
  );

/**
 * The dot field on the dark sections. Pinned to the screen, so wherever it shows (the 2 a.m. section,
 * the seam above it, the dark side of the cost section) the dots line up as one field.
 */
export const DOTS = { backgroundImage: "radial-gradient(rgba(236,234,227,0.09) 1px, transparent 1.2px)", backgroundSize: "12px 12px", backgroundAttachment: "fixed" } as const;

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

/**
 * The ground of a dark section. Log rain by default; `?dark=grid`, `?dark=pixels` or `?dark=scan`
 * in the address shows one of the other looks, to compare them on the real page.
 */
export function DarkField() {
  const look = useLook();
  if (look === "grid") return <span aria-hidden="true" className="absolute inset-0" style={{ ...INK_GRID, backgroundAttachment: "fixed" }} />;
  return (
    <>
      <span aria-hidden="true" className="absolute inset-0" style={DOTS} />
      {look === "rain" && <LogRain />}
      {look === "pixels" && <Pixels />}
      {look === "scan" && <Scan />}
    </>
  );
}
