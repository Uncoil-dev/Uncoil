"use client";

import { useMemo, useState } from "react";
import { allBills, defaultBill, VENDOR_PRICES_AS_OF, type BillInput, type BillRow } from "@/lib/tools/observability-bill";
import { CostPanel, DField, DTable, dGhost, dMuted, dTd, dTh } from "./cost-ui";

const money = (row: BillRow) => {
  if (row.amount === null) return "Quote";
  const text = `$${row.amount.toLocaleString("en-US", { minimumFractionDigits: Number.isInteger(row.amount) ? 0 : 2, maximumFractionDigits: 2 })}`;
  return row.kind === "from" ? `${text}+` : text;
};

export function ObservabilityBillCalculator() {
  const [input, setInput] = useState<BillInput>(defaultBill);
  const set = <K extends keyof BillInput>(key: K, value: number) => setInput((c) => ({ ...c, [key]: value }));
  const rows = useMemo(() => allBills(input), [input]);
  const [uncoil, ...others] = rows;

  return (
    <CostPanel label="Observability bill calculator">
      <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <div className="space-y-6">
          <fieldset className="min-w-0">
            <legend className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#f4d44d]">Your traffic</legend>
            <div className="mt-4 grid gap-5 sm:grid-cols-2">
              <DField label="Agent runs a month" value={input.runsPerMonth} onChange={(v) => set("runsPerMonth", v)} step={1000} hint="One run is one task your agent finishes." />
              <DField label="Team members" value={input.members} onChange={(v) => set("members", Math.max(1, v))} step={1} min={1} hint="People who log in to look at traces." />
              <DField label="Model calls per run" value={input.modelCallsPerRun} onChange={(v) => set("modelCallsPerRun", v)} step={1} />
              <DField label="Tool calls per run" value={input.toolCallsPerRun} onChange={(v) => set("toolCallsPerRun", v)} step={1} />
              <DField label="Scores per run" value={input.scoresPerRun} onChange={(v) => set("scoresPerRun", v)} step={1} hint="Only Langfuse bills these as units." />
            </div>
          </fieldset>
          <button type="button" className={dGhost} onClick={() => setInput(defaultBill)}>Reset to examples</button>
        </div>

        <div className="min-w-0 space-y-5 lg:sticky lg:top-24 lg:self-start">
          <div role="region" aria-live="polite" aria-label="Monthly bill on Uncoil" className="bg-[#f4d44d] p-6 text-[#090909]">
            <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#090909]/70">Uncoil, {uncoil.plan}</p>
            <p className="mt-3 break-words font-pixel text-[clamp(2.4rem,5vw,3.6rem)] leading-none tracking-[-0.06em]">{money(uncoil)}<span className="ml-2 font-mono text-sm tracking-normal">a month</span></p>
            <p className="mt-3 text-sm leading-6 text-[#090909]/80">{uncoil.what}. {uncoil.note}</p>
          </div>

          <DTable label="Monthly bill by tool">
            <table className="w-full border-collapse text-left">
              <thead><tr><th className={dTh}>Tool</th><th className={dTh}>Plan</th><th className={dTh}>A month</th></tr></thead>
              <tbody>
                {others.map((row) => (
                  <tr key={row.tool}>
                    <td className={dTd}>{row.tool}</td>
                    <td className={dTd}>{row.plan}</td>
                    <td className={`${dTd} tabular-nums`}>{money(row)}{row.kind === "from" ? <span className={`block text-[10px] uppercase tracking-[0.12em] ${dMuted}`}>at least</span> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </DTable>
          <ul className={`space-y-2 text-xs leading-5 ${dMuted}`}>
            {others.map((row) => <li key={row.tool}><span className="font-medium text-[#eceae3]">{row.tool}:</span> {row.what}. {row.note}</li>)}
          </ul>
          <p className={`text-xs leading-5 ${dMuted}`}>Plan prices read from each vendor&rsquo;s public pricing page on {VENDOR_PRICES_AS_OF}. They change, so check before you decide. Tools count different things (traces, steps, requests), so we convert your traffic for each one. Annual billing, volume deals and add-ons are left out.</p>
        </div>
      </div>
    </CostPanel>
  );
}
