"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight } from "lucide-react";
import { Eyebrow, Icon } from "@/components/marketing/feature/feature-page";
import type { IconName } from "@/components/marketing/feature/feature-icons";
import { H2, LABEL } from "@/components/marketing/home/ui";
import { useCalm } from "@/components/marketing/home/use-calm";
import { Reveal } from "@/components/marketing/landing/reveal";
import { PathStrip } from "@/components/marketing/pricing/path-strip";

const WRAP = "mx-auto w-full max-w-[1360px] px-5 md:px-10";
const ring = "focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2";

/* ---------- Terminal: a first trace, typed out ---------- */

const script = [
  { text: "npm install @uncoil.dev/sdk", kind: "cmd" },
  { text: "added 1 package in 2s", kind: "dim" },
  { text: "node agent.js", kind: "cmd" },
  { text: "▸ run_9f3a  support-agent", kind: "out" },
  { text: "  LLM   chat            820 ms", kind: "out" },
  { text: "  TOOL  order.lookup    140 ms", kind: "out" },
  { text: "  TOOL  refund.issue    502 · 5000 ms   ← failed here", kind: "fail" },
  { text: "✓ trace sent → /runs/run_9f3a", kind: "out" },
] as const;

const tone = { cmd: "text-[#eceae3]", dim: "text-[#eceae3]/45", out: "text-[#eceae3]/80", fail: "text-[#f4d44d]" } as const;

/** What a first trace looks like from the terminal: two commands, then the run with its failed step marked. */
export function DocsTerminal() {
  const calm = useCalm();
  const [typed, setTyped] = useState<number>(script.length);
  const count = calm ? script.length : typed;

  useEffect(() => {
    if (calm) return;
    const id = window.setInterval(() => setTyped((c) => (c >= script.length + 4 ? 1 : c + 1)), 850);
    return () => window.clearInterval(id);
  }, [calm]);

  return (
    <div className="border-2 border-[#eceae3] font-mono text-[13px]" role="img" aria-label="A terminal: install the SDK, run the agent, and the run is sent with its failed step marked">
      <p className={`flex items-center justify-between border-b-2 border-[#eceae3] px-5 py-3 text-[#eceae3]/60 ${LABEL}`}>
        <span>Your terminal</span>
        <span>~/my-agent</span>
      </p>
      <ul className="min-h-[268px] space-y-2 px-5 py-5 leading-5 md:px-8 md:py-7" aria-hidden="true">
        {script.map((line, i) => (
          <li key={line.text} className={`whitespace-pre-wrap transition-opacity duration-300 motion-reduce:transition-none ${tone[line.kind]} ${i < count ? "opacity-100" : "opacity-0"}`}>
            {line.kind === "cmd" ? <span className="text-[#f4d44d]">$ </span> : null}
            {line.text}
          </li>
        ))}
      </ul>
      <p className="border-t-2 border-[#eceae3] px-5 py-3 font-sans text-[14px] text-[#eceae3]/70 md:px-8">Two commands. The run shows up in your dashboard with the step that failed marked in yellow.</p>
    </div>
  );
}

/* ---------- The path: install, instrument, inspect, improve ---------- */

type Step = { icon: IconName; title: string; body: string; links: readonly (readonly [label: string, slug: string])[] };

const STEPS: readonly Step[] = [
  { icon: "plug", title: "Install", body: "Add the SDK and your API key. One wrapper later you have a trace.", links: [["Quickstart", "quickstart"], ["TypeScript SDK", "typescript"], ["Python SDK", "python"]] },
  { icon: "code", title: "Instrument", body: "Wrap a run. Model calls, tool calls and retries are recorded with inputs, outputs, tokens and timing.", links: [["Tool calls", "tool-calls"], ["Integrations", "integrations"]] },
  { icon: "eye", title: "Inspect", body: "Open the run. See the whole path, what each step cost and the first place it went wrong.", links: [["Observability", "observability"], ["Costs", "costs"]] },
  { icon: "gate", title: "Improve", body: "Turn what you saw into evaluations, versioned prompts and release gates.", links: [["Evaluation", "evaluation"], ["Prompts", "prompts"], ["Release gates", "release-gates"]] },
];

/** Where to go after the first trace: four steps in order, each with the guides that cover it. The robot walks them. */
export function DocsJourney() {
  const [at, setAt] = useState(-1);
  return (
    <section className="bg-[#090909] pb-16 text-[#eceae3] md:pb-24" aria-labelledby="path">
      <div className={WRAP}>
        <Eyebrow on="ink">The path</Eyebrow>
        <h2 id="path" className={`mt-6 max-w-4xl ${H2}`}>
          Four steps, in this order.
        </h2>
        <PathStrip stops={[1 / 8, 3 / 8, 5 / 8, 7 / 8]} wait={2.6} onStop={setAt} plain className="mt-8 h-[84px] max-lg:hidden" />
        <Reveal>
          <ol className="grid border-l-2 border-t-2 border-[#eceae3] max-lg:mt-8 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map((s, i) => (
              <li key={s.title} className={`flex flex-col border-b-2 border-r-2 border-[#eceae3] p-6 transition-colors duration-500 md:p-7 lg:min-h-[22rem] ${i === at ? "bg-[#eceae3] text-[#090909]" : ""}`}>
                <span className="flex items-start justify-between gap-4">
                  <Icon name={s.icon} />
                  <span className={`opacity-60 ${LABEL}`}>Step {i + 1} of 4</span>
                </span>
                <h3 className="mt-8 font-pixel text-[1.9rem] leading-[0.95] tracking-[-0.05em]">{s.title}</h3>
                <p className="mt-3 text-[15px] leading-6 opacity-75">{s.body}</p>
                <ul className="mt-auto pt-6">
                  {s.links.map(([label, slug]) => (
                    <li key={slug}>
                      <Link href={`/docs/${slug}`} className={`group flex items-center justify-between gap-3 border-t border-current/30 py-2.5 hover:text-[#f4d44d] ${i === at ? "hover:text-[#090909] hover:underline" : ""} ${LABEL} ${ring} focus-visible:outline-[#f4d44d]`}>
                        {label}
                        <ArrowRight className="size-4 shrink-0 transition-transform group-hover:translate-x-1 motion-reduce:transition-none" aria-hidden="true" />
                      </Link>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        </Reveal>
      </div>
    </section>
  );
}
