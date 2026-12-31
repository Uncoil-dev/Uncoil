"use client";

import Image from "next/image";
import { useEffect, useState, type ReactNode } from "react";
import { spritePaths } from "@/components/marketing/home/kit";
import { useCalm } from "@/components/marketing/home/use-calm";
import type { BillingInterval, PaidPlan } from "@/lib/billing-links";
import { TRIAL_DAYS, trialTerms } from "@/lib/checkout-trial";
import { formatPrice, monthlyPrice, planById, plans } from "@/lib/pricing-plans";
import { AuthFrame } from "./auth-frame";

type Box = { x: number; y: number; w: number; h: number };

// The real trace screen shown beside the form, and the part of it each step points at (its own pixels).
const PICTURE = { src: "/images/product-screens/trace-4.webp", w: 2000, h: 958 };
/** The top of the screen: the run header, the failed step and the first steps of the tree. */
export const SIGN_UP_CROP = { x: 0, y: 0, w: 2000, h: 700 };

export const SIGN_UP_STEPS: readonly { title: string; note: string; at: string; icon: readonly string[]; mark: Box }[] = [
  {
    title: "Paste one prompt",
    note: "Your coding agent installs the SDK and adds your key.",
    at: "0:00",
    icon: ["............", "############", "#..........#", "#.#........#", "#..#.......#", "#...#......#", "#..#.......#", "#.#..yyyy..#", "#..........#", "############", "............", "............"],
    mark: { x: 8, y: 68, w: 1226, h: 48 },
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
    mark: { x: 8, y: 122, w: 1984, h: 104 },
  },
];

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

/** The paid plan someone picked on the pricing page before signing up. */
export type SignUpChoice = { plan: PaidPlan; interval: BillingInterval };

/** The picked plan and what it costs once the trial ends. */
function choicePrice({ plan, interval }: SignUpChoice) {
  const info = planById(plan);
  const price = monthlyPrice(info, interval);
  return interval === "annual" ? { info, price: formatPrice(price * 12), per: "a year" as const } : { info, price: formatPrice(price), per: "a month" as const };
}

/** What the free plan holds, or the paid plan someone picked, from the same plan list the pricing page reads. */
function PlanFacts({ founding, choice }: { founding: boolean; choice: SignUpChoice | null }) {
  const free = plans[0];
  const paid = choice && choicePrice(choice);
  const facts = paid
    ? [
        [`${TRIAL_DAYS} days`, "free"],
        [paid.info.spans, "spans a month"],
        [paid.info.retention, "of history"],
        [paid.price, `${paid.per} after`],
      ]
    : [
        [formatPrice(free.monthly), "a month"],
        [free.spans, "spans a month"],
        [free.retention, "of history"],
        ["No card", "to start"],
      ];
  return (
    <div data-testid="signup-plan-teaser">
      <dl className="grid grid-cols-2 border-2 border-[#eceae3]/25 sm:grid-cols-4">
        {facts.map(([value, label], i) => (
          <div key={label} className={`px-4 py-3 laptop:py-2 ${i % 2 ? "border-l-2" : ""} ${i > 1 ? "border-t-2 sm:border-t-0" : ""} ${i === 2 ? "sm:border-l-2" : ""} border-[#eceae3]/25`}>
            <dt className="sr-only">{label}</dt>
            <dd>
              <span className="block whitespace-nowrap font-pixel text-[1.75rem] normal-case lg:max-xl:text-[1.3rem] leading-none tracking-[-0.06em] text-[#eceae3]">{value}</span>
              <span className="mt-1.5 block font-mono text-[10px] uppercase tracking-[0.16em] text-[#eceae3]/60">{label}</span>
            </dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-sm leading-6 text-[#eceae3]/70 laptop:mt-2 laptop:leading-5">
        {paid
          ? `Cancel before the ${TRIAL_DAYS} days end and you pay nothing. The Free plan needs no card: ${free.spans} spans a month.`
          : `Need more later? Pro is ${formatPrice(plans[1].monthly)} a month for ${plans[1].spans} spans and alerts.`}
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
      <ol className="grid gap-px sm:grid-cols-3 lg:pr-14 xl:pr-20" aria-label="Your first five minutes">
        {SIGN_UP_STEPS.map((s, i) => (
          <li key={s.title}>
            <button
              type="button"
              aria-pressed={step === i}
              onMouseEnter={() => setStep(i)}
              onFocus={() => setStep(i)}
              onClick={() => setStep(i)}
              className={`flex h-full w-full gap-3 border-t-2 pt-3 text-left transition-[opacity,border-color] duration-300 ease-[cubic-bezier(0.23,1,0.32,1)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#eceae3] motion-reduce:transition-none sm:flex-col sm:gap-0 sm:pr-4 ${step === i ? "border-[#f4d44d] opacity-100" : "border-[#eceae3]/20 opacity-55"}`}
            >
              <span className="flex items-center gap-3 sm:justify-between">
                <Icon sprite={s.icon} />
                <span className="hidden font-mono text-[10px] uppercase tracking-[0.16em] text-[#eceae3]/60 sm:block">{s.at}</span>
              </span>
              <span className="block sm:mt-3 laptop:mt-1.5">
                <span className="block font-mono text-[11px] uppercase tracking-[0.14em] text-[#eceae3] laptop:tracking-[0.06em]">{s.title}</span>
                <span className="mt-1 block text-sm leading-6 text-[#eceae3]/70 laptop:leading-5">{s.note}</span>
              </span>
            </button>
          </li>
        ))}
      </ol>
      <div className="relative -mx-6 mt-8 overflow-hidden px-6 pb-4 sm:-mx-10 sm:px-10 lg:mx-0 lg:-mr-16 lg:overflow-visible lg:px-0 lg:pb-0 laptop:mr-14 laptop:mt-4 xl:laptop:mr-20">
        {/* Phones: the picture runs off the right edge at a readable size. */}
        <div className="relative w-[190%] overflow-hidden border-2 border-[#eceae3] shadow-[10px_10px_0_0_#f4d44d] sm:w-[130%] lg:w-auto lg:shadow-[14px_14px_0_0_#f4d44d] laptop:shadow-[10px_10px_0_0_#f4d44d]" style={{ aspectRatio: `${SIGN_UP_CROP.w} / ${SIGN_UP_CROP.h}` }}>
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
 * The sign-up page in the shared auth frame: the form on the drafting paper, and the dark side with
 * what the free plan holds and the first five minutes walked on a real trace. With a paid `choice`
 * it says what that trial costs and needs instead, because a card is asked for right after.
 * Presentation only; the form passed in does all of the signing up.
 */
export function SignUpShell({ children, founding = false, choice = null, title, line }: { children: ReactNode; founding?: boolean; choice?: SignUpChoice | null; title?: string; line?: string }) {
  const paid = choice && choicePrice(choice);
  return (
    <AuthFrame
      next="sign-up"
      marks="signup"
      title={title ?? (paid ? `Try ${paid.info.name} free` : "Start free")}
      line={line ?? (paid ? trialTerms(paid.price, paid.per) : "No card needed. GitHub, Google or email.")}
      form={children}
      asideLabel="What you get when you sign up"
      aside={
        <>
          <h2 className="hidden max-w-[16ch] text-balance font-pixel normal-case text-[clamp(2.4rem,3.8vw,4rem)] leading-[0.9] tracking-[-0.07em] lg:block">{TITLE}</h2>
          <h2 className="font-pixel text-[2.25rem] normal-case leading-[0.9] tracking-[-0.07em] lg:hidden">{paid ? `What you get on ${paid.info.name}.` : "What you get, free."}</h2>
          <p className="mt-4 hidden max-w-xl text-base leading-7 text-[#eceae3]/80 lg:block laptop:hidden">{LINE}</p>
          <div className="mt-6 lg:mt-7 lg:pr-14 laptop:mt-4 xl:pr-20">
            <PlanFacts founding={founding} choice={choice} />
          </div>
          <div className="mt-7 laptop:mt-4">
            <FirstFiveMinutes />
          </div>
        </>
      }
    />
  );
}
