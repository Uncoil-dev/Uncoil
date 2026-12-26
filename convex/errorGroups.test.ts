import { convexTest } from "convex-test";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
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

test("viewers, annotators and outsiders cannot resolve; outsiders read nothing", async () => {
  const { t, viewer, outsider, owner, projectId } = await setup();
  await expect(viewer.mutation(api.errorGroups.resolve, { projectId, signature: "abc" })).rejects.toThrow("Developer access required");
  const annotator = t.withIdentity({ subject: "ann", orgId: "org", orgRole: "org:annotator" });
  await expect(annotator.mutation(api.errorGroups.resolve, { projectId, signature: "abc" })).rejects.toThrow("Developer access required");
  await expect(outsider.mutation(api.errorGroups.resolve, { projectId, signature: "abc" })).rejects.toThrow("Project not found or access denied");
  await owner.mutation(api.errorGroups.resolve, { projectId, signature: "abc" });
  expect(await outsider.query(api.errorGroups.listResolved, { projectId })).toEqual({});
  expect(Object.keys(await viewer.query(api.errorGroups.listResolved, { projectId }))).toEqual(["abc"]);
});

const savedSecret = process.env.UNCOIL_RETENTION_SECRET;
beforeEach(() => { process.env.UNCOIL_RETENTION_SECRET = "job-secret"; });
afterEach(() => {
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

test("a key that the length limit would cut in half is hidden whole", async () => {
  const { t, owner, projectId } = await setup();
  const jobSecret = "job-secret";
  await owner.mutation(api.errorGroups.resolve, { projectId, signature: "abc" });
  const [watched] = await t.query(api.errorGroups.jobListWatched, { jobSecret });
  const error = `${"a ".repeat(90)}password=Hunter2Blue9Sky4Lamp7River3Stone8`;
  await t.mutation(api.errorGroups.jobReportCameBack, { jobSecret, ...watched, runId: "run_1", seenAt: watched.resolvedAt + 1000, error });
  const [alert] = await owner.query(api.alerts.listByProject, { projectId });
  expect(alert.message).toContain("came back: a a");
  expect(alert.message).not.toContain("Hunter2");
});

test("the came-back job calls need the job secret", async () => {
  const { t } = await setup();
  await expect(t.query(api.errorGroups.jobListWatched, { jobSecret: "wrong" })).rejects.toThrow("unauthorized");
});

test("the first saved explanation for a group is kept and only members can read it", async () => {
  const { owner, member, outsider, projectId } = await setup();
  await member.mutation(api.errorGroups.saveExplanation, { projectId, signature: "abc", cause: "first cause", fix: "first fix" });
  const second = await owner.mutation(api.errorGroups.saveExplanation, { projectId, signature: "abc", cause: "other", fix: "other" });
  expect(second).toEqual({ cause: "first cause", fix: "first fix" });
  expect(await owner.query(api.errorGroups.explanation, { projectId, signature: "abc" })).toEqual({ cause: "first cause", fix: "first fix" });
  expect(await outsider.query(api.errorGroups.explanation, { projectId, signature: "abc" })).toBeNull();
  expect(await member.query(api.errorGroups.explanations, { projectId, signatures: ["abc", "zzz"] })).toEqual({ abc: { cause: "first cause", fix: "first fix" } });
  await expect(outsider.mutation(api.errorGroups.saveExplanation, { projectId, signature: "abc", cause: "x", fix: "y" })).rejects.toThrow();
});

test.each(["org:viewer", "org:annotator"])("an explanation sent by %s is only stored when the web server sends it", async (orgRole) => {
  vi.stubEnv("EVALUATION_INTERNAL_SECRET", "server-secret");
  const { t, owner, projectId } = await setup();
  const reader = t.withIdentity({ subject: "reader", orgId: "org", orgRole });
  const args = { projectId, signature: "abc", cause: "cause", fix: "fix" };
  const text = { cause: "cause", fix: "fix" };
  // Without the server's secret the text comes back, so the page can show it, but nothing is kept.
  expect(await reader.mutation(api.errorGroups.saveExplanation, args)).toEqual(text);
  expect(await owner.query(api.errorGroups.explanation, { projectId, signature: "abc" })).toBeNull();
  expect(await reader.mutation(api.errorGroups.saveExplanation, { ...args, serverSecret: "server-secreT" })).toEqual(text);
  expect(await owner.query(api.errorGroups.explanation, { projectId, signature: "abc" })).toBeNull();
  await reader.mutation(api.errorGroups.saveExplanation, { ...args, serverSecret: "server-secret" });
  expect(await owner.query(api.errorGroups.explanation, { projectId, signature: "abc" })).toEqual(text);
  // The secret does not replace membership.
  const outsider = t.withIdentity({ subject: "outsider", orgId: "other" });
  await expect(outsider.mutation(api.errorGroups.saveExplanation, { ...args, serverSecret: "server-secret" })).rejects.toThrow("access denied");
  vi.unstubAllEnvs();
});

test("an explanation saved under an older prompt is not served and is written again", async () => {
  const { t, owner, projectId } = await setup();
  await t.run((ctx) => ctx.db.insert("errorGroupExplanations", {
    projectId, signature: "abc", cause: "The payment gateway closed the stream.", fix: "Retry the charge call up to 3 times.", createdAt: 1,
  }));
  expect(await owner.query(api.errorGroups.explanation, { projectId, signature: "abc" })).toBeNull();
  expect(await owner.query(api.errorGroups.explanations, { projectId, signatures: ["abc"] })).toEqual({});
  const fresh = { cause: "new cause", fix: "Check the original request status first." };
  expect(await owner.mutation(api.errorGroups.saveExplanation, { projectId, signature: "abc", ...fresh })).toEqual(fresh);
  expect(await owner.query(api.errorGroups.explanation, { projectId, signature: "abc" })).toEqual(fresh);
});
