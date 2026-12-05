"use client";

import { useState } from "react";
import { BODY, H2, H3, LABEL } from "@/components/marketing/home/ui";
import { PROGRAMS } from "./startups-data";

const WRAP = "mx-auto w-full max-w-[1360px] px-5 md:px-10";
const ring = "focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-[#f4d44d]";

/** Which program am I, and what do I pay: pick one, read the price. */
export function StartupsPrograms() {
  const [i, setI] = useState(0);
  const p = PROGRAMS[i];
  return (
    <section className="bg-[#090909] py-16 text-[#eceae3] md:py-24" aria-labelledby="programs">
      <div className={WRAP}>
        <p className={`flex items-center gap-3 ${LABEL}`}><span className="size-2 bg-[#f4d44d]" aria-hidden="true" />Three programs</p>
        <h2 id="programs" className={`mt-6 max-w-4xl ${H2}`}>Pick the one that fits.</h2>
        <div className="mt-12 grid gap-8 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-12">
          <div role="tablist" aria-label="Program" className="flex flex-col gap-3">
            {PROGRAMS.map((q, n) => (
              <button
                key={q.id}
                type="button"
                role="tab"
                aria-selected={n === i}
                aria-controls="program-panel"
                onClick={() => setI(n)}
                className={`border-2 border-[#eceae3] p-5 text-left transition-colors ${n === i ? "bg-[#eceae3] text-[#090909]" : "hover:bg-[#eceae3] hover:text-[#090909]"} ${ring}`}
              >
                <span className={`block opacity-60 ${LABEL}`}>{q.name}</span>
                <span className="mt-2 block font-pixel text-[clamp(1.6rem,2.6vw,2.25rem)] leading-none tracking-[-0.05em]">{q.deal}</span>
              </button>
            ))}
          </div>
          <div id="program-panel" role="tabpanel" className="border-2 border-[#eceae3] shadow-[10px_10px_0_0_#f4d44d]">
            <div className="p-6 md:p-8">
              <p className={`text-[#eceae3]/55 ${LABEL}`}>Who qualifies</p>
              <p className={`mt-3 ${BODY}`}>{p.who}</p>
              <p className={`mt-6 text-[#eceae3]/55 ${LABEL}`}>What to send</p>
              <p className={`mt-3 text-[#eceae3]/75 ${BODY}`}>{p.how}</p>
            </div>
            <div className="border-t-2 border-[#eceae3] p-6 md:p-8">
              <p className={`text-[#eceae3]/55 ${LABEL}`}>You pay · {p.note}</p>
              <ul className="mt-4 space-y-4">
                {p.rows.map((r) => (
                  <li key={r.plan} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 border-b border-[#eceae3]/20 pb-4 last:border-b-0 last:pb-0">
                    <span className={LABEL}>{r.plan}</span>
                    <span className="flex items-baseline gap-4">
                      <span className="font-mono text-sm text-[#eceae3]/45 line-through">{r.list}</span>
                      <span className={`font-pixel text-[#f4d44d] ${H3}`}>{r.pay}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
