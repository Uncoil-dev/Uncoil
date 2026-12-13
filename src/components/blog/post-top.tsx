import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { BODY, LABEL } from "@/components/marketing/home/ui";

/**
 * An article's top, drawn like the homepage hero: back link, the title as a big pixel headline,
 * the summary and the date line; the text starts right below, on the same sheet of paper.
 */
export function PostTop({
  title,
  excerpt,
  date,
  dateLabel,
  updated,
  updatedLabel,
  author,
  minutes,
}: {
  title: string;
  excerpt: string;
  date: string;
  dateLabel: string;
  /** Last edit, shown only when it falls on a later day than the publish date. */
  updated?: string;
  updatedLabel?: string;
  author?: string;
  minutes: number;
}) {
  const ends = /[.?!:]$/.test(title.trim());
  return (
    <header className="relative isolate overflow-hidden text-[#090909]">
      <div className="mx-auto w-full max-w-[1360px] px-5 pt-10 md:px-10 md:pt-16">
        <Link href="/blog" className={`inline-flex min-h-11 items-center gap-2 text-black/60 hover:text-black focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] ${LABEL}`}>
          <ArrowLeft className="size-3.5" aria-hidden="true" /> All articles
        </Link>
        <h1 className="mt-6 max-w-[20ch] font-pixel text-[clamp(2.5rem,5.4vw,5.25rem)] normal-case leading-[0.92] tracking-[-0.065em] text-balance md:mt-8">
          {title}
          {ends ? null : <span className="text-[#f4d44d] [text-shadow:3px_3px_0_#090909]">.</span>}
        </h1>
        <p className={`mt-6 max-w-[42rem] text-[#090909]/75 ${BODY}`}>{excerpt}</p>
        <p className={`mt-6 flex flex-wrap gap-x-5 gap-y-1 text-black/55 ${LABEL}`}>
          <span>Published <time dateTime={date}>{dateLabel}</time></span>
          {updated && updatedLabel && updatedLabel !== dateLabel ? (
            <span className="text-black/80">Updated <time dateTime={updated}>{updatedLabel}</time></span>
          ) : null}
          <span>{minutes} min read</span>
          {author ? <span>By {author}</span> : null}
        </p>
      </div>
      <div className="pb-12 md:pb-16" />
    </header>
  );
}
