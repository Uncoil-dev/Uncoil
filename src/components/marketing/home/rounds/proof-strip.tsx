import Link from "next/link";
import { Corners, DASHES } from "./broke-simple";

const COIN = [
  "............",
  "....####....",
  "..##....##..",
  ".#...yy...#.",
  ".#..y.....#.",
  "#....yy....#",
  "#......y...#",
  ".#...yy...#.",
  ".#........#.",
  "..##....##..",
  "....####....",
  "............",
];
const CODE = [
  "............",
  "............",
  "...#....#...",
  "..#......#..",
  ".#...yy...#.",
  "#....yy....#",
  ".#...yy...#.",
  "..#......#..",
  "...#....#...",
  "............",
  "............",
  "............",
];
const PIN = [
  "............",
  "....####....",
  "...#....#...",
  "..#..yy..#..",
  "..#..yy..#..",
  "...#....#...",
  "....#..#....",
  ".....##.....",
  ".....##.....",
  "............",
  "..########..",
  "............",
];
const LINES = [
  "............",
  ".##########.",
  ".#........#.",
  ".#.yyyyy..#.",
  ".#........#.",
  ".#.yyy....#.",
  ".#........#.",
  ".#........#.",
  ".#........#.",
  ".##########.",
  "............",
  "............",
];

const FACTS = [
  {
    icon: COIN,
    big: "$0",
    text: "Free for 10,000 spans a month. No card.",
    href: "/pricing",
  },
  {
    icon: CODE,
    big: "MIT",
    text: "The code is open on GitHub. Host it yourself if you like.",
    href: "https://github.com/Uncoil-dev/Uncoil",
  },
  {
    icon: PIN,
    big: "Frankfurt",
    text: "Your traces are stored in Germany.",
    href: "/security",
  },
  {
    icon: LINES,
    big: "2 lines",
    text: "An import and init(). The next run shows up traced.",
    href: "/docs",
  },
] as const;

function Icon({ icon }: { icon: readonly string[] }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 12 12"
      className="size-7 shrink-0"
      shapeRendering="crispEdges"
    >
      {icon.flatMap((row, y) =>
        [...row].map((c, x) =>
          c === "." ? null : (
            <rect
              key={`${x}-${y}`}
              x={x}
              y={y}
              width="1"
              height="1"
              fill={c === "y" ? "#f4d44d" : "#eceae3"}
            />
          ),
        ),
      )}
    </svg>
  );
}

/** Four plain facts under the hero, on one dark panel. Each fact links to the page that backs it. */
export function ProofStrip() {
  return (
    <section
      className="bg-[#eceae3] px-5 py-12 md:px-10 md:py-16"
      aria-label="Uncoil in four facts"
    >
      <div
        style={DASHES}
        className="relative mx-auto w-full max-w-[1360px] bg-[#090909] text-[#eceae3] shadow-[10px_10px_0_0_#f4d44d]"
      >
        <Corners />
        <ul className="grid sm:grid-cols-2 lg:grid-cols-4">
          {FACTS.map((f, i) => (
            <li
              key={f.big}
              className={`border-[#eceae3]/20 ${i ? "border-t sm:border-t-0 lg:border-l" : ""} ${i % 2 ? "sm:border-l" : ""} ${i > 1 ? "sm:border-t lg:border-t-0" : ""}`}
            >
              <Link
                href={f.href}
                className="group block h-full px-7 py-9 focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-[#f4d44d] md:px-9 md:py-11"
              >
                <Icon icon={f.icon} />
                <p className="mt-6 font-pixel text-[clamp(2.6rem,4.2vw,4rem)] leading-[0.9] tracking-[-0.07em]">
                  {f.big}
                </p>
                <p className="mt-3 max-w-[26ch] text-base leading-6 text-[#eceae3]/75 group-hover:text-[#eceae3]">
                  {f.text}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
