"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { plans } from "@/lib/pricing-plans";
import { getCopy } from "@/lib/i18n";
import { DarkField } from "@/components/marketing/home/rounds/dark-field";
import { H2, LABEL } from "@/components/marketing/home/ui";

type PricingCopy = ReturnType<typeof getCopy>["pricing"];
type Group = PricingCopy["compareGroups"][number];

const WRAP = "mx-auto w-full max-w-[1280px] px-5 md:px-10";
const ring = "focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-[#f4d44d]";

/** "Included" reads as a square, "—" as a dim dash, anything else as its words. */
function Cell({ v }: { v: string }) {
  if (v === "Included") return <span className="inline-block size-3 bg-[#f4d44d]" role="img" aria-label="Included" />;
  if (v === "—") return <span className="text-[#eceae3]/30" aria-label="Not included">—</span>;
  return <span>{v}</span>;
}

/** One group of rows. Its title row is a button that shows or hides the rest; hidden rows stay in the page. */
function Rows({ group, open, onToggle }: { group: Group; open: boolean; onToggle: () => void }) {
  return (
    <tbody className="max-md:block">
      <tr className="max-md:block">
        <th colSpan={4} scope="colgroup" className="p-0 text-left font-normal max-md:block">
          <button type="button" aria-expanded={open} onClick={onToggle} className={`flex min-h-16 w-full items-center justify-between gap-6 border-b border-[#eceae3]/25 px-4 pt-4 text-left hover:bg-[#eceae3]/[0.04] ${ring}`}>
            <span className="font-pixel text-[clamp(1.4rem,2.2vw,1.9rem)] leading-none tracking-[-0.05em]">
              {group.title} <span className={`ml-2 align-middle text-[#eceae3]/50 ${LABEL}`}>{group.rows.length} rows</span>
            </span>
            <span className="grid size-9 shrink-0 place-items-center border-2 border-[#eceae3]" aria-hidden="true">
              <Plus className={`size-4 transition-transform duration-300 motion-reduce:transition-none ${open ? "rotate-45" : ""}`} />
            </span>
          </button>
        </th>
      </tr>
      {group.rows.map(([name, free, pro, team, note]) => (
        <tr key={name} hidden={!open} className="border-b border-[#eceae3]/12 align-top text-[14px] leading-6 max-md:grid max-md:grid-cols-3 [&[hidden]]:!hidden">
          <th scope="row" className="p-4 text-left font-normal max-md:col-span-3 max-md:pb-1">
            <span className="block text-[#eceae3]">{name}</span>
            {note && <span className="mt-1 block max-w-[46ch] text-[13px] leading-5 text-[#eceae3]/50">{note}</span>}
          </th>
          {[free, pro, team].map((v, i) => (
            <td key={i} data-plan={plans[i].name} className={`p-4 max-md:pt-2 max-md:before:mb-1 max-md:before:block max-md:before:font-mono max-md:before:text-[10px] max-md:before:uppercase max-md:before:tracking-[0.16em] max-md:before:text-[#eceae3]/45 max-md:before:content-[attr(data-plan)] ${i === 1 ? "bg-[#eceae3]/[0.05] text-[#eceae3]" : "text-[#eceae3]/80"}`}><Cell v={v} /></td>
          ))}
        </tr>
      ))}
    </tbody>
  );
}

/**
 * Every row of the plan comparison on the dark ground, as one real table. The plan names stay at
 * the top while it scrolls; the first group is open and the others open on a click, so the
 * section starts about a screen tall. `open` opens every group.
 */
export function PricingDetails({ t, open = false }: { t: PricingCopy; open?: boolean }) {
  const [shown, setShown] = useState<boolean[]>(() => t.compareGroups.map((_, i) => open || i === 0));
  const toggle = (i: number) => setShown((s) => s.map((v, j) => (j === i ? !v : v)));
  return (
    <section id="compare" aria-labelledby="compare-title" className="relative isolate scroll-mt-16 bg-[#090909] text-[#eceae3]">
      <DarkField edges="bottom" />
      <div className={`${WRAP} pb-20 pt-14 md:pb-28 md:pt-20`}>
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
          <h2 id="compare-title" className={H2}>Every detail, side by side.</h2>
          <p className="max-w-sm text-[16px] leading-7 text-[#eceae3]/65">{t.compareLede}</p>
        </div>
        <div className="mt-10">
          <table className="w-full table-fixed border-collapse max-md:block">
            <caption className="sr-only">{t.compareCaption}</caption>
            <thead className="sticky top-16 z-10 bg-[#090909] max-md:hidden">
              <tr className={`border-y-2 border-[#eceae3] ${LABEL}`}>
                <th scope="col" className="w-[40%] p-4 text-left font-normal text-[#eceae3]/55">{t.capability}</th>
                {plans.map((p) => (
                  <th key={p.id} scope="col" className={`p-4 text-left font-normal ${p.id === "pro" ? "bg-[#eceae3] text-[#090909]" : ""}`}>
                    {p.name} <span className="opacity-55">${p.monthly}</span>
                  </th>
                ))}
              </tr>
            </thead>
            {t.compareGroups.map((g, i) => (
              <Rows key={g.title} group={g} open={shown[i]} onToggle={() => toggle(i)} />
            ))}
          </table>
        </div>
        <p className="mt-6 text-[14px] text-[#eceae3]/55">Need more than Team? Enterprise sets spans, history and members to fit, and we help with the rollout.</p>
      </div>
    </section>
  );
}
