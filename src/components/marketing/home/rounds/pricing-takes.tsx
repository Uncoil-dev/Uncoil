"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { motion } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { appHref } from "@/lib/app-links";
import { FOUNDING_CODE, formatPrice, foundingPrice, planById, planForSpans, plans, type Plan } from "@/lib/pricing-plans";
import { Eyebrow } from "../eyebrow";
import { planAction, planPath } from "../price-links";
import { useCalm } from "../use-calm";
import { AFTER_EYEBROW, AFTER_HEADLINE, BODY, DUR, EASE, H2, H3, LABEL, SECTION, WRAP, primary, secondary } from "../ui";

const free = planById("free");
const pro = planById("pro");
const team = planById("team");

const LINK = `inline-flex min-h-11 items-center gap-2 underline underline-offset-4 hover:text-black/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] ${LABEL}`;
const FOUNDING_LINE = `First 20 paying teams: 40% off for as long as they stay, code ${FOUNDING_CODE}.`;

function Shell({ n, eyebrow, title, aside, children }: { n: string; eyebrow: string; title: string; aside?: React.ReactNode; children: React.ReactNode }) {
  const id = `pricing-take-${n}`;
  return (
    <section className={`bg-[#eceae3] text-[#090909] ${SECTION}`} aria-labelledby={id}>
      <div className={WRAP}>
        <Eyebrow n={n} on="cream">{eyebrow}</Eyebrow>
        <div className={`${AFTER_EYEBROW} flex flex-col justify-between gap-6 md:flex-row md:items-end`}>
          <h2 id={id} className={`max-w-[14ch] ${H2}`}>{title}</h2>
          {aside && <div className={`max-w-sm text-black/75 ${BODY}`}>{aside}</div>}
        </div>
        <div className={AFTER_HEADLINE}>{children}</div>
      </div>
    </section>
  );
}

function Facts({ plan }: { plan: Plan }) {
  return (
    <dl className={`grid grid-cols-3 border-t-2 border-current ${LABEL}`}>
      {[["Spans / mo", plan.spans], ["Kept", plan.retention], ["Seats", plan.members]].map(([k, v]) => (
        <div key={k} className="border-r-2 border-current py-3 pr-2 last:border-r-0 [&:not(:first-child)]:pl-3">
          <dt className="opacity-60">{k}</dt>
          <dd className="mt-1 text-[13px] tracking-[0.08em]">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** 1 · Three plans side by side. Pro stands forward on a hard shadow; its button is the one yellow thing. */
export function PricingColumns() {
  return (
    <Shell n="1" eyebrow="The price" title="Free to start. Pro is $19 a month." aside={<p>Flat monthly prices, no per-seat fees. Free needs no card.</p>}>
      <ul className="grid gap-6 md:grid-cols-3 md:items-end">
        {plans.map((plan) => {
          const lead = plan.id === "pro";
          return (
            <li key={plan.id} className={`flex flex-col border-2 border-[#090909] bg-[#eceae3] ${lead ? "shadow-[10px_10px_0_0_#090909] md:-translate-y-4" : ""}`}>
              <div className="px-6 pb-6 pt-5">
                <p className={`flex justify-between ${LABEL}`}><span>{plan.name}</span>{lead && <span>Recommended</span>}</p>
                <p className="mt-6 font-pixel text-[clamp(3.5rem,6vw,5.5rem)] leading-[0.85] tracking-[-0.08em]">${plan.monthly}<span className="ml-2 font-mono text-[11px] tracking-normal opacity-60">/ month</span></p>
                <p className="mt-4 text-[15px] leading-6 text-black/75">{plan.line}</p>
              </div>
              <div className="px-6"><Facts plan={plan} /></div>
              <div className="p-6 pt-2">
                <Link href={appHref(planPath(plan.id))} className={`w-full ${lead ? primary("cream") : secondary("cream")}`}>
                  {plan.id === "free" ? "Start free, no card" : planAction(plan)} <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
                </Link>
              </div>
            </li>
          );
        })}
      </ul>
      <div className={`mt-8 flex flex-wrap items-center justify-between gap-4 text-black/70 ${LABEL}`}>
        <span>{FOUNDING_LINE}</span>
        <Link href="/pricing" className={LINK}>Compare every plan <ArrowRight className="size-3.5" aria-hidden="true" /></Link>
      </div>
    </Shell>
  );
}

/** 2 · The price next to the product it buys: Pro's price on the left, the real cost page on the right. */
export function PricingBesideCosts() {
  return (
    <Shell n="2" eyebrow="The price" title="See what your agent costs. Uncoil costs $19.">
      <div className="grid gap-10 lg:grid-cols-[22rem_1fr] lg:items-start">
        <div className="flex flex-col gap-6">
          <div className="border-2 border-[#090909] p-6">
            <p className={LABEL}>Pro · flat</p>
            <p className="mt-4 font-pixel text-[clamp(4rem,7vw,6.5rem)] leading-[0.82] tracking-[-0.08em]">${pro.monthly}</p>
            <p className={`mt-2 text-black/60 ${LABEL}`}>a month, up to {pro.members} people</p>
            <ul className="mt-6 space-y-2 text-[15px] leading-6">
              <li>{pro.spans} spans a month, kept {pro.retention}</li>
              {pro.features.slice(0, 3).map((f) => <li key={f}>{f}</li>)}
            </ul>
          </div>
          <div className="border-l-2 border-[#090909] pl-5">
            <p className="font-pixel text-[clamp(1.6rem,2.4vw,2.2rem)] leading-none tracking-[-0.05em]">Free. No card.</p>
            <p className="mt-2 text-[15px] leading-6 text-black/75">{free.spans} spans a month, kept {free.retention}. Enough to trace a real agent.</p>
          </div>
          <div className="flex flex-wrap items-center gap-6">
            <Link href={appHref("/sign-up")} className={primary("cream")}>Start free <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" /></Link>
            <Link href="/pricing" className={LINK}>All plans <ArrowRight className="size-3.5" aria-hidden="true" /></Link>
          </div>
        </div>
        <figure className="border-2 border-[#090909] bg-[#090909] text-[#eceae3] shadow-[10px_10px_0_0_#090909]">
          <p className={`flex items-center gap-3 border-b border-[#eceae3]/20 px-4 py-3 ${LABEL}`}><span>Costs · support-agent · 30 days</span><span className="ml-auto opacity-60">Example data</span></p>
          <Image src="/images/product-screens/costs-2.webp" alt="The Costs page: total cost, cost per trace and per day, a bar for every day, and spend split by model and by agent." width={2000} height={1101} sizes="(min-width: 1280px) 860px, 100vw" className="block h-auto w-full" />
        </figure>
      </div>
    </Shell>
  );
}

const STOPS = [2_000, 10_000, 50_000, 200_000, 600_000, 1_000_000, 3_000_000];
const fmt = (n: number) => (n >= 1_000_000 ? `${n / 1_000_000}m` : `${n / 1_000}k`);

/** 3 · Pick how many spans your agent sends a month; the plan that covers it lights up. */
export function PricingSlider() {
  const [i, setI] = useState(1);
  const spans = STOPS[i];
  const fit = planForSpans(spans);
  return (
    <Shell n="3" eyebrow="The price" title="Pay for what your agent sends." aside={<p>One span is one step: a model call, a tool call. Slide to your volume.</p>}>
      <div className="border-2 border-[#090909]">
        <div className="grid gap-6 border-b-2 border-[#090909] p-6 md:grid-cols-[14rem_1fr] md:items-center md:p-8">
          <label htmlFor="spans-slider" className={LABEL}>Spans a month<span className="mt-2 block font-pixel text-[clamp(2.6rem,4vw,3.6rem)] normal-case leading-none tracking-[-0.06em]">{fmt(spans)}</span></label>
          <div>
            <input id="spans-slider" type="range" min={0} max={STOPS.length - 1} step={1} value={i} onChange={(e) => setI(Number(e.target.value))}
              aria-valuetext={`${fmt(spans)} spans a month`}
              className="h-10 w-full cursor-pointer appearance-none bg-transparent [&::-moz-range-thumb]:size-7 [&::-moz-range-thumb]:rounded-none [&::-moz-range-thumb]:border-2 [&::-moz-range-thumb]:border-[#090909] [&::-moz-range-thumb]:bg-[#eceae3] [&::-webkit-slider-runnable-track]:h-[2px] [&::-webkit-slider-runnable-track]:bg-[#090909] [&::-webkit-slider-thumb]:-mt-[13px] [&::-webkit-slider-thumb]:size-7 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-[#090909] [&::-webkit-slider-thumb]:bg-[#eceae3]" />
            <div className={`mt-1 flex justify-between text-black/50 ${LABEL}`}>{STOPS.map((s) => <span key={s}>{fmt(s)}</span>)}</div>
          </div>
        </div>
        <ul className="grid md:grid-cols-4">
          {[...plans, null].map((plan) => {
            const on = plan ? fit?.id === plan.id : fit === null;
            return (
              <li key={plan?.id ?? "enterprise"} className={`border-b-2 border-[#090909] p-6 transition-colors duration-300 last:border-b-0 md:border-b-0 md:border-r-2 md:last:border-r-0 ${on ? "bg-[#f4d44d]" : "text-black/40"}`}>
                <p className={LABEL}>{plan?.name ?? "Enterprise"}</p>
                <p className="mt-3 font-pixel text-[clamp(2.4rem,3.6vw,3.4rem)] leading-none tracking-[-0.07em]">{plan ? `$${plan.monthly}` : "Talk"}</p>
                <p className={`mt-3 ${LABEL}`}>{plan ? `Up to ${plan.spans} · kept ${plan.retention}` : "Over 1m spans, your terms"}</p>
              </li>
            );
          })}
        </ul>
      </div>
      <div className="mt-8 flex flex-wrap items-center gap-6">
        <Link href={appHref(fit ? planPath(fit.id) : "/contact")} className={secondary("cream")}>
          {fit ? (fit.id === "free" ? "Start free, no card" : planAction(fit)) : "Talk to us"} <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
        </Link>
        <p className={`text-black/60 ${LABEL}`}>{FOUNDING_LINE}</p>
      </div>
    </Shell>
  );
}

/** 4 · Free is the headline; the paid plans are one quiet line under it for when you outgrow it. */
export function PricingFreeFirst() {
  return (
    <Shell n="4" eyebrow="The price" title="Free. No card.">
      <div className="grid gap-10 border-y-2 border-[#090909] py-10 lg:grid-cols-[1fr_1fr] lg:items-center">
        <div>
          <p className={`${BODY} max-w-md`}>Sign up, add the SDK to your agent and your first run shows up. {free.spans} spans a month, kept {free.retention}, every step of every run.</p>
          <div className="mt-8 flex flex-wrap items-center gap-6">
            <Link href={appHref("/sign-up")} className={primary("cream")}>Start free <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" /></Link>
          </div>
        </div>
        <ul className={`grid grid-cols-3 border-l-2 border-[#090909] ${LABEL}`}>
          {[["Spans a month", free.spans], ["Kept for", free.retention], ["Costs", "$0"]].map(([k, v]) => (
            <li key={k} className="border-r-2 border-[#090909] px-4">
              <span className="text-black/60">{k}</span>
              <span className="mt-3 block font-pixel text-[clamp(2.4rem,4vw,3.8rem)] normal-case leading-none tracking-[-0.07em]">{v}</span>
            </li>
          ))}
        </ul>
      </div>
      <div className="mt-8 grid gap-4 md:grid-cols-[1fr_auto] md:items-center">
        <p className={`${H3} !text-[clamp(1.4rem,2.2vw,2rem)]`}>When it outgrows Free: Pro ${pro.monthly}, Team ${team.monthly}. Flat, no per-seat fees.</p>
        <Link href="/pricing" className={LINK}>Compare every plan <ArrowRight className="size-3.5" aria-hidden="true" /></Link>
      </div>
      <p className={`mt-4 text-black/60 ${LABEL}`}>{FOUNDING_LINE}</p>
    </Shell>
  );
}

/** 5 · The founding deal as a ticket: 20 seats, the code, and what Pro and Team cost with it. */
export function PricingFoundingTicket() {
  const calm = useCalm();
  return (
    <Shell n="5" eyebrow="The price" title="Be one of the first 20." aside={<p>Free needs no card. If you pay, the first 20 teams keep 40% off for as long as they stay.</p>}>
      <div className="grid border-2 border-[#090909] lg:grid-cols-[1fr_20rem]">
        <ul className="grid sm:grid-cols-3">
          {plans.map((plan) => (
            <li key={plan.id} className="border-b-2 border-[#090909] p-6 sm:border-b-0 sm:border-r-2">
              <p className={LABEL}>{plan.name}</p>
              <p className="mt-5 flex items-baseline gap-3">
                <span className="font-pixel text-[clamp(2.8rem,4.6vw,4.4rem)] leading-none tracking-[-0.07em]">{plan.monthly === 0 ? "$0" : formatPrice(foundingPrice(plan))}</span>
                {plan.monthly > 0 && <span className={`text-black/50 ${LABEL}`}>not ${plan.monthly}</span>}
              </p>
              <p className={`mt-2 text-black/60 ${LABEL}`}>{plan.monthly === 0 ? "No card" : "a month, with the code"}</p>
              <p className={`mt-6 ${LABEL}`}>{plan.spans} spans · {plan.retention}</p>
              <Link href={appHref(planPath(plan.id))} className={`mt-6 ${LINK}`}>{planAction(plan)} <ArrowRight className="size-3.5" aria-hidden="true" /></Link>
            </li>
          ))}
        </ul>
        <div className="relative flex flex-col justify-between gap-6 border-t-2 border-[#090909] bg-[#eceae3] p-6 lg:border-l-2 lg:border-t-0">
          <div>
            <p className={LABEL}>Founding seats</p>
            <ol className="mt-4 grid grid-cols-10 gap-1.5" aria-label="20 founding seats">
              {Array.from({ length: 20 }, (_, k) => (
                <motion.li key={k} className="aspect-square border-2 border-[#090909]" initial={calm ? false : { opacity: 0, y: -6 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ delay: k * 0.03, duration: DUR.fast, ease: EASE }} />
              ))}
            </ol>
            <p className={`mt-2 text-black/60 ${LABEL}`}>One square, one paying team</p>
          </div>
          <div>
            <p className={LABEL}>Type at checkout</p>
            <p className="mt-2 inline-block bg-[#f4d44d] px-3 py-2 font-mono text-2xl tracking-[0.12em] outline outline-2 outline-[#090909]">{FOUNDING_CODE}</p>
            <p className={`mt-3 text-black/60 ${LABEL}`}>40% off Pro or Team, for life</p>
          </div>
        </div>
      </div>
    </Shell>
  );
}

export const PRICING_TAKES = [PricingColumns, PricingBesideCosts, PricingSlider, PricingFreeFirst, PricingFoundingTicket] as const;
