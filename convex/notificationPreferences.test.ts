/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, expect, test, vi } from "vitest";
import { api, components, internal } from "./_generated/api";
import authSchema from "./betterAuth/schema";
import schema from "./schema";
const modules = import.meta.glob("./**/*.ts");

const issuer = "https://example.convex.site";

afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); vi.useRealTimers(); });

test("the server reads a user's saved preferences by user id", async () => {
  vi.stubEnv("CONVEX_SITE_URL", "https://example.convex.site");
  const t = convexTest(schema, modules);
  await t.run((ctx) => ctx.db.insert("notificationPreferences", { userKey: "https://example.convex.site|user-1", operational: false, product: true, updatedAt: 1 }));
  expect(await t.query(internal.notificationPreferences.forUser, { userId: "user-1" })).toEqual({ operational: false, product: true });
});

test("a user who never saved preferences gets the defaults", async () => {
  vi.stubEnv("CONVEX_SITE_URL", "https://example.convex.site");
  const t = convexTest(schema, modules);
  expect(await t.query(internal.notificationPreferences.forUser, { userId: "user-2" })).toEqual({ operational: true, product: false });
});

test("get is null when signed out or nothing is saved", async () => {
  const t = convexTest(schema, modules);
  const ada = t.withIdentity({ subject: "ada", issuer });
  expect(await t.query(api.notificationPreferences.get, {})).toBeNull();
  expect(await ada.query(api.notificationPreferences.get, {})).toBeNull();
});

test("set stores both choices and later saves update the same row", async () => {
  const t = convexTest(schema, modules);
  const ada = t.withIdentity({ subject: "ada", issuer });
  await ada.mutation(api.notificationPreferences.set, { operational: true, product: false });
  expect(await ada.query(api.notificationPreferences.get, {})).toMatchObject({
    operational: true,
    product: false,
  });
  await ada.mutation(api.notificationPreferences.set, { operational: false, product: true });
  expect(await ada.query(api.notificationPreferences.get, {})).toMatchObject({
    operational: false,
    product: true,
  });
  const rows = await t.run((ctx) => ctx.db.query("notificationPreferences").collect());
  expect(rows).toHaveLength(1);
});

test("preferences are per person and saving requires sign-in", async () => {
  const t = convexTest(schema, modules);
  const ada = t.withIdentity({ subject: "ada", issuer });
  const grace = t.withIdentity({ subject: "grace", issuer });
  await ada.mutation(api.notificationPreferences.set, { operational: false, product: true });
  expect(await grace.query(api.notificationPreferences.get, {})).toBeNull();
  await grace.mutation(api.notificationPreferences.set, { operational: true, product: false });
  expect(await ada.query(api.notificationPreferences.get, {})).toMatchObject({
    operational: false,
    product: true,
  });
  await expect(
    t.mutation(api.notificationPreferences.set, { operational: true, product: true }),
  ).rejects.toThrow("Authentication required");
});

async function withAccount(emailVerified = true) {
  vi.useFakeTimers();
  vi.stubEnv("CONVEX_SITE_URL", issuer);
  vi.stubEnv("RESEND_API_KEY", "re_test");
  vi.stubEnv("NEWSLETTER_SEGMENT_ID", "seg1");
  vi.stubEnv("UNCOIL_API_KEY_HASH_SECRET", "test-secret");
  const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 200 }));
  const t = convexTest(schema, modules);
  t.registerComponent("betterAuth", authSchema, import.meta.glob("./betterAuth/**/*.ts"));
  const now = Date.now();
  const { _id: userId } = (await t.mutation(components.betterAuth.adapter.create, {
    input: { model: "user", data: { name: "Ada", email: "ada@example.com", emailVerified, createdAt: now, updatedAt: now } },
  } as never)) as { _id: string };
  const resendCalls = () => fetchMock.mock.calls.map(([url, init]) => `${init?.method} ${String(url)}`).filter((call) => call.split(" ")[1]?.startsWith("https://api.resend.com/") && !call.endsWith("/usage"));
  return { t, userId, now, as: t.withIdentity({ subject: userId, issuer }), resendCalls };
}

test("the Product updates switch puts the account email in the newsletter segment and takes it out again", async () => {
  const { t, as, resendCalls } = await withAccount();
  await as.mutation(api.notificationPreferences.set, { operational: true, product: true });
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  // Saving Setup help alone leaves the segment alone.
  await as.mutation(api.notificationPreferences.set, { operational: false, product: true });
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  await as.mutation(api.notificationPreferences.set, { operational: false, product: false });
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(resendCalls()).toEqual([
    "POST https://api.resend.com/contacts/ada%40example.com/segments/seg1",
    "DELETE https://api.resend.com/contacts/ada%40example.com/segments/seg1",
  ]);
});

test("the Setup help switch decides whether the setup reminder is sent", async () => {
  const { t, userId, now, as, resendCalls } = await withAccount();
  await t.run((ctx) => ctx.db.insert("projects", { name: "Demo", ownerId: userId, createdAt: now - 30 * 60 * 60_000 }));
  await as.mutation(api.notificationPreferences.set, { operational: false, product: false });
  await t.action(internal.setupNudge.sendAll, {});
  expect(resendCalls()).toEqual([]);
  await as.mutation(api.notificationPreferences.set, { operational: true, product: false });
  await t.action(internal.setupNudge.sendAll, {});
  expect(resendCalls()).toEqual(["POST https://api.resend.com/emails"]);
});

test("an unconfirmed address is never added to the newsletter", async () => {
  const { t, as, resendCalls } = await withAccount(false);
  await as.mutation(api.notificationPreferences.set, { operational: true, product: true });
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(resendCalls()).toEqual([]);
});
