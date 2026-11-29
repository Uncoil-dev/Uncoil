import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Eyebrow } from "./eyebrow";
import { FAQS } from "./faq-data";
import { AFTER_EYEBROW, H2, LABEL, SECTION, WRAP } from "./ui";

/** A pixel plus that turns into a minus when its question is open. */
function Toggle() {
  return (
    <svg viewBox="0 0 7 7" shapeRendering="crispEdges" className="size-[21px] shrink-0 md:size-[28px]" aria-hidden="true">
      <rect y="3" width="7" height="1" fill="currentColor" />
      <rect x="3" width="1" height="7" fill="currentColor" className="group-open:hidden" />
    </svg>
  );
}

export function Faq() {
  return (
    <section id="faq" className={`scroll-mt-16 bg-[#eceae3] text-[#090909] ${SECTION}`} aria-labelledby="mix-faq-title">
      <div className={WRAP}>
        <Eyebrow n="10" on="cream">Questions</Eyebrow>
        <div className={`${AFTER_EYEBROW} grid gap-10 lg:grid-cols-[0.8fr_1.2fr] lg:gap-16`}>
          <div className="flex flex-col">
            <h2 id="mix-faq-title" className={H2}>Quick answers.</h2>
            <Link href="/docs" className={`mt-6 inline-flex min-h-11 w-fit items-center gap-2 underline underline-offset-4 hover:text-black/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] ${LABEL}`}>
              More in the docs <ArrowRight className="size-3.5" aria-hidden="true" />
            </Link>
          </div>
          <div className="border-t border-[#090909]">
            {FAQS.map(([q, a], i) => (
              <details key={q} className="group border-b border-black/25">
                <summary className="flex cursor-pointer list-none items-center gap-4 py-4 marker:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] md:gap-6 [&::-webkit-details-marker]:hidden">
                  <span className="w-7 shrink-0 font-mono text-[10px] text-black/50 group-open:text-black">{String(i + 1).padStart(2, "0")}</span>
                  <span className="flex-1 font-pixel text-[clamp(1.35rem,2.4vw,2rem)] leading-[1.05] tracking-[-0.05em]">
                    <span className="bg-[linear-gradient(#f4d44d,#f4d44d)] bg-[length:0%_45%] bg-left-bottom bg-no-repeat transition-[background-size] duration-300 group-open:bg-[length:100%_45%] group-hover:bg-[length:100%_45%]">{q}</span>
                  </span>
                  <Toggle />
                </summary>
                <p className="max-w-2xl pb-6 pl-11 text-base leading-7 text-black/75 md:pl-[3.25rem]">{a}</p>
              </details>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
