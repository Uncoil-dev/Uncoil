"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { appHref } from "@/lib/app-links";
import { pricingCheckoutHref, type BillingInterval } from "@/lib/billing-links";
import { TRIAL_DAYS } from "@/lib/checkout-trial";
import { formatPrice, monthlyPrice, plans } from "@/lib/pricing-plans";
import { INK_GRID, InkMarks } from "@/components/marketing/home/paper";
import { Band } from "@/components/marketing/home/rounds/dark-field";
import { spanBlocks } from "@/components/marketing/home/price-links";
import { BODY, LABEL, primary, secondary } from "@/components/marketing/home/ui";
import { QuickNote } from "@/components/marketing/quick-note";
import { Icon } from "./pricing-hero";

const MAIL = "hello@uncoil.dev";

type Pick = { id: string; name: string; who: string; size: string; blocks: number };
const PICKS: readonly Pick[] = [
  ...plans.map((p) => ({
    id: p.id,
    name: p.name,
    who: p.id === "free" ? "A side project or your first agent." : p.id === "pro" ? "One builder shipping agents." : "A team running agents in production.",
    size: `${p.spans} spans · ${p.retention}`,
    blocks: spanBlocks(p.spanLimit),
  })),
  { id: "enterprise", name: "Enterprise", who: "A bigger rollout, or your own servers.", size: "Spans and history to fit", blocks: 12 },
];

/** Twelve squares: how much of the biggest month the plan covers. */
function Strip({ blocks, on }: { blocks: number; on: boolean }) {
  return (
    <span aria-hidden="true" className="grid grid-cols-12 gap-1">
      {Array.from({ length: 12 }, (_, i) => (
        <span key={i} className={`h-3 ${i < blocks ? (on ? "bg-[#090909]" : "bg-[#eceae3]/70") : on ? "bg-[#090909]/15" : "bg-[#eceae3]/12"}`} />
      ))}
    </span>
  );
}

/** Where the button goes and what it says for the picked plan. */
function action(id: string, interval: BillingInterval) {
  const plan = plans.find((p) => p.id === id);
  if (!plan) return { href: "/contact", label: "Talk to us about Enterprise" };
  if (plan.id === "free") return { href: appHref("/sign-up"), label: "Start free, no card" };
  return { href: appHref(pricingCheckoutHref(plan.id, interval)), label: `Choose ${plan.name}, ${formatPrice(monthlyPrice(plan, interval))} a month` };
}

/**
 * The last section, in the shape of the homepage's closing: one question, four cards and one
 * button. Pick a plan and the button names it and its price. Under it, the builder's word on why
 * the price is flat, with the ways to reach him. A pixel band crosses the join into the footer.
 */
export function PricingClosing({ founding, interval = "monthly" }: { founding: boolean; interval?: BillingInterval }) {
  const [picked, setPicked] = useState("free");
  const go = action(picked, interval);
  return (
    <section id="start" data-doc-grid="" style={INK_GRID} className="relative isolate z-10 overflow-x-clip px-5 pb-24 pt-16 text-[#eceae3] md:px-10 md:pb-32 md:pt-24" aria-labelledby="start-title">
      <InkMarks marks="close" />
      <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 -bottom-[132px] h-[264px] overflow-hidden">
        <Band at="mid" seed={17} rows={22} />
      </span>
      <div className="relative z-10 mx-auto w-full max-w-[1280px]">
        <div className="grid items-end gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-16">
          <h2 id="start-title" className="font-pixel text-[clamp(2.6rem,5.6vw,5.5rem)] leading-[0.88] tracking-[-0.07em]">
            Pick your plan<span className="text-[#f4d44d]">.</span>
            <span className="block text-[#eceae3]/45">Change it any time.</span>
          </h2>
          <p className={`max-w-[30rem] text-[#eceae3]/75 ${BODY}`}>
            Every plan records every step and what it cost. Switch or cancel from Billing in your dashboard, no email needed.
          </p>
        </div>

        <div className="mt-10 grid grid-cols-2 gap-3 md:mt-14 md:gap-4 lg:grid-cols-4">
          {PICKS.map((p) => {
            const on = p.id === picked;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => setPicked(p.id)}
                aria-pressed={on}
                className={`flex min-h-[200px] flex-col justify-between border-2 p-4 text-left transition-[background-color,border-color,color,transform,box-shadow] duration-200 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f4d44d] md:min-h-[220px] md:p-5 ${
                  on ? "-translate-x-0.5 -translate-y-0.5 border-[#eceae3] bg-[#eceae3] text-[#090909] shadow-[8px_8px_0_0_#f4d44d]" : "border-[#eceae3]/25 bg-[#090909] text-[#eceae3] hover:border-[#eceae3]/60"
                }`}
              >
                <span>
                  <span className="flex items-center justify-between gap-3">
                    <span className="font-pixel text-[clamp(1.9rem,2.6vw,2.5rem)] leading-none tracking-[-0.05em]">{p.name}</span>
                    <span className="hidden sm:block"><Icon id={p.id} size={32} /></span>
                  </span>
                  <span className={`mt-2 hidden text-[15px] leading-6 sm:block ${on ? "text-[#090909]/70" : "text-[#eceae3]/60"}`}>{p.who}</span>
                </span>
                <span className="mt-6 block">
                  <Strip blocks={p.blocks} on={on} />
                  <span className={`mt-3 block font-mono text-[12px] leading-5 ${on ? "text-[#090909]/80" : "text-[#eceae3]/55"}`}>{p.size}</span>
                </span>
              </button>
            );
          })}
        </div>

        <div className="mt-12 flex flex-col items-start gap-4 sm:flex-row sm:flex-wrap sm:items-center md:mt-14">
          <Link href={go.href} className={primary("ink")}>
            <span aria-live="polite">{go.label}</span> <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
          </Link>
          <Link href={appHref("/demo/project")} className={secondary("ink")}>Open the live demo</Link>
        </div>
        <p className="mt-6 max-w-xl text-[15px] leading-6 text-[#eceae3]/75">Pro and Team start with {TRIAL_DAYS} days free. You add a card at checkout, and it is not charged until they end. One trial per account.</p>
        {founding && <p className="mt-3 max-w-xl text-[15px] leading-6 text-[#eceae3]/75">Founding members: the first 20 paying teams get 40% off for as long as they stay. Use FOUNDING40 at checkout.</p>}

        <div className="mt-14 grid gap-8 border-t border-[#eceae3]/15 pt-8 md:grid-cols-[minmax(0,6fr)_minmax(0,6fr)] md:gap-16">
          <div>
            <p className="max-w-[52ch] text-[15px] leading-7 text-[#eceae3]/70">
              I build Uncoil alone, so the price is flat: no seats, no meter running in the background, and never a bill for going over. Not sure which plan fits, or your case doesn&apos;t fit one? Tell me what your agent does and we&apos;ll sort it out. <span className="text-[#eceae3]">Kristoffer</span>
            </p>
            <div className={`mt-6 flex flex-wrap content-start gap-x-6 ${LABEL}`}>
              <a href={`mailto:${MAIL}`} className="inline-flex min-h-11 items-center underline decoration-[#eceae3]/40 underline-offset-4 hover:text-[#f4d44d]">{MAIL}</a>
              <Link href="/how-we-work" className="inline-flex min-h-11 items-center underline decoration-[#eceae3]/40 underline-offset-4 hover:text-[#f4d44d]">How we work</Link>
              <Link href="/startups" className="inline-flex min-h-11 items-center underline decoration-[#eceae3]/40 underline-offset-4 hover:text-[#f4d44d]">Startups, students and open source</Link>
            </div>
          </div>
          <QuickNote tone="ink" campaign="pricing" prompt="What does your agent do?" placeholder="A support agent that answers refund emails." />
        </div>
      </div>
    </section>
  );
}
