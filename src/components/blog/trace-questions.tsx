"use client";

import { useState } from "react";
import { Check } from "lucide-react";

export type TraceQuestion = { q: string; needs: string[]; use: string };

/** Which questions a set of logged fields can answer, and what each of the rest is missing. */
export function answerable(questions: readonly TraceQuestion[], on: ReadonlySet<string>) {
  return questions.map((x) => ({ ...x, missing: x.needs.filter((f) => !on.has(f)) }));
}

/**
 * Pick the fields a trace logs and watch which real questions it can answer. Starts from the
 * schema in the article's opening story, so the gaps are visible before any field is added.
 */
export function TraceQuestions({ title, intro, fields, start = [], questions }: { title: string; intro?: string; fields: string[]; start?: string[]; questions: TraceQuestion[] }) {
  const [on, setOn] = useState<Set<string>>(() => new Set(start));
  const rows = answerable(questions, on);
  const uses = [...new Set(questions.map((x) => x.use))];
  const done = rows.filter((r) => !r.missing.length).length;
  const toggle = (f: string) =>
    setOn((s) => {
      const n = new Set(s);
      if (n.has(f)) n.delete(f);
      else n.add(f);
      return n;
    });
  const reset = "min-h-10 border-2 px-3 font-mono text-[10px] uppercase tracking-[0.14em] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909]";

  return (
    <figure className="blog-wide not-prose my-14 border-2 border-[#090909] bg-[#eceae3] text-[#090909] shadow-[8px_8px_0_0_#090909]">
      <div className="flex flex-wrap items-end gap-x-6 gap-y-3 border-b-2 border-[#090909] px-4 py-4 md:px-6">
        <div className="min-w-0 flex-1">
          <p className="m-0 font-[family-name:var(--font-geist-pixel-square)] text-[1.6rem] leading-none tracking-[-0.05em]">{title}</p>
          {intro ? <p className="m-0 mt-2 max-w-[44rem] text-[14px] leading-relaxed text-[#090909]/75">{intro}</p> : null}
        </div>
        <p className="m-0 font-[family-name:var(--font-geist-pixel-square)] text-[2.4rem] leading-none tracking-[-0.06em] tabular-nums" aria-live="polite">
          {done}<span className="text-[#090909]/40">/{rows.length}</span>
          <span className="sr-only"> questions answerable</span>
        </p>
      </div>

      <div className="grid md:grid-cols-[minmax(0,15rem)_minmax(0,1fr)]">
        <div className="border-b-2 border-[#090909] p-4 md:border-b-0 md:border-r-2 md:p-5">
          <p className="m-0 font-mono text-[10px] uppercase tracking-[0.16em] text-[#090909]/55">Fields your spans log</p>
          <div role="group" aria-label="Fields your spans log" className="mt-3 flex flex-wrap gap-2">
            {fields.map((f) => {
              const pressed = on.has(f);
              return (
                <button
                  key={f}
                  type="button"
                  aria-pressed={pressed}
                  onClick={() => toggle(f)}
                  className={`min-h-9 border-2 border-[#090909] px-2.5 font-mono text-[12px] transition-[background-color,color,box-shadow,transform] duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] ${
                    pressed ? "-translate-x-px -translate-y-px bg-[#090909] text-[#eceae3] shadow-[3px_3px_0_0_#f4d44d]" : "bg-transparent text-[#090909]/65 hover:text-[#090909]"
                  }`}
                >
                  {f}
                </button>
              );
            })}
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" onClick={() => setOn(new Set(start))} className={`${reset} border-[#090909]/30 hover:border-[#090909]`}>Opening story</button>
            <button type="button" onClick={() => setOn(new Set(fields))} className={`${reset} border-[#090909] bg-[#f4d44d] hover:bg-[#090909] hover:text-[#eceae3]`}>This schema</button>
          </div>
        </div>

        <div className="p-4 md:p-5">
          {uses.map((u) => {
            const mine = rows.filter((r) => r.use === u);
            const ok = mine.filter((r) => !r.missing.length).length;
            return (
              <div key={u} className="mb-5 last:mb-0">
                <div className="flex items-center gap-3">
                  <p className="m-0 font-mono text-[10px] uppercase tracking-[0.16em]">{u}</p>
                  <span aria-hidden="true" className="flex flex-1 gap-[3px]">
                    {mine.map((r, i) => (
                      <span key={i} className={`h-2 flex-1 transition-colors duration-300 ${!r.missing.length ? "bg-[#090909]" : "bg-[#090909]/12"}`} />
                    ))}
                  </span>
                  <span className="font-mono text-[10px] tabular-nums text-[#090909]/55">{ok}/{mine.length}</span>
                </div>
                <ul className="m-0 mt-2 list-none p-0">
                  {mine.map((r) => {
                    const yes = !r.missing.length;
                    return (
                      <li key={r.q} className={`flex items-start gap-3 border-b border-[#090909]/15 py-2.5 transition-colors ${yes ? "" : "text-[#090909]/50"}`}>
                        <span aria-hidden="true" className={`mt-0.5 inline-flex size-4 shrink-0 items-center justify-center border-2 border-[#090909] transition-colors ${yes ? "bg-[#f4d44d]" : ""}`}>
                          {yes ? <Check className="size-3" strokeWidth={3} /> : null}
                        </span>
                        <span className="min-w-0 flex-1 text-[15px] leading-snug">
                          <span className="sr-only">{yes ? "Answerable: " : "Not answerable: "}</span>
                          {r.q}
                          {/* Always one line under the question, so answering it never changes the height. */}
                          <span className="mt-1 block font-mono text-[11px] text-[#090909]/60">{yes ? `uses ${r.needs.join(" + ")}` : `needs ${r.missing.join(" + ")}`}</span>
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </div>
      </div>
    </figure>
  );
}
