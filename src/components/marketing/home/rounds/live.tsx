"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { useCalm } from "../use-calm";
import { Shot } from "./shot";
import { LogRain } from "./log-rain";

/** One failure in production, from the first broken run to the all-clear, in the product's own words. */
const STAGES = [
  { name: "Runs fail", tags: ["lookup_order", "ValidationError", "179 runs"] },
  { name: "Grouped", tags: ["one line per cause", "ids ignored", "biggest first"] },
  { name: "Alert", tags: ["Slack, email", "or a webhook", "sent once"] },
  { name: "You fix it", tags: ["open the run", "ask why", "change one step"] },
  { name: "All clear", tags: ["rate drops", "one message", "group closes"] },
] as const;

const TRACING = "/images/product-screens/tracing-2.webp";
const GROUPS = "/images/product-screens/error-groups-2.webp";
const ALERTS = "/images/product-screens/alerts-2.webp";
const ASK = "/images/product-screens/ask-cause-2.webp";

/** A Slack message in the words the product sends, laid over the real alerts page. */
function Slack({ clear = false }: { clear?: boolean }) {
  return (
    <div className="w-[min(100%,22rem)] border-2 border-[#090909] bg-[#eceae3] p-4 text-[#090909] shadow-[8px_8px_0_0_#f4d44d]">
      <p className="font-mono text-[12px] text-black/55">#support-ops · Uncoil</p>
      <p className="mt-1.5 font-medium">{clear ? "Back to normal: Error rate above 8%" : "Alert: Error rate above 8%"}</p>
      <p className="mt-0.5 text-[14px] text-black/70">{clear ? "1.2% of runs failed in the last 15 minutes." : "9.4% of runs failed in production."}</p>
    </div>
  );
}

/** What each stage looks like in Uncoil: the real screen, cut to the part that matters, marked in yellow. */
const VIEWS: readonly { at: string; title: string; text: string; body: ReactNode }[] = [
  {
    at: "02:14",
    title: "Runs start failing",
    text: "The error rate climbs and the failed runs stack up red on the chart.",
    body: <Shot src={TRACING} w={2000} h={985} crop={{ x: 398, y: 175, w: 1575, h: 350 }} mark={{ x: 623, y: 175, w: 225, h: 122 }} alt="Tracing: 31.8K traces, a 5.3% error rate, and runs over time with the failed ones stacked on top." />,
  },
  {
    at: "02:15",
    title: "179 failures, one line",
    text: "Ids and values are ignored, so every run that broke the same way lands in one group, biggest first.",
    body: <Shot src={GROUPS} w={1488} h={824} crop={{ x: 0, y: 0, w: 1488, h: 450 }} mark={{ x: 6, y: 258, w: 1476, h: 186 }} alt="Error groups: one row per cause with how many traces hit it and the release it started in." />,
  },
  {
    at: "02:16",
    title: "One message, where you look",
    text: "Your rule fires once, in Slack, email or a webhook, with a link to the runs.",
    body: (
      <div className="relative pb-10">
        <Shot src={ALERTS} w={2000} h={952} crop={{ x: 0, y: 0, w: 2000, h: 440 }} mark={{ x: 28, y: 270, w: 1944, h: 56 }} alt="Alerts: rules in plain words, where each one sends, and their status." />
        <div className="absolute -bottom-2 right-3 md:right-8"><Slack /></div>
      </div>
    ),
  },
  {
    at: "02:20",
    title: "You open the run, it opens on the cause",
    text: "The failed step is marked and Ask AI names the first thing that broke.",
    body: <Shot src={ASK} w={2000} h={814} crop={{ x: 0, y: 0, w: 2000, h: 814 }} mark={{ x: 1098, y: 382, w: 874, h: 312 }} alt="A failed run: the lookup_order step is marked and Ask AI says it was the first thing to fail." />,
  },
  {
    at: "02:41",
    title: "One more message when it clears",
    text: "When the rate drops back, the alert resolves and says so. Not one message per run.",
    body: (
      <div className="relative pb-10">
        <Shot src={ALERTS} w={2000} h={952} crop={{ x: 0, y: 466, w: 2000, h: 270 }} mark={{ x: 28, y: 624, w: 1944, h: 55 }} alt="Recent alerts: when each rule fired, when it resolved, and what happened." />
        <div className="absolute -bottom-2 right-3 md:right-8"><Slack clear /></div>
      </div>
    ),
  },
];

/** Faint dot matrix behind the band, the same pitch as the paper grid. */
/**
 * The dot field on the dark sections. Pinned to the screen, so wherever it shows (this section,
 * the seam above it, the dark side of the cost section below) the dots line up as one field.
 */
export const DOTS = { backgroundImage: "radial-gradient(rgba(236,234,227,0.09) 1px, transparent 1.2px)", backgroundSize: "12px 12px", backgroundAttachment: "fixed" } as const;

/**
 * When it is live. A full-width dark band with one diagram of a failure in production: five
 * stages in boxes joined by arrows, bracketed by who acts (Uncoil on its own, then you), with a
 * loop back to the start. The active stage lights up and the panel under the diagram shows what
 * that stage looks like in Uncoil, large. Stages step on by themselves; hovering or focusing one
 * holds it.
 */
export function Live() {
  const calm = useCalm();
  const [on, setOn] = useState(0);
  const [held, setHeld] = useState(false);

  useEffect(() => {
    if (calm || held) return;
    const t = setInterval(() => setOn((i) => (i + 1) % STAGES.length), 3200);
    return () => clearInterval(t);
  }, [calm, held]);

  const pick = (i: number) => {
    setOn(i);
    setHeld(true);
  };

  return (
    <section id="live" className="relative scroll-mt-16 bg-[#090909] px-5 py-10 text-[#eceae3] md:px-10 md:py-14" aria-labelledby="live-title">
      <span aria-hidden="true" className="absolute inset-0" style={DOTS} />
      <LogRain />
      <div className="relative mx-auto w-full max-w-[1280px]">
        <div className="grid gap-8 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:items-end">
          <h2 id="live-title" className="font-pixel text-[clamp(2.4rem,4.2vw,4.25rem)] leading-[0.9] tracking-[-0.07em] text-balance">
            It breaks at 2 a.m.
            <span className="mt-1 block text-[#eceae3]/40">You hear about it once.</span>
          </h2>
          <div className="lg:pb-2">
            <p className="max-w-[40ch] text-lg leading-8 text-[#eceae3]/80">
              Uncoil groups failures by cause and tells you when a rule trips and when it clears. You only step in to fix it.
            </p>
            <Link href="/demo/project" className="mt-5 inline-flex min-h-11 items-center gap-2 text-[15px] underline underline-offset-4 hover:text-[#f4d44d] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#eceae3]">
              Open the demo <ArrowRight aria-hidden="true" className="size-4" />
            </Link>
          </div>
        </div>

        {/* The diagram: who acts, then the five stages and the arrows between them. */}
        <div className="mt-8" onMouseLeave={() => setHeld(false)}>
          <div aria-hidden="true" className="mb-3 hidden grid-cols-5 gap-10 font-mono text-[12px] uppercase tracking-[0.14em] md:grid">
            <span className="col-span-3 border-t-2 border-x-2 border-[#eceae3]/30 px-3 pt-2 text-[#eceae3]/60">Uncoil, on its own</span>
            <span className="col-span-2 border-t-2 border-x-2 border-[#f4d44d] px-3 pt-2 text-[#f4d44d]">You</span>
          </div>
          <ol className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-5 md:gap-10">
            {STAGES.map((s, i) => (
              <li key={s.name} className="relative">
                <button
                  type="button"
                  onClick={() => pick(i)}
                  onMouseEnter={() => pick(i)}
                  onFocus={() => pick(i)}
                  aria-pressed={on === i}
                  className={`flex h-full w-full flex-col border-2 p-4 text-left transition-colors duration-300 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f4d44d] md:min-h-36 md:p-4 ${on === i ? "border-[#eceae3] bg-[#eceae3] text-[#090909]" : "border-[#eceae3]/30 hover:border-[#eceae3]/70"}`}
                >
                  <span className="flex items-start justify-between gap-2">
                    <span className="font-pixel text-[clamp(1.4rem,1.9vw,1.8rem)] leading-[0.95] tracking-[-0.05em]">{s.name}</span>
                    <span aria-hidden="true" className={`mt-1 size-2.5 shrink-0 ${on === i ? "bg-[#f4d44d] outline outline-2 outline-[#090909]" : "bg-[#eceae3]/30"}`} />
                  </span>
                  <span className={`mt-auto pt-4 font-mono text-[12px] leading-5 ${on === i ? "text-black/65" : "text-[#eceae3]/55"}`}>
                    {s.tags.map((t) => <span key={t} className="block">{t}</span>)}
                  </span>
                </button>
                {i < STAGES.length - 1 && (
                  <svg aria-hidden="true" viewBox="0 0 40 12" className="absolute -right-10 top-1/2 hidden w-10 -translate-y-1/2 md:block">
                    <path d="M2 6 H34 M28 1 L35 6 L28 11" fill="none" stroke="#eceae3" strokeOpacity="0.6" strokeWidth="1.5" />
                  </svg>
                )}
              </li>
            ))}
          </ol>
          {/* The loop back: every next run is traced again. */}
          <div aria-hidden="true" className="relative mt-3 hidden h-10 md:block">
            <span className="absolute inset-x-[10%] bottom-0 top-0 border-x-2 border-b-2 border-[#eceae3]/30" />
            <span className="absolute left-1/2 top-full -translate-x-1/2 -translate-y-1/2 border-2 border-[#eceae3]/30 bg-[#090909] px-3 py-0.5 font-mono text-[12px] text-[#eceae3]/60">every next run is traced</span>
          </div>
        </div>

        <figure className="mt-10 grid gap-8 border-t-2 border-[#eceae3]/15 pt-6 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:gap-12" aria-live="polite">
          {/* Every view is laid out in the same cell, only the picked one shown, so the section keeps
              the height of its tallest view and nothing below jumps while you hover along the row. */}
          <figcaption className="grid">
            {VIEWS.map((v, i) => (
              <div key={v.at} aria-hidden={i !== on} className={`[grid-area:1/1] ${i === on ? "" : "invisible"}`}>
                <p className="font-mono text-[13px] tracking-[0.08em] text-[#f4d44d]">{v.at}</p>
                <p className="mt-2 text-2xl leading-tight">{v.title}</p>
                <p className="mt-3 max-w-[36ch] text-[16px] leading-7 text-[#eceae3]/70">{v.text}</p>
              </div>
            ))}
          </figcaption>
          <div className="grid">
            {VIEWS.map((v, i) => (
              <div key={v.at} aria-hidden={i !== on} className={`[grid-area:1/1] self-center border-2 border-[#eceae3]/20 ${i === on ? "" : "invisible"}`}>
                {v.body}
              </div>
            ))}
          </div>
        </figure>
      </div>
    </section>
  );
}
