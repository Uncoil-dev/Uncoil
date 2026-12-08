"use client";

import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { motion } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { useCase } from "../case-state";
import { useCalm } from "../use-calm";
import { Corners, EASE } from "./broke-simple";

// Five different shapes for "Where it broke", all on the same real picture: a failed demo run in
// the trace view with Ask AI's built-in answer (2000 x 814). Pick one with ?v=1..5.

const SRC = "/images/product-screens/ask-cause-2.webp";
const W = 2000;
const H = 814;
const SENTENCE = "The error shows up at the end, but the cause is often earlier. Uncoil marks the first step that failed and tells you what went wrong in plain words.";

type Box = { x: number; y: number; w: number; h: number };
/** Parts of the picture, in its pixels. */
const PART = {
  failed: { x: 0, y: 128, w: 1300, h: 78 },
  answer: { x: 1080, y: 282, w: 915, h: 430 },
  step: { x: 0, y: 470, w: 1070, h: 344 },
} as const satisfies Record<string, Box>;

const FLAG = ["............", ".#..........", ".#yyyyyyy...", ".#yyyyyyy...", ".#yyyyyyy...", ".#yyyyyyy...", ".#..........", ".#..........", ".#..........", ".#..........", "####........", "............"];
const SAYS = ["............", "############", "#..........#", "#.yyyyyyy..#", "#..........#", "#.yyyyy....#", "#..........#", "############", "...##.......", "...#........", "............", "............"];
const JUMP = ["............", "....######..", "....#....#..", "....#.yy.#..", "y...#.yy.#..", "yy..#....#..", "yyy.######..", "yyyy........", "yyy.........", "yy..........", "y...........", "............"];

const NOTES = [
  { key: "failed", icon: FLAG, title: "The failed run", text: "Marked failed, with the step and its error on one line." },
  { key: "answer", icon: SAYS, title: "What went wrong", text: "Ask, and get a plain answer about the first step that failed." },
  { key: "step", icon: JUMP, title: "Straight to the step", text: "The answer links the step. One click opens it." },
] as const;

/** The part each note frames, in percent of the picture. */
const SPOTS = [
  { left: 0.4, top: 16.6, width: 99.2, height: 7.8 },
  { left: 54.6, top: 46.2, width: 44.4, height: 39.6 },
  { left: 0.4, top: 77.2, width: 53.4, height: 10.2 },
];

const ALT = "A failed run in Uncoil's trace view: the red Failed line names lookup_order and its ValidationError, the step tree marks lookup_order, and Ask AI answers that the first thing to fail was lookup_order, with a link to that step.";

function Icon({ icon, ink = "#090909" }: { icon: readonly string[]; ink?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 12 12" className="size-6 shrink-0" shapeRendering="crispEdges">
      {icon.flatMap((row, y) => [...row].map((c, x) => (c === "." ? null : <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" fill={c === "y" ? "#f4d44d" : ink} />)))}
    </svg>
  );
}

/** One part of the real picture, cut out at its own shape. */
function Crop({ box, alt, className = "", style }: { box: Box; alt: string; className?: string; style?: CSSProperties }) {
  return (
    <div className={`relative overflow-hidden ${className}`} style={{ aspectRatio: `${box.w} / ${box.h}`, ...style }}>
      <Image
        src={SRC}
        alt={alt}
        width={W}
        height={H}
        sizes="(min-width: 1024px) 1400px, 250vw"
        className="absolute max-w-none"
        style={{ width: `${(W / box.w) * 100}%`, left: `${(-box.x / box.w) * 100}%`, top: `${(-box.y / box.h) * 100}%` }}
      />
    </div>
  );
}

function Heading({ className = "", dim = "text-[#eceae3]/45" }: { className?: string; dim?: string }) {
  const c = useCase();
  return (
    <h2 id="ed-break-title" className={`font-pixel leading-[0.88] tracking-[-0.06em] text-balance ${className}`}>
      It failed at step 6. <span className={dim}>{c.brokeLead ?? "It broke at"} {c.brokeAt}</span>
    </h2>
  );
}

function Button({ on = "ink" }: { on?: "ink" | "cream" }) {
  return (
    <Link
      href="/demo/project/tracing"
      className={`inline-flex min-h-12 items-center gap-2 bg-[#f4d44d] px-6 text-[15px] text-[#090909] transition-transform duration-200 hover:-translate-x-0.5 hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-current ${on === "ink" ? "shadow-[5px_5px_0_0_#eceae3]" : "border-2 border-[#090909] shadow-[5px_5px_0_0_#090909]"}`}
    >
      Open a failed run <ArrowRight aria-hidden="true" className="size-4" />
    </Link>
  );
}

/** Steps through 0..n-1 every few seconds until the visitor picks one. */
function useTurns(n: number) {
  const calm = useCalm();
  const [on, setOn] = useState(0);
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (held || calm) return;
    const t = setInterval(() => setOn((i) => (i + 1) % n), 3200);
    return () => clearInterval(t);
  }, [held, calm, n]);
  return { on, pick: (i: number) => (setOn(i), setHeld(true)), release: () => setHeld(false) };
}

function Section({ children }: { children: ReactNode }) {
  return (
    <section id="break" className="scroll-mt-16 px-5 py-24 md:px-10 md:py-32" aria-labelledby="ed-break-title">
      {children}
    </section>
  );
}

/** 1. Callouts: the picture fills the dark panel and the three notes sit in its margins, each drawn onto its part with a leader line. */
function Callouts() {
  const { on, pick } = useTurns(3);
  return (
    <Section>
      <div className="relative mx-auto w-full max-w-[1360px] bg-[#090909] px-6 py-16 text-[#eceae3] md:px-12 md:py-20">
        <Corners />
        <div className="relative flex flex-col gap-8 lg:flex-row lg:items-end lg:justify-between">
          <Heading className="text-[clamp(2.8rem,5.6vw,5.75rem)] lg:max-w-[12ch]" />
          <div className="lg:max-w-[38ch] lg:pb-2">
            <p className="text-lg leading-8 text-[#eceae3]/80">{SENTENCE}</p>
            <div className="mt-6">
              <Button />
            </div>
          </div>
        </div>
        <div className="relative mt-14 grid gap-6 lg:grid-cols-[200px_minmax(0,1fr)_200px] lg:gap-10">
          <ol className="contents">
            {NOTES.map((n, i) => (
              <li key={n.key} className={i === 1 ? "lg:col-start-3 lg:row-start-1 lg:self-center" : i === 0 ? "lg:col-start-1 lg:row-start-1 lg:self-start lg:pt-8" : "lg:col-start-1 lg:row-start-1 lg:self-end lg:pb-10"}>
                <button type="button" aria-pressed={on === i} onMouseEnter={() => pick(i)} onFocus={() => pick(i)} onClick={() => pick(i)} className={`text-left transition-opacity duration-300 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#eceae3] ${on === i ? "" : "opacity-45"}`}>
                  <span className="flex items-center gap-3 text-lg font-medium">
                    <Icon icon={n.icon} ink="#eceae3" /> {n.title}
                  </span>
                  <span className="mt-1 block text-[15px] leading-6 text-[#eceae3]/70">{n.text}</span>
                </button>
              </li>
            ))}
          </ol>
          <div className="relative lg:col-start-2 lg:row-start-1">
            <div className="relative shadow-[10px_10px_0_0_#f4d44d]">
              <Image src={SRC} alt={ALT} width={W} height={H} sizes="(min-width: 1360px) 860px, 100vw" className="block h-auto w-full" />
            </div>
            <svg aria-hidden="true" className="pointer-events-none absolute inset-0 hidden size-full overflow-visible lg:block" viewBox="0 0 100 100" preserveAspectRatio="none">
              {SPOTS.map((r, i) => {
                const y = r.top + r.height / 2;
                const edge = i === 1 ? r.left + r.width : r.left;
                const from = i === 1 ? 112 : -12;
                return (
                  <g key={i} opacity={on === i ? 1 : 0.2} style={{ transition: "opacity .3s" }}>
                    <path d={`M${from} ${y} H${edge}`} fill="none" stroke="#f4d44d" strokeWidth="2" vectorEffect="non-scaling-stroke" />
                    <rect x={r.left} y={r.top} width={r.width} height={r.height} fill="none" stroke="#f4d44d" strokeWidth="2" vectorEffect="non-scaling-stroke" />
                  </g>
                );
              })}
            </svg>
          </div>
        </div>
      </div>
    </Section>
  );
}

/** 2. Read it backwards: a tall dark panel with the words on the left, and on the right the run read from the end up: the failed line, the answer, the step. */
function Backwards() {
  const parts = [
    { box: PART.failed, label: "Step 6 · where it failed", alt: "The Failed line: lookup_order, ValidationError, order not found for this customer." },
    { box: PART.answer, label: "Ask AI · what went wrong", alt: "Ask AI's answer: the first thing to fail was lookup_order, start there." },
    { box: PART.step, label: "The step it points to", alt: "The step tree with lookup_order marked as the failed step." },
  ];
  return (
    <Section>
      <div className="mx-auto grid w-full max-w-[1360px] lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className="relative bg-[#090909] px-6 py-16 text-[#eceae3] md:px-12 lg:py-20">
          <Corners />
          <Heading className="text-[clamp(2.8rem,5vw,5rem)]" />
          <p className="mt-8 max-w-[38ch] text-lg leading-8 text-[#eceae3]/80">{SENTENCE}</p>
          <div className="mt-8">
            <Button />
          </div>
        </div>
        <ol className="relative flex flex-col gap-0 border-2 border-t-0 border-[#090909] bg-[#090909]/[0.04] p-6 md:p-10 lg:border-l-0 lg:border-t-2">
          {parts.map((p, i) => (
            <motion.li key={p.label} initial={{ opacity: 0, y: 16 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: "-60px" }} transition={{ duration: 0.6, ease: EASE, delay: i * 0.15 }}>
              {i > 0 && (
                <span aria-hidden="true" className="ml-8 flex h-12 items-center">
                  <span className="h-full w-0.5 bg-[#090909]" />
                  <span className="ml-3 font-mono text-[11px] uppercase tracking-[0.14em] text-black/55">read back</span>
                </span>
              )}
              <p className="mb-2 flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.14em]">
                <Icon icon={NOTES[i].icon} /> {p.label}
              </p>
              <Crop box={p.box} alt={p.alt} className={`bg-[#0b0d10] ${i === 1 ? "shadow-[8px_8px_0_0_#f4d44d]" : "shadow-[6px_6px_0_0_#090909]"}`} style={i === 1 ? { width: "100%" } : { width: i === 0 ? "100%" : "78%" }} />
            </motion.li>
          ))}
        </ol>
      </div>
    </Section>
  );
}

/** 3. The question is the heading: a big pixel question in a dark bubble, the real answer as the reply, and the step it links to. */
function Question() {
  const c = useCase();
  return (
    <Section>
      <div className="mx-auto w-full max-w-[1120px]">
        <p className="max-w-[46ch] text-lg leading-8 text-black/75">
          It failed at step 6. {c.brokeLead ?? "It broke at"} {c.brokeAt} {SENTENCE.split(". ").slice(1).join(". ")}
        </p>
        <div className="mt-10 flex justify-end">
          <div className="relative bg-[#090909] px-8 py-8 text-[#eceae3] shadow-[8px_8px_0_0_#f4d44d] md:px-12 md:py-10">
            <h2 id="ed-break-title" className="font-pixel text-[clamp(2.6rem,6vw,6rem)] leading-[0.9] tracking-[-0.06em]">
              What went wrong?
            </h2>
            <span aria-hidden="true" className="absolute -bottom-5 right-10 size-5 bg-[#090909] [clip-path:polygon(0_0,100%_0,100%_100%)]" />
          </div>
        </div>
        <div className="mt-14 grid items-start gap-8 md:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
          <motion.div initial={{ opacity: 0, y: 16 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: "-60px" }} transition={{ duration: 0.6, ease: EASE }}>
            <p className="mb-3 flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.14em]">
              <Icon icon={SAYS} /> Uncoil answers
            </p>
            <Crop box={PART.answer} alt="Ask AI's answer: the first thing to fail was lookup_order with a ValidationError; start there." className="border-2 border-[#090909] bg-[#0b0d10] shadow-[8px_8px_0_0_#090909]" />
          </motion.div>
          <motion.div initial={{ opacity: 0, y: 16 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: "-60px" }} transition={{ duration: 0.6, ease: EASE, delay: 0.2 }} className="md:mt-24">
            <p className="mb-3 flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.14em]">
              <Icon icon={JUMP} /> And opens the step
            </p>
            <Crop box={PART.step} alt="The step tree with lookup_order marked as the failed step." className="border-2 border-[#090909] bg-[#0b0d10]" />
            <div className="mt-8">
              <Button on="cream" />
            </div>
          </motion.div>
        </div>
      </div>
    </Section>
  );
}

/** 4. Picture first: the real run runs edge to edge on a dark band, with pins on it; the words sit under it on the paper. */
function PictureFirst() {
  const { on, pick } = useTurns(3);
  const pins = [
    { x: 75, y: 20.5 },
    { x: 57, y: 36 },
    { x: 40, y: 81.5 },
  ];
  return (
    <section id="break" className="scroll-mt-16 py-24 md:py-32" aria-labelledby="ed-break-title">
      <div className="bg-[#090909] px-5 py-12 md:px-10 md:py-16">
        <div className="relative mx-auto w-full max-w-[1280px]">
          <Image src={SRC} alt={ALT} width={W} height={H} sizes="(min-width: 1280px) 1280px, 100vw" className="block h-auto w-full" />
          {pins.map((p, i) => (
            <button
              key={i}
              type="button"
              aria-label={NOTES[i].title}
              aria-pressed={on === i}
              onMouseEnter={() => pick(i)}
              onFocus={() => pick(i)}
              onClick={() => pick(i)}
              className={`absolute grid size-10 -translate-x-1/2 -translate-y-1/2 place-items-center border-2 transition-colors duration-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#eceae3] ${on === i ? "border-[#090909] bg-[#f4d44d]" : "border-[#f4d44d] bg-[#090909]"}`}
              style={{ left: `${p.x}%`, top: `${p.y}%` }}
            >
              <Icon icon={NOTES[i].icon} ink={on === i ? "#090909" : "#eceae3"} />
            </button>
          ))}
        </div>
      </div>
      <div className="mx-auto -mt-px grid w-full max-w-[1280px] gap-10 px-5 pt-14 md:px-10 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <Heading className="text-[clamp(2.8rem,5.6vw,5.75rem)]" dim="text-black/40" />
        <div>
          <div className="border-l-4 border-[#f4d44d] pl-5" aria-live="polite">
            <p className="flex items-center gap-3 text-lg font-medium">
              <Icon icon={NOTES[on].icon} /> {NOTES[on].title}
            </p>
            <p className="mt-1 text-black/70">{NOTES[on].text}</p>
          </div>
          <p className="mt-8 max-w-[40ch] text-lg leading-8 text-black/75">{SENTENCE}</p>
          <div className="mt-6">
            <Button on="cream" />
          </div>
        </div>
      </div>
    </section>
  );
}

/** 5. Zoom: the words on the paper on the left; on the right a dark panel whose tabs zoom the real picture into each part. */
function Zoom() {
  const { on, pick, release } = useTurns(3);
  const boxes = [PART.failed, PART.answer, PART.step];
  const b = boxes[on];
  const scale = Math.min(W / b.w, H / b.h);
  return (
    <Section>
      <div className="mx-auto grid w-full max-w-[1360px] items-center gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div>
          <Heading className="text-[clamp(2.8rem,5vw,5rem)]" dim="text-black/40" />
          <p className="mt-8 max-w-[38ch] text-lg leading-8 text-black/75">{SENTENCE}</p>
          <div className="mt-8">
            <Button on="cream" />
          </div>
        </div>
        <div className="relative bg-[#090909] p-4 text-[#eceae3] shadow-[10px_10px_0_0_#f4d44d] md:p-6" onMouseLeave={release}>
          <div role="tablist" aria-label="Parts of the failed run" className="flex flex-wrap gap-1">
            {NOTES.map((n, i) => (
              <button key={n.key} type="button" role="tab" aria-selected={on === i} onClick={() => pick(i)} onMouseEnter={() => pick(i)} className={`flex min-h-11 items-center gap-2 px-3 font-mono text-[12px] uppercase tracking-[0.12em] transition-colors duration-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#eceae3] ${on === i ? "bg-[#eceae3] text-[#090909]" : "text-[#eceae3]/60 hover:text-[#eceae3]"}`}>
                <Icon icon={n.icon} ink={on === i ? "#090909" : "#eceae3"} /> {n.title}
              </button>
            ))}
          </div>
          <div className="relative mt-4 aspect-[2000/814] overflow-hidden bg-[#0b0d10]">
            <motion.div
              className="absolute left-0 top-0 w-full origin-top-left"
              initial={false}
              animate={{ scale, x: `${(-b.x / W) * 100 * scale}%`, y: `${(-b.y / H) * 100 * scale}%` }}
              transition={{ duration: 0.8, ease: EASE }}
            >
              <Image src={SRC} alt={ALT} width={W} height={H} sizes="(min-width: 1360px) 1800px, 200vw" className="block h-auto w-full" />
            </motion.div>
          </div>
          <p className="mt-4 text-[15px] text-[#eceae3]/75" aria-live="polite">
            {NOTES[on].text}
          </p>
        </div>
      </div>
    </Section>
  );
}

/** The panel texture: faint chevrons pointing back, like reading a run from its end. */
const BACK = {
  backgroundImage: `url("data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='56' height='40'><g fill='none' stroke='%23eceae3' stroke-width='1.4' opacity='0.07'><path d='M20 6 L12 12 L20 18'/><path d='M48 26 L40 32 L48 38'/></g></svg>")`,
} as const;

/** Per note: its pin, the part it frames, where its label sits, and the phone zoom window (all % of the picture). */
const PINS = [
  { pin: { x: 72, y: 20.5 }, label: "right", view: { left: 0, top: 4, width: 52 } },
  { pin: { x: 62, y: 34 }, label: "left", view: { left: 52, top: 18.9, width: 48 } },
  { pin: { x: 40, y: 82 }, label: "right", view: { left: 0, top: 8.8, width: 54 } },
] as const;

/** 4b. Picture first, pushed further: the run hangs out of a textured dark band; pins frame their part and name it. */
export function PictureFirstPlus() {
  const { on, pick, release } = useTurns(3);
  const spot = SPOTS[on];
  const view = PINS[on].view;
  return (
    <section id="break" className="scroll-mt-16 pb-24 pt-24 md:pb-32 md:pt-32" aria-labelledby="ed-break-title" data-layout="pins">
      <div className="relative bg-[#090909] px-5 pt-10 md:px-10 md:pt-12">
        <span aria-hidden="true" className="absolute inset-0" style={BACK} />
        <div className="relative mx-auto w-full max-w-[1280px]">
          <Corners />
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, margin: "-80px" }}
            transition={{ duration: 0.7, ease: EASE }}
            className="relative top-16 mx-auto shadow-[12px_12px_0_0_#f4d44d] md:top-32 md:w-[92%]"
            onMouseLeave={release}
          >
            <div className="relative aspect-[16/11] overflow-hidden md:hidden">
              <motion.div className="absolute left-0 top-0" initial={false} animate={{ width: `${10000 / view.width}%`, x: `-${view.left}%`, y: `-${view.top}%` }} transition={{ duration: 0.7, ease: EASE }}>
                <Image src={SRC} alt={ALT} width={W} height={H} sizes="250vw" className="block h-auto w-full" />
                <motion.span aria-hidden="true" initial={false} animate={{ left: `${spot.left}%`, top: `${spot.top}%`, width: `${spot.width}%`, height: `${spot.height}%` }} transition={{ duration: 0.6, ease: EASE }} className="absolute border-2 border-[#f4d44d]" />
              </motion.div>
            </div>
            <div className="relative hidden md:block">
              <div className="relative overflow-hidden">
                <Image src={SRC} alt={ALT} width={W} height={H} sizes="(min-width: 1280px) 1180px, 100vw" className="block h-auto w-full" />
                <motion.span
                  aria-hidden="true"
                  initial={false}
                  animate={{ left: `${spot.left}%`, top: `${spot.top}%`, width: `${spot.width}%`, height: `${spot.height}%` }}
                  transition={{ duration: 0.6, ease: EASE }}
                  className="absolute border-2 border-[#f4d44d] shadow-[0_0_0_9999px_rgba(9,9,9,0.45)]"
                />
              </div>
              {PINS.map((p, i) => (
                <div key={i} className="absolute -translate-y-1/2" style={{ left: `${p.pin.x}%`, top: `${p.pin.y}%` }}>
                  <button
                    type="button"
                    aria-label={NOTES[i].title}
                    aria-pressed={on === i}
                    onMouseEnter={() => pick(i)}
                    onFocus={() => pick(i)}
                    onClick={() => pick(i)}
                    className={`relative grid size-11 -translate-x-1/2 place-items-center border-2 transition-colors duration-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#eceae3] ${on === i ? "border-[#090909] bg-[#f4d44d]" : "border-[#f4d44d] bg-[#090909]"}`}
                  >
                    <Icon icon={NOTES[i].icon} ink={on === i ? "#090909" : "#eceae3"} />
                  </button>
                  <span
                    aria-hidden="true"
                    className={`absolute top-1/2 -translate-y-1/2 whitespace-nowrap bg-[#eceae3] px-3 py-1.5 font-mono text-[12px] uppercase tracking-[0.12em] text-[#090909] shadow-[3px_3px_0_0_#090909] transition-opacity duration-300 ${p.label === "right" ? "left-8" : "right-8"} ${on === i ? "opacity-100" : "opacity-0"}`}
                  >
                    {NOTES[i].title}
                  </span>
                </div>
              ))}
            </div>
          </motion.div>
        </div>
      </div>
      <div className="mx-auto grid w-full max-w-[1280px] gap-10 px-5 pt-32 md:px-10 md:pt-52 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <Heading className="text-[clamp(2.8rem,5.8vw,6rem)]" dim="text-black/40" />
        <div>
          <p className="max-w-[40ch] text-lg leading-8 text-black/75">{SENTENCE}</p>
          <ol className="mt-8 border-t-2 border-[#090909]" onMouseLeave={release}>
            {NOTES.map((n, i) => (
              <li key={n.key} className="border-b border-[#090909]/15">
                <button type="button" aria-pressed={on === i} onMouseEnter={() => pick(i)} onFocus={() => pick(i)} onClick={() => pick(i)} className={`grid w-full grid-cols-[2.25rem_1fr] gap-x-3 py-3 text-left transition-opacity duration-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] ${on === i ? "" : "opacity-45"}`}>
                  <Icon icon={n.icon} />
                  <span>
                    <span className="block font-medium">{n.title}</span>
                    {on === i && <span className="mt-0.5 block text-black/70">{n.text}</span>}
                  </span>
                </button>
              </li>
            ))}
          </ol>
          <div className="mt-8">
            <Button on="cream" />
          </div>
        </div>
      </div>
    </section>
  );
}

/** A small mono caption with its pixel icon, used above a cut-out part of the picture. */
function Caption({ icon, children, on = "cream" }: { icon: readonly string[]; children: ReactNode; on?: "cream" | "ink" }) {
  return (
    <p className={`mb-3 flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.14em] ${on === "ink" ? "text-[#eceae3]/75" : ""}`}>
      <Icon icon={icon} ink={on === "ink" ? "#eceae3" : "#090909"} /> {children}
    </p>
  );
}

/** 7. A conversation: the words stand on the paper at the left; on the right a dark transcript runs from the answer, through one click, to the step. */
function Conversation() {
  const rise = (d: number) => ({ initial: { opacity: 0, y: 16 }, whileInView: { opacity: 1, y: 0 }, viewport: { once: true, margin: "-60px" }, transition: { duration: 0.6, ease: EASE, delay: d } }) as const;
  return (
    <Section>
      <div className="mx-auto grid w-full max-w-[1360px] items-start gap-12 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)]">
        <div className="lg:pt-10">
          <Heading className="text-[clamp(2.8rem,4.6vw,4.75rem)]" dim="text-black/40" />
          <p className="mt-8 max-w-[34ch] text-lg leading-8 text-black/75">{SENTENCE}</p>
          <div className="mt-8">
            <Button on="cream" />
          </div>
        </div>
        <div className="relative bg-[#090909] p-5 text-[#eceae3] md:p-10" style={BACK}>
          <Corners />
          <motion.div {...rise(0)}>
            <Caption icon={SAYS} on="ink">You ask, Uncoil answers</Caption>
            <Crop box={PART.answer} alt="Ask AI: What went wrong in this trace? The answer: the first thing to fail was lookup_order with a ValidationError; start there." className="bg-[#0b0d10] shadow-[8px_8px_0_0_#f4d44d] md:w-[86%]" />
          </motion.div>
          <motion.div {...rise(0.15)} aria-hidden="true" className="flex items-center gap-3 py-6 pl-8 md:pl-[30%]">
            <span className="h-14 w-0.5 bg-[#f4d44d]" />
            <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#f4d44d]">one click on lookup_order</span>
          </motion.div>
          <motion.div {...rise(0.3)} className="md:ml-auto md:w-[72%]">
            <Caption icon={JUMP} on="ink">The step opens in the trace</Caption>
            <Crop box={PART.step} alt="The step tree with lookup_order marked as the failed step." className="bg-[#0b0d10] shadow-[8px_8px_0_0_#eceae3]" />
          </motion.div>
        </div>
      </div>
    </Section>
  );
}

/** 8. A board of tiles: the heading tile, the answer tile, the failed line, the step and the words, each its own size. */
function Board() {
  const tile = "relative overflow-hidden";
  return (
    <Section>
      <div className="mx-auto grid w-full max-w-[1360px] gap-3 md:grid-cols-12">
        <div className={`${tile} bg-[#090909] p-8 text-[#eceae3] md:col-span-7 md:p-12`} style={BACK}>
          <Corners />
          <Heading className="relative text-[clamp(2.8rem,5.2vw,5.5rem)]" />
        </div>
        <div className={`${tile} border-2 border-[#090909] bg-[#0b0d10] p-5 md:col-span-5 md:row-span-2 md:flex md:flex-col md:justify-center md:p-6`}>
          <Caption icon={SAYS} on="ink">What went wrong, in words</Caption>
          <Crop box={PART.answer} alt="Ask AI's answer: the first thing to fail was lookup_order with a ValidationError; start there." />
        </div>
        <div className={`${tile} border-2 border-[#090909] bg-[#0b0d10] p-5 md:col-span-7`}>
          <Caption icon={FLAG} on="ink">The failed run, on one line</Caption>
          <Crop box={PART.failed} alt="The Failed line: lookup_order, ValidationError, order not found for this customer." />
        </div>
        <div className={`${tile} border-2 border-[#090909] bg-[#0b0d10] p-5 md:col-span-5`}>
          <Caption icon={JUMP} on="ink">The step it points to</Caption>
          <Crop box={PART.step} alt="The step tree with lookup_order marked as the failed step." />
        </div>
        <div className={`${tile} flex flex-col justify-between gap-8 border-2 border-[#090909] bg-[#eceae3] p-8 md:col-span-7 md:p-10`}>
          <p className="max-w-[44ch] text-xl leading-9 text-black/80">{SENTENCE}</p>
          <div>
            <Button on="cream" />
          </div>
        </div>
      </div>
    </Section>
  );
}

/** A crosshair at a corner of a ruled cell. */
function Cross({ className }: { className: string }) {
  return (
    <span aria-hidden="true" className={`absolute size-3 ${className}`}>
      <span className="absolute left-1/2 top-0 h-full w-px -translate-x-1/2 bg-[#090909]/60" />
      <span className="absolute left-0 top-1/2 h-px w-full -translate-y-1/2 bg-[#090909]/60" />
    </span>
  );
}

/** One cell of the ruled sheet: dashed rules on its edges and crosshairs at its corners. */
function Cell({ className = "", children }: { className?: string; children: ReactNode }) {
  return (
    <div className={`relative border border-dashed border-[#090909]/30 p-6 md:p-8 ${className}`}>
      <Cross className="-left-1.5 -top-1.5" />
      <Cross className="-right-1.5 -top-1.5" />
      <Cross className="-bottom-1.5 -left-1.5" />
      <Cross className="-bottom-1.5 -right-1.5" />
      {children}
    </div>
  );
}

/** 9. A ruled sheet: dashed cells with crosshairs, the parts of the run in the cells, and the heading set last in the bottom corner. */
function Sheet() {
  return (
    <Section>
      <div className="mx-auto grid w-full max-w-[1360px] md:grid-cols-12 [&>div]:-ml-px [&>div]:-mt-px">
        <Cell className="md:col-span-5">
          <Caption icon={FLAG}>It failed here</Caption>
          <Crop box={PART.failed} alt="The Failed line: lookup_order, ValidationError, order not found for this customer." className="bg-[#0b0d10] shadow-[6px_6px_0_0_#090909]" />
          <p className="mt-5 max-w-[36ch] text-black/70">The run is marked failed, with the step and its error on one line.</p>
        </Cell>
        <Cell className="md:col-span-7 md:row-span-2">
          <Caption icon={SAYS}>Uncoil says why</Caption>
          <Crop box={PART.answer} alt="Ask AI's answer: the first thing to fail was lookup_order with a ValidationError; start there." className="bg-[#0b0d10] shadow-[10px_10px_0_0_#f4d44d]" />
          <p className="mt-6 max-w-[44ch] text-black/70">Ask what went wrong and get a plain answer about the first step that failed, with a link to it.</p>
        </Cell>
        <Cell className="md:col-span-5">
          <Caption icon={JUMP}>One click to the step</Caption>
          <Crop box={PART.step} alt="The step tree with lookup_order marked as the failed step." className="bg-[#0b0d10] shadow-[6px_6px_0_0_#090909]" />
        </Cell>
        <Cell className="flex flex-col justify-end md:col-span-5">
          <p className="max-w-[36ch] text-lg leading-8 text-black/75">The error shows up at the end, but the cause is often earlier.</p>
          <div className="mt-6">
            <Button on="cream" />
          </div>
        </Cell>
        <Cell className="order-first flex items-end justify-end md:order-none md:col-span-7">
          <Heading className="text-right text-[clamp(2.6rem,4.8vw,5rem)]" dim="text-black/40" />
        </Cell>
      </div>
    </Section>
  );
}

/** 10. Running order: the picked run's six steps as a numbered order read back from the failure to the cause, with the real answer beside it. */
function RunningOrder() {
  const c = useCase();
  const calm = useCalm();
  // The read-back marker walks up from step 6 to the cause, then rests there.
  const [at, setAt] = useState<number>(calm ? c.cause : 6);
  useEffect(() => {
    if (calm) return;
    let k = 7;
    const t = setInterval(() => {
      k = k > c.cause ? k - 1 : 6;
      setAt(k);
    }, 900);
    return () => clearInterval(t);
  }, [c.cause, calm]);
  return (
    <Section>
      <div className="mx-auto grid w-full max-w-[1360px] items-start gap-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <ol className="relative border-l-2 border-dashed border-[#090909]/35 pl-0" aria-label="The run, step by step">
          {c.steps.map((st, i) => {
            const n = i + 1;
            const failed = n === 6;
            const cause = n === c.cause;
            const lit = n === at;
            return (
              <li key={n} className="relative -ml-px flex items-center gap-5 py-3">
                <span aria-hidden="true" className={`-ml-[17px] grid size-8 shrink-0 place-items-center border-2 font-mono text-[13px] transition-colors duration-300 ${failed ? "border-[#ff4d3d] bg-[#ff4d3d] text-[#090909]" : cause ? "border-[#090909] bg-[#f4d44d] text-[#090909]" : "border-[#090909] bg-[#e7e5dd]"}`}>
                  {n}
                </span>
                <span className={`flex min-w-0 flex-1 items-baseline justify-between gap-4 border-2 px-4 py-3 transition-[border-color,box-shadow,opacity] duration-300 ${lit ? "border-[#090909] bg-[#eceae3] shadow-[5px_5px_0_0_#090909]" : "border-transparent"} ${failed || cause || lit ? "" : "opacity-60"}`}>
                  <span className="min-w-0">
                    <span className="block truncate font-mono text-[15px]">{st.name}</span>
                    <span className="block truncate text-sm text-black/60">{st.note}</span>
                  </span>
                  <span className={`shrink-0 font-mono text-[11px] uppercase tracking-[0.14em] ${failed ? "text-[#c22d1f]" : cause ? "text-[#090909]" : "text-black/40"}`}>{failed ? (cause ? "failed · the cause" : "failed here") : cause ? "the cause" : "ok"}</span>
                </span>
              </li>
            );
          })}
        </ol>
        <div>
          <Heading className="text-[clamp(2.8rem,5vw,5.25rem)]" dim="text-black/40" />
          <p className="mt-6 max-w-[44ch] text-lg leading-8 text-black/75">{SENTENCE}</p>
          <div className="mt-8">
            <Caption icon={SAYS}>What Uncoil says on a real failed run</Caption>
            <Crop box={PART.answer} alt="Ask AI's answer on a real failed run: the first thing to fail was lookup_order with a ValidationError; start there." className="bg-[#0b0d10] shadow-[10px_10px_0_0_#f4d44d]" />
          </div>
          <div className="mt-10">
            <Button on="cream" />
          </div>
        </div>
      </div>
    </Section>
  );
}

/** 11. Incident card: the run told like an incident, from the failure back to the cause, with the real answer as the last entry. */
function Incident() {
  const c = useCase();
  const failed = c.steps[5];
  const cause = c.steps[c.cause - 1];
  const entries = [
    { dot: "bg-[#ff4d3d]", tag: "failed", when: "step 6", text: `${failed.name} · ${c.failShort}` },
    { dot: "bg-[#090909]/40", tag: "read back", when: c.cause < 6 ? `steps 5 to ${c.cause}` : "step 6", text: "Uncoil walks the run back from the error." },
    { dot: "bg-[#f4d44d] ring-2 ring-[#090909]", tag: "cause found", when: `step ${c.cause}`, text: `${cause.name} · ${c.causeShort}` },
  ];
  return (
    <Section>
      <div className="mx-auto grid w-full max-w-[1280px] items-center gap-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div>
          <Heading className="text-[clamp(2.8rem,5vw,5rem)]" dim="text-black/40" />
          <p className="mt-6 max-w-[38ch] text-lg leading-8 text-black/75">{SENTENCE}</p>
          <div className="mt-8"><Button on="cream" /></div>
        </div>
        <div className="border-2 border-[#090909] bg-[#eceae3] shadow-[8px_8px_0_0_#090909]">
          <div className="flex items-start justify-between gap-4 border-b-2 border-[#090909] p-5 md:p-6">
            <div className="flex items-start gap-3">
              <Icon icon={FLAG} />
              <div>
                <p className="font-medium">{failed.name} failed</p>
                <p className="font-mono text-[12px] text-black/55">one run · example data</p>
              </div>
            </div>
            <span className="font-mono text-[11px] uppercase tracking-[0.14em]">cause found</span>
          </div>
          <ol className="relative p-5 md:p-6">
            <span aria-hidden="true" className="absolute bottom-8 left-[29px] top-8 w-px bg-[#090909]/25 md:left-[33px]" />
            {entries.map((e) => (
              <li key={e.tag} className="relative flex gap-4 pb-5">
                <span aria-hidden="true" className={`relative mt-1.5 size-2.5 shrink-0 ${e.dot}`} />
                <div>
                  <p className="font-mono text-[11px] uppercase tracking-[0.14em]">{e.tag} <span className="text-black/45">· {e.when}</span></p>
                  <p className="mt-1 text-black/75">{e.text}</p>
                </div>
              </li>
            ))}
            <li className="relative flex gap-4">
              <span aria-hidden="true" className="relative mt-1.5 size-2.5 shrink-0 bg-[#090909]" />
              <div className="min-w-0 flex-1">
                <p className="font-mono text-[11px] uppercase tracking-[0.14em]">uncoil says <span className="text-black/45">· on a real failed run</span></p>
                <Crop box={PART.answer} alt="Ask AI's answer on a real failed run: the first thing to fail was lookup_order; start there." className="mt-3 bg-[#0b0d10]" />
              </div>
            </li>
          </ol>
        </div>
      </div>
    </Section>
  );
}

/** 12. Before and after: drag the line to swap the raw error for Uncoil's answer. */
function Slider() {
  const [x, setX] = useState(50);
  return (
    <Section>
      <div className="mx-auto grid w-full max-w-[1280px] items-center gap-12 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)]">
        <div>
          <Heading className="text-[clamp(2.6rem,4.4vw,4.5rem)]" dim="text-black/40" />
          <p className="mt-6 max-w-[34ch] text-lg leading-8 text-black/75">Drag the line. On the left, what your logs give you. On the right, what Uncoil tells you about the same kind of failure.</p>
          <div className="mt-8"><Button on="cream" /></div>
        </div>
        <div className="relative select-none border-2 border-[#090909] bg-[#0b0d10] shadow-[10px_10px_0_0_#f4d44d]" style={{ aspectRatio: `${PART.answer.w} / ${PART.answer.h}` }}>
          <Crop box={PART.answer} alt="Uncoil's answer: the first thing to fail was lookup_order; start there." className="absolute inset-0" />
          <div className="absolute inset-0 bg-[#0b0d10] p-6 font-mono text-[13px] leading-6 text-[#eceae3]/80 md:p-8" style={{ clipPath: `inset(0 ${100 - x}% 0 0)` }} aria-hidden="true">
            <p className="text-[#eceae3]/45">[agent] support-agent run started</p>
            <p className="text-[#eceae3]/45">[tool] get_customer ok 183ms</p>
            <p className="text-[#ff4d3d]">ValidationError: order_id &apos;ORD-73587&apos; was not found for customer cust_69x1t.</p>
            <p className="text-[#eceae3]/45">&nbsp;&nbsp;at lookup_order (agent/tools/lookup_order.ts:27)</p>
            <p className="text-[#eceae3]/45">[llm] gpt-4.1 846ms</p>
            <p className="text-[#eceae3]/45">[agent] reply sent</p>
          </div>
          <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 w-0.5 bg-[#f4d44d]" style={{ left: `${x}%` }}>
            <span className="absolute left-1/2 top-1/2 grid size-9 -translate-x-1/2 -translate-y-1/2 place-items-center border-2 border-[#090909] bg-[#f4d44d] font-mono text-[12px] text-[#090909]">&lt;&gt;</span>
          </span>
          <span className="absolute left-3 top-3 bg-[#eceae3] px-2 py-1 font-mono text-[10px] uppercase tracking-[0.14em] text-[#090909]">your logs</span>
          <span className="absolute right-3 top-3 bg-[#f4d44d] px-2 py-1 font-mono text-[10px] uppercase tracking-[0.14em] text-[#090909]">uncoil</span>
          <input type="range" min={0} max={100} value={x} onChange={(e) => setX(Number(e.target.value))} aria-label="Compare your logs with Uncoil's answer" className="absolute inset-0 size-full cursor-ew-resize opacity-0" />
        </div>
      </div>
    </Section>
  );
}

/** 13. A list that drives a live card: pick a line on the left and the real run on the right shows that part. */
function ListCard() {
  const { on, pick } = useTurns(3);
  const boxes = [PART.failed, PART.answer, PART.step];
  return (
    <Section>
      <div className="mx-auto w-full max-w-[1280px]">
        <Heading className="max-w-[16ch] text-[clamp(2.8rem,5vw,5rem)]" dim="text-black/40" />
        <p className="mt-6 max-w-[52ch] text-lg leading-8 text-black/75">{SENTENCE}</p>
        <div className="mt-14 grid items-center gap-10 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)]">
          <ol>
            {NOTES.map((n, i) => (
              <li key={n.key}>
                <button type="button" aria-pressed={on === i} onMouseEnter={() => pick(i)} onFocus={() => pick(i)} onClick={() => pick(i)} className={`block w-full border-l-2 py-4 pl-5 text-left transition-[opacity,border-color] duration-300 ${on === i ? "border-[#090909]" : "border-[#090909]/15 opacity-50"}`}>
                  <span className="flex items-center gap-3 font-medium"><Icon icon={n.icon} /> {n.title}</span>
                  <span className="mt-1 block text-black/70">{n.text}</span>
                </button>
              </li>
            ))}
            <li className="mt-6 pl-5"><Button on="cream" /></li>
          </ol>
          <div className="grid min-h-[360px] place-items-center border-2 border-[#090909] bg-[#090909] p-6 shadow-[10px_10px_0_0_#f4d44d] md:p-10" style={BACK}>
            <motion.div key={on} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, ease: EASE }} className="w-full">
              <Crop box={boxes[on]} alt={NOTES[on].text} className="w-full bg-[#0b0d10]" />
            </motion.div>
          </div>
        </div>
      </div>
    </Section>
  );
}

export function BrokeLayouts({ v }: { v: number }) {
  if (v === 2) return <Backwards />;
  if (v === 3) return <Question />;
  if (v === 4) return <PictureFirst />;
  if (v === 5) return <Zoom />;
  if (v === 6) return <PictureFirstPlus />;
  if (v === 7) return <Conversation />;
  if (v === 8) return <Board />;
  if (v === 9) return <Sheet />;
  if (v === 10) return <RunningOrder />;
  if (v === 11) return <Incident />;
  if (v === 12) return <Slider />;
  if (v === 13) return <ListCard />;
  return <Callouts />;
}
