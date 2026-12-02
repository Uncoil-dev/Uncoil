"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import { motion, useInView } from "framer-motion";
import { appHref } from "@/lib/app-links";
import { pricingCheckoutHref, type BillingInterval } from "@/lib/billing-links";
import { formatPrice, monthlyPrice, planForSpans, plans, type Plan } from "@/lib/pricing-plans";
import { exampleBills } from "@/lib/pricing-examples";
import { pricingFaqEntries } from "@/lib/pricing-faq";
import { PAID_GRACE } from "@/lib/plan-limits";
import { getCopy } from "@/lib/i18n";
import { KIT, spritePaths } from "@/components/marketing/home/kit";
import { YELLOW, flag, pines, type Scene } from "@/components/marketing/home/pixels";
import { groundArt, robotInFront } from "@/components/marketing/home/hero-art";
import { landscapeUnder } from "@/components/marketing/home/sky";
import { useCalm } from "@/components/marketing/home/use-calm";
import { useGridCanvas } from "@/components/marketing/home/use-grid";
import { BODY, H2, H3, HERO, LABEL, primary, secondary } from "@/components/marketing/home/ui";
import { TrailScene } from "@/components/marketing/chrome/trail-scene";

type T = ReturnType<typeof getCopy>["pricing"];
type On = "ink" | "cream";
type PageProps = { interval: BillingInterval; onInterval: (v: BillingInterval) => void; t: T; founding: boolean };

const WRAP = "mx-auto w-full max-w-[1360px] px-5 md:px-10";
const SEC = "py-16 md:py-24";
const FEATURED = "pro";
const ring = "focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-[#f4d44d]";
const ground = (on: On) => (on === "ink" ? "bg-[#090909] text-[#eceae3]" : "bg-[#eceae3] text-[#090909]");
const line = (on: On) => (on === "ink" ? "border-[#eceae3]" : "border-[#090909]");
const planHref = (plan: Plan, interval: BillingInterval) => (plan.id === "free" ? appHref("/sign-up") : appHref(pricingCheckoutHref(plan.id, interval)));
const price = (plan: Plan, interval: BillingInterval) => formatPrice(monthlyPrice(plan, interval));
const action = (plan: Plan, t: T) => (plan.id === "free" ? t.startFree : t.getPlan(plan.name));
const num = (n: number) => n.toLocaleString("en-US");
const Arrow = () => <ArrowRight className="size-4 transition-transform group-hover:translate-x-1 motion-reduce:transition-none" aria-hidden="true" />;

// One 12x12 sprite per plan: a single stone, a flag, a stack, a tower.
const PLAN_ICONS: Record<string, readonly string[]> = {
  free: ["............", "............", "............", "............", "....yyyy....", "...yyyyyy...", "...yyyyyy...", "....yyyy....", "............", ".##########.", "############", "............"],
  pro: ["..#.........", "..#yyyyyy...", "..#yyyyyyy..", "..#yyyyyy...", "..#yyyyy....", "..#.........", "..#.........", "..#.........", "..#.........", "..#.........", ".#####......", "............"],
  team: ["............", "....yyyy....", "....yyyy....", "............", "..########..", "..########..", "............", "############", "############", "............", "............", "............"],
  enterprise: ["............", ".....yy.....", "....####....", "...######...", "..########..", "..#..##..#..", "..#..##..#..", "..########..", "..#..##..#..", "..#..##..#..", "############", "............"],
};

function Sprite({ rows, size = 48 }: { rows: readonly string[]; size?: number }) {
  const { cream, yellow } = spritePaths(rows);
  return (
    <svg viewBox={`0 0 ${rows.length} ${rows.length}`} width={size} height={size} shapeRendering="crispEdges" className="shrink-0" aria-hidden="true">
      <path d={cream} fill="currentColor" />
      <path d={yellow} fill="#f4d44d" />
    </svg>
  );
}

function Toggle({ interval, onInterval, t, on = "ink" }: Pick<PageProps, "interval" | "onInterval" | "t"> & { on?: On }) {
  return (
    <div className={`flex w-fit border-2 ${line(on)} ${LABEL}`}>
      {(["monthly", "annual"] as const).map((value) => (
        <button key={value} type="button" aria-pressed={value === interval} onClick={() => onInterval(value)} className={`min-h-11 px-5 transition-colors ${value === interval ? "bg-[#f4d44d] text-[#090909]" : on === "ink" ? "hover:bg-[#eceae3] hover:text-[#090909]" : "hover:bg-[#090909] hover:text-[#eceae3]"} ${ring}`}>
          {value === "monthly" ? t.monthly : t.annual}
        </button>
      ))}
    </div>
  );
}

function Founding({ show, on = "ink" }: { show: boolean; on?: On }) {
  if (!show) return null;
  return (
    <p className={`flex w-fit items-center gap-3 border-2 border-[#f4d44d] pr-4 ${LABEL}`}>
      <span className="bg-[#f4d44d] px-3 py-2 text-[#090909]">Founding members</span>
      <span className={on === "ink" ? "text-[#eceae3]" : "text-[#090909]"}>First 20 paying teams: 40% off for life</span>
    </p>
  );
}

function Head({ eyebrow, title, body, on, id }: { eyebrow: string; title: ReactNode; body?: string; on: On; id: string }) {
  return (
    <div className="max-w-3xl">
      <p className={`flex items-center gap-3 ${LABEL}`}>
        <span className="size-2 bg-[#f4d44d]" aria-hidden="true" />
        {eyebrow}
      </p>
      <h2 id={id} className={`mt-6 ${H2}`}>{title}</h2>
      {body && <p className={`mt-5 max-w-xl ${on === "ink" ? "text-[#eceae3]/75" : "text-[#090909]/75"} ${BODY}`}>{body}</p>}
    </div>
  );
}

// ── Openings ───────────────────────────────────────────────────────────────────────────────

/** Signposts: the menu's ruled boxes, one per plan, standing over the night path. */
function Signposts({ interval, onInterval, t, founding }: PageProps) {
  return (
    <section id="plans" className="[overflow:clip] bg-[#090909] text-[#eceae3]">
      <div className={`${WRAP} pb-8 pt-10 md:pt-14`}>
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
                    <Sprite rows={PLAN_ICONS[plan.id]} />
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
                  <ul className="grid gap-1.5 text-[14px] leading-5">
                    {[`${plan.spans} ${t.spansPerMonth}`, `${plan.retention} of history`, ...t.plans[plan.id].features].map((f) => (
                      <li key={f} className="flex gap-2.5"><span className="mt-[7px] size-1.5 shrink-0 bg-[#f4d44d]" aria-hidden="true" />{f}</li>
                    ))}
                  </ul>
                  <Link href={planHref(plan, interval)} className={`mt-8 w-full ${hot ? primary("cream") : secondary("ink")}`}>{action(plan, t)} <Arrow /></Link>
                </div>
              </li>
            );
          })}
        </ul>
        <EnterpriseLine t={t} on="ink" />
      </div>
      <TrailScene loop flagAt={0.9} className="h-[120px] md:h-[150px]" />
    </section>
  );
}

function EnterpriseLine({ t, on }: { t: T; on: On }) {
  return (
    <Link href="/contact" className={`group mt-6 flex flex-wrap items-center justify-between gap-4 border-2 ${line(on)} px-5 py-4 transition-colors ${on === "ink" ? "hover:bg-[#eceae3] hover:text-[#090909]" : "hover:bg-[#090909] hover:text-[#eceae3]"} ${ring}`}>
      <span className="flex items-center gap-4">
        <Sprite rows={PLAN_ICONS.enterprise} size={36} />
        <span className="font-pixel text-[1.75rem] leading-none tracking-[-0.05em]">{t.enterprise.name}</span>
        <span className="hidden text-[14px] opacity-75 md:inline">{t.enterprise.line} {t.noCard}</span>
      </span>
      <span className={`flex items-center gap-2 ${LABEL}`}>{t.enterprise.cta} <Arrow /></span>
    </Link>
  );
}

/** Receipt: pick a plan on the left and its bill prints line by line on the right. */
function ReceiptTop({ interval, onInterval, t, founding }: PageProps) {
  const [pick, setPick] = useState<Plan["id"]>(FEATURED);
  const plan = plans.find((p) => p.id === pick)!;
  return (
    <section id="plans" className="[overflow:clip] bg-[#090909] text-[#eceae3]">
      <div className={`${WRAP} grid gap-12 pb-16 pt-10 md:pt-14 lg:grid-cols-[minmax(0,1fr)_minmax(0,460px)] lg:gap-16`}>
        <div>
          <p className={`text-[#f4d44d] ${LABEL}`}>{t.eyebrow}</p>
          <h1 className={`mt-4 ${HERO} !text-[clamp(2.9rem,6vw,5.75rem)]`}>Your whole bill,<br />before you pay it.</h1>
          <p className={`mt-6 max-w-lg text-[#eceae3]/75 ${BODY}`}>One fixed price a month. No per-seat fees, no overage line. Pick a plan and read the receipt.</p>
          <div className="mt-8 flex flex-wrap items-center gap-4"><Toggle interval={interval} onInterval={onInterval} t={t} /><Founding show={founding} /></div>
          <ul className="mt-10 grid border-t-2 border-[#eceae3]" role="radiogroup" aria-label="Plan">
            {plans.map((p) => {
              const on = p.id === pick;
              return (
                <li key={p.id} className="border-b-2 border-[#eceae3]">
                  <button type="button" role="radio" aria-checked={on} onClick={() => setPick(p.id)} className={`group flex w-full items-center gap-5 px-4 py-5 text-left transition-colors ${on ? "bg-[#eceae3] text-[#090909]" : "hover:bg-[#eceae3]/10"} ${ring}`}>
                    <Sprite rows={PLAN_ICONS[p.id]} size={40} />
                    <span className="flex-1">
                      <span className="block font-pixel text-[2.25rem] leading-none tracking-[-0.05em]">{p.name}</span>
                      <span className="mt-1 block text-[14px] opacity-75">{t.plans[p.id].line}</span>
                    </span>
                    <span className="font-pixel text-[2.75rem] leading-none tracking-[-0.06em]">{price(p, interval)}</span>
                    <span className={`size-4 border-2 ${on ? "border-[#090909] bg-[#f4d44d]" : "border-current"}`} aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ul>
          <Link href="/contact" className={`group mt-5 inline-flex items-center gap-2 text-[#eceae3]/75 hover:text-[#eceae3] ${LABEL} ${ring}`}>{t.enterprise.name}: {t.enterprise.cta} <Arrow /></Link>
        </div>
        <Receipt plan={plan} interval={interval} t={t} />
      </div>
    </section>
  );
}

function Receipt({ plan, interval, t }: { plan: Plan; interval: BillingInterval; t: T }) {
  const calm = useCalm();
  const rows: [string, string][] = [
    ["Spans a month", num(plan.spanLimit)],
    ["History kept", plan.retention],
    ["Members", plan.members],
    ["Projects", plan.projects],
    ...t.plans[plan.id].features.map((f) => [f, "included"] as [string, string]),
    ["Per-seat fees", "$0"],
    ["Overage", "never billed"],
  ];
  return (
    <div className="self-start lg:sticky lg:top-24">
      <div className="bg-[#eceae3] px-7 pb-10 pt-7 font-mono text-[13px] text-[#090909] shadow-[8px_8px_0_0_#f4d44d] [clip-path:polygon(0_0,100%_0,100%_calc(100%-12px),95%_100%,90%_calc(100%-12px),85%_100%,80%_calc(100%-12px),75%_100%,70%_calc(100%-12px),65%_100%,60%_calc(100%-12px),55%_100%,50%_calc(100%-12px),45%_100%,40%_calc(100%-12px),35%_100%,30%_calc(100%-12px),25%_100%,20%_calc(100%-12px),15%_100%,10%_calc(100%-12px),5%_100%,0_calc(100%-12px))]">
        <p className={`flex justify-between ${LABEL}`}><span>Uncoil · receipt</span><span>{interval === "annual" ? "billed yearly" : "billed monthly"}</span></p>
        <p className="mt-5 font-pixel text-[2.5rem] leading-none tracking-[-0.05em]">{plan.name}</p>
        <div className="my-5 border-t-2 border-dashed border-[#090909]" />
        <motion.ul key={`${plan.id}${interval}`} className="grid gap-2.5" initial="hide" animate="show" variants={{ show: { transition: { staggerChildren: calm ? 0 : 0.06 } } }}>
          {rows.map(([k, v]) => (
            <motion.li key={k} variants={{ hide: calm ? {} : { opacity: 0, y: -6 }, show: { opacity: 1, y: 0 } }} className="flex items-baseline gap-2">
              <span>{k}</span>
              <span className="mb-1 flex-1 border-b-2 border-dotted border-[#090909]/40" aria-hidden="true" />
              <span className={v === "included" ? "opacity-60" : ""}>{v}</span>
            </motion.li>
          ))}
        </motion.ul>
        <div className="my-5 border-t-2 border-dashed border-[#090909]" />
        <p className="flex items-end justify-between">
          <span className={LABEL}>Total a month</span>
          <span className="font-pixel text-[4.5rem] leading-[0.8] tracking-[-0.08em]">{price(plan, interval)}</span>
        </p>
        <Link href={planHref(plan, interval)} className={`mt-8 w-full ${primary("cream")}`}>{action(plan, t)} <Arrow /></Link>
        <p className={`mt-4 text-center opacity-60 ${LABEL}`}>{t.noCard}</p>
      </div>
    </div>
  );
}

/** Poster: the three prices as giant numerals, edge to edge. */
function PosterTop({ interval, onInterval, t, founding }: PageProps) {
  return (
    <section id="plans" className="[overflow:clip] bg-[#090909] text-[#eceae3]">
      <div className={`${WRAP} flex flex-wrap items-end justify-between gap-6 pb-8 pt-10 md:pt-14`}>
        <div>
          <p className={`text-[#f4d44d] ${LABEL}`}>{t.eyebrow}</p>
          <h1 className={`mt-4 ${H3}`}>Pick a number.</h1>
        </div>
        <div className="flex flex-wrap items-center gap-4"><Founding show={founding} /><Toggle interval={interval} onInterval={onInterval} t={t} /></div>
      </div>
      <ul className="grid border-y-2 border-[#eceae3] md:grid-cols-3">
        {plans.map((plan, i) => {
          const hot = plan.id === FEATURED;
          return (
            <li key={plan.id} className={i ? "border-[#eceae3] max-md:border-t-2 md:border-l-2" : ""}>
              <Link href={planHref(plan, interval)} className={`group flex h-full flex-col px-5 pb-7 pt-6 transition-colors duration-150 hover:bg-[#eceae3] hover:text-[#090909] md:px-10 ${ring}`}>
                <span className={`flex items-center justify-between ${LABEL}`}>
                  <span className="flex items-center gap-3"><Sprite rows={PLAN_ICONS[plan.id]} size={30} /> {plan.name}</span>
                  {hot && <span className="bg-[#f4d44d] px-2 py-1 text-[#090909]">{t.popular}</span>}
                </span>
                <span className={`mt-4 block font-pixel text-[clamp(8rem,17vw,17rem)] leading-[0.78] tracking-[-0.09em] ${hot ? "text-[#f4d44d] group-hover:text-[#090909]" : ""}`}>{price(plan, interval)}</span>
                <span className={`mt-5 block opacity-60 ${LABEL}`}>a month · {plan.spans} spans · {plan.retention} kept</span>
                <span className="mt-4 block max-w-sm text-[15px] leading-6 opacity-80">{t.plans[plan.id].line} {t.plans[plan.id].features.join(", ")}.</span>
                <span className={`mt-6 flex min-h-12 items-center justify-between px-4 ${hot ? "bg-[#f4d44d] text-[#090909]" : "border-2 border-current"} ${LABEL}`}>{action(plan, t)} <Arrow /></span>
              </Link>
            </li>
          );
        })}
      </ul>
      <div className={`${WRAP} pb-12`}><EnterpriseLine t={t} on="ink" /></div>
    </section>
  );
}

const MIN_RUNS = 100;
const MAX_RUNS = 600_000;
const STEPS = 8;
const runsAt = (v: number) => {
  const raw = MIN_RUNS * Math.pow(MAX_RUNS / MIN_RUNS, v / 100);
  const step = raw < 1000 ? 10 : raw < 10_000 ? 100 : 1000;
  return Math.round(raw / step) * step;
};
const sliderOf = (runs: number) => (Math.log(runs / MIN_RUNS) / Math.log(MAX_RUNS / MIN_RUNS)) * 100;
const MARKS = plans.map((plan) => sliderOf(plan.spanLimit / STEPS) / 100);

/** The night path with a flag at every plan's limit; the robot walks to wherever the slider is. */
function PathScene({ at, morning = false }: { at: number; morning?: boolean }) {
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
      const flags = MARKS.map((m) => Math.round((0.03 + m * 0.94) * px.w));
      landscapeUnder(s, 0.8, 0.55, [], { stars: 60, sun: -1, bands: 0 });
      pines(s, flags.map((x) => [x - 8, x + 16] as const), 1);
      groundArt(s, [], (wx) => (wx < rx + 4 ? YELLOW : undefined));
      flags.forEach((x) => flag(px, x, groundY - 3, rx > x - 6 ? 1 : 0));
      robotInFront(px, rx, groundY - 3, exact !== goal ? Math.floor(seconds * 8) : 0, false, false, { solid: true });
      if (morning) px.swap();
    },
    { still: false },
  );
  return (
    <div className={`h-[168px] overflow-hidden md:h-[216px] ${morning ? "bg-[#eceae3]" : "bg-[#090909]"}`} aria-hidden="true">
      <canvas ref={ref} className="block [image-rendering:pixelated]" />
    </div>
  );
}

/** Walk the path: drag to your volume, the robot walks there and the page names your price. */
function WalkTop({ interval, onInterval, t, founding }: PageProps) {
  const [v, setV] = useState(Math.round(sliderOf(8000)));
  const runs = runsAt(v);
  const match = planForSpans(runs * STEPS);
  return (
    <section id="plans" className="[overflow:clip] bg-[#090909] text-[#eceae3]">
      <div className={`${WRAP} pt-10 md:pt-14`}>
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] lg:items-end">
          <div>
            <p className={`text-[#f4d44d] ${LABEL}`}>{t.eyebrow}</p>
            <h1 className={`mt-4 ${HERO} !text-[clamp(2.9rem,6vw,5.75rem)]`}>How many runs a month?</h1>
            <p className="mt-6 flex flex-wrap items-baseline gap-x-4 gap-y-1">
              <output htmlFor="walk-runs" className="font-pixel text-[clamp(3rem,5vw,4.5rem)] leading-none tracking-[-0.06em] text-[#f4d44d]">{num(runs)}</output>
              <span className={`text-[#eceae3]/60 ${LABEL}`}>runs · about {STEPS} steps each</span>
            </p>
          </div>
          <div className="border-2 border-[#eceae3] p-6 shadow-[6px_6px_0_0_#f4d44d]" aria-live="polite">
            <p className={`flex items-center justify-between ${LABEL}`}><span>Your plan</span><span className="bg-[#f4d44d] px-2 py-1 text-[#090909]">{match ? match.name : t.enterprise.name}</span></p>
            <p className="mt-4 flex items-end gap-2">
              <span className="font-pixel text-[clamp(4.5rem,7vw,6.5rem)] leading-[0.8] tracking-[-0.08em]">{match ? price(match, interval) : t.calc.custom}</span>
              {match && <span className={`pb-1 opacity-60 ${LABEL}`}>{t.perMonth}</span>}
            </p>
            <p className="mt-4 text-[14px] leading-5 text-[#eceae3]/75">{match ? `${match.spans} spans a month · ${match.retention} of history · ${t.plans[match.id].features[0]}` : t.enterprise.line}</p>
            <div className="mt-5 flex flex-wrap items-center gap-4">
              <Link href={match ? planHref(match, interval) : "/contact"} className={primary("ink")}>{match ? action(match, t) : t.enterprise.cta} <Arrow /></Link>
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
        <input id="walk-runs" type="range" min={0} max={100} value={v} onChange={(e) => setV(Number(e.target.value))} aria-valuetext={`${num(runs)} runs a month`} className="pricing-range absolute inset-x-[3%] bottom-2 w-[94%]" />
      </div>
      <div className={`${WRAP} pb-14 pt-6`}><EnterpriseLine t={t} on="ink" /></div>
    </section>
  );
}

/** The homepage's robot on the page grid, shifting its feet while it waits, or a raised flag. */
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

/** Steps: each plan is a taller step, with the robot on the one most people pick and a flag at the top. */
function StepsTop({ interval, onInterval, t, founding }: PageProps) {
  const heights = ["md:min-h-[400px]", "md:min-h-[480px]", "md:min-h-[560px]"];
  return (
    <section id="plans" className="[overflow:clip] bg-[#090909] text-[#eceae3]">
      <div className={`${WRAP} pt-10 md:pt-14`}>
        <div className="grid gap-8 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,2fr)] lg:items-end">
          <div className="lg:self-start lg:pt-4">
            <p className={`text-[#f4d44d] ${LABEL}`}>{t.eyebrow}</p>
            <h1 className={`mt-4 ${HERO} !text-[clamp(2.6rem,4.6vw,4.5rem)]`}>Pay for the step you&apos;re on.</h1>
            <p className={`mt-5 max-w-sm text-[#eceae3]/75 ${BODY}`}>Start free. Move up a step when your agents get busy. Going over never adds a charge.</p>
            <div className="mt-7 grid gap-4"><Toggle interval={interval} onInterval={onInterval} t={t} /><Founding show={founding} /></div>
          </div>
          <ul className="grid items-end md:grid-cols-3">
            {plans.map((plan, i) => {
              const hot = plan.id === FEATURED;
              return (
                <li key={plan.id} className="flex flex-col">
                  <div className="hidden h-[180px] items-end justify-center md:flex">{hot ? <Figure kind="robot" /> : plan.id === "team" ? <Figure kind="flag" /> : null}</div>
                  <div className={`flex flex-col border-2 p-6 md:-ml-0.5 ${heights[i]} ${hot ? "border-[#f4d44d] bg-[#f4d44d] text-[#090909]" : "border-[#eceae3]"}`}>
                    <p className={`flex items-center justify-between ${LABEL}`}><span>Step {i + 1}</span>{hot && <span className="bg-[#090909] px-2 py-1 text-[#f4d44d]">{t.popular}</span>}</p>
                    <h2 className={`mt-3 ${H3}`}>{plan.name}</h2>
                    <p className="mt-4 flex items-end gap-2">
                      <span className="font-pixel text-[clamp(4rem,6vw,5.5rem)] leading-[0.8] tracking-[-0.08em]">{price(plan, interval)}</span>
                      <span className={`pb-1 opacity-60 ${LABEL}`}>/ mo</span>
                    </p>
                    <p className="mt-4 text-[14px] opacity-80">{t.plans[plan.id].line}</p>
                    <ul className="mt-5 grid gap-1.5 text-[14px] leading-5">
                      {[`${plan.spans} ${t.spansPerMonth}`, `${plan.retention} of history`, ...t.plans[plan.id].features].map((f) => (
                        <li key={f} className="flex gap-2.5"><span className={`mt-[7px] size-1.5 shrink-0 ${hot ? "bg-[#090909]" : "bg-[#f4d44d]"}`} aria-hidden="true" />{f}</li>
                      ))}
                    </ul>
                    <Link href={planHref(plan, interval)} className={`group mt-auto flex min-h-12 items-center justify-between px-4 ${hot ? "bg-[#090909] text-[#eceae3] hover:text-[#f4d44d]" : "border-2 border-[#eceae3] hover:bg-[#eceae3] hover:text-[#090909]"} ${LABEL} ${ring}`} style={{ marginTop: "1.75rem" }}>
                      {action(plan, t)} <Arrow />
                    </Link>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
      <div className="h-10 md:h-14" />
    </section>
  );
}

// ── Sections ───────────────────────────────────────────────────────────────────────────────

const RUN = [["AGENT", "support-agent"], ["LLM", "chat"], ["TOOL", "order.lookup"], ["TOOL", "docs.search"], ["LLM", "chat · retry"], ["TOOL", "refund.issue"]] as const;

/** One run plays step by step; each step lights a pixel and the counter ticks, so "a span" is something you watch. */
function SpanRun({ t, on }: { t: T; on: On }) {
  const ref = useRef<HTMLDivElement>(null);
  const seen = useInView(ref, { once: true, amount: 0.4 });
  const calm = useCalm();
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!seen || calm) return;
    const id = window.setInterval(() => setTick((v) => (v >= RUN.length ? v : v + 1)), 500);
    return () => window.clearInterval(id);
  }, [seen, calm]);
  const n = calm ? RUN.length : tick;
  return (
    <section className={`${ground(on)} ${SEC}`} aria-labelledby="span-run">
      <div className={`${WRAP} grid gap-12 lg:grid-cols-2 lg:items-center`}>
        <Head id="span-run" on={on} eyebrow="What you pay for" title={t.spanTitle} body={t.spanBody} />
        <div ref={ref} className={`border-2 ${line(on)} bg-[#090909] font-mono text-[13px] text-[#eceae3] shadow-[8px_8px_0_0_#f4d44d]`}>
          <div className={`flex items-center justify-between border-b-2 border-[#eceae3] px-5 py-4 ${LABEL}`}>
            <span>run_9f3a</span>
            <span className="flex items-center gap-3"><span className="font-pixel text-[2.25rem] normal-case leading-none tracking-[-0.05em] text-[#f4d44d]" aria-live="polite">{n}</span>{t.spanCounted(n)}</span>
          </div>
          <ul className="px-5 py-2">
            {RUN.map(([kind, name], i) => (
              <li key={name} className={`grid grid-cols-[14px_56px_1fr_auto] items-center gap-3 border-b border-[#eceae3]/15 py-3.5 transition-opacity duration-300 last:border-0 ${i < n ? "opacity-100" : "opacity-20"}`}>
                <span className={`size-3 ${i < n ? "bg-[#f4d44d]" : "border border-[#eceae3]/50"}`} aria-hidden="true" />
                <span className="text-[10px] tracking-[0.12em] text-[#eceae3]/55">{kind}</span>
                <span style={{ paddingLeft: i ? 12 : 0 }}>{name}</span>
                <span className="text-[#eceae3]/55">{t.runMeta[i]}</span>
              </li>
            ))}
          </ul>
          <p className={`border-t-2 border-[#eceae3] px-5 py-4 text-[#eceae3]/70 ${LABEL}`}>Free covers about 1,600 runs like this a month · Pro about 83,000</p>
        </div>
      </div>
    </section>
  );
}

const INCLUDED_HEAD: Record<string, string> = { steps: "In every plan", alerts: "Pro and Team", search: "In every plan", secrets: "In every plan", loops: "In every plan", report: "In every plan" };

/** Everything in a plan as the homepage's sprite tiles: ruled boxes that flip when pointed at. */
function Included({ on }: { on: On }) {
  return (
    <section className={`${ground(on)} ${SEC}`} aria-labelledby="included">
      <div className={WRAP}>
        <Head id="included" on={on} eyebrow="What you get" title="Every run, kept whole." />
        <ul className={`mt-12 grid border-l-2 border-t-2 ${line(on)} sm:grid-cols-2 lg:grid-cols-3`}>
          {KIT.map((item) => (
            <li key={item.id} className={`group border-b-2 border-r-2 ${line(on)} p-6 transition-colors duration-150 md:p-8 ${on === "ink" ? "hover:bg-[#eceae3] hover:text-[#090909]" : "hover:bg-[#090909] hover:text-[#eceae3]"}`}>
              <div className="flex items-start justify-between gap-4"><Sprite rows={item.sprite} size={56} /><span className={`opacity-60 ${LABEL}`}>{INCLUDED_HEAD[item.id]}</span></div>
              <h3 className="mt-6 font-pixel text-[2rem] leading-none tracking-[-0.05em]">{item.title}</h3>
              <p className="mt-3 text-[15px] leading-6 opacity-75">{item.body}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/** Three real bills, worked out from the plan list, as torn-off receipts. */
function Bills({ on }: { on: On }) {
  const bills = exampleBills();
  return (
    <section className={`${ground(on)} ${SEC}`} aria-labelledby="bills">
      <div className={WRAP}>
        <Head id="bills" on={on} eyebrow="Real months" title="What three agents actually pay." body="Spans are runs times steps. Each example sits on the smallest plan that fits it." />
        <ul className="mt-12 grid gap-8 md:grid-cols-3">
          {bills.map((bill, i) => (
            <li key={bill.label} className={`border-2 ${line(on)} p-6 font-mono text-[13px] ${i === 1 ? "bg-[#f4d44d] text-[#090909] !border-[#f4d44d]" : ""}`}>
              <p className={`flex justify-between ${LABEL}`}><span>{bill.label}</span><span>{bill.plan.name}</span></p>
              <p className="mt-3 text-[14px] leading-5 opacity-80">{bill.what}</p>
              <div className="my-4 border-t-2 border-dashed border-current opacity-50" />
              {([["Runs", num(bill.runs)], ["Steps each", String(bill.steps)], ["Spans", num(bill.spans)]] as const).map(([k, v]) => (
                <p key={k} className="flex items-baseline gap-2 py-1"><span>{k}</span><span className="mb-1 flex-1 border-b-2 border-dotted border-current opacity-30" /><span>{v}</span></p>
              ))}
              <div className="my-4 border-t-2 border-dashed border-current opacity-50" />
              <p className="flex items-end justify-between"><span className={LABEL}>A month</span><span className="font-pixel text-[4rem] leading-[0.8] tracking-[-0.08em]">{formatPrice(bill.monthly)}</span></p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/** What a limit does: the month's bar fills, the buffer fills, then new spans pause and the bill stays put. */
function LimitMeter({ on }: { on: On }) {
  const ref = useRef<HTMLDivElement>(null);
  const seen = useInView(ref, { once: true, amount: 0.5 });
  const calm = useCalm();
  const CELLS = 44;
  const limitAt = Math.round(CELLS / (1 + PAID_GRACE));
  const filled = calm || seen ? CELLS : 0;
  return (
    <section className={`${ground(on)} ${SEC}`} aria-labelledby="limit">
      <div className={WRAP}>
        <Head id="limit" on={on} eyebrow="Busy month?" title="Hit the limit, pay nothing extra." body={`Pro and Team get a ${Math.round(PAID_GRACE * 100)}% buffer past the included spans. After that, new spans pause until the month resets. Your bill never changes and saved traces stay.`} />
        <div ref={ref} className="mt-12">
          <div className="flex gap-[3px]" aria-hidden="true">
            {Array.from({ length: CELLS }, (_, i) => (
              <motion.span
                key={i}
                className={`h-12 flex-1 ${i < limitAt ? "bg-[#f4d44d]" : "bg-[repeating-linear-gradient(45deg,#f4d44d_0_3px,transparent_3px_6px)]"}`}
                initial={false}
                animate={{ opacity: i < filled ? 1 : 0.12 }}
                transition={{ delay: calm ? 0 : i * 0.045, duration: 0.15 }}
              />
            ))}
            <span className={`flex h-12 items-center border-2 ${line(on)} px-3 ${LABEL}`}>Paused</span>
          </div>
          <div className={`mt-4 grid grid-cols-3 ${LABEL}`}>
            <span>Day 1</span>
            <span className="text-center">500k included on Pro</span>
            <span className="text-right">+10% buffer · then paused</span>
          </div>
          <ul className={`mt-10 grid border-l-2 border-t-2 ${line(on)} md:grid-cols-3`}>
            {[["$0", "extra on your bill, ever"], ["100%", "of saved traces stay"], ["1st", "of the month: counts reset"]].map(([big, small]) => (
              <li key={small} className={`border-b-2 border-r-2 ${line(on)} p-6`}>
                <p className="font-pixel text-[3.5rem] leading-none tracking-[-0.07em]">{big}</p>
                <p className="mt-2 text-[15px] opacity-75">{small}</p>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

/** The full comparison, ruled like the menu: the featured column is the one yellow stripe. */
function Compare({ t, interval, on }: { t: T; interval: BillingInterval; on: On }) {
  const hot = (id: string) => id === FEATURED;
  const dim = on === "ink" ? "text-[#eceae3]/55" : "text-[#090909]/55";
  return (
    <section className={`${ground(on)} ${SEC}`} aria-labelledby="compare">
      <div className={WRAP}>
        <Head id="compare" on={on} eyebrow={t.compareEyebrow} title={t.compareTitle} />
        <div className={`mt-12 overflow-x-auto border-2 ${line(on)}`}>
          <table className="w-full min-w-[720px] border-collapse text-left">
            <caption className="sr-only">{t.compareCaption}</caption>
            <thead>
              <tr className={`border-b-2 ${line(on)}`}>
                <th scope="col" className={`p-5 font-normal ${dim} ${LABEL}`}>{t.capability}</th>
                {plans.map((plan) => (
                  <th key={plan.id} scope="col" className={`border-l-2 ${line(on)} p-5 ${hot(plan.id) ? "bg-[#f4d44d] text-[#090909]" : ""}`}>
                    <span className="block font-pixel text-[2rem] font-normal leading-none tracking-[-0.05em]">{plan.name}</span>
                    <span className={`mt-2 block font-normal opacity-60 ${LABEL}`}>{price(plan, interval)} {t.perMonth}</span>
                  </th>
                ))}
              </tr>
            </thead>
            {t.compareGroups.map((group) => (
              <tbody key={group.title}>
                <tr><th scope="colgroup" colSpan={4} className={`px-5 pb-2 pt-8 font-normal ${LABEL}`}>{group.title}</th></tr>
                {group.rows.map(([label, ...cells]) => (
                  <tr key={label} className={`border-t ${on === "ink" ? "border-[#eceae3]/20" : "border-[#090909]/20"}`}>
                    <th scope="row" className="px-5 py-3.5 text-[15px] font-normal">{label}</th>
                    {cells.slice(0, 3).map((cell, i) => (
                      <td key={plans[i].id} className={`border-l-2 ${line(on)} px-5 py-3.5 font-mono text-[12px] ${hot(plans[i].id) ? "bg-[#f4d44d]/15" : ""} ${cell === "—" ? "opacity-30" : ""}`}>
                        {cell === t.included ? <span className={`block size-2.5 ${on === "ink" ? "bg-[#f4d44d]" : "bg-[#090909]"}`} role="img" aria-label={t.included} /> : cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            ))}
            <tfoot>
              <tr className={`border-t-2 ${line(on)}`}>
                <td className="p-4" />
                {plans.map((plan) => (
                  <td key={plan.id} className={`border-l-2 ${line(on)} p-4`}>
                    <Link href={planHref(plan, interval)} className={`w-full !min-h-12 !px-4 ${hot(plan.id) ? primary(on) : secondary(on)}`}>{action(plan, t)}</Link>
                  </td>
                ))}
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    </section>
  );
}

/** The founding deal as its own quiet band, shown only while the offer runs. */
function FoundingBand({ show }: { show: boolean }) {
  if (!show) return null;
  return (
    <section className="bg-[#f4d44d] py-14 text-[#090909] md:py-20" aria-labelledby="founding">
      <div className={`${WRAP} grid gap-8 lg:grid-cols-[1fr_auto] lg:items-end`}>
        <div>
          <p className={LABEL}>Founding members</p>
          <h2 id="founding" className={`mt-5 ${H2}`}>40% off, for as long as you stay.</h2>
          <p className={`mt-5 max-w-xl ${BODY}`}>The first 20 paying teams on Pro or Team keep the founding price for life. It applies at checkout.</p>
        </div>
        <Link href={appHref(pricingCheckoutHref("pro", "monthly"))} className={`${BUTTON_INK}`}>Claim it on Pro <Arrow /></Link>
      </div>
    </section>
  );
}
const BUTTON_INK = "group inline-flex min-h-14 items-center gap-3 bg-[#090909] px-7 font-mono text-[11px] uppercase tracking-[0.14em] text-[#eceae3] shadow-[5px_5px_0_0_#eceae3] transition-transform hover:-translate-x-0.5 hover:-translate-y-0.5";

/** Questions as a sheet of ruled boxes, two across; each opens in place. */
function Faq({ t, founding, on }: { t: T; founding: boolean; on: On }) {
  const faqs = pricingFaqEntries(t, founding);
  return (
    <section className={`${ground(on)} ${SEC}`} aria-labelledby="faq">
      <div className={WRAP}>
        <Head id="faq" on={on} eyebrow={t.faqEyebrow} title={t.faqTitle} />
        <div className={`mt-12 grid border-l-2 border-t-2 ${line(on)} md:grid-cols-2`}>
          {faqs.map(([q, a]) => (
            <details key={q} className={`group border-b-2 border-r-2 ${line(on)}`}>
              <summary className={`flex min-h-20 cursor-pointer list-none items-center justify-between gap-6 px-6 py-5 font-pixel text-[1.5rem] leading-tight tracking-[-0.04em] transition-colors [&::-webkit-details-marker]:hidden ${on === "ink" ? "hover:bg-[#eceae3]/10" : "hover:bg-[#090909]/5"} ${ring}`}>
                {q}
                <svg viewBox="0 0 7 7" shapeRendering="crispEdges" className="size-5 shrink-0" aria-hidden="true">
                  <rect y="3" width="7" height="1" fill="currentColor" />
                  <rect x="3" width="1" height="7" fill="currentColor" className="group-open:hidden" />
                </svg>
              </summary>
              <p className="px-6 pb-6 text-[15px] leading-6 opacity-75">{a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

/** A morning close: the path by day, one line and one button. */
function Close({ t }: { t: T }) {
  return (
    <section className="[overflow:clip] bg-[#eceae3] text-[#090909]" aria-labelledby="close">
      <div className={`${WRAP} pb-6 pt-16 text-center md:pt-24`}>
        <h2 id="close" className={`mx-auto max-w-4xl ${HERO}`}>{t.closeTitle}</h2>
        <div className="mt-9 flex flex-wrap justify-center gap-4">
          <Link href={appHref("/sign-up")} className={primary("cream")}>{t.closeCta} <Arrow /></Link>
          <Link href="/contact" className={secondary("cream")}>{t.closeTalk}</Link>
        </div>
      </div>
      <TrailScene morning loop flagAt={0.85} className="h-[140px] md:h-[180px]" />
    </section>
  );
}

/** The night ends here: the path turns to morning and the rest of the page is cream. */
function Dawn() {
  return <TrailScene morning loop className="h-[120px] md:h-[150px]" />;
}

/** How much will you use: drag your runs a month, the robot walks the morning path to the plan that fits. */
function Estimator({ interval, t }: { interval: BillingInterval; t: T }) {
  const [v, setV] = useState(Math.round(sliderOf(8000)));
  const runs = runsAt(v);
  const match = planForSpans(runs * STEPS);
  return (
    <section className="[overflow:clip] bg-[#eceae3] text-[#090909]" aria-labelledby="estimate">
      <div className={`${WRAP} grid gap-10 pt-16 md:pt-24 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:items-end`}>
        <div>
          <Head id="estimate" on="cream" eyebrow="Which plan fits?" title="Drag to your runs a month." body={`A run is one job your agent does. We count about ${STEPS} steps per run.`} />
          <p className="mt-8 flex flex-wrap items-baseline gap-x-4">
            <output htmlFor="est-runs" className="font-pixel text-[clamp(3.5rem,6vw,5.5rem)] leading-none tracking-[-0.06em]">{num(runs)}</output>
            <span className={`opacity-60 ${LABEL}`}>runs a month · {num(runs * STEPS)} spans</span>
          </p>
        </div>
        <div className="border-2 border-[#090909] bg-[#090909] p-6 text-[#eceae3] shadow-[8px_8px_0_0_#f4d44d]" aria-live="polite">
          <p className={`flex items-center justify-between ${LABEL}`}><span>That fits</span><span className="bg-[#f4d44d] px-2 py-1 text-[#090909]">{match ? match.name : t.enterprise.name}</span></p>
          <p className="mt-4 flex items-end gap-2">
            <span className="font-pixel text-[clamp(4rem,6vw,5.5rem)] leading-[0.8] tracking-[-0.08em]">{match ? price(match, interval) : t.enterprise.price}</span>
            {match && <span className={`pb-1 opacity-60 ${LABEL}`}>{t.perMonth}</span>}
          </p>
          <p className="mt-4 text-[14px] leading-5 text-[#eceae3]/75">{match ? `Up to ${match.spans} spans a month, ${match.retention} of history.` : t.enterprise.line}</p>
          <Link href={match ? planHref(match, interval) : "/contact"} className={`mt-6 w-full ${primary("ink")}`}>{match ? action(match, t) : t.enterprise.cta} <Arrow /></Link>
        </div>
      </div>
      <div className="relative mt-10">
        <div className="relative h-[58px]">
          {plans.map((plan, i) => (
            <span key={plan.id} className={`absolute -translate-x-1/2 whitespace-nowrap text-center ${LABEL}`} style={{ left: `${(0.03 + MARKS[i] * 0.94) * 100}%` }}>
              <span className="block font-pixel text-[1.6rem] normal-case leading-none tracking-[-0.05em]">{plan.name}</span>
              <span className="mt-1 block opacity-60">up to {plan.spans}</span>
            </span>
          ))}
        </div>
        <PathScene at={0.03 + (v / 100) * 0.94} morning />
        <label htmlFor="est-runs" className="sr-only">Runs per month</label>
        <input id="est-runs" type="range" min={0} max={100} value={v} onChange={(e) => setV(Number(e.target.value))} aria-valuetext={`${num(runs)} runs a month`} className="pricing-range absolute inset-x-[3%] bottom-2 w-[94%]" />
      </div>
    </section>
  );
}

/** Second-section candidates under the pricing opening, chosen with `n` from 1 to 5. */
export function PricingSecond({ n, interval, t }: { n: number; interval: BillingInterval; t: T }) {
  if (n === 1) return <Estimator interval={interval} t={t} />;
  if (n === 2) return <SpanRun t={t} on="cream" />;
  if (n === 3) return <Bills on="cream" />;
  if (n === 4) return <LimitMeter on="cream" />;
  return <Included on="cream" />;
}

// ── The five pages ─────────────────────────────────────────────────────────────────────────

const PAGES: ((p: PageProps) => ReactNode)[] = [
  (p) => (<><Signposts {...p} /><SpanRun t={p.t} on="cream" /><Included on="ink" /><Compare t={p.t} interval={p.interval} on="cream" /><Faq t={p.t} founding={p.founding} on="ink" /><Close t={p.t} /></>),
  (p) => (<><ReceiptTop {...p} /><Bills on="cream" /><LimitMeter on="ink" /><Compare t={p.t} interval={p.interval} on="cream" /><Faq t={p.t} founding={p.founding} on="cream" /></>),
  (p) => (<><PosterTop {...p} /><Included on="cream" /><Bills on="ink" /><FoundingBand show={p.founding} /><Faq t={p.t} founding={p.founding} on="ink" /><Close t={p.t} /></>),
  (p) => (<><WalkTop {...p} /><SpanRun t={p.t} on="ink" /><LimitMeter on="cream" /><Compare t={p.t} interval={p.interval} on="cream" /><Faq t={p.t} founding={p.founding} on="ink" /></>),
  (p) => (<><StepsTop {...p} /><Dawn /><Included on="cream" /><Bills on="cream" /><Compare t={p.t} interval={p.interval} on="cream" /><Faq t={p.t} founding={p.founding} on="cream" /><Close t={p.t} /></>),
];

/** A whole pricing page in the homepage's pixel style; `variant` picks one of five takes. */
export function PricingVariant({ variant, ...props }: PageProps & { variant: number }) {
  const Page = PAGES[variant - 1] ?? PAGES[0];
  return <div className="overflow-x-clip">{Page(props)}</div>;
}
