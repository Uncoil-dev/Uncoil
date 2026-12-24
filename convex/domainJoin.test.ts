import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { api, components } from "./_generated/api";
import authSchema from "./betterAuth/schema";
import schema from "./schema";
const modules = import.meta.glob("./**/*.ts");

async function setup(planTier: "free" | "pro" = "pro") {
  const t = convexTest(schema, modules);
  t.registerComponent("betterAuth", authSchema, import.meta.glob("./betterAuth/**/*.ts"));
  const create = async (model: string, data: Record<string, unknown>) =>
    ((await t.mutation(components.betterAuth.adapter.create, { input: { model, data } as never })) as { _id: string })._id;
  const now = Date.now();
  const user = async (email: string, emailVerified = true) => {
    const id = await create("user", { name: email, email, emailVerified, createdAt: now, updatedAt: now });
    return { id, as: t.withIdentity({ subject: id, email }) };
  };
  const orgId = await create("organization", { name: "Acme", slug: "acme", createdAt: now });
  await t.run((ctx) => ctx.db.insert("projects", { name: "Acme app", clerkOrgId: orgId, planTier }));
  const admin = await user("boss@acme.com");
  await create("member", { organizationId: orgId, userId: admin.id, role: "owner", createdAt: now });
  const members = () =>
    t.query(components.betterAuth.adapter.findMany, {
      model: "member", where: [{ field: "organizationId", value: orgId }], paginationOpts: { cursor: null, numItems: 50 },
    } as never) as Promise<{ page: { userId: string; role: string }[] }>;
  return { t, create, user, orgId, admin, members, now };
}

test("an owner opens joining for their own confirmed company domain, and a teammate joins as a member", async () => {
  const { orgId, admin, user, members } = await setup();
  expect(await admin.as.query(api.domainJoin.getDomainJoin, { organizationId: orgId })).toEqual({ enabledDomain: null, domain: "acme.com", reason: null });
  await admin.as.mutation(api.domainJoin.setDomainJoin, { organizationId: orgId, enabled: true });
  expect((await admin.as.query(api.domainJoin.getDomainJoin, { organizationId: orgId }))?.enabledDomain).toBe("acme.com");

  const teammate = await user("dev@acme.com");
  expect(await teammate.as.query(api.domainJoin.listJoinable, {})).toEqual([{ organizationId: orgId, name: "Acme", full: false }]);
  expect(await teammate.as.mutation(api.domainJoin.joinByDomain, { organizationId: orgId })).toEqual({ joined: true });
  expect((await members()).page.find((m) => m.userId === teammate.id)?.role).toBe("member");
  // Once in, the offer is gone and joining again adds nothing.
  expect(await teammate.as.query(api.domainJoin.listJoinable, {})).toEqual([]);
  expect(await teammate.as.mutation(api.domainJoin.joinByDomain, { organizationId: orgId })).toEqual({ joined: false });
  expect((await members()).page).toHaveLength(2);
});

test("joining is off by default and only owners and admins can change it", async () => {
  const { orgId, user, create, now } = await setup();
  const teammate = await user("dev@acme.com");
  expect(await teammate.as.query(api.domainJoin.listJoinable, {})).toEqual([]);
  await expect(teammate.as.mutation(api.domainJoin.joinByDomain, { organizationId: orgId })).rejects.toThrow();

  await create("member", { organizationId: orgId, userId: teammate.id, role: "member", createdAt: now });
  expect(await teammate.as.query(api.domainJoin.getDomainJoin, { organizationId: orgId })).toBeNull();
  await expect(teammate.as.mutation(api.domainJoin.setDomainJoin, { organizationId: orgId, enabled: true })).rejects.toThrow();
});

test("public email providers and unconfirmed emails can neither open joining nor join", async () => {
  const { t, orgId, user, create, admin, now } = await setup();
  const gmailOwner = await user("founder@gmail.com");
  await create("member", { organizationId: orgId, userId: gmailOwner.id, role: "admin", createdAt: now });
  expect((await gmailOwner.as.query(api.domainJoin.getDomainJoin, { organizationId: orgId }))?.reason).toMatch(/gmail\.com is a public email provider/);
  await expect(gmailOwner.as.mutation(api.domainJoin.setDomainJoin, { organizationId: orgId, enabled: true })).rejects.toThrow();

  await admin.as.mutation(api.domainJoin.setDomainJoin, { organizationId: orgId, enabled: true });
  const unconfirmed = await user("new@acme.com", false);
  const otherCompany = await user("dev@acme.co");
  for (const person of [unconfirmed, otherCompany, gmailOwner]) {
    expect(await person.as.query(api.domainJoin.listJoinable, {})).toEqual([]);
  }
  await expect(unconfirmed.as.mutation(api.domainJoin.joinByDomain, { organizationId: orgId })).rejects.toThrow();
  await expect(otherCompany.as.mutation(api.domainJoin.joinByDomain, { organizationId: orgId })).rejects.toThrow();
  // A token that claims an acme email but belongs to another account gets that account's own email, not the claim.
  const impostor = t.withIdentity({ subject: otherCompany.id, email: "boss@acme.com" });
  expect(await impostor.query(api.domainJoin.listJoinable, {})).toEqual([]);
  await expect(impostor.mutation(api.domainJoin.joinByDomain, { organizationId: orgId })).rejects.toThrow();
});

test("a full workspace shows as full and refuses to take another member", async () => {
  const { orgId, admin, user, members, create, now } = await setup("free");
  await admin.as.mutation(api.domainJoin.setDomainJoin, { organizationId: orgId, enabled: true });
  // Free allows two people: the owner plus one open invitation fill it.
  await create("invitation", { organizationId: orgId, email: "x@acme.com", role: "member", status: "pending", expiresAt: now + 60_000, createdAt: now, inviterId: admin.id });
  const teammate = await user("dev@acme.com");
  expect(await teammate.as.query(api.domainJoin.listJoinable, {})).toEqual([{ organizationId: orgId, name: "Acme", full: true }]);
  await expect(teammate.as.mutation(api.domainJoin.joinByDomain, { organizationId: orgId })).rejects.toThrow(/no free seats/);
  expect((await members()).page).toHaveLength(1);
});

test("turning joining off removes the offer", async () => {
  const { orgId, admin, user } = await setup();
  await admin.as.mutation(api.domainJoin.setDomainJoin, { organizationId: orgId, enabled: true });
  await admin.as.mutation(api.domainJoin.setDomainJoin, { organizationId: orgId, enabled: false });
  const teammate = await user("dev@acme.com");
  expect(await teammate.as.query(api.domainJoin.listJoinable, {})).toEqual([]);
  await expect(teammate.as.mutation(api.domainJoin.joinByDomain, { organizationId: orgId })).rejects.toThrow();
});

test("a teammate whose own invitation fills the last seat can still join, and the invitation is used up", async () => {
  const { t, orgId, admin, user, create, members, now } = await setup("free");
  await admin.as.mutation(api.domainJoin.setDomainJoin, { organizationId: orgId, enabled: true });
  await create("invitation", { organizationId: orgId, email: "dev@acme.com", role: "member", status: "pending", expiresAt: now + 60_000, createdAt: now, inviterId: admin.id });
  const teammate = await user("dev@acme.com");
  expect(await teammate.as.query(api.domainJoin.listJoinable, {})).toEqual([{ organizationId: orgId, name: "Acme", full: false }]);
  expect(await teammate.as.mutation(api.domainJoin.joinByDomain, { organizationId: orgId })).toEqual({ joined: true });
  expect((await members()).page).toHaveLength(2);
  const invite = await t.query(components.betterAuth.adapter.findOne, { model: "invitation", where: [{ field: "email", value: "dev@acme.com" }] } as never) as { status: string };
  expect(invite.status).toBe("accepted");
});

test("joining closes when the admin who opened it is no longer an admin", async () => {
  const { t, orgId, admin, user } = await setup();
  await admin.as.mutation(api.domainJoin.setDomainJoin, { organizationId: orgId, enabled: true });
  await t.mutation(components.betterAuth.adapter.updateOne, {
    input: { model: "member", where: [{ field: "userId", value: admin.id }], update: { role: "member" } } as never,
  });
  const teammate = await user("dev@acme.com");
  expect(await teammate.as.query(api.domainJoin.listJoinable, {})).toEqual([]);
  await expect(teammate.as.mutation(api.domainJoin.joinByDomain, { organizationId: orgId })).rejects.toThrow();
});

const DAY = 86_400_000;

test.each(["viewer", "annotator", "member", "admin", "owner"])("a teammate invited as %s keeps that role when they join by domain", async (role) => {
  const { t, orgId, admin, user, create, members, now } = await setup("free");
  await admin.as.mutation(api.domainJoin.setDomainJoin, { organizationId: orgId, enabled: true });
  const inviteId = await create("invitation", { organizationId: orgId, email: "dev@acme.com", role, status: "pending", expiresAt: now + DAY, createdAt: now, inviterId: admin.id });
  const teammate = await user("dev@acme.com");
  await teammate.as.mutation(api.domainJoin.joinByDomain, { organizationId: orgId });
  // One row for them, so the invitation and the membership take a single seat of Free's two.
  expect((await members()).page.filter((m) => m.userId === teammate.id).map((m) => m.role)).toEqual([role]);
  const invite = (await t.query(components.betterAuth.adapter.findOne, { model: "invitation", where: [{ field: "_id", value: inviteId }] } as never)) as { status: string };
  expect(invite.status).toBe("accepted");
  // Joining again changes nothing, even with a newer invitation waiting.
  await create("invitation", { organizationId: orgId, email: "dev@acme.com", role: role === "admin" ? "viewer" : "admin", status: "pending", expiresAt: now + DAY, createdAt: now, inviterId: admin.id });
  expect(await teammate.as.mutation(api.domainJoin.joinByDomain, { organizationId: orgId })).toEqual({ joined: false });
  expect((await members()).page.filter((m) => m.userId === teammate.id).map((m) => m.role)).toEqual([role]);
});

test("an expired, cancelled, declined, other-workspace or other-address invitation gives a domain joiner no role", async () => {
  const { orgId, admin, user, create, members, now } = await setup();
  await admin.as.mutation(api.domainJoin.setDomainJoin, { organizationId: orgId, enabled: true });
  const otherOrg = await create("organization", { name: "Other", slug: "other", createdAt: now });
  const invite = { organizationId: orgId, email: "dev@acme.com", role: "admin", status: "pending", expiresAt: now + DAY, createdAt: now, inviterId: admin.id };
  for (const change of [{ expiresAt: now - 1 }, { status: "canceled" }, { status: "rejected" }, { organizationId: otherOrg }, { email: "someone@acme.com" }]) {
    await create("invitation", { ...invite, ...change });
  }
  const teammate = await user("dev@acme.com");
  await teammate.as.mutation(api.domainJoin.joinByDomain, { organizationId: orgId });
  expect((await members()).page.find((m) => m.userId === teammate.id)?.role).toBe("member");
});

test("with several open invitations the newest one sets the role, and all of them are used up", async () => {
  const { t, orgId, admin, user, create, members, now } = await setup();
  await admin.as.mutation(api.domainJoin.setDomainJoin, { organizationId: orgId, enabled: true });
  for (const [role, createdAt] of [["admin", now - 2000], ["viewer", now], ["member", now - 1000]] as const) {
    await create("invitation", { organizationId: orgId, email: "dev@acme.com", role, status: "pending", expiresAt: now + DAY, createdAt, inviterId: admin.id });
  }
  const teammate = await user("dev@acme.com");
  await teammate.as.mutation(api.domainJoin.joinByDomain, { organizationId: orgId });
  expect((await members()).page.find((m) => m.userId === teammate.id)?.role).toBe("viewer");
  const invites = (await t.query(components.betterAuth.adapter.findMany, { model: "invitation", where: [], paginationOpts: { cursor: null, numItems: 10 } } as never)) as { page: { status: string }[] };
  expect(invites.page.map((invite) => invite.status)).toEqual(["accepted", "accepted", "accepted"]);
});
