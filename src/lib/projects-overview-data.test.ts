// @vitest-environment node
import { expect, it, vi } from "vitest";

const secret = "Tr0ub4dor-9x";
const ch = vi.hoisted(() => ({ rows: vi.fn(), steps: vi.fn(), project: {} as { redactionEnabled?: boolean } }));
vi.mock("convex/_generated/api", () => ({ api: { projects: { getProjectById: "project" } } }));
vi.mock("@/lib/convex-server", () => ({ getAuthedConvexClient: async () => ({ query: async () => ch.project }) }));
vi.mock("./tinybird", async (original) => ({
  ...(await original<typeof import("./tinybird")>()),
  tinybirdRows: ch.rows, getStepsForRun: ch.steps, getSpansForRun: ch.steps, getRunSummary: async () => null,
}));

import { readFailedRun, readProjectsOverview } from "./projects-overview-data";

const failed = {
  spanId: "s1", runId: "r1", parentSpanId: "", spanType: "tool", toolName: "login", modelId: "", createdAt: "2026-12-25 10:00:00", latencyMs: 5, streamSequence: 0,
  input: "", output: `password=${secret}`, errorType: "AuthError", errorMessage: `password=${secret} refused for order 1182`, stackTrace: "", metadata: "{}", tags: [],
};
const overview = async (projectId: string) => {
  ch.rows.mockImplementation(async (sql: string) =>
    sql.includes("maxIf(createdAt") ? [{ projectId, runId: "r1", at: "2026-12-25 10:00:00" }]
      : sql.includes("AS preview") ? [{ projectId, runId: "r1", lastSeenAt: "2026-12-25 10:00:00", spanCount: 1, failed: 1, finished: 1, preview: `{"password":"${secret}","city":"Oslo"}`, name: "agent" }] : []);
  const { projects } = await readProjectsOverview([{ _id: projectId }], null, "UTC", async () => ({}), Date.parse("2026-12-25T11:00:00Z"));
  return projects[0].last!.preview;
};

it("hides a stored secret in the failed run and its fix prompt", async () => {
  ch.steps.mockResolvedValue([failed]);
  const details = await readFailedRun("p1", "r1", "s1");
  expect(details!.prompt).toContain("order 1182");
  expect(details!.reason).toContain("refused");
  expect(JSON.stringify(details)).not.toContain(secret);
});

it("hides a stored secret in the last run of a project, unless the project turned hiding off", async () => {
  const hidden = await overview("p2");
  expect(hidden).toContain("Oslo");
  expect(hidden).not.toContain(secret);
  ch.project = { redactionEnabled: false };
  expect(await overview("p3")).toContain(secret);
});
