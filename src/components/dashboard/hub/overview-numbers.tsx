"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import type { FunctionReturnType } from "convex/server";
import type { api } from "convex/_generated/api";
import { costNote, costText } from "@/components/dashboard/tracing/format";
import { planById, plans, type PlanId } from "@/lib/pricing-plans";
import { SLOT_NAME, type ProjectsOverview } from "@/lib/projects-overview";
import { periodBounds, projectSpend } from "../../../../convex/spendMetrics";
import { count, money, monthMoney, runTime, timeMarks } from "./overview-format";
import { RunBars } from "./run-bars";

export type AccountUsage = NonNullable<FunctionReturnType<typeof api.billing.getMyUsage>>;
const line = "border-[#1F242C]";
const label = "text-[13px] leading-[18px] text-[#9BA3AF] max-sm:text-[13.5px]";
const value = "mt-0.5 block font-mono text-[22px] font-medium leading-7 tracking-[-0.05em] text-white";

/** Runs over time, and the same time in four numbers, each with what it was just before. */
export function RunsAndTotals({ overview, months }: { overview: ProjectsOverview; months: ReactNode }) {
  const { slots, projects, totals, range, now } = overview;
  const add = (key: "slots" | "failedSlots") => slots.map((_, i) => projects.reduce((sum, project) => sum + project[key][i], 0));
  const was = totals.before;
  return (
    <section aria-label="Runs" className="grid border border-[#262C35] bg-[#0E1115] min-[1100px]:grid-cols-[577fr_589fr]">
      <div className="px-5 pb-2 pt-[13px] max-sm:px-4">
        <div className="mb-[9px] flex items-center justify-between text-[14px] leading-5">
          <h2 className="font-semibold text-white">{SLOT_NAME[range]}</h2>
          <p className="flex items-center gap-[7px] text-[12.5px] text-[#9BA3AF]"><i className="size-[7px] bg-[#8B95A3]" aria-hidden />runs<i className="ml-[9px] size-[7px] bg-[#FF6B6B]" aria-hidden />failed</p>
        </div>
        <RunBars large range={range} slots={slots} runs={add("slots")} failed={add("failedSlots")} now={now} />
        <p className="relative mt-1 h-[18px] text-[12px] leading-[18px] text-[#9BA3AF]" aria-hidden>
          {timeMarks(range, slots, now).map((mark) => <span key={mark.at} className={`absolute whitespace-nowrap ${mark.at > 0.75 ? "max-sm:hidden" : ""}`} style={{ left: `${mark.at * 100}%` }}>{mark.text}</span>)}
          <span className="absolute right-0">Now</span>
        </p>
      </div>
      <dl className={`grid grid-cols-2 max-[1099px]:border-t min-[1100px]:border-l sm:grid-cols-4 ${line}`}>
        <Number label="Runs" value={count(totals.runs)} was={was && count(was.runs)} title="Every run that started in this time. Test runs are left out." />
        <Number label="Failed" value={count(totals.failed)} bad={totals.failed > 0} was={was && count(was.failed)} title="Runs that ended failed. A run that recovered by itself does not count." />
        <Number label="Cost" value={costText(totals.costUsd, totals.unknownCostSteps, money)} was={was && costText(was.costUsd, was.unknownCostSteps, money)} title={costNote(totals.unknownCostSteps) ?? "What these runs cost."} />
        <Number label="Time per run" value={totals.medianMs === null ? "-" : runTime(totals.medianMs)} was={was && was.medianMs !== null ? runTime(was.medianMs) : null} title="Half of the finished runs took less time than this." />
        <div className="hidden sm:col-span-4 sm:block">{months}</div>
      </dl>
    </section>
  );
}

function Number({ label: name, value: shown, was, title, bad }: { label: string; value: string; was: string | null; title: string; bad?: boolean }) {
  return (
    <div title={title} className={`flex flex-col justify-center border-b px-[18px] py-3 max-sm:px-4 max-sm:[&:nth-child(3)]:border-b-0 max-sm:[&:nth-child(4)]:border-b-0 max-sm:even:border-l sm:[&:not(:first-child)]:border-l ${line}`}>
      <dt className={label}>{name}</dt>
      <dd className={`${value} ${bad ? "!text-[#FF8A8A]" : ""} ${shown.length > 11 ? "!text-[15px]" : ""}`}>{shown}</dd>
      {was ? <dd className={label}>was {was}</dd> : null}
    </div>
  );
}

/** Cost of the calendar month (UTC) so far, and the account's spans of its plan. `usage` is left out when someone else's plan covers these projects. */
export function MonthNumbers({ overview, usage }: { overview: ProjectsOverview; usage?: AccountUsage }) {
  const cost = overview.projects.reduce((sum, project) => sum + project.month.costUsd, 0);
  const unknown = overview.projects.reduce((sum, project) => sum + project.month.unknownCostSteps, 0);
  const heading = projectSpend(cost, periodBounds("month", overview.now), overview.now);
  const plan = usage && plans.some((item) => item.id === usage.planTier) ? planById(usage.planTier as PlanId) : null;
  const share = plan && usage ? Math.min(1, usage.spans / plan.spanLimit) : 0;
  const billing = plan?.id === "free" ? "/pricing" : usage?.billingProjectId ? `/dashboard/${usage.billingProjectId}/billing` : "/pricing";
  // On a phone the number stands to the right of its two lines of words, and the bar runs below them.
  const cell = "flex min-w-0 flex-col justify-center px-[18px] py-3 max-sm:grid max-sm:grid-cols-[minmax(0,1fr)_auto] max-sm:items-center max-sm:gap-x-3 max-sm:px-4";
  const month = `${value} max-sm:col-start-2 max-sm:row-span-2 max-sm:row-start-1 max-sm:mt-0`;
  const bar = plan ? <span className={`block h-full ${share >= 1 ? "bg-[#FF6B6B]" : "bg-[#9BA3AF]"}`} style={{ width: `${Math.max(1, share * 100)}%` }} /> : null;
  return (
    <dl className={`grid ${usage ? "sm:grid-cols-2" : ""}`}>
      <div className={cell} title={costNote(unknown) ?? "Since the first of the month, UTC."}>
        <dt className={label}>Cost this month</dt>
        <dd className={month}>{costText(cost, unknown, monthMoney)}</dd>
        {heading && cost > 0 ? <dd className={label}>heading for {monthMoney(heading)}</dd> : null}
      </div>
      {usage ? (
        <div className={`${cell} max-sm:border-t sm:border-l ${line}`} title="Spans on your account since the first of the month, UTC.">
          <dt className={label}>Spans this month</dt>
          <dd className={`${month} sm:!flex sm:items-center sm:gap-3.5`}>{count(usage.spans)}{usage.truncated ? "+" : ""}
            {bar ? <span className="h-2 flex-1 bg-[#262C35] max-sm:hidden" aria-hidden>{bar}</span> : null}
          </dd>
          {plan ? <dd className={label}>of {count(plan.spanLimit)} in your <Link href={billing} className="underline decoration-[#6B7380] underline-offset-[3px] hover:text-white">{plan.name} plan</Link></dd> : null}
          {bar ? <dd className="col-span-2 mt-2.5 h-2 bg-[#262C35] sm:hidden" aria-hidden>{bar}</dd> : null}
        </div>
      ) : null}
    </dl>
  );
}
