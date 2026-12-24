import { convexTest } from "convex-test";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api, components, internal } from "./_generated/api";
import authSchema from "./betterAuth/schema";
import schema from "./schema";
import { verificationValue } from "./samlSso";
import { hashLoginCode } from "../src/lib/login-code-hash";
const modules = import.meta.glob("./**/*.ts");

const CERT = `-----BEGIN CERTIFICATE-----\n${"MIIC".padEnd(120, "A")}\n-----END CERTIFICATE-----`;
const SECRET = "server-secret-for-tests";
const TOKEN_HASH = "a".repeat(64);
beforeEach(() => { process.env.EVALUATION_INTERNAL_SECRET = SECRET; });
afterEach(() => { delete process.env.EVALUATION_INTERNAL_SECRET; vi.unstubAllGlobals(); });

async function setup(planTier: "free" | "pro" | "team" = "team") {
  const t = convexTest(schema, modules);
  t.registerComponent("betterAuth", authSchema, import.meta.glob("./betterAuth/**/*.ts"));
  const now = Date.now();
  const create = async (model: string, data: Record<string, unknown>) =>
    ((await t.mutation(components.betterAuth.adapter.create, { input: { model, data } as never })) as { _id: string })._id;
  const user = async (email: string) => {
    const id = await create("user", { name: email, email, emailVerified: true, createdAt: now, updatedAt: now });
    return { id, as: t.withIdentity({ subject: id, email }) };
  };
  const orgId = await create("organization", { name: "Acme", slug: "acme", createdAt: now });
  const projectId = await t.run((ctx) => ctx.db.insert("projects", { name: "Acme app", clerkOrgId: orgId, planTier }));
  const owner = await user("boss@acme.com");
  await create("member", { organizationId: orgId, userId: owner.id, role: "owner", createdAt: now });
  const settings = { organizationId: orgId, entryPoint: "https://idp.acme.com/sso", idpIssuer: "https://idp.acme.com", certificate: CERT };
  let connectionId: string | null = null;
  const turnOn = async () => {
    if (connectionId) return connectionId;
    await owner.as.mutation(api.samlSso.setSaml, { ...settings, enabled: false });
    await t.mutation(internal.samlSso.markDomainVerified, { organizationId: orgId, domain: "acme.com" });
    await owner.as.mutation(api.samlSso.setSaml, { ...settings, enabled: true });
    return (connectionId = (await t.query(api.samlSso.startForEmail, { serverSecret: SECRET, email: "anyone@acme.com" }))!.connectionId);
  };
  let n = 0;
  const signIn = async (email: string, opts: { sessionUserId?: string; linkTokenHash?: string; nameId?: string } = {}) => {
    const codeHash = `hash-${n++}`;
    await t.mutation(api.samlSso.issueLoginCode, { serverSecret: SECRET, connectionId: (await turnOn()) as never, codeHash, browserHash: "browser", nameId: opts.nameId ?? email, email, name: "Dev" });
    return t.mutation(internal.samlSso.completeLogin, { codeHash, browserHash: "browser", sessionUserId: opts.sessionUserId, linkTokenHash: opts.linkTokenHash });
  };
  const memberRole = async (userId: string) =>
    ((await t.query(components.betterAuth.adapter.findOne, { model: "member", where: [{ field: "userId", value: userId }, { field: "organizationId", value: orgId }] } as never)) as { role: string } | null)?.role;
  return { t, create, user, orgId, projectId, owner, settings, turnOn, signIn, memberRole, now };
}

test("an owner proves the domain, turns company sign-in on, and a new teammate gets an account and a seat", async () => {
  const { t, orgId, owner, settings, signIn, memberRole } = await setup();
  const before = await owner.as.query(api.samlSso.getSaml, { organizationId: orgId });
  expect(before).toMatchObject({ connection: null, domain: "acme.com", planAllows: true, dns: { host: "_uncoil-verification.acme.com", value: await verificationValue(orgId, "acme.com") } });
  await owner.as.mutation(api.samlSso.setSaml, { ...settings, enabled: false });
  await expect(owner.as.mutation(api.samlSso.setSaml, { ...settings, enabled: true })).rejects.toThrow(/DNS record/);

  const result = await signIn("Dev@Acme.com", { nameId: "okta-00u1" });
  const userId = (result as { userId: string }).userId;
  expect(result).toEqual({ userId, organizationId: orgId });
  expect(await memberRole(userId)).toBe("member");
  const shown = (await owner.as.query(api.samlSso.getSaml, { organizationId: orgId }))?.connection;
  expect(shown).not.toHaveProperty("certificate");
  // The owner is shown the relay state that lets sign-ins start from the provider's app dashboard: the live connection's ID.
  expect(shown?.id).toBe((await t.query(api.samlSso.startForEmail, { serverSecret: SECRET, email: "dev@acme.com" }))?.connectionId);
  // The next sign-in finds the same account through the saved link.
  expect(await signIn("dev@acme.com", { nameId: "okta-00u1" })).toEqual({ userId, organizationId: orgId });
  expect(await t.query(api.samlSso.startForEmail, { serverSecret: SECRET, email: "dev@other.com" })).toBeNull();
  await expect(t.query(api.samlSso.startForEmail, { serverSecret: "", email: "dev@acme.com" })).rejects.toThrow();
});

test("the DNS check marks the domain verified and takes it from any other workspace that claimed it", async () => {
  const { t, orgId, owner, settings, create, now } = await setup();
  const otherOrg = await create("organization", { name: "Squatter", slug: "sq", createdAt: now });
  await t.run(async (ctx) => {
    await ctx.db.insert("samlConnections", { organizationId: otherOrg, domain: "acme.com", entryPoint: "https://evil.example/sso", idpIssuer: "evil", certificate: "x", enabled: true, domainVerified: true, updatedBy: "u", updatedAt: now });
  });
  await owner.as.mutation(api.samlSso.setSaml, { ...settings, enabled: false });
  const value = await verificationValue(orgId, "acme.com");
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ Answer: [{ data: '"unrelated"' }, { data: `"${value}"` }] })));
  expect(await owner.as.action(api.samlSso.checkDomain, { organizationId: orgId })).toEqual({ verified: true });
  const rows = await t.run((ctx) => ctx.db.query("samlConnections").collect());
  expect(rows.find((row) => row.organizationId === otherOrg)).toMatchObject({ enabled: false, domainVerified: false });
  expect(rows.find((row) => row.organizationId === orgId)).toMatchObject({ domainVerified: true });
});

test("a code works once, and an address outside the workspace domain is refused", async () => {
  const { t, signIn, turnOn } = await setup();
  await signIn("dev@acme.com");
  expect(await t.mutation(internal.samlSso.completeLogin, { codeHash: "hash-0", browserHash: "browser" })).toEqual({ error: "expired" });
  // A code carried to another browser does not work there.
  await t.mutation(api.samlSso.issueLoginCode, { serverSecret: SECRET, connectionId: (await turnOn()) as never, codeHash: "moved", browserHash: "browser", nameId: "x", email: "dev@acme.com", name: "" });
  expect(await t.mutation(internal.samlSso.completeLogin, { codeHash: "moved", browserHash: "other-browser" })).toEqual({ error: "expired" });
  const connectionId = (await turnOn()) as never;
  await expect(t.mutation(api.samlSso.issueLoginCode, { serverSecret: SECRET, connectionId, codeHash: "x", browserHash: "b", nameId: "a", email: "ceo@other.com", name: "" })).rejects.toThrow(/not covered/);
  await expect(t.mutation(api.samlSso.issueLoginCode, { serverSecret: SECRET, connectionId, codeHash: "x", browserHash: "b", nameId: "a", email: "a@gmail.com@acme.com", name: "" })).rejects.toThrow(/not covered/);
  await expect(t.mutation(api.samlSso.issueLoginCode, { serverSecret: "wrong", connectionId, codeHash: "x", browserHash: "b", nameId: "a", email: "dev@acme.com", name: "" })).rejects.toThrow();
});

test("an account someone made on their own is linked only when they asked for it from that browser while signed in", async () => {
  const { orgId, user, signIn, memberRole, create, now } = await setup();
  const own = await user("cto@acme.com");
  const other = await user("intern@acme.com");
  await create("member", { organizationId: orgId, userId: other.id, role: "member", createdAt: now });
  await create("member", { organizationId: orgId, userId: own.id, role: "member", createdAt: now });
  expect(await signIn("cto@acme.com")).toEqual({ error: "link_needed" });
  // Being signed in is not enough: a link has to be asked for.
  expect(await signIn("cto@acme.com", { sessionUserId: own.id })).toEqual({ error: "link_needed" });
  // A token someone else asked for does not link this account.
  await other.as.mutation(api.samlSso.createLinkIntent, { organizationId: orgId, tokenHash: TOKEN_HASH });
  expect(await signIn("cto@acme.com", { sessionUserId: own.id, linkTokenHash: TOKEN_HASH })).toEqual({ error: "link_needed" });

  await own.as.mutation(api.samlSso.createLinkIntent, { organizationId: orgId, tokenHash: "b".repeat(64) });
  expect(await signIn("cto@acme.com", { sessionUserId: own.id, linkTokenHash: "b".repeat(64) })).toEqual({ userId: own.id, organizationId: orgId });
  expect(await memberRole(own.id)).toBe("member");
  expect(await signIn("cto@acme.com")).toEqual({ userId: own.id, organizationId: orgId });
});

test("Free and Pro cannot turn it on, and it stops working when a workspace leaves Team", async () => {
  const pro = await setup("pro");
  expect((await pro.owner.as.query(api.samlSso.getSaml, { organizationId: pro.orgId }))?.planAllows).toBe(false);
  await expect(pro.owner.as.mutation(api.samlSso.setSaml, { ...pro.settings, enabled: true })).rejects.toThrow(/Team plan/);
  // The owner's own Team plan counts even though none of the workspace's projects is on it.
  await pro.t.run((ctx) => ctx.db.insert("billingAccounts", { ownerId: pro.owner.id, planTier: "team", updatedAt: 0 }));
  expect((await pro.owner.as.query(api.samlSso.getSaml, { organizationId: pro.orgId }))?.planAllows).toBe(true);

  const { t, projectId, turnOn, signIn } = await setup();
  const connectionId = await turnOn();
  // A late payment keeps it for the same 7 days as every other limit.
  const lateBy = (days: number) => t.run((ctx) => ctx.db.patch(projectId, { pastDueSince: days ? Date.now() - days * 86_400_000 : undefined }));
  const works = async () => (await t.query(api.samlSso.connectionForCheck, { serverSecret: SECRET, connectionId: connectionId as never })) !== null;
  await lateBy(6);
  expect(await works()).toBe(true);
  await lateBy(8);
  expect(await works()).toBe(false);
  await lateBy(0);
  expect(await works()).toBe(true);
  await t.run((ctx) => ctx.db.patch(projectId, { planTier: "pro" }));
  expect(await t.query(api.samlSso.connectionForCheck, { serverSecret: SECRET, connectionId: connectionId as never })).toBeNull();
  await expect(signIn("dev@acme.com")).rejects.toThrow(/not covered/);
});

test("only owners can change it, a full workspace takes nobody new, and an invited person uses their invitation's seat", async () => {
  const { orgId, user, create, now, signIn, memberRole, t } = await setup();
  const admin = await user("admin@acme.com");
  await create("member", { organizationId: orgId, userId: admin.id, role: "admin", createdAt: now });
  expect(await admin.as.query(api.samlSso.getSaml, { organizationId: orgId })).toBeNull();
  await expect(admin.as.mutation(api.samlSso.removeSaml, { organizationId: orgId })).rejects.toThrow(/owners/);
  // Seven more members and one open invitation fill the Team plan's ten seats.
  for (let i = 0; i < 7; i++) await create("member", { organizationId: orgId, userId: (await user(`p${i}@acme.com`)).id, role: "member", createdAt: now });
  const inviteId = await create("invitation", { organizationId: orgId, email: "invited@acme.com", role: "member", status: "pending", expiresAt: now + 86_400_000, createdAt: now, inviterId: admin.id });
  expect(await signIn("new@acme.com")).toEqual({ error: "workspace_full" });
  const invited = await signIn("invited@acme.com");
  expect(await memberRole((invited as { userId: string }).userId)).toBe("member");
  const invite = (await t.query(components.betterAuth.adapter.findOne, { model: "invitation", where: [{ field: "_id", value: inviteId }] } as never)) as { status: string };
  expect(invite.status).toBe("accepted");
});

test("the shared cache saves once when asked to, and a taken key is gone", async () => {
  const { t } = await setup();
  const save = (value: string) => t.mutation(api.samlSso.cacheSave, { serverSecret: SECRET, key: "assertion-1", value, expiresAt: Date.now() + 60_000, onlyIfAbsent: true });
  expect(await save("a")).toBe(true);
  expect(await save("b")).toBe(false);
  expect(await t.mutation(api.samlSso.cacheTake, { serverSecret: SECRET, key: "assertion-1", remove: true })).toBe("a");
  expect(await t.mutation(api.samlSso.cacheTake, { serverSecret: SECRET, key: "assertion-1", remove: false })).toBeNull();
  await expect(t.mutation(api.samlSso.cacheTake, { serverSecret: "wrong", key: "x", remove: false })).rejects.toThrow();
});

test("the last step opens a session in the workspace once per code, and a link token without its signed-in owner links nothing", async () => {
  process.env.BETTER_AUTH_SECRET = "test-secret-".padEnd(40, "x");
  const { t, orgId, user, turnOn } = await setup();
  await user("cto@acme.com");
  const connectionId = (await turnOn()) as never;
  const issue = async (code: string, email: string) =>
    t.mutation(api.samlSso.issueLoginCode, { serverSecret: SECRET, connectionId, codeHash: await hashLoginCode(code), browserHash: await hashLoginCode("b".repeat(43)), nameId: email, email, name: "Dev" });
  const finish = (code: string, cookie = "") =>
    t.fetch(`/api/auth/saml/finish?code=${code}`, { headers: { host: "eu.cloud.uncoil.dev", cookie: `uncoil_saml_browser=${"b".repeat(43)}; ${cookie}` } });

  const code = "c".repeat(43);
  await issue(code, "dev@acme.com");
  const first = await finish(code);
  expect([first.status, first.headers.get("location")]).toEqual([302, "/dashboard"]);
  expect(first.headers.get("set-cookie")).toMatch(/session_token=/);
  const sessions = await t.query(components.betterAuth.adapter.findMany, { model: "session", where: [], paginationOpts: { cursor: null, numItems: 10 } } as never) as { page: { activeOrganizationId?: string }[] };
  expect(sessions.page.map((session) => session.activeOrganizationId)).toEqual([orgId]);
  expect((await finish(code)).headers.get("location")).toBe("/sign-in?sso=expired");

  const linkCode = "d".repeat(43);
  await issue(linkCode, "cto@acme.com");
  expect((await finish(linkCode, `uncoil_saml_link=${"t".repeat(40)}`)).headers.get("location")).toBe("/sign-in?sso=link_needed");
  delete process.env.BETTER_AUTH_SECRET;
});

test.each(["viewer", "annotator", "member", "admin", "owner"])("a person invited as %s keeps that role through company sign-in, now and on later sign-ins", async (role) => {
  const { t, orgId, owner, user, create, now, signIn, memberRole } = await setup();
  // Eight more members and this invitation fill the Team plan's ten seats.
  for (let i = 0; i < 8; i++) await create("member", { organizationId: orgId, userId: (await user(`p${i}@acme.com`)).id, role: "member", createdAt: now });
  const invite = { organizationId: orgId, email: "invited@acme.com", role, status: "pending", expiresAt: now + 86_400_000, createdAt: now, inviterId: owner.id };
  const inviteId = await create("invitation", invite);
  const { userId } = (await signIn("Invited@acme.com", { nameId: "okta-1" })) as { userId: string };
  expect(await memberRole(userId)).toBe(role);
  expect(((await t.query(components.betterAuth.adapter.findOne, { model: "invitation", where: [{ field: "_id", value: inviteId }] } as never)) as { status: string }).status).toBe("accepted");
  expect(await signIn("new@acme.com")).toEqual({ error: "workspace_full" });
  // Someone already in the workspace keeps their role, even with a newer invitation waiting.
  await create("invitation", { ...invite, role: role === "admin" ? "viewer" : "admin" });
  expect(await signIn("invited@acme.com", { nameId: "okta-1" })).toEqual({ userId, organizationId: orgId });
  expect(await memberRole(userId)).toBe(role);
});

test("a person with their own account who links company sign-in keeps the role they have", async () => {
  const { orgId, owner, user, create, now, signIn, memberRole } = await setup();
  const viewer = await user("viewer@acme.com");
  await create("member", { organizationId: orgId, userId: viewer.id, role: "viewer", createdAt: now });
  await create("invitation", { organizationId: orgId, email: "viewer@acme.com", role: "admin", status: "pending", expiresAt: now + 86_400_000, createdAt: now, inviterId: owner.id });
  await viewer.as.mutation(api.samlSso.createLinkIntent, { organizationId: orgId, tokenHash: TOKEN_HASH });
  expect(await signIn("viewer@acme.com", { sessionUserId: viewer.id, linkTokenHash: TOKEN_HASH })).toEqual({ userId: viewer.id, organizationId: orgId });
  expect(await memberRole(viewer.id)).toBe("viewer");
});

test("an expired, cancelled, declined, other-workspace or other-address invitation gives no role through company sign-in", async () => {
  const { orgId, owner, create, now, signIn, memberRole } = await setup();
  const otherOrg = await create("organization", { name: "Other", slug: "other", createdAt: now });
  const invite = { organizationId: orgId, email: "dev@acme.com", role: "admin", status: "pending", expiresAt: now + 86_400_000, createdAt: now, inviterId: owner.id };
  for (const change of [{ expiresAt: now - 1 }, { status: "canceled" }, { status: "rejected" }, { organizationId: otherOrg }, { email: "someone@acme.com" }]) {
    await create("invitation", { ...invite, ...change });
  }
  const { userId } = (await signIn("dev@acme.com")) as { userId: string };
  expect(await memberRole(userId)).toBe("member");
});
