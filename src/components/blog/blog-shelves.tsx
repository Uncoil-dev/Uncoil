import Image from "next/image";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { HeroMarks } from "@/components/marketing/home/hero";
import { BODY, LABEL, primary } from "@/components/marketing/home/ui";
import { topicName, type ListPost } from "./post-rows";
export { TopicShelf } from "./topic-shelf";

// The blog's front page as a newsroom, drawn with the homepage's parts: a short pixel headline
// with the topics as a row of tabs, the newest article large in the homepage's dark frame beside a
// ruled list of the latest, then one shelf of articles per topic.

const WRAP = "mx-auto w-full max-w-[1280px]";
const Arrow = () => <ArrowRight className="size-4 shrink-0 transition-transform group-hover:translate-x-1 motion-reduce:transition-none" aria-hidden="true" />;
const ring = "focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#090909]";
export { topicId } from "./topic-shelf";
import { topicId } from "./topic-shelf";

export type { Topic } from "./topic-shelf";
import type { Topic } from "./topic-shelf";

/** Headline, topic tabs, the newest article large and the next five as a ruled list. */
export function BlogTop({ total, lead, latest, topics }: { total: number; lead?: ListPost; latest: readonly ListPost[]; topics: readonly Topic[] }) {
  return (
    <section className="relative isolate overflow-hidden px-5 text-[#090909] md:px-10" aria-labelledby="blog-title">
      <HeroMarks />
      <div className={`${WRAP} pt-12 md:pt-16`}>
        <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-4">
          <h1 id="blog-title" className="font-pixel text-[clamp(3rem,6vw,5.75rem)] normal-case leading-[0.88] tracking-[-0.07em]">
            The Uncoil blog<span className="text-[#f4d44d] [text-shadow:3px_3px_0_#090909]">.</span>
          </h1>
          <p className={`max-w-[28rem] text-[#090909]/70 ${BODY}`}>{total} articles on tracing, testing and paying for AI agents, written while building Uncoil.</p>
        </div>
        <nav aria-label="Topics" className="mt-8 flex gap-x-6 overflow-x-auto border-y-2 border-[#090909] md:mt-10">
          <a href="#all" className={`relative flex min-h-12 shrink-0 items-center text-[#090909] ${LABEL} ${ring}`}>
            All {total}
            <span className="absolute inset-x-0 bottom-2 h-[2px] bg-[#f4d44d]" />
          </a>
          {topics.map((t) => (
            <a key={t.name} href={`#${topicId(t.name)}`} className={`flex min-h-12 shrink-0 items-center text-[#090909]/60 hover:text-[#090909] ${LABEL} ${ring}`}>
              {topicName(t.name)} <span className="ml-1.5 text-[#090909]/40">{t.posts.length}</span>
            </a>
          ))}
          <a href="/blog/rss.xml" className={`ml-auto flex min-h-12 shrink-0 items-center text-[#090909]/60 underline underline-offset-4 hover:text-[#090909] ${LABEL} ${ring}`}>RSS</a>
        </nav>

        {lead ? (
          <div className="grid gap-10 pb-16 pt-10 md:pb-20 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] lg:gap-14">
            <Link href={`/blog/${lead.slug}`} className={`group block ${ring}`}>
              <div className="border-2 border-[#090909] bg-[#0c0c0b] shadow-[10px_10px_0_0_#f4d44d] transition-[box-shadow,transform] duration-200 group-hover:-translate-x-0.5 group-hover:-translate-y-0.5 group-hover:shadow-[14px_14px_0_0_#f4d44d] motion-reduce:transition-none">
                <div className={`flex min-h-10 items-center justify-between border-b-2 border-[#eceae3]/15 px-4 text-[#eceae3]/60 ${LABEL}`}>
                  <span>Newest</span>
                  <span>{lead.minutes} min read</span>
                </div>
                <div className="relative aspect-[16/9]">
                  {lead.image ? <Image src={lead.image} alt={lead.alt || ""} fill priority sizes="(min-width: 1024px) 740px, 100vw" className="object-cover" /> : null}
                </div>
              </div>
              <p className={`mt-7 text-black/55 ${LABEL}`}>{lead.label}{lead.categories[0] ? ` · ${topicName(lead.categories[0])}` : ""}</p>
              <h2 className="mt-3 font-pixel text-[clamp(2rem,3.4vw,3.25rem)] leading-[0.95] tracking-[-0.06em] text-balance">
                <span className="bg-[linear-gradient(#f4d44d,#f4d44d)] bg-[length:0%_40%] bg-left-bottom bg-no-repeat box-decoration-clone transition-[background-size] duration-300 group-hover:bg-[length:100%_40%] motion-reduce:transition-none">{lead.title}</span>
              </h2>
              <p className="mt-4 max-w-[40rem] text-[16px] leading-7 text-black/70">{lead.excerpt}</p>
            </Link>
            <div>
              <p className={`flex items-center gap-4 ${LABEL}`}>
                <span>Latest</span>
                <span aria-hidden="true" className="h-px flex-1 bg-[#090909]" />
              </p>
              <ol className="mt-2">
                {latest.map((p) => (
                  <li key={p.slug} className="border-b border-black/20">
                    <Link href={`/blog/${p.slug}`} className={`group grid grid-cols-[minmax(0,1fr)_5.5rem] gap-4 py-4 ${ring}`}>
                      <span>
                        <span className={`block text-black/50 ${LABEL}`}>{p.label} · {p.minutes} min</span>
                        <span className="mt-1.5 block font-pixel text-[1.3rem] leading-[1.08] tracking-[-0.04em]">
                          <span className="bg-[linear-gradient(#f4d44d,#f4d44d)] bg-[length:0%_45%] bg-left-bottom bg-no-repeat box-decoration-clone transition-[background-size] duration-300 group-hover:bg-[length:100%_45%] motion-reduce:transition-none">{p.title}</span>
                        </span>
                      </span>
                      <span className="relative mt-1 aspect-[4/3] border-2 border-[#090909] bg-[#151513]">
                        {p.image ? <Image src={p.image} alt="" fill sizes="88px" className="object-cover" /> : null}
                      </span>
                    </Link>
                  </li>
                ))}
              </ol>
              <a href="#all" className={`group mt-6 w-full sm:w-auto ${primary("cream")}`}>Every article <Arrow /></a>
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}

