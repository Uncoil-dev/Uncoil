"use client";

import { appHref } from "@/lib/app-links";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowRight } from "lucide-react";
import { CopyPromptButton } from "./copy-prompt";
import { primary } from "./ui";
import { useCalm } from "./use-calm";
import { noise } from "./math";
import { useCase } from "./case-state";

// A living hero: hundreds of agent runs stream across the screen as pixel trails, bending
// around the pointer. Every few seconds one of them fails: it stops and turns red, and a
// yellow head runs back along its trail to the step that caused it, which stays lit.

const CELL = 4;
const TRAIL = 22;
const CYCLE = 6.5;

type Run = { x: number; y: number; trail: number[]; hist: number[]; speed: number; seed: number };
type Fail = { trail: number[]; t0: number; cause: number };

export function HeroAlive() {
  const calm = useCalm();
  const story = useCase();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const copyRef = useRef<HTMLDivElement>(null);
  const [tag, setTag] = useState<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const host = canvas?.parentElement;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !host || !ctx) return;
    let w = 0;
    let h = 0;
    let runs: Run[] = [];
    let fail: Fail | null = null;
    let raf = 0;
    let mouse = { x: -9999, y: -9999 };
    let lastTag = "";
    const start = performance.now();

    const spawn = (r: Run, anywhere: boolean) => {
      r.x = anywhere ? Math.random() * w : -20 - Math.random() * 200;
      r.y = Math.random() * h;
      r.trail = [];
      r.hist = [];
      r.speed = 1.2 + Math.random() * 1.8;
      r.seed = Math.random() * 1000;
    };

    const size = () => {
      const dpr = window.devicePixelRatio || 1;
      const b = host.getBoundingClientRect();
      w = b.width;
      h = b.height;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const n = Math.round(Math.min(700, (w * h) / 2200));
      runs = Array.from({ length: n }, () => {
        const r: Run = { x: 0, y: 0, trail: [], hist: [], speed: 1, seed: 0 };
        spawn(r, true);
        return r;
      });
    };

    const clearZone = () => {
      const c = copyRef.current?.getBoundingClientRect();
      const b = host.getBoundingClientRect();
      return c ? { x: c.left - b.left - 24, y: c.top - b.top - 24, w: c.width + 48, h: c.height + 48 } : null;
    };

    const snap = (v: number) => Math.round(v / CELL) * CELL;

    const frame = (now: number) => {
      const t = (now - start) / 1000;
      ctx.fillStyle = "#090909";
      ctx.fillRect(0, 0, w, h);
      const zone = clearZone();
      const hidden = (x: number, y: number) => zone !== null && x > zone.x && x < zone.x + zone.w && y > zone.y && y < zone.y + zone.h;

      // Move every run along a slow flow field, swirling around the pointer.
      ctx.fillStyle = "#eceae3";
      for (const r of runs) {
        const a = (noise(r.x * 0.004 + r.seed * 0.001, 3) - 0.5) * 1.6 + Math.sin(t * 0.3 + r.y * 0.004) * 0.35;
        let vx = Math.cos(a) * r.speed;
        let vy = Math.sin(a) * r.speed;
        const dx = r.x - mouse.x;
        const dy = r.y - mouse.y;
        const d = Math.hypot(dx, dy);
        if (d < 180) {
          const k = (1 - d / 180) * 3.2;
          vx += (-dy / d) * k + (dx / d) * k * 0.4;
          vy += (dx / d) * k + (dy / d) * k * 0.4;
        }
        r.x += vx;
        r.y += vy;
        r.trail.push(snap(r.x), snap(r.y));
        if (r.trail.length > TRAIL * 2) r.trail.splice(0, 2);
        r.hist.push(snap(r.x), snap(r.y));
        if (r.hist.length > 360) r.hist.splice(0, 2);
        if (r.x > w + 30 || r.y < -30 || r.y > h + 30) spawn(r, false);
        for (let i = 0; i < r.trail.length; i += 2) {
          const x = r.trail[i];
          const y = r.trail[i + 1];
          if (!hidden(x, y)) ctx.fillRect(x, y, CELL - 1, CELL - 1);
        }
      }

      // Every few seconds, one run in clear view fails and is traced back.
      if (!fail || t - fail.t0 > CYCLE) {
        const pick = runs.find((r) => r.hist.length >= 300 && r.hist.every((v, i) => i % 2 === 1 || !hidden(v, r.hist[i + 1])) && r.x > w * 0.45 && r.x < w * 0.9 && r.y > h * 0.2 && r.y < h * 0.85 && !hidden(r.x, r.y));
        if (pick) {
          // Keep the dead run's own trail: a longer copy so the trace has a path to walk back.
          const trail = [...pick.hist];
          fail = { trail, t0: t, cause: Math.round(trail.length / 2 * (0.15 + Math.random() * 0.2)) };
          spawn(pick, false);
        }
      }
      let next: { x: number; y: number } | null = null;
      if (fail) {
        const age = t - fail.t0;
        const pts = fail.trail.length / 2;
        const back = Math.min(1, Math.max(0, (age - 0.9) / 1.6));
        const reach = Math.round((pts - 1) - back * (pts - 1 - fail.cause));
        for (let i = 0; i < pts; i++) {
          const x = fail.trail[i * 2];
          const y = fail.trail[i * 2 + 1];
          const scanned = age > 0.8 && i >= reach;
          ctx.fillStyle = i === pts - 1 ? "#ff4d3d" : scanned ? "#f4d44d" : "#ff4d3d";
          const s = i === pts - 1 ? CELL * 4 : CELL;
          ctx.fillRect(x - (s - CELL) / 2, y - (s - CELL) / 2, s, s);
        }
        if (back >= 1 && age < CYCLE - 0.3) {
          const cx = fail.trail[fail.cause * 2];
          const cy = fail.trail[fail.cause * 2 + 1];
          ctx.fillStyle = "#f4d44d";
          const pulse = CELL * (4 + Math.round((Math.sin(age * 5) + 1) * 2));
          ctx.fillRect(cx - pulse / 2 + CELL / 2, cy - pulse / 2 + CELL / 2, pulse, pulse);
          next = { x: cx, y: cy };
        }
      }
      const key = next ? `${next.x},${next.y}` : "";
      if (key !== lastTag) {
        lastTag = key;
        setTag(next);
      }
      if (!calm) raf = requestAnimationFrame(frame);
    };

    const onMove = (e: PointerEvent) => {
      const b = host.getBoundingClientRect();
      mouse = { x: e.clientX - b.left, y: e.clientY - b.top };
    };
    const onLeave = () => {
      mouse = { x: -9999, y: -9999 };
    };
    size();
    const ro = new ResizeObserver(size);
    ro.observe(host);
    host.addEventListener("pointermove", onMove);
    host.addEventListener("pointerleave", onLeave);
    if (calm) {
      // One still frame: the field as it stands after a few seconds of flow.
      for (let i = 0; i < 120; i++) frame(start + i * 16);
    } else raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      host.removeEventListener("pointermove", onMove);
      host.removeEventListener("pointerleave", onLeave);
    };
  }, [calm]);

  const cause = story.steps[story.cause === 6 ? 3 : story.cause - 1];

  return (
    <section className="relative isolate flex min-h-[calc(100svh-4rem)] items-center overflow-hidden bg-[#090909] text-[#eceae3]" aria-labelledby="hero-title">
      <canvas ref={canvasRef} className="absolute inset-0 -z-10" aria-hidden="true" />
      {tag && (
        <p className="pointer-events-none absolute z-10 flex items-center gap-2 border-2 border-[#f4d44d] bg-[#090909] px-2.5 py-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-[#f4d44d]" style={{ left: tag.x + 22, top: tag.y - 14 }} aria-hidden="true">
          Cause found · {cause.name}
        </p>
      )}
      <div className="mx-auto w-full max-w-[1360px] px-5 py-16 md:px-10">
        <div ref={copyRef} className="w-fit max-w-full">
          <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#eceae3]/60 md:text-[11px]">Every run your agents make, live</p>
          <h1 id="hero-title" className="mt-5 max-w-[10ch] font-pixel text-[clamp(3.2rem,min(8.4vw,14svh),8.5rem)] normal-case leading-[0.86] tracking-[-0.07em]">
            See the step that broke<span className="text-[#f4d44d]">.</span>
          </h1>
          <p className="mt-6 max-w-[28rem] text-base leading-7 text-[#eceae3]/80 md:text-lg md:leading-8">
            Uncoil records every step your AI agent takes and shows you the one that caused the failure.
          </p>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-6">
            <Link href={appHref("/sign-up")} className={primary("ink")}>
              Start free <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
            </Link>
            <CopyPromptButton label="Or copy the setup prompt" className="inline-flex min-h-11 items-center gap-2 font-mono text-[11px] uppercase tracking-[0.14em] text-[#eceae3]/75 underline decoration-[#eceae3]/30 underline-offset-4 transition-colors hover:text-[#eceae3]" />
          </div>
        </div>
      </div>
    </section>
  );
}
