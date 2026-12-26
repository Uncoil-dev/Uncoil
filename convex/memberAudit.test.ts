import { convexTest } from "convex-test";
import { afterEach, beforeEach, expect, test } from "vitest";
import { api, components, internal } from "./_generated/api";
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

/** A workspace with an owner and two projects, beside another workspace's project. People act through the real auth endpoints. */
async function setup() {
  const t = convexTest(schema, modules);
  t.registerComponent("betterAuth", authSchema, import.meta.glob("./betterAuth/**/*.ts"));
  const now = Date.now();
  const create = async (model: string, data: Record<string, unknown>) =>
    ((await t.mutation(components.betterAuth.adapter.create, { input: { model, data } as never })) as { _id: string })._id;
  const orgId = await create("organization", { name: "Acme", slug: "acme", createdAt: now });
  const user = (email: string) => create("user", { name: email, email, emailVerified: true, createdAt: now, updatedAt: now });
  const member = (userId: string, role: string) => create("member", { organizationId: orgId, userId, role, createdAt: now });
  const bossId = await user("boss@acme.com");
  await member(bossId, "owner");
  const project = (name: string, clerkOrgId: string) =>
    t.run((ctx) => ctx.db.insert("projects", { name, clerkOrgId, clerkUserId: bossId, ownerId: bossId, planTier: "team" }));
  const projects = [await project("App", orgId), await project("Bot", orgId)];
  const elsewhere = await project("Other", "another-workspace");
  const connectionId = await t.run((ctx) => ctx.db.insert("samlConnections", {
    organizationId: orgId, domain: "acme.com", entryPoint: "https://idp.acme.com/sso", idpIssuer: "https://idp.acme.com", certificate: "x", enabled: true, domainVerified: true, updatedBy: bossId, updatedAt: now,
  }));

  let n = 0;
  /** Company sign-in, through the real finish endpoint. Returns the session cookie. */
  const signIn = async (email: string) => {
    const code = `code-${n++}-`.padEnd(43, "c");
    const browserHash = await hashLoginCode("b".repeat(43));
    await t.mutation(api.samlSso.issueLoginCode, { serverSecret: SECRET, connectionId, codeHash: await hashLoginCode(code), browserHash, nameId: email, email, name: "Dev" });
    const response = await t.fetch(`/api/auth/saml/finish?code=${code}`, { headers: { host: "eu.cloud.uncoil.dev", cookie: `uncoil_saml_browser=${"b".repeat(43)}` } });
    return /([^\s,;]*session_token=[^;]+)/.exec(response.headers.get("set-cookie") ?? "")?.[1] ?? "";
  };
  const invite = (email: string, role: string) =>
    create("invitation", { organizationId: orgId, email, role, status: "pending", expiresAt: now + DAY, createdAt: now, inviterId: bossId });
  /** An admin who came in by company sign-in, with their cookie. Their own joining is cleared from the log. */
  const admin = async () => {
    await invite("admin@acme.com", "admin");
    const cookie = await signIn("admin@acme.com");
    await t.run(async (ctx) => { for (const row of await ctx.db.query("auditLogs").collect()) await ctx.db.delete(row._id); });
    return cookie;
  };
  const post = async (path: string, cookie: string, body: object) =>
    (await t.fetch(`/api/auth/organization/${path}`, { method: "POST", headers: { host: "eu.cloud.uncoil.dev", origin: "https://eu.cloud.uncoil.dev", "content-type": "application/json", cookie }, body: JSON.stringify(body) })).status;
  const log = async () => (await t.run((ctx) => ctx.db.query("auditLogs").collect())).map(({ projectId, actorId, actorEmail, action, summary }) => ({ projectId, actorId, actorEmail, action, summary }));
  /** The same entry in both projects of the workspace, and none in the other workspace. */
  const inBoth = (entry: object) => projects.map((projectId) => ({ projectId, ...entry }));
  const idOf = async (email: string) => ((await t.query(components.betterAuth.adapter.findOne, { model: "user", where: [{ field: "email", value: email }] })) as { _id: string })._id;
  return { t, orgId, bossId, user, member, invite, signIn, admin, post, log, inBoth, idOf, elsewhere };
}

test("accepting an invitation records who joined, as what and who invited them", async () => {
  const s = await setup();
  // Signed in, but out of the workspace, when the invitation comes.
  const cookie = await s.signIn("dev@acme.com");
  const dev = await s.idOf("dev@acme.com");
  await s.post("leave", cookie, { organizationId: s.orgId });
  await s.t.run(async (ctx) => { for (const row of await ctx.db.query("auditLogs").collect()) await ctx.db.delete(row._id); });
  const invitationId = await s.invite("dev@acme.com", "viewer");
  expect(await s.post("accept-invitation", cookie, { invitationId })).toBe(200);
  expect(await s.log()).toEqual(s.inBoth({ actorId: dev, actorEmail: "dev@acme.com", action: "member.added", summary: "dev@acme.com joined the workspace as Viewer, invited by boss@acme.com" }));
});

test("joining by company sign-in is recorded, with or without an invitation", async () => {
  const s = await setup();
  await s.signIn("dev@acme.com");
  expect(await s.log()).toEqual(s.inBoth({ actorId: await s.idOf("dev@acme.com"), actorEmail: "dev@acme.com", action: "member.added", summary: "dev@acme.com joined the workspace as Developer" }));
  await s.invite("ann@acme.com", "annotator");
  await s.signIn("ann@acme.com");
  expect((await s.log()).slice(2).map((row) => row.summary)).toEqual(Array(2).fill("ann@acme.com joined the workspace as Annotator, invited by boss@acme.com"));
});

test("the inviter is found however many invitations other workspaces have", async () => {
  const s = await setup();
  for (let i = 0; i < 230; i++) await s.t.mutation(components.betterAuth.adapter.create, { input: { model: "invitation", data: { organizationId: "another-workspace", email: `p${i}@other.com`, role: "member", status: "accepted", expiresAt: 1, createdAt: 1, inviterId: "x" } } } as never);
  await s.invite("ann@acme.com", "annotator");
  await s.signIn("ann@acme.com");
  expect((await s.log())[0].summary).toBe("ann@acme.com joined the workspace as Annotator, invited by boss@acme.com");
});

test("removing someone records who removed them", async () => {
  const s = await setup();
  await s.member(await s.user("dev@acme.com"), "member");
  const cookie = await s.admin();
  expect(await s.post("remove-member", cookie, { memberIdOrEmail: "dev@acme.com", organizationId: s.orgId })).toBe(200);
  expect(await s.log()).toEqual(s.inBoth({ actorId: await s.idOf("admin@acme.com"), actorEmail: "admin@acme.com", action: "member.removed", summary: "dev@acme.com (Developer) was removed from the workspace" }));
});

test("leaving records that the person left on their own", async () => {
  const s = await setup();
  const cookie = await s.admin();
  expect(await s.post("leave", cookie, { organizationId: s.orgId })).toBe(200);
  expect(await s.log()).toEqual(s.inBoth({ actorId: await s.idOf("admin@acme.com"), actorEmail: "admin@acme.com", action: "member.removed", summary: "admin@acme.com (Admin) left the workspace" }));
});

test("a role change records the old and new role, and saving the same role records nothing", async () => {
  const s = await setup();
  const memberId = await s.member(await s.user("dev@acme.com"), "member");
  const cookie = await s.admin();
  const change = (role: string) => s.post("update-member-role", cookie, { memberId, role, organizationId: s.orgId });
  expect(await change("viewer")).toBe(200);
  expect(await change("viewer")).toBe(200);
  expect(await s.log()).toEqual(s.inBoth({ actorId: await s.idOf("admin@acme.com"), actorEmail: "admin@acme.com", action: "member.role_changed", summary: "dev@acme.com changed from Developer to Viewer" }));
});

test("an entry without a name does not get the name of someone who saves the same role later", async () => {
  const s = await setup();
  const devId = await s.user("dev@acme.com");
  const memberId = await s.member(devId, "viewer");
  const cookie = await s.admin();
  await s.t.mutation(internal.memberAudit.record, { change: "role_changed", memberId, organizationId: s.orgId, userId: devId, role: "viewer", previousRole: "member" });
  const before = await s.log();
  expect(before.map((row) => row.actorId)).toEqual(["unknown", "unknown"]);
  await new Promise((resolve) => setTimeout(resolve, 5));
  expect(await s.post("update-member-role", cookie, { memberId, role: "viewer", organizationId: s.orgId })).toBe(200);
  expect(await s.log()).toEqual(before);
});

test("a refused removal or role change records nothing and names nobody", async () => {
  const s = await setup();
  const memberId = await s.member(await s.user("dev@acme.com"), "member");
  const other = await s.member(await s.user("other@acme.com"), "viewer");
  await s.admin();
  await s.invite("watcher@acme.com", "viewer");
  const viewer = await s.signIn("watcher@acme.com");
  const before = await s.log();
  expect(await s.post("remove-member", viewer, { memberIdOrEmail: "dev@acme.com", organizationId: s.orgId })).toBe(401);
  expect(await s.post("update-member-role", viewer, { memberId, role: "admin", organizationId: s.orgId })).toBe(403);
  expect(await s.log()).toEqual(before);

  // A change made outside the app keeps an entry without a name, and a refused request does not get its name on it.
  await s.t.mutation(components.betterAuth.adapter.deleteOne, { input: { model: "member", where: [{ field: "_id", value: other }] }, onDeleteHandle: await s.t.run(async () => (await import("convex/server")).createFunctionHandle(internal.memberAudit.onDelete)) } as never);
  expect(await s.post("remove-member", viewer, { memberIdOrEmail: other, organizationId: s.orgId })).toBe(400);
  expect((await s.log()).slice(before.length)).toEqual(s.inBoth({ actorId: "unknown", actorEmail: undefined, action: "member.removed", summary: "other@acme.com (Viewer) is no longer in the workspace" }));
});
