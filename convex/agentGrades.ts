import { v } from "convex/values";
import { mutation, query, type QueryCtx } from "./functions";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { keyAllows, type ApiKeyAction } from "./apiKeyAccess";
import { projectForKeyHash } from "./projectApiKeys";
import { judgeRubric } from "./autoScoring";
import { redactComment } from "../src/lib/comment-redaction";

/**
 * AI checks graded by the project's own coding agent (Claude Code, Codex, OpenCode...) through the
 * Uncoil MCP server. The agent reads the rubric and the run, grades it on the person's own plan, and
 * saves the grade here. Uncoil calls no model, so these grades never count against AI check limits.
 * Functions take the API key's hash, which only the server can compute.
 */
const MAX_EXPLANATION = 2000;
const MAX_ID = 200;

async function projectFor(ctx: QueryCtx, apiKeyHash: string, action: ApiKeyAction) {
  const project = await projectForKeyHash(ctx, apiKeyHash);
  return project && keyAllows(project, action, Date.now()) ? project : null;
}

async function latestJudges(ctx: QueryCtx, projectId: Id<"projects">) {
  const evaluators = await ctx.db.query("evaluators").withIndex("by_projectId", (q) => q.eq("projectId", projectId)).take(100);
  const judges = await Promise.all(evaluators.filter((item) => item.type === "llm_judge").map(async (evaluator) => {
    const version = await ctx.db.query("evaluatorVersions").withIndex("by_evaluatorId", (q) => q.eq("evaluatorId", evaluator._id)).order("desc").first();
    return version ? { evaluator, version } : null;
  }));
  return judges.filter((item): item is NonNullable<typeof item> => item !== null);
}

/** The project's AI checks with the rubric an agent needs to grade them. Null for an unknown or paused key. */
export const listChecks = query({
  args: { apiKeyHash: v.string() },
  handler: async (ctx, { apiKeyHash }) => {
    const project = await projectFor(ctx, apiKeyHash, "read");
    if (!project) return null;
    return (await latestJudges(ctx, project._id)).map(({ evaluator, version }) => ({
      checkId: String(evaluator._id),
      name: evaluator.name,
      active: evaluator.active,
      rubric: judgeRubric(version.config, evaluator.criteria),
      reads: version.config.template === "looks_wrong" ? "the whole run: the question, every tool step with what it returned, and the final answer" : "the step's input and output",
      passAt: version.config.minScore ?? 0.5,
    }));
  },
});

/**
 * Saves one grade from the person's coding agent. A step keeps its first grade at a check version,
 * whether the agent or Uncoil graded it, so nothing is graded or counted twice.
 */
export const saveGrade = mutation({
  args: { apiKeyHash: v.string(), checkId: v.string(), runId: v.string(), spanId: v.optional(v.string()), score: v.number(), explanation: v.string() },
  handler: async (ctx, args) => {
    const project = await projectFor(ctx, args.apiKeyHash, "send");
    if (!project) return null;
    const runId = args.runId.trim();
    const spanId = args.spanId?.trim() || undefined;
    const explanation = redactComment(args.explanation.trim(), project);
    if (!runId || runId.length > MAX_ID || (spanId && spanId.length > MAX_ID)) throw new Error("runId and spanId must be 1-200 characters.");
    if (!Number.isFinite(args.score) || args.score < 0 || args.score > 1) throw new Error("score must be a number from 0 to 1.");
    if (!explanation) throw new Error("An explanation is required.");
    const judge = (await latestJudges(ctx, project._id)).find((item) => String(item.evaluator._id) === args.checkId.trim());
    if (!judge) throw new Error("Unknown AI check. Call list_ai_checks for this project's checks.");
    const run = await ctx.db.query("agentRuns").withIndex("by_projectId_and_runId", (q) => q.eq("projectId", project._id).eq("runId", runId)).first();
    if (!run) throw new Error("Run not found in this project.");

    const { evaluator, version } = judge;
    // Same key format as Uncoil's own grades, so a step graded either way is never graded again.
    const dedupeKey = `${runId}:${spanId ?? "run"}:${evaluator._id}:${version.version}`;
    if (await ctx.db.query("evaluationResults").withIndex("by_dedupeKey", (q) => q.eq("dedupeKey", dedupeKey)).first()) return { saved: false, reason: "already_graded" as const };

    const config = version.config;
    const passed = args.score >= (config.minScore ?? 0.5);
    const value = config.scoreType === "boolean" ? passed : config.scoreType === "numeric" ? args.score : config.scoreType === "text" ? explanation.slice(0, MAX_EXPLANATION) : String(args.score);
    const existingJob = await ctx.db.query("evaluationJobs").withIndex("by_traceId", (q) => q.eq("traceId", runId)).first();
    const jobId = existingJob && existingJob.projectId === project._id && existingJob.mode === "online"
      ? existingJob._id
      : await ctx.db.insert("evaluationJobs", { projectId: project._id, mode: "online", status: "running", traceId: runId, itemCount: 0, completedCount: 0, failedCount: 0, createdBy: "coding-agent", createdAt: Date.now() });
    await ctx.runMutation(internal.evaluationEngine.persistExecutionResult, {
      projectId: project._id, jobId, evaluatorId: evaluator._id, evaluatorVersion: version.version, traceId: runId, spanId,
      value, dataType: config.scoreType, status: passed ? "passed" : "failed",
      explanation: `Graded by your coding agent. ${explanation.slice(0, MAX_EXPLANATION)}`, costUsd: 0, dedupeKey,
    });
    return { saved: true, passed, looksWrong: config.template === "looks_wrong" && !passed };
  },
});
