"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { motion } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { useCalm } from "../use-calm";
import { Corners, DASHES, EASE, NOTES, Pixels } from "./broke-simple";

// Five different layouts for one section: which step of a failed run broke, and why.
// Same heading, same sentence, same real trace picture (2000 x 958) in each.

const SRC = "/images/product-screens/trace-2.webp";
const ALT = "The trace view of a failed order-status run, opened on step 4, lookup_order, with its ValidationError and the input that caused it.";
const HEAD = "See which step broke, and why.";
const TEXT = "When an agent run fails, Uncoil opens it on the step that broke, with the error and the input that caused it.";
const H2 = "font-pixel leading-[0.88] tracking-[-0.06em] text-balance";
const WRAP = "mx-auto w-full max-w-[1280px] px-5 md:px-10";
const seen = { viewport: { once: true, margin: "-80px" } } as const;
const rise = (delay = 0) => ({ initial: { opacity: 0, y: 24 }, whileInView: { opacity: 1, y: 0 }, ...seen, transition: { duration: 0.7, ease: EASE, delay } });

/** Parts of the trace picture, as fractions of its width and height. */
const TREE = { x: 0, y: 0.41, w: 0.535, h: 0.4 };
const ERR = { x: 0.54, y: 0.355, w: 0.455, h: 0.29 };
const INPUT = { x: 0.54, y: 0.645, w: 0.455, h: 0.235 };
const PARTS = [TREE, ERR, INPUT];

/** One part of the real picture, filling its box. */
function Crop({ r, label, className = "" }: { r: typeof TREE; label: string; className?: string }) {
  return (
    <div
      role="img"
      aria-label={label}
      className={`bg-[#0d0d0d] bg-no-repeat ${className}`}
      style={{
        aspectRatio: `${r.w * 2000} / ${r.h * 958}`,
        backgroundImage: `url(${SRC})`,
        backgroundSize: `${100 / r.w}% auto`,
        backgroundPosition: `${(r.x / (1 - r.w)) * 100}% ${(r.y / (1 - r.h)) * 100}%`,
      }}
    />
  );
}

function Demo({ on = "cream", className = "" }: { on?: "cream" | "ink"; className?: string }) {
  const look = on === "ink" ? "bg-[#f4d44d] text-[#090909] shadow-[5px_5px_0_0_#eceae3]" : "bg-[#090909] text-[#eceae3] shadow-[5px_5px_0_0_#f4d44d]";
  return (
    <Link href="/demo/project" className={`inline-flex min-h-12 items-center gap-2 px-6 text-[15px] transition-transform duration-200 hover:-translate-x-0.5 hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-current ${look} ${className}`}>
      Open the demo <ArrowRight aria-hidden="true" className="size-4" />
    </Link>
  );
}

/** Where each note sits on the trace picture, in percent of the picture. */
const SPOTS = [
  { left: 0, top: 64.5, width: 53, height: 9 },
  { left: 54.5, top: 38, width: 44, height: 24.5 },
  { left: 54.5, top: 65, width: 44, height: 22 },
];

/** 1 · Night panel: one big dark panel holds the heading; the trace hangs out of its bottom edge. */
export function Night() {
  const [on, setOn] = useState(0);
  const [held, setHeld] = useState(false);
  const calm = useCalm();

  // The notes take turns; each one moves the yellow frame to its part of the trace.
  useEffect(() => {
    if (held || calm) return;
    const t = setInterval(() => setOn((i) => (i + 1) % NOTES.length), 3200);
    return () => clearInterval(t);
  }, [held, calm]);

  const spot = SPOTS[on];
  return (
    <section id="trace" className="relative scroll-mt-16 px-5 py-24 md:px-10 md:py-32">
      <span id="logs" aria-hidden="true" className="absolute top-0 scroll-mt-16" />
      <div className="relative mx-auto w-full max-w-[1360px] bg-[#090909] px-6 pt-16 text-[#eceae3] md:px-16 md:pt-24">
        <span aria-hidden="true" className="absolute inset-0" style={DASHES} />
        <Corners />
        <div className="relative grid items-end gap-8 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
          <h2 className={`${H2} text-[clamp(3rem,6.4vw,6.5rem)]`}>{HEAD}</h2>
          <div className="lg:pb-3">
            <p className="max-w-[40ch] text-lg leading-8 text-[#eceae3]/80">{TEXT}</p>
            <Demo on="ink" className="mt-6" />
          </div>
        </div>
        <motion.div {...rise(0.1)} data-board className="relative mt-14 translate-y-16 shadow-[10px_10px_0_0_#f4d44d] md:mt-20">
          <div className="relative overflow-hidden border border-[#eceae3]/25">
            <Image src={SRC} alt={ALT} width={2000} height={958} sizes="(min-width: 1360px) 1230px, 100vw" className="block h-auto w-full" />
            <motion.span
              aria-hidden="true"
              initial={false}
              animate={{ left: `${spot.left}%`, top: `${spot.top}%`, width: `${spot.width}%`, height: `${spot.height}%` }}
              transition={{ duration: 0.6, ease: EASE }}
              className="absolute border-2 border-[#f4d44d] shadow-[0_0_0_9999px_rgba(9,9,9,0.5)]"
            />
          </div>
        </motion.div>
      </div>
      <ol className={`${WRAP} mt-32 grid text-[#090909] md:grid-cols-3`} onMouseLeave={() => setHeld(false)}>
        {NOTES.map((n, i) => (
          <li key={n.title}>
            <button
              type="button"
              aria-pressed={on === i}
              onMouseEnter={() => { setOn(i); setHeld(true); }}
              onFocus={() => { setOn(i); setHeld(true); }}
              onClick={() => { setOn(i); setHeld(true); }}
              className={`relative grid h-full w-full grid-cols-[2.25rem_1fr] gap-x-3 border-t-2 px-1 pb-2 pt-5 text-left transition-[opacity,border-color] duration-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] md:pr-8 ${on === i ? "border-[#090909]" : "border-[#090909]/15 opacity-50"}`}
            >
              <Pixels icon={n.icon} />
              <span>
                <span className="block text-lg font-medium">{n.title}</span>
                <span className="mt-0.5 block text-black/70">{n.text}</span>
              </span>
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** 2 · Ruled boxes: the section as a grid of boxes, one per part of the answer, one yellow. */
function Boxes() {
  const cell = "border-2 border-[#090909] p-6 md:p-8";
  return (
    <section className="bg-[#eceae3] px-5 py-24 text-[#090909] md:px-10 md:py-32">
      <div className="mx-auto grid w-full max-w-[1280px] lg:grid-cols-12">
        <div className={`${cell} lg:col-span-7 lg:row-span-2 lg:-mr-0.5`}>
          <h2 className={`${H2} max-w-[11ch] text-[clamp(3rem,6vw,6rem)]`}>{HEAD}</h2>
          <p className="mt-6 max-w-[42ch] text-lg leading-8 text-black/75">{TEXT}</p>
          <motion.div {...rise(0.1)} className="mt-10">
            <p className="flex items-center gap-3 font-medium"><Pixels icon={NOTES[0].icon} /> {NOTES[0].title}</p>
            <Crop r={TREE} label="The step tree: lookup_order, step 4 of 5, marked failed." className="mt-4 w-full border border-[#090909]" />
          </motion.div>
        </div>
        <motion.div {...rise(0.2)} className={`${cell} -mt-0.5 bg-[#090909] text-[#eceae3] lg:col-span-5 lg:mt-0`}>
          <p className="flex items-center gap-3 font-medium"><span className="bg-[#eceae3] p-0.5"><Pixels icon={NOTES[1].icon} /></span> {NOTES[1].title}</p>
          <Crop r={ERR} label="The ValidationError on lookup_order." className="mt-4 w-full border border-[#eceae3]/25" />
        </motion.div>
        <motion.div {...rise(0.3)} className={`${cell} -mt-0.5 lg:col-span-5`}>
          <p className="flex items-center gap-3 font-medium"><Pixels icon={NOTES[2].icon} /> {NOTES[2].title}</p>
          <Crop r={INPUT} label="The input passed to lookup_order." className="mt-4 w-full border border-[#090909]" />
        </motion.div>
        <div className={`${cell} -mt-0.5 flex flex-wrap items-center justify-between gap-6 bg-[#f4d44d] lg:col-span-12`}>
          <p className="max-w-[46ch] text-xl leading-8">The order id belonged to another customer. One screen, and you know what to fix.</p>
          <Demo />
        </div>
      </div>
    </section>
  );
}

/** 3 · Triptych: three tall cuts of the trace side by side, stepped down the page. */
function Triptych() {
  const drop = ["lg:mt-0", "lg:mt-16", "lg:mt-32"];
  return (
    <section className="py-24 text-[#090909] md:py-32" style={{ backgroundImage: "repeating-linear-gradient(135deg, rgba(9,9,9,0.035) 0 1px, transparent 1px 9px)", backgroundColor: "#eae8e0" }}>
      <div className={WRAP}>
        <div className="grid items-end gap-8 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
          <h2 className={`${H2} max-w-[12ch] text-[clamp(3rem,6vw,6rem)]`}>{HEAD}</h2>
          <div className="lg:pb-3">
            <p className="max-w-[40ch] text-lg leading-8 text-black/75">{TEXT}</p>
            <Demo className="mt-6" />
          </div>
        </div>
        <ol className="mt-16 grid gap-8 lg:grid-cols-3">
          {NOTES.map((n, i) => (
            <motion.li key={n.title} {...rise(i * 0.15)} className={drop[i]}>
              <div className="bg-[#090909] p-3 shadow-[8px_8px_0_0_#090909]">
                <Crop r={PARTS[i]} label={n.text} className="w-full" />
              </div>
              <div className="mt-6 grid grid-cols-[2.25rem_1fr] gap-x-3">
                <Pixels icon={n.icon} />
                <div>
                  <p className="font-medium">{n.title}</p>
                  <p className="mt-0.5 text-black/70">{n.text}</p>
                </div>
              </div>
            </motion.li>
          ))}
        </ol>
      </div>
    </section>
  );
}

/** 4 · Stack: three windows laid over each other: the whole run, then the step, then the error. */
function Stack() {
  return (
    <section className="overflow-x-clip bg-[#f1efe9] py-24 text-[#090909] md:py-32">
      <div className={`${WRAP} grid items-center gap-16 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]`}>
        <div className="relative pb-[26%] lg:-ml-[max(0px,calc((100vw-1280px)/4))]">
          <motion.div {...rise(0)} className="w-[86%] border border-[#090909] bg-[#090909] opacity-60">
            <Image src={SRC} alt={ALT} width={2000} height={958} sizes="(min-width: 1024px) 55vw, 90vw" className="h-auto w-full" />
          </motion.div>
          <motion.div {...rise(0.25)} className="absolute left-[10%] top-[26%] w-[62%] border-2 border-[#090909] shadow-[8px_8px_0_0_#090909]">
            <Crop r={TREE} label="The step tree: lookup_order, step 4 of 5, marked failed." className="w-full" />
          </motion.div>
          <motion.div {...rise(0.5)} className="absolute right-0 top-[52%] w-[58%] border-2 border-[#090909] shadow-[8px_8px_0_0_#f4d44d]">
            <Crop r={{ x: 0.54, y: 0.355, w: 0.455, h: 0.525 }} label="The ValidationError and the input that caused it." className="w-full" />
          </motion.div>
        </div>
        <div>
          <h2 className={`${H2} max-w-[11ch] text-[clamp(3rem,5.6vw,5.5rem)]`}>{HEAD}</h2>
          <p className="mt-6 max-w-[40ch] text-lg leading-8 text-black/75">{TEXT}</p>
          <ol className="mt-8 grid gap-4">
            {["The whole run", "The step that broke", "The error and its input"].map((t, i) => (
              <li key={t} className="flex items-center gap-4 border-t border-[#090909]/25 pt-4 text-lg">
                <span aria-hidden="true" className={`size-3 ${i === 2 ? "bg-[#f4d44d] outline outline-1 outline-[#090909]" : i === 1 ? "bg-[#090909]" : "bg-[#090909]/40"}`} />
                {t}
              </li>
            ))}
          </ol>
          <Demo className="mt-10" />
        </div>
      </div>
    </section>
  );
}

/** 5 · Rail: the run drawn as a line of five steps; the real error hangs from the one that broke. */
function Rail() {
  const steps = [
    { name: "order-status", meta: "1.98 s" },
    { name: "gpt-4.1-mini", meta: "491 ms" },
    { name: "get_customer", meta: "125 ms" },
    { name: "lookup_order", meta: "69 ms · failed" },
    { name: "gpt-4.1", meta: "1.22 s" },
  ];
  return (
    <section className="bg-[#e7e5dd] py-24 text-[#090909] md:py-32" style={{ backgroundImage: "linear-gradient(rgba(9,9,9,0.04) 1px, transparent 1px), linear-gradient(90deg, rgba(9,9,9,0.04) 1px, transparent 1px)", backgroundSize: "48px 48px" }}>
      <div className={WRAP}>
        <h2 className={`${H2} mx-auto max-w-[16ch] text-center text-[clamp(3rem,6vw,6rem)]`}>{HEAD}</h2>
        <p className="mx-auto mt-6 max-w-[48ch] text-center text-lg leading-8 text-black/75">{TEXT}</p>

        <ol className="relative mt-16 hidden grid-cols-5 md:grid">
          <motion.span aria-hidden="true" initial={{ scaleX: 0 }} whileInView={{ scaleX: 1 }} {...seen} transition={{ duration: 1.2, ease: EASE }} className="absolute left-[10%] right-[30%] top-[22px] h-0.5 origin-left bg-[#090909]" />
          <span aria-hidden="true" className="absolute left-[70%] right-[10%] top-[22px] border-t-2 border-dashed border-[#090909]/40" />
          {steps.map((s, i) => (
            <motion.li key={s.name} {...rise(0.15 * i)} className="relative grid justify-items-center gap-3 text-center">
              <span aria-hidden="true" className={`grid size-11 place-items-center border-2 border-[#090909] font-pixel text-xl ${i === 3 ? "bg-[#f4d44d]" : i === 4 ? "bg-[#e7e5dd] text-black/40" : "bg-[#090909] text-[#eceae3]"}`}>{i + 1}</span>
              <span className={i === 4 ? "text-black/45" : ""}>
                <span className="block font-mono text-sm">{s.name}</span>
                <span className="block text-sm text-black/60">{s.meta}</span>
              </span>
            </motion.li>
          ))}
        </ol>

        <div className="relative md:grid md:grid-cols-5">
          <motion.span aria-hidden="true" initial={{ scaleY: 0 }} whileInView={{ scaleY: 1 }} {...seen} transition={{ duration: 0.5, ease: EASE, delay: 0.9 }} className="hidden h-12 w-0.5 origin-top justify-self-center bg-[#090909] md:col-start-4 md:block" />
        </div>
        <motion.figure {...rise(1.1)} className="relative mx-auto mt-10 max-w-[1040px] bg-[#090909] p-4 shadow-[10px_10px_0_0_#090909] md:mt-0 md:p-6">
          <span aria-hidden="true" className="absolute inset-0" style={DASHES} />
          <div className="relative grid gap-4 md:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
            <Crop r={TREE} label="The step tree: lookup_order, step 4 of 5, marked failed." className="w-full border border-[#eceae3]/20" />
            <Crop r={{ x: 0.54, y: 0.355, w: 0.455, h: 0.525 }} label="The ValidationError and the input that caused it." className="w-full border border-[#eceae3]/20" />
          </div>
        </motion.figure>
        <div className="mt-12 text-center">
          <Demo />
        </div>
      </div>
    </section>
  );
}

export function BrokeWild({ v = 1 }: { v?: number }) {
  return v === 2 ? <Boxes /> : v === 3 ? <Triptych /> : v === 4 ? <Stack /> : v === 5 ? <Rail /> : <Night />;
}
