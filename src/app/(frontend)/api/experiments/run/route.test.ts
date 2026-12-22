import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const getAuthedConvexClient = vi.fn();
vi.mock("@/lib/convex-server", () => ({ getAuthedConvexClient: () => getAuthedConvexClient() }));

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

  it("caps the answer at the length its reserved cost is based on, and books the real cost", async () => {
    vi.stubEnv("OPENAI_API_KEY", "test-key");
    const model = vi.fn<(url: string, init: { body: string }) => Promise<Response>>(async () => Response.json({ choices: [{ message: { content: JSON.stringify({ score: 1, passed: true }) } }], usage: { prompt_tokens: 1000, completion_tokens: 100 } }));
    vi.stubGlobal("fetch", model);
    getAuthedConvexClient.mockResolvedValue({ query: vi.fn(async (_name: unknown, args: object) => ("experimentId" in args ? { experiment: { model: "gpt-4o-mini" }, promptVersion: { content: "Say hi" }, items: [{ _id: "i1", input: "hi" }] } : null)), mutation: vi.fn(async () => ({ ok: true, holdId: "h1" })) });
    await post({ projectId: "p1", experimentId: "x1" });
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    const sent = model.mock.calls.map(([, init]) => JSON.parse(init.body).max_tokens);
    expect(sent).toEqual([2048]);
    expect(settle.mock.calls.map(([, args]) => args)).toEqual(Array(1).fill(expect.objectContaining({ holdId: "h1", microUsd: 210 })));
  });
});
