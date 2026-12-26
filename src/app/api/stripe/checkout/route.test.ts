import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sessionsCreate = vi.fn();
const customersCreate = vi.fn();
const sessionsExpire = vi.fn();
const sessionsRetrieve = vi.fn();
let openSessions: { id: string; mode: string; metadata: Record<string, string> }[] = [];
let subscriptions: { id: string; status: string; metadata: Record<string, string> }[] = [];
const subscriptionsList = vi.fn();
async function* each<T>(items: T[]) { yield* items; }
const query = vi.fn();
const mutation = vi.fn();

vi.mock("@/lib/stripe", () => ({
  getStripe: () => ({ checkout: { sessions: { create: sessionsCreate, list: () => each(openSessions), expire: sessionsExpire, retrieve: sessionsRetrieve } }, subscriptions: { list: subscriptionsList }, customers: { create: customersCreate } }),
  stripePriceIds: { pro: { monthly: "price_pro_m", annual: "price_pro_a" }, team: { monthly: "price_team_m", annual: undefined } },
}));
vi.mock("@/lib/convex-server", () => ({ getAuthedConvexClient: async () => ({ query, mutation }) }));

const syncPlan = vi.hoisted(() => vi.fn());
vi.mock("@/lib/stripe-sync", () => ({ syncPlan }));

import { POST } from "./route";

function post(body: unknown, headers: Record<string, string> = {}) {
  return new Request("https://uncoil.dev/api/stripe/checkout", {
    method: "POST",
    headers: { host: "uncoil.dev", ...headers },
    body: JSON.stringify(body),
  });
}

describe("POST /api/stripe/checkout", () => {
  beforeEach(() => {
    vi.stubEnv("STRIPE_SECRET_KEY", ["sk", "test", "placeholder"].join("_"));
    vi.stubEnv("NEXT_PUBLIC_CONVEX_URL", "https://convex.test");
    syncPlan.mockResolvedValue({ synced: true });
    sessionsCreate.mockResolvedValue({ id: "cs_mine", url: "https://checkout.stripe.test/s" });
    openSessions = [];
    subscriptions = [];
    subscriptionsList.mockImplementation(() => each(subscriptions));
    sessionsExpire.mockResolvedValue({});
    customersCreate.mockResolvedValue({ id: "cus_new" });
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    vi.clearAllMocks();
    query.mockReset();
  });

  it("answers 503 when Stripe is not configured", async () => {
    vi.stubEnv("STRIPE_SECRET_KEY", "");
    expect((await POST(post({ plan: "pro", interval: "monthly" }))).status).toBe(503);
    expect(sessionsCreate).not.toHaveBeenCalled();
  });

  it("rejects plans and intervals outside the allow-list", async () => {
    for (const body of [{ plan: "enterprise", interval: "monthly" }, { plan: "pro", interval: "weekly" }, { plan: "pro" }, { plan: "__proto__", interval: "monthly" }]) {
      expect((await POST(post(body))).status, JSON.stringify(body)).toBe(400);
    }
    expect(sessionsCreate).not.toHaveBeenCalled();
  });

  it("ignores a price id sent by the client", async () => {
    await POST(post({ plan: "pro", interval: "monthly", price: "price_cheap" }));
    expect(sessionsCreate.mock.calls[0][0].line_items).toEqual([{ price: "price_pro_m", quantity: 1 }]);
  });

  it("answers 503 when the chosen plan has no configured price", async () => {
    const res = await POST(post({ plan: "team", interval: "annual" }));
    expect(res.status).toBe(503);
    expect(sessionsCreate).not.toHaveBeenCalled();
  });

  const account = (over: Record<string, unknown> = {}) => ({ ownerId: "user_1", stripeCustomerId: null, stripeSubscriptionId: null, stripeSubscriptionStatus: null, trialAvailable: true, ...over });

  it("refuses a second subscription on an account that already has an active one", async () => {
    query.mockResolvedValue(account({ stripeSubscriptionId: "sub_1", stripeSubscriptionStatus: "active", stripeCustomerId: "cus_1" }));
    const res = await POST(post({ projectId: "p1", plan: "pro", interval: "monthly" }));
    expect(res.status).toBe(409);
    expect(sessionsCreate).not.toHaveBeenCalled();
  });

  it("builds an account checkout with the allow-listed price, the owner in metadata and the billing page of the project it started from", async () => {
    query.mockResolvedValue(account({ stripeCustomerId: "cus_1" }));
    const res = await POST(post({ projectId: "p1", plan: "pro", interval: "annual" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ url: "https://checkout.stripe.test/s" });
    const args = sessionsCreate.mock.calls[0][0];
    expect(args.line_items).toEqual([{ price: "price_pro_a", quantity: 1 }]);
    expect(args.allow_promotion_codes).toBe(true);
    expect(args.customer).toBe("cus_1");
    expect(args.client_reference_id).toBe("user_1");
    expect(args.metadata).toMatchObject({ ownerId: "user_1", plan: "pro" });
    expect(args.subscription_data.metadata.ownerId).toBe("user_1");
    expect(args.success_url).toBe("https://uncoil.dev/dashboard/p1/billing?checkout=success");
    expect(args.cancel_url).toBe("https://uncoil.dev/dashboard/p1/billing?checkout=cancelled");
    expect(args.subscription_data.trial_period_days).toBe(7);
    expect(customersCreate).not.toHaveBeenCalled();
  });

  it("refuses a signed-in admin paying from a project someone else created", async () => {
    query.mockResolvedValueOnce(account({ stripeCustomerId: "cus_1" })).mockResolvedValueOnce({ ownerId: "someone_else", workspacePlanOwnerId: null });
    const res = await POST(post({ projectId: "p1", plan: "pro", interval: "monthly" }));
    expect(res.status).toBe(403);
    expect(sessionsCreate).not.toHaveBeenCalled();
  });

  it("does not sell a teammate a plan for a project the workspace owner's plan covers", async () => {
    query.mockResolvedValueOnce(account({ stripeCustomerId: "cus_1" })).mockResolvedValueOnce({ ownerId: "user_1", workspacePlanOwnerId: "boss" });
    const res = await POST(post({ projectId: "p1", plan: "pro", interval: "monthly" }));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/already covers this project/);
    expect(sessionsCreate).not.toHaveBeenCalled();
  });

  it("needs no project: it returns to the dashboard", async () => {
    query.mockResolvedValue(account({ stripeCustomerId: "cus_1" }));
    await POST(post({ plan: "pro", interval: "monthly" }));
    const args = sessionsCreate.mock.calls[0][0];
    expect(args.success_url).toBe("https://uncoil.dev/dashboard/projects?checkout=success");
    expect(args.cancel_url).toBe("https://uncoil.dev/pricing/checkout?plan=pro&interval=monthly&cancelled=1");
  });

  it("creates a customer for the account and attaches it when there is none", async () => {
    query.mockResolvedValue(account());
    await POST(post({ projectId: "p1", plan: "pro", interval: "monthly" }));
    expect(customersCreate).toHaveBeenCalledOnce();
    expect(customersCreate.mock.calls[0][1]).toEqual({ idempotencyKey: expect.stringMatching(/user_1$/) });
    expect(mutation).toHaveBeenCalledWith(expect.anything(), { syncSecret: expect.any(String), ownerId: "user_1", stripeCustomerId: "cus_new" });
    expect(sessionsCreate.mock.calls[0][0].customer).toBe("cus_new");
  });

  it("skips the trial for an account that had a subscription before", async () => {
    query.mockResolvedValue(account({ stripeCustomerId: "cus_1", stripeSubscriptionId: "sub_old", stripeSubscriptionStatus: "canceled", trialAvailable: false }));
    await POST(post({ projectId: "p1", plan: "pro", interval: "monthly" }));
    expect(sessionsCreate.mock.calls[0][0].subscription_data.trial_period_days).toBeUndefined();
  });

  it("lets a guest pay first without creating a customer or linking an account", async () => {
    query.mockResolvedValue(null);
    const res = await POST(post({ plan: "team", interval: "monthly" }));
    expect(res.status).toBe(200);
    expect(mutation).not.toHaveBeenCalled();
    expect(customersCreate).not.toHaveBeenCalled();
    const args = sessionsCreate.mock.calls[0][0];
    expect(args.metadata.guest).toBe("1");
    expect(args.client_reference_id).toBeUndefined();
    expect(args.success_url).toBe("https://uncoil.dev/pricing/checkout/welcome?session_id={CHECKOUT_SESSION_ID}");
    expect(args.cancel_url).toBe("https://uncoil.dev/pricing");
  });

  const returning = () => account({ stripeCustomerId: "cus_1", stripeSubscriptionId: "sub_old", stripeSubscriptionStatus: "canceled", trialAvailable: false });
  const buy = () => POST(post({ projectId: "p1", plan: "pro", interval: "monthly" }));

  it("asks Stripe first, so a plan paid a moment ago is not sold twice", async () => {
    query.mockResolvedValue(returning());
    for (const status of ["trialing", "active", "past_due", "unpaid", "paused", "incomplete"]) {
      subscriptions = [{ id: "sub_new", status, metadata: { ownerId: "user_1" } }];
      expect((await buy()).status, status).toBe(409);
    }
    expect(sessionsCreate).not.toHaveBeenCalled();
    subscriptions = [{ id: "a", status: "canceled", metadata: {} }, { id: "b", status: "incomplete_expired", metadata: {} }, { id: "c", status: "active", metadata: { kind: "ai_checks_level" } }];
    expect((await buy()).status).toBe(200);
  });

  it("says that a payment did not finish, unless a real plan is running too", async () => {
    query.mockResolvedValue(returning());
    subscriptions = [{ id: "a", status: "incomplete", metadata: {} }];
    expect((await (await buy()).json()).error).toMatch(/did not finish/);
    subscriptions.push({ id: "b", status: "active", metadata: {} });
    expect((await (await buy()).json()).error).toMatch(/already have a plan/);
  });

  it("saves a plan Stripe has but we don't show, and lets a try after an unfinished payment reach Stripe's answer", async () => {
    query.mockResolvedValue(returning());
    subscriptions = [{ id: "sub_new", status: "active", metadata: { ownerId: "user_1" } }];
    await buy();
    expect(syncPlan).toHaveBeenCalledWith(expect.anything(), "sub_new");
    query.mockResolvedValue(account({ stripeCustomerId: "cus_1", stripeSubscriptionId: "sub_new", stripeSubscriptionStatus: "incomplete" }));
    subscriptions = [{ id: "sub_new", status: "incomplete", metadata: {} }];
    expect((await (await buy()).json()).error).toMatch(/did not finish/);
    subscriptions = [{ id: "sub_new", status: "incomplete_expired", metadata: {} }];
    expect((await buy()).status).toBe(200);
  });

  it("opens no checkout when Stripe cannot say whether there is a plan", async () => {
    query.mockResolvedValue(returning());
    subscriptionsList.mockImplementation(() => { throw new Error("down"); });
    expect((await buy()).status).toBe(502);
    expect(sessionsCreate).not.toHaveBeenCalled();
  });

  it("closes the person's other plan checkouts and leaves AI check ones open", async () => {
    query.mockResolvedValue(returning());
    openSessions = [
      { id: "cs_mine", mode: "subscription", metadata: { plan: "pro" } },
      { id: "cs_tab", mode: "subscription", metadata: { plan: "team" } },
      { id: "cs_level", mode: "subscription", metadata: { kind: "ai_checks_level" } },
      { id: "cs_pack", mode: "payment", metadata: { kind: "ai_checks" } },
    ];
    expect((await buy()).status).toBe(200);
    expect(sessionsExpire.mock.calls).toEqual([["cs_tab"]]);
  });

  it("hands out no checkout when another tab was paid while this one was opening", async () => {
    query.mockResolvedValue(returning());
    openSessions = [{ id: "cs_tab", mode: "subscription", metadata: {} }];
    sessionsExpire.mockImplementation(async (id: string) => {
      if (id === "cs_mine") return {};
      subscriptions = [{ id: "sub_tab", status: "active", metadata: {} }];
      throw new Error("Only open sessions can be expired");
    });
    sessionsRetrieve.mockResolvedValue({ status: "complete" });
    expect((await buy()).status).toBe(409);
    expect(sessionsExpire).toHaveBeenLastCalledWith("cs_mine");
  });

  it("closes its own checkout and fails when another one cannot be closed", async () => {
    query.mockResolvedValue(returning());
    openSessions = [{ id: "cs_tab", mode: "subscription", metadata: {} }];
    sessionsExpire.mockImplementation(async (id: string) => { if (id === "cs_tab") throw new Error("down"); return {}; });
    sessionsRetrieve.mockResolvedValue({ status: "open" });
    expect((await buy()).status).toBe(502);
    expect(sessionsExpire).toHaveBeenLastCalledWith("cs_mine");
  });

  it("surfaces a Stripe failure as 502", async () => {
    sessionsCreate.mockRejectedValue(new Error("boom"));
    const res = await POST(post({ plan: "pro", interval: "monthly" }));
    expect(res.status).toBe(502);
  });
});
