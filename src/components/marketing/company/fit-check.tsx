"use client";

import { appHref } from "@/lib/app-links";
import { useState } from "react";
import { HeaderAction } from "./blocks";

const questions = [
  "An agent of yours produced a wrong or costly result.",
  "You can describe the failure in a sentence or two.",
  "You can share sanitized staging traces or logs.",
  "Someone owns the decision about what to change.",
] as const;

/** Four checkboxes decide whether the fit call is worth booking. Deterministic, nothing is sent. */
export function FitCheck({ href }: { href: string }) {
  const [on, setOn] = useState<boolean[]>(questions.map(() => false));
  const score = on.filter(Boolean).length;
  const verdict = score === 4 ? "Strong fit. Book the call." : score >= 2 ? "Probably a fit. Bring what you have." : "Not yet. Start with the demo or the docs.";
  return (
    <div className="border-2 border-[#090909] bg-[#090909] text-[#eceae3] shadow-[8px_8px_0_0_#090909]">
      <ul>
        {questions.map((q, i) => (
          <li key={q} className="border-b-2 border-[#eceae3]/25">
            <label className="flex min-h-16 cursor-pointer items-center gap-4 p-5 transition-colors duration-200 hover:bg-[#eceae3] hover:text-[#090909]">
              <input
                type="checkbox"
                checked={on[i]}
                onChange={() => setOn((s) => s.map((v, k) => (k === i ? !v : v)))}
                className="size-5 shrink-0 accent-[#f4d44d]"
              />
              <span className="text-[15px] leading-6">{q}</span>
            </label>
          </li>
        ))}
      </ul>
      <div className="flex flex-col gap-5 p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex gap-1.5" aria-hidden="true">
            {questions.map((q, i) => (
              <span key={q} className={`h-3 w-10 transition-colors duration-200 ${i < score ? "bg-[#f4d44d]" : "bg-[#eceae3]/20"}`} />
            ))}
          </div>
          <p role="status" className="mt-3 font-pixel text-2xl leading-none tracking-[-0.05em]">
            <span className="text-[#f4d44d]">{score}/4</span> {verdict}
          </p>
        </div>
        <HeaderAction href={score >= 2 ? href : appHref("/demo/project")}>{score >= 2 ? "Book the fit call" : "Open the demo"}</HeaderAction>
      </div>
    </div>
  );
}
