"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, Check, Copy } from "lucide-react";
import { ManualCopy, useCopy } from "../copy-prompt";
import { LANG_LABEL, STACKS, langsOf, type Lang } from "../stacks";
import { H2 } from "../ui";
import { Corners, DASHES, EASE } from "./broke-simple";
import { HEAD, LINE, Sprite, type ArtName } from "./stack-art";

// Take 1 · Pick your tool, see the trace. A night panel holds the heading and a row of tools.
// Picking one swaps the code that turns tracing on for it, and moves yellow frames onto the rows
// of the real trace where that tool's calls land. The trace hangs out of the panel's bottom edge.

const SRC = "/images/product-screens/trace-tree-2.webp";
const ALT = "The step tree of an order-status run: the agent run, two model calls, two tool calls and the step that failed.";

/** Rows of the trace picture, in percent of its height. */
const ROW = {
  run: { top: 33, height: 11 },
  mini: { top: 46, height: 12.5 },
  customer: { top: 59.5, height: 10.5 },
  lookup: { top: 71.5, height: 14 },
  big: { top: 86, height: 13.5 },
  all: { top: 33, height: 66 },
  children: { top: 46.5, height: 52.5 },
};

/** For each tool: its icon, the rows its calls fill, and the caption under the picture. */
const LANDS: Record<string, { art: ArtName; rows: (keyof typeof ROW)[]; says: string }> = {
  openai: { art: "model", rows: ["mini", "big"], says: "Each OpenAI call is a model step, with its tokens, cost and time." },
  anthropic: { art: "messages", rows: ["mini", "big"], says: "Each messages call lands as a model step in the same place." },
  langgraph: { art: "graph", rows: ["all"], says: "The graph run becomes the tree: nodes, tools and model calls keep their parent." },
  vercel: { art: "triangle", rows: ["children"], says: "Model calls go through the middleware; wrapped tools appear as steps beside them." },
  otel: { art: "spans", rows: ["all"], says: "Your own spans arrive as the same tree, parent and child kept." },
};

export function StackV1() {
  const [id, setId] = useState(STACKS[0].id);
  const [want, setWant] = useState<Lang>("ts");
  const { done, manual, copy, closeManual } = useCopy();
  const stack = STACKS.find((s) => s.id === id)!;
  const langs = langsOf(stack);
  const lang = langs.includes(want) ? want : langs[0];
  const code = stack.code[lang]!;
  const land = LANDS[id];

  return (
    <section id="works-with" className="px-5 pb-40 pt-24 md:px-10 md:pb-52 md:pt-32" aria-labelledby="stack-v1-title">
      <div className="relative mx-auto w-full max-w-[1360px] bg-[#090909] px-5 pt-14 text-[#eceae3] sm:px-8 md:px-16 md:pt-24">
        <span aria-hidden="true" className="absolute inset-0" style={DASHES} />
        <Corners />
        <div className="relative grid items-end gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-8">
          <h2 id="stack-v1-title" className={H2}>{HEAD}</h2>
          <p className="max-w-[44ch] text-lg leading-8 text-[#eceae3]/80 lg:pb-2">{LINE}</p>
        </div>

        <div role="tablist" aria-label="Pick your tool" className="relative mt-12 grid grid-cols-2 border-y-2 border-[#eceae3]/20 sm:grid-cols-3 md:mt-16 lg:grid-cols-5">
          {STACKS.map((s) => {
            const on = s.id === id;
            return (
              <button
                key={s.id}
                type="button"
                role="tab"
                aria-selected={on}
                onClick={() => setId(s.id)}
                className={`group relative flex min-h-16 items-center gap-3 px-3 text-left text-[15px] transition-colors duration-200 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#f4d44d] md:px-4 md:text-base ${on ? "bg-[#eceae3]/[0.08] text-[#eceae3]" : "text-[#eceae3]/60 hover:bg-[#eceae3]/[0.04] hover:text-[#eceae3]"}`}
              >
                <Sprite name={LANDS[s.id].art} tone="night" className={`size-7 transition-opacity duration-200 ${on ? "" : "opacity-60 group-hover:opacity-100"}`} />
                <span className="whitespace-nowrap">{s.name}</span>
                <span aria-hidden="true" className={`absolute inset-x-0 -bottom-0.5 h-1 bg-[#f4d44d] transition-transform duration-300 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none ${on ? "scale-x-100" : "scale-x-0"}`} />
              </button>
            );
          })}
        </div>

        <div className="relative mt-10 grid gap-10 md:mt-14 lg:grid-cols-[minmax(0,4.5fr)_minmax(0,7.5fr)] lg:gap-12">
          <div role="tabpanel" aria-label={stack.name} className="min-w-0">
            <div className="relative bg-[#eceae3] text-[#090909]">
              <div className="flex items-center border-b-2 border-[#090909]">
                {langs.map((l) => (
                  <button key={l} type="button" aria-pressed={l === lang} onClick={() => setWant(l)} className={`min-h-11 px-4 font-mono text-[11px] uppercase tracking-[0.14em] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#090909] ${l === lang ? "bg-[#090909] text-[#eceae3]" : "text-black/60 hover:text-black"}`}>
                    {LANG_LABEL[l]}
                  </button>
                ))}
                <button type="button" onClick={() => copy("v1", code)} aria-label={`Copy the ${stack.name} code`} className="ml-auto grid size-11 shrink-0 place-items-center border-l-2 border-[#090909] hover:bg-[#090909] hover:text-[#eceae3] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#090909]">
                  {done === "v1" ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
                </button>
              </div>
              <pre className="min-h-[10.5rem] overflow-x-auto p-5 font-mono text-[12px] leading-6 md:p-6 md:text-[13px]"><code>{code}</code></pre>
              {manual === "v1" && <ManualCopy text={code} onClose={closeManual} className="right-0 top-12" />}
              <span className="sr-only" role="status">{done === "v1" ? "Code copied" : ""}</span>
            </div>
            {/* Under the code on phones; on wide screens it sits on the paper below the panel. */}
            <div className="mt-6 lg:absolute lg:left-0 lg:top-full lg:mt-12 lg:w-[38%] lg:text-[#090909]">
              <p className="max-w-[40ch] text-[#eceae3]/80 lg:text-lg lg:leading-8 lg:text-black/75">{stack.gets}</p>
              <Link href={stack.href} className="mt-3 inline-flex min-h-11 items-center gap-2 text-[15px] underline decoration-current/40 underline-offset-4 hover:decoration-current focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current">
                Full {stack.name} setup <ArrowRight aria-hidden="true" className="size-4" />
              </Link>
            </div>
          </div>

          <figure className="relative min-w-0 lg:-mb-32">
            <div className="relative shadow-[10px_10px_0_0_#f4d44d]">
              <Image src={SRC} alt={ALT} width={1263} height={691} sizes="(min-width: 1024px) 700px, 100vw" className="block h-auto w-full" />
              <AnimatePresence initial={false}>
                {land.rows.map((r) => (
                  <motion.span
                    key={`${id}-${r}`}
                    aria-hidden="true"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.35, ease: EASE }}
                    className="absolute inset-x-1 border-2 border-[#f4d44d]"
                    style={{ top: `${ROW[r].top}%`, height: `${ROW[r].height}%` }}
                  />
                ))}
              </AnimatePresence>
            </div>
            <figcaption className="mt-6 flex items-start gap-3 text-[15px] text-[#eceae3]/80 lg:absolute lg:left-0 lg:top-full lg:mt-10 lg:text-[#090909]/75">
              <span aria-hidden="true" className="mt-1.5 size-3 shrink-0 border-2 border-[#f4d44d] lg:border-[#090909] lg:bg-[#f4d44d]" />
              {land.says}
            </figcaption>
          </figure>
        </div>
        <div className="h-14 lg:h-0" />
      </div>
    </section>
  );
}
