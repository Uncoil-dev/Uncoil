"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { ArrowUpRight } from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";
import { spritePaths } from "@/components/marketing/home/kit";
import { PaperGround } from "@/components/marketing/home/paper";
import { DarkField } from "@/components/marketing/home/rounds/dark-field";
import { useCalm } from "@/components/marketing/home/use-calm";
import { formatPrice, plans } from "@/lib/pricing-plans";
import { getRegionForHostname, getUncoilRegion, type UncoilRegionId } from "@/lib/regions";
import styles from "./auth-scene-shell.module.css";

type Box = { x: number; y: number; w: number; h: number };

// The real trace screen shown beside the form, and the part of it each step points at (its own pixels).
const PICTURE = { src: "/images/product-screens/trace-2.webp", w: 2000, h: 958 };
/** The top of the screen: the run header, the failed step and the first steps of the tree. */
export const SIGN_UP_CROP = { x: 0, y: 0, w: 2000, h: 700 };

export const SIGN_UP_STEPS: readonly { title: string; note: string; at: string; icon: readonly string[]; mark: Box }[] = [
  {
    title: "Paste one prompt",
    note: "Your coding agent installs the SDK and adds your key.",
    at: "0:00",
    icon: ["............", "############", "#..........#", "#.#........#", "#..#.......#", "#...#......#", "#..#.......#", "#.#..yyyy..#", "#..........#", "############", "............", "............"],
    mark: { x: 8, y: 80, w: 1232, h: 50 },
  },
  {
    title: "Run your agent once",
    note: "Every model call, tool and cost lands as one run.",
    at: "2 min",
    icon: ["............", "..#.........", "..##........", "..#y#.......", "..#yy#......", "..#yyy#.....", "..#yyy#.....", "..#yy#......", "..#y#.......", "..##........", "..#.........", "............"],
    mark: { x: 8, y: 400, w: 1058, h: 292 },
  },
  {
    title: "See the step that broke",
    note: "Open it with its input and the error, ready to fix.",
    at: "5 min",
    icon: ["............", ".....##.....", ".....##.....", "....#..#....", "....#yy#....", "...#.yy.#...", "...#.yy.#...", "..#..yy..#..", "..#......#..", ".#...yy...#.", ".##########.", "............"],
    mark: { x: 8, y: 138, w: 1984, h: 62 },
  },
];

const noSubscribe = () => () => {};

/** The region the page was served from; the host is only known in the browser. */
function useRegionId(): UncoilRegionId {
  return useSyncExternalStore(
    noSubscribe,
    () => getRegionForHostname(window.location.host) ?? getUncoilRegion().id,
    () => getUncoilRegion().id,
  );
}

/** Walks the three steps once after load and stops on the last; pointing at a step picks it. */
function useStep() {
  const still = useCalm();
  const last = SIGN_UP_STEPS.length - 1;
  const [auto, setAuto] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  useEffect(() => {
    if (still) return;
    const timers = SIGN_UP_STEPS.slice(1).map((_, i) => window.setTimeout(() => setAuto(i + 1), 1700 * (i + 1)));
    return () => timers.forEach(window.clearTimeout);
  }, [still]);
  return [picked ?? (still ? last : auto), setPicked] as const;
}

function Icon({ sprite }: { sprite: readonly string[] }) {
  const { cream, yellow } = spritePaths(sprite);
  return (
    <svg viewBox="0 0 12 12" width={24} height={24} shapeRendering="crispEdges" className="shrink-0" aria-hidden="true">
      <path d={cream} fill="currentColor" />
      <path d={yellow} fill="#f4d44d" />
    </svg>
  );
}

/** What the free plan holds, from the same plan list the pricing page reads. */
function FreeFacts({ founding }: { founding: boolean }) {
  const free = plans[0];
  const facts = [
    [formatPrice(free.monthly), "a month"],
    [free.spans, "spans a month"],
    [free.retention, "of history"],
    ["No card", "to start"],
  ] as const;
  return (
    <div data-testid="signup-plan-teaser">
      <dl className="grid grid-cols-2 border-2 border-[#eceae3]/25 sm:grid-cols-4">
        {facts.map(([value, label], i) => (
          <div key={label} className={`px-4 py-3 ${i % 2 ? "border-l-2" : ""} ${i > 1 ? "border-t-2 sm:border-t-0" : ""} ${i === 2 ? "sm:border-l-2" : ""} border-[#eceae3]/25`}>
            <dt className="sr-only">{label}</dt>
            <dd>
              <span className="block font-pixel text-[1.75rem] normal-case leading-none tracking-[-0.06em] text-[#eceae3]">{value}</span>
              <span className="mt-1.5 block font-mono text-[10px] uppercase tracking-[0.16em] text-[#eceae3]/60">{label}</span>
            </dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-sm leading-6 text-[#eceae3]/70">
        Need more later? Pro is {formatPrice(plans[1].monthly)} a month for {plans[1].spans} spans and alerts.
        {founding ? " The first 20 paying teams keep 40% off for good." : null}
      </p>
    </div>
  );
}

/** The three steps after sign-up, each moving a yellow frame to its part of the real trace. */
function FirstFiveMinutes() {
  const [step, setStep] = useStep();
  const mark = SIGN_UP_STEPS[step].mark;
  const pct = (v: number, of: number) => `${(v / of) * 100}%`;
  return (
    <>
      <ol className="grid gap-px sm:grid-cols-3" aria-label="Your first five minutes">
        {SIGN_UP_STEPS.map((s, i) => (
          <li key={s.title}>
            <button
              type="button"
              aria-pressed={step === i}
              onMouseEnter={() => setStep(i)}
              onFocus={() => setStep(i)}
              onClick={() => setStep(i)}
              className={`flex h-full w-full gap-3 border-t-2 pt-3 text-left transition-[opacity,border-color] duration-300 ease-[cubic-bezier(0.23,1,0.32,1)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#eceae3] motion-reduce:transition-none sm:block sm:pr-4 ${step === i ? "border-[#f4d44d] opacity-100" : "border-[#eceae3]/20 opacity-55"}`}
            >
              <span className="flex items-center gap-3 sm:justify-between">
                <Icon sprite={s.icon} />
                <span className="hidden font-mono text-[10px] uppercase tracking-[0.16em] text-[#eceae3]/60 sm:block">{s.at}</span>
              </span>
              <span className="block sm:mt-3">
                <span className="block font-mono text-[11px] uppercase tracking-[0.14em] text-[#eceae3]">{s.title}</span>
                <span className="mt-1 block text-sm leading-6 text-[#eceae3]/70">{s.note}</span>
              </span>
            </button>
          </li>
        ))}
      </ol>
      <div className="relative -mx-6 mt-8 -mb-10 overflow-hidden px-6 pb-3 sm:-mx-10 sm:px-10 lg:mx-0 lg:-mb-14 lg:overflow-visible lg:px-0 lg:pb-0">
        {/* Phones: the picture runs off the right edge at a readable size. */}
        <div className="relative w-[190%] overflow-hidden border-2 border-[#eceae3] shadow-[8px_8px_0_0_#eceae3] sm:w-[130%] lg:w-auto" style={{ aspectRatio: `${SIGN_UP_CROP.w} / ${SIGN_UP_CROP.h}` }}>
          <Image src={PICTURE.src} alt="A run in Uncoil: its steps, cost and the failed tool call with its error" width={PICTURE.w} height={PICTURE.h} unoptimized className="absolute left-0 top-0 max-w-none" style={{ width: "100%", height: pct(PICTURE.h, SIGN_UP_CROP.h) }} />
          <span
            aria-hidden="true"
            className="absolute border-[3px] border-[#f4d44d] transition-all duration-500 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none"
            style={{ left: pct(mark.x, SIGN_UP_CROP.w), top: pct(mark.y, SIGN_UP_CROP.h), width: pct(mark.w, SIGN_UP_CROP.w), height: pct(mark.h, SIGN_UP_CROP.h) }}
          />
        </div>
      </div>
    </>
  );
}

const TITLE = "Your first trace in five minutes.";
const LINE = "Paste one prompt into your coding agent, run your agent once, and every step it took lands here.";

/**
 * The sign-up page, in the same frame as sign-in: the form in a ruled box on the drafting paper, and
 * beside it (below it on phones) a dark panel that says what the free plan holds and walks the
 * first five minutes on a real trace.
 * Presentation only; the form passed in does all of the signing up.
 */
export function SignUpShell({ children, founding = false }: { children: ReactNode; founding?: boolean }) {
  const region = getUncoilRegion(useRegionId());

  return (
    <PaperGround marks="signup" className="min-h-svh selection:bg-[#090909] selection:text-[#f4d44d]">
      <main className="lg:grid lg:min-h-svh lg:grid-cols-[minmax(460px,42%)_1fr]">
        <section className="flex flex-col px-5 pb-8 pt-5 sm:px-8 lg:min-h-svh lg:px-12 lg:py-8 xl:px-16">
          <div className="mx-auto w-full max-w-[440px]">
            <Link href="/" aria-label="Uncoil home" className="inline-flex min-h-11 items-center focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#090909]">
              <BrandLogo tone="light" />
            </Link>
            {/* Phones: the promise first, short, then the form. */}
            <h1 className="mt-5 font-pixel text-[2.25rem] normal-case leading-[0.9] tracking-[-0.07em] text-balance lg:hidden">{TITLE}</h1>
          </div>

          <div className="flex flex-1 items-center py-6 lg:py-8">
            <div className={`${styles.form} mx-auto w-full max-w-[440px] border-2 border-[#090909] bg-[#eceae3] p-6 shadow-[8px_8px_0_0_#090909] sm:p-8`}>{children}</div>
          </div>

          <div className="mx-auto flex w-full max-w-[440px] flex-wrap items-center justify-between gap-x-6 font-mono text-[11px] uppercase tracking-[0.14em] text-[#090909]/70">
            <Link href="/cloud?next=/sign-up" className="inline-flex min-h-11 items-center hover:text-[#090909] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909]">
              {region.flag} {region.shortName} region · Change
            </Link>
            <Link href={process.env.NEXT_PUBLIC_MARKETING_ORIGIN || "https://www.uncoil.dev"} className="inline-flex min-h-11 items-center gap-2 hover:text-[#090909] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909]">
              Back to site <ArrowUpRight className="size-3.5" aria-hidden="true" />
            </Link>
          </div>
        </section>

        <aside className="px-5 pb-20 sm:px-8 lg:sticky lg:top-0 lg:flex lg:h-svh lg:flex-col lg:justify-center lg:py-6 lg:pb-20 lg:pl-0 lg:pr-6 xl:pr-8" aria-label="What you get when you sign up">
          <div className="relative isolate bg-[#090909] px-6 pt-10 text-[#eceae3] sm:px-10 lg:pt-12 xl:px-14">
            <DarkField edges="top" />
            {(["left-3 top-3 border-l-2 border-t-2", "right-3 top-3 border-r-2 border-t-2", "left-3 bottom-3 border-b-2 border-l-2", "right-3 bottom-3 border-b-2 border-r-2"] as const).map((c) => (
              <span key={c} aria-hidden="true" className={`absolute size-4 border-[#eceae3]/35 ${c}`} />
            ))}
            <h2 className="hidden max-w-[16ch] text-balance font-pixel normal-case text-[clamp(2.4rem,3.8vw,4rem)] leading-[0.9] tracking-[-0.07em] lg:block">{TITLE}</h2>
            <h2 className="font-pixel text-[2.25rem] normal-case leading-[0.9] tracking-[-0.07em] lg:hidden">What you get, free.</h2>
            <p className="mt-4 hidden max-w-xl text-base leading-7 text-[#eceae3]/80 lg:block">{LINE}</p>
            <div className="mt-6 lg:mt-7">
              <FreeFacts founding={founding} />
            </div>
            <div className="mt-7">
              <FirstFiveMinutes />
            </div>
          </div>
        </aside>
      </main>
    </PaperGround>
  );
}
