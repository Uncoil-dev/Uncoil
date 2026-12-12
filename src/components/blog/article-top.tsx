import Image from "next/image";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { DarkField } from "@/components/marketing/home/rounds/dark-field";
import { BODY, LABEL } from "@/components/marketing/home/ui";

const WRAP = "mx-auto w-full max-w-[1360px] px-5 md:px-10";

type TopProps = { title: string; excerpt: string; date: string; dateLabel: string; author?: string; minutes: number; topic?: string; image?: string; alt: string };

function Facts({ date, dateLabel, author, minutes, topic, tone }: Pick<TopProps, "date" | "dateLabel" | "author" | "minutes" | "topic"> & { tone: "ink" | "cream" }) {
  const dim = tone === "ink" ? "text-[#eceae3]/45" : "text-[#090909]/45";
  const parts = [topic, author, `${minutes} min read`].filter(Boolean) as string[];
  return (
    <p className={`flex flex-wrap items-center gap-x-3 gap-y-1 ${LABEL}`}>
      <time dateTime={date}>{dateLabel}</time>
      {parts.map((part) => (
        <span key={part} className="contents"><span aria-hidden="true" className={dim}>/</span><span>{part}</span></span>
      ))}
    </p>
  );
}

/**
 * The top of an article: a dark night panel with the plain facts (date, topic, author, reading time),
 * the title in cream pixel type and the excerpt. The post's own picture sits on a yellow hard shadow
 * and hangs out of the panel's bottom edge onto the reading sheet below.
 */
export function ArticleTop({ title, excerpt, image, alt, ...facts }: TopProps) {
  return (
    <header className="relative isolate text-[#eceae3]">
      <div className="absolute inset-x-0 top-0 -z-10 bg-[#090909]" style={{ bottom: image ? "34%" : 0 }} aria-hidden="true">
        <DarkField edges="top" />
      </div>
      <div className={`${WRAP} pt-12 md:pt-16`}>
        <Link href="/blog" className={`inline-flex min-h-11 items-center gap-2 text-[#eceae3]/65 transition-colors hover:text-[#eceae3] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f4d44d] ${LABEL}`}>
          <ArrowLeft className="size-3.5" aria-hidden="true" /> All articles
        </Link>
        <div className="mx-auto mt-8 max-w-[960px] md:mt-10">
          <Facts {...facts} tone="ink" />
          <h1 className="blog-post__title mt-5 text-balance font-pixel normal-case text-[clamp(2.3rem,5vw,4.4rem)] leading-[0.94] tracking-[-0.06em]">{title}</h1>
          <p className={`mt-6 max-w-[640px] text-pretty text-[#eceae3]/70 ${BODY}`}>{excerpt}</p>
        </div>
      </div>
      {image ? (
        <div className={`${WRAP} mt-10 pb-4 md:mt-14`}>
          <div className="relative mx-auto aspect-[16/9] max-w-[960px] border-2 border-[#090909] bg-[#090909] shadow-[8px_8px_0_0_#f4d44d] md:shadow-[12px_12px_0_0_#f4d44d]">
            <Image src={image} alt={alt} fill priority sizes="(min-width: 1024px) 960px, 100vw" className="object-cover" />
          </div>
        </div>
      ) : <div className="h-14 md:h-20" />}
    </header>
  );
}
