import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mutation = vi.fn();
const access = vi.hoisted(() => ({ canChange: true }));
vi.mock("@/lib/project-route-access", () => ({ denyProjectAccess: async () => null }));
vi.mock("@/lib/convex-server", () => ({ getAuthedConvexClient: async () => ({ mutation, query: vi.fn(async (_name: unknown, args: object) => ("jobSecret" in args ? null : access)) }) }));
vi.mock("@/lib/tinybird", () => ({
  listTraces: async () => ({ rows: [{ runId: "r1", modelId: "gpt-4o", errorCount: 0, spanCount: 3, inputPreview: "hi", outputPreview: "{\"ok\":true}" }, { runId: "r2", modelId: "gpt-4o", errorCount: 1, spanCount: 3, inputPreview: "yo", outputPreview: "oops" }] }),
  traceStats: async () => ({ traces: 200, errors: 20 }),
}));

const { POST } = await import("./route");
const post = (body: unknown) => POST(new NextRequest("http://localhost/x", { method: "POST", body: JSON.stringify(body) }), { params: Promise.resolve({ projectId: "p1" }) });

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); mutation.mockReset(); });

describe("POST /api/projects/[projectId]/evaluators/preview", () => {
  it("returns real run outputs for a code rule without running the rule, and estimates volume at no cost", async () => {
    const data = await (await post({ type: "code", criteria: "json_valid", trigger: { when: "run_end" } })).json();
    expect(data.results.map((r: { output: string }) => r.output)).toEqual(["{\"ok\":true}", "oops"]);
    expect(data.estimate).toMatchObject({ gradesPerWeek: 200, costPerWeekUsd: 0 });
  });

  it("stops an AI judge test when the daily AI checks are used up, without calling the model", async () => {
    vi.stubEnv("OPENAI_API_KEY", "k");
    const model = vi.fn();
    vi.stubGlobal("fetch", model);
    mutation.mockResolvedValue(false);
    const data = await (await post({ type: "llm_judge", criteria: "Be polite", trigger: { when: "failed" } })).json();
    expect(model).not.toHaveBeenCalled();
    expect(data.results).toEqual([]);
    expect(data.note).toContain("Add your own AI key");
    expect(data.estimate.gradesPerWeek).toBe(20);
  });

  it("refuses a role that cannot edit before any model call", async () => {
    vi.stubEnv("OPENAI_API_KEY", "k");
    const model = vi.fn();
    vi.stubGlobal("fetch", model);
    access.canChange = false;
    const response = await post({ type: "llm_judge", criteria: "Be polite", trigger: { when: "failed" } });
    access.canChange = true;
    expect(response.status).toBe(403);
    expect(model).not.toHaveBeenCalled();
    expect(mutation).not.toHaveBeenCalled();
  });
});
