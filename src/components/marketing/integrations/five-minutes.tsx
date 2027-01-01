"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useInView } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { CopyButton } from "@/components/marketing/company/copy-button";
import { BY_HAND } from "@/components/marketing/home/prompt";
import { DarkField } from "@/components/marketing/home/rounds/dark-field";
import { Shot } from "@/components/marketing/home/rounds/shot";
import { Corners } from "@/components/marketing/home/rounds/broke-simple";
import { useCalm } from "@/components/marketing/home/use-calm";

type Lang = (typeof BY_HAND)[number]["id"];

const RUN: Record<Lang, string> = { ts: "npx tsx agent.ts", py: "python agent.py" };

/** The four steps from nothing to a first trace. */
const STEPS = [
  { name: "Install", text: "Add the SDK and give it your project key." },
  { name: "Add one line", text: "Call init() once at startup. OpenAI and Anthropic calls are traced with no client wrapping." },
  { name: "Run your agent", text: "Run it the way you always do. To get one run per task, wrap your agent in trace_agent (Python) or traceAgent (TypeScript)." },
  { name: "See the trace", text: "Each model call shows up with its tokens, cost and any error. With the wrapper they sit together in one run under its own name." },
] as const;

function Code({ text, label }: { text: string; label: string }) {
  return (
    <div className="border-2 border-[#eceae3]/25 bg-[#0c0c0b]">
      <div className="flex items-center justify-between border-b border-[#eceae3]/15 py-1 pl-4 pr-2 font-mono text-[10px] uppercase tracking-[0.14em] text-[#eceae3]/60">
        <span>{label}</span>
        <CopyButton text={text} className="min-h-10 px-2 text-[#f4d44d] hover:text-[#eceae3] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f4d44d]" />
      </div>
      <pre className="overflow-x-auto p-5 font-mono text-[13px] leading-6 md:p-6"><code>{text}</code></pre>
    </div>
  );
}

/**
 * How fast is setup? A dark band with the four steps down the left on a rail. When the band
 * scrolls into view the steps light up one after another, once, and hold on the last; the panel on
 * the right shows what each step looks like: the command, the line of code, the real trace list.
 */
export function FiveMinutes() {
  const calm = useCalm();
  const ref = useRef<HTMLElement>(null);
  const seen = useInView(ref, { once: true, margin: "-25% 0px" });
  const [step, setOn] = useState(0);
  const [held, setHeld] = useState(false);
  // Reduced motion skips the walk-through and shows the last step, the trace, at once.
  const on = calm && !held ? STEPS.length - 1 : step;
  const [lang, setLang] = useState<Lang>("py");
  const m = BY_HAND.find((b) => b.id === lang)!;

  useEffect(() => {
    if (!seen || held || calm || step >= STEPS.length - 1) return;
    const t = setTimeout(() => setOn((i) => i + 1), 1700);
    return () => clearTimeout(t);
  }, [seen, held, calm, step]);

  const pick = (i: number) => {
    setOn(i);
    setHeld(true);
  };

  const views = [
    <Code key="install" label="Terminal" text={m.shell} />,
    <Code key="line" label={lang === "py" ? "agent.py" : "agent.ts"} text={m.code} />,
    <Code key="run" label="Terminal" text={RUN[lang]} />,
    <Shot
      key="trace"
      src="/images/product-screens/tracing-4.webp"
      w={2000}
      h={985}
      crop={{ x: 0, y: 0, w: 1120, h: 620 }}
      mark={{ x: 10, y: 244, w: 302, h: 172 }}
      alt="Uncoil's Tracing page: each agent listed by name with how many runs it has, over the run count, error rate, cost and tokens."
    />,
  ];

  return (
    <section ref={ref} className="relative bg-[#090909] px-5 py-12 text-[#eceae3] md:px-10 md:py-16" aria-labelledby="five-title">
      <DarkField />
      <Corners />
      <div className="relative mx-auto w-full max-w-[1280px]">
        <div className="flex flex-wrap items-end justify-between gap-x-12 gap-y-5">
          <h2 id="five-title" className="font-pixel text-[clamp(2.4rem,4.2vw,4.25rem)] leading-[0.9] tracking-[-0.07em] text-balance">
            Five minutes.
            <span className="mt-1 block text-[#eceae3]/40">Four steps to a first trace.</span>
          </h2>
          <div role="group" aria-label="Language" className="flex border-2 border-[#eceae3]/30">
            {BY_HAND.map((b) => (
              <button
                key={b.id}
                type="button"
                aria-pressed={lang === b.id}
                onClick={() => setLang(b.id)}
                className={`min-h-11 px-4 font-mono text-[11px] uppercase tracking-[0.14em] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#f4d44d] ${lang === b.id ? "bg-[#eceae3] text-[#090909]" : "text-[#eceae3]/60 hover:text-[#eceae3]"}`}
              >
                {b.label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-10 grid grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-14">
          {/* The rail: it fills in yellow down to the lit step. */}
          <ol className="relative grid content-start gap-2">
            <span aria-hidden="true" className="absolute bottom-6 left-[13px] top-6 w-0.5 bg-[#eceae3]/15" />
            <span
              aria-hidden="true"
              className="absolute left-[13px] top-6 w-0.5 bg-[#f4d44d] transition-[height] duration-700 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none"
              style={{ height: `calc(${(on / (STEPS.length - 1)) * 100}% - ${(on / (STEPS.length - 1)) * 48}px)` }}
            />
            {STEPS.map((s, i) => (
              <li key={s.name}>
                <button
                  type="button"
                  aria-pressed={on === i}
                  onClick={() => pick(i)}
                  className={`relative grid w-full grid-cols-[28px_minmax(0,1fr)] gap-4 p-2 py-3 text-left transition-colors duration-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f4d44d] ${on === i ? "bg-[#eceae3] text-[#090909]" : i < on ? "" : "text-[#eceae3]/55 hover:text-[#eceae3]"}`}
                >
                  <span aria-hidden="true" className={`relative z-10 mt-0.5 grid size-7 place-items-center border-2 font-mono text-[11px] ${i <= on ? "border-[#f4d44d] bg-[#f4d44d] text-[#090909]" : "border-[#eceae3]/30 bg-[#090909]"}`}>{i + 1}</span>
                  <span>
                    <span className="block font-pixel text-[clamp(1.4rem,1.9vw,1.8rem)] leading-[0.95] tracking-[-0.05em]">{s.name}</span>
                    <span className={`mt-2 block text-[15px] leading-6 ${on === i ? "text-black/70" : "text-[#eceae3]/60"}`}>{s.text}</span>
                  </span>
                </button>
              </li>
            ))}
            <li className="mt-4 pl-11">
              <Link href="/docs/quickstart" className="inline-flex min-h-11 items-center gap-2 text-[15px] underline underline-offset-4 hover:text-[#f4d44d] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#eceae3]">
                Full quickstart <ArrowRight aria-hidden="true" className="size-4" />
              </Link>
            </li>
          </ol>

          {/* Every view sits in the same cell, so the band keeps one height whichever step is lit. */}
          <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] items-center">
            {views.map((v, i) => (
              <div key={i} aria-hidden={i !== on} className={`[grid-area:1/1] transition-opacity duration-300 motion-reduce:transition-none ${i === on ? "" : "invisible opacity-0"} ${i === 3 ? "shadow-[10px_10px_0_0_#f4d44d]" : ""}`}>
                {v}
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
