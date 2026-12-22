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
    getAuthedConvexClient.mockResolvedValue({ query: vi.fn(async (_name: unknown, args: object) => ("jobId" in args ? { job: { prompt: "Say hi" }, items: [{ _id: "i1", input: "hi" }], evaluators } : null)), mutation });
    await post(JSON.stringify({ projectId: "p1", jobId: "j1" }));
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    const sent = model.mock.calls.map(([, init]) => JSON.parse(init.body).max_tokens);
    // The candidate answer, then the judge.
    expect(sent).toEqual([2048, 1000]);
    // Both count toward the project's daily cost limit for test sets.
    expect(mutation.mock.calls.flatMap(([, args]) => ("daily" in args ? [args.daily] : []))).toEqual(["tests", "tests"]);
    expect(settle.mock.calls.map(([, args]) => args)).toEqual(Array(2).fill(expect.objectContaining({ holdId: "h1", microUsd: 210 })));
  });

  it("answers 429 with the reason when the day's free AI is used up, and calls no model", async () => {
    vi.stubEnv("OPENAI_API_KEY", "test-key");
    const model = vi.fn();
    vi.stubGlobal("fetch", model);
    getAuthedConvexClient.mockResolvedValue({ query: vi.fn(async (_name: unknown, args: object) => ("jobId" in args ? { job: { prompt: "Say hi" }, items: [{ _id: "i1", input: "hi" }], evaluators: [] } : null)), mutation: vi.fn(async () => ({ ok: false, reason: "day" })) });
    const response = await post(JSON.stringify({ projectId: "p1", jobId: "j1" }));
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    expect(response.status).toBe(429);
    expect((await response.json()).error).toBe(freeDayMessage("tests"));
    expect(model).not.toHaveBeenCalled();
  });
});
