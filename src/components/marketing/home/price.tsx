"use client";

import { useRef } from "react";
import Link from "next/link";
import { useInView } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { appHref } from "@/lib/app-links";
import { ANNUAL_DISCOUNT, plans, type Plan } from "@/lib/pricing-plans";
import { Eyebrow } from "./eyebrow";
import { planAction, planPath, retentionDays, spanBlocks } from "./price-links";
import { useCalm } from "./use-calm";
import { AFTER_EYEBROW, AFTER_HEADLINE, BODY, H2, LABEL, SECTION, WRAP, primary } from "./ui";

/** The plan the page recommends: drawn in ink with a yellow shadow. */
const FEATURED = "pro";
const pro = plans.find((p) => p.id === FEATURED)!;
/** The longest history any plan keeps, in days: the width of every plan's day strip. */
const MAX_DAYS = 90;


/** A row of 12 pixel blocks, filled up to the plan's span allowance. Blocks light up in turn on view. */
function SpanMeter({ plan, ink, on }: { plan: Plan; ink: boolean; on: boolean }) {
  const filled = spanBlocks(plan.spanLimit);
  return (
    <span aria-hidden="true" className="grid grid-cols-12 gap-1">
      {Array.from({ length: 12 }, (_, i) => (
        <span
          key={i}
          className={`h-5 transition-colors duration-300 ${i < filled && on ? (ink ? "bg-[#f4d44d]" : "bg-[#090909]") : ink ? "bg-[#eceae3]/10" : "bg-[#090909]/10"}`}
          style={{ transitionDelay: on ? `${i * 45}ms` : "0ms" }}
        />
      ))}
    </span>
  );
}

/** One cell a day across 90 days: the days the plan keeps are filled, so 7, 30 and 90 compare at a glance. */
function DayStrip({ plan, ink, on }: { plan: Plan; ink: boolean; on: boolean }) {
  const kept = retentionDays(plan);
  return (
    <span aria-hidden="true" className="grid grid-cols-[repeat(30,minmax(0,1fr))] gap-[2px]">
      {Array.from({ length: MAX_DAYS }, (_, i) => (
        <span
          key={i}
          className={`aspect-square transition-colors duration-200 ${i < kept && on ? (ink ? "bg-[#eceae3]" : "bg-[#090909]/80") : ink ? "bg-[#eceae3]/10" : "bg-[#090909]/[0.07]"}`}
          style={{ transitionDelay: on ? `${300 + i * 8}ms` : "0ms" }}
        />
      ))}
    </span>
  );
}

/** A pixel tick, on the page's square grid. */
function Tick({ ink }: { ink: boolean }) {
  return (
    <svg viewBox="0 0 7 7" shapeRendering="crispEdges" className="mt-1.5 size-3.5 shrink-0" aria-hidden="true">
      <path d="M0 3h1v1h1v1h1v-1h1v-1h1v-1h1v-1h1v1h-1v1h-1v1h-1v1h-1v1h-1v-1h-1v-1h-1z" fill={ink ? "#f4d44d" : "#090909"} />
    </svg>
  );
}

function PlanCard({ plan, on }: { plan: Plan; on: boolean }) {
  const ink = plan.id === FEATURED;
  const sub = ink ? "text-[#eceae3]/60" : "text-black/55";
  return (
    <li
      className={`relative flex flex-col border-2 border-[#090909] p-5 md:p-6 ${
        ink ? "bg-[#090909] text-[#eceae3] shadow-[10px_10px_0_0_#f4d44d] lg:-mt-4 lg:pb-8" : "bg-[#eceae3] text-[#090909]"
      }`}
    >
      {ink && <span className={`absolute -top-[2px] right-6 -translate-y-1/2 bg-[#f4d44d] px-2 py-1 text-[#090909] ${LABEL}`}>Recommended</span>}
      <p className={`flex items-center justify-between ${LABEL}`}>
        <span>{plan.name}</span>
        <span className={sub}>{plan.members === "1" ? "1 person" : `Up to ${plan.members} people`}</span>
      </p>
      <p className="mt-4 flex items-end gap-2 font-pixel leading-[0.8] tracking-[-0.08em]">
        <span className="text-[clamp(3.25rem,5vw,4.5rem)]">${plan.monthly}</span>
        <span className={`pb-2 font-mono text-xs tracking-normal ${sub}`}>/ month</span>
      </p>
      <p className={`mt-3 text-base leading-7 ${ink ? "text-[#eceae3]/85" : "text-black/75"}`}>{plan.line}</p>

      <div className={`mt-5 border-t-2 pt-4 ${ink ? "border-[#eceae3]/25" : "border-[#090909]"}`}>
        <p className={`flex items-baseline justify-between ${LABEL}`}>
          <span>Spans a month</span>
          <span className="font-pixel text-2xl normal-case tracking-[-0.05em]">{plan.spans}</span>
        </p>
        <div className="mt-2">
          <SpanMeter plan={plan} ink={ink} on={on} />
        </div>
        <p className={`mt-4 flex items-baseline justify-between ${LABEL}`}>
          <span>History kept</span>
          <span className="font-pixel text-2xl normal-case tracking-[-0.05em]">{plan.retention}</span>
        </p>
        <div className="mt-2">
          <DayStrip plan={plan} ink={ink} on={on} />
        </div>
      </div>

      <ul className={`mt-5 space-y-1.5 border-t pt-4 text-[15px] leading-6 ${ink ? "border-[#eceae3]/20" : "border-[#090909]/20"}`}>
        {plan.features.map((f) => (
          <li key={f} className="flex gap-3">
            <Tick ink={ink} />
            <span className={ink ? "text-[#eceae3]/90" : "text-black/80"}>{f}</span>
          </li>
        ))}
        <li className="flex gap-3">
          <Tick ink={ink} />
          <span className={sub}>{plan.projects === "Unlimited" ? "Unlimited projects" : `${plan.projects} projects`}</span>
        </li>
      </ul>

      <div className="mt-auto pt-6">
        <Link
          href={appHref(planPath(plan.id))}
          aria-label={`${planAction(plan)}: $${plan.monthly} a month, ${plan.spans} spans, ${plan.retention} kept`}
          className={`w-full ${primary(ink ? "ink" : "cream")}`}
        >
          {planAction(plan)} <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
        </Link>
      </div>
    </li>
  );
}

/**
 * The price, as a full section: the three plans side by side, Pro raised in ink. Each card draws
 * its allowance, a span meter and a strip of 90 days with the days it keeps filled in, so the
 * difference between plans is seen, not only read. Each plan links to its own way in.
 */
export function Price() {
  const ref = useRef<HTMLUListElement>(null);
  const seen = useInView(ref, { once: true, margin: "-120px" });
  const calm = useCalm();
  const on = calm || seen;
  return (
    <section id="price" className={`scroll-mt-16 text-[#090909] ${SECTION}`} aria-labelledby="ed-price-title">
      <div className={WRAP}>
        <Eyebrow n="05" on="cream">The price</Eyebrow>
        <div className={`${AFTER_EYEBROW} grid gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)] lg:items-end lg:gap-14`}>
          <h2 id="ed-price-title" className={`max-w-[14ch] ${H2}`}>
            Free to start. Pro is ${pro.monthly}
            <span className="[text-shadow:3px_3px_0_#f4d44d]">.</span>
          </h2>
          <p className={`max-w-md text-black/75 ${BODY}`}>
            Every plan has the trace view and the cost view. Pay when you want alerts, any question to Ask AI and longer history. Free needs no card.
          </p>
        </div>
        <ul ref={ref} className={`${AFTER_HEADLINE} grid gap-6 md:grid-cols-3 lg:gap-8`}>
          {plans.map((plan) => (
            <PlanCard key={plan.id} plan={plan} on={on} />
          ))}
        </ul>
        <div className={`mt-8 flex flex-wrap items-center justify-between gap-x-8 gap-y-4 border-t-2 border-[#090909] pt-5 ${LABEL}`}>
          <p className="text-black/60">Pay yearly and save {Math.round(ANNUAL_DISCOUNT * 100)}% · Cancel anytime</p>
          <Link href="/pricing" className="inline-flex min-h-11 items-center gap-2 underline underline-offset-4 hover:text-black/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909]">
            Compare every plan, and Enterprise <ArrowRight className="size-3.5" aria-hidden="true" />
          </Link>
        </div>
      </div>
    </section>
  );
}
