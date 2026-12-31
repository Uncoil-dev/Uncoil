import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { appHref } from "@/lib/app-links";
import { MAIL } from "@/components/marketing/home/founder";
import { INK_GRID, InkMarks } from "@/components/marketing/home/paper";
import { Band } from "@/components/marketing/home/rounds/dark-field";
import { BODY, LABEL, primary, secondary } from "@/components/marketing/home/ui";
import { PLACES } from "./about-data";

/**
 * How to reach the builder: a signed note with the email address and a free start on the left,
 * the public places to find the code and packages on the right, and a line for anyone who came
 * looking for another company called Uncoil, with the legal note about the former name.
 */
export function AboutClosing({ profiles }: { profiles: readonly string[] }) {
  return (
    <section data-doc-grid="" style={INK_GRID} className="relative isolate z-10 overflow-x-clip px-5 pb-24 pt-16 text-[#eceae3] md:px-10 md:pb-32 md:pt-24" aria-labelledby="about-reach">
      <InkMarks marks="aboutClose" />
      {/* The timeline above is dark too: one band crosses that join, thickest on it. */}
      <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 -top-[132px] h-[264px] overflow-hidden">
        <Band at="mid" seed={19} rows={22} />
      </span>
      {/* One pixel band across the join with the footer, thinning both ways, so neither edge is flat. */}
      <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 -bottom-[132px] h-[264px] overflow-hidden">
        <Band at="mid" seed={17} rows={22} />
      </span>
      <div className="relative z-10 mx-auto grid w-full max-w-[1280px] grid-cols-[minmax(0,1fr)] gap-14 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-16">
        <div>
          <h2 id="about-reach" className="font-pixel text-[clamp(2.6rem,5.6vw,5.5rem)] leading-[0.88] tracking-[-0.07em]">
            Write to me<span className="text-[#f4d44d]">.</span>
            <span className="block text-[#eceae3]/45">I write back.</span>
          </h2>
          <p className={`mt-8 max-w-[34rem] text-[#eceae3]/75 ${BODY}`}>
            It&apos;s still just me. If something&apos;s broken, confusing or missing, email me. I&apos;m the one who reads it, and the one who fixes it. If you&apos;d rather not set it up alone, I&apos;ll do it with you.
          </p>
          <p className="mt-6 font-pixel text-4xl tracking-[-0.06em]">Kristoffer</p>
          <div className="mt-10 flex flex-col items-start gap-4 sm:flex-row sm:flex-wrap sm:items-center">
            <a href={`mailto:${MAIL}`} className={primary("ink")}>
              Email {MAIL} <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
            </a>
            <Link href={appHref("/sign-up")} className={secondary("ink")}>Start free, no card</Link>
          </div>
          <Link href="/contact" className="mt-6 inline-flex min-h-11 items-center text-[15px] text-[#eceae3]/65 underline decoration-[#eceae3]/30 underline-offset-4 hover:text-[#f4d44d] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f4d44d]">
            Other ways to reach us
          </Link>
        </div>

        <div className="lg:pt-4">
          <h3 className={`text-[#eceae3]/60 ${LABEL}`}>Find the code</h3>
          <ul className="mt-4 grid grid-cols-[minmax(0,1fr)] gap-3">
            {PLACES.map(([where, name, cmd], i) => (
              <li key={where}>
                <a href={profiles[i]} rel="noopener" className="group block border-2 border-[#eceae3]/30 px-5 py-4 transition-colors hover:border-[#eceae3] hover:bg-[#eceae3] hover:text-[#090909] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f4d44d]">
                  <span className="flex items-baseline justify-between gap-4">
                    <span className="font-pixel text-2xl leading-none tracking-[-0.05em]">{name}</span>
                    <span className={`opacity-60 ${LABEL}`}>{where}</span>
                  </span>
                  <code className="mt-2 block overflow-x-auto whitespace-nowrap font-mono text-[12px] opacity-75 sm:text-[13px]">{cmd}</code>
                </a>
              </li>
            ))}
          </ul>
          <div className="mt-8 border-l-2 border-[#eceae3]/30 pl-4">
            <h3 className={`text-[#eceae3]/60 ${LABEL}`}>Looking for another Uncoil?</h3>
            <p className="mt-2 text-[15px] leading-6 text-[#eceae3]/70">
              The name is shared by other companies. This site, uncoil.dev, is the AI agent observability product. If you searched for something unrelated to AI agents, you may be looking for a different business.
            </p>
            <p className="mt-3 text-[13px] leading-5 text-[#eceae3]/55">
              Uncoil, formerly Tracify – not affiliated with Tracify GmbH (
              <a href="https://tracify.ai/" target="_blank" rel="noopener noreferrer" className="underline decoration-[#eceae3]/30 underline-offset-2 hover:text-[#f4d44d]">tracify.ai</a>).
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
