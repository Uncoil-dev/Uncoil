"use client";

import { topicId } from "./topic-id";
import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { INK_GRID, InkMarks } from "@/components/marketing/home/paper";
import { LABEL } from "@/components/marketing/home/ui";
import { topicName, type ListPost } from "./post-rows";

export type Topic = { name: string; posts: ListPost[] };

/** Articles a shelf shows at once. */
export const PER_PAGE = 3;

/** The shelf's pages: articles in groups of three, newest first. */
export function shelfPages<T>(items: readonly T[], per = PER_PAGE): T[][] {
  const pages: T[][] = [];
  for (let i = 0; i < items.length; i += per) pages.push(items.slice(i, i + per));
  return pages;
}

/** Numbered page squares between a back and a forward arrow; the current page is filled. */
export function Pager({ page, pages, onPage, label, ink = false }: { page: number; pages: number; onPage: (n: number) => void; label: string; ink?: boolean }) {
  if (pages < 2) return null;
  const box = `inline-flex size-11 items-center justify-center border-2 font-mono text-[12px] tabular-nums transition-colors disabled:cursor-not-allowed disabled:opacity-30 focus-visible:outline-2 focus-visible:outline-offset-2 ${
    ink ? "border-[#eceae3]/60 focus-visible:outline-[#f4d44d]" : "border-[#090909] focus-visible:outline-[#090909]"
  }`;
  const idle = ink ? "hover:enabled:bg-[#eceae3] hover:enabled:text-[#090909]" : "hover:enabled:bg-[#090909] hover:enabled:text-[#eceae3]";
  return (
    <nav aria-label={`${label} pages`} className="flex flex-wrap items-center gap-2">
      <button type="button" className={`${box} ${idle}`} onClick={() => onPage(page - 1)} disabled={page === 0} aria-label={`Newer ${label.toLowerCase()} articles`}>
        <ArrowLeft className="size-4" aria-hidden="true" />
      </button>
      {Array.from({ length: pages }, (_, i) => (
        <button
          key={i}
          type="button"
          onClick={() => onPage(i)}
          aria-current={i === page ? "page" : undefined}
          aria-label={`Page ${i + 1} of ${pages}`}
          className={`${box} ${i === page ? (ink ? "border-[#f4d44d] bg-[#f4d44d] text-[#090909]" : "bg-[#090909] text-[#eceae3] shadow-[3px_3px_0_0_#f4d44d]") : idle}`}
        >
          {i + 1}
        </button>
      ))}
      <button type="button" className={`${box} ${idle}`} onClick={() => onPage(page + 1)} disabled={page === pages - 1} aria-label={`Older ${label.toLowerCase()} articles`}>
        <ArrowRight className="size-4" aria-hidden="true" />
      </button>
    </nav>
  );
}

function Card({ p, ink }: { p: ListPost; ink: boolean }) {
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

/**
 * One topic: its name, a page count with arrows, then three articles at a time. The arrows step
 * through the topic's articles; the row keeps the height of a full page so nothing below jumps.
 */
export function TopicShelf({ topic, on = "cream" }: { topic: Topic; on?: "ink" | "cream" }) {
  const ink = on === "ink";
  const pages = shelfPages(topic.posts);
  const [page, setPage] = useState(0);
  const body = (
    <div className="mx-auto w-full max-w-[1280px]">
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
        <h2 className="font-pixel text-[clamp(2.2rem,4vw,3.75rem)] leading-[0.9] tracking-[-0.07em]">
          {topicName(topic.name)}<span className={ink ? "text-[#f4d44d]" : "text-[#f4d44d] [text-shadow:3px_3px_0_#090909]"}>.</span>
        </h2>
        <span className={`${ink ? "text-[#eceae3]/60" : "text-black/60"} ${LABEL}`}>{topic.posts.length} {topic.posts.length === 1 ? "article" : "articles"}</span>
      </div>
      <div className={`mt-8 border-t-2 pt-8 ${ink ? "border-[#eceae3]/25" : "border-[#090909]"}`}>
        {/* Every page is in the markup, stacked in one grid cell, so the row is as tall as its tallest page and search engines see every link. */}
        <div className="grid">
          {pages.map((items, i) => (
            <ul key={i} aria-hidden={i !== page} inert={i !== page} className={`col-start-1 row-start-1 grid gap-x-8 gap-y-10 transition-opacity duration-300 motion-reduce:transition-none sm:grid-cols-2 lg:grid-cols-3 ${i === page ? "opacity-100" : "pointer-events-none opacity-0"}`}>
              {items.map((p) => (
                <li key={p.slug}><Card p={p} ink={ink} /></li>
              ))}
            </ul>
          ))}
        </div>
        {pages.length > 1 ? (
          <div className="mt-10 flex flex-wrap items-center justify-between gap-4">
            <Pager page={page} pages={pages.length} onPage={setPage} label={topicName(topic.name)} ink={ink} />
            <span className={`tabular-nums ${ink ? "text-[#eceae3]/60" : "text-black/60"} ${LABEL}`} aria-live="polite">Page {page + 1} of {pages.length}</span>
          </div>
        ) : null}
      </div>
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
