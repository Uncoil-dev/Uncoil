"use client";

import { Check, Copy, Info, Sparkles } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import type { SentencePart } from "@/lib/cause-from-steps";
import { copyText } from "@/lib/clipboard";
import type { FailureLine } from "@/lib/failure-line";
import { claudeAppLink } from "@/lib/fix-prompt";
import type { NextRun } from "@/lib/next-run";
import { FixFeedback, useFirstFix } from "./fix-feedback";
import { TypeIcon } from "./trace-views";
import { useNextRun, type FailedRun } from "./use-next-run";

const COPY_WAIT_MS = 300;

/**
 * Copies the text, then opens the Claude app with it typed in. Copying comes first because the app takes the focus,
 * and browsers show nothing when no app is installed. Returns whether the text was copied.
 */
export async function openInClaude(text: string, open = (href: string) => window.location.assign(href)) {
  const copied = await Promise.race([copyText(text), new Promise<boolean>((resolve) => setTimeout(resolve, COPY_WAIT_MS, false))]);
  open(claudeAppLink(text));
  return copied;
}

/** Everything the strip says about one failure. */
export type StripFailure = FailureLine & {
  /** Steps that failed besides this one. */
  others: number;
  /** The run got past this or is still going, so nothing here is urgent. */
  calm: boolean;
  /** What the buttons hand to a coding agent. Without it there are no buttons. */
  text?: string;
  /** The file it failed in, else the repository the run names. */
  file?: string; repository?: string;
  /** What the agent was asked, when that is recorded and short enough to repeat. */
  request?: string;
  /** The failed step, when running it again changes something real. */
  changes?: string;
};

const focusRing = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E6E9EE]";
const bigButton = `inline-flex h-9 items-center justify-center gap-2 whitespace-nowrap px-4 text-[13.5px] font-semibold ${focusRing}`;
const yellow = `${bigButton} bg-[#F4D44D] text-[#090909] shadow-[4px_4px_0_#ECEAE3] hover:bg-[#ffe066]`;
const outline = `${bigButton} border border-[#38404C] text-[#E6E9EE] hover:border-[#9BA3AF]`;
const quiet = `text-left text-[12.5px] text-[#C9CED6] underline decoration-[#6B7380] underline-offset-[3px] hover:decoration-[#E6E9EE] max-sm:min-h-10 ${focusRing}`;
const mono = "font-mono text-[0.95em] tracking-[-0.03em]";
const box = "shrink-0 border-b border-[#262C35] bg-[#14181E] px-4 py-3.5 max-sm:px-3";

const Name = ({ children }: { children: ReactNode }) => <span className={mono}>{children}</span>;

/** A sentence whose step names open that step. */
function Sentence({ parts, onOpenStep }: { parts: SentencePart[]; onOpenStep: (id: string) => void }) {
  return parts.map((part, i) => typeof part === "string" ? <span key={i}>{part}</span>
    : "code" in part ? <Name key={i}>{part.code}</Name>
      : <button key={i} type="button" title="Show this step" onClick={() => onOpenStep(part.step)} className={`${mono} text-left underline decoration-[#6B7380] decoration-1 underline-offset-4 [overflow-wrap:anywhere] hover:decoration-white ${focusRing}`}>{part.name}</button>);
}

/**
 * The one place on a run's page to fix it: what broke and why, a button that hands it to Claude, and after the click
 * what to do next. Those steps stay on screen while a live run moves on. Give it a key per run.
 */
export function FixStrip({ failure: latest, onOpenStep, onSend, askFeedback = false, next, wasHanded = false, onHanded, onOpenRun, waiting }: {
  failure: StripFailure | null; onOpenStep: (id: string) => void;
  /** Opens the box that makes a link to this run. */
  onSend?: () => void;
  /** Signed-in projects only: once a later run went through, ask "Did that help?". */
  askFeedback?: boolean;
  /** What the agent's runs since did at this step, and whether this browser handed the failure over before. */
  next?: NextRun | null; wasHanded?: boolean;
  onHanded?: () => void; onOpenRun?: (runId: string) => void;
  /** Where the next run will show up. */
  waiting: string;
}) {
  const [handed, setHanded] = useState<{ failure: StripFailure; to: "claude" | "clipboard"; copied: boolean } | null>(null);
  const [blocked, setBlocked] = useState(false);
  const [showCause, setShowCause] = useState(false);
  const firstFix = useFirstFix();
  const section = useRef<HTMLElement>(null);
  const failure = handed?.failure ?? latest;
  if (!failure) return null;
  const { text } = failure;

  // The pressed button leaves the page, so the focus moves to the strip and not back to the top.
  const show = (to: typeof handed) => { setBlocked(false); setHanded(to); setShowCause(!to); section.current?.focus({ preventScroll: true }); };
  // Copying the text again from the steps is the same hand-off, so the runs made since still count.
  const handedOff = () => { if (handed) return; if (askFeedback) firstFix(); onHanded?.(); };
  const fix = async () => { if (!text) return; const copied = await openInClaude(text); handedOff(); show({ failure, to: "claude", copied }); };
  const copy = async () => {
    if (!text) return;
    if (!(await copyText(text))) { setBlocked(true); return; }
    handedOff();
    show({ failure, to: "clipboard", copied: true });
  };

  const result = next && (handed || wasHanded) && !showCause ? next : null;
  const edge = handed ? "#F4D44D" : failure.calm ? "#38404C" : "#FF6B6B";
  const action = failure.calm ? outline : yellow;
  return (
    <section ref={section} tabIndex={-1} aria-label="Fix this run" aria-live="polite" className="shrink-0 outline-none">
      {result ? (
        <Result next={result} onOpenStep={onOpenStep} onOpenRun={onOpenRun} onBack={() => show(null)} askFeedback={askFeedback} />
      ) : handed ? (
        <div className={box} style={{ boxShadow: `inset 3px 0 0 ${edge}` }}>
          <h3 className="text-[17px] font-semibold leading-6 text-white">{handed.to === "claude" ? "Claude opens with this failure typed in" : "The text is copied"}</h3>
          <NextSteps failure={failure} to={handed.to} />
          <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-1.5 border-t border-[#262C35] pt-2.5 text-[12.5px] text-[#C9CED6]">
            <span>{waiting}</span>
            <span className="ml-auto flex flex-wrap items-center gap-x-4 max-sm:ml-0">
              {handed.to === "clipboard" ? null : handed.copied ? <span>Nothing opened? The text is copied: paste it into any coding agent.</span>
                : <span>Nothing opened? <button type="button" onClick={() => void copy()} className={quiet}>Copy the text</button> and paste it into any coding agent.</span>}
              {blocked ? <span role="alert">Your browser didn&apos;t allow copying.</span> : null}
              <button type="button" onClick={() => show(null)} className={quiet}>Back</button>
            </span>
          </div>
        </div>
      ) : (
        <div className={`${box} flex flex-wrap items-center justify-between gap-x-6 gap-y-3`} style={{ boxShadow: `inset 3px 0 0 ${edge}` }}>
          <div className="flex min-w-0 flex-[1_1_360px] items-start gap-3">
            <span className={`mt-[3px] ${failure.calm ? "opacity-60 grayscale" : ""}`}><TypeIcon type="error" failed size={20} /></span>
            <div className="min-w-0">
              <h3 className="text-[17px] font-semibold leading-6 text-white [overflow-wrap:anywhere]"><Sentence parts={failure.title} onOpenStep={onOpenStep} /></h3>
              <p data-reading className="mt-0.5 text-[13px] leading-5 text-[#C9CED6] [overflow-wrap:anywhere]">
                <Sentence parts={failure.line} onOpenStep={onOpenStep} />
                {failure.others ? ` ${failure.others} more step${failure.others === 1 ? "" : "s"} failed.` : null}
              </p>
              {next?.since ? (
                <p data-reading className="mt-1 text-[13px] leading-5 text-[#C9CED6] [overflow-wrap:anywhere]">
                  Since then: <Sentence parts={next.since} onOpenStep={onOpenStep} />{onOpenRun ? <> <button type="button" onClick={() => onOpenRun(next.runId)} className={quiet}>Open that run</button></> : null}
                </p>
              ) : null}
            </div>
          </div>
          {text ? (
            <div className="flex shrink-0 flex-col items-end gap-2.5 max-sm:w-full max-sm:items-stretch max-sm:pr-1">
              <button type="button" onClick={() => void fix()} title="Opens the Claude app with this failure typed in. Nothing runs until you press Enter." className={`${action} max-sm:hidden`}><Sparkles className="size-[15px]" aria-hidden />Fix with Claude</button>
              {/* The Claude app opens only on a computer, so a phone copies the same words. */}
              <button type="button" onClick={() => void copy()} className={`${action} max-sm:h-11 sm:hidden`}><Copy className="size-[15px]" aria-hidden />Copy the text</button>
              <span className="flex flex-wrap gap-x-4">
                <button type="button" onClick={() => void copy()} className={`${quiet} max-sm:hidden`}>Not using Claude? Copy the text</button>
                {onSend ? <button type="button" onClick={onSend} className={quiet}>Not your code? Send it</button> : null}
              </span>
              {blocked ? <span role="alert" className="text-[12.5px] text-[#C9CED6]">Your browser didn&apos;t allow copying.</span> : null}
            </div>
          ) : null}
        </div>
      )}
    </section>
  );
}

const EDGE = { good: "#5BE3A0", bad: "#FF6B6B", unsure: "#F4D44D", unknown: "#38404C" };

/** What the agent's next run did at the step that failed. */
function Result({ next, onOpenStep, onOpenRun, onBack, askFeedback }: { next: NextRun; onOpenStep: (id: string) => void; onOpenRun?: (runId: string) => void; onBack: () => void; askFeedback: boolean }) {
  const { tone } = next;
  const icon = tone === "bad" ? <TypeIcon type="error" failed size={20} /> : tone === "unsure" ? <Info className="size-5 text-[#F4D44D]" aria-hidden /> : <Check className={`size-5 ${tone === "good" ? "text-[#5BE3A0]" : "text-[#9BA3AF]"}`} strokeWidth={2.5} aria-hidden />;
  return (
    <div className={`${box} flex flex-wrap items-center justify-between gap-x-6 gap-y-3`} style={{ boxShadow: `inset 3px 0 0 ${EDGE[tone]}` }}>
      <div className="flex min-w-0 flex-[1_1_360px] items-start gap-3">
        <span className="mt-[3px] shrink-0">{icon}</span>
        <div className="min-w-0">
          <h3 className="text-[17px] font-semibold leading-6 text-white [overflow-wrap:anywhere]"><Sentence parts={next.title} onOpenStep={onOpenStep} /></h3>
          <p data-reading className="mt-0.5 text-[13px] leading-5 text-[#C9CED6] [overflow-wrap:anywhere]">{next.line}</p>
          {askFeedback && tone === "good" ? <FixFeedback /> : null}
        </div>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-2.5 max-sm:w-full max-sm:items-stretch max-sm:pr-1">
        {onOpenRun ? <button type="button" onClick={() => onOpenRun(next.runId)} className={`${tone === "bad" ? yellow : outline} max-sm:h-11`}>{tone === "bad" ? "Open the new run" : "Open that run"}</button> : null}
        <button type="button" onClick={onBack} className={quiet}>Back to this failure</button>
      </div>
    </div>
  );
}

/** The strip on a run's page. With `run` it also follows the agent's next runs; `waiting` is for when it can't. */
export function FollowedFixStrip({ run, waiting, ...strip }: { run: FailedRun | null } & Omit<Parameters<typeof FixStrip>[0], "next" | "wasHanded" | "onHanded">) {
  const { next, handed, handedOff } = useNextRun(run);
  return <FixStrip {...strip} next={next} wasHanded={handed} onHanded={() => void handedOff()} waiting={run ? "Waiting for the next run. The result shows up here." : waiting} />;
}

/** What to do after the hand-off. */
export function NextSteps({ failure, to }: { failure: StripFailure; to: "claude" | "clipboard" }) {
  const where = failure.file ? <>The one with <Name>{failure.file}</Name>, where it failed. </> : failure.repository ? <>The one with <Name>{failure.repository}</Name>. </> : null;
  const steps: Array<[string, ReactNode]> = [
    to === "claude"
      ? ["Pick your agent's folder", <>{where}The folder button is next to the text box.{where ? null : " Code on GitHub? Pick the repository there."}</>]
      : ["Paste it into your coding agent", <>Open it in your agent&apos;s folder first{failure.file ? <>, the one with <Name>{failure.file}</Name></> : null}.</>],
    ["Press Enter", `${to === "claude" ? "Claude" : "It"} looks for the cause, fixes it and tests the fix. It may ask before it changes a file.`],
    ["Run your agent again", <>Ask it the same{failure.request ? <>: “{failure.request}”</> : null}.{failure.changes ? <> Use test data, <Name>{failure.changes}</Name> changes something real.</> : null}</>],
  ];
  return (
    <ol className="mt-2.5 grid gap-x-6 gap-y-2.5 md:grid-cols-3">
      {steps.map(([title, detail], i) => (
        <li key={title} className="flex gap-2.5">
          <span aria-hidden className="mt-px flex size-[22px] shrink-0 items-center justify-center bg-[#ECEAE3] font-mono text-[12px] font-semibold text-[#090909]">{i + 1}</span>
          <span className="min-w-0"><b className="block text-[14px] font-semibold leading-[22px] text-white">{title}</b><span data-reading className="block text-[13px] leading-5 text-[#C9CED6] [overflow-wrap:anywhere]">{detail}</span></span>
        </li>
      ))}
    </ol>
  );
}
