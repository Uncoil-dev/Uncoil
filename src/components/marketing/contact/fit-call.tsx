"use client";

import { useState } from "react";
import { motion } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { appHref } from "@/lib/app-links";
import { DarkField } from "@/components/marketing/home/rounds/dark-field";
import { Corners } from "@/components/marketing/home/rounds/broke-simple";
import { EASE, H2, LABEL, primary } from "@/components/marketing/home/ui";
import { useCalm } from "@/components/marketing/home/use-calm";
import { FIT_CALL_HREF, NOT_ON_CALL, ON_CALL } from "./contact-data";
import { CHECK, CROSS, PixelIcon } from "./contact-icons";

const QUESTIONS = [
  "An agent of yours produced a wrong or costly result.",
  "You can describe the failure in a sentence or two.",
  "You can share sanitized staging traces or logs.",
  "Someone owns the decision about what to change.",
] as const;

/** The verdict for a number of ticked boxes. Nothing is sent anywhere. */
function fitVerdict(score: number) {
  if (score === QUESTIONS.length) return { text: "Strong fit. Book the call.", book: true };
  if (score >= 2) return { text: "Probably a fit. Bring what you have.", book: true };
  return { text: "Not yet. Start with the demo or the docs.", book: false };
}

/** Four boxes on a cream card: tick what is true and the verdict and button follow. */
function FitCheck() {
  const [on, setOn] = useState<boolean[]>(QUESTIONS.map(() => false));
  const score = on.filter(Boolean).length;
  const verdict = fitVerdict(score);
  return (
    <div className="bg-[#eceae3] text-[#090909] shadow-[10px_10px_0_0_#f4d44d]">
      <p className={`border-b-2 border-[#090909] px-5 py-3 ${LABEL}`}>Ten-second check. Nothing is sent.</p>
      <ul>
        {QUESTIONS.map((q, i) => (
          <li key={q} className="border-b-2 border-[#090909]/15">
            <label className="flex min-h-14 cursor-pointer items-center gap-4 px-5 py-3 transition-colors duration-200 hover:bg-[#090909]/[0.05]">
              <input
                type="checkbox"
                checked={on[i]}
                onChange={() => setOn((s) => s.map((v, k) => (k === i ? !v : v)))}
                className="peer size-5 shrink-0 cursor-pointer appearance-none border-2 border-[#090909] bg-[#eceae3] checked:bg-[#090909] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909]"
              />
              <span className="text-[15px] leading-6">{q}</span>
            </label>
          </li>
        ))}
      </ul>
      <div className="flex flex-col gap-5 p-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex gap-1.5" aria-hidden="true">
            {QUESTIONS.map((q, i) => (
              <span key={q} className={`h-3 w-10 border-2 border-[#090909] transition-colors duration-200 ${i < score ? "bg-[#090909]" : "bg-transparent"}`} />
            ))}
          </div>
          <p role="status" className="mt-3 max-w-[22ch] font-pixel text-2xl leading-none tracking-[-0.05em]">
            {score}/4 {verdict.text}
          </p>
        </div>
        <a href={verdict.book ? FIT_CALL_HREF : appHref("/demo/project")} className={`shrink-0 ${primary("cream")}`}>
          {verdict.book ? "Book the fit call" : "Open the demo"}
          <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
        </a>
      </div>
    </div>
  );
}

/**
 * Is a call worth your time? A night panel: what the free call covers and what it leaves out on
 * the left, the ten-second fit check on a cream card with a yellow hard shadow on the right.
 */
export function FitCall() {
  const calm = useCalm();
  return (
    <section className="relative isolate bg-[#090909] px-5 py-16 text-[#eceae3] md:px-10 md:py-24" aria-labelledby="contact-fit">
      <DarkField />
      <div className="relative mx-auto w-full max-w-[1280px]">
        <Corners />
        <div className="grid gap-12 px-1 py-4 md:px-8 md:py-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:items-center lg:gap-16">
          <div>
            <h2 id="contact-fit" className={`max-w-[12ch] ${H2}`}>Is a call worth your time?</h2>
            <p className="mt-6 max-w-[40ch] text-base leading-7 text-[#eceae3]/75 md:text-lg md:leading-8">
              Twenty minutes, free. We look at one real failure and say plainly whether we can investigate it.
            </p>
            <div className="mt-10 grid gap-8 sm:grid-cols-2">
              <div>
                <p className={`${LABEL} text-[#eceae3]/60`}>On the call</p>
                <ul className="mt-4 space-y-4">
                  {ON_CALL.map((t) => (
                    <li key={t} className="grid grid-cols-[1.5rem_1fr] gap-3 text-[15px] leading-6">
                      <PixelIcon icon={CHECK} line="#eceae3" className="mt-0.5 size-5" />
                      {t}
                    </li>
                  ))}
                </ul>
              </div>
              <div>
                <p className={`${LABEL} text-[#eceae3]/60`}>Not on the call</p>
                <ul className="mt-4 space-y-4">
                  {NOT_ON_CALL.map((t) => (
                    <li key={t} className="grid grid-cols-[1.5rem_1fr] gap-3 text-[15px] leading-6 text-[#eceae3]/55">
                      <PixelIcon icon={CROSS} line="rgba(236,234,227,0.45)" className="mt-0.5 size-5" />
                      {t}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
          <motion.div
            initial={calm ? false : { opacity: 0, y: 28 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, margin: "-80px" }}
            transition={{ duration: 0.8, ease: EASE }}
          >
            <FitCheck />
          </motion.div>
        </div>
      </div>
    </section>
  );
}
