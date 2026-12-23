/// <reference types="vite/client" />
import { convexTest, type TestConvex } from "convex-test";
import type { FunctionReference } from "convex/server";
import { afterEach, describe, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import * as dashboards from "./dashboards";
import * as datasets from "./datasets";
import * as evaluation from "./evaluation";
import * as evaluationEngine from "./evaluationEngine";
import * as evaluators from "./evaluators";
import * as experiments from "./experiments";
import * as prompts from "./prompts";
import * as savedViews from "./savedViews";
import schema from "./schema";
import { HOSTED_AI } from "../src/lib/hosted-ai";

const modules = import.meta.glob("./**/*.ts");
const files = { dashboards, datasets, evaluation, evaluationEngine, evaluators, experiments, prompts, savedViews };
const by = { createdBy: "member", createdAt: 1 };

/** One project with a record of every kind these functions change. */
async function seed(t: TestConvex<typeof schema>) {
  return await t.run(async ({ db }) => {
    const projectId = await db.insert("projects", { name: "Test", clerkOrgId: "org", clerkUserId: "creator" });
    const base = { projectId, ...by, updatedAt: 1 };
    await db.insert("agentRuns", { projectId, runId: "run", status: "completed", spanCount: 1, totalCostUsd: 0, startedAt: "2026-01-01T00:00:00.000Z" });
    const dashboardId = await db.insert("dashboardConfigs", { ...base, name: "Board", isDefault: false });
    const widgetId = await db.insert("dashboardWidgets", { projectId, dashboardId, widgetType: "custom", position: 0, createdAt: 1 });
    const promptId = await db.insert("prompts", { ...base, name: "Prompt", type: "text" });
    const promptVersionId = await db.insert("promptVersions", { ...by, projectId, promptId, version: 1, content: "Hi", variables: [], labels: ["latest"] });
    const datasetId = await db.insert("datasets", { ...base, name: "Dataset" });
    const datasetItemId = await db.insert("datasetItems", { projectId, datasetId, input: "Question", createdAt: 1 });
    const evaluatorId = await db.insert("evaluators", { ...base, name: "Check", type: "code", criteria: "not_empty", active: true });
    const suiteId = await db.insert("evaluationSuites", { ...base, name: "Suite", datasetId, evaluatorIds: [evaluatorId], active: true });
    const jobId = await db.insert("evaluationJobs", { ...by, projectId, suiteId, mode: "offline", status: "completed", itemCount: 1, completedCount: 1, failedCount: 0 });
    await db.insert("evaluationResults", { projectId, jobId, evaluatorId, evaluatorVersion: 1, value: true, dataType: "boolean", status: "passed", createdAt: 1 });
    const monitorId = await db.insert("evaluationMonitors", { ...base, name: "Monitor", scoreName: "Check", aggregation: "count", threshold: 1, windowMinutes: 5, minSamples: 1, severity: "info", active: true });
    const experimentId = await db.insert("experiments", { ...by, projectId, datasetId, name: "Experiment", status: "draft" });
    return { projectId, dashboardId, widgetId, promptId, promptVersionId, datasetId, datasetItemId, evaluatorId, suiteId, jobId, monitorId, experimentId };
  });
}
type Ids = Awaited<ReturnType<typeof seed>>;
type Call = (ids: Ids) => Record<string, unknown>;

const chart = { title: "Runs", metric: "runs", view: "number" };
const layout = { x: 0, y: 0, w: 6, h: 7 };
const evaluator = { name: "New", type: "code", criteria: "not_empty", scoreType: "boolean", sampleRate: 1, enabledOnline: false };
const monitor = { name: "New", scoreName: "Check", aggregation: "count", threshold: 1, windowMinutes: 5, minSamples: 1, severity: "info" };
const view = { name: "View", target: "traces", query: {}, columns: [] };

/** Refused for viewers and annotators. */
const change: Record<string, Call> = {
  "dashboards.create": () => ({ name: "New" }),
  "dashboards.addWidget": ({ dashboardId }) => ({ dashboardId, widgetType: "latency" }),
  "dashboards.updateWidget": ({ dashboardId, widgetId }) => ({ dashboardId, widgetId, config: chart }),
  "dashboards.saveLayout": ({ dashboardId, widgetId }) => ({ dashboardId, items: [{ widgetId, layout }] }),
  "dashboards.removeWidget": ({ dashboardId, widgetId }) => ({ dashboardId, widgetId }),
  "dashboards.rename": ({ dashboardId }) => ({ dashboardId, name: "Renamed" }),
  "dashboards.reset": ({ dashboardId }) => ({ dashboardId }),
  "dashboards.remove": ({ dashboardId }) => ({ dashboardId }),
  "dashboards.reorderWidgets": ({ dashboardId, widgetId }) => ({ dashboardId, widgetIds: [widgetId] }),
  "datasets.updateItem": ({ datasetItemId }) => ({ itemId: datasetItemId, input: "Changed" }),
  "datasets.deleteItem": ({ datasetItemId }) => ({ itemId: datasetItemId }),
  "evaluation.createDataset": () => ({ name: "New" }),
  "evaluation.addDatasetItem": ({ datasetId }) => ({ datasetId, input: "New" }),
  "evaluation.promoteTraceToDataset": ({ datasetId }) => ({ datasetId, traceId: "run", input: "New" }),
  "evaluation.updateDataset": ({ datasetId }) => ({ datasetId, name: "Renamed" }),
  "evaluation.importItems": ({ datasetId }) => ({ datasetId, items: [{ input: "New" }] }),
  "evaluation.setDatasetAccess": ({ datasetId }) => ({ datasetId, access: "project" }),
  "evaluationEngine.createEvaluator": () => ({ ...evaluator, target: "trace" }),
  "evaluationEngine.createSuite": ({ datasetId, evaluatorId }) => ({ name: "New", datasetId, evaluatorIds: [evaluatorId] }),
  "evaluationEngine.createJob": ({ suiteId }) => ({ suiteId, mode: "offline", itemCount: 1 }),
  "evaluationEngine.promotePromptVersionIfGatePassed": ({ suiteId, jobId, promptVersionId }) => ({ suiteId, jobId, promptVersionId, environment: "production" }),
  "evaluationEngine.setJobStatus": ({ jobId }) => ({ jobId, status: "failed" }),
  "evaluationEngine.recordOfflineResult": ({ jobId, evaluatorId, datasetItemId }) => ({ jobId, evaluatorId, datasetItemId, evaluatorVersion: 1, value: true, dataType: "boolean", status: "passed" }),
  "evaluationEngine.createMonitor": () => monitor,
  "evaluationEngine.setMonitorActive": ({ monitorId }) => ({ monitorId, active: false }),
  "evaluators.create": () => ({ name: "New", type: "code", criteria: "not_empty" }),
  "evaluators.setActive": ({ evaluatorId }) => ({ evaluatorId, active: false }),
  "evaluators.update": ({ evaluatorId }) => ({ evaluatorId, name: "Renamed", criteria: "not_empty", scoreType: "boolean", sampleRate: 1, enabledOnline: false }),
  "experiments.create": ({ datasetId }) => ({ datasetId, name: "New" }),
  "experiments.setStatus": ({ experimentId }) => ({ experimentId, status: "running" }),
  "experiments.recordResult": ({ experimentId, datasetItemId }) => ({ experimentId, datasetItemId, output: "Answer" }),
  "prompts.create": () => ({ name: "New", type: "text", content: "Hi" }),
  "prompts.createVersion": ({ promptId }) => ({ promptId, content: "Hello" }),
  "prompts.update": ({ promptId }) => ({ promptId, name: "Renamed" }),
  "prompts.updateLabels": ({ promptVersionId }) => ({ versionId: promptVersionId, labels: ["staging"] }),
  "prompts.linkTrace": ({ promptVersionId }) => ({ promptVersionId, traceId: "run" }),
  "savedViews.save": () => ({ ...view, shared: true }),
};

/** Review work: refused for viewers only. */
const annotate: Record<string, Call> = {
  "evaluation.createScore": () => ({ traceId: "run", name: "tone", value: true, dataType: "boolean", source: "human" }),
  "evaluation.setFeedback": () => ({ traceId: "run", value: true }),
  "evaluationEngine.queueTraceForReview": () => ({ traceId: "run" }),
  "evaluationEngine.recordFeedback": () => ({ traceId: "run", kind: "thumb", value: true }),
};

/** Not decided by role: a person's own view, the AI allowance that Ask AI and word search draw on, and calls made with a key or secret. */
const otherwise = ["savedViews.remove", "evaluators.useAiCheck", "evaluators.startAi", "prompts.linkTraceFromApiKey", "evaluationEngine.recordApiFeedback"];

const mutation = (name: string) => {
  const [file, fn] = name.split(".");
  return (api as unknown as Record<string, Record<string, FunctionReference<"mutation">>>)[file][fn];
};
const everything = (t: TestConvex<typeof schema>) => t.run(async ({ db }) => Object.fromEntries(await Promise.all(Object.keys(schema.tables).map(async (table) => [table, await db.query(table as "projects").collect()]))));

/** Calls every function as one person, each on a fresh project, and lists the ones that were refused and changed nothing. */
async function refused(calls: Record<string, Call>, identity: { subject: string; orgRole: string }) {
  const names = await Promise.all(Object.entries(calls).map(async ([name, args]) => {
    const t = convexTest(schema, modules);
    const ids = await seed(t);
    const before = await everything(t);
    const error = await t.withIdentity({ orgId: "org", ...identity }).mutation(mutation(name), { projectId: ids.projectId, ...args(ids) }).then(() => null, (reason: Error) => reason.message);
    if (error === null) return null;
    expect(error, name).toMatch(/(Developer|Annotator) access required/);
    expect(await everything(t), name).toEqual(before);
    return name;
  }));
  return names.filter((name) => name !== null);
}

describe("what each role may change", () => {
  test("every public mutation in these files is listed here", () => {
    const found = Object.entries(files).flatMap(([file, exported]) => Object.entries(exported).filter(([, fn]) => (fn as { isMutation?: boolean }).isMutation && (fn as { isPublic?: boolean }).isPublic).map(([name]) => `${file}.${name}`));
    expect(found.sort()).toEqual([...Object.keys(change), ...Object.keys(annotate), ...otherwise].sort());
  });

  test.each(["viewer", "org:viewer"])("%s changes nothing", async (orgRole) => {
    expect(await refused({ ...change, ...annotate }, { subject: "reader", orgRole })).toEqual([...Object.keys(change), ...Object.keys(annotate)]);
  });

  test("annotator does review work and changes nothing else", async () => {
    expect(await refused({ ...change, ...annotate }, { subject: "reviewer", orgRole: "annotator" })).toEqual(Object.keys(change));
  });

  test.each([["member", "member"], ["member", "admin"], ["member", "owner"], ["creator", "viewer"]])("%s with role %s is refused nothing", async (subject, orgRole) => {
    const { "evaluation.setDatasetAccess": access, ...rest } = change;
    // Only the person who made a dataset may change who sees it, whatever their role.
    expect(await refused({ ...rest, ...annotate, ...(subject === "member" ? { "evaluation.setDatasetAccess": access } : {}) }, { subject, orgRole })).toEqual([]);
  });

  afterEach(() => vi.unstubAllEnvs());

  test("viewers and annotators keep private views and AI search", async () => {
    vi.stubEnv("EVALUATION_INTERNAL_SECRET", "server-secret");
    for (const orgRole of ["viewer", "annotator"]) {
      const t = convexTest(schema, modules);
      const { projectId } = await seed(t);
      const reader = t.withIdentity({ subject: "reader", orgId: "org", orgRole });
      const id = await reader.mutation(api.savedViews.save, { projectId, ...view, target: "traces", shared: false });
      await expect(reader.mutation(api.savedViews.save, { projectId, id, ...view, target: "traces", shared: true })).rejects.toThrow("Developer access required");
      // A view shared before stays its owner's to take back.
      await t.run((ctx) => ctx.db.patch(id, { shared: true }));
      await reader.mutation(api.savedViews.save, { projectId, id, ...view, target: "traces", shared: false });
      await reader.mutation(api.savedViews.remove, { projectId, id });
      await t.run((ctx) => ctx.db.patch(projectId, { hostedAi: { provider: HOSTED_AI.id, by: "creator", at: 0 } }));
      expect(await reader.mutation(api.evaluators.useAiCheck, { projectId })).toBe(true);
      expect(await reader.mutation(api.evaluators.startAi, { serverSecret: "server-secret", projectId, check: true, maxMicroUsd: 100 })).toMatchObject({ ok: true });
    }
  });
});
