"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import { motion } from "framer-motion";
import { appHref } from "@/lib/app-links";
import { pricingCheckoutHref, type BillingInterval } from "@/lib/billing-links";
import { formatPrice, monthlyPrice, plans, type Plan } from "@/lib/pricing-plans";
import { getCopy } from "@/lib/i18n";
import { spritePaths } from "@/components/marketing/home/kit";
import { YELLOW, pines, type Scene } from "@/components/marketing/home/pixels";
import { groundArt, robotInFront } from "@/components/marketing/home/hero-art";
import { NIGHT, landscapeUnder } from "@/components/marketing/home/sky";
import { useCalm } from "@/components/marketing/home/use-calm";
import { useGridCanvas } from "@/components/marketing/home/use-grid";
import { BODY, HERO, LABEL, primary, secondary } from "@/components/marketing/home/ui";
import { TrailScene } from "@/components/marketing/chrome/trail-scene";

type T = ReturnType<typeof getCopy>["pricing"];
export type HeroProps = { interval: BillingInterval; onInterval: (v: BillingInterval) => void; t: T; founding: boolean };

const WRAP = "mx-auto w-full max-w-[1360px] px-5 md:px-10";
const PRO = plans.find((p) => p.id === "pro")!;
const ring = "focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-[#f4d44d]";
const href = (plan: Plan, interval: BillingInterval) => (plan.id === "free" ? appHref("/sign-up") : appHref(pricingCheckoutHref(plan.id, interval)));
const price = (plan: Plan, interval: BillingInterval) => formatPrice(monthlyPrice(plan, interval));
const action = (plan: Plan, t: T) => (plan.id === "free" ? t.startFree : t.getPlan(plan.name));
const Arrow = () => <ArrowRight className="size-4 transition-transform group-hover:translate-x-1 motion-reduce:transition-none" aria-hidden="true" />;

const ICONS: Record<string, readonly string[]> = {
  free: ["............", "............", "............", "............", "....yyyy....", "...yyyyyy...", "...yyyyyy...", "....yyyy....", "............", ".##########.", "############", "............"],
  pro: ["..#.........", "..#yyyyyy...", "..#yyyyyyy..", "..#yyyyyy...", "..#yyyyy....", "..#.........", "..#.........", "..#.........", "..#.........", "..#.........", ".#####......", "............"],
  enterprise: ["............", ".....yy.....", "....####....", "...######...", "..########..", "..#..##..#..", "..#..##..#..", "..########..", "..#..##..#..", "..#..##..#..", "############", "............"],
  team: ["............", "....yyyy....", "....yyyy....", "............", "..########..", "..########..", "............", "############", "############", "............", "............", "............"],
};

function Icon({ id, size = 44, yellow = "#f4d44d" }: { id: string; size?: number; yellow?: string }) {
  const { cream, yellow: y } = spritePaths(ICONS[id]);
  return (
    <svg viewBox="0 0 12 12" width={size} height={size} shapeRendering="crispEdges" className="shrink-0" aria-hidden="true">
      <path d={cream} fill="currentColor" />
      <path d={y} fill={yellow} />
    </svg>
  );
}

/** The billing switch, kept small: the chosen side is cream so yellow stays for the one action. */
function Toggle({ interval, onInterval, t }: Pick<HeroProps, "interval" | "onInterval" | "t">) {
  return (
    <div className={`flex w-fit border-2 border-[#eceae3] ${LABEL}`}>
      {(["monthly", "annual"] as const).map((value) => (
        <button key={value} type="button" aria-pressed={value === interval} onClick={() => onInterval(value)} className={`min-h-10 px-4 transition-colors ${value === interval ? "bg-[#eceae3] text-[#090909]" : "hover:bg-[#eceae3]/15"} ${ring}`}>
          {value === "monthly" ? t.monthly : t.annual}
        </button>
      ))}
    </div>
  );
}

/** The quiet facts under every opening: no card, never billed extra, the founding deal, Enterprise. */
function Fine({ t, founding, className = "", enterprise = true }: { t: T; founding: boolean; className?: string; enterprise?: boolean }) {
  return (
    <div className={`flex flex-wrap items-center gap-x-8 gap-y-3 text-[14px] text-[#eceae3]/70 ${className}`}>
      <span>No card for Free · never billed extra</span>
      {founding && (
        <span className="flex items-center gap-2">
          <span className="size-2 bg-[#f4d44d]" aria-hidden="true" />
          Founding members: 40% off for life, first 20 teams
        </span>
      )}
      {enterprise && (
        <Link href="/contact" className={`group ml-auto inline-flex items-center gap-2 text-[#eceae3] underline-offset-4 hover:underline ${ring}`}>
          {t.enterprise.name}? {t.enterprise.cta} <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-1" aria-hidden="true" />
        </Link>
      )}
    </div>
  );
}

function Headline({ t, children }: { t: T; children?: ReactNode }) {
  return (
    <div>
      <p className={`text-[#eceae3]/60 ${LABEL}`}>{t.eyebrow}</p>
      <h1 className={`mt-4 ${HERO} !text-[clamp(2.8rem,6vw,5.75rem)]`}>Start free.<br />Pay as you grow.</h1>
      <p className={`mt-4 max-w-xl text-[#eceae3]/70 ${BODY}`}>Every plan records every step your agent takes.</p>
      {children}
    </div>
  );
}

/** A plan as a ruled box. `lit` is the one plan the page points at. */
function PlanBox({ plan, interval, t, lit, tone = "cream", cta = false }: { plan: Plan; interval: BillingInterval; t: T; lit: boolean; tone?: "cream" | "yellow"; cta?: boolean }) {
  const on = lit ? (tone === "yellow" ? "bg-[#f4d44d] text-[#090909]" : "bg-[#eceae3] text-[#090909]") : "";
  return (
    <div className={`flex h-full flex-col p-6 transition-colors duration-500 md:p-7 ${on}`}>
      <div className="flex items-center gap-4">
        <Icon id={plan.id} yellow={lit && tone === "yellow" ? "#090909" : "#f4d44d"} />
        <div>
          <h2 className="font-pixel text-[2.25rem] leading-none tracking-[-0.05em]">{plan.name}</h2>
          <p className="mt-1 text-[14px] opacity-75">{t.plans[plan.id].line}</p>
        </div>
      </div>
      <p className="mt-6 flex items-end gap-2">
        <span className="font-pixel text-[clamp(4.25rem,6.5vw,6rem)] leading-[0.8] tracking-[-0.08em]">{price(plan, interval)}</span>
        <span className={`pb-1 opacity-60 ${LABEL}`}>{t.perMonth}</span>
      </p>
      <p className={`mt-3 opacity-60 ${LABEL}`}>{plan.spans} spans · {plan.retention} of history</p>
      <ul className="mt-6 grid gap-1.5 text-[14px] leading-5">
        {t.plans[plan.id].features.slice(0, 3).map((f) => (
          <li key={f} className="flex gap-2.5"><span className="mt-[7px] size-1.5 shrink-0 bg-current opacity-50" aria-hidden="true" />{f}</li>
        ))}
      </ul>
      <Link
        href={href(plan, interval)}
        className={`mt-auto w-full ${lit ? (tone === "yellow" ? `group inline-flex min-h-14 items-center justify-center gap-3 bg-[#090909] px-7 font-mono text-[11px] uppercase tracking-[0.14em] text-[#eceae3] hover:text-[#f4d44d] ${ring}` : primary("cream")) : cta ? primary("ink") : secondary("ink")}`}
        style={{ marginTop: "2rem" }}
      >
        {action(plan, t)} <Arrow />
      </Link>
    </div>
  );
}

// ── 1 · Signposts at night ─────────────────────────────────────────────────────────────────

function Signposts({ interval, onInterval, t, founding }: HeroProps) {
  return (
    <section id="plans" className="[overflow:clip] bg-[#090909] text-[#eceae3]">
      <div className={`${WRAP} pt-10 md:pt-14`}>
        <div className="flex flex-wrap items-end justify-between gap-8">
          <Headline t={t} />
          <Toggle interval={interval} onInterval={onInterval} t={t} />
        </div>
        <ul className="mt-10 grid border-l-2 border-t-2 border-[#eceae3] md:grid-cols-3">
          {plans.map((plan) => (
            <li key={plan.id} className="border-b-2 border-r-2 border-[#eceae3]"><PlanBox plan={plan} interval={interval} t={t} lit={plan.id === "pro"} /></li>
          ))}
        </ul>
        <Fine t={t} founding={founding} className="mt-6" />
      </div>
      <TrailScene loop flagAt={0.9} className="mt-8 h-[120px] md:h-[150px]" />
    </section>
  );
}

// ── 2 · The robot picks for you ────────────────────────────────────────────────────────────

/** The night path; the robot walks in from the left, lights the stones behind it and stops at `goal`. */
function WalkTo({ goal, onArrive }: { goal: number; onArrive: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const calm = useCalm();
  const pos = useRef<number | null>(null);
  const last = useRef(0);
  const done = useRef(false);
  useGridCanvas(
    ref,
    ({ px, seconds }) => {
      const dt = Math.min(0.1, Math.max(0, seconds - last.current));
      last.current = seconds;
      const groundY = px.h - Math.min(10, Math.round(px.h * 0.3));
      const target = Math.round(goal * px.w);
      const from = pos.current ?? -12;
      const step = 30 * dt;
      const x = calm || Math.abs(target - from) <= step ? target : from + Math.sign(target - from) * step;
      pos.current = x;
      const moving = x !== target;
      if (!moving && !done.current && goal > 0) {
        done.current = true;
        onArrive();
      }
      const s: Scene = { px, cam: 0, groundY, t: seconds };
      landscapeUnder(s, 0.8, 0.5, [], { stars: 55, sun: -1, bands: 0 });
      pines(s, [[target - 14, target + 14]], 1);
      groundArt(s, [], (wx) => (wx < x + 4 ? YELLOW : undefined));
      robotInFront(px, Math.round(x), groundY - 3, moving ? Math.floor(seconds * 8) : Math.floor(seconds * 1.5) % 2, false, false, { solid: true });
    },
    { still: false },
  );
  return (
    <div className="h-[120px] overflow-hidden bg-[#090909] md:h-[150px]" aria-hidden="true">
      <canvas ref={ref} className="block [image-rendering:pixelated]" />
    </div>
  );
}

function RobotPicks({ interval, onInterval, t, founding }: HeroProps) {
  const proRef = useRef<HTMLLIElement>(null);
  const [goal, setGoal] = useState(0);
  const [arrived, setArrived] = useState(false);
  useEffect(() => {
    const measure = () => {
      const r = proRef.current?.getBoundingClientRect();
      if (r) setGoal((r.left + r.width / 2) / document.documentElement.clientWidth);
    };
    measure();
    // On a phone the plans stack above the path, so Pro is lit from the start.
    if (window.matchMedia("(max-width: 767px)").matches) window.setTimeout(() => setArrived(true), 0);
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);
  return (
    <section id="plans" className="[overflow:clip] bg-[#090909] text-[#eceae3]">
      <div className={`${WRAP} pt-10 md:pt-14`}>
        <div className="flex flex-wrap items-end justify-between gap-8">
          <Headline t={t} />
          <Toggle interval={interval} onInterval={onInterval} t={t} />
        </div>
        <ul className="mt-10 grid border-l-2 border-t-2 border-[#eceae3] md:grid-cols-3">
          {plans.map((plan) => (
            <li key={plan.id} ref={plan.id === "pro" ? proRef : undefined} className="border-b-2 border-r-2 border-[#eceae3]">
              <PlanBox plan={plan} interval={interval} t={t} lit={plan.id === "pro" && arrived} tone="yellow" />
            </li>
          ))}
        </ul>
      </div>
      <WalkTo goal={goal} onArrive={() => setArrived(true)} />
      <div className={`${WRAP} pb-10`}>
        <Fine t={t} founding={founding} className="mt-2" />
      </div>
    </section>
  );
}

// ── 3 · Receipt ────────────────────────────────────────────────────────────────────────────

function Receipt({ interval, onInterval, t, founding }: HeroProps) {
  const calm = useCalm();
  const [pick, setPick] = useState<Plan["id"]>("pro");
  const plan = plans.find((p) => p.id === pick)!;
  const rows: [string, string][] = [
    ["Spans a month", plan.spanLimit.toLocaleString("en-US")],
    ["History kept", plan.retention],
    ["Members", plan.members],
    ...t.plans[plan.id].features.slice(0, 3).map((f) => [f, "included"] as [string, string]),
    ["Overage", "never billed"],
  ];
  return (
    <section id="plans" className="[overflow:clip] bg-[#090909] text-[#eceae3]">
      <div className={`${WRAP} grid gap-12 pb-12 pt-10 md:pt-14 lg:grid-cols-[minmax(0,1fr)_minmax(0,440px)] lg:gap-16`}>
        <div className="flex flex-col">
          <Headline t={t}>
            <p className={`mt-6 max-w-lg text-[#eceae3]/75 ${BODY}`}>One fixed price a month. No seats to count, no overage line.</p>
          </Headline>
          <div className="mt-8"><Toggle interval={interval} onInterval={onInterval} t={t} /></div>
          <ul className="mt-8 grid border-t-2 border-[#eceae3]" role="radiogroup" aria-label="Plan">
            {plans.map((p) => {
              const on = p.id === pick;
              return (
                <li key={p.id} className="border-b-2 border-[#eceae3]">
                  <button type="button" role="radio" aria-checked={on} onClick={() => setPick(p.id)} className={`flex w-full items-center gap-5 px-4 py-4 text-left transition-colors ${on ? "bg-[#eceae3] text-[#090909]" : "hover:bg-[#eceae3]/10"} ${ring}`}>
                    <Icon id={p.id} size={36} />
                    <span className="flex-1">
                      <span className="block font-pixel text-[2rem] leading-none tracking-[-0.05em]">{p.name}</span>
                      <span className="mt-1 block text-[14px] opacity-75">{t.plans[p.id].line}</span>
                    </span>
                    <span className="font-pixel text-[2.5rem] leading-none tracking-[-0.06em]">{price(p, interval)}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          <Fine t={t} founding={founding} className="mt-6" />
        </div>
        <div className="self-center bg-[#eceae3] px-7 pb-10 pt-7 font-mono text-[13px] text-[#090909] [clip-path:polygon(0_0,100%_0,100%_calc(100%-12px),95%_100%,90%_calc(100%-12px),85%_100%,80%_calc(100%-12px),75%_100%,70%_calc(100%-12px),65%_100%,60%_calc(100%-12px),55%_100%,50%_calc(100%-12px),45%_100%,40%_calc(100%-12px),35%_100%,30%_calc(100%-12px),25%_100%,20%_calc(100%-12px),15%_100%,10%_calc(100%-12px),5%_100%,0_calc(100%-12px))]">
          <p className={`flex justify-between ${LABEL}`}><span>Uncoil · your month</span><span>{interval === "annual" ? "billed yearly" : "billed monthly"}</span></p>
          <p className="mt-5 font-pixel text-[2.5rem] leading-none tracking-[-0.05em]">{plan.name}</p>
          <div className="my-5 border-t-2 border-dashed border-[#090909]" />
          <motion.ul key={`${plan.id}${interval}`} className="grid gap-2.5" initial="hide" animate="show" variants={{ show: { transition: { staggerChildren: calm ? 0 : 0.07 } } }}>
            {rows.map(([k, v]) => (
              <motion.li key={k} variants={{ hide: calm ? {} : { opacity: 0, y: -6 }, show: { opacity: 1, y: 0 } }} className="flex items-baseline gap-2">
                <span>{k}</span>
                <span className="mb-1 flex-1 border-b-2 border-dotted border-[#090909]/40" aria-hidden="true" />
                <span className={v === "included" ? "opacity-60" : ""}>{v}</span>
              </motion.li>
            ))}
          </motion.ul>
          <div className="my-5 border-t-2 border-dashed border-[#090909]" />
          <p className="flex items-end justify-between"><span className={LABEL}>Total a month</span><span className="font-pixel text-[4.5rem] leading-[0.8] tracking-[-0.08em]">{price(plan, interval)}</span></p>
          <Link href={href(plan, interval)} className={`mt-8 w-full ${primary("cream")}`}>{action(plan, t)} <Arrow /></Link>
        </div>
      </div>
    </section>
  );
}

// ── 4 · Giant price ────────────────────────────────────────────────────────────────────────

/** The robot on the page grid, standing still and shifting its feet. */
function Robot() {
  const ref = useRef<HTMLCanvasElement>(null);
  const calm = useCalm();
  useGridCanvas(
    ref,
    ({ px, seconds }) => {
      px.clear();
      robotInFront(px, Math.round(px.w / 2), px.h, calm ? 0 : Math.floor(seconds * 1.5) % 2, false, false, { solid: true });
    },
    { still: calm },
  );
  return (
    <div className="h-[84px] w-[96px]" aria-hidden="true">
      <canvas ref={ref} className="block [image-rendering:pixelated]" />
    </div>
  );
}

function GiantPrice({ interval, onInterval, t, founding }: HeroProps) {
  const others = plans.filter((p) => p.id !== "pro");
  return (
    <section id="plans" className="[overflow:clip] bg-[#090909] text-[#eceae3]">
      <div className={`${WRAP} pb-12 pt-10 md:pt-14`}>
        <div className="grid gap-10 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] lg:items-stretch">
          <div className="flex flex-col">
            <p className={`text-[#eceae3]/60 ${LABEL}`}>{t.eyebrow} · most teams pick Pro</p>
            <div className="relative mt-4 w-fit">
              <div className="absolute -top-[70px] right-[6%] hidden md:block"><Robot /></div>
              <p className="font-pixel text-[clamp(9rem,21vw,19rem)] leading-[0.78] tracking-[-0.09em]">{price(PRO, interval)}</p>
            </div>
            <p className={`mt-5 flex flex-wrap items-center gap-x-3 ${LABEL}`}>
              <span className="text-[#f4d44d]">Pro</span> a month · {PRO.spans} spans · {PRO.retention} of history · {t.plans.pro.features.slice(0, 2).join(" · ")}
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-5">
              <Link href={href(PRO, interval)} className={primary("ink")}>{action(PRO, t)} <Arrow /></Link>
              <Toggle interval={interval} onInterval={onInterval} t={t} />
            </div>
          </div>
          <ul className="grid border-l-2 border-t-2 border-[#eceae3]">
            {others.map((plan) => (
              <li key={plan.id} className="border-b-2 border-r-2 border-[#eceae3]">
                <Link href={href(plan, interval)} className={`group flex h-full items-center gap-5 p-6 transition-colors hover:bg-[#eceae3] hover:text-[#090909] ${ring}`}>
                  <Icon id={plan.id} />
                  <span className="flex-1">
                    <span className="block font-pixel text-[2.25rem] leading-none tracking-[-0.05em]">{plan.name}</span>
                    <span className="mt-1 block text-[14px] opacity-75">{t.plans[plan.id].line}</span>
                    <span className={`mt-3 block opacity-60 ${LABEL}`}>{plan.spans} spans · {plan.retention}</span>
                  </span>
                  <span className="text-right">
                    <span className="block font-pixel text-[3.5rem] leading-none tracking-[-0.07em]">{price(plan, interval)}</span>
                    <span className={`mt-2 flex items-center justify-end gap-2 ${LABEL}`}>{action(plan, t)} <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-1" aria-hidden="true" /></span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
        <Fine t={t} founding={founding} className="mt-10 border-t-2 border-[#eceae3] pt-5" />
      </div>
    </section>
  );
}

// ── 5 · Under the night sky ────────────────────────────────────────────────────────────────

/** The homepage's night: sky, banded sun on the far ridge, pines and the lit path, behind the plans. */
function Night() {
  const ref = useRef<HTMLCanvasElement>(null);
  const calm = useCalm();
  useGridCanvas(
    ref,
    ({ px, seconds }) => {
      const groundY = px.h - 12;
      const s: Scene = { px, cam: 0, groundY, t: seconds };
      const rx = calm ? Math.round(px.w * 0.3) : Math.round(((seconds * 10) % (px.w + 30)) - 15);
      landscapeUnder(s, 0.86, 0.32, [], NIGHT);
      pines(s, [], 1);
      groundArt(s, [], (wx) => (wx < rx + 4 ? YELLOW : undefined));
      robotInFront(px, rx, groundY - 3, calm ? 0 : Math.floor(seconds * 8), false, false, { solid: true });
    },
    { still: calm },
  );
  return (
    <div className="absolute inset-0 -z-10 overflow-hidden" aria-hidden="true">
      <canvas ref={ref} className="block [image-rendering:pixelated]" />
    </div>
  );
}

function NightSky({ interval, onInterval, t, founding }: HeroProps) {
  return (
    <section id="plans" className="relative isolate [overflow:clip] bg-[#090909] text-[#eceae3]">
      <Night />
      <div className={`${WRAP} pb-[230px] pt-10 md:pb-[300px] md:pt-14`}>
        <div className="flex flex-wrap items-end justify-between gap-8">
          <Headline t={t} />
          <Toggle interval={interval} onInterval={onInterval} t={t} />
        </div>
        <ul className="mt-10 grid gap-5 md:grid-cols-3">
          {plans.map((plan) => (
            <li key={plan.id} className={`border-2 bg-[#090909] ${plan.id === "pro" ? "border-[#f4d44d] shadow-[8px_8px_0_0_#f4d44d]" : "border-[#eceae3]"}`}>
              <PlanBox plan={plan} interval={interval} t={t} lit={false} cta={plan.id === "pro"} />
            </li>
          ))}
        </ul>
        <div className="mt-6 bg-[#090909] px-4 py-3"><Fine t={t} founding={founding} /></div>
      </div>
    </section>
  );
}

// ── 6 · Bento ──────────────────────────────────────────────────────────────────────────────

/** Enterprise as a full card beside the paid plans: no number, a conversation. */
function EnterpriseBox({ t }: { t: T }) {
  return (
    <div className="flex h-full flex-col p-6 md:p-7">
      <div className="flex items-center gap-4">
        <Icon id="enterprise" />
        <div>
          <h2 className="font-pixel text-[2.25rem] leading-none tracking-[-0.05em]">{t.enterprise.name}</h2>
          <p className="mt-1 text-[14px] opacity-75">{t.enterprise.line}</p>
        </div>
      </div>
      <p className="mt-6 font-pixel text-[clamp(3.25rem,5vw,4.5rem)] leading-[0.8] tracking-[-0.07em]">{t.enterprise.price}</p>
      <p className={`mt-3 opacity-60 ${LABEL}`}>{t.enterprise.spans}</p>
      <ul className="mt-6 grid gap-1.5 text-[14px] leading-5">
        {t.enterprise.features.slice(0, 3).map((f) => (
          <li key={f} className="flex gap-2.5"><span className="mt-[7px] size-1.5 shrink-0 bg-current opacity-50" aria-hidden="true" />{f}</li>
        ))}
      </ul>
      <Link href="/contact" className={`mt-auto w-full ${secondary("ink")}`} style={{ marginTop: "2rem" }}>
        {t.enterprise.cta} <Arrow />
      </Link>
    </div>
  );
}

/**
 * Pro, Team and Enterprise as three cards, with Free as one wide card under all three. The
 * robot walks the night path inside Free: that is where everyone starts.
 */
function Bento({ interval, onInterval, t, founding }: HeroProps) {
  const free = plans.find((p) => p.id === "free")!;
  return (
    <section id="plans" className="[overflow:clip] bg-[#090909] text-[#eceae3]">
      <div className={`${WRAP} pb-12 pt-10 md:pt-14`}>
        <div className="flex flex-wrap items-end justify-between gap-8">
          <Headline t={t} />
          <Toggle interval={interval} onInterval={onInterval} t={t} />
        </div>
        <ul className="mt-10 grid border-l-2 border-t-2 border-[#eceae3] md:grid-cols-3">
          {plans.filter((p) => p.id !== "free").map((plan) => (
            <li key={plan.id} className="border-b-2 border-r-2 border-[#eceae3]"><PlanBox plan={plan} interval={interval} t={t} lit={plan.id === "pro"} /></li>
          ))}
          <li className="border-b-2 border-r-2 border-[#eceae3]"><EnterpriseBox t={t} /></li>
          <li className="border-b-2 border-r-2 border-[#eceae3] md:col-span-3">
            <div className="grid items-center gap-6 p-6 md:grid-cols-[minmax(0,1.1fr)_auto_minmax(0,1.2fr)_auto] md:gap-10 md:p-7">
              <div className="flex items-center gap-4">
                <Icon id="free" />
                <div>
                  <h2 className="font-pixel text-[2.25rem] leading-none tracking-[-0.05em]">{free.name}</h2>
                  <p className="mt-1 text-[14px] opacity-75">{t.plans.free.line} No card needed.</p>
                </div>
              </div>
              <p className="flex items-end gap-2">
                <span className="font-pixel text-[clamp(4.25rem,6.5vw,6rem)] leading-[0.8] tracking-[-0.08em]">$0</span>
                <span className={`pb-1 opacity-60 ${LABEL}`}>{t.perMonth}</span>
              </p>
              <ul className="grid gap-1.5 text-[14px] leading-5 sm:grid-cols-2">
                {[`${free.spans} spans a month`, `${free.retention} of history`, ...t.plans.free.features.slice(0, 2)].map((f) => (
                  <li key={f} className="flex gap-2.5"><span className="mt-[7px] size-1.5 shrink-0 bg-current opacity-50" aria-hidden="true" />{f}</li>
                ))}
              </ul>
              <Link href={href(free, interval)} className={secondary("ink")}>{t.startFree} <Arrow /></Link>
            </div>
            <TrailScene loop flagAt={0.94} className="h-[84px] md:h-[104px]" />
          </li>
        </ul>
        <Fine t={t} founding={founding} enterprise={false} className="mt-6" />
      </div>
    </section>
  );
}

export const HEROES = [Signposts, RobotPicks, Receipt, GiantPrice, NightSky, Bento];

/** One of the five openings for /pricing, chosen with `n` from 1 to 5. */
export function PricingHero({ n, ...props }: HeroProps & { n: number }) {
  const Hero = HEROES[n - 1] ?? Signposts;
  return <Hero {...props} />;
}
