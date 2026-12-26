"use client";

import type { SpokenLine } from "@/lib/voice-calls/spoken";
import { failedStepIds } from "@/lib/failed-steps";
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

export function SharedTraceView({ run, spans, unavailable }: { run: SharedRun; spans: SharedSpan[]; unavailable: boolean }) {
  const byId = new Map(spans.map((span) => [span.spanId, span]));
  const duration = run.finishedAt ? new Date(run.finishedAt).getTime() - new Date(run.startedAt).getTime() : null;
  const maxLatency = Math.max(1, ...spans.map((span) => span.latencyMs));
  const failures = failedStepIds(spans, (span) => span.failed ?? (span.spanType === "error" || Boolean(span.errorMessage)));
  const firstFailed = spans.find((span) => failures.has(span.spanId));
  const failedCount = failures.size;
  const [open, setOpen] = useState<string | null>(firstFailed?.spanId ?? spans[0]?.spanId ?? null);
  const [copied, setCopied] = useState(false);
  const marketing = process.env.NEXT_PUBLIC_MARKETING_ORIGIN || "https://www.uncoil.dev";

  async function copyLink() {
    try { await navigator.clipboard.writeText(window.location.href); setCopied(true); window.setTimeout(() => setCopied(false), 1600); } catch { /* the address bar still works */ }
  }

  function jumpToFailure() {
    if (!firstFailed) return;
    setOpen(firstFailed.spanId);
    window.requestAnimationFrame(() => document.getElementById(`shared-step-${firstFailed.spanId}`)?.scrollIntoView({ behavior: "smooth", block: "center" }));
  }

  const BOX = "border-2 border-[#eceae3] shadow-[6px_6px_0_#eceae3]/25";
  const ring = "focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-[#f4d44d]";
  const signup = `${marketing}/cloud?next=/sign-up`;

  return (
    <main className="min-h-screen bg-[#090909] text-[#eceae3]">
      <header className="border-b-2 border-[#eceae3]/20">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-5 py-4">
          <Link href={marketing} className={`font-pixel text-2xl tracking-[-0.06em] ${ring}`}>uncoil</Link>
          <div className="flex items-center gap-2 sm:gap-4">
            <span className="hidden items-center gap-2 font-mono text-[10px] uppercase tracking-[0.16em] text-[#eceae3]/60 md:flex"><Lock className="size-3" />Shared read-only trace</span>
            <button type="button" onClick={() => void copyLink()} className={`flex h-9 items-center gap-2 border-2 border-[#eceae3] px-3 font-mono text-[11px] uppercase transition-colors hover:bg-[#eceae3] hover:text-[#090909] ${ring}`}>{copied ? <Check className="size-3" /> : <Copy className="size-3" />}{copied ? "Copied" : "Copy link"}</button>
          </div>
        </div>
      </header>
      <div className="mx-auto max-w-5xl space-y-8 px-5 py-10 md:py-14">
        <section>
          <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#eceae3]/60">A run someone shared with you</p>
          <h1 className="mt-3 font-pixel text-[clamp(2.4rem,6vw,4.5rem)] leading-[0.92] tracking-[-0.06em] text-balance">{firstFailed ? "This agent run failed." : run.finishedAt ? "This agent run finished." : "This agent run is in progress."}</h1>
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
              <button type="button" onClick={jumpToFailure} className={`h-8 shrink-0 border-2 border-[#f4d44d] px-3 font-mono text-[10px] uppercase text-[#f4d44d] transition-colors hover:bg-[#f4d44d] hover:text-[#090909] ${ring}`}>Show failing step</button>
            </div>
          ) : null}
        </section>

        {unavailable ? <p className="border-2 border-[#eceae3]/40 p-4 font-mono text-[11px] text-[#eceae3]/70">The steps could not be loaded right now. Try again in a minute.</p> : null}

        <section className={BOX}>
          <h2 className="border-b-2 border-[#eceae3] px-5 py-3 font-mono text-[10px] uppercase tracking-[0.16em]">Steps, in order</h2>
          <ol className="divide-y divide-[#eceae3]/20">
            {spans.map((span) => {
              const isOpen = open === span.spanId;
              const failed = failures.has(span.spanId);
              return (
                <li key={span.spanId} id={`shared-step-${span.spanId}`}>
                  <button type="button" onClick={() => setOpen(isOpen ? null : span.spanId)} aria-expanded={isOpen}
                    className={`group flex w-full items-center gap-3 px-5 py-3 text-left transition-colors hover:bg-[#eceae3] hover:text-[#090909] ${isOpen ? "bg-[#eceae3]/10" : ""} ${ring}`}
                    style={{ paddingLeft: `${20 + depthOf(span, byId) * 18}px` }}>
                    {isOpen ? <ChevronDown className="size-4 shrink-0" /> : <ChevronRight className="size-4 shrink-0" />}
                    {span.spoken?.length && !failed ? null : <span className={cn("shrink-0 border px-2 py-0.5 font-mono text-[10px] uppercase", failed ? "border-[#f4d44d] bg-[#f4d44d] text-[#090909]" : "border-current opacity-80")}>{span.spanType}</span>}
                    {span.spoken?.length ? (
                      <span className="min-w-0 flex-1 space-y-1 text-[14px] leading-6">{span.spoken.map((line) => <span key={line.who} className="block break-words"><span className="font-mono text-[11px] opacity-70">{line.who}: </span>{line.text}</span>)}</span>
                    ) : <span className="min-w-0 flex-1 truncate font-mono text-[12px]">{span.label}</span>}
                    <span className="hidden h-1.5 w-24 bg-[#eceae3]/15 sm:block"><span className="block h-full bg-[#f4d44d] group-hover:bg-[#090909]" style={{ width: `${Math.max(4, (span.latencyMs / maxLatency) * 100)}%` }} /></span>
                    <span className="shrink-0 font-mono text-[11px] opacity-70">{formatDuration(span.latencyMs)}</span>
                    {span.cost ? <span className="hidden shrink-0 font-mono text-[11px] opacity-70 sm:inline">{span.cost}</span> : null}
                  </button>
                  {isOpen ? (
                    <div className="space-y-4 border-t border-[#eceae3]/20 bg-[#eceae3]/[0.04] px-5 py-4">
                      {span.errorMessage ? <Payload title="Error" body={span.errorMessage} /> : null}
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
        <p className="font-mono text-[10px] text-[#eceae3]/50">Shared with a private link. The owner can turn it off at any time.</p>
      </div>
    </main>
  );
}

function Stat({ label, value }: { label: string; value: React.ReactNode }) {
  return <div className="bg-[#090909] p-4"><dt className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#eceae3]/60">{label}</dt><dd className="mt-2 font-mono text-lg">{value}</dd></div>;
}

function Payload({ title, body }: { title: string; body: string }) {
  if (!body) return null;
  return <div><p className="mb-1 font-mono text-[10px] uppercase tracking-[0.16em] text-[#eceae3]/60">{title}</p><pre className="max-h-80 overflow-auto whitespace-pre-wrap break-words border-2 border-[#eceae3]/30 bg-[#090909] p-3 font-mono text-[11px] leading-relaxed">{body}</pre></div>;
}
