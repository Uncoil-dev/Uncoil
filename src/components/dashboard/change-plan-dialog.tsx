"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowRight } from "lucide-react";

import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import type { BillingInterval } from "@/lib/billing-links";
import { FREE_AI_CHECKS_PER_DAY, INCLUDED_AI_CHECKS_PER_MONTH, ingestLimitPerMinute } from "@/lib/plan-limits";
import { formatPrice, monthlyPrice, planById, plans, type PlanId } from "@/lib/pricing-plans";
import { MEANING_SEARCHES_PER_DAY, PAID_INGEST_PER_MINUTE, V1_API_PER_MINUTE } from "@/lib/rate-limits";
import { MEANING_SEARCH_ON } from "@/lib/hosted-ai";
import { requestCheckoutUrl } from "./billing-plan";
import { CountTo } from "./count-to";

export type PickablePlan = PlanId | "enterprise";
export type PlanTile = { label: string; from: string; to: string; note?: string };

const n = (value: number) => value.toLocaleString("en-US");
/** Free is limited per day, so its month is 30 full days. That puts every plan in the same unit. */
const aiChecksPerMonth = (id: PlanId) => n(id === "free" ? FREE_AI_CHECKS_PER_DAY * 30 : INCLUDED_AI_CHECKS_PER_MONTH[id]);

/**
 * Every limit that differs between two plans, as "from -> to" tiles. Numbers come from the same constants the limits use.
 * Going from Free to Team, a limit Pro already has says so, so it does not read as a reason to pick Team.
 */
export function planTiles(fromId: PlanId, toId: PlanId): PlanTile[] {
  const row = (label: string, pick: (id: PlanId) => string, note?: string): PlanTile => {
    const sameOnPro = fromId === "free" && toId === "team" && pick("pro") === pick("team");
    return { label, from: pick(fromId), to: pick(toId), note: note ?? (sameOnPro ? "Same on Pro" : undefined) };
  };
  const withFree = fromId === "free" || toId === "free";
  return [
    row("Spans a month", (id) => planById(id).spans),
    row("History", (id) => planById(id).retention),
    row("Projects", (id) => planById(id).projects),
    row("People", (id) => planById(id).members),
    row("AI checks a month", aiChecksPerMonth, withFree ? `At most. Free stops at ${FREE_AI_CHECKS_PER_DAY} a day.` : "At most, per project."),
    row("Trace API calls a minute", (id) => n(ingestLimitPerMinute(id, PAID_INGEST_PER_MINUTE))),
    ...(MEANING_SEARCH_ON ? [row("Meaning searches a day", (id) => n(id === "free" ? MEANING_SEARCHES_PER_DAY.free : MEANING_SEARCHES_PER_DAY.paid))] : []),
  ].filter((tile) => tile.from !== tile.to);
}

/** Features the higher plan adds on top of the lower one (AI checks are already a tile). */
export function addedFeatures(fromId: PlanId, toId: PlanId): string[] {
  const upTo = (id: PlanId) => plans.slice(0, plans.findIndex((plan) => plan.id === id) + 1).flatMap((plan) => plan.features);
  const had = new Set(upTo(fromId));
  return upTo(toId).filter((feature) => !had.has(feature) && !feature.includes("AI checks"));
}

/** "Due today" and "Then" lines for a paid plan. With a trial Stripe charges nothing today. */
export function dueLines(toId: PlanId, interval: BillingInterval, trialDays: number) {
  const price = monthlyPrice(planById(toId), interval);
  const then = interval === "annual" ? `${formatPrice(price * 12)} a year` : `${formatPrice(price)} a month`;
  return { today: trialDays > 0 ? `$0, ${trialDays} days free` : `${then.split(" ")[0]} plus any tax`, then: `${then}, plus any tax` };
}

/** What the main button does: checkout for a first paid plan, the billing portal once a subscription exists. */
export function planAction(current: PickablePlan, target: PickablePlan, hasSubscription: boolean) {
  if (target === current) return "current" as const;
  if (target === "enterprise") return "contact" as const;
  if (hasSubscription || target === "free") return "portal" as const;
  return "checkout" as const;
}

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  current: PickablePlan;
  initial: PickablePlan;
  initialInterval: BillingInterval;
  projectId: string;
  usedSpans?: number;
  trialDays: number;
  hasSubscription: boolean;
  onPortal: () => void;
};

const PICKS: { id: PickablePlan; name: string; line: string }[] = [
  ...plans.map((plan) => ({ id: plan.id, name: plan.name, line: plan.line })),
  { id: "enterprise", name: "Enterprise", line: "Volume, retention and self-hosting." },
];

export function ChangePlanDialog({ open, onOpenChange, current, initial, initialInterval, projectId, usedSpans, trialDays, hasSubscription, onPortal }: Props) {
  const [picked, setPicked] = useState<PickablePlan>(initial);
  const [interval, setBilling] = useState<BillingInterval>(initialInterval);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const from: PlanId = current === "enterprise" ? "team" : current;
  const action = planAction(current, picked, hasSubscription);
  const paid = picked === "pro" || picked === "team";
  const due = paid && action === "checkout" ? dueLines(picked, interval, trialDays) : null;
  const tiles = picked === "enterprise" ? [] : planTiles(from, picked);
  const up = picked !== "enterprise" && plans.findIndex((p) => p.id === picked) > plans.findIndex((p) => p.id === from);
  const tone = up ? "text-[#5BE3A0]" : "text-[#FF4D3D]";
  const extras = up ? addedFeatures(from, picked) : [];
  const target = planById(picked === "enterprise" ? "team" : picked);

  const go = async () => {
    if (action === "portal") return onPortal();
    if (action !== "checkout" || !paid) return;
    setPending(true);
    setError(null);
    try {
      window.location.assign(await requestCheckoutUrl(projectId, picked, interval));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Checkout unavailable");
      setPending(false);
    }
  };

  const label = { current: "Your current plan", contact: "Talk to us", portal: "Change in billing portal", checkout: pending ? "Opening checkout…" : trialDays > 0 ? `Start ${trialDays} days free` : "Continue to checkout" }[action];
  const keepName = current === "enterprise" ? "Enterprise" : planById(current).name;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100svh-2rem)] gap-0 [&_[data-slot=dialog-close]]:text-[#8B93A1] overflow-y-auto border-[#262C35] bg-[#0B0D10] p-0 text-[#E6E9EE] sm:max-w-4xl">
        <div className="border-b border-[#1F242C] px-5 py-4">
          <DialogTitle className="font-mono text-sm uppercase tracking-widest text-[#E6E9EE]">Change plan</DialogTitle>
          <DialogDescription className="mt-1 text-xs text-[#8B93A1]">One plan covers every project you create. Team also covers the projects teammates make in workspaces you created. Pick one to see what changes.</DialogDescription>
        </div>
        <div className="grid md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
          <div className="flex flex-col gap-2 border-[#1F242C] p-4 md:border-r">
            <div className="mb-1 flex self-start border border-[#262C35] p-0.5" aria-label="Billing interval">
              {(["monthly", "annual"] as const).map((value) => (
                <button key={value} type="button" aria-pressed={interval === value} onClick={() => setBilling(value)} className={cn("px-3 py-1 font-mono text-[10px] uppercase text-[#8B93A1]", interval === value && "bg-[#E6E9EE] text-[#0B0D10]")}>{value === "monthly" ? "Monthly" : "Annual −20%"}</button>
              ))}
            </div>
            <div role="radiogroup" aria-label="Plans" className="flex flex-col gap-2">
              {PICKS.map((plan) => {
                const on = plan.id === picked;
                const price = plan.id === "enterprise" ? "Custom" : plan.id === "free" ? "Free" : `${formatPrice(monthlyPrice(planById(plan.id), interval))} / month`;
                return (
                  <button key={plan.id} type="button" role="radio" aria-checked={on} onClick={() => setPicked(plan.id)} className={cn("flex items-start gap-3 border px-3 py-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-[#F4D44D]", on ? "border-[#F4D44D] bg-[#111418]" : "border-[#262C35] hover:border-[#8B93A1]")}>
                    <span aria-hidden className={cn("mt-1 size-2.5 shrink-0 border", on ? "border-[#F4D44D] bg-[#F4D44D]" : "border-[#8B93A1]")} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline justify-between gap-2 font-mono text-[12px] uppercase"><span>{plan.name}</span><span className="normal-case text-[#8B93A1]">{price}</span></span>
                      <span className="mt-0.5 block text-[12px] text-[#8B93A1]">{plan.id === current ? "Your current plan" : plan.line}</span>
                    </span>
                  </button>
                );
              })}
            </div>
            <Link href="/pricing" className="mt-auto pt-3 font-mono text-[10px] uppercase tracking-widest text-[#8B93A1] underline-offset-4 hover:text-[#E6E9EE] hover:underline">Compare all plans</Link>
          </div>
          <div className="flex min-h-[26rem] flex-col p-5">
            {picked === "enterprise" ? (
              <p className="text-sm leading-6 text-[#8B93A1]">Unlimited spans, your own retention, help self-hosting and a hand with rollout. Write to us and we work it out with you.</p>
            ) : tiles.length === 0 ? (
              <p className="text-sm text-[#8B93A1]">This is the plan you are on now.</p>
            ) : (
              <>
                <p className="font-mono text-[10px] uppercase tracking-widest text-[#8B93A1]">{planById(from).name} → {target.name}</p>
                <dl className="mt-3 grid grid-cols-2 border-l border-t border-[#262C35] lg:grid-cols-3">
                  {tiles.map((tile) => (
                    <div key={tile.label} className="border-b border-r border-[#262C35] px-3 py-3">
                      <dt className="font-mono text-[10px] uppercase tracking-wider text-[#8B93A1]">{tile.label}</dt>
                      <dd className="mt-1.5 flex flex-wrap items-baseline gap-x-1.5 font-mono text-[13px]">
                        <span className="text-[#6B7380]">{tile.from}</span>
                        <ArrowRight aria-label={up ? "up to" : "down to"} className={cn("size-3 self-center", up ? "-rotate-45" : "rotate-45", tone)} />
                        <span className="font-semibold text-[#E6E9EE]"><CountTo value={tile.to} start={tile.from} /></span>
                      </dd>
                      {tile.note ? <dd className="mt-1 font-mono text-[10px] text-[#6B7380]">{tile.note}</dd> : null}
                      {tile.label === "Spans a month" && usedSpans !== undefined ? <SpanBar used={usedSpans} from={planById(from).spanLimit} to={target.spanLimit} /> : null}
                    </div>
                  ))}
                </dl>
                <p className="mt-2 font-mono text-[10px] text-[#6B7380]">Trace API counts sent traces. Reading by API: {V1_API_PER_MINUTE} calls a minute on every plan. <Link href="/rate-limits" className="underline underline-offset-4 hover:text-[#E6E9EE]">All limits</Link></p>
                {extras.length ? (
                  <div className="mt-5">
                    <p className="font-mono text-[10px] uppercase tracking-widest text-[#8B93A1]">Everything in {planById(from).name}, plus</p>
                    <ul className="mt-2 grid gap-1.5 text-[13px] sm:grid-cols-2">{extras.map((feature) => <li key={feature} className="before:mr-2 before:inline-block before:size-1.5 before:bg-[#F4D44D] before:align-middle">{feature}</li>)}</ul>
                  </div>
                ) : null}
              </>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-x-8 gap-y-3 border-t border-[#1F242C] px-5 py-4">
          {due ? (
            <dl className="flex gap-8 font-mono text-[12px]">
              <div><dt className="text-[10px] uppercase tracking-wider text-[#8B93A1]">Due today</dt><dd className="mt-1">{due.today}</dd></div>
              <div><dt className="text-[10px] uppercase tracking-wider text-[#8B93A1]">Then</dt><dd className="mt-1">{due.then}</dd></div>
            </dl>
          ) : action === "portal" ? (
            <p className="font-mono text-[11px] text-[#8B93A1]">The billing portal shows the exact amount, counting what is left of this month.</p>
          ) : null}
          <div className="ml-auto flex items-center gap-4">
            {error ? <p role="alert" className="font-mono text-[11px] text-[#8B93A1]">{error}</p> : null}
            <button type="button" onClick={() => onOpenChange(false)} className="font-mono text-[10px] uppercase tracking-widest text-[#8B93A1] hover:text-[#E6E9EE]">Keep {keepName}</button>
            {action === "contact" ? (
              <Link href="/contact" className="border border-[#F4D44D] bg-[#F4D44D] px-4 py-2.5 font-mono text-[10px] uppercase tracking-widest text-[#0B0D10] shadow-[4px_4px_0_0_#E6E9EE] transition-transform hover:-translate-y-0.5">{label}</Link>
            ) : (
              <button type="button" onClick={go} disabled={action === "current" || pending} className="border border-[#F4D44D] bg-[#F4D44D] px-4 py-2.5 font-mono text-[10px] uppercase tracking-widest text-[#0B0D10] shadow-[4px_4px_0_0_#E6E9EE] transition-transform hover:-translate-y-0.5 disabled:translate-y-0 disabled:opacity-40 disabled:shadow-none">{label}</button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

const GAIN = {
  backgroundColor: "rgba(91,227,160,0.12)",
  backgroundImage: "repeating-linear-gradient(135deg, rgba(91,227,160,0.6) 0 1px, transparent 1px 5px)",
} as const;

/** This month's spans against the old and the new limit, so the jump reads against real use. On an upgrade the added part is striped green. */
function SpanBar({ used, from, to }: { used: number; from: number; to: number }) {
  const pct = (value: number) => `${Math.min(100, (value / Math.max(from, to)) * 100)}%`;
  return (
    <div className="mt-2">
      <div className="relative h-2.5 bg-[#1F242C]" role="img" aria-label={`${n(used)} spans used this month`}>
        {to > from ? <div className="absolute inset-y-0 right-0" style={{ left: pct(from), ...GAIN }} /> : null}
        <div className="absolute inset-y-0 left-0 bg-[#E6E9EE]" style={{ width: pct(used) }} />
        <div className="absolute -inset-y-0.5 w-px bg-[#F4D44D]" style={{ left: pct(Math.min(from, to)) }} />
      </div>
      <p className="mt-1 font-mono text-[10px] text-[#6B7380]">{n(used)} used this month</p>
    </div>
  );
}
