import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const getAuthedConvexClient = vi.fn();
vi.mock("@/lib/convex-server", () => ({ getAuthedConvexClient: () => getAuthedConvexClient() }));

const ownConnection = vi.hoisted(() => ({ value: null as null | Error | { apiKey: string; baseUrl: string; model: string | null; provider: string } }));
vi.mock("@/lib/project-llm", async (load) => ({ ...(await load<typeof import("@/lib/project-llm")>()), getProjectLlm: async () => { if (ownConnection.value instanceof Error) throw ownConnection.value; return ownConnection.value; } }));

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
});
