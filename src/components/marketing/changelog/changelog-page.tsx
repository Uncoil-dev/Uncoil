"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { motion, MotionConfig, useInView } from "framer-motion";
import { ArrowRight, ArrowUpRight, Check, Copy, Search, X } from "lucide-react";
import { appHref } from "@/lib/app-links";
import { splitInlineCode } from "@/lib/changelog-feed";
import { IDEAS_BOARD_URL } from "@/lib/community";
import { ICONS, type IconName } from "@/components/marketing/feature/feature-icons";
import { spritePaths } from "@/components/marketing/home/kit";
import { GRID, GRID_RICH, PaperGround } from "@/components/marketing/home/paper";
import { SeamBand } from "@/components/marketing/home/seam-band";
import { Corners, DASHES } from "@/components/marketing/home/rounds/broke-simple";
import { DarkField } from "@/components/marketing/home/rounds/dark-field";
import { BODY, EASE, H2, H3, LABEL, primary, secondary } from "@/components/marketing/home/ui";
import { useCalm } from "@/components/marketing/home/use-calm";
import { AREAS, KINDS, matches, shipped, type Chapter, type Entry, type Filter, type Kind } from "./changelog-data";

// The /changelog page, built from the homepage's parts: a light hero with the newest change and
// its real screen, a dark strip of counts, the whole log as a ruled ledger on paper with area tabs,
// and a dark closing on how to follow along. Each section answers one question.

const WRAP = "mx-auto w-full max-w-[1360px] px-5 md:px-10";
const ring = "focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2";
const INK = "#090909";
const SKIN = { hero: GRID_RICH, dark: { ...DASHES, backgroundColor: INK }, paper: GRID };
const Arrow = () => <ArrowRight className="size-4 shrink-0 transition-transform group-hover:translate-x-1 motion-reduce:transition-none" aria-hidden="true" />;

/** How many notes of a long chapter show before "Show all". */
const FOLD = 12;
export const FEED_URL = "/changelog/rss.xml";
export const RELEASES_URL = "https://github.com/Uncoil-dev/Uncoil/releases";

/** Real product screens for the areas that have one, from the demo project. */
export const SCREENS: Partial<Record<string, { src: string; w: number; h: number; alt: string }>> = {
  "Error groups": { src: "/images/product-screens/error-groups-3.webp", w: 1488, h: 824, alt: "Error groups on the Tracing page of the Uncoil demo project" },
  "Runs and traces": { src: "/images/product-screens/trace-3.webp", w: 2000, h: 958, alt: "A failed run open in the Uncoil trace view" },
  Alerts: { src: "/images/product-screens/alerts-3.webp", w: 2000, h: 952, alt: "Alert rules in the Uncoil demo project" },
  Costs: { src: "/images/product-screens/costs-3.webp", w: 2000, h: 1101, alt: "The Costs page of the Uncoil demo project" },
};

function Icon({ name, size = 28 }: { name: IconName; size?: number }) {
  const { cream, yellow } = spritePaths(ICONS[name]);
  return (
    <svg viewBox="0 0 12 12" width={size} height={size} shapeRendering="crispEdges" className="shrink-0" aria-hidden="true">
      <path d={cream} fill="currentColor" />
      <path d={yellow} fill="#f4d44d" />
    </svg>
  );
}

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
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
}

/** The newest shipped change whose area has a real screen, for the top of the page. */
export function featured(chapters: readonly Chapter[]) {
  const entry = shipped(chapters).find((e) => SCREENS[e.area]);
  return entry ? { entry, chapter: chapters.find((c) => c.entries.includes(entry))! } : null;
}

/** Is this product alive? The headline, and the newest change shown on its real screen. */
function Top({ chapters }: { chapters: readonly Chapter[] }) {
  const calm = useCalm();
  const pick = featured(chapters);
  const release = chapters.find((c) => c.released);
  const since = chapters.find((c) => !c.released);
  const shot = pick && SCREENS[pick.entry.area];
  const fade = (d: number) => ({ initial: { opacity: 0, y: 18 }, animate: { opacity: 1, y: 0 }, transition: calm ? { duration: 0 } : { duration: 0.9, delay: d, ease: EASE } });
  return (
    <PaperGround marks="release" rich>
      <header className={`${WRAP} grid items-center gap-12 pb-20 pt-14 md:pt-20 lg:min-h-[min(820px,calc(100svh-64px))] lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-16 lg:pb-24`}>
        <div>
          <motion.h1 {...fade(0.05)} className="max-w-[10ch] font-pixel text-[clamp(3rem,6.4vw,6.5rem)] normal-case leading-[0.88] tracking-[-0.07em]">
            What changed, and when<span className="text-[#f4d44d] [text-shadow:3px_3px_0_#090909]">.</span>
          </motion.h1>
          <motion.p {...fade(0.18)} className={`mt-6 max-w-[32rem] text-[#090909]/75 ${BODY}`}>
            Every change to Uncoil, taken straight from the release log. Newest first, with nothing padded.
          </motion.p>
          <motion.div {...fade(0.28)} className="mt-8 flex flex-wrap gap-4">
            <Link href={appHref("/sign-up")} className={primary("cream")}>
              Start free <Arrow />
            </Link>
            <a href="#log" className={secondary("cream")}>
              Search the log
            </a>
          </motion.div>
          <motion.p {...fade(0.36)} className={`mt-10 text-[#090909]/60 ${LABEL}`}>
            {release?.date ? `Latest release ${release.code}, ${formatDate(release.date)}` : "No dated release yet"}
            {since ? ` · ${since.entries.length} notes merged since` : ""}
          </motion.p>
        </div>
        {pick && shot && (
          <motion.figure
            initial={calm ? false : { opacity: 0, y: 40 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 1.1, delay: 0.4, ease: EASE }}
            className="relative bg-[#090909] px-5 pb-0 pt-7 text-[#eceae3] md:px-9 md:pt-9"
            style={DASHES}
          >
            <Corners />
            <p className={`flex items-center gap-3 text-[#eceae3]/60 ${LABEL}`}>
              <Icon name={pick.entry.icon} size={22} />
              Newest in {pick.entry.area} · {pick.chapter.title}
            </p>
            <figcaption className="mt-4 max-w-[40ch] text-lg max-md:line-clamp-4 leading-7 md:text-xl md:leading-8">
              <Prose text={pick.entry.lead} />
            </figcaption>
            {/* The real screen hangs out of the panel's bottom edge on a hard yellow shadow. */}
            <div className="relative -mb-10 mt-7 border-2 border-[#090909] shadow-[10px_10px_0_0_#f4d44d] md:-mb-14">
              <Image src={shot.src} alt={shot.alt} width={shot.w} height={shot.h} loading="eager" fetchPriority="high" sizes="(min-width: 1024px) 720px, 100vw" className="block h-auto w-full" />
            </div>
          </motion.figure>
        )}
      </header>
    </PaperGround>
  );
}

/** Counts up once, the first time it scrolls into view; without JavaScript the final number shows. */
function Count({ to }: { to: number }) {
  const calm = useCalm();
  const ref = useRef<HTMLSpanElement>(null);
  const seen = useInView(ref, { once: true, amount: 0.6 });
  const armed = useRef(false);
  // Before it is seen, the number waits at 0; it is written straight to the element so the
  // server markup keeps the real figure.
  useEffect(() => {
    if (calm || seen || armed.current || !ref.current) return;
    armed.current = true;
    ref.current.textContent = "0";
  }, [calm, seen]);
  useEffect(() => {
    const el = ref.current;
    if (!seen || !armed.current || !el) return;
    const start = performance.now();
    let raf = 0;
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / 900);
      el.textContent = String(Math.round(to * (1 - (1 - p) ** 3)));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      el.textContent = String(to);
    };
  }, [seen, to]);
  return (
    <span ref={ref} className="tabular-nums">
      {to}
    </span>
  );
}

const FACT_ICON: Record<Kind, IconName> = { Features: "flag", Fixes: "wrench", SDK: "code", Notes: "sheet" };
const FACT_TEXT: Record<Kind, string> = { Features: "New features", Fixes: "Fixes", SDK: "SDK changes", Notes: "Release notes" };

/** How much ships? The log in four counts. Each count opens the log narrowed to that kind. */
function Counts({ chapters, onKind }: { chapters: readonly Chapter[]; onKind: (kind: Kind) => void }) {
  const all = chapters.flatMap((c) => c.entries);
  const facts = KINDS.filter((k) => k !== "Notes").map((k) => ({ kind: k, n: all.filter((e) => e.kind === k).length }));
  const areas = new Set(shipped(chapters).map((e) => e.area)).size;
  return (
    <section className="relative bg-[#090909] text-[#eceae3]" style={DASHES} aria-label="The log in numbers">
      <DarkField />
      <div className={`${WRAP} relative py-14 md:py-20`}>
        <Corners />
        <ul className="grid grid-cols-2 lg:grid-cols-4">
          {[...facts.map((f) => ({ key: f.kind, n: f.n, icon: FACT_ICON[f.kind], text: FACT_TEXT[f.kind], kind: f.kind as Kind | null })), { key: "areas", n: areas, icon: "table" as IconName, text: "Parts of Uncoil touched", kind: null }].map((f, i) => {
            const body = (
              <>
                <Icon name={f.icon} />
                <span className="mt-5 block font-pixel text-[clamp(2.6rem,4.6vw,4.5rem)] leading-[0.9] tracking-[-0.07em]">
                  <Count to={f.n} />
                </span>
                <span className="mt-3 flex items-center gap-2 text-[15px] leading-6 text-[#eceae3]/75 group-hover:text-[#eceae3] md:text-base">
                  {f.text} {f.kind && <Arrow />}
                </span>
              </>
            );
            const pad = "block h-full w-full px-5 py-7 text-left md:px-9 md:py-8";
            return (
              <li key={f.key} className={`border-[#eceae3]/20 ${i % 2 ? "border-l" : ""} ${i > 1 ? "border-t lg:border-t-0" : ""} ${i === 2 ? "lg:border-l" : ""}`}>
                {f.kind ? (
                  <button type="button" onClick={() => onKind(f.kind!)} className={`group ${pad} ${ring} focus-visible:-outline-offset-4 focus-visible:outline-[#f4d44d]`}>
                    {body}
                  </button>
                ) : (
                  <div className={pad}>{body}</div>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}

/** One ledger row. A folded row stays in the markup, hidden, so search engines still read the whole log. */
function Row({ entry, chapter, folded, picture }: { entry: Entry; chapter: Chapter; folded: boolean; picture: boolean }) {
  const shot = picture ? SCREENS[entry.area] : undefined;
  return (
    <li className={`${folded ? "hidden" : "grid"} grid-cols-[28px_minmax(0,1fr)] gap-x-4 gap-y-2 border-b border-[#090909]/25 py-5 md:grid-cols-[150px_28px_minmax(0,1fr)_150px] md:gap-x-6`}>
      <p className={`text-[#090909]/60 max-md:col-span-2 max-md:row-start-1 md:pt-1 ${LABEL}`}>
        {chapter.title} · {entry.kind === "Notes" ? entry.group : entry.kind === "SDK" ? "SDK" : entry.kind === "Fixes" ? "Fix" : "New"}
      </p>
      <span className="pt-0.5">
        <Icon name={entry.icon} size={28} />
      </span>
      <div className="min-w-0">
        <p className="text-[17px] leading-7">
          <span className="font-medium">
            <Prose text={entry.lead} />
          </span>
          {entry.rest && (
            <span className="mt-1 block text-[15px] leading-6 text-[#090909]/70">
              <Prose text={entry.rest} />
            </span>
          )}
        </p>
        {shot && (
          <div className="mt-5 max-w-[560px] border-2 border-[#090909] shadow-[8px_8px_0_0_#090909]">
            <Image src={shot.src} alt={shot.alt} width={shot.w} height={shot.h} sizes="560px" className="block h-auto w-full" />
          </div>
        )}
      </div>
      <p className={`max-md:col-start-2 md:pt-1 md:text-right ${LABEL}`}>{entry.area}</p>
    </li>
  );
}

/** Did my thing ship? Area tabs with their own pixel icons, a search, the kind of change, and the ruled ledger. */
function Log({ chapters, filter, setFilter }: { chapters: readonly Chapter[]; filter: Filter; setFilter: (f: Filter) => void }) {
  const [open, setOpen] = useState<readonly string[]>([]);
  const all = chapters.flatMap((c) => c.entries);
  const narrowed = filter.kind !== "All" || filter.area !== null || filter.query.trim() !== "";
  const shown = chapters.map((c) => ({ chapter: c, entries: c.entries.filter((e) => matches(e, filter)) })).filter((c) => c.entries.length > 0);
  const found = shown.reduce((n, c) => n + c.entries.length, 0);
  const areaTabs = AREAS.map((a) => ({ name: a.name, icon: a.icon, count: all.filter((e) => e.area === a.name).length }))
    .filter((a) => a.count > 0)
    .sort((a, b) => b.count - a.count);
  const kindTabs = (["All", ...KINDS] as const).map((kind) => [kind, kind === "All" ? all.length : all.filter((e) => e.kind === kind).length] as const);
  // One picture per pictured area, on its newest row in view.
  const pictured = new Set<string>();
  const clear = () => setFilter({ kind: "All", area: null, query: "" });
  const tab = (on: boolean) => `${on ? "bg-[#090909] text-[#eceae3]" : "bg-[#eceae3]/70 hover:bg-[#090909]/10"} transition-colors duration-300 ${ring} focus-visible:outline-[#090909]`;
  return (
    <section id="log" className="scroll-mt-20 pb-20 pt-14 md:pb-28 md:pt-20" aria-labelledby="log-title">
      <div className={WRAP}>
        <div className="flex flex-wrap items-end justify-between gap-x-12 gap-y-8">
          <div>
            <h2 id="log-title" className={`max-w-4xl ${H2}`}>
              Did your thing ship?
            </h2>
            <p className={`mt-5 max-w-xl text-[#090909]/75 ${BODY}`}>Pick a part of Uncoil, or search every note.</p>
          </div>
          <label className="flex w-full items-center gap-3 border-2 border-[#090909] bg-[#eceae3] px-4 shadow-[6px_6px_0_0_#090909] sm:w-[360px]">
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
        </div>

        <ul aria-label="Part of Uncoil" className="mt-10 flex overflow-x-auto border-l-2 border-t-2 border-[#090909] [scrollbar-width:thin] md:grid md:grid-cols-5 md:overflow-visible xl:grid-cols-7">
          {[{ name: "All", icon: "eye" as IconName, count: all.length }, ...areaTabs].map((a) => {
            const on = (a.name === "All" ? null : a.name) === filter.area;
            return (
              <li key={a.name} className="shrink-0 border-b-2 border-r-2 border-[#090909]">
                <button type="button" aria-pressed={on} onClick={() => setFilter({ ...filter, area: a.name === "All" ? null : a.name })} className={`flex h-[84px] w-[132px] flex-col justify-between p-3 text-left md:w-full ${tab(on)}`}>
                  <span className="flex items-start justify-between gap-2">
                    <Icon name={a.icon} size={24} />
                    <span className="font-mono text-[11px] opacity-60">{a.count}</span>
                  </span>
                  <span className={`truncate ${LABEL}`}>{a.name === "All" ? "All parts" : a.name}</span>
                </button>
              </li>
            );
          })}
        </ul>

        <div className="mt-6 flex min-h-12 flex-wrap items-center justify-between gap-x-8 gap-y-4">
          <ul aria-label="Kind of change" className="flex flex-wrap border-l-2 border-t-2 border-[#090909]">
            {kindTabs.map(([kind, count]) => (
              <li key={kind} className="border-b-2 border-r-2 border-[#090909]">
                <button type="button" aria-pressed={filter.kind === kind} onClick={() => setFilter({ ...filter, kind })} className={`flex min-h-11 items-center gap-2 px-4 ${LABEL} ${tab(filter.kind === kind)}`}>
                  {kind}
                  <span className="opacity-60">{count}</span>
                </button>
              </li>
            ))}
          </ul>
          <p className="flex flex-wrap items-center gap-3 text-[14px] text-[#090909]/70" role="status">
            {narrowed ? `${found} of ${all.length} notes` : `${all.length} notes`}
            {narrowed && (
              <button type="button" onClick={clear} className={`flex items-center gap-2 bg-[#090909] px-2 py-1.5 text-[#eceae3] ${LABEL} ${ring} focus-visible:outline-[#090909]`}>
                Clear <X className="size-3" aria-hidden="true" />
              </button>
            )}
          </p>
        </div>

        <div className="mt-10">
          {shown.map(({ chapter, entries }, n) => {
            const folded = !narrowed && !open.includes(chapter.code) && entries.length > FOLD + 2;
            return (
              <article key={chapter.code} id={`release-${chapter.code}`} className={`scroll-mt-24 ${n > 0 ? "mt-14" : ""}`}>
                <header className="flex flex-wrap items-end justify-between gap-x-8 gap-y-2 border-b-[3px] border-[#090909] pb-3">
                  <h3 className={H3}>{chapter.title}</h3>
                  <p className={`pb-1 text-[#090909]/60 ${LABEL}`}>{chapter.date ? `Released ${formatDate(chapter.date)}` : "Merged, waiting for its release number"}</p>
                </header>
                <ul>
                  {entries.map((entry, i) => {
                    const hidden = folded && i >= FOLD;
                    const picture = !hidden && entry.kind !== "Notes" && !!SCREENS[entry.area] && !pictured.has(entry.area);
                    if (picture) pictured.add(entry.area);
                    return <Row key={entry.id} entry={entry} chapter={chapter} folded={hidden} picture={picture} />;
                  })}
                </ul>
                {folded && (
                  <button type="button" onClick={() => setOpen([...open, chapter.code])} className={`mt-8 ${secondary("cream")}`}>
                    Show all {entries.length}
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
    </section>
  );
}

const WAYS = [
  { href: FEED_URL, icon: "bell", title: "The feed", body: "Every release in your feed reader. No email, no account.", copy: true },
  { href: RELEASES_URL, icon: "code", title: "GitHub releases", body: "Tagged versions with their notes, published automatically.", copy: false },
  { href: "/roadmap", icon: "flag", title: "The roadmap", body: "What is in progress and what is planned next.", copy: false },
  { href: IDEAS_BOARD_URL, icon: "bubble", title: "Request a feature", body: "Post what is missing, or vote on someone else's idea.", copy: false },
] as const;

function CopyFeed() {
  const [done, setDone] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(new URL(FEED_URL, window.location.origin).toString());
      setDone(true);
      window.setTimeout(() => setDone(false), 1800);
    } catch {
      setDone(false);
    }
  };
  return (
    <button type="button" onClick={copy} className={`flex min-h-10 shrink-0 items-center gap-2 border-2 border-[#090909] px-3 hover:bg-[#090909] hover:text-[#eceae3] ${LABEL} ${ring} focus-visible:outline-[#090909]`}>
      {done ? <Check className="size-3.5" aria-hidden="true" /> : <Copy className="size-3.5" aria-hidden="true" />}
      <span aria-live="polite">{done ? "Copied" : "Copy link"}</span>
    </button>
  );
}

/** Where do I follow it? A slip of four ways to keep up, beside the way in. */
function FollowAlong() {
  return (
    <section className="relative bg-[#090909] text-[#eceae3]" style={DASHES} aria-labelledby="keep-up">
      <DarkField />
      <div className={`${WRAP} relative grid items-center gap-12 py-16 md:py-24 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-16`}>
        <div>
          <h2 id="keep-up" className={`max-w-[12ch] ${H2}`}>
            Follow along, or ask for the next one.
          </h2>
          <p className={`mt-6 max-w-md text-[#eceae3]/75 ${BODY}`}>New notes land here as pull requests merge. Try what shipped on the free plan.</p>
          <div className="mt-8 flex flex-wrap gap-4">
            <Link href={appHref("/sign-up")} className={primary("ink")}>
              Start free <Arrow />
            </Link>
            <Link href="/docs" className={secondary("ink")}>
              Read the docs
            </Link>
          </div>
        </div>
        <ul className="border-2 border-[#eceae3] bg-[#eceae3] text-[#090909] shadow-[12px_12px_0_0_#f4d44d]">
          {WAYS.map((w, i) => (
            <li key={w.title} className={`flex items-center gap-4 px-5 py-5 md:px-7 ${i ? "border-t-2 border-[#090909]" : ""}`}>
              <Icon name={w.icon} size={32} />
              <div className="min-w-0 flex-1">
                <a href={w.href} className={`group inline-flex items-center gap-2 font-pixel text-[1.6rem] leading-none tracking-[-0.05em] underline-offset-4 hover:underline ${ring} focus-visible:outline-[#090909]`}>
                  {w.title}
                  {w.href.startsWith("http") ? <ArrowUpRight className="size-4" aria-hidden="true" /> : <Arrow />}
                </a>
                <p className="mt-2 text-[15px] leading-6 text-[#090909]/70">{w.body}</p>
              </div>
              {w.copy && <CopyFeed />}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/**
 * The /changelog page, top to bottom: is the product moving, how much ships, did my thing ship,
 * and where to follow it. Each section answers one question.
 */
export function ChangelogPage({ chapters }: { chapters: readonly Chapter[] }) {
  const calm = useCalm();
  const [filter, setFilter] = useState<Filter>({ kind: "All", area: null, query: "" });
  const onKind = (kind: Kind) => {
    setFilter({ kind, area: null, query: "" });
    document.getElementById("log")?.scrollIntoView({ behavior: calm ? "auto" : "smooth" });
  };
  return (
    <MotionConfig reducedMotion="user">
      <div className="overflow-x-clip bg-[#eceae3] text-[#090909]">
        <Top chapters={chapters} />
        <SeamBand from={SKIN.hero} to={SKIN.dark} kind="dissolve" seed={3} />
        <Counts chapters={chapters} onKind={onKind} />
        <SeamBand from={SKIN.dark} to={SKIN.paper} kind="stairs" seed={4} />
        <PaperGround marks="logbook">
          <Log chapters={chapters} filter={filter} setFilter={setFilter} />
        </PaperGround>
        <SeamBand from={SKIN.paper} to={SKIN.dark} kind="scan" seed={6} />
        <FollowAlong />
      </div>
    </MotionConfig>
  );
}
