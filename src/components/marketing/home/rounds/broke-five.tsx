"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { motion } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { BrokeSimple, Corners, DASHES, EASE, NOTES, Pixels } from "./broke-simple";

// Five takes on the same section: pixel heading, one line, the real trace on a dark panel.
// 1 is the base; 2 to 5 change the layout around the same pieces.

const SRC = "/images/product-screens/trace-2.webp";
const ALT = "The trace view of a failed order-status run, opened on step 4, lookup_order, with its ValidationError and the input that caused it.";
const H2 = "font-pixel text-[clamp(2.6rem,4.8vw,4.5rem)] leading-[0.9] tracking-[-0.06em] text-balance";
const LEAD = "text-lg leading-8 text-black/75";
const TEXT = "When an agent run fails, Uncoil opens it on the step that broke, with the error and the input that caused it.";
const WRAP = "mx-auto w-full max-w-[1280px] px-5 md:px-10";
const inView = { viewport: { once: true, margin: "-80px" } } as const;

function Demo({ className = "" }: { className?: string }) {
  return (
    <Link
      href="/demo/project"
      className={`inline-flex min-h-11 items-center gap-2 bg-[#090909] px-5 text-[15px] text-[#eceae3] transition-colors hover:bg-[#2a2a2a] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] ${className}`}
    >
      Open the demo <ArrowRight aria-hidden="true" className="size-4" />
    </Link>
  );
}

function Trace({ className = "" }: { className?: string }) {
  return <Image src={SRC} alt={ALT} width={2000} height={958} sizes="(min-width: 1024px) 70vw, 100vw" className={`h-auto w-full border border-[#eceae3]/20 ${className}`} />;
}

function NoteList() {
  return (
    <ol className="grid gap-5">
      {NOTES.map((n) => (
        <li key={n.title} className="grid grid-cols-[2.25rem_1fr] gap-x-3">
          <Pixels icon={n.icon} />
          <div>
            <p className="font-medium">{n.title}</p>
            <p className="mt-0.5 text-black/70">{n.text}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}

/** 2 · Mirrored: the panel runs off the left edge, the text sits on the right. */
function Mirrored() {
  return (
    <section className="overflow-x-clip py-24 text-[#090909] md:py-32">
      <div className={`${WRAP} grid items-center gap-12 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]`}>
        <motion.figure initial={{ opacity: 0, x: -40 }} whileInView={{ opacity: 1, x: 0 }} {...inView} transition={{ duration: 0.8, ease: EASE }} className="relative order-2 bg-[#090909] py-10 pr-10 lg:order-1 lg:-ml-[max(2.5rem,calc((100vw-1280px)/2+2.5rem))] lg:py-14 lg:pr-14">
          <span aria-hidden="true" className="absolute inset-0" style={DASHES} />
          <div className="relative ml-auto w-[118%] -translate-x-[15%] lg:w-full lg:translate-x-0">
            <Trace className="shadow-[0_30px_60px_-20px_rgba(0,0,0,0.6)]" />
            <span aria-hidden="true" className="absolute border-2 border-[#f4d44d]" style={{ left: "54.5%", top: "38%", width: "44%", height: "24%" }} />
          </div>
        </motion.figure>
        <div className="order-1 lg:order-2">
          <h2 className={`max-w-[14ch] ${H2}`}>See which step broke, and why.</h2>
          <p className={`mt-5 max-w-[44ch] ${LEAD}`}>{TEXT}</p>
          <div className="mt-10">
            <NoteList />
          </div>
          <Demo className="mt-10" />
        </div>
      </div>
    </section>
  );
}

/** 3 · Stacked: heading and text on top, the trace full width, three notes hung from it on hairlines. */
function Stacked() {
  const at = ["18%", "50%", "82%"];
  return (
    <section className="py-24 text-[#090909] md:py-32">
      <div className={WRAP}>
        <div className="grid items-end gap-8 lg:grid-cols-2">
          <h2 className={`max-w-[14ch] ${H2}`}>See which step broke, and why.</h2>
          <div className="lg:pb-2">
            <p className={`max-w-[44ch] ${LEAD}`}>{TEXT}</p>
            <Demo className="mt-6" />
          </div>
        </div>
        <motion.figure initial={{ opacity: 0, y: 30 }} whileInView={{ opacity: 1, y: 0 }} {...inView} transition={{ duration: 0.8, ease: EASE }} className="relative mt-14 bg-[#090909] p-6 md:p-12">
          <span aria-hidden="true" className="absolute inset-0" style={DASHES} />
          <Corners />
          <Trace className="relative shadow-[0_30px_60px_-20px_rgba(0,0,0,0.6)]" />
        </motion.figure>
        <div className="relative hidden h-12 md:block" aria-hidden="true">
          {at.map((x, i) => (
            <motion.span key={x} initial={{ scaleY: 0 }} whileInView={{ scaleY: 1 }} {...inView} transition={{ duration: 0.4, ease: EASE, delay: 0.6 + i * 0.12 }} className="absolute top-0 h-full w-px origin-top bg-[#090909]" style={{ left: x }} />
          ))}
        </div>
        <ol className="mt-8 grid gap-6 md:mt-0 md:grid-cols-3">
          {NOTES.map((n, i) => (
            <motion.li key={n.title} initial={{ opacity: 0, y: 12 }} whileInView={{ opacity: 1, y: 0 }} {...inView} transition={{ duration: 0.5, ease: EASE, delay: 0.9 + i * 0.12 }} className="border border-[#090909] bg-[#eceae3] p-5 shadow-[5px_5px_0_0_#090909]">
              <Pixels icon={n.icon} />
              <p className="mt-3 font-medium">{n.title}</p>
              <p className="mt-1 text-black/70">{n.text}</p>
            </motion.li>
          ))}
        </ol>
      </div>
    </section>
  );
}

/** 4 · Centered: everything on one axis, the trace wide below, the cause card laid over its corner. */
function Centered() {
  return (
    <section className="py-24 text-[#090909] md:py-32">
      <div className={`${WRAP} text-center`}>
        <h2 className={`mx-auto max-w-[18ch] ${H2}`}>See which step broke, and why.</h2>
        <p className={`mx-auto mt-5 max-w-[52ch] ${LEAD}`}>{TEXT}</p>
        <Demo className="mt-8" />
        <motion.figure initial={{ opacity: 0, y: 30 }} whileInView={{ opacity: 1, y: 0 }} {...inView} transition={{ duration: 0.8, ease: EASE }} className="relative mb-24 mt-14 bg-[#090909] px-6 pt-6 text-left md:px-14 md:pt-14">
          <span aria-hidden="true" className="absolute inset-0" style={DASHES} />
          <Corners />
          <div className="relative">
            <Trace className="border-b-0" />
            <span aria-hidden="true" className="absolute border-2 border-[#f4d44d]" style={{ left: "0%", top: "64.5%", width: "53%", height: "9%" }} />
            <motion.div initial={{ opacity: 0, y: 12 }} whileInView={{ opacity: 1, y: 0 }} {...inView} transition={{ duration: 0.5, ease: EASE, delay: 0.9 }} className="absolute -right-4 top-[72%] w-[min(380px,60%)] border border-[#090909] bg-[#eceae3] p-5 shadow-[6px_6px_0_0_#f4d44d] md:-right-8">
              <p className="flex items-center justify-between gap-4 text-sm">
                <span className="font-medium">Why the run failed</span>
                <span className="font-mono text-xs text-black/60">step 4 of 5</span>
              </p>
              <p className="mt-3 font-mono text-[13px]">lookup_order · ValidationError</p>
              <p className="mt-3 border-t border-[#090909]/20 pt-3 text-sm leading-6">Order ORD-69446 belongs to another customer, so the lookup found nothing.</p>
            </motion.div>
          </div>
        </motion.figure>
      </div>
    </section>
  );
}

/** 5 · Tabs: pick the step, the error or the input, and the trace moves in on that part. */
function Tabs() {
  const views = [
    { x: 29, y: 62, z: 1.75 },
    { x: 76, y: 47, z: 2.1 },
    { x: 76, y: 72, z: 2.1 },
  ];
  const [on, setOn] = useState(0);
  const v = views[on];
  return (
    <section className="overflow-x-clip py-24 text-[#090909] md:py-32">
      <div className={`${WRAP} grid items-center gap-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]`}>
        <div>
          <h2 className={`max-w-[14ch] ${H2}`}>See which step broke, and why.</h2>
          <p className={`mt-5 max-w-[44ch] ${LEAD}`}>{TEXT}</p>
          <div role="tablist" aria-label="Parts of the failed run" className="mt-10 grid border border-[#090909]">
            {NOTES.map((n, i) => (
              <button
                key={n.title}
                type="button"
                role="tab"
                aria-selected={on === i}
                onClick={() => setOn(i)}
                className={`grid grid-cols-[2.25rem_1fr] gap-x-3 border-b border-[#090909] p-4 text-left transition-colors last:border-b-0 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#090909] ${on === i ? "bg-[#090909] text-[#eceae3]" : "hover:bg-[#090909]/[0.06]"}`}
              >
                <span className={on === i ? "bg-[#eceae3] p-0.5" : "p-0.5"}>
                  <Pixels icon={n.icon} />
                </span>
                <span>
                  <span className="block font-medium">{n.title}</span>
                  <span className={`mt-0.5 block ${on === i ? "text-[#eceae3]/75" : "text-black/70"}`}>{n.text}</span>
                </span>
              </button>
            ))}
          </div>
          <Demo className="mt-8" />
        </div>
        <figure role="tabpanel" className="relative bg-[#090909] py-10 pl-10 lg:-mr-[max(2.5rem,calc((100vw-1280px)/2+2.5rem))] lg:py-14 lg:pl-14">
          <span aria-hidden="true" className="absolute inset-0" style={DASHES} />
          <Corners />
          <div className="relative aspect-[16/10] overflow-hidden border border-[#eceae3]/20 bg-[#0d0d0d]">
            <motion.div className="absolute left-0 top-0" initial={false} animate={{ width: `${v.z * 100}%`, x: `${50 / v.z - v.x}%`, y: `${65.24 / v.z - v.y}%` }} transition={{ duration: 0.7, ease: EASE }}>
              <Image src={SRC} alt={ALT} width={2000} height={958} sizes="150vw" className="block h-auto w-full max-w-none" />
            </motion.div>
          </div>
        </figure>
      </div>
    </section>
  );
}

export function BrokeFive({ v = 1 }: { v?: number }) {
  return v === 2 ? <Mirrored /> : v === 3 ? <Stacked /> : v === 4 ? <Centered /> : v === 5 ? <Tabs /> : <BrokeSimple />;
}
