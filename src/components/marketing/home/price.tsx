"use client";

import { useRef, type Ref } from "react";
import Link from "next/link";
import { useInView } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { appHref } from "@/lib/app-links";
import { pricingCheckoutHref, type BillingInterval } from "@/lib/billing-links";
import { trialTerms } from "@/lib/checkout-trial";
import { ANNUAL_DISCOUNT, monthlyPrice, plans, type Plan } from "@/lib/pricing-plans";
import { Icon } from "@/components/marketing/pricing/pricing-hero";
import { SHADE } from "./paper";
import { planAction, planPath, retentionDays, spanBlocks } from "./price-links";
import { useCalm } from "./use-calm";
import { H3, LABEL, WRAP, primary, secondary } from "./ui";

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

const free = plans.find((p) => p.id === "free")!;
const paid = plans.filter((p) => p.id !== "free");
/** Enterprise is a conversation, not a number; it lists only what is offered today. */
const ENTERPRISE = ["Custom retention and limits", "Self-host the MIT code", "Help with the rollout"];

function Bullets({ items, ink }: { items: readonly string[]; ink: boolean }) {
  return (
    <ul className="mt-4 grid gap-1.5 text-[14px] leading-5">
      {items.map((f) => (
        <li key={f} className="flex gap-2.5">
          <Tick ink={ink} />
          <span className={ink ? "text-[#eceae3]/90" : "text-black/80"}>{f}</span>
        </li>
      ))}
    </ul>
  );
}

/** A plan's pixel icon, name and one line. */
function Head({ id, name, line, ink }: { id: string; name: string; line: string; ink: boolean }) {
  return (
    <div className="flex items-center gap-4">
      <Icon id={id} size={40} />
      <div>
        <h3 className="font-pixel text-[2rem] leading-none tracking-[-0.05em]">{name}</h3>
        <p className={`mt-1 text-[14px] ${ink ? "text-[#eceae3]/65" : "text-black/60"}`}>{line}</p>
      </div>
    </div>
  );
}

/** One paid plan as a cell of the grid. Pro is the ink cell; meters fill in when the grid comes into view. */
function PlanCell({ plan, on, interval }: { plan: Plan; on: boolean; interval: BillingInterval }) {
  const ink = plan.id === FEATURED;
  const price = monthlyPrice(plan, interval);
  const path = interval === "monthly" || plan.id === "free" ? planPath(plan.id) : pricingCheckoutHref(plan.id, interval);
  return (
    <li className={`relative flex flex-col p-6 ${ink ? "bg-[#090909] text-[#eceae3]" : "text-[#090909]"}`}>
      {ink && <span className={`absolute right-6 top-6 bg-[#f4d44d] px-2 py-1 text-[#090909] ${LABEL}`}>Recommended</span>}
      <Head id={plan.id} name={plan.name} line={plan.line} ink={ink} />
      <p className="mt-5 flex items-end gap-2 font-pixel leading-[0.8] tracking-[-0.08em]">
        <span className="text-[clamp(3.5rem,5.4vw,5rem)]">${price}</span>
        <span className={`pb-1.5 font-mono text-[11px] uppercase tracking-[0.14em] ${ink ? "text-[#eceae3]/55" : "text-black/50"}`}>/ mo</span>
      </p>
      <div className="mt-5 grid gap-2.5">
        <p className={`flex justify-between ${LABEL}`}>
          <span className="opacity-60">Spans a month</span>
          <span>{plan.spans}</span>
        </p>
        <SpanMeter plan={plan} ink={ink} on={on} />
        <p className={`mt-1 flex justify-between ${LABEL}`}>
          <span className="opacity-60">History</span>
          <span>{plan.retention}</span>
        </p>
        <DayStrip plan={plan} ink={ink} on={on} />
      </div>
      {plan.id === "team" && <p className={`mt-4 ${LABEL}`}>Everything in Pro, plus</p>}
      <Bullets items={plan.features.slice(0, 3)} ink={ink} />
      <div className="mt-auto pt-6">
        <p className={`mb-4 text-[14px] leading-5 ${ink ? "text-[#eceae3]/75" : "text-black/70"}`}>
          {interval === "annual" ? trialTerms(`$${price * 12}`, "a year") : trialTerms(`$${price}`, "a month")}
        </p>
        <Link
          href={appHref(path)}
          aria-label={`${planAction(plan)}: $${price} a month, ${plan.spans} spans, ${plan.retention} kept`}
          className={`w-full ${ink ? primary("ink") : secondary("cream")}`}
        >
          {planAction(plan)} <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
        </Link>
      </div>
    </li>
  );
}

/**
 * The four plans as one framed grid: Pro (in ink), Team and Enterprise side by side, and Free as a
 * wide row under all three. `interval` switches the paid prices and checkout links to annual
 * billing; `on` fills the meters.
 */
export function PriceGrid({ on, interval = "monthly", className = "", listRef }: { on: boolean; interval?: BillingInterval; className?: string; listRef?: Ref<HTMLUListElement> }) {
  return (
    <div className={`border-2 border-[#090909] bg-[#eceae3] shadow-[10px_10px_0_0_#f4d44d] ${className}`}>
      <ul ref={listRef} className="grid divide-y-2 divide-[#090909] md:grid-cols-3 md:divide-x-2 md:divide-y-0">
        {paid.map((plan) => (
          <PlanCell key={plan.id} plan={plan} on={on} interval={interval} />
        ))}
        <li className="flex flex-col p-6">
          <Head id="enterprise" name="Enterprise" line="For larger rollouts." ink={false} />
          <p className="mt-5 font-pixel text-[clamp(3.5rem,5.4vw,5rem)] leading-[0.8] tracking-[-0.08em]">Custom</p>
          <p className={`mt-5 text-black/60 ${LABEL}`}>Spans and history to fit</p>
          <Bullets items={ENTERPRISE} ink={false} />
          <div className="mt-auto pt-6">
            <Link href="/contact" className={`w-full ${secondary("cream")}`}>
              Talk to us <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
            </Link>
          </div>
        </li>
      </ul>
      <div className="grid items-center gap-5 border-t-2 border-[#090909] p-6 md:grid-cols-[minmax(0,1.3fr)_auto_minmax(0,1.6fr)_auto] md:gap-8" style={SHADE}>
        <Head id="free" name="Free" line="Try it on a real agent. No card needed." ink={false} />
        <p className="flex items-end gap-2 font-pixel leading-[0.8] tracking-[-0.08em]">
          <span className="text-[3.5rem]">$0</span>
          <span className={`pb-1 text-black/50 ${LABEL}`}>/ mo</span>
        </p>
        <ul className="grid grid-cols-2 gap-x-6 gap-y-1.5 text-[14px] leading-5">
          {[`${free.spans} spans a month`, `${free.retention} of history`, ...free.features.slice(0, 2)].map((f) => (
            <li key={f} className="flex gap-2.5">
              <Tick ink={false} />
              {f}
            </li>
          ))}
        </ul>
        <Link href={appHref(planPath(free.id))} className={primary("cream")}>
          {planAction(free)} <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
        </Link>
      </div>
    </div>
  );
}

/**
 * The price as one framed grid on the paper: Pro (in ink), Team and Enterprise side by side, and
 * Free as a wide row under all three, since that is where everyone starts. Each paid plan draws
 * its span allowance and a strip of 90 days with the days it keeps filled in, so plans compare at
 * a glance. Every plan links to its own way in.
 */
export function Price() {
  const ref = useRef<HTMLUListElement>(null);
  const seen = useInView(ref, { once: true, margin: "-120px" });
  const calm = useCalm();
  const on = calm || seen;
  return (
    <section id="price" className="scroll-mt-16 px-5 py-14 text-[#090909] md:px-10 md:py-16" aria-labelledby="ed-price-title">
      <div className={WRAP}>
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)] lg:items-end lg:gap-14">
          <h2 id="ed-price-title" className={`max-w-[18ch] ${H3}`}>
            Free to start. Pro is ${pro.monthly}
            <span className="text-[#f4d44d] [text-shadow:3px_3px_0_#090909]">.</span>
          </h2>
          <p className="max-w-md text-[15px] leading-6 text-black/70 lg:justify-self-end">
            Every plan has the trace view and the cost view. Pay for alerts, your own questions to Ask AI, more AI checks and longer history.
          </p>
        </div>

        <PriceGrid on={on} className="mt-8" listRef={ref} />

        <div className={`mt-8 flex flex-wrap items-center justify-between gap-x-8 gap-y-3 ${LABEL}`}>
          <p className="text-black/60">Pay yearly and save {Math.round(ANNUAL_DISCOUNT * 100)}% · Cancel anytime</p>
          <Link href="/pricing" className="inline-flex min-h-11 items-center gap-2 underline underline-offset-4 hover:text-black/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909]">
            Compare every plan <ArrowRight className="size-3.5" aria-hidden="true" />
          </Link>
        </div>
      </div>
    </section>
  );
}
