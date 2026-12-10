import { convexTest } from "convex-test";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import schema from "./schema";
import { createUnsubscribeToken, unsubscribeUrl, verifyUnsubscribeToken } from "./emailUnsubscribe";
import { buildWeeklySummary, renderSummaryEmail } from "./spendMetrics";
import { sendEmail } from "./notify";
const modules = import.meta.glob("./**/*.ts");

beforeEach(() => vi.stubEnv("UNCOIL_API_KEY_HASH_SECRET", "test-secret-not-real"));
afterEach(() => vi.unstubAllEnvs());

async function seed() {
  const t = convexTest(schema, modules);
  const summaryId = await t.run(async (ctx) => {
    const projectId = await ctx.db.insert("projects", { name: "Test", clerkOrgId: "org", clerkUserId: "owner" });
    return ctx.db.insert("weeklySummaries", { projectId, enabled: true, emailTo: ["ada@example.com"], updatedAt: 1 });
  });
  return { t, summaryId };
}

test("a token verifies back to its scope and id", async () => {
  const token = await createUnsubscribeToken("weekly", "abc123");
  expect(await verifyUnsubscribeToken(token)).toEqual({ scope: "weekly", id: "abc123" });
});

test("a tampered id, signature or secret fails", async () => {
  const token = await createUnsubscribeToken("weekly", "abc123");
  const [, signature] = token.split(".");
  const forgedId = `${btoa("weekly:other").replace(/=+$/, "")}.${signature}`;
  expect(await verifyUnsubscribeToken(forgedId)).toBeNull();
  expect(await verifyUnsubscribeToken(`${token}x`)).toBeNull();
  expect(await verifyUnsubscribeToken("garbage")).toBeNull();
  vi.stubEnv("UNCOIL_API_KEY_HASH_SECRET", "another-secret");
  expect(await verifyUnsubscribeToken(token)).toBeNull();
});

test("the unsubscribe link route opts the summary out and rejects a bad token", async () => {
  const { t, summaryId } = await seed();
  const token = await createUnsubscribeToken("weekly", summaryId);
  const enabled = () => t.run(async (ctx) => (await ctx.db.get(summaryId))?.enabled);

  const bad = await t.fetch(`/email/unsubscribe?t=${token}x`, { method: "POST" });
  expect(await bad.text()).toContain("not valid");
  expect(await enabled()).toBe(true);

  // Opening the link (as a mail scanner would) does not unsubscribe.
  await t.fetch(`/email/unsubscribe?t=${token}`);
  expect(await enabled()).toBe(true);

  const ok = await t.fetch(`/email/unsubscribe?t=${token}`, { method: "POST" });
  expect(await ok.text()).toContain("Done");
  expect(await enabled()).toBe(false);
});

test("an unsubscribed summary is skipped by the Monday send", async () => {
  const { t, summaryId } = await seed();
  await t.mutation((await import("./_generated/api")).internal.weeklySummary.optOut, { summaryId });
  const ids = await t.query((await import("./_generated/api")).internal.weeklySummary.dueIds, { day: 0, hour: 8 });
  expect(ids).toEqual([]);
});

test("the email carries the link and the one-click headers reach the provider", async () => {
  const link = unsubscribeUrl("https://example.convex.site/", "tok");
  expect(link).toBe("https://example.convex.site/email/unsubscribe?t=tok");
  const summary = buildWeeklySummary([], Date.now());
  const email = renderSummaryEmail("Test", summary, [], "https://x.test/d", link);
  expect(email.text).toContain(link);
  expect(email.html).toContain(`href="${link}"`);

  vi.stubEnv("RESEND_API_KEY", "re_xxxxxxxx");
  const fetchMock = vi.fn().mockResolvedValue(new Response("{}", { status: 200 }));
  vi.stubGlobal("fetch", fetchMock);
  await sendEmail({ to: ["a@example.com"], ...email, idempotencyKey: "k", headers: { "List-Unsubscribe": `<${link}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } });
  const body = JSON.parse(fetchMock.mock.calls[0][1].body);
  expect(body.headers["List-Unsubscribe"]).toBe(`<${link}>`);
  vi.unstubAllGlobals();
});
