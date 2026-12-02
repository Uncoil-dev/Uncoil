"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight, Search, X } from "lucide-react";
import { appHref } from "@/lib/app-links";
import { splitInlineCode } from "@/lib/changelog-feed";
import { IDEAS_BOARD_URL } from "@/lib/community";
import { FEATURES } from "@/components/marketing/feature/feature-data";
import { Closing, Eyebrow, Icon } from "@/components/marketing/feature/feature-page";
import { BODY, H2, H3, HERO, LABEL, primary, secondary } from "@/components/marketing/home/ui";
import { Reveal } from "@/components/marketing/landing/reveal";
import { useCalm } from "@/components/marketing/home/use-calm";
import { PathStrip } from "@/components/marketing/pricing/path-strip";
import { UseCaseScene } from "@/components/marketing/use-case/use-case-scene";
import { KINDS, busiestAreas, matches, newestPerArea, shipped, type Chapter, type Entry, type Filter } from "./changelog-data";

const WRAP = "mx-auto w-full max-w-[1360px] px-5 md:px-10";
const ring = "focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2";
const Arrow = () => <ArrowRight className="size-4 shrink-0 transition-transform group-hover:translate-x-1 motion-reduce:transition-none" aria-hidden="true" />;

/** How many notes of a long chapter show before "Show all". */
const FOLD = 8;
/** How many stones the top scene lays down, one per area that changed most recently. */
const STONES = 6;

function Prose({ text }: { text: string }) {
  return (
    <>
      {splitInlineCode(text).map((part, n) =>
        part.code ? (
          <code key={n} className="font-mono text-[0.88em]">
            {part.text}
          </code>
        ) : (
          part.text
        ),
      )}
    </>
  );
}

function formatDate(date: string) {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** The top: is this product still moving? The robot lays the newest changes down as stones, the newest last and in yellow. */
function Top({ chapters }: { chapters: readonly Chapter[] }) {
  const newest = newestPerArea(chapters, STONES).reverse();
  const latest = chapters.find((c) => c.released);
  return (
    <header className="[overflow:clip] bg-[#090909] text-[#eceae3]">
      <div className={`${WRAP} pt-10 md:pt-14`}>
        <p className={`text-[#eceae3]/60 ${LABEL}`}>Changelog{latest ? ` · latest release ${latest.code}` : ""}</p>
        <div className="mt-4 grid items-end gap-8 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,0.75fr)] lg:gap-16">
          <h1 className={`${HERO} !text-[clamp(2.8rem,6vw,5.75rem)]`}>What changed, and when.</h1>
          <div>
            <p className={`text-[#eceae3]/75 ${BODY}`}>Every change to Uncoil, taken straight from the release log. Newest first, with nothing padded.</p>
            <div className="mt-7 flex flex-wrap gap-4">
              <Link href={appHref("/sign-up")} className={primary("ink")}>
                Start free <Arrow />
              </Link>
              <a href="#log" className={secondary("ink")}>
                Search the log
              </a>
            </div>
          </div>
        </div>
      </div>
      <div className={`${WRAP} mt-10 md:mt-14`}>
        <div className="border-2 border-[#eceae3]">
          <UseCaseScene laying icons={newest.map((e) => e.icon)} hot={newest.length - 1} className="h-[212px] overflow-hidden md:h-[324px]" />
          {/* One label under each stone: which part of Uncoil it is, and what changed there. */}
          <ol className="grid border-t-2 border-[#eceae3]" style={{ gridTemplateColumns: `repeat(${newest.length}, minmax(0, 1fr))` }}>
            {newest.map((e, i) => {
              const last = i === newest.length - 1;
              return (
                <li key={e.id} className={`px-1 py-3 text-center md:px-4 md:py-4 ${i > 0 ? "border-l-2 border-[#eceae3]" : ""} ${last ? "bg-[#f4d44d] text-[#090909]" : ""}`}>
                  <p className={`[overflow-wrap:anywhere] ${LABEL} max-md:text-[8px] max-md:tracking-[0.04em]`}>{e.area}</p>
                  <p className={`mt-2 line-clamp-3 text-[13px] leading-5 max-lg:hidden ${last ? "" : "text-[#eceae3]/70"}`}>
                    <Prose text={e.lead} />
                  </p>
                </li>
              );
            })}
          </ol>
          <p className="border-t-2 border-[#eceae3] px-5 py-3 text-[14px] text-[#eceae3]/70">The six parts of Uncoil that changed most recently, oldest to newest. The yellow one is the latest change.</p>
        </div>
      </div>
    </header>
  );
}

/** Where the work went: the four product areas with the most changes. Picking one filters the log to it. */
function Areas({ chapters, onPick }: { chapters: readonly Chapter[]; onPick: (area: string) => void }) {
  const calm = useCalm();
  const areas = busiestAreas(chapters);
  const [lit, setLit] = useState(0);
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (calm || held) return;
    const id = window.setInterval(() => setLit((v) => (v + 1) % areas.length), 2600);
    return () => window.clearInterval(id);
  }, [calm, held, areas.length]);
  return (
    <section className="bg-[#090909] pb-16 text-[#eceae3] md:pb-20" aria-labelledby="areas">
      <div className={`${WRAP} pt-14 md:pt-20`}>
        <Eyebrow on="ink">Where the work went</Eyebrow>
        <h2 id="areas" className={`mt-6 max-w-4xl ${H2}`}>
          Most of it lands in the product.
        </h2>
        <Reveal className="mt-10">
          <ul className="grid border-l-2 border-t-2 border-[#eceae3] sm:grid-cols-2 lg:grid-cols-4" onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)}>
            {areas.map((a, i) => (
              <li key={a.name} className="border-b-2 border-r-2 border-[#eceae3]">
                <button
                  type="button"
                  onClick={() => onPick(a.name)}
                  className={`group flex h-full w-full flex-col p-6 text-left transition-colors duration-500 hover:bg-[#eceae3] hover:text-[#090909] sm:min-h-[21rem] md:p-7 ${!held && i === lit ? "bg-[#eceae3] text-[#090909]" : ""} ${ring} focus-visible:outline-[#f4d44d]`}
                >
                  <span className="flex w-full items-start justify-between gap-4">
                    <Icon name={a.icon} />
                    <span className="font-pixel text-[4.5rem] leading-[0.8] tracking-[-0.06em]">{a.count}</span>
                  </span>
                  <span className="mt-auto block pt-8 font-pixel text-[1.9rem] leading-[0.95] tracking-[-0.05em]">{a.name}</span>
                  <span className="mt-3 block text-[15px] leading-6 opacity-75">
                    Latest: <Prose text={a.newest} />
                  </span>
                  <span className={`mt-5 flex items-center gap-2 ${LABEL}`}>
                    See all {a.count} <Arrow />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </Reveal>
      </div>
    </section>
  );
}

const KIND_TAG = {
  Features: "New",
  Fixes: "Fix",
  SDK: "SDK",
  Notes: "",
} as const;

/** One note. A folded note stays in the markup, hidden, so search engines still read the whole log. */
function Row({ entry, newest, folded }: { entry: Entry; newest: boolean; folded: boolean }) {
  return (
    <li className={`${folded ? "hidden" : "grid"} grid-cols-[36px_minmax(0,1fr)] gap-x-5 gap-y-2 border-b-2 border-[#090909] py-5 md:grid-cols-[36px_minmax(0,1fr)_auto] md:px-2`}>
      <Icon name={entry.icon} size={36} />
      <p className="min-w-0 text-[17px] leading-7">
        <span className="font-medium">
          <Prose text={entry.lead} />
        </span>
        {entry.rest && (
          <span className="mt-1 block text-[15px] leading-6 text-[#090909]/70">
            <Prose text={entry.rest} />
          </span>
        )}
      </p>
      <p className={`max-md:col-start-2 md:pt-1.5 md:text-right ${LABEL}`}>
        {newest ? <span className="bg-[#f4d44d] px-2 py-1">Newest</span> : <span className="text-[#090909]/60">{entry.kind === "Notes" ? entry.group : `${KIND_TAG[entry.kind]} · ${entry.area}`}</span>}
      </p>
    </li>
  );
}

/** The whole log: did the thing I need ship? Search it, or narrow it to features, fixes or SDK changes. */
function Log({ chapters, filter, setFilter }: { chapters: readonly Chapter[]; filter: Filter; setFilter: (f: Filter) => void }) {
  const [open, setOpen] = useState<readonly string[]>([]);
  const all = chapters.flatMap((c) => c.entries);
  const narrowed = filter.kind !== "All" || filter.area !== null || filter.query.trim() !== "";
  const shown = chapters
    .map((c) => ({
      ...c,
      entries: c.entries.filter((e) => matches(e, filter)),
    }))
    .filter((c) => c.entries.length > 0);
  const found = shown.reduce((n, c) => n + c.entries.length, 0);
  const newestId = shipped(chapters)[0]?.id;
  const tabs = (["All", ...KINDS] as const).map((kind) => [kind, kind === "All" ? all.length : all.filter((e) => e.kind === kind).length] as const);
  const clear = () => setFilter({ kind: "All", area: null, query: "" });
  return (
    <section id="log" className="scroll-mt-20 bg-[#eceae3] pb-16 pt-14 text-[#090909] md:pb-24 md:pt-20" aria-labelledby="log-title">
      <div className={WRAP}>
        <Eyebrow on="cream">The whole log</Eyebrow>
        <h2 id="log-title" className={`mt-6 max-w-4xl ${H2}`}>
          Did your thing ship?
        </h2>
        <div className="mt-10 grid gap-10 lg:grid-cols-[minmax(0,300px)_minmax(0,1fr)] lg:gap-16">
          <div className="self-start lg:sticky lg:top-28">
            <label className="flex items-center gap-3 border-2 border-[#090909] bg-[#eceae3] px-4 shadow-[6px_6px_0_0_#090909] focus-within:shadow-[6px_6px_0_0_#f4d44d]">
              <Search className="size-4 shrink-0" aria-hidden="true" />
              <span className="sr-only">Search the changelog</span>
              <input
                type="search"
                value={filter.query}
                onChange={(e) => setFilter({ ...filter, query: e.target.value })}
                placeholder="Search: alerts, SDK, trial…"
                className="min-h-14 w-full min-w-0 bg-transparent font-mono text-[13px] outline-none placeholder:text-[#090909]/50 [&::-webkit-search-cancel-button]:hidden"
              />
            </label>
            <ul role="tablist" aria-label="Kind of change" className="mt-8 grid grid-cols-2 border-l-2 border-t-2 border-[#090909] sm:grid-cols-5 lg:grid-cols-1">
              {tabs.map(([kind, count]) => (
                <li key={kind} className="border-b-2 border-r-2 border-[#090909]">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={filter.kind === kind}
                    onClick={() => setFilter({ ...filter, kind })}
                    className={`flex min-h-12 w-full items-center justify-between gap-3 px-4 transition-colors duration-300 ${filter.kind === kind ? "bg-[#090909] text-[#eceae3]" : "hover:bg-[#090909]/10"} ${LABEL} ${ring} focus-visible:outline-[#090909]`}
                  >
                    {kind}
                    <span className="opacity-60">{count}</span>
                  </button>
                </li>
              ))}
            </ul>
            <p className="mt-6 flex min-h-8 flex-wrap items-center gap-3 text-[14px] text-[#090909]/70" role="status">
              {narrowed ? `${found} of ${all.length} notes` : `${all.length} notes`}
              {filter.area && (
                <button type="button" onClick={() => setFilter({ ...filter, area: null })} className={`flex items-center gap-2 bg-[#090909] px-2 py-1.5 text-[#eceae3] ${LABEL} ${ring} focus-visible:outline-[#090909]`}>
                  {filter.area} <X className="size-3" aria-hidden="true" />
                  <span className="sr-only">Remove this filter</span>
                </button>
              )}
            </p>
          </div>
          <div className="min-w-0">
            {shown.map((chapter, n) => {
              const folded = !narrowed && !open.includes(chapter.code) && chapter.entries.length > FOLD + 2;
              return (
                <article key={chapter.code} id={`release-${chapter.code}`} className={`scroll-mt-24 ${n > 0 ? "mt-16" : ""}`}>
                  <header className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3 border-b-2 border-[#090909] pb-4">
                    <h3 className={H3}>{chapter.title}</h3>
                    <p className={`pb-1 text-[#090909]/60 ${LABEL}`}>{chapter.date ? `Released ${formatDate(chapter.date)}` : "Merged, waiting for its release number"}</p>
                  </header>
                  <ul>
                    {chapter.entries.map((entry, i) => (
                      <Row key={entry.id} entry={entry} newest={entry.id === newestId} folded={folded && i >= FOLD} />
                    ))}
                  </ul>
                  {folded && (
                    <button type="button" onClick={() => setOpen([...open, chapter.code])} className={`mt-8 ${secondary("cream")}`}>
                      Show all {chapter.entries.length}
                    </button>
                  )}
                </article>
              );
            })}
            {found === 0 && (
              <div className="border-2 border-[#090909] bg-[#090909] p-7 text-[#eceae3] shadow-[10px_10px_0_0_#f4d44d] md:p-10">
                <p className={H3}>Not in the log.</p>
                <p className={`mt-4 max-w-xl text-[#eceae3]/75 ${BODY}`}>Nothing here matches that. If it is something you need, ask for it on the public ideas board, where anyone can post or vote.</p>
                <div className="mt-7 flex flex-wrap gap-4">
                  <a href={IDEAS_BOARD_URL} className={primary("ink")}>
                    Ask for it <Arrow />
                  </a>
                  <button type="button" onClick={clear} className={secondary("ink")}>
                    Clear the search
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

const WAYS = [
  {
    href: "/changelog/rss.xml",
    icon: "bell",
    title: "The feed",
    body: "Every release lands in your feed reader. No email and no account.",
    go: "Open the feed",
  },
  {
    href: "/roadmap",
    icon: "flag",
    title: "The roadmap",
    body: "What has shipped, what is in progress and what is planned, on one page.",
    go: "See what is next",
  },
  {
    href: IDEAS_BOARD_URL,
    icon: "bubble",
    title: "The ideas board",
    body: "Post what is missing, or vote on someone else's idea. It is public.",
    go: "Request a feature",
  },
] as const;

/** How to keep up, and how to ask for what is missing: three stops the robot walks. */
function KeepUp() {
  const [at, setAt] = useState(-1);
  return (
    <section className="bg-[#090909] pb-16 pt-14 text-[#eceae3] md:pb-24 md:pt-20" aria-labelledby="keep-up">
      <div className={WRAP}>
        <Eyebrow on="ink">Keep up</Eyebrow>
        <h2 id="keep-up" className={`mt-6 max-w-4xl ${H2}`}>
          Follow along, or ask for the next one.
        </h2>
        <PathStrip stops={[1 / 6, 1 / 2, 5 / 6]} wait={2.6} onStop={setAt} className="mt-8 h-[84px] max-lg:hidden" />
        <Reveal>
          <ul className="grid border-l-2 border-t-2 border-[#eceae3] max-lg:mt-8 lg:grid-cols-3">
            {WAYS.map((w, i) => (
              <li key={w.href} className="border-b-2 border-r-2 border-[#eceae3]">
                <a
                  href={w.href}
                  className={`group flex h-full flex-col p-6 transition-colors duration-300 hover:bg-[#eceae3] hover:text-[#090909] md:p-7 lg:min-h-[17rem] ${i === at ? "bg-[#eceae3] text-[#090909]" : ""} ${ring} focus-visible:outline-[#f4d44d]`}
                >
                  <Icon name={w.icon} />
                  <span className="mt-auto block pt-8 font-pixel text-[1.9rem] leading-[0.95] tracking-[-0.05em]">{w.title}</span>
                  <span className="mt-3 block text-[15px] leading-6 opacity-75">{w.body}</span>
                  <span className={`mt-5 flex items-center gap-2 ${LABEL}`}>
                    <span>{w.go}</span> <Arrow />
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </Reveal>
      </div>
    </section>
  );
}

/**
 * The /changelog page, top to bottom: whether the product is moving, where the work went, the
 * whole log to search, how to follow or ask, and a way in. Each section answers one question.
 */
export function ChangelogPage({ chapters }: { chapters: readonly Chapter[] }) {
  const calm = useCalm();
  const [filter, setFilter] = useState<Filter>({
    kind: "All",
    area: null,
    query: "",
  });
  const pick = (area: string) => {
    setFilter({ kind: "All", area, query: "" });
    document.getElementById("log")?.scrollIntoView({ behavior: calm ? "auto" : "smooth" });
  };
  return (
    <div className="overflow-x-clip bg-[#090909]">
      <Top chapters={chapters} />
      <Areas chapters={chapters} onPick={pick} />
      <Log chapters={chapters} filter={filter} setFilter={setFilter} />
      <KeepUp />
      <div className="h-10 bg-[#eceae3] md:h-14" aria-hidden="true" />
      <Closing
        line="Ship with eyes open."
        label="More to read"
        next={[
          {
            href: "/docs",
            title: "Docs",
            sub: "Install the SDK and send a first run.",
          },
          {
            href: "/product/trace-viewer",
            title: FEATURES["trace-viewer"].name,
            sub: FEATURES["trace-viewer"].headline,
          },
          {
            href: "/how-we-work",
            title: "How we work",
            sub: "Public pricing, the MIT license and where data is stored.",
          },
        ]}
      />
    </div>
  );
}
