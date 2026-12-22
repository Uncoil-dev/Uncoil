import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const getAuthedConvexClient = vi.fn();
vi.mock("@/lib/convex-server", () => ({ getAuthedConvexClient: () => getAuthedConvexClient() }));
vi.mock("@/lib/project-llm", async (original) => ({ ...await original<object>(), getProjectLlm: async () => ({ provider: "custom", model: "m", baseUrl: "https://own.example/v1", apiKey: "own-key-123" }) }));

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

  it("saves its own words, never the provider's, when a call on the customer's key fails", async () => {
    const saved: unknown[] = [];
    const setup = { experiment: {}, promptVersion: { content: "{{input}}" }, items: [{ _id: "i1", input: "a" }, { _id: "i2", input: "b" }] };
    getAuthedConvexClient.mockResolvedValue({ query: async () => setup, mutation: async (_name: unknown, args: { error?: string }) => { if (args.error) saved.push(args.error); } });
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(Response.json({ error: { message: "Incorrect key: own-key-123" } }, { status: 401 }))
      .mockRejectedValueOnce(new TypeError("invalid header value: Bearer own-key-123")));
    await post({ projectId: "p1", experimentId: "x1" });
    vi.unstubAllGlobals();
    expect(saved).toEqual(["The model connection's key was rejected. Check the key in Project settings.", "Provider request failed"]);
  });
});
