import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { appHref } from "@/lib/app-links";
import { NewsletterCapture } from "@/components/marketing/newsletter-capture";
import { INK_GRID, InkMarks } from "@/components/marketing/home/paper";
import { BODY, H2, LABEL, WRAP, primary, secondary } from "@/components/marketing/home/ui";
import { Tile } from "./blog-tiles";
import { topicName, type ListPost } from "./post-rows";
import { topicId } from "./topic-id";
import type { Topic } from "./topic-shelf";

const Arrow = () => <ArrowRight className="size-4 shrink-0 transition-transform group-hover:translate-x-1 motion-reduce:transition-none" aria-hidden="true" />;
const dot = (ink: boolean) => <span className={ink ? "text-[#f4d44d]" : "text-[#f4d44d] [text-shadow:3px_3px_0_#090909]"}>.</span>;

/** The articles to read first, picked by hand, in reading order. */
export const START_HERE = ["ai-agent-observability-complete-guide", "llm-tracing-explained", "debug-ai-agents-in-production", "how-to-track-llm-token-usage"];

/** The hand-picked starting articles as numbered, ruled rows in two columns. */
export function StartHere({ posts }: { posts: readonly ListPost[] }) {
  const picks = START_HERE.map((slug) => posts.find((p) => p.slug === slug)).filter((p): p is ListPost => Boolean(p));
  if (!picks.length) return null;
  return (
    <section className="px-5 py-14 text-[#090909] md:px-10 md:py-20" aria-labelledby="start-title">
      <div className={WRAP}>
        <h2 id="start-title" className={H2}>Start here{dot(false)}</h2>
        <p className={`mt-4 max-w-[36rem] text-black/70 ${BODY}`}>New to tracing agents? Read these four in order.</p>
        <ol className="mt-10 grid gap-x-12 border-t-2 border-[#090909] md:grid-cols-2">
          {picks.map((p, i) => (
            <li key={p.slug} className="border-b border-black/25">
              <Link href={`/blog/${p.slug}`} className="group grid grid-cols-[3.5rem_minmax(0,1fr)] gap-4 py-7 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909]">
                <span aria-hidden="true" className="font-pixel text-[2.6rem] leading-none tracking-[-0.06em] text-transparent [-webkit-text-stroke:1.5px_#090909] group-hover:text-[#f4d44d]">{String(i + 1).padStart(2, "0")}</span>
                <span>
                  <span className="block font-pixel text-[clamp(1.4rem,2vw,1.8rem)] leading-[1.04] tracking-[-0.045em]">
                    <span className="bg-[linear-gradient(#f4d44d,#f4d44d)] bg-[length:0%_45%] bg-left-bottom bg-no-repeat box-decoration-clone transition-[background-size] duration-300 group-hover:bg-[length:100%_45%] motion-reduce:transition-none">{p.title}</span>
                  </span>
                  <span className="mt-3 line-clamp-2 text-[15px] leading-6 text-black/70">{p.excerpt}</span>
                  <span className={`mt-3 block text-black/50 ${LABEL}`}>{p.minutes} min read</span>
                </span>
              </Link>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

/** One topic: its name, a link to every article in it, then up to six tiles. */
export function TopicTiles({ topic, on = "cream" }: { topic: Topic; on?: "ink" | "cream" }) {
  const ink = on === "ink";
  const body = (
    <div className={WRAP}>
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
        <h2 className="font-pixel text-[clamp(2.2rem,4vw,3.75rem)] leading-[0.9] tracking-[-0.07em]">{topicName(topic.name)}{dot(ink)}</h2>
        <a href={`#all-${topic.name}`} className={`group inline-flex min-h-11 items-center gap-2 border-b-2 ${ink ? "border-[#eceae3] hover:text-[#f4d44d]" : "border-[#090909] hover:bg-[#f4d44d]"} ${LABEL}`}>
          All {topic.posts.length} {topic.posts.length === 1 ? "article" : "articles"} <Arrow />
        </a>
      </div>
      <ul className="mt-10 grid gap-8 sm:grid-cols-2 lg:grid-cols-3">
        {topic.posts.slice(0, 6).map((p) => (
          <li key={p.slug}><Tile p={p} tone={on} /></li>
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

/** The product, between the articles: one line on what Uncoil does and the two buttons. */
export function TryBand() {
  return (
    <section style={INK_GRID} className="relative isolate px-5 py-16 text-[#eceae3] md:px-10 md:py-20" aria-labelledby="try-title">
      <InkMarks marks="blogEnd" />
      <div className={`${WRAP} relative z-10 grid items-end gap-10 lg:grid-cols-[minmax(0,1.4fr)_auto]`}>
        <div>
          <p className={`text-[#eceae3]/60 ${LABEL}`}>Written while building Uncoil</p>
          <h2 id="try-title" className={`mt-5 ${H2}`}>See every step your agent takes{dot(true)}</h2>
          <p className={`mt-5 max-w-[38rem] text-[#eceae3]/70 ${BODY}`}>Uncoil records each run as a trace: the model calls, the tool calls, what they cost and where it broke.</p>
        </div>
        <div className="flex flex-wrap gap-4">
          <Link href={appHref("/sign-up")} className={primary("ink")}>Start free <Arrow /></Link>
          <Link href="/pricing" className={secondary("ink")}>See pricing</Link>
        </div>
      </div>
    </section>
  );
}

/** New articles by email, on a ruled card. */
export function NewsBand() {
  return (
    <section className="px-5 py-10 text-[#090909] md:px-10 md:py-14" aria-labelledby="news-title">
      <div className={`${WRAP} grid items-center gap-8 border-2 border-[#090909] p-7 shadow-[10px_10px_0_0_#090909] md:grid-cols-[minmax(0,1fr)_minmax(0,26rem)] md:p-10`}>
        <div>
          <h2 id="news-title" className="font-pixel text-[clamp(1.9rem,3vw,2.75rem)] leading-[0.95] tracking-[-0.06em]">New articles, by email{dot(false)}</h2>
          <p className="mt-3 text-[15px] leading-6 text-black/70">Get the next one when it comes out, or follow the <a href="/blog/rss.xml" className="underline underline-offset-4 hover:bg-[#f4d44d]">RSS feed</a>.</p>
        </div>
        <div className="[&_button]:bg-[#090909] [&_form]:max-w-none [&_form]:border-2 [&_form]:border-[#090909] [&_form]:bg-[#eceae3] [&_input]:min-h-12 [&_input]:text-[12px]">
          <NewsletterCapture inverse source="blog" />
        </div>
      </div>
    </section>
  );
}
