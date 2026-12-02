"use client";

import Link from "next/link";
import { useRef, useState, type ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import { appHref } from "@/lib/app-links";
import { pricingCheckoutHref, type BillingInterval } from "@/lib/billing-links";
import { formatPrice, monthlyPrice, planForSpans, plans, type Plan } from "@/lib/pricing-plans";
import { getCopy } from "@/lib/i18n";
import { spritePaths } from "@/components/marketing/home/kit";
import { YELLOW, flag, pines, type Scene } from "@/components/marketing/home/pixels";
import { groundArt, robotInFront } from "@/components/marketing/home/hero-art";
import { landscapeUnder } from "@/components/marketing/home/sky";
import { useCalm } from "@/components/marketing/home/use-calm";
import { useGridCanvas } from "@/components/marketing/home/use-grid";
import { BODY, H3, HERO, LABEL, primary, secondary } from "@/components/marketing/home/ui";
import { TrailScene } from "@/components/marketing/chrome/trail-scene";

type PricingCopy = ReturnType<typeof getCopy>["pricing"];
type TopProps = { interval: BillingInterval; onInterval: (v: BillingInterval) => void; t: PricingCopy; founding: boolean };

const WRAP = "mx-auto w-full max-w-[1360px] px-5 md:px-10";
const FEATURED = "pro";
const ring = "focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-[-2px] focus-visible:outline-[#f4d44d]";

// One 12x12 sprite per plan: a single stone, a flag, a stack.
const PLAN_ICONS: Record<string, readonly string[]> = {
  free: ["............", "............", "............", "............", "....yyyy....", "...yyyyyy...", "...yyyyyy...", "....yyyy....", "............", ".##########.", "############", "............"],
  pro: ["..#.........", "..#yyyyyy...", "..#yyyyyyy..", "..#yyyyyy...", "..#yyyyy....", "..#.........", "..#.........", "..#.........", "..#.........", "..#.........", ".#####......", "............"],
  team: ["............", "....yyyy....", "....yyyy....", "............", "..########..", "..########..", "............", "############", "############", "............", "............", "............"],
  enterprise: ["............", ".....yy.....", "....####....", "...######...", "..########..", "..#..##..#..", "..#..##..#..", "..########..", "..#..##..#..", "..#..##..#..", "############", "............"],
};

function PlanIcon({ id, size = 48 }: { id: string; size?: number }) {
  const { cream, yellow } = spritePaths(PLAN_ICONS[id]);
  return (
    <svg viewBox="0 0 12 12" width={size} height={size} shapeRendering="crispEdges" className="shrink-0" aria-hidden="true">
      <path d={cream} fill="currentColor" />
      <path d={yellow} fill="#f4d44d" />
    </svg>
  );
}

const planHref = (plan: Plan, interval: BillingInterval) => (plan.id === "free" ? appHref("/sign-up") : appHref(pricingCheckoutHref(plan.id, interval)));
const price = (plan: Plan, interval: BillingInterval) => formatPrice(monthlyPrice(plan, interval));

function Toggle({ interval, onInterval, t }: Pick<TopProps, "interval" | "onInterval" | "t">) {
  return (
    <div className={`flex w-fit border-2 border-[#eceae3] ${LABEL}`}>
      {(["monthly", "annual"] as const).map((value) => (
        <button key={value} type="button" aria-pressed={value === interval} onClick={() => onInterval(value)} className={`min-h-11 px-5 transition-colors ${value === interval ? "bg-[#f4d44d] text-[#090909]" : "hover:bg-[#eceae3] hover:text-[#090909]"} ${ring}`}>
          {value === "monthly" ? t.monthly : t.annual}
        </button>
      ))}
    </div>
  );
}

function Founding({ show }: { show: boolean }) {
  if (!show) return null;
  return (
    <p className={`flex w-fit items-center gap-3 border-2 border-[#f4d44d] pr-4 text-[#eceae3] ${LABEL}`}>
      <span className="bg-[#f4d44d] px-3 py-2 text-[#090909]">Founding members</span>
      First 20 paying teams get 40% off, for life
    </p>
  );
}

function Features({ plan, t }: { plan: Plan; t: PricingCopy }) {
  return (
    <ul className="grid gap-1.5 text-[14px] leading-5">
      {[`${plan.spans} ${t.spansPerMonth}`, `${plan.retention} of history`, ...t.plans[plan.id].features].map((f) => (
        <li key={f} className="flex gap-2.5">
          <span className="mt-[7px] size-1.5 shrink-0 bg-[#f4d44d]" aria-hidden="true" />
          {f}
        </li>
      ))}
    </ul>
  );
}

function EnterpriseLine({ t }: { t: PricingCopy }) {
  return (
    <Link href="/contact" className={`group mt-6 flex flex-wrap items-center justify-between gap-4 border-2 border-[#eceae3] px-5 py-4 transition-colors hover:bg-[#eceae3] hover:text-[#090909] ${ring}`}>
      <span className="flex items-center gap-4">
        <PlanIcon id="enterprise" size={36} />
        <span className="font-pixel text-[1.75rem] leading-none tracking-[-0.05em]">{t.enterprise.name}</span>
        <span className="hidden text-[14px] opacity-75 md:inline">{t.enterprise.line}</span>
      </span>
      <span className={`flex items-center gap-2 ${LABEL}`}>
        {t.enterprise.cta} <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-1" aria-hidden="true" />
      </span>
    </Link>
  );
}

function Shell({ children, scene }: { children: ReactNode; scene?: ReactNode }) {
  return (
    <section id="plans" className="[overflow:clip] bg-[#090909] text-[#eceae3]">
      <div className={`${WRAP} pb-10 pt-10 md:pt-14`}>{children}</div>
      {scene}
    </section>
  );
}

/** 1 · Signposts: the menu's ruled boxes, one per plan, standing over the night path. */
function Signposts({ interval, onInterval, t, founding }: TopProps) {
  return (
    <Shell scene={<TrailScene loop flagAt={0.9} className="h-[120px] md:h-[150px]" />}>
      <div className="flex flex-wrap items-end justify-between gap-8">
        <div>
          <p className={`text-[#f4d44d] ${LABEL}`}>{t.eyebrow}</p>
          <h1 className={`mt-4 ${HERO} !text-[clamp(2.9rem,6.4vw,6rem)]`}>Free to start.<br />$19 when it&apos;s real.</h1>
        </div>
        <div className="grid gap-4">
          <Founding show={founding} />
          <Toggle interval={interval} onInterval={onInterval} t={t} />
        </div>
      </div>
      <ul className="mt-10 grid border-l-2 border-t-2 border-[#eceae3] md:grid-cols-3">
        {plans.map((plan) => {
          const hot = plan.id === FEATURED;
          return (
            <li key={plan.id} className={`relative border-b-2 border-r-2 border-[#eceae3] ${hot ? "bg-[#eceae3] text-[#090909]" : ""}`}>
              {hot && <span className={`absolute right-0 top-0 bg-[#f4d44d] px-3 py-2 text-[#090909] ${LABEL}`}>{t.popular}</span>}
              <div className="flex h-full flex-col p-6 md:p-7">
                <div className="flex items-center gap-4">
                  <PlanIcon id={plan.id} />
                  <div>
                    <h2 className="font-pixel text-[2.25rem] leading-none tracking-[-0.05em]">{plan.name}</h2>
                    <p className="mt-1 text-[14px] opacity-75">{t.plans[plan.id].line}</p>
                  </div>
                </div>
                <p className="mt-6 flex items-end gap-2">
                  <span className="font-pixel text-[clamp(4.5rem,7vw,6.5rem)] leading-[0.8] tracking-[-0.08em]">{price(plan, interval)}</span>
                  <span className={`pb-1 opacity-60 ${LABEL}`}>{t.perMonth}</span>
                </p>
                <div className={`my-6 h-0.5 ${hot ? "bg-[#090909]" : "bg-[#eceae3]"}`} />
                <Features plan={plan} t={t} />
                <Link href={planHref(plan, interval)} className={`mt-8 w-full ${hot ? primary("cream") : secondary("ink")}`}>
                  {plan.id === "free" ? t.startFree : t.getPlan(plan.name)} <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
                </Link>
              </div>
            </li>
          );
        })}
      </ul>
      <EnterpriseLine t={t} />
      <p className={`mt-5 text-[#eceae3]/60 ${LABEL}`}>{t.noCard}</p>
    </Shell>
  );
}

/** 2 · Sheet: every plan is one full-width row you can read left to right and click anywhere. */
function Sheet({ interval, onInterval, t, founding }: TopProps) {
  const cols = "md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,0.8fr)_minmax(0,0.8fr)_minmax(0,1.6fr)_auto]";
  return (
    <Shell scene={<TrailScene loop className="h-[96px] md:h-[120px]" />}>
      <div className="flex flex-wrap items-end justify-between gap-8">
        <div>
          <p className={`text-[#f4d44d] ${LABEL}`}>{t.eyebrow}</p>
          <h1 className={`mt-4 ${HERO} !text-[clamp(2.6rem,5vw,4.75rem)]`}>Three plans. One line each.</h1>
        </div>
        <div className="grid gap-4">
          <Founding show={founding} />
          <Toggle interval={interval} onInterval={onInterval} t={t} />
        </div>
      </div>
      <div className={`mt-10 hidden items-center gap-6 px-6 pb-3 text-[#eceae3]/60 md:grid ${cols} ${LABEL}`}>
        <span>Plan</span>
        <span>Price</span>
        <span>Spans a month</span>
        <span>History kept</span>
        <span>You get</span>
        <span className="w-[168px]" />
      </div>
      <ul className="border-t-2 border-[#eceae3] max-md:mt-8">
        {plans.map((plan) => {
          const hot = plan.id === FEATURED;
          return (
            <li key={plan.id} className="border-b-2 border-[#eceae3]">
              <Link href={planHref(plan, interval)} className={`group relative grid items-center gap-x-6 gap-y-3 px-6 py-6 transition-colors duration-150 hover:bg-[#eceae3] hover:text-[#090909] ${cols} ${ring}`}>
                {hot && <span className="absolute inset-y-0 left-0 w-2 bg-[#f4d44d]" aria-hidden="true" />}
                <span className="flex items-center gap-4">
                  <PlanIcon id={plan.id} />
                  <span>
                    <span className="flex items-center gap-3 font-pixel text-[2.5rem] leading-none tracking-[-0.05em]">
                      {plan.name}
                      {hot && <span className={`bg-[#f4d44d] px-2 py-1 font-mono text-[#090909] ${LABEL}`}>{t.popular}</span>}
                    </span>
                    <span className="mt-1 block text-[14px] opacity-75">{t.plans[plan.id].line}</span>
                  </span>
                </span>
                <span className="flex items-end gap-2">
                  <span className={`font-pixel text-[clamp(3.5rem,5.4vw,5.25rem)] leading-[0.8] tracking-[-0.08em] ${hot ? "text-[#f4d44d] group-hover:text-[#090909]" : ""}`}>{price(plan, interval)}</span>
                  <span className={`pb-1 opacity-60 ${LABEL}`}>/ mo</span>
                </span>
                <span className="font-pixel text-[2rem] leading-none tracking-[-0.05em]">{plan.spans}</span>
                <span className="font-pixel text-[2rem] leading-none tracking-[-0.05em]">{plan.retention}</span>
                <span className="text-[14px] leading-5 opacity-80">{t.plans[plan.id].features.join(" · ")}</span>
                <span className={`flex min-h-12 w-[168px] items-center justify-between px-4 ${hot ? "bg-[#f4d44d] text-[#090909]" : "border-2 border-current"} ${LABEL}`}>
                  {plan.id === "free" ? t.startFree : t.getPlan(plan.name)} <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
      <EnterpriseLine t={t} />
      <p className={`mt-5 text-[#eceae3]/60 ${LABEL}`}>{t.noCard}</p>
    </Shell>
  );
}

/** A small still canvas on the page grid: the robot, or a raised flag. */
function Figure({ kind }: { kind: "robot" | "flag" }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const calm = useCalm();
  useGridCanvas(
    ref,
    ({ px, seconds }) => {
      px.clear();
      if (kind === "robot") robotInFront(px, Math.round(px.w / 2), px.h, calm ? 0 : Math.floor(seconds * 2) % 2, false, false, { solid: true });
      else flag(px, Math.round(px.w / 2) - 3, px.h, 1);
    },
    { still: calm || kind === "flag" },
  );
  return (
    <div className={`w-[120px] ${kind === "flag" ? "h-[180px]" : "h-[96px]"}`} aria-hidden="true">
      <canvas ref={ref} className="block [image-rendering:pixelated]" />
    </div>
  );
}

/** 3 · Steps: each plan is a taller step, with the robot standing on the one most people pick. */
function Steps({ interval, onInterval, t, founding }: TopProps) {
  const heights = ["md:min-h-[400px]", "md:min-h-[500px]", "md:min-h-[600px]"];
  return (
    <Shell>
      <div className="grid gap-8 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,2fr)] lg:items-end">
        <div className="lg:self-start lg:pt-4">
          <p className={`text-[#f4d44d] ${LABEL}`}>{t.eyebrow}</p>
          <h1 className={`mt-4 ${HERO} !text-[clamp(2.6rem,4.6vw,4.5rem)]`}>Pay for the step you&apos;re on.</h1>
          <p className={`mt-5 max-w-sm text-[#eceae3]/75 ${BODY}`}>Start free. Move up a step when your agents get busy. Going over never adds a charge.</p>
          <div className="mt-7 grid gap-4">
            <Toggle interval={interval} onInterval={onInterval} t={t} />
            <Founding show={founding} />
          </div>
        </div>
        <ul className="grid items-end md:grid-cols-3">
          {plans.map((plan, i) => {
            const hot = plan.id === FEATURED;
            return (
              <li key={plan.id} className="flex flex-col">
                <div className="hidden h-[180px] items-end justify-center md:flex">{hot ? <Figure kind="robot" /> : plan.id === "team" ? <Figure kind="flag" /> : null}</div>
                <div className={`flex flex-col border-2 border-[#eceae3] p-6 md:-ml-0.5 ${heights[i]} ${hot ? "bg-[#f4d44d] text-[#090909] !border-[#f4d44d]" : ""}`}>
                  <p className={`flex items-center justify-between ${LABEL}`}>
                    <span>Step {i + 1}</span>
                    {hot && <span className="bg-[#090909] px-2 py-1 text-[#f4d44d]">{t.popular}</span>}
                  </p>
                  <h2 className={`mt-3 ${H3}`}>{plan.name}</h2>
                  <p className="mt-4 flex items-end gap-2">
                    <span className="font-pixel text-[clamp(4rem,6vw,5.5rem)] leading-[0.8] tracking-[-0.08em]">{price(plan, interval)}</span>
                    <span className={`pb-1 opacity-60 ${LABEL}`}>/ mo</span>
                  </p>
                  <p className="mt-4 text-[14px] opacity-80">{t.plans[plan.id].line}</p>
                  <div className="mt-5">
                    <ul className="grid gap-1.5 text-[14px] leading-5">
                      {[`${plan.spans} ${t.spansPerMonth}`, `${plan.retention} of history`, ...t.plans[plan.id].features].map((f) => (
                        <li key={f} className="flex gap-2.5">
                          <span className={`mt-[7px] size-1.5 shrink-0 ${hot ? "bg-[#090909]" : "bg-[#f4d44d]"}`} aria-hidden="true" />
                          {f}
                        </li>
                      ))}
                    </ul>
                  </div>
                  <Link href={planHref(plan, interval)} className={`mt-auto flex min-h-12 items-center justify-between px-4 ${hot ? "bg-[#090909] text-[#eceae3] hover:text-[#f4d44d]" : "border-2 border-[#eceae3] hover:bg-[#eceae3] hover:text-[#090909]"} ${LABEL} ${ring}`} style={{ marginTop: "1.75rem" }}>
                    {plan.id === "free" ? t.startFree : t.getPlan(plan.name)} <ArrowRight className="size-4" aria-hidden="true" />
                  </Link>
                </div>
              </li>
            );
          })}
        </ul>
      </div>
      <div className="h-0.5 bg-[#eceae3]" aria-hidden="true" />
      <EnterpriseLine t={t} />
      <p className={`mt-5 text-[#eceae3]/60 ${LABEL}`}>{t.noCard}</p>
    </Shell>
  );
}

const MIN_RUNS = 100;
const MAX_RUNS = 600_000;
const STEPS_PER_RUN = 8;
const runsAt = (v: number) => {
  const raw = MIN_RUNS * Math.pow(MAX_RUNS / MIN_RUNS, v / 100);
  const step = raw < 1000 ? 10 : raw < 10_000 ? 100 : 1000;
  return Math.round(raw / step) * step;
};
const sliderOf = (runs: number) => (Math.log(runs / MIN_RUNS) / Math.log(MAX_RUNS / MIN_RUNS)) * 100;
/** Where each plan's limit falls on the slider, as a share of the width. */
const MARKS = plans.map((plan) => sliderOf(plan.spanLimit / STEPS_PER_RUN) / 100);

/** The night path with a flag at every plan's limit; the robot walks to wherever the slider is. */
function PathScene({ at }: { at: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const calm = useCalm();
  const pos = useRef<number | null>(null);
  const last = useRef(0);
  useGridCanvas(
    ref,
    ({ px, seconds }) => {
      const dt = Math.min(0.1, Math.max(0, seconds - last.current));
      last.current = seconds;
      const groundY = px.h - Math.min(10, Math.round(px.h * 0.3));
      const goal = Math.round(at * px.w);
      const from = pos.current ?? goal;
      const step = Math.max(70, Math.abs(goal - from) * 3.5) * dt;
      const exact = Math.abs(goal - from) <= step || calm ? goal : from + Math.sign(goal - from) * step;
      pos.current = exact;
      const rx = Math.round(exact);
      const s: Scene = { px, cam: 0, groundY, t: seconds };
      const flags = MARKS.map((m) => Math.round(m * px.w));
      landscapeUnder(s, 0.8, 0.55, [], { stars: 60, sun: -1, bands: 0 });
      pines(s, flags.map((x) => [x - 8, x + 16] as const), 1);
      groundArt(s, [], (wx) => (wx < rx + 4 ? YELLOW : undefined));
      flags.forEach((x) => flag(px, x, groundY - 3, rx > x - 6 ? 1 : 0));
      robotInFront(px, rx, groundY - 3, exact !== goal ? Math.floor(seconds * 8) : 0, false, false, { solid: true });
    },
    { still: false },
  );
  return (
    <div className="h-[168px] overflow-hidden bg-[#090909] md:h-[216px]" aria-hidden="true">
      <canvas ref={ref} className="block [image-rendering:pixelated]" />
    </div>
  );
}

/** 4 · Walk the path: drag to your volume, the robot walks there and the page names your price. */
function Walk({ interval, onInterval, t, founding }: TopProps) {
  const [v, setV] = useState(Math.round(sliderOf(8000)));
  const runs = runsAt(v);
  const match = planForSpans(runs * STEPS_PER_RUN);
  const label = !match ? t.calc.custom : price(match, interval);
  return (
    <section id="plans" className="[overflow:clip] bg-[#090909] text-[#eceae3]">
      <div className={`${WRAP} pt-10 md:pt-14`}>
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] lg:items-end">
          <div>
            <p className={`text-[#f4d44d] ${LABEL}`}>{t.eyebrow}</p>
            <h1 className={`mt-4 ${HERO} !text-[clamp(2.9rem,6vw,5.75rem)]`}>How many runs a month?</h1>
            <p className="mt-6 flex flex-wrap items-baseline gap-x-4 gap-y-1">
              <output htmlFor="walk-runs" className="font-pixel text-[clamp(3rem,5vw,4.5rem)] leading-none tracking-[-0.06em] text-[#f4d44d]">{runs.toLocaleString("en-US")}</output>
              <span className={`text-[#eceae3]/60 ${LABEL}`}>runs · about {STEPS_PER_RUN} steps each</span>
            </p>
          </div>
          <div className="border-2 border-[#eceae3] p-6 shadow-[6px_6px_0_0_#f4d44d]" aria-live="polite">
            <p className={`flex items-center justify-between ${LABEL}`}>
              <span>Your plan</span>
              <span className="bg-[#f4d44d] px-2 py-1 text-[#090909]">{match ? match.name : t.enterprise.name}</span>
            </p>
            <p className="mt-4 flex items-end gap-2">
              <span className="font-pixel text-[clamp(4.5rem,7vw,6.5rem)] leading-[0.8] tracking-[-0.08em]">{label}</span>
              {match && <span className={`pb-1 opacity-60 ${LABEL}`}>{t.perMonth}</span>}
            </p>
            <p className="mt-4 text-[14px] leading-5 text-[#eceae3]/75">{match ? `${match.spans} spans a month · ${match.retention} of history · ${t.plans[match.id].features[0]}` : t.enterprise.line}</p>
            <div className="mt-5 flex flex-wrap items-center gap-4">
              <Link href={!match ? "/contact" : planHref(match, interval)} className={primary("ink")}>
                {!match ? t.enterprise.cta : match.id === "free" ? t.startFree : t.getPlan(match.name)} <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
              </Link>
              <Toggle interval={interval} onInterval={onInterval} t={t} />
            </div>
          </div>
        </div>
        <div className="mt-6"><Founding show={founding} /></div>
      </div>
      <div className="relative mt-6">
        <div className="relative h-[58px]">
          {plans.map((plan, i) => (
            <span key={plan.id} className={`absolute -translate-x-1/2 whitespace-nowrap text-center ${LABEL}`} style={{ left: `${(0.03 + MARKS[i] * 0.94) * 100}%` }}>
              <span className="block font-pixel text-[1.6rem] normal-case leading-none tracking-[-0.05em]">{plan.name} {price(plan, interval)}</span>
              <span className="mt-1 block text-[#eceae3]/60">up to {plan.spans} spans</span>
            </span>
          ))}
        </div>
        <PathScene at={0.03 + (v / 100) * 0.94} />
        <label htmlFor="walk-runs" className="sr-only">Runs per month</label>
        <input id="walk-runs" type="range" min={0} max={100} value={v} onChange={(e) => setV(Number(e.target.value))} aria-valuetext={`${runs.toLocaleString("en-US")} runs a month`} className="pricing-range absolute inset-x-[3%] bottom-2 w-[94%]" />
      </div>
      <div className={`${WRAP} pb-10 pt-6`}>
        <ul className="grid border-l-2 border-t-2 border-[#eceae3] md:grid-cols-4">
          {plans.map((plan) => {
            const on = match?.id === plan.id;
            return (
              <li key={plan.id} className="border-b-2 border-r-2 border-[#eceae3]">
                <Link href={planHref(plan, interval)} className={`group flex h-full items-center gap-4 p-5 transition-colors duration-150 hover:bg-[#eceae3] hover:text-[#090909] ${on ? "bg-[#f4d44d] text-[#090909]" : ""} ${ring}`}>
                  <PlanIcon id={plan.id} size={40} />
                  <span className="flex-1">
                    <span className="block font-pixel text-[1.75rem] leading-none tracking-[-0.05em]">{plan.name} · {price(plan, interval)}</span>
                    <span className="mt-1 block text-[13px] opacity-75">{plan.spans} spans · {plan.retention}</span>
                  </span>
                  <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
                </Link>
              </li>
            );
          })}
          <li className="border-b-2 border-r-2 border-[#eceae3]">
            <Link href="/contact" className={`group flex h-full items-center gap-4 p-5 transition-colors duration-150 hover:bg-[#eceae3] hover:text-[#090909] ${!match ? "bg-[#f4d44d] text-[#090909]" : ""} ${ring}`}>
              <PlanIcon id="enterprise" size={40} />
              <span className="flex-1">
                <span className="block font-pixel text-[1.75rem] leading-none tracking-[-0.05em]">{t.enterprise.name}</span>
                <span className="mt-1 block text-[13px] opacity-75">{t.enterprise.cta}</span>
              </span>
              <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
            </Link>
          </li>
        </ul>
        <p className={`mt-5 text-[#eceae3]/60 ${LABEL}`}>{t.noCard}</p>
      </div>
    </section>
  );
}

/** 5 · Poster: the three prices as giant numerals, edge to edge. */
function Poster({ interval, onInterval, t, founding }: TopProps) {
  return (
    <section id="plans" className="[overflow:clip] bg-[#090909] text-[#eceae3]">
      <div className={`${WRAP} flex flex-wrap items-end justify-between gap-6 pb-8 pt-10 md:pt-14`}>
        <div>
          <p className={`text-[#f4d44d] ${LABEL}`}>{t.eyebrow}</p>
          <h1 className={`mt-4 ${H3}`}>Pick a number.</h1>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <Founding show={founding} />
          <Toggle interval={interval} onInterval={onInterval} t={t} />
        </div>
      </div>
      <ul className="grid border-y-2 border-[#eceae3] md:grid-cols-3">
        {plans.map((plan, i) => {
          const hot = plan.id === FEATURED;
          return (
            <li key={plan.id} className={i ? "border-[#eceae3] max-md:border-t-2 md:border-l-2" : ""}>
              <Link href={planHref(plan, interval)} className={`group flex h-full flex-col px-5 pb-7 pt-6 transition-colors duration-150 hover:bg-[#eceae3] hover:text-[#090909] md:px-10 ${ring}`}>
                <span className={`flex items-center justify-between ${LABEL}`}>
                  <span className="flex items-center gap-3"><PlanIcon id={plan.id} size={30} /> {plan.name}</span>
                  {hot && <span className="bg-[#f4d44d] px-2 py-1 text-[#090909]">{t.popular}</span>}
                </span>
                <span className={`mt-4 block font-pixel text-[clamp(8rem,17vw,17rem)] leading-[0.78] tracking-[-0.09em] ${hot ? "text-[#f4d44d] group-hover:text-[#090909]" : ""}`}>{price(plan, interval)}</span>
                <span className={`mt-5 block opacity-60 ${LABEL}`}>a month · {plan.spans} spans · {plan.retention} kept</span>
                <span className="mt-4 block max-w-sm text-[15px] leading-6 opacity-80">{t.plans[plan.id].line} {t.plans[plan.id].features.join(", ")}.</span>
                <span className={`mt-6 flex min-h-12 items-center justify-between px-4 ${hot ? "bg-[#f4d44d] text-[#090909]" : "border-2 border-current"} ${LABEL}`}>
                  {plan.id === "free" ? t.startFree : t.getPlan(plan.name)} <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
      <div className={`${WRAP} pb-8`}>
        <EnterpriseLine t={t} />
        <p className={`mt-5 text-[#eceae3]/60 ${LABEL}`}>{t.noCard}</p>
      </div>
      <TrailScene loop className="h-[96px] md:h-[120px]" />
    </section>
  );
}

const TOPS = [Signposts, Sheet, Steps, Walk, Poster];

/** The opening of /pricing in the homepage's pixel style. `variant` picks one of the five takes. */
export function PricingTop({ variant, ...props }: TopProps & { variant: number }) {
  const Top = TOPS[variant - 1] ?? Signposts;
  return <Top {...props} />;
}
