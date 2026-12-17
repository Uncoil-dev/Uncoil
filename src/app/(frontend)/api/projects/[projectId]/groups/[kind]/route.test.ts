import { NextRequest } from "next/server";
import { expect, test, vi } from "vitest";

vi.mock("@/lib/project-route-access", () => ({ denyProjectAccess: async () => null }));
vi.mock("@/lib/tinybird-groups", () => ({
  groupDetail: vi.fn(async () => ({ id: "g1" })),
  listGroups: vi.fn(async () => ({ groups: [] })),
}));

vi.mock("@/lib/session-labels", () => ({ withSessionLabels: async (_p: string, _f: unknown, page: unknown) => page }));

const { GET } = await import("./route");

const groups = (kind: string) =>
  GET(new NextRequest(`https://uncoil.test/api/projects/p1/groups/${kind}`), { params: Promise.resolve({ projectId: "p1", kind }) });

test("an unknown group kind names the kinds a caller can use", async () => {
  const response = await groups("team");
  expect(response.status).toBe(404);
  expect(await response.json()).toEqual({ error: "Unknown group kind. Use session or user." });
});

test("session and user kinds still return their list", async () => {
  for (const kind of ["session", "user"]) {
    const response = await groups(kind);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ groups: [] });
  }
});
import { listGroups, groupDetail } from "@/lib/tinybird-groups";

test("forwards encoded investigation names to the session list", async () => {
  const name = "alpha, O'Brien 50% 日本";
  const search = new URLSearchParams({ traceName: encodeURIComponent(name) + ",beta", not_traceName: "beta", environment: "prod", page: "1" });
  const response = await GET(new NextRequest(`https://uncoil.test/api/projects/p1/groups/session?${search}`), { params: Promise.resolve({ projectId: "p1", kind: "session" }) });
  expect(response.status).toBe(200);
  expect(vi.mocked(listGroups)).toHaveBeenCalledWith("p1", "session", expect.objectContaining({
    traceNames: [name, "beta"], excludedTraceNames: ["beta"], environment: "prod", page: 1,
  }));
});

test("opening a session loads its full detail without list filters", async () => {
  const response = await GET(new NextRequest("https://uncoil.test/api/projects/p1/groups/session?id=S1&traceName=alpha"), { params: Promise.resolve({ projectId: "p1", kind: "session" }) });
  expect(response.status).toBe(200);
  expect(vi.mocked(groupDetail)).toHaveBeenCalledWith("p1", "session", "S1");
});
