import { convexTest } from "convex-test";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api, components, internal } from "./_generated/api";
import authSchema from "./betterAuth/schema";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const start = Date.UTC(2026, 11, 22, 10);

/** The emails handed to the stand-in provider, and the status it answers with. */
let sent: { to: string[]; subject: string }[];
let answer: number;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: start });
  vi.stubEnv("STRIPE_SYNC_SECRET", "sync-secret-for-tests");
  vi.stubEnv("RESEND_API_KEY", "test-key");
  vi.stubEnv("BREVO_API_KEY", "");
  vi.spyOn(console, "error").mockImplementation(() => {});
  sent = [];
  answer = 200;
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    if (answer === 200) sent.push(JSON.parse(String(init.body)));
    return new Response("{}", { status: answer });
  }));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

async function payer() {
  const t = convexTest(schema, modules);
  t.registerComponent("betterAuth", authSchema, import.meta.glob("./betterAuth/**/*.ts"));
  const user = (await t.run((ctx) => ctx.runMutation(components.betterAuth.adapter.create, {
    input: { model: "user", data: { name: "Pat", email: "pat@example.test", emailVerified: true, createdAt: start, updatedAt: start } },
  }))) as { _id: string };
  let created = 0;
  const stripe = (status: string) => t.mutation(api.billing.syncSubscription, { syncSecret: "sync-secret-for-tests", ownerId: user._id, stripeCustomerId: "cus_1", stripeSubscriptionId: "sub_1", status, planTier: "pro", eventCreated: ++created });
  const check = async (wait = 15 * MINUTE) => { vi.setSystemTime(Date.now() + wait); await t.action(internal.latePayment.emailAll, {}); };
  return { t, stripe, check, me: t.withIdentity({ subject: user._id }) };
}

test("a failed payment is shown to the payer at once and emailed once, however often Stripe repeats it", async () => {
  const { t, stripe, check, me } = await payer();
  await stripe("active");
  expect(await me.query(api.latePayment.mine, {})).toBeNull();
  await stripe("past_due");
  expect(await me.query(api.latePayment.mine, {})).toEqual({ status: "past_due", planTier: "pro", pastDueSince: expect.any(Number) });
  expect(await t.withIdentity({ subject: "teammate" }).query(api.latePayment.mine, {})).toBeNull();
  expect(await t.query(api.latePayment.mine, {})).toBeNull();
  await check();
  await stripe("past_due");
  await check();
  await check(8 * DAY);
  expect(sent.map((email) => [email.to, email.subject])).toEqual([[["pat@example.test"], "Your Uncoil payment failed: you keep Pro until December 29, 2026"]]);
});

test("a payment that works clears the notice, stops an email not sent yet, and a later failure is told again", async () => {
  const { stripe, check, me } = await payer();
  await stripe("past_due");
  await check(5 * MINUTE);
  await stripe("active");
  expect(await me.query(api.latePayment.mine, {})).toBeNull();
  await check();
  expect(sent).toHaveLength(0);
  vi.setSystemTime(start + 30 * DAY);
  await stripe("past_due");
  await check();
  expect(sent.map((email) => email.subject)).toEqual(["Your Uncoil payment failed: you keep Pro until January 28, 2027"]);
});

test("no email goes out when the payment works between the check and the send", async () => {
  const { t, stripe } = await payer();
  await stripe("past_due");
  vi.setSystemTime(start + 15 * MINUTE);
  const [item] = await t.query(internal.latePayment.due, {});
  await stripe("active");
  expect(await t.mutation(internal.latePayment.claim, item)).toBeNull();
});

test("two checks at once send one email, and a provider that never answered is not asked again", async () => {
  const { t, stripe, check } = await payer();
  await stripe("past_due");
  vi.setSystemTime(start + 15 * MINUTE);
  const [item] = await t.query(internal.latePayment.due, {});
  expect(await t.mutation(internal.latePayment.claim, item)).not.toBeNull();
  expect(await t.mutation(internal.latePayment.claim, item)).toBeNull();
  await t.mutation(internal.latePayment.release, item);
  const answers = vi.fn(async () => { throw new Error("no answer"); });
  vi.stubGlobal("fetch", answers);
  await check();
  const asked = answers.mock.calls.length;
  expect(asked).toBeGreaterThan(0);
  await check();
  expect(answers).toHaveBeenCalledTimes(asked);
});

test("accounts without an email address do not hold up the others", async () => {
  const { t, stripe, check } = await payer();
  await t.run(async (ctx) => { for (let i = 0; i < 50; i++) await ctx.db.insert("billingAccounts", { ownerId: `gone_${i}`, planTier: "pro", stripeSubscriptionStatus: "past_due", pastDueSince: start - DAY, updatedAt: start }); });
  await stripe("past_due");
  await check();
  await check();
  expect(sent).toHaveLength(1);
});

test("a busy provider is tried again, a refused address is not", async () => {
  const busy = await payer();
  await busy.stripe("past_due");
  answer = 429;
  await busy.check();
  answer = 200;
  await busy.check();
  expect(sent).toHaveLength(1);

  const refused = await payer();
  await refused.stripe("past_due");
  answer = 422;
  await refused.check();
  answer = 200;
  await refused.check();
  expect(sent).toHaveLength(1);
});
