"use client";

import { useState } from "react";
import { PlugZap } from "lucide-react";
import { getThirdPartyBrand, ThirdPartyLogo } from "@/components/third-party-logo";
import type { Integration } from "@/components/marketing/company/integration-grid";

const LIMIT = 9;
const ring = "focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-[#f4d44d]";

/** Adapters grouped by what they are; pick a group and only its tools show. Native ones lead each group. */
export function AdapterPicker({ integrations }: { integrations: readonly Integration[] }) {
  const groups = ["All", ...new Set(integrations.map((i) => i.category))];
  const [active, setActive] = useState("All");
  const [all, setAll] = useState(false);
  const picked = (active === "All" ? [...integrations] : integrations.filter((i) => i.category === active)).sort((a, b) => Number(!!b.badge) - Number(!!a.badge));
  const capped = active === "All" && !all && picked.length > LIMIT;
  const shown = capped ? picked.slice(0, LIMIT) : picked;
  return (
    <div>
      <div role="group" aria-label="Filter by category" className="flex flex-wrap gap-2">
        {groups.map((g) => (
          <button
            key={g}
            type="button"
            aria-pressed={active === g}
            onClick={() => setActive(g)}
            className={`min-h-11 border-2 border-[#eceae3] px-4 font-mono text-[11px] uppercase tracking-[0.14em] transition-colors ${active === g ? "bg-[#eceae3] text-[#090909]" : "hover:bg-[#eceae3]/15"} ${ring}`}
          >
            {g}
          </button>
        ))}
      </div>
      <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {shown.map((item, i) => {
          const brand = getThirdPartyBrand(item.name);
          const lead = active === "All" && i === 0;
          return (
            <li
              key={item.name}
              className={`group flex flex-col gap-4 border-2 border-[#eceae3] p-5 transition-colors hover:bg-[#eceae3] hover:text-[#090909] ${lead ? "shadow-[8px_8px_0_0_#f4d44d]" : "shadow-[4px_4px_0_0_#eceae3]/40"}`}
            >
              <div className="flex items-center gap-3">
                <span className="flex size-10 shrink-0 items-center justify-center bg-[#eceae3] text-[#090909] group-hover:bg-[#090909] group-hover:text-[#eceae3]">
                  {brand ? <ThirdPartyLogo brand={brand} className="size-5 object-contain" /> : <PlugZap className="size-5" strokeWidth={1.5} aria-hidden="true" />}
                </span>
                <h3 className="font-pixel text-2xl leading-none tracking-[-0.05em]">{item.name}</h3>
              </div>
              <p className="text-sm leading-6 opacity-70">{item.description}</p>
              <p className="mt-auto font-mono text-[10px] uppercase tracking-[0.16em] opacity-60">
                {item.category}
                {item.badge ? ` / ${item.badge}` : ""}
              </p>
            </li>
          );
        })}
      </ul>
      {capped && (
        <button type="button" onClick={() => setAll(true)} className={`mt-8 min-h-11 border-2 border-[#eceae3] px-5 font-mono text-[11px] uppercase tracking-[0.14em] transition-colors hover:bg-[#eceae3] hover:text-[#090909] ${ring}`}>
          {`Show all ${picked.length}`}
        </button>
      )}
    </div>
  );
}
