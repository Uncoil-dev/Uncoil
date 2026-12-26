import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
const modules = import.meta.glob("./**/*.ts");

async function setup() {
  const t = convexTest(schema, modules);
  const projectId = await t.run(async (ctx) => {
    const id = await ctx.db.insert("projects", {
      name: "Test",
      clerkOrgId: "org",
      clerkUserId: "owner",
    });
    await ctx.db.insert("agentRuns", {
      projectId: id,
      runId: "run-1",
      status: "completed",
      spanCount: 3,
      totalCostUsd: 0.5,
      startedAt: "2026-01-01T00:00:00.000Z",
      primaryModel: "model-a",
    });
    return id;
  });
  return {
    t,
    projectId,
    owner: t.withIdentity({ subject: "owner", orgId: "org" }),
  };
}

test("create reuses the active link and records a single audit entry", async () => {
  const { t, owner, projectId } = await setup();
  const first = await owner.mutation(api.sharedTraces.create, { projectId, runId: "run-1" });
  const second = await owner.mutation(api.sharedTraces.create, { projectId, runId: "run-1" });
  expect(second.token).toBe(first.token);
  expect(first.token.length).toBeGreaterThanOrEqual(20);

  const { links, logs } = await t.run(async (ctx) => ({
    links: await ctx.db.query("sharedTraces").collect(),
    logs: await ctx.db.query("auditLogs").collect(),
  }));
  expect(links).toHaveLength(1);
  expect(logs).toHaveLength(1);
  expect(logs[0]).toMatchObject({ projectId, actorId: "owner", action: "created", resource: "shared_trace" });
});

test("create rejects an unknown run", async () => {
  const { owner, projectId } = await setup();
  await expect(
    owner.mutation(api.sharedTraces.create, { projectId, runId: "missing" }),
  ).rejects.toThrow("Run not found");
});

test("revoke ends public access and the next create issues a new token", async () => {
  const { t, owner, projectId } = await setup();
  const { token } = await owner.mutation(api.sharedTraces.create, { projectId, runId: "run-1" });
  expect(await t.query(api.sharedTraces.resolve, { token })).toMatchObject({
    runId: "run-1",
    status: "completed",
    spanCount: 3,
  });

  await owner.mutation(api.sharedTraces.revoke, { projectId, runId: "run-1" });
  expect(await t.query(api.sharedTraces.resolve, { token })).toBeNull();
  expect(await owner.query(api.sharedTraces.getForRun, { projectId, runId: "run-1" })).toBeNull();

  const next = await owner.mutation(api.sharedTraces.create, { projectId, runId: "run-1" });
  expect(next.token).not.toBe(token);
  expect(await t.query(api.sharedTraces.resolve, { token: next.token })).not.toBeNull();
});

test("expired links stop resolving and a new create issues a fresh link", async () => {
  const { t, owner, projectId } = await setup();
  const { token } = await owner.mutation(api.sharedTraces.create, { projectId, runId: "run-1", expiresInDays: 7 });
  const link = await t.query(api.sharedTraces.resolve, { token });
  expect(link?.expiresAt).toBeGreaterThan(Date.now());

  await t.run(async (ctx) => {
    const row = await ctx.db.query("sharedTraces").first();
    await ctx.db.patch(row!._id, { expiresAt: Date.now() - 1000 });
  });
  expect(await t.query(api.sharedTraces.resolve, { token })).toBeNull();
  expect(await owner.query(api.sharedTraces.getForRun, { projectId, runId: "run-1" })).toBeNull();
  const next = await owner.mutation(api.sharedTraces.create, { projectId, runId: "run-1" });
  expect(next.token).not.toBe(token);
});

test("create rejects an expiry outside 1 to 365 whole days", async () => {
  const { owner, projectId } = await setup();
  for (const expiresInDays of [0, 400, 1.5]) {
    await expect(owner.mutation(api.sharedTraces.create, { projectId, runId: "run-1", expiresInDays })).rejects.toThrow("Expiry must be");
  }
});

test("hideContent is stored on the link and exposed to the page", async () => {
  const { t, owner, projectId } = await setup();
  const { token } = await owner.mutation(api.sharedTraces.create, { projectId, runId: "run-1", hideContent: true });
  expect(await t.query(api.sharedTraces.resolve, { token })).toMatchObject({ hideContent: true });
  expect(await owner.query(api.sharedTraces.getForRun, { projectId, runId: "run-1" })).toMatchObject({ hideContent: true });
});

test("a link that hides the cost never gives it to the public query", async () => {
  const { t, owner, projectId } = await setup();
  await t.run(async (ctx) => {
    await ctx.db.insert("agentRuns", { projectId, runId: "run-paid", status: "completed", spanCount: 1, totalCostUsd: 0.062, startedAt: "2026-01-01T00:00:00.000Z", primaryModel: "m" });
  });
  const { token } = await owner.mutation(api.sharedTraces.create, { projectId, runId: "run-paid", hideCost: true });
  expect(await t.query(api.sharedTraces.resolve, { token })).toMatchObject({ hideCost: true, totalCostUsd: null, unknownCostSteps: 0 });
  expect(await owner.query(api.sharedTraces.getForRun, { projectId, runId: "run-paid" })).toMatchObject({ hideCost: true });

  await owner.mutation(api.sharedTraces.revoke, { projectId, runId: "run-paid" });
  const open = await owner.mutation(api.sharedTraces.create, { projectId, runId: "run-paid" });
  expect(open.showsMore).toBe(false);
  expect(await owner.mutation(api.sharedTraces.create, { projectId, runId: "run-paid", hideCost: true })).toEqual({ token: open.token, showsMore: true });
  expect(await t.query(api.sharedTraces.resolve, { token: open.token })).toMatchObject({ hideCost: false, totalCostUsd: 0.062 });
});

test("revokeAll turns off every live link in the project, and viewers and annotators cannot", async () => {
  const { t, owner, projectId } = await setup();
  await t.run(async (ctx) => {
    await ctx.db.insert("agentRuns", { projectId, runId: "run-2", status: "completed", spanCount: 1, totalCostUsd: 0, startedAt: "2026-01-01T00:00:00.000Z", primaryModel: "m" });
  });
  const a = await owner.mutation(api.sharedTraces.create, { projectId, runId: "run-1" });
  const b = await owner.mutation(api.sharedTraces.create, { projectId, runId: "run-2" });
  expect(await owner.query(api.sharedTraces.listForProject, { projectId })).toHaveLength(2);

  const viewer = t.withIdentity({ subject: "v", orgId: "org", orgRole: "org:viewer" });
  await expect(viewer.mutation(api.sharedTraces.revokeAll, { projectId })).rejects.toThrow("Developer access required");
  const annotator = t.withIdentity({ subject: "ann", orgId: "org", orgRole: "annotator" });
  await expect(annotator.mutation(api.sharedTraces.create, { projectId, runId: "run-1" })).rejects.toThrow("Developer access required");
  await expect(annotator.mutation(api.sharedTraces.revokeAll, { projectId })).rejects.toThrow("Developer access required");

  expect(await owner.mutation(api.sharedTraces.revokeAll, { projectId })).toEqual({ count: 2 });
  expect(await t.query(api.sharedTraces.resolve, { token: a.token })).toBeNull();
  expect(await t.query(api.sharedTraces.resolve, { token: b.token })).toBeNull();
  expect(await owner.query(api.sharedTraces.listForProject, { projectId })).toHaveLength(0);
});

test("viewers and annotators are never given a public link, and are told so", async () => {
  const { t, owner, projectId } = await setup();
  const { token } = await owner.mutation(api.sharedTraces.create, { projectId, runId: "run-1" });
  for (const [orgRole, allowed] of [["org:admin", true], ["member", true], ["annotator", false], ["viewer", false]] as const) {
    const person = t.withIdentity({ subject: "someone", orgId: "org", orgRole });
    expect(await person.query(api.sharedTraces.canManage, { projectId })).toBe(allowed);
    expect((await person.query(api.sharedTraces.getForRun, { projectId, runId: "run-1" }))?.token).toBe(allowed ? token : undefined);
    expect(await person.query(api.sharedTraces.listForProject, { projectId })).toHaveLength(allowed ? 1 : 0);
  }
  // The project's creator keeps their rights whatever their workspace role is.
  const creator = t.withIdentity({ subject: "owner", orgId: "org", orgRole: "viewer" });
  expect((await creator.query(api.sharedTraces.getForRun, { projectId, runId: "run-1" }))?.token).toBe(token);
  const outsider = t.withIdentity({ subject: "x", orgId: "other", orgRole: "org:admin" });
  expect(await outsider.query(api.sharedTraces.canManage, { projectId })).toBe(false);
  expect(await t.query(api.sharedTraces.canManage, { projectId })).toBe(false);
});

test("a link shows step names only when it was made with them", async () => {
  const { t, owner, projectId } = await setup();
  const names = async (extra: { showNames?: boolean }) => {
    await owner.mutation(api.sharedTraces.revoke, { projectId, runId: "run-1" });
    const { token } = await owner.mutation(api.sharedTraces.create, { projectId, runId: "run-1", ...extra });
    return (await t.query(api.sharedTraces.resolve, { token }))?.showNames;
  };
  expect(await names({})).toBe(false);
  expect(await names({ showNames: true })).toBe(true);
});

test("turning off one link is written to the audit log once", async () => {
  const { t, owner, projectId } = await setup();
  await owner.mutation(api.sharedTraces.create, { projectId, runId: "run-1" });
  await owner.mutation(api.sharedTraces.revoke, { projectId, runId: "run-1" });
  await owner.mutation(api.sharedTraces.revoke, { projectId, runId: "run-1" });
  const summaries = (await t.run((ctx) => ctx.db.query("auditLogs").collect())).map((entry) => entry.summary);
  expect(summaries).toEqual(["Created a public share link for run run-1", "Turned off the public share link for run run-1"]);
});

test("old links still show in the list and are turned off with the rest, however many newer ones there are", async () => {
  const { t, owner, projectId } = await setup();
  const { token } = await owner.mutation(api.sharedTraces.create, { projectId, runId: "run-1" });
  const add = (from: number, extra: { revokedAt?: number; expiresAt?: number }) =>
    t.run(async (ctx) => {
      for (let i = from; i < from + 60; i++) await ctx.db.insert("sharedTraces", { projectId, runId: `r-${i}`, token: `token-${i}`, createdBy: "owner", createdAt: i, ...extra });
    });
  await add(0, { revokedAt: 1 });
  await add(60, { expiresAt: 1 });
  expect((await owner.query(api.sharedTraces.listForProject, { projectId })).map((link) => link.token)).toEqual([token]);

  await add(120, {});
  await add(180, {});
  expect(await owner.query(api.sharedTraces.listForProject, { projectId })).toHaveLength(100);
  expect(await owner.mutation(api.sharedTraces.revokeAll, { projectId })).toEqual({ count: 121 });
  expect(await t.query(api.sharedTraces.resolve, { token })).toBeNull();
});
