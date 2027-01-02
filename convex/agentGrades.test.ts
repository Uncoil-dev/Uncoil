/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { LOOKS_WRONG } from "./autoScoring";
import { EARLIER_LOOKS_WRONG } from "./earlierRubrics";
import schema from "./schema";
const modules = import.meta.glob("./**/*.ts");

async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const now = Date.now();
    const projectId = await ctx.db.insert("projects", { name: "Mine", clerkOrgId: "org", clerkUserId: "owner", apiKeyHash: "mine", apiKeyStatus: "active" });
    await ctx.db.insert("projects", { name: "Read only", clerkOrgId: "org2", clerkUserId: "o2", apiKeyHash: "reader", apiKeyStatus: "active", apiKeyScope: "read" });
    const judgeId = await ctx.db.insert("evaluators", { projectId, name: "Answers the question", type: "llm_judge", criteria: "fallback", active: true, createdBy: "owner", createdAt: now, updatedAt: now });
    await ctx.db.insert("evaluatorVersions", { projectId, evaluatorId: judgeId, version: 2, config: { target: "span", scoreType: "boolean", prompt: "Give 1 when the answer does what was asked.", minScore: 0.7, sampleRate: 1, enabledOnline: true }, createdBy: "owner", createdAt: now });
    const codeId = await ctx.db.insert("evaluators", { projectId, name: "Valid JSON", type: "code", criteria: "json_valid", active: true, createdBy: "owner", createdAt: now, updatedAt: now });
    await ctx.db.insert("evaluatorVersions", { projectId, evaluatorId: codeId, version: 1, config: { target: "span", scoreType: "boolean", rule: "json_valid", sampleRate: 1, enabledOnline: true }, createdBy: "owner", createdAt: now });
    await ctx.db.insert("agentRuns", { projectId, runId: "run-1", status: "completed", spanCount: 2, totalCostUsd: 0, startedAt: new Date(now).toISOString() });
    return { projectId, judgeId: String(judgeId), codeId: String(codeId) };
  });
  return { t, ...ids };
}

test("lists only AI checks, with the rubric the agent should grade by", async () => {
  const { t, judgeId } = await setup();
  expect(await t.query(api.agentGrades.listChecks, { apiKeyHash: "mine" })).toEqual([
    { checkId: judgeId, name: "Answers the question", active: true, rubric: "Give 1 when the answer does what was asked.", reads: "the step's input and output", passAt: 0.7 },
  ]);
  expect(await t.query(api.agentGrades.listChecks, { apiKeyHash: "nope" })).toBeNull();
});

test("both texts the looks-wrong template was saved with before are known as earlier texts", () => {
  for (const ending of ["or contains an error message or placeholder text.", "When you give 0, name the step that contradicts the answer, or the action that no step did."]) {
    expect(EARLIER_LOOKS_WRONG.filter((text) => text.endsWith(ending))).toHaveLength(1);
  }
});

test.each(EARLIER_LOOKS_WRONG)("a failed looks-wrong grade says so, and a check saved with an earlier text of the template is graded by today's", async (earlier) => {
  const { t, judgeId } = await setup();
  await t.run(async (ctx) => {
    const version = await ctx.db.query("evaluatorVersions").withIndex("by_evaluatorId", (q) => q.eq("evaluatorId", judgeId as Id<"evaluators">)).first();
    await ctx.db.patch(version!._id, { config: { ...version!.config, template: "looks_wrong", prompt: earlier } });
  });
  expect((await t.query(api.agentGrades.listChecks, { apiKeyHash: "mine" }))![0]).toMatchObject({ rubric: LOOKS_WRONG.rubric, reads: expect.stringContaining("every tool step") });
  expect(await t.mutation(api.agentGrades.saveGrade, { apiKeyHash: "mine", checkId: judgeId, runId: "run-1", score: 0, explanation: "The refund was refused." })).toMatchObject({ looksWrong: true });
});

test("a saved grade shows up like Uncoil's own, costs nothing and is kept only once", async () => {
  const { t, projectId, judgeId } = await setup();
  const grade = { apiKeyHash: "mine", checkId: judgeId, runId: "run-1", spanId: "s1", score: 0.4, explanation: "It answered a different question." };
  expect(await t.mutation(api.agentGrades.saveGrade, grade)).toEqual({ saved: true, passed: false, looksWrong: false });
  expect(await t.mutation(api.agentGrades.saveGrade, { ...grade, score: 1 })).toEqual({ saved: false, reason: "already_graded" });
  const stored = await t.run(async (ctx) => ({
    results: await ctx.db.query("evaluationResults").collect(),
    scores: await ctx.db.query("scores").collect(),
    usage: await ctx.db.query("aiCheckUsage").collect(),
  }));
  expect(stored.results).toHaveLength(1);
  expect(stored.results[0]).toMatchObject({ projectId, value: false, status: "failed", costUsd: 0, evaluatorVersion: 2, dedupeKey: `run-1:s1:${judgeId}:2` });
  expect(stored.results[0].explanation).toContain("Graded by your coding agent. It answered a different question.");
  expect(stored.scores[0]).toMatchObject({ name: "Answers the question", source: "llm", value: false });
  expect(stored.usage).toEqual([]);
});

test("a saved grade hides keys and email addresses the agent repeats", async () => {
  const { t, judgeId } = await setup();
  await t.mutation(api.agentGrades.saveGrade, { apiKeyHash: "mine", checkId: judgeId, runId: "run-1", score: 0.4, explanation: `Mailed ann@corp.example with sk-proj-${"Ab1".repeat(12)}, 1,204.50 too much.` });
  const [result] = await t.run((ctx) => ctx.db.query("evaluationResults").collect());
  expect(result.explanation).toBe("Graded by your coding agent. Mailed [REDACTED_EMAIL] with [REDACTED_API_KEY], 1,204.50 too much.");
});

test("refuses read-only keys, code checks, other runs and bad scores", async () => {
  const { t, judgeId, codeId } = await setup();
  const grade = { apiKeyHash: "mine", checkId: judgeId, runId: "run-1", score: 0.9, explanation: "Fine." };
  expect(await t.mutation(api.agentGrades.saveGrade, { ...grade, apiKeyHash: "reader" })).toBeNull();
  await expect(t.mutation(api.agentGrades.saveGrade, { ...grade, checkId: codeId })).rejects.toThrow("Unknown AI check");
  await expect(t.mutation(api.agentGrades.saveGrade, { ...grade, runId: "someone-elses" })).rejects.toThrow("Run not found");
  await expect(t.mutation(api.agentGrades.saveGrade, { ...grade, score: 7 })).rejects.toThrow("score must be");
  await expect(t.mutation(api.agentGrades.saveGrade, { ...grade, explanation: "  " })).rejects.toThrow("explanation is required");
});
