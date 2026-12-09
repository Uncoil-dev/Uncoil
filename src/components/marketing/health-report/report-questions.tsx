import Link from "next/link";
import { BuyButton } from "@/components/health-report/buy-button";
import { LABEL } from "@/components/marketing/home/ui";
import { HEALTH_REPORT_PRICE_USD } from "@/lib/health-report";
import { FAQS, LIMITS } from "./data";

/** A pixel plus that turns into a minus when its question is open. */
function Toggle() {
  return (
    <svg viewBox="0 0 7 7" shapeRendering="crispEdges" className="size-[14px] shrink-0 md:size-[18px]" aria-hidden="true">
      <rect y="3" width="7" height="1" fill="currentColor" />
      <rect x="3" width="1" height="7" fill="currentColor" className="origin-center transition-transform duration-300 ease-out [transform-box:fill-box] group-open:scale-y-0 motion-reduce:transition-none" />
    </svg>
  );
}

const INCLUDED = [`One report from ${LIMITS}`, "Upload again if the file is wrong", "A private link and a PDF"] as const;

/**
 * What if it doesn't help? The questions people ask before paying, sliding open on the left, and
 * the price as one dark card on the right with the buy button.
 */
export function ReportQuestions() {
  return (
    <section className="px-5 pb-16 pt-14 text-[#090909] md:px-10 md:pb-24 md:pt-20" aria-labelledby="hr-faq">
      <div className="mx-auto grid w-full max-w-[1280px] items-start gap-12 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-16">
        <div>
          <h2 id="hr-faq" className="font-pixel text-[clamp(2.6rem,5.8vw,5.75rem)] normal-case leading-[0.9] tracking-[-0.07em]">Before you buy.</h2>
          <div className="mt-10 border-t-2 border-[#090909]">
            {FAQS.map((f) => (
              <details
                key={f.q}
                className="group border-b border-black/25 [interpolate-size:allow-keywords] [&::details-content]:h-0 [&::details-content]:overflow-hidden [&::details-content]:transition-[height,content-visibility] [&::details-content]:duration-300 [&::details-content]:ease-out [&::details-content]:[transition-behavior:allow-discrete] motion-reduce:[&::details-content]:transition-none open:[&::details-content]:h-auto"
              >
                <summary className="flex min-h-14 cursor-pointer list-none items-center gap-4 py-4 marker:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] [&::-webkit-details-marker]:hidden">
                  <span className="flex-1 font-pixel text-[clamp(1.25rem,1.9vw,1.65rem)] leading-[1.1] tracking-[-0.04em]">{f.q}</span>
                  <Toggle />
                </summary>
                <p className="max-w-[60ch] translate-y-1 pb-5 text-[16px] leading-7 text-black/75 opacity-0 transition-[opacity,translate] duration-300 ease-out group-open:translate-y-0 group-open:opacity-100 motion-reduce:transition-none">{f.a}</p>
              </details>
            ))}
          </div>
        </div>

        <aside className="border-2 border-[#090909] bg-[#090909] p-6 text-[#eceae3] shadow-[10px_10px_0_0_#f4d44d] md:p-8 lg:mt-4" aria-label="Price">
          <p className={`text-[#eceae3]/60 ${LABEL}`}>Agent health report</p>
          <p className="mt-4 flex items-baseline gap-3">
            <span className="font-pixel text-[clamp(4rem,7vw,6rem)] leading-none tracking-[-0.07em]">${HEALTH_REPORT_PRICE_USD}</span>
            <span className={LABEL}>once</span>
          </p>
          <ul className="mt-6 space-y-3">
            {INCLUDED.map((i) => (
              <li key={i} className="flex items-center gap-3 border-t border-[#eceae3]/15 pt-3 text-[15px] text-[#eceae3]/80">
                <span aria-hidden="true" className="size-2 shrink-0 bg-[#eceae3]" />
                {i}
              </li>
            ))}
          </ul>
          <div className="mt-8"><BuyButton label={`Get my report · $${HEALTH_REPORT_PRICE_USD}`} /></div>
          <Link href="/health-report/sample" className={`mt-5 inline-flex min-h-11 items-center underline underline-offset-4 hover:text-[#f4d44d] ${LABEL}`}>See a sample report first</Link>
        </aside>
      </div>
    </section>
  );
}
