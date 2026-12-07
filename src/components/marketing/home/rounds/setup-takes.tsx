"use client";

import { useEffect, useState, type ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { motion } from "framer-motion";
import { Check } from "lucide-react";
import { CopyPromptButton } from "../copy-prompt";
import { Eyebrow } from "../eyebrow";
import { BY_HAND, promptFor } from "../prompt";
import { promptLines } from "../story";
import { useCalm } from "../use-calm";
import { AFTER_EYEBROW, AFTER_HEADLINE, BODY, DUR, EASE, H2, LABEL, SECTION, WRAP, primary, secondary } from "../ui";

// Five takes on one homepage section: how Uncoil gets into a project and what shows up after.
// Every step is one of the setup prompt's real steps; every picture is a real product screen.

const TS = BY_HAND[0];

/** What the setup prompt asks the coding agent to do, in the words a visitor would use. */
const AGENT_DOES = ["Installs the SDK", "Opens sign-in in your browser", "Adds init() at startup", "Sends one test trace"] as const;

const TREE_ALT = "The first trace in Uncoil: an order-status run with its five steps, two model calls with their cost and tokens, and lookup_order in red with a ValidationError.";
const LIST_ALT = "The tracing page in Uncoil: trace count, error rate, latency, cost and tokens on top, traces over time and grouped errors below.";

function Shell({ id, eyebrow, n, title, lead, children }: { id: string; eyebrow: string; n: string; title: ReactNode; lead: ReactNode; children: ReactNode }) {
  return (
    <section className={`bg-[#eceae3] text-[#090909] ${SECTION}`} aria-labelledby={id}>
      <div className={WRAP}>
        <Eyebrow n={n} on="cream">{eyebrow}</Eyebrow>
        <div className={`${AFTER_EYEBROW} flex flex-col justify-between gap-6 md:flex-row md:items-end`}>
          <h2 id={id} className={`max-w-[14ch] ${H2}`}>{title}</h2>
          <p className={`max-w-sm text-black/75 ${BODY}`}>{lead}</p>
        </div>
        <div className={AFTER_HEADLINE}>{children}</div>
      </div>
    </section>
  );
}

/** A black product panel with a title bar, the one frame every take uses. */
function Panel({ title, tag, children, shadow = false, className = "" }: { title: string; tag?: string; children: ReactNode; shadow?: boolean; className?: string }) {
  return (
    <div className={`min-w-0 border-2 border-[#090909] bg-[#090909] text-[#eceae3] ${shadow ? "shadow-[10px_10px_0_0_#090909]" : ""} ${className}`}>
      <p className={`flex items-center gap-3 border-b border-[#eceae3]/20 px-4 py-3 ${LABEL}`}>
        <span>{title}</span>
        {tag && <span className="ml-auto text-[#eceae3]/55">{tag}</span>}
      </p>
      {children}
    </div>
  );
}

function PromptText({ max }: { max?: number }) {
  const lines = promptLines(promptFor("Claude Code"));
  return (
    <div className="p-5 font-mono text-[12px] leading-6 text-[#eceae3]/85">
      {lines.slice(0, max).map(({ num, text }, i) =>
        num ? (
          <p key={i} className="grid grid-cols-[1.5rem_minmax(0,1fr)]"><span className="text-[#eceae3]/50">{num}.</span><span>{text}</span></p>
        ) : text ? <p key={i}>{text}</p> : <span key={i} className="block h-3" aria-hidden="true" />,
      )}
    </div>
  );
}

function Code({ text, plus }: { text: string; plus?: boolean }) {
  return (
    <pre className="overflow-x-auto p-5 font-mono text-[12px] leading-6"><code>{text.split("\n").map((l, i) => (
      <span key={i} className={`block ${plus && l.trim() && !l.trim().startsWith("//") ? "-mx-5 border-l-4 border-[#f4d44d] bg-[#eceae3]/[0.07] px-4" : ""}`}>{l || " "}</span>
    ))}</code></pre>
  );
}

/** Ticks the agent's steps on one by one when the section scrolls in; all ticked under reduced motion. */
function useTicks(count: number, every = 900) {
  const calm = useCalm();
  const [n, setN] = useState(0);
  const [go, setGo] = useState(false);
  useEffect(() => {
    if (!go || calm) return;
    if (n >= count) return;
    const t = setTimeout(() => setN((v) => v + 1), n === 0 ? 400 : every);
    return () => clearTimeout(t);
  }, [go, n, count, every, calm]);
  return { shown: calm ? count : n, start: () => setGo(true) };
}

/* 1 · Three moves: paste, the agent works, the trace arrives. */
export function SetupThreeMoves() {
  const { shown, start } = useTicks(AGENT_DOES.length);
  const col = (k: string, name: string, body: ReactNode) => (
    <div className="flex min-w-0 flex-col">
      <p className={`mb-3 flex items-baseline gap-3 ${LABEL}`}><span className="font-pixel text-[2rem] normal-case leading-none tracking-[-0.05em]">{k}</span>{name}</p>
      {body}
    </div>
  );
  return (
    <Shell id="setup-1" n="1" eyebrow="Setup · three moves" title="From paste to first trace." lead="You paste one prompt. Your coding agent does the setup. The first run shows up in Uncoil.">
      <motion.div className="grid gap-6 lg:grid-cols-3" onViewportEnter={start} viewport={{ once: true, margin: "-120px" }}>
        {col("1", "You paste", (
          <Panel title="Setup prompt" className="flex flex-1 flex-col">
            <PromptText max={4} />
            <div className="mt-auto p-5 pt-0"><CopyPromptButton className={`${primary("ink")} w-full`} agent="Claude Code" /></div>
          </Panel>
        ))}
        {col("2", "Your agent runs it", (
          <Panel title="Claude Code" tag="Example" className="flex-1">
            <ul className="p-5 font-mono text-[13px] leading-7">
              {AGENT_DOES.map((s, i) => (
                <li key={s} className={`flex items-center gap-3 transition-opacity duration-300 ${i < shown ? "opacity-100" : "opacity-30"}`}>
                  <span className={`grid size-5 place-items-center border ${i < shown ? "border-[#eceae3] bg-[#eceae3] text-black" : "border-[#eceae3]/40"}`}>{i < shown && <Check className="size-3.5" aria-hidden="true" />}</span>
                  {s}
                </li>
              ))}
            </ul>
            <p className="border-t border-[#eceae3]/15 px-5 py-4 text-[14px] leading-6 text-[#eceae3]/70">You only sign in when the browser opens. No account? Make one there.</p>
          </Panel>
        ))}
        {col("3", "It shows up", (
          <Panel title="Your first trace" className="flex-1">
            <motion.div initial={{ opacity: 0.25 }} animate={{ opacity: shown >= AGENT_DOES.length ? 1 : 0.25 }} transition={{ duration: DUR.base, ease: EASE }}>
              <Image src="/images/product-screens/trace-tree-2.webp" alt={TREE_ALT} width={1263} height={691} sizes="(min-width: 1024px) 420px, 100vw" className="block h-auto w-full" />
            </motion.div>
          </Panel>
        ))}
      </motion.div>
    </Shell>
  );
}

/* 2 · Your way: the prompt or two lines by hand, side by side, and where either one lands. */
export function SetupYourWay() {
  return (
    <Shell id="setup-2" n="2" eyebrow="Setup · your way" title="Let your agent do it, or do it yourself." lead="Both routes end the same way: your next run is in Uncoil, step by step.">
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="flex flex-col">
          <h3 className="font-pixel text-[clamp(1.6rem,2.4vw,2.25rem)] leading-none tracking-[-0.05em]">Paste one prompt</h3>
          <p className="mt-2 text-[15px] leading-6 text-black/70">Claude Code, Cursor or Codex. It installs, signs you in and sends a test trace.</p>
          <Panel title="Setup prompt" className="mt-5 flex flex-1 flex-col">
            <PromptText max={6} />
            <div className="mt-auto p-5 pt-0"><CopyPromptButton className={`${primary("ink")} w-full`} agent="Claude Code" /></div>
          </Panel>
        </div>
        <div className="flex flex-col">
          <h3 className="font-pixel text-[clamp(1.6rem,2.4vw,2.25rem)] leading-none tracking-[-0.05em]">Or add two lines</h3>
          <p className="mt-2 text-[15px] leading-6 text-black/70">Install, sign in once, call init() at startup. OpenAI and Anthropic calls are traced.</p>
          <Panel title="Terminal, then your app" tag="TypeScript" className="mt-5 flex-1">
            <Code text={TS.shell.split("\n").map((l) => `$ ${l}`).join("\n")} />
            <div className="border-t border-[#eceae3]/15"><Code text={TS.code} /></div>
            <p className="border-t border-[#eceae3]/15 px-5 py-4 text-[14px] text-[#eceae3]/65">Python: pip install uncoil-sdk, then uncoil.init()</p>
          </Panel>
        </div>
      </div>
      <div className="mt-10 grid items-center gap-6 border-t-2 border-black pt-8 lg:grid-cols-[16rem_1fr]">
        <p className="font-pixel text-[clamp(1.6rem,2.4vw,2.25rem)] leading-none tracking-[-0.05em]">Either way, it lands here.</p>
        <div className="relative h-56 overflow-hidden border-2 border-black bg-black">
          <Image src="/images/product-screens/tracing-2.webp" alt={LIST_ALT} fill sizes="(min-width: 1280px) 980px, 100vw" className="object-cover object-top" />
        </div>
      </div>
    </Shell>
  );
}

/* 3 · Watch it: one agent session plays out, then the trace it sent slides in over it. */
const SESSION = [
  { who: "you", text: "Set up Uncoil tracing in this project." },
  { who: "agent", text: "npm install @uncoil.dev/sdk" },
  { who: "agent", text: "npx @uncoil.dev/sdk login   (opens your browser)" },
  { who: "agent", text: "Added init() at startup" },
  { who: "agent", text: "npx @uncoil.dev/sdk doctor   sent 1 test trace" },
  { who: "agent", text: "Done. Your trace is in Uncoil under Tracing." },
] as const;

export function SetupWatchIt() {
  const { shown, start } = useTicks(SESSION.length, 750);
  const done = shown >= SESSION.length;
  return (
    <Shell id="setup-3" n="3" eyebrow="Setup · watch it" title="Paste it. Watch the first run arrive." lead="This is what the setup looks like in a coding agent. You do one thing: sign in when the browser opens.">
      <motion.div className="relative pb-24 lg:pb-0" onViewportEnter={start} viewport={{ once: true, margin: "-120px" }}>
        <Panel title="Coding agent" tag="Example session" className="lg:w-[62%]">
          <div className="min-h-[22rem] p-6 font-mono text-[14px] leading-8">
            {SESSION.map((l, i) => (
              <p key={i} className={`transition-opacity duration-300 ${i < shown ? "opacity-100" : "opacity-0"} ${l.who === "you" ? "text-[#eceae3]" : "text-[#eceae3]/70"}`}>
                <span className="mr-3 select-none text-[#eceae3]/40">{l.who === "you" ? ">" : "·"}</span>{l.text}
              </p>
            ))}
            {!done && <span aria-hidden="true" className="inline-block h-5 w-2.5 animate-pulse bg-[#eceae3]/70 align-middle" />}
          </div>
        </Panel>
        <motion.div className="absolute bottom-0 right-0 w-[78%] lg:top-16 lg:bottom-auto lg:w-[48%]" initial={false} animate={{ opacity: done ? 1 : 0, y: done ? 0 : 40 }} transition={{ duration: DUR.slow, ease: EASE }}>
          <Panel title="Uncoil · your first trace" shadow>
            <Image src="/images/product-screens/trace-tree-2.webp" alt={TREE_ALT} width={1263} height={691} sizes="(min-width: 1024px) 600px, 80vw" className="block h-auto w-full" />
          </Panel>
        </motion.div>
      </motion.div>
      <div className="mt-10 flex flex-wrap gap-4 lg:mt-16">
        <CopyPromptButton className={primary("cream")} agent="Claude Code" />
        <Link href="/docs" className={secondary("cream")}>Read the setup docs</Link>
      </div>
    </Shell>
  );
}

/* 4 · The diff: the whole change to your code, next to what it records. */
export function SetupTheDiff() {
  return (
    <Shell id="setup-4" n="4" eyebrow="Setup · the whole change" title="Two lines in your code." lead="That is the whole change. No wrapping every client, no rewrite. Your agent can add them for you.">
      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
        <div className="flex flex-col gap-5">
          <Panel title="Your app's entry file" tag="TypeScript">
            <pre className="overflow-x-auto p-5 font-mono text-[13px] leading-7"><code>
              <span className="-mx-5 block border-l-4 border-[#f4d44d] bg-[#eceae3]/[0.07] px-4">+ import {"{ init }"} from &quot;@uncoil.dev/sdk&quot;;</span>
              <span className="block text-[#eceae3]/45">  import OpenAI from &quot;openai&quot;;</span>
              <span className="block"> </span>
              <span className="-mx-5 block border-l-4 border-[#f4d44d] bg-[#eceae3]/[0.07] px-4">+ init();</span>
              <span className="block text-[#eceae3]/45">  const client = new OpenAI();</span>
            </code></pre>
          </Panel>
          <Panel title="Python" tag="Same idea">
            <Code text={"import uncoil\nuncoil.init()"} />
          </Panel>
          <div className="flex flex-wrap items-center gap-4">
            <CopyPromptButton className={primary("cream")} agent="Claude Code" label="Or copy the setup prompt" />
          </div>
        </div>
        <figure>
          <Panel title="What those two lines record" tag="Example data">
            <Image src="/images/product-screens/trace-tree-2.webp" alt={TREE_ALT} width={1263} height={691} sizes="(min-width: 1024px) 700px, 100vw" className="block h-auto w-full" />
          </Panel>
          <figcaption className="mt-4 grid gap-2 text-[15px] leading-6 text-black/75 sm:grid-cols-3">
            <span><b className="font-medium text-black">Every model call</b>, with tokens and cost.</span>
            <span><b className="font-medium text-black">Every tool call</b>, with its time.</span>
            <span><b className="font-medium text-black">The step that failed</b>, in red.</span>
          </figcaption>
        </figure>
      </div>
    </Shell>
  );
}

/* 5 · The ruler: setup as one line from paste to first trace, a marker walks it once. */
const MARKS = [
  { at: "Paste", line: "Copy the prompt into Claude Code, Cursor or Codex." },
  { at: "Sign in", line: "The browser opens. Sign in, or make an account there." },
  { at: "init()", line: "Your agent adds one call at the start of your app." },
  { at: "First trace", line: "A test trace is sent. Open Tracing and it is there." },
] as const;

export function SetupRuler() {
  const { shown, start } = useTicks(MARKS.length, 1100);
  const pct = shown === 0 ? 0 : ((shown - 1) / (MARKS.length - 1)) * 100;
  return (
    <Shell id="setup-5" n="5" eyebrow="Setup · start to finish" title="About five minutes, start to finish." lead="Four stops, and you only do the first two. Your coding agent does the rest.">
      <motion.div onViewportEnter={start} viewport={{ once: true, margin: "-120px" }}>
        <div className="relative">
          <div aria-hidden="true" className="absolute left-0 right-0 top-[11px] h-0.5 bg-black/15" />
          <motion.div aria-hidden="true" className="absolute left-0 top-[11px] h-0.5 bg-black" initial={false} animate={{ width: `${pct * 0.75}%` }} transition={{ duration: DUR.slow, ease: EASE }} />
          <ol className="relative grid gap-8 sm:grid-cols-4">
            {MARKS.map((m, i) => (
              <li key={m.at} className={`transition-opacity duration-500 ${i < shown ? "opacity-100" : "opacity-35"}`}>
                <span aria-hidden="true" className={`block size-6 border-2 border-black ${i < shown ? "bg-black" : "bg-[#eceae3]"}`} />
                <p className="mt-5 font-pixel text-[clamp(1.6rem,2.6vw,2.5rem)] leading-none tracking-[-0.05em]">{m.at}</p>
                <p className="mt-3 max-w-[16rem] text-[15px] leading-6 text-black/75">{m.line}</p>
              </li>
            ))}
          </ol>
        </div>
        <div className="mt-12 grid items-start gap-8 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
          <Panel title="Setup prompt">
            <PromptText max={6} />
            <div className="p-5 pt-0"><CopyPromptButton className={`${primary("ink")} w-full`} agent="Claude Code" /></div>
          </Panel>
          <Panel title="Tracing · where it shows up" tag="Example data">
            <Image src="/images/product-screens/tracing-2.webp" alt={LIST_ALT} width={2000} height={985} sizes="(min-width: 1024px) 700px, 100vw" className="block h-auto w-full" />
          </Panel>
        </div>
      </motion.div>
    </Shell>
  );
}

export const SETUP_TAKES = [SetupThreeMoves, SetupYourWay, SetupWatchIt, SetupTheDiff, SetupRuler] as const;
