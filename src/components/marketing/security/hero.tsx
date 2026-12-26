"use client";

import { useMemo, useState } from "react";
import { motion } from "framer-motion";
import { ArrowDown, ArrowRight } from "lucide-react";
import { redactString } from "@/lib/redaction";
import { PAPER } from "@/components/marketing/home/hero";
import { GRAIN } from "@/components/marketing/home/paper";
import { EASE, primary } from "@/components/marketing/home/ui";
import { useCalm } from "@/components/marketing/home/use-calm";

export const SECURITY_MAIL = "mailto:security@uncoil.dev?subject=Uncoil%20Security%20inquiry";

const SAMPLE = `Customer jane.doe@acme.com called from +1 415 555 0134.
Card on file: 4242 4242 4242 4242, SSN 123-45-6789.
Agent used uncoil_sk_live_9fA2kLm3Qx7Zp to refund.`;

/** The hero's drafting marks: a ruler along the top edge, the column guides and crop marks round the demo. */
function Marks() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 hidden md:block">
      <svg className="absolute left-0 top-0 h-3 w-full" preserveAspectRatio="none">
        <defs>
          <pattern id="security-ruler" width="24" height="12" patternUnits="userSpaceOnUse">
            <path d="M0.5 0 V12 M12.5 0 V5" stroke="rgba(9,9,9,0.28)" />
          </pattern>
        </defs>
        <rect width="100%" height="12" fill="url(#security-ruler)" />
      </svg>
      <span className="absolute inset-x-0 top-3 h-px bg-[#090909]/25" />
      <div className="absolute left-1/2 top-0 h-full w-full max-w-[1362px] -translate-x-1/2 border-x border-[#090909]/[0.09]" />
      {/* A keyhole drawn in construction lines, top right, quiet. */}
      <svg className="absolute right-[4%] top-12 w-[240px]" viewBox="0 0 100 120" fill="none" stroke="rgba(9,9,9,0.16)" strokeWidth="0.5">
        <defs>
          <pattern id="security-hatch" width="3" height="3" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="3" stroke="rgba(9,9,9,0.1)" strokeWidth="0.6" />
          </pattern>
        </defs>
        <circle cx="50" cy="40" r="38" />
        <circle cx="50" cy="40" r="26" strokeDasharray="2 2" />
        <path d="M42 34 a8 8 0 1 1 16 0 a8 8 0 0 1 -4 7 l4 22 h-16 l4 -22 a8 8 0 0 1 -4 -7 z" fill="url(#security-hatch)" />
        <path d="M0 40 H100 M50 0 V120" strokeDasharray="1 3" />
      </svg>
    </div>
  );
}

/** A stored line: every removed value sits in a cream box, so it reads as cut out. */
function Stored({ text }: { text: string }) {
  return (
    <>
      {text.split(/(\[REDACTED_[A-Z_]+\])/g).map((p, i) =>
        p.startsWith("[REDACTED_") ? (
          <span key={i} className="bg-[#eceae3] px-1 text-[#090909]">
            {p}
          </span>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </>
  );
}

/**
 * Uncoil's real redaction rules, run in the browser on whatever is typed on the left. The span
 * as an agent sent it sits on paper, the span as Uncoil stores it on ink. Nothing typed leaves the page.
 */
export function RedactionSpan() {
  const [text, setText] = useState(SAMPLE);
  const out = useMemo(() => redactString(text), [text]);
  const hits = (out.match(/\[REDACTED_[A-Z_]+\]/g) ?? []).length;
  return (
    <div className="grid border-2 border-[#090909] bg-[#090909] shadow-[10px_10px_0_0_#f4d44d] md:grid-cols-2 md:shadow-[14px_14px_0_0_#f4d44d]">
      <div className="bg-[#f3f1ea] text-[#090909]">
        <div className="flex min-h-11 items-center justify-between gap-3 border-b-2 border-[#090909] px-4 font-mono text-[11px] uppercase tracking-[0.14em]">
          <label htmlFor="redaction-input">What your agent sends</label>
          <button type="button" onClick={() => setText(SAMPLE)} className="min-h-9 px-2 text-[#090909]/60 underline underline-offset-4 hover:text-[#090909] focus-visible:outline-2 focus-visible:outline-[#090909]">
            Reset
          </button>
        </div>
        <textarea
          id="redaction-input"
          value={text}
          onChange={(e) => setText(e.target.value)}
          spellCheck={false}
          className="block h-60 w-full resize-none bg-transparent p-4 font-mono text-[13px] leading-7 text-[#090909] outline-none focus-visible:bg-white/50 md:h-48"
        />
      </div>
      <div className="text-[#eceae3]">
        <div className="flex min-h-11 items-center justify-between gap-3 border-b-2 border-[#eceae3]/15 px-4 font-mono text-[11px] uppercase tracking-[0.14em]">
          <span>What Uncoil stores</span>
          <span className="text-[#eceae3]/60">
            {hits} {hits === 1 ? "value" : "values"} removed
          </span>
        </div>
        <pre className="h-60 overflow-auto whitespace-pre-wrap p-4 font-mono text-[13px] leading-7 md:h-48">
          <Stored text={out} />
        </pre>
      </div>
    </div>
  );
}

/** The top of the security page: the promise, two ways in, and the real redaction run on a span you can edit. */
export function SecurityHero() {
  const calm = useCalm();
  const fade = (d: number) => ({ initial: { opacity: 0, y: 18 }, animate: { opacity: 1, y: 0 }, transition: calm ? { duration: 0 } : { duration: 0.9, delay: d, ease: EASE } });
  return (
    <section className="relative isolate overflow-hidden text-[#090909]" style={PAPER} aria-labelledby="security-hero-title">
      <span aria-hidden="true" className="pointer-events-none absolute inset-0 -z-20" style={GRAIN} />
      <Marks />
      <div className="relative mx-auto w-full max-w-[1360px] px-5 pt-16 md:px-10 md:pt-20">
        <motion.h1 {...fade(0.05)} id="security-hero-title" className="max-w-[13ch] font-pixel text-[clamp(3rem,7vw,7rem)] normal-case leading-[0.88] tracking-[-0.07em]">
          Your traces stay yours<span className="text-[#f4d44d] [text-shadow:3px_3px_0_#090909]">.</span>
        </motion.h1>
        <motion.p {...fade(0.18)} className="mt-6 max-w-[36rem] text-base leading-7 text-[#090909]/75 md:text-lg md:leading-8">
          What Uncoil stores, where it sits, what you can switch off, and what we don&apos;t have yet. Common secrets in inputs and outputs are removed before they are saved.
        </motion.p>
        <motion.div {...fade(0.28)} className="mt-8 flex flex-col gap-4 sm:flex-row sm:items-center">
          <a href={SECURITY_MAIL} className={`w-full sm:w-auto ${primary("cream")}`}>
            Email security <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
          </a>
          <a href="#checklist" className="inline-flex min-h-11 items-center gap-2 px-2 font-mono text-[11px] uppercase tracking-[0.14em] text-[#090909]/75 underline decoration-[#090909]/30 underline-offset-4 transition-colors hover:text-[#090909] focus-visible:outline-2 focus-visible:outline-[#090909]">
            What we don&apos;t have yet <ArrowDown className="size-3.5" aria-hidden="true" />
          </a>
        </motion.div>
      </div>
      <motion.div initial={{ opacity: 0, y: 48 }} animate={{ opacity: 1, y: 0 }} transition={calm ? { duration: 0 } : { duration: 1.1, delay: 0.4, ease: EASE }} className="relative mx-auto mt-12 w-full max-w-[1360px] px-5 pb-16 md:px-10 md:pb-20">
        <RedactionSpan />
        <p className="mt-6 font-mono text-[11px] uppercase tracking-[0.14em] text-[#090909]/60">Edit the left side. The same rules the product runs, in your browser. Nothing you type leaves this page.</p>
      </motion.div>
    </section>
  );
}
