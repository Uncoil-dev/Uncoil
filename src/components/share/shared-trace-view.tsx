"use client";

import type { SpokenLine } from "@/lib/voice-calls/spoken";
import { FixButton } from "@/components/fix-button";
import type { SentencePart } from "@/lib/cause-from-steps";
import { copyText } from "@/lib/clipboard";
import { failedStepIds } from "@/lib/failed-steps";
import { openInTool, type Tool } from "@/lib/open-in-tool";
import type { SharedFailure } from "@/lib/shared-failure";
import Link from "next/link";
import { useState } from "react";
import { Check, ChevronDown, ChevronRight, Copy, Lock } from "lucide-react";
import { formatDuration } from "@/lib/utils";
import { cn } from "@/lib/utils";

export type SharedSpan = {
  spanId: string;
  parentSpanId: string;
  spanType: string;
  label: string;
  input: string;
  output: string;
  latencyMs: number;
  /** Empty when the link hides it. */
  cost: string;
  /** What was said in this step of a phone call. */
  spoken?: SpokenLine[];
  inputTokens: number;
  outputTokens: number;
  failed?: boolean;
  errorMessage: string;
  createdAt: string;
};

type SharedRun = {
  runId: string;
  status: string;
  spanCount: number;
  /** Empty when the link hides it. */
  totalCost: string;
  startedAt: string;
  finishedAt: string | null;
  primaryModel: string | null;
};

function pretty(value: string) {
  if (!value) return "";
  try { return JSON.stringify(JSON.parse(value), null, 2); } catch { return value; }
}

function depthOf(span: SharedSpan, byId: Map<string, SharedSpan>) {
  let depth = 0;
  let current = span;
  const seen = new Set<string>();
  while (current.parentSpanId && byId.has(current.parentSpanId) && !seen.has(current.spanId) && depth < 8) {
    seen.add(current.spanId);
    current = byId.get(current.parentSpanId)!;
    depth += 1;
  }
  return depth;
}

const BOX = "border-2 border-[#eceae3] shadow-[6px_6px_0_#eceae3]/25";
const ring = "focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-[#f4d44d]";
const textButton = `underline decoration-[#eceae3]/40 underline-offset-4 hover:decoration-[#eceae3] ${ring}`;

/** The day a link ends, in UTC so the server and the browser write the same one. */
const day = (time: number, month: "short" | "long") => new Date(time).toLocaleDateString("en-US", { month, day: "numeric", timeZone: "UTC" });

export function SharedTraceView({ run, spans, unavailable, failure = null, runName = "", expiresAt = null }: {
  run: SharedRun; spans: SharedSpan[]; unavailable: boolean;
  /** The step that broke the run. With it the page is about fixing that step. */
  failure?: SharedFailure | null; runName?: string; expiresAt?: number | null;
}) {
  const byId = new Map(spans.map((span) => [span.spanId, span]));
  const duration = run.finishedAt ? new Date(run.finishedAt).getTime() - new Date(run.startedAt).getTime() : null;
  const maxLatency = Math.max(1, ...spans.map((span) => span.latencyMs));
  const failures = failedStepIds(spans, (span) => span.failed ?? (span.spanType === "error" || Boolean(span.errorMessage)));
  const firstFailed = spans.find((span) => failures.has(span.spanId));
  const failedCount = failures.size;
  // An agent whose own code broke is not counted beside the steps that failed inside it, but it is what to look at here.
  if (failure) failures.add(failure.stepId);
  const [open, setOpen] = useState<string[]>([failure?.stepId ?? firstFailed?.spanId ?? spans[0]?.spanId ?? ""]);
  const [copied, setCopied] = useState(false);
  const marketing = process.env.NEXT_PUBLIC_MARKETING_ORIGIN || "https://www.uncoil.dev";

  async function copyLink() {
    try { await navigator.clipboard.writeText(window.location.href); setCopied(true); window.setTimeout(() => setCopied(false), 1600); } catch { /* the address bar still works */ }
  }

  function showStep(id: string) {
    setOpen((ids) => [...ids, id]);
    window.requestAnimationFrame(() => document.getElementById(`shared-step-${id}`)?.scrollIntoView({ behavior: "smooth", block: "center" }));
  }

  const signup = `${marketing}/cloud?next=/sign-up`;

  return (
    <main className="min-h-screen bg-[#090909] text-[#eceae3]">
      <header className="border-b-2 border-[#eceae3]/20">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-5 py-4">
          <Link href={marketing} className={`font-pixel text-2xl tracking-[-0.06em] ${ring}`}>uncoil</Link>
          {failure ? <span className="flex items-center gap-2 text-right font-mono text-[11px] text-[#eceae3]/70"><Lock className="size-3 shrink-0" aria-hidden />Private link{expiresAt ? `, works until ${day(expiresAt, "short")}` : ""}</span> : <div className="flex items-center gap-2 sm:gap-4">
            <span className="hidden items-center gap-2 font-mono text-[10px] uppercase tracking-[0.16em] text-[#eceae3]/60 md:flex"><Lock className="size-3" />Shared read-only trace</span>
            <button type="button" onClick={() => void copyLink()} className={`flex h-9 items-center gap-2 border-2 border-[#eceae3] px-3 font-mono text-[11px] uppercase transition-colors hover:bg-[#eceae3] hover:text-[#090909] ${ring}`}>{copied ? <Check className="size-3" /> : <Copy className="size-3" />}{copied ? "Copied" : "Copy link"}</button>
          </div>}
        </div>
      </header>
      <div className="mx-auto max-w-5xl space-y-8 px-5 py-10 md:py-14">
        {failure ? <WhatBroke failure={failure} others={Math.max(0, failures.size - 1)} onOpenStep={showStep} /> : <section>
          <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#eceae3]/60">A run someone shared with you</p>
          <h1 className="mt-3 font-pixel text-[clamp(2.4rem,6vw,4.5rem)] leading-[0.92] tracking-[-0.06em] text-balance">{firstFailed || run.status === "failed" ? "This agent run failed." : run.finishedAt ? "This agent run finished." : "This agent run is in progress."}</h1>
          <p className="mt-3 break-all font-mono text-[12px] text-[#eceae3]/60">{run.runId}</p>
          <dl className={`mt-8 grid gap-px bg-[#eceae3]/30 ${run.totalCost ? "grid-cols-2 md:grid-cols-4" : "grid-cols-3"} ${BOX}`}>
            <Stat label="Status" value={<span className="capitalize">{run.status}</span>} />
            {run.totalCost ? <Stat label="Total cost" value={run.totalCost} /> : null}
            <Stat label="Steps" value={String(run.spanCount)} />
            <Stat label="Duration" value={duration === null ? "Running" : formatDuration(duration)} />
          </dl>
          {run.primaryModel ? <p className="mt-4 font-mono text-[11px] text-[#eceae3]/60">Main model: {run.primaryModel}</p> : null}
          {firstFailed ? (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-2 border-[#f4d44d] px-4 py-3">
              <p className="min-w-0 truncate font-mono text-[12px] text-[#f4d44d]">{failedCount} failed step{failedCount === 1 ? "" : "s"}{firstFailed.errorMessage ? `: ${firstFailed.errorMessage.slice(0, 90)}` : ""}</p>
              <button type="button" onClick={() => showStep(firstFailed.spanId)} className={`h-8 shrink-0 border-2 border-[#f4d44d] px-3 font-mono text-[10px] uppercase text-[#f4d44d] transition-colors hover:bg-[#f4d44d] hover:text-[#090909] ${ring}`}>Show failing step</button>
            </div>
          ) : null}
        </section>}

        {unavailable ? <p className="border-2 border-[#eceae3]/40 p-4 font-mono text-[11px] text-[#eceae3]/70">The steps could not be loaded right now. Try again in a minute.</p> : null}

        <section className={BOX}>
          {failure ? (
            <>
              <h2 className="flex flex-wrap justify-between gap-x-6 gap-y-1 border-b-2 border-[#eceae3] px-5 py-3 text-[14px]">
                <span className="font-semibold text-white">What happened</span>
                <span className="min-w-0 font-mono text-[12px] text-[#eceae3]/70 [overflow-wrap:anywhere]">{[runName, `${run.spanCount} step${run.spanCount === 1 ? "" : "s"}`, duration === null ? "still running" : formatDuration(duration)].filter(Boolean).join(", ")}</span>
              </h2>
              {failure.request ? <p className="border-b border-[#eceae3]/20 px-5 py-3 text-[14px] leading-6 [overflow-wrap:anywhere]"><span className="text-[#eceae3]/60">The agent was asked: </span>{failure.request}</p> : null}
            </>
          ) : <h2 className="border-b-2 border-[#eceae3] px-5 py-3 font-mono text-[10px] uppercase tracking-[0.16em]">Steps, in order</h2>}
          <ol className="divide-y divide-[#eceae3]/20">
            {spans.map((span) => {
              const isOpen = open.includes(span.spanId);
              const failed = failures.has(span.spanId);
              return (
                <li key={span.spanId} id={`shared-step-${span.spanId}`}>
                  <button type="button" onClick={() => setOpen(isOpen ? open.filter((id) => id !== span.spanId) : failure ? [...open, span.spanId] : [span.spanId])} aria-expanded={isOpen}
                    className={`group flex w-full items-center gap-3 px-5 py-3 text-left transition-colors hover:bg-[#eceae3] hover:text-[#090909] ${isOpen ? "bg-[#eceae3]/10" : ""} ${ring}`}
                    style={{ paddingLeft: `${20 + depthOf(span, byId) * 18}px` }}>
                    {isOpen ? <ChevronDown className="size-4 shrink-0" /> : <ChevronRight className="size-4 shrink-0" />}
                    {span.spoken?.length && !failed ? null : <span className={cn("shrink-0 border px-2 py-0.5 font-mono text-[10px] uppercase", failed ? failure ? "border-[#ff6b6b] text-[#ff8a8a] group-hover:border-[#b3261e] group-hover:text-[#b3261e]" : "border-[#f4d44d] bg-[#f4d44d] text-[#090909]" : "border-current opacity-80")}>{failed && failure ? "Failed" : span.spanType}</span>}
                    {span.spoken?.length ? (
                      <span className="min-w-0 flex-1 space-y-1 text-[14px] leading-6">{span.spoken.map((line) => <span key={line.who} className="block break-words"><span className="font-mono text-[11px] opacity-70">{line.who}: </span>{line.text}</span>)}</span>
                    ) : <span className="min-w-0 flex-1 truncate font-mono text-[12px]">{span.label}</span>}
                    {failure ? null : <span className="hidden h-1.5 w-24 bg-[#eceae3]/15 sm:block"><span className="block h-full bg-[#f4d44d] group-hover:bg-[#090909]" style={{ width: `${Math.max(4, (span.latencyMs / maxLatency) * 100)}%` }} /></span>}
                    <span className="shrink-0 font-mono text-[11px] opacity-70">{formatDuration(span.latencyMs)}</span>
                    {span.cost && !(failure && /^\$0(?:\.0+)?$/.test(span.cost)) ? <span className="hidden shrink-0 font-mono text-[11px] opacity-70 sm:inline">{span.cost}</span> : null}
                  </button>
                  {isOpen ? (
                    <div className="space-y-4 border-t border-[#eceae3]/20 bg-[#eceae3]/[0.04] px-5 py-4">
                      {span.errorMessage ? <Payload title="Error" body={span.errorMessage} /> : null}
                      {span.errorMessage || span.input || span.output || !failure ? null : <p className="text-[13px] text-[#eceae3]/60">Nothing to show for this step.</p>}
                      <Payload title="Input" body={pretty(span.input)} />
                      <Payload title="Output" body={pretty(span.output)} />
                      {span.inputTokens || span.outputTokens ? <p className="font-mono text-[11px] text-[#eceae3]/60">{span.inputTokens} tokens in · {span.outputTokens} tokens out</p> : null}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ol>
        </section>
        <div className="flex flex-col gap-3 border-t-2 border-[#eceae3]/20 pt-6 sm:flex-row sm:items-center sm:justify-between">
          <p className="max-w-xl text-sm leading-relaxed text-[#eceae3]/70">Made with Uncoil, which records every step, cost and failure of an AI agent. Two lines of code, free to start.</p>
          <Link href={signup} className={`font-mono text-[11px] uppercase tracking-[0.14em] text-[#f4d44d] underline underline-offset-4 hover:text-[#fff4b5] ${ring}`}>Try it free</Link>
        </div>
        {failure ? <p className="text-[13px] leading-5 text-[#eceae3]/60">Anyone with this link can read this page{expiresAt ? ` until ${day(expiresAt, "long")}` : ""}. Keys, emails, phone and card numbers that Uncoil recognizes are hidden. The person who sent it can turn it off {expiresAt ? "sooner" : "at any time"}.</p>
          : <p className="font-mono text-[10px] text-[#eceae3]/50">Shared with a private link. The owner can turn it off at any time.</p>}
      </div>
    </main>
  );
}

const code = "font-mono text-[0.94em] tracking-[-0.03em]";

function Sentence({ parts, onOpenStep }: { parts: SentencePart[]; onOpenStep?: (id: string) => void }) {
  return parts.map((part, i) => typeof part === "string" ? <span key={i}>{part}</span>
    : "code" in part ? <span key={i} className={onOpenStep && code}>{part.code}</span>
      : onOpenStep ? <button key={i} type="button" title="Show this step" onClick={() => onOpenStep(part.step)} className={`${code} text-left [overflow-wrap:anywhere] ${textButton}`}>{part.name}</button> : <span key={i}>{part.name}</span>);
}

/** The top of a failed run's page: what broke, why, and a button that hands it to a coding agent. */
function WhatBroke({ failure, others, onOpenStep }: { failure: SharedFailure; others: number; onOpenStep: (id: string) => void }) {
  const [said, setSaid] = useState("");
  const { text, longText = text, calm } = failure;
  const pasteIt = "Paste it into any coding tool, in the agent's folder.";
  const blocked = "Your browser didn't allow copying.";
  const openTool = async (tool: Tool) => {
    if (!text) return;
    const { copied, cut } = await openInTool(tool, text, undefined, longText);
    if (!copied) setSaid(`${cut ? "The text was too long to type in." : "Nothing opened, or text missing?"} Pick Copy fix under the arrow and paste it into any coding tool.`);
    else setSaid(cut ? `The text was too long to type in, so it is copied. Paste it into ${tool.name} and press Enter.` : `${tool.name} opens with this failure typed in. Nothing opened, or text missing? It is copied too. ${pasteIt}`);
  };
  const copy = async () => { if (longText) setSaid(await copyText(longText) ? `The fix text is copied. ${pasteIt}` : blocked); };
  const yellow = `inline-flex h-12 items-center justify-center bg-[#f4d44d] text-[16px] font-semibold text-[#090909] transition-colors hover:bg-[#fff4b5] ${ring}`;
  return (
    <section aria-label="Fix this run">
      <p className="font-mono text-[12px] leading-5 text-[#eceae3]/70">{calm ? "Someone sent you a run of an AI agent where a step failed, so you can fix it" : "Someone sent you a failed run of an AI agent, so you can fix it"}</p>
      <h1 className="mt-4 font-pixel text-[clamp(2.1rem,5.4vw,4rem)] leading-[0.98] tracking-[-0.05em] text-balance text-white [overflow-wrap:anywhere]" style={{ textTransform: "none" }}><Sentence parts={failure.title} /></h1>
      <p className="mt-4 max-w-2xl text-[17px] leading-[27px] [overflow-wrap:anywhere]"><Sentence parts={failure.line} onOpenStep={onOpenStep} />{others ? ` ${others} more step${others === 1 ? "" : "s"} failed.` : null}</p>
      {text ? (
        <>
          <div className="mt-7">
            <FixButton onCopy={() => void copy()} onOpen={(tool) => void openTool(tool)} iconClassName="size-[17px]" align="start"
              className={`${yellow} gap-2 px-6 max-sm:w-full`} arrowClassName={`${yellow} w-12 border-l border-[#090909]/30`} wrapClassName="shadow-[5px_5px_0_#eceae3]" />
          </div>
          <p className="mt-5 max-w-3xl text-[14px] leading-[22px] text-[#eceae3]/70">
            <span className="max-sm:hidden">Copy the text, or let the arrow open your coding tool with it typed in. Then press Enter there, in the agent&apos;s folder.</span><span className="sm:hidden">Paste it into your coding tool in the agent&apos;s folder. On a computer, this page can open the tool for you.</span> You don&apos;t need an Uncoil account. Only do this if you know who sent you the link.
          </p>
          <p role="status" className="mt-2 text-[14px] leading-[22px] text-[#f4d44d] empty:hidden">{said}</p>
        </>
      ) : null}
    </section>
  );
}

function Stat({ label, value }: { label: string; value: React.ReactNode }) {
  return <div className="bg-[#090909] p-4"><dt className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#eceae3]/60">{label}</dt><dd className="mt-2 font-mono text-lg">{value}</dd></div>;
}

function Payload({ title, body }: { title: string; body: string }) {
  if (!body) return null;
  return <div><p className="mb-1 font-mono text-[10px] uppercase tracking-[0.16em] text-[#eceae3]/60">{title}</p><pre className="max-h-80 overflow-auto whitespace-pre-wrap break-words border-2 border-[#eceae3]/30 bg-[#090909] p-3 font-mono text-[11px] leading-relaxed">{body}</pre></div>;
}
