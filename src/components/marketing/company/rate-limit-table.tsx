"use client";

import { useState } from "react";
import { plans } from "@/lib/pricing-plans";
import type { PlanKey, RateLimitGroup } from "@/lib/rate-limits";

const PLANS = plans.slice(0, 3).map((p) => ({ key: p.id as PlanKey, name: p.name, price: p.monthly ? `$${p.monthly} a month` : "$0" }));

const CELL = "px-4 py-3 align-top transition-colors duration-300 ease-[cubic-bezier(0.23,1,0.32,1)]";

/** Every limit by plan. Picking a plan fills its column; on phones only the picked plan's column shows. */
export function RateLimitTable({ groups }: { groups: readonly RateLimitGroup[] }) {
  const [plan, setPlan] = useState<PlanKey>("free");
  const picked = (key: PlanKey) => key === plan;
  const column = (key: PlanKey) => `${CELL} ${picked(key) ? "bg-[#090909] text-[#eceae3]" : "hidden md:table-cell"}`;
  return (
    <div>
      <div role="group" aria-label="Pick a plan" className="flex flex-wrap gap-3">
        {PLANS.map(({ key, name, price }) => (
          <button
            key={key}
            type="button"
            aria-pressed={picked(key)}
            onClick={() => setPlan(key)}
            className={`min-h-12 border-2 border-[#090909] px-5 text-left font-mono text-[11px] uppercase tracking-[0.14em] transition-[transform,box-shadow,background-color] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#090909] ${picked(key) ? "bg-[#f4d44d] shadow-[5px_5px_0_0_#090909]" : "bg-[#eceae3] hover:-translate-x-0.5 hover:-translate-y-0.5 hover:shadow-[4px_4px_0_0_#090909]"}`}
          >
            <span className="font-medium">{name}</span> <span className="opacity-60">/ {price}</span>
          </button>
        ))}
      </div>
      <div className="mt-8 border-2 border-[#090909] bg-[#eceae3] shadow-[8px_8px_0_0_#090909]">
        <table className="w-full border-collapse text-left text-[15px] leading-6">
          <caption className="sr-only">Uncoil rate limits by plan</caption>
          <thead>
            <tr className="border-b-2 border-[#090909] font-mono text-[10px] uppercase tracking-[0.16em]">
              <th scope="col" className={`${CELL} w-[34%]`}>Limit</th>
              {PLANS.map(({ key, name }) => (
                <th key={key} scope="col" className={`${column(key)} ${picked(key) ? "!bg-[#f4d44d] !text-[#090909]" : ""}`}>{name}</th>
              ))}
            </tr>
          </thead>
          {groups.map((group) => (
            <tbody key={group.name}>
              <tr>
                <th scope="rowgroup" colSpan={4} className="border-b border-[#090909]/20 bg-[#e1dfd7] px-4 py-2 font-mono text-[10px] uppercase tracking-[0.16em]">{group.name}</th>
              </tr>
              {group.limits.map((limit) => (
                <tr key={limit.what} className="border-b border-[#090909]/15 last:border-b-0">
                  <th scope="row" className={`${CELL} font-medium`}>
                    {limit.what}
                    <span className="mt-0.5 block font-mono text-[10px] font-normal uppercase tracking-[0.12em] opacity-55">per {limit.per}</span>
                  </th>
                  {PLANS.map(({ key }) => <td key={key} className={`${column(key)} font-mono text-[13px]`}>{limit[key]}</td>)}
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
    </div>
  );
}
