import Image from "next/image";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Pixels } from "./broke-simple";

// Exploratory takes on the costs section. Same heading, sentence and real Costs screen
// (2000 x 1101) in each; every number shown is one the screen itself shows.

const SRC = "/images/product-screens/costs-2.webp";
const ALT = "The Costs screen: total cost, cost per trace, cost per day, and the spend split by model and by agent.";
const TEXT = "Uncoil prices every model call as it happens. You see the cost of each run, each model and each agent.";
const H2 = "font-pixel leading-[0.84] tracking-[-0.06em]";
const WRAP = "mx-auto w-full max-w-[1360px] px-5 md:px-10";
const PAPER = "#e7e5dd";

const RUN = ["............", "..########..", "..#......#..", "..#.yyyy.#..", "..#......#..", "..#.yy...#..", "..#......#..", "..#.yyy..#..", "..#......#..", "..#.#.#.##..", "..##.#.#.#..", "............"];
const MODEL = ["............", ".....yy.....", ".....yy.....", "..#......#..", "...#.##.#...", "....####....", "yy.######.yy", "....####....", "...#.##.#...", "..#......#..", ".....yy.....", ".....yy....."];
const AGENT = ["............", ".....yy.....", ".....##.....", "..########..", "..#......#..", "..#.y..y.#..", "..#......#..", "..#.####.#..", "..########..", "...#....#...", "..##....##..", "............"];

type Part = { x: number; y: number; w: number; h: number };
const PER_RUN: Part = { x: 0.208, y: 0.1, w: 0.39, h: 0.135 };
const BY_MODEL: Part = { x: 0.013, y: 0.578, w: 0.481, h: 0.402 };
const BY_AGENT: Part = { x: 0.506, y: 0.578, w: 0.481, h: 0.402 };

const NOTES = [
  { icon: RUN, title: "Per run", text: "Every model call is priced and added up, so each run has a cost.", part: PER_RUN },
  { icon: MODEL, title: "Per model", text: "See which model takes most of the bill.", part: BY_MODEL },
  { icon: AGENT, title: "Per agent", text: "Compare what one run costs in each of your agents.", part: BY_AGENT },
] as const;

/** The cost-per-day shape from the screen, in pixel rows. */
const DAYS = [3, 3, 9, 10, 9, 11, 11, 5, 4, 12, 11, 11, 11, 12, 7, 5, 11, 11, 10, 11, 12, 7, 5, 12, 12, 13, 11, 13, 7, 5, 4];

function Crop({ r, label, className = "" }: { r: Part; label: string; className?: string }) {
  return (
    <div
      role="img"
      aria-label={label}
      className={`bg-[#0c0f14] bg-no-repeat ${className}`}
      style={{
        aspectRatio: `${r.w * 2000} / ${r.h * 1101}`,
        backgroundImage: `url(${SRC})`,
        backgroundSize: `${100 / r.w}% auto`,
        backgroundPosition: `${(r.x / (1 - r.w)) * 100}% ${(r.y / (1 - r.h)) * 100}%`,
      }}
    />
  );
}

function Screen() {
  return <Image src={SRC} alt={ALT} width={2000} height={1101} sizes="(min-width: 1024px) 70vw, 100vw" className="block h-auto w-full" />;
}

function Demo({ on = "cream", className = "" }: { on?: "cream" | "ink"; className?: string }) {
  const look = on === "ink" ? "bg-[#f4d44d] text-[#090909] shadow-[5px_5px_0_0_#eceae3]" : "bg-[#090909] text-[#eceae3] shadow-[5px_5px_0_0_#f4d44d]";
  return (
    <Link href="/demo/project" className={`inline-flex min-h-12 items-center gap-2 px-6 text-[15px] transition-transform duration-200 hover:-translate-x-0.5 hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-current ${look} ${className}`}>
      Open the demo <ArrowRight aria-hidden="true" className="size-4" />
    </Link>
  );
}

function Note({ n, ink = false }: { n: (typeof NOTES)[number]; ink?: boolean }) {
  return (
    <div className="grid grid-cols-[2.25rem_1fr] gap-x-3">
      <span className={ink ? "h-fit w-fit bg-[#eceae3] p-0.5" : ""}>
        <Pixels icon={n.icon} />
      </span>
      <span>
        <span className="block text-lg font-medium">{n.title}</span>
        <span className={`mt-0.5 block ${ink ? "text-[#eceae3]/70" : "text-black/70"}`}>{n.text}</span>
      </span>
    </div>
  );
}

function NoteRow({ className = "" }: { className?: string }) {
  return (
    <ol className={`grid gap-8 md:grid-cols-3 ${className}`}>
      {NOTES.map((n) => (
        <li key={n.title} className="border-t-2 border-[#090909] pt-4">
          <Note n={n} />
        </li>
      ))}
    </ol>
  );
}

/** 2 · The edge is the chart: the dark block ends in the cost-per-day bars, drawn in the paper's own tone. */
function ChartEdge() {
  return (
    <section className="text-[#090909]">
      <div className="bg-[#090909] text-[#eceae3]">
        <div className={`${WRAP} grid items-end gap-8 pt-24 md:pt-32 lg:grid-cols-[minmax(0,8fr)_minmax(0,4fr)]`}>
          <h2 className={`${H2} text-[clamp(3.25rem,8vw,8.25rem)]`}>
            See what every
            <br />
            run costs.
          </h2>
          <div className="lg:pb-4">
            <p className="max-w-[34ch] text-lg leading-8 text-[#eceae3]/85">{TEXT}</p>
            <Demo on="ink" className="mt-6" />
          </div>
        </div>
        <svg aria-hidden="true" viewBox={`0 0 ${DAYS.length * 4} 16`} preserveAspectRatio="none" shapeRendering="crispEdges" className="mt-16 block h-[clamp(10rem,24vw,22rem)] w-full">
          {DAYS.map((h, i) => (
            <g key={i}>
              <rect x={i * 4} y={16 - h} width="3" height={h} fill={PAPER} />
              {(i === 25 || i === 9) && <rect x={i * 4} y={16 - h} width="3" height="0.5" fill="#f4d44d" />}
            </g>
          ))}
        </svg>
      </div>
      <div className={`${WRAP} pb-24 md:pb-32`}>
        <div className="relative -mt-[clamp(1.5rem,3.5vw,3.5rem)] border border-[#090909] shadow-[12px_12px_0_0_#f4d44d]">
          <Screen />
        </div>
        <NoteRow className="mt-14" />
      </div>
    </section>
  );
}

const LINES = [
  ["gpt-4.1", "11.5K calls", "$63.00"],
  ["claude-sonnet-4-5", "1.5K calls", "$12.22"],
  ["gpt-4.1-mini", "13.5K calls", "$3.75"],
] as const;

/** 3 · The receipt: the same numbers as the screen, printed as a till receipt that hangs across the seam. */
function Receipt() {
  return (
    <section className="relative overflow-x-clip text-[#090909]">
      <div
        aria-hidden="true"
        className="absolute inset-y-0 right-0 w-[22%] bg-[#090909] max-lg:hidden"
        style={{ backgroundImage: "repeating-linear-gradient(90deg, rgba(236,234,227,0.07) 0 1px, transparent 1px 14px)" }}
      />
      <div className={`${WRAP} relative py-24 md:py-32`}>
        <h2 className={`${H2} text-[clamp(3.25rem,8vw,8.25rem)]`}>
          See what every
          <br />
          run costs.
        </h2>
        <div className="mt-8 flex flex-wrap items-center gap-x-10 gap-y-6">
          <p className="max-w-[40ch] text-lg leading-8 text-black/75">{TEXT}</p>
          <Demo />
        </div>
        <div className="mt-14 grid items-start gap-10 lg:grid-cols-12">
          <div className="lg:col-span-8">
            <div className="border border-[#090909] shadow-[12px_12px_0_0_#090909]">
              <Screen />
            </div>
            <NoteRow className="mt-14" />
          </div>
          <div className="relative lg:col-span-4">
            <div
              className="relative bg-[#eceae3] px-6 pb-12 pt-7 font-mono text-[13px] leading-6 shadow-[8px_8px_0_0_#f4d44d] lg:-ml-16 lg:-mt-44"
              style={{ clipPath: "polygon(0 0,100% 0,100% calc(100% - 10px),95% 100%,90% calc(100% - 10px),85% 100%,80% calc(100% - 10px),75% 100%,70% calc(100% - 10px),65% 100%,60% calc(100% - 10px),55% 100%,50% calc(100% - 10px),45% 100%,40% calc(100% - 10px),35% 100%,30% calc(100% - 10px),25% 100%,20% calc(100% - 10px),15% 100%,10% calc(100% - 10px),5% 100%,0 calc(100% - 10px))" }}
            >
              <p className="font-pixel text-3xl leading-none tracking-[-0.05em]">support-agent</p>
              <p className="mt-1 text-black/60">Demo project, last 30 days</p>
              <ul className="mt-5 border-y border-dashed border-[#090909] py-3">
                {LINES.map(([name, calls, cost]) => (
                  <li key={name} className="flex justify-between gap-3 py-1">
                    <span>
                      {name}
                      <span className="block text-black/55">{calls}</span>
                    </span>
                    <span>{cost}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-3 flex justify-between bg-[#090909] px-2 py-1 text-[#eceae3]">
                <span>Total</span>
                <span>$78.97</span>
              </p>
              <p className="mt-3 flex justify-between">
                <span>Per run</span>
                <span>$0.00659</span>
              </p>
              <p className="flex justify-between">
                <span>Per day</span>
                <span>$2.63</span>
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

/** 4 · Three bars: the notes are the bars of a chart, standing on one floor line, tallest first. */
function Bars() {
  const tall = ["lg:min-h-[30rem]", "lg:min-h-[25rem]", "lg:min-h-[20rem]"];
  return (
    <section className="py-24 text-[#090909] md:py-32">
      <div className={`${WRAP} relative`}>
        <div className="lg:absolute lg:right-10 lg:top-0 lg:w-[30%]">
          <p className="max-w-[34ch] text-lg leading-8 text-black/75">{TEXT}</p>
          <Demo className="mt-6" />
        </div>
        <h2 className={`${H2} text-[clamp(3.25rem,7.4vw,7.5rem)] max-lg:mt-10`}>
          See what every
          <br />
          run costs.
        </h2>
        <ol className="mt-16 grid items-end gap-5 border-b-4 border-[#090909] lg:grid-cols-3">
          {NOTES.map((n, i) => (
            <li key={n.title} className={`flex flex-col justify-between border-t-8 border-[#f4d44d] bg-[#090909] p-6 text-[#eceae3] md:p-8 ${tall[i]}`}>
              <Note n={n} ink />
              <Crop r={n.part} label={n.text} className="mt-8 w-full border border-[#eceae3]/25" />
            </li>
          ))}
        </ol>
        <div aria-hidden="true" className="mt-2 flex justify-between font-mono text-[11px] text-black/50">
          <span>run</span>
          <span>model</span>
          <span>agent</span>
        </div>
      </div>
    </section>
  );
}

const PRICES = ["$0.00659", "$0.0125", "$0.0432", "$0.0483", "$0.00332", "$0.0532", "$0.0583", "$0.00080", "$0.0633", "$0.0136", "$0.0683", "$0.00583", "$0.0732"];

/** 5 · The ledger: a dark page of run prices, the screen running off its left edge, the notes on a paper column. */
function LedgerNight() {
  return (
    <section className="relative overflow-x-clip bg-[#090909] text-[#eceae3]">
      <p aria-hidden="true" className="absolute inset-0 overflow-hidden break-all font-mono text-[13px] leading-7 text-[#eceae3]/[0.09]">
        {Array.from({ length: 1100 }, (_, i) => PRICES[(i * 7 + (i % 5)) % PRICES.length]).join("   ")}
      </p>
      <div aria-hidden="true" className="absolute inset-y-0 right-0 w-[32%] bg-[#e7e5dd] max-lg:hidden" />
      <div className={`${WRAP} relative py-24 md:py-32`}>
        <h2 className={`${H2} text-[clamp(3.25rem,10.4vw,10.75rem)] lg:mix-blend-difference`}>
          See what every
          <br />
          run costs.
        </h2>
        <div className="mt-14 grid gap-12 lg:grid-cols-12">
          <div className="lg:col-span-8">
            <div className="border border-[#eceae3]/30 shadow-[12px_12px_0_0_#f4d44d] lg:-ml-[max(2.5rem,calc((100vw-1360px)/2+2.5rem))] lg:border-l-0">
              <Screen />
            </div>
          </div>
          <div className="text-[#090909] max-lg:bg-[#e7e5dd] max-lg:p-6 lg:col-span-4 lg:pl-10">
            <p className="max-w-[30ch] text-lg leading-8 text-black/75">{TEXT}</p>
            <Demo className="mt-6" />
            <ol className="mt-12 grid gap-6">
              {NOTES.map((n) => (
                <li key={n.title} className="border-t-2 border-[#090909] pt-4">
                  <Note n={n} />
                </li>
              ))}
            </ol>
          </div>
        </div>
      </div>
    </section>
  );
}

export function CostsExplore({ v }: { v: number }) {
  if (v === 3) return <Receipt />;
  if (v === 4) return <Bars />;
  if (v === 5) return <LedgerNight />;
  return <ChartEdge />;
}
