"use client";

import { useEffect, useRef } from "react";
import { motion } from "framer-motion";
import { dissolveCells } from "@/components/brand/uncoil-mark";
import { useCalm } from "./use-calm";
import { useCase } from "./case-state";
import { Actions, TITLE } from "./hero-options";
import { EASE } from "./ui";

// A quiet, premium hero: one shape lit from behind, and the product underneath. The Dissolve
// mark stands dark in front of a soft yellow light that leans toward the pointer; dust drifts
// off its dithered tail. Below the fold line the trace view rises into place: the failed step
// in red, the step that caused it in yellow, and nothing else coloured.

const MARK = dissolveCells();

function GlowMark({ anchor }: { anchor: React.RefObject<HTMLDivElement | null> }) {
  const calm = useCalm();
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const host = canvas?.parentElement;
    const spot = anchor.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !host || !spot || !ctx) return;
    let w = 0;
    let h = 0;
    let box = { x: 0, y: 0, w: 0, h: 0 };
    let raf = 0;
    let aim = { x: 0.5, y: 0.45 };
    const light = { x: 0.5, y: 0.45 };
    const dust: { x: number; y: number; vx: number; vy: number; life: number }[] = [];
    const tails = MARK.filter(([x], i) => i % 3 === 0 && x < 40);
    const start = performance.now();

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
      const a = spot.getBoundingClientRect();
      box = { x: a.left - b.left, y: a.top - b.top, w: a.width, h: a.height };
    };

    const frame = (now: number) => {
      const t = (now - start) / 1000;
      const k = Math.max(3, Math.floor(Math.min(box.w / 56, box.h / 44)));
      const mw = 50 * k;
      const mh = 38 * k;
      const ox = Math.round(box.x + (box.w - mw) / 2);
      const oy = Math.round(box.y + (box.h - mh) / 2);
      light.x += (aim.x - light.x) * 0.04;
      light.y += (aim.y - light.y) * 0.04;
      ctx.clearRect(0, 0, w, h);

      // The light behind the mark: a warm core that breathes slowly.
      const lx = ox + mw * light.x;
      const ly = oy + mh * light.y;
      const r = mw * (1.15 + Math.sin(t * 0.8) * 0.06);
      const g = ctx.createRadialGradient(lx, ly, 0, lx, ly, r);
      g.addColorStop(0, "rgba(255,244,181,0.95)");
      g.addColorStop(0.18, "rgba(244,212,77,0.55)");
      g.addColorStop(0.5, "rgba(244,212,77,0.12)");
      g.addColorStop(1, "rgba(244,212,77,0)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);

      // Dust lifts off the dithered tail and drifts left into the dark.
      if (!calm && dust.length < 90 && Math.random() < 0.5) {
        const [cx, cy] = tails[Math.floor(Math.random() * tails.length)];
        dust.push({ x: ox + cx * k, y: oy + cy * k, vx: -0.25 - Math.random() * 0.5, vy: -0.15 + Math.random() * 0.2, life: 1 });
      }
      for (let i = dust.length - 1; i >= 0; i--) {
        const d = dust[i];
        d.x += d.vx;
        d.y += d.vy;
        d.life -= 0.006;
        if (d.life <= 0) {
          dust.splice(i, 1);
          continue;
        }
        ctx.fillStyle = `rgba(236,234,227,${d.life * 0.55})`;
        ctx.fillRect(Math.round(d.x), Math.round(d.y), k - 1, k - 1);
      }

      // The mark itself, dark against the light, with a thin lit edge on the side facing it.
      ctx.fillStyle = "#090909";
      for (const [x, y] of MARK) ctx.fillRect(ox + x * k, oy + y * k, k, k);
      ctx.fillStyle = "rgba(255,244,181,0.5)";
      for (const [x, y] of MARK) if (y === 0 || y === 14 || y === 28) ctx.fillRect(ox + x * k, oy + y * k, k, 1);

      if (!calm) raf = requestAnimationFrame(frame);
    };

    const onMove = (e: PointerEvent) => {
      const b = host.getBoundingClientRect();
      // The light leans a little toward the pointer, never far from behind the mark.
      const nx = Math.min(1, Math.max(0, (e.clientX - b.left) / b.width));
      const ny = Math.min(1, Math.max(0, (e.clientY - b.top) / b.height));
      aim = { x: 0.3 + nx * 0.4, y: 0.3 + ny * 0.3 };
    };
    size();
    const ro = new ResizeObserver(size);
    ro.observe(host);
    window.addEventListener("pointermove", onMove);
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener("pointermove", onMove);
    };
  }, [calm, anchor]);

  return <canvas ref={ref} className="pointer-events-none absolute inset-0 -z-10" aria-hidden="true" />;
}

const BARS = [[0, 100], [2, 9], [11, 4], [16, 7], [24, 66], [91, 9]] as const;

function TracePanel() {
  const story = useCase();
  const cause = story.cause === 6 ? 4 : story.cause;
  return (
    <figure className="border-2 border-[#eceae3]/25 bg-[#0e0e0d] font-mono text-[12px] shadow-[0_-30px_120px_-40px_rgba(244,212,77,0.35)]" aria-label={`Example trace: ${story.agent} failed; Uncoil marked the step that caused it`}>
      <div className="flex items-center justify-between gap-4 border-b-2 border-[#eceae3]/15 px-5 py-3 text-[11px] uppercase tracking-[0.14em] text-[#eceae3]/70">
        <span>{story.agent} · {story.runId}</span>
        <span className="flex items-center gap-2 text-[#f4d44d]"><span className="size-2 bg-[#f4d44d]" />Cause found</span>
      </div>
      <ol className="py-2">
        {story.steps.map((s, i) => {
          const failed = i === 5;
          const isCause = i === cause - 1;
          const [x, bw] = BARS[i];
          return (
            <li key={i} className={`grid h-10 grid-cols-[minmax(0,13rem)_minmax(0,1fr)] items-center gap-6 px-5 md:grid-cols-[minmax(0,13rem)_minmax(0,14rem)_minmax(0,1fr)] ${isCause ? "bg-[#f4d44d] text-black" : ""}`}>
              <span className={`truncate ${failed ? "text-[#ff4d3d]" : isCause ? "" : "text-[#eceae3]/85"}`}>{s.name}</span>
              <span className={`hidden truncate md:block ${failed ? "text-[#ff4d3d]" : isCause ? "text-black/70" : "text-[#eceae3]/45"}`}>
                {isCause ? `${story.causeShort} · the cause` : failed ? story.failShort : s.note}
              </span>
              <span className="relative h-2.5">
                <span className={`absolute inset-y-0 ${failed ? "bg-[#ff4d3d]" : isCause ? "bg-black" : "bg-[#eceae3]/35"}`} style={{ left: `${x}%`, width: `${bw}%` }} />
              </span>
            </li>
          );
        })}
      </ol>
    </figure>
  );
}

export function HeroGlow() {
  const calm = useCalm();
  const spot = useRef<HTMLDivElement>(null);
  const rise = (d: number) => (calm ? {} : { initial: { opacity: 0, y: 16 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.9, delay: d, ease: EASE } });

  return (
    <section className="relative isolate overflow-hidden bg-[#090909] text-[#eceae3]" aria-labelledby="hero-title">
      <GlowMark anchor={spot} />
      <div className="mx-auto grid w-full max-w-[1360px] items-center gap-8 px-5 pt-16 md:px-10 lg:min-h-[min(52svh,34rem)] lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)_minmax(0,0.6fr)] lg:pt-4">
        <motion.div {...rise(0.1)}>
          <h1 id="hero-title" className={`${TITLE} max-w-[9ch] text-[clamp(3rem,min(6.4vw,12svh),6.5rem)]`}>See the step that broke.</h1>
          <Actions />
        </motion.div>
        <div className="relative order-first h-[clamp(16rem,40svh,26rem)] lg:order-none lg:h-[min(46svh,26rem)]" ref={spot} />
        <motion.ul {...rise(0.35)} className="space-y-3 text-base leading-7 text-[#eceae3]/80 md:text-lg">
          <li className="flex items-center gap-3"><span className="size-2 shrink-0 bg-[#eceae3]" />Every step your agent takes</li>
          <li className="flex items-center gap-3"><span className="size-2 shrink-0 bg-[#ff4d3d]" />The one that failed</li>
          <li className="flex items-center gap-3"><span className="size-2 shrink-0 bg-[#f4d44d]" />The step that caused it</li>
        </motion.ul>
      </div>

      <div className="relative mx-auto mt-2 w-full max-w-[1200px] px-5 [perspective:1600px] md:px-10">
        <motion.div
          initial={calm ? false : { opacity: 0, y: 80, rotateX: 18 }}
          animate={{ opacity: 1, y: 0, rotateX: 8 }}
          transition={{ duration: 1.4, delay: 0.5, ease: EASE }}
          style={{ transformOrigin: "50% 0%" }}
          className="[mask-image:linear-gradient(to_bottom,black_82%,transparent)]"
        >
          <TracePanel />
        </motion.div>
      </div>
    </section>
  );
}
