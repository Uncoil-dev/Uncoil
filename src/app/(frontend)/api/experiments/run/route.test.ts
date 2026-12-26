import { describe, expect, it, vi } from "vitest";
import { getFunctionName } from "convex/server";
import { NextRequest } from "next/server";

const getAuthedConvexClient = vi.fn();
vi.mock("@/lib/convex-server", () => ({ getAuthedConvexClient: () => getAuthedConvexClient() }));

const { POST } = await import("./route");

function post(body: unknown) {
  return POST(new NextRequest("http://localhost/api/experiments/run", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } }));
}

const own = vi.hoisted(() => ({ current: null as object | null }));
vi.mock("@/lib/project-llm", async (original) => ({ ...await original<object>(), getProjectLlm: async () => own.current }));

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
