"use client";

import { Fragment, useEffect, useState, type FocusEvent } from "react";
import Image from "next/image";
import Link from "next/link";
import { motion } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { GRAIN } from "../paper";
import { primary } from "../ui";
import { useCalm } from "../use-calm";
import { Corners, EASE } from "./broke-simple";
import { Sprite, type ArtName } from "./stack-art";

// Take 5 · One run, read by where it came from. A big night panel holds the heading; the real step
// tree of a run hangs out of its bottom edge on a yellow shadow. Callouts written onto the empty
// right half of the trace name the tools behind each kind of step. They take turns: the active one
// draws its leader line onto its rows, the yellow frames slide there and the rest of the run dims.

/**
 * The same failed run in each of the trace's three views, captured from the live demo at four
 * times the screen's own size, so its text stays sharp at the bigger size. All three share one
 * frame, so switching views never changes the picture's size.
 */
const VIEWS = {
  tree: { label: "Tree", src: "/images/product-screens/trace-tree-4x.webp", alt: "The step tree of an order-status run in Uncoil: the agent run, two model calls, two tool calls and the step that failed." },
  timeline: { label: "Timeline", src: "/images/product-screens/trace-timeline-4x.webp", alt: "The same run as a timeline: each step as a bar on a time axis, the failed lookup_order step taking 4 of its 5.4 seconds." },
  graph: { label: "Graph", src: "/images/product-screens/trace-graph-4x.webp", alt: "The same run as a flow: order-status calls lookup_order, which fails in red, and get_customer, then two model calls follow in order." },
} as const;
type View = keyof typeof VIEWS;
/** The Tree, Timeline and Graph tabs on the picture, in half-size pixels, made clickable. */
const TABS: readonly { view: View; x: number; w: number }[] = [
  { view: "tree", x: 18, w: 86 },
  { view: "timeline", x: 104, w: 120 },
  { view: "graph", x: 224, w: 104 },
];
const TAB_Y = 14;
const TAB_H = 50;
/** Every box below is in half-size pixels of the picture: 1262 by 690. */
const W = 1262;
const H = 690;
/** The trace's toolbar and context-growth band. The dim stops under it, so its yellow stays clean. */
const HEAD = 218;

type Box = { x: number; y: number; w: number; h: number };
const row = (top: number, bottom: number): Box => ({ x: 6, y: top, w: 562, h: bottom - top });
const RUN = row(226, 310);
const MINI = row(318, 404);
const CUSTOMER = row(408, 494);
const LOOKUP = row(496, 592);
const BIG = row(594, 686);
const TREE = row(226, 686);

/** Where the callouts start, and the spine their leader lines bend on. */
const CALLOUT_X = 648;
const SPINE_X = 606;
const EDGE_X = RUN.x + RUN.w;

type Tool = { label: string; href: string };
type Callout = { art: ArtName; title: string; tools: readonly Tool[]; rows: readonly Box[]; top: number };

const CALLOUTS: readonly Callout[] = [
  {
    art: "agent",
    title: "The run",
    tools: [
      { label: "LangChain", href: "/integrations/langchain" },
      { label: "LangGraph", href: "/integrations/langgraph" },
      { label: "Vercel AI SDK", href: "/integrations/vercel-ai-sdk" },
      { label: "OpenAI Agents SDK", href: "/integrations/openai-agents-sdk" },
      { label: "CrewAI", href: "/integrations/crewai" },
      { label: "LlamaIndex", href: "/integrations/llamaindex" },
      { label: "Mastra", href: "/integrations/mastra" },
      { label: "Pydantic AI", href: "/integrations/pydantic-ai" },
      { label: "AutoGen", href: "/integrations/autogen" },
      { label: "DSPy", href: "/integrations/dspy" },
    ],
    rows: [RUN],
    top: 230,
  },
  {
    art: "model",
    title: "Model calls",
    tools: [
      { label: "OpenAI", href: "/integrations/openai" },
      { label: "Anthropic", href: "/integrations/anthropic" },
      { label: "Google Gemini", href: "/integrations/google-gemini" },
      { label: "AWS Bedrock", href: "/integrations/aws-bedrock" },
      { label: "Mistral", href: "/integrations/mistral" },
      { label: "LiteLLM", href: "/integrations/litellm" },
      { label: "Azure OpenAI", href: "/integrations/azure-openai" },
      { label: "Groq", href: "/integrations/groq" },
      { label: "Ollama", href: "/integrations/ollama" },
      { label: "OpenRouter", href: "/integrations/openrouter" },
      { label: "DeepSeek", href: "/integrations/deepseek" },
    ],
    rows: [MINI, BIG],
    top: 336,
  },
  {
    art: "wrench",
    title: "Tool calls",
    tools: [
      { label: "Python SDK", href: "/docs/python" },
      { label: "TypeScript SDK", href: "/docs/typescript" },
      { label: "Next.js", href: "/integrations/nextjs" },
    ],
    rows: [CUSTOMER, LOOKUP],
    top: 452,
  },
  {
    art: "spans",
    title: "Your own spans",
    tools: [
      { label: "OpenTelemetry", href: "/integrations/opentelemetry" },
      { label: "HTTP API", href: "/docs/api" },
    ],
    rows: [TREE],
    top: 556,
  },
];

const mid = (b: Box) => b.y + b.h / 2;
/** Where a callout's line leaves it: level with the middle of its title. */
const lead = (c: Callout) => c.top + 15;

/** The leader line: out of the callout, down the spine, and into the right edge of each row. */
function leaderPath(c: Callout) {
  const y = lead(c);
  if (c.rows[0] === TREE) return `M${CALLOUT_X - 10} ${y} H${EDGE_X}`;
  return c.rows.map((r, i) => (i === 0 ? `M${CALLOUT_X - 10} ${y} H${SPINE_X} V${mid(r)} H${EDGE_X}` : `M${SPINE_X} ${y} V${mid(r)} H${EDGE_X}`)).join(" ");
}

/** The two frames. A callout with one row folds the second frame to nothing on the first. */
function frames(c: Callout): [Box, Box] {
  const a = c.rows[0];
  return [a, c.rows[1] ?? { x: a.x + a.w, y: a.y, w: 0, h: a.h }];
}

const hole = (b: Box) => `M${b.x} ${b.y} V${b.y + b.h} H${b.x + b.w} V${b.y} Z`;

/** The panel's own texture: faint bars stepping down and right, like spans in a waterfall. */
const WATERFALL = {
  backgroundImage: `url("data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='132' height='48'><g fill='%23eceae3'><rect x='0' y='0' width='46' height='2' opacity='0.1'/><rect x='18' y='12' width='58' height='2' opacity='0.07'/><rect x='44' y='24' width='30' height='2' opacity='0.1'/><rect x='70' y='36' width='50' height='2' opacity='0.06'/></g></svg>")`,
} as const;

/** A light strip's own surface: very fine diagonal lines over a touch of grain, never flat cream. */
const SHADE_FINE = {
  backgroundImage: `repeating-linear-gradient(135deg, rgba(9,9,9,0.035) 0 1px, transparent 1px 5px), ${GRAIN.backgroundImage}`,
} as const;

function Tools({ c, className = "" }: { c: Callout; className?: string }) {
  const link =
    "whitespace-nowrap underline decoration-[#eceae3]/30 decoration-1 underline-offset-[5px] transition-colors duration-200 hover:decoration-[#f4d44d] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#eceae3]";
  return (
    <p className={`mt-1.5 text-[15px] leading-7 text-[#eceae3]/90 md:text-base md:leading-[1.6] ${className}`}>
      {c.tools.map((t, k) => (
        <Fragment key={t.label}>
          <Link href={t.href} className={link}>{t.label}</Link>
          {k < c.tools.length - 1 && <span aria-hidden="true" className="text-[#eceae3]/35">{" / "}</span>}
        </Fragment>
      ))}
    </p>
  );
}

function Title({ c, on, onPick }: { c: Callout; on: boolean; onPick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onPick}
      className="flex items-center gap-3 text-left text-base font-medium leading-7 sm:text-lg text-[#eceae3] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f4d44d] md:text-xl"
    >
      <Sprite name={c.art} tone="night" className="size-7" />
      {c.title}
    </button>
  );
}

export function StackV5() {
  const calm = useCalm();
  const [on, setOn] = useState(0);
  const [held, setHeld] = useState(false);
  const [view, setView] = useState<View>("tree");
  const tree = view === "tree";

  useEffect(() => {
    if (held || calm || !tree) return;
    const t = setInterval(() => setOn((i) => (i + 1) % CALLOUTS.length), 3000);
    return () => clearInterval(t);
  }, [held, calm, tree]);

  const pick = (i: number) => {
    setOn(i);
    setHeld(true);
  };
  const hold = (i: number) => ({ onMouseEnter: () => pick(i), onFocus: () => pick(i) });
  const release = {
    onMouseLeave: () => setHeld(false),
    onBlur: (e: FocusEvent<HTMLElement>) => {
      if (!e.currentTarget.contains(e.relatedTarget)) setHeld(false);
    },
  };

  const active = CALLOUTS[on];
  const [a, b] = frames(active);
  const move = { duration: calm ? 0 : 0.5, ease: EASE };
  const dim = `M0 ${HEAD} H${W} V${H} H0 Z ${hole(a)} ${hole(b)}`;

  return (
    <section id="works-with" className="relative px-5 pb-12 pt-12 md:px-10 md:pb-16 md:pt-16" aria-labelledby="stack-v5-title">
      {/* On wide screens the dark right side of the cost section above runs on down into this
          block, and the block runs out to the right edge of the screen: one dark path from the
          2 a.m. story to here. The connector's left edge matches the cost section's answer column. */}
      <span
        aria-hidden="true"
        className="absolute right-0 top-0 hidden h-12 bg-[#090909] md:h-16 lg:block"
        style={{ left: "calc((100% - min(1280px, 100% - 80px)) / 2 + (min(1280px, 100% - 80px) - 48px) / 3 + 48px)" }}
      />
      <div className="relative mx-auto flow-root w-full max-w-[1360px] bg-[#090909] px-5 pt-10 text-[#eceae3] md:px-16 md:pt-14">
        <span aria-hidden="true" className="absolute inset-y-0 left-full hidden w-[50vw] bg-[#090909] lg:block" style={WATERFALL} />
        <span aria-hidden="true" className="absolute inset-0" style={WATERFALL} />
        <Corners />

        <div className="relative grid gap-8 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-12">
          <h2 id="stack-v5-title" className="font-pixel text-[clamp(2.4rem,4.2vw,4.25rem)] leading-[0.9] tracking-[-0.07em] text-balance">
            Works with your stack.
            <span className="mt-1 block text-[#eceae3]/40">Every step has a way&nbsp;in.</span>
          </h2>
          {/* The sentence starts level with the heading's first line and the button ends on its last. */}
          <div className="flex flex-col justify-between gap-8 lg:pb-2 lg:pt-3">
            <p className="max-w-[40ch] text-pretty text-lg leading-8 text-[#eceae3]/85">
              This is one real run in Uncoil. Each kind of step comes in from something you already use: your agent framework, your model provider, our SDK or OpenTelemetry.
            </p>
            <Link href="/integrations" className={`${primary("ink")} self-start`}>
              See all integrations <ArrowRight aria-hidden="true" className="size-4" />
            </Link>
          </div>
        </div>

        {/* Below the widest layout the callouts sit as a list above the trace. */}
        {/* On a phone the titles sit two by two and only the active one's tools show under them. */}
        <div className="relative mt-8 md:mt-10 xl:hidden" {...release}>
          <ul className={`grid grid-cols-2 gap-x-5 gap-y-3 sm:gap-x-10 sm:gap-y-5 ${calm ? "max-sm:grid-cols-1" : ""}`}>
            {CALLOUTS.map((c, i) => (
              <li
                key={c.title}
                {...hold(i)}
                className={`border-t-2 pt-3 transition-[opacity,border-color] duration-300 motion-reduce:transition-none sm:pt-4 ${on === i ? "border-[#f4d44d]" : `border-[#eceae3]/15 ${calm ? "" : "opacity-60"}`}`}
              >
                <Title c={c} on={on === i} onPick={() => pick(i)} />
                <Tools c={c} className={calm ? "" : "max-sm:hidden"} />
              </li>
            ))}
          </ul>
          {!calm && <Tools c={active} className="mt-4 sm:hidden" />}
        </div>

        <motion.figure
          initial={calm ? false : { opacity: 0, y: 24 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: "-80px" }}
          transition={{ duration: 0.7, ease: EASE, delay: 0.1 }}
          className="relative mx-auto -mb-16 mt-8 max-w-[880px] shadow-[10px_10px_0_0_#f4d44d] md:-mb-20 md:mt-10 xl:mt-8"
          {...release}
        >
          {/* On narrow screens only the tree's half of the picture shows, so its rows stay readable. */}
          <div className="relative aspect-[600/690] overflow-hidden bg-[#0d0f13] lg:aspect-[1262/690]">
            <div className="absolute inset-y-0 left-0 w-[210.33%] lg:w-full">
              {/* All three views are loaded and laid on top of each other; the picked one shows. */}
              <div className="grid">
                {(Object.keys(VIEWS) as View[]).map((v) => (
                  <Image
                    key={v}
                    src={VIEWS[v].src}
                    alt={VIEWS[v].alt}
                    aria-hidden={v !== view}
                    width={W * 2}
                    height={H * 2}
                    unoptimized
                    className={`block h-auto w-full [grid-area:1/1] ${v === view ? "" : "invisible"}`}
                  />
                ))}
              </div>

              {/* The view tabs on the picture work: click Timeline or Graph to see the run that way. */}
              <div role="group" aria-label="Trace view" className="absolute inset-0">
                {TABS.map((t) => (
                  <button
                    key={t.view}
                    type="button"
                    aria-pressed={view === t.view}
                    aria-label={`Show the ${VIEWS[t.view].label} view`}
                    onClick={() => setView(t.view)}
                    className="absolute cursor-pointer rounded-[3px] outline-offset-2 hover:bg-[#eceae3]/10 focus-visible:outline-2 focus-visible:outline-[#f4d44d]"
                    style={{ left: `${(t.x / W) * 100}%`, top: `${(TAB_Y / H) * 100}%`, width: `${(t.w / W) * 100}%`, height: `${(TAB_H / H) * 100}%` }}
                  />
                ))}
              </div>

              <svg aria-hidden="true" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className={`pointer-events-none absolute inset-0 size-full ${tree ? "" : "hidden"}`}>
                <motion.path initial={false} animate={{ d: dim }} transition={move} fill="rgba(9,9,9,0.6)" fillRule="evenodd" />
                {[a, b].map((f, k) => (
                  <motion.rect
                    key={k}
                    initial={false}
                    animate={{ x: f.x, y: f.y, width: f.w, height: f.h, opacity: f.w > 0 ? 1 : 0 }}
                    transition={move}
                    fill="none"
                    stroke="#f4d44d"
                    strokeWidth={2}
                    vectorEffect="non-scaling-stroke"
                  />
                ))}
                {CALLOUTS.map((c, i) =>
                  on === i ? (
                    <g key={`${c.title}-${on}`} className="hidden xl:inline">
                      <motion.path
                        d={leaderPath(c)}
                        initial={calm ? false : { pathLength: 0 }}
                        animate={{ pathLength: 1 }}
                        transition={{ duration: 0.5, ease: EASE }}
                        fill="none"
                        stroke="#f4d44d"
                        strokeWidth={2}
                        vectorEffect="non-scaling-stroke"
                      />
                      {c.rows.map((r) => (
                        <motion.rect
                          key={r.y}
                          initial={calm ? false : { opacity: 0 }}
                          animate={{ opacity: 1 }}
                          transition={{ duration: 0.2, delay: calm ? 0 : 0.4 }}
                          x={EDGE_X - 5}
                          y={(c.rows[0] === TREE ? lead(c) : mid(r)) - 5}
                          width={10}
                          height={10}
                          fill="#f4d44d"
                        />
                      ))}
                    </g>
                  ) : null,
                )}
              </svg>

              {/* The callouts, written onto the empty right half of the trace. */}
              <ul className={`pointer-events-none absolute inset-0 hidden [&_li]:pointer-events-auto [&_button]:!text-[15px] [&_button]:!leading-6 [&_p]:!text-[12px] [&_p]:!leading-5 ${tree ? "xl:block" : ""}`}>
                {CALLOUTS.map((c, i) => (
                  <li
                    key={c.title}
                    {...hold(i)}
                    className={`absolute right-[3%] transition-opacity duration-300 motion-reduce:transition-none ${on === i || calm ? "" : "opacity-70"}`}
                    style={{ left: `${(CALLOUT_X / W) * 100}%`, top: `${(c.top / H) * 100}%` }}
                  >
                    <Title c={c} on={on === i} onPick={() => pick(i)} />
                    <Tools c={c} />
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </motion.figure>
      </div>

      <p className="mx-auto mt-24 flex w-full max-w-[1280px] items-start gap-3 border border-[#090909]/15 bg-[#eceae3] px-5 py-4 text-[15px] leading-6 text-black/75 md:mt-28" style={SHADE_FINE}>
        <Sprite name="bell" className="mt-px size-5" />
        <span>
          Alert rules for failed runs, cost, slow runs or silence notify you by email, Slack or webhook.{" "}
          <Link href="/docs/alerts" className="text-black underline decoration-black/30 underline-offset-[3px] hover:decoration-black focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909]">
            How alerts work
          </Link>
        </span>
      </p>
    </section>
  );
}
