"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { appHref } from "@/lib/app-links";
import { CopyPromptButton } from "./copy-prompt";
import { MAIL } from "./founder";
import { BODY, LABEL, primary, secondary } from "./ui";
import { INK_GRID, InkMarks } from "./paper";
import { Shot } from "./rounds/shot";
import { Band } from "./rounds/dark-field";

const TRACE = "/images/product-screens/trace-2.webp";

// The closing is built from the page's own parts: the hero's pixel headline with its yellow full
// stop, the same two buttons, a real trace screen hung with the hard yellow shadow the cost and
// stack sections use, its failing step framed in yellow, and the pixel fade of the dark sections
// melting it into the footer.

export function Closing() {
  return (
    <section id="close" data-doc-grid="" style={INK_GRID} className="relative isolate z-10 overflow-x-clip px-5 pb-24 pt-16 text-[#eceae3] md:px-10 md:pb-32 md:pt-24" aria-labelledby="close-title">
      {/* The light sheets' drafting grid, grain and marks, drawn in cream; the footer below shares them. */}
      <InkMarks marks="close" />
      {/* One pixel band across the join with the footer: thickest on the join, thinning up into this
          section and down into the footer, so neither edge is a flat line. */}
      <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 -bottom-[132px] h-[264px] overflow-hidden">
        <Band at="mid" seed={13} rows={22} />
      </span>
      <div className="relative z-10 mx-auto w-full max-w-[1280px]">
        <p className={`text-[#eceae3]/55 ${LABEL}`}>Your next failed run</p>
        <h2 id="close-title" className="mt-5 font-pixel text-[clamp(2.8rem,6.4vw,6.25rem)] leading-[0.88] tracking-[-0.07em]">
          Ship the agent<span className="text-[#f4d44d]">.</span>
          <span className="block text-[#eceae3]/45">Sleep through the night.</span>
        </h2>
        <div className="mt-10 grid items-center gap-12 md:mt-14 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16">
          <div>
            <p className={`max-w-[30rem] text-[#eceae3]/75 ${BODY}`}>
              Start free in five minutes. When a run fails, Uncoil shows the step that broke it, what it cost and how to fix it.
            </p>
            <div className="mt-9 grid w-full gap-4 sm:flex sm:w-fit sm:flex-wrap">
              <Link href={appHref("/sign-up")} className={primary("ink")}>
                Start free <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
              </Link>
              <CopyPromptButton wide label="Copy the setup prompt" className={secondary("ink")} />
            </div>
            {/* While there are no customers yet, the founder sets it up with you: the fastest real start. */}
            <a
              href={`mailto:${MAIL}?subject=${encodeURIComponent("Set up Uncoil with me")}`}
              className="mt-6 inline-block text-[15px] text-[#eceae3]/65 underline decoration-[#eceae3]/30 underline-offset-4 hover:text-[#f4d44d] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f4d44d]"
            >
              Rather have help? Email me and I&apos;ll set it up with you.
            </a>
          </div>
          {/* A real run, hung like the cost and stack screens: the failing step framed in yellow. */}
          <Shot
            src={TRACE}
            w={2000}
            h={958}
            crop={{ x: 0, y: 150, w: 1070, h: 600 }}
            mark={{ x: 40, y: 632, w: 520, h: 78 }}
            alt="A run in Uncoil's trace view, with the failed lookup_order step framed: ValidationError after 69 ms."
            className="border-2 border-[#eceae3]/25 shadow-[10px_10px_0_0_#f4d44d]"
          />
        </div>
      </div>
    </section>
  );
}
