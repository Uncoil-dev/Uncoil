"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useCalm } from "../use-calm";
import { AFTER_HEADLINE, EASE, LABEL, SECTION, WRAP } from "../ui";
import { RULES } from "./data";
import { AlertsHead } from "./head";

function Slot({ k, children }: { k: string; children: string }) {
  return (
    <span className="relative mx-3 inline-block bg-[#090909] px-3 align-baseline text-[#eceae3]">
      <AnimatePresence mode="wait" initial={false}>
        <motion.span key={k} className="inline-block" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -14 }} transition={{ duration: 0.3, ease: EASE }}>{children}</motion.span>
      </AnimatePresence>
    </span>
  );
}

/** Take 5: a rule read as one sentence. The blanks cycle through the demo project's four real rules. */
export function RuleSentence() {
  const calm = useCalm();
  const [at, setAt] = useState(0);
  useEffect(() => {
    if (calm) return;
    const id = setInterval(() => setAt((n) => (n + 1) % RULES.length), 3200);
    return () => clearInterval(id);
  }, [calm]);
  const r = RULES[at];

  return (
    <section className={`bg-[#eceae3] text-[#090909] ${SECTION}`} aria-labelledby="alerts-5-title">
      <div className={WRAP}>
        <AlertsHead id="alerts-5-title" title="One sentence. Then it watches for you.">
          A rule is a line, a time window and a place to send it. When it fires, the message opens Uncoil on what went wrong.
        </AlertsHead>
        <div className={`${AFTER_HEADLINE} border-y-2 border-[#090909] py-10 md:py-14`}>
          <p className="max-w-[24ch] font-pixel text-[clamp(2rem,4.4vw,4.25rem)] leading-[1.25] tracking-[-0.06em]" aria-live="polite">
            Ping<Slot k={`to${at}`}>{r.to}</Slot> when<Slot k={`w${at}`}>{r.when}</Slot> is over<Slot k={`o${at}`}>{r.over}</Slot> for<Slot k={`t${at}`}>{r.window}</Slot>.
          </p>
          <div className="mt-10 flex flex-wrap items-center gap-3">
            <span className={`mr-2 text-black/55 ${LABEL}`}>Rules in the demo</span>
            {RULES.map((rule, i) => (
              <button key={rule.name} type="button" onClick={() => setAt(i)} aria-pressed={i === at}
                className={`min-h-10 border-2 border-[#090909] px-3 transition-colors duration-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] ${i === at ? "bg-[#f4d44d]" : "hover:bg-black/5"} ${LABEL}`}>
                {rule.name}
              </button>
            ))}
            <span className={`ml-auto text-black/55 ${LABEL}`}>Example data · alerts are on Pro</span>
          </div>
        </div>
      </div>
    </section>
  );
}
