"use client";

import { useRef, useState, type KeyboardEvent } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Eyebrow } from "../eyebrow";
import { AFTER_EYEBROW, AFTER_HEADLINE, BODY, H2, LABEL, SECTION, WRAP } from "../ui";
import { Screen } from "./window";

const TABS = [
  { id: "tracing", name: "Traces", line: "Every run, with its error rate, latency, cost and the error groups it falls into.", src: "/images/product-screens/tracing-2.webp", w: 2000, h: 985, alt: "The Tracing page of the demo project: error rate, latency and cost on top, a chart of traces over time, and failing errors grouped by tool.", notes: [{ x: 36, y: 39, text: "Traces over time. Errors in red" }, { x: 56, y: 78, text: "Same error, counted once" }] },
  { id: "trace", name: "One trace", line: "One failed run as a tree. The step that broke is red, with its input beside it.", src: "/images/product-screens/trace-2.webp", w: 2000, h: 958, alt: "One failed run opened as a tree of steps. The lookup_order tool step is marked red with its validation error and input.", notes: [{ x: 5, y: 84, text: "The red step is the one that broke" }] },
  { id: "costs", name: "Costs", line: "Spend per day, then by model, by agent and by tool.", src: "/images/product-screens/costs-2.webp", w: 2000, h: 1101, alt: "The Costs page: total cost, cost per trace, a bar chart of cost per day and spend split by model and by agent.", notes: [{ x: 4, y: 93, text: "One model is 80% of the spend" }] },
  { id: "topics", name: "Topics", line: "What your users ask about, sized by volume, with the failing share in red.", src: "/images/product-screens/topics-2.webp", w: 2000, h: 1043, alt: "The Topics page: a map of user topics sized by number of traces, with failing shares marked red.", notes: [{ x: 77, y: 62, text: "Open the failing runs in one click" }] },
  { id: "alerts", name: "Alerts", line: "Rules on errors, latency and spend, sent to Slack, email or a webhook.", src: "/images/product-screens/alerts-2.webp", w: 2000, h: 952, alt: "The Alerts page: four alert rules with their conditions and where they send, and a list of recent alerts.", notes: [{ x: 3, y: 90, text: "Each alert says what happened" }] },
] as const;

/** A tabbed tour of five real screens of the product, filled with the demo project's example data. */
export function RealScreens() {
  const [i, setI] = useState(0);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const t = TABS[i];
  const onKey = (e: KeyboardEvent) => {
    const next = e.key === "ArrowRight" ? (i + 1) % TABS.length : e.key === "ArrowLeft" ? (i + TABS.length - 1) % TABS.length : e.key === "Home" ? 0 : e.key === "End" ? TABS.length - 1 : -1;
    if (next < 0) return;
    e.preventDefault();
    setI(next);
    refs.current[next]?.focus();
  };
  return (
    <section className={`bg-[#eceae3] text-[#090909] ${SECTION}`} aria-labelledby="real-screens-title">
      <div className={WRAP}>
        <Eyebrow n="01" on="cream">The product</Eyebrow>
        <div className={`${AFTER_EYEBROW} flex flex-col justify-between gap-6 md:flex-row md:items-end`}>
          <h2 id="real-screens-title" className={`max-w-[14ch] ${H2}`}>The real screens, not a mock-up.</h2>
          <p className={`max-w-sm text-black/75 ${BODY}`}>Five pages of the dashboard, filled with the demo project.</p>
        </div>
        <div className={AFTER_HEADLINE}>
          <div role="tablist" aria-label="Product screens" onKeyDown={onKey} className="flex flex-wrap gap-x-1 border-2 border-b-0 border-[#090909] bg-[#090909] p-1 text-[#eceae3]">
            {TABS.map((tab, n) => (
              <button key={tab.id} ref={(el) => { refs.current[n] = el; }} role="tab" id={`screen-tab-${tab.id}`} aria-selected={n === i} aria-controls="screen-panel" tabIndex={n === i ? 0 : -1} type="button" onClick={() => setI(n)}
                className={`min-h-11 px-5 font-mono text-[11px] uppercase tracking-[0.14em] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f4d44d] ${n === i ? "bg-[#f4d44d] text-black" : "hover:bg-[#eceae3]/15"}`}>
                {tab.name}
              </button>
            ))}
          </div>
          <div id="screen-panel" role="tabpanel" aria-labelledby={`screen-tab-${t.id}`} className="border-2 border-[#090909] bg-[#eceae3] p-5 pb-9 md:p-8 md:pb-12">
            <div className="mb-8 flex flex-col justify-between gap-4 md:flex-row md:items-end">
              <p className="max-w-2xl text-lg leading-8 md:text-xl"><span className={`mb-2 block text-black/55 ${LABEL}`}>{String(i + 1).padStart(2, "0")} / {String(TABS.length).padStart(2, "0")}</span>{t.line}</p>
              <Link href="/demo/project" className={`inline-flex min-h-11 shrink-0 items-center gap-2 underline underline-offset-4 hover:text-black/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] ${LABEL}`}>Click around the live demo <ArrowRight className="size-3.5" aria-hidden="true" /></Link>
            </div>
            <Screen key={t.id} src={t.src} alt={t.alt} width={t.w} height={t.h} notes={t.notes} title={`Demo project › ${t.name}`} wide />
          </div>
        </div>
      </div>
    </section>
  );
}
