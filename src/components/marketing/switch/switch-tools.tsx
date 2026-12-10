import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { BODY, H2, LABEL, SECTION, WRAP } from "@/components/marketing/home/ui";
import { TOOLS, type History } from "./switch-data";

// 12 by 12 pixel glyphs for how a tool's history comes along. "y" is yellow, "#" is ink.
const GLYPHS: Record<History, readonly string[]> = {
  import: [
    "............",
    ".....##.....",
    ".....##.....",
    ".....##.....",
    "...######...",
    "....####....",
    ".....##.....",
    "#..........#",
    "#..........#",
    "#.yyyyyyyy.#",
    "############",
    "............",
  ],
  soon: [
    "............",
    ".....##.....",
    ".....##.....",
    ".....##.....",
    "...######...",
    "....####....",
    ".....##.....",
    "#..........#",
    "#..........#",
    "#.y.y.y.y..#",
    "############",
    "............",
  ],
  keep: [
    "............",
    "############",
    "#..........#",
    "############",
    ".#........#.",
    ".#..yyyy..#.",
    ".#........#.",
    ".#........#.",
    ".#........#.",
    ".##########.",
    "............",
    "............",
  ],
};

function Glyph({ kind }: { kind: History }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 12 12"
      className="size-6 shrink-0"
      shapeRendering="crispEdges"
    >
      {GLYPHS[kind].flatMap((row, y) =>
        [...row].map((c, x) =>
          c === "." ? null : (
            <rect
              key={`${x}-${y}`}
              x={x}
              y={y}
              width="1"
              height="1"
              fill={c === "y" ? "#f4d44d" : "currentColor"}
            />
          ),
        ),
      )}
    </svg>
  );
}

const ring =
  "focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#090909]";

/**
 * Pick the tool you are leaving: one tile per tool, each saying what changes for live traces,
 * how the history comes along, and linking its docs guide. A link to /switch#langfuse (or any
 * tool's slug) lands on and frames that tile.
 */
export function SwitchTools() {
  return (
    <section
      id="tools"
      className={`relative scroll-mt-16 text-[#090909] ${SECTION}`}
      aria-labelledby="sw-tools"
    >
      <div className={WRAP}>
        <div className="grid gap-8 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:items-end lg:gap-14">
          <h2 id="sw-tools" className={`max-w-[14ch] ${H2}`}>
            Pick the tool you&rsquo;re leaving.
          </h2>
          <div>
            <p className={`max-w-[40ch] text-black/75 ${BODY}`}>
              Each one has a guide written for it: what to change, what to
              export first, and what stays behind.
            </p>
            <ul className={`mt-6 grid gap-2.5 text-black/70 ${LABEL}`}>
              <li className="flex items-center gap-3">
                <Glyph kind="import" />
                History imports today
              </li>
              <li className="flex items-center gap-3">
                <Glyph kind="soon" />
                Imports with the next SDK release
              </li>
              <li className="flex items-center gap-3">
                <Glyph kind="keep" />
                History stays where it is
              </li>
            </ul>
          </div>
        </div>
        <ul className="mt-10 grid gap-3 sm:gap-4 sm:grid-cols-2 lg:grid-cols-4 md:mt-12">
          {TOOLS.map((t) => (
            <li
              key={t.slug}
              id={t.slug}
              className="group/tile relative scroll-mt-28"
            >
              <div className="flex h-full flex-col border-2 border-[#090909] bg-[#eceae3] p-4 sm:p-5 transition-[transform,box-shadow] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] hover:-translate-x-0.5 hover:-translate-y-0.5 hover:shadow-[6px_6px_0_0_#090909] group-target/tile:shadow-[6px_6px_0_0_#090909] group-target/tile:outline-2 group-target/tile:outline-offset-4 group-target/tile:outline-[#f4d44d] motion-reduce:transition-none">
                <h3 className="font-pixel text-[clamp(1.5rem,2.1vw,2rem)] leading-[0.95] tracking-[-0.05em]">
                  {t.name}
                </h3>
                <p className="mt-4 hidden text-[15px] leading-6 text-black/75 sm:block">
                  {t.live}
                </p>
                <p className="mt-4 flex items-start gap-2.5 border-black/20 pt-3 text-[14px] sm:border-t sm:pt-4 leading-5">
                  <Glyph kind={t.history} />
                  <span>
                    {t.historyText}
                    {t.history === "soon" ? ", next SDK release" : ""}
                  </span>
                </p>
                <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-1 pt-2 sm:pt-5">
                  <Link
                    href={t.guide}
                    className={`inline-flex min-h-11 items-center gap-2 underline decoration-black/30 underline-offset-4 hover:decoration-black ${LABEL} ${ring}`}
                  >
                    Read the guide{" "}
                    <ArrowRight className="size-3.5" aria-hidden="true" />
                  </Link>
                  {t.compare && (
                    <Link
                      href={t.compare}
                      className={`inline-flex min-h-11 items-center text-black/55 hover:text-black ${LABEL} ${ring}`}
                    >
                      vs Uncoil
                    </Link>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
