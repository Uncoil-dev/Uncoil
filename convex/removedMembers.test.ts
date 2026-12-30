import { convexTest } from "convex-test";
import { afterEach, beforeEach, expect, test } from "vitest";
import { api, components, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import authSchema from "./betterAuth/schema";
import schema from "./schema";
import { hashLoginCode } from "../src/lib/login-code-hash";
const modules = import.meta.glob("./**/*.ts");

const SECRET = "server-secret-for-tests";
const DAY = 86_400_000;
beforeEach(() => {
  process.env.EVALUATION_INTERNAL_SECRET = SECRET;
  process.env.BETTER_AUTH_SECRET = "test-secret-".padEnd(40, "x");
});
afterEach(() => {
  delete process.env.EVALUATION_INTERNAL_SECRET;
  delete process.env.BETTER_AUTH_SECRET;
});

/** A Team workspace with company sign-in and join-by-domain on. People act through the real auth endpoints. */
async function setup() {
  const t = convexTest(schema, modules);
  t.registerComponent("betterAuth", authSchema, import.meta.glob("./betterAuth/**/*.ts"));
  const now = Date.now();
  const adapter = components.betterAuth.adapter;
  const create = async (model: string, data: Record<string, unknown>) =>
    ((await t.mutation(adapter.create, { input: { model, data } as never })) as { _id: string })._id;
  const find = (model: string, where: Record<string, string>) =>
    t.query(adapter.findOne, { model, where: Object.entries(where).map(([field, value]) => ({ field, value })) } as never) as Promise<Record<string, unknown> | null>;
  const invite = (organizationId: string, email: string, role: string, createdAt = now) =>
    create("invitation", { organizationId, email, role, status: "pending", expiresAt: now + DAY, createdAt, inviterId: "someone" });

  const orgId = await create("organization", { name: "Acme", slug: "acme", createdAt: now });
  const otherOrg = await create("organization", { name: "Other", slug: "other", createdAt: now });
  const bossId = await create("user", { name: "Boss", email: "boss@acme.com", emailVerified: true, createdAt: now, updatedAt: now });
  await create("member", { organizationId: orgId, userId: bossId, role: "owner", createdAt: now });
  const project = (clerkOrgId: string, clerkUserId = bossId) =>
    t.run((ctx) => ctx.db.insert("projects", { name: "App", clerkOrgId, clerkUserId, ownerId: clerkUserId, planTier: "team" }));
  const projectId = await project(orgId);
  const connectionId = await t.run((ctx) => ctx.db.insert("samlConnections", {
    organizationId: orgId, domain: "acme.com", entryPoint: "https://idp.acme.com/sso", idpIssuer: "https://idp.acme.com", certificate: "x", enabled: true, domainVerified: true, updatedBy: bossId, updatedAt: now,
  }));
  await t.run((ctx) => ctx.db.insert("orgDomainJoins", { organizationId: orgId, domain: "acme.com", enabledBy: bossId, enabledAt: now }));

  let n = 0;
  /** Company sign-in through the real finish endpoint. Returns where it sent the person and their session cookie. */
  const companySignIn = async (email: string, cookie = "") => {
    const code = `code-${n++}-`.padEnd(43, "c");
    await t.mutation(api.samlSso.issueLoginCode, { serverSecret: SECRET, connectionId, codeHash: await hashLoginCode(code), browserHash: await hashLoginCode("b".repeat(43)), nameId: email, email, name: "Dev" });
    const response = await t.fetch(`/api/auth/saml/finish?code=${code}`, { headers: { host: "eu.cloud.uncoil.dev", cookie: `uncoil_saml_browser=${"b".repeat(43)}; ${cookie}` } });
    const session = /([^\s,;]*session_token=[^;]+)/.exec(response.headers.get("set-cookie") ?? "")?.[1] ?? "";
    return { to: response.headers.get("location"), cookie: session };
  };
  const post = (path: string, cookie: string, body: object) =>
    t.fetch(`/api/auth/organization/${path}`, { method: "POST", headers: { host: "eu.cloud.uncoil.dev", origin: "https://eu.cloud.uncoil.dev", "content-type": "application/json", cookie }, body: JSON.stringify(body) });
  const userId = async (email: string) => (await find("user", { email }))!._id as string;
  const roleIn = async (organizationId: string, id: string) => (await find("member", { userId: id, organizationId }))?.role;
  /** An admin removes someone the way the Team page does. */
  const remove = async (email: string) => {
    if (!(await find("user", { email: "admin@acme.com" }))) await invite(orgId, "admin@acme.com", "admin");
    const { cookie } = await companySignIn("admin@acme.com");
    const response = await post("remove-member", cookie, { memberIdOrEmail: email, organizationId: orgId });
    expect(response.status).toBe(200);
    expect(await roleIn(orgId, await userId(email))).toBeUndefined();
  };
  /** The person as a browser with a token for the workspace. */
  const holding = (id: string, organizationId: string, role: string) => t.withIdentity({ subject: id, org_id: organizationId, org_role: role });
  const opens = async (as: ReturnType<typeof holding>, id: Id<"projects">) => (await as.query(api.projects.getProject, { projectId: id })) !== null;
  return { t, create, find, invite, orgId, otherOrg, project, projectId, companySignIn, post, userId, roleIn, remove, holding, opens, now };
}

test("company sign-in seats a removed person only with a new invitation", async () => {
  const s = await setup();
  expect((await s.companySignIn("dev@acme.com")).to).toBe("/dashboard");
  const dev = await s.userId("dev@acme.com");
  expect(await s.roleIn(s.orgId, dev)).toBe("member");
  await s.remove("dev@acme.com");

  const again = await s.companySignIn("dev@acme.com");
  expect(await s.roleIn(s.orgId, dev)).toBeUndefined();
  expect(again).toEqual({ to: "/sign-in?sso=removed", cookie: "" });
});

test("linking company sign-in needs a current membership", async () => {
  const s = await setup();
  const dev = await s.create("user", { name: "Dev", email: "dev@acme.com", emailVerified: true, createdAt: s.now, updatedAt: s.now });
  await s.create("member", { organizationId: s.orgId, userId: dev, role: "member", createdAt: s.now });
  await s.t.withIdentity({ subject: dev }).mutation(api.samlSso.createLinkIntent, { organizationId: s.orgId, tokenHash: "a".repeat(64) });
  await s.remove("dev@acme.com");
  const connectionId = (await s.t.query(api.samlSso.startForEmail, { serverSecret: SECRET, email: "dev@acme.com" }))!.connectionId;
  await s.t.mutation(api.samlSso.issueLoginCode, { serverSecret: SECRET, connectionId, codeHash: "link", browserHash: "b", nameId: "okta-1", email: "dev@acme.com", name: "Dev" });
  expect(await s.t.mutation(internal.samlSso.completeLogin, { codeHash: "link", browserHash: "b", sessionUserId: dev, linkTokenHash: "a".repeat(64) })).toEqual({ error: "removed" });
  expect(await s.roleIn(s.orgId, dev)).toBeUndefined();
});

test("joining by email domain is for people who were not in the workspace before", async () => {
  const s = await setup();
  for (const email of ["dev@acme.com", "leaver@acme.com"]) {
    const id = await s.create("user", { name: email, email, emailVerified: true, createdAt: s.now, updatedAt: s.now });
    const as = s.t.withIdentity({ subject: id });
    expect(await as.mutation(api.domainJoin.joinByDomain, { organizationId: s.orgId })).toEqual({ joined: true });
  }
  await s.remove("dev@acme.com");
  const leaver = await s.userId("leaver@acme.com");
  // Better Auth signs this person in with their own session, so leaving goes through its real endpoint too.
  await s.create("account", { accountId: "leaver@acme.com", providerId: `saml:${(await s.t.query(api.samlSso.startForEmail, { serverSecret: SECRET, email: "leaver@acme.com" }))!.connectionId}`, userId: leaver, createdAt: s.now, updatedAt: s.now });
  const { cookie } = await s.companySignIn("leaver@acme.com");
  expect((await s.post("leave", cookie, { organizationId: s.orgId })).status).toBe(200);

  for (const email of ["dev@acme.com", "leaver@acme.com"]) {
    const id = await s.userId(email);
    const as = s.t.withIdentity({ subject: id });
    expect(await as.query(api.domainJoin.listJoinable, {})).toEqual([]);
    await expect(as.mutation(api.domainJoin.joinByDomain, { organizationId: s.orgId })).rejects.toThrow(/need an invitation/);
    expect(await s.roleIn(s.orgId, id)).toBeUndefined();
  }
});

test("an accepted invitation counts as having been in the workspace", async () => {
  const s = await setup();
  const dev = await s.create("user", { name: "Dev", email: "dev@acme.com", emailVerified: true, createdAt: s.now, updatedAt: s.now });
  await s.create("invitation", { organizationId: s.orgId, email: "dev@acme.com", role: "viewer", status: "accepted", expiresAt: s.now, createdAt: s.now, inviterId: "someone" });
  const as = s.t.withIdentity({ subject: dev });
  expect(await as.query(api.domainJoin.listJoinable, {})).toEqual([]);
  await expect(as.mutation(api.domainJoin.joinByDomain, { organizationId: s.orgId })).rejects.toThrow(/need an invitation/);
});

test("removal ends access to the workspace and leaves the person's other workspace alone", async () => {
  const s = await setup();
  await s.companySignIn("dev@acme.com");
  const dev = await s.userId("dev@acme.com");
  await s.create("member", { organizationId: s.otherOrg, userId: dev, role: "admin", createdAt: s.now });
  // A project they made themselves belongs to the workspace, not to them.
  const made = await s.project(s.orgId, dev);
  const otherProject = await s.project(s.otherOrg, dev);
  const here = s.holding(dev, s.orgId, "member");
  const there = s.holding(dev, s.otherOrg, "admin");
  expect([await s.opens(here, s.projectId), await s.opens(here, made), await s.opens(there, otherProject)]).toEqual([true, true, true]);
  await s.remove("dev@acme.com");

  expect([await s.opens(here, s.projectId), await s.opens(here, made), await s.opens(there, made)]).toEqual([false, false, false]);
  await expect(here.mutation(api.projects.updateProject, { projectId: made, name: "Mine" })).rejects.toThrow();
  expect((await here.query(api.projects.getProjectsByUserOrOrg, {})).map((project) => project._id)).not.toContain(s.projectId);
  await expect(here.action(api.projects.sendTestAlert, { projectId: made })).rejects.toThrow(/access denied/);
  // Plan and usage of the project they made still count against the same account.
  expect(await s.t.run((ctx) => ctx.db.get(made))).toMatchObject({ ownerId: dev });
  expect(await s.roleIn(s.otherOrg, dev)).toBe("admin");
  expect(await s.t.run((ctx) => ctx.db.get(otherProject))).toMatchObject({ clerkUserId: dev, ownerId: dev });
  expect([await s.opens(there, otherProject), await s.opens(there, s.projectId)]).toEqual([true, false]);
});

test("a project someone moved into the workspace stays there when they are removed", async () => {
  const s = await setup();
  await s.invite(s.orgId, "dev@acme.com", "admin");
  await s.companySignIn("dev@acme.com");
  const dev = await s.userId("dev@acme.com");
  const moved = await s.t.run((ctx) => ctx.db.insert("projects", { name: "Brought along", clerkUserId: dev, ownerId: dev }));
  const personal = s.t.withIdentity({ subject: dev });
  await personal.mutation(api.projectMoves.move, { projectId: moved, organizationId: s.orgId });
  await s.remove("dev@acme.com");
  expect([await s.opens(personal, moved), await s.opens(s.holding(dev, s.orgId, "admin"), moved)]).toEqual([false, false]);
  const boss = await s.userId("boss@acme.com");
  expect(await s.opens(s.holding(boss, s.orgId, "owner"), moved)).toBe(true);
  expect(await s.t.run((ctx) => ctx.db.get(moved))).toMatchObject({ clerkOrgId: s.orgId, ownerId: dev });
});

test.each(["company sign-in", "email domain", "invitation link"])("a new invitation lets a removed person back in with the invited role: %s", async (way) => {
  const s = await setup();
  const first = await s.companySignIn("dev@acme.com");
  const dev = await s.userId("dev@acme.com");
  const made = await s.project(s.orgId, dev);
  await s.remove("dev@acme.com");
  const inviteId = await s.invite(s.orgId, "dev@acme.com", "viewer");
  if (way === "company sign-in") expect((await s.companySignIn("dev@acme.com")).to).toBe("/dashboard");
  if (way === "email domain") expect(await s.t.withIdentity({ subject: dev }).mutation(api.domainJoin.joinByDomain, { organizationId: s.orgId })).toEqual({ joined: true });
  if (way === "invitation link") expect((await s.post("accept-invitation", first.cookie, { invitationId: inviteId })).status).toBe(200);
  expect(await s.roleIn(s.orgId, dev)).toBe("viewer");
  // The role they have now is what counts, also on a project they made.
  const old = s.holding(dev, s.orgId, "member");
  expect(await s.opens(old, s.projectId)).toBe(true);
  for (const id of [s.projectId, made]) await expect(old.mutation(api.evaluation.createDataset, { projectId: id, name: "x" })).rejects.toThrow(/Developer access required/);
  // Removed a second time, they are out again.
  await s.remove("dev@acme.com");
  expect((await s.companySignIn("dev@acme.com")).to).toBe("/sign-in?sso=removed");
  expect(await s.opens(old, s.projectId)).toBe(false);
});

test("removing someone cancels their open invitations to that workspace only", async () => {
  const s = await setup();
  const { cookie } = await s.companySignIn("dev@acme.com");
  const dev = await s.userId("dev@acme.com");
  const old = await s.invite(s.orgId, "dev@acme.com", "admin", s.now - DAY);
  const elsewhere = await s.invite(s.otherOrg, "dev@acme.com", "viewer");
  const colleague = await s.invite(s.orgId, "colleague@acme.com", "viewer");
  await s.remove("dev@acme.com");
  expect((await s.post("accept-invitation", cookie, { invitationId: old })).status).not.toBe(200);
  expect((await s.companySignIn("dev@acme.com")).to).toBe("/sign-in?sso=removed");
  expect(await s.roleIn(s.orgId, dev)).toBeUndefined();
  expect((await s.find("invitation", { _id: elsewhere }))?.status).toBe("pending");
  expect((await s.find("invitation", { _id: colleague }))?.status).toBe("pending");
});

test("invitations are found when there are hundreds of others", async () => {
  const s = await setup();
  for (let i = 0; i < 250; i++) await s.invite(s.otherOrg, `person${i}@other.com`, "member");
  await s.invite(s.orgId, "dev@acme.com", "viewer");
  await s.companySignIn("dev@acme.com");
  const dev = await s.userId("dev@acme.com");
  expect(await s.roleIn(s.orgId, dev)).toBe("viewer");

  const later = await s.invite(s.orgId, "dev@acme.com", "admin");
  await s.remove("dev@acme.com");
  expect((await s.find("invitation", { _id: later }))?.status).toBe("canceled");

  await s.invite(s.orgId, "dev@acme.com", "annotator");
  expect((await s.companySignIn("dev@acme.com")).to).toBe("/dashboard");
  const now = (await s.t.query(components.betterAuth.adapter.findMany, { model: "member", where: [{ field: "userId", value: dev }], paginationOpts: { cursor: null, numItems: 10 } } as never)) as { page: { role: string }[] };
  expect(now.page.map((row) => row.role)).toEqual(["annotator"]);
}, 30_000);

test("joining by email domain takes a plain address, and one with a plus sign needs an invitation", async () => {
  const s = await setup();
  const id = await s.create("user", { name: "Dev", email: "dev+2@acme.com", emailVerified: true, createdAt: s.now, updatedAt: s.now });
  const as = s.t.withIdentity({ subject: id });
  expect(await as.query(api.domainJoin.listJoinable, {})).toEqual([]);
  await expect(as.mutation(api.domainJoin.joinByDomain, { organizationId: s.orgId })).rejects.toThrow(/invitation/);
  await s.invite(s.orgId, "dev+2@acme.com", "viewer");
  expect(await as.query(api.domainJoin.listJoinable, {})).toMatchObject([{ organizationId: s.orgId }]);
  expect(await as.mutation(api.domainJoin.joinByDomain, { organizationId: s.orgId })).toEqual({ joined: true });
  expect(await s.roleIn(s.orgId, id)).toBe("viewer");
});

test("emails about a project go to a workspace owner while its creator is not in the workspace", async () => {
  const s = await setup();
  await s.companySignIn("dev@acme.com");
  const dev = await s.userId("dev@acme.com");
  const boss = await s.userId("boss@acme.com");
  const made = await s.project(s.orgId, dev);
  const personal = await s.t.run((ctx) => ctx.db.insert("projects", { name: "Own", clerkUserId: dev, ownerId: dev }));
  const recipients = async (projectId: Id<"projects">) => ({
    failure: (await s.t.query(internal.failureEmail.target, { projectId }))?.ownerId,
    aiChecks: (await s.t.query(internal.aiChecks.noticeTarget, { projectId }))?.ownerId,
  });
  const all = (id: string) => ({ failure: id, aiChecks: id });
  expect(await recipients(made)).toEqual(all(dev));

  await s.remove("dev@acme.com");
  expect(await recipients(made)).toEqual(all(boss));
  expect(await recipients(personal)).toEqual(all(dev));

  await s.invite(s.orgId, "dev@acme.com", "member");
  await s.companySignIn("dev@acme.com");
  expect((await recipients(made)).failure).toBe(dev);
});

test("costs and steps close at once for a removed person whose token still names the workspace", async () => {
  const s = await setup();
  await s.companySignIn("dev@acme.com");
  const dev = await s.userId("dev@acme.com");
  const projectId = s.projectId;
  const stats = { projectId, rangeDays: 7, refresh: "normal" as const, dailyCosts: [], modelCosts: [] };
  const run = { projectId, runId: "r1", runStatus: "completed" as const, refresh: "normal" as const, spans: [] };
  const calls = (as: ReturnType<typeof s.holding>) => [
    () => as.mutation(api.analyticsCache.reserveStatsRefresh, { projectId, rangeDays: 7, refresh: "normal" }),
    () => as.mutation(api.analyticsCache.upsertStatsCache, stats),
    () => as.query(api.analyticsCache.getStatsCache, { projectId, rangeDays: 7 }),
    () => as.mutation(api.analyticsCache.reserveRunSpanRefresh, { projectId, runId: "r1", runStatus: "completed", refresh: "normal" }),
    () => as.mutation(api.analyticsCache.upsertRunSpanCache, run),
    () => as.query(api.analyticsCache.getRunSpanCache, { projectId, runId: "r1" }),
  ];
  const old = s.holding(dev, s.orgId, "member");
  for (const call of calls(old)) await expect(call()).resolves.not.toBeNull();
  await s.remove("dev@acme.com");
  for (const call of calls(old)) await expect(call()).rejects.toThrow("Project not found or access denied");
});

test("the setup reminder goes to a workspace owner once the project's creator was removed", async () => {
  const s = await setup();
  await s.invite(s.orgId, "dev@acme.com", "developer");
  await s.companySignIn("dev@acme.com");
  const dev = await s.userId("dev@acme.com");
  const [boss] = await s.t.run((ctx) => ctx.db.query("projects").take(1));
  const quiet = await s.t.run((ctx) => ctx.db.insert("projects", { name: "Quiet", clerkOrgId: s.orgId, clerkUserId: dev, ownerId: dev, planTier: "team", createdAt: s.now - DAY * 1.5 }));
  const goesTo = async () => (await s.t.query(internal.setupNudge.due, { now: s.now })).find((item) => item.projectId === quiet)?.ownerId;
  expect(await goesTo()).toBe(dev);
  await s.remove("dev@acme.com");
  expect(await goesTo()).toBe(boss.ownerId);
});

test("a removed person cannot come back through an invitation written in another spelling", async () => {
  const s = await setup();
  const id = await s.create("user", { name: "Ada", email: "ada.love@gmail.com", emailVerified: true, createdAt: s.now, updatedAt: s.now });
  await s.create("member", { organizationId: s.orgId, userId: id, role: "member", createdAt: s.now });
  const invitation = await s.invite(s.orgId, "adalove@gmail.com", "member");
  await s.t.mutation(internal.endedMemberships.record, { organizationId: s.orgId, userId: id });
  expect(await s.find("invitation", { _id: invitation })).toMatchObject({ status: "canceled" });
});
