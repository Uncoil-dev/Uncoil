"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import { appHref } from "@/lib/app-links";
import { pricingCheckoutHref, type BillingInterval } from "@/lib/billing-links";
import { formatPrice, monthlyPrice, plans, projectsLabel, type Plan } from "@/lib/pricing-plans";
import { getCopy } from "@/lib/i18n";
import { PROGRAMS } from "@/components/marketing/startups/startups-data";
import { spritePaths } from "@/components/marketing/home/kit";
import { DarkField } from "@/components/marketing/home/rounds/dark-field";
import { BODY, LABEL, primary, secondary } from "@/components/marketing/home/ui";

type T = ReturnType<typeof getCopy>["pricing"];
export type HeroProps = { interval: BillingInterval; onInterval: (v: BillingInterval) => void; t: T; founding: boolean };

const WRAP = "mx-auto w-full max-w-[1280px] px-5 md:px-10";
const ring = "focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-[#f4d44d]";
const href = (plan: Plan, interval: BillingInterval) => (plan.id === "free" ? appHref("/sign-up") : appHref(pricingCheckoutHref(plan.id, interval)));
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

/** The billing switch: the chosen side is cream, so yellow stays for the one action. */
function Toggle({ interval, onInterval, t }: Pick<HeroProps, "interval" | "onInterval" | "t">) {
  return (
    <div role="group" aria-label="Billing period" className={`flex w-fit border-2 border-[#eceae3] ${LABEL}`}>
      {(["monthly", "annual"] as const).map((value) => (
        <button key={value} type="button" aria-pressed={value === interval} onClick={() => onInterval(value)} className={`min-h-11 px-4 transition-colors ${value === interval ? "bg-[#eceae3] text-[#090909]" : "hover:bg-[#eceae3]/15"} ${ring}`}>
          {value === "monthly" ? t.monthly : t.annual}
        </button>
      ))}
    </div>
  );
}

/** One column of the plan grid. Every row is the same fact for every plan, so plans read across. */
type Column = { id: string; name: string; line: string; price: string; per: boolean; rows: readonly string[]; features: readonly string[]; cta: ReactNode };

/** The row names on the left of the grid, and on phones beside each value. */
const ROWS = ["Spans a month", "History", "Members", "Projects"] as const;

const ENTERPRISE_ROWS = ["Custom", "Custom", "Unlimited", "Custom"] as const;

function columns(interval: BillingInterval, t: T): Column[] {
  const paid = plans.map<Column>((plan) => ({
    id: plan.id,
    name: plan.name,
    line: t.plans[plan.id].line,
    price: formatPrice(monthlyPrice(plan, interval)),
    per: true,
    rows: [plan.spans, plan.retention, plan.members, projectsLabel(plan)],
    features: t.plans[plan.id].features.slice(0, 3),
    cta: (
      <Link href={href(plan, interval)} className={`w-full ${plan.id === "pro" ? primary("cream") : secondary("ink")}`}>
        {action(plan, t)} <Arrow />
      </Link>
    ),
  }));
  const enterprise: Column = {
    id: "enterprise",
    name: t.enterprise.name,
    line: t.enterprise.line,
    price: t.enterprise.price,
    per: false,
    rows: ENTERPRISE_ROWS,
    features: t.enterprise.features.slice(0, 3),
    cta: (
      <Link href="/contact" className={`w-full ${secondary("ink")}`}>
        {t.enterprise.cta} <Arrow />
      </Link>
    ),
  };
  return [...paid, enterprise];
}

/** The grid has eight rows: head, price, four facts, features and the way in. Columns share them through subgrid. */
const SPAN = "lg:row-span-8 lg:grid lg:grid-rows-subgrid";

function PlanColumn({ c, t }: { c: Column; t: T }) {
  const lit = c.id === "pro";
  return (
    <li
      aria-label={c.name}
      className={`relative flex flex-col gap-5 p-6 ${SPAN} lg:gap-0 lg:px-6 lg:py-0 ${lit ? "bg-[#eceae3] text-[#090909] max-lg:order-first lg:-my-5 lg:py-5" : "border-[#eceae3]/20 text-[#eceae3] max-lg:border-2 lg:border-l"}`}
    >
      <div className="flex items-center gap-4 lg:pb-6 lg:pt-7">
        <Icon id={c.id} size={40} yellow={lit ? "#090909" : "#f4d44d"} />
        <div>
          <h2 className="font-pixel text-[2rem] leading-none tracking-[-0.05em]">{c.name}</h2>
          <p className={`mt-1 text-[14px] leading-5 ${lit ? "text-black/65" : "text-[#eceae3]/60"}`}>{c.line}</p>
        </div>
      </div>
      <p className="flex items-end gap-2 lg:pb-6">
        <span className="font-pixel text-[clamp(3.25rem,4.6vw,4.5rem)] leading-[0.8] tracking-[-0.08em]">{c.price}</span>
        {c.per && <span className={`pb-1 opacity-60 ${LABEL}`}>{t.perMonth}</span>}
      </p>
      {c.rows.map((v, i) => (
        <p key={ROWS[i]} className={`flex items-baseline justify-between gap-4 border-t py-3 text-[15px] ${lit ? "border-black/15" : "border-[#eceae3]/15"}`}>
          <span className={`lg:sr-only ${LABEL} opacity-60`}>{ROWS[i]}</span>
          <span className="font-mono text-[14px]">{v}</span>
        </p>
      ))}
      <ul className={`grid content-start gap-1.5 border-t pt-4 text-[14px] leading-5 lg:pb-6 ${lit ? "border-black/15" : "border-[#eceae3]/15"}`}>
        {c.features.map((f) => (
          <li key={f} className="flex gap-2.5">
            <span className={`mt-[7px] size-1.5 shrink-0 ${lit ? "bg-[#090909]" : "bg-[#f4d44d]"}`} aria-hidden="true" />
            {f}
          </li>
        ))}
      </ul>
      <div className="lg:pb-7">{c.cta}</div>
    </li>
  );
}

/** The left column of the grid: the name of each row, lined up with the plans' values. */
function RowNames() {
  return (
    <li aria-hidden="true" className={`hidden text-[#eceae3]/55 ${SPAN} lg:pr-6`}>
      <span />
      <span className={`self-end pb-7 ${LABEL}`}>Per month</span>
      {ROWS.map((r) => (
        <span key={r} className={`flex items-center border-t border-[#eceae3]/15 py-3 ${LABEL}`}>{r}</span>
      ))}
      <span className={`border-t border-[#eceae3]/15 pt-4 ${LABEL}`}>Stand-outs</span>
      <span />
    </li>
  );
}

/** Ways to pay less, from the startups programs plus self-hosting, as one ruled row of links. */
function PayLess() {
  const deals = [
    ...PROGRAMS.map((p) => ({ name: p.name, deal: p.deal, href: "/startups" })),
    { name: "Self-host", deal: "Free, MIT licence", href: "/docs/self-hosting" },
  ];
  return (
    <nav aria-label="Ways to pay less" className="mt-6 grid border-t border-[#eceae3]/20 pt-5 sm:grid-cols-2 lg:grid-cols-[150px_repeat(4,minmax(0,1fr))]">
      <p className={`py-2 text-[#eceae3]/55 sm:col-span-2 lg:col-span-1 ${LABEL}`}>Pay less</p>
      {deals.map((d) => (
        <Link key={d.name} href={d.href} className={`group flex flex-col gap-1 py-2 pr-4 ${ring}`}>
          <span className={`text-[#eceae3]/55 ${LABEL}`}>{d.name}</span>
          <span className="text-[15px] text-[#eceae3] underline-offset-4 group-hover:underline">{d.deal} <span aria-hidden="true">&rarr;</span></span>
        </Link>
      ))}
    </nav>
  );
}

/**
 * The top of the pricing page: the headline and billing switch over one wide grid, with the row
 * names down the left and every plan lined up row by row, so a visitor compares spans, history,
 * members and projects straight across. Pro is the one cream column, standing out above and below
 * the grid. The founding deal shows under it while it runs.
 */
export function PricingHero({ interval, onInterval, t, founding }: HeroProps) {
  return (
    <section id="plans" aria-labelledby="plans-title" className="relative isolate bg-[#090909] text-[#eceae3]">
      <DarkField edges="top" />
      <div className={`${WRAP} pb-16 pt-12 md:pb-20 md:pt-16`}>
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
          <div>
            <p className={`text-[#eceae3]/55 ${LABEL}`}>{t.eyebrow}</p>
            <h1 id="plans-title" className="mt-4 font-pixel normal-case text-[clamp(2.8rem,6.4vw,6rem)] leading-[0.88] tracking-[-0.07em]">
              Start free.<br />Pay as you grow<span className="text-[#f4d44d]">.</span>
            </h1>
          </div>
          <div className="grid gap-4 lg:justify-items-end">
            <p className={`max-w-sm text-[#eceae3]/70 lg:text-right ${BODY}`}>One price a month per project. Never a bill for going over. Only spans count toward the limit; scores never do.</p>
            <Toggle interval={interval} onInterval={onInterval} t={t} />
          </div>
        </div>
        <ul className="mt-12 grid gap-4 lg:mt-14 lg:grid-cols-[150px_repeat(4,minmax(0,1fr))] lg:grid-rows-[repeat(8,auto)] lg:gap-0 lg:border-y lg:border-[#eceae3]/20">
          <RowNames />
          {columns(interval, t).map((c) => (
            <PlanColumn key={c.id} c={c} t={t} />
          ))}
        </ul>
        <div className="mt-10 flex flex-wrap items-center gap-x-8 gap-y-3 text-[14px] text-[#eceae3]/70">
          <span>No card for Free. Pro and Team start with 7 days free.</span>
          {founding && (
            <span className="flex items-center gap-2 text-[#eceae3]">
              <span className="size-2 bg-[#f4d44d]" aria-hidden="true" />
              Founding members: 40% off for life, first 20 teams
            </span>
          )}
        </div>
        <PayLess />
      </div>
    </section>
  );
}
