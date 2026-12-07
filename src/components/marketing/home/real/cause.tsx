"use client";

import Link from "next/link";
import { motion } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { Eyebrow } from "../eyebrow";
import { AFTER_EYEBROW, AFTER_HEADLINE, BODY, DUR, EASE, H2, LABEL, SECTION, WRAP } from "../ui";
import { Screen } from "./window";

const POINTS = [
  { n: "1", title: "The step that failed", line: "lookup_order, 69 ms in. The steps around it are fine.", at: "left-[26.8%] top-[69.8%]" },
  { n: "2", title: "The error and its input", line: "The order id the tool was given, next to what it said back.", at: "left-[80%] top-[42.9%]" },
  { n: "3", title: "A question box", line: "Ask AI answers about this one run, and points to the steps it used.", at: "left-[63.4%] top-[3.8%]" },
] as const;

/** One real failed run, with its three useful parts numbered and named. */
export function Cause() {
  return (
    <section className={`bg-[#eceae3] text-[#090909] ${SECTION}`} aria-labelledby="cause-title">
      <div className={WRAP}>
        <Eyebrow n="04" on="cream">Read the cause</Eyebrow>
        <div className={`${AFTER_EYEBROW} grid gap-10 lg:grid-cols-[minmax(0,27rem)_1fr] lg:gap-14`}>
          <div>
            <h2 id="cause-title" className={H2}>The step, not the log.</h2>
            <p className={`mt-6 text-black/75 ${BODY}`}>A failed run opens on the step that broke. Three things to look at, in this order.</p>
            <ol className={`${AFTER_HEADLINE} space-y-5 border-t-2 border-[#090909] pt-6`}>
              {POINTS.map((p) => (
                <li key={p.n} className="flex gap-4">
                  <span className="grid size-8 shrink-0 place-items-center bg-[#f4d44d] font-mono text-sm font-medium">{p.n}</span>
                  <span><span className="block text-lg leading-7">{p.title}</span><span className="block text-base leading-7 text-black/70">{p.line}</span></span>
                </li>
              ))}
            </ol>
            <Link href="/product/failures" className={`mt-8 inline-flex min-h-11 items-center gap-2 underline underline-offset-4 hover:text-black/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] ${LABEL}`}>How failures are found <ArrowRight className="size-3.5" aria-hidden="true" /></Link>
          </div>
          <Screen src="/images/product-screens/trace-2.webp" width={2000} height={958} alt="A failed run opened in the trace viewer. The lookup_order step is red, its error and input are shown on the right, and an Ask AI button sits top right." title="Demo project › One failed run">
            {POINTS.map((p) => (
              <motion.span key={p.n} aria-hidden="true" initial={{ opacity: 0, scale: 0.4 }} whileInView={{ opacity: 1, scale: 1 }} viewport={{ once: true }} transition={{ delay: 0.5 + Number(p.n) * 0.25, duration: DUR.fast, ease: EASE }} className={`absolute grid size-7 -translate-x-1/2 -translate-y-1/2 place-items-center border-2 border-[#090909] bg-[#f4d44d] font-mono text-xs font-medium text-black ${p.at}`}>{p.n}</motion.span>
            ))}
          </Screen>
        </div>
      </div>
    </section>
  );
}
