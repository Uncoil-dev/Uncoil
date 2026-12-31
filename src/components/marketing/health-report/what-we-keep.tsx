import { DASHES } from "@/components/marketing/home/paper";
import { LABEL } from "@/components/marketing/home/ui";
import { KEPT } from "./data";

/** 12x12 pixel icons: "#" cream, "y" yellow. Each sits beside the word it stands for. */
const EYE = [
  "............",
  "............",
  "....####....",
  "..##....##..",
  ".#...yy...#.",
  "#...yyyy...#",
  "#...yyyy...#",
  ".#...yy...#.",
  "..##....##..",
  "....####....",
  "............",
  "............",
];
const STACK = [
  "............",
  ".##########.",
  ".#........#.",
  ".##########.",
  ".#........#.",
  ".##########.",
  ".#..yyyy..#.",
  ".##########.",
  ".#........#.",
  ".##########.",
  "............",
  "............",
];
const NONE = [
  "............",
  ".########...",
  ".#......##..",
  ".#.yy....#y.",
  ".#......y#..",
  ".#.yyy.y.#..",
  ".#....y..#..",
  ".#...y...#..",
  ".#..y....#..",
  ".##y######..",
  ".y..........",
  "............",
];

const FACTS = [
  { icon: EYE, big: "Read once", title: "We read, once", items: KEPT.read },
  { icon: STACK, big: "Totals", title: "We store, so the link keeps working", items: KEPT.kept },
  { icon: NONE, big: "No prompts", title: "Never stored", items: KEPT.never },
] as const;

function Icon({ icon }: { icon: readonly string[] }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 12 12" className="size-7 shrink-0" shapeRendering="crispEdges">
      {icon.flatMap((row, y) => [...row].map((c, x) => (c === "." ? null : <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" fill={c === "y" ? "#f4d44d" : "#eceae3"} />)))}
    </svg>
  );
}

/**
 * Do you keep my text? A dark band edge to edge: the promise on the left, then three hard facts
 * (what is read, what is kept, what never is), each with its own pixel icon and the exact list.
 */
export function WhatWeKeep() {
  return (
    <section className="relative border-b-[6px] border-[#f4d44d] bg-[#090909] text-[#eceae3]" style={DASHES} aria-labelledby="hr-keep">
      <div className="mx-auto grid w-full max-w-[1360px] lg:grid-cols-[minmax(0,4fr)_minmax(0,9fr)] md:px-10">
        <div className="px-7 py-10 md:px-9 md:py-14 lg:border-r lg:border-[#eceae3]/20">
          <h2 id="hr-keep" className="font-pixel text-[clamp(2.2rem,3.6vw,3.5rem)] normal-case leading-[0.9] tracking-[-0.07em] text-balance">We keep the totals. Never your prompts.</h2>
          <p className="mt-5 max-w-[32ch] text-base leading-7 text-[#eceae3]/70">Your file is read once to build the report. Only what the report shows is kept.</p>
        </div>
        <ul className="grid sm:grid-cols-3">
          {FACTS.map((f, i) => (
            <li key={f.big} className={`border-[#eceae3]/20 px-7 py-10 md:px-9 md:py-14 ${i ? "border-t sm:border-l sm:border-t-0" : "border-t sm:border-t-0 lg:border-t-0"}`}>
              <Icon icon={f.icon} />
              <p className="mt-6 font-pixel text-[clamp(2rem,3vw,3rem)] leading-[0.9] tracking-[-0.07em]">{f.big}</p>
              <p className={`mt-4 text-[#eceae3]/55 ${LABEL}`}>{f.title}</p>
              <ul className="mt-3 space-y-1.5 text-[15px] leading-6 text-[#eceae3]/80">
                {f.items.map((item) => <li key={item}>{item}</li>)}
              </ul>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
