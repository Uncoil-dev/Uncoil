"use client";


import { useEffect, useRef, useState } from "react";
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

export type DemoTab = readonly [name: string, path: string];

const DEMO_TABS: readonly DemoTab[] = [
  ["Traces", "/demo/project/tracing"],
  ["Costs", "/demo/project/costs"],
  ["Overview", "/demo/project"],
];

type DemoProps = { tabs?: readonly DemoTab[]; eyebrow?: string; heading?: string; note?: string };

/** The real dashboard on the sample project, framed in a browser window the visitor can click around. */
export function LiveDemo({ tabs = DEMO_TABS, eyebrow = "See it work", heading = "Click around the real thing.", note = "This is the actual dashboard on a sample support agent. Nothing to sign up for." }: DemoProps) {
  const [tab, setTab] = useState(0);
  const [active, setActive] = useState(false);
  const frame = useRef<HTMLDivElement>(null);
  // Lock the demo again once it scrolls out of view, so it never traps scrolling later on.
  useEffect(() => {
    const el = frame.current;
    if (!active || !el) return;
    const io = new IntersectionObserver(([e]) => { if (!e.isIntersecting) setActive(false); });
    io.observe(el);
    return () => io.disconnect();
  }, [active]);
  const src = appHref(tabs[tab][1]);
  return (
    <section className="bg-[#090909] py-16 text-[#eceae3] md:py-24" aria-labelledby="live-demo">
      <div className={WRAP}>
        <div className="flex flex-wrap items-end justify-between gap-8">
          <div className="max-w-3xl">
            <Eyebrow>{eyebrow}</Eyebrow>
            <h2 id="live-demo" className={`mt-6 ${H2}`}>{heading}</h2>
          </div>
          <p className={`max-w-sm text-[#eceae3]/70 ${BODY}`}>{note}</p>
        </div>
        <div className="mt-10 border-2 border-[#eceae3] shadow-[10px_10px_0_0_#f4d44d]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b-2 border-[#eceae3] px-3 py-2">
            <div role="tablist" aria-label="Demo page" className="flex">
              {tabs.map(([name], i) => (
                <button key={name} type="button" role="tab" aria-selected={i === tab} onClick={() => setTab(i)} className={`min-h-10 px-4 ${i === tab ? "bg-[#eceae3] text-[#090909]" : "hover:bg-[#eceae3]/10"} ${LABEL} ${ring}`}>
                  {name}
                </button>
              ))}
            </div>
            {active ? (
              <button type="button" onClick={() => setActive(false)} className={`ml-auto min-h-10 px-2 hover:text-[#f4d44d] ${LABEL} ${ring}`}>
                Done
              </button>
            ) : null}
            <a href={src} className={`inline-flex min-h-10 items-center gap-2 px-2 hover:text-[#f4d44d] ${LABEL} ${ring}`}>
              Open full screen <ArrowRight className="size-3.5" aria-hidden="true" />
            </a>
          </div>
          {/* A framed page swallows scrolling, so the demo stays locked until the visitor unlocks it in place.
              It locks again on Done, when a mouse leaves it, or when it scrolls out of view. */}
          <div ref={frame} className="relative" onMouseLeave={() => setActive(false)}>
            <iframe key={src} src={src} title="Uncoil live demo dashboard" loading="lazy" tabIndex={active ? 0 : -1} className={`block h-[640px] w-full bg-[#090909] md:h-[760px] ${active ? "" : "pointer-events-none"}`} />
            {active ? null : (
              <button type="button" onClick={() => setActive(true)} className={`absolute inset-0 flex cursor-pointer items-center justify-center bg-[#090909]/30 hover:bg-[#090909]/10 ${ring}`}>
                <span className={`inline-flex min-h-10 items-center bg-[#f4d44d] px-4 text-[#090909] ${LABEL}`}>Unlock the live demo</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

/** The pricing page's "see it work" section: the sample dashboard, live in the page. */
export function PricingProof() {
  return <LiveDemo />;
}
