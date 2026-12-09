"use client";

import { useEffect, useRef, useState } from "react";
import { useInView } from "framer-motion";
import { TRACE_STORE_LOCATION } from "@/lib/data-locations";
import { sections } from "@/lib/how-we-work";
import { DarkField } from "@/components/marketing/home/rounds/dark-field";
import { BODY, H2, LABEL, WRAP } from "@/components/marketing/home/ui";
import { useCalm } from "@/components/marketing/home/use-calm";
import { Proof } from "./proof";

const where = sections.find((s) => s.title === "Where data is stored")?.items ?? [];

/** The stops one span makes in the EU region. `out` marks the one stop outside the EU. */
const STOPS = [
  { step: "Your agent", place: "Your servers", note: "The SDK sends each span with email, phone, card, SSN and API-key patterns redacted." },
  { step: "Event queue", place: "United States", note: "Spans wait here on the way in. Inngest Cloud, Ohio.", out: true },
  { step: "Traces", place: TRACE_STORE_LOCATION ?? "A server we run", note: "Every run and step, on a server we run." },
  { step: "Account data", place: "Ireland", note: "Projects, API-key hashes, alerts and settings." },
] as const;

/** Lights the stops one after another once the diagram is in view, then holds them all on. */
function useStage(count: number) {
  const ref = useRef<HTMLOListElement>(null);
  const seen = useInView(ref, { once: true, amount: 0.4 });
  const calm = useCalm();
  const [lit, setLit] = useState(0);
  useEffect(() => {
    if (!seen || calm) return;
    const id = window.setInterval(() => setLit((n) => (n >= count ? (window.clearInterval(id), n) : n + 1)), 550);
    return () => window.clearInterval(id);
  }, [seen, calm, count]);
  return { ref, lit: calm ? count : lit };
}

/** Where does my data live: the path one span takes, stop by stop, with the hop outside the EU in yellow. */
export function DataPath() {
  const { ref, lit } = useStage(STOPS.length);
  return (
    <section aria-labelledby="hww-where" className="relative isolate bg-[#090909] px-5 py-14 text-[#eceae3] md:px-10 md:py-20">
      <DarkField />
      <div className={`relative ${WRAP}`}>
        <h2 id="hww-where" className={`max-w-4xl ${H2}`}>One hop leaves the EU. We say so.</h2>
        <figure className="mt-10 md:mt-14">
          <ol ref={ref} className="grid gap-3 lg:grid-cols-4 lg:gap-0">
            {STOPS.map((s, i) => {
              const on = i < lit;
              const out = "out" in s && s.out;
              return (
                <li key={s.step} className="relative flex lg:pr-8">
                  <div
                    className={`flex w-full flex-col border-2 p-5 transition-[background-color,color,border-color,opacity] duration-500 md:p-6 ${
                      out && on ? "border-[#f4d44d] bg-[#f4d44d] text-[#090909] shadow-[6px_6px_0_0_#eceae3]" : on ? "border-[#eceae3] bg-[#090909]" : "border-[#eceae3]/25 bg-[#090909] opacity-40"
                    }`}
                  >
                    <p className={LABEL}>{`${i + 1} · ${s.step}`}</p>
                    <p className="mt-4 font-pixel text-[clamp(1.6rem,2.3vw,2.2rem)] leading-[0.95] tracking-[-0.05em]">{s.place}</p>
                    <p className="mt-3 text-sm leading-5 opacity-80">{s.note}</p>
                  </div>
                  {i < STOPS.length - 1 && i !== 2 && (
                    <span aria-hidden="true" className={`absolute right-0 top-1/2 hidden h-0.5 w-8 -translate-y-1/2 transition-colors duration-500 lg:block ${i + 1 < lit ? "bg-[#eceae3]" : "bg-[#eceae3]/20"}`} />
                  )}
                  {i === 2 && (
                    <span aria-hidden="true" className={`absolute right-0 top-1/2 hidden w-8 -translate-y-1/2 text-center font-mono text-xs lg:block ${lit > 3 ? "text-[#eceae3]" : "text-[#eceae3]/20"}`}>+</span>
                  )}
                </li>
              );
            })}
          </ol>
          <figcaption className={`mt-6 text-[#eceae3]/60 ${LABEL}`}>How one span travels in the EU region. Yellow marks the hop outside the EU. Traces and account data are stored side by side.</figcaption>
        </figure>
        <ul className="mt-10 grid gap-8 md:mt-12 md:grid-cols-3">
          {where.map((item) => (
            <li key={item.text} className="border-t-2 border-[#eceae3]/60 pt-5 text-[15px] leading-6">
              <p className={`text-[#eceae3]/80 ${BODY} md:text-base md:leading-7`}>{item.text}</p>
              <p className="mt-3"><Proof proof={item.proof} /></p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
