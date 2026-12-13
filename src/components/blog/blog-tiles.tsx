"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { ArrowDown } from "lucide-react";
import { hash01 } from "@/components/marketing/home/dissolve";
import { LABEL } from "@/components/marketing/home/ui";
import { topicName, type ListPost } from "./post-rows";
import { Pager, shelfPages } from "./topic-shelf";

// The blog front as a wall of text tiles: the newest article as one wide dark tile, then rows of
// two and three. Each tile ends in a strip of pixel bars, the logo's dissolve, that climbs when the
// tile is pointed at.

/** Bar heights for a tile's strip, in quarters, fixed per article so a tile looks the same on every load. */
export function stripBars(key: string, count: number): number[] {
  let seed = 0;
  for (const ch of key) seed = (seed * 31 + ch.charCodeAt(0)) % 100_000;
  return Array.from({ length: count }, (_, i) => {
    // A slow wave plus noise, so the strip reads as one shape rather than static.
    const wave = 0.5 + 0.5 * Math.sin(i / 3.1 + seed);
    return 1 + Math.round((wave * 0.6 + hash01(seed + i) * 0.4) * 3);
  });
}

type Tone = "ink" | "cream";

function Strip({ id, count, tone, tall }: { id: string; count: number; tone: Tone; tall?: boolean }) {
  const bars = stripBars(id, count);
  return (
    <span aria-hidden="true" className={`flex items-end gap-[3px] px-[3px] ${tall ? "h-16 md:h-20" : "h-10 md:h-12"}`}>
      {bars.map((h, i) => (
        <span
          key={i}
          style={{ height: `${h * 25}%`, transitionDelay: `${(i % 12) * 18}ms` }}
          className={`flex-1 origin-bottom scale-y-[0.45] transition-[transform,background-color] duration-300 ease-[cubic-bezier(0.23,1,0.32,1)] group-hover:scale-y-100 group-focus-visible:scale-y-100 motion-reduce:scale-y-100 motion-reduce:transition-none ${
            tone === "ink" ? "bg-[#f4d44d]" : "bg-[#090909] group-hover:bg-[#f4d44d] group-focus-visible:bg-[#f4d44d]"
          }`}
        />
      ))}
    </span>
  );
}

const meta = (p: ListPost) => [p.categories[0] ? topicName(p.categories[0]) : null, `${p.minutes} min read`, p.label].filter(Boolean).join(" · ");

/** One article as a text tile. `lead` is the wide dark tile at the top of the page. */
export function Tile({ p, size = "sm", tone = "cream" }: { p: ListPost; size?: "lead" | "md" | "sm"; tone?: Tone }) {
  const ink = tone === "ink";
  const box = ink
    ? `bg-[#090909] text-[#eceae3] border-[#090909] ${size === "lead" ? "shadow-[10px_10px_0_0_#f4d44d] hover:shadow-[14px_14px_0_0_#f4d44d]" : "border-[#eceae3]/25 hover:border-[#eceae3] hover:shadow-[8px_8px_0_0_#f4d44d]"} focus-visible:outline-[#f4d44d]`
    : "bg-[#eceae3] text-[#090909] border-[#090909] shadow-[6px_6px_0_0_#090909] hover:shadow-[10px_10px_0_0_#090909] focus-visible:outline-[#090909]";
  const title =
    size === "lead" ? "text-[clamp(2.1rem,4.2vw,4rem)] leading-[0.95] tracking-[-0.06em]" : size === "md" ? "text-[clamp(1.6rem,2.4vw,2.2rem)] leading-[1] tracking-[-0.05em]" : "text-[clamp(1.35rem,1.8vw,1.7rem)] leading-[1.04] tracking-[-0.045em]";
  return (
    <Link
      href={`/blog/${p.slug}`}
      className={`group flex h-full min-w-0 flex-col justify-between overflow-hidden border-2 transition-[box-shadow,transform,border-color] duration-200 hover:-translate-x-0.5 hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-4 motion-reduce:transition-none ${box}`}
    >
      <span className={size === "lead" ? "grid lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]" : "block"}>
      <span className={`block ${size === "lead" ? "p-7 md:p-12" : "p-6 md:p-7"}`}>
        {size === "lead" ? <span className={`mb-6 inline-block bg-[#f4d44d] px-2 py-1 text-[#090909] ${LABEL}`}>Newest</span> : null}
        <span className={`block font-pixel text-balance ${title} `}>{p.title}</span>
        <span className={`mt-4 ${size === "lead" ? "block max-w-[44rem] text-[17px] leading-7" : "line-clamp-3 text-[15px] leading-6"} ${ink ? "text-[#eceae3]/70" : "text-black/70"}`}>{p.excerpt}</span>
        <span className={`mt-5 block ${ink ? "text-[#eceae3]/55" : "text-black/55"} ${LABEL}`}>{meta(p)}</span>
      </span>
      {size === "lead" && p.image ? (
        <span className="relative m-7 hidden border-2 border-[#eceae3]/20 transition-[border-color] duration-200 group-hover:border-[#f4d44d] md:m-12 md:ml-0 lg:block">
          <Image src={p.image} alt={p.alt || ""} fill priority sizes="560px" className="object-contain" />
        </span>
      ) : null}
      </span>
      <Strip id={p.slug} count={size === "lead" ? 72 : size === "md" ? 40 : 26} tone={tone} tall={size === "lead"} />
    </Link>
  );
}

/** Tiles shown before "Load more", and how many each press adds. */
export const FIRST = 6;
export const MORE = 6;

/**
 * The newest articles: one wide tile, a row of two, a row of three, then three to a row as the
 * reader loads more. Every link is in the markup from the start; the rest are hidden until loaded.
 */
export function LatestTiles({ posts }: { posts: readonly ListPost[] }) {
  const [shown, setShown] = useState(FIRST);
  const [lead, ...rest] = posts;
  if (!lead) return null;
  const pair = rest.slice(0, 2);
  const after = rest.slice(2);
  return (
    <div>
      <Tile p={lead} size="lead" tone="ink" />
      <ul className="mt-8 grid gap-8 md:grid-cols-2">
        {pair.map((p) => (
          <li key={p.slug}><Tile p={p} size="md" /></li>
        ))}
      </ul>
      <ul className="mt-8 grid gap-8 sm:grid-cols-2 lg:grid-cols-3">
        {after.map((p, i) => (
          <li key={p.slug} hidden={i + 3 >= shown}><Tile p={p} /></li>
        ))}
      </ul>
      <div className="mt-10 flex flex-wrap items-center justify-between gap-4 border-t-2 border-[#090909] pt-6">
        <span className={`tabular-nums text-black/60 ${LABEL}`} aria-live="polite">
          Showing {Math.min(shown, posts.length)} of {posts.length}
        </span>
        {shown < posts.length ? (
          <button
            type="button"
            onClick={() => setShown((n) => n + MORE)}
            className={`group inline-flex min-h-12 items-center gap-3 border-2 border-[#090909] px-6 transition-colors hover:bg-[#090909] hover:text-[#eceae3] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#090909] ${LABEL}`}
          >
            Load more articles <ArrowDown className="size-4 transition-transform group-hover:translate-y-0.5 motion-reduce:transition-none" aria-hidden="true" />
          </button>
        ) : (
          <a href="#all" className={`inline-flex min-h-12 items-center border-b-2 border-[#090909] hover:bg-[#f4d44d] ${LABEL}`}>Search every article</a>
        )}
      </div>
    </div>
  );
}

/**
 * A topic's articles three to a page, with numbered pages. Every page is in the markup, stacked in
 * one grid cell, so the row keeps the height of its tallest page and every link is crawlable.
 */
export function PagedTiles({ posts, tone = "cream", label }: { posts: readonly ListPost[]; tone?: Tone; label: string }) {
  const pages = shelfPages(posts);
  const [page, setPage] = useState(0);
  const ink = tone === "ink";
  return (
    <div>
      <div className="grid">
        {pages.map((items, i) => (
          <ul key={i} aria-hidden={i !== page} inert={i !== page} className={`col-start-1 row-start-1 grid gap-8 transition-opacity duration-300 motion-reduce:transition-none sm:grid-cols-2 lg:grid-cols-3 ${i === page ? "opacity-100" : "pointer-events-none opacity-0"}`}>
            {items.map((p) => (
              <li key={p.slug}><Tile p={p} tone={tone} /></li>
            ))}
          </ul>
        ))}
      </div>
      {pages.length > 1 ? (
        <div className="mt-10 flex flex-wrap items-center justify-between gap-4">
          <Pager page={page} pages={pages.length} onPage={setPage} label={label} ink={ink} />
          <span className={`tabular-nums ${ink ? "text-[#eceae3]/60" : "text-black/60"} ${LABEL}`} aria-live="polite">Page {page + 1} of {pages.length}</span>
        </div>
      ) : null}
    </div>
  );
}
