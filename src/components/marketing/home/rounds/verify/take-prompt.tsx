"use client";

import { useEffect, useRef, useState } from "react";
import { useInView } from "framer-motion";
import { Eyebrow } from "../../eyebrow";
import { useCalm } from "../../use-calm";
import { AFTER_EYEBROW, AFTER_HEADLINE, BODY, H2, H3, LABEL, SECTION, WRAP } from "../../ui";
import { PROMPT, RELEASE, SHOTS } from "./data";
import { Shot } from "./shot";

function useTyped(text: string, start: boolean, calm: boolean) {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!start || calm) return;
    const id = setInterval(() => setN((v) => (v >= text.length ? v : v + 6)), 16);
    return () => clearInterval(id);
  }, [start, calm, text]);
  return calm ? text : text.slice(0, n);
}

/** Take 4: the copied prompt pastes itself in on the left; on the right, the error group after the release. */
export function VerifyPrompt() {
  const calm = useCalm();
  const card = useRef<HTMLDivElement>(null);
  const seen = useInView(card, { once: true, margin: "-120px" });
  const typed = useTyped(PROMPT, seen, calm);

  return (
    <section className={`bg-[#eceae3] text-[#090909] ${SECTION}`} aria-labelledby="verify-prompt-title">
      <div className={WRAP}>
        <Eyebrow n="4" on="cream">Verify the fix</Eyebrow>
        <h2 id="verify-prompt-title" className={`${AFTER_EYEBROW} max-w-5xl ${H2}`}>From the broken step to a fix that stays fixed.</h2>
        <div className={`${AFTER_HEADLINE} grid gap-10 lg:grid-cols-2 lg:gap-14`}>
          <div className="min-w-0">
            <p className={`text-black/60 ${LABEL}`}>1 · Paste into your coding agent</p>
            <div ref={card} className="mt-3 border-2 border-[#090909] bg-[#090909] text-[#eceae3] shadow-[10px_10px_0_0_#f4d44d,10px_10px_0_2px_#090909]">
              <p className={`flex items-center justify-between border-b border-[#eceae3]/20 px-4 py-3 ${LABEL}`}><span>Copy fix prompt · on run_dd4a324f4c8d</span><span className="text-[#eceae3]/60">Example</span></p>
              <pre aria-label={PROMPT} className="min-h-[26rem] whitespace-pre-wrap break-words px-4 py-4 font-mono text-[12px] leading-[1.65] text-[#eceae3]/85">
                <span aria-hidden="true">{typed}<span className={typed.length < PROMPT.length ? "ml-0.5 inline-block h-3.5 w-2 translate-y-0.5 bg-[#eceae3]" : "hidden"} /></span>
              </pre>
            </div>
          </div>
          <div className="min-w-0">
            <p className={`text-black/60 ${LABEL}`}>2 · Ship {RELEASE.after}, then look again</p>
            <div className="mt-3"><Shot {...SHOTS.groups} title={`Error groups · after ${RELEASE.after}`} /></div>
            <h3 className={`mt-10 ${H3}`}>83 errors. Then none.</h3>
            <p className={`mt-4 max-w-lg text-black/75 ${BODY}`}>The group is marked resolved and keeps the release it started in. If the same error shows up again, it comes back tagged, so a fix that didn&apos;t hold can&apos;t hide.</p>
          </div>
        </div>
      </div>
    </section>
  );
}
