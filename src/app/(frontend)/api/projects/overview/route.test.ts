import { NextRequest } from "next/server";
import { beforeEach, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ authed: true, mine: [] as { _id: string }[], read: vi.fn(), kept: new Map<string, unknown>() }));
vi.mock("convex/_generated/api", () => ({ api: { projects: { getProjectsByUserOrOrg: "mine" }, errorGroups: { listResolved: "resolved" } } }));
vi.mock("@/lib/auth-server", () => ({ isAuthenticated: async () => state.authed }));
vi.mock("@/lib/convex-server", () => ({ getAuthedConvexClient: async () => ({ query: async (fn: string) => (fn === "mine" ? state.mine : {}) }) }));
vi.mock("@/lib/crash-report", () => ({ reportHandledError: async () => {} }));
vi.mock("@/lib/projects-overview-data", () => ({ readProjectsOverview: state.read }));
vi.mock("@/lib/redis-cache", () => ({
  getJsonCache: async (key: string) => state.kept.get(key) ?? null,
  setJsonCache: async (key: string, value: unknown) => void state.kept.set(key, value),
  isFreshCache: () => true,
}));

const { GET } = await import("./route");
const call = (query = "") => GET(new NextRequest(`http://localhost/api/projects/overview${query}`));

beforeEach(() => {
  Object.assign(state, { authed: true, mine: [{ _id: "mine1" }, { _id: "mine2" }] });
  state.kept.clear();
  state.read.mockReset().mockImplementation(async (projects: { _id: string }[]) => ({ projects: projects.map((p) => p._id) }));
});

it("needs a signed-in viewer and a known range", async () => {
  expect((await call("?range=year")).status).toBe(400);
  state.authed = false;
  expect((await call()).status).toBe(401);
  expect(state.read).not.toHaveBeenCalled();
});

it("reads the viewer's own projects, whatever the address asks for", async () => {
  const answer = await call("?projects=other&projectId=other&range=7d&tz=Europe/Oslo");
  expect((await answer.json()).projects).toEqual(["mine1", "mine2"]);
  expect(state.read.mock.calls[0].slice(1, 3)).toEqual(["7d", "Europe/Oslo"]);
});

it("does not give a kept answer to a viewer with other projects", async () => {
  await call();
  await call();
  expect(state.read).toHaveBeenCalledTimes(1);
  state.mine = [{ _id: "mine1" }];
  expect((await (await call()).json()).projects).toEqual(["mine1"]);
});

it("says so when the numbers cannot be read", async () => {
  state.read.mockRejectedValue(new Error("down"));
  expect((await call()).status).toBe(503);
});
