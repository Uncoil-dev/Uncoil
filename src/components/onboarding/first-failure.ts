"use client";

import { useEffect, useState } from "react";
import { agentPrefixedName, hiddenErrorReason, parseTime } from "@/components/dashboard/tracing/format";
import { spansUrl } from "@/components/dashboard/tracing/span-prefetch";
import { readableError } from "@/lib/readable-error";
import { actionableFailures, failedOrTimedOut, isTimeout, recoveredFailures } from "@/lib/step-fix";

type FailedSpan = {
  spanId: string; parentSpanId?: string; spanType: string; createdAt: string; toolName?: string; modelId?: string; traceName?: string;
  input?: string; errorType?: string; errorMessage?: string; metadata?: string; timedOut?: boolean;
};

export type FirstFailure = { stepId: string; step: string; errorType: string; message: string };

const byTime = (a: FailedSpan, b: FailedSpan) => a.createdAt.localeCompare(b.createdAt);

/** True when `step`'s error is the one that ended the run: the same error, or one message quoting the other. */
function sameError(step: FailedSpan, root: FailedSpan) {
  const [a, b] = [step.errorMessage?.trim() ?? "", root.errorMessage?.trim() ?? ""];
  if (a === b) return (step.errorType ?? "") === (root.errorType ?? "");
  return Math.min(a.length, b.length) >= 8 && (a.includes(b) || b.includes(a));
}

/**
 * The step whose error ended the run. An agent can catch one error and die on another, so the error on the failed
 * root decides: the step that raised it, or the root itself when the agent's own code did. Without a failed root
 * (not sent, or not stored yet) it is the first failure that no retry got past.
 */
function endingStep(spans: FailedSpan[]): FailedSpan | undefined {
  const ids = new Set(spans.map((span) => span.spanId));
  const isRoot = (span: FailedSpan) => !span.parentSpanId || !ids.has(span.parentSpanId);
  const root = spans.filter((span) => isRoot(span) && failedOrTimedOut(span)).sort(byTime).at(-1);
  if (!root) {
    const actionable = actionableFailures(spans);
    return spans.filter((span) => actionable.has(span.spanId)).sort(byTime)[0];
  }
  const recovered = recoveredFailures(spans);
  const raised = spans.filter((span) => !isRoot(span) && failedOrTimedOut(span) && !recovered.has(span.spanId) && sameError(span, root));
  // The error passes up through each parent; the step furthest down raised it.
  const parents = new Set(raised.map((span) => span.parentSpanId));
  return raised.filter((span) => !parents.has(span.spanId)).sort(byTime).at(-1) ?? root;
}

/** The step that broke a run and its error in plain words. Null when no step failed. */
export function firstFailure(spans: FailedSpan[]): FirstFailure | null {
  const span = endingStep(spans.map((item) => {
    const at = parseTime(item.createdAt);
    return { ...item, createdAt: Number.isFinite(at) ? new Date(at).toISOString() : item.createdAt };
  }));
  if (!span) return null;
  const hidden = hiddenErrorReason(span);
  return {
    stepId: span.spanId,
    step: agentPrefixedName(span.toolName || span.modelId || span.traceName || span.spanType, span.spanType, span.metadata),
    errorType: hidden ? hidden.label : span.errorType ?? "",
    message: readableError(span.errorMessage) || (isTimeout(span) ? "This step timed out." : hidden?.note ? `${hidden.note}.` : "This step failed without an error message."),
  };
}

/** Waits before each read. The run turns failed a moment before its steps can be read, so an empty answer is asked again. */
const WAITS_MS = [300, 1500, 3000, 5000, 8000];

/**
 * Reads the run's steps and reports what broke it. A run that is not fully stored yet can look like it broke
 * somewhere else, so it keeps reading, and reports again, until all `spanCount` steps are there. Reports null
 * when nothing was found. Stops when `isLive` turns false.
 */
export async function readFirstFailure({ projectId, runId, spanCount, isLive, report, fetcher = fetch, wait = (ms) => new Promise<void>((done) => setTimeout(done, ms)) }: {
  projectId: string; runId: string; spanCount: number; isLive: () => boolean; report: (failure: FirstFailure | null) => void;
  fetcher?: typeof fetch; wait?: (ms: number) => Promise<void>;
}): Promise<void> {
  let reported = false;
  for (const ms of WAITS_MS) {
    await wait(ms);
    if (!isLive()) return;
    try {
      // A manual refresh skips the copy the server keeps for finished runs, which can predate the failed step.
      const response = await fetcher(`${spansUrl(projectId, runId)}?refresh=manual`, { cache: "no-store" });
      const spans = response.ok ? ((await response.json()) as { spans?: FailedSpan[] }).spans ?? [] : [];
      if (!isLive()) return;
      const found = firstFailure(spans);
      if (!found) continue;
      report(found);
      reported = true;
      if (spans.length >= spanCount) return;
    } catch {
      // Offline or a dropped request: the next read tries again.
    }
  }
  if (!reported && isLive()) report(null);
}

/** The failure to show for a failed run: undefined while looking, null when it could not be found. Looks again as steps arrive. */
export function useFirstFailure(projectId: string, run: { runId: string; status: string; spanCount: number } | null): FirstFailure | null | undefined {
  const [found, setFound] = useState<{ runId: string; failure: FirstFailure | null }>();
  const runId = run?.status === "failed" ? run.runId : null;
  const spanCount = run?.spanCount ?? 0;
  useEffect(() => {
    if (!runId || !projectId) return;
    let live = true;
    void readFirstFailure({
      projectId, runId, spanCount, isLive: () => live,
      // A later read that comes back empty never replaces an error already on screen.
      report: (failure) => setFound((current) => (!failure && current?.runId === runId ? current : { runId, failure })),
    });
    return () => { live = false; };
  }, [projectId, runId, spanCount]);
  return found && found.runId === runId ? found.failure : undefined;
}
