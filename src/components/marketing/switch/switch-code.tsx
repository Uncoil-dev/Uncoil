"use client";

import { useState } from "react";
import { BODY, H2, LABEL } from "@/components/marketing/home/ui";
import { CODE_TABS } from "./switch-data";

const WRAP = "mx-auto w-full max-w-[1360px] px-5 md:px-10";
const ring = "focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-[#f4d44d]";

function Pane({ title, code, yellow }: { title: string; code: string; yellow?: boolean }) {
  return (
    <div className={`min-w-0 border-2 ${yellow ? "border-[#f4d44d] shadow-[8px_8px_0_0_#f4d44d]" : "border-[#eceae3]/60"}`}>
      <p className={`border-b-2 px-5 py-3 ${LABEL} ${yellow ? "border-[#f4d44d] bg-[#f4d44d] text-[#090909]" : "border-[#eceae3]/60 text-[#eceae3]/70"}`}>{title}</p>
      <pre className={`overflow-x-auto p-5 font-mono text-[12px] leading-6 md:text-[13px] ${yellow ? "text-[#eceae3]" : "text-[#eceae3]/55"}`}><code>{code}</code></pre>
    </div>
  );
}

/** What changes in your code: the old setup beside the Uncoil one, for the three common routes. */
export function SwitchCode() {
  const [at, setAt] = useState(0);
  const t = CODE_TABS[at];
  return (
    <section className="bg-[#090909] py-16 text-[#eceae3] md:py-24" aria-labelledby="sw-code">
      <div className={WRAP}>
        <p className={`flex items-center gap-3 ${LABEL}`}><span className="size-2 bg-[#f4d44d]" aria-hidden="true" />What you change</p>
        <div className="mt-6 flex flex-wrap items-end justify-between gap-8">
          <h2 id="sw-code" className={`max-w-3xl ${H2}`}>A few lines, not a rewrite.</h2>
          <div role="tablist" aria-label="How your agent is traced today" className="flex flex-wrap border-2 border-[#eceae3]">
            {CODE_TABS.map((c, i) => (
              <button key={c.id} type="button" role="tab" aria-selected={i === at} aria-controls="sw-code-panel" onClick={() => setAt(i)} className={`min-h-11 px-4 transition-colors ${LABEL} ${i === at ? "bg-[#eceae3] text-[#090909]" : "text-[#eceae3]/70 hover:bg-[#eceae3] hover:text-[#090909]"} ${ring}`}>
                {c.label}
              </button>
            ))}
          </div>
        </div>
        <div id="sw-code-panel" role="tabpanel" className="mt-12">
          <p className={`mb-4 text-[#eceae3]/55 ${LABEL}`}>{t.file}</p>
          <div className="grid gap-8 lg:grid-cols-2 lg:gap-10">
            <Pane title={t.id === "otel" ? "Before" : "Before · Langfuse as an example"} code={t.before} />
            <Pane title="After" code={t.after} yellow />
          </div>
          <p className={`mt-8 max-w-2xl text-[#eceae3]/75 ${BODY}`}>{t.note}</p>
        </div>
      </div>
    </section>
  );
}
