import { describe, expect, it, vi } from "vitest";
import { getFunctionName } from "convex/server";
import { NextRequest } from "next/server";

const getAuthedConvexClient = vi.fn();
vi.mock("@/lib/convex-server", () => ({ getAuthedConvexClient: () => getAuthedConvexClient() }));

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
});
