"use client";

import Link from "next/link";
import Image from "next/image";
import { tokensPerSecond } from "@/lib/trace-steps";
import { contextUsage, formatContextUsage } from "@/lib/trace-context-usage";
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { markFailedRunSeen } from "@/components/dashboard/sidebar-extras";
import { idsWithFailedDescendant } from "@/lib/trace-failed-descendants";
import { buildSpanTree, type SpanTreeNode } from "@/lib/uncoil-ports/treeBuilding";
import { criticalSteps, slowestStep, timeOutsideSteps } from "@/lib/trace-critical-path";
import { failedStepIds } from "@/lib/failed-steps";
import { endingFailure, passesOnError } from "@/lib/ending-failure";
import { runRecovered, runRunning, runUnfinished, hungStepId, runEndedFailed, argKeyDrift, type ArgKeyDrift, chatMessages, compactNumber, costNote, costText, imageDataUrl, missingImageNote, parseImageAttachments, type ImageAttachment, contentNotRecorded, listPriced, LIST_PRICE_NOTE, unknownCostStep, NO_PRICE_NOTE, NO_PRICE, NO_TOKENS, NO_TOKENS_NOTE, sentNoTokens, runSentNoTokens, hiddenErrorReason, outputRepeatsError, downloadFile, formatCost, formatDuration, formatTime, callInput, parsePayload, traceJson, traceLinkUrl, editorRunUrl, isMalformedJson, finishReason, costShareLabel, firstProblemSpan, type ProblemReason, agentPrefixedName, unchangedPrefix, toolSchemaEstimate, detectPersonalData, tokenSplit, runTokenSplit } from "./format";


import { STATUS_LABELS } from "./status-cell";
import { MessageMarkdown } from "./message-markdown";
import { detectRetries } from "@/lib/trace-retries";
import { retiredModelNote } from "@/lib/retired-models";
import { modelWhatIf } from "@/lib/trace-model-what-if";
import { playgroundReplayHref, replayFromStep, stashReplay } from "./replay";
import { AskAiPanel } from "./ask-ai-panel";
import { askAssistant } from "@/lib/assistant-ask";
import { useAiAnswers } from "@/hooks/use-hosted-ai";
import { setOpenRun, type OpenRun } from "@/lib/open-run";
import { centeredScrollTop, stepRowPx, useStepWindow, WINDOW_FROM } from "./step-window";
import { rememberedSpans, rememberSpans, spansUrl, takeSpans } from "./span-prefetch";
import { buildFixPrompt, fixPromptText, type FixPromptSpan } from "@/lib/fix-prompt";
import { askedOf, requestOf, userTurns, type Asked } from "@/lib/fix-prompt-steps";
import { failureLine, safeToShow } from "@/lib/failure-line";
import { ownCodeFile } from "@/lib/own-code-file";
import { isWriteTool } from "@/lib/evidence-classifier";
import { isMaskedText } from "@/lib/masked-text";
import { pruneEmpty, isEmptyToolResult } from "../collapsible-payload.helpers";
import { copyText } from "@/lib/clipboard";
import { findStuckEnding } from "@/lib/trace-loops";
import { failedOrTimedOut as isFailed, laterSuccessAfterUncertain, recoveredFailures, runEndedWell } from "@/lib/step-fix";
import { FixBox } from "./fix-box";
import { FollowedFixStrip, type StripFailure } from "./fix-strip";
import { LikelyCause } from "./likely-cause";
import { RunInvestigationPanel, StaticRunInvestigation } from "./run-investigation";
import { FeedbackCell, useFeedback } from "./feedback";
import { withAncestors } from "@/lib/trace-flow";
import { spansToJsonl } from "@/lib/trace-jsonl";
import { escapeSearch } from "./search-escape";
import { ShareTraceButton } from "../share-trace-button";
import { RunRecoveredBadge } from "../run-recovered-badge";
import { KeepRunButton } from "../keep-run-button";
import { DeleteRunButton } from "../delete-run-button";
import { AddToTestSetButton, runInputForTestSet, suggestedRequest } from "../add-to-test-set-button";
import { DEMO_PROJECT_ID } from "@/lib/demo/demo-config";
import { toggleStarred, useStarred } from "./starred";
import { ContextGrowth } from "./context-growth";
import { classifyRepeatedCalls } from "@/lib/evidence-classifier";
import { isInternalCall } from "@/lib/internal-calls";
import { spokenLines } from "@/lib/voice-calls/spoken";
import { findSaidDoneDidNothing } from "@/lib/said-done";
import type { SentencePart } from "@/lib/cause-from-steps";
import { stepKind, TraceGraph, TraceTimeline, TypeIcon } from "./trace-views";

type Span = {
  spanId: string; parentSpanId: string; spanType: string; createdAt: string; latencyMs: number; costUsd: number;
  modelId?: string; toolName?: string; traceName?: string; input?: string; output?: string; metadata?: string;
  inputTokens?: number; outputTokens?: number; ttftMs?: number; retryCount?: number; errorType?: string; errorMessage?: string;
  environment?: string; release?: string; promptVersionId?: string; endUserId?: string; sessionId?: string; tags?: string[];
  stackTrace?: string; timedOut?: boolean; attachments?: string;
};
type Summary = { traceName: string; durationMs: number; totalCostUsd: number; unknownCostSteps?: number; inputTokens: number; outputTokens: number; endUserId: string; sessionId: string; tags: string[]; errorCount: number; recovered?: number | boolean; running?: number | boolean; unfinished?: number | boolean; status?: string; ok?: boolean } | undefined;

const STEP_FILTERS = [
  { id: "all", label: "All" }, { id: "llm", label: "LLM" }, { id: "tool", label: "Tools" }, { id: "error", label: "Errors" },
] as const;
type StepFilter = (typeof STEP_FILTERS)[number]["id"];

export const TRACE_VIEWS = [{ id: "tree", label: "Tree" }, { id: "timeline", label: "Timeline" }, { id: "graph", label: "Graph" }] as const;
export type TraceView = (typeof TRACE_VIEWS)[number]["id"];

function matchesFilter(span: Span, filter: StepFilter, failures: Set<string>) {
  const type = stepKind(span.spanType);
  if (filter === "error") return failures.has(span.spanId);
  if (filter === "llm") return type === "llm";
  if (filter === "tool") return type === "tool" || type === "retrieval";
  return true;
}

export function visibleStepId(requested: string | null, visible: ReadonlyMap<string, unknown>, failure: string | null) {
  return requested && visible.has(requested) ? requested : failure ?? visible.keys().next().value ?? null;
}

const MAX_REQUEST = 80;
const REPOSITORY = /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/;

/** What the strip above a run says about the step that broke it, and the text it hands to a coding agent. */
export function stripFailure(spans: FixPromptSpan[], problem: { spanId: string; reason: ProblemReason; endedRun?: boolean }, run: {
  /** Steps that failed besides this one. */
  others: number;
  tags?: string[]; after?: "went on" | "running"; textFor: (prompt: string) => string;
  /** The name the page shows for a step, so the strip and the list use the same one. */
  nameOf: (stepId: string) => string;
}): StripFailure | null {
  const ordered = [...spans].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const step = ordered.find((span) => span.spanId === problem.spanId);
  if (!step) return null;
  const name = { step: step.spanId, name: run.nameOf(step.spanId) };
  if (problem.reason !== "error") {
    const what = { "empty-output": " came back empty", "invalid-json": " returned broken JSON", "error-result": " gave back an error as its result" }[problem.reason];
    return { title: [name, what], line: ["It didn't report an error, so the agent may have gone on without noticing."], others: 0, calm: true };
  }
  const prompt = buildFixPrompt(spans, step.spanId);
  // An agent can report the error at the end and still do other things first.
  const last = !ordered.some((span) => span.parentSpanId && span.createdAt > step.createdAt);
  const request = userTurns(ordered) > 1 ? "" : safeToShow(requestOf(ordered));
  const repository = run.tags?.find((tag) => tag.startsWith("github:"))?.slice("github:".length) ?? "";
  const said = failureLine(ordered, step, run.after ?? (problem.endedRun && last ? "ended" : "unknown"));
  const asShown = (parts: SentencePart[]) => parts.map((part) => (typeof part === "object" && "step" in part ? { ...part, name: run.nameOf(part.step) } : part));
  return {
    title: asShown(said.title), line: asShown(said.line), others: run.others, calm: Boolean(run.after), text: prompt ? run.textFor(prompt) : undefined,
    file: ownCodeFile(step.stackTrace) || undefined, repository: REPOSITORY.test(repository) ? repository : undefined,
    // A cut, masked or structured request is not something to type again, and one turn of a longer chat means nothing alone.
    request: request && request.length <= MAX_REQUEST && !isMaskedText(request) && !/^[[{]|\[truncated/.test(request) ? request : undefined,
    changes: step.toolName && isWriteTool(step.toolName) ? name.name : undefined,
  };
}

function sameSpan(a: Span, b: Span) {
  const x = a as unknown as Record<string, unknown>;
  const y = b as unknown as Record<string, unknown>;
  for (const key of new Set([...Object.keys(x), ...Object.keys(y)])) {
    if (x[key] === y[key]) continue;
    const p = x[key], q = y[key];
    if (Array.isArray(p) && Array.isArray(q) && p.length === q.length && p.every((item, i) => item === q[i])) continue;
    return false;
  }
  return true;
}

/** True when both lists hold the same steps with identical field values, in the same order. */
export function sameSpans(a: Span[], b: Span[]) {
  return a.length === b.length && a.every((span, i) => sameSpan(span, b[i]!));
}

/** Keeps the current list (same reference) when the incoming data is identical, otherwise takes the incoming list. */
export function keepSpans(current: Span[] | null, next: Span[]) {
  return current && sameSpans(current, next) ? current : next;
}

/** A run may read the same thing a few times on purpose. The Failures page counts from the same number. */
const REPEATS_WITHOUT_ERROR = 5;

/**
 * The header chip for repeated calls. It follows the shared classifier: only identical calls with known equal
 * inputs and outputs count, and a group the classifier reads as possible polling is left out.
 */
export function repeatedCallChip(spans: Span[]) {
  const items = classifyRepeatedCalls(spans.map((span) => ({ ...span, createdAt: toIso(span.createdAt) })));
  const polling = new Set(items.filter((item) => item.kind === "polling").flatMap((item) => item.spanIds));
  const best = items
    .filter((item) => item.kind === "identical_repeat" && !item.spanIds.some((id) => polling.has(id)))
    .sort((a, b) => b.spanIds.length - a.spanIds.length)[0];
  if (!best) return undefined;
  const ordered = spans.map((span) => ({ ...span, createdAt: toIso(span.createdAt) })).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const stuck = spans.some(isFailed) ? null : findStuckEnding(ordered);
  return { toolName: best.tool ?? "", count: best.spanIds.length, spanIds: best.spanIds, stuck: Boolean(stuck && best.spanIds.includes(stuck.spanIds[0])) };
}

function earliestFailedId(list: Span[], failures: Set<string>) {
  return list.filter((span) => failures.has(span.spanId)).sort((x, y) => toIso(x.createdAt).localeCompare(toIso(y.createdAt)))[0]?.spanId ?? null;
}

function spanName(span: Span) {
  return agentPrefixedName(span.toolName || span.modelId || span.traceName || span.spanType || "span", span.spanType, span.metadata);
}

/** Copies text and flags success for a moment; a blocked clipboard leaves the flag untouched. */
export async function copyWithFlag(text: string, setFlag: (on: boolean) => void) {
  if (!(await copyText(text))) return false;
  setFlag(true);
  setTimeout(() => setFlag(false), 1200);
  return true;
}

/** The run status shown as a badge on phones: the stored status when there is one, otherwise what the error count and ok flag say. */
export function traceStatusLabel(summary: Summary): string | null {
  if (!summary) return null;
  const status = (summary.status ?? "").trim().replace(/[_-]+/g, " ");
  if (runRunning(summary)) return summary.errorCount > 0 ? `${STATUS_LABELS.running} · ${STATUS_LABELS.failedSteps(summary.errorCount)}` : STATUS_LABELS.running;
  if (summary.errorCount > 0 && runRecovered(summary)) return STATUS_LABELS.failedSteps(summary.errorCount);
  if (summary.errorCount > 0 || summary.ok === false) return STATUS_LABELS.errors(Math.max(1, summary.errorCount));
  if (runUnfinished(summary)) return STATUS_LABELS.unfinished;
  if (status) return status.toLowerCase() === "completed" ? STATUS_LABELS.completed : status.toLowerCase();
  return STATUS_LABELS.completed;
}

/** Closes the panel on the list of runs that failed the same way, or took the same steps when this run did not fail. */
function FindSimilarButton({ projectId, runId, className, onFilter }: { projectId: string; runId: string; className: string; onFilter: (key: string, value: string) => void }) {
  const [state, setState] = useState<"idle" | "busy" | "none" | "error">("idle");
  async function find() {
    setState("busy");
    try {
      const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/runs/${encodeURIComponent(runId)}/similar`, { cache: "no-store" });
      if (!response.ok) throw new Error("failed");
      const { filter } = (await response.json()) as { filter: { key: string; value: string } | null };
      if (!filter) { setState("none"); return; }
      setState("idle");
      onFilter(filter.key, filter.value);
    } catch { setState("error"); }
  }
  return (
    <button type="button" onClick={() => void find()} disabled={state === "busy"} title="Lists runs that failed at the same step with the same error, or took the same steps. No AI call."
      className={`${className} disabled:opacity-60`}>
      {state === "busy" ? "Finding…" : state === "none" ? "No similar runs" : state === "error" ? "Try again" : "Find similar runs"}
    </button>
  );
}

const INSIDE_NOTE = "What the steps inside this one cost together, and their share of this run's cost";

/**
 * What the steps below each step cost together, such as every model call in one try of a check. Only for steps with no cost
 * of their own, and not for a root that holds the whole run, since the run's total is already in the header.
 */
function costsInside(roots: SpanTreeNode[], spans: Map<string, Span>, runCost: number) {
  const order = [...roots];
  for (let i = 0; i < order.length; i++) for (const child of order[i].children) order.push(child);
  const unpriced = new Map<string, number>(), result = new Map<string, string>();
  for (const node of order.reverse()) {
    const span = spans.get(node.id), below = node.children.reduce((sum, child) => sum + unpriced.get(child.id)!, 0);
    unpriced.set(node.id, below + (span && unknownCostStep(span) ? 1 : 0));
    const usd = node.totalCost ?? 0;
    if (!usd || !node.children.length || Number(span?.costUsd) || (!node.depth && usd >= runCost * 0.999)) continue;
    const share = below ? "" : costShareLabel(usd, runCost);
    result.set(node.id, `${costText(usd, below)} inside${share ? ` · ${share}` : ""}`);
  }
  return result;
}

/**
 * One row of the step tree. Memoised so picking a step re-renders only the two rows whose selection changed,
 * which keeps clicks fast on traces with hundreds of steps.
 */
const StepRow = memo(function StepRow({ node, span, failed, depth, toggleable, collapsed, failedInside, retryOf, selected, runCost, costInside, onToggle, onSelect, position, total }: {
  position: number; total: number; node: SpanTreeNode; span: Span; failed: boolean; depth: number; toggleable: boolean; collapsed: boolean; failedInside: boolean; retryOf?: number;
  selected: boolean; runCost: number; costInside?: string; onToggle: (id: string) => void; onSelect: (id: string) => void;
}) {
  const tokenCount = Number(span.inputTokens) + Number(span.outputTokens);
  const share = costShareLabel(Number(span.costUsd), runCost);
  const spoken = spokenLines(span);
  // A long run draws only the rows in view and counts on every row being equally high, so there the words share the line with the time.
  const oneLine = total > WINDOW_FROM;
  return (
    <li id={`step-${node.id}`} aria-posinset={position} aria-setsize={total} className={`[contain-intrinsic-size:auto_44px] [content-visibility:auto] ${oneLine ? "sm:h-[var(--step-row,46px)]" : ""}`}>
      <div className={`relative flex items-start pr-2 ${selected ? "bg-[#161B22] shadow-[inset_3px_0_0_#F4D44D]" : "hover:bg-[#12161C]"}`} style={{ paddingLeft: 6 + depth * 14 }}>
        {Array.from({ length: depth }, (_, level) => <span key={level} aria-hidden="true" className="absolute inset-y-0 border-l border-[#1F242C]" style={{ left: 14 + level * 14 }} />)}
        {toggleable ? (
          <button type="button" aria-label={collapsed ? "Expand" : "Collapse"} aria-expanded={!collapsed} onClick={() => onToggle(node.id)} className="mt-1 h-5 w-4 shrink-0 text-[10px] max-sm:mt-0 max-sm:h-10 max-sm:w-8 text-[#6B7380] hover:text-white">{collapsed ? "▸" : "▾"}</button>
        ) : <span className="w-4 shrink-0" />}
        <button type="button" onClick={() => onSelect(node.id)} aria-label={[
          node.name, (span.spanType || "span").toLowerCase(), failed ? "failed" : "", formatDuration(span.latencyMs),
          retryOf ? `Retry of step ${retryOf}` : "", collapsed && failedInside ? "Contains a failed step" : "",
          Number(span.costUsd) ? formatCost(Number(span.costUsd)) : costInside ?? "", tokenCount ? `${compactNumber(tokenCount)} tok` : "",
          failed && span.errorType ? span.errorType : "", ...spoken.map((line) => `${line.who}: ${line.text}`),
        ].filter(Boolean).join(", ")} aria-current={selected ? "true" : undefined} className="flex min-w-0 flex-1 flex-col py-1 pl-1 text-left max-sm:min-h-10 max-sm:justify-center">
          <span className="flex min-w-0 items-center gap-1.5">
            <TypeIcon type={span.spanType} failed={failed} size={13} />
            <span className={`truncate ${failed ? "text-[#FF8A8A]" : "text-[#E6E9EE]"}`}>{node.name}</span>
            <span className="sr-only">{(span.spanType || "span").toLowerCase()}</span>
            {collapsed && failedInside ? <span role="img" aria-label="Contains a failed step" title="Contains a failed step" className="size-1.5 shrink-0 rounded-full bg-[#FF8A8A]" /> : null}
            {retryOf ? <span title="Repeats a call that failed earlier in this run" className="shrink-0 rounded bg-[#2A2410] px-1 text-[10px] text-[#F4D44D]">Retry of step {retryOf}</span> : null}
          </span>
          <span className="mt-0.5 flex min-w-0 items-center gap-2 max-sm:flex-wrap pl-[19px] font-mono text-[11px] text-[#8B93A1]">
            <span>{formatDuration(span.latencyMs)}</span>
            {Number(span.costUsd) ? <span>{formatCost(Number(span.costUsd))}{listPriced(span.metadata) ? <span title={LIST_PRICE_NOTE}> list price</span> : null}{share ? <span title="Share of this run's cost"> · {share}</span> : null}</span> : unknownCostStep(span) ? <span title={NO_PRICE_NOTE}>{NO_PRICE.toLowerCase()}</span> : sentNoTokens(span) ? <span title={NO_TOKENS_NOTE}>$0 · {NO_TOKENS}</span> : costInside ? <span title={INSIDE_NOTE}>{costInside}</span> : null}
            {tokenCount ? <span>{compactNumber(tokenCount)} tok</span> : null}
            {failed && span.errorType ? <span className="truncate text-[#FF8A8A]">{span.errorType}</span> : null}
            {oneLine && spoken.length ? <span className="min-w-0 flex-1 basis-0 truncate font-sans text-[#C9CED6]">{spoken.map((line) => `${line.who}: ${line.text}`).join(" · ")}</span> : null}
          </span>
          {oneLine ? null : spoken.map((line) => (
            <span key={line.who} className="mt-0.5 line-clamp-3 pl-[19px] text-[12.5px] leading-5 text-[#C9CED6]"><span className="text-[#8B93A1]">{line.who}: </span>{line.text}</span>
          ))}
        </button>
      </div>
    </li>
  );
});

/** Reads the open run own check results, so a completed run with a failed check still opens the investigation panel. Signed-in projects only: the demo never reaches it. */
function RunInvestigationWithChecks(props: React.ComponentProps<typeof RunInvestigationPanel>) {
  const runIds = useMemo(() => [props.runId], [props.runId]);
  const feedback = useFeedback(props.projectId, runIds, true);
  return <RunInvestigationPanel {...props} feedback={feedback} />;
}

export function TracePanel({ projectId, runId, summary, view, onView, onClose, onFilter, onStep, onOpenRun, hasPrev = true, hasNext = true, initialStepId, askQuestion }: {
  initialStepId?: string; askQuestion?: string; projectId: string; runId: string; summary: Summary; view: TraceView; onView: (view: TraceView) => void;
  onClose: () => void; onFilter: (key: string, value: string) => void; onStep: (delta: number) => void; onOpenRun?: (runId: string) => void; hasPrev?: boolean; hasNext?: boolean;
}) {
  // A trace opened in the last few minutes draws its steps at once; the read below replaces them with fresh ones.
  const [spans, setSpans] = useState<Span[] | null>(() => rememberedSpans<Span>(projectId, runId) ?? null);
  const [error, setError] = useState<string | null>(null);
  const [requestedId, setSelectedId] = useState<string | null>(initialStepId ?? null);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [copied, setCopied] = useState(false);
  const [jsonCopied, setJsonCopied] = useState(false);
  const [actionsOpen, setActionsOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const actionsBox = useRef<HTMLDivElement>(null);
  const actionsToggle = useRef<HTMLButtonElement>(null);
  const [attempt, setAttempt] = useState(0);

  // Marks the page while a trace is open so the floating Assistant button can step aside: Ask AI in the top row opens the same chat.
  useEffect(() => {
    document.body.setAttribute("data-trace-open", "");
    return () => document.body.removeAttribute("data-trace-open");
  }, []);

  // The More menu closes on Escape (focus returns to its button), and when a press or the keyboard focus lands outside it.
  useEffect(() => {
    if (!actionsOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      setActionsOpen(false);
      actionsToggle.current?.focus();
    };
    const onLeave = (event: Event) => {
      if (event.target instanceof Node && actionsBox.current?.contains(event.target)) return;
      setActionsOpen(false);
    };
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("pointerdown", onLeave);
    document.addEventListener("focusin", onLeave);
    return () => { document.removeEventListener("keydown", onKey, true); document.removeEventListener("pointerdown", onLeave); document.removeEventListener("focusin", onLeave); };
  }, [actionsOpen]);
  const [stepFilter, setStepFilter] = useState<StepFilter>("all");
  const [stepSearch, setStepSearch] = useState("");
  const [matchesOnly, setMatchesOnly] = useState(true);
  const [hideInternal, setHideInternal] = useState(false);
  // Signed-in projects ask the Assistant, which keeps one chat history for the project and reads the open run.
  // The public demo has no account for the Assistant to answer as, so it keeps the built-in run panel.
  const isDemo = projectId === DEMO_PROJECT_ID;
  const aiAnswers = useAiAnswers(projectId);
  const [side, setSide] = useState<"step" | "ask">(askQuestion && isDemo ? "ask" : "step");
  const asked = useRef<string | null>(null);
  const assistantRun = useRef<OpenRun>({ projectId, id: runId, name: summary?.traceName || "Run", failed: Boolean(summary && runEndedFailed(summary)) });
  useEffect(() => {
    if (!askQuestion || isDemo || !aiAnswers || asked.current === askQuestion) return;
    asked.current = askQuestion;
    askAssistant(askQuestion, assistantRun.current);
  }, [askQuestion, isDemo, aiAnswers]);

  useEffect(() => {
    let live = true;
    const controller = new AbortController();
    // The first load reuses the request started while the pointer rested on the row; Try again always asks afresh.
    const read = attempt
      ? fetch(`${spansUrl(projectId, runId)}?refresh=manual`, { cache: "no-store", signal: controller.signal }).then(async (response) => ({ ok: response.ok, status: response.status, body: await response.json() }))
      : takeSpans(projectId, runId);
    read
      .then(({ ok, status, body }) => {
        if (!ok) throw new Error(body.error ?? `Request failed (${status})`);
        return body as { spans: Span[]; unavailable?: boolean };
      })
      .then((body) => {
        if (!live) return;
        if (body.unavailable && !body.spans.length) throw new Error("Step data is temporarily unavailable.");
        rememberSpans(projectId, runId, body.spans);
        setSpans((current) => keepSpans(current, body.spans));
      })
      .catch((reason: unknown) => live && setError(reason instanceof Error ? reason.message : "Could not load this trace"));
    return () => { live = false; controller.abort(); };
  }, [projectId, runId, attempt]);

  // Live updates: a trace can keep gaining spans after it is opened. Poll with live=1 (the server skips its
  // Convex auth and cache work after a recent read) and only re-render when something changed. The interval
  // starts at 3s, doubles up to 30s while nothing changes or a poll fails, and drops back when spans arrive.
  useEffect(() => {
    const url = `/api/projects/${encodeURIComponent(projectId)}/runs/${encodeURIComponent(runId)}/spans?refresh=manual&live=1`;
    let delay = 3000;
    let lastSpans: Span[] | null = null;
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    const controller = new AbortController();
    const tick = async () => {
      if (stopped) return;
      if (!document.hidden) {
        try {
          const response = await fetch(url, { cache: "no-store", signal: controller.signal });
          const body = response.ok ? ((await response.json()) as { spans?: Span[] }) : null;
          if (stopped) return;
          const next = body?.spans;
          if (next?.length) {
            const previous = lastSpans;
            const changed = !previous || !sameSpans(previous, next);
            lastSpans = next;
            if (changed) { setSpans((current) => keepSpans(current, next)); rememberSpans(projectId, runId, next); }
            setError(null);
            delay = changed ? 3000 : Math.min(delay * 2, 30_000);
          } else {
            delay = Math.min(delay * 2, 30_000);
          }
        } catch {
          if (stopped) return;
          delay = Math.min(delay * 2, 30_000);
        }
      }
      if (!stopped) timer = setTimeout(tick, delay);
    };
    timer = setTimeout(tick, delay);
    return () => { stopped = true; controller.abort(); clearTimeout(timer); };
  }, [projectId, runId]);

  const internalCount = useMemo(() => (spans ?? []).filter(isInternalCall).length, [spans]);
  const shownSpans = useMemo(() => (hideInternal ? (spans ?? []).filter((span) => !isInternalCall(span)) : (spans ?? [])), [spans, hideInternal]);
  const bySpanId = useMemo(() => new Map(shownSpans.map((span) => [span.spanId, span])), [shownSpans]);
  const tree = useMemo(() => buildSpanTree(shownSpans.map((span) => ({
    spanId: span.spanId, parentSpanId: span.parentSpanId && bySpanId.has(span.parentSpanId) ? span.parentSpanId : "",
    spanType: span.spanType, name: spanName(span), createdAt: toIso(span.createdAt), latencyMs: Number(span.latencyMs ?? 0),
    costUsd: Number(span.costUsd ?? 0), modelId: span.modelId, toolName: span.toolName,
  }))), [shownSpans, bySpanId]);

  const failedInside = useMemo(() => idsWithFailedDescendant(tree.roots, (id) => { const span = bySpanId.get(id); return span ? isFailed(span) : false; }), [tree, bySpanId]);

  const drift = useMemo(() => argKeyDrift([...(spans ?? [])].sort((a, b) => toIso(a.createdAt).localeCompare(toIso(b.createdAt)))), [spans]);

  const rows = useMemo(() => {
    const out: SpanTreeNode[] = [];
    const stack = [...tree.roots].reverse();
    while (stack.length) {
      const node = stack.pop()!;
      out.push(node);
      if (!collapsed.has(node.id)) for (let i = node.children.length - 1; i >= 0; i--) stack.push(node.children[i]!);
    }
    return out;
  }, [tree, collapsed]);

  const failures = useMemo(() => failedStepIds(shownSpans, isFailed), [shownSpans]);
  const hasFailedStep = useMemo(() => (spans ?? []).some(isFailed), [spans]);
  useEffect(() => {
    if (hasFailedStep && !isDemo) markFailedRunSeen(projectId);
  }, [hasFailedStep, isDemo, projectId]);
  const filtering = stepFilter !== "all" || stepSearch.trim() !== "";
  const visibleRows = useMemo(() => {
    if (!filtering) return rows;
    const needle = stepSearch.trim().toLowerCase();
    const all: SpanTreeNode[] = [];
    const stack = [...tree.roots].reverse();
    while (stack.length) {
      const node = stack.pop()!;
      all.push(node);
      for (let i = node.children.length - 1; i >= 0; i--) stack.push(node.children[i]!);
    }
    const isMatch = (node: SpanTreeNode) => {
      const span = bySpanId.get(node.id);
      if (!span || !matchesFilter(span, stepFilter, failures)) return false;
      if (!needle) return true;
      return [node.name, span.spanType, span.toolName, span.modelId, span.input, span.output, span.errorMessage]
        .some((value) => typeof value === "string" && value.toLowerCase().includes(needle));
    };
    if (matchesOnly) return all.filter(isMatch);
    const keep = withAncestors(all, isMatch);
    return all.filter((node) => keep.has(node.id));
  }, [filtering, rows, tree, bySpanId, stepFilter, stepSearch, matchesOnly, failures]);
  const earliestFailure = useMemo(() => earliestFailedId(shownSpans, failures), [shownSpans, failures]);
  // The banner names the step that ended the run. It also covers runs with no error that returned an empty or malformed tool result.
  const problem = useMemo(() => {
    const normalized = shownSpans.map((span) => ({ ...span, createdAt: toIso(span.createdAt) }));
    const ending = endingFailure(normalized);
    if (ending) return { spanId: ending.step.spanId, reason: "error" as const, endedRun: ending.endedRun };
    const recoveredIds = recoveredFailures(normalized);
    return firstProblemSpan(normalized.filter((span) => !recoveredIds.has(span.spanId) && !failures.has(span.spanId) && !isFailed(span)));
  }, [shownSpans, failures]);
  // A run opens on the step the banner names. When every failure was retried past, it opens on the first of them.
  // A killed run opens on the innermost step that never finished, and one without errors that kept repeating a call on that call.
  const hungStep = useMemo(() => hungStepId(shownSpans.map((span) => ({ ...span, createdAt: toIso(span.createdAt) })), summary), [summary, shownSpans]);
  const loop = useMemo(() => repeatedCallChip(spans ?? []), [spans]);
  // An error on the agent itself, such as its turn limit, says less than the call it kept repeating until then.
  const lastTools = useMemo(() => (spans ?? []).filter((span) => stepKind(span.spanType) === "tool").sort((a, b) => toIso(a.createdAt).localeCompare(toIso(b.createdAt))).slice(-2).map((span) => span.spanId), [spans]);
  const repeatedToTheEnd = loop && loop.count >= 3 && lastTools.includes(loop.spanIds.at(-1)!) && problem?.reason === "error" && !bySpanId.get(problem.spanId)?.parentSpanId && !["tool", "llm"].includes(stepKind(bySpanId.get(problem.spanId)?.spanType ?? ""));
  const openingFailure = repeatedToTheEnd ? loop.spanIds[0] : problem?.reason === "error" ? problem.spanId : earliestFailure ?? hungStep ?? (loop && (loop.stuck || loop.count >= REPEATS_WITHOUT_ERROR) ? loop.spanIds[0] : undefined);
  const selectedId = visibleStepId(requestedId, bySpanId, openingFailure);
  const selected = selectedId ? bySpanId.get(selectedId) : undefined;
  const previousLlmInput = useMemo(() => {
    if (!selected) return undefined;
    const llm = (spans ?? []).filter((span) => stepKind(span.spanType) === "llm" && span.input).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const at = llm.findIndex((span) => span.spanId === selected.spanId);
    return stepKind(selected.spanType) === "llm" && at > 0 ? llm[at - 1].input : undefined;
  }, [spans, selected]);
  const retries = useMemo(() => detectRetries((spans ?? []).map((span) => ({
    spanId: span.spanId, parentSpanId: span.parentSpanId, spanType: span.spanType, createdAt: toIso(span.createdAt),
    name: spanName(span), input: span.input, errorType: span.errorType,
  }))), [spans]);
  const saidDone = useMemo(() => findSaidDoneDidNothing((spans ?? []).map((span) => ({
    spanId: span.spanId, spanType: span.spanType, createdAt: toIso(span.createdAt), output: span.output,
    failed: isFailed(span), contentRecorded: !contentNotRecorded(span.metadata),
  }))), [spans]);
  const slowest = useMemo(() => slowestStep(spans ?? []), [spans]);
  const outsideMs = useMemo(() => (summary && (runRunning(summary) || runUnfinished(summary)) ? null : timeOutsideSteps(spans ?? [])), [spans, summary]);
  const critical = useMemo(() => criticalSteps(spans ?? []), [spans]);
  const deadEnds = useMemo(() => shownSpans.filter((span) => stepKind(span.spanType) === "tool" && !isFailed(span) && !contentNotRecorded(span.metadata) && isEmptyToolResult(span.output)).length, [shownSpans]);
  const counts = useMemo(() => Object.fromEntries(STEP_FILTERS.map((filter) => [filter.id, shownSpans.filter((span) => matchesFilter(span, filter.id, failures)).length])) as Record<StepFilter, number>, [shownSpans, failures]);
  const problemId = problem?.spanId ?? null;
  const firstError = problemId ? bySpanId.get(problemId) : undefined;
  const firstReason = problem?.reason ?? "error";
  // A failed run keeps its numbers row short: the strip below it says what failed.
  const runBroke = Boolean(firstError) && firstReason === "error";
  // Without recorded inputs no single step can be proven retried, but the run itself got past the failure or is still going.
  const finishedAnyway = useMemo(() => firstReason === "error" && (Boolean(summary && (runRunning(summary) || runRecovered(summary))) || runEndedWell((spans ?? []).map((span) => ({ ...span, createdAt: toIso(span.createdAt) })))), [spans, firstReason, summary]);
  const promptSpans = useMemo(() => shownSpans.map((span) => ({
    ...span, createdAt: toIso(span.createdAt), input: span.input ?? "", output: span.output ?? "", modelId: span.modelId ?? "",
    toolName: span.toolName ?? "", errorType: span.errorType ?? "", errorMessage: span.errorMessage ?? "",
  })), [shownSpans]);
  // Read from every step, so hiding the side calls never changes it.
  const question = useMemo(() => (spans?.length ? askedOf(spans.map((span) => ({
    ...span, createdAt: toIso(span.createdAt), input: span.input ?? "", output: span.output ?? "", modelId: span.modelId ?? "",
    toolName: span.toolName ?? "", errorType: span.errorType ?? "", errorMessage: span.errorMessage ?? "",
  })).sort((a, b) => a.createdAt.localeCompare(b.createdAt))) : null), [spans]);
  const failure = useMemo(() => {
    if (!problem) return null;
    return stripFailure(promptSpans, problem, {
      others: failures.size - (failures.has(problem.spanId) ? 1 : 0), nameOf: (id) => spanName(bySpanId.get(id)!), tags: summary?.tags, after: !finishedAnyway ? undefined : summary && runRunning(summary) ? "running" : "went on",
      textFor: (prompt) => (typeof window === "undefined" ? prompt : fixPromptText(prompt, { runId, url: editorRunUrl(window.location.href, runId, problem.spanId) })),
    });
  }, [promptSpans, problem, failures, finishedAnyway, summary, runId, bySpanId]);
  const retryEvidence = useMemo(() => {
    const dated = shownSpans.map((span) => ({ ...span, createdAt: toIso(span.createdAt) }));
    return { recovered: recoveredFailures(dated), laterSuccess: laterSuccessAfterUncertain(dated) };
  }, [shownSpans]);
  const recovered = retryEvidence.recovered;

  // When a trace opens on its failing step, bring that step into view once (not on every live update).
  const scrolledToFailure = useRef(false);
  useEffect(() => {
    if (scrolledToFailure.current || !spans?.length) return;
    scrolledToFailure.current = true;
    if (!openingFailure || selectedId !== openingFailure) return;
    // Only as far as needed: on phones the error text sits above the steps and should stay in view.
    setReveal({ id: openingFailure, block: "nearest" });
  }, [spans, openingFailure, selectedId, view]);

  // Scrolls a step into the middle of the view after the render that shows it. A long step tree draws only
  // the rows near the view, so there the target is found by its position rather than by its element.
  const treeBox = useRef<HTMLDivElement>(null);
  const stepWindow = useStepWindow(treeBox, view === "tree" ? visibleRows.length : 0);
  const [reveal, setReveal] = useState<{ id: string; block?: "nearest" } | null>(null);
  useEffect(() => {
    if (!reveal) return;
    const index = view === "tree" && visibleRows.length > WINDOW_FROM ? visibleRows.findIndex((node) => node.id === reveal.id) : -1;
    if (index >= 0 && treeBox.current) {
      treeBox.current.scrollTop = centeredScrollTop(index, treeBox.current.clientHeight, stepRowPx(treeBox.current));
      // On phones the steps list sits in a scrolling column below the run header; bring the list itself on screen.
      treeBox.current.scrollIntoView({ block: "nearest" });
      setReveal(null);
      return;
    }
    const frame = requestAnimationFrame(() => {
      document.getElementById(`${view === "tree" ? "step" : view}-${reveal.id}`)?.scrollIntoView({ block: reveal.block ?? "center", inline: "center" });
      setReveal(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [reveal, view, visibleRows]);

  const totalMs = Math.max(1, ...tree.roots.map((root) => root.subtreeWallClockDurationMs));
  const runName = summary?.traceName || spans?.find((span) => span.traceName)?.traceName;
  const name = runName || "Trace";
  // Tells the Assistant which run is open, so a chat started here is about this run.
  const failedStep = firstError && firstReason === "error" ? spanName(firstError) : undefined;
  const runFailed = Boolean(failedStep) || /^(failed|error|timed_out)$/.test(summary?.status ?? "");
  useEffect(() => {
    assistantRun.current = { projectId, id: runId, name, failed: runFailed, failedStep };
    return isDemo ? undefined : setOpenRun(assistantRun.current);
  }, [projectId, runId, name, runFailed, failedStep, isDemo]);
  const tokens = summary ? Number(summary.inputTokens) + Number(summary.outputTokens) : (spans ?? []).reduce((sum, span) => sum + Number(span.inputTokens ?? 0) + Number(span.outputTokens ?? 0), 0);
  const cost = summary?.totalCostUsd ?? (spans ?? []).reduce((sum, span) => sum + Number(span.costUsd ?? 0), 0);
  const unknownCostSteps = summary?.unknownCostSteps ?? (spans ?? []).filter(unknownCostStep).length;
  const noTokens = summary ? runSentNoTokens(summary, runFailed) : !tokens && !cost && (spans ?? []).some(sentNoTokens);
  const insideCosts = useMemo(() => costsInside(tree.roots, bySpanId, cost), [tree, bySpanId, cost]);
  const runSplit = useMemo(() => runTokenSplit(spans ?? []), [spans]);
  const whatIf = useMemo(() => modelWhatIf((spans ?? []).map((span) => ({ ...span, metadata: parsePayload(span.metadata) }))), [spans]);
  const firstWithUser = spans?.find((span) => span.endUserId);
  const firstWithSession = spans?.find((span) => span.sessionId);
  const user = summary?.endUserId || firstWithUser?.endUserId || "";
  const session = summary?.sessionId || firstWithSession?.sessionId || "";

  function setAllCollapsed(collapse: boolean) {
    setCollapsed(collapse ? new Set((spans ?? []).filter((span) => (spans ?? []).some((child) => child.parentSpanId === span.spanId)).map((span) => span.spanId)) : new Set());
  }

  function jumpToError() {
    if (openingFailure) jumpToStep(openingFailure);
  }

  function jumpToStep(target: string) {
    setCollapsed(new Set());
    setStepFilter("all");
    setStepSearch("");
    setSelectedId(target);
    setReveal({ id: target });
  }

  function downloadJson() {
    downloadFile(`trace-${runId.replace(/[^\w.-]+/g, "_").slice(0, 80)}.json`, traceJson(runId, summary, spans ?? []), "application/json");
  }

  function downloadJsonl() {
    downloadFile(`trace-${runId.replace(/[^\w.-]+/g, "_").slice(0, 80)}.jsonl`, spansToJsonl(runId, spans ?? []), "application/x-ndjson");
  }

  const toggle = useCallback((id: string) => {
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }, []);

  // Run-level advice for a failed run with no failed step, or for a failed check next to any execution state.
  // It sits above the step detail, so a failed step's fix box never hides an outcome problem.
  const investigation = (className: string) => spans ? (isDemo
    ? <StaticRunInvestigation runId={runId} summary={summary} spans={spans} className={className} />
    : <RunInvestigationWithChecks projectId={projectId} runId={runId} summary={summary} spans={spans} className={className} />) : null;
  const starred = useStarred().includes(runId);
  const suggestion = useMemo(() => suggestedRequest(spans), [spans]);
  const toolButton = "h-7 max-sm:h-10 rounded-md border border-[#262C35] px-2 text-xs text-[#C9CED6] hover:border-[#4A5260]";
  const menuItem = "block w-full px-2 py-1.5 text-left text-xs text-[#C9CED6] hover:bg-[#1F242C] hover:text-white disabled:opacity-40 max-sm:min-h-10";
  const statusLabel = traceStatusLabel(summary);
  return (
    <aside aria-label="Trace detail" className="fixed inset-0 z-40 flex min-w-0 flex-col border-l border-[#1F242C] bg-[#0E1115] font-[family-name:var(--font-geist-sans)] text-[13px] shadow-[-24px_0_48px_rgba(0,0,0,0.45)] lg:left-auto lg:w-[min(1180px,84vw)]">
      <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-[#1F242C] px-3 py-2 max-sm:gap-1 max-sm:px-2 max-sm:py-1.5">
        <h2 title={name} className="min-w-0 flex-1 truncate text-sm font-semibold max-sm:order-5 max-sm:w-full max-sm:flex-none max-sm:whitespace-normal max-sm:break-words max-sm:line-clamp-3">{name}</h2>
        {/* In the bar that never scrolls, so someone who opens a shared demo link sees it on a phone too. */}
        {isDemo ? <span className="rounded border border-[#F4D44D] px-1.5 py-0.5 font-mono text-[11px] text-[#F4D44D] max-sm:order-6">Made-up demo data</span> : null}
        {/* Ratings and share links live in the database, which the public demo project is not part of. */}
        {isDemo ? null : <RunRecoveredBadge projectId={projectId} runId={runId} />}
        {isDemo || !spans?.length || failures.size ? null : <RunThumbs projectId={projectId} runId={runId} />}
        {isDemo || aiAnswers ? <button type="button" onClick={() => (isDemo ? setSide("ask") : askAssistant(undefined, assistantRun.current))} className={`${toolButton} max-sm:order-6`}>Ask AI</button> : null}
        {isDemo ? null : <span className="max-sm:order-6"><ShareTraceButton projectId={projectId} runId={runId} variant="dark" open={shareOpen} onOpen={setShareOpen} teamUrl={() => traceLinkUrl(window.location.href, runId, selectedId)} /></span>}
        <div ref={actionsBox} className="relative max-sm:order-4">
          <button ref={actionsToggle} type="button" aria-expanded={actionsOpen} aria-controls="run-actions" onClick={() => setActionsOpen((value) => !value)} className={`${toolButton} flex items-center gap-1`}>
            More<svg aria-hidden="true" viewBox="0 0 16 16" className="size-3" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M4 6l4 4 4-4" /></svg>
          </button>
          {/* Stays mounted while closed, so "Copied" and "Added" are still there when it opens again. */}
          <div id="run-actions" role="group" aria-label="More actions" className={`absolute right-0 top-full z-20 mt-1 w-52 flex-col border border-[#262C35] bg-[#14181E] p-1 shadow-[0_16px_40px_rgba(0,0,0,0.6)] ${actionsOpen ? "flex" : "hidden"}`}>
            {isDemo ? null : (
              <>
                <FindSimilarButton projectId={projectId} runId={runId} className={menuItem} onFilter={onFilter} />
                <KeepRunButton projectId={projectId} runId={runId} className={menuItem} />
                <AddToTestSetButton key={runId} projectId={projectId} runId={runId} input={runInputForTestSet(spans)} suggestion={suggestion} className={menuItem} />
              </>
            )}
            <button type="button" aria-pressed={starred} title={starred ? "Starred in this browser. Click to remove." : "Star this trace to find it again in this browser"} onClick={() => toggleStarred(runId)} className={menuItem}>{starred ? "★ Starred" : "☆ Star"}</button>
            <button type="button" onClick={downloadJson} disabled={!spans?.length} className={menuItem}>Download JSON</button>
            <button type="button" onClick={downloadJsonl} disabled={!spans?.length} className={menuItem}>Download JSONL</button>
            <button type="button" onClick={() => void copyWithFlag(traceJson(runId, summary, spans ?? []), setJsonCopied)} disabled={!spans?.length} className={menuItem}>{jsonCopied ? "Copied" : "Copy JSON"}</button>
            {isDemo ? null : <DeleteRunButton key={`delete:${runId}`} projectId={projectId} runId={runId} className={menuItem} />}
          </div>
        </div>
        <span aria-hidden="true" className="mx-1 h-4 w-px bg-[#262C35] max-sm:hidden" />
        <button type="button" aria-label="Previous trace" onClick={() => onStep(-1)} disabled={!hasPrev} className="h-7 w-7 max-sm:order-2 max-sm:h-10 max-sm:w-10 rounded-md border border-[#262C35] hover:border-[#4A5260] disabled:opacity-30">↑</button>
        <button type="button" aria-label="Next trace" onClick={() => onStep(1)} disabled={!hasNext} className="h-7 w-7 max-sm:order-3 max-sm:h-10 max-sm:w-10 rounded-md border border-[#262C35] hover:border-[#4A5260] disabled:opacity-30">↓</button>
        <button type="button" aria-label="Close trace" title="Back to traces" onClick={onClose} className="flex h-7 w-7 items-center justify-center rounded-md border border-[#262C35] hover:border-[#4A5260] max-sm:order-1 max-sm:mr-auto max-sm:h-10 max-sm:w-auto max-sm:min-w-10 max-sm:gap-1.5 max-sm:px-3">
          <svg aria-hidden="true" viewBox="0 0 24 24" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18" /></svg>
          <span className="hidden text-xs max-sm:inline">Back to traces</span>
        </button>
      </div>
      {/* Phones scroll the run's stats, failure banner and steps together under the fixed top bar, so a tall header
          never squeezes the steps list. Wider screens drop this wrapper and keep their fixed layout. */}
      <div className="flex min-h-0 flex-1 flex-col max-md:overflow-y-auto md:contents">
      <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-[#1F242C] px-3 py-1.5 font-mono text-[11px] text-[#C9CED6]">
        {statusLabel ? <span className="rounded bg-[#1A1F27] px-1.5 py-0.5 sm:hidden">{statusLabel}</span> : null}
        <button type="button" className="text-[#8B93A1] hover:text-white max-sm:inline-flex max-sm:min-h-10 max-sm:items-center" onClick={() => void copyWithFlag(runId, setCopied)}>
          {copied ? "copied" : `${runId.slice(0, 16)}… copy`}
        </button>
        <span>{formatDuration(summary?.durationMs ?? totalMs)}</span>
        {unknownCostSteps ? <Link href={`/dashboard/${encodeURIComponent(projectId)}/settings?tab=model-prices`} title={costNote(unknownCostSteps)} className="text-[#E8D88A] underline underline-offset-2 hover:text-white">{cost > 0 ? costText(cost, unknownCostSteps) : "Add a price"}</Link> : <span title={noTokens ? NO_TOKENS_NOTE : undefined}>{formatCost(cost)}{noTokens ? ` · ${NO_TOKENS}` : ""}</span>}
        <span>{compactNumber(tokens)} tokens</span>
        {runSplit.cacheHitPct !== null && runSplit.cacheRead + runSplit.cacheWrite > 0 ? (
          <span title={`Fresh input ${runSplit.fresh.toLocaleString("en-US")} · cache read ${runSplit.cacheRead.toLocaleString("en-US")} · cache write ${runSplit.cacheWrite.toLocaleString("en-US")} · output ${runSplit.output.toLocaleString("en-US")}`}>{runSplit.cacheHitPct}% cached</span>
        ) : null}
        {spans ? <span>{spans.length} step{spans.length === 1 ? "" : "s"}</span> : null}
        {deadEnds ? <span title="Tool calls that succeeded but returned nothing">{deadEnds} empty tool result{deadEnds === 1 ? "" : "s"}</span> : null}
        {counts.error && !runBroke ? <button type="button" onClick={jumpToError} className={`rounded px-1.5 py-0.5 ${finishedAnyway ? "bg-[#2A2616] text-[#F4D44D] hover:bg-[#3A341C]" : "bg-[#3A1C1F] text-[#FF8A8A] hover:bg-[#4A2226]"} max-sm:inline-flex max-sm:min-h-10 max-sm:items-center`}>{finishedAnyway ? STATUS_LABELS.failedSteps(counts.error) : `${counts.error} error${counts.error === 1 ? "" : "s"}`} · jump</button> : null}
        {loop ? (
          <button type="button" onClick={() => jumpToStep(loop.spanIds[0])} title={`${loop.toolName} was called ${loop.count} times with the same input and result${loop.stuck ? ", and the run ended without getting past it" : ""}`} className="rounded bg-[#3A2D12] px-1.5 py-0.5 text-[#F5C451] hover:bg-[#4A3A18] max-sm:inline-flex max-sm:min-h-10 max-sm:items-center">
            {loop.stuck ? "Stuck" : "Looped"} x{loop.count} · {loop.toolName}
          </button>
        ) : null}
        {saidDone ? (
          <button type="button" onClick={() => jumpToStep(saidDone.spanId)} title={`The last answer says "${saidDone.claim}" but every tool step in this run failed or came back empty`} className="rounded bg-[#3A2D12] px-1.5 py-0.5 text-[#F5C451] hover:bg-[#4A3A18] max-sm:inline-flex max-sm:min-h-10 max-sm:items-center">
            Said done, did nothing
          </button>
        ) : null}
        {slowest && bySpanId.get(slowest.spanId) ? (
          <button type="button" onClick={() => jumpToStep(slowest.spanId)} title="The longest step on the path that set this trace's duration" className="rounded bg-[#1A1F27] px-1.5 py-0.5 hover:bg-[#232A34] max-sm:inline-flex max-sm:min-h-10 max-sm:items-center">
            Slowest: {spanName(bySpanId.get(slowest.spanId)!)} · {formatDuration(slowest.latencyMs)}
          </button>
        ) : null}
        {outsideMs ? (
          <button type="button" onClick={() => onView("timeline")} title="No recorded step was running. This is your agent's own code, or a call Uncoil does not record. Click to see where on the timeline." className="rounded bg-[#1A1F27] px-1.5 py-0.5 hover:bg-[#232A34] max-sm:inline-flex max-sm:min-h-10 max-sm:items-center">
            {formatDuration(outsideMs)} outside steps
          </button>
        ) : null}
        {whatIf.rows.length && !runBroke ? (
          <details className="relative">
            <summary className="cursor-pointer rounded bg-[#1A1F27] px-1.5 py-0.5 hover:bg-[#232A34] max-sm:inline-flex max-sm:min-h-10 max-sm:items-center max-sm:gap-1.5">What if: cheaper model<span data-testid="summary-marker" aria-hidden="true" className="hidden text-[10px] max-sm:inline">{String.fromCharCode(9662)}</span></summary>
            <div className="absolute left-0 top-full z-10 mt-1 w-72 max-w-[calc(100vw-2rem)] rounded-md border border-[#262C35] bg-[#0E1115] p-2 shadow-lg">
              <p className="mb-1 text-[#8B93A1]">Same tokens, list prices. Now: {formatCost(whatIf.currentUsd)}</p>
              {whatIf.rows.map((row) => (
                <div key={row.model.id} className="flex justify-between gap-2 py-0.5">
                  <span className="truncate">{row.model.name}</span>
                  <span>{formatCost(row.costUsd)} <span className="text-[#8B93A1]">(-{formatCost(row.savingsUsd)})</span></span>
                </div>
              ))}
              <p className="mt-1 text-[#8B93A1]">Quality is not measured. Test before you switch.{whatIf.skippedCalls ? ` ${whatIf.skippedCalls} call${whatIf.skippedCalls === 1 ? "" : "s"} on unpriced models left out.` : ""}</p>
            </div>
          </details>
        ) : null}
        {user ? <button type="button" className="text-[#8AB4FF] hover:underline max-sm:inline-flex max-sm:min-h-10 max-sm:items-center" onClick={() => onFilter("endUserId", user)}>user: {user}</button> : null}
        {session ? <button type="button" className="text-[#8AB4FF] hover:underline max-sm:inline-flex max-sm:min-h-10 max-sm:items-center" onClick={() => onFilter("sessionId", session)}>session: {session}</button> : null}
        {(summary?.tags ?? []).map((tag) => <button key={tag} type="button" className="rounded bg-[#1A1F27] px-1.5 py-0.5 hover:bg-[#232A34] max-sm:inline-flex max-sm:min-h-10 max-sm:items-center" onClick={() => onFilter("tag", tag)}>{tag}</button>)}
      </div>

      {question && !(question.stepId === null && summary && runRunning(summary)) ? <AskedLine asked={question} onOpenStep={jumpToStep} /> : null}
      {spans ? (
        <FollowedFixStrip key={runId} failure={failure} onOpenStep={jumpToStep} onSend={isDemo ? undefined : () => setShareOpen(true)} askFeedback={!isDemo} onOpenRun={onOpenRun}
          run={!isDemo && runName && failure?.text && problem ? { projectId, runId, traceName: runName, steps: promptSpans, step: { step: problem.spanId, name: spanName(bySpanId.get(problem.spanId)!) }, request: failure.request } : null}
          waiting={isDemo ? "With your own agent, the result of the next run shows up here." : "The new run shows up at the top of the Tracing list."} />
      ) : null}

      {error ? (
        <div role="alert" className="m-4 rounded-lg border border-[#5A2A2A] bg-[#1E1314] p-4 text-sm">
          <p className="text-[#FF8A8A]">{error}</p>
          <button type="button" className="mt-3 rounded-md border border-[#5A2A2A] px-3 py-1.5 text-xs max-sm:min-h-10" onClick={() => { setError(null); setSpans(null); setAttempt((value) => value + 1); }}>Try again</button>
        </div>
      ) : spans === null ? (
        <p className="p-4 text-sm text-[#8B93A1]">Loading steps…</p>
      ) : spans.length === 0 ? (
        <div className="min-h-0 flex-1 overflow-auto">{investigation("m-4 mb-0")}<p className="p-4 text-sm text-[#8B93A1]">This trace has no recorded steps yet.</p></div>
      ) : (
        // Two panes that each scroll on their own: steps (tree, timeline or graph) and the selected step's detail.
        // Phones stack them in a block as tall as the scrolling area, with the steps pane capped so the detail is
        // always reachable.
        <div className="grid h-full shrink-0 grid-rows-[minmax(0,65%)_minmax(0,1fr)] md:h-auto md:min-h-0 md:flex-1 md:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] md:grid-rows-1">
          <div className="flex min-h-0 min-w-0 flex-col border-b border-[#1F242C] md:border-b-0 md:border-r">
            <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-[#1F242C] px-2 py-1.5">
              <div role="tablist" aria-label="Trace view" className="flex rounded-md border border-[#262C35] p-0.5 text-xs">
                {TRACE_VIEWS.map((item) => (
                  <button key={item.id} type="button" role="tab" aria-selected={view === item.id} aria-controls="trace-view" onClick={() => onView(item.id)}
                    className={`rounded px-2 py-0.5 max-sm:min-h-10 max-sm:px-3 ${view === item.id ? "bg-[#232A34] font-medium text-white" : "text-[#8B93A1] hover:text-white"}`}>{item.label}</button>
                ))}
              </div>
              <label htmlFor="step-search" className="sr-only">Search steps</label>
              <input id="step-search" value={stepSearch} onChange={(event) => setStepSearch(event.target.value)} onKeyDown={(event) => escapeSearch(event, () => setStepSearch(""))} placeholder="Search steps"
                className="h-7 max-sm:h-10 min-w-[90px] flex-1 rounded-md border border-[#262C35] bg-[#111418] px-2 text-xs outline-none placeholder:text-[#6B7380] focus:border-[#4A5260]" />
              {internalCount > 0 && (
                <button type="button" aria-pressed={hideInternal} onClick={() => setHideInternal((value) => !value)} title="Hides side calls such as chat title writing"
                  className={`h-7 max-sm:h-10 rounded-md border border-[#262C35] px-2 text-xs ${hideInternal ? "bg-[#232A34] text-white" : "text-[#8B93A1] hover:text-white"}`}>Hide internal calls <span className="font-mono text-[10px] text-[#6B7380]">{internalCount}</span></button>
              )}
              {filtering && (
                <button type="button" aria-pressed={matchesOnly} onClick={() => setMatchesOnly((value) => !value)} title="Off keeps the parents of matching steps"
                  className={`h-7 max-sm:h-10 rounded-md border border-[#262C35] px-2 text-xs ${matchesOnly ? "bg-[#232A34] text-white" : "text-[#8B93A1] hover:text-white"}`}>Matches only</button>
              )}
              <div role="group" aria-label="Step type" className="flex rounded-md border border-[#262C35] p-0.5 text-xs">
                {STEP_FILTERS.map((filter) => (
                  <button key={filter.id} type="button" aria-pressed={stepFilter === filter.id} onClick={() => setStepFilter(filter.id)}
                    disabled={filter.id !== "all" && !counts[filter.id]}
                    className={`rounded px-1.5 py-0.5 max-sm:min-h-10 disabled:opacity-40 ${stepFilter === filter.id ? "bg-[#232A34] text-white" : "text-[#8B93A1] hover:text-white"}`}>
                    {filter.label} <span className="font-mono text-[10px] text-[#6B7380]">{counts[filter.id]}</span>
                  </button>
                ))}
              </div>
              <button type="button" aria-label="Expand all" title="Expand all" onClick={() => setAllCollapsed(false)} disabled={filtering || view === "graph"} className="flex h-7 w-7 items-center justify-center rounded-md text-[#8B93A1] hover:bg-[#1A1F27] hover:text-white disabled:opacity-30 max-sm:h-10 max-sm:w-10">
                <svg aria-hidden="true" viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"><path d="M4 6l4-3 4 3M4 10l4 3 4-3" /></svg>
              </button>
              <button type="button" aria-label="Collapse all" title="Collapse all" onClick={() => setAllCollapsed(true)} disabled={filtering || view === "graph"} className="flex h-7 w-7 items-center justify-center rounded-md text-[#8B93A1] hover:bg-[#1A1F27] hover:text-white disabled:opacity-30 max-sm:h-10 max-sm:w-10">
                <svg aria-hidden="true" viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"><path d="M4 3l4 3 4-3M4 13l4-3 4 3" /></svg>
              </button>
            </div>
            <ContextGrowth spans={spans} />
            <div ref={treeBox} id="trace-view" role="tabpanel" aria-label={`${TRACE_VIEWS.find((item) => item.id === view)!.label} view`} className={`min-h-0 flex-1 ${view === "tree" ? "overflow-auto" : "overflow-hidden"}`}>
              {view === "timeline" ? (
                <TraceTimeline rows={visibleRows} spans={bySpanId} totalMs={totalMs} selectedId={selectedId} isFailed={isFailed} onSelect={setSelectedId} critical={critical} />
              ) : view === "graph" ? (
                <TraceGraph roots={tree.roots} spans={bySpanId} selectedId={selectedId} isFailed={isFailed} onSelect={setSelectedId} />
              ) : (
                <ol aria-label="Steps" className="py-1" style={{ paddingTop: 4 + stepWindow.before, paddingBottom: 4 + stepWindow.after }}>
                  {visibleRows.length === 0 ? <li className="px-4 py-3 text-sm text-[#8B93A1]">No steps match.</li> : null}
                  {visibleRows.slice(stepWindow.start, stepWindow.end).map((node, offset) => {
                    const span = bySpanId.get(node.id)!;
                    return (
                      <StepRow key={node.id} position={stepWindow.start + offset + 1} total={visibleRows.length} node={node} span={span} failed={isFailed(span)} depth={filtering ? 0 : node.depth} toggleable={Boolean(node.children.length) && !filtering}
                        collapsed={collapsed.has(node.id)} failedInside={failedInside.has(node.id)} retryOf={retries.get(node.id)?.ofStep} selected={selectedId === node.id}
                        runCost={cost} costInside={insideCosts.get(node.id)} onToggle={toggle} onSelect={setSelectedId} />
                    );
                  })}
                </ol>
              )}
            </div>
          </div>
          <div className="flex min-h-0 min-w-0 flex-col">
            {isDemo ? <div role="tablist" aria-label="Side panel" className="flex shrink-0 gap-1 border-b border-[#1F242C] px-2 py-1.5 text-xs">
              {([["step", "Step"], ["ask", "Ask AI"]] as const).map(([id, label]) => (
                <button key={id} type="button" role="tab" aria-selected={side === id} onClick={() => setSide(id)}
                  className={`rounded px-2.5 py-1 max-sm:min-h-10 ${side === id ? "bg-[#232A34] font-medium text-white" : "text-[#8B93A1] hover:text-white"}`}>{label}</button>
              ))}
            </div> : null}
            {side === "ask" ? (
              <div className="min-h-0 flex-1 overflow-hidden"><AskAiPanel projectId={projectId} runId={runId} spans={spans} initialQuestion={askQuestion} onSelectStep={(id) => { setCollapsed(new Set()); setStepFilter("all"); setStepSearch(""); setSelectedId(id); setReveal({ id }); }} /></div>
            ) : (
              <div className="min-h-0 flex-1 overflow-auto p-4 max-sm:pb-20">{investigation("mb-4")}{selected ? <StepDetail span={selected} costInside={insideCosts.get(selected.spanId)} projectId={projectId} drift={drift.get(selected.spanId)} previousInput={previousLlmInput} recovered={recovered.has(selected.spanId)} laterSuccess={retryEvidence.laterSuccess.has(selected.spanId)} inStrip={runBroke && !!firstError && (selected.spanId === problemId || passesOnError(selected, firstError, bySpanId))}
                likelyCause={aiAnswers && !isDemo && isFailed(selected) && selected.spanId === problemId ? <LikelyCause key={selected.spanId} projectId={projectId} runId={runId} stepId={selected.spanId} onOpenStep={jumpToStep} /> : undefined} /> : null}</div>
            )}
          </div>
        </div>
      )}
      </div>
    </aside>
  );
}

function toIso(value: string) {
  return value.includes("T") ? value : `${value.replace(" ", "T")}Z`;
}

const MAX_ASKED = 600;
const ASKED_FROM = { run: "From the run's own input", model: "From the first model step", agent: "From an agent step" };

/** What the agent was asked, with where that text comes from, or why it can't be shown. */
function AskedLine({ asked, onOpenStep }: { asked: Asked; onOpenStep: (id: string) => void }) {
  return (
    <section aria-label="What the agent was asked" className="flex shrink-0 flex-wrap items-baseline gap-x-3 gap-y-0.5 border-b border-[#1F242C] px-3 py-2 text-[13px] leading-5">
      <h3 className="shrink-0 text-[#8B93A1]">Asked</h3>
      {asked.stepId === null ? (
        <p className="min-w-0 flex-1 text-[#8B93A1]">{asked.why === "off" ? "Not shown. This run was sent without its text." : "Not recorded for this run."}</p>
      ) : (
        <>
          {asked.text ? <p data-reading className="line-clamp-2 min-w-0 flex-1 text-[#E6E9EE] [overflow-wrap:anywhere] max-sm:line-clamp-3 max-sm:basis-[70%]">{asked.text.slice(0, MAX_ASKED)}</p> : <p className="min-w-0 flex-1 text-[#8B93A1]">The question can&apos;t be shown as text here.</p>}
          <button type="button" onClick={() => onOpenStep(asked.stepId)} title="Show this step" className="shrink-0 text-left text-xs text-[#8B93A1] underline decoration-[#6B7380] underline-offset-[3px] hover:text-white max-sm:min-h-10">{ASKED_FROM[asked.from]}</button>
        </>
      )}
    </section>
  );
}

/** Good or bad answer for a run where no step failed: the same rating as in the list. */
function RunThumbs({ projectId, runId }: { projectId: string; runId: string }) {
  const feedback = useFeedback(projectId, useMemo(() => [runId], [runId]), true);
  return (
    <span className="flex items-center gap-2 max-sm:order-6">
      {feedback.failed ? <span role="alert" className="text-xs text-[#FF8A8A]">{feedback.failed}</span> : null}
      <FeedbackCell runId={runId} feedback={feedback} />
    </span>
  );
}

function StepDetail({ span, costInside, projectId, drift, previousInput, recovered = false, laterSuccess = false, inStrip = false, likelyCause }: { span: Span; costInside?: string; projectId: string; drift?: ArgKeyDrift; previousInput?: string; recovered?: boolean; laterSuccess?: boolean; inStrip?: boolean; likelyCause?: ReactNode }) {
  const [raw, setRaw] = useState(false);
  const [hideEmpty, setHideEmpty] = useState(false);
  const failed = isFailed(span);
  const withheld = contentNotRecorded(span.metadata);
  const hidden = failed ? hiddenErrorReason(span) : null;
  const replay = stepKind(span.spanType) === "llm" ? replayFromStep({ input: span.input, modelId: span.modelId, name: spanName(span) }) : null;
  const schemas = toolSchemaEstimate(span.input);
  const finish = finishReason(span.metadata);
  const tps = tokensPerSecond(span.outputTokens, span.latencyMs);
  const usage = contextUsage(span.modelId, span.inputTokens);
  const retiredNote = stepKind(span.spanType) === "llm" ? retiredModelNote(span.modelId) : null;
  const contextLabel = usage ? formatContextUsage(usage) : "";
  const split = tokenSplit(span);
  const cached = split.cacheRead > 0 || split.cacheWrite > 0;
  const num = (n: number) => n.toLocaleString("en-US");
  const attributes: Array<[string, string]> = [
    ["Type", span.spanType], ["Started", formatTime(span.createdAt)], ["Latency", formatDuration(span.latencyMs)],
    ["Time to first token", span.ttftMs ? formatDuration(span.ttftMs) : ""], ["Model", span.modelId ?? ""], ["Finish reason", finish?.reason ?? ""], ["Tool", span.toolName ?? ""],
    ["Tool definitions", schemas ? `~${schemas.tokens.toLocaleString("en-US")} tokens (${schemas.count} ${schemas.count === 1 ? "tool" : "tools"}, estimated)` : ""],
    ["Input tokens", span.inputTokens ? String(span.inputTokens) : ""],
    ["Fresh input", cached ? num(split.fresh) : ""], ["Cache read", split.cacheRead ? num(split.cacheRead) : ""], ["Cache write", split.cacheWrite ? num(split.cacheWrite) : ""],
    ["Cache hit", cached && split.cacheHitPct !== null ? `${split.cacheHitPct}% of input` : ""], ["Context used", contextLabel], ["Output tokens", span.outputTokens ? String(span.outputTokens) : ""], ["Throughput", tps === null ? "" : `${tps.toFixed(1)} tokens/s`],
    ["Cost", Number(span.costUsd) ? `${formatCost(Number(span.costUsd))}${listPriced(span.metadata) ? " (list price)" : ""}` : unknownCostStep(span) ? NO_PRICE : sentNoTokens(span) ? `$0 (${NO_TOKENS})` : costInside ?? ""], ["Retries", span.retryCount ? String(span.retryCount) : ""],
    ["Prompt version", span.promptVersionId ?? ""], ["Environment", span.environment ?? ""], ["Release", span.release ?? ""], ["Span id", span.spanId],
  ].filter(([, value]) => value) as Array<[string, string]>;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="min-w-0 max-w-full truncate text-sm font-semibold">{spanName(span)}</h3>
        <div role="group" aria-label="Display" className="flex rounded-md border border-[#262C35] p-0.5 text-xs">
          <button type="button" aria-pressed={!raw} onClick={() => setRaw(false)} className={`rounded px-2 py-1 max-sm:min-h-10 ${!raw ? "bg-[#232A34] text-white" : "text-[#8B93A1]"}`}>Formatted</button>
          <button type="button" aria-pressed={raw} onClick={() => setRaw(true)} className={`rounded px-2 py-1 max-sm:min-h-10 ${raw ? "bg-[#232A34] text-white" : "text-[#8B93A1]"}`}>Raw</button>
          <button type="button" aria-pressed={hideEmpty} onClick={() => setHideEmpty((current) => !current)} className={`rounded px-2 py-1 max-sm:min-h-10 ${hideEmpty ? "bg-[#232A34] text-white" : "text-[#8B93A1]"}`}>Hide empty</button>
        </div>
      </div>
      {retiredNote ? <p className="-mt-2 text-xs text-[#8B93A1]">{retiredNote}</p> : null}
      {failed ? (
        <div role="alert" data-reading className="min-w-0 rounded-lg border border-[#5A2A2A] bg-[#1E1314] p-3 text-sm [overflow-wrap:anywhere]">
          <p className="font-medium text-[#FF8A8A]">{hidden ? hidden.label : span.errorType || "Error"}{span.timedOut ? " · timed out" : ""}</p>
          {span.errorMessage ? <p className="mt-1 text-[#E6C3C3]">{span.errorMessage}</p> : hidden?.note ? <p className="mt-1 text-[#C9A0A0]">{hidden.note}</p> : null}
          {span.stackTrace ? (
            <details className="mt-2 text-[#C9A0A0]">
              <summary className="w-fit cursor-pointer max-sm:min-h-10">Stack trace</summary>
              <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap font-mono text-[11px]">{span.stackTrace}</pre>
            </details>
          ) : null}
        </div>
      ) : null}
      {failed ? <FixBox step={span} recovered={recovered} laterSuccess={laterSuccess} inStrip={inStrip} likelyCause={likelyCause} /> : null}
      {drift ? (
        <p role="status" className="rounded-lg border border-[#3A3420] bg-[#16140C] p-3 text-sm text-[#E8D9A0]">
          Arguments differ from earlier {span.toolName} calls
          {drift.added.length ? <> · new: <span className="font-mono text-xs">{drift.added.join(", ")}</span></> : null}
          {drift.missing.length ? <> · missing: <span className="font-mono text-xs">{drift.missing.join(", ")}</span></> : null}
        </p>
      ) : null}
      {finish?.cutOff ? (
        <div role="status" className="rounded-lg border border-[#5A4A1E] bg-[#1E1A12] p-3 text-sm text-[#E6D5A3]">Cut off by the token limit ({finish.reason}). The reply may be incomplete.</div>
      ) : null}
      {replay ? <a href={playgroundReplayHref(projectId)} onClick={() => stashReplay(replay)} className="w-fit rounded-md border border-[#262C35] px-2.5 py-1 text-xs text-[#C9CED6] hover:border-[#4A5260] max-sm:inline-flex max-sm:min-h-10 max-sm:items-center">Replay in Playground</a> : null}
      <Payload title="Input" projectId={projectId} raw={raw} hideEmpty={hideEmpty} value={span.input} attachments={span.attachments} notRecorded={withheld} previousValue={previousInput} malformed={span.spanType === "tool" && isMalformedJson(span.input)} />
      {failed && outputRepeatsError(span) ? null : <Payload title="Output" reply={stepKind(span.spanType) === "llm"} projectId={projectId} raw={raw} hideEmpty={hideEmpty} value={span.output} notRecorded={withheld} />}
      <section>
        <h4 className="mb-2 text-xs font-medium uppercase tracking-wide text-[#8B93A1]">Attributes</h4>
        <dl className="grid grid-cols-[minmax(0,140px)_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-sm">
          {attributes.map(([key, value]) => <div key={key} className="contents"><dt className="text-[#8B93A1]">{key}</dt><dd className="truncate font-mono text-xs leading-5 max-sm:whitespace-normal max-sm:break-all">{value}</dd></div>)}
        </dl>
      </section>
      {span.metadata && span.metadata !== "{}" ? <Payload title="Metadata" raw={raw} hideEmpty={hideEmpty} value={span.metadata} /> : null}
    </div>
  );
}

/** One picture in a message. Remote addresses are shown as links and never loaded, so opening a trace does not contact another site. */
function imageHost(url: string) {
  try { return new URL(url).host; } catch { return "a web address"; }
}

function MessageImage({ image, attachments }: { image: { ref: number } | { url: string }; attachments: ImageAttachment[] }) {
  if ("url" in image) return <a href={image.url} target="_blank" rel="noopener noreferrer nofollow" className="max-w-full truncate rounded border border-[#1F242C] px-2 py-1 text-xs text-[#8B93A1] underline hover:text-white">Image at {imageHost(image.url)}</a>;
  const attachment = attachments[image.ref];
  const src = imageDataUrl(attachment);
  return src ? <Image unoptimized src={src} alt="Image sent in this message" width={512} height={256} className="h-auto max-h-64 w-auto max-w-full rounded border border-[#1F242C] bg-[#0B0D10] object-contain" />
    : <span className="rounded border border-dashed border-[#1F242C] px-2 py-1 text-xs text-[#8B93A1]">{missingImageNote(attachment)}</span>;
}

function Payload({ title, reply, value, attachments, raw, hideEmpty, notRecorded, previousValue, malformed, projectId }: { title: string; reply?: boolean; value?: string; attachments?: string; raw: boolean; hideEmpty?: boolean; notRecorded?: boolean; previousValue?: string; malformed?: boolean; projectId?: string }) {
  const [copied, setCopied] = useState(false);
  const [unfolded, setUnfolded] = useState(false);
  const parsedFull = title === "Input" && !raw ? callInput(parsePayload(value)) : parsePayload(value);
  const pruned = hideEmpty && !raw && typeof parsedFull === "object" && parsedFull !== null ? pruneEmpty(parsedFull) : parsedFull;
  const parsed = pruned === undefined ? {} : pruned;
  const messages = raw ? null : chatMessages(parsed, { reply });
  const folded = messages && previousValue && !unfolded ? unchangedPrefix(chatMessages(parsePayload(previousValue)), messages) : 0;
  const empty = parsed === "" || parsed === null || (typeof parsed === "object" && parsed !== null && !Object.keys(parsed).length);
  const pictures = messages?.some((m) => m.images) ? parseImageAttachments(attachments) : [];
  const personal = projectId && !empty ? detectPersonalData(value) : [];
  return (
    <section>
      <div className="mb-2 flex items-center justify-between gap-2">
        <h4 className="text-xs font-medium uppercase tracking-wide text-[#8B93A1]">{title}</h4>
        {malformed ? <span role="status" className="rounded border border-[#5A2A2A] px-1.5 py-0.5 text-[10px] text-[#FF8A8A]">Invalid JSON</span> : null}
        {!empty ? <button type="button" onClick={() => void copyWithFlag(typeof parsed === "string" ? parsed : JSON.stringify(parsed, null, 2), setCopied)} className="text-xs text-[#8B93A1] hover:text-white max-sm:min-h-10 max-sm:min-w-10 max-sm:px-2" aria-label={`Copy ${title.toLowerCase()}`}>{copied ? "Copied" : "Copy"}</button> : null}
      </div>
      {personal.length ? (
        <p role="note" className="mb-2 text-xs text-[#E0B84C]">
          This payload looks like it contains personal data ({personal.join(", ")}).{" "}
          <a href={`/dashboard/${encodeURIComponent(projectId ?? "")}/settings#settings-privacy`} className="underline">Enable redaction</a>
        </p>
      ) : null}
      {empty ? <p className="text-sm text-[#4A5260]">{notRecorded ? "Content not recorded" : "Nothing recorded"}</p> : messages ? (
        <div className="flex flex-col gap-2">
          {folded ? <button type="button" onClick={() => setUnfolded(true)} className="rounded-lg border border-dashed border-[#1F242C] p-2 text-left text-xs text-[#8B93A1] hover:text-white max-sm:min-h-10">{folded} earlier messages unchanged from the previous model call. Show</button> : null}
          {messages.slice(folded).map((message, i) => { const index = i + folded; return (
            <div key={index} className={`rounded-lg border p-3 ${message.role === "assistant" ? "border-[#3A3420] bg-[#16140C]" : "border-[#1F242C] bg-[#111418]"}`}>
              <p className="mb-1 font-mono text-[10px] uppercase tracking-wide text-[#8B93A1]">{message.role}</p>
              {message.content ? (message.role === "assistant" ? <MessageMarkdown text={message.content} /> : <p data-reading className="whitespace-pre-wrap text-sm leading-6">{message.content}</p>) : null}
              {message.images ? <div className="mt-2 flex flex-wrap gap-2">{message.images.map((image, n) => <MessageImage key={n} image={image} attachments={pictures} />)}</div> : null}
            </div>
          ); })}
        </div>
      ) : (
        <pre className="max-h-[420px] overflow-auto whitespace-pre-wrap rounded-lg border border-[#1F242C] bg-[#111418] p-3 font-mono text-xs leading-5 text-[#C9CED6]">
          {raw ? value : typeof parsed === "string" ? parsed : JSON.stringify(parsed, null, 2)}
        </pre>
      )}
    </section>
  );
}
