import Image from "next/image";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import type { Tag } from "@markdoc/markdoc";
import { GRAIN, GRID } from "@/components/marketing/home/paper";
import { DarkField } from "@/components/marketing/home/rounds/dark-field";
import { BODY, LABEL } from "@/components/marketing/home/ui";
import { slugifyBlogHeading } from "@/lib/markdoc-blog";

export type Part = { id: string; title: string; words: number };
export type TopProps = { title: string; excerpt: string; date: string; dateLabel: string; author?: string; minutes: number; topic?: string; image?: string; alt: string; parts: Part[] };

const WRAP = "mx-auto w-full max-w-[1360px] px-5 md:px-10";

function text(node: unknown): string {
  if (typeof node === "string") return node;
  if (!node || typeof node !== "object") return "";
  const n = node as { children?: unknown[]; attributes?: Record<string, unknown> };
  return (n.children ?? []).map(text).join(" ");
}

/** Words per top-level part of the article, split at its second-level headings. */
export function articleParts(content: Tag): Part[] {
  const parts: Part[] = [];
  for (const child of content.children ?? []) {
    const node = child as Tag;
    if (node && typeof node === "object" && node.name === "h2") {
      const title = text(node).replace(/\s+/g, " ").trim();
      parts.push({ id: (node.attributes?.id as string) || slugifyBlogHeading(title), title, words: 0 });
    } else if (parts.length) {
      parts[parts.length - 1].words += text(node).split(/\s+/).filter(Boolean).length;
    }
  }
  return parts;
}

function Back({ tone }: { tone: "ink" | "cream" }) {
  const c = tone === "ink" ? "text-[#eceae3]/65 hover:text-[#eceae3]" : "text-[#090909]/65 hover:text-[#090909]";
  return (
    <Link href="/blog" className={`inline-flex min-h-11 items-center gap-2 transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f4d44d] ${c} ${LABEL}`}>
      <ArrowLeft className="size-3.5" aria-hidden="true" /> All articles
    </Link>
  );
}

function facts({ dateLabel, topic, author, minutes }: TopProps) {
  return [dateLabel, topic, author, `${minutes} min read`].filter(Boolean) as string[];
}

/* ------------------------------------------------------------------ A. The article as a run */

/**
 * The top reads like a run: the title, then one horizontal bar cut into the article's parts, each
 * as wide as it is long to read. Hovering a part names it; clicking jumps there.
 */
export function TraceTop(p: TopProps) {
  const total = p.parts.reduce((sum, part) => sum + part.words, 0) || 1;
  return (
    <header className="relative isolate overflow-hidden text-[#090909]" style={GRID}>
      <div className={`${WRAP} pt-12 md:pt-16`}>
        <Back tone="cream" />
        <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_380px] lg:items-end lg:gap-16">
          <h1 className="blog-post__title text-balance font-pixel normal-case text-[clamp(2.3rem,4.6vw,4.2rem)] leading-[0.94] tracking-[-0.06em]">{p.title}</h1>
          <p className={`text-pretty text-[#090909]/70 ${BODY}`}>{p.excerpt}</p>
        </div>
        <div className="mt-10 md:mt-14">
          <div className={`flex flex-wrap justify-between gap-x-6 gap-y-1 text-[#090909]/60 ${LABEL}`}>
            <span>{facts(p).slice(0, -1).join("  ·  ")}</span>
            <span>{p.parts.length} parts · {p.minutes} min</span>
          </div>
          <nav aria-label="Parts of this article" className="mt-3 flex h-10 border-2 border-[#090909] bg-[#eceae3] md:h-12">
            {p.parts.map((part, i) => (
              <a
                key={part.id}
                href={`#${part.id}`}
                title={part.title}
                aria-label={part.title}
                className={`group relative block h-full min-w-[6px] border-r border-[#090909]/30 transition-colors last:border-r-0 hover:bg-[#f4d44d] focus-visible:bg-[#f4d44d] focus-visible:outline-none ${i % 2 ? "bg-[#090909]/[0.07]" : ""}`}
                style={{ flexGrow: Math.max(part.words, 1), flexBasis: 0 }}
              />
            ))}
          </nav>
          <p className={`mt-2 flex justify-between text-[#090909]/45 ${LABEL}`}><span>Start</span><span>End</span></p>
        </div>
      </div>
      {p.image ? (
        <div className={`${WRAP} mt-10 md:mt-12`}>
          <div className="relative aspect-[21/9] w-full overflow-hidden border-2 border-[#090909] bg-[#090909]">
            <Image src={p.image} alt={p.alt} fill priority sizes="100vw" className="object-cover" />
          </div>
        </div>
      ) : null}
    </header>
  );
}

/* ------------------------------------------------------------------ B. A sheet on the dark desk */

/** The whole article is one cream sheet lying on the dark ground; the top is written on the sheet itself. */
export function SheetTop(p: TopProps) {
  return (
    <header className="px-0 pt-10 text-[#090909] md:pt-14">
      <div className="mx-auto max-w-[1040px] px-5 md:px-14">
        <div className="flex items-center justify-between">
          <Back tone="cream" />
          <span className={`hidden text-[#090909]/50 sm:block ${LABEL}`}>{p.minutes} min read</span>
        </div>
        <h1 className="blog-post__title mt-8 text-balance font-pixel normal-case text-[clamp(2.3rem,5vw,4.6rem)] leading-[0.92] tracking-[-0.065em]">{p.title}</h1>
        <div className="mt-8 grid gap-6 border-t-2 border-[#090909] pt-5 md:grid-cols-[minmax(0,1fr)_220px] md:gap-12">
          <p className={`text-pretty text-[#090909]/75 ${BODY}`}>{p.excerpt}</p>
          <dl className={`grid grid-cols-2 gap-3 md:grid-cols-1 ${LABEL}`}>
            {[["Published", p.dateLabel], ["Topic", p.topic], ["By", p.author]].filter(([, v]) => v).map(([k, v]) => (
              <div key={k}><dt className="text-[#090909]/45">{k}</dt><dd className="mt-1">{v}</dd></div>
            ))}
          </dl>
        </div>
      </div>
      {p.image ? (
        <div className="relative mt-10 aspect-[16/8] w-full bg-[#090909] md:mt-12">
          <Image src={p.image} alt={p.alt} fill priority sizes="(min-width: 1100px) 1100px, 100vw" className="object-cover" />
        </div>
      ) : null}
    </header>
  );
}

/** The dark ground the sheet lies on, with the pixel fade at the page's edges. */
export function Desk({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative isolate bg-[#090909] px-0 pb-16 pt-8 sm:px-5 md:px-10 md:pb-24 md:pt-12">
      <div className="pointer-events-none absolute inset-0 -z-10"><DarkField edges="both" /></div>
      <div className="relative mx-auto max-w-[1100px] bg-[#eceae3] shadow-[10px_10px_0_0_#f4d44d]" style={{ backgroundImage: GRAIN.backgroundImage }}>
        {children}
      </div>
    </div>
  );
}

/** "In this article" written on the sheet in two columns, under the picture. */
export function SheetContents({ parts }: { parts: Part[] }) {
  if (parts.length < 3) return null;
  return (
    <nav aria-label="In this article" className="border-b-2 border-[#090909] pb-8">
      <p className={`text-[#090909]/55 ${LABEL}`}>In this article</p>
      <ol className="mt-4 grid gap-x-10 sm:grid-cols-2">
        {parts.map((part) => (
          <li key={part.id} className="border-t border-[#090909]/15">
            <a href={`#${part.id}`} className="flex items-baseline justify-between gap-4 py-2 text-[15px] leading-snug text-[#090909]/75 hover:text-[#090909] focus-visible:outline-2 focus-visible:outline-[#090909]">
              <span>{part.title}</span>
              <span className="shrink-0 font-mono text-[10px] text-[#090909]/40">{Math.max(1, Math.round(part.words / 230))}m</span>
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}

/* ------------------------------------------------------------------ C. The outline is the top */

/** The top is the article's list of parts: pick where to start. Title and excerpt on the left, parts on the right. */
export function ChaptersTop(p: TopProps) {
  const sorted = p.parts.map((part) => part.words).sort((a, b) => a - b);
  const longest = Math.max((sorted[Math.floor(sorted.length / 2)] ?? 1) * 2.5, 1);
  return (
    <header className="relative isolate overflow-hidden text-[#090909]" style={GRID}>
      <div className={`${WRAP} grid gap-10 pb-12 pt-12 md:pb-16 md:pt-16 lg:grid-cols-[minmax(0,6fr)_minmax(0,5fr)] lg:gap-16`}>
        <div className="flex flex-col">
          <Back tone="cream" />
          <h1 className="blog-post__title mt-8 text-balance font-pixel normal-case text-[clamp(2.3rem,4.4vw,4rem)] leading-[0.94] tracking-[-0.06em]">{p.title}</h1>
          <p className={`mt-6 max-w-[560px] text-pretty text-[#090909]/70 ${BODY}`}>{p.excerpt}</p>
          <p className={`mt-6 text-[#090909]/55 ${LABEL}`}>{facts(p).join("  ·  ")}</p>
          {p.image ? (
            <div className="relative mt-8 hidden aspect-[16/9] max-w-[560px] border-2 border-[#090909] bg-[#090909] shadow-[8px_8px_0_0_#090909] lg:mt-10 lg:block">
              <Image src={p.image} alt={p.alt} fill priority sizes="560px" className="object-cover" />
            </div>
          ) : null}
        </div>
        {p.parts.length > 2 ? (
          <nav aria-label="Parts of this article" className="bg-[#eceae3]">
            <p className={`flex justify-between border-b-2 border-[#090909] pb-3 ${LABEL}`}><span>Pick where to start</span><span className="text-[#090909]/50">{p.parts.length} parts</span></p>
            <ol className="max-h-[360px] overflow-y-auto lg:max-h-[600px]">
              {p.parts.map((part) => (
                <li key={part.id} className="border-b border-[#090909]/15">
                  <a href={`#${part.id}`} className="group grid grid-cols-[minmax(0,1fr)_72px_28px] items-center gap-3 px-2 py-2.5 transition-colors hover:bg-[#090909] hover:text-[#eceae3] focus-visible:bg-[#090909] focus-visible:text-[#eceae3] focus-visible:outline-none">
                    <span className="text-[14.5px] leading-snug">{part.title}</span>
                    <span aria-hidden="true" className="h-[6px] bg-[#090909]/10 group-hover:bg-[#eceae3]/20"><span className="block h-full bg-[#090909] group-hover:bg-[#f4d44d]" style={{ width: `${Math.min(100, Math.max(8, (part.words / longest) * 100))}%` }} /></span>
                    <span className="text-right font-mono text-[10px] opacity-55">{Math.max(1, Math.round(part.words / 230))}m</span>
                  </a>
                </li>
              ))}
            </ol>
          </nav>
        ) : null}
      </div>
    </header>
  );
}
