"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, Check, Copy } from "lucide-react";
import { appHref } from "@/lib/app-links";
import { LABEL, primary } from "@/components/marketing/home/ui";
import { APPLY_EMAIL, APPLY_HREF } from "./startups-data";

/**
 * Start now? You don't wait for the code: trace on Free today and move up when it arrives. The
 * headline and the start button on the left; on the right the address to write to, with a copy
 * button for people whose browser has no mail app.
 */
export function StartupsClosing() {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(APPLY_EMAIL);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      window.location.href = APPLY_HREF;
    }
  };
  return (
    <section className="px-5 py-16 md:px-10 md:py-24" aria-labelledby="st-close">
      <div className="mx-auto grid w-full max-w-[1280px] gap-12 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:items-center">
        <div>
          <h2 id="st-close" className="font-pixel text-[clamp(2.6rem,5.8vw,5.75rem)] leading-[0.9] tracking-[-0.07em] text-balance">
            Start on Free today<span className="text-[#f4d44d] [text-shadow:3px_3px_0_#090909]">.</span>
          </h2>
          <p className="mt-6 max-w-[38ch] text-base leading-7 text-black/70 md:text-lg md:leading-8">You don&apos;t need to wait for the code. Trace your agent on Free now, and move to Pro or Team when it arrives.</p>
          <Link href={appHref("/sign-up")} className={`mt-8 w-full sm:w-auto ${primary("cream")}`}>
            Start free <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
          </Link>
        </div>
        <div className="border-2 border-[#090909] bg-[#090909] p-6 text-[#eceae3] shadow-[8px_8px_0_0_#f4d44d] md:p-8">
          <p className={`text-[#eceae3]/60 ${LABEL}`}>Write to</p>
          <a href={APPLY_HREF} className="mt-3 block break-all font-mono text-[clamp(1.35rem,2.4vw,2rem)] underline decoration-[#eceae3]/30 underline-offset-8 hover:decoration-[#f4d44d] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f4d44d]">
            {APPLY_EMAIL}
          </a>
          <p className="mt-4 text-[15px] leading-6 text-[#eceae3]/65">Say who you are, add a link and the plan you want.</p>
          <button
            type="button"
            onClick={copy}
            className={`mt-6 inline-flex min-h-11 items-center gap-2 border-2 border-[#eceae3] px-4 transition-colors hover:bg-[#eceae3] hover:text-[#090909] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f4d44d] ${LABEL} text-[11px]`}
          >
            {copied ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
            <span aria-live="polite">{copied ? "Copied" : "Copy the address"}</span>
          </button>
        </div>
      </div>
    </section>
  );
}
