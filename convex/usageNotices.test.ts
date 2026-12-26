import { convexTest } from "convex-test";
import { afterEach, expect, test, vi } from "vitest";
import { api, components, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import authSchema from "./betterAuth/schema";
import { paidUsageEmail, usagePausedEmail, usageWarningEmail } from "./usageNotices";
import { trialLine } from "../src/lib/checkout-trial";
import schema from "./schema";
const modules = import.meta.glob("./**/*.ts");

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllEnvs(); });

async function addProject(t: ReturnType<typeof convexTest>, name: string, planTier: "free" | "pro" | "team", spans: number) {
  return t.run(async (ctx) => {
    const projectId = await ctx.db.insert("projects", { name, ownerId: `owner-${name}`, planTier });
    await ctx.db.insert("agentRuns", { runId: `r-${name}`, status: "completed", spanCount: spans, totalCostUsd: 0, startedAt: new Date().toISOString(), createdAt: new Date().toISOString(), projectId });
    return projectId;
  });
}

test("only Free projects at 80% or more are due, and only once per month", async () => {
  const t = convexTest(schema, modules);
  const busy = await addProject(t, "busy", "free", 42_500);
  await addProject(t, "quiet", "free", 100);
  await addProject(t, "paid", "pro", 90_000);
  const first = await t.query(internal.usageNotices.pageToCheck, { cursor: null });
  expect(first.due.map((item) => item.name)).toEqual(["busy"]);
  expect(await t.mutation(internal.usageNotices.markWarned, { projectId: busy, month: first.month })).toBe(true);
  expect(await t.mutation(internal.usageNotices.markWarned, { projectId: busy, month: first.month })).toBe(false);
  const second = await t.query(internal.usageNotices.pageToCheck, { cursor: null });
  expect(second.due).toEqual([]);
});

test("the usage email links to the project's own billing page", () => {
  const email = usageWarningEmail({ name: "busy", projectId: "p123", spans: 42_500 });
  expect(email.html).toContain('href="https://www.uncoil.dev/dashboard/p123/billing"');
  expect(email.text).toContain("https://www.uncoil.dev/dashboard/p123/billing");
  expect(email.subject).toContain("85%");
});

test("the 80% email never reports 100% while the project can still save data", () => {
  const email = usageWarningEmail({ name: "busy", projectId: "p123", spans: 49_996 });
  expect(email.subject).toContain("99%");
  expect(email.text).toContain("has used 99% of");
});

test("the 80% email says Pro starts with a free trial", () => {
  const email = usageWarningEmail({ name: "busy", projectId: "p123", spans: 42_500 });
  const sentence = `Pro starts with a free trial: ${trialLine()}.`;
  expect(email.text).toContain(sentence);
  expect(email.html).toContain(sentence);
});

test("a Free project gets one 80% notice and one paused notice per month", async () => {
  const t = convexTest(schema, modules);
  const projectId = await addProject(t, "near", "free", 42_500);
  const warn = await t.query(internal.usageNotices.pageToCheck, { cursor: null });
  expect(warn.due.map((item) => item.kind)).toEqual(["warn"]);
  expect(await t.mutation(internal.usageNotices.markWarned, { projectId, month: warn.month })).toBe(true);

  await t.run(async (ctx) => {
    await ctx.db.insert("agentRuns", { runId: "r-more", status: "completed", spanCount: 20_000, totalCostUsd: 0, startedAt: new Date().toISOString(), createdAt: new Date().toISOString(), projectId });
  });
  const paused = await t.query(internal.usageNotices.pageToCheck, { cursor: null });
  expect(paused.due.map((item) => item.kind)).toEqual(["paused"]);
  expect(await t.mutation(internal.usageNotices.markPaused, { projectId, month: paused.month })).toBe(true);
  expect(await t.mutation(internal.usageNotices.markPaused, { projectId, month: paused.month })).toBe(false);
  expect((await t.query(internal.usageNotices.pageToCheck, { cursor: null })).due).toEqual([]);
});

test("a Free project that jumps straight to the limit gets only the paused notice", async () => {
  const t = convexTest(schema, modules);
  const projectId = await addProject(t, "spike", "free", 60_000);
  const first = await t.query(internal.usageNotices.pageToCheck, { cursor: null });
  expect(first.due.map((item) => item.kind)).toEqual(["paused"]);
  await t.mutation(internal.usageNotices.markPaused, { projectId, month: first.month });
  expect((await t.query(internal.usageNotices.pageToCheck, { cursor: null })).due).toEqual([]);
});

test("a Pro project gets an 80% notice and a 100% notice, each once per month, and never a paused one", async () => {
  const t = convexTest(schema, modules);
  const projectId = await addProject(t, "pro-busy", "pro", 170_000);
  const warn = await t.query(internal.usageNotices.pageToCheck, { cursor: null });
  expect(warn.due.map((item) => item.kind)).toEqual(["warn"]);
  expect(await t.mutation(internal.usageNotices.markWarned, { projectId, month: warn.month })).toBe(true);
  expect((await t.query(internal.usageNotices.pageToCheck, { cursor: null })).due).toEqual([]);

  await t.run(async (ctx) => {
    await ctx.db.insert("agentRuns", { runId: "r-more", status: "completed", spanCount: 40_000, totalCostUsd: 0, startedAt: new Date().toISOString(), createdAt: new Date().toISOString(), projectId });
  });
  const reached = await t.query(internal.usageNotices.pageToCheck, { cursor: null });
  expect(reached.due.map((item) => item.kind)).toEqual(["reached"]);
  expect(await t.mutation(internal.usageNotices.markReached, { projectId, month: reached.month })).toBe(true);
  expect(await t.mutation(internal.usageNotices.markReached, { projectId, month: reached.month })).toBe(false);
  expect((await t.query(internal.usageNotices.pageToCheck, { cursor: null })).due).toEqual([]);
});

test("a paid project that jumps past its spans gets only the 100% notice", async () => {
  const t = convexTest(schema, modules);
  const projectId = await addProject(t, "pro-spike", "pro", 210_000);
  const first = await t.query(internal.usageNotices.pageToCheck, { cursor: null });
  expect(first.due.map((item) => item.kind)).toEqual(["reached"]);
  await t.mutation(internal.usageNotices.markReached, { projectId, month: first.month });
  expect((await t.query(internal.usageNotices.pageToCheck, { cursor: null })).due).toEqual([]);
});

test("paid emails say when saving pauses and point Pro to Team", () => {
  const reached = paidUsageEmail({ name: "p", projectId: "p1", spans: 200_000, tier: "pro" }, "reached");
  expect(reached.text).toContain("until 220,000 spans");
  expect(reached.text).toContain("Team is $39");
  expect(reached.html).toContain("https://www.uncoil.dev/dashboard/p1/billing");
  const warn = usageWarningEmail({ name: "p", projectId: "p1", spans: 170_000, tier: "pro" });
  expect(warn.subject).toContain("85%");
  expect(warn.text).toContain("10% buffer");
  expect(paidUsageEmail({ name: "t", projectId: "t1", spans: 1_000_000, tier: "team" }, "reached").text).toContain("bigger plan");
});

/** An owner with a real account address, and one project per entry holding that many spans this month. */
async function addOwner(t: ReturnType<typeof convexTest>, address: string, projects: { spans: number; planTier?: "free" | "pro" }[]) {
  const now = Date.now();
  const user = (await t.mutation(components.betterAuth.adapter.create, {
    input: { model: "user", data: { name: "Owner", email: address, emailVerified: true, createdAt: now, updatedAt: now } },
  } as never)) as { _id: string };
  const ids = await t.run(async (ctx) => {
    const created = [];
    for (const [index, { spans, planTier = "free" }] of projects.entries()) {
      const projectId = await ctx.db.insert("projects", { name: `${address}-${index}`, ownerId: user._id, planTier });
      await ctx.db.insert("monthlySpans", { projectId, monthStart: `${new Date().toISOString().slice(0, 7)}-01T00:00:00.000Z`, spans, complete: true });
      created.push(projectId);
    }
    return created;
  });
  return { ownerId: user._id, ids };
}

/** A backend whose emails are caught instead of sent. */
function withMail() {
  vi.stubEnv("RESEND_API_KEY", "re_test");
  vi.stubEnv("EVALUATION_INTERNAL_SECRET", "secret");
  const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response("{}", { status: 200 }));
  const t = convexTest(schema, modules);
  t.registerComponent("betterAuth", authSchema, import.meta.glob("./betterAuth/**/*.ts"));
  const mails = () => fetchMock.mock.calls.filter(([url]) => String(url) === "https://api.resend.com/emails").map(([, init]) => JSON.parse(String(init?.body)) as { to: string[]; subject: string; text: string });
  return { t, mails };
}

test("a Free account paused by two projects together gets one paused email", async () => {
  const { t, mails } = withMail();
  await addOwner(t, "two@example.com", [{ spans: 25_000 }, { spans: 25_000 }]);
  await addOwner(t, "quiet@example.com", [{ spans: 10_000 }, { spans: 10_000 }]);
  await t.action(internal.usageNotices.checkAll, {});
  await t.action(internal.usageNotices.checkAll, {});
  expect(mails().map((mail) => [mail.to, mail.subject])).toEqual([[["two@example.com"], "New data for your Uncoil projects is paused until next month"]]);
  expect(mails()[0].text).toContain("Your 2 projects together have reached the limit of 50k free spans");
});

test("an account is told when its oldest project only names the person who made it", async () => {
  const t = convexTest(schema, modules);
  await t.run((ctx) => ctx.db.insert("projects", { name: "old", clerkUserId: "owner-new", planTier: "free" }));
  await addProject(t, "new", "free", 60_000);
  const { due } = await t.query(internal.usageNotices.pageToCheck, { cursor: null });
  expect(due.map(({ kind, projects }) => [kind, projects])).toEqual([["paused", 2]]);
});

test("the account's plan limits all its projects; a paid project without an account row counts alone", async () => {
  const { t } = withMail();
  const paid = await addOwner(t, "paid@example.com", [{ spans: 90_000 }, { spans: 80_000 }]);
  await t.run((ctx) => ctx.db.insert("billingAccounts", { ownerId: paid.ownerId, planTier: "pro", updatedAt: 1 }));
  await addOwner(t, "older@example.com", [{ spans: 100_000, planTier: "pro" }, { spans: 30_000 }]);
  const { due } = await t.query(internal.usageNotices.pageToCheck, { cursor: null });
  expect(due.map(({ name, kind, tier, spans }) => ({ name, kind, tier, spans }))).toEqual([{ name: "paid@example.com-0", kind: "warn", tier: "pro", spans: 170_000 }]);
});

test("an account ingest refused is told once, even when its saved spans sit just under the limit", async () => {
  vi.useFakeTimers();
  const { t, mails } = withMail();
  const { ids } = await addOwner(t, "tested@example.com", [{ spans: 30_000 }, { spans: 19_998 }]);
  await t.action(internal.usageNotices.checkAll, {});
  expect(mails().map((mail) => mail.subject)).toEqual(["Your Uncoil projects are at 99% of the free limit"]);

  await expect(t.mutation(api.usageNotices.reportPaused, { serverSecret: "wrong", projectId: ids[1] })).rejects.toThrow("Unauthorized");
  for (const projectId of [ids[1], ids[0], ids[1]]) await t.mutation(api.usageNotices.reportPaused, { serverSecret: "secret", projectId });
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  await t.action(internal.usageNotices.checkAll, {});
  expect(mails()).toHaveLength(2);
  expect(mails()[1].subject).toContain("paused until next month");
});

test("emails name the project when it is the only one, and the projects together when they share the limit", () => {
  const one = { name: "bot", projectId: "p1", spans: 180_000 };
  expect(usagePausedEmail(one).subject).toBe('New data for "bot" is paused until next month');
  expect(paidUsageEmail({ ...one, tier: "pro", projects: 3 }, "warn").subject).toBe("Your Uncoil projects are at 90% of their Pro spans");
  expect(paidUsageEmail({ ...one, tier: "pro", projects: 3 }, "reached").text).toContain("Your 3 projects together have used 100%");
});

const HIT = Date.parse("2026-12-10T15:00:00Z");

/** Reports the daily limit for these projects as ingest does, then lets the emails go out. */
async function hitDayLimit(t: ReturnType<typeof convexTest>, projectIds: Id<"projects">[], at = HIT) {
  for (const projectId of projectIds) await t.mutation(api.usageNotices.reportDayLimit, { serverSecret: "secret", projectId, at });
  await t.finishAllScheduledFunctions(vi.runAllTimers);
}

test("a Free account that hits the daily limit is emailed once a month, across its projects and after deleting one", async () => {
  vi.useFakeTimers({ now: HIT });
  const { t, mails } = withMail();
  const { ownerId, ids } = await addOwner(t, "day@example.com", [{ spans: 6_000 }, { spans: 4_000 }]);
  await expect(t.mutation(api.usageNotices.reportDayLimit, { serverSecret: "wrong", projectId: ids[0], at: HIT })).rejects.toThrow("Unauthorized");
  await hitDayLimit(t, [ids[0], ids[1], ids[0]]);
  expect(mails().map((mail) => mail.to)).toEqual([["day@example.com"]]);
  expect(mails()[0].text).toContain("Your 2 projects share that limit");
  expect(mails()[0].text).toContain("Friday, December 11, 00:00 UTC");

  const fresh = await t.run(async (ctx) => {
    for (const id of ids) await ctx.db.delete(id);
    return ctx.db.insert("projects", { name: "New", ownerId, planTier: "free" });
  });
  await hitDayLimit(t, [fresh], HIT + 10 * 86_400_000);
  expect(mails()).toHaveLength(1);
  await hitDayLimit(t, [fresh], Date.parse("2027-01-02T00:00:00Z"));
  expect(mails()).toHaveLength(2);
  // A December refusal that arrives late neither sends again nor makes room for a second January email.
  await hitDayLimit(t, [fresh], Date.parse("2026-12-31T23:59:59Z"));
  await hitDayLimit(t, [fresh], Date.parse("2027-01-03T00:00:00Z"));
  expect(mails()).toHaveLength(2);
});

test("the daily limit email never goes to someone with a plan, a trial or a late payment, or who switched it off", async () => {
  vi.useFakeTimers({ now: HIT });
  vi.stubEnv("CONVEX_SITE_URL", "https://site.example");
  const { t, mails } = withMail();
  const account = async (address: string, row: { planTier?: "free" | "pro"; stripeSubscriptionId?: string; stripeSubscriptionStatus?: string; pastDueSince?: number }) => {
    const owner = await addOwner(t, address, [{ spans: 1 }]);
    await t.run((ctx) => ctx.db.insert("billingAccounts", { ownerId: owner.ownerId, updatedAt: 1, ...row }));
    return owner;
  };
  const paid = await account("paid@example.com", { planTier: "pro", stripeSubscriptionStatus: "active" });
  const trial = await account("trial@example.com", { planTier: "pro", stripeSubscriptionStatus: "trialing" });
  const unsynced = await account("unsynced@example.com", { planTier: "free", stripeSubscriptionStatus: "trialing" });
  const late = await account("late@example.com", { planTier: "pro", stripeSubscriptionStatus: "past_due", pastDueSince: HIT - 30 * 86_400_000 });
  const unknownPrice = await account("price@example.com", { planTier: "free", stripeSubscriptionId: "sub_1", stripeSubscriptionStatus: "active" });
  const unknownLate = await account("price-late@example.com", { planTier: "free", stripeSubscriptionId: "sub_2", stripeSubscriptionStatus: "past_due" });
  const justPaid = await account("just-paid@example.com", { planTier: "free", stripeSubscriptionId: "sub_3" });
  const mixed = await addOwner(t, "mixed@example.com", [{ spans: 1 }, { spans: 1, planTier: "pro" }]);
  const off = await addOwner(t, "off@example.com", [{ spans: 1 }]);
  await t.run((ctx) => ctx.db.insert("notificationPreferences", { userKey: `https://site.example|${off.ownerId}`, operational: false, product: false, updatedAt: 1 }));
  const paused = await addOwner(t, "paused@example.com", [{ spans: 1 }]);
  await t.run((ctx) => ctx.db.patch(paused.ids[0], { usagePausedMonth: "2026-12" }));
  const internalTest = await addOwner(t, "internal@example.com", [{ spans: 1 }]);
  await t.run((ctx) => ctx.db.patch(internalTest.ids[0], { isInternalTest: true }));
  await hitDayLimit(t, [paid, trial, unsynced, late, unknownPrice, unknownLate, justPaid, mixed, off, paused, internalTest].map((owner) => owner.ids[0]));
  expect(mails()).toEqual([]);

  // Left the workspace the project belongs to.
  const gone = await addOwner(t, "gone@example.com", [{ spans: 1 }]);
  await t.run(async (ctx) => {
    await ctx.db.patch(gone.ids[0], { clerkOrgId: "org_1" });
    await ctx.db.insert("endedMemberships", { organizationId: "org_1", userId: gone.ownerId, endedAt: HIT });
  });
  await hitDayLimit(t, gone.ids);
  expect(mails()).toEqual([]);

  // Upgraded after the refusal, before the email left.
  const upgraded = await addOwner(t, "upgraded@example.com", [{ spans: 1 }]);
  await t.mutation(api.usageNotices.reportDayLimit, { serverSecret: "secret", projectId: upgraded.ids[0], at: HIT });
  await t.run((ctx) => ctx.db.insert("billingAccounts", { ownerId: upgraded.ownerId, planTier: "pro", updatedAt: 1 }));
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(mails()).toEqual([]);

  const cancelled = await account("cancelled@example.com", { planTier: "free", stripeSubscriptionId: "sub_old", stripeSubscriptionStatus: "canceled" });
  await hitDayLimit(t, cancelled.ids);
  expect(mails().map((mail) => mail.to)).toEqual([["cancelled@example.com"]]);
  expect(mails()[0].text).not.toContain("days are free");
});

test("near the day's email cap the daily limit email waits, and goes out at a later refusal", async () => {
  vi.useFakeTimers({ now: HIT });
  const { t, mails } = withMail();
  let used = 80;
  vi.mocked(globalThis.fetch).mockImplementation(async (url) => String(url).endsWith("/usage") ? Response.json({ emails: { daily: { used, limit: 100 } } }) : new Response("{}", { status: 200 }));
  const { ids } = await addOwner(t, "wait@example.com", [{ spans: 1 }]);
  await hitDayLimit(t, ids);
  expect(mails()).toEqual([]);
  used = 10;
  await hitDayLimit(t, ids);
  await hitDayLimit(t, ids);
  expect(mails()).toHaveLength(1);
});

test("a refused daily limit email is tried again, but not when a provider timed out and may have sent it", async () => {
  vi.useFakeTimers({ now: HIT });
  const { t, mails } = withMail();
  let resend: () => Response = () => new Response("{}", { status: 422 });
  vi.mocked(globalThis.fetch).mockImplementation(async (url) => String(url).includes("brevo") ? new Response("{}", { status: 400 }) : String(url).endsWith("/usage") ? new Response("{}", { status: 404 }) : resend());
  vi.stubEnv("BREVO_API_KEY", "brevo_test");
  const { ids } = await addOwner(t, "retry@example.com", [{ spans: 1 }]);
  await hitDayLimit(t, ids);
  expect(mails()).toHaveLength(1);
  resend = () => { throw new Error("timeout"); };
  await hitDayLimit(t, ids);
  expect(mails()).toHaveLength(2);
  await hitDayLimit(t, ids);
  expect(mails()).toHaveLength(2);
});
