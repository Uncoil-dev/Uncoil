"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { ManualCopy, useCopy } from "./copy-prompt";
import { MoreLinks } from "./more-links";
import { LANG_LABEL, STACKS, langsOf, type Lang } from "./stacks";
import { BODY, H2, LABEL } from "./ui";

/**
 * "Does it work with my stack?": pick a stack on the left, and the right side shows the code that
 * turns tracing on for it, what a run then records, and the page with the full setup.
 */
export function StackPicker() {
  const [id, setId] = useState(STACKS[0].id);
  const [want, setWant] = useState<Lang>("ts");
  const { done, manual, copy, closeManual } = useCopy();
  const stack = STACKS.find((s) => s.id === id)!;
  const langs = langsOf(stack);
  // The visitor's language is kept across stacks, and falls back when a stack has no code in it.
  const lang = langs.includes(want) ? want : langs[0];
  const code = stack.code[lang]!;
  return (
    <div className={`mx-auto grid max-w-[1360px] gap-8 px-5 py-10 md:px-10 md:py-14 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-14`}>
      <div className="min-w-0">
        <h2 id="mix-tools-title" className={H2}>Does it work with my stack?</h2>
        <ul className="mt-8 border-t-2 border-[#eceae3]" aria-label="Pick your stack">
          {STACKS.map((s, i) => (
            <li key={s.id} className="border-b-2 border-[#eceae3]">
              <button type="button" aria-pressed={s.id === id} onClick={() => setId(s.id)} className={`group flex min-h-14 w-full items-center gap-4 px-3 text-left transition-colors duration-200 focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-[#f4d44d] ${s.id === id ? "bg-[#f4d44d] text-black" : "hover:bg-[#eceae3]/10"}`}>
                <span className={`w-6 shrink-0 tabular-nums ${LABEL} ${s.id === id ? "" : "text-[#eceae3]/55"}`}>{String(i + 1).padStart(2, "0")}</span>
                <span className="flex-1 font-pixel text-[clamp(1.5rem,2.4vw,2.1rem)] leading-none tracking-[-0.05em]">{s.name}</span>
                <span aria-hidden="true" className={`size-2.5 shrink-0 bg-current transition-opacity ${s.id === id ? "opacity-100" : "opacity-0 group-hover:opacity-40"}`} />
              </button>
            </li>
          ))}
        </ul>
      </div>
      <div className="min-w-0 lg:pt-3">
        <div className="relative border-2 border-[#eceae3] bg-[#090909]">
          <div className={`flex items-center border-b-2 border-[#eceae3] ${LABEL}`}>
            {langs.map((l) => (
              <button key={l} type="button" aria-pressed={l === lang} onClick={() => setWant(l)} className={`min-h-11 px-4 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#f4d44d] ${l === lang ? "bg-[#eceae3] text-black" : "text-[#eceae3]/60 hover:text-[#eceae3]"}`}>
                {LANG_LABEL[l]}
              </button>
            ))}
            <span className="ml-auto hidden px-4 text-[#eceae3]/65 sm:block">{stack.name}</span>
            <button type="button" onClick={() => copy("stack", code)} aria-label={`Copy the ${stack.name} code`} className="grid size-11 shrink-0 place-items-center border-l-2 border-[#eceae3] hover:bg-[#f4d44d] hover:text-black focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#f4d44d] max-sm:ml-auto">
              {done === "stack" ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
            </button>
          </div>
          {/* Five lines held for every stack, so a shorter snippet never moves the page. */}
          <pre className="min-h-[10.5rem] overflow-x-auto p-5 font-mono text-[12px] leading-6 text-[#eceae3]/90 md:text-[13px]"><code>{code}</code></pre>
          {manual === "stack" && <ManualCopy text={code} onClose={closeManual} className="right-0 top-12" />}
          <span className="sr-only" role="status">{done === "stack" ? "Code copied" : ""}</span>
        </div>
        <p className={`mt-6 min-h-[4.5rem] max-w-xl border-l-4 border-[#f4d44d] pl-4 text-[#eceae3]/85 ${BODY}`}>{stack.gets}</p>
        <MoreLinks links={[{ href: stack.href, label: `Full ${stack.name} setup` }, { href: "/integrations", label: "All integrations" }]} on="ink" className="mt-3" />
      </div>
    </div>
  );
}
