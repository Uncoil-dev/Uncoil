import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { appHref } from "@/lib/app-links";
import { CopyPromptButton } from "@/components/marketing/home/copy-prompt";
import { MAIL } from "@/components/marketing/home/founder";
import { INK_GRID, InkMarks } from "@/components/marketing/home/paper";
import { Band } from "@/components/marketing/home/rounds/dark-field";
import { BODY, LABEL, primary, secondary } from "@/components/marketing/home/ui";
import type { ListPost } from "./post-rows";

const Arrow = () => <ArrowRight className="size-4 shrink-0 transition-transform group-hover:translate-x-1 motion-reduce:transition-none" aria-hidden="true" />;

/**
 * The note from the builder, as on the homepage: a ruled card on a black hard shadow, signed.
 * On the blog it says who writes the articles and where to send a correction.
 */
export function WriterNote({ children, tags = [] }: { children: React.ReactNode; tags?: readonly string[] }) {
  return (
    <div className="border-2 border-[#090909] bg-[#eceae3] p-7 shadow-[10px_10px_0_0_#090909] md:p-10">
      <p className={`text-black/60 ${LABEL}`}>A note from the builder</p>
      <div className="mt-5 space-y-3 text-[17px] leading-8">{children}</div>
      <p className="mt-5 font-pixel text-4xl tracking-[-0.06em]">Kristoffer</p>
      <p className={`mt-6 flex flex-wrap items-center gap-x-6 gap-y-2 border-t-2 border-[#090909] pt-5 ${LABEL}`}>
        <a href={`mailto:${MAIL}`} className="inline-flex min-h-11 items-center border-b border-[#090909] hover:bg-[#f4d44d] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909]">{MAIL}</a>
        {tags.map((t) => (
          <span key={t} className="text-black/50">#{t}</span>
        ))}
      </p>
    </div>
  );
}

/**
 * The dark close, shaped like the homepage's last section: a two-line pixel headline, one
 * sentence, then cards and the two buttons. On an article the cards are what to read next.
 */
export function BlogEnd({ next = [] }: { next?: readonly ListPost[] }) {
  return (
    <section style={INK_GRID} className="relative isolate z-10 overflow-x-clip px-5 pb-24 pt-16 text-[#eceae3] md:px-10 md:pb-32 md:pt-24" aria-labelledby="blog-end-title">
      <InkMarks marks="blogEnd" />
      <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 -bottom-[132px] h-[264px] overflow-hidden">
        <Band at="mid" seed={17} rows={22} />
      </span>
      <div className="relative z-10 mx-auto w-full max-w-[1280px]">
        <div className="grid items-end gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-16">
          <h2 id="blog-end-title" className="font-pixel text-[clamp(2.6rem,5.6vw,5.5rem)] leading-[0.88] tracking-[-0.07em]">
            Now look at your own runs<span className="text-[#f4d44d]">.</span>
            <span className="block text-[#eceae3]/45">Free to start.</span>
          </h2>
          <p className={`max-w-[30rem] text-[#eceae3]/75 ${BODY}`}>
            Add two lines to your agent and Uncoil records every step it takes. When a run fails, it opens on the step that failed, with the error and what it cost.
          </p>
        </div>

        {next.length ? (
          <>
            <p className={`mt-12 text-[#eceae3]/55 md:mt-16 ${LABEL}`}>Read next</p>
            <ul className="mt-4 grid gap-3 md:grid-cols-3 md:gap-4">
              {next.map((p) => (
                <li key={p.slug}>
                  <Link href={`/blog/${p.slug}`} className="group flex h-full min-h-[120px] flex-col md:min-h-[180px] justify-between border-2 border-[#eceae3]/25 bg-[#090909] p-5 transition-[background-color,border-color,color,transform,box-shadow] duration-200 hover:-translate-x-0.5 hover:-translate-y-0.5 hover:border-[#eceae3] hover:bg-[#eceae3] hover:text-[#090909] hover:shadow-[8px_8px_0_0_#f4d44d] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f4d44d] motion-reduce:transition-none">
                    <span className="font-pixel text-[clamp(1.35rem,1.8vw,1.7rem)] leading-[1.02] tracking-[-0.05em] text-balance">{p.title}</span>
                    <span className={`mt-6 flex items-center justify-between opacity-60 ${LABEL}`}>
                      {p.label} · {p.minutes} min <Arrow />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </>
        ) : null}

        <div className="mt-12 flex flex-col items-start gap-4 sm:flex-row sm:flex-wrap sm:items-center md:mt-14">
          <Link href={appHref("/sign-up")} className={primary("ink")}>
            Start free <Arrow />
          </Link>
          <CopyPromptButton wide label="Copy the setup prompt" className={secondary("ink")} />
        </div>
      </div>
    </section>
  );
}
