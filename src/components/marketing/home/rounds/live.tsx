"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { useCalm } from "../use-calm";

/** One failure in production, from the first broken run to the all-clear, in the product's own words. */
const STAGES = [
  { name: "Runs fail", tags: ["lookup_order", "ValidationError", "179 runs"] },
  { name: "Grouped", tags: ["one line per cause", "ids ignored", "biggest first"] },
  { name: "Alert", tags: ["Slack, email", "or a webhook", "sent once"] },
  { name: "You fix it", tags: ["open the run", "ask why", "change one step"] },
  { name: "All clear", tags: ["rate drops", "one message", "group closes"] },
] as const;

const mono = "font-mono text-[13px] leading-6 md:text-[15px] md:leading-7";

/** What each stage looks like in Uncoil, drawn large enough to read from across the room. */
const VIEWS: readonly { at: string; title: string; body: ReactNode }[] = [
  {
    at: "02:14",
    title: "Runs start failing, each with its own order id",
    body: (
      <div className={mono}>
        {["ORD-69446", "ORD-70112", "ORD-70388", "ORD-70391"].map((id, i) => (
          <p key={id} className="grid grid-cols-[4.5rem_1fr] gap-4 border-b border-[#eceae3]/10 py-1.5">
            <span className="text-[#eceae3]/40">02:1{4 + (i > 1 ? 1 : 0)}</span>
            <span className="truncate"><span className="text-[#ff8a7a]">lookup_order</span> · order_id &apos;{id}&apos; was not found</span>
          </p>
        ))}
        <p className="pt-2 text-[#eceae3]/45">+ 175 more</p>
      </div>
    ),
  },
  {
    at: "02:15",
    title: "179 failures read as one line",
    body: (
      <div className={`${mono} grid grid-cols-[auto_1fr] gap-x-5 gap-y-1`}>
        <span className="row-span-3 self-start border-2 border-[#eceae3] px-2.5 py-1 font-pixel text-3xl leading-none md:text-4xl">179</span>
        <span className="text-[#eceae3]">lookup_order · ValidationError</span>
        <span className="truncate text-[#eceae3]/70">order_id &apos;ORD-&lt;n&gt;&apos; was not found for customer cust_&lt;id&gt;</span>
        <span className="text-[#eceae3]/45">started in v1.12.3 · still in v1.14.1</span>
      </div>
    ),
  },
  {
    at: "02:16",
    title: "One message, where you already look",
    body: (
      <div className="max-w-md border-l-4 border-[#f4d44d] bg-[#eceae3] p-5 text-[#090909]">
        <p className="font-mono text-[12px] text-black/55">#support-ops · Uncoil</p>
        <p className="mt-2 text-lg font-medium">Alert: Error rate above 8%</p>
        <p className="mt-1 text-black/70">9.4% of support-agent runs failed in production.</p>
        <span className="mt-3 inline-block border-2 border-[#090909] px-3 py-1 text-[14px]">Open in Uncoil</span>
      </div>
    ),
  },
  {
    at: "02:20",
    title: "The run opens on the step that broke",
    body: (
      <div className={mono}>
        {[
          ["gpt-4.1-mini", "491 ms", false],
          ["get_customer", "125 ms", false],
          ["lookup_order", "ValidationError", true],
          ["gpt-4.1", "1.22 s", false],
        ].map(([n, t, bad]) => (
          <p key={n as string} className={`flex justify-between gap-4 border-l-2 py-1 pl-3 ${bad ? "border-[#f4d44d] bg-[#eceae3]/5 text-[#eceae3]" : "border-transparent text-[#eceae3]/55"}`}>
            <span>{n}</span>
            <span className={bad ? "text-[#ff8a7a]" : ""}>{t}</span>
          </p>
        ))}
        <p className="mt-3 text-[#eceae3]/80"><span className="bg-[#f4d44d] px-1.5 text-[#090909]">Ask AI</span> The model passed an order id from another customer.</p>
      </div>
    ),
  },
  {
    at: "02:41",
    title: "One more message when it clears",
    body: (
      <div className="grid gap-5 md:grid-cols-[1fr_auto] md:items-end">
        <div className="max-w-md border-l-4 border-[#eceae3]/40 bg-[#eceae3] p-5 text-[#090909]">
          <p className="font-mono text-[12px] text-black/55">#support-ops · Uncoil</p>
          <p className="mt-2 text-lg font-medium">Back to normal: Error rate above 8%</p>
          <p className="mt-1 text-black/70">1.2% of runs failed in the last 15 minutes.</p>
        </div>
        <svg viewBox="0 0 160 60" className="h-16 w-40" aria-hidden="true">
          <path d="M0 52 H30 L40 8 H90 L100 50 H160" fill="none" stroke="#eceae3" strokeOpacity="0.6" strokeWidth="2" />
          <line x1="0" x2="160" y1="30" y2="30" stroke="#f4d44d" strokeDasharray="4 4" />
        </svg>
      </div>
    ),
  },
];

/** Faint dot matrix behind the band, the same pitch as the paper grid. */
const DOTS = { backgroundImage: "radial-gradient(rgba(236,234,227,0.09) 1px, transparent 1.2px)", backgroundSize: "12px 12px" } as const;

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
  const view = VIEWS[on];

  return (
    <section id="live" className="relative scroll-mt-16 bg-[#090909] px-5 py-24 text-[#eceae3] md:px-10 md:py-32" aria-labelledby="live-title">
      <span aria-hidden="true" className="absolute inset-0" style={DOTS} />
      <div className="relative mx-auto w-full max-w-[1280px]">
        <div className="grid gap-8 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:items-end">
          <h2 id="live-title" className="font-pixel text-[clamp(2.75rem,5.6vw,5.75rem)] leading-[0.9] tracking-[-0.07em] text-balance">
            It breaks at 2 a.m.
            <span className="mt-2 block text-[#eceae3]/40">You hear about it once.</span>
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
        <div className="mt-16 md:mt-24" onMouseLeave={() => setHeld(false)}>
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
                  className={`flex h-full w-full flex-col border-2 p-4 text-left transition-colors duration-300 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f4d44d] md:min-h-48 md:p-5 ${on === i ? "border-[#eceae3] bg-[#eceae3] text-[#090909]" : "border-[#eceae3]/30 hover:border-[#eceae3]/70"}`}
                >
                  <span className="flex items-start justify-between gap-2">
                    <span className="font-pixel text-[clamp(1.5rem,2.2vw,2.1rem)] leading-[0.95] tracking-[-0.05em]">{s.name}</span>
                    <span aria-hidden="true" className={`mt-1 size-2.5 shrink-0 ${on === i ? "bg-[#f4d44d] outline outline-2 outline-[#090909]" : "bg-[#eceae3]/30"}`} />
                  </span>
                  <span className={`mt-auto pt-6 font-mono text-[12px] leading-5 ${on === i ? "text-black/65" : "text-[#eceae3]/55"}`}>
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

        <figure className="mt-16 grid gap-6 border-t-2 border-[#eceae3]/15 pt-8 md:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] md:gap-12" aria-live="polite">
          <figcaption>
            <p className="font-mono text-[13px] tracking-[0.08em] text-[#f4d44d]">{view.at}</p>
            <p className="mt-2 text-2xl leading-tight">{view.title}</p>
          </figcaption>
          <div className="min-h-44">{view.body}</div>
        </figure>
      </div>
    </section>
  );
}
