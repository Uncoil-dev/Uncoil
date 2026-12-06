import type { ReactNode } from "react";

// Shared type for the trial sections: plain sans text, one sans headline size, yellow used as a
// highlighter on the few words that carry the point, mono only for numbers, ids and code.

export const NS_H2 = "font-sans text-[clamp(2rem,3.6vw,3.25rem)] font-semibold leading-[1.05] tracking-[-0.035em] text-balance";
export const NS_BODY = "font-sans text-[17px] leading-7 text-[#eceae3] md:text-lg md:leading-8";
export const NS_KICKER = "font-mono text-[11px] uppercase tracking-[0.16em] text-[#eceae3]/70";

/** A word or phrase marked with the yellow highlighter. */
export function Mark({ children }: { children: ReactNode }) {
  return <mark className="bg-[#f4d44d] px-1 text-[#090909] [box-decoration-break:clone]">{children}</mark>;
}

/** One section shell on the dark ground, with a cream hairline at the top. The section's h2 carries `${id}-title`. */
export function NsSection({ id, kicker, children }: { id: string; kicker: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="border-t border-[#eceae3]/15 bg-[#090909] px-5 py-16 text-[#eceae3] md:px-10 md:py-24">
      <div className="mx-auto w-full max-w-[1200px]">
        <p className={NS_KICKER}>{kicker}</p>
        {children}
      </div>
    </section>
  );
}
