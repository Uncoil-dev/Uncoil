"use client";

import Link from "next/link";
import { useRef } from "react";
import { ArrowRight } from "lucide-react";
import { appHref } from "@/lib/app-links";
import { pricingCheckoutHref, type BillingInterval } from "@/lib/billing-links";
import { trialLine } from "@/lib/checkout-trial";
import { formatPrice, monthlyPrice, plans, type Plan } from "@/lib/pricing-plans";
import { getCopy } from "@/lib/i18n";
import { robotInFront } from "@/components/marketing/home/hero-art";
import { useCalm } from "@/components/marketing/home/use-calm";
import { useGridCanvas } from "@/components/marketing/home/use-grid";
import { BODY, H3, HERO, LABEL } from "@/components/marketing/home/ui";

type PricingCopy = ReturnType<typeof getCopy>["pricing"];
type TopProps = { interval: BillingInterval; onInterval: (v: BillingInterval) => void; t: PricingCopy; founding: boolean; recommended?: Plan["id"] | null };

const FEATURED = "pro";
const ring = "focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-[#f4d44d]";
/** Each plan is a taller step than the one before it. */
const HEIGHTS = ["md:min-h-[400px]", "md:min-h-[480px]", "md:min-h-[560px]"];

/** The homepage's robot on the page grid, shifting its feet while it waits. */
function Robot() {
  const ref = useRef<HTMLCanvasElement>(null);
  const calm = useCalm();
  useGridCanvas(
    ref,
    ({ px, seconds }) => {
      px.clear();
      robotInFront(px, Math.round(px.w / 2), px.h, calm ? 0 : Math.floor(seconds * 2) % 2, false, false, { solid: true });
    },
    { still: calm },
  );
  return (
    <div className="h-[96px] w-[120px]" aria-hidden="true">
      <canvas ref={ref} className="block [image-rendering:pixelated]" />
    </div>
  );
}

function Toggle({ interval, onInterval, t }: Pick<TopProps, "interval" | "onInterval" | "t">) {
  return (
    <div className={`flex w-fit border-2 border-[#eceae3] ${LABEL}`}>
      {(["monthly", "annual"] as const).map((value) => (
        <button key={value} type="button" aria-pressed={value === interval} onClick={() => onInterval(value)} className={`min-h-11 px-5 transition-colors ${value === interval ? "bg-[#eceae3] text-[#090909]" : "hover:bg-[#eceae3]/15"} ${ring}`}>
          {value === "monthly" ? t.monthly : t.annual}
        </button>
      ))}
    </div>
  );
}

/**
 * The opening of /pricing: the three plans as a staircase on the night ground, with the robot
 * standing on the plan most people pick. That step is the only yellow on screen, so the eye has
 * one place to land; everything else is cream line on ink.
 */
export function PricingTop({ interval, onInterval, t, founding, recommended }: TopProps) {
  return (
    <section id="plans" className="[overflow:clip] bg-[#090909] text-[#eceae3]">
      <div className="mx-auto w-full max-w-[1360px] px-5 pb-12 pt-10 md:px-10 md:pt-14">
        <div className="grid gap-10 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,2fr)] lg:items-end">
          <div className="lg:self-start lg:pt-4">
            <p className={`text-[#eceae3]/60 ${LABEL}`}>{t.eyebrow}</p>
            <h1 className={`mt-4 ${HERO} !text-[clamp(2.6rem,4.6vw,4.5rem)]`}>Pay for the step you&apos;re on.</h1>
            <p className={`mt-5 max-w-sm text-[#eceae3]/75 ${BODY}`}>Start free. Move up when your agents get busy. Going over never adds a charge.</p>
            <div className="mt-8">
              <Toggle interval={interval} onInterval={onInterval} t={t} />
            </div>
            {founding && <p className="mt-5 max-w-xs text-[14px] leading-6 text-[#eceae3]/75">Founding members: the first 20 paying teams get 40% off, for as long as they stay.</p>}
          </div>
          <ul className="grid items-end md:grid-cols-3">
            {plans.map((plan, i) => {
              const hot = plan.id === FEATURED;
              return (
                <li key={plan.id} className="flex flex-col">
                  {hot && <div className="hidden justify-center md:flex"><Robot /></div>}
                  <div className={`flex flex-col border-2 p-6 md:-ml-0.5 md:p-7 ${HEIGHTS[i]} ${hot ? "border-[#f4d44d] bg-[#f4d44d] text-[#090909]" : "border-[#eceae3]"}`}>
                    <h2 className={H3}>{plan.name}</h2>
                    <p className="mt-2 text-[15px] opacity-75">{t.plans[plan.id].line}</p>
                    <p className="mt-6 flex items-end gap-2">
                      <span className="font-pixel text-[clamp(4rem,6vw,5.5rem)] leading-[0.8] tracking-[-0.08em]">{formatPrice(monthlyPrice(plan, interval))}</span>
                      <span className={`pb-1 opacity-60 ${LABEL}`}>{t.perMonth}</span>
                    </p>
                    <ul className="mt-7 grid gap-2 text-[15px] leading-5">
                      {[`${plan.spans} ${t.spansPerMonth}`, `${plan.retention} of history`, ...t.plans[plan.id].features.slice(0, 2)].map((f) => (
                        <li key={f} className="flex gap-3">
                          <span className="mt-[7px] size-1.5 shrink-0 bg-current opacity-60" aria-hidden="true" />
                          {f}
                        </li>
                      ))}
                    </ul>
                    {recommended === plan.id && <p className={`mt-5 ${LABEL}`}>◼ {t.fits}</p>}
                    {plan.id !== "free" && <p className={`mt-5 opacity-70 ${LABEL}`}>{trialLine()}</p>}
                    <Link
                      href={plan.id === "free" ? appHref("/sign-up") : appHref(pricingCheckoutHref(plan.id, interval))}
                      className={`group mt-auto flex min-h-14 items-center justify-between px-5 transition-colors ${hot ? "bg-[#090909] text-[#eceae3] hover:text-[#f4d44d]" : "border-2 border-[#eceae3] hover:bg-[#eceae3] hover:text-[#090909]"} ${LABEL} ${ring}`}
                      style={{ marginTop: "2rem" }}
                    >
                      {plan.id === "free" ? t.startFree : t.getPlan(plan.name)} <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
                    </Link>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
        <div className="h-0.5 bg-[#eceae3]" aria-hidden="true" />
        <p className="mt-5 flex flex-wrap items-center justify-between gap-x-8 gap-y-2 text-[14px] text-[#eceae3]/60">
          <span>{t.noCard}</span>
          <Link href="/contact" className={`group inline-flex items-center gap-2 text-[#eceae3] underline-offset-4 hover:underline ${ring}`}>
            {t.enterprise.name}: {t.enterprise.line} {t.enterprise.cta} <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-1" aria-hidden="true" />
          </Link>
        </p>
      </div>
    </section>
  );
}
