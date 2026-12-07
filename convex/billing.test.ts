import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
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
