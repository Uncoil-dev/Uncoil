"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { motion, useInView, useMotionValue, useScroll, useTransform } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { appHref } from "@/lib/app-links";
import { plans } from "@/lib/pricing-plans";
import { CopyPromptButton } from "../copy-prompt";
import { DissolveCanvas, textPoints } from "../dissolve-canvas";
import { segment } from "../math";
import { BY_HAND, promptFor } from "../prompt";
import { promptLines } from "../story";
import { useCalm } from "../use-calm";
import { BODY, DUR, EASE, H3, LABEL, WRAP, primary, secondary } from "../ui";

const free = plans.find((p) => p.id === "free")!;
/** The free plan in three plain facts, read from the pricing data so they never drift. */
const FACTS = [`${free.spans} spans a month`, `${free.retention} kept`, "No card"] as const;
/** The closing headline: the hero's pixel face, one step smaller than the hero. */
const BIG = "font-pixel normal-case leading-[0.88] tracking-[-0.07em] text-balance text-[clamp(2.9rem,6.4vw,6.5rem)]";
const PANEL = "border-2 border-[#090909] bg-[#090909] text-[#eceae3] shadow-[10px_10px_0_0_#090909]";
const SECTION = "relative overflow-hidden bg-[#eceae3] px-5 py-16 text-[#090909] md:px-10 md:py-24";
const LINK = `inline-flex min-h-11 items-center gap-2 underline underline-offset-4 hover:text-black/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] ${LABEL}`;

function StartFree({ label = "Start tracing free" }: { label?: string }) {
  return (
    <Link href={appHref("/sign-up")} className={`w-full sm:w-auto ${primary("cream")}`}>
      {label} <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
    </Link>
  );
}

function Facts({ className = "" }: { className?: string }) {
  return (
    <ul className={`flex flex-wrap gap-x-5 gap-y-2 text-black/60 ${LABEL} ${className}`}>
      {FACTS.map((f) => <li key={f} className="flex items-center gap-2"><span aria-hidden="true" className="size-1.5 bg-[#090909]" />{f}</li>)}
    </ul>
  );
}

const rise = { initial: { opacity: 0, y: 24 }, whileInView: { opacity: 1, y: 0 }, viewport: { once: true, margin: "-80px" }, transition: { duration: DUR.base, ease: EASE } } as const;

/** 1 · Split: the promise and the way in on the left, the real failed run it leads to on the right. */
function Split() {
  return (
    <section className={SECTION} aria-labelledby="close-1">
      <div className={`${WRAP} grid items-center gap-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:gap-16`}>
        <div className="min-w-0">
          <h2 id="close-1" className={`max-w-[14ch] ${BIG} text-[clamp(2.6rem,4.6vw,4.75rem)]`}>Your next failed run, already explained.</h2>
          <p className={`mt-6 max-w-md text-black/75 ${BODY}`}>This is what you open when a run breaks: the red step, its error, and the input that caused it.</p>
          <div className="mt-8 grid gap-4 sm:flex sm:flex-wrap"><StartFree /><CopyPromptButton wide className={secondary("cream")} /></div>
          <Facts className="mt-6" />
        </div>
        <motion.figure {...rise} className={PANEL}>
          <Image src="/images/product-screens/trace-2.webp" alt="A failed run in the trace viewer: lookup_order marked red, its error and input on the right." width={2000} height={958} sizes="(min-width: 1280px) 640px, 100vw" className="block h-auto w-full" />
          <figcaption className={`flex justify-between px-4 py-3 text-[#eceae3]/55 ${LABEL}`}><span>What you open after a failure</span><span>Example data</span></figcaption>
        </motion.figure>
      </div>
    </section>
  );
}

const STEPS = [
  { name: "Sign up", line: "Free plan, no card. You get a project and a key." },
  { name: "Add one line", line: "init() at startup traces every OpenAI and Anthropic call." },
  { name: "Open your first run", line: "Each step of the run, with time, cost and any error." },
] as const;

/** 2 · Three moves: the whole way from here to a first trace, each move lighting up in turn. */
function ThreeMoves() {
  const calm = useCalm();
  const ref = useRef<HTMLOListElement>(null);
  const seen = useInView(ref, { once: true, amount: 0.4 });
  const [lit, setLit] = useState(calm ? 3 : 0);
  useEffect(() => {
    if (!seen || calm) return;
    const id = setInterval(() => setLit((n) => (n >= 3 ? n : n + 1)), 650);
    return () => clearInterval(id);
  }, [seen, calm]);
  const code = BY_HAND[0].code.split("\n").filter((l) => l && !l.startsWith("//"));
  return (
    <section className={SECTION} aria-labelledby="close-2">
      <div className={WRAP}>
        <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
          <h2 id="close-2" className={`max-w-[14ch] ${BIG}`}>Three moves to your first trace.</h2>
          <p className={`max-w-sm text-black/75 ${BODY}`}>About five minutes, start to finish. Nothing to host.</p>
        </div>
        <ol ref={ref} className="mt-12 grid border-l-2 border-t-2 border-[#090909] md:grid-cols-3">
          {STEPS.map((s, i) => (
            <li key={s.name} className={`flex min-h-[17rem] flex-col border-b-2 border-r-2 border-[#090909] p-5 transition-opacity duration-500 md:p-6 ${i < lit ? "opacity-100" : "opacity-30"}`}>
              <p className={LABEL}>Move {i + 1}</p>
              <p className={`mt-3 ${H3}`}>{s.name}</p>
              <p className="mt-3 max-w-xs text-[15px] leading-6">{s.line}</p>
              <div className="mt-auto pt-6">
                {i === 0 && <div className="grid gap-5"><Facts /><StartFree label="Start free" /></div>}
                {i === 1 && (
                  <pre className={`overflow-x-auto p-4 font-mono text-[12px] leading-6 ${PANEL} shadow-none`}><code>{code.map((l) => <span key={l} className="block">{l}</span>)}</code></pre>
                )}
                {i === 2 && (
                  <div className={`${PANEL} shadow-none`}>
                    <Image src="/images/product-screens/trace-tree-2.webp" alt="The tree of steps in one run, with lookup_order marked red." width={1263} height={691} sizes="(min-width: 1280px) 400px, 100vw" className="block h-auto w-full" />
                  </div>
                )}
              </div>
            </li>
          ))}
        </ol>
        <p className={`mt-6 text-black/60 ${LABEL}`}>Rather not do it by hand? <CopyPromptButton className={`${LINK} ml-2`} label="Copy the setup prompt for your coding agent" /></p>
      </div>
    </section>
  );
}

/** 3 · Your runs go here: the real runs page rises as you scroll, and fades out under the way in. */
function RunsGoHere() {
  const ref = useRef<HTMLElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start end", "end end"] });
  const y = useTransform(scrollYProgress, [0, 1], [120, 0]);
  return (
    <section ref={ref} className={`${SECTION} pb-0 md:pb-0`} aria-labelledby="close-3">
      <div className={`${WRAP} text-center`}>
        <h2 id="close-3" className={`mx-auto max-w-[16ch] ${BIG}`}>Your agent&apos;s runs go here.</h2>
        <p className={`mx-auto mt-6 max-w-lg text-black/75 ${BODY}`}>The same runs page, filled with your own traces, errors already grouped.</p>
        <div className="mt-8 flex flex-col items-center gap-5"><div className="grid w-full gap-4 sm:flex sm:w-auto sm:justify-center"><StartFree /><CopyPromptButton wide className={secondary("cream")} /></div><Facts className="justify-center" /></div>
      </div>
      <motion.div style={{ y }} className={`${WRAP} relative mt-14 max-h-[30rem] max-w-[1120px] overflow-hidden`}>
        <figure className={`${PANEL} shadow-none`}>
          <Image src="/images/product-screens/tracing-2.webp" alt="The runs page: traces over time, error rate, cost, and errors grouped by cause." width={2000} height={985} sizes="(min-width: 1280px) 1120px, 100vw" className="block h-auto w-full" />
        </figure>
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-[-2px] bottom-0 h-[70%] bg-gradient-to-b from-transparent via-[#eceae3]/70 to-[#eceae3]" />
        <p className={`absolute bottom-6 left-0 right-0 text-center text-black/55 ${LABEL}`}>The runs page · example data</p>
      </motion.div>
    </section>
  );
}

/** 4 · Two doors: sign up by hand, or hand the setup prompt to a coding agent. */
function TwoDoors() {
  const lines = promptLines(promptFor()).filter((l) => l.num);
  return (
    <section className={SECTION} aria-labelledby="close-4">
      <div className={WRAP}>
        <h2 id="close-4" className={`max-w-[18ch] ${BIG}`}>Two ways in. Both free.</h2>
        <div className="mt-12 grid border-l-2 border-t-2 border-[#090909] lg:grid-cols-2">
          <motion.div {...rise} className="flex flex-col border-b-2 border-r-2 border-[#090909] p-6 md:p-8">
            <p className={`text-black/60 ${LABEL}`}>Door one · yourself</p>
            <p className={`mt-3 ${H3}`}>Sign up and add one line.</p>
            <p className={`mt-4 max-w-md text-black/75 ${BODY}`}>Make a free project, install the SDK, call init() at startup.</p>
            <pre className={`mt-5 overflow-x-auto p-4 font-mono text-[12px] leading-6 ${PANEL} shadow-none`}><code>{BY_HAND[0].shell}{"\n\n"}{BY_HAND[0].code.split("\n").filter((l) => l && !l.startsWith("//")).join("\n")}</code></pre>
            <Facts className="mt-6" />
            <div className="mt-auto pt-8"><StartFree /></div>
          </motion.div>
          <motion.div {...rise} transition={{ ...rise.transition, delay: 0.12 }} className="flex flex-col border-b-2 border-r-2 border-[#090909] p-6 md:p-8">
            <p className={`text-black/60 ${LABEL}`}>Door two · your coding agent</p>
            <p className={`mt-3 ${H3}`}>Paste one prompt.</p>
            <ol className={`mt-5 p-4 font-mono text-[12px] leading-6 ${PANEL} shadow-none`}>
              {lines.map((l) => <li key={l.num} className="flex gap-3"><span className="text-[#eceae3]/45">{l.num}</span><span className="line-clamp-2">{l.text}</span></li>)}
            </ol>
            <div className="mt-auto pt-8"><CopyPromptButton wide className={secondary("cream")} /></div>
          </motion.div>
        </div>
        <Link href="/demo/project/tracing" className={`mt-6 ${LINK}`}>Or look around the demo first <ArrowRight className="size-3.5" aria-hidden="true" /></Link>
      </div>
    </section>
  );
}

const W = 260;
const H = 64;
const build = (family: string) => ({ from: textPoints("Which step?", W, H, family, 46), to: textPoints("Start free.", W, H, family, 46) });

/** 5 · One line: the visitor's question dissolves into the answer as the section scrolls in. */
function OneLine() {
  const calm = useCalm();
  const ref = useRef<HTMLElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start 0.9", "center 0.5"] });
  const p = useTransform(scrollYProgress, (v) => segment(v, 0.2, 0.95));
  const done = useMotionValue(1);
  return (
    <section ref={ref} className={SECTION} aria-labelledby="close-5">
      <div className={`${WRAP} text-center`}>
        <h2 id="close-5" className="sr-only">Start free.</h2>
        <p className={`text-black/60 ${LABEL}`}>When your agent fails, you ask one thing</p>
        <div className="mx-auto mt-6 max-w-[1100px]">
          <DissolveCanvas width={W} height={H} build={build} progress={calm ? done : p} label="Which step? turns into: Start free." />
        </div>
        <p className={`mx-auto mt-8 max-w-lg text-black/75 ${BODY}`}>Uncoil answers it on every run: the step that broke, its error and what it cost.</p>
        <div className="mt-8 flex flex-col items-center gap-5"><div className="grid w-full gap-4 sm:flex sm:w-auto sm:justify-center"><StartFree /><CopyPromptButton wide className={secondary("cream")} /></div><Facts className="justify-center" /></div>
      </div>
    </section>
  );
}

export const CLOSING_TAKES = [Split, ThreeMoves, RunsGoHere, TwoDoors, OneLine] as const;
export const CLOSING_NAMES = ["Split", "Three moves", "Your runs go here", "Two doors", "One line"] as const;
