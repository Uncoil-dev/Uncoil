"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useActivityPoll } from "@/hooks/use-activity-poll";
import { DEMO_PROJECT_ID } from "@/lib/demo/demo-config";
import type { FixPromptSpan } from "@/lib/fix-prompt";
import { catchUpOnReturn, livePollDelay } from "@/lib/live-poll-delay";
import { checkRun, describeNextRun, type RunCheck } from "@/lib/next-run";
import type { TraceListRow } from "@/lib/tinybird";
import { encodeValues } from "./facet-filter";
import { fixAfter, rememberFix } from "./fixes";
import { parseTime, runEndedFailed, runRunning } from "./format";
import { takeSpans } from "./span-prefetch";

/** The failed run, and the step in it to look for in the runs after it. */
export type FailedRun = { projectId: string; runId: string; traceName: string; steps: FixPromptSpan[]; step: { step: string; name: string }; request?: string };

const READ_AT_ONCE = 3;
const LISTED = 10;

const startOf = (steps: FixPromptSpan[]) => Math.min(...steps.map((step) => Date.parse(step.createdAt)));

/** Runs with this name that started after `after`, newest first. The server widens short ranges, so the times are checked here too. */
async function runsAfter({ projectId, runId, traceName }: FailedRun, after: number) {
  const params = new URLSearchParams({ traceName: encodeValues([traceName]), from: String(Math.floor(after)), pageSize: String(LISTED), rows: "only" });
  const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/traces?${params}`, { cache: "no-store" });
  if (!response.ok) throw new Error(`runs ${response.status}`);
  const { rows } = (await response.json()) as { rows: TraceListRow[] };
  const later = rows.map((row) => ({ ...row, at: parseTime(row.startedAt) })).filter((row) => row.runId !== runId && row.at > after).sort((a, b) => b.at - a.at);
  return { rows: later, more: rows.length >= LISTED };
}

/** Every text field filled in and every time in one format, which the comparison needs. */
const filled = (steps: FixPromptSpan[]) => steps.map((step) => ({
  ...step, createdAt: new Date(parseTime(step.createdAt)).toISOString(), input: step.input ?? "", output: step.output ?? "", modelId: step.modelId ?? "",
  toolName: step.toolName ?? "", errorType: step.errorType ?? "", errorMessage: step.errorMessage ?? "",
}));

/** What was read about the later runs, by run id. `check` is missing for a run that had started before the cutoff after all. */
export type ReadRuns = Map<string, { steps: number; check?: RunCheck }>;
export type FoundRuns = { checks: RunCheck[]; all: boolean; running: boolean; newest: number; now: number };

/** Reads up to three finished runs since `after` that `read` does not hold yet, and compares them with the failed one. */
export async function findRuns(failed: FailedRun, after: number, read: ReadRuns): Promise<FoundRuns> {
  const { rows, more } = await runsAfter(failed, after);
  const finished = rows.filter((row) => !runRunning(row));
  // Steps can arrive after the run itself, so a run is read again when its number of steps grew.
  const fresh = finished.filter((row) => read.get(row.runId)?.steps !== Number(row.spanCount)).slice(0, READ_AT_ONCE);
  await Promise.all(fresh.map(async (row) => {
    const { ok, body } = await takeSpans(failed.projectId, row.runId);
    if (!ok || !body.spans?.length) return;
    const steps = filled(body.spans as FixPromptSpan[]);
    // The list counts only steps inside its window, so a run from before the cutoff can look like a new one there.
    const check = startOf(steps) > after ? checkRun(failed.steps, failed.step.step, { runId: row.runId, at: row.at, environment: row.environment, failed: runEndedFailed(row), steps }) : null;
    read.set(row.runId, { steps: Number(row.spanCount), check: check ?? undefined });
  }));
  const running = finished.length < rows.length;
  return {
    checks: finished.flatMap((row) => read.get(row.runId)?.check ?? []), running, newest: rows[0]?.at ?? after, now: Date.now(),
    all: !running && !more && finished.every((row) => read.has(row.runId)),
  };
}

/**
 * What the agent's runs after a failed one did at the step that failed. It looks once when the failed run is opened.
 * After a hand-off it keeps looking while the page is open, at the pace of the Tracing list, and counts only runs that
 * started after the hand-off.
 */
export function useNextRun(run: FailedRun | null) {
  const projectId = run?.projectId, runId = run?.runId, stepId = run?.step.step;
  const stored = useMemo(() => (projectId && runId ? fixAfter({ projectId, runId }) : null), [projectId, runId]);
  const [cutoff, setCutoff] = useState<number | null>(null);
  const after = cutoff ?? stored;
  const [found, setFound] = useState<(FoundRuns & { after: number | null; stepId?: string }) | null>(null);
  const latest = useRef(run);
  useEffect(() => { latest.current = run; });
  const read = useRef<ReadRuns>(new Map());

  const look = useCallback(async (isCurrent: () => boolean) => {
    const failed = latest.current;
    if (!failed) return;
    const next = await findRuns(failed, after ?? startOf(failed.steps), read.current);
    if (isCurrent()) setFound({ ...next, after, stepId: failed.step.step });
  }, [after]);

  useEffect(() => {
    if (!stepId) return;
    let live = true;
    // Another cutoff or another step to look for makes every earlier answer wrong.
    read.current = new Map();
    look(() => live).catch(() => undefined);
    return () => { live = false; };
  }, [look, stepId]);

  // Only a run that was handed over is followed, so any other needs no activity mark.
  const { mark, changedAt, takeFresh } = useActivityPoll(after !== null && projectId ? projectId : DEMO_PROJECT_ID);
  useEffect(() => {
    if (after === null || !stepId) return;
    let stopped = false;
    let busy = false;
    let failures = 0;
    let timer: ReturnType<typeof setTimeout>;
    const wait = () => livePollDelay({ hasMark: mark !== undefined, msSinceMarkChange: Date.now() - changedAt(), failures });
    const tick = async () => {
      if (busy) return;
      busy = true;
      if (!document.hidden) await look(() => !stopped).then(() => { failures = 0; }, () => { failures += 1; });
      busy = false;
      if (!stopped) timer = setTimeout(tick, wait());
    };
    timer = setTimeout(tick, takeFresh() ? 0 : wait());
    const stopCatchUp = catchUpOnReturn(() => { if (stopped || busy) return; clearTimeout(timer); timer = setTimeout(tick, 0); });
    return () => { stopped = true; clearTimeout(timer); stopCatchUp(); };
  }, [after, stepId, look, mark, changedAt, takeFresh]);

  const seen = found?.newest ?? 0;
  /** Call it when the failure is handed to a coding agent. Runs that had started by then don't count. */
  const handedOff = useCallback(async () => {
    const failed = latest.current;
    if (!failed) return;
    setFound(null);
    const start = startOf(failed.steps);
    const newest = await runsAfter(failed, start).then(({ rows }) => rows[0]?.at ?? start, () => Math.max(start, seen));
    rememberFix({ projectId: failed.projectId, runId: failed.runId, after: newest });
    setCutoff(newest);
  }, [seen]);

  const next = useMemo(() => {
    if (!run || !found || found.after !== after || found.stepId !== run.step.step) return null;
    const environment = run.steps.map((step) => (step as { environment?: string }).environment).find(Boolean) ?? "";
    return describeNextRun(found.checks, { step: run.step, environment, request: run.request, all: found.all, running: found.running, now: found.now });
  }, [found, after, run]);
  return { next, handed: after !== null, handedOff };
}
