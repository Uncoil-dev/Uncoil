"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { TrailScene } from "@/components/marketing/chrome/trail-scene";
import { robotInFront } from "@/components/marketing/home/hero-art";
import { CREAM } from "@/components/marketing/home/pixels";
import { useCalm } from "@/components/marketing/home/use-calm";
import { useGridCanvas } from "@/components/marketing/home/use-grid";
import { Plus } from "lucide-react";
import { getCopy } from "@/lib/i18n";
import { pricingFaqEntries } from "@/lib/pricing-faq";
import { BODY, H2, LABEL } from "@/components/marketing/home/ui";

type PricingCopy = ReturnType<typeof getCopy>["pricing"];
type Entry = readonly [string, string];

const WRAP = "mx-auto w-full max-w-[1360px] px-5 md:px-10";
const ring = "focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-[#090909]";

/** Questions the sections above already answer: spans, setup, leaving, and the old calculator. */
const ANSWERED_ABOVE = new Set(["What is a span?", "What can I send traces from?", "Can I change or cancel later?", "How many spans will I use?", "How many people can join a project?"]);

/** The questions left for the FAQ once the page above has done its work. */
export function remainingQuestions(t: PricingCopy, founding: boolean): Entry[] {
  return pricingFaqEntries(t, founding).filter(([q]) => !ANSWERED_ABOVE.has(q));
}

/** The three a buyer asks first; they lead every look. */
const FIRST = ["What happens when I reach my limit?", "Is there a trial for Pro and Team?", "Do I pay per seat or per project?"];
const ordered = (list: Entry[]) => [...list].sort((a, b) => rank(a[0]) - rank(b[0]));
const rank = (q: string) => (FIRST.includes(q) ? FIRST.indexOf(q) : FIRST.length);

function Eyebrow({ children }: { children: string }) {
  return (
    <p className={`flex items-center gap-3 ${LABEL}`}>
      <span className="size-2 bg-[#090909]" aria-hidden="true" />
      {children}
    </p>
  );
}

function Fold({ q, a, size = "md" }: { q: string; a: string; size?: "md" | "lg" }) {
  return (
    <details className="group border-b-2 border-[#090909]">
      <summary className={`flex min-h-16 cursor-pointer list-none items-center justify-between gap-6 py-4 font-pixel leading-tight tracking-[-0.04em] hover:opacity-80 [&::-webkit-details-marker]:hidden ${size === "lg" ? "text-[clamp(1.4rem,2.2vw,1.9rem)]" : "text-[1.35rem]"} ${ring}`}>
        {q}
        <span className="grid size-9 shrink-0 place-items-center border-2 border-[#090909] transition-colors group-open:bg-[#090909] group-open:text-[#eceae3]">
          <Plus className="size-4 transition-transform duration-300 group-open:rotate-45 motion-reduce:transition-none" aria-hidden="true" />
        </span>
      </summary>
      <p className="max-w-2xl pb-6 text-[15px] leading-7 opacity-80">{a}</p>
    </details>
  );
}

// ── 1 · Ruled list ─────────────────────────────────────────────────────────────────────────

function RuledList({ items }: { items: Entry[] }) {
  return (
    <section className="bg-[#eceae3] py-16 text-[#090909] md:py-24" aria-labelledby="faq-ruled">
      <div className={`${WRAP} grid gap-10 lg:grid-cols-[minmax(0,0.7fr)_minmax(0,1.3fr)] lg:gap-14`}>
        <div>
          <Eyebrow>Questions</Eyebrow>
          <h2 id="faq-ruled" className={`mt-6 ${H2}`}>Anything else?</h2>
          <p className={`mt-6 max-w-sm opacity-75 ${BODY}`}>
            Still unsure? <Link href="/contact" className="underline underline-offset-4">Write to the builder</Link>. You get a reply from a person.
          </p>
        </div>
        <div className="border-t-2 border-[#090909]">
          {items.map(([q, a]) => <Fold key={q} q={q} a={a} size="lg" />)}
        </div>
      </div>
    </section>
  );
}

// ── 2 · Top three open ─────────────────────────────────────────────────────────────────────

function TopThree({ items }: { items: Entry[] }) {
  const top = items.slice(0, 3);
  const rest = items.slice(3);
  return (
    <section className="bg-[#eceae3] py-16 text-[#090909] md:py-24" aria-labelledby="faq-top">
      <div className={WRAP}>
        <Eyebrow>Questions</Eyebrow>
        <h2 id="faq-top" className={`mt-6 max-w-4xl ${H2}`}>What people ask before paying.</h2>
        <ul className="mt-10 grid border-l-2 border-t-2 border-[#090909] lg:grid-cols-3">
          {top.map(([q, a], i) => (
            <li key={q} className={`border-b-2 border-r-2 border-[#090909] p-6 md:p-8 ${i === 0 ? "bg-[#090909] text-[#eceae3]" : ""}`}>
              <p className="font-pixel text-[clamp(1.6rem,2.4vw,2.1rem)] leading-[1.02] tracking-[-0.05em]">{q}</p>
              <p className="mt-5 text-[15px] leading-7 opacity-80">{a}</p>
            </li>
          ))}
        </ul>
        <div className="mt-10 grid gap-x-14 md:grid-cols-2">
          {[rest.slice(0, Math.ceil(rest.length / 2)), rest.slice(Math.ceil(rest.length / 2))].map((col, i) => (
            <div key={i} className={i === 0 ? "border-t-2 border-[#090909]" : "border-t-2 border-[#090909] max-md:border-t-0"}>
              {col.map(([q, a]) => <Fold key={q} q={q} a={a} />)}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

// ── 3 · Pick a question ────────────────────────────────────────────────────────────────────

function PickAQuestion({ items }: { items: Entry[] }) {
  const [at, setAt] = useState(0);
  const [q, a] = items[at];
  return (
    <section className="bg-[#eceae3] py-16 text-[#090909] md:py-24" aria-labelledby="faq-pick">
      <div className={WRAP}>
        <Eyebrow>Questions</Eyebrow>
        <h2 id="faq-pick" className={`mt-6 max-w-4xl ${H2}`}>Ask before you pay.</h2>
        <div className="mt-10 grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-14">
          <ul className="border-t-2 border-[#090909]" aria-label="Questions">
            {items.map(([question], i) => (
              <li key={question} className="border-b-2 border-[#090909]">
                <button type="button" aria-pressed={i === at} onClick={() => setAt(i)} className={`flex min-h-14 w-full items-center justify-between gap-4 px-3 text-left text-[16px] transition-colors ${i === at ? "bg-[#090909] text-[#eceae3]" : "hover:bg-[#090909]/10"} ${ring}`}>
                  {question}
                  {i === at && <span className="size-2.5 shrink-0 bg-[#f4d44d]" aria-hidden="true" />}
                </button>
              </li>
            ))}
          </ul>
          <div className="lg:sticky lg:top-24 lg:self-start">
            <div className="bg-[#090909] p-6 text-[#eceae3] shadow-[10px_10px_0_0_#f4d44d] md:p-10" aria-live="polite">
              <p className="font-pixel text-[clamp(1.8rem,3vw,2.75rem)] leading-[1] tracking-[-0.05em]">{q}</p>
              <p className={`mt-6 text-[#eceae3]/85 ${BODY}`}>{a}</p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

/** Reveals `text` a few characters at a time, starting over whenever it changes. */
function useTyped(text: string) {
  const calm = useCalm();
  const [n, setN] = useState(text.length);
  useEffect(() => {
    if (calm) return;
    let i = 0;
    const id = window.setInterval(() => {
      i += 3;
      setN(Math.min(i, text.length));
      if (i >= text.length) window.clearInterval(id);
    }, 16);
    return () => window.clearInterval(id);
  }, [text, calm]);
  const shown = calm ? text.length : n;
  return { typed: text.slice(0, shown), done: shown >= text.length };
}

/** The robot on cream, swaying while it waits and bobbing fast while it types. */
function TalkingRobot({ busy }: { busy: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const calm = useCalm();
  const busyRef = useRef(busy);
  useEffect(() => {
    busyRef.current = busy;
  }, [busy]);
  useGridCanvas(
    ref,
    ({ px, seconds }) => {
      px.clear(CREAM);
      const fast = busyRef.current;
      robotInFront(px, Math.round(px.w / 2), px.h - 1, calm ? 0 : Math.floor(seconds * (fast ? 10 : 2)) % 2, fast, false, { swap: true });
    },
    { still: calm, redraw: String(busy) },
  );
  return (
    <div className="h-[120px] w-[96px] shrink-0" aria-hidden="true">
      <canvas ref={ref} className="block [image-rendering:pixelated]" />
    </div>
  );
}

// ── 4 · Ask the robot ──────────────────────────────────────────────────────────────────────

function AskTheRobot({ items }: { items: Entry[] }) {
  const [at, setAt] = useState(0);
  const [q, a] = items[at];
  const { typed, done } = useTyped(a);
  return (
    <section className="bg-[#eceae3] py-16 text-[#090909] md:py-24" aria-labelledby="faq-robot">
      <div className={WRAP}>
        <Eyebrow>Questions</Eyebrow>
        <h2 id="faq-robot" className={`mt-6 max-w-4xl ${H2}`}>Ask before you pay.</h2>
        <div className="mt-10 grid gap-10 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-14">
          <div className="flex flex-wrap content-start gap-2" aria-label="Questions">
            {items.map(([question], i) => (
              <button key={question} type="button" aria-pressed={i === at} onClick={() => setAt(i)} className={`min-h-11 border-2 border-[#090909] px-4 py-2 text-left text-[15px] transition-colors ${i === at ? "bg-[#090909] text-[#eceae3]" : "hover:bg-[#090909]/10"} ${ring}`}>
                {question}
              </button>
            ))}
          </div>
          <div className="flex items-end gap-4 lg:sticky lg:top-24 lg:self-start">
            <TalkingRobot busy={!done} />
            <div className="relative mb-6 min-h-[14rem] flex-1 bg-[#090909] p-6 text-[#eceae3] shadow-[8px_8px_0_0_#f4d44d] md:p-8" aria-live="polite">
              <span className="absolute -left-3 bottom-6 size-3 bg-[#090909]" aria-hidden="true" />
              <p className={`text-[#f4d44d] ${LABEL}`}>{q}</p>
              <p className={`mt-4 ${BODY}`}>
                {typed}
                {!done && <span className="ml-0.5 inline-block h-5 w-2 translate-y-1 bg-[#eceae3]" aria-hidden="true" />}
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

// ── 5 · Walk to the question ───────────────────────────────────────────────────────────────

function WalkToIt({ items }: { items: Entry[] }) {
  const [at, setAt] = useState(0);
  const [q, a] = items[at];
  const cols = Math.ceil(items.length / 2);
  const col = at % cols;
  return (
    <section className="bg-[#eceae3] pt-16 text-[#090909] md:pt-24" aria-labelledby="faq-walk">
      <div className={WRAP}>
        <Eyebrow>Questions</Eyebrow>
        <h2 id="faq-walk" className={`mt-6 max-w-4xl ${H2}`}>Pick a question. The answer&apos;s on its way.</h2>
        <div className="mt-10 grid gap-2 sm:grid-cols-2 lg:[grid-template-columns:repeat(var(--cols),minmax(0,1fr))]" style={{ ["--cols" as string]: cols }}>
          {items.map(([question], i) => (
            <button key={question} type="button" aria-pressed={i === at} onClick={() => setAt(i)} className={`min-h-20 border-2 border-[#090909] p-3 text-left text-[14px] leading-5 transition-colors ${i === at ? "bg-[#090909] text-[#eceae3]" : "hover:bg-[#090909]/10"} ${ring}`}>
              {question}
            </button>
          ))}
        </div>
        <div className="mt-6 min-h-[8rem] max-w-3xl" aria-live="polite">
          <p className="font-pixel text-[clamp(1.6rem,2.6vw,2.2rem)] leading-tight tracking-[-0.05em]">{q}</p>
          <p className={`mt-3 opacity-80 ${BODY}`}>{a}</p>
        </div>
      </div>
      <TrailScene morning target={(col + 0.5) / cols} className="mt-6 h-[120px]" stars={0} relief={0.4} />
    </section>
  );
}

// ── 6 · Terminal ───────────────────────────────────────────────────────────────────────────

function Terminal({ items }: { items: Entry[] }) {
  const [at, setAt] = useState(0);
  const [q, a] = items[at];
  const { typed, done } = useTyped(a);
  return (
    <section className="bg-[#eceae3] py-16 text-[#090909] md:py-24" aria-labelledby="faq-term">
      <div className={WRAP}>
        <Eyebrow>Questions</Eyebrow>
        <h2 id="faq-term" className={`mt-6 max-w-4xl ${H2}`}>Ask before you pay.</h2>
        <div className="mt-10 grid gap-8 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] lg:gap-12">
          <ul className="border-t-2 border-[#090909]" aria-label="Questions">
            {items.map(([question], i) => (
              <li key={question} className="border-b-2 border-[#090909]">
                <button type="button" aria-pressed={i === at} onClick={() => setAt(i)} className={`flex min-h-12 w-full items-center gap-3 px-3 text-left text-[15px] transition-colors ${i === at ? "bg-[#090909] text-[#eceae3]" : "hover:bg-[#090909]/10"} ${ring}`}>
                  <span className={`font-mono ${i === at ? "text-[#f4d44d]" : "opacity-40"}`}>$</span>
                  {question}
                </button>
              </li>
            ))}
          </ul>
          <div className="lg:sticky lg:top-24 lg:self-start">
            <div className="border-2 border-[#090909] bg-[#090909] text-[#eceae3] shadow-[10px_10px_0_0_#f4d44d]">
              <div className={`flex items-center gap-2 border-b-2 border-[#eceae3]/20 px-4 py-3 ${LABEL}`}>
                <span className="size-2 bg-[#eceae3]/40" /><span className="size-2 bg-[#eceae3]/40" /><span className="size-2 bg-[#f4d44d]" />
                <span className="ml-3 text-[#eceae3]/60">uncoil · questions</span>
              </div>
              <div className="min-h-[16rem] p-5 font-mono text-[13px] leading-7 md:p-6 md:text-[14px]" aria-live="polite">
                <p><span className="text-[#f4d44d]">&gt; </span>{q}</p>
                <p className="mt-3 text-[#eceae3]/85">
                  {typed}
                  {!done && <span className="ml-0.5 inline-block h-4 w-2 translate-y-0.5 bg-[#eceae3]" aria-hidden="true" />}
                </p>
                {done && <p className="mt-3"><span className="text-[#f4d44d]">$ </span><span className="inline-block h-4 w-2 translate-y-0.5 animate-pulse bg-[#eceae3] motion-reduce:animate-none" aria-hidden="true" /></p>}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

const LOOKS = [RuledList, TopThree, PickAQuestion, AskTheRobot, WalkToIt, Terminal];

/** Candidates for the pricing page's FAQ, chosen with `n` from 1 to 6. */
export function PricingQuestions({ n, t, founding }: { n: number; t: PricingCopy; founding: boolean }) {
  const Look = LOOKS[n - 1] ?? RuledList;
  return <Look items={ordered(remainingQuestions(t, founding))} />;
}
