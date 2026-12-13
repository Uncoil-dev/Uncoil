import Image from "next/image";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { HeroMarks } from "@/components/marketing/home/hero";
import { INK_GRID, InkMarks } from "@/components/marketing/home/paper";
import { BODY, LABEL, primary } from "@/components/marketing/home/ui";
import { topicName, type ListPost } from "./post-rows";

// The blog's front page as a newsroom, drawn with the homepage's parts: a short pixel headline
// with the topics as a row of tabs, the newest article large in the homepage's dark frame beside a
// ruled list of the latest, then one shelf of articles per topic.

const WRAP = "mx-auto w-full max-w-[1280px]";
const Arrow = () => <ArrowRight className="size-4 shrink-0 transition-transform group-hover:translate-x-1 motion-reduce:transition-none" aria-hidden="true" />;
const ring = "focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#090909]";
export const topicId = (slug: string) => `topic-${slug}`;

export type Topic = { name: string; posts: ListPost[] };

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

function Card({ p, on }: { p: ListPost; on: "ink" | "cream" }) {
  const ink = on === "ink";
  return (
    <Link href={`/blog/${p.slug}`} className={`group block focus-visible:outline-2 focus-visible:outline-offset-4 ${ink ? "focus-visible:outline-[#f4d44d]" : "focus-visible:outline-[#090909]"}`}>
      <span
        className={`relative block aspect-[16/9] border-2 transition-[box-shadow,transform] duration-200 group-hover:-translate-x-0.5 group-hover:-translate-y-0.5 motion-reduce:transition-none ${
          ink ? "border-[#eceae3]/25 bg-[#151513] group-hover:border-[#eceae3] group-hover:shadow-[8px_8px_0_0_#f4d44d]" : "border-[#090909] bg-[#151513] group-hover:shadow-[8px_8px_0_0_#090909]"
        }`}
      >
        {p.image ? <Image src={p.image} alt={p.alt || ""} fill sizes="(min-width: 1024px) 400px, (min-width: 640px) 50vw, 100vw" className="object-cover" /> : null}
      </span>
      <span className={`mt-4 block ${ink ? "text-[#eceae3]/55" : "text-black/55"} ${LABEL}`}>{p.label} · {p.minutes} min</span>
      <span className="mt-2 block font-pixel text-[clamp(1.3rem,1.8vw,1.6rem)] leading-[1.05] tracking-[-0.045em] text-balance">{p.title}</span>
    </Link>
  );
}

/** One topic: a chapter marker with the count and a link to all of it, then its newest three. */
export function TopicShelf({ topic, on = "cream" }: { topic: Topic; on?: "ink" | "cream" }) {
  const ink = on === "ink";
  const body = (
    <div className={WRAP}>
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
        <h2 className="font-pixel text-[clamp(2.2rem,4vw,3.75rem)] leading-[0.9] tracking-[-0.07em]">
          {topicName(topic.name)}<span className={ink ? "text-[#f4d44d]" : "text-[#f4d44d] [text-shadow:3px_3px_0_#090909]"}>.</span>
        </h2>
        <a href="#all" className={`group inline-flex min-h-11 items-center gap-2 underline underline-offset-4 ${ink ? "text-[#eceae3]/70 hover:text-[#eceae3]" : "text-black/70 hover:text-black"} ${LABEL}`}>
          {topic.posts.length} articles <Arrow />
        </a>
      </div>
      <ul className={`mt-8 grid gap-x-8 gap-y-10 border-t-2 pt-8 sm:grid-cols-2 lg:grid-cols-3 ${ink ? "border-[#eceae3]/25" : "border-[#090909]"}`}>
        {topic.posts.slice(0, 3).map((p) => (
          <li key={p.slug}><Card p={p} on={on} /></li>
        ))}
      </ul>
    </div>
  );
  return ink ? (
    <section id={topicId(topic.name)} style={INK_GRID} className="relative isolate scroll-mt-16 px-5 py-16 text-[#eceae3] md:px-10 md:py-24">
      <InkMarks marks="blogEnd" />
      <div className="relative z-10">{body}</div>
    </section>
  ) : (
    <section id={topicId(topic.name)} className="scroll-mt-16 px-5 py-14 text-[#090909] md:px-10 md:py-20">{body}</section>
  );
}
