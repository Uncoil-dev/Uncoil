"use client";

import Image from "next/image";
import Link from "next/link";
import { useMemo, useState } from "react";
import { MotionConfig, motion } from "framer-motion";
import { ArrowRight, Search } from "lucide-react";
import { Icon } from "@/components/marketing/feature/feature-page";
import type { IconName } from "@/components/marketing/feature/feature-icons";
import { HeroMarks, PAPER } from "@/components/marketing/home/hero";
import { GRAIN } from "@/components/marketing/home/paper";
import { DarkField } from "@/components/marketing/home/rounds/dark-field";
import { BODY, EASE, H2, H3, LABEL, primary, secondary } from "@/components/marketing/home/ui";

export type JournalPost = {
  slug: string;
  title: string;
  excerpt: string;
  date: string;
  label: string;
  minutes: number;
  categories: string[];
  /** The post's own top picture, if it has one. */
  image?: string;
  alt?: string;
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

/**
 * The top of the blog, on the homepage's drafting sheet: the pixel headline and one sentence on
 * the left, and the newest article on the right as a dark panel carrying its own top picture on a
 * yellow hard shadow.
 */
export function JournalHero({ posts, total }: { posts: JournalPost[]; total: number }) {
  // Reduced motion is handled by MotionConfig: the fade still plays, the slide does not.
  const rise = (d: number, y = 18) => ({ initial: { opacity: 0, y }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.9, delay: d, ease: EASE } });
  const newest = posts[0];
  return (
    <MotionConfig reducedMotion="user">
    <header className="relative isolate overflow-hidden text-[#090909]" style={PAPER}>
      <span aria-hidden="true" className="pointer-events-none absolute inset-0 -z-20" style={GRAIN} />
      <HeroMarks />
      <div className={`${WRAP} grid gap-12 pb-16 pt-16 md:pb-24 md:pt-24 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:items-center lg:gap-16`}>
        <div>
          <motion.h1 {...rise(0.05)} className="max-w-[11ch] font-pixel text-[clamp(3rem,6.4vw,6.5rem)] normal-case leading-[0.88] tracking-[-0.07em]">
            Notes from inside the agent loop<span className="text-[#f4d44d] [text-shadow:3px_3px_0_#090909]">.</span>
          </motion.h1>
          <motion.p {...rise(0.18)} className={`mt-6 max-w-[34rem] text-[#090909]/75 ${BODY}`}>
            {total} articles on how to trace, test and pay for AI agents in production, written while building Uncoil.
          </motion.p>
          <motion.div {...rise(0.28)} className="mt-8 flex flex-wrap gap-4">
            <a href="#archive" className={primary("cream")}>
              Browse all {total} <Arrow />
            </a>
            <Link href="/blog/rss.xml" className={secondary("cream")}>
              RSS feed
            </Link>
          </motion.div>
        </div>
        {newest ? (
          <motion.div {...rise(0.4, 40)}>
            <Link
              href={`/blog/${newest.slug}`}
              className={`group relative block bg-[#090909] p-5 text-[#eceae3] md:p-7 ${ring} focus-visible:outline-[#090909]`}
            >
              <span className={`flex flex-wrap items-center gap-x-4 gap-y-1 text-[#eceae3]/60 ${LABEL}`}>
                <span className="text-[#f4d44d]">Newest</span>
                <span>{newest.label}</span>
                <span>{newest.minutes} min read</span>
              </span>
              {newest.image ? (
                <span className="relative mt-5 block aspect-[16/9] border-2 border-[#090909] bg-[#090909] shadow-[10px_10px_0_0_#f4d44d] transition-transform duration-200 group-hover:-translate-x-0.5 group-hover:-translate-y-0.5 md:shadow-[14px_14px_0_0_#f4d44d]">
                  <Image src={newest.image} alt={newest.alt || newest.title} fill priority sizes="(min-width: 1024px) 680px, 100vw" className="object-cover" />
                </span>
              ) : null}
              <span className={`mt-8 block ${H3} !text-[clamp(1.6rem,2.6vw,2.5rem)]`}>{newest.title}</span>
              <span className={`mt-4 flex items-center gap-2 text-[#eceae3]/75 group-hover:text-[#f4d44d] ${LABEL}`}>
                Read it <Arrow />
              </span>
            </Link>
          </motion.div>
        ) : null}
      </div>
    </header>
    </MotionConfig>
  );
}

export type JournalTopic = { name: string; count: number; posts: JournalPost[] };

/** Which article fits my problem: four topics as labelled tiles, and the three newest articles of the one picked. */
export function TopicStory({ topics }: { topics: JournalTopic[] }) {
  const [active, setActive] = useState(0);
  const current = topics[active] ?? topics[0];
  if (!current) return null;

  return (
    <section className="relative isolate bg-[#090909] py-16 text-[#eceae3] md:py-24" aria-labelledby="topics">
      <DarkField />
      <div className={`${WRAP} relative`}>
        <div className="grid gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:items-end lg:gap-16">
          <h2 id="topics" className={H2}>
            Start with the problem you have today<span className="text-[#f4d44d]">.</span>
          </h2>
          <p className={`max-w-[30rem] text-[#eceae3]/70 ${BODY}`}>Pick a topic and get its three newest articles.</p>
        </div>
        <div className="mt-10 md:mt-14">
          <div role="tablist" aria-label="Topics" className="grid grid-cols-2 gap-3 md:gap-4 lg:grid-cols-4">
            {topics.map((t, i) => (
              <button
                key={t.name}
                type="button"
                role="tab"
                id={`topic-tab-${i}`}
                aria-selected={active === i}
                aria-controls="topic-panel"
                onClick={() => setActive(i)}
                className={`flex items-center gap-4 border-2 p-4 text-left transition-[background-color,border-color,color,transform,box-shadow] duration-200 max-sm:flex-col max-sm:items-start md:p-5 ${
                  active === i
                    ? "-translate-x-0.5 -translate-y-0.5 border-[#eceae3] bg-[#eceae3] text-[#090909] shadow-[8px_8px_0_0_#f4d44d]"
                    : "border-[#eceae3]/25 hover:border-[#eceae3]/60"
                } ${ring} focus-visible:outline-[#f4d44d]`}
              >
                <Icon name={topicIcon(t.name)} size={44} />
                <span className="min-w-0">
                  <span className="block font-pixel text-[1.35rem] capitalize leading-none tracking-[-0.05em] md:text-[1.75rem]">{pretty(t.name)}</span>
                  <span className={`mt-2 block opacity-60 ${LABEL}`}>{t.count} articles</span>
                </span>
              </button>
            ))}
          </div>
          <div id="topic-panel" role="tabpanel" aria-labelledby={`topic-tab-${active}`}>
            <ul className="mt-8 grid border-t-2 border-[#eceae3]/25 lg:grid-cols-3">
              {current.posts.map((p) => (
                <li key={p.slug} className="border-b-2 border-[#eceae3]/25 lg:border-b-0 lg:border-r-2 lg:last:border-r-0">
                  <Link href={`/blog/${p.slug}`} className={`group flex h-full flex-col py-6 transition-colors duration-300 hover:text-[#f4d44d] lg:min-h-[12rem] lg:px-6 lg:first:pl-0 ${ring} focus-visible:outline-[#f4d44d]`}>
                    <span className={`text-[#eceae3]/55 ${LABEL}`}>
                      {p.label} · {p.minutes} min
                    </span>
                    <span className="mt-4 block text-balance font-pixel text-[1.5rem] leading-[1] tracking-[-0.05em]">{p.title}</span>
                    <span className={`mt-auto flex items-center gap-2 pt-6 ${LABEL}`}>
                      Read it <Arrow />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}

const ARCHIVE_PREVIEW = 15;

/** Every article, newest first, as a ruled index: date, its picture, title and reading time. */
export function TraceArchive({ posts, categories }: { posts: JournalPost[]; categories: string[] }) {
  const [query, setQuery] = useState("");
  const [topic, setTopic] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return posts.filter((p) => (!topic || p.categories.includes(topic)) && (!q || `${p.title} ${p.categories.join(" ")}`.toLowerCase().includes(q)));
  }, [posts, query, topic]);
  // Show the newest posts first; every link stays in the page for crawlers.
  const collapsed = !showAll && !query.trim() && !topic && shown.length > ARCHIVE_PREVIEW;
  const chip = (on: boolean) => `min-h-9 border-2 border-[#090909] px-3 transition-colors duration-300 ${on ? "bg-[#090909] text-[#eceae3]" : "bg-[#eceae3] hover:bg-[#090909]/10"} ${LABEL} ${ring} focus-visible:outline-[#090909]`;

  return (
    <section id="archive" className="scroll-mt-20 pb-16 pt-14 text-[#090909] md:pb-24 md:pt-20" aria-labelledby="archive-title">
      <div className={WRAP}>
        <div className="grid gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-end lg:gap-16">
          <h2 id="archive-title" className={H2}>
            Every article<span className="text-[#f4d44d] [text-shadow:3px_3px_0_#090909]">.</span>
          </h2>
          <div className="flex flex-col gap-5">
            <label className="flex items-center gap-3 border-2 border-[#090909] bg-[#eceae3] px-4 shadow-[6px_6px_0_0_#090909]">
              <Search className="size-4 shrink-0" aria-hidden="true" />
              <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search articles" placeholder="Search articles" className="min-h-12 w-full min-w-0 bg-transparent font-mono text-[13px] outline-none placeholder:text-[#090909]/50 [&::-webkit-search-cancel-button]:hidden" />
              <span className={`text-[#090909]/60 ${LABEL}`}>{shown.length}</span>
            </label>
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
          </div>
        </div>

        {shown.length ? (
          <ul className="mt-12 border-t-2 border-[#090909]">
            {shown.map((p, i) => (
              <li key={p.slug} className={`border-b border-[#090909]/30 last:border-b-2 last:border-[#090909] ${collapsed && i >= ARCHIVE_PREVIEW ? "hidden" : ""}`}>
                <Link href={`/blog/${p.slug}`} className={`group grid grid-cols-[88px_minmax(0,1fr)] items-center gap-x-5 gap-y-2 py-4 transition-[background-color,color,padding] duration-300 hover:bg-[#090909] hover:px-4 hover:text-[#eceae3] md:grid-cols-[120px_128px_minmax(0,1fr)_80px] md:gap-x-8 ${ring} focus-visible:outline-[#090909]`}>
                  <time dateTime={p.date} className={`opacity-60 max-md:col-start-2 max-md:row-start-1 ${LABEL}`}>
                    {p.label}
                  </time>
                  <span className="relative block aspect-[16/9] w-full border-2 border-[#090909] bg-[#090909] max-md:col-start-1 max-md:row-span-2 max-md:row-start-1" aria-hidden="true">
                    {p.image ? <Image src={p.image} alt="" fill sizes="128px" className="object-cover" /> : null}
                  </span>
                  <span className="font-pixel text-lg leading-tight tracking-[-0.04em] max-md:col-start-2 max-md:row-start-2 md:text-[1.45rem]">{p.title}</span>
                  <span className={`text-right opacity-70 max-md:hidden ${LABEL}`}>{p.minutes} min</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <div className="mt-12 border-2 border-[#090909] bg-[#eceae3] p-7 shadow-[10px_10px_0_0_#090909] md:p-10">
            <p className={H3}>Nothing matches that.</p>
            <p className={`mt-4 max-w-xl text-[#090909]/70 ${BODY}`}>Try a shorter word or another topic.</p>
            <button type="button" onClick={() => { setQuery(""); setTopic(null); }} className={`mt-7 ${secondary("cream")}`}>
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
