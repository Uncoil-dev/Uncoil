"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ArrowRight, Search } from "lucide-react";
import { Eyebrow, Icon } from "@/components/marketing/feature/feature-page";
import type { IconName } from "@/components/marketing/feature/feature-icons";
import { BODY, H2, H3, HERO, LABEL, primary, secondary } from "@/components/marketing/home/ui";
import { Reveal } from "@/components/marketing/landing/reveal";
import { ShelfScene } from "./shelf-scene";

export type JournalPost = {
  slug: string;
  title: string;
  excerpt: string;
  date: string;
  label: string;
  minutes: number;
  categories: string[];
};

const WRAP = "mx-auto w-full max-w-[1360px] px-5 md:px-10";
const ring = "focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2";
const Arrow = () => <ArrowRight className="size-4 shrink-0 transition-transform group-hover:translate-x-1 motion-reduce:transition-none" aria-hidden="true" />;
const pretty = (value: string) => value.replace(/-/g, " ");

const TOPIC_ICONS: Record<string, IconName> = {
  "cost-management": "coin",
  engineering: "wrench",
  evaluation: "flask",
  evaluations: "flask",
  observability: "eye",
  operations: "gauge",
  performance: "clock",
  "platform-comparison": "split",
  security: "lock",
};
/** The pixel icon for a topic; topics without their own get the page icon. */
export const topicIcon = (name: string): IconName => TOPIC_ICONS[name] ?? "sheet";

/** The top: what this is and what is newest. The shelf holds one book per article and the robot brings in the newest. */
export function JournalHero({ posts, total }: { posts: JournalPost[]; total: number }) {
  const newest = posts[0];
  return (
    <header className="[overflow:clip] bg-[#090909] text-[#eceae3]">
      <div className={`${WRAP} pt-10 md:pt-14`}>
        <p className={`text-[#eceae3]/60 ${LABEL}`}>Blog · {total} articles</p>
        <div className="mt-4 grid items-end gap-8 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,0.75fr)] lg:gap-16">
          <h1 className={`${HERO} !text-[clamp(2.8rem,6vw,5.75rem)]`}>Notes from inside the agent loop.</h1>
          <div>
            <p className={`text-[#eceae3]/75 ${BODY}`}>How to trace, test and pay for AI agents in production, written while building Uncoil.</p>
            <div className="mt-7 flex flex-wrap gap-4">
              <a href="#archive" className={primary("ink")}>
                Browse all {total} <Arrow />
              </a>
              <Link href="/blog/rss.xml" className={secondary("ink")}>
                RSS feed
              </Link>
            </div>
          </div>
        </div>
      </div>
      {newest ? (
        <div className={`${WRAP} mt-10 pb-16 md:mt-14 md:pb-20`}>
          <div className="border-2 border-[#eceae3]">
            <ShelfScene minutes={posts.map((p) => p.minutes)} className="h-[212px] overflow-hidden md:h-[300px]" />
            <p className="border-t-2 border-[#eceae3] px-6 py-3 text-[14px] text-[#eceae3]/70 md:px-8">One book per article, and a taller book is a longer read. The robot is shelving the newest one, in yellow.</p>
            <Link href={`/blog/${newest.slug}`} className={`group grid gap-x-10 gap-y-4 border-t-2 border-[#eceae3] p-6 transition-colors duration-300 hover:bg-[#eceae3] hover:text-[#090909] md:p-8 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end ${ring} focus-visible:outline-[#f4d44d]`}>
              <span>
                <span className={`flex flex-wrap items-center gap-3 ${LABEL}`}>
                  <span className="bg-[#f4d44d] px-2 py-1 text-[#090909]">Newest</span>
                  <span className="opacity-70">
                    {newest.label} · {newest.minutes} min read
                  </span>
                </span>
                <span className={`mt-4 block max-w-4xl ${H3}`}>{newest.title}</span>
                <span className="mt-3 line-clamp-2 block max-w-3xl text-[15px] leading-6 opacity-75">{newest.excerpt}</span>
              </span>
              <span className={`flex items-center gap-2 ${LABEL}`}>
                Read it <Arrow />
              </span>
            </Link>
          </div>
        </div>
      ) : null}
    </header>
  );
}

export type JournalTopic = { name: string; count: number; posts: JournalPost[] };

/** Which article fits my problem: four topics, and the three newest articles of the one picked. */
export function TopicStory({ topics }: { topics: JournalTopic[] }) {
  const [active, setActive] = useState(0);
  const current = topics[active] ?? topics[0];
  if (!current) return null;

  return (
    <section className="bg-[#090909] pb-16 text-[#eceae3] md:pb-24" aria-labelledby="topics">
      <div className={WRAP}>
        <Eyebrow on="ink">Start with a problem</Eyebrow>
        <h2 id="topics" className={`mt-6 max-w-4xl ${H2}`}>
          Pick the one you have today.
        </h2>
        <Reveal className="mt-10">
          <div role="tablist" aria-label="Topics" className="grid grid-cols-2 border-l-2 border-t-2 border-[#eceae3] lg:grid-cols-4">
            {topics.map((t, i) => (
              <button
                key={t.name}
                type="button"
                role="tab"
                id={`topic-tab-${i}`}
                aria-selected={active === i}
                aria-controls="topic-panel"
                onClick={() => setActive(i)}
                className={`flex items-center gap-4 border-b-2 border-r-2 border-[#eceae3] p-4 text-left max-sm:flex-col max-sm:items-start transition-colors duration-300 md:p-6 ${active === i ? "bg-[#eceae3] text-[#090909]" : "hover:bg-[#eceae3]/10"} ${ring} focus-visible:outline-[#f4d44d]`}
              >
                <Icon name={topicIcon(t.name)} size={48} />
                <span className="min-w-0">
                  <span className="block font-pixel text-[1.35rem] capitalize leading-none tracking-[-0.05em] md:text-[1.9rem]">{pretty(t.name)}</span>
                  <span className={`mt-2 block opacity-60 ${LABEL}`}>{t.count} articles</span>
                </span>
              </button>
            ))}
          </div>
          <div id="topic-panel" role="tabpanel" aria-labelledby={`topic-tab-${active}`}>
          <ul className="grid border-l-2 border-[#eceae3] lg:grid-cols-3">
            {current.posts.map((p) => (
              <li key={p.slug} className="border-b-2 border-r-2 border-[#eceae3]">
                <Link href={`/blog/${p.slug}`} className={`group flex h-full flex-col p-6 transition-colors duration-300 hover:bg-[#eceae3] hover:text-[#090909] md:p-7 lg:min-h-[15rem] ${ring} focus-visible:outline-[#f4d44d]`}>
                  <span className={`opacity-60 ${LABEL}`}>
                    {p.label} · {p.minutes} min
                  </span>
                  <span className="mt-4 block text-balance font-pixel text-[1.6rem] leading-[1] tracking-[-0.05em]">{p.title}</span>
                  <span className={`mt-auto flex items-center gap-2 pt-8 ${LABEL}`}>
                    Read it <Arrow />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          </div>
        </Reveal>
      </div>
    </section>
  );
}

const ARCHIVE_PREVIEW = 15;

/** Every article, newest first. Each one is a span whose length is its reading time. */
export function TraceArchive({ posts, categories }: { posts: JournalPost[]; categories: string[] }) {
  const [query, setQuery] = useState("");
  const [topic, setTopic] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [shortest, longest] = useMemo(() => [Math.min(...posts.map((p) => p.minutes)), Math.max(...posts.map((p) => p.minutes), 1)], [posts]);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return posts.filter((p) => (!topic || p.categories.includes(topic)) && (!q || `${p.title} ${p.categories.join(" ")}`.toLowerCase().includes(q)));
  }, [posts, query, topic]);
  // Show the newest posts first; every link stays in the page for crawlers.
  const collapsed = !showAll && !query.trim() && !topic && shown.length > ARCHIVE_PREVIEW;
  const chip = (on: boolean) => `min-h-9 border-2 border-[#090909] px-3 transition-colors duration-300 ${on ? "bg-[#090909] text-[#eceae3]" : "hover:bg-[#090909]/10"} ${LABEL} ${ring} focus-visible:outline-[#090909]`;

  return (
    <section id="archive" className="scroll-mt-20 bg-[#eceae3] pb-16 pt-14 text-[#090909] md:pb-24 md:pt-20" aria-labelledby="archive-title">
      <div className={WRAP}>
        <Eyebrow on="cream">The whole shelf</Eyebrow>
        <h2 id="archive-title" className={`mt-6 max-w-4xl ${H2}`}>
          Every article. Longer bar, longer read.
        </h2>

        <div className="mt-10 flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by topic">
            <button type="button" aria-pressed={topic === null} onClick={() => setTopic(null)} className={chip(topic === null)}>
              All
            </button>
            {categories.map((c) => (
              <button key={c} type="button" aria-pressed={topic === c} onClick={() => setTopic(topic === c ? null : c)} className={chip(topic === c)}>
                {pretty(c)}
              </button>
            ))}
          </div>
          <label className="flex shrink-0 items-center gap-3 border-2 border-[#090909] bg-[#eceae3] px-4 shadow-[6px_6px_0_0_#090909] focus-within:shadow-[6px_6px_0_0_#f4d44d] lg:w-80">
            <Search className="size-4 shrink-0" aria-hidden="true" />
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search articles" placeholder="Search articles" className="min-h-12 w-full min-w-0 bg-transparent font-mono text-[13px] outline-none placeholder:text-[#090909]/50 [&::-webkit-search-cancel-button]:hidden" />
            <span className={`text-[#090909]/60 ${LABEL}`}>{shown.length}</span>
          </label>
        </div>

        {shown.length ? (
          <ul className="mt-10 border-t-2 border-[#090909]">
            {shown.map((p, i) => (
              <li key={p.slug} className={`border-b-2 border-[#090909] ${collapsed && i >= ARCHIVE_PREVIEW ? "hidden" : ""}`}>
                <Link href={`/blog/${p.slug}`} className={`group grid items-center gap-x-8 gap-y-2 py-4 transition-[background-color,color,padding] duration-300 hover:bg-[#090909] hover:px-4 hover:text-[#eceae3] sm:grid-cols-[110px_minmax(0,1fr)_minmax(140px,260px)] ${ring} focus-visible:outline-[#090909]`}>
                  <time dateTime={p.date} className={`opacity-60 ${LABEL}`}>
                    {p.label}
                  </time>
                  <span className="font-pixel text-xl leading-tight tracking-[-0.04em] md:text-[1.45rem]">{p.title}</span>
                  <span className="flex items-center gap-3">
                    <span className="h-3 flex-1 bg-current/15">
                      <span className="block h-full bg-current group-hover:bg-[#f4d44d]" style={{ width: `${20 + (80 * (p.minutes - shortest)) / Math.max(longest - shortest, 1)}%` }} />
                    </span>
                    <span className={`w-14 shrink-0 text-right opacity-70 ${LABEL}`}>{p.minutes} min</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <div className="mt-10 border-2 border-[#090909] bg-[#090909] p-7 text-[#eceae3] shadow-[10px_10px_0_0_#f4d44d] md:p-10">
            <p className={H3}>Not on the shelf.</p>
            <p className={`mt-4 max-w-xl text-[#eceae3]/75 ${BODY}`}>Nothing matches that. Try a shorter word or another topic.</p>
            <button type="button" onClick={() => { setQuery(""); setTopic(null); }} className={`mt-7 ${secondary("ink")}`}>
              Clear the search
            </button>
          </div>
        )}
        {collapsed ? (
          <button type="button" onClick={() => setShowAll(true)} className={`mt-8 ${secondary("cream")}`}>
            Show all {shown.length} articles
          </button>
        ) : null}
      </div>
    </section>
  );
}
