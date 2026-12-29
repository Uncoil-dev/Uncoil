import { HOSTED_AI } from "@/lib/hosted-ai";
import { describe, expect, it, vi } from "vitest";
import { getFunctionName } from "convex/server";
import { NextRequest } from "next/server";
import { convexTest } from "convex-test";
import type { api } from "../../../../../../convex/_generated/api";
import schema from "../../../../../../convex/schema";
import { freeDayMessage } from "@/lib/plan-limits";

// These checks still speak to OpenAI's address, so the tests let its key through.
vi.mock("@/lib/hosted-ai", async (real) => { const all = await real<typeof import("@/lib/hosted-ai")>(); return { ...all, HOSTED_AI: { ...all.HOSTED_AI, host: "api.openai.com" } }; });
const getAuthedConvexClient = vi.fn();
vi.mock("@/lib/customer-fetch", () => ({ customerFetch: (...sent: Parameters<typeof fetch>) => fetch(...sent) }));
vi.mock("@/lib/convex-server", () => ({ getAuthedConvexClient: () => getAuthedConvexClient() }));
const own = vi.hoisted(() => ({ current: null as object | null }));
vi.mock("@/lib/project-llm", async (original) => ({ ...await original<object>(), getProjectLlm: async () => own.current }));

const settle = vi.fn<(name: unknown, args: { holdId: string; microUsd: number }) => Promise<null>>(async () => null);
vi.mock("@/lib/convex", () => ({ getConvexClient: () => ({ mutation: settle }) }));

const { POST } = await import("./route");

function post(body: unknown) {
  return POST(new NextRequest("http://localhost/api/experiments/run", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } }));
}

describe("POST /api/experiments/run", () => {
  it("names a projectId with the wrong type", async () => {
    const response = await post({ projectId: 7, experimentId: "x1" });
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ error: "projectId must be a non-empty string" });
    expect(getAuthedConvexClient).not.toHaveBeenCalled();
  });

  it("names a missing or non-string experimentId", async () => {
    for (const experimentId of [undefined, "", ["x1"]]) {
      const response = await post({ projectId: "p1", experimentId });
      expect(response.status).toBe(422);
      expect(await response.json()).toEqual({ error: "experimentId must be a non-empty string" });
    }
    expect(getAuthedConvexClient).not.toHaveBeenCalled();
  });

  it("does not blame the role when the start fails for someone who may edit", async () => {
    vi.stubEnv("OPENAI_API_KEY", "test-key");
    vi.spyOn(console, "error").mockImplementation(() => {});
    const answers: Record<string, unknown> = { "experiments:get": { experiment: {}, items: [], promptVersion: { content: "Hi" } }, "projects:myAccess": { canChange: true } };
    getAuthedConvexClient.mockResolvedValue({ query: async (ref: unknown) => answers[getFunctionName(ref as never)] ?? null, mutation: async () => { throw new Error("backend down"); } });
    const response = await post({ projectId: "p1", experimentId: "x1" });
    vi.unstubAllEnvs();
    expect(response.status).toBe(503);
  });

  it("makes no model call when the person may not start the experiment", async () => {
    vi.stubEnv("OPENAI_API_KEY", "test-key");
    vi.spyOn(console, "error").mockImplementation(() => {});
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    getAuthedConvexClient.mockResolvedValue({
      query: async (ref: unknown) => (getFunctionName(ref as never) === "experiments:get" ? { experiment: {}, items: [{ _id: "i1", input: "Hi" }], promptVersion: { content: "Hi" } } : null),
      mutation: async () => { throw new Error("Developer access required"); },
    });
    const response = await post({ projectId: "p1", experimentId: "x1" });
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    expect(response.status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("caps the answer at the length its reserved cost is based on, and books the real cost", async () => {
    vi.stubEnv("OPENAI_API_KEY", "test-key");
    const model = vi.fn<(url: string, init: { body: string }) => Promise<Response>>(async () => Response.json({ choices: [{ message: { content: JSON.stringify({ score: 1, passed: true }) } }], usage: { prompt_tokens: 1000, completion_tokens: 100 } }));
    vi.stubGlobal("fetch", model);
    getAuthedConvexClient.mockResolvedValue({ query: vi.fn(async (_name: unknown, args: object) => ("experimentId" in args ? { experiment: { model: "gpt-4o-mini" }, promptVersion: { content: "Say hi" }, items: [{ _id: "i1", input: "hi" }] } : null)), mutation: vi.fn(async () => ({ ok: true, free: true, holdId: "h1" })) });
    await post({ projectId: "p1", experimentId: "x1" });
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    const sent = model.mock.calls.map(([, init]) => JSON.parse(init.body).max_tokens);
    expect(sent).toEqual([2048]);
    expect(settle.mock.calls.map(([, args]) => args)).toEqual(Array(1).fill(expect.objectContaining({ holdId: "h1", microUsd: 210 })));
  });

  it("stops at the project's daily limit and says how far it got", async () => {
    vi.stubEnv("OPENAI_API_KEY", "test-key");
    vi.stubEnv("EVALUATION_INTERNAL_SECRET", "test-secret");
    const t = convexTest(schema, import.meta.glob("../../../../../../convex/**/*.ts"));
    const owner = t.withIdentity({ subject: "owner" });
    const { projectId, experimentId } = await t.run(async (ctx) => {
      const stamps = { createdBy: "owner", createdAt: 1 };
      const projectId = await ctx.db.insert("projects", { hostedAi: { provider: HOSTED_AI.id, by: "owner", at: 0 }, name: "P", clerkUserId: "owner" });
      const datasetId = await ctx.db.insert("datasets", { projectId, name: "D", ...stamps, updatedAt: 1 });
      for (const input of ["one", "two", "three"]) await ctx.db.insert("datasetItems", { projectId, datasetId, input, createdAt: 1 });
      const promptId = await ctx.db.insert("prompts", { projectId, name: "Q", type: "text", ...stamps, updatedAt: 1 });
      const promptVersionId = await ctx.db.insert("promptVersions", { projectId, promptId, version: 1, content: "Answer {{input}}", variables: ["input"], labels: [], ...stamps });
      const experimentId = await ctx.db.insert("experiments", { projectId, datasetId, promptVersionId, name: "E", model: "gpt-4o-mini", status: "draft", ...stamps });
      return { projectId, experimentId };
    });
    getAuthedConvexClient.mockResolvedValue(owner);
    settle.mockImplementation(async (name, args) => { await t.mutation(name as typeof api.freeAiBudget.settle, args as never); return null; });
    // 166,000 tokens at $0.60 per million is almost the whole day, so the second row no longer fits.
    const model = vi.fn(async () => Response.json({ choices: [{ message: { content: "ok" } }], usage: { prompt_tokens: 0, completion_tokens: 166_000 } }));
    vi.stubGlobal("fetch", model);
    const response = await post({ projectId, experimentId });
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    expect(response.status).toBe(429);
    expect((await response.json()).error).toBe(`Stopped after 1 of 3 rows. ${freeDayMessage("prompts")}`);
    expect(model).toHaveBeenCalledTimes(1);
    expect((await t.run((ctx) => ctx.db.get(experimentId)))?.status).toBe("failed");
  });

  it("saves its own words, never the provider's, when a call on the customer's key fails", async () => {
    own.current = { provider: "custom", model: "m", baseUrl: "https://own.example/v1", apiKey: "own-key-123" };
    const saved: unknown[] = [];
    const setup = { experiment: {}, promptVersion: { content: "{{input}}" }, items: [{ _id: "i1", input: "a" }, { _id: "i2", input: "b" }] };
    getAuthedConvexClient.mockResolvedValue({ query: async () => setup, mutation: async (_name: unknown, args: { error?: string }) => { if (args.error) saved.push(args.error); } });
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(Response.json({ error: { message: "Incorrect key: own-key-123" } }, { status: 401 }))
      .mockRejectedValueOnce(new TypeError("invalid header value: Bearer own-key-123")));
    await post({ projectId: "p1", experimentId: "x1" });
    vi.unstubAllGlobals();
    expect(saved).toEqual(["The model connection's key was rejected. Check the key in Project settings.", "Provider request failed"]);
    own.current = null;
  });
});
