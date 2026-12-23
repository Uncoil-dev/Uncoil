/** Reads a stored run for the "looks wrong" AI check, and shows a wrong answer it found where the rules show theirs. */
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { runSummaryFromSpans } from "@/inngest/run-labels";
import { getConvexClient } from "@/lib/convex";
import { redactJudgeText } from "@/lib/judge-redaction";
import { judgeRun } from "@/lib/judge-steps";
import { redactCredentials } from "@/lib/redaction";
import { runLabelRow } from "@/lib/run-labels";
import { getSpansForRun, insertRunLabels, storedStepCount } from "@/lib/tinybird";

/** The question, the steps and the final answer of a run, or null when it has no final answer. `endSpanId` defaults to its last run end. */
export async function readJudgeRun(projectId: string, runId: string, endSpanId?: string) {
  const spans = await getSpansForRun(runId, projectId);
  const end = endSpanId ? spans.find((span) => span.spanId === endSpanId) : spans.findLast((span) => span.spanType === "run_end");
  return end ? { input: end.input, output: end.output, run: judgeRun(spans, end.spanId) } : null;
}

const MAX_EVIDENCE = 300;

/**
 * Counts a run for the "Wrong answers" alert and puts it on the Failures page as a possible wrong answer. A run the rules
 * already gave a type keeps that type there. Safe to repeat: the alert counts a run once and the label is the same.
 */
export async function reportWrongAnswer(projectId: string, runId: string, reason: string) {
  const [spans, steps] = await Promise.all([getSpansForRun(runId, projectId), storedStepCount(projectId, runId)]);
  const row = runLabelRow(projectId, runId, spans, runSummaryFromSpans(spans), steps);
  if (!spans.length || row.status === "failed") return;
  if (!row.failureType) {
    const end = spans.findLast((span) => span.spanType === "run_end");
    // A coding agent may quote the run as it is stored, so its reason is masked like the text a judge reads.
    const evidence = `Your AI check: ${redactJudgeText(redactCredentials(reason))}`.slice(0, MAX_EVIDENCE);
    await insertRunLabels([{ ...row, failureType: "possible_wrong_answer", failureSource: "ai_check", evidenceSpanId: end?.spanId ?? "", evidence }]);
  }
  await getConvexClient().mutation(api.agentRuns.markFlagged, { serverSecret: process.env.EVALUATION_INTERNAL_SECRET ?? "", projectId: projectId as Id<"projects">, runIds: [runId] });
}

/** For callers that cannot come back later, so it tries twice here: the grade is saved by then, so a failure is logged and the grade stands. */
export const tryReportWrongAnswer = (projectId: string, runId: string, reason: string) => reportWrongAnswer(projectId, runId, reason)
  .catch(() => reportWrongAnswer(projectId, runId, reason))
  .catch((error) => console.error("A wrong answer found by an AI check could not be shown:", { runId, error }));
