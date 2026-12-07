"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Eyebrow } from "../../eyebrow";
import { useCalm } from "../../use-calm";
import { AFTER_EYEBROW, BODY, DUR, EASE, H2, LABEL, SECTION, WRAP } from "../../ui";
import { PROMPT, RELEASE, SHOTS } from "./data";
import { PromptCard, Shot } from "./shot";

const STEPS = [
  { title: "Copy the fix prompt", line: "One button on the failed run. The step, the error, its input and the stack trace, ready for Claude Code, Cursor or Codex." },
  { title: `Ship it as ${RELEASE.after}`, line: "Tag runs with a release. The error group is marked resolved, and says which release it started in." },
  { title: "See the week change", line: "Comparisons puts the week after next to the week before: failures, cost and speed." },
] as const;

/** Take 1: three numbered moves on the left; the real screen for the chosen move on the right. */
export function VerifySteps() {
  const calm = useCalm();
  const [at, setAt] = useState(0);
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (calm || held) return;
    const id = setInterval(() => setAt((n) => (n + 1) % STEPS.length), 4200);
    return () => clearInterval(id);
  }, [calm, held]);

  return (
    <section className={`bg-[#eceae3] text-[#090909] ${SECTION}`} aria-labelledby="verify-steps-title">
      <div className={WRAP}>
        <Eyebrow n="1" on="cream">Verify the fix</Eyebrow>
        <div className={`${AFTER_EYEBROW} grid gap-10 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:gap-14`}>
          <div className="min-w-0">
            <h2 id="verify-steps-title" className={H2}>Paste it. Ship it. Watch it drop.</h2>
            <ol className="mt-8 border-t-2 border-[#090909]">
              {STEPS.map((s, i) => (
                <li key={s.title} className="border-b-2 border-[#090909]">
                  <button type="button" aria-pressed={at === i} onClick={() => { setAt(i); setHeld(true); }}
                    className={`grid w-full grid-cols-[2.5rem_minmax(0,1fr)] gap-x-3 px-3 py-4 text-left transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] ${at === i ? "bg-[#f4d44d]" : "hover:bg-black/5"}`}>
                    <span className="font-pixel text-3xl leading-none">{i + 1}</span>
                    <span>
                      <span className="block text-lg font-medium">{s.title}</span>
                      <span className={`mt-1 block text-black/70 ${BODY} md:text-base md:leading-7`}>{s.line}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ol>
          </div>
          <div className="relative min-w-0 lg:pt-4">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div key={at} initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} transition={{ duration: DUR.fast, ease: EASE }}>
                {at === 0 ? <PromptCard text={PROMPT} /> : at === 1 ? <Shot {...SHOTS.groups} title={`Error groups · after ${RELEASE.after}`} /> : <Shot {...SHOTS.compare} title="Comparisons · week after vs before" />}
              </motion.div>
            </AnimatePresence>
            <p className={`mt-4 text-black/55 ${LABEL}`}>{at === 0 ? "What the button copies, for this run" : at === 1 ? "lookup_order: 83 errors, resolved" : "Failures 7.0% to 0.7% · example data"}</p>
          </div>
        </div>
      </div>
    </section>
  );
}
