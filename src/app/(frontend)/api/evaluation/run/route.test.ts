import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { freeDayMessage } from "@/lib/plan-limits";

// These checks still speak to OpenAI's address, so the tests let its key through.
vi.mock("@/lib/hosted-ai", async (real) => { const all = await real<typeof import("@/lib/hosted-ai")>(); return { ...all, HOSTED_AI: { ...all.HOSTED_AI, host: "api.openai.com" } }; });
const getAuthedConvexClient = vi.fn();
vi.mock("@/lib/customer-fetch", () => ({ customerFetch: (...sent: Parameters<typeof fetch>) => fetch(...sent) }));
vi.mock("@/lib/convex-server", () => ({ getAuthedConvexClient: () => getAuthedConvexClient() }));

const ownConnection = vi.hoisted(() => ({ value: null as null | Error | { apiKey: string; baseUrl: string; model: string | null; provider: string } }));
vi.mock("@/lib/project-llm", async (load) => ({ ...(await load<typeof import("@/lib/project-llm")>()), getProjectLlm: async () => { if (ownConnection.value instanceof Error) throw ownConnection.value; return ownConnection.value; } }));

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

  it("grades a test set on the project's own Claude key", async () => {
    ownConnection.value = { apiKey: "own-key", baseUrl: "https://api.anthropic.com/v1", model: "claude-haiku-5-5", provider: "anthropic" };
    // Answers like Claude: 400 for a temperature below 1 or JSON mode, and JSON only when the prompt asks for it.
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
      const sent = JSON.parse(String(init.body));
      if ("temperature" in sent || "response_format" in sent) return Response.json({ error: { message: "invalid request" } }, { status: 400 });
      const wantsJson = sent.messages.some((message: { content: string }) => message.content.includes("Return only JSON"));
      return Response.json({ choices: [{ message: { content: wantsJson ? '{"score":1,"passed":true,"explanation":"ok"}' : "Thanks!" } }] });
    }));
    const mutation = vi.fn<(...args: unknown[]) => Promise<boolean>>(async () => true);
    getAuthedConvexClient.mockResolvedValueOnce({ mutation, query: vi.fn(async () => ({
      job: { status: "queued", prompt: "Be kind" },
      items: [{ _id: "i1", input: "Hi" }],
      evaluators: [{ evaluator: { _id: "e1", type: "llm_judge", name: "Polite", criteria: "Answer is polite" }, version: { _id: "v1", config: { scoreType: "numeric" } } }],
    })) });
    const response = await post(JSON.stringify({ projectId: "p1", jobId: "j1" }));
    vi.unstubAllGlobals();
    ownConnection.value = null;
    expect(response.status).toBe(200);
    expect(mutation.mock.calls.map((call) => call[1])).toContainEqual(expect.objectContaining({ value: 1, status: "passed" }));
  });

  it("leaves out the check that reads a run's steps, and says so when a suite has no other", async () => {
    vi.stubEnv("OPENAI_API_KEY", "test-key");
    const model = vi.fn(async () => Response.json({ choices: [{ message: { content: "I refunded your order." } }] }));
    vi.stubGlobal("fetch", model);
    const wholeRun = { evaluator: { _id: "e1", type: "llm_judge", name: "Looks wrong", criteria: "x" }, version: { _id: "v1", config: { scoreType: "numeric", template: "looks_wrong" } } };
    const code = { evaluator: { _id: "e2", type: "code", name: "Not empty", criteria: "not_empty" }, version: { _id: "v2", config: { scoreType: "boolean" } } };
    const run = async (evaluators: object[]) => {
      const mutation = vi.fn<(...args: unknown[]) => Promise<object>>(async () => ({ ok: true, holdId: "h1" }));
      getAuthedConvexClient.mockResolvedValueOnce({ mutation, query: vi.fn(async () => ({ job: { status: "queued", prompt: "Help" }, items: [{ _id: "i1", input: "Refund me" }], evaluators })) });
      const response = await post(JSON.stringify({ projectId: "p1", jobId: "j1" }));
      return { response, results: mutation.mock.calls.map((call) => call[1] as { evaluatorId?: string }).filter((args) => args.evaluatorId) };
    };
    const mixed = await run([wholeRun, code]);
    const only = await run([wholeRun]);
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    expect(mixed.response.status).toBe(200);
    expect(mixed.results.map((result) => result.evaluatorId)).toEqual(["e2"]);
    expect(only.response.status).toBe(422);
    expect((await only.response.json()).error).toContain("Add another check");
    expect(model).toHaveBeenCalledTimes(1);
  });

  it.each([[403, null], [503, { canChange: true }]])("makes no model call and answers %s when the run may not start", async (status, access) => {
    vi.stubEnv("OPENAI_API_KEY", "test-key");
    vi.spyOn(console, "error").mockImplementation(() => {});
    const model = vi.fn();
    vi.stubGlobal("fetch", model);
    getAuthedConvexClient.mockResolvedValueOnce({ query: vi.fn(async (_name: unknown, args: object) => ("jobId" in args ? { job: { status: "queued", prompt: "Say hi" }, items: [{ _id: "i1", input: "hi" }], evaluators: [] } : access)), mutation: vi.fn(async () => { throw new Error("refused"); }) });
    const response = await post(JSON.stringify({ projectId: "p1", jobId: "j1" }));
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    expect(response.status).toBe(status);
    expect(model).not.toHaveBeenCalled();
  });

  it("leaves a test set alone that already ran", async () => {
    const mutation = vi.fn();
    getAuthedConvexClient.mockResolvedValueOnce({ query: vi.fn(async () => ({ job: { status: "completed", prompt: "Say hi" }, items: [], evaluators: [] })), mutation });
    expect((await post(JSON.stringify({ projectId: "p1", jobId: "j1" }))).status).toBe(409);
    expect(mutation).not.toHaveBeenCalled();
  });

  it.each([[422, undefined, false], [409, "Say hi", true]])("marks a test set failed that can't run, and answers %s", async (status, prompt, offline) => {
    const mutation = vi.fn<(...args: unknown[]) => Promise<null>>(async () => null);
    getAuthedConvexClient.mockResolvedValueOnce({ query: vi.fn(async () => ({ job: { status: "queued", prompt }, items: [{ _id: "i1", input: "hi" }], evaluators: [] })), mutation });
    if (offline) ownConnection.value = new Error("This project's key can't be opened");
    const response = await post(JSON.stringify({ projectId: "p1", jobId: "j1" }));
    ownConnection.value = null;
    expect(response.status).toBe(status);
    expect(mutation.mock.calls.at(-1)?.[1]).toEqual({ projectId: "p1", jobId: "j1", status: "failed", error: (await response.json()).error });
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
});
