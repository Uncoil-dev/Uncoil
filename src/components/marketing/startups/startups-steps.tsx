"use client";

import { useEffect, useRef, useState } from "react";
import { useInView } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { DarkField } from "@/components/marketing/home/rounds/dark-field";
import { LABEL, primary } from "@/components/marketing/home/ui";
import { useCalm } from "@/components/marketing/home/use-calm";
import { APPLY_EMAIL, APPLY_FIELDS, APPLY_HREF, APPLY_SUBJECT, STEPS } from "./startups-data";

/**
 * How do I get it? A full-width dark band: the three steps as one diagram joined by arrows, who
 * acts over each, and the email you send under it. The steps light up one after another once, as
 * the band comes into view, and the last stays lit.
 */
export function StartupsSteps() {
  const calm = useCalm();
  const ref = useRef<HTMLOListElement>(null);
  const seen = useInView(ref, { once: true, amount: 0.6 });
  const [lit, setLit] = useState(-1);

  useEffect(() => {
    if (!seen || calm) return;
    const ts = STEPS.map((_, i) => setTimeout(() => setLit(i), 300 + i * 700));
    return () => ts.forEach(clearTimeout);
  }, [seen, calm]);
  const on = calm ? STEPS.length - 1 : lit;

  return (
    <section className="relative isolate bg-[#090909] px-5 py-14 text-[#eceae3] md:px-10 md:py-20" aria-labelledby="st-steps">
      <DarkField />
      <div className="relative mx-auto w-full max-w-[1280px]">
        <div className="grid gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:items-end">
          <h2 id="st-steps" className="font-pixel text-[clamp(2.4rem,4.2vw,4.25rem)] leading-[0.9] tracking-[-0.07em] text-balance">
            One email.
            <span className="mt-1 block text-[#eceae3]/40">A code in two days.</span>
          </h2>
          <p className="max-w-[40ch] text-lg leading-8 text-[#eceae3]/80 lg:pb-2">No form and no call. Write to us, a person checks it, and the discount lands on your account.</p>
        </div>

        <div aria-hidden="true" className="mb-3 mt-10 hidden grid-cols-3 gap-10 font-mono text-[12px] uppercase tracking-[0.14em] md:grid">
          <span className="border-x-2 border-t-2 border-[#f4d44d] px-3 pt-2 text-[#f4d44d]">You</span>
          <span className="col-span-2 border-x-2 border-t-2 border-[#eceae3]/30 px-3 pt-2 text-[#eceae3]/60">Us</span>
        </div>
        <ol ref={ref} className="mt-10 grid gap-3 md:mt-0 md:grid-cols-3 md:gap-10">
          {STEPS.map(([title, body], i) => (
            <li key={title} className="relative">
              <div className={`flex h-full flex-col border-2 p-5 transition-colors duration-500 md:min-h-40 ${on >= i ? (on === i ? "border-[#eceae3] bg-[#eceae3] text-[#090909]" : "border-[#eceae3]") : "border-[#eceae3]/30"}`}>
                <span className="flex items-start justify-between gap-3">
                  <h3 className="font-pixel text-[clamp(1.5rem,2.1vw,2rem)] leading-[0.95] tracking-[-0.05em]">{title}</h3>
                  <span aria-hidden="true" className={`mt-1 size-2.5 shrink-0 ${on === i ? "bg-[#f4d44d] outline-2 outline-solid outline-[#090909]" : on > i ? "bg-[#eceae3]" : "bg-[#eceae3]/30"}`} />
                </span>
                <p className={`mt-auto pt-5 text-[15px] leading-6 ${on === i ? "text-black/70" : "text-[#eceae3]/65"}`}>{body}</p>
              </div>
              {i < STEPS.length - 1 && (
                <svg aria-hidden="true" viewBox="0 0 40 12" className="absolute -right-10 top-1/2 hidden w-10 -translate-y-1/2 md:block">
                  <path d="M2 6 H34 M28 1 L35 6 L28 11" fill="none" stroke="#eceae3" strokeOpacity={on > i ? 0.9 : 0.35} strokeWidth="1.5" />
                </svg>
              )}
            </li>
          ))}
        </ol>

        <div className="mt-10 grid gap-8 border-t-2 border-[#eceae3]/15 pt-8 lg:grid-cols-[minmax(0,8fr)_minmax(0,4fr)] lg:items-center lg:gap-12">
          <figure className="border-2 border-[#090909] bg-[#eceae3] text-[#090909] shadow-[8px_8px_0_0_#f4d44d]" aria-label="The email you send">
            <p className={`flex flex-wrap gap-x-4 gap-y-1 border-b-2 border-[#090909] px-5 py-3 ${LABEL}`}>
              <span className="opacity-55">To</span>{APPLY_EMAIL}<span className="opacity-55">Subject</span>{APPLY_SUBJECT}
            </p>
            <ul className="grid gap-x-8 gap-y-3 p-5 font-mono text-[13px] leading-6 md:grid-cols-2">
              {APPLY_FIELDS.map((f) => (
                <li key={f}>
                  <span className="opacity-80">{f}</span>
                  <span className="mt-2 block h-px bg-[#090909]/25" aria-hidden="true" />
                </li>
              ))}
            </ul>
          </figure>
          <div>
            <p className="max-w-[30ch] text-[16px] leading-7 text-[#eceae3]/70">The button opens your mail app with these four lines filled in.</p>
            <a href={APPLY_HREF} className={`mt-5 w-full sm:w-auto ${primary("ink")}`}>
              Apply by email <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}
