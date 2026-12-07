"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import Image from "next/image";
import { motion, useInView, useMotionValue, useScroll, useTransform } from "framer-motion";
import { CopyPromptButton } from "../copy-prompt";
import { DissolveCanvas, textPoints } from "../dissolve-canvas";
import { segment } from "../math";
import { useCalm } from "../use-calm";
import { BODY, DUR, EASE, H2, LABEL, WRAP, secondary } from "../ui";

// Five bold takes on the homepage setup section. Each one is built around one moving idea; the
// commands are the real setup commands, and every picture is a real product screen from the demo.

const TREE_ALT = "The first trace in Uncoil: an order-status run with its five steps, two model calls with their cost and tokens, and lookup_order in red with a ValidationError.";
const LIST_ALT = "The tracing page in Uncoil: trace count, error rate, latency, cost and tokens on top, traces over time and grouped errors below.";

/** One section on the shared paper ground; the ground itself comes from PaperGround around it. */
function Paper({ id, children }: { id: string; children: ReactNode }) {
  return (
    <section className="relative px-5 py-20 text-[#090909] md:px-10 md:py-28" aria-labelledby={id}>
      <div className={`relative ${WRAP}`}>{children}</div>
    </section>
  );
}

function Tree({ sizes = "(min-width: 1024px) 640px, 100vw" }: { sizes?: string }) {
  return <Image src="/images/product-screens/trace-tree-2.webp" alt={TREE_ALT} width={1263} height={691} sizes={sizes} className="block h-auto w-full" />;
}

function Bar({ title, tag }: { title: string; tag?: string }) {
  return (
    <p className={`flex items-center gap-3 border-b border-[#eceae3]/20 px-4 py-3 text-[#eceae3] ${LABEL}`}>
      <span>{title}</span>
      {tag && <span className="ml-auto text-[#eceae3]/55">{tag}</span>}
    </p>
  );
}

/** Runs once the element scrolls into view; under reduced motion it reports the end state at once. */
function useStart(margin = "-160px") {
  const ref = useRef<HTMLDivElement>(null);
  const seen = useInView(ref, { once: true, margin: margin as `${number}px` });
  return { ref, go: seen };
}

/* ── 1 · "Paste." dissolves into "Traced." as you scroll; the trace fills in under it. ───────── */
const W1 = 1000;
const H1 = 190;
const build1 = (family: string) => ({ from: textPoints("Paste.", W1, H1, family, 170), to: textPoints("Traced.", W1, H1, family, 170) });

export function SetupDissolve() {
  const calm = useCalm();
  const ref = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start 0.8", "center 0.4"] });
  const p = useTransform(scrollYProgress, (v) => segment(v, 0.15, 0.85));
  const done = useMotionValue(1);
  const reveal = useTransform(p, (v) => `inset(0 0 ${Math.round((1 - v) * 100)}% 0)`);

  return (
    <Paper id="bold-1">
      <div ref={ref}>
        <p className={`text-black/60 ${LABEL}`}>Setup · one prompt</p>
        <h2 id="bold-1" className="sr-only">Paste one prompt, and your app is traced.</h2>
        <div className="mt-6">
          <DissolveCanvas width={W1} height={H1} build={build1} progress={calm ? done : p} label="Paste, then traced." />
        </div>
        <div className="mt-10 grid items-start gap-10 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
          <div>
            <p className={`max-w-md text-black/80 ${BODY}`}>Paste the setup prompt into Claude Code, Cursor or Codex. It installs the SDK, opens sign-in in your browser, adds one line at startup and sends a test trace.</p>
            <div className="mt-8"><CopyPromptButton className={secondary("cream")} agent="Claude Code" /></div>
          </div>
          <div className="border-2 border-[#090909] bg-[#090909] shadow-[12px_12px_0_0_#090909]">
            <Bar title="Your first trace" tag="Example data" />
            <motion.div style={{ clipPath: calm ? "none" : reveal }}><Tree /></motion.div>
          </div>
        </div>
      </div>
    </Paper>
  );
}

/* ── 2 · Giant commands type themselves, stack up, and the trace rises out of them. ─────────── */
const COMMANDS = [
  { cmd: "npm install @uncoil.dev/sdk", note: "installs the SDK" },
  { cmd: "npx @uncoil.dev/sdk login", note: "you sign in, in the browser" },
  { cmd: "init();", note: "one line at startup" },
] as const;

function useTypeLines(lines: readonly string[], go: boolean, calm: boolean) {
  const [line, setLine] = useState(0);
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!go || calm || line >= lines.length) return;
    const full = n >= lines[line].length;
    const t = setTimeout(() => (full ? (setLine((l) => l + 1), setN(0)) : setN((v) => v + 1)), full ? 700 : 45);
    return () => clearTimeout(t);
  }, [go, calm, line, n, lines]);
  return calm ? { line: lines.length, n: 0 } : { line, n };
}

export function SetupTyped() {
  const calm = useCalm();
  const { ref, go } = useStart();
  const { line, n } = useTypeLines(COMMANDS.map((c) => c.cmd), go, calm);
  const done = line >= COMMANDS.length;
  return (
    <Paper id="bold-2">
      <div ref={ref} className="grid gap-12 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] lg:items-end">
        <div>
          <p className={`text-black/60 ${LABEL}`}>Setup · the whole thing</p>
          <h2 id="bold-2" className={`mt-6 ${H2}`}>Three lines. Then you can see it.</h2>
          <ol className="mt-12 flex flex-col gap-6" aria-label="Setup commands">
            {COMMANDS.map((c, i) => {
              const current = i === line;
              const shown = i < line ? c.cmd : current ? c.cmd.slice(0, n) : "";
              return (
                <li key={c.cmd} className={`transition-opacity duration-500 ${done ? "opacity-100" : i < line ? "opacity-45" : current ? "opacity-100" : "opacity-0"}`}>
                  <span className="sr-only">{c.cmd}: {c.note}</span>
                  <span aria-hidden="true" className="block font-mono text-[clamp(1.2rem,2.6vw,2.6rem)] whitespace-nowrap leading-none tracking-[-0.04em]">
                    <span className="text-black/30">{c.cmd === "init();" ? "" : "$ "}</span>{shown}
                    {current && <span className="ml-1 inline-block h-[0.8em] w-[0.45em] translate-y-[0.08em] bg-[#090909]" />}
                  </span>
                  <span aria-hidden="true" className={`mt-2 block text-black/60 ${LABEL}`}>{c.note}</span>
                </li>
              );
            })}
          </ol>
          <div className="mt-12"><CopyPromptButton className={secondary("cream")} agent="Claude Code" label="Or let your agent type them" /></div>
        </div>
        <motion.div initial={false} animate={done ? { opacity: 1, y: 0, rotate: -1.5 } : { opacity: 0, y: 80, rotate: 0 }} transition={{ duration: DUR.slow, ease: EASE }}
          className="border-2 border-[#090909] bg-[#090909] shadow-[14px_14px_0_0_#f4d44d,14px_14px_0_2px_#090909]">
          <Bar title="Uncoil · your first trace" tag="Example data" />
          <Tree sizes="(min-width: 1024px) 520px, 100vw" />
        </motion.div>
      </div>
    </Paper>
  );
}

/* ── 3 · A huge init(); and the tracing page opens out of it as you scroll. ─────────────────── */
export function SetupSpotlight() {
  const calm = useCalm();
  const ref = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start 0.75", "center 0.5"] });
  const clip = useTransform(scrollYProgress, (v) => `circle(${Math.round(8 + segment(v, 0.1, 0.95) * 112)}% at 50% 0%)`);
  return (
    <Paper id="bold-3">
      <div ref={ref} className="text-center">
        <p className={`text-black/60 ${LABEL}`}>Setup · one line</p>
        <h2 id="bold-3" className="sr-only">One line at startup, and every call is traced.</h2>
        <p aria-hidden="true" className="mt-4 font-pixel text-[clamp(5rem,19vw,17rem)] leading-[0.8] tracking-[-0.07em]">
          init()<span className="text-[#f4d44d] [-webkit-text-stroke:2px_#090909]">;</span>
        </p>
        <p className={`mx-auto mt-6 max-w-xl text-black/80 ${BODY}`}>One line at startup. From then on every OpenAI and Anthropic call, and every tool call around them, shows up here.</p>
        <motion.div className="relative mx-auto mt-12 max-w-[1100px] border-2 border-[#090909] bg-[#090909] text-left shadow-[12px_12px_0_0_#090909]" style={{ clipPath: calm ? "none" : clip }}>
          <Bar title="Tracing" tag="Example data" />
          <Image src="/images/product-screens/tracing-2.webp" alt={LIST_ALT} width={2000} height={985} sizes="(min-width: 1280px) 1100px, 100vw" className="block h-auto w-full" />
        </motion.div>
        <div className="mt-12 flex flex-wrap justify-center gap-4">
          <CopyPromptButton className={secondary("cream")} agent="Claude Code" label="Copy the setup prompt" />
        </div>
      </div>
    </Paper>
  );
}

/* ── 4 · The same run, as your logs and as a trace; a divider sweeps from one to the other. ──── */
const LOGS = [
  ["INFO", "order-status start"],
  ["DEBUG", "openai POST /v1/chat/completions model=gpt-4.1-mini"],
  ["DEBUG", "openai 200 OK 491ms"],
  ["INFO", "tools get_customer ok 125ms"],
  ["INFO", "tools lookup_order order_id=ORD-69446"],
  ["ERROR", "tools lookup_order ValidationError: order_id 'ORD-69446' was not found for customer cust_97s1d"],
  ["ERROR", "    at lookup_order (agent/tools/lookup_order.ts:27)"],
  ["DEBUG", "openai POST /v1/chat/completions model=gpt-4.1"],
  ["DEBUG", "openai 200 OK 1220ms"],
  ["WARN", "order-status finished 1.98s"],
] as const;

export function SetupScrub() {
  const calm = useCalm();
  const { ref, go } = useStart();
  const [x, setX] = useState(0);
  const [touched, setTouched] = useState(false);
  useEffect(() => {
    if (!go || touched || calm) return;
    let raf = 0;
    const t0 = performance.now();
    const tick = (t: number) => {
      const k = Math.min((t - t0) / 2200, 1);
      setX((1 - Math.pow(1 - k, 3)) * 52);
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [go, calm, touched]);

  const at = calm && !touched ? 52 : x;
  return (
    <Paper id="bold-4">
      <div className="flex flex-col justify-between gap-6 md:flex-row md:items-end">
        <div>
          <p className={`text-black/60 ${LABEL}`}>Setup · before and after</p>
          <h2 id="bold-4" className={`mt-6 max-w-[13ch] ${H2}`}>Same run. One line later.</h2>
        </div>
        <p className={`max-w-sm text-black/80 ${BODY}`}>Right, the run as your logs show it. Left, the same run once Uncoil is in. Drag the line.</p>
      </div>
      <div ref={ref} className="relative mt-12 select-none border-2 border-[#090909] bg-[#090909] shadow-[12px_12px_0_0_#090909]">
        <div className="grid grid-cols-2 border-b border-[#eceae3]/20 text-[#eceae3]">
          <p className={`px-4 py-3 ${LABEL}`}>Uncoil · example data</p>
          <p className={`px-4 py-3 text-right ${LABEL}`}>Your logs</p>
        </div>
        <div className="relative aspect-[1263/691] overflow-hidden">
          <div className="absolute inset-y-0 right-0 w-[46%] overflow-hidden p-5 font-mono text-[clamp(9px,0.9vw,12.5px)] leading-[2.2] text-[#eceae3]/70">
            {LOGS.map(([lvl, text], i) => (
              <p key={i} className="truncate"><span className="text-[#eceae3]/35">16:02:1{i} </span><span className={lvl === "ERROR" ? "text-[#ff4d3d]" : ""}>{lvl.padEnd(5)}</span> {text}</p>
            ))}
          </div>
          <div className="absolute inset-0" style={{ clipPath: `inset(0 ${100 - at}% 0 0)` }}><Tree sizes="(min-width: 1280px) 1180px, 100vw" /></div>
          <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 w-1 -translate-x-1/2 bg-[#f4d44d]" style={{ left: `${at}%` }}>
            <span className="absolute top-1/2 left-1/2 grid h-12 w-8 -translate-x-1/2 -translate-y-1/2 place-items-center border-2 border-[#090909] bg-[#f4d44d] font-mono text-[11px] text-black">⇆</span>
          </div>
          <input type="range" min={0} max={100} value={at} aria-label="Slide between the Uncoil trace and your logs"
            onChange={(e) => { setTouched(true); setX(Number(e.target.value)); }}
            className="absolute inset-0 h-full w-full cursor-ew-resize opacity-0" />
        </div>
      </div>
      <div className="mt-10"><CopyPromptButton className={secondary("cream")} agent="Claude Code" label="Copy the setup prompt" /></div>
    </Paper>
  );
}

/* ── 5 · Each step of the run travels down a wire from init() and lights its row in the trace. ─ */
const PACKETS = [
  { name: "gpt-4.1-mini", kind: "model call", row: { y: 47, h: 11 } },
  { name: "get_customer", kind: "tool call", row: { y: 61, h: 10 } },
  { name: "lookup_order", kind: "tool call · failed", row: { y: 72.3, h: 13 } },
  { name: "gpt-4.1", kind: "model call", row: { y: 86, h: 13 } },
] as const;

export function SetupWire() {
  const calm = useCalm();
  const { ref, go } = useStart();
  const [arrived, setArrived] = useState(0);
  const total = PACKETS.length;
  const lit = calm ? total : arrived;
  const onArrive = useCallback((i: number) => setArrived((a) => Math.max(a, i + 1)), []);

  return (
    <Paper id="bold-5">
      <div className="flex flex-col justify-between gap-6 md:flex-row md:items-end">
        <div>
          <p className={`text-black/60 ${LABEL}`}>Setup · what one line sends</p>
          <h2 id="bold-5" className={`mt-6 max-w-[14ch] ${H2}`}>Every step, sent as it runs.</h2>
        </div>
        <p className={`max-w-sm text-black/80 ${BODY}`}>Once init() runs, each model call and tool call is sent to Uncoil and lands in the run it belongs to.</p>
      </div>
      <div ref={ref} className="mt-14 grid items-center gap-8 lg:grid-cols-[15rem_minmax(0,1fr)_minmax(0,1.5fr)] lg:gap-0">
        <div className="border-2 border-[#090909] bg-[#090909] text-[#eceae3] shadow-[8px_8px_0_0_#090909]">
          <Bar title="Your app" />
          <pre className="p-5 font-mono text-[14px] leading-7"><code><span className="text-[#eceae3]/50">import</span> {"{ init }"}{"\n"}<span className="text-[#eceae3]/50">from</span> &quot;@uncoil.dev/sdk&quot;;{"\n\n"}init();</code></pre>
        </div>
        <div className="relative hidden h-64 lg:block" aria-hidden="true">
          <span className="absolute inset-x-0 top-1/2 h-0.5 -translate-y-1/2 bg-[#090909]" />
          {PACKETS.map((p, i) => (
            <motion.span key={p.name} className={`absolute top-1/2 -translate-y-1/2 whitespace-nowrap border-2 border-[#090909] px-2 py-1 font-mono text-[11px] ${i === 2 ? "bg-[#090909] text-[#ff4d3d]" : "bg-[#eceae3] text-black"}`}
              initial={{ left: "-10%", opacity: 0 }}
              animate={go && !calm ? { left: ["-10%", "80%"], opacity: [0, 1, 1, 0] } : { left: "80%", opacity: 0 }}
              transition={{ duration: 1.5, delay: 0.3 + i * 1.1, ease: "easeInOut", times: [0, 1] }}
              onAnimationComplete={() => go && onArrive(i)}>
              {p.name}
            </motion.span>
          ))}
        </div>
        <div className="relative border-2 border-[#090909] bg-[#090909] shadow-[12px_12px_0_0_#090909]">
          <Bar title="Uncoil · the run fills in" tag="Example data" />
          <div className="relative">
            <Tree sizes="(min-width: 1024px) 620px, 100vw" />
            {PACKETS.map((p, i) => (
              <motion.div key={p.name} aria-hidden="true" className={`pointer-events-none absolute inset-x-1 ${i === 2 ? "outline-3 outline-[#f4d44d]" : "outline-2 outline-[#eceae3]/70"}`}
                style={{ top: `${p.row.y}%`, height: `${p.row.h}%` }}
                initial={false} animate={{ opacity: i < lit ? 1 : 0 }} transition={{ duration: DUR.fast }} />
            ))}
</div>
        </div>
      </div>
      <ul className="mt-10 grid gap-3 sm:grid-cols-4">
        {PACKETS.map((p, i) => (
          <li key={p.name} className={`border-t-2 pt-3 transition-opacity duration-300 ${i < lit ? "border-[#090909] opacity-100" : "border-black/20 opacity-40"}`}>
            <span className="block font-mono text-[14px]">{p.name}</span>
            <span className={`mt-1 block text-black/60 ${LABEL}`}>{p.kind}</span>
          </li>
        ))}
      </ul>
      <div className="mt-10"><CopyPromptButton className={secondary("cream")} agent="Claude Code" /></div>
    </Paper>
  );
}

export const SETUP_BOLD = [SetupDissolve, SetupTyped, SetupSpotlight, SetupScrub, SetupWire] as const;

