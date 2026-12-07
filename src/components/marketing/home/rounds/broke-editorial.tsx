"use client";

import Image from "next/image";
import Link from "next/link";
import { motion } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { DUR, EASE, H2, LABEL, SECTION, WRAP } from "../ui";

// Three editorial takes on the one promise: which step of a failed run broke, and why.
// The pictures are the real trace view on run run_dd4a324f4c8d from the demo project.

const RUN = "run_dd4a324f4c8d";
const STAND = "Uncoil records every step your agent takes. When a run fails, it opens on the step that broke, with the error and the input that caused it.";
const LINK = `inline-flex min-h-11 items-center gap-2 underline underline-offset-4 hover:text-black/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] ${LABEL}`;

function Kicker({ left, right }: { left: string; right: string }) {
  return (
    <p className={`flex items-center justify-between border-b border-[#090909] pb-3 ${LABEL}`}>
      <span>{left}</span>
      <span className="text-black/55">{right}</span>
    </p>
  );
}

const rise = { initial: { opacity: 0, y: 18 }, whileInView: { opacity: 1, y: 0 }, viewport: { once: true, margin: "-80px" }, transition: { duration: DUR.slow, ease: EASE } } as const;

/** 1 · The annotated figure: one large picture, three numbered notes tied to it by hairlines. */
function Annotated() {
  const notes = [
    { n: "1", at: { x: 15, y: 68 }, title: "The step that broke", text: "lookup_order, the fourth of five steps. The others finished." },
    { n: "2", at: { x: 66, y: 43 }, title: "What it said", text: "ValidationError: order ORD-69446 was not found for this customer." },
    { n: "3", at: { x: 76, y: 75 }, title: "What it was given", text: "The order id and customer id the model passed in. The mismatch is the cause." },
  ];
  return (
    <>
      <Kicker left="The failed run, annotated" right={`Fig. 1 · ${RUN}`} />
      <div className="mt-10 grid gap-8 lg:grid-cols-12 lg:items-end">
        <h2 className={`lg:col-span-8 ${H2}`}>Step 4 broke. Here is why.</h2>
        <p className="text-xl leading-8 text-black/80 lg:col-span-4 lg:pb-2">{STAND}</p>
      </div>
      <motion.figure className="mt-14" {...rise}>
        <div className="relative">
          <div className="border border-[#090909] bg-[#090909] p-1.5">
            <Image src="/images/product-screens/trace-2.webp" alt="A failed run in the trace viewer: the lookup_order step is red, with its validation error and the input it was given on the right." width={2000} height={958} sizes="(min-width: 1280px) 1280px, 100vw" className="block h-auto w-full" />
          </div>
          {/* A small numeral on each part of the picture; the notes below explain them. */}
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 hidden md:block">
            {notes.map((n) => (
              <span key={n.n} className="absolute grid size-8 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border border-[#090909] bg-[#eceae3] font-pixel text-lg leading-none text-[#090909]" style={{ left: `${n.at.x}%`, top: `${n.at.y}%` }}>{n.n}</span>
            ))}
          </div>
        </div>
        <figcaption className="mt-10 grid gap-8 border-t border-[#090909] pt-6 md:grid-cols-3 md:gap-12">
          {notes.map((n) => (
            <div key={n.n} className="grid grid-cols-[auto_1fr] gap-x-4">
              <p className="row-span-2 font-pixel text-5xl leading-[0.85] tracking-[-0.05em]">{n.n}</p>
              <p className="text-lg font-medium">{n.title}</p>
              <p className="mt-1 max-w-[32ch] text-base leading-7 text-black/70">{n.text}</p>
            </div>
          ))}
        </figcaption>
      </motion.figure>
      <Link href="/demo/project/tracing" className={`mt-10 ${LINK}`}>Open this run in the demo <ArrowRight className="size-3.5" aria-hidden="true" /></Link>
    </>
  );
}

/** 2 · The pull quote: the answer, set large, beside the step tree it came from. */
function PullQuote() {
  return (
    <>
      <Kicker left="One run, read for you" right="Example answer · Ask AI" />
      <h2 className={`mt-10 max-w-[16ch] ${H2}`}>One run. One broken step.</h2>
      <div className="mt-14 grid gap-12 lg:grid-cols-12">
        <motion.blockquote className="relative lg:col-span-5" {...rise}>
          <p className="relative border-l-2 border-[#f4d44d] pl-6 text-[clamp(1.75rem,2.7vw,2.6rem)] leading-[1.18] tracking-[-0.02em]">
            Step 4 failed. lookup_order could not find order ORD-69446 for this customer, so the agent told them a teammate would follow up.
          </p>
          <footer className={`mt-8 flex items-center gap-3 text-black/60 ${LABEL}`}>
            <span aria-hidden="true" className="h-px w-10 bg-[#090909]" />Ask AI, on {RUN}
          </footer>
          <p className="mt-12 max-w-md border-t border-[#090909] pt-6 text-base leading-7 text-black/75">
            Ask about the run you have open. The answer names the step it comes from, so you can check it against the trace beside it.
          </p>
        </motion.blockquote>
        <motion.figure className="lg:col-span-7" {...rise} transition={{ ...rise.transition, delay: 0.15 }}>
          <div className="relative border border-[#090909] bg-[#090909] p-1.5 shadow-[14px_14px_0_0_#090909]">
            <Image src="/images/product-screens/trace-tree-2.webp" alt="The tree of steps in the same run: two model calls, get_customer, and lookup_order in red with a validation error." width={1263} height={691} sizes="(min-width: 1280px) 750px, 100vw" className="block h-auto w-full" />
          </div>
          <figcaption className={`mt-6 flex justify-between gap-6 border-t border-[#090909] pt-3 text-black/60 ${LABEL}`}>
            <span>Fig. 2 · The same run. The red line is step 4</span><span>Demo project · example data</span>
          </figcaption>
        </motion.figure>
      </div>
    </>
  );
}

/** 3 · The enlargement: the whole run small, the error large, joined by two lines. */
function Enlarged() {
  // Layout in units of the row's width, so the joining lines land on the picture corners.
  const H = 39.25;
  const box = { x: 21.84, y: 7.18, w: 17.84, h: 9.49 };
  return (
    <>
      <Kicker left="Find the step, then read why" right={`Fig. 3 · ${RUN}`} />
      <div className="mt-10 grid gap-8 lg:grid-cols-12 lg:items-end">
        <h2 className={`lg:col-span-7 ${H2}`}>Find the step. Then read why.</h2>
        <p className="text-xl leading-8 text-black/80 lg:col-span-5 lg:pb-2">{STAND}</p>
      </div>
      <motion.div className="mt-14 flex flex-col gap-6 lg:relative lg:block lg:aspect-[100/39.25]" {...rise}>
        <figure className="lg:absolute lg:left-0 lg:top-0 lg:w-[40%]">
          <div className="relative border border-[#090909] bg-[#090909] p-1">
            <Image src="/images/product-screens/trace-2.webp" alt="The whole failed run in the trace viewer." width={2000} height={958} sizes="(min-width: 1280px) 512px, 100vw" className="block h-auto w-full" />
            <span aria-hidden="true" className="absolute border-2 border-[#f4d44d]" style={{ left: "54.6%", top: "37.5%", width: "44.6%", height: "49.5%" }} />
          </div>
          <figcaption className="mt-4 max-w-[34ch] text-base leading-7 text-black/70"><span className="font-medium text-black">The whole run.</span> Five steps, 1.98 s, $0.00332. One of them is red.</figcaption>
        </figure>
        <svg aria-hidden="true" viewBox={`0 0 100 ${H}`} preserveAspectRatio="none" className="pointer-events-none absolute inset-0 hidden size-full lg:block">
          <line x1={box.x + box.w} y1={box.y} x2="45" y2="0" stroke="#090909" strokeWidth="1" vectorEffect="non-scaling-stroke" />
          <line x1={box.x + box.w} y1={box.y + box.h} x2="45" y2={H} stroke="#090909" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        </svg>
        <figure className="lg:absolute lg:left-[45%] lg:top-0 lg:w-[55%]">
          <div className="border border-[#090909] bg-[#090909] p-1.5">
            <Image src="/images/product-screens/trace-error-2.webp" alt="The failed step enlarged: ValidationError, order_id ORD-69446 was not found for customer cust_97s1d, with the input that was passed in." width={1051} height={750} sizes="(min-width: 1280px) 700px, 100vw" className="block h-auto w-full" />
          </div>
        </figure>
      </motion.div>
      <div className="mt-6 grid gap-6 lg:grid-cols-12">
        <p className="text-lg leading-8 lg:col-span-6 lg:col-start-7">
          <span className="font-medium">The error, enlarged.</span> <span className="text-black/70">The tool was asked for an order that does not belong to this customer. That is the line to fix, not the reply the agent sent after it.</span>
        </p>
      </div>
      <Link href="/demo/project/tracing" className={`mt-8 ${LINK}`}>Open this run in the demo <ArrowRight className="size-3.5" aria-hidden="true" /></Link>
    </>
  );
}

const TAKES = { 1: Annotated, 2: PullQuote, 3: Enlarged } as const;

/** The step-that-broke section, in one of three editorial takes. */
export function BrokeEditorial({ v = 1 }: { v?: 1 | 2 | 3 }) {
  const Take = TAKES[v];
  return (
    <section className={`text-[#090909] ${SECTION} md:py-24`} aria-label="The step that broke">
      <div className={WRAP}>
        <Take />
      </div>
    </section>
  );
}
