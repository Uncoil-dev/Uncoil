import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Two customers: Ada owns "ada-project", Bo owns "bo-project". Only the session and the network are replaced;
// the access check and the analytics query are the real ones.
const session = vi.hoisted(() => ({ user: null as "ada" | "bo" | null }));
vi.mock("@/lib/auth-server", () => ({ isAuthenticated: async () => session.user !== null }));
vi.mock("@/lib/convex-server", () => ({
  getAuthedConvexClient: async () => ({
    query: async (_fn: unknown, { projectId }: { projectId: string }) => (projectId === `${session.user}-project` ? { _id: projectId } : null),
  }),
}));

process.env.CLICKHOUSE_URL = "http://clickhouse.test";
process.env.CLICKHOUSE_USER = "test";
process.env.CLICKHOUSE_PASSWORD = "test";
const { GET } = await import("./route");

const analytics = vi.fn(async (_url: string, init: { body: string }) => {
  const adas = init.body.includes("projectId = 'ada-project'");
  return Response.json({ data: [{ callsRetried: adas ? 7 : 0, callsFellBack: 0, callsBlocked: 0, fallbackCostUsd: 0, primaryCostUsd: adas ? 12.5 : 0 }] });
});

function open(user: "ada" | "bo" | null, projectId: string) {
  session.user = user;
  const cookie: Record<string, string> = user ? { cookie: `better-auth.session_token=${user}-session` } : {};
  return GET(new NextRequest(`https://eu.cloud.uncoil.dev/api/orchestration-savings?projectId=${projectId}`, { headers: cookie }));
}

describe("GET /api/orchestration-savings", () => {
  beforeEach(() => {
    analytics.mockClear();
    vi.stubGlobal("fetch", analytics);
  });

  it("gives a member their project's numbers", async () => {
    const response = await open("ada", "ada-project");
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ callsRetried: 7, primaryCostUsd: 12.5 });
  });

  it("refuses a visitor who is not signed in, without reading any data", async () => {
    expect((await open(null, "ada-project")).status).toBe(401);
    expect(analytics).not.toHaveBeenCalled();
  });

  it("hides the project from another customer, without reading any data", async () => {
    expect((await open("bo", "ada-project")).status).toBe(404);
    expect(analytics).not.toHaveBeenCalled();
  });
});
