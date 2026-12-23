/** Reads a stored run for the "looks wrong" AI check, and shows a wrong answer it found where the rules show theirs. */
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { runSummaryFromSpans } from "@/inngest/run-labels";
import { getConvexClient } from "@/lib/convex";
import { judgeRun } from "@/lib/judge-steps";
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
 * Puts a run on the Failures page as a possible wrong answer and counts it for the "Wrong answers" alert. A run the rules
 * already gave a type keeps it. The grade itself is saved by then, so a failure here is logged and never repeats the grading.
 */
export async function reportWrongAnswer(projectId: string, runId: string, reason: string) {
  try {
    const [spans, steps] = await Promise.all([getSpansForRun(runId, projectId), storedStepCount(projectId, runId)]);
    const row = runLabelRow(projectId, runId, spans, runSummaryFromSpans(spans), steps);
    if (!spans.length || row.failureType || row.status === "failed") return;
    const end = spans.findLast((span) => span.spanType === "run_end");
    await insertRunLabels([{ ...row, failureType: "possible_wrong_answer", failureSource: "ai_check", evidenceSpanId: end?.spanId ?? "", evidence: `Your AI check: ${reason}`.slice(0, MAX_EVIDENCE) }]);
    await getConvexClient().mutation(api.agentRuns.markFlagged, { serverSecret: process.env.EVALUATION_INTERNAL_SECRET ?? "", projectId: projectId as Id<"projects">, runIds: [runId] });
  } catch (error) {
    console.error("A wrong answer found by an AI check could not be shown:", { runId, error });
  }
}
