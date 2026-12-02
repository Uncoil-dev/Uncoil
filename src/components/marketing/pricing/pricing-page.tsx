"use client";

import { appHref } from "@/lib/app-links";
import Link from "next/link";
import { Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import { AnimatePresence, motion, useInView, useReducedMotion } from "framer-motion";
import { Reveal } from "@/components/marketing/landing/reveal";
import { pricingCheckoutHref, type BillingInterval } from "@/lib/billing-links";
import { formatPrice, monthlyPrice, planForSpans, plans, type Plan } from "@/lib/pricing-plans";
import { getCopy, type Locale } from "@/lib/i18n";
import { PricingTop } from "./pricing-tops";
import { PricingSecond, PricingVariant } from "./pricing-pages";
import { PricingHero } from "./pricing-heros";
import { PricingProof } from "./pricing-proof";
import { PricingVersus } from "./pricing-versus";
import { PricingSetup } from "./pricing-setup";
import { PricingExit } from "./pricing-exit";
import { PricingDetails } from "./pricing-details";
import { PricingQuestions } from "./pricing-questions";

type PricingCopy = ReturnType<typeof getCopy>["pricing"];

function format(n: number) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1).replace(/\.0$/, "")}m`;
  if (n >= 1000) return `${Math.round(n / 1000)}k`;
  return String(n);
}

/** Runs per month on a log scale: slider 0..100 -> 100..300,000 */
const MIN_RUNS = 100;
const MAX_RUNS = 300_000;
const runsFromSlider = (v: number) => {
  const raw = MIN_RUNS * Math.pow(MAX_RUNS / MIN_RUNS, v / 100);
  const step = raw < 1000 ? 10 : raw < 10_000 ? 100 : 1000;
  return Math.round(raw / step) * step;
};
const sliderFromRuns = (runs: number) => Math.round((Math.log(runs / MIN_RUNS) / Math.log(MAX_RUNS / MIN_RUNS)) * 100);

// Runs are kept as typed by a preset, so "Side project" shows 3,000 and not the nearest slider stop.
type EstimateState = { runs: number; steps: number };

function estimateSpans({ runs, steps }: EstimateState) {
  return runs * steps;
}

function Calculator({ value, onChange, interval, locale, t }: { value: EstimateState; onChange: (v: EstimateState) => void; interval: BillingInterval; locale: Locale; t: PricingCopy }) {
  const c = t.calc;
  const { runs, steps } = value;
  const spans = estimateSpans(value);
  const match = planForSpans(spans);
  const reduce = useReducedMotion();
  const pct = Math.min(100, (Math.log10(Math.max(spans, 5_000) / 5_000) / Math.log10(2_000_000 / 5_000)) * 100);
  const over = !match;
  const numberLocale = locale === "de" ? "de-DE" : locale === "no" ? "nb-NO" : "en-US";
  const priceLabel = over ? c.custom : match.id === "free" ? c.free : formatPrice(monthlyPrice(match, interval));

  return (
    <section className="relative overflow-hidden bg-[#090909] px-5 mk-section text-[#eceae3] md:px-10" aria-labelledby="calc-title">
      <div className="mx-auto grid max-w-[1320px] gap-10 lg:grid-cols-[0.9fr_1.1fr]">
        <Reveal>
          <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-white/50">{c.eyebrow}</p>
          <h2 id="calc-title" className="mt-5 font-pixel mk-h2 leading-[0.92] tracking-[-0.07em]">{c.title}</h2>
          <p className="mt-6 max-w-md text-base leading-7 text-white/70">{c.body}</p>
          <Link href="/tools/ai-observability-cost-calculator" className="mt-6 inline-flex min-h-11 items-center gap-2 font-mono text-[11px] uppercase tracking-[0.14em] text-[#f4d44d] underline-offset-4 hover:underline">{c.compare}<ArrowRight className="size-4" aria-hidden="true" /></Link>
        </Reveal>

        <Reveal delay={0.1} className="border border-white/20 bg-[#090909]">
          <div className="grid gap-8 p-6 md:p-8">
            <div>
              <div className="flex items-baseline justify-between font-mono text-[10px] uppercase tracking-[0.14em] text-white/55">
                <label htmlFor="runs-per-month">{c.runs}</label>
                <output htmlFor="runs-per-month" className="font-pixel text-3xl normal-case tracking-[-0.05em] text-[#eceae3]">{runs.toLocaleString(numberLocale)}</output>
              </div>
              <input id="runs-per-month" type="range" min={0} max={100} value={sliderFromRuns(runs)} onChange={(e) => onChange({ ...value, runs: runsFromSlider(Number(e.target.value)) })} className="pricing-range mt-4 w-full" aria-valuetext={`${runs.toLocaleString(numberLocale)} ${c.runs}`} />
            </div>
            <div>
              <div className="flex items-baseline justify-between font-mono text-[10px] uppercase tracking-[0.14em] text-white/55">
                <label htmlFor="steps-per-run">{c.steps}</label>
                <output htmlFor="steps-per-run" className="font-pixel text-3xl normal-case tracking-[-0.05em] text-[#eceae3]">{steps}</output>
              </div>
              <input id="steps-per-run" type="range" min={1} max={40} value={steps} onChange={(e) => onChange({ ...value, steps: Number(e.target.value) })} className="pricing-range mt-4 w-full" aria-valuetext={`${steps} ${c.steps}`} />
            </div>

            <div className="flex flex-wrap gap-2" role="group" aria-label={c.examples}>
              {c.presets.map(([label, r, st]) => (
                <button key={label} type="button" onClick={() => onChange({ runs: r, steps: st })} className="min-h-11 border border-white/30 px-4 font-mono text-[10px] uppercase tracking-[0.12em] hover:bg-[#f4d44d] hover:text-black">
                  {label}
                </button>
              ))}
            </div>

            <div className="border-t border-white/15 pt-8">
              <div className="flex items-end justify-between gap-4">
                <div>
                  <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-white/55">{c.price}</p>
                  <div className="mt-2 flex h-[4.5rem] items-end gap-2 overflow-hidden md:h-20" aria-live="polite">
                    <AnimatePresence mode="popLayout" initial={false}>
                      <motion.span key={priceLabel} initial={reduce ? false : { y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -40, opacity: 0 }} className="font-pixel text-6xl leading-none tracking-[-0.07em] text-[#f4d44d] md:text-7xl">
                        {priceLabel}
                      </motion.span>
                    </AnimatePresence>
                    {!over && match.id !== "free" && <span className="pb-2 font-mono text-[10px] uppercase text-white/50">{t.perMonth}</span>}
                  </div>
                  <p className="mt-2 font-mono text-[9px] uppercase tracking-[0.12em] text-white/45">
                    {format(spans)} {c.spans} · {c.summary(runs.toLocaleString(numberLocale), steps)}
                    {interval === "annual" && !over && match.id !== "free" ? ` · ${c.annualNote}` : ""}
                  </p>
                </div>
                <div className="text-right" aria-live="polite">
                  <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-white/55">{c.bestFit}</p>
                  <p className="mt-2 bg-[#f4d44d] px-3 py-1 font-pixel text-3xl tracking-[-0.05em] text-black">{match ? match.name : t.enterprise.name}</p>
                </div>
              </div>

              <div className="relative mt-10 h-10" aria-hidden="true">
                <div className="absolute inset-x-0 top-4 flex gap-[2px]">
                  {Array.from({ length: 48 }, (_, i) => (
                    <span key={i} className={`h-4 flex-1 ${((i + 1) / 48) * 100 <= pct ? "bg-[#f4d44d]" : "bg-white/15"}`} />
                  ))}
                </div>
                {plans.map((plan) => {
                  const at = (Math.log10(plan.spanLimit / 5_000) / Math.log10(2_000_000 / 5_000)) * 100;
                  return (
                    <span key={plan.id} className="absolute top-0 -translate-x-full font-mono text-[9px] uppercase tracking-[0.1em] text-white/60" style={{ left: `${at}%` }}>
                      {plan.name} · {plan.spans}
                      <span className="absolute -bottom-3 right-0 h-3 w-px bg-white/50" />
                    </span>
                  );
                })}
              </div>
              <p className="mt-8 text-sm leading-6 text-white/65">{over ? c.over : match.id === "free" ? c.fitsFree : c.covers(match.name, match.spans)}</p>
              <Link
                href={over ? "/contact" : match.id === "free" ? appHref("/sign-up") : appHref(pricingCheckoutHref(match.id, interval))}
                className="group mt-6 inline-flex items-center gap-3 bg-[#f4d44d] px-6 py-4 font-mono text-[11px] uppercase tracking-[0.14em] text-black hover:bg-white"
              >
                {over ? c.talk : match.id === "free" ? t.startFree : t.getPlan(match.name)}
                <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
              </Link>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}

const sampleKinds = [
  ["AGENT", "support-agent"],
  ["LLM", "chat"],
  ["TOOL", "order.lookup"],
  ["TOOL", "docs.search"],
  ["LLM", "chat · retry"],
  ["TOOL", "refund.issue"],
] as const;

/** One run, counted row by row, so "what is a span" is something you watch instead of read. */
function SpanCounter({ t }: { t: PricingCopy }) {
  const reduce = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, amount: 0.4 });
  const [count, setN] = useState(0);
  const n = reduce ? sampleKinds.length : count;
  useEffect(() => {
    if (!inView || reduce) return;
    const id = window.setInterval(() => setN((v) => (v >= sampleKinds.length ? v : v + 1)), 450);
    return () => window.clearInterval(id);
  }, [inView, reduce]);
  return (
    <section className="border-y-2 border-black bg-[#eceae3] px-5 mk-section text-black md:px-10" aria-labelledby="span-title">
      <div className="mx-auto grid max-w-[1320px] items-center gap-10 lg:grid-cols-2">
        <Reveal>
          <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-black/50">{t.spanEyebrow}</p>
          <h2 id="span-title" className="mt-5 font-pixel mk-h2 leading-[0.92] tracking-[-0.07em]">{t.spanTitle}</h2>
          <p className="mt-6 max-w-md text-base leading-7 text-black/70">{t.spanBody}</p>
        </Reveal>
        <div ref={ref} className="border-2 border-black bg-[#090909] font-mono text-[11px] text-[#eceae3]">
          <div className="flex items-center justify-between border-b border-white/15 px-4 py-3 text-[9px] uppercase tracking-[0.14em] text-white/55">
            <span>run_9f3a</span>
            <span className="flex items-center gap-2 text-[#f4d44d]"><span className="font-pixel text-2xl normal-case tracking-[-0.05em]" aria-live="polite">{n}</span>{t.spanCounted(n)}</span>
          </div>
          <ul className="px-4 py-3">
            {sampleKinds.map(([kind, name], i) => {
              const meta = t.runMeta[i];
              return (
                <li key={name} className={`grid grid-cols-[48px_1fr_auto] items-center gap-3 border-b border-white/10 py-3 last:border-0 transition-opacity duration-300 ${i < n ? "opacity-100" : "opacity-15"} ${i === 5 ? "text-[#f4d44d]" : ""}`}>
                  <span className="text-[9px] tracking-[0.1em] text-white/55">{kind}</span>
                  <span>{name}</span>
                  <span className="text-white/45">{meta}</span>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </section>
  );
}

function Compare({ interval, recommended, t }: { interval: BillingInterval; recommended: Plan["id"] | null; t: PricingCopy }) {
  // Highlight the column the calculator picked; Pro is the default highlight until then.
  const hot = recommended ?? "pro";
  const columnTint = (id: Plan["id"]) => (id === hot ? "bg-[#f4d44d]/25" : "");
  return (
    <section className="bg-[#eceae3] px-5 mk-section text-black md:px-10" aria-labelledby="compare-title">
      <div className="mx-auto max-w-[1320px]">
        <Reveal>
          <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-black/50">{t.compareEyebrow}</p>
          <h2 id="compare-title" className="mt-5 font-pixel mk-h2 leading-[0.92] tracking-[-0.07em]">{t.compareTitle}</h2>
          <p className="mt-5 max-w-xl text-base leading-7 text-black/70">{t.compareLede}</p>
        </Reveal>
        <div className="mk-gap overflow-x-auto border-2 border-black">
          <table className="w-full border-collapse text-left md:min-w-[720px]">
            <caption className="sr-only">{t.compareCaption}</caption>
            <thead>
              <tr className="bg-black text-[#eceae3]">
                <th scope="col" className="p-2.5 font-mono text-[8px] font-normal uppercase tracking-[0.1em] text-white/55 md:px-5 md:py-3.5 md:text-[10px] md:tracking-[0.14em]">{t.capability}</th>
                {plans.map((plan) => (
                  <th key={plan.id} scope="col" className={`border-l border-white/20 p-2 md:px-5 md:py-3.5 ${plan.id === hot ? "bg-[#f4d44d] text-black" : ""}`}>
                    <span className="block font-pixel text-base tracking-[-0.05em] md:text-3xl">{plan.name}</span>
                    <span className="mt-1 block font-mono text-[8px] font-normal uppercase tracking-[0.04em] opacity-60 md:text-[10px] md:tracking-[0.1em]">{formatPrice(monthlyPrice(plan, interval))}<span className="hidden md:inline"> {t.perMonth}</span></span>
                  </th>
                ))}
              </tr>
            </thead>
            {t.compareGroups.map((group) => (
              <tbody key={group.title}>
                <tr className="border-t-2 border-black bg-black/[0.06]">
                  <th scope="colgroup" colSpan={4} className="px-2.5 py-2.5 font-mono text-[9px] font-normal uppercase tracking-[0.16em] text-black/60 md:px-5 md:text-[10px]">{group.title}</th>
                </tr>
                {group.rows.map(([label, free, pro, team, note]) => (
                  <tr key={label} className="group border-t border-black/25 hover:bg-[#f4d44d]/40">
                    <th scope="row" className="p-2.5 align-top text-xs font-medium leading-4 md:px-5 md:py-3.5 md:text-sm md:leading-normal">
                      {label}
                      {note && <span className="mt-1 block text-[10px] font-normal leading-4 text-black/55 md:max-w-[26ch] md:text-xs">{note}</span>}
                    </th>
                    {([["free", free], ["pro", pro], ["team", team]] as const).map(([id, cell]) => (
                      <td key={id} className={`border-l border-black/25 p-2 align-top font-mono md:px-5 md:py-3.5 ${columnTint(id)} ${cell === "—" ? "text-black/30" : ""} ${cell.length > 14 ? "text-[10px] leading-4 md:text-xs" : "text-[9px] uppercase tracking-[0.02em] md:text-[11px] md:tracking-[0.06em]"}`}>
                        {cell === t.included ? <span className="flex items-center gap-2"><span className="size-2 bg-black" /><span className="sr-only md:not-sr-only">{t.included}</span></span> : cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            ))}
            <tfoot>
              <tr className="border-t-2 border-black">
                <td className="hidden p-2.5 md:table-cell md:px-5 md:py-4" />
                {plans.map((plan) => (
                  <td key={plan.id} className={`border-l border-black/25 p-2 md:px-5 md:py-4 ${columnTint(plan.id)}`}>
                    <Link
                      href={plan.id === "free" ? appHref("/sign-up") : appHref(pricingCheckoutHref(plan.id, interval))}
                      className={`flex min-h-11 items-center justify-between gap-2 px-2 font-mono text-[9px] uppercase tracking-[0.1em] md:px-4 md:text-[10px] ${plan.id === hot ? "bg-black text-[#f4d44d] hover:bg-white hover:text-black" : "border-2 border-black hover:bg-black hover:text-white"}`}
                    >
                      <span>{plan.id === "free" ? t.startFree : t.getPlan(plan.name)}</span>
                      <ArrowRight className="hidden size-4 md:block" aria-hidden="true" />
                    </Link>
                  </td>
                ))}
              </tr>
            </tfoot>
          </table>
        </div>
        <p className="mt-5 font-mono text-[10px] uppercase tracking-[0.12em] text-black/55">
          {t.enterprise.name}: <Link href="/contact" className="underline underline-offset-4 hover:text-black">{t.enterprise.cta}</Link>
          {" / "}
          <Link href="/how-we-work" className="underline underline-offset-4 hover:text-black">{t.howWeWork}</Link>
        </p>
      </div>
    </section>
  );
}

/**
 * Interactive part of /pricing. Below-the-fold sections sit in their own Suspense boundaries so React hydrates them
 * in separate, interruptible chunks after the header and plans, and `children` carries the server-rendered static sections.
 */
export function PricingPage({ locale = "en", founding = false, children }: { locale?: Locale; founding?: boolean; children?: ReactNode }) {
  const t = getCopy(locale).pricing;
  const [interval, setInterval] = useState<BillingInterval>("monthly");
  const [estimate, setEstimate] = useState<EstimateState | null>(null);
  const recommended = estimate ? planForSpans(estimateSpans(estimate))?.id ?? null : null;
  // Design takes under review: /pricing?v=1 to ?v=5 show a whole page each.
  const [variant, setVariant] = useState(0);
  const [hero, setHero] = useState(6);
  const [second, setSecond] = useState(0);
  const [proof, setProof] = useState(4);
  const [versus, setVersus] = useState(2);
  const [setup, setSetup] = useState(1);
  const [exit, setExit] = useState(2);
  const [details, setDetails] = useState(4);
  const [unfold, setUnfold] = useState(false);
  const [faq, setFaq] = useState(0);
  useEffect(() => {
    const id = window.setTimeout(() => {
      const q = new URLSearchParams(window.location.search);
      setVariant(Number(q.get("v")) || 0);
      setHero(Number(q.get("top")) || 6);
      setSecond(Number(q.get("s2")) || 0);
      setProof(Number(q.get("proof")) || 4);
      setVersus(Number(q.get("vs")) || 2);
      setSetup(Number(q.get("setup")) || 1);
      setExit(Number(q.get("exit")) || 2);
      setDetails(Number(q.get("details")) || 4);
      setUnfold(q.has("open"));
      setFaq(Number(q.get("faq")) || 0);
    }, 0);
    return () => window.clearTimeout(id);
  }, []);
  if (variant > 0) return <PricingVariant variant={variant} interval={interval} onInterval={setInterval} t={t} founding={founding} />;

  return (
    <div className="overflow-x-clip bg-[#090909]">
      {hero > 0 ? <PricingHero n={hero} interval={interval} onInterval={setInterval} t={t} founding={founding} /> : <PricingTop interval={interval} onInterval={setInterval} t={t} founding={founding} recommended={recommended} />}
      {second > 0 && <PricingSecond n={second} interval={interval} t={t} />}
      {proof > 0 && <PricingProof n={proof} />}
      {versus > 0 && <PricingVersus n={versus} />}
      {setup > 0 && <PricingSetup n={setup} />}
      {exit > 0 && <PricingExit n={exit} />}
      {details > 0 && <PricingDetails n={details} t={t} open={unfold} />}
      {faq > 0 && <PricingQuestions n={faq} t={t} founding={founding} />}

      <Suspense>
        <Calculator value={estimate ?? { runs: 8000, steps: 8 }} onChange={setEstimate} interval={interval} locale={locale} t={t} />
      </Suspense>
      <Suspense>
        <SpanCounter t={t} />
      </Suspense>
      <Suspense>
        <Compare interval={interval} recommended={recommended} t={t} />
      </Suspense>
      <Suspense>{children}</Suspense>
    </div>
  );
}
