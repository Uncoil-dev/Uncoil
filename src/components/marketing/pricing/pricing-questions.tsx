"use client";

import { useEffect, useRef, useState } from "react";
import { Plus } from "lucide-react";
import { robotInFront } from "@/components/marketing/home/hero-art";
import { CREAM } from "@/components/marketing/home/pixels";
import { useCalm } from "@/components/marketing/home/use-calm";
import { useGridCanvas } from "@/components/marketing/home/use-grid";
import { getCopy } from "@/lib/i18n";
import { pricingPageFaqEntries } from "@/lib/pricing-faq";
import { BODY, H2, LABEL } from "@/components/marketing/home/ui";

type PricingCopy = ReturnType<typeof getCopy>["pricing"];
type Entry = readonly [string, string];

const WRAP = "mx-auto w-full max-w-[1360px] px-5 md:px-10";
const ring = "focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-[#090909]";

/** The questions left for the FAQ once the page above has done its work. */
export function remainingQuestions(t: PricingCopy, founding: boolean): Entry[] {
  return pricingPageFaqEntries(t, founding);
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

/** A FAQ as a conversation: pick a question and the robot types the answer. */
export function AskTheRobot({ items, heading = "Ask before you pay." }: { items: readonly Entry[]; heading?: string }) {
  const [at, setAt] = useState(0);
  const [q, a] = items[at];
  const { typed, done } = useTyped(a);
  return (
    <section className="bg-[#eceae3] py-16 text-[#090909] md:py-24" aria-labelledby="faq-robot">
      <div className={WRAP}>
        <Eyebrow>Questions</Eyebrow>
        <h2 id="faq-robot" className={`mt-6 max-w-4xl ${H2}`}>{heading}</h2>
        <div className="mt-10 grid gap-10 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-14">
          <div className="flex flex-wrap content-start gap-2" aria-label="Questions">
            {items.map(([question], i) => (
              <button key={question} type="button" aria-pressed={i === at} onClick={() => setAt(i)} className={`min-h-11 border-2 border-[#090909] px-4 py-2 text-left text-[15px] transition-colors ${i === at ? "bg-[#090909] text-[#eceae3]" : "hover:bg-[#090909]/10"} ${ring}`}>
                {question}
              </button>
            ))}
          </div>
          <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-end lg:sticky lg:top-24 lg:self-start">
            <TalkingRobot busy={!done} />
            <div className="relative w-full min-h-[14rem] flex-1 bg-[#090909] sm:mb-6 p-6 text-[#eceae3] shadow-[8px_8px_0_0_#f4d44d] md:p-8" aria-live="polite">
              <span className="absolute -top-3 left-6 size-3 bg-[#090909] sm:-left-3 sm:bottom-6 sm:top-auto" aria-hidden="true" />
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

/** One question: a button that opens its answer. The answer stays in the page while closed. */
function Item({ q, a, open, onOpen, n }: { q: string; a: string; open: boolean; onOpen: () => void; n: number }) {
  const id = `pq-${n}`;
  return (
    <li className="border-b-2 border-[#090909]">
      <h3>
        <button type="button" aria-expanded={open} aria-controls={id} onClick={onOpen} className={`flex min-h-16 w-full items-center justify-between gap-6 py-4 text-left text-[17px] font-medium leading-6 ${ring}`}>
          {q}
          <span className={`grid size-9 shrink-0 place-items-center border-2 border-[#090909] transition-colors ${open ? "bg-[#090909] text-[#eceae3]" : ""}`} aria-hidden="true">
            <Plus className={`size-4 transition-transform duration-300 motion-reduce:transition-none ${open ? "rotate-45" : ""}`} />
          </span>
        </button>
      </h3>
      <div id={id} hidden={!open} className="max-w-[62ch] pb-6 text-[16px] leading-7 text-black/75">{a}</div>
    </li>
  );
}

/**
 * The pricing page's FAQ: the heading stays put on the left while the questions open on the right,
 * one at a time. The first a buyer asks lead the list.
 */
export function PricingQuestions({ t, founding }: { t: PricingCopy; founding: boolean }) {
  const items = ordered(remainingQuestions(t, founding));
  const [at, setAt] = useState<number | null>(0);
  return (
    <section aria-labelledby="faq-title" className="py-16 text-[#090909] md:py-20">
      <div className="mx-auto grid w-full max-w-[1280px] gap-10 px-5 md:px-10 lg:grid-cols-[minmax(0,0.75fr)_minmax(0,1.25fr)] lg:gap-16">
        <div className="lg:sticky lg:top-24 lg:self-start">
          <h2 id="faq-title" className={H2}>Ask before you pay.</h2>
          <p className="mt-6 max-w-sm text-[16px] leading-7 text-black/70">
            Something missing? Write to <a href="mailto:hello@uncoil.dev" className="underline underline-offset-4 hover:bg-[#f4d44d]">hello@uncoil.dev</a> and the person who built it answers.
          </p>
        </div>
        <ul className="border-t-2 border-[#090909]">
          {items.map(([q, a], i) => (
            <Item key={q} q={q} a={a} n={i} open={at === i} onOpen={() => setAt(at === i ? null : i)} />
          ))}
        </ul>
      </div>
    </section>
  );
}
