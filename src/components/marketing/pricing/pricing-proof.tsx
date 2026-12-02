"use client";


import { useState } from "react";
import { ArrowRight } from "lucide-react";
import { appHref } from "@/lib/app-links";


import { BODY, H2, LABEL } from "@/components/marketing/home/ui";

const WRAP = "mx-auto w-full max-w-[1360px] px-5 md:px-10";
const ring = "focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-[#f4d44d]";
function Eyebrow({ children }: { children: string }) {
  return (
    <p className={`flex items-center gap-3 ${LABEL}`}>
      <span className="size-2 bg-[#f4d44d]" aria-hidden="true" />
      {children}
    </p>
  );
}

const DEMO_TABS = [
  ["Traces", "/demo/project/tracing"],
  ["Costs", "/demo/project/costs"],
  ["Overview", "/demo/project"],
] as const;

/** The real dashboard on the sample project, framed in a browser window the visitor can click around. */
function LiveDemo() {
  const [tab, setTab] = useState(0);
  const src = appHref(DEMO_TABS[tab][1]);
  return (
    <section className="bg-[#090909] py-16 text-[#eceae3] md:py-24" aria-labelledby="live-demo">
      <div className={WRAP}>
        <div className="flex flex-wrap items-end justify-between gap-8">
          <div className="max-w-3xl">
            <Eyebrow>See it work</Eyebrow>
            <h2 id="live-demo" className={`mt-6 ${H2}`}>Click around the real thing.</h2>
          </div>
          <p className={`max-w-sm text-[#eceae3]/70 ${BODY}`}>This is the actual dashboard on a sample support agent. Nothing to sign up for.</p>
        </div>
        <div className="mt-10 border-2 border-[#eceae3] shadow-[10px_10px_0_0_#f4d44d]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b-2 border-[#eceae3] px-3 py-2">
            <div role="tablist" aria-label="Demo page" className="flex">
              {DEMO_TABS.map(([name], i) => (
                <button key={name} type="button" role="tab" aria-selected={i === tab} onClick={() => setTab(i)} className={`min-h-10 px-4 ${i === tab ? "bg-[#eceae3] text-[#090909]" : "hover:bg-[#eceae3]/10"} ${LABEL} ${ring}`}>
                  {name}
                </button>
              ))}
            </div>
            <a href={src} className={`inline-flex min-h-10 items-center gap-2 px-2 hover:text-[#f4d44d] ${LABEL} ${ring}`}>
              Open full screen <ArrowRight className="size-3.5" aria-hidden="true" />
            </a>
          </div>
          <iframe key={src} src={src} title="Uncoil live demo dashboard" loading="lazy" className="block h-[640px] w-full bg-[#090909] md:h-[760px]" />
        </div>
      </div>
    </section>
  );
}

/** The pricing page's "see it work" section: the sample dashboard, live in the page. */
export function PricingProof() {
  return <LiveDemo />;
}
