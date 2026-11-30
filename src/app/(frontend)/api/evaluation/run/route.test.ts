import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const getAuthedConvexClient = vi.fn();
vi.mock("@/lib/convex-server", () => ({ getAuthedConvexClient: () => getAuthedConvexClient() }));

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
});
