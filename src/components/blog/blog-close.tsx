import Image from "next/image";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { appHref } from "@/lib/app-links";
import { CopyPromptButton } from "@/components/marketing/home/copy-prompt";
import { INK_GRID, InkMarks } from "@/components/marketing/home/paper";
import { Band } from "@/components/marketing/home/rounds/dark-field";
import { BODY, LABEL, primary, secondary } from "@/components/marketing/home/ui";

export type ReadNext = { href: string; title: string; sub?: string; image?: string };

const ring = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f4d44d]";

/**
 * The end of every blog page, in the shape of the homepage's closing: a dark sheet with the start
 * free line and its two actions on the left, and what to read next on the right, each with its
 * picture when it has one. A pixel band crosses the join into the footer.
 */
export function BlogClose({ heading, label, items }: { heading: string; label: string; items: readonly ReadNext[] }) {
  return (
    <section data-doc-grid="" style={INK_GRID} className="relative isolate z-10 overflow-x-clip px-5 pb-24 pt-16 text-[#eceae3] md:px-10 md:pb-32 md:pt-24" aria-labelledby="blog-close-title">
      <InkMarks marks="blogEnd" />
      <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 -bottom-[132px] h-[264px] overflow-hidden">
        <Band at="mid" seed={17} rows={22} />
      </span>
      <div className="relative z-10 mx-auto grid w-full max-w-[1280px] gap-14 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-20">
        <div>
          <h2 id="blog-close-title" className="font-pixel text-[clamp(2.6rem,5vw,5rem)] leading-[0.88] tracking-[-0.07em]">
            Now watch your own<span className="text-[#f4d44d]">.</span>
          </h2>
          <p className={`mt-6 max-w-[28rem] text-[#eceae3]/75 ${BODY}`}>Free to start, no card. Your first run shows up minutes after you add the SDK.</p>
          <div className="mt-8 flex flex-col items-start gap-4 sm:flex-row sm:flex-wrap">
            <Link href={appHref("/sign-up")} className={primary("ink")}>
              Start free <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
            </Link>
            <CopyPromptButton label="Copy the setup prompt" className={secondary("ink")} />
          </div>
        </div>
        <nav aria-label={label}>
          <p className={`text-[#eceae3]/55 ${LABEL}`}>{heading}</p>
          <ul className="mt-5 border-t-2 border-[#eceae3]">
            {items.map(({ href, title, sub, image }) => (
              <li key={href} className="border-b-2 border-[#eceae3]/25">
                <Link href={href} className={`group grid grid-cols-[minmax(0,1fr)_auto] items-center gap-5 py-5 transition-[background-color,color,padding] duration-300 hover:bg-[#eceae3] hover:px-4 hover:text-[#090909] sm:grid-cols-[112px_minmax(0,1fr)_auto] ${ring}`}>
                  {image ? (
                    <span className="relative hidden aspect-[16/9] border-2 border-[#eceae3]/25 bg-[#090909] sm:block" aria-hidden="true">
                      <Image src={image} alt="" fill sizes="112px" className="object-cover" />
                    </span>
                  ) : (
                    <span className="hidden sm:block" aria-hidden="true" />
                  )}
                  <span className="min-w-0">
                    <span className="block text-balance font-pixel text-[1.4rem] leading-[1.02] tracking-[-0.05em] md:text-[1.6rem]">{title}</span>
                    {sub ? <span className="mt-2 block text-[15px] opacity-65">{sub}</span> : null}
                  </span>
                  <ArrowRight className="size-4 shrink-0 transition-transform group-hover:translate-x-1 motion-reduce:transition-none" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </section>
  );
}
