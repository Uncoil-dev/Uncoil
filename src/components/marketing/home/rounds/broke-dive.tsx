"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { motion, useMotionValueEvent, useScroll, useTransform, type MotionValue } from "framer-motion";
import { ease, easeInOut, hash, segment } from "../math";
import { useCalm } from "../use-calm";

// Three scroll-driven takes on one promise: which step of a failed run broke, and why.
// Each one pins for a few screens and plays as the visitor scrolls. Every picture is the real
// trace of run run_dd4a324f4c8d in the demo project (2000 x 958).

const SRC = "/images/product-screens/trace-2.webp";
const ALT = "The real trace view of a failed order-status run, opened on step 4, lookup_order, with its ValidationError and input.";
const RATIO = 958 / 2000;
const PIXEL = "font-pixel tracking-[-0.07em]";

/** Where things sit on the trace picture, as fractions of its width and height. */
const ROW4 = { x: 0.005, y: 0.648, w: 0.525, h: 0.084 };
const PANEL = { x: 0.548, y: 0.385, w: 0.43, h: 0.48 };
const ROWS = [
  { y: 0.44, name: "order-status", note: "The run starts" },
  { y: 0.52, name: "gpt-4.1-mini", note: "491 ms, fine" },
  { y: 0.6, name: "get_customer", note: "125 ms, fine" },
  { y: 0.69, name: "lookup_order", note: "ValidationError" },
];

function usePinned(len: string) {
  const ref = useRef<HTMLElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start start", "end end"] });
  return { ref, p: scrollYProgress, len };
}

/* ------------------------------------------------------------------------------------------ */
/* 7 · Dust: the trace breaks into pixels and blows away. Step 4 and its error stay put.       */
/* ------------------------------------------------------------------------------------------ */

function Dust() {
  const { ref, p } = usePinned("300vh");
  const calm = useCalm();
  const canvas = useRef<HTMLCanvasElement>(null);
  const draw = useRef<(t: number) => void>(() => {});
  const [late, setLate] = useState(false);

  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const img = new window.Image();
    img.src = SRC;
    let cells: { x: number; y: number; c: string; keep: boolean }[] = [];
    let box = { x: 0, y: 0, w: 0, h: 0 };
    let W = 0;
    let H = 0;
    const CELL = 7;

    const setup = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      W = c.clientWidth;
      H = c.clientHeight;
      c.width = W * dpr;
      c.height = H * dpr;
      c.getContext("2d")!.setTransform(dpr, 0, 0, dpr, 0, 0);
      const w = Math.min(1180, W - 48);
      box = { x: (W - w) / 2, y: Math.max(H * 0.3, H - w * RATIO - 40), w, h: w * RATIO };
      const cols = Math.round(box.w / CELL);
      const rows = Math.round(box.h / CELL);
      const off = document.createElement("canvas");
      off.width = cols;
      off.height = rows;
      const o = off.getContext("2d", { willReadFrequently: true })!;
      o.drawImage(img, 0, 0, cols, rows);
      const data = o.getImageData(0, 0, cols, rows).data;
      const inside = (r: typeof ROW4, fx: number, fy: number) => fx >= r.x && fx <= r.x + r.w && fy >= r.y && fy <= r.y + r.h;
      cells = [];
      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
          const i = (y * cols + x) * 4;
          const fx = (x + 0.5) / cols;
          const fy = (y + 0.5) / rows;
          cells.push({ x, y, c: `rgb(${data[i]},${data[i + 1]},${data[i + 2]})`, keep: inside(ROW4, fx, fy) || inside(PANEL, fx, fy) });
        }
      }
    };

    draw.current = (t: number) => {
      const g = c.getContext("2d");
      if (!g || !cells.length) return;
      g.clearRect(0, 0, W, H);
      const blow = segment(t, 0.12, 0.8);
      if (blow <= 0) {
        g.drawImage(img, box.x, box.y, box.w, box.h);
        return;
      }
      const cw = box.w / Math.round(box.w / CELL);
      for (let i = 0; i < cells.length; i++) {
        const k = cells[i];
        if (k.keep) continue;
        const h1 = hash(i, 3);
        const local = ease(segment(blow, h1 * 0.55, h1 * 0.55 + 0.45));
        const px = box.x + k.x * cw + (hash(i, 7) - 0.25) * W * 0.7 * local;
        const py = box.y + k.y * cw - (0.25 + hash(i, 11)) * H * 0.9 * local;
        const s = cw * (1 - 0.45 * local);
        g.globalAlpha = 1 - 0.8 * local;
        g.fillStyle = local > 0.5 ? "#090909" : k.c;
        g.fillRect(Math.round(px), Math.round(py), Math.ceil(s), Math.ceil(s));
      }
      g.globalAlpha = 1;
      for (const r of [ROW4, PANEL]) g.drawImage(img, r.x * 2000, r.y * 958, r.w * 2000, r.h * 958, box.x + r.x * box.w, box.y + r.y * box.h, r.w * box.w, r.h * box.h);
      const ring = segment(t, 0.7, 0.85);
      if (ring > 0) {
        g.strokeStyle = "#f4d44d";
        g.lineWidth = 2;
        g.globalAlpha = ring;
        g.strokeRect(box.x + ROW4.x * box.w - 4, box.y + ROW4.y * box.h - 4, ROW4.w * box.w + 8, ROW4.h * box.h + 8);
        g.globalAlpha = 1;
      }
    };

    const go = () => {
      setup();
      draw.current(calm ? 1 : p.get());
    };
    img.onload = go;
    window.addEventListener("resize", go);
    return () => window.removeEventListener("resize", go);
  }, [calm, p]);

  useMotionValueEvent(p, "change", (v) => {
    if (calm) return;
    draw.current(v);
    setLate(v > 0.55);
  });

  const end = calm || late;
  return (
    <section ref={ref} className="relative h-[300vh] bg-[#eceae3]">
      <div className="sticky top-0 h-screen overflow-hidden">
        <canvas ref={canvas} role="img" aria-label={ALT} className="absolute inset-0 h-full w-full" />
        <div className="relative mx-auto flex w-full max-w-[1280px] items-start justify-between gap-10 px-5 pt-[9vh] md:px-10">
          <h2 className={`${PIXEL} text-[clamp(3rem,7vw,7rem)] leading-[0.86]`}>
            <span className={`block transition-opacity duration-500 ${end ? "opacity-25" : ""}`}>Five steps ran.</span>
            <span className={`block transition-opacity duration-500 ${end ? "" : "opacity-0"}`}>One broke.</span>
          </h2>
          <p className={`max-w-[34ch] pt-3 text-lg leading-8 transition-opacity duration-700 ${end ? "" : "opacity-0"}`}>
            Uncoil clears away the steps that finished and keeps the one that failed: lookup_order, its error, and the order id it was handed.
          </p>
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* 8 · Loupe: the run printed pale on the page; a square lens walks the steps and stops on 4.  */
/* ------------------------------------------------------------------------------------------ */

function Lens({ p, img }: { p: MotionValue<number>; img: { left: number; top: number; w: number } }) {
  const at = (v: number) => {
    const walk = segment(v, 0.05, 0.55) * 3;
    const i = Math.min(3, Math.floor(walk));
    const f = easeInOut(Math.min(1, (walk - i) * 1.6));
    const y = i >= 3 ? ROWS[3].y : ROWS[i].y + (ROWS[i + 1].y - ROWS[i].y) * f;
    const go = easeInOut(segment(v, 0.62, 0.82));
    // While walking: a square lens, 1.8x. At the end it settles exactly over the error panel at 1x.
    const cx = PANEL.x + PANEL.w / 2;
    const cy = PANEL.y + PANEL.h / 2;
    return {
      fx: 0.085 + (cx - 0.085) * go,
      fy: y + (cy - y) * go,
      w: 300 + (PANEL.w * img.w - 300) * go,
      h: 300 + (PANEL.h * img.w * RATIO - 300) * go,
      z: 1.8 - 0.8 * go,
    };
  };
  const left = useTransform(p, (v) => { const a = at(v); return img.left + a.fx * img.w - a.w / 2; });
  const top = useTransform(p, (v) => { const a = at(v); return img.top + a.fy * img.w * RATIO - a.h / 2; });
  const width = useTransform(p, (v) => at(v).w);
  const height = useTransform(p, (v) => at(v).h);
  const inner = useTransform(p, (v) => img.w * at(v).z);
  const ix = useTransform(p, (v) => { const a = at(v); return a.w / 2 - a.fx * img.w * a.z; });
  const iy = useTransform(p, (v) => { const a = at(v); return a.h / 2 - a.fy * img.w * RATIO * a.z; });
  return (
    <motion.div aria-hidden="true" className="absolute overflow-hidden border-2 border-[#090909] bg-[#0d0d0d] shadow-[0_30px_60px_-20px_rgba(9,9,9,0.55)]" style={{ left, top, width, height }}>
      <motion.div className="absolute" style={{ x: ix, y: iy, width: inner }}>
        <Image src={SRC} alt="" width={2000} height={958} sizes="2400px" className="h-auto w-full max-w-none" />
      </motion.div>
    </motion.div>
  );
}

function Loupe() {
  const { ref, p } = usePinned("340vh");
  const stage = useRef<HTMLDivElement>(null);
  const [img, setImg] = useState({ left: 0, top: 0, w: 1400 });
  const [step, setStep] = useState(0);
  const [why, setWhy] = useState(false);

  useEffect(() => {
    const fit = () => {
      const s = stage.current;
      if (!s) return;
      const W = s.clientWidth;
      const H = s.clientHeight;
      const w = Math.max(900, W * 0.72);
      setImg({ left: W * 0.27, top: (H - w * RATIO) / 2, w });
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);
  useMotionValueEvent(p, "change", (v) => {
    setStep(Math.min(3, Math.floor(segment(v, 0.05, 0.56) * 3.999)));
    setWhy(v > 0.7);
  });

  const r = ROWS[step];
  return (
    <section ref={ref} className="relative h-[340vh] bg-[#f1efe9]">
      <div ref={stage} className="sticky top-0 h-screen overflow-hidden">
        <div aria-hidden="true" className="absolute" style={{ left: img.left, top: img.top, width: img.w }}>
          <Image src={SRC} alt="" width={2000} height={958} sizes="2000px" className="h-auto w-full opacity-[0.22] grayscale invert" />
        </div>
        <Lens p={p} img={img} />
        <div className="relative flex h-full w-[30%] min-w-[300px] flex-col justify-center gap-8 pl-[max(1.25rem,calc((100vw-1280px)/2))] pr-6">
          <p className={`${PIXEL} text-[clamp(4rem,9vw,9rem)] leading-[0.8]`}>
            Step <span className={step === 3 ? "underline decoration-[#f4d44d] decoration-[0.12em] underline-offset-[0.12em]" : ""}>{step + 1}</span>
          </p>
          <div className="border-t-2 border-[#090909] pt-4">
            <p className="text-2xl font-medium">{r.name}</p>
            <p className="mt-1 text-lg text-black/70">{r.note}</p>
          </div>
          <p className={`max-w-[30ch] text-lg leading-8 transition-opacity duration-700 ${why ? "" : "opacity-0"}`}>
            Why: the model passed order ORD-69446, which belongs to another customer. The error and the input sit on the same screen.
          </p>
          <h2 className="sr-only">Which step broke, and why</h2>
          <p className="sr-only">{ALT}</p>
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* 9 · Through the 4: a giant numeral cut from the trace; scrolling flies through it.          */
/* ------------------------------------------------------------------------------------------ */

function Through() {
  const { ref, p } = usePinned("300vh");
  const scale = useTransform(p, [0, 0.12, 0.62], [1, 1, 26], { ease: (t) => t * t * t });
  const words = useTransform(p, [0.1, 0.3], [1, 0]);
  const reveal = useTransform(p, [0.56, 0.62], [0, 1]);
  const caption = useTransform(p, [0.66, 0.8], [0, 1]);
  return (
    <section ref={ref} className="relative h-[300vh] bg-[#f4f2ec]">
      <div className="sticky top-0 h-screen overflow-hidden">
        <motion.div style={{ opacity: words }} className="absolute inset-y-0 left-[max(1.25rem,calc((100vw-1280px)/2))] z-10 flex flex-col justify-center">
          <h2 className={`${PIXEL} text-[clamp(3rem,7vw,7rem)] leading-[0.86]`}>Which step<br />broke?</h2>
          <p className="mt-6 max-w-[30ch] text-lg leading-8">Keep scrolling. The answer is inside the number.</p>
        </motion.div>
        <motion.p
          aria-hidden="true"
          style={{ scale, backgroundImage: `url(${SRC})`, transformOrigin: "72% 88%" }}
          className={`absolute right-[4vw] top-1/2 -translate-y-1/2 select-none bg-[length:220%_auto] bg-[position:62%_55%] bg-clip-text font-pixel text-[96vh] leading-[0.8] text-transparent`}
        >
          4
        </motion.p>
        <motion.div style={{ opacity: reveal }} className="absolute inset-0 bg-[#090909]">
          <Image src={SRC} alt={ALT} width={2000} height={958} sizes="100vw" className="absolute left-1/2 top-1/2 h-auto w-[min(1500px,94vw)] -translate-x-1/2 -translate-y-1/2" />
          <motion.div style={{ opacity: caption }} className="absolute inset-x-0 bottom-0 bg-[#eceae3] px-[max(1.25rem,calc((100vw-1280px)/2))] py-6">
            <p className="flex flex-wrap items-baseline gap-x-8 gap-y-2">
              <span className={`${PIXEL} text-4xl`}>Step 4 broke.</span>
              <span className="text-lg">lookup_order got an order id that belongs to another customer.</span>
            </p>
          </motion.div>
        </motion.div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Quiet: the whole run, dimmed; only step 4 and its error panel are left in full colour.      */
/* ------------------------------------------------------------------------------------------ */

function Window({ r, label }: { r: typeof ROW4; label: string }) {
  return (
    <div
      role="img"
      aria-label={label}
      className="absolute outline outline-2 outline-offset-0 outline-[#090909]"
      style={{
        left: `${r.x * 100}%`,
        top: `${r.y * 100}%`,
        width: `${r.w * 100}%`,
        height: `${r.h * 100}%`,
        backgroundImage: `url(${SRC})`,
        backgroundSize: `${100 / r.w}% auto`,
        backgroundPosition: `${(r.x / (1 - r.w)) * 100}% ${(r.y / (1 - r.h)) * 100}%`,
      }}
    />
  );
}

export function BrokeQuiet() {
  return (
    <section className="px-5 py-20 text-[#090909] md:px-10 md:py-28">
      <div className="mx-auto grid w-full max-w-[1280px] items-end gap-10 lg:grid-cols-12">
        <h2 className={`${PIXEL} text-[clamp(3rem,6vw,6rem)] leading-[0.86] lg:col-span-7`}>Five steps ran. Here is the one that broke.</h2>
        <p className="max-w-[40ch] text-lg leading-8 lg:col-span-5 lg:pb-2">
          A failed run opens on the step that broke. Here that is lookup_order: it was handed order ORD-69446, which belongs to another customer, and said so.
        </p>
        <motion.figure initial={{ opacity: 0, y: 24 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: "-80px" }} transition={{ duration: 0.8, ease: [0.23, 1, 0.32, 1] }} className="relative mt-6 lg:col-span-12">
          <div className="relative">
            <Image src={SRC} alt={ALT} width={2000} height={958} sizes="(min-width: 1280px) 1200px, 100vw" className="block h-auto w-full opacity-30 grayscale" />
            <Window r={ROW4} label="Step 4, lookup_order, marked failed with a ValidationError." />
            <Window r={PANEL} label="The ValidationError and the input that caused it." />
          </div>
          <figcaption className="mt-5 flex flex-wrap justify-between gap-4 text-base text-black/70">
            <span>Left: the step that broke. Right: what it said, and what it was given.</span>
            <span>The real trace, demo project</span>
          </figcaption>
        </motion.figure>
      </div>
    </section>
  );
}

export function BrokeDive({ v = 7 }: { v?: 7 | 8 | 9 }) {
  return v === 7 ? <Dust /> : v === 8 ? <Loupe /> : <Through />;
}
