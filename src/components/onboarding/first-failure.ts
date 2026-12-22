"use client";

import { useEffect, useState } from "react";
import { agentPrefixedName, hiddenErrorReason, parseTime } from "@/components/dashboard/tracing/format";
import { spansUrl } from "@/components/dashboard/tracing/span-prefetch";
import { readableError } from "@/lib/readable-error";
import { actionableFailures, isTimeout } from "@/lib/step-fix";

type FailedSpan = {
  spanId: string; parentSpanId?: string; spanType: string; createdAt: string; toolName?: string; modelId?: string; traceName?: string;
  input?: string; errorType?: string; errorMessage?: string; metadata?: string; timedOut?: boolean;
};

export type FirstFailure = { stepId: string; step: string; errorType: string; message: string };

/** The step that broke a run and its error in plain words: the same step the run view opens on. Null when no step failed. */
export function firstFailure(spans: FailedSpan[]): FirstFailure | null {
  const dated = spans.map((span) => {
    const at = parseTime(span.createdAt);
    return { ...span, createdAt: Number.isFinite(at) ? new Date(at).toISOString() : span.createdAt };
  });
  const actionable = actionableFailures(dated);
  const span = dated.filter(({ spanId }) => actionable.has(spanId)).sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];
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

/** Reads the run's steps until one of them explains the failure. Null when none did, or `isLive` turned false. */
export async function readFirstFailure(projectId: string, runId: string, isLive: () => boolean, fetcher: typeof fetch = fetch, wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms))): Promise<FirstFailure | null> {
  for (const ms of WAITS_MS) {
    await wait(ms);
    if (!isLive()) return null;
    try {
      // A manual refresh skips the copy the server keeps for finished runs, which can predate the failed step.
      const response = await fetcher(`${spansUrl(projectId, runId)}?refresh=manual`, { cache: "no-store" });
      const body = response.ok ? ((await response.json()) as { spans?: FailedSpan[] }) : null;
      const found = firstFailure(body?.spans ?? []);
      if (found) return found;
    } catch {
      // Offline or a dropped request: the next read tries again.
    }
  }
  return null;
}

/** The failure to show for a failed run: undefined while looking, null when it could not be found. Looks again as steps arrive. */
export function useFirstFailure(projectId: string, run: { runId: string; status: string; spanCount: number } | null): FirstFailure | null | undefined {
  const [found, setFound] = useState<{ runId: string; failure: FirstFailure | null }>();
  const runId = run?.status === "failed" ? run.runId : null;
  const spanCount = run?.spanCount;
  useEffect(() => {
    if (!runId || !projectId) return;
    let live = true;
    void readFirstFailure(projectId, runId, () => live).then((failure) => {
      // A later read that comes back empty never replaces an error already on screen.
      if (live) setFound((current) => (!failure && current?.runId === runId ? current : { runId, failure }));
    });
    return () => { live = false; };
  }, [projectId, runId, spanCount]);
  return found && found.runId === runId ? found.failure : undefined;
}
