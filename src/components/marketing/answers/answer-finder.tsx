"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowRight } from "lucide-react";
import type { Answer } from "@/lib/answers";
import { BODY, H2, LABEL } from "@/components/marketing/home/ui";
import { answersByTopic, preview } from "./topics";

const ring = "focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-4 focus-visible:outline-[#f4d44d]";

/** Pick what is on your mind; the questions for that worry open beside the picker. Every list stays in the page so each answer is a plain link. */
export function AnswerFinder({ list }: { list: readonly Answer[] }) {
  const groups = answersByTopic(list);
  const [open, setOpen] = useState(groups[0].id);

  return (
    <section className="bg-[#090909] px-5 pb-16 pt-14 text-[#eceae3] md:px-10 md:pb-24 md:pt-20" aria-labelledby="finder-title">
      <div className="mx-auto max-w-[1280px]">
        <p className={`${LABEL} text-[#eceae3]/60`}>Find yours</p>
        <h2 id="finder-title" className={`${H2} mt-6 max-w-4xl`}>What is on your mind?</h2>
        <div className="mt-10 grid grid-cols-[minmax(0,1fr)] gap-8 md:mt-14 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-12">
          <div role="tablist" aria-label="Topics" className="flex flex-col gap-4">
            {groups.map((g, i) => {
              const on = g.id === open;
              return (
                <button
                  key={g.id}
                  type="button"
                  role="tab"
                  id={`tab-${g.id}`}
                  aria-selected={on}
                  aria-controls={`panel-${g.id}`}
                  onClick={() => setOpen(g.id)}
                  className={`flex items-center gap-5 border-2 border-[#eceae3] p-5 text-left shadow-[6px_6px_0_0_#eceae3] transition-colors duration-200 md:p-6 ${ring} ${on ? "bg-[#eceae3] text-[#090909]" : "bg-[#090909] text-[#eceae3] hover:bg-[#eceae3] hover:text-[#090909]"}`}
                >
                  <span className={`flex size-12 shrink-0 items-center justify-center font-pixel text-2xl ${on ? "bg-[#f4d44d] text-[#090909]" : "border-2 border-current"}`}>{g.items.length}</span>
                  <span className="min-w-0">
                    <span className="block font-pixel text-2xl leading-none tracking-[-0.04em] md:text-3xl">{g.name}</span>
                    <span className="mt-2 block text-sm leading-6 opacity-70">{g.blurb}</span>
                  </span>
                  <span className="sr-only">{i + 1} of {groups.length}</span>
                </button>
              );
            })}
          </div>
          <div>
            {groups.map((g) => (
              <ul
                key={g.id}
                role="tabpanel"
                id={`panel-${g.id}`}
                aria-labelledby={`tab-${g.id}`}
                hidden={g.id !== open}
                className="border-2 border-[#eceae3] shadow-[6px_6px_0_0_#eceae3]"
              >
                {g.items.map((a) => (
                  <li key={a.slug} className="border-b-2 border-[#eceae3] last:border-b-0">
                    <Link href={`/answers/${a.slug}`} className={`group flex h-full items-start gap-5 bg-[#090909] p-5 text-[#eceae3] transition-colors duration-200 hover:bg-[#eceae3] hover:text-[#090909] md:p-7 ${ring}`}>
                      <span className="min-w-0 flex-1">
                        <span className="block font-pixel text-xl leading-[1.05] tracking-[-0.03em] md:text-[1.7rem]">{a.question}</span>
                        <span className={`${BODY} mt-3 block text-base opacity-75 md:text-base`}>{preview(a.answer)}</span>
                        <span className={`${LABEL} mt-4 block opacity-60`}>{a.link.label}</span>
                      </span>
                      <ArrowRight className="mt-1 size-5 shrink-0" aria-hidden="true" />
                    </Link>
                  </li>
                ))}
              </ul>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
