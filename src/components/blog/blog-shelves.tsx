import { HeroMarks } from "@/components/marketing/home/hero";
import { BODY, LABEL } from "@/components/marketing/home/ui";
import { topicName, type ListPost } from "./post-rows";
import { LatestTiles } from "./blog-tiles";
export { TopicShelf } from "./topic-shelf";

// The blog's front page, drawn with the homepage's parts: a short pixel headline with the topics as
// a row of tabs, then the newest articles as a wall of text tiles.

const WRAP = "mx-auto w-full max-w-[1280px]";
const ring = "focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#090909]";
export { topicId } from "./topic-id";
import { topicId } from "./topic-id";

export type { Topic } from "./topic-shelf";
import type { Topic } from "./topic-shelf";

/** Headline, topic tabs, then the newest articles as tiles. `latest` is every article after the lead. */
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
        <nav aria-label="Topics" className="mt-8 flex gap-x-6 overflow-x-auto [scrollbar-width:none] border-y-2 border-[#090909] md:mt-10">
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

        <div className="pb-16 pt-10 md:pb-20 md:pt-12">
          <LatestTiles posts={lead ? [lead, ...latest] : latest} />
        </div>
      </div>
    </section>
  );
}

