"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowRight } from "lucide-react";
import type { Answer } from "@/lib/answers";
import { BODY, LABEL, primary } from "@/components/marketing/home/ui";
import { answerFormats } from "./answer-data";

const ring = "focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-[#f4d44d]";

/** Every question as a button; the short answer for the chosen one opens beside it, with a way into the full page. */
export function AnswerPicker({ items }: { items: readonly Answer[] }) {
  const [at, setAt] = useState(0);
  const a = items[at];
  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:gap-12">
      <ul className="grid content-start gap-3" aria-label="Questions">
        {items.map((q, i) => (
          <li key={q.slug}>
            <button
              type="button"
              aria-pressed={i === at}
              onClick={() => setAt(i)}
              className={`flex min-h-14 w-full items-start gap-4 border-2 border-[#eceae3] px-4 py-3 text-left text-[15px] leading-6 transition-colors md:text-base ${i === at ? "bg-[#eceae3] text-[#090909]" : "hover:bg-[#eceae3] hover:text-[#090909]"} ${ring}`}
            >
              <span className={`mt-1 shrink-0 ${LABEL}`}>{String(i + 1).padStart(2, "0")}</span>
              <span>{q.question}</span>
            </button>
          </li>
        ))}
      </ul>
      <div className="lg:sticky lg:top-24 lg:self-start">
        <div className="border-2 border-[#eceae3] bg-[#f4d44d] p-6 text-[#090909] shadow-[8px_8px_0_0_#eceae3] md:p-8" aria-live="polite">
          <p className={`${LABEL} opacity-70`}>Short answer</p>
          <h3 className="mt-3 font-mono text-xs font-medium uppercase leading-5 tracking-[0.1em]">{a.question}</h3>
          <p className={`mt-5 ${BODY}`}>{a.answer}</p>
          <p className={`mt-6 ${LABEL} opacity-70`}>Full page has: {answerFormats(a).join(" · ")}</p>
        </div>
        <div className="mt-8">
          <Link href={`/answers/${a.slug}`} className={primary("ink")}>
            Open the full answer
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </div>
      </div>
    </div>
  );
}
