"use client";

import { useEffect, useRef, useState } from "react";
import { useInView } from "framer-motion";
import { CopyButton } from "@/components/marketing/company/copy-button";
import { LABEL } from "@/components/marketing/home/ui";
import { useCalm } from "@/components/marketing/home/use-calm";
import { EXAMPLE_SPANS_JSON } from "@/lib/health-report";
import { fieldLines, FIELD_GROUPS, LIMITS } from "./data";

const LINES = EXAMPLE_SPANS_JSON.split("\n");
/** The example file splits after the first step's closing brace. */
const SPLIT = LINES.findIndex((l) => l.trim() === "},") + 1;
const MARKED = FIELD_GROUPS.map((g) => new Set(fieldLines(EXAMPLE_SPANS_JSON, g.fields)));

/** Faint corner ticks on the night panel, as on the homepage's panels. */
function Ticks() {
  const c = "absolute size-4 border-[#eceae3]/50";
  return (
    <span aria-hidden="true">
      <span className={`${c} left-3 top-3 border-l border-t`} />
      <span className={`${c} right-3 top-3 border-r border-t`} />
    </span>
  );
}

/**
 * Is the upload format odd? A night panel with the field groups as four notes, and the real
 * example upload hanging out of its bottom edge on a yellow hard shadow. The notes take turns
 * once when the panel scrolls into view, lighting the lines of the file they cover; then the
 * first holds. Pointing at or focusing a note picks it.
 */
export function UploadFormat() {
  const calm = useCalm();
  const ref = useRef<HTMLDivElement>(null);
  const seen = useInView(ref, { once: true, amount: 0.4 });
  const [on, setOn] = useState(0);
  const [held, setHeld] = useState(false);

  useEffect(() => {
    if (!seen || calm || held) return;
    const order = [...FIELD_GROUPS.keys(), 0];
    const timers = order.map((g, i) => setTimeout(() => setOn(g), 400 + i * 1600));
    return () => timers.forEach(clearTimeout);
  }, [seen, calm, held]);

  const pick = (i: number) => {
    setHeld(true);
    setOn(i);
  };

  return (
    <section id="what-to-upload" className="scroll-mt-16 px-5 pb-16 pt-14 md:px-10 md:pb-24 md:pt-20" aria-labelledby="hr-send">
      <div ref={ref} className="mx-auto w-full max-w-[1280px]">
        <div className="relative border-2 border-[#090909] bg-[#090909] px-5 pb-0 pt-10 text-[#eceae3] md:px-12 md:pt-14">
          <Ticks />
          <div className="grid gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-16">
            <div>
              <h2 id="hr-send" className="font-pixel text-[clamp(2.4rem,4.6vw,4.5rem)] normal-case leading-[0.9] tracking-[-0.07em] text-balance">The same steps the SDK sends.</h2>
              <p className="mt-6 max-w-[38ch] text-base leading-7 text-[#eceae3]/75 md:text-lg md:leading-8">
                One row per step, as JSON, JSON lines or CSV with these names as headers. {LIMITS} per file. Leave out prompts and answers.
              </p>
            </div>
            <ul className="grid grid-cols-1 gap-3 self-end sm:grid-cols-2" onMouseLeave={() => setHeld(false)}>
              {FIELD_GROUPS.map((g, i) => (
                <li key={g.name}>
                  <button
                    type="button"
                    onClick={() => pick(i)}
                    onMouseEnter={() => pick(i)}
                    onFocus={() => pick(i)}
                    aria-pressed={on === i}
                    className={`flex h-full w-full flex-col border-2 p-4 text-left transition-colors duration-300 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f4d44d] ${on === i ? "border-[#f4d44d]" : "border-[#eceae3]/25 text-[#eceae3]/60 hover:border-[#eceae3]/60"}`}
                  >
                    <span className={LABEL}>{g.name}</span>
                    <span className="mt-1 text-[14px] leading-5">{g.note}</span>
                    <span className="mt-3 font-mono text-[12px] leading-5 text-[#eceae3]/60">{g.fields.join(" · ")}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>

          {/* The example file hangs out of the panel's bottom edge. */}
          <div className="relative -mb-16 mt-12 translate-y-0 md:-mb-24 md:ml-[8%] md:mr-[-3%]">
            <div className="border-2 border-[#090909] bg-[#090909] shadow-[10px_10px_0_0_#f4d44d] outline outline-1 outline-[#eceae3]/25">
              <div className="flex items-center justify-between gap-3 border-b border-[#eceae3]/20 px-4 py-2">
                <span className={`text-[#eceae3]/55 ${LABEL}`}>steps.json</span>
                <CopyButton text={EXAMPLE_SPANS_JSON} className="-my-2 min-h-11 px-2 text-[#eceae3] hover:text-[#f4d44d] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f4d44d]" />
              </div>
              {/* One step per column on wide screens: the first object and its closing brace, then the second. */}
              <pre className="grid max-h-[22rem] overflow-auto py-4 font-mono text-[12px] leading-[1.35rem] md:max-h-none md:grid-cols-2 md:text-[13px]" aria-label="An example upload with two steps of one run">
                {[LINES.slice(0, SPLIT), LINES.slice(SPLIT)].map((part, k) => (
                  <code key={k} className="block">
                    {part.map((line, j) => {
                      const i = k ? SPLIT + j : j;
                      const hit = MARKED[on].has(i);
                      return (
                        <span key={i} className={`block border-l-2 px-4 transition-colors duration-300 ${hit ? "border-[#f4d44d] text-[#eceae3]" : "border-transparent text-[#eceae3]/35"}`}>
                          {line || " "}
                        </span>
                      );
                    })}
                  </code>
                ))}
              </pre>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
