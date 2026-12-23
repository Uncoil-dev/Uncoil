import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { freeDayMessage } from "@/lib/plan-limits";

const getAuthedConvexClient = vi.fn();
vi.mock("@/lib/convex-server", () => ({ getAuthedConvexClient: () => getAuthedConvexClient() }));

const settle = vi.fn<(name: unknown, args: { holdId: string; microUsd: number }) => Promise<null>>(async () => null);
vi.mock("@/lib/convex", () => ({ getConvexClient: () => ({ mutation: settle }) }));

const { POST } = await import("./route");

function post(raw: string) {
  return POST(new NextRequest("http://localhost/api/evaluation/run", { method: "POST", body: raw, headers: { "content-type": "application/json" } }));
}

describe("POST /api/evaluation/run", () => {
  it("answers 422 instead of crashing when the body is not an object", async () => {
    for (const raw of ["null", "[]", "7"]) {
      const response = await post(raw);
      expect(response.status).toBe(422);
      expect(await response.json()).toEqual({ error: "projectId must be a non-empty string" });
    }
    expect(getAuthedConvexClient).not.toHaveBeenCalled();
  });

  it("names the field that is missing or has the wrong type", async () => {
    const response = await post(JSON.stringify({ projectId: "p1", jobId: 3 }));
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ error: "jobId must be a non-empty string" });
  });

  it("caps the answer at the length its reserved cost is based on, and books the real cost", async () => {
    vi.stubEnv("OPENAI_API_KEY", "test-key");
    const model = vi.fn<(url: string, init: { body: string }) => Promise<Response>>(async () => Response.json({ choices: [{ message: { content: JSON.stringify({ score: 1, passed: true }) } }], usage: { prompt_tokens: 1000, completion_tokens: 100 } }));
    vi.stubGlobal("fetch", model);
    const mutation = vi.fn<(name: unknown, args: object) => Promise<unknown>>(async () => ({ ok: true, free: true, holdId: "h1" }));
    const evaluators = [{ evaluator: { _id: "e1", type: "llm_judge", criteria: "Polite" }, version: { version: 1, config: { scoreType: "numeric" } } }];
    getAuthedConvexClient.mockResolvedValue({ query: vi.fn(async (_name: unknown, args: object) => ("jobId" in args ? { job: { status: "queued", prompt: "Say hi" }, items: [{ _id: "i1", input: "hi" }], evaluators } : null)), mutation });
    await post(JSON.stringify({ projectId: "p1", jobId: "j1" }));
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    const sent = model.mock.calls.map(([, init]) => JSON.parse(init.body).max_completion_tokens);
    // The candidate answer, then the judge.
    expect(sent).toEqual([2048, 1000]);
    // Both count toward the project's daily cost limit for test sets.
    expect(mutation.mock.calls.flatMap(([, args]) => ("daily" in args ? [args.daily] : []))).toEqual(["tests", "tests"]);
    expect(settle.mock.calls.map(([, args]) => args)).toEqual(Array(2).fill(expect.objectContaining({ holdId: "h1", microUsd: 150 })));
  });

  it("makes no model call when the person may not start the run", async () => {
    vi.stubEnv("OPENAI_API_KEY", "test-key");
    vi.spyOn(console, "error").mockImplementation(() => {});
    const model = vi.fn();
    vi.stubGlobal("fetch", model);
    getAuthedConvexClient.mockResolvedValue({ query: vi.fn(async (_name: unknown, args: object) => ("jobId" in args ? { job: { status: "queued", prompt: "Say hi" }, items: [{ _id: "i1", input: "hi" }], evaluators: [] } : null)), mutation: vi.fn(async () => { throw new Error("Developer access required"); }) });
    const response = await post(JSON.stringify({ projectId: "p1", jobId: "j1" }));
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    expect(response.status).toBe(403);
    expect(model).not.toHaveBeenCalled();
  });

  it("does not blame the role when the start fails for someone who may edit", async () => {
    vi.stubEnv("OPENAI_API_KEY", "test-key");
    vi.spyOn(console, "error").mockImplementation(() => {});
    getAuthedConvexClient.mockResolvedValue({ query: vi.fn(async (_name: unknown, args: object) => ("jobId" in args ? { job: { status: "queued", prompt: "Say hi" }, items: [], evaluators: [] } : "jobSecret" in args ? null : { canChange: true })), mutation: vi.fn(async () => { throw new Error("backend down"); }) });
    const response = await post(JSON.stringify({ projectId: "p1", jobId: "j1" }));
    vi.unstubAllEnvs();
    expect(response.status).toBe(503);
  });

  it("answers 429 with the reason when the day's free AI is used up, and calls no model", async () => {
    vi.stubEnv("OPENAI_API_KEY", "test-key");
    const model = vi.fn();
    vi.stubGlobal("fetch", model);
    getAuthedConvexClient.mockResolvedValue({ query: vi.fn(async (_name: unknown, args: object) => ("jobId" in args ? { job: { status: "queued", prompt: "Say hi" }, items: [{ _id: "i1", input: "hi" }], evaluators: [] } : null)), mutation: vi.fn(async () => ({ ok: false, reason: "day" })) });
    const response = await post(JSON.stringify({ projectId: "p1", jobId: "j1" }));
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    expect(response.status).toBe(429);
    expect((await response.json()).error).toBe(freeDayMessage("tests"));
  });

  it("marks the job failed with the reason and calls no model when the project's own connection can't be read", async () => {
    const model = vi.fn();
    vi.stubGlobal("fetch", model);
    const mutation = vi.fn(async () => null);
    const query = vi.fn().mockResolvedValueOnce({ job: { status: "queued", prompt: "Answer" }, items: [{ _id: "i1", input: "hi" }], evaluators: [] }).mockRejectedValue(new Error("offline"));
    getAuthedConvexClient.mockResolvedValue({ query, mutation });
    const response = await post(JSON.stringify({ projectId: "p1", jobId: "j1" }));
    vi.unstubAllGlobals();
    expect(response.status).toBe(409);
    const { error } = await response.json();
    expect(mutation.mock.calls).toEqual([[expect.anything(), { projectId: "p1", jobId: "j1", status: "failed", error }]]);
    expect(error).toBeTruthy();
    expect(model).not.toHaveBeenCalled();
  });

  it("leaves a test set alone that already ran", async () => {
    const mutation = vi.fn();
    getAuthedConvexClient.mockResolvedValue({ query: vi.fn(async () => ({ job: { status: "completed", prompt: "Say hi" }, items: [], evaluators: [] })), mutation });
    expect((await post(JSON.stringify({ projectId: "p1", jobId: "j1" }))).status).toBe(409);
    expect(mutation).not.toHaveBeenCalled();
  });

  it("marks the job failed when there is no model key to run it with", async () => {
    vi.stubEnv("OPENAI_API_KEY", "");
    const mutation = vi.fn(async () => null);
    getAuthedConvexClient.mockResolvedValue({ query: vi.fn(async (_name: unknown, args: object) => ("jobId" in args ? { job: { status: "queued", prompt: "Say hi" }, items: [], evaluators: [] } : null)), mutation });
    const response = await post(JSON.stringify({ projectId: "p1", jobId: "j1" }));
    vi.unstubAllEnvs();
    expect(response.status).toBe(503);
    expect(mutation.mock.calls).toEqual([[expect.anything(), expect.objectContaining({ status: "failed" })]]);
  });
});
