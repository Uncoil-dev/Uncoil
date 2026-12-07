"use client";

import Image from "next/image";
import { motion } from "framer-motion";
import { DUR, EASE, LABEL, SECTION, WRAP } from "../ui";
import { SHADE } from "../paper";

// Bolder takes on the one promise: which step of a failed run broke, and why.
// Every picture and number is the real trace of run run_dd4a324f4c8d in the demo project.

const RUN = "run_dd4a324f4c8d";
const ERR = "order_id 'ORD-69446' was not found for customer cust_97s1d";
const rise = { initial: { opacity: 0, y: 24 }, whileInView: { opacity: 1, y: 0 }, viewport: { once: true, margin: "-80px" }, transition: { duration: DUR.slow, ease: EASE } } as const;
// Watched by the parent: a fully clipped element has no visible area, so it never reports in view itself.
const WIPE = { hidden: { clipPath: "inset(0 100% 0 0)" }, shown: { clipPath: "inset(0 0% 0 0)" } };
const WIPE_ON = { initial: "hidden", whileInView: "shown", viewport: { once: true, margin: "-120px" } } as const;
const GIANT = "font-pixel leading-[0.78] tracking-[-0.08em]";

function Kicker({ left, right }: { left: string; right: string }) {
  return (
    <p className={`flex items-center justify-between border-y-2 border-[#090909] py-2.5 ${LABEL}`}>
      <span>{left}</span>
      <span>{right}</span>
    </p>
  );
}

/** A window onto part of the real trace picture. `x`, `y` are the centre in percent, `zoom` the scale. */
function Crop({ x, y, zoom, ratio, className = "" }: { x: number; y: number; zoom: number; ratio: number; className?: string }) {
  // The picture is 2000 x 958. Width is `zoom` times the window; height follows.
  const imgH = ((zoom * 958) / 2000) * ratio; // picture height in window heights
  return (
    <div className={`relative overflow-hidden bg-[#0d0d0d] ${className}`} style={{ aspectRatio: ratio }}>
      <Image
        src="/images/product-screens/trace-2.webp"
        alt="The real trace view of a failed order-status run, opened on step 4, lookup_order, with its ValidationError."
        width={2000}
        height={958}
        sizes="200vw"
        className="absolute max-w-none"
        style={{ width: `${zoom * 100}%`, left: `${50 - (x / 100) * zoom * 100}%`, top: `${(0.5 - (y / 100) * imgH) * 100}%` }}
      />
    </div>
  );
}

/** 4 · Cover: a giant numeral, the failed row cut out of the trace and laid across the page. */
function Cover() {
  return (
    <>
      <Kicker left="Which step, and why" right={RUN} />
      <div className="mt-6 grid items-end gap-6 lg:grid-cols-12">
        <motion.p {...rise} aria-hidden="true" className={`lg:col-span-7 text-[clamp(12rem,31vw,30rem)] ${GIANT}`}>04</motion.p>
        <div className="lg:col-span-5 lg:pb-6">
          <h2 className="font-pixel text-[clamp(3rem,6vw,6rem)] leading-[0.86] tracking-[-0.07em]">Step four broke.</h2>
          <p className="mt-6 p-5 text-xl leading-8" style={SHADE}>
            <span className="bg-[#e6e4dc] box-decoration-clone px-1">Five steps ran. Uncoil opens the run on the one that failed, with what it said and what it was given.</span>
          </p>
        </div>
      </div>
      <motion.div {...WIPE_ON} className="relative left-1/2 mt-4 w-screen -translate-x-1/2">
        <motion.div variants={WIPE} transition={{ duration: 1.1, ease: EASE }} className="border-y-2 border-[#090909]">
          <Crop x={22} y={69} zoom={2.4} ratio={1600 / 200} />
        </motion.div>
      </motion.div>
      <div className="mt-10 grid gap-10 lg:grid-cols-12">
        <div className="lg:col-span-5">
          <p className={LABEL}>What it said</p>
          <p className="mt-3 font-pixel text-[clamp(2rem,3.6vw,3.5rem)] leading-[0.9] tracking-[-0.06em]">ValidationError</p>
          <p className="mt-3 font-mono text-sm leading-6">{ERR}</p>
        </div>
        <div className="lg:col-span-4">
          <p className={LABEL}>What it was given</p>
          <pre className="mt-4 border-l-2 border-[#090909] pl-4 font-mono text-base leading-7">{`order_id    "ORD-69446"\ncustomer_id "cust_97s1d"`}</pre>
        </div>
        <p className="text-lg leading-8 lg:col-span-3">The model passed an order id that belongs to another customer. That is the bug, and it is on one screen.</p>
      </div>
    </>
  );
}

/** 5 · Bleed: the headline holds the left, the real trace runs off the right edge of the page. */
function Bleed() {
  return (
    <div className="grid gap-10 lg:grid-cols-12">
      <div className="lg:col-span-4">
        <Kicker left="Fig. 1" right="The failed run" />
        <h2 className="mt-8 font-pixel text-[clamp(3.5rem,7.4vw,7.5rem)] leading-[0.82] tracking-[-0.08em]">
          Which<br />step.<br /><span className="mt-4 inline-block border-t-[6px] border-[#090909] pt-4">Why.</span>
        </h2>
        <div className="mt-10 p-5" style={SHADE}>
          <p className="bg-[#e6e4dc] p-4 text-lg leading-8">
            When an agent run fails, Uncoil opens it on the step that broke: here step 4, lookup_order. Its error and its input sit beside it.
          </p>
        </div>
      </div>
      <motion.figure {...rise} className="relative lg:col-span-8 lg:-mr-[max(2.5rem,calc((100vw-1280px)/2))]">
        <div className="border-y-2 border-l-2 border-[#090909] shadow-[-14px_14px_0_0_#090909]">
          <Crop x={42} y={56} zoom={1.2} ratio={1000 / 760} />
        </div>
        <figcaption className={`mt-6 flex justify-between pr-10 ${LABEL}`}>
          <span>Step 4 of 5 · lookup_order · 69 ms</span>
          <span>{RUN}</span>
        </figcaption>
      </motion.figure>
    </div>
  );
}

/** 6 · Index: the run set as a contents page, five lines, and the one that broke turned to black. */
function Index() {
  const steps = [
    { n: "01", name: "order-status", meta: "1.98 s · the run" },
    { n: "02", name: "gpt-4.1-mini", meta: "491 ms · $0.00024" },
    { n: "03", name: "get_customer", meta: "125 ms" },
    { n: "04", name: "lookup_order", meta: "69 ms · failed" },
    { n: "05", name: "gpt-4.1", meta: "1.22 s · $0.00307" },
  ];
  return (
    <>
      <Kicker left="Contents of one failed run" right={RUN} />
      <h2 className="mt-8 max-w-[14ch] font-pixel text-[clamp(3rem,6.4vw,6.5rem)] leading-[0.86] tracking-[-0.07em]">Five steps ran. One broke.</h2>
      <ol className="mt-12 border-t-2 border-[#090909]">
        {steps.map((s, i) =>
          s.n === "04" ? (
            <motion.li key={s.n} {...WIPE_ON} className="relative left-1/2 w-screen -translate-x-1/2">
              <motion.div variants={WIPE} transition={{ duration: 0.9, ease: EASE, delay: 0.3 }} className="bg-[#090909] text-[#eceae3]">
              <div className={`${WRAP} grid gap-8 px-5 py-10 md:px-10 lg:grid-cols-12 lg:items-center`}>
                <div className="lg:col-span-6">
                  <p className="flex items-baseline gap-5">
                    <span className="font-mono text-sm text-[#f4d44d]">{s.n}</span>
                    <span className={`text-[clamp(2.6rem,6vw,6rem)] ${GIANT}`}>{s.name}</span>
                  </p>
                  <p className="mt-6 font-pixel text-3xl tracking-[-0.05em]">ValidationError</p>
                  <p className="mt-2 max-w-[44ch] font-mono text-sm leading-6 text-[#eceae3]/80">{ERR}. The model passed an order id from another customer.</p>
                </div>
                <div className="lg:col-span-6">
                  <Image src="/images/product-screens/trace-error-2.webp" alt="The step panel for lookup_order: the ValidationError and the input that caused it." width={1051} height={750} sizes="(min-width: 1024px) 600px, 100vw" className="h-auto w-full border border-[#eceae3]/25" />
                </div>
              </div>
              </motion.div>
            </motion.li>
          ) : (
            <motion.li key={s.n} {...rise} transition={{ ...rise.transition, delay: i * 0.06 }} className="flex items-baseline justify-between gap-6 border-b border-[#090909]/30 py-4">
              <p className="flex items-baseline gap-5">
                <span className="font-mono text-sm">{s.n}</span>
                <span className={`text-[clamp(2.2rem,4.6vw,4.5rem)] text-[#090909]/30 ${GIANT}`}>{s.name}</span>
              </p>
              <span className={`${LABEL} text-black/60`}>{s.meta}</span>
            </motion.li>
          ),
        )}
      </ol>
    </>
  );
}

export function BrokeBold({ v = 4 }: { v?: 4 | 5 | 6 }) {
  return (
    <section className={`text-[#090909] ${SECTION} md:py-24`}>
      <div className={WRAP}>{v === 4 ? <Cover /> : v === 5 ? <Bleed /> : <Index />}</div>
    </section>
  );
}
