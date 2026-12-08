"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, Check, Copy } from "lucide-react";
import { ManualCopy, useCopy } from "../copy-prompt";
import { H2, LABEL, primary } from "../ui";
import { GROUPS, START } from "./stack-data";
import { HEAD } from "./stack-art";

// Take 3 · Code first. A big editor card with the real install and init lines, in TypeScript or
// Python, sits on a yellow hard shadow; beside it a quiet ruled list says what each integration
// records, one plain row per tool, each opening its setup page.

/** The integrations listed beside the code, by name; the rest are one link away. */
const PICK = ["OpenAI", "Anthropic", "LangGraph", "Vercel AI SDK", "CrewAI", "OpenTelemetry"];
const TOOLS = PICK.map((name) => GROUPS.flatMap((g) => g.tools).find((t) => t.name === name)!);

const FILE = { TypeScript: "terminal, then agent.ts", Python: "terminal, then agent.py" } as const;
const NOTE = {
  TypeScript: ["// Once, at startup. From here on, every", "// OpenAI and Anthropic call is traced."],
  Python: ["# Once, at startup. From here on, every", "# OpenAI and Anthropic call is traced."],
} as const;

/** `captures` maps a setup page to the first things its integration records. */
export function StackV3({ captures }: { captures: Record<string, string> }) {
  const [lang, setLang] = useState<(typeof START)[number]["lang"]>("TypeScript");
  const { done, manual, copy, closeManual } = useCopy();
  const start = START.find((s) => s.lang === lang)!;
  const lines = [`$ ${start.install}`, "", ...NOTE[lang], ...start.code.split("\n")];

  return (
    <section id="works-with" className="px-5 py-24 md:px-10 md:py-32" aria-labelledby="stack-v3-title">
      <div className="mx-auto w-full max-w-[1280px]">
        <h2 id="stack-v3-title" className={`${H2} max-w-[14ch]`}>{HEAD}</h2>
        <p className="mt-6 max-w-[48ch] text-lg leading-8 text-black/75">Install the SDK, call init once, and run your agent. These are the only lines you add.</p>

        <div className="mt-14 grid items-center gap-14 md:mt-20 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-16">
          <div className="relative border-2 border-[#090909] bg-[#eceae3] shadow-[14px_14px_0_0_#f4d44d]">
            <div className="flex items-stretch border-b-2 border-[#090909]">
              {START.map((s) => (
                <button
                  key={s.lang}
                  type="button"
                  aria-pressed={s.lang === lang}
                  onClick={() => setLang(s.lang)}
                  className={`min-h-14 border-r-2 border-[#090909] px-5 font-mono text-[12px] uppercase tracking-[0.14em] focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-[#090909] ${s.lang === lang ? "bg-[#090909] text-[#eceae3]" : "text-black/60 hover:bg-[#090909]/5 hover:text-black"}`}
                >
                  {s.lang}
                </button>
              ))}
              <span className="ml-auto hidden items-center px-5 font-mono text-[12px] text-black/55 sm:flex">{FILE[lang]}</span>
              <button type="button" onClick={() => copy("v3", `${start.install}\n\n${start.code}`)} aria-label={`Copy the ${lang} setup`} className="grid w-14 shrink-0 place-items-center border-l-2 border-[#090909] hover:bg-[#090909] hover:text-[#eceae3] focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-[#090909] max-sm:ml-auto">
                {done === "v3" ? <Check className="size-5" aria-hidden="true" /> : <Copy className="size-5" aria-hidden="true" />}
              </button>
            </div>
            <pre className="overflow-x-auto py-6 font-mono text-[13px] leading-8 sm:text-[15px] md:py-10 md:text-[19px] md:leading-[2.6rem]">
              <code className="grid">
                {lines.map((l, i) => (
                  <span key={i} className="grid grid-cols-[2.5rem_1fr] md:grid-cols-[4rem_1fr]">
                    <span aria-hidden="true" className="select-none pr-3 text-right text-black/30 md:pr-5">{i + 1}</span>
                    <span className={l.startsWith("$") || l.startsWith("//") || l.startsWith("#") ? "text-black/55" : ""}>{l || " "}</span>
                  </span>
                ))}
              </code>
            </pre>
            {manual === "v3" && <ManualCopy text={`${start.install}\n\n${start.code}`} onClose={closeManual} className="right-0 top-16" />}
            <span className="sr-only" role="status">{done === "v3" ? "Code copied" : ""}</span>
          </div>

          <div>
            <p className={`${LABEL} flex justify-between border-b-2 border-[#090909] pb-3 text-black/60`}>
              <span>Works with</span>
              <span>What it records</span>
            </p>
            <ul>
              {TOOLS.map((t) => (
                <li key={t.name} className="border-b border-[#090909]/20">
                  <Link href={t.href} className="group grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 py-3.5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#090909]">
                    <span className="min-w-0">
                      <span className="block text-lg font-medium leading-6">{t.name}</span>
                      <span className="mt-0.5 block text-[14px] leading-5 text-black/60">{captures[t.href]}</span>
                    </span>
                    <ArrowRight aria-hidden="true" className="size-4 transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] group-hover:translate-x-1" />
                  </Link>
                </li>
              ))}
            </ul>
            <Link href="/integrations" className={`${primary("cream")} mt-8`}>
              See all integrations <ArrowRight aria-hidden="true" className="size-4" />
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
