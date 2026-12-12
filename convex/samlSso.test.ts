import { convexTest } from "convex-test";
import { afterEach, beforeEach, expect, test } from "vitest";
import { api, components, internal } from "./_generated/api";
import authSchema from "./betterAuth/schema";
import schema from "./schema";
const modules = import.meta.glob("./**/*.ts");

const CERT = `-----BEGIN CERTIFICATE-----\n${"MIIC".padEnd(120, "A")}\n-----END CERTIFICATE-----`;
const SECRET = "server-secret-for-tests";
beforeEach(() => { process.env.EVALUATION_INTERNAL_SECRET = SECRET; });
afterEach(() => { delete process.env.EVALUATION_INTERNAL_SECRET; });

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
  await t.run((ctx) => ctx.db.insert("projects", { name: "Acme app", clerkOrgId: orgId, planTier }));
  const admin = await user("boss@acme.com");
  await create("member", { organizationId: orgId, userId: admin.id, role: "owner", createdAt: now });
  const turnOn = async () => {
    await admin.as.mutation(api.samlSso.setSaml, { organizationId: orgId, entryPoint: "https://idp.acme.com/sso", idpIssuer: "https://idp.acme.com", certificate: CERT, enabled: true });
    return (await t.query(api.samlSso.startForEmail, { email: "anyone@acme.com" }))!.connectionId;
  };
  let n = 0;
  const signIn = async (email: string, sessionUserId?: string, nameId = email) => {
    const codeHash = `hash-${n++}`;
    await t.mutation(api.samlSso.issueLoginCode, { serverSecret: SECRET, connectionId: await turnOnOnce(), codeHash, nameId, email, name: "Dev" });
    return t.mutation(internal.samlSso.completeLogin, { codeHash, sessionUserId });
  };
  let connection: Awaited<ReturnType<typeof turnOn>> | null = null;
  const turnOnOnce = async () => (connection ??= await turnOn());
  const memberRole = async (userId: string) =>
    ((await t.query(components.betterAuth.adapter.findOne, { model: "member", where: [{ field: "userId", value: userId }, { field: "organizationId", value: orgId }] } as never)) as { role: string } | null)?.role;
  return { t, create, user, orgId, admin, turnOnOnce, signIn, memberRole, now };
}

test("an owner sets up company sign-in for their own domain, and a new teammate gets an account and a seat", async () => {
  const { t, orgId, admin, signIn, memberRole } = await setup();
  expect(await admin.as.query(api.samlSso.getSaml, { organizationId: orgId })).toEqual({ connection: null, domain: "acme.com", planAllows: true, reason: null });
  const result = await signIn("Dev@Acme.com", undefined, "okta-00u1");
  expect(result).toMatchObject({ organizationId: orgId });
  const userId = (result as { userId: string }).userId;
  expect(await memberRole(userId)).toBe("member");
  // The certificate is never read back to the browser.
  expect((await admin.as.query(api.samlSso.getSaml, { organizationId: orgId }))?.connection).not.toHaveProperty("certificate");
  // The next sign-in finds the same account through the saved link.
  expect(await signIn("dev@acme.com", undefined, "okta-00u1")).toEqual({ userId, organizationId: orgId });
  expect(await t.query(api.samlSso.startForEmail, { email: "dev@other.com" })).toBeNull();
});

test("a code works once, and an address outside the workspace domain is refused", async () => {
  const { t, signIn, turnOnOnce } = await setup();
  await signIn("dev@acme.com");
  expect(await t.mutation(internal.samlSso.completeLogin, { codeHash: "hash-0" })).toEqual({ error: "expired" });
  await expect(t.mutation(api.samlSso.issueLoginCode, { serverSecret: SECRET, connectionId: await turnOnOnce(), codeHash: "x", nameId: "a", email: "ceo@other.com", name: "" })).rejects.toThrow(/not covered/);
  await expect(t.mutation(api.samlSso.issueLoginCode, { serverSecret: "wrong", connectionId: await turnOnOnce(), codeHash: "x", nameId: "a", email: "dev@acme.com", name: "" })).rejects.toThrow();
});

test("an account someone made on their own is only linked while they are signed in to it", async () => {
  const { orgId, user, signIn, memberRole } = await setup();
  const own = await user("cto@acme.com");
  expect(await signIn("cto@acme.com")).toEqual({ error: "link_needed" });
  expect(await signIn("cto@acme.com", own.id)).toEqual({ userId: own.id, organizationId: orgId });
  expect(await memberRole(own.id)).toBe("member");
  expect(await signIn("cto@acme.com")).toEqual({ userId: own.id, organizationId: orgId });
});

test("Free and Pro workspaces cannot turn it on", async () => {
  const { orgId, admin } = await setup("pro");
  expect((await admin.as.query(api.samlSso.getSaml, { organizationId: orgId }))?.planAllows).toBe(false);
  await expect(admin.as.mutation(api.samlSso.setSaml, { organizationId: orgId, entryPoint: "https://idp.acme.com/sso", idpIssuer: "x", certificate: CERT, enabled: true })).rejects.toThrow(/Team plan/);
});

test("only owners and admins can change it, and a full workspace takes nobody new", async () => {
  const { orgId, user, create, now, signIn } = await setup();
  const dev = await user("dev2@acme.com");
  await create("member", { organizationId: orgId, userId: dev.id, role: "member", createdAt: now });
  expect(await dev.as.query(api.samlSso.getSaml, { organizationId: orgId })).toBeNull();
  await expect(dev.as.mutation(api.samlSso.removeSaml, { organizationId: orgId })).rejects.toThrow(/owners and admins/);
  // Fill the Team plan's ten seats.
  for (let i = 0; i < 8; i++) await create("member", { organizationId: orgId, userId: (await user(`p${i}@acme.com`)).id, role: "member", createdAt: now });
  expect(await signIn("new@acme.com")).toEqual({ error: "workspace_full" });
});
