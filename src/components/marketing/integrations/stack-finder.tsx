"use client";

import { useId, useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { ArrowRight, Search } from "lucide-react";
import { appHref } from "@/lib/app-links";
import { PAPER } from "@/components/marketing/home/hero";
import { GRAIN } from "@/components/marketing/home/paper";
import { Sprite } from "@/components/marketing/home/rounds/stack-art";
import { EASE, primary } from "@/components/marketing/home/ui";
import { useCalm } from "@/components/marketing/home/use-calm";
import { GROUPS, matches, type GroupId, type Tile } from "./stack";

const ring =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909]";
const art = Object.fromEntries(GROUPS.map((g) => [g.id, g.art])) as Record<
  GroupId,
  (typeof GROUPS)[number]["art"]
>;

/**
 * The top of the integrations page. A big pixel headline, then the whole stack laid out as
 * labelled tiles on the drafting sheet. Typing or picking a group lights the tiles that match and
 * fades the rest in place, so the sheet never changes height. Every tile opens its setup guide.
 */
export function StackFinder({ tiles: TILES }: { tiles: readonly Tile[] }) {
  const calm = useCalm();
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState<GroupId | "all">("all");
  // On a phone the full sheet would run 20 rows, so it shows the first few until asked, and drops non-matches.
  const [more, setMore] = useState(false);
  const PHONE = 10;
  const searchId = useId();
  const hits = TILES.filter((t) => matches(t, query, group));
  const fade = (d: number) =>
    calm
      ? {}
      : {
          initial: { opacity: 0, y: 18 },
          animate: { opacity: 1, y: 0 },
          transition: { duration: 0.9, delay: d, ease: EASE },
        };

  return (
    <section
      className="relative isolate overflow-hidden text-[#090909]"
      style={PAPER}
      aria-labelledby="integrations-title"
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-20"
        style={GRAIN}
      />
      <div className="relative mx-auto w-full max-w-[1360px] px-5 pb-14 pt-14 md:px-10 md:pb-20 md:pt-20">
        <div>
          <motion.h1
            {...fade(0.05)}
            id="integrations-title"
            className="font-pixel text-[clamp(3rem,7vw,7rem)] normal-case leading-[0.88] tracking-[-0.07em]"
          >
            Bring your stack
            <span className="text-[#f4d44d] [text-shadow:3px_3px_0_#090909]">
              .
            </span>
          </motion.h1>
          <motion.div
            {...fade(0.18)}
            className="mt-6 flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between lg:gap-12"
          >
            <p className="max-w-[40rem] text-base leading-7 text-[#090909]/75 md:text-lg md:leading-8">
              Find your framework or model provider below. Each one has a setup
              guide with code you can copy, and your first trace shows up in
              about five minutes.
            </p>
            <div className="flex shrink-0 flex-col gap-4 sm:flex-row sm:items-center">
              <Link
                href={appHref("/sign-up")}
                className={`w-full sm:w-auto ${primary("cream")}`}
              >
                Start free{" "}
                <ArrowRight
                  className="size-4 transition-transform group-hover:translate-x-1"
                  aria-hidden="true"
                />
              </Link>
              <Link
                href="/docs/api"
                className={`inline-flex min-h-11 items-center gap-2 px-2 font-mono text-[11px] uppercase tracking-[0.14em] text-[#090909]/75 underline decoration-[#090909]/30 underline-offset-4 transition-colors hover:text-[#090909] ${ring}`}
              >
                Ingest reference
              </Link>
            </div>
          </motion.div>
        </div>

        <motion.div
          {...fade(0.3)}
          className="mt-10 border-2 border-[#090909] bg-[#eceae3] shadow-[8px_8px_0_0_#090909] md:mt-14"
        >
          <div className="flex flex-col border-b-2 border-[#090909] lg:flex-row">
            <label
              htmlFor={searchId}
              className="flex min-h-14 flex-1 items-center gap-3 px-4 focus-within:bg-[#f3f1ea] lg:border-r-2 lg:border-[#090909]"
            >
              <Search className="size-4 shrink-0" aria-hidden="true" />
              <span className="sr-only">Search integrations</span>
              <input
                id={searchId}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search: LangGraph, Bedrock, OpenTelemetry..."
                autoComplete="off"
                className="min-w-0 flex-1 bg-transparent py-3 font-mono text-[13px] placeholder:text-[#090909]/45 focus:outline-none"
              />
            </label>
            <div
              role="group"
              aria-label="Show one group"
              className="flex overflow-x-auto border-t-2 border-[#090909] lg:border-t-0"
            >
              {[{ id: "all" as const, label: "All" }, ...GROUPS].map((g) => (
                <button
                  key={g.id}
                  type="button"
                  aria-pressed={group === g.id}
                  onClick={() => setGroup(g.id)}
                  className={`min-h-14 shrink-0 whitespace-nowrap border-r-2 border-[#090909] px-4 font-mono text-[11px] uppercase tracking-[0.14em] last:border-r-0 focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-[#090909] ${group === g.id ? "bg-[#090909] text-[#eceae3]" : "hover:bg-[#090909]/[0.06]"}`}
                >
                  {g.label}
                </button>
              ))}
            </div>
          </div>

          {/* Every tile always stays in place; the ones that don't match fade back. */}
          <ul className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 xl:grid-cols-8">
            {TILES.map((t) => {
              const on = hits.includes(t);
              const phoneHidden = !on || (!more && hits.indexOf(t) >= PHONE);
              return (
                <li
                  key={t.name}
                  className={`-mb-px -mr-px border-b border-r border-[#090909]/20 transition-opacity duration-300 motion-reduce:transition-none ${on ? "" : "opacity-[0.22]"} ${phoneHidden ? "max-sm:hidden" : ""}`}
                >
                  <Link
                    href={t.href}
                    tabIndex={on ? 0 : -1}
                    aria-hidden={on ? undefined : true}
                    className={`group flex h-full min-h-14 items-center gap-2.5 px-3 py-3 transition-colors duration-200 hover:bg-[#090909] hover:text-[#eceae3] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#090909] ${on ? "" : "pointer-events-none"}`}
                  >
                    <span className="contents group-hover:hidden">
                      <Sprite name={art[t.group]} className="size-5" />
                    </span>
                    <span className="hidden group-hover:contents">
                      <Sprite
                        name={art[t.group]}
                        tone="night"
                        className="size-5"
                      />
                    </span>
                    <span className="text-[14px] font-medium leading-5">
                      {t.name}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>

          {!more && hits.length > PHONE && (
            <button
              type="button"
              onClick={() => setMore(true)}
              className="min-h-12 w-full border-t-2 border-[#090909] font-mono text-[11px] uppercase tracking-[0.14em] hover:bg-[#090909] hover:text-[#eceae3] focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-[#090909] sm:hidden"
            >
              Show all {hits.length}
            </button>
          )}
          {/* One line under the tiles, the same height whatever it says. */}
          <p className="flex min-h-14 flex-wrap items-center gap-x-2 border-t-2 border-[#090909] px-4 py-3 text-[14px] leading-6 text-[#090909]/75">
            <span role="status" className="contents">
              {hits.length ? (
                <>
                  <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#090909]">
                    {hits.length} of {TILES.length}
                  </span>
                  <span>
                    Not listed? If it exports OpenTelemetry, it already works.
                  </span>
                </>
              ) : (
                <span>
                  Nothing by that name yet. If it exports OpenTelemetry, it
                  already works.
                </span>
              )}
            </span>
            <Link
              href="/integrations/opentelemetry"
              className={`underline decoration-[#090909]/30 underline-offset-4 hover:decoration-[#090909] ${ring}`}
            >
              Set up OpenTelemetry
            </Link>
            <span aria-hidden="true">or</span>
            <Link
              href="/contact"
              className={`underline decoration-[#090909]/30 underline-offset-4 hover:decoration-[#090909] ${ring}`}
            >
              ask for an adapter
            </Link>
          </p>
        </motion.div>
      </div>
    </section>
  );
}
