"use client";

import { useMemo, useState } from "react";
import { cachingSavings, defaultCaching, type CachingInput } from "@/lib/tools/calculators";
import { money, PRICES_CHECKED_LABEL } from "@/lib/tools/models";
import { CostPanel, DField, DGroup, DMetric, DMetrics, DTable, dGhost, dMuted, dTd, dTh } from "./cost-ui";

export function CachingCalculator() {
  const [input, setInput] = useState<CachingInput>(defaultCaching);
  const set = (key: keyof CachingInput) => (v: number) => setInput((c) => ({ ...c, [key]: v }));
  const rows = useMemo(() => cachingSavings(input), [input]);
  const best = rows[0];
  const median = rows[Math.floor(rows.length / 2)];

  return (
    <CostPanel label="Prompt caching calculator">
      <div className="space-y-10">
        <div>
          <DGroup title="What does one call look like?">
            <DField label="Calls per month" value={input.requestsPerMonth} onChange={set("requestsPerMonth")} step={10000} />
            <DField label="Fixed tokens at the start" value={input.stableTokens} onChange={set("stableTokens")} step={500} hint="System prompt, tool definitions, fixed documents." />
            <DField label="Changing tokens" value={input.changingTokens} onChange={set("changingTokens")} step={100} hint="User message and new tool results." />
            <DField label="Output tokens" value={input.outputTokens} onChange={set("outputTokens")} step={50} />
            <DField label="Calls that hit the cache" value={input.hitRate} onChange={(v) => set("hitRate")(Math.min(100, v))} step={5} suffix="%" hint="Caches expire after 5 to 30 minutes without use on most models." />
          </DGroup>
          <button type="button" className={`${dGhost} mt-3`} onClick={() => setInput(defaultCaching)}>Reset to examples</button>
        </div>

        {best ? (
          <DMetrics label="Caching savings" className="sm:grid-cols-3">
            <div className="sm:col-span-3"><DMetric focal label="Biggest saving" value={`${money(best.saved)} a month`} note={`${best.model.name}, ${best.savedPercent.toFixed(0)}% less`} /></div>
            <DMetric label="Typical saving" value={median ? `${median.savedPercent.toFixed(0)}%` : "—"} note="Median across models with a cache price" />
            <DMetric label="Cost with caching" value={money(best.withCache)} note={`${best.model.name}, down from ${money(best.withoutCache)}`} />
            <DMetric label="Models compared" value={String(rows.length)} note="Only models with a published cache price" />
          </DMetrics>
        ) : null}

        <div>
          <DTable label="Monthly cost with and without prompt caching">
            <table className="w-full min-w-[640px] border-collapse">
              <thead>
                <tr>
                  <th className={dTh}>Model</th>
                  <th className={`${dTh} text-right`}>Without cache</th>
                  <th className={`${dTh} text-right`}>With cache</th>
                  <th className={`${dTh} text-right`}>You save</th>
                  <th className={`${dTh} text-right`}>%</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.model.id}>
                    <td className={dTd}>{r.model.name} <span className={dMuted}>{r.model.provider}</span></td>
                    <td className={`${dTd} text-right`}>{money(r.withoutCache)}</td>
                    <td className={`${dTd} text-right`}>{money(r.withCache)}</td>
                    <td className={`${dTd} text-right font-medium text-[#f4d44d]`}>{money(r.saved)}</td>
                    <td className={`${dTd} text-right`}>{r.savedPercent.toFixed(0)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </DTable>
          <p className={`mt-3 text-xs leading-5 ${dMuted}`}>List prices in US dollars, checked {PRICES_CHECKED_LABEL}. Some providers charge extra to write the cache or have minimum prompt sizes. This estimate leaves those out, so check your provider&rsquo;s caching rules.</p>
        </div>
      </div>
    </CostPanel>
  );
}
