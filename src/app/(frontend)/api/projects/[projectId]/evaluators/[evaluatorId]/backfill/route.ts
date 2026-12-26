import { NextRequest, NextResponse } from "next/server";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { getAuthedConvexClient } from "@/lib/convex-server";
import { AI_DOWN_MESSAGE } from "@/lib/ai-answer";
import { AI_OFF_MESSAGE } from "@/lib/hosted-ai";
import { reportHandledError } from "@/lib/crash-report";
import { aiChecksLeft, BACKFILL_MAX_DAYS, BACKFILL_SCAN_RUNS, backfillKey, planBackfill } from "@/lib/evaluator-backfill";
import { openOwnConnection } from "@/lib/own-connection";
import { readJudgeRun, tryReportWrongAnswer } from "@/lib/judge-run";
import { backfillRuns } from "@/lib/tinybird";
import { convexSiteUrl } from "@/lib/convex-site-url";

const CONCURRENCY = 4;
type Body = { days?: number; confirm?: boolean };

/**
 * Run one evaluator on runs that already happened. Without `confirm` it only counts: how many runs match, how many
 * the evaluator has not graded yet, and what the AI grades will use. With `confirm` it grades the newest ungraded runs
 * through the same path as live grading, so the plan's AI check limits and a project's own key apply unchanged.
 * Counting is open to everyone in the project; grading needs a role that may change it.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ projectId: string; evaluatorId: string }> }) {
  const { projectId, evaluatorId } = await params;
  let body: Body = {};
  try { body = await request.json() as Body; } catch { /* an empty body means the defaults */ }
  const days = Math.min(BACKFILL_MAX_DAYS, Math.max(1, Math.floor(Number(body.days ?? 7)) || 7));
  let convex;
  try { convex = await getAuthedConvexClient(); } catch { return NextResponse.json({ error: "Sign in again to continue." }, { status: 401 }); }
  try {
    if (body.confirm === true && !(await convex.query(api.projects.myAccess, { projectId: projectId as Id<"projects"> }))?.canChange) return NextResponse.json({ error: "Your role can count past runs but not grade them. Ask a developer or an admin in your workspace." }, { status: 403 });
    const evaluator = await convex.query(api.evaluators.get, { projectId: projectId as Id<"projects">, evaluatorId: evaluatorId as Id<"evaluators"> });
    if (!evaluator) return NextResponse.json({ error: "Evaluator not found or switched off." }, { status: 404 });
    const version = await convex.query(api.evaluators.latestVersion, { projectId: projectId as Id<"projects">, evaluatorId: evaluator._id });
    const isJudge = evaluator.type === "llm_judge";
    const now = Date.now();
    const scan = await backfillRuns(projectId, now - days * 86_400_000, now, BACKFILL_SCAN_RUNS);
    const graded = new Set(await convex.query(api.evaluators.gradedKeys, { projectId: projectId as Id<"projects">, evaluatorId: evaluator._id, version }));
    const pending = scan.rows.filter((row) => !graded.has(backfillKey(row.runId, row.spanId, evaluator._id, version)));
    // Runs past the scan are counted as ungraded; the batch only ever takes the newest ones anyway.
    const alreadyGraded = scan.rows.length - pending.length;
    const { own, stop } = isJudge ? await openOwnConnection(convex, projectId) : { own: null };
    if (stop) return stop;
    const summary = isJudge && !own ? await convex.query(api.aiChecks.summary, { projectId: projectId as Id<"projects"> }) : null;
    if (summary && !summary.aiOn) return NextResponse.json({ error: AI_OFF_MESSAGE }, { status: 403 });
    const plan = planBackfill({ matching: scan.total, alreadyGraded, isJudge, ownKey: Boolean(own), checksLeft: summary ? aiChecksLeft(summary) : null });
    if (body.confirm !== true) return NextResponse.json({ days, plan });

    const secret = process.env.EVALUATION_INTERNAL_SECRET;
    const convexSite = convexSiteUrl();
    if (!secret || !convexSite) return NextResponse.json({ error: "Grading is not set up on this server." }, { status: 503 });
    const batch = pending.slice(0, plan.toGrade);
    const withText = batch.length ? await backfillRuns(projectId, now - days * 86_400_000, now, batch.length, batch.map((row) => row.runId)) : { rows: [] };
    let graded_ = 0;
    let failed = 0;
    let skipped = 0;
    let aiDown = false;
    for (let i = 0; i < withText.rows.length && !aiDown; i += CONCURRENCY) {
      await Promise.all(withText.rows.slice(i, i + CONCURRENCY).map(async (row) => {
        try {
          const run = isJudge && row.spanType === "run_end" ? (await readJudgeRun(projectId, row.runId, row.spanId))?.run : undefined;
          const response = await fetch(`${convexSite}/evaluation/online`, {
            method: "POST",
            signal: AbortSignal.timeout(60_000),
            headers: { "content-type": "application/json", "x-uncoil-evaluation-secret": secret },
            body: JSON.stringify({ backfillEvaluatorId: evaluator._id, projectId, traceId: row.runId, spanId: row.spanId, spanType: row.spanType, input: row.input, output: row.output, modelId: row.modelId, run, hasAiSwitch: true, judge: own ? { apiKey: own.apiKey, baseUrl: own.baseUrl, model: own.model, provider: own.provider } : undefined }),
          });
          const result = response.ok ? await response.json() as { evaluated?: number; results?: Array<{ status: string; noAnswer?: boolean; looksWrong?: string }> } : null;
          if (!result || !result.evaluated) skipped += 1;
          else if (result.results?.some((item) => item.noAnswer)) { aiDown = true; skipped += 1; }
          else if (result.results?.some((item) => item.status === "error")) failed += 1;
          else graded_ += 1;
          const wrong = result?.results?.find((item) => item.looksWrong !== undefined);
          if (wrong) await tryReportWrongAnswer(projectId, row.runId, wrong.looksWrong!);
        } catch { failed += 1; }
      }));
    }
    return NextResponse.json({ days, plan, result: { graded: graded_, failed, skipped }, note: aiDown ? AI_DOWN_MESSAGE : undefined });
  } catch (error) {
    await reportHandledError("POST /api/projects/[projectId]/evaluators/[evaluatorId]/backfill", error);
    return NextResponse.json({ error: "Could not run the evaluator on past runs. Try again in a moment." }, { status: 503 });
  }
}
