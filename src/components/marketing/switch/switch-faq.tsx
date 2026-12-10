import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { appHref } from "@/lib/app-links";
import type { Faq } from "@/lib/seo-pages";
import {
  H2,
  LABEL,
  SECTION,
  WRAP,
  primary,
} from "@/components/marketing/home/ui";

/** A pixel plus that turns into a minus when its question is open. */
function Toggle() {
  return (
    <svg
      viewBox="0 0 7 7"
      shapeRendering="crispEdges"
      className="size-[14px] shrink-0 md:size-[18px]"
      aria-hidden="true"
    >
      <rect y="3" width="7" height="1" fill="currentColor" />
      <rect
        x="3"
        width="1"
        height="7"
        fill="currentColor"
        className="origin-center transition-transform duration-300 ease-out [transform-box:fill-box] group-open:scale-y-0 motion-reduce:transition-none"
      />
    </svg>
  );
}

/**
 * What breaks when you switch: the heading and the way out on the left, held in place while the
 * questions slide open on the right. The answers are in the page's FAQ structured data too.
 */
export function SwitchFaq({ items }: { items: readonly Faq[] }) {
  return (
    <section
      id="questions"
      className={`relative scroll-mt-16 text-[#090909] ${SECTION}`}
      aria-labelledby="sw-faq"
    >
      <div
        className={`${WRAP} grid gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16`}
      >
        <div className="lg:sticky lg:top-24 lg:self-start">
          <h2 id="sw-faq" className={H2}>
            Before you move.
          </h2>
          <p className="mt-6 max-w-[34ch] text-base leading-7 text-black/75 md:text-lg md:leading-8">
            The questions people ask before they switch anything off.
          </p>
          <div className="mt-8 flex flex-col gap-4 sm:flex-row sm:items-center lg:flex-col lg:items-start xl:flex-row xl:items-center">
            <Link
              href={appHref("/sign-up")}
              className={`w-full sm:w-auto ${primary("cream")}`}
            >
              Start free{" "}
              <ArrowRight
                className="size-4 transition-transform group-hover:translate-x-1"
                aria-hidden="true"
              />
            </Link>
            <Link
              href="/docs/migrate-from-proxy-logging"
              className={`inline-flex min-h-11 items-center gap-2 underline decoration-black/30 underline-offset-4 hover:decoration-black focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] ${LABEL}`}
            >
              Moving guides in the docs{" "}
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </Link>
          </div>
        </div>
        <div className="border-t-2 border-[#090909]">
          {items.map((f, i) => (
            <details
              key={f.q}
              open={i === 0}
              className="group border-b border-black/25 [interpolate-size:allow-keywords] [&::details-content]:h-0 [&::details-content]:overflow-hidden [&::details-content]:transition-[height,content-visibility] [&::details-content]:duration-300 [&::details-content]:ease-out [&::details-content]:[transition-behavior:allow-discrete] motion-reduce:[&::details-content]:transition-none open:[&::details-content]:h-auto"
            >
              <summary className="flex cursor-pointer list-none items-center gap-4 py-5 marker:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] [&::-webkit-details-marker]:hidden">
                <span className="flex-1 font-pixel text-[clamp(1.25rem,1.9vw,1.65rem)] leading-[1.1] tracking-[-0.04em]">
                  {f.q}
                </span>
                <Toggle />
              </summary>
              <p className="max-w-[60ch] translate-y-1 pb-6 text-base leading-7 text-black/75 opacity-0 transition-[opacity,translate] duration-300 ease-out group-open:translate-y-0 group-open:opacity-100 motion-reduce:transition-none">
                {f.a}
              </p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
