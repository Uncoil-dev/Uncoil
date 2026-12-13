"use client";

import { useEffect, useMemo, useState } from "react";
import { Search } from "lucide-react";
import { H2 } from "@/components/marketing/home/ui";
import { PostRows, topicName, type ListPost } from "./post-rows";

/** Every article in a two-column ruled index, with a search box and one tab per topic. */
export function ArticleIndex({ posts, topics }: { posts: readonly ListPost[]; topics: readonly string[] }) {
  const [query, setQuery] = useState("");
  const [topic, setTopic] = useState<string | null>(null);
  // A topic's "All articles" link lands here as #all-<topic> and opens the index on that topic.
  const topicKey = topics.join("|");
  useEffect(() => {
    const known = topicKey.split("|");
    const pick = () => {
      const m = /^#all-(.+)$/.exec(window.location.hash);
      if (m && known.includes(m[1])) {
        setTopic(m[1]);
        document.getElementById("all")?.scrollIntoView();
      }
    };
    pick();
    window.addEventListener("hashchange", pick);
    return () => window.removeEventListener("hashchange", pick);
  }, [topicKey]);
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
