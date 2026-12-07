import Image from "next/image";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Corners, DASHES, Pixels } from "./broke-simple";

// Five different layouts for one section: what every run costs. Same heading, sentence and real
// Costs screen (2000 x 1101) in each.

const SRC = "/images/product-screens/costs-2.webp";
const ALT = "The Costs screen: total cost, cost per trace, cost per day, and the spend split by model and by agent.";
const HEAD = "See what every run costs.";
const TEXT = "Uncoil prices every model call as it happens. You see the cost of each run, each model and each agent.";
const H2 = "font-pixel leading-[0.88] tracking-[-0.06em] text-balance";
const WRAP = "mx-auto w-full max-w-[1360px] px-5 md:px-10";

const RUN = ["............", "..########..", "..#......#..", "..#.yyyy.#..", "..#......#..", "..#.yy...#..", "..#......#..", "..#.yyy..#..", "..#......#..", "..#.#.#.##..", "..##.#.#.#..", "............"];
const MODEL = ["............", ".....yy.....", ".....yy.....", "..#......#..", "...#.##.#...", "....####....", "yy.######.yy", "....####....", "...#.##.#...", "..#......#..", ".....yy.....", ".....yy....."];
const AGENT = ["............", ".....yy.....", ".....##.....", "..########..", "..#......#..", "..#.y..y.#..", "..#......#..", "..#.####.#..", "..########..", "...#....#...", "..##....##..", "............"];

/** Parts of the Costs screen, as fractions of its width and height. */
const CHART = { x: 0.013, y: 0.258, w: 0.974, h: 0.295 };
const BY_MODEL = { x: 0.013, y: 0.578, w: 0.481, h: 0.402 };
const BY_AGENT = { x: 0.506, y: 0.578, w: 0.481, h: 0.402 };
const PER_RUN = { x: 0.208, y: 0.1, w: 0.39, h: 0.135 };

const NOTES = [
  { icon: RUN, title: "Per run", text: "Every model call is priced and added up, so each run has a cost.", part: PER_RUN },
  { icon: MODEL, title: "Per model", text: "See which model takes most of the bill.", part: BY_MODEL },
  { icon: AGENT, title: "Per agent", text: "Compare what one run costs in each of your agents.", part: BY_AGENT },
] as const;

type Part = { x: number; y: number; w: number; h: number };

/** One part of the real screen, filling its box. */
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

function Screen({ className = "" }: { className?: string }) {
  return <Image src={SRC} alt={ALT} width={2000} height={1101} sizes="(min-width: 1024px) 70vw, 100vw" className={`block h-auto w-full ${className}`} />;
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

/** 1 · Seam: the page splits into a dark half and a paper half; the screen sits across the seam. */
function Seam() {
  return (
    <section className="relative overflow-x-clip text-[#090909]">
      <div aria-hidden="true" className="absolute inset-y-0 left-0 w-[34%] bg-[#090909] max-lg:hidden">
        <span className="absolute inset-0" style={DASHES} />
      </div>
      <div className={`${WRAP} relative grid gap-12 py-24 md:py-32 lg:grid-cols-12`}>
        <div className="lg:col-span-4 lg:text-[#eceae3]">
          <h2 className={`${H2} text-[clamp(3rem,5.2vw,5.25rem)]`}>{HEAD}</h2>
          <p className="mt-6 max-w-[30ch] text-lg leading-8 lg:text-[#eceae3]/80">{TEXT}</p>
          <Demo on="ink" className="mt-7" />
        </div>
        <div className="lg:col-span-8 lg:-ml-24 lg:mt-24">
          <div className="border border-[#090909] shadow-[10px_10px_0_0_#f4d44d]">
            <Screen />
          </div>
          <ol className="mt-12 grid gap-8 md:grid-cols-3 lg:ml-24">
            {NOTES.map((n) => (
              <li key={n.title} className="border-t-2 border-[#090909] pt-4">
                <Note n={n} />
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}

/** 2 · Cascade: three cuts of the screen as windows stepping down to the right, each with its note. */
function Cascade() {
  const at = ["lg:ml-0", "lg:ml-[14%]", "lg:ml-[28%]"];
  return (
    <section className="py-24 text-[#090909] md:py-32">
      <div className={`${WRAP} grid gap-14 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]`}>
        <div className="lg:sticky lg:top-28 lg:self-start">
          <h2 className={`${H2} text-[clamp(3rem,5.6vw,5.5rem)]`}>{HEAD}</h2>
          <p className="mt-6 max-w-[36ch] text-lg leading-8 text-black/75">{TEXT}</p>
          <Demo className="mt-7" />
        </div>
        <ol className="grid gap-0">
          {NOTES.map((n, i) => (
            <li key={n.title} className={`${at[i]} ${i ? "-mt-6" : ""} relative w-[72%] max-lg:w-full`} style={{ zIndex: i + 1 }}>
              <div className="border border-[#eceae3]/20 bg-[#090909] p-3 shadow-[8px_8px_0_0_#f4d44d]">
                <div className="mb-3 flex items-center gap-3 px-1 pt-1 text-[#eceae3]">
                  <span className="bg-[#eceae3] p-0.5"><Pixels icon={n.icon} /></span>
                  <span className="text-lg font-medium">{n.title}</span>
                  <span className="ml-auto max-w-[32ch] text-right text-sm text-[#eceae3]/65 max-md:hidden">{n.text}</span>
                </div>
                <Crop r={n.part} label={n.text} className="w-full" />
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

/** 3 · Skyline: the cost-per-day bars run edge to edge as one dark band; the heading stands on it. */
function Skyline() {
  return (
    <section className="overflow-x-clip pt-24 text-[#090909] md:pt-32">
      <div className={`${WRAP} grid items-end gap-8 lg:grid-cols-[minmax(0,8fr)_minmax(0,4fr)]`}>
        <h2 className={`${H2} text-[clamp(3.25rem,7.4vw,7.5rem)]`}>{HEAD}</h2>
        <div className="lg:pb-4">
          <p className="max-w-[36ch] text-lg leading-8 text-black/75">{TEXT}</p>
          <Demo className="mt-6" />
        </div>
      </div>
      <div className="relative mt-12 bg-[#090909] py-8">
        <span aria-hidden="true" className="absolute inset-0" style={DASHES} />
        <Crop r={CHART} label="Cost per day for the last 30 days, peak $3.36." className="relative mx-auto w-full max-w-[1680px]" />
        <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-2 bg-[#f4d44d]" />
      </div>
      <ol className={`${WRAP} grid gap-10 py-14 md:grid-cols-3`}>
        {NOTES.map((n) => (
          <li key={n.title}>
            <Crop r={n.part} label={n.text} className="mb-5 w-full border border-[#090909] shadow-[6px_6px_0_0_#090909]" />
            <Note n={n} />
          </li>
        ))}
      </ol>
    </section>
  );
}

/** 4 · Night panel: heading on a dark panel, the screen out of its bottom, one tile lifted out of its top. */
function Night() {
  return (
    <section className="px-5 py-24 text-[#090909] md:px-10 md:py-32">
      <div className="relative mx-auto w-full max-w-[1360px] bg-[#090909] px-6 pt-16 text-[#eceae3] md:px-16 md:pt-24">
        <span aria-hidden="true" className="absolute inset-0" style={DASHES} />
        <Corners />
        <div className="absolute -top-10 right-10 hidden w-[30%] border border-[#090909] shadow-[8px_8px_0_0_#f4d44d] lg:block">
          <Crop r={PER_RUN} label="Cost per trace: $0.00659." className="w-full" />
        </div>
        <div className="relative max-w-[60%] max-lg:max-w-none">
          <h2 className={`${H2} text-[clamp(3rem,6.4vw,6.5rem)]`}>{HEAD}</h2>
          <p className="mt-6 max-w-[40ch] text-lg leading-8 text-[#eceae3]/80">{TEXT}</p>
          <Demo on="ink" className="mt-6" />
        </div>
        <div className="relative mt-14 translate-y-16 border border-[#eceae3]/25 shadow-[10px_10px_0_0_#f4d44d]">
          <Screen />
        </div>
      </div>
      <ol className="mx-auto mt-32 grid w-full max-w-[1280px] gap-8 md:grid-cols-3">
        {NOTES.map((n) => (
          <li key={n.title} className="border-t-2 border-[#090909] pt-4">
            <Note n={n} />
          </li>
        ))}
      </ol>
    </section>
  );
}

/** 5 · Three doors: three tall dark columns, one per answer, each holding its cut of the screen. */
function Doors() {
  const drop = ["lg:mt-0", "lg:mt-14", "lg:mt-28"];
  return (
    <section className="py-24 text-[#090909] md:py-32">
      <div className={WRAP}>
        <div className="flex flex-wrap items-end justify-between gap-8">
          <h2 className={`${H2} max-w-[11ch] text-[clamp(3rem,6vw,6rem)]`}>{HEAD}</h2>
          <div className="lg:pb-3">
            <p className="max-w-[38ch] text-lg leading-8 text-black/75">{TEXT}</p>
            <Demo className="mt-6" />
          </div>
        </div>
        <ol className="mt-16 grid gap-6 lg:grid-cols-3">
          {NOTES.map((n, i) => (
            <li key={n.title} className={`relative bg-[#090909] p-6 text-[#eceae3] shadow-[8px_8px_0_0_#f4d44d] md:p-8 ${drop[i]}`}>
              <span aria-hidden="true" className="absolute inset-0" style={DASHES} />
              <div className="relative">
                <Note n={n} ink />
                <Crop r={n.part} label={n.text} className="mt-8 w-full border border-[#eceae3]/25" />
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

export function CostsFive({ v }: { v: number }) {
  if (v === 2) return <Cascade />;
  if (v === 3) return <Skyline />;
  if (v === 4) return <Night />;
  if (v === 5) return <Doors />;
  return <Seam />;
}
