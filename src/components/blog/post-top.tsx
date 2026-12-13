import Image from "next/image";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { UncoilMark } from "@/components/brand/uncoil-mark";
import { HeroMarks, PAPER } from "@/components/marketing/home/hero";
import { GRAIN } from "@/components/marketing/home/paper";
import { BODY, LABEL } from "@/components/marketing/home/ui";

/**
 * An article's top, drawn like the homepage hero: back link, the title as a big pixel headline,
 * the summary, then the article's own picture in the homepage's dark frame on a yellow hard shadow.
 */
export function PostTop({
  title,
  excerpt,
  date,
  dateLabel,
  author,
  minutes,
  topic,
  parts,
  image,
  alt,
}: {
  title: string;
  excerpt: string;
  date: string;
  dateLabel: string;
  author?: string;
  minutes: number;
  topic?: string;
  parts: number;
  image?: string;
  alt: string;
}) {
  const ends = /[.?!:]$/.test(title.trim());
  return (
    <header className="relative isolate overflow-hidden text-[#090909]" style={PAPER}>
      <span aria-hidden="true" className="pointer-events-none absolute inset-0 -z-20" style={GRAIN} />
      <HeroMarks />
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
          <time dateTime={date}>{dateLabel}</time>
          <span>{minutes} min read</span>
          {author ? <span>By {author}</span> : null}
        </p>
      </div>
      {image ? (
        <div className="mx-auto mt-12 w-full max-w-[1360px] px-5 pb-14 md:mt-14 md:px-10 md:pb-20">
          <figure className="max-w-[1120px] border-2 border-[#090909] bg-[#0c0c0b] text-[#eceae3] shadow-[10px_10px_0_0_#f4d44d] md:shadow-[14px_14px_0_0_#f4d44d]">
            <figcaption className="flex min-h-11 items-center justify-between gap-3 border-b-2 border-[#eceae3]/15 pr-4">
              <span className="flex items-center self-stretch">
                <span className="flex items-center self-stretch border-r-2 border-[#eceae3]/15 px-4" aria-hidden="true"><UncoilMark className="h-3" /></span>
                {topic ? <span className={`px-4 text-[#eceae3]/70 ${LABEL}`}>{topic}</span> : null}
              </span>
              <span className={`text-[#eceae3]/50 ${LABEL}`}>{parts > 1 ? `${parts} parts · ` : ""}{minutes} min</span>
            </figcaption>
            <div className="relative aspect-[16/9] bg-[#151513]">
              <Image src={image} alt={alt} fill priority sizes="(min-width: 1180px) 1100px, 100vw" className="object-cover" />
            </div>
          </figure>
        </div>
      ) : (
        <div className="pb-14 md:pb-20" />
      )}
    </header>
  );
}
