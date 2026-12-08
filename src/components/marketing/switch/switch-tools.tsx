"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { BODY, H2, LABEL } from "@/components/marketing/home/ui";
import { MIGRATION_GUIDE_HREF } from "./switch-data";
import type { moveGuides } from "./switch-guides";

const WRAP = "mx-auto w-full max-w-[1360px] px-5 md:px-10";
const ring = "focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-[#090909]";

/** Steps written for the tool you are leaving. The page's #langfuse, #langsmith and #helicone anchors open the matching tab. */
export function SwitchTools({ guides }: { guides: ReturnType<typeof moveGuides> }) {
  const [at, setAt] = useState(0);
  useEffect(() => {
    const open = () => {
      const i = guides.findIndex((g) => `#${g.slug}` === window.location.hash);
      if (i >= 0) setAt(i);
    };
    open();
    window.addEventListener("hashchange", open);
    return () => window.removeEventListener("hashchange", open);
  }, [guides]);
  return (
    <section className="scroll-mt-20 bg-[#eceae3] py-16 text-[#090909] md:py-24" aria-labelledby="sw-tools">
      <div className={WRAP}>
        <p className={`flex items-center gap-3 ${LABEL}`}><span className="size-2 bg-[#090909]" aria-hidden="true" />Coming from</p>
        <h2 id="sw-tools" className={`mt-6 max-w-3xl ${H2}`}>Pick your current tool.</h2>
        <div className="mt-12 grid gap-8 lg:grid-cols-[minmax(0,0.7fr)_minmax(0,1.3fr)] lg:gap-12">
          <div role="tablist" aria-label="Current tool" className="flex flex-col gap-3">
            {guides.map((g, i) => (
              <button key={g.slug} id={g.slug} type="button" role="tab" aria-selected={i === at} aria-controls={`sw-${g.slug}`} onClick={() => setAt(i)} className={`scroll-mt-24 border-2 border-[#090909] p-5 text-left transition-colors ${i === at ? "bg-[#090909] text-[#eceae3]" : "hover:bg-[#090909] hover:text-[#eceae3]"} ${ring}`}>
                <span className={`block opacity-60 ${LABEL}`}>Moving from</span>
                <span className="mt-2 block font-pixel text-[clamp(1.6rem,2.6vw,2.25rem)] leading-none tracking-[-0.05em]">{g.name}</span>
              </button>
            ))}
          </div>
          <div className="min-w-0">
            {guides.map((g, i) => (
              <div key={g.slug} id={`sw-${g.slug}`} role="tabpanel" hidden={i !== at} className="border-2 border-[#090909] shadow-[10px_10px_0_0_#090909]">
                <ol className="divide-y-2 divide-[#090909]">
                  {g.steps.map((s, n) => (
                    <li key={s} className="grid grid-cols-[3.5rem_minmax(0,1fr)] items-start">
                      <span className="flex h-full justify-center border-r-2 border-[#090909] pt-5 font-pixel text-3xl leading-none tracking-[-0.05em]">{n + 1}</span>
                      <p className={`p-5 ${BODY}`}>{s}</p>
                    </li>
                  ))}
                </ol>
                <p className="border-t-2 border-[#090909] bg-[#090909] px-5 py-4">
                  <Link href={`/compare/${g.slug}`} className={`text-[#eceae3] underline decoration-[#f4d44d] decoration-2 underline-offset-4 ${LABEL}`}>Uncoil vs {g.name}</Link>
                </p>
              </div>
            ))}
          </div>
        </div>
        <p className="mt-10 max-w-3xl text-base leading-7">
          Coming from a proxy that logs your model calls? Read the{" "}
          <Link href={MIGRATION_GUIDE_HREF} className="underline decoration-[#090909] underline-offset-4">proxy to tracing migration guide</Link>.
          Have an export of those logs? Send it in with <code className="font-mono text-sm">uncoil import &lt;file&gt; --format gateway-json</code>, and add <code className="font-mono text-sm">--dry-run</code> first to see the count.
        </p>
        <p className="mt-6 max-w-3xl text-base leading-7 opacity-70">
          Using something else, or plain OpenTelemetry? Uncoil takes standard OTLP spans over HTTP, so most setups only change the endpoint and the key. See the{" "}
          <Link href="/integrations/opentelemetry" className="underline decoration-[#090909] underline-offset-4">OpenTelemetry guide</Link> or the{" "}
          <Link href="/docs/quickstart" className="underline decoration-[#090909] underline-offset-4">quickstart</Link>.
        </p>
      </div>
    </section>
  );
}
