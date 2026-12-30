import { convexTest } from "convex-test";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api, components } from "./_generated/api";
import authSchema from "./betterAuth/schema";
import schema from "./schema";
import { base32Decode, totpAt } from "./adminTotp";

const modules = import.meta.glob("./**/*.ts");

beforeEach(() => { vi.stubEnv("SITE_URL", "https://eu.cloud.uncoil.dev"); });
afterEach(() => vi.unstubAllEnvs());

async function setup(email = "admin@uncoil.dev") {
  const t = convexTest(schema, modules);
  t.registerComponent("betterAuth", authSchema, import.meta.glob("./betterAuth/**/*.ts"));
  const now = Date.now();
  const user = (await t.mutation(components.betterAuth.adapter.create, {
    input: { model: "user", data: { name: "Admin", email, emailVerified: true, createdAt: now, updatedAt: now } } as never,
  })) as { _id: string };
  return { t, userId: user._id, admin: t.withIdentity({ subject: user._id, email, sessionId: "session-1" }), otherSession: t.withIdentity({ subject: user._id, email, sessionId: "session-2" }) };
}

const codeFor = (secret: string) => totpAt(base32Decode(secret), Date.now() / 1000);

test("an admin sets up the code once, and a right code opens admin for that sign-in only", async () => {
  const { t, admin, otherSession } = await setup();
  expect(await admin.query(api.adminTwoStep.status, {})).toEqual({ enrolled: false, passedUntil: null });
  const { secret, url } = await admin.action(api.adminTwoStep.startSetup, {});
  expect(url).toContain(`secret=${secret}`);
  const right = await codeFor(secret);
  expect(await admin.action(api.adminTwoStep.verify, { code: right === "000000" ? "111111" : "000000" })).toEqual({ ok: false, reason: "wrong_code" });
  expect(await admin.action(api.adminTwoStep.verify, { code: right })).toEqual({ ok: true });
  const status = await admin.query(api.adminTwoStep.status, {});
  expect(status.enrolled).toBe(true);
  expect(status.passedUntil).toBeGreaterThan(Date.now() + 11 * 3600 * 1000);
  expect((await otherSession.query(api.adminTwoStep.status, {})).passedUntil).toBeNull();
  await expect(admin.action(api.adminTwoStep.startSetup, {})).rejects.toThrow("already set up");
  const log = await t.run((ctx) => ctx.db.query("adminAuditLog").collect());
  expect(log.map((e) => e.action)).toEqual(["admin.twoStep.setup"]);
});

test("five wrong codes lock code entry, even for the right code", async () => {
  const { admin } = await setup();
  const { secret } = await admin.action(api.adminTwoStep.startSetup, {});
  const right = await codeFor(secret);
  const wrong = right === "123456" ? "654321" : "123456";
  for (let i = 0; i < 5; i += 1) await admin.action(api.adminTwoStep.verify, { code: wrong });
  expect(await admin.action(api.adminTwoStep.verify, { code: right })).toEqual({ ok: false, reason: "locked" });
});

test("people who are not admins cannot start setup or check codes", async () => {
  const { t } = await setup();
  const stranger = t.withIdentity({ subject: "x", email: "someone@gmail.com", sessionId: "s" });
  await expect(stranger.action(api.adminTwoStep.startSetup, {})).rejects.toThrow("Admin access required");
  await expect(stranger.action(api.adminTwoStep.verify, { code: "123456" })).rejects.toThrow("Admin access required");
  await expect(stranger.query(api.adminTwoStep.status, {})).rejects.toThrow("Admin access required");
});

test("admin data stays shut until the code is passed in this sign-in", async () => {
  const { admin, otherSession } = await setup();
  await expect(admin.query(api.leads.list, {})).rejects.toThrow("Admin code required");
  expect(await admin.query(api.admin.access, {})).toEqual({ authenticated: true, allowed: true, passed: false });
  const { secret } = await admin.action(api.adminTwoStep.startSetup, {});
  await admin.action(api.adminTwoStep.verify, { code: await codeFor(secret) });
  await expect(admin.query(api.leads.list, {})).resolves.toEqual([]);
  expect((await admin.query(api.admin.access, {})).passed).toBe(true);
  await expect(otherSession.query(api.leads.list, {})).rejects.toThrow("Admin code required");
});

test("passing the code again in the same sign-in keeps admin open", async () => {
  const { admin } = await setup();
  const { secret } = await admin.action(api.adminTwoStep.startSetup, {});
  await admin.action(api.adminTwoStep.verify, { code: await codeFor(secret) });
  await admin.action(api.adminTwoStep.verify, { code: await codeFor(secret) });
  await expect(admin.query(api.leads.list, {})).resolves.toEqual([]);
});

test("an admin code stays set up when the account's address gets its dots back", async () => {
  const { t, userId, admin } = await setup("kristofferbon@gmail.com");
  const { secret } = await admin.action(api.adminTwoStep.startSetup, {});
  await admin.action(api.adminTwoStep.verify, { code: await codeFor(secret) });
  const email = "kristoffer.bon@gmail.com";
  await t.mutation(components.betterAuth.adapter.updateOne, { input: { model: "user", where: [{ field: "_id", value: userId }], update: { email } } } as never);
  const renamed = t.withIdentity({ subject: userId, email, sessionId: "session-3" });
  expect(await renamed.query(api.adminTwoStep.status, {})).toEqual({ enrolled: true, passedUntil: null });
  expect(await renamed.action(api.adminTwoStep.verify, { code: await codeFor(secret) })).toEqual({ ok: true });
  await expect(renamed.query(api.leads.list, {})).resolves.toEqual([]);
});
