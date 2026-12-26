import { convexTest } from "convex-test";
import { expect, test, vi } from "vitest";
import { api, components, internal } from "./_generated/api";
import authSchema from "./betterAuth/schema";
import schema from "./schema";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { AI_CHECK_TOPUP_DAYS } from "../src/lib/plan-limits";
const modules = import.meta.glob("./**/*.ts");

test("getMonthlyUsage only reports a trial for projects that never subscribed", async () => {
  const t = convexTest(schema, modules);
  const fresh = await t.run((ctx) => ctx.db.insert("projects", { name: "Fresh", clerkOrgId: "org", clerkUserId: "owner" }));
  const cancelled = await t.run((ctx) =>
    ctx.db.insert("projects", { name: "Cancelled", clerkOrgId: "org", clerkUserId: "owner", planTier: "free", stripeSubscriptionId: "sub_old" }),
  );
  const owner = t.withIdentity({ subject: "owner", orgId: "org" });
  expect((await owner.query(api.billing.getMonthlyUsage, { projectId: fresh }))?.trialAvailable).toBe(true);
  expect((await owner.query(api.billing.getMonthlyUsage, { projectId: cancelled }))?.trialAvailable).toBe(false);
});

test("getMonthlyUsage and getProject report the free plan once the past-due grace period is over", async () => {
  const t = convexTest(schema, modules);
  const day = 24 * 60 * 60 * 1000;
  const mk = (pastDueSince: number) =>
    t.run((ctx) => ctx.db.insert("projects", { name: "Late", clerkOrgId: "org", clerkUserId: "owner", planTier: "pro", stripeSubscriptionStatus: "past_due", pastDueSince }));
  const inGrace = await mk(Date.now() - 2 * day);
  const expired = await mk(Date.now() - 8 * day);
  const owner = t.withIdentity({ subject: "owner", orgId: "org" });
  expect((await owner.query(api.billing.getMonthlyUsage, { projectId: inGrace }))?.planTier).toBe("pro");
  expect((await owner.query(api.billing.getMonthlyUsage, { projectId: expired }))?.planTier).toBe("free");
});

test("syncSubscription keeps the paid plan when the checkout event arrives after the subscription event", async () => {
  process.env.STRIPE_SYNC_SECRET = "sync-secret-for-tests";
  const t = convexTest(schema, modules);
  const projectId = await t.run((ctx) => ctx.db.insert("projects", { name: "Paid", clerkOrgId: "org", clerkUserId: "owner" }));
  await t.mutation(api.billing.syncSubscription, {
    syncSecret: "sync-secret-for-tests",
    projectId,
    stripeCustomerId: "cus_1",
    stripeSubscriptionId: "sub_1",
    status: "trialing",
    stripePriceId: "price_pro",
    planTier: "pro",
    currentPeriodEnd: 1_800_000_000,
  });
  // checkout.session.completed carries no subscription status.
  await t.mutation(api.billing.syncSubscription, {
    syncSecret: "sync-secret-for-tests",
    projectId,
    stripeCustomerId: "cus_1",
    stripeSubscriptionId: "sub_1",
  });
  const project = await t.run((ctx) => ctx.db.get(projectId));
  expect(project?.planTier).toBe("pro");
  expect(project?.stripeSubscriptionStatus).toBe("trialing");
  expect(project?.stripePriceId).toBe("price_pro");
  expect(project?.subscriptionCurrentPeriodEnd).toBe(1_800_000_000);
});

test("syncSubscription starts the past-due clock once and clears it after payment recovers", async () => {
  process.env.STRIPE_SYNC_SECRET = "sync-secret-for-tests";
  const t = convexTest(schema, modules);
  const projectId = await t.run((ctx) => ctx.db.insert("projects", { name: "Late", clerkOrgId: "org", clerkUserId: "owner" }));
  const sync = (status: string) =>
    t.mutation(api.billing.syncSubscription, { syncSecret: "sync-secret-for-tests", projectId, stripeCustomerId: "cus_2", stripeSubscriptionId: "sub_2", status, planTier: "pro" });
  await sync("past_due");
  const first = (await t.run((ctx) => ctx.db.get(projectId)))?.pastDueSince;
  expect(first).toBeTypeOf("number");
  await sync("past_due");
  expect((await t.run((ctx) => ctx.db.get(projectId)))?.pastDueSince).toBe(first);
  await sync("active");
  expect((await t.run((ctx) => ctx.db.get(projectId)))?.pastDueSince).toBeUndefined();
});

test("memberLimitForOrg uses the best plan among the workspace's projects", async () => {
  const t = convexTest(schema, modules);
  t.registerComponent("betterAuth", authSchema, import.meta.glob("./betterAuth/**/*.ts"));
  expect(await t.query(internal.billing.memberLimitForOrg, { organizationId: "empty" })).toBe(2);
  await t.run((ctx) => ctx.db.insert("projects", { name: "Free", clerkOrgId: "org", planTier: "free" }));
  expect(await t.query(internal.billing.memberLimitForOrg, { organizationId: "org" })).toBe(2);
  await t.run((ctx) => ctx.db.insert("projects", { name: "Pro", clerkOrgId: "org", planTier: "pro" }));
  expect(await t.query(internal.billing.memberLimitForOrg, { organizationId: "org" })).toBe(3);
  await t.run((ctx) => ctx.db.insert("projects", { name: "Big", clerkOrgId: "big", planTier: "enterprise" }));
  expect(await t.query(internal.billing.memberLimitForOrg, { organizationId: "big" })).toBeNull();
});

test("inviteRefusalForOrg counts open invitations as seats and follows the plan", async () => {
  const t = convexTest(schema, modules);
  t.registerComponent("betterAuth", authSchema, import.meta.glob("./betterAuth/**/*.ts"));
  const add = (model: "member" | "invitation", data: Record<string, unknown>) =>
    t.mutation(components.betterAuth.adapter.create, { input: { model, data } as never });
  const refusal = () => t.query(internal.billing.inviteRefusalForOrg, { organizationId: "org" });
  const projectId = await t.run((ctx) => ctx.db.insert("projects", { name: "Team", clerkOrgId: "org", planTier: "pro" }));
  const now = Date.now();
  const invite = (email: string, status = "pending", expiresAt = now + 60_000) =>
    add("invitation", { organizationId: "org", email, role: "member", status, expiresAt, createdAt: now, inviterId: "owner" });

  await add("member", { organizationId: "org", userId: "owner", role: "owner", createdAt: now });
  await invite("one@example.com");
  expect(await refusal()).toBeNull();
  // Expired and revoked invitations do not hold a seat.
  await invite("old@example.com", "pending", now - 1);
  await invite("gone@example.com", "canceled");
  expect(await refusal()).toBeNull();

  await invite("two@example.com");
  expect(await refusal()).toBe("Your plan allows 3 members. Upgrade to invite more people.");

  await t.mutation(components.betterAuth.adapter.updateOne, {
    input: { model: "invitation", where: [{ field: "email", value: "two@example.com" }], update: { status: "canceled" } } as never,
  });
  expect(await refusal()).toBeNull();

  await invite("three@example.com");
  expect(await refusal()).not.toBeNull();
  await t.run((ctx) => ctx.db.patch(projectId, { planTier: "team" }));
  expect(await refusal()).toBeNull();
});

test.each(["no project yet", "a personal project only", "a teammate's free project in the workspace"])("a workspace owner who pays for Team can invite six people straight away: %s", async (order) => {
  process.env.STRIPE_SYNC_SECRET = "sync-secret-for-tests";
  const t = convexTest(schema, modules);
  t.registerComponent("betterAuth", authSchema, import.meta.glob("./betterAuth/**/*.ts"));
  const now = Date.now();
  const add = (model: "member" | "invitation", data: Record<string, unknown>) =>
    t.mutation(components.betterAuth.adapter.create, { input: { model, data } as never });
  const refusal = () => t.query(internal.billing.inviteRefusalForOrg, { organizationId: "org" });
  const pay = (ownerId: string, status: string) =>
    t.mutation(api.billing.syncSubscription, { syncSecret: "sync-secret-for-tests", ownerId, stripeCustomerId: `cus_${ownerId}`, stripeSubscriptionId: `sub_${ownerId}`, status, planTier: "team" });
  const seatLimit = (orgId: string | undefined) => t.withIdentity({ subject: "buyer", org_id: orgId }).query(api.billing.getMySeatLimit, {});

  await add("member", { organizationId: "org", userId: "buyer", role: "member,owner", createdAt: now });
  await add("member", { organizationId: "org", userId: "mate", role: "member", createdAt: now });
  if (order.startsWith("a personal")) await t.run((ctx) => ctx.db.insert("projects", { name: "Mine", clerkUserId: "buyer", ownerId: "buyer" }));
  if (order.startsWith("a teammate")) await t.run((ctx) => ctx.db.insert("projects", { name: "Theirs", clerkOrgId: "org", clerkUserId: "mate", ownerId: "mate" }));
  // A plan held by someone who does not own the workspace gives it no seats.
  await pay("mate", "active");
  if (!order.startsWith("a teammate")) expect(await refusal()).toBe("Your plan allows 2 members. Upgrade to invite more people.");
  await pay("mate", "canceled");
  expect(await refusal()).toBe("Your plan allows 2 members. Upgrade to invite more people.");

  await pay("buyer", "trialing");
  for (let i = 0; i < 6; i++) {
    expect(await refusal()).toBeNull();
    await add("invitation", { organizationId: "org", email: `p${i}@example.com`, role: "member", status: "pending", expiresAt: now + 60_000, createdAt: now, inviterId: "buyer" });
  }
  expect(await seatLimit("org")).toEqual({ limit: 10 });
  expect(await seatLimit(undefined)).toBeNull();

  await pay("buyer", "canceled");
  expect(await refusal()).toBe("Your plan allows 2 members. Upgrade to invite more people.");
});

test.each(["account", "project"])("a late payment keeps a workspace's seats for 7 days, then drops them to the Free limit: plan on the %s", async (where) => {
  const t = convexTest(schema, modules);
  t.registerComponent("betterAuth", authSchema, import.meta.glob("./betterAuth/**/*.ts"));
  const day = 24 * 60 * 60 * 1000;
  await t.mutation(components.betterAuth.adapter.create, { input: { model: "member", data: { organizationId: "org", userId: "buyer", role: "owner", createdAt: 0 } } as never });
  const plan = { planTier: "team" as const, stripeSubscriptionStatus: "past_due", pastDueSince: Date.now() - 6 * day };
  const id = await t.run(async (ctx): Promise<Id<"billingAccounts"> | Id<"projects">> => where === "account"
    ? await ctx.db.insert("billingAccounts", { ownerId: "buyer", updatedAt: 0, ...plan })
    : await ctx.db.insert("projects", { name: "Paid", clerkOrgId: "org", ...plan }));
  const limit = () => t.query(internal.billing.memberLimitForOrg, { organizationId: "org" });
  expect(await limit()).toBe(10);
  await t.run((ctx) => ctx.db.patch(id, { pastDueSince: Date.now() - 8 * day }));
  expect(await limit()).toBe(2);
});

test("syncSubscription drops events for a missing project only when asked to", async () => {
  process.env.STRIPE_SYNC_SECRET = "sync-secret-for-tests";
  const t = convexTest(schema, modules);
  const args = { syncSecret: "sync-secret-for-tests", stripeCustomerId: "cus_gone", stripeSubscriptionId: "sub_gone", status: "active" };
  expect(await t.mutation(api.billing.syncSubscription, { ...args, ignoreMissing: true })).toEqual({ synced: false });
  await expect(t.mutation(api.billing.syncSubscription, args)).rejects.toThrow("Billing project not found");
});

test("syncSubscription ignores a stale subscription event delivered after a newer one", async () => {
  process.env.STRIPE_SYNC_SECRET = "sync-secret-for-tests";
  const t = convexTest(schema, modules);
  const projectId = await t.run((ctx) => ctx.db.insert("projects", { name: "Ordered", clerkOrgId: "org", clerkUserId: "owner" }));
  const accountOf = (ownerId: string) => t.run((ctx) => ctx.db.query("billingAccounts").withIndex("by_ownerId", (q) => q.eq("ownerId", ownerId)).unique());
  const base = { syncSecret: "sync-secret-for-tests", ownerId: "owner", projectId, stripeCustomerId: "cus_2", stripeSubscriptionId: "sub_2" };
  await t.mutation(api.billing.syncSubscription, { ...base, status: "canceled", planTier: "pro", eventCreated: 2_000 });
  // The earlier "active" update arrives late and must not re-activate the plan.
  await t.mutation(api.billing.syncSubscription, { ...base, status: "active", planTier: "pro", eventCreated: 1_000 });
  const account = await accountOf("owner");
  expect(account?.planTier).toBe("free");
  expect(account?.stripeSubscriptionStatus).toBe("canceled");
  expect(account?.lastStripeEventAt).toBe(2_000);
  // A newer event is still applied, and reaches the project too.
  await t.mutation(api.billing.syncSubscription, { ...base, status: "active", planTier: "pro", eventCreated: 3_000 });
  expect((await accountOf("owner"))?.planTier).toBe("pro");
  expect((await t.run((ctx) => ctx.db.get(projectId)))?.planTier).toBe("pro");
});

test("syncSubscription keeps ordering markers per subscription", async () => {
  process.env.STRIPE_SYNC_SECRET = "sync-secret-for-tests";
  const t = convexTest(schema, modules);
  const projectId = await t.run((ctx) => ctx.db.insert("projects", { name: "Replaced", clerkOrgId: "org", clerkUserId: "owner" }));
  const base = { syncSecret: "sync-secret-for-tests", ownerId: "owner", projectId, stripeCustomerId: "cus_3" };
  const get = () => t.run((ctx) => ctx.db.query("billingAccounts").withIndex("by_ownerId", (q) => q.eq("ownerId", "owner")).unique());
  await t.mutation(api.billing.syncSubscription, { ...base, stripeSubscriptionId: "sub_old", status: "active", planTier: "pro", eventCreated: 1_000 });
  await t.mutation(api.billing.syncSubscription, { ...base, stripeSubscriptionId: "sub_old", status: "canceled", planTier: "pro", eventCreated: 1_500 });
  // The replacement subscription starts, then the old one's cancel arrives late with a newer timestamp.
  await t.mutation(api.billing.syncSubscription, { ...base, stripeSubscriptionId: "sub_new", status: "active", planTier: "team", eventCreated: 2_000 });
  await t.mutation(api.billing.syncSubscription, { ...base, stripeSubscriptionId: "sub_old", status: "canceled", planTier: "pro", eventCreated: 3_000 });
  let project = await get();
  expect(project?.planTier).toBe("team");
  expect(project?.stripeSubscriptionId).toBe("sub_new");
  // An older update for the new subscription is still ignored, even though the old one saw a later event.
  await t.mutation(api.billing.syncSubscription, { ...base, stripeSubscriptionId: "sub_new", status: "canceled", planTier: "team", eventCreated: 1_500 });
  expect((await get())?.planTier).toBe("team");
  // A newer cancel for the current subscription applies.
  await t.mutation(api.billing.syncSubscription, { ...base, stripeSubscriptionId: "sub_new", status: "canceled", planTier: "team", eventCreated: 4_000 });
  project = await get();
  expect(project?.planTier).toBe("free");
  expect(project?.stripeSubscriptionStatus).toBe("canceled");
});

test("a paid AI check top-up is added once per checkout, even when Stripe delivers the event twice", async () => {
  process.env.STRIPE_SYNC_SECRET = "sync-secret-for-tests";
  const t = convexTest(schema, modules);
  const projectId = await t.run((ctx) => ctx.db.insert("projects", { name: "Topped", clerkOrgId: "org", clerkUserId: "owner" }));
  const args = { syncSecret: "sync-secret-for-tests", projectId, pack: "30k", stripeCheckoutSessionId: "cs_1" };
  await t.mutation(api.billing.addAiCheckTopup, args);
  await t.mutation(api.billing.addAiCheckTopup, args);
  // A pack retired while a payment was settling is still granted from the checks recorded at checkout, never retried forever.
  expect(await t.mutation(api.billing.addAiCheckTopup, { ...args, pack: "unknown", stripeCheckoutSessionId: "cs_2" })).toEqual({ added: false, reason: "unknown-pack" });
  expect(await t.mutation(api.billing.addAiCheckTopup, { ...args, pack: "retired", checks: 500, stripeCheckoutSessionId: "cs_4" })).toEqual({ added: true });
  await expect(t.mutation(api.billing.addAiCheckTopup, { ...args, syncSecret: "wrong", stripeCheckoutSessionId: "cs_3" })).rejects.toThrow("Invalid billing sync secret");
  const topups = await t.run((ctx) => ctx.db.query("aiCheckTopups").collect());
  expect(topups.map((topup) => topup.checks)).toEqual([30_000, 500]);
  expect(topups[0]).toMatchObject({ checks: 30_000, remaining: 30_000 });
  expect(topups[0].expiresAt - topups[0].createdAt).toBe(AI_CHECK_TOPUP_DAYS * 86_400_000);
});

test("a refunded AI check top-up keeps only the checks the unrefunded part of the payment covers", async () => {
  process.env.STRIPE_SYNC_SECRET = "sync-secret-for-tests";
  const t = convexTest(schema, modules);
  const projectId = await t.run((ctx) => ctx.db.insert("projects", { name: "Refunded", clerkOrgId: "org", clerkUserId: "owner" }));
  await t.mutation(api.billing.addAiCheckTopup, { syncSecret: "sync-secret-for-tests", projectId, pack: "10k", stripeCheckoutSessionId: "cs_r", stripePaymentIntentId: "pi_r" });
  await t.run(async (ctx) => {
    const topup = (await ctx.db.query("aiCheckTopups").collect())[0];
    await ctx.db.patch(topup._id, { remaining: 8_000 });
  });
  await t.mutation(api.billing.refundAiCheckTopup, { syncSecret: "sync-secret-for-tests", stripePaymentIntentId: "pi_r", refundedShare: 0.5 });
  expect((await t.run((ctx) => ctx.db.query("aiCheckTopups").collect()))[0].remaining).toBe(3_000);
  await t.mutation(api.billing.refundAiCheckTopup, { syncSecret: "sync-secret-for-tests", stripePaymentIntentId: "pi_r", refundedShare: 1 });
  expect((await t.run((ctx) => ctx.db.query("aiCheckTopups").collect()))[0].remaining).toBe(0);
  await t.mutation(api.billing.refundAiCheckTopup, { syncSecret: "sync-secret-for-tests", stripePaymentIntentId: "pi_unknown", refundedShare: 1 });
});

test("a monthly AI check level applies while its subscription is paid, and drops to none when it lapses", async () => {
  process.env.STRIPE_SYNC_SECRET = "sync-secret-for-tests";
  const t = convexTest(schema, modules);
  const projectId = await t.run((ctx) => ctx.db.insert("projects", { name: "Level", clerkOrgId: "org", clerkUserId: "owner", planTier: "pro" as const, stripeSubscriptionId: "sub_plan" }));
  const sync = (status: string, level: number) => t.mutation(api.billing.setAiCheckLevel, { syncSecret: "sync-secret-for-tests", projectId, stripeSubscriptionId: "sub_level", status, level });
  await sync("active", 20_000);
  expect(await t.run((ctx) => ctx.db.get(projectId))).toMatchObject({ aiCheckLevel: 20_000, aiCheckLevelSubscriptionId: "sub_level", stripeSubscriptionId: "sub_plan", planTier: "pro" });
  await sync("past_due", 20_000);
  expect((await t.run((ctx) => ctx.db.get(projectId)))?.aiCheckLevel).toBe(0);
  await expect(sync("active", 12_345)).rejects.toThrow("Unknown AI check level");
});

test("ending the plan asks to cancel the monthly AI check level of every project on the account", async () => {
  process.env.STRIPE_SYNC_SECRET = "sync-secret-for-tests";
  const t = convexTest(schema, modules);
  await t.run((ctx) => ctx.db.insert("billingAccounts", { ownerId: "owner", planTier: "pro", stripeCustomerId: "cus_1", stripeSubscriptionId: "sub_plan", updatedAt: Date.now() }));
  const owned = (name: string, level: string) => t.run((ctx) => ctx.db.insert("projects", { name, clerkOrgId: "org", clerkUserId: "owner", ownerId: "owner", planTier: "pro" as const, aiCheckLevel: 5_000, aiCheckLevelSubscriptionId: level }));
  await owned("One", "sub_level_1");
  await owned("Two", "sub_level_2");
  const result = await t.mutation(api.billing.syncSubscription, { syncSecret: "sync-secret-for-tests", stripeCustomerId: "cus_1", stripeSubscriptionId: "sub_plan", status: "canceled" });
  expect(result.synced && [...result.cancelAiCheckLevels].sort()).toEqual(["sub_level_1", "sub_level_2"]);
});

test("a paid plan covers every project the person owns, including later ones, and sets how many they may create", async () => {
  process.env.STRIPE_SYNC_SECRET = "sync-secret-for-tests";
  process.env.UNCOIL_API_KEY_HASH_SECRET = "api-key-secret-for-tests";
  const t = convexTest(schema, modules);
  const owner = t.withIdentity({ subject: "owner", orgId: "org" });
  const first = (await owner.mutation(api.projects.createProject, { name: "First" })).projectId;
  const legacy = await t.run((ctx) => ctx.db.insert("projects", { name: "Legacy", clerkOrgId: "org", clerkUserId: "owner" }));
  const someoneElses = await t.run((ctx) => ctx.db.insert("projects", { name: "Theirs", clerkOrgId: "org2", clerkUserId: "other", ownerId: "other" }));
  // Free: two projects, the third is refused.
  await expect(owner.mutation(api.projects.createProject, { name: "Third" })).rejects.toMatchObject({ data: { code: "project_limit" } });

  await t.mutation(api.billing.syncSubscription, { syncSecret: "sync-secret-for-tests", ownerId: "owner", stripeCustomerId: "cus_a", stripeSubscriptionId: "sub_a", status: "active", planTier: "pro" });
  const tiers = async (ids: typeof first[]) => Promise.all(ids.map(async (id) => (await t.run((ctx) => ctx.db.get(id)))?.planTier));
  expect(await tiers([first, legacy])).toEqual(["pro", "pro"]);
  expect(await tiers([someoneElses])).toEqual([undefined]);

  // Pro: up to three projects, and a new one starts on the plan.
  const third = (await owner.mutation(api.projects.createProject, { name: "Third" })).projectId;
  expect(await tiers([third])).toEqual(["pro"]);
  await expect(owner.mutation(api.projects.createProject, { name: "Fourth" })).rejects.toMatchObject({ data: { code: "project_limit" } });
});

test("a Team plan carried by the person's project sets the project cap even when the account itself is Free", async () => {
  process.env.UNCOIL_API_KEY_HASH_SECRET = "api-key-secret-for-tests";
  const t = convexTest(schema, modules);
  const owner = t.withIdentity({ subject: "owner", orgId: "org" });
  await t.run(async (ctx) => {
    await ctx.db.insert("billingAccounts", { ownerId: "owner", planTier: "free", updatedAt: 0 });
    await ctx.db.insert("projects", { name: "Demo", clerkOrgId: "org", clerkUserId: "owner", ownerId: "owner", planTier: "team" as const });
    await ctx.db.insert("projects", { name: "Demo 2", clerkOrgId: "org", clerkUserId: "owner", ownerId: "owner", planTier: "team" as const });
  });
  const third = (await owner.mutation(api.projects.createProject, { name: "Third" })).projectId;
  expect((await t.run((ctx) => ctx.db.get(third)))?.planTier).toBe("team");
});

test("level events arriving late or from a replaced subscription never change the current level, and a second paid level is flagged for cancelling", async () => {
  process.env.STRIPE_SYNC_SECRET = "sync-secret-for-tests";
  const t = convexTest(schema, modules);
  const projectId = await t.run((ctx) => ctx.db.insert("projects", { name: "Level", clerkOrgId: "org", clerkUserId: "owner", planTier: "pro" as const }));
  const sync = (stripeSubscriptionId: string, status: string, eventCreated: number, level = 20_000) => t.mutation(api.billing.setAiCheckLevel, { syncSecret: "sync-secret-for-tests", projectId, stripeSubscriptionId, status, level, eventCreated });
  const level = async () => (await t.run((ctx) => ctx.db.get(projectId)))?.aiCheckLevel;
  await sync("sub_a", "active", 100);
  await sync("sub_a", "canceled", 200);
  expect(await sync("sub_a", "active", 150)).toEqual({ synced: true });
  expect(await level()).toBe(0);
  await sync("sub_b", "active", 300, 5_000);
  expect(await level()).toBe(5_000);
  await sync("sub_a", "past_due", 400);
  expect(await level()).toBe(5_000);
  expect(await sync("sub_c", "active", 500, 60_000)).toEqual({ synced: true, cancelDuplicate: "sub_c", blockedBy: "sub_b" });
  expect(await level()).toBe(5_000);
});

test("getDailyUsage groups this month's runs by day and hides other projects", async () => {
  const t = convexTest(schema, modules);
  const projectId = await t.run((ctx) => ctx.db.insert("projects", { name: "Usage", clerkOrgId: "org", clerkUserId: "owner" }));
  const today = new Date().toISOString();
  const run = (runId: string, spanCount: number) =>
    t.run((ctx) =>
      ctx.db.insert("agentRuns", { projectId, runId, status: "completed", startedAt: today, createdAt: today, spanCount, totalCostUsd: 0 }),
    );
  await run("r1", 3);
  await run("r2", 4);
  const owner = t.withIdentity({ subject: "owner", orgId: "org" });
  const usage = await owner.query(api.billing.getDailyUsage, { projectId });
  expect(usage?.days.at(-1)).toMatchObject({ day: today.slice(0, 10), spans: 7, runs: 2 });
  const stranger = t.withIdentity({ subject: "other", orgId: "other-org" });
  expect(await stranger.query(api.billing.getDailyUsage, { projectId })).toBeNull();
});

test("getDailyUsage counts every project of the owner, like the monthly total the plan meter shows", async () => {
  const t = convexTest(schema, modules);
  const first = await t.run((ctx) => ctx.db.insert("projects", { name: "A", clerkUserId: "owner", ownerId: "owner" }));
  const second = await t.run((ctx) => ctx.db.insert("projects", { name: "B", clerkUserId: "owner", ownerId: "owner" }));
  const today = new Date().toISOString();
  await t.run(async (ctx) => {
    await ctx.db.insert("agentRuns", { projectId: second, runId: "b1", status: "completed", startedAt: today, createdAt: today, spanCount: 5, totalCostUsd: 0 });
    await ctx.db.insert("agentRuns", { projectId: second, runId: "b2", status: "completed", startedAt: today, createdAt: today, spanCount: 9, totalCostUsd: 0, testTrace: true });
  });
  const owner = t.withIdentity({ subject: "owner" });
  const daily = await owner.query(api.billing.getDailyUsage, { projectId: first });
  const monthly = await owner.query(api.billing.getMonthlyUsage, { projectId: first });
  expect(daily?.days.at(-1)).toMatchObject({ spans: 5, runs: 1 });
  expect(daily?.days.reduce((sum, day) => sum + day.spans, 0)).toBe(monthly?.spans);
});

test("getMyUsage for an owner with 25k+ runs reads the monthly counter, not the runs", async () => {
  const t = convexTest(schema, modules);
  const owner = t.withIdentity({ subject: "busy" });
  const projectIds = await t.run(async (ctx) => [
    await ctx.db.insert("projects", { name: "A", clerkUserId: "busy", ownerId: "busy" }),
    await ctx.db.insert("projects", { name: "B", clerkUserId: "busy", ownerId: "busy" }),
  ]);
  const now = new Date();
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
  let expected = 0;
  for (const [index, projectId] of projectIds.entries()) {
    for (let chunk = 0; chunk < 7; chunk++) {
      await t.run(async (ctx) => {
        for (let i = 0; i < 2_000; i++) {
          const n = chunk * 2_000 + i;
          const testTrace = n % 50 === 0;
          const spanCount = 1 + (n % 7);
          if (!testTrace) expected += spanCount;
          await ctx.db.insert("agentRuns", { projectId, runId: `r${index}-${n}`, status: "completed", startedAt: monthStart, createdAt: new Date(Date.parse(monthStart) + n * 1000).toISOString(), spanCount, totalCostUsd: 0, ...(testTrace ? { testTrace } : {}) });
        }
      });
    }
  }
  // A counter row starts the build from stored runs; run the steps until every project is complete.
  for (const projectId of projectIds) {
    await t.run((ctx) => ctx.db.insert("monthlySpans", { projectId, monthStart, spans: 0, complete: false }));
    for (let step = 0; step < 20; step++) if ((await t.mutation(internal.monthlySpans.backfillStep, { projectId, monthStart })).done) break;
  }
  const usage = await owner.query(api.billing.getMyUsage, {});
  expect(usage).toMatchObject({ spans: expected, truncated: false });
  // Complete counters are what is read: deleting every run changes nothing.
  await t.run(async (ctx) => { for (const run of await ctx.db.query("agentRuns").collect()) await ctx.db.delete(run._id); });
  expect((await owner.query(api.billing.getMyUsage, {}))?.spans).toBe(expected);
}, 120_000);

test("spans arriving while the counter is being built are counted exactly once", async () => {
  process.env.EVALUATION_INTERNAL_SECRET = "server-secret-for-tests";
  const t = convexTest(schema, modules);
  const projectId = await t.run((ctx) => ctx.db.insert("projects", { name: "A", clerkUserId: "o", ownerId: "o" }));
  const owner = t.withIdentity({ subject: "o" });
  const monthStart = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1)).toISOString();
  const at = (n: number) => new Date(Date.parse(monthStart) + n * 1000).toISOString();
  await t.run(async (ctx) => { for (let n = 0; n < 5; n++) await ctx.db.insert("agentRuns", { projectId, runId: `old${n}`, status: "completed", startedAt: at(n), createdAt: at(n), spanCount: 2, totalCostUsd: 0 }); });
  const send = (runId: string, n: number) => t.mutation(api.agentRuns.upsertRunFromSpan, { serverSecret: "server-secret-for-tests", runId, projectId, costUsd: 0, spanType: "llm", createdAt: at(n) });
  await send("old0", 100); // first span of the month creates the counter row, before any backfill
  await send("new1", 200); // a new run before the backfill ran: left to the backfill
  await t.mutation(internal.monthlySpans.backfillStep, { projectId, monthStart });
  await send("old1", 300); // after completion: counted by the span itself
  const usage = await owner.query(api.billing.getMyUsage, {});
  expect(usage?.spans).toBe(5 * 2 + 3);
});

const SYNC = "sync-secret-for-tests";
const accountOf = (t: { run: (fn: (ctx: MutationCtx) => Promise<Doc<"billingAccounts"> | null>) => Promise<Doc<"billingAccounts"> | null> }, ownerId: string) =>
  t.run((ctx) => ctx.db.query("billingAccounts").withIndex("by_ownerId", (q) => q.eq("ownerId", ownerId)).unique());

test("a second live subscription never replaces the account's current one", async () => {
  process.env.STRIPE_SYNC_SECRET = SYNC;
  const t = convexTest(schema, modules);
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  const p1 = await t.run((ctx) => ctx.db.insert("projects", { name: "One", clerkOrgId: "org", clerkUserId: "owner", planTier: "pro", stripeCustomerId: "cus_1", stripeSubscriptionId: "sub_1", stripeSubscriptionStatus: "active" }));
  const p2 = await t.run((ctx) => ctx.db.insert("projects", { name: "Two", clerkOrgId: "org", clerkUserId: "owner", planTier: "team", stripeCustomerId: "cus_1", stripeSubscriptionId: "sub_2", stripeSubscriptionStatus: "active" }));
  const event = (projectId: typeof p1, sub: string, planTier: "pro" | "team") =>
    t.mutation(api.billing.syncSubscription, { syncSecret: SYNC, projectId, ignoreMissing: true, stripeCustomerId: "cus_1", stripeSubscriptionId: sub, status: "active", planTier, eventCreated: 1_000 });
  await event(p1, "sub_1", "pro");
  await event(p2, "sub_2", "team");
  const account = await accountOf(t, "owner");
  expect(account?.stripeSubscriptionId).toBe("sub_1");
  expect(account?.planTier).toBe("pro");
  expect((await t.run((ctx) => ctx.db.get(p2)))?.stripeSubscriptionId).toBe("sub_2");
  expect((await t.run((ctx) => ctx.db.get(p1)))?.stripeSubscriptionId).toBeUndefined();
  error.mockRestore();
});

test("attachCustomer rejects a wrong sync secret and links the customer with the right one", async () => {
  process.env.STRIPE_SYNC_SECRET = SYNC;
  const t = convexTest(schema, modules);
  await expect(t.mutation(api.billing.attachCustomer, { syncSecret: "wrong", ownerId: "owner", stripeCustomerId: "cus_x" })).rejects.toThrow("Invalid billing sync secret");
  expect(await accountOf(t, "owner")).toBeNull();
  await t.mutation(api.billing.attachCustomer, { syncSecret: SYNC, ownerId: "owner", stripeCustomerId: "cus_x" });
  expect((await accountOf(t, "owner"))?.stripeCustomerId).toBe("cus_x");
});

test("an event carrying an owner lands on that owner's account even when another account holds the customer id", async () => {
  process.env.STRIPE_SYNC_SECRET = SYNC;
  const t = convexTest(schema, modules);
  await t.run((ctx) => ctx.db.insert("billingAccounts", { ownerId: "victim", planTier: "free", stripeCustomerId: "cus_shared", updatedAt: 0 }));
  await t.mutation(api.billing.syncSubscription, { syncSecret: SYNC, ownerId: "payer", stripeCustomerId: "cus_shared", stripeSubscriptionId: "sub_p", status: "active", planTier: "pro" });
  expect((await accountOf(t, "payer"))?.planTier).toBe("pro");
  expect((await accountOf(t, "victim"))?.planTier).toBe("free");
});

test("deleteProject hands a legacy plan to the account, and returns the subscription to cancel only when it cannot move", async () => {
  const t = convexTest(schema, modules);
  const owner = t.withIdentity({ subject: "owner", orgId: "org" });
  const legacy = (name: string, sub: string) =>
    t.run((ctx) => ctx.db.insert("projects", { name, clerkOrgId: "org", clerkUserId: "owner", planTier: "pro", stripeCustomerId: "cus_1", stripeSubscriptionId: sub, stripeSubscriptionStatus: "active" }));
  const remove = (projectId: Awaited<ReturnType<typeof legacy>>, name: string) => owner.mutation(api.projects.deleteProject, { projectId, confirmationName: name, confirmationWord: "DELETE" });
  const first = await legacy("First", "sub_1");
  expect(await remove(first, "First")).toEqual({ cancelSubscriptionId: null });
  expect((await accountOf(t, "owner"))?.stripeSubscriptionId).toBe("sub_1");
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  const extra = await legacy("Extra", "sub_2");
  expect(await remove(extra, "Extra")).toEqual({ cancelSubscriptionId: "sub_2" });
  expect((await accountOf(t, "owner"))?.stripeSubscriptionId).toBe("sub_1");
  error.mockRestore();
});
test("monthly backfill finishes when one timestamp spans a full page", async () => {
  const t = convexTest(schema, modules);
  const monthStart = new Date().toISOString().slice(0,7) + "-01T00:00:00.000Z";
  const projectId = await t.run(async (ctx) => {
    const projectId = await ctx.db.insert("projects", { name: "Same time", clerkUserId: "busy", ownerId: "busy" });
    await ctx.db.insert("monthlySpans", {projectId, monthStart, spans: 0, complete: false});
    for (let i=0;i<1501;i++) await ctx.db.insert("agentRuns", {projectId, runId: String(i), status: "completed", startedAt: monthStart, createdAt: monthStart, spanCount: 1, totalCostUsd: 0});
    return projectId;
  });
  for (let step=0;step<3;step++) {
    if ((await t.mutation(internal.monthlySpans.backfillStep,{projectId,monthStart})).done) break;
  }
  expect(await t.run(ctx=>ctx.db.query("monthlySpans").unique())).toMatchObject({complete:true,spans:1501});
});

test("Stripe ids reach only the queries the web server uses, not the ones pages read", async () => {
  const t = convexTest(schema, modules);
  const ids = { stripeCustomerId: "cus_secret", stripeSubscriptionId: "sub_secret", stripePriceId: "price_secret", aiCheckLevelSubscriptionId: "sub_level_secret" };
  const projectId = await t.run((ctx) => ctx.db.insert("projects", { name: "Paid", clerkOrgId: "org", clerkUserId: "owner", ownerId: "owner", planTier: "pro", stripeSubscriptionStatus: "trialing", subscriptionCurrentPeriodEnd: 5, ...ids }));
  for (const [subject, orgRole] of [["owner", "org:owner"], ["someone", "org:admin"], ["someone", "member"], ["someone", "annotator"], ["someone", "viewer"]] as const) {
    const person = t.withIdentity({ subject, orgId: "org", orgRole });
    const settings = await person.query(api.projects.getProjectSettings, { projectId });
    const shown = [
      await person.query(api.projects.getProjectById, { projectId }), await person.query(api.projects.getProject, { projectId }), await person.query(api.projects.getById, { id: projectId }),
      await person.query(api.projects.getProjectsByOrg, {}), await person.query(api.projects.getProjectsByUserOrOrg, {}), await person.query(api.projects.getProjectManagementSummary, { projectId }),
      settings, await person.query(api.billing.getMyPlan, {}),
    ];
    expect(JSON.stringify(shown)).not.toMatch(/_secret/);
    expect(shown[0]).toMatchObject({ planTier: "pro", stripeSubscriptionStatus: "trialing", subscriptionCurrentPeriodEnd: 5 });
    const admin = /owner|admin/.test(orgRole);
    expect(settings === null).toBe(!admin);
    const forServer = await person.query(api.projects.getProjectForAdmin, { projectId });
    const { aiCheckLevelSubscriptionId, ...planIds } = ids;
    // The plan's ids reach only the person who owns the project, so no other admin can open their billing portal.
    if (!admin) expect(forServer).toBeNull();
    else if (subject === "owner") expect(forServer).toMatchObject(ids);
    else expect(forServer).toMatchObject({ aiCheckLevelSubscriptionId, ...Object.fromEntries(Object.keys(planIds).map((id) => [id, null])) });
    if (admin) expect(JSON.stringify(await person.query(api.projectData.exportProject, { projectId }))).not.toMatch(/_secret/);
  }
});

test("getMyPlan says whether there is a customer and a running subscription for free, paid, cancelled and older project plans", async () => {
  const t = convexTest(schema, modules);
  await t.run(async (ctx) => {
    await ctx.db.insert("billingAccounts", { ownerId: "paid", planTier: "team", stripeCustomerId: "cus_1", stripeSubscriptionId: "sub_1", stripeSubscriptionStatus: "active", updatedAt: 1 });
    await ctx.db.insert("billingAccounts", { ownerId: "ended", planTier: "free", stripeCustomerId: "cus_2", stripeSubscriptionId: "sub_2", stripeSubscriptionStatus: "canceled", updatedAt: 1 });
    await ctx.db.insert("billingAccounts", { ownerId: "started", stripeCustomerId: "cus_3", updatedAt: 1 });
    await ctx.db.insert("projects", { name: "Older", clerkOrgId: "org", clerkUserId: "older", planTier: "pro", stripeCustomerId: "cus_4", stripeSubscriptionId: "sub_4", stripeSubscriptionStatus: "active" });
  });
  const plan = (subject: string) => t.withIdentity({ subject }).query(api.billing.getMyPlan, {});
  expect(await plan("new")).toMatchObject({ planTier: "free", hasCustomer: false, hasSubscription: false, trialAvailable: true });
  expect(await plan("paid")).toMatchObject({ planTier: "team", hasCustomer: true, hasSubscription: true, trialAvailable: false });
  expect(await plan("ended")).toMatchObject({ planTier: "free", hasCustomer: true, hasSubscription: false, stripeSubscriptionStatus: "canceled", trialAvailable: false });
  expect(await plan("started")).toMatchObject({ planTier: "free", hasCustomer: true, hasSubscription: false, trialAvailable: true });
  expect(await plan("older")).toMatchObject({ planTier: "pro", hasCustomer: true, hasSubscription: true });
  expect(await t.query(api.billing.getMyPlan, {})).toBeNull();
});

test("a running plan is found behind an ended one, on the account or on an older project", async () => {
  const t = convexTest(schema, modules);
  const project = (clerkUserId: string, id: string, status: string) => ({ name: id, clerkOrgId: "org", clerkUserId, planTier: "pro" as const, stripeCustomerId: `cus_${id}`, stripeSubscriptionId: `sub_${id}`, stripeSubscriptionStatus: status });
  await t.run(async (ctx) => {
    await ctx.db.insert("billingAccounts", { ownerId: "a", planTier: "free", stripeCustomerId: "cus_a", stripeSubscriptionId: "sub_a", stripeSubscriptionStatus: "canceled", updatedAt: 1 });
    await ctx.db.insert("projects", project("a", "a_live", "active"));
    await ctx.db.insert("projects", project("b", "b_ended", "canceled"));
    await ctx.db.insert("projects", project("b", "b_live", "active"));
    await ctx.db.insert("billingAccounts", { ownerId: "c", planTier: "free", stripeCustomerId: "cus_c", stripeSubscriptionId: "sub_c", stripeSubscriptionStatus: "canceled", updatedAt: 1 });
    await ctx.db.insert("projects", project("c", "c_ended", "canceled"));
  });
  const mine = (subject: string) => t.withIdentity({ subject }).query(api.billing.getMyBillingAccount, {});
  // The customer goes with the running plan, so the portal shows that plan.
  expect(await mine("a")).toMatchObject({ planTier: "pro", stripeCustomerId: "cus_a_live", stripeSubscriptionId: "sub_a_live", stripeSubscriptionStatus: "active", trialAvailable: false });
  expect(await mine("b")).toMatchObject({ planTier: "pro", stripeCustomerId: "cus_b_live", stripeSubscriptionId: "sub_b_live", stripeSubscriptionStatus: "active" });
  expect(await mine("c")).toMatchObject({ planTier: "free", stripeCustomerId: "cus_c", stripeSubscriptionId: "sub_c", stripeSubscriptionStatus: "canceled" });
});

test("a late checkout message for an older plan leaves the account on its current one", async () => {
  process.env.STRIPE_SYNC_SECRET = SYNC;
  const t = convexTest(schema, modules);
  const sync = (stripeSubscriptionId: string, status?: string) => t.mutation(api.billing.syncSubscription, { syncSecret: SYNC, ownerId: "owner", stripeCustomerId: "cus_1", stripeSubscriptionId, status, planTier: status ? "pro" : undefined });
  await sync("sub_old", "canceled");
  await sync("sub_new", "active");
  await sync("sub_old");
  expect(await accountOf(t, "owner")).toMatchObject({ stripeSubscriptionId: "sub_new", planTier: "pro" });
});

test("an account whose first payment expired can choose a plan again", async () => {
  const t = convexTest(schema, modules);
  await t.run((ctx) => ctx.db.insert("billingAccounts", { ownerId: "owner", planTier: "free", stripeCustomerId: "cus_1", stripeSubscriptionId: "sub_1", stripeSubscriptionStatus: "incomplete_expired", updatedAt: 1 }));
  expect(await t.withIdentity({ subject: "owner" }).query(api.billing.getMyPlan, {})).toMatchObject({ hasSubscription: false, hasCustomer: true });
  await t.run(async (ctx) => { const row = (await ctx.db.query("billingAccounts").first())!; await ctx.db.patch(row._id, { stripeSubscriptionStatus: "incomplete" }); });
  expect(await t.withIdentity({ subject: "owner" }).query(api.billing.getMyPlan, {})).toMatchObject({ hasSubscription: false });
});

test("the delete box says what happens to the plans around a project", async () => {
  const t = convexTest(schema, modules);
  const add = (name: string, extra: Partial<Doc<"projects">> = {}) => t.run((ctx) => ctx.db.insert("projects", { name, clerkOrgId: "org", clerkUserId: "owner", ownerId: "owner", ...extra }));
  const notice = (projectId: Id<"projects">, subject = "owner", orgRole = "org:owner") => t.withIdentity({ subject, orgId: "org", orgRole }).query(api.billing.getDeleteNotice, { projectId });
  const nothing = { planLeft: null, endsOldPlan: false, endsAiChecks: false };
  const first = await add("First");
  expect(await notice(first)).toEqual(nothing);
  const accountId = await t.run((ctx) => ctx.db.insert("billingAccounts", { ownerId: "owner", planTier: "pro", stripeCustomerId: "cus_1", stripeSubscriptionId: "sub_1", stripeSubscriptionStatus: "active", updatedAt: 1 }));
  expect(await notice(first)).toEqual({ ...nothing, planLeft: "pro" });
  // Another admin is not told about the owner's plan, and people who cannot delete the project get nothing.
  expect(await notice(first, "colleague", "org:admin")).toEqual(nothing);
  expect(await notice(first, "colleague", "member")).toBeNull();
  // An old plan of its own cannot move to an account that already has one, so it ends with the project.
  const second = await add("Second", { stripeSubscriptionId: "sub_2", stripeSubscriptionStatus: "active", planTier: "pro", aiCheckLevel: 5_000, aiCheckLevelSubscriptionId: "sub_level" });
  expect(await notice(first)).toEqual(nothing);
  expect(await notice(second)).toEqual({ planLeft: null, endsOldPlan: true, endsAiChecks: true });
  await t.run((ctx) => ctx.db.delete(first));
  await t.run((ctx) => ctx.db.patch(accountId, { stripeSubscriptionStatus: "canceled", planTier: "free" }));
  // Now the old plan moves to the account and stays on.
  expect(await notice(second)).toEqual({ planLeft: "pro", endsOldPlan: false, endsAiChecks: true });
  await t.run((ctx) => ctx.db.patch(second, { cancelAtPeriodEnd: true }));
  expect((await notice(second))?.planLeft).toBeNull();
});

test("getMyUsage still says there is a plan to manage when the last project is gone", async () => {
  const t = convexTest(schema, modules);
  const owner = t.withIdentity({ subject: "owner" });
  await t.run((ctx) => ctx.db.insert("billingAccounts", { ownerId: "owner", planTier: "pro", stripeCustomerId: "cus_1", stripeSubscriptionId: "sub_1", stripeSubscriptionStatus: "active", updatedAt: 1 }));
  const projectId = await t.run((ctx) => ctx.db.insert("projects", { name: "Last", clerkUserId: "owner", ownerId: "owner" }));
  expect(await owner.query(api.billing.getMyUsage, {})).toMatchObject({ projects: 1, billingProjectId: projectId });
  await owner.mutation(api.projects.deleteProject, { projectId, confirmationName: "Last", confirmationWord: "DELETE" });
  expect(await owner.query(api.billing.getMyUsage, {})).toMatchObject({ projects: 0, billingProjectId: null, planTier: "pro", hasCustomer: true, hasSubscription: true, cancelAtPeriodEnd: false });
});
