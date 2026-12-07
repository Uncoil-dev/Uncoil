"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useInView, useMotionValue, useScroll, useTransform } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { DissolveCanvas, textPoints } from "../dissolve-canvas";
import { Eyebrow } from "../eyebrow";
import { segment } from "../math";
import { useCalm } from "../use-calm";
import { AFTER_EYEBROW, BODY, H2, LABEL, SECTION, WRAP } from "../ui";

const W = 300;
const H = 84;
const build = (family: string) => ({ from: textPoints("5 steps", W, H, family, 74), to: textPoints("Step 4", W, H, family, 74) });

// What Ask AI would say about this run, written from the run's own steps; labelled as an example.
const QUESTION = "What went wrong in this trace?";
const ANSWER = "Step 4 failed: lookup_order could not find order ORD-69446 for customer cust_97s1d. The model then told the user it had handed the case to a teammate. Check the order id the first model call passed to the tool.";

function useTyped(text: string, start: boolean, calm: boolean) {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!start || calm) return;
    const id = setInterval(() => setN((v) => (v >= text.length ? v : v + 2)), 18);
    return () => clearInterval(id);
  }, [start, calm, text]);
  return calm ? text : text.slice(0, n);
}

/** Morning: ask the run what went wrong; the step count dissolves into the step that broke. */
export function MorningAnswer() {
  const calm = useCalm();
  const ref = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const seen = useInView(card, { once: true, margin: "-120px" });
  const typed = useTyped(ANSWER, seen, calm);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start 0.85", "center 0.45"] });
  const scrolled = useTransform(scrollYProgress, (p) => segment(p, 0.25, 0.95));
  const done = useMotionValue(1);

  return (
    <section className={`bg-[#eceae3] text-[#090909] ${SECTION}`} aria-labelledby="morning-answer-title">
      <div className={WRAP}>
        <Eyebrow n="B" on="cream">Ask the run</Eyebrow>
        <div className={`${AFTER_EYEBROW} grid gap-10 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-14`}>
          <div className="min-w-0">
            <h2 id="morning-answer-title" className={H2}>Ask the run what went wrong.</h2>
            <p className={`mt-6 max-w-xl text-black/75 ${BODY}`}>Ask AI reads every step of the one run you have open, and points to the step its answer comes from.</p>
            <div ref={card} className="mt-8 border-2 border-black bg-[#090909] p-4 text-[#eceae3] shadow-[8px_8px_0_0_#f4d44d,8px_8px_0_2px_#090909] md:p-5">
              <p className={`text-[#eceae3]/60 ${LABEL}`}>Ask AI · on run_dd4a324f4c8d</p>
              <p className="mt-3 w-fit bg-[#f4d44d] px-2 py-1 font-mono text-[11px] text-black">{QUESTION}</p>
              <p className="mt-4 min-h-[8.75rem] border-l-4 border-[#f4d44d] pl-4 text-[15px] leading-7 text-[#eceae3]/90" aria-label={ANSWER}>
                <span aria-hidden="true">{typed}<span className={typed.length < ANSWER.length ? "ml-0.5 inline-block h-4 w-2 translate-y-0.5 bg-[#f4d44d]" : "hidden"} /></span>
              </p>
              <p className={`mt-3 text-[#eceae3]/65 ${LABEL}`}>Example answer</p>
            </div>
            <Link href="/product/failures" className={`mt-8 inline-flex min-h-11 items-center gap-2 underline underline-offset-4 hover:text-black/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] ${LABEL}`}>How failures are found <ArrowRight className="size-3.5" aria-hidden="true" /></Link>
          </div>
          <div ref={ref} className="min-w-0">
            <p className={`flex justify-between text-black/60 ${LABEL}`}><span>The step that broke</span><span>of 5</span></p>
            <div className="mt-2 max-w-[560px]">
              <DissolveCanvas width={W} height={H} build={build} progress={calm ? done : scrolled} label="Five steps in the run; step 4 is the one that broke, in this example." />
            </div>
            <figure className="mt-6 border-2 border-[#090909] bg-[#090909] shadow-[12px_12px_0_0_#090909]">
              <Image src="/images/product-screens/trace-tree-2.webp" alt="The tree of steps in the failed run: two model calls, get_customer, and lookup_order marked red with a validation error." width={1263} height={691} sizes="(min-width: 1280px) 680px, 100vw" className="block h-auto w-full" />
            </figure>
            <p className={`mt-3 text-black/55 ${LABEL}`}>The trace tree, same run · example data</p>
          </div>
        </div>
      </div>
    </section>
  );
}
