"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { ManualCopy, useCopy } from "@/components/marketing/home/copy-prompt";
import { AGENTS, BY_HAND, promptFor, type Agent } from "@/components/marketing/home/prompt";
import { LANG_LABEL, STACKS, langsOf, type Lang } from "@/components/marketing/home/stacks";
import { BODY, H2, LABEL } from "@/components/marketing/home/ui";
import { PathStrip } from "./path-strip";

const WRAP = "mx-auto w-full max-w-[1360px] px-5 md:px-10";
const ring = "focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-[#f4d44d]";

function Eyebrow({ children }: { children: string }) {
  return (
    <p className={`flex items-center gap-3 ${LABEL}`}>
      <span className="size-2 bg-[#f4d44d]" aria-hidden="true" />
      {children}
    </p>
  );
}

/** A code block with one copy button in its corner. */
function CodeBox({ id, text, label, shell = false }: { id: string; text: string; label: string; shell?: boolean }) {
  const { done, manual, copy, closeManual } = useCopy();
  return (
    <div className="relative">
      <pre className="overflow-x-auto p-5 pr-14 font-mono text-[12px] leading-6 text-[#eceae3]/90 md:text-[13px]">
        <code>
          {shell
            ? text.split("\n").map((l) => (
                <span key={l} className="block">
                  <span className="select-none text-[#f4d44d]/70">$ </span>
                  {l}
                </span>
              ))
            : text}
        </code>
      </pre>
      <button type="button" onClick={() => copy(id, text)} aria-label={label} className={`absolute right-0 top-0 grid size-12 place-items-center hover:bg-[#f4d44d] hover:text-black ${ring}`}>
        {done === id ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
      </button>
      {manual === id && <ManualCopy text={text} onClose={closeManual} className="right-0 top-12" />}
      <span className="sr-only" role="status">{done === id ? "Copied" : ""}</span>
    </div>
  );
}

function Tabs<T extends string>({ items, at, onPick, label, name = (v: T) => v }: { items: readonly T[]; at: T; onPick: (v: T) => void; label: string; name?: (v: T) => string }) {
  return (
    <div role="tablist" aria-label={label} className={`flex ${LABEL}`}>
      {items.map((v) => (
        <button key={v} type="button" role="tab" aria-selected={v === at} onClick={() => onPick(v)} className={`min-h-11 px-4 transition-colors ${v === at ? "bg-[#eceae3] text-[#090909]" : "text-[#eceae3]/60 hover:text-[#eceae3]"} ${ring}`}>
          {name(v)}
        </button>
      ))}
    </div>
  );
}

// ── 1 · Three steps on a clock ─────────────────────────────────────────────────────────────

function ThreeSteps() {
  const [lang, setLang] = useState<"ts" | "py">("ts");
  const [on, setOn] = useState(2);
  const m = BY_HAND.find((b) => b.id === lang)!;
  const steps = [
    { at: "0:00", title: "Install", body: <CodeBox id="shell" text={m.shell} label="Copy install commands" shell />, note: m.note },
    { at: "1:00", title: "Add one line", body: <CodeBox id="code" text={m.code} label="Copy code" />, note: "Every OpenAI, Anthropic and LangChain call is traced from here." },
    { at: "2:00", title: "Run your agent", body: <p className={`p-5 text-[#eceae3]/85 ${BODY}`}>Its first run shows up in your dashboard with every step, its cost and its time.</p>, note: "Free covers 10k spans a month. No card." },
  ];
  return (
    <section className="bg-[#090909] py-16 text-[#eceae3] md:py-24" aria-labelledby="setup-steps">
      <div className={WRAP}>
        <div className="flex flex-wrap items-end justify-between gap-8">
          <div className="max-w-3xl">
            <Eyebrow>Running in 5 minutes</Eyebrow>
            <h2 id="setup-steps" className={`mt-6 ${H2}`}>Two lines. Then it&apos;s on.</h2>
          </div>
          <div className="border-2 border-[#eceae3]">
            <Tabs items={["ts", "py"] as const} at={lang} onPick={setLang} label="Language" name={(v) => LANG_LABEL[v]} />
          </div>
        </div>
        <PathStrip stops={[1 / 6, 1 / 2, 5 / 6]} wait={2.2} onStop={setOn} className="mt-10 h-[84px] max-lg:hidden" />
        <ol className="grid border-l-2 border-t-2 border-[#eceae3] max-lg:mt-10 lg:grid-cols-3">
          {steps.map((s, i) => (
            <li key={s.title} className={`flex min-w-0 flex-col border-b-2 border-r-2 border-[#eceae3] transition-colors duration-300 ${i === on ? "lg:bg-[#eceae3]/[0.06]" : ""}`}>
              <p className="flex items-baseline justify-between gap-4 border-b-2 border-[#eceae3] p-5">
                <span className="font-pixel text-[2rem] leading-none tracking-[-0.05em]">{s.title}</span>
                <span className={`px-2 py-1 transition-colors duration-300 ${i === on ? "bg-[#f4d44d] text-[#090909]" : "text-[#eceae3]/60"} ${LABEL}`}>{s.at}</span>
              </p>
              <div className="flex-1">{s.body}</div>
              <p className="border-t border-[#eceae3]/20 px-5 py-3 text-[13px] text-[#eceae3]/60">{s.note}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

// ── 2 · Your stack ─────────────────────────────────────────────────────────────────────────

function YourStack() {
  const [id, setId] = useState(STACKS[0].id);
  const [want, setWant] = useState<Lang>("ts");
  const stack = STACKS.find((s) => s.id === id)!;
  const langs = langsOf(stack);
  const lang = langs.includes(want) ? want : langs[0];
  return (
    <section className="bg-[#090909] py-16 text-[#eceae3] md:py-24" aria-labelledby="setup-stack">
      <div className={`${WRAP} grid gap-10 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] lg:gap-14`}>
        <div>
          <Eyebrow>Running in 5 minutes</Eyebrow>
          <h2 id="setup-stack" className={`mt-6 ${H2}`}>Pick your stack.</h2>
          <ul className="mt-10 border-t-2 border-[#eceae3]" aria-label="Pick your stack">
            {STACKS.map((s) => (
              <li key={s.id} className="border-b-2 border-[#eceae3]">
                <button type="button" aria-pressed={s.id === id} onClick={() => setId(s.id)} className={`flex min-h-14 w-full items-center justify-between px-3 text-left transition-colors ${s.id === id ? "bg-[#eceae3] text-[#090909]" : "hover:bg-[#eceae3]/10"} ${ring}`}>
                  <span className="font-pixel text-[clamp(1.5rem,2.2vw,2rem)] leading-none tracking-[-0.05em]">{s.name}</span>
                  {s.id === id && <span className="size-2.5 bg-[#f4d44d]" aria-hidden="true" />}
                </button>
              </li>
            ))}
          </ul>
        </div>
        <div className="min-w-0 lg:pt-[calc(var(--spacing)*14)]">
          <div className="border-2 border-[#eceae3] shadow-[10px_10px_0_0_#f4d44d]">
            <div className="flex items-center justify-between border-b-2 border-[#eceae3]">
              <Tabs items={langs} at={lang} onPick={setWant} label="Language" name={(v) => LANG_LABEL[v]} />
              <span className={`hidden px-4 text-[#eceae3]/50 sm:block ${LABEL}`}>This is all you add</span>
            </div>
            <div className="min-h-[11rem]"><CodeBox key={`${id}-${lang}`} id="stack" text={stack.code[lang]!} label={`Copy the ${stack.name} code`} /></div>
          </div>
          <p className={`mt-8 max-w-xl text-[#eceae3]/85 ${BODY}`}>{stack.gets}</p>
          <p className="mt-3 text-[14px] text-[#eceae3]/55">Same code on every plan. Moving from Free to Pro changes nothing in your app.</p>
        </div>
      </div>
    </section>
  );
}

// ── 3 · Let your coding agent do it ────────────────────────────────────────────────────────

function OnePrompt() {
  const [agent, setAgent] = useState<Agent>("Claude Code");
  const prompt = promptFor(agent);
  const { done, manual, copy, closeManual } = useCopy();
  return (
    <section className="bg-[#090909] py-16 text-[#eceae3] md:py-24" aria-labelledby="setup-prompt">
      <div className={`${WRAP} grid gap-10 lg:grid-cols-2 lg:items-center lg:gap-16`}>
        <div>
          <Eyebrow>Running in 5 minutes</Eyebrow>
          <h2 id="setup-prompt" className={`mt-6 ${H2}`}>Your coding agent sets it up.</h2>
          <p className={`mt-6 max-w-md text-[#eceae3]/75 ${BODY}`}>Copy one prompt into it. It installs Uncoil, signs you in and sends your first trace while you watch.</p>
          <ol className="mt-10 grid max-w-md gap-4">
            {["Copy the prompt", "Paste it in " + agent, "Sign in when the browser opens"].map((t, i) => (
              <li key={t} className="flex items-center gap-4">
                <span className="flex size-9 shrink-0 items-center justify-center border-2 border-[#eceae3] font-pixel text-[1.25rem]">{i + 1}</span>
                <span className="text-[16px]">{t}</span>
              </li>
            ))}
          </ol>
        </div>
        <div className="relative min-w-0 border-2 border-[#eceae3]">
          <div className="border-b-2 border-[#eceae3]"><Tabs items={AGENTS} at={agent} onPick={setAgent} label="Coding agent" /></div>
          <pre className="max-h-[18rem] overflow-auto whitespace-pre-wrap p-5 font-mono text-[12px] leading-6 text-[#eceae3]/80">{prompt}</pre>
          <button type="button" onClick={() => copy("prompt", prompt)} className={`flex w-full items-center justify-between bg-[#f4d44d] px-5 py-5 text-left text-[#090909] hover:bg-[#fff4b5] ${LABEL} ${ring}`}>
            <span className="text-[13px]">{done === "prompt" ? `Copied. Paste it in ${agent}` : "Copy setup prompt"}</span>
            {done === "prompt" ? <Check className="size-5" aria-hidden="true" /> : <Copy className="size-5" aria-hidden="true" />}
          </button>
          {manual === "prompt" && <ManualCopy text={prompt} onClose={closeManual} className="bottom-full left-0 mb-2" />}
          <span className="sr-only" role="status">{done === "prompt" ? "Prompt copied" : ""}</span>
        </div>
      </div>
    </section>
  );
}

const LOOKS = [ThreeSteps, YourStack, OnePrompt];

/** Candidates for the pricing page's setup section, chosen with `n` from 1 to 3. */
export function PricingSetup({ n }: { n: number }) {
  const Look = LOOKS[n - 1] ?? ThreeSteps;
  return <Look />;
}
