"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import Link from "next/link";
import { motion, MotionConfig, type Variants } from "framer-motion";
import { ArrowRight, BookOpen, Check, Copy } from "lucide-react";
import { useCase } from "../case-state";
import type { Case } from "../cases";

// "Where it broke" as a dotted globe: the example run's six steps sit along one route over it,
// two orbits circle it, and a reticle in the middle reads out whichever step is under it. The
// failed step is red, the step that caused it is yellow. Copy on the left, globe on the right.

type M3 = [number, number, number, number, number, number, number, number, number];
type V3 = [number, number, number];

const TAU = Math.PI * 2;
const D2R = Math.PI / 180;
const CREAM = "236,234,227";
const YELLOW = "244,212,77";
const RED = "255,77,61";

const rotX = (a: number): M3 => [1, 0, 0, 0, Math.cos(a), -Math.sin(a), 0, Math.sin(a), Math.cos(a)];
const rotY = (a: number): M3 => [Math.cos(a), 0, Math.sin(a), 0, 1, 0, -Math.sin(a), 0, Math.cos(a)];
const rotZ = (a: number): M3 => [Math.cos(a), -Math.sin(a), 0, Math.sin(a), Math.cos(a), 0, 0, 0, 1];
const mul = (a: M3, b: M3): M3 => [
  a[0] * b[0] + a[1] * b[3] + a[2] * b[6], a[0] * b[1] + a[1] * b[4] + a[2] * b[7], a[0] * b[2] + a[1] * b[5] + a[2] * b[8],
  a[3] * b[0] + a[4] * b[3] + a[5] * b[6], a[3] * b[1] + a[4] * b[4] + a[5] * b[7], a[3] * b[2] + a[4] * b[5] + a[5] * b[8],
  a[6] * b[0] + a[7] * b[3] + a[8] * b[6], a[6] * b[1] + a[7] * b[4] + a[8] * b[7], a[6] * b[2] + a[7] * b[5] + a[8] * b[8],
];
const apply = (m: M3, [x, y, z]: V3): V3 => [m[0] * x + m[1] * y + m[2] * z, m[3] * x + m[4] * y + m[5] * z, m[6] * x + m[7] * y + m[8] * z];
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const sph = (lat: number, lon: number): V3 => [Math.cos(lat) * Math.sin(lon), Math.sin(lat), Math.cos(lat) * Math.cos(lon)];
const ink = (rgb: string, a: number) => `rgba(${rgb},${clamp(a, 0, 1).toFixed(3)})`;

/** Square-ish dots in latitude rings, the globe's surface. */
function buildDots(): V3[] {
  const out: V3[] = [];
  let ring = 0;
  for (let lat = -84; lat <= 84; lat += 6, ring++) {
    const phi = lat * D2R;
    const n = Math.max(8, Math.round(60 * Math.cos(phi)));
    const off = (ring % 2) * (Math.PI / n);
    for (let i = 0; i < n; i++) out.push(sph(phi, off + (i / n) * TAU));
  }
  return out;
}

/** Parallels at -60..60 and twelve meridians. */
function buildGrid(): V3[][] {
  const lines: V3[][] = [];
  for (const lat of [-60, -30, 0, 30, 60]) lines.push(Array.from({ length: 121 }, (_, i) => sph(lat * D2R, (i / 120) * TAU)));
  for (let lon = 0; lon < 360; lon += 30) lines.push(Array.from({ length: 61 }, (_, i) => sph(-Math.PI / 2 + (i / 60) * Math.PI, lon * D2R)));
  return lines;
}

/** The run's six steps along one route: they climb from the south-west to the north-east. */
const STOPS: [number, number][] = [
  [-30, -55],
  [-18, -34],
  [-6, -13],
  [6, 8],
  [18, 29],
  [30, 50],
];

const ORBITS = [
  { rad: 1.28, inc: 0.5, node: -0.6, speed: 0.24, phase: 0.9, label: "TRACE" },
  { rad: 1.15, inc: 0.34, node: 1.1, speed: -0.18, phase: 2.6, label: "ASK AI" },
] as const;

/** Slerp between two points on the sphere, for the route between steps. */
function arc(a: V3, b: V3, n: number): V3[] {
  const d = Math.acos(clamp(a[0] * b[0] + a[1] * b[1] + a[2] * b[2], -1, 1));
  const s = Math.sin(d) || 1;
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n;
    const k1 = Math.sin((1 - t) * d) / s;
    const k2 = Math.sin(t * d) / s;
    return [a[0] * k1 + b[0] * k2, a[1] * k1 + b[1] * k2, a[2] * k1 + b[2] * k2];
  });
}

type Read = { n: number; name: string; note: string; kind: "ok" | "cause" | "failed" };

function Globe({ c, hostRef, onRead }: { c: Case; hostRef: RefObject<HTMLElement | null>; onRead: (r: Read) => void }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const clockRef = useRef<HTMLSpanElement>(null);
  const readRef = useRef(onRead);
  useEffect(() => {
    readRef.current = onRead;
  }, [onRead]);

  useEffect(() => {
    const el = clockRef.current;
    if (!el) return;
    const tick = () => (el.textContent = `${new Date().toISOString().slice(11, 19)} UTC`);
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !wrap || !ctx) return;
    const host: HTMLElement = hostRef.current ?? wrap;
    const dots = buildDots();
    const grid = buildGrid();
    const stops = STOPS.map(([la, lo]) => sph(la * D2R, lo * D2R));
    const route = stops.slice(1).flatMap((s, i) => arc(stops[i], s, 24));
    const kinds = c.steps.map((_, i): Read["kind"] => (i === 5 ? "failed" : i + 1 === c.cause ? "cause" : "ok"));
    const mql = window.matchMedia("(prefers-reduced-motion: reduce)");
    let reduced = mql.matches;
    let size = 0, dpr = 1, spin = 0, clock = 0, tiltX = 0, tiltY = 0, targetX = 0, targetY = 0;
    let running = false, raf = 0, last = 0, lastRead = -1;

    const resize = () => {
      size = Math.max(2, Math.floor(wrap.clientWidth));
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = canvas.height = Math.round(size * dpr);
      if (!running) draw(0);
    };
    const hidden = ([X, Y, Z]: V3) => Z < 0 && X * X + Y * Y < 1;

    function draw(t: number) {
      const S = size, cx = S / 2, cy = S / 2, R = S * 0.36;
      const at = (p: V3): [number, number] => [cx + p[0] * R, cy - p[1] * R];
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx!.clearRect(0, 0, S, S);
      ctx!.lineCap = "round";
      const Mg = mul(mul(mul(rotX(0.28 + tiltX), rotY(tiltY)), rotZ(-0.35)), rotY(spin));
      const Mc = mul(rotX(tiltX * 0.55), rotY(tiltY * 0.55));

      // Orbits, the part behind the globe first.
      const orbits = ORBITS.map((o) => {
        const Mo = mul(mul(Mc, rotZ(o.node)), rotX(o.inc));
        const pt = (a: number) => apply(Mo, [Math.cos(a) * o.rad, 0, Math.sin(a) * o.rad]);
        const back = new Path2D(), front = new Path2D();
        let pb = false, pf = false;
        for (let i = 0; i <= 180; i++) {
          const p = pt((i / 180) * TAU);
          if (hidden(p)) { pb = pf = false; continue; }
          const [sx, sy] = at(p);
          if (p[2] >= 0) { if (pf) front.lineTo(sx, sy); else front.moveTo(sx, sy); pf = true; pb = false; }
          else { if (pb) back.lineTo(sx, sy); else back.moveTo(sx, sy); pb = true; pf = false; }
        }
        return { o, pt, back, front };
      });
      ctx!.lineWidth = 1;
      ctx!.setLineDash([2, 5]);
      ctx!.strokeStyle = ink(CREAM, 0.16);
      for (const { back } of orbits) ctx!.stroke(back);
      ctx!.setLineDash([]);

      // Disc and a soft light from the top left.
      ctx!.beginPath();
      ctx!.arc(cx, cy, R, 0, TAU);
      const shade = ctx!.createRadialGradient(cx - R * 0.45, cy - R * 0.45, 0, cx - R * 0.45, cy - R * 0.45, R * 1.9);
      shade.addColorStop(0, ink(CREAM, 0.08));
      shade.addColorStop(0.5, ink(CREAM, 0.015));
      shade.addColorStop(1, "rgba(0,0,0,0)");
      ctx!.fillStyle = shade;
      ctx!.fill();

      // Grid lines, then the dots, brighter towards the viewer.
      const trace = (line: V3[]) => {
        let pen = false;
        for (const v of line) {
          const p = apply(Mg, v);
          if (p[2] <= 0.005) { pen = false; continue; }
          const [sx, sy] = at(p);
          if (pen) ctx!.lineTo(sx, sy); else ctx!.moveTo(sx, sy);
          pen = true;
        }
      };
      ctx!.strokeStyle = ink(CREAM, 0.1);
      ctx!.beginPath();
      grid.forEach((l, i) => i !== 2 && trace(l));
      ctx!.stroke();
      ctx!.strokeStyle = ink(CREAM, 0.24);
      ctx!.beginPath();
      trace(grid[2]);
      ctx!.stroke();
      const d = Math.max(1, R * 0.016);
      for (const v of dots) {
        const p = apply(Mg, v);
        if (p[2] <= 0.02) continue;
        const [sx, sy] = at(p);
        ctx!.fillStyle = ink(CREAM, 0.12 + 0.6 * p[2]);
        ctx!.fillRect(sx - d / 2, sy - d / 2, d, d);
      }

      // The run's route and its six steps.
      ctx!.setLineDash([4, 4]);
      ctx!.strokeStyle = ink(CREAM, 0.55);
      ctx!.lineWidth = 1.25;
      ctx!.beginPath();
      trace(route);
      ctx!.stroke();
      ctx!.setLineDash([]);
      const font = Math.max(10, Math.round(R * 0.06));
      ctx!.font = `500 ${font}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
      ctx!.textBaseline = "middle";
      let best = -1, bestD = Infinity;
      stops.forEach((v, i) => {
        const p = apply(Mg, v);
        if (p[2] <= 0.03) return;
        const [sx, sy] = at(p);
        const dist = Math.hypot(sx - cx, sy - cy);
        if (dist < bestD) { bestD = dist; best = i; }
        const k = kinds[i];
        const vis = clamp(0.35 + p[2], 0, 1);
        const box = R * (k === "ok" ? 0.035 : 0.05);
        if (k !== "ok") {
          const ph = reduced ? 0.4 : (t * 0.6 + i * 0.2) % 1;
          ctx!.strokeStyle = ink(k === "failed" ? RED : YELLOW, (1 - ph) * 0.8 * vis);
          ctx!.lineWidth = 1;
          const ring = box + R * 0.1 * ph;
          ctx!.strokeRect(sx - ring, sy - ring, ring * 2, ring * 2);
        }
        ctx!.fillStyle = k === "failed" ? ink(RED, vis) : k === "cause" ? ink(YELLOW, vis) : ink(CREAM, vis);
        ctx!.fillRect(sx - box / 2, sy - box / 2, box, box);
        const label = k === "ok" ? `0${i + 1}` : `0${i + 1} ${c.steps[i].name}`;
        ctx!.textAlign = sx > cx + R * 0.5 ? "right" : "left";
        const lx = ctx!.textAlign === "right" ? sx - box - 6 : sx + box + 6;
        ctx!.fillStyle = k === "failed" ? ink(RED, vis) : k === "cause" ? ink(YELLOW, vis) : ink(CREAM, vis * 0.7);
        ctx!.fillText(label, lx, sy - box);
      });

      // Satellites with a short tail.
      ctx!.textAlign = "left";
      for (const { o, pt, front } of orbits) {
        ctx!.setLineDash([2, 5]);
        ctx!.strokeStyle = ink(CREAM, 0.38);
        ctx!.lineWidth = 1;
        ctx!.stroke(front);
        ctx!.setLineDash([]);
        const dir = o.speed < 0 ? -1 : 1;
        const a0 = o.phase + (reduced ? 0 : t * o.speed);
        ctx!.lineWidth = 1.5;
        let prev = pt(a0 - 16 * 0.03 * dir);
        for (let k = 15; k >= 0; k--) {
          const p = pt(a0 - k * 0.03 * dir);
          if (!hidden(prev) && !hidden(p)) {
            ctx!.beginPath();
            ctx!.moveTo(...at(prev));
            ctx!.lineTo(...at(p));
            ctx!.strokeStyle = ink(YELLOW, (1 - k / 16) * (p[2] < 0 ? 0.35 : 0.85));
            ctx!.stroke();
          }
          prev = p;
        }
        const p = pt(a0);
        if (hidden(p)) continue;
        const [sx, sy] = at(p);
        const s = R * 0.03;
        ctx!.fillStyle = ink(YELLOW, p[2] < 0 ? 0.5 : 1);
        ctx!.fillRect(sx - s / 2, sy - s / 2, s, s);
        ctx!.fillStyle = ink(CREAM, p[2] < 0 ? 0.4 : 0.8);
        ctx!.fillText(o.label, sx + R * 0.05, sy - R * 0.045);
      }

      ctx!.beginPath();
      ctx!.arc(cx, cy, R, 0, TAU);
      ctx!.lineWidth = 1;
      ctx!.strokeStyle = ink(CREAM, 0.28);
      ctx!.stroke();

      if (best >= 0 && best !== lastRead) {
        lastRead = best;
        readRef.current({ n: best + 1, name: c.steps[best].name, note: c.steps[best].note, kind: kinds[best] });
      }
    }

    const loop = (now: number) => {
      if (!running) return;
      raf = requestAnimationFrame(loop);
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
      last = now;
      // The globe sways back and forth so the whole route stays on the side facing the visitor.
      if (!reduced) clock += dt;
      spin = Math.sin(clock * 0.22) * 0.75;
      const k = 1 - Math.exp(-dt * 6);
      tiltX += (targetX - tiltX) * k;
      tiltY += (targetY - tiltY) * k;
      draw(now / 1000);
    };
    const start = () => {
      if (running) return;
      running = true;
      last = 0;
      raf = requestAnimationFrame(loop);
    };
    const stop = () => {
      running = false;
      cancelAnimationFrame(raf);
    };
    const onMove = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      targetY = clamp((e.clientX - (r.left + r.width / 2)) / (r.width * 0.8), -1, 1) * 0.5;
      targetX = clamp((e.clientY - (r.top + r.height / 2)) / (r.height * 0.8), -1, 1) * 0.3;
    };
    const onLeave = () => (targetX = targetY = 0);
    const onMql = () => (reduced = mql.matches);
    host.addEventListener("pointermove", onMove, { passive: true });
    host.addEventListener("pointerleave", onLeave);
    mql.addEventListener("change", onMql);
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);
    const io = new IntersectionObserver((es) => es.forEach((e) => (e.isIntersecting ? start() : stop())), { rootMargin: "120px" });
    io.observe(wrap);
    return () => {
      stop();
      ro.disconnect();
      io.disconnect();
      mql.removeEventListener("change", onMql);
      host.removeEventListener("pointermove", onMove);
      host.removeEventListener("pointerleave", onLeave);
    };
  }, [c, hostRef]);

  const tick = "absolute size-4 border-[#eceae3]/50";
  return (
    <div ref={wrapRef} className="relative aspect-square w-full cursor-crosshair select-none bg-[#090909] shadow-[10px_10px_0_0_#f4d44d]">
      <canvas
        ref={canvasRef}
        role="img"
        aria-label={`A dotted globe with the example run's six steps along one route. Step 6, ${c.steps[5].name}, is red: it failed. Step ${c.cause}, ${c.steps[c.cause - 1].name}, is yellow: it caused the failure.`}
        className="block h-full w-full"
      />
      <span aria-hidden="true" className={`${tick} left-3 top-3 border-l border-t`} />
      <span aria-hidden="true" className={`${tick} right-3 top-3 border-r border-t`} />
      <span aria-hidden="true" className={`${tick} bottom-3 left-3 border-b border-l`} />
      <span aria-hidden="true" className={`${tick} bottom-3 right-3 border-b border-r`} />
      <svg aria-hidden="true" viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="1" className="pointer-events-none absolute left-1/2 top-1/2 size-12 -translate-x-1/2 -translate-y-1/2 text-[#eceae3]/80">
        <rect x="16" y="16" width="16" height="16" strokeDasharray="2 3" />
        <path d="M24 4v10M24 34v10M4 24h10M34 24h10" />
      </svg>
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 font-mono text-[10px] uppercase leading-none tracking-[0.16em] text-[#eceae3]/55">
        <div className="absolute left-6 top-6 flex items-center gap-2">
          <span className="size-1.5 bg-[#f4d44d] motion-safe:animate-pulse" />
          {c.agent} · {c.runId}
        </div>
        <span ref={clockRef} className="absolute right-6 top-6 tabular-nums">--:--:-- UTC</span>
        <div className="absolute bottom-6 left-6">6 steps · example run</div>
        <div className="absolute bottom-6 right-6 text-[#ff4d3d]">failed</div>
      </div>
    </div>
  );
}

const list: Variants = { hidden: {}, visible: { transition: { staggerChildren: 0.09, delayChildren: 0.05 } } };
const item: Variants = { hidden: { opacity: 0, y: 14 }, visible: { opacity: 1, y: 0, transition: { duration: 0.55, ease: [0.22, 1, 0.36, 1] } } };

export function BrokeGlobe() {
  const c = useCase();
  const ref = useRef<HTMLElement>(null);
  const [read, setRead] = useState<Read | null>(null);
  const [copied, setCopied] = useState(false);
  const cause = c.steps[c.cause - 1];
  const line = `FAILED 06 ${c.steps[5].name} · ${c.failShort}  ←  cause 0${c.cause} ${cause.name} · ${c.causeShort}`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(line);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard is not available here; the line stays on screen.
    }
  };
  const tone = read?.kind === "failed" ? "text-[#ff4d3d]" : read?.kind === "cause" ? "bg-[#f4d44d] px-1 text-[#090909]" : "text-[#090909]";

  return (
    <MotionConfig reducedMotion="user">
      <section ref={ref} id="break" aria-labelledby="ed-break-title" className="scroll-mt-16 px-5 py-24 md:px-10 md:py-32">
        <div className="mx-auto grid w-full max-w-[1280px] grid-cols-1 items-center gap-12 lg:grid-cols-12 lg:gap-16">
          <motion.div className="order-2 lg:order-1 lg:col-span-6" variants={list} initial="hidden" whileInView="visible" viewport={{ once: true, amount: 0.3 }}>
            <motion.h2 variants={item} id="ed-break-title" className="font-pixel text-[clamp(2.6rem,5vw,4.75rem)] leading-[0.9] tracking-[-0.06em] text-balance text-[#090909]">
              It failed at step 6. <span className="text-[#090909]/40">{c.brokeLead ?? "It broke at"} {c.brokeAt}</span>
            </motion.h2>
            <motion.p variants={item} className="mt-6 max-w-xl text-lg leading-8 text-[#090909]/75">
              The error shows up at the end, but the cause is often earlier. Uncoil marks the first step that failed and tells you what went wrong in plain words.
            </motion.p>
            <motion.div variants={item} className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
              <Link href="/demo/project/tracing" className="inline-flex min-h-12 items-center justify-center gap-2 border-2 border-[#090909] bg-[#f4d44d] px-6 text-[15px] text-[#090909] shadow-[5px_5px_0_0_#090909] transition-transform duration-200 hover:-translate-x-0.5 hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#090909]">
                Open a failed run <ArrowRight aria-hidden="true" className="size-4" />
              </Link>
              <Link href="/docs" className="inline-flex min-h-12 items-center justify-center gap-2 border-2 border-[#090909] px-6 text-[15px] text-[#090909] transition-colors hover:bg-[#090909] hover:text-[#eceae3] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#090909]">
                <BookOpen aria-hidden="true" className="size-4" /> Read the docs
              </Link>
            </motion.div>
            <motion.div variants={item} className="mt-8 flex w-full max-w-xl items-start gap-3 border-2 border-[#090909] bg-[#eceae3] py-2.5 pl-3.5 pr-2 font-mono text-[12.5px] leading-relaxed">
              <code className="min-w-0 flex-1 break-words">
                <span className="font-semibold text-[#ff4d3d]">FAILED </span>
                <span className="text-[#090909]/85">06 {c.steps[5].name} · {c.failShort}</span>
                <span className="text-[#090909]/45"> ← cause </span>
                <span className="bg-[#f4d44d] px-1 text-[#090909]">0{c.cause} {cause.name} · {c.causeShort}</span>
              </code>
              <button type="button" onClick={copy} aria-label={copied ? "Copied" : "Copy the failure line"} className="shrink-0 p-1.5 text-[#090909]/60 transition-colors hover:bg-[#090909]/5 hover:text-[#090909] focus-visible:outline-2 focus-visible:outline-[#090909]">
                {copied ? <Check aria-hidden="true" className="size-3.5" /> : <Copy aria-hidden="true" className="size-3.5" />}
              </button>
            </motion.div>
            <motion.p variants={item} aria-live="off" className="mt-6 min-h-5 font-mono text-xs uppercase tracking-[0.12em] text-[#090909]/55">
              Under the reticle: {read ? <span className={tone}>step 0{read.n} · {read.name} · {read.note}</span> : "…"}
            </motion.p>
          </motion.div>
          <motion.div className="order-1 lg:order-2 lg:col-span-6" initial={{ opacity: 0, scale: 0.97 }} whileInView={{ opacity: 1, scale: 1 }} viewport={{ once: true }} transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}>
            <div className="mx-auto w-full max-w-[380px] sm:max-w-[460px] lg:max-w-[580px]">
              <Globe c={c} hostRef={ref} onRead={setRead} />
            </div>
          </motion.div>
        </div>
      </section>
    </MotionConfig>
  );
}
