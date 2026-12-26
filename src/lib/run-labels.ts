import { explainFailure } from "./explain-failure.ts";
import { classifyRun, timeMs, type ClassifyRun, type ClassifySpan, type FailureTypeId } from "./failure-types.ts";
import { ruleFacets } from "./trace-facets.ts";

/** Bumped whenever a rule changes, so newer labels can be told apart from older ones. */
export const CLASSIFIER_VERSION = 5;

export type LabelSpan = ClassifySpan & { costUsd?: number; latencyMs?: number; endUserId?: string; sessionId?: string; environment?: string; release?: string };

/** One row per labelled run: its failure type with the reason, and the figures the impact card adds up. */
export type RunLabelRow = {
  projectId: string; runId: string; createdAt: string;
  environment: string; release: string; endUserId: string; sessionId: string;
  status: "failed" | "completed" | "recovered";
  failureType: FailureTypeId | ""; /** "ai_check" when the project's own check read the answer as wrong. */ failureSource: "rules" | "ai_check";
  evidenceSpanId: string; evidence: string;
  /** 1 when a later user message in the run reads as negative. Only meaningful when `replied` is 1. */
  frustrated: 0 | 1; replied: 0 | 1;
  costUsd: number; wastedAfterFailureUsd: number; timeToFailMs: number;
  classifierVersion: number;
  /** Stored step rows the label was made from. A run that has more now is labelled again. */
  steps: number;
};

const USER_TYPES = new Set(["user", "message", "input", "human"]);
const startMs = (span: LabelSpan) => timeMs(span.createdAt);
const first = (spans: LabelSpan[], pick: (span: LabelSpan) => string | undefined) => spans.map(pick).find(Boolean) ?? "";

/** Builds the label row for one finished run from its spans. Rules only, no network. */
export function runLabelRow(projectId: string, runId: string, spans: LabelSpan[], run: ClassifyRun = {}, steps = spans.length): RunLabelRow {
  const ordered = [...spans].sort((a, b) => startMs(a) - startMs(b));
  const label = classifyRun(ordered, run);
  const facetSpans = ordered.map((s) => ({ ...s, input: s.input ?? undefined, output: s.output ?? undefined }));
  // explainFailure reads ISO times, so ClickHouse times are converted first.
  const explained = explainFailure(ordered.map((s) => ({ ...s, createdAt: new Date(startMs(s)).toISOString() })));
  const replies = ordered.filter((s) => USER_TYPES.has(s.spanType) && s.input?.trim()).length;
  const sentiment = replies > 1 ? ruleFacets(facetSpans).sentiment : "Neutral";
  const failedStep = explained ? ordered[explained.stepIndex - 1] : undefined;
  const runStart = ordered.length ? startMs(ordered[0]) : 0;
  const failed = run.status === "failed" || (Boolean(label) && run.status !== "completed");
  return {
    projectId, runId, createdAt: new Date(ordered.length ? startMs(ordered[0]) : Date.now()).toISOString(),
    environment: first(ordered, (s) => s.environment), release: first(ordered, (s) => s.release),
    endUserId: first(ordered, (s) => s.endUserId), sessionId: first(ordered, (s) => s.sessionId),
    status: failed ? "failed" : label?.recovered ? "recovered" : "completed",
    failureType: label?.type ?? "", failureSource: "rules",
    evidenceSpanId: label?.stepId ?? "", evidence: label?.evidence ?? "",
    frustrated: sentiment === "Negative" || sentiment === "Mixed" ? 1 : 0, replied: replies > 1 ? 1 : 0,
    costUsd: ordered.reduce((sum, s) => sum + (s.costUsd ?? 0), 0),
    wastedAfterFailureUsd: explained?.afterUsd ?? 0,
    timeToFailMs: failedStep ? Math.round(Math.max(0, startMs(failedStep) + (failedStep.latencyMs ?? 0) - runStart)) : 0,
    classifierVersion: CLASSIFIER_VERSION, steps,
  };
}
