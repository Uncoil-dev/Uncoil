"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { animate, AnimatePresence, motion, useInView, useMotionValue } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { appHref } from "@/lib/app-links";
import { FOUNDING_CODE, formatPrice, foundingPrice, planById, pricePerSpan } from "@/lib/pricing-plans";
import { DissolveCanvas, textPoints } from "../dissolve-canvas";
import { Eyebrow } from "../eyebrow";
import { useCalm } from "../use-calm";
import { BODY, EASE, HERO, LABEL, WRAP, primary } from "../ui";

const free = planById("free");
const pro = planById("pro");
const team = planById("team");

const LINK = `inline-flex min-h-11 items-center gap-2 underline underline-offset-4 hover:text-black/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] ${LABEL}`;
const BIG = "font-pixel normal-case leading-[0.82] tracking-[-0.08em]";
/** The primary button without its yellow, for takes where yellow already marks something else. */
const plainPrimary = primary("cream").replace("bg-[#f4d44d]", "bg-[#eceae3]");
const arrow = <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />;

/** The light patterned ground: a slightly darker off-white, a faint ruled grid and one hatched slab. */
function Ground({ n, label, children, id }: { n: string; label: string; children: React.ReactNode; id: string }) {
  return (
    <section aria-labelledby={id} className="relative isolate overflow-hidden bg-[#e6e4dc] px-5 py-16 text-[#090909] md:px-10 md:py-24">
      <div aria-hidden="true" className="absolute inset-0 -z-10 bg-[linear-gradient(rgba(9,9,9,0.045)_1px,transparent_1px),linear-gradient(90deg,rgba(9,9,9,0.045)_1px,transparent_1px)] bg-[size:24px_24px]" />
      <div aria-hidden="true" className="absolute right-[8%] top-0 -z-10 h-[70%] w-[22%] bg-[repeating-linear-gradient(135deg,rgba(9,9,9,0.06)_0_1px,transparent_1px_7px)] [clip-path:polygon(0_0,100%_0,100%_100%,0_78%)]" />
      <div className={WRAP}>
        <Eyebrow n={n} on="cream">{label}</Eyebrow>
        {children}
      </div>
    </section>
  );
}

/** True once the element has scrolled into view. */
function useStart<T extends Element>() {
  const ref = useRef<T>(null);
  const seen = useInView(ref, { once: true, margin: "-120px" });
  return [ref, seen] as const;
}

function useTyped(text: string, start: boolean, calm: boolean, speed = 70) {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!start || calm) return;
    const id = setInterval(() => setN((v) => Math.min(text.length, v + 1)), speed);
    return () => clearInterval(id);
  }, [start, calm, text, speed]);
  return calm ? text : text.slice(0, n);
}

/* ------------------------------------------------------------------------------------------ */

const DW = 420;
const DH = 120;

/** 1 · FOUNDING40 types itself into a checkout box, and the giant $19 dissolves into $11.40. */
export function PricingCodeDissolve() {
  const calm = useCalm();
  const [ref, seen] = useStart<HTMLDivElement>();
  const typed = useTyped(FOUNDING_CODE, seen, calm, 110);
  const progress = useMotionValue(0);
  const applied = typed === FOUNDING_CODE;
  useEffect(() => {
    if (calm) progress.set(1);
    else if (applied) animate(progress, 1, { duration: 1.8, ease: "linear", delay: 0.3 });
  }, [applied, calm, progress]);
  const build = useCallback((family: string) => ({ from: textPoints(`$${pro.monthly}`, DW, DH, family, 112), to: textPoints(formatPrice(foundingPrice(pro)), DW, DH, family, 112) }), []);

  return (
    <Ground n="1" label="The price" id="price-1">
      <div ref={ref} className="mt-10 grid gap-12 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,0.75fr)] lg:items-end">
        <div>
          <h2 id="price-1" className={`max-w-[12ch] ${HERO}`}>The first 20 pay less. For good.</h2>
          <div className="mt-10 max-w-[760px]">
            <DissolveCanvas width={DW} height={DH} build={build} progress={progress} label={`Pro: $${pro.monthly} a month, ${formatPrice(foundingPrice(pro))} with the founding code.`} />
          </div>
          <p className={`mt-2 text-black/60 ${LABEL}`}>Pro, a month · {applied ? "with the code" : "list price"}</p>
        </div>
        <div className="flex flex-col gap-8">
          <div className="border-2 border-[#090909] bg-[#090909] p-5 text-[#eceae3] shadow-[10px_10px_0_0_#090909]">
            <p className={`text-[#eceae3]/60 ${LABEL}`}>Checkout · promo code</p>
            <p className="mt-3 flex min-h-14 items-center border-2 border-[#eceae3]/40 px-4 font-mono text-2xl tracking-[0.14em]">
              {typed}
              {!applied && <span aria-hidden="true" className="ml-1 inline-block h-6 w-3 bg-[#eceae3]" />}
            </p>
            <p className={`mt-3 ${LABEL} ${applied ? "text-[#eceae3]" : "text-[#eceae3]/40"}`}>{applied ? "40% off Pro or Team, as long as you stay" : "Typing…"}</p>
          </div>
          <dl className={`grid grid-cols-2 gap-6 ${LABEL}`}>
            <div><dt className="text-black/60">Team with the code</dt><dd className="mt-2 font-pixel text-4xl normal-case tracking-[-0.06em]">{formatPrice(foundingPrice(team))}</dd></div>
            <div><dt className="text-black/60">Free</dt><dd className="mt-2 font-pixel text-4xl normal-case tracking-[-0.06em]">$0</dd><dd className="mt-1 text-black/60">No card</dd></div>
          </dl>
          <Link href={appHref("/sign-up")} className={plainPrimary}>Start free {arrow}</Link>
        </div>
      </div>
    </Ground>
  );
}

/* ------------------------------------------------------------------------------------------ */

// Spotlight stops on the real Costs page (example data), in percent of the picture; after them the light lands on the price tag.
const BILL = [
  { label: "Your agent this month", line: "$78.97 on models. Example data.", box: { x: 1.2, y: 10, w: 19.6, h: 13.5 } },
  { label: "The one that eats it", line: "gpt-4.1 is 80% of spend.", box: { x: 79.2, y: 10, w: 19.6, h: 13.5 } },
  { label: "Every day of it", line: "A bar per day, so the expensive day has a date.", box: { x: 1.2, y: 26, w: 97.6, h: 29.5 } },
  { label: "Which agent, which model", line: "Spend split by model and by agent.", box: { x: 1.2, y: 57.6, w: 97.6, h: 40.4 } },
] as const;

/** 2 · A spotlight walks the real Costs page, then lands on the one number that is ours: $19. */
export function PricingBillSpotlight() {
  const calm = useCalm();
  const steps = BILL.length + 1;
  const [at, setAt] = useState(0);
  useEffect(() => {
    if (calm) return;
    const id = setInterval(() => setAt((n) => (n + 1) % steps), 2600);
    return () => clearInterval(id);
  }, [calm, steps]);
  const onTag = at === BILL.length;
  const b = onTag ? { x: 30, y: 30, w: 40, h: 40 } : BILL[at].box;

  return (
    <Ground n="2" label="The price" id="price-2">
      <div className="mt-10 flex flex-col justify-between gap-6 md:flex-row md:items-end">
        <h2 id="price-2" className={`max-w-[13ch] ${HERO}`}>Find what your agent burns.</h2>
        <p className={`max-w-sm text-black/75 ${BODY}`}>The real Costs page, on the demo project. Watching it costs one flat price.</p>
      </div>
      <div className="mt-12 grid gap-8 lg:grid-cols-[1fr_17rem] lg:items-stretch">
        <figure className="relative border-2 border-[#090909] bg-[#090909]">
          <div className="relative overflow-hidden">
            <Image src="/images/product-screens/costs-2.webp" alt="The Costs page: total cost, cost per trace and per day, a bar for every day, and spend by model and by agent." width={2000} height={1101} sizes="(min-width: 1280px) 960px, 100vw" className="block h-auto w-full" />
            <motion.div aria-hidden="true" className="pointer-events-none absolute outline-2 outline-[#eceae3] [box-shadow:0_0_0_200vmax_rgba(9,9,9,0.66)]" initial={false}
              animate={{ left: `${b.x}%`, top: `${b.y}%`, width: `${b.w}%`, height: `${b.h}%`, opacity: onTag ? 0 : 1 }} transition={{ duration: calm ? 0 : 0.7, ease: EASE }} />
          </div>
          <figcaption className={`flex justify-between px-4 py-3 text-[#eceae3]/55 ${LABEL}`}><span>Costs · support-agent · 30 days</span><span>Example data</span></figcaption>
        </figure>
        <div className="flex flex-col justify-between gap-8">
          <AnimatePresence mode="wait">
            <motion.div key={at} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} transition={{ duration: 0.3, ease: EASE }} aria-live="polite">
              <p className={`text-black/60 ${LABEL}`}>{onTag ? "Uncoil, watching all of it" : BILL[at].label}</p>
              <p className="mt-3 text-[17px] leading-7">{onTag ? `Pro: ${pro.spans} spans a month, alerts when spend jumps.` : BILL[at].line}</p>
            </motion.div>
          </AnimatePresence>
          <motion.div animate={{ scale: onTag ? 1.06 : 1, rotate: onTag ? -2 : 0 }} transition={{ duration: 0.5, ease: EASE }}
            className={`origin-bottom-left border-2 border-[#090909] p-5 transition-colors duration-500 ${onTag ? "bg-[#f4d44d] shadow-[8px_8px_0_0_#090909]" : "bg-[#eceae3]"}`}>
            <p className={LABEL}>Uncoil Pro</p>
            <p className={`mt-2 text-[6rem] ${BIG}`}>${pro.monthly}</p>
            <p className={`mt-2 ${LABEL}`}>a month, flat · Free needs no card</p>
          </motion.div>
          <Link href={appHref("/sign-up")} className={LINK}>Start free <ArrowRight className="size-3.5" aria-hidden="true" /></Link>
        </div>
      </div>
      <ol className="mt-8 flex gap-2" aria-label="Spotlight stops">
        {Array.from({ length: steps }, (_, i) => (
          <li key={i}><button type="button" onClick={() => setAt(i)} aria-label={`Stop ${i + 1}`} aria-pressed={i === at} className={`block h-2 w-10 ${i === at ? "bg-[#090909]" : "bg-black/20"}`} /></li>
        ))}
      </ol>
    </Ground>
  );
}

/* ------------------------------------------------------------------------------------------ */

// The real step names of the demo project, cycled as a stream of spans arriving.
const STEP_NAMES = ["support-agent", "gpt-4.1-mini", "get_customer", "lookup_order", "gpt-4.1", "order-status", "refund-agent", "issue_refund"] as const;

/** 3 · A giant counter runs to 10,000 spans while the bill beside it never moves off $0. */
export function PricingFreeCounter() {
  const calm = useCalm();
  const [ref, seen] = useStart<HTMLDivElement>();
  const [ran, setRan] = useState(0);
  useEffect(() => {
    if (calm || !seen) return;
    const controls = animate(0, free.spanLimit, { duration: 3.2, ease: [0.3, 0, 0.2, 1], onUpdate: (v) => setRan(Math.round(v)) });
    return () => controls.stop();
  }, [seen, calm]);
  const count = calm ? free.spanLimit : ran;
  const full = count >= free.spanLimit;
  const rows = Array.from({ length: 7 }, (_, i) => {
    const n = Math.max(0, count - i * 37);
    return { n, name: STEP_NAMES[(n * 7) % STEP_NAMES.length] };
  });

  return (
    <Ground n="3" label="The price" id="price-3">
      <div ref={ref} className="mt-10 grid gap-10 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,0.6fr)]">
        <div>
          <h2 id="price-3" className={`max-w-[14ch] ${HERO}`}>Your first {free.spans} steps are free.</h2>
          <div className="mt-10 flex flex-wrap items-end gap-x-10 gap-y-4">
            <div>
              <p className={`text-black/60 ${LABEL}`}>Spans this month</p>
              <p className={`mt-2 text-[clamp(5rem,13vw,11rem)] tabular-nums ${BIG}`}>{count.toLocaleString("en-US")}</p>
            </div>
            <div>
              <p className={`text-black/60 ${LABEL}`}>Your bill</p>
              <p className={`mt-2 bg-[#f4d44d] px-3 text-[clamp(5rem,13vw,11rem)] ${BIG}`}>$0</p>
            </div>
          </div>
          <motion.p initial={false} animate={{ opacity: full ? 1 : 0, y: full ? 0 : 12 }} transition={{ duration: 0.5, ease: EASE }} className="mt-8 font-pixel text-[clamp(1.8rem,3vw,2.8rem)] leading-none tracking-[-0.05em]">
            After that, ${pro.monthly} a month. Flat. No card until then.
          </motion.p>
        </div>
        <div className="flex flex-col gap-6">
          <div className="border-2 border-[#090909] bg-[#090909] p-4 font-mono text-[12px] leading-6 text-[#eceae3] shadow-[10px_10px_0_0_#090909]" aria-hidden="true">
            <p className={`mb-2 text-[#eceae3]/55 ${LABEL}`}>Spans arriving · example</p>
            {rows.map((r, i) => (
              <p key={i} className={`flex justify-between ${i === 0 ? "text-[#eceae3]" : "text-[#eceae3]/45"}`}>
                <span>{r.name}</span><span className="tabular-nums">#{r.n.toLocaleString("en-US")}</span>
              </p>
            ))}
          </div>
          <p className={`text-black/70 ${BODY}`}>A span is one step: a model call, a tool call. {free.spans} a month, kept {free.retention}.</p>
          <Link href={appHref("/sign-up")} className={plainPrimary}>Start free {arrow}</Link>
        </div>
      </div>
    </Ground>
  );
}

/* ------------------------------------------------------------------------------------------ */

const STAGES = [
  { plan: free, when: "Day one", what: "Your first run, every step of it.", src: "/images/product-screens/trace-2.webp", w: 2000, h: 958, alt: "A failed run in the trace viewer with the broken step marked red." },
  { plan: pro, when: "It's live", what: "Alerts when a tool starts failing or spend jumps.", src: "/images/product-screens/alerts-2.webp", w: 2000, h: 952, alt: "The Alerts page: rules on tool errors, error rate, latency and daily spend, and recent alerts." },
  { plan: team, when: "The team joins", what: "Every run, for up to ten people, kept 90 days.", src: "/images/product-screens/tracing-2.webp", w: 2000, h: 985, alt: "The Tracing page: error rate, latency and cost, traces over time and grouped errors." },
] as const;

/** 4 · The price grows with the agent: a giant price steps $0, $19, $39 while the real screen it buys slides in. */
export function PricingGrowsWithYou() {
  const calm = useCalm();
  const [at, setAt] = useState(0);
  useEffect(() => {
    if (calm) return;
    const id = setInterval(() => setAt((n) => (n + 1) % STAGES.length), 3200);
    return () => clearInterval(id);
  }, [calm]);
  const s = STAGES[at];

  return (
    <Ground n="4" label="The price" id="price-4">
      <h2 id="price-4" className={`mt-10 max-w-[16ch] ${HERO}`}>Same product. Bigger agent.</h2>
      <div className="mt-12 grid gap-10 lg:grid-cols-[22rem_1fr] lg:items-center">
        <div>
          <AnimatePresence mode="wait">
            <motion.div key={at} initial={{ opacity: 0, y: 40 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -40 }} transition={{ duration: 0.45, ease: EASE }} aria-live="polite">
              <p className={`text-black/60 ${LABEL}`}>{s.when} · {s.plan.name}</p>
              <p className={`mt-3 text-[clamp(6rem,12vw,10rem)] ${BIG}`}>${s.plan.monthly}</p>
              <p className="mt-4 text-[17px] leading-7">{s.what}</p>
              <p className={`mt-3 text-black/60 ${LABEL}`}>{s.plan.spans} spans · kept {s.plan.retention} · {s.plan.members} {s.plan.members === "1" ? "seat" : "seats"}</p>
            </motion.div>
          </AnimatePresence>
          <ol className="mt-8 grid grid-cols-3 gap-2" aria-label="Plans">
            {STAGES.map((st, i) => (
              <li key={st.plan.id}>
                <button type="button" onClick={() => setAt(i)} aria-pressed={i === at} className={`w-full border-t-4 pt-2 text-left ${LABEL} ${i === at ? "border-[#f4d44d] text-[#090909]" : "border-black/20 text-black/45"}`}>{st.plan.name}</button>
              </li>
            ))}
          </ol>
          <Link href="/pricing" className={`mt-6 ${LINK}`}>Compare every plan <ArrowRight className="size-3.5" aria-hidden="true" /></Link>
        </div>
        <div className="relative [perspective:1600px]">
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.figure key={at} initial={{ opacity: 0, x: 80, rotateY: -8 }} animate={{ opacity: 1, x: 0, rotateY: 0 }} exit={{ opacity: 0, x: -80, rotateY: 8 }} transition={{ duration: 0.6, ease: EASE }}
              className="border-2 border-[#090909] bg-[#090909] shadow-[14px_14px_0_0_#090909]">
              <Image src={s.src} alt={s.alt} width={s.w} height={s.h} sizes="(min-width: 1280px) 860px, 100vw" className="block h-auto w-full" />
              <figcaption className={`px-4 py-3 text-[#eceae3]/55 ${LABEL}`}>Real product · example data</figcaption>
            </motion.figure>
          </AnimatePresence>
        </div>
      </div>
    </Ground>
  );
}

/* ------------------------------------------------------------------------------------------ */

// The demo run's own model cost as the trace view shows it, and its step count.
const RUN_COST = 0.00332;
const RUN_SPANS = 5;
const WATCH_COST = pricePerSpan(pro) * RUN_SPANS;

/** 5 · Two bars race: what the example run cost in model calls, and what watching it costs on Pro. */
export function PricingRunVsWatch() {
  const calm = useCalm();
  const [ref, seen] = useStart<HTMLDivElement>();
  const go = calm || seen;

  return (
    <Ground n="5" label="The price" id="price-5">
      <div ref={ref} className="mt-10 flex flex-col justify-between gap-6 md:flex-row md:items-end">
        <h2 id="price-5" className={`max-w-[14ch] ${HERO}`}>Watching a run costs less than running it.</h2>
        <p className={`max-w-sm text-black/75 ${BODY}`}>One real run from the demo project, 5 steps. Pro is ${pro.monthly} for {pro.spans} spans, so a step costs ${pricePerSpan(pro).toFixed(6)}.</p>
      </div>
      <div className="mt-14 grid gap-10">
        {[
          { label: "The run, in model calls", value: RUN_COST, width: 1, ink: "bg-[#090909]", digits: 5, note: "order-status · example data" },
          { label: "Watching it on Uncoil Pro", value: WATCH_COST, width: WATCH_COST / RUN_COST, ink: "bg-[#f4d44d] border-2 border-[#090909]", digits: 6, note: `${RUN_SPANS} spans` },
        ].map((bar, i) => (
          <div key={bar.label}>
            <p className={`flex justify-between ${LABEL}`}><span>{bar.label}</span><span className="text-black/60">{bar.note}</span></p>
            <div className="mt-3 flex items-center gap-6">
              <div className="h-20 flex-1 md:h-24">
                <motion.div className={`h-full ${bar.ink}`} initial={false} animate={{ width: go ? `${bar.width * 100}%` : "0%" }} transition={{ duration: calm ? 0 : 1.4, delay: calm ? 0 : i * 0.5, ease: EASE }} />
              </div>
              <p className={`w-[11ch] text-right text-[clamp(2.4rem,5vw,4.5rem)] tabular-nums ${BIG}`}>${bar.value.toFixed(bar.digits)}</p>
            </div>
          </div>
        ))}
      </div>
      <div className="mt-14 flex flex-wrap items-center justify-between gap-6 border-t-2 border-[#090909] pt-8">
        <p className="font-pixel text-[clamp(1.6rem,2.6vw,2.4rem)] leading-none tracking-[-0.05em]">Free covers your first {free.spans}. No card.</p>
        <Link href={appHref("/sign-up")} className={plainPrimary}>Start free {arrow}</Link>
      </div>
    </Ground>
  );
}

export const PRICING_TAKES = [PricingCodeDissolve, PricingBillSpotlight, PricingFreeCounter, PricingGrowsWithYou, PricingRunVsWatch] as const;
