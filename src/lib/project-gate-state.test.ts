import { describe, expect, it } from "vitest";
import { initialIdentity, projectGateState, resolveHomeProject, shouldForgetLastProject, workspaceStep, type GateAuth, type ProjectGateRoute } from "./project-gate-state";
const memory = { projectId: "a", identity: "user:org" };
const input = (auth: GateAuth, route?: ProjectGateRoute, identity: string | null = memory.identity, projectId = "a") => ({ auth, route, identity, projectId });
describe("project gate refresh retention", () => {
  it("never opens an unverified project on first load", () => {
    expect(projectGateState(null, input("loading")).show).toBe(false);
    expect(projectGateState(null, input("authenticated")).show).toBe(false);
  });
  it("remembers only a successful authenticated access check", () => {
    expect(projectGateState(null, input("authenticated", { status: "ready", projectId: "a" }))).toEqual({ memory, show: true });
  });
  it("keeps the same authorized page mounted during token and query refresh", () => {
    expect(projectGateState(memory, input("loading"))).toEqual({ memory, show: true });
    expect(projectGateState(memory, input("authenticated"))).toEqual({ memory, show: true });
  });
  for (const auth of ["unauthenticated", "error"] as const) it(`clears on ${auth}`, () => {
    expect(projectGateState(memory, input(auth))).toEqual({ memory: null, show: false });
  });
  for (const status of ["not_found", "no_projects", "unauthenticated"] as const) it(`clears explicit ${status}`, () => {
    expect(projectGateState(memory, input("loading", { status, projectId: null }))).toEqual({ memory: null, show: false });
  });
  it("clears on logout, account/org switch, project switch and mismatched ready response", () => {
    for (const value of [input("loading", undefined, null), input("loading", undefined, "another:org"), input("loading", undefined, "user:another"), input("loading", undefined, memory.identity, "b"), input("authenticated", { status: "ready", projectId: "b" })]) expect(projectGateState(memory, value)).toEqual({ memory: null, show: false });
  });
  it("does not restore a prior grant after logout", () => {
    const revoked = projectGateState(memory, input("unauthenticated")).memory;
    expect(projectGateState(revoked, input("loading")).show).toBe(false);
  });
  it("reads initial subject only as a UI cache key, rejects malformed claims", () => {
    expect(initialIdentity(`x.${btoa(JSON.stringify({ sub: "user", org_id: "org" }))}.x`)).toBe("user:org");
    expect(initialIdentity("broken")).toBeNull();
    expect(initialIdentity(`x.${btoa('{}')}.x`)).toBeNull();
  });
});

describe("shouldForgetLastProject", () => {
  it("keeps a different valid project when a stale link is not found", () => {
    expect(shouldForgetLastProject("valid", "deleted", "not_found")).toBe(false);
  });
  it("forgets the project that is no longer reachable", () => {
    expect(shouldForgetLastProject("deleted", "deleted", "not_found")).toBe(true);
  });
  it("forgets any memory when the account has no projects", () => {
    expect(shouldForgetLastProject("other", "deleted", "no_projects")).toBe(true);
    expect(shouldForgetLastProject(null, "deleted", "no_projects")).toBe(false);
  });
});

describe("resolveHomeProject", () => {
  it("opens the remembered project while it still exists", () => {
    expect(resolveHomeProject(["a", "b"], "b")).toEqual({ projectId: "b", forgetStored: false });
  });
  it("opens the first project when the remembered one was deleted", () => {
    expect(resolveHomeProject(["a", "b"], "gone")).toEqual({ projectId: "a", forgetStored: false });
  });
  it("drops a remembered project when the account has none left", () => {
    expect(resolveHomeProject([], "gone")).toEqual({ projectId: null, forgetStored: true });
    expect(resolveHomeProject([], null)).toEqual({ projectId: null, forgetStored: false });
  });
});

describe("workspaceStep", () => {
  const elsewhere: ProjectGateRoute = { status: "no_projects", projectId: null, workspaceId: "acme" };
  const visit = { projectId: "a", opened: true, switching: false };
  it("does nothing for a project in the active workspace, or one the person has no access to", () => {
    expect(workspaceStep({ status: "ready", projectId: "a" }, "a", null)).toBe("none");
    expect(workspaceStep({ status: "not_found", projectId: null }, "a", null)).toBe("none");
    expect(workspaceStep(undefined, "a", null)).toBe("none");
  });
  it("switches once when a link opens a project of another workspace, also for its creator", () => {
    expect(workspaceStep(elsewhere, "a", null)).toBe("switch");
    expect(workspaceStep({ status: "ready", projectId: "a", workspaceId: "acme" }, "a", null)).toBe("switch");
    expect(workspaceStep(elsewhere, "a", { ...visit, projectId: "b" })).toBe("switch");
    expect(workspaceStep(elsewhere, "a", { ...visit, switching: true })).toBe("wait");
  });
  it("does not switch back when the workspace is changed while the project is open", () => {
    expect(workspaceStep(elsewhere, "a", visit)).toBe("ask");
    expect(workspaceStep({ status: "ready", projectId: "a", workspaceId: "acme" }, "a", visit)).toBe("none");
  });
});
