"use client";

import Link from "next/link";
import { type ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import { appHref } from "@/lib/app-links";
import { pricingCheckoutHref, type BillingInterval } from "@/lib/billing-links";
import { formatPrice, monthlyPrice, plans, type Plan } from "@/lib/pricing-plans";
import { getCopy } from "@/lib/i18n";
import { spritePaths } from "@/components/marketing/home/kit";

import { BODY, HERO, LABEL, primary, secondary } from "@/components/marketing/home/ui";
import { TrailScene } from "@/components/marketing/chrome/trail-scene";

type T = ReturnType<typeof getCopy>["pricing"];
export type HeroProps = { interval: BillingInterval; onInterval: (v: BillingInterval) => void; t: T; founding: boolean };

const WRAP = "mx-auto w-full max-w-[1360px] px-5 md:px-10";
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

export function Icon({ id, size = 44, yellow = "#f4d44d" }: { id: string; size?: number; yellow?: string }) {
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
export function PricingHero({ interval, onInterval, t, founding }: HeroProps) {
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
