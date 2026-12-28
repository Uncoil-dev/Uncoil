"use client";

import { useCallback, useEffect, useState } from "react";
import { hiddenErrorReason } from "@/components/dashboard/tracing/format";
import { spansUrl } from "@/components/dashboard/tracing/span-prefetch";
import { readableError } from "@/lib/readable-error";
import { endingFailure } from "@/lib/ending-failure";
import { isTimeout } from "@/lib/step-fix";
import { isoTime, stepName, type RunSpan } from "@/components/onboarding/run-steps";

export type FirstFailure = { stepId: string; step: string; errorType: string; message: string };

/** The step that broke a run and its error in plain words. Null when no step failed. */
export function firstFailure(spans: RunSpan[]): FirstFailure | null {
  const span = endingFailure(spans.map((item) => ({ ...item, createdAt: isoTime(item.createdAt) })))?.step;
  if (!span) return null;
  const hidden = hiddenErrorReason(span);
  return {
    stepId: span.spanId,
    step: stepName(span),
    errorType: hidden ? hidden.label : span.errorType ?? "",
    message: readableError(span.errorMessage) || (isTimeout(span) ? "This step timed out." : hidden?.note ? `${hidden.note}.` : "This step failed without an error message."),
  };
}

/** Waits before each read. A run ends a moment before its steps can be read, so an empty answer is asked again. */
const WAITS_MS = [300, 1500, 3000, 5000, 8000];
/** How often the steps of a run that is still going are read, at most. */
const RUNNING_READ_MS = 2000;

/** A manual refresh skips the copy the server keeps for finished runs, which can predate the last step. */
async function readSpans(projectId: string, runId: string, fetcher: typeof fetch = fetch): Promise<RunSpan[]> {
  const response = await fetcher(`${spansUrl(projectId, runId)}?refresh=manual`, { cache: "no-store" });
  return response.ok ? ((await response.json()) as { spans?: RunSpan[] }).spans ?? [] : [];
}

/**
 * Reads an ended run's steps and, when it failed, what broke it. A run that is not fully stored yet can look like it
 * broke somewhere else, so it keeps reading, and reports again, until all `spanCount` steps are there. Reports null
 * for what was not found. Stops when `isLive` turns false.
 */
export async function readFirstFailure({ projectId, runId, spanCount, failed = true, isLive, report, reportSteps = () => {}, fetcher = fetch, wait = (ms) => new Promise<void>((done) => setTimeout(done, ms)) }: {
  projectId: string; runId: string; spanCount: number; failed?: boolean; isLive: () => boolean;
  report: (failure: FirstFailure | null) => void; reportSteps?: (steps: RunSpan[] | null) => void;
  fetcher?: typeof fetch; wait?: (ms: number) => Promise<void>;
}): Promise<void> {
  let reported = false;
  let read = 0;
  for (const ms of WAITS_MS) {
    await wait(ms);
    if (!isLive()) return;
    try {
      const spans = await readSpans(projectId, runId, fetcher);
      if (!isLive()) return;
      if (spans.length > read) {
        read = spans.length;
        reportSteps(spans);
      }
      const found = failed ? firstFailure(spans) : null;
      if (failed && !found) continue;
      if (found) {
        report(found);
        reported = true;
      }
      if (spans.length && spans.length >= spanCount) return;
    } catch {
      // Offline or a dropped request: the next read tries again.
    }
  }
  if (!isLive()) return;
  if (failed && !reported) report(null);
  if (!read) reportSteps(null);
}

export type RunDetails = {
  /** The run's steps: undefined while looking, null when they could not be read. */
  steps: RunSpan[] | null | undefined;
  /** What broke a failed run: undefined while looking, null when it could not be found. */
  failure: FirstFailure | null | undefined;
};

/** The steps of the run on show and what broke it. Looks again as steps arrive. */
export function useRunDetails(projectId: string, run: { runId: string; status: string; spanCount: number } | null): RunDetails {
  const [found, setFound] = useState<{ runId: string } & RunDetails>();
  const runId = run?.runId ?? null;
  const spanCount = run?.spanCount ?? 0;
  const running = run?.status === "running";
  const failed = run?.status === "failed";

  // A later read that comes back empty never replaces what is already on screen.
  const keep = useCallback((id: string, next: Partial<RunDetails>) => setFound((current) => {
    const before = current?.runId === id ? current : { runId: id, steps: undefined, failure: undefined };
    return { runId: id, steps: next.steps ?? before.steps ?? next.steps, failure: next.failure ?? before.failure ?? next.failure };
  }), []);

  useEffect(() => {
    if (!runId || !projectId || running) return;
    let live = true;
    void readFirstFailure({
      projectId, runId, spanCount, failed, isLive: () => live,
      report: (failure) => keep(runId, { failure }),
      reportSteps: (steps) => keep(runId, { steps }),
    });
    return () => { live = false; };
  }, [projectId, runId, spanCount, running, failed, keep]);

  // A busy run adds steps faster than they need reading, so its own timer reads them and new steps never restart it.
  useEffect(() => {
    if (!runId || !projectId || !running) return;
    let live = true;
    const read = () => void readSpans(projectId, runId).then((steps) => { if (live && steps.length) keep(runId, { steps }); }).catch(() => undefined);
    read();
    const id = window.setInterval(read, RUNNING_READ_MS);
    return () => { live = false; window.clearInterval(id); };
  }, [projectId, runId, running, keep]);

  return found && found.runId === runId ? { steps: found.steps, failure: failed ? found.failure : undefined } : { steps: undefined, failure: undefined };
}
