import Image from "next/image";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { GRID } from "@/components/marketing/home/paper";
import { BODY, LABEL } from "@/components/marketing/home/ui";
import type { Part } from "@/components/blog/article-parts";
import { PartBar } from "@/components/blog/part-bar";

type TopProps = { title: string; excerpt: string; date: string; dateLabel: string; author?: string; minutes: number; topic?: string; image?: string; alt: string; parts: Part[] };

const WRAP = "mx-auto w-full max-w-[1360px] px-5 md:px-10";

function Back({ tone }: { tone: "ink" | "cream" }) {
  const c = tone === "ink" ? "text-[#eceae3]/65 hover:text-[#eceae3]" : "text-[#090909]/65 hover:text-[#090909]";
  return (
    <Link href="/blog" className={`inline-flex min-h-11 items-center gap-2 transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f4d44d] ${c} ${LABEL}`}>
      <ArrowLeft className="size-3.5" aria-hidden="true" /> All articles
    </Link>
  );
}

function facts({ dateLabel, topic, author, minutes }: TopProps) {
  return [dateLabel, topic, author, `${minutes} min read`].filter(Boolean) as string[];
}

/**
 * The top of an article, read like a run: the title and excerpt, the plain facts, then one bar cut
 * into the article's parts (its steps), and the post's own picture wide below.
 */
export function ArticleRunTop(p: TopProps) {
  return (
    <header className="relative isolate overflow-hidden text-[#090909]" style={GRID}>
      <div className={`${WRAP} pt-12 md:pt-16`}>
        <Back tone="cream" />
        <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_380px] lg:items-end lg:gap-16">
          <h1 className="blog-post__title text-balance font-pixel normal-case text-[clamp(2.3rem,4.6vw,4.2rem)] leading-[0.94] tracking-[-0.06em]">{p.title}</h1>
          <p className={`text-pretty text-[#090909]/70 ${BODY}`}>{p.excerpt}</p>
        </div>
        <div className="mt-10 md:mt-14">
          <div className={`flex flex-wrap justify-between gap-x-6 gap-y-1 text-[#090909]/60 ${LABEL}`}>
            <span>{facts(p).slice(0, -1).join("  ·  ")}</span>
            <span>{p.parts.length} steps · {p.minutes} min</span>
          </div>
          <div className="mt-3"><PartBar parts={p.parts} /></div>
        </div>
      </div>
      {p.image ? (
        <div className={`${WRAP} mt-10 md:mt-12`}>
          <div className="relative aspect-[21/9] w-full overflow-hidden border-2 border-[#090909] bg-[#090909]">
            <Image src={p.image} alt={p.alt} fill priority sizes="100vw" className="object-cover" />
          </div>
        </div>
      ) : null}
    </header>
  );
}
