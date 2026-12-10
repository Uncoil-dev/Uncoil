import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { appHref } from "@/lib/app-links";
import { BODY, H2, H3, LABEL, SECTION, WRAP } from "@/components/marketing/home/ui";
import { PRINCIPLES } from "./about-data";
import { PixelIcon } from "./pixel-icon";

/**
 * What decides what gets built: three rules written on one ruled sheet, each row with its pixel
 * icon and name, the rule in a sentence, and a link to where you can check it holds.
 */
export function AboutRules() {
  return (
    <section aria-labelledby="about-rules" className={`relative text-[#090909] ${SECTION}`}>
      <div className={`${WRAP} grid gap-10 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:gap-14`}>
        <div className="lg:pt-2">
          <h2 id="about-rules" className={H2}>Three rules I build by.</h2>
          <p className={`mt-8 max-w-md text-black/75 ${BODY}`}>When a feature idea comes in, it has to pass all three. Each one links to where you can check it.</p>
        </div>
        {/* One sheet of paper, ruled, with a margin line: the rules are written on it, not in boxes. */}
        <ol className="relative border-2 border-[#090909] bg-[#eceae3] shadow-[10px_10px_0_0_#090909]">
          <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-16 w-px bg-[#090909]/25 md:left-24" />
          {PRINCIPLES.map((p, i) => (
            <li key={p.name} className={`grid grid-cols-[4rem_1fr] md:grid-cols-[6rem_1fr] ${i ? "border-t border-[#090909]/25" : ""}`}>
              <span className="flex justify-center pt-7 md:pt-9">
                <PixelIcon icon={p.icon} className="size-9 md:size-11" />
              </span>
              <div className="px-5 py-6 md:px-9 md:py-8">
                <h3 className={`${H3} !text-[clamp(1.7rem,2.6vw,2.5rem)]`}>{p.name}</h3>
                <p className="mt-3 max-w-[52ch] text-[15px] leading-7 text-black/75 md:text-base">{p.text}</p>
                <Link
                  href={p.href.startsWith("/demo") ? appHref(p.href) : p.href}
                  className={`mt-4 inline-flex min-h-11 items-center gap-2 border-b border-[#090909] hover:bg-[#f4d44d] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] ${LABEL}`}
                >
                  {p.proof} <ArrowRight className="size-3.5" aria-hidden="true" />
                </Link>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
