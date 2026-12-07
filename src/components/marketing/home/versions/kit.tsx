import type { ReactNode } from "react";

export { Mark, NS_BODY, NS_H2, NS_KICKER, NsSection } from "../new-sections/kit";

/** The one failed step of an example run is red; nothing else on the page uses it. */
export const FAIL = "#ff4d3d";

/**
 * A product window: a thin title bar over a dark panel, used to show a real-looking piece of the
 * product (a trace, a cause card, a cost chart) the way the product draws it.
 */
export function Window({ title, meta, children, className = "" }: { title: string; meta?: string; children: ReactNode; className?: string }) {
  return (
    <figure className={`min-w-0 border border-[#eceae3]/25 bg-[#111110] shadow-[8px_8px_0_0_#eceae3]/10 ${className}`}>
      <figcaption className="flex items-center justify-between gap-4 border-b border-[#eceae3]/15 px-4 py-2.5 font-mono text-[11px] text-[#eceae3]/70">
        <span className="flex items-center gap-2">
          <span className="size-2 bg-[#f4d44d]" aria-hidden="true" />
          {title}
        </span>
        {meta ? <span className="truncate">{meta}</span> : null}
      </figcaption>
      {children}
    </figure>
  );
}

/** A one-line honest caption under a mock: says it is example data. */
export function Caption({ children }: { children: ReactNode }) {
  return <p className="mt-3 font-mono text-[11px] text-[#eceae3]/55">{children}</p>;
}
