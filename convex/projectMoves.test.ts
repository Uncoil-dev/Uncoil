import { convexTest } from "convex-test";
import { afterEach, beforeEach, expect, test } from "vitest";
import { api, components } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import authSchema from "./betterAuth/schema";
import schema from "./schema";
const modules = import.meta.glob("./**/*.ts");

beforeEach(() => { process.env.UNCOIL_ADMIN_USER_IDS = "site-admin"; });
afterEach(() => { delete process.env.UNCOIL_ADMIN_USER_IDS; });

/** Ada has a personal project with an API key and a paid account, and the given role in Acme. Bo, Vi and Boss are already in Acme. */
async function setup(role: string | null = "admin") {
  const t = convexTest(schema, modules);
  t.registerComponent("betterAuth", authSchema, import.meta.glob("./betterAuth/**/*.ts"));
  const { adapter } = components.betterAuth;
  const create = async (model: string, data: Record<string, unknown>) =>
    ((await t.mutation(adapter.create, { input: { model, data } as never })) as { _id: string })._id;
  const person = (name: string) => create("user", { name, email: `${name.toLowerCase()}@acme.com`, emailVerified: true, createdAt: 1, updatedAt: 1 });
  const join = (organizationId: string, userId: string, as: string) => create("member", { organizationId, userId, role: as, createdAt: 1 });
  const orgId = await create("organization", { name: "Acme", slug: "acme", createdAt: 1 });
  const otherOrg = await create("organization", { name: "Other", slug: "other", createdAt: 1 });
  const [ada, boss, bo, vi] = [await person("Ada"), await person("Boss"), await person("Bo"), await person("Vi")];
  if (role) await join(orgId, ada, role);
  await join(orgId, boss, "owner");
  await join(orgId, bo, "member");
  await join(orgId, vi, "viewer");
  const projectId = await t.run(async (ctx) => {
    await ctx.db.insert("billingAccounts", { ownerId: ada, planTier: "pro", updatedAt: 1 });
    return ctx.db.insert("projects", { name: "Support agent", clerkUserId: ada, ownerId: ada, planTier: "pro", apiKeyHash: "hash", apiKeyStatus: "active", createdAt: 1, updatedAt: 1, slackWebhookUrl: "https://hooks.slack.com/services/x" });
  });
  const read = (id: Id<"projects"> = projectId) => t.run((ctx) => ctx.db.get(id));
  const inAcme = (id: string, as: string) => t.withIdentity({ subject: id, org_id: orgId, org_role: as });
  return { t, create, join, orgId, otherOrg, ada, boss, bo, vi, projectId, read, inAcme, me: t.withIdentity({ subject: ada, email: "ada@acme.com" }) };
}

test.each(["owner", "admin"])("the project's owner moves it into a workspace where they are %s, and only its workspace changes", async (role) => {
  const s = await setup(role);
  const teammate = s.inAcme(s.bo, "member");
  expect(await teammate.query(api.projects.getProject, { projectId: s.projectId })).toBeNull();
  const before = await s.read();
  const key = await s.t.query(api.projects.getProjectByApiKey, { apiKeyHash: "hash" });

  expect(await s.me.query(api.projectMoves.targets, { projectId: s.projectId })).toEqual([{ organizationId: s.orgId, name: "Acme" }]);
  await s.me.mutation(api.projectMoves.move, { projectId: s.projectId, organizationId: s.orgId });

  expect(await s.read()).toEqual({ ...before, clerkOrgId: s.orgId, updatedAt: expect.any(Number) });
  // Agents keep sending with the same key, counted against the same account and plan.
  expect(await s.t.query(api.projects.getProjectByApiKey, { apiKeyHash: "hash" })).toEqual(key);
  expect(key).toMatchObject({ ownerId: s.ada, planTier: "pro" });
  expect((await s.me.query(api.auditLogs.listByProject, { projectId: s.projectId }))[0]).toMatchObject({ action: "moved", actorId: s.ada, summary: expect.stringContaining("Acme") });

  // The workspace's roles apply to it now, and nobody outside gets in.
  expect((await teammate.query(api.projects.getProjectsByUserOrOrg, {})).map((project) => project._id)).toEqual([s.projectId]);
  // The project list says who may make a key, so terminal sign-in can tell a member before they pick it.
  expect((await teammate.query(api.projects.getProjectsByUserOrOrg, {}))[0].canAdmin).toBe(false);
  expect((await s.inAcme(s.boss, "owner").query(api.projects.getProjectsByUserOrOrg, {}))[0].canAdmin).toBe(true);
  const viewer = s.inAcme(s.vi, "viewer");
  expect(await viewer.query(api.projects.getProject, { projectId: s.projectId })).not.toBeNull();
  await expect(viewer.mutation(api.projects.updateProject, { projectId: s.projectId, name: "X" })).rejects.toThrow(/Admin access required/);
  await s.inAcme(s.boss, "owner").mutation(api.projects.updateProject, { projectId: s.projectId, name: "Renamed" });
  const outsider = s.t.withIdentity({ subject: "stranger", org_id: s.otherOrg, org_role: "owner" });
  expect(await outsider.query(api.projects.getProject, { projectId: s.projectId })).toBeNull();
});

test.each(["member", "annotator", "viewer", null])("someone whose current role there is %s cannot move a project in, whatever their token says", async (role) => {
  const s = await setup(role);
  const before = await s.read();
  const stale = s.inAcme(s.ada, "admin");
  for (const as of [s.me, stale]) {
    expect(await as.query(api.projectMoves.targets, { projectId: s.projectId })).toEqual([]);
    expect(await as.query(api.projectMoves.review, { projectId: s.projectId, organizationId: s.orgId })).toBeNull();
    await expect(as.mutation(api.projectMoves.move, { projectId: s.projectId, organizationId: s.orgId })).rejects.toThrow(/owner or admin of that workspace/);
  }
  expect(await s.read()).toEqual(before);
});

test("nobody else can move a personal project, and a workspace's project stays where it is", async () => {
  const s = await setup();
  const before = await s.read();
  const refused = async (as: typeof s.me | typeof s.t, projectId: Id<"projects">, organizationId: string) => {
    expect(await as.query(api.projectMoves.targets, { projectId })).toBeNull();
    await expect(as.mutation(api.projectMoves.move, { projectId, organizationId })).rejects.toThrow(/Only the owner of a personal project/);
  };
  await refused(s.t, s.projectId, s.orgId);
  await refused(s.inAcme(s.boss, "owner"), s.projectId, s.orgId);
  await refused(s.t.withIdentity({ subject: "site-admin" }), s.projectId, s.orgId);
  expect(await s.read()).toEqual(before);

  await s.me.mutation(api.projectMoves.move, { projectId: s.projectId, organizationId: s.orgId });
  await s.join(s.otherOrg, s.ada, "owner");
  await refused(s.me, s.projectId, s.otherOrg);
  expect((await s.read())?.clerkOrgId).toBe(s.orgId);
});

test("a project whose name is taken in the workspace has to be renamed first", async () => {
  const s = await setup();
  const taken = await s.t.run((ctx) => ctx.db.insert("projects", { name: " support AGENT", clerkOrgId: s.orgId, clerkUserId: s.boss }));
  expect(await s.me.query(api.projectMoves.review, { projectId: s.projectId, organizationId: s.orgId })).toMatchObject({ nameTaken: true });
  await expect(s.me.mutation(api.projectMoves.move, { projectId: s.projectId, organizationId: s.orgId })).rejects.toThrow(/Rename this one first/);
  expect((await s.read())?.clerkOrgId).toBeUndefined();
  await s.t.run((ctx) => ctx.db.delete(taken));
  await s.me.mutation(api.projectMoves.move, { projectId: s.projectId, organizationId: s.orgId });
  expect((await s.read())?.clerkOrgId).toBe(s.orgId);
});

test("a project with extra monthly AI checks on the owner's card stays until they are stopped", async () => {
  const s = await setup();
  await s.t.run((ctx) => ctx.db.patch(s.projectId, { aiCheckLevel: 10_000, aiCheckLevelSubscriptionId: "sub_1" }));
  const args = { projectId: s.projectId, organizationId: s.orgId };
  expect(await s.me.query(api.projectMoves.review, args)).toMatchObject({ paysForChecks: true });
  await expect(s.me.mutation(api.projectMoves.move, args)).rejects.toThrow(/extra monthly AI checks/);
  expect((await s.read())?.clerkOrgId).toBeUndefined();
  await s.t.run((ctx) => ctx.db.patch(s.projectId, { aiCheckLevel: 0 }));
  await s.me.mutation(api.projectMoves.move, args);
  expect((await s.read())?.clerkOrgId).toBe(s.orgId);
});

test("the review lists everyone in the workspace who would gain access", async () => {
  const s = await setup();
  const review = await s.me.query(api.projectMoves.review, { projectId: s.projectId, organizationId: s.orgId });
  expect(review).toMatchObject({ more: false, nameTaken: false });
  expect(review!.people.map(({ email, role }) => [email, role]).sort()).toEqual([["bo@acme.com", "member"], ["boss@acme.com", "owner"], ["vi@acme.com", "viewer"]]);
});

test("a project moved into a workspace whose creator has Team runs on that plan, while the plan has room", async () => {
  const s = await setup("admin");
  const ids = { projectId: s.projectId, organizationId: s.orgId };
  const teamProjects = await s.t.run(async (ctx) => {
    await ctx.db.insert("billingAccounts", { ownerId: s.boss, planTier: "team", updatedAt: 1 });
    return Promise.all(Array.from({ length: 10 }, (_, i) => ctx.db.insert("projects", { name: `Team ${i}`, clerkUserId: s.boss, ownerId: s.boss, clerkOrgId: s.orgId, planTier: "team", createdAt: 1, updatedAt: 1 })));
  });

  expect(await s.me.query(api.projectMoves.review, ids)).toMatchObject({ covered: true, limitProblem: expect.stringContaining("up to 10 projects") });
  await expect(s.me.mutation(api.projectMoves.move, ids)).rejects.toThrow(/up to 10 projects/);
  expect((await s.read())?.clerkOrgId).toBeUndefined();

  await s.t.run((ctx) => ctx.db.delete(teamProjects[0]));
  expect(await s.me.query(api.projectMoves.review, ids)).toMatchObject({ covered: true, limitProblem: null });
  await s.me.mutation(api.projectMoves.move, ids);
  expect(await s.t.query(api.projects.getProjectByApiKey, { apiKeyHash: "hash" })).toMatchObject({ ownerId: s.boss, planTier: "team" });
});
