"use client";

import Image from "next/image";
import Link from "next/link";
import { useMemo, useState } from "react";
import { ArrowRight, Search } from "lucide-react";
import { UncoilMark } from "@/components/brand/uncoil-mark";
import { HeroMarks, PAPER } from "@/components/marketing/home/hero";
import { GRAIN } from "@/components/marketing/home/paper";
import { BODY, H2, LABEL, primary } from "@/components/marketing/home/ui";
import { PostRows, topicName, type ListPost } from "./post-rows";

// The blog's front page, drawn like the homepage hero: a plain pixel headline on the drafting
// sheet, then one wide dark frame on a yellow hard shadow. Where the homepage frame holds the live
// demo, this one holds an article; its tabs switch between the newest article and the newest in
// each of the biggest topics.

const WRAP = "mx-auto w-full max-w-[1360px] px-5 md:px-10";
const Arrow = () => <ArrowRight className="size-4 shrink-0 transition-transform group-hover:translate-x-1 motion-reduce:transition-none" aria-hidden="true" />;

export type Shelf = { name: string; post: ListPost };

export function BlogFront({ total, shelves }: { total: number; shelves: readonly Shelf[] }) {
  const [tab, setTab] = useState(0);
  const shelf = shelves[tab] ?? shelves[0];
  return (
    <section className="relative isolate overflow-hidden text-[#090909]" style={PAPER} aria-labelledby="blog-title">
      <span aria-hidden="true" className="pointer-events-none absolute inset-0 -z-20" style={GRAIN} />
      <HeroMarks />
      <div className={`${WRAP} pt-16 md:pt-24`}>
        <h1 id="blog-title" className="max-w-[14ch] font-pixel text-[clamp(3rem,7vw,7rem)] normal-case leading-[0.88] tracking-[-0.07em]">
          Notes on agents that break<span className="text-[#f4d44d] [text-shadow:3px_3px_0_#090909]">.</span>
        </h1>
        <p className={`mt-6 max-w-[34rem] text-[#090909]/75 ${BODY}`}>
          {total} articles on tracing, testing and paying for AI agents, written while building Uncoil.
        </p>
        <div className="mt-8 flex flex-col gap-4 sm:flex-row sm:items-center">
          <a href="#all" className={`w-full sm:w-auto ${primary("cream")}`}>
            See all {total} <Arrow />
          </a>
          <a href="/blog/rss.xml" className="inline-flex min-h-11 items-center gap-2 px-2 font-mono text-[11px] uppercase tracking-[0.14em] text-[#090909]/75 underline decoration-[#090909]/30 underline-offset-4 hover:text-[#090909] focus-visible:outline-2 focus-visible:outline-[#090909]">
            Or follow the RSS feed
          </a>
        </div>
      </div>

      {shelf ? (
        <div className="mx-auto mt-14 w-full max-w-[1360px] px-5 pb-16 md:px-6 md:pb-24">
          <div className="border-2 border-[#090909] bg-[#0c0c0b] text-[#eceae3] shadow-[10px_10px_0_0_#f4d44d] md:shadow-[14px_14px_0_0_#f4d44d]">
            <div className="flex items-center border-b-2 border-[#eceae3]/15">
              <span className="flex min-h-11 items-center self-stretch border-r-2 border-[#eceae3]/15 px-4" aria-hidden="true"><UncoilMark className="h-3" /></span>
              <div role="tablist" aria-label="Show the newest article in" className="flex min-w-0 overflow-x-auto">
                {shelves.map((s, i) => (
                  <button key={s.name} type="button" role="tab" aria-selected={i === tab} onClick={() => setTab(i)} className={`relative min-h-11 shrink-0 px-3 font-mono text-[11px] uppercase tracking-[0.14em] transition-colors focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-[#f4d44d] sm:px-4 ${i === tab ? "text-[#eceae3]" : "text-[#eceae3]/50 hover:text-[#eceae3]"}`}>
                    {s.name}
                    {i === tab && <span className="absolute inset-x-3 -bottom-[2px] h-[2px] bg-[#f4d44d]" />}
                  </button>
                ))}
              </div>
            </div>
            <Link href={`/blog/${shelf.post.slug}`} className="group grid focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-[#f4d44d] lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
              <div className="relative aspect-[16/9] overflow-hidden border-b-2 border-[#eceae3]/15 bg-[#151513] lg:border-b-0 lg:border-r-2">
                {shelf.post.image ? (
                  <Image key={shelf.post.slug} src={shelf.post.image} alt={shelf.post.alt || ""} fill priority sizes="(min-width: 1024px) 760px, 100vw" className="object-cover transition-transform duration-500 group-hover:scale-[1.02] motion-reduce:transition-none" />
                ) : null}
              </div>
              <div className="flex min-w-0 flex-col justify-between gap-8 p-6 md:p-10">
                <div>
                  <p className={`text-[#eceae3]/55 ${LABEL}`}>{shelf.post.label} · {shelf.post.minutes} min read</p>
                  <h2 className="mt-5 font-pixel text-[clamp(1.9rem,3vw,3rem)] leading-[0.95] tracking-[-0.06em] text-balance">{shelf.post.title}</h2>
                  <p className="mt-5 line-clamp-4 text-[15px] leading-7 text-[#eceae3]/70">{shelf.post.excerpt}</p>
                </div>
                <span className={`w-fit ${primary("ink")}`}>Read it <Arrow /></span>
              </div>
            </Link>
          </div>
        </div>
      ) : null}
    </section>
  );
}

/** Every article in a two-column ruled index, with a search box and one tab per topic. */
export function ArticleIndex({ posts, topics }: { posts: readonly ListPost[]; topics: readonly string[] }) {
  const [query, setQuery] = useState("");
  const [topic, setTopic] = useState<string | null>(null);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return posts.filter((p) => (!topic || p.categories.includes(topic)) && (!q || `${p.title} ${p.excerpt}`.toLowerCase().includes(q)));
  }, [posts, query, topic]);
  const tab = (on: boolean) =>
    `relative min-h-11 shrink-0 px-1 font-mono text-[11px] uppercase tracking-[0.14em] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] ${on ? "text-[#090909]" : "text-[#090909]/50 hover:text-[#090909]"}`;
  return (
    <section id="all" className="scroll-mt-16 px-5 py-14 text-[#090909] md:px-10 md:py-20" aria-labelledby="all-title">
      <div className="mx-auto w-full max-w-[1280px]">
        <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-6">
          <h2 id="all-title" className={H2}>All articles<span className="text-[#f4d44d] [text-shadow:3px_3px_0_#090909]">.</span></h2>
          <label className="flex min-h-12 w-full items-center gap-3 border-2 border-[#090909] bg-[#eceae3] px-4 shadow-[5px_5px_0_0_#090909] focus-within:outline-2 focus-within:outline-offset-4 focus-within:outline-[#090909] sm:w-[22rem]">
            <Search className="size-4 shrink-0" aria-hidden="true" />
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search articles" placeholder="Search articles" className="min-w-0 flex-1 bg-transparent font-mono text-[13px] outline-none placeholder:text-[#090909]/45" />
          </label>
        </div>
        <div role="group" aria-label="Topic" className="mt-8 flex gap-6 overflow-x-auto">
          <button type="button" aria-pressed={!topic} onClick={() => setTopic(null)} className={tab(!topic)}>
            All {posts.length}
            {!topic && <span className="absolute inset-x-0 bottom-1 h-[2px] bg-[#f4d44d]" />}
          </button>
          {topics.map((t) => (
            <button key={t} type="button" aria-pressed={topic === t} onClick={() => setTopic(topic === t ? null : t)} className={tab(topic === t)}>
              {topicName(t)}
              {topic === t && <span className="absolute inset-x-0 bottom-1 h-[2px] bg-[#f4d44d]" />}
            </button>
          ))}
        </div>
        {shown.length ? (
          <PostRows posts={shown} className="mt-3" />
        ) : (
          <p className="mt-3 border-y border-[#090909] py-6 text-[15px] text-[#090909]/70">No article matches that. Try a shorter word.</p>
        )}
      </div>
    </section>
  );
}
