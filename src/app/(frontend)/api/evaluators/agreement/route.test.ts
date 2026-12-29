import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// These checks still speak to OpenAI's address, so the tests let its key through.
vi.mock("@/lib/hosted-ai", async (real) => { const all = await real<typeof import("@/lib/hosted-ai")>(); return { ...all, HOSTED_AI: { ...all.HOSTED_AI, host: "api.openai.com" } }; });
const getAuthedConvexClient = vi.fn();
vi.mock("@/lib/convex-server", () => ({ getAuthedConvexClient: () => getAuthedConvexClient() }));

const settle = vi.fn<(name: unknown, args: { holdId: string; microUsd: number }) => Promise<null>>(async () => null);
vi.mock("@/lib/convex", () => ({ getConvexClient: () => ({ mutation: settle }) }));

const { POST } = await import("./route");

const setup = { evaluator: { name: "Polite", type: "llm_judge", criteria: "Answer is polite" }, config: null, runs: [{ traceId: "a", good: true }, { traceId: "b", good: false }, { traceId: "c", good: true }] };
const items = [{ traceId: "a", input: "hi", output: "hello" }, { traceId: "b", input: "hi", output: "go away" }, { traceId: "c", input: "hi", output: "hey" }];
/** The role answer, then the judge's setup, then no model connection of the project's own. */
const answers = () => vi.fn().mockResolvedValueOnce({ canChange: true }).mockResolvedValueOnce(setup).mockResolvedValue(null);
const post = (body: unknown) => POST(new NextRequest("http://localhost/api/evaluators/agreement", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } }));
const judgeSays = (passed: boolean) => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify({ score: passed ? 1 : 0, passed }) } }], usage: {} }), headers: new Headers() });

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); getAuthedConvexClient.mockReset(); });

describe("POST /api/evaluators/agreement", () => {
  it("scores the judge against the stored labels, ignoring runs that are not labelled", async () => {
    vi.stubEnv("OPENAI_API_KEY", "test-key");
    const replies = [true, true, false];
    vi.stubGlobal("fetch", vi.fn(async () => judgeSays(replies.shift() as boolean)));
    const mutation = vi.fn(async () => ({ ok: true, free: false, holdId: null }));
    getAuthedConvexClient.mockResolvedValue({ query: answers(), mutation });
    const response = await post({ projectId: "p", evaluatorId: "e", items: [...items, { traceId: "zzz", output: "x" }] });
    const body = await response.json();
    expect(response.status).toBe(200);
    // a: good/pass agree, b: bad/pass is a miss, c: good/fail is a false flag.
    expect(body).toMatchObject({ compared: 3, agreed: 1, missedBad: 1, flaggedGood: 1, stoppedByLimit: false });
    expect(mutation).toHaveBeenCalledTimes(3);
  });

  it("stops when the free AI checks run out and reports what it compared", async () => {
    vi.stubEnv("OPENAI_API_KEY", "test-key");
    vi.stubGlobal("fetch", vi.fn(async () => judgeSays(true)));
    const mutation = vi.fn().mockResolvedValueOnce({ ok: true, free: false, holdId: null }).mockResolvedValue({ ok: false, reason: "budget" });
    getAuthedConvexClient.mockResolvedValue({ query: answers(), mutation });
    const body = await (await post({ projectId: "p", evaluatorId: "e", items })).json();
    expect(body).toMatchObject({ compared: 1, stoppedByLimit: true });
  });

  it("answers 429 and calls no model when no AI check is left", async () => {
    vi.stubEnv("OPENAI_API_KEY", "test-key");
    const model = vi.fn();
    vi.stubGlobal("fetch", model);
    getAuthedConvexClient.mockResolvedValue({ query: answers(), mutation: vi.fn(async () => ({ ok: false, reason: "checks" })) });
    const response = await post({ projectId: "p", evaluatorId: "e", items });
    expect(response.status).toBe(429);
    expect(model).not.toHaveBeenCalled();
  });

  it("refuses a role that cannot edit before any model call", async () => {
    vi.stubEnv("OPENAI_API_KEY", "test-key");
    const model = vi.fn();
    vi.stubGlobal("fetch", model);
    getAuthedConvexClient.mockResolvedValue({ query: vi.fn(async () => ({ ...setup, canChange: false })), mutation: vi.fn() });
    const response = await post({ projectId: "p", evaluatorId: "e", items });
    expect(response.status).toBe(403);
    expect(model).not.toHaveBeenCalled();
  });

  it("refuses code checks", async () => {
    getAuthedConvexClient.mockResolvedValue({ query: vi.fn(async () => ({ canChange: true, ...setup, evaluator: { ...setup.evaluator, type: "code" } })), mutation: vi.fn() });
    expect((await post({ projectId: "p", evaluatorId: "e", items })).status).toBe(422);
  });

  it("caps the answer at the length its reserved cost is based on, and books the real cost", async () => {
    vi.stubEnv("OPENAI_API_KEY", "test-key");
    const model = vi.fn<(url: string, init: { body: string }) => Promise<Response>>(async () => Response.json({ choices: [{ message: { content: JSON.stringify({ score: 1, passed: true }) } }], usage: { prompt_tokens: 1000, completion_tokens: 100 } }));
    vi.stubGlobal("fetch", model);
    getAuthedConvexClient.mockResolvedValue({ query: answers(), mutation: vi.fn(async () => ({ ok: true, free: true, holdId: "h1" })) });
    await post({ projectId: "p", evaluatorId: "e", items });
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    const sent = model.mock.calls.map(([, init]) => JSON.parse(init.body).max_completion_tokens);
    expect(sent).toEqual([1000, 1000, 1000]);
    expect(settle.mock.calls.map(([, args]) => args)).toEqual(Array(3).fill(expect.objectContaining({ holdId: "h1", microUsd: 150 })));
  });
});
