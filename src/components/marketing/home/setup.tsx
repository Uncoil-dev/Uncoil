"use client";

import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Check, Copy, X } from "lucide-react";
import { ManualCopy, useCopy } from "./copy-prompt";
import { Eyebrow } from "./eyebrow";
import { SECTION_LINKS } from "./links";
import { MoreLinks } from "./more-links";
import { promptLines } from "./story";
import { AGENTS, BY_HAND, PROMPT_SUMMARY, promptFor, type Agent } from "./prompt";
import { AFTER_EYEBROW, BODY, H2, LABEL, SECTION, WRAP } from "./ui";

type Lang = (typeof BY_HAND)[number]["id"];

/** Code to show by hand in place of the two-line start, per language; a language left out keeps the two lines. */
export type SetupCode = { ts: string; py?: string };

function ByHand({ start = "ts", code }: { start?: Lang; code?: SetupCode }) {
  const [lang, setLang] = useState<Lang>(start);
  const { done, manual, copy, closeManual } = useCopy();
  const base = BY_HAND.find((b) => b.id === lang)!;
  const m = { ...base, code: code?.[lang] ?? base.code };
  const block = (id: "shell" | "code", text: string, body: ReactNode, label: string) => (
    <div className="relative border-b border-[#eceae3]/15 last-of-type:border-b-0">
      <pre className="overflow-x-auto px-4 py-3 pr-14 font-mono text-[12px] leading-5"><code>{body}</code></pre>
      <button type="button" onClick={() => copy(id, text)} aria-label={label} className="absolute right-0 top-0 grid size-11 place-items-center bg-[#090909] hover:bg-[#f4d44d] hover:text-black focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#f4d44d]">
        {done === id ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
      </button>
      {manual === id && <ManualCopy text={text} onClose={closeManual} className="bottom-full right-0 mb-2" />}
    </div>
  );
  return (
    <div className="min-w-0 lg:col-span-2">
      <div className={`flex flex-wrap items-center border-b border-[#eceae3]/15 ${LABEL}`}>
        {BY_HAND.map((b) => (
          <button key={b.id} type="button" aria-pressed={lang === b.id} onClick={() => setLang(b.id)} className={`min-h-11 px-4 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#f4d44d] ${lang === b.id ? "bg-[#eceae3] text-black" : "text-[#eceae3]/55 hover:text-[#eceae3]"}`}>
            {b.label}
          </button>
        ))}
        <span className="px-4 py-3 text-[#eceae3]/65">{m.note}</span>
      </div>
      {block("shell", m.shell, m.shell.split("\n").map((l) => <span key={l} className="block"><span className="select-none text-[#f4d44d]/70">$ </span>{l}</span>), "Copy install commands")}
      {block("code", m.code, m.code, "Copy code")}
      <span className="sr-only" role="status">{done ? "Copied" : ""}</span>
    </div>
  );
}

/** What the prompt does, in a few lines. The prompt is written for a coding agent, so it stays behind a link. */
function PromptSummary({ prompt }: { prompt?: string }) {
  return (
    <div className="px-5 pb-2 pt-5 md:px-6">
      <ol className="grid gap-2 text-[15px] leading-6 text-[#eceae3]">
        {PROMPT_SUMMARY.map((line, i) => (
          <li key={line} className="grid grid-cols-[1.75rem_minmax(0,1fr)]">
            <span aria-hidden="true" className="font-mono text-[13px] text-[#f4d44d]">{i + 1}</span>
            {line}
          </li>
        ))}
      </ol>
      <FullPrompt prompt={prompt ?? ""} />
    </div>
  );
}

/** Opens the whole prompt in a dialog, for anyone who wants to read it before pasting it. */
export function FullPrompt({ prompt, note, className = "mt-2" }: { prompt: string; note?: string; className?: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const pressedBackdrop = useRef(false);
  return (
    <>
      <button type="button" aria-haspopup="dialog" onClick={() => dialog.current?.showModal()} className={`${className} inline-flex min-h-11 items-center text-[#eceae3]/70 underline underline-offset-4 hover:text-[#f4d44d] focus-visible:outline-2 focus-visible:outline-[#f4d44d] ${LABEL}`}>
        See the full prompt
      </button>
      <dialog
        ref={dialog}
        aria-label="The full setup prompt"
        data-lenis-prevent
        data-scroll-lock
        onPointerDown={(e) => {
          pressedBackdrop.current = e.target === e.currentTarget;
        }}
        onClick={(e) => pressedBackdrop.current && e.target === e.currentTarget && e.currentTarget.close()}
        className="m-auto max-h-[80svh] w-[min(46rem,calc(100vw-2.5rem))] overflow-hidden border-2 border-[#eceae3] bg-[#090909] text-[#eceae3] backdrop:bg-black/70 open:flex open:flex-col"
      >
        <div className="flex shrink-0 items-center justify-between border-b border-[#eceae3]/20 pl-5">
          <span className={LABEL}>The full prompt</span>
          <button type="button" onClick={() => dialog.current?.close()} aria-label="Close" className="grid size-12 place-items-center hover:bg-[#f4d44d] hover:text-black focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#f4d44d]">
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
        <div tabIndex={0} role="region" aria-label="Setup prompt" className="min-h-0 overflow-y-auto overscroll-contain p-5 font-mono text-[12px] leading-6 text-[#eceae3]/85 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#f4d44d]">
          {note ? <p className="mb-4 font-sans text-[14px] leading-5 text-[#f4d44d]">{note}</p> : null}
          {promptLines(prompt).map(({ num, text }, i) => (
            <p key={i} className={num ? "mt-3 grid grid-cols-[1.5rem_minmax(0,1fr)]" : "mt-3 first:mt-0 empty:hidden"}>
              {num && <span className="text-[#f4d44d]">{num}.</span>}
              {num ? <span className="min-w-0 break-words">{text}</span> : text}
            </p>
          ))}
        </div>
      </dialog>
    </>
  );
}

const COPY_NOTE = "Copies the full prompt. Sign in when the browser opens.";

/** The copy bar's layout without its action, to hold its exact height under an unseen prompt. */
function CopyBar() {
  return (
    <div className="flex w-full items-center justify-between gap-4 px-5 py-4 font-mono md:px-6">
      <span className="min-w-0">
        <span className="block text-[13px] uppercase tracking-[0.14em] md:text-[15px]">Copy setup prompt</span>
        <span className="mt-1 block text-[10px] uppercase tracking-[0.12em]">{COPY_NOTE}</span>
      </span>
      <span className="size-11 shrink-0" />
    </div>
  );
}

/** Where an arrow key, Home or End moves in a row of tabs, or null for any other key. */
export function nextTab(key: string, index: number, count: number): number | null {
  const next = key === "ArrowRight" ? index + 1 : key === "ArrowLeft" ? index - 1 : key === "Home" ? 0 : key === "End" ? count - 1 : null;
  return next === null ? null : (next + count) % count;
}

const TABS = [...AGENTS, "By hand"] as const;
type Tab = (typeof TABS)[number];

/** The homepage's setup section unless told otherwise: `n` is the eyebrow number, `title` and `lede` its words, `code` what By hand shows. */
export function Setup({ n = "06", title = "One prompt sets it up.", lede = "Paste it into your coding agent. It installs Uncoil, signs you in in the browser and sends a first trace. About five minutes, start to finish.", code }: { n?: string; title?: string; lede?: string; code?: SetupCode } = {}) {
  const [tab, setTab] = useState<Tab>("Claude Code");
  const agent: Agent = tab === "By hand" ? "Claude Code" : tab;
  const { done, manual, copy, closeManual } = useCopy();
  const prompt = promptFor(agent);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const onKey = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const n = nextTab(e.key, i, TABS.length);
    if (n === null) return;
    e.preventDefault();
    setTab(TABS[n]);
    tabRefs.current[n]?.focus();
  };

  return (
    <section id="pw-setup" className={`scroll-mt-16 text-[#090909] ${SECTION}`} aria-labelledby="mix-setup-title">
      <div className={WRAP}>
        <Eyebrow n={n} on="cream">Setup</Eyebrow>
        <div className={`${AFTER_EYEBROW} grid gap-8 lg:grid-cols-[minmax(0,0.75fr)_minmax(0,1.25fr)] lg:gap-14`}>
          <div>
            <h2 id="mix-setup-title" className={H2}>{title}</h2>
            <p className={`mt-6 max-w-md text-black/75 ${BODY}`}>{lede}</p>
            <MoreLinks links={SECTION_LINKS.setup} on="cream" className="mt-4" />
          </div>

        <div className="min-w-0">
          <div className="border-2 border-black bg-[#090909] text-[#eceae3]">
            <div role="tablist" aria-label="How to set it up" className="grid grid-cols-[1.45fr_1fr_1fr_1.1fr] border-b-2 border-black font-mono text-[10px] uppercase tracking-[0.02em] sm:grid-cols-4 sm:text-[11px] sm:tracking-[0.12em]">
              {TABS.map((a, i) => (
                <button
                  key={a}
                  ref={(el) => {
                    tabRefs.current[i] = el;
                  }}
                  type="button"
                  role="tab"
                  id={`setup-tab-${i}`}
                  aria-selected={tab === a}
                  aria-controls="setup-panel"
                  tabIndex={tab === a ? 0 : -1}
                  onClick={() => setTab(a)}
                  onKeyDown={(e) => onKey(e, i)}
                  className={`relative min-h-12 px-1 py-3 sm:px-2 transition-colors focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-[#f4d44d] ${tab === a ? "bg-[#eceae3] text-black" : "text-[#eceae3]/60 hover:bg-[#eceae3]/10 hover:text-[#eceae3]"}`}
                >
                  {a}
                  {tab === a && <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-1 bg-[#f4d44d]" />}
                </button>
              ))}
            </div>
            <div id="setup-panel" role="tabpanel" aria-labelledby={`setup-tab-${TABS.indexOf(tab)}`} className="grid [&>*]:[grid-area:1/1]">
              {/* Every other tab is laid out unseen in the same cell, so the panel always has the
                  height of the tallest tab and the page never jumps when you switch. */}
              {TABS.filter((t) => t !== tab || t === "By hand").map((t) =>
                t === "By hand" ? (
                  BY_HAND.map((b) => (
                    <div key={`${t}-${b.id}`} aria-hidden="true" inert className="invisible min-w-0">
                      <ByHand start={b.id} code={code} />
                    </div>
                  ))
                ) : (
                  <div key={t} aria-hidden="true" inert className="invisible min-w-0">
                    <PromptSummary />
                    <CopyBar />
                  </div>
                ),
              )}
              {tab === "By hand" ? (
                <ByHand code={code} />
              ) : (
                <>
                  <div className="relative flex min-w-0 flex-col">
                    <PromptSummary prompt={prompt} />
                    <button
                      type="button"
                      onClick={() => copy("prompt", prompt)}
                      className="group mt-auto flex w-full items-center justify-between gap-4 bg-[#f4d44d] px-5 py-4 text-left font-mono text-black transition-colors hover:bg-[#fff4b5] focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-[#090909] md:px-6"
                    >
                      <span className="min-w-0">
                        <span className="block text-[13px] uppercase tracking-[0.14em] md:text-[15px]">{done === "prompt" ? `Copied. Paste it in ${agent}` : "Copy setup prompt"}</span>
                        <span className="mt-1 block text-[10px] uppercase tracking-[0.12em] text-black/60">{COPY_NOTE}</span>
                      </span>
                      <span className="grid size-11 shrink-0 place-items-center bg-black text-[#f4d44d]">
                        {done === "prompt" ? <Check className="size-5" aria-hidden="true" /> : <Copy className="size-5" aria-hidden="true" />}
                      </span>
                    </button>
                    {manual === "prompt" && <ManualCopy text={prompt} onClose={closeManual} className="bottom-full left-0 mb-2" />}
                    <span className="sr-only" role="status">{done === "prompt" ? "Prompt copied" : ""}</span>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
        </div>
      </div>
    </section>
  );
}
