import Image from "next/image";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { HeroMarks, PAPER } from "@/components/marketing/home/hero";
import { GRAIN } from "@/components/marketing/home/paper";
import { DarkField } from "@/components/marketing/home/rounds/dark-field";
import { BODY, LABEL } from "@/components/marketing/home/ui";

const WRAP = "mx-auto w-full max-w-[1360px] px-5 md:px-10";

/** The small corner ticks of a night panel, in cream. */
function Ticks() {
  const tick = "absolute size-3 border-[#eceae3]/40";
  return (
    <span aria-hidden="true">
      <span className={`${tick} left-3 top-3 border-l-2 border-t-2`} />
      <span className={`${tick} right-3 top-3 border-r-2 border-t-2`} />
    </span>
  );
}

/**
 * The top of an article, on the homepage's drafting sheet: a way back, the title in pixel type, the
 * excerpt and the plain facts (topic, date, author, reading time). Under it the post's own picture
 * sits on a dark panel on a yellow hard shadow and hangs out of the panel's bottom edge onto the
 * reading sheet below.
 */
export function ArticleTop({
  title,
  excerpt,
  date,
  dateLabel,
  author,
  minutes,
  topic,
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
  image?: string;
  alt: string;
}) {
  return (
    <header className="relative isolate overflow-hidden text-[#090909]" style={PAPER}>
      <span aria-hidden="true" className="pointer-events-none absolute inset-0 -z-20" style={GRAIN} />
      <HeroMarks />
      <div className={`${WRAP} pt-14 md:pt-20`}>
        <Link href="/blog" className={`inline-flex min-h-11 items-center gap-2 text-[#090909]/70 transition-colors hover:text-[#090909] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#090909] ${LABEL}`}>
          <ArrowLeft className="size-3.5" aria-hidden="true" /> All articles
        </Link>
        <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,8fr)_minmax(0,4fr)] lg:items-end lg:gap-16">
          <h1 className="blog-post__title max-w-5xl text-balance font-pixel normal-case text-[clamp(2.4rem,4.8vw,4.5rem)] leading-[0.92] tracking-[-0.065em]">{title}</h1>
          <div>
            <p className={`text-pretty text-[#090909]/75 ${BODY}`}>{excerpt}</p>
            <dl className={`mt-6 grid grid-cols-2 gap-x-6 gap-y-3 border-t-2 border-[#090909] pt-4 ${LABEL}`}>
              {topic ? (
                <div>
                  <dt className="text-[#090909]/50">Topic</dt>
                  <dd className="mt-1">{topic}</dd>
                </div>
              ) : null}
              <div>
                <dt className="text-[#090909]/50">Published</dt>
                <dd className="mt-1">
                  <time dateTime={date}>{dateLabel}</time>
                </dd>
              </div>
              {author ? (
                <div>
                  <dt className="text-[#090909]/50">By</dt>
                  <dd className="mt-1">{author}</dd>
                </div>
              ) : null}
              <div>
                <dt className="text-[#090909]/50">Read</dt>
                <dd className="mt-1">{minutes} min</dd>
              </div>
            </dl>
          </div>
        </div>
      </div>
      {image ? (
        <div className={`${WRAP} relative mt-12 md:mt-16`}>
          {/* The panel stops a third of the way up the picture, so the picture hangs out onto the paper. */}
          <div className="absolute inset-x-5 bottom-[28%] top-0 bg-[#090909] md:inset-x-10" aria-hidden="true">
            <DarkField edges="top" />
            <Ticks />
          </div>
          <div className="relative px-4 pt-8 sm:px-10 md:px-20 md:pt-14">
            <div className="relative mx-auto aspect-[16/9] max-w-[1000px] border-2 border-[#090909] bg-[#090909] shadow-[10px_10px_0_0_#f4d44d] md:shadow-[14px_14px_0_0_#f4d44d]">
              <Image src={image} alt={alt} fill priority sizes="(min-width: 1280px) 1000px, 100vw" className="object-cover" />
            </div>
          </div>
        </div>
      ) : (
        <div className="h-12 md:h-16" />
      )}
    </header>
  );
}
