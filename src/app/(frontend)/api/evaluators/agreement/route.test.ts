import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const getAuthedConvexClient = vi.fn();
vi.mock("@/lib/convex-server", () => ({ getAuthedConvexClient: () => getAuthedConvexClient() }));

const { POST } = await import("./route");

const setup = { canChange: true, evaluator: { name: "Polite", type: "llm_judge", criteria: "Answer is polite" }, config: null, runs: [{ traceId: "a", good: true }, { traceId: "b", good: false }, { traceId: "c", good: true }] };
const items = [{ traceId: "a", input: "hi", output: "hello" }, { traceId: "b", input: "hi", output: "go away" }, { traceId: "c", input: "hi", output: "hey" }];
const post = (body: unknown) => POST(new NextRequest("http://localhost/api/evaluators/agreement", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } }));
const judgeSays = (passed: boolean) => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify({ score: passed ? 1 : 0, passed }) } }], usage: {} }), headers: new Headers() });

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); getAuthedConvexClient.mockReset(); });

describe("POST /api/evaluators/agreement", () => {
  it("scores the judge against the stored labels, ignoring runs that are not labelled", async () => {
    vi.stubEnv("OPENAI_API_KEY", "test-key");
    const replies = [true, true, false];
    vi.stubGlobal("fetch", vi.fn(async () => judgeSays(replies.shift() as boolean)));
    const mutation = vi.fn(async () => true);
    getAuthedConvexClient.mockResolvedValue({ query: vi.fn(async () => setup), mutation });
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
    const mutation = vi.fn().mockResolvedValueOnce(true).mockResolvedValue(false);
    getAuthedConvexClient.mockResolvedValue({ query: vi.fn(async () => setup), mutation });
    const body = await (await post({ projectId: "p", evaluatorId: "e", items })).json();
    expect(body).toMatchObject({ compared: 1, stoppedByLimit: true });
  });

  it("answers 429 and calls no model when no AI check is left", async () => {
    vi.stubEnv("OPENAI_API_KEY", "test-key");
    const model = vi.fn();
    vi.stubGlobal("fetch", model);
    getAuthedConvexClient.mockResolvedValue({ query: vi.fn(async () => setup), mutation: vi.fn(async () => false) });
    const response = await post({ projectId: "p", evaluatorId: "e", items });
    expect(response.status).toBe(429);
    expect(model).not.toHaveBeenCalled();
  });

  it("refuses code checks", async () => {
    getAuthedConvexClient.mockResolvedValue({ query: vi.fn(async () => ({ ...setup, evaluator: { ...setup.evaluator, type: "code" } })), mutation: vi.fn() });
    expect((await post({ projectId: "p", evaluatorId: "e", items })).status).toBe(422);
  });

  it("refuses a role that cannot edit before any model call", async () => {
    vi.stubEnv("OPENAI_API_KEY", "test-key");
    const model = vi.fn();
    vi.stubGlobal("fetch", model);
    const mutation = vi.fn(async () => true);
    getAuthedConvexClient.mockResolvedValueOnce({ query: vi.fn(async () => ({ ...setup, canChange: false })), mutation });
    const response = await post({ projectId: "p", evaluatorId: "e", items });
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    expect(response.status).toBe(403);
    expect((await response.json()).error).toContain("Your role");
    expect(model).not.toHaveBeenCalled();
    expect(mutation).not.toHaveBeenCalled();
  });
});
