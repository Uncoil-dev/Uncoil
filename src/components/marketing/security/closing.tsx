import { ArrowRight } from "lucide-react";
import { appHref } from "@/lib/app-links";
import { INK_GRID, InkMarks } from "@/components/marketing/home/paper";
import { H2, primary, secondary } from "@/components/marketing/home/ui";
import { SECURITY_MAIL } from "./hero";
import { Pixel } from "./pixels";

/** A pixel plus that turns into a minus when its question is open. */
function Toggle() {
  return (
    <svg viewBox="0 0 7 7" shapeRendering="crispEdges" className="size-[14px] shrink-0 md:size-[18px]" aria-hidden="true">
      <rect y="3" width="7" height="1" fill="currentColor" />
      <rect x="3" width="1" height="7" fill="currentColor" className="origin-center transition-transform duration-300 ease-out [transform-box:fill-box] group-open:scale-y-0 motion-reduce:transition-none" />
    </svg>
  );
}

/**
 * Who do I ask? The end of the page on ink: the security mailbox and its promises on the left,
 * the questions a buyer still has on the right, each sliding open.
 */
export function SecurityClosing({ faqs, promise }: { faqs: readonly { q: string; a: string }[]; promise: string }) {
  return (
    <section className="relative isolate px-5 py-14 text-[#eceae3] md:px-10 md:py-20" style={INK_GRID} aria-labelledby="security-close-title">
      <InkMarks marks="vaultClose" />
      <div className="mx-auto grid w-full max-w-[1280px] gap-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16">
        <div>
          <h2 id="security-close-title" className={H2}>
            Found something? Tell us.
          </h2>
          <p className="mt-6 max-w-[38ch] text-base leading-7 text-[#eceae3]/75 md:text-lg md:leading-8">{promise}</p>
          <a href={SECURITY_MAIL} className="mt-6 inline-flex items-center gap-3 font-mono text-sm text-[#eceae3] underline decoration-[#eceae3]/40 underline-offset-4 hover:decoration-[#eceae3]">
            <Pixel name="mail" ink="#eceae3" className="size-5" />
            security@uncoil.dev
          </a>
          <div className="mt-8 flex flex-col gap-4 sm:flex-row">
            <a href={SECURITY_MAIL} className={primary("ink")}>
              Email security <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
            </a>
            <a href={appHref("/sign-up")} className={secondary("ink")}>
              Start free
            </a>
          </div>
        </div>
        <div className="border-t border-[#eceae3]/40 self-start">
          {faqs.map(({ q, a }) => (
            <details
              key={q}
              className="group border-b border-[#eceae3]/20 [interpolate-size:allow-keywords] [&::details-content]:h-0 [&::details-content]:overflow-hidden [&::details-content]:transition-[height,content-visibility] [&::details-content]:duration-300 [&::details-content]:ease-out [&::details-content]:[transition-behavior:allow-discrete] motion-reduce:[&::details-content]:transition-none open:[&::details-content]:h-auto"
            >
              <summary className="flex min-h-14 cursor-pointer list-none items-center gap-4 py-3.5 marker:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#eceae3] [&::-webkit-details-marker]:hidden">
                <span className="flex-1 font-pixel text-[clamp(1.15rem,1.6vw,1.45rem)] leading-[1.1] tracking-[-0.04em] group-hover:text-[#eceae3]/75">{q}</span>
                <Toggle />
              </summary>
              <p className="translate-y-1 pb-5 pr-8 text-[15px] leading-6 text-[#eceae3]/70 opacity-0 transition-[opacity,translate] duration-300 ease-out group-open:translate-y-0 group-open:opacity-100 motion-reduce:transition-none">{a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
