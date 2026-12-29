import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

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

const valid = { projectId: "p1", evaluatorId: "e1", traceId: "t1", output: "hello" };

function post(body: unknown) {
  return POST(new NextRequest("http://localhost/api/evaluators/run", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } }));
}

describe("POST /api/evaluators/run", () => {
  it("names a missing field", async () => {
    const response = await post({ ...valid, traceId: undefined });
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ error: "traceId must be a non-empty string" });
    expect(getAuthedConvexClient).not.toHaveBeenCalled();
  });

  it("names a field with the wrong type", async () => {
    const response = await post({ ...valid, output: 42 });
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ error: "output must be a non-empty string" });
    expect(getAuthedConvexClient).not.toHaveBeenCalled();
  });

  it("refuses an AI test grade on Uncoil's model key once a Free project has used today's AI checks", async () => {
    vi.stubEnv("OPENAI_API_KEY", "test-key");
    const openAi = vi.fn();
    vi.stubGlobal("fetch", openAi);
    const mutation = vi.fn(async () => ({ ok: false, reason: "checks" }));
    getAuthedConvexClient.mockResolvedValueOnce({ query: vi.fn(async () => ({ type: "llm_judge", name: "Polite", criteria: "Answer is polite", canChange: true })), mutation });
    const response = await post(valid);
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    expect(response.status).toBe(429);
    expect((await response.json()).error).toContain("Add your own AI key");
    expect(openAi).not.toHaveBeenCalled();
  });

  it("does not grade a single answer with the check that needs the whole run", async () => {
    vi.stubEnv("OPENAI_API_KEY", "test-key");
    const openAi = vi.fn();
    vi.stubGlobal("fetch", openAi);
    getAuthedConvexClient.mockResolvedValueOnce({ query: vi.fn(async () => ({ type: "llm_judge", name: "Looks wrong", criteria: "x", template: "looks_wrong", canChange: true })), mutation: vi.fn() });
    const response = await post(valid);
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    expect(response.status).toBe(422);
    expect((await response.json()).error).toContain("Run on past runs");
    expect(openAi).not.toHaveBeenCalled();
  });

  it("refuses a role that cannot edit before any model call", async () => {
    vi.stubEnv("OPENAI_API_KEY", "test-key");
    const model = vi.fn();
    vi.stubGlobal("fetch", model);
    const mutation = vi.fn(async () => true);
    getAuthedConvexClient.mockResolvedValueOnce({ query: vi.fn(async () => ({ type: "llm_judge", name: "Polite", criteria: "Answer is polite", canChange: false })), mutation });
    const response = await post(valid);
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    expect(response.status).toBe(403);
    expect((await response.json()).error).toContain("Your role");
    expect(model).not.toHaveBeenCalled();
    expect(mutation).not.toHaveBeenCalled();
  });

  it("caps the answer at the length its reserved cost is based on, and books the real cost", async () => {
    vi.stubEnv("OPENAI_API_KEY", "test-key");
    const model = vi.fn<(url: string, init: { body: string }) => Promise<Response>>(async () => Response.json({ choices: [{ message: { content: JSON.stringify({ score: 1, passed: true }) } }], usage: { prompt_tokens: 1000, completion_tokens: 100 } }));
    vi.stubGlobal("fetch", model);
    getAuthedConvexClient.mockResolvedValue({ query: vi.fn(async (_name: unknown, args: object) => ("evaluatorId" in args ? { type: "llm_judge", name: "Polite", criteria: "Answer is polite", canChange: true } : { canChange: true })), mutation: vi.fn(async () => ({ ok: true, free: true, holdId: "h1" })) });
    await post(valid);
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    const sent = model.mock.calls.map(([, init]) => JSON.parse(init.body).max_completion_tokens);
    expect(sent).toEqual([1000]);
    expect(settle.mock.calls.map(([, args]) => args)).toEqual(Array(1).fill(expect.objectContaining({ holdId: "h1", microUsd: 150 })));
  });

  it("does not repeat what the provider said when the call ran on the customer's own key", async () => {
    own.current = { provider: "custom", model: "m", baseUrl: "https://own.example/v1", apiKey: "own-key-123" };
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: { message: "Incorrect key: own-key-123" } }, { status: 401 })));
    getAuthedConvexClient.mockResolvedValueOnce({ query: vi.fn(async () => ({ type: "llm_judge", name: "Polite", criteria: "Answer is polite", canChange: true })), mutation: vi.fn() });
    const response = await post(valid);
    vi.unstubAllGlobals();
    own.current = null;
    expect(response.status).toBe(401);
    expect((await response.json()).error).toBe("The model connection's key was rejected. Check the key in Project settings.");
  });
});
