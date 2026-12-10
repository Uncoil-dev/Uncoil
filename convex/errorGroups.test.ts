import { convexTest } from "convex-test";
import { afterAll, beforeAll, expect, test } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");

async function setup() {
  const t = convexTest(schema, modules);
  const projectId = await t.run((ctx) =>
    ctx.db.insert("projects", { name: "Test", clerkOrgId: "org", clerkUserId: "owner" }),
  );
  return {
    t,
    projectId,
    owner: t.withIdentity({ subject: "owner", orgId: "org" }),
    member: t.withIdentity({ subject: "member", orgId: "org" }),
    viewer: t.withIdentity({ subject: "viewer", orgId: "org", orgRole: "org:viewer" }),
    outsider: t.withIdentity({ subject: "outsider", orgId: "other" }),
  };
}

test("members resolve a group and the resolve time is listed per signature", async () => {
  const { owner, member, projectId } = await setup();
  await owner.mutation(api.errorGroups.resolve, { projectId, signature: "abc" });
  await member.mutation(api.errorGroups.resolve, { projectId, signature: "def" });
  const resolved = await member.query(api.errorGroups.listResolved, { projectId });
  expect(Object.keys(resolved).sort()).toEqual(["abc", "def"]);
  expect(resolved.abc).toBeGreaterThan(0);
});

test("resolving again moves the resolve time forward without a second row", async () => {
  const { t, owner, projectId } = await setup();
  await owner.mutation(api.errorGroups.resolve, { projectId, signature: "abc" });
  await t.run(async (ctx) => {
    const row = await ctx.db.query("resolvedErrorGroups").first();
    await ctx.db.patch(row!._id, { resolvedAt: 1 });
  });
  await owner.mutation(api.errorGroups.resolve, { projectId, signature: "abc" });
  const resolved = await owner.query(api.errorGroups.listResolved, { projectId });
  expect(resolved.abc).toBeGreaterThan(1);
  expect(await t.run((ctx) => ctx.db.query("resolvedErrorGroups").collect())).toHaveLength(1);
});

test("viewers and outsiders cannot resolve; outsiders read nothing", async () => {
  const { viewer, outsider, owner, projectId } = await setup();
  await expect(viewer.mutation(api.errorGroups.resolve, { projectId, signature: "abc" })).rejects.toThrow("Developer access required");
  await expect(outsider.mutation(api.errorGroups.resolve, { projectId, signature: "abc" })).rejects.toThrow("Project not found or access denied");
  await owner.mutation(api.errorGroups.resolve, { projectId, signature: "abc" });
  expect(await outsider.query(api.errorGroups.listResolved, { projectId })).toEqual({});
  expect(Object.keys(await viewer.query(api.errorGroups.listResolved, { projectId }))).toEqual(["abc"]);
});

const savedSecret = process.env.UNCOIL_RETENTION_SECRET;
beforeAll(() => { process.env.UNCOIL_RETENTION_SECRET = "job-secret"; });
afterAll(() => {
  if (savedSecret === undefined) delete process.env.UNCOIL_RETENTION_SECRET;
  else process.env.UNCOIL_RETENTION_SECRET = savedSecret;
});

test("a resolved group that comes back raises one alert and is watched again after the next resolve", async () => {
  const { t, owner, projectId } = await setup();
  const jobSecret = "job-secret";
  await owner.mutation(api.errorGroups.resolve, { projectId, signature: "abc" });
  const [watched] = await t.query(api.errorGroups.jobListWatched, { jobSecret });
  expect(watched).toMatchObject({ projectId, signature: "abc" });

  const report = { jobSecret, ...watched, runId: "run_1", seenAt: watched.resolvedAt + 1000, error: "search · TimeoutError · timed out" };
  expect(await t.mutation(api.errorGroups.jobReportCameBack, report)).toBe(true);
  expect(await t.mutation(api.errorGroups.jobReportCameBack, { ...report, runId: "run_2" })).toBe(false);
  const alerts = await owner.query(api.alerts.listByProject, { projectId });
  expect(alerts).toHaveLength(1);
  expect(alerts[0]).toMatchObject({ type: "error_came_back", runId: "run_1", state: "active" });
  expect(alerts[0].message).toContain("search · TimeoutError · timed out");
  expect(await t.query(api.errorGroups.jobListWatched, { jobSecret })).toEqual([]);

  // A second resolved group back in the same run is added to that run's alert.
  await owner.mutation(api.errorGroups.resolve, { projectId, signature: "def" });
  const [other] = await t.query(api.errorGroups.jobListWatched, { jobSecret });
  expect(await t.mutation(api.errorGroups.jobReportCameBack, { ...report, ...other, error: "llm · RateLimitError" })).toBe(true);
  const [merged, ...rest] = await owner.query(api.alerts.listByProject, { projectId });
  expect(rest).toHaveLength(0);
  expect(merged.message).toContain("; llm · RateLimitError");

  // A report based on the old resolve time is stale once the group is resolved again.
  await t.run(async (ctx) => {
    const row = await ctx.db.query("resolvedErrorGroups").first();
    await ctx.db.patch(row!._id, { resolvedAt: 1 });
  });
  await owner.mutation(api.errorGroups.resolve, { projectId, signature: "abc" });
  expect(await t.mutation(api.errorGroups.jobReportCameBack, { ...report, resolvedAt: 1 })).toBe(false);
  expect(await t.query(api.errorGroups.jobListWatched, { jobSecret })).toHaveLength(1);
});

test("the came-back job calls need the job secret", async () => {
  const { t } = await setup();
  await expect(t.query(api.errorGroups.jobListWatched, { jobSecret: "wrong" })).rejects.toThrow("unauthorized");
});

test("a not-useful verdict with a note is listed for members, replaced on a second save, and cleared", async () => {
  const { owner, member, viewer, outsider, projectId } = await setup();
  await owner.mutation(api.errorGroups.setFixFeedback, { projectId, rule: "rate-limit", reason: "already_handled", note: "  Our gateway retries  " });
  expect(await member.query(api.errorGroups.listFixFeedback, { projectId })).toEqual({ "rate-limit": { reason: "already_handled", note: "Our gateway retries" } });
  await member.mutation(api.errorGroups.setFixFeedback, { projectId, rule: "rate-limit", reason: "wrong_cause" });
  expect(await owner.query(api.errorGroups.listFixFeedback, { projectId })).toEqual({ "rate-limit": { reason: "wrong_cause" } });
  await expect(viewer.mutation(api.errorGroups.setFixFeedback, { projectId, rule: "auth", reason: "wrong_cause" })).rejects.toThrow("Developer access required");
  await expect(owner.mutation(api.errorGroups.setFixFeedback, { projectId, rule: "auth", reason: "because" })).rejects.toThrow("Invalid reason");
  expect(await outsider.query(api.errorGroups.listFixFeedback, { projectId })).toEqual({});
  await owner.mutation(api.errorGroups.clearFixFeedback, { projectId, rule: "rate-limit" });
  expect(await owner.query(api.errorGroups.listFixFeedback, { projectId })).toEqual({});
});
