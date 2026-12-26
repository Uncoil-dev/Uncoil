import Stripe from "stripe";
import { beforeEach, describe, expect, test, vi } from "vitest";

// The configured prices are read once, when the route's modules load.
vi.hoisted(() => {
  process.env.STRIPE_PRICE_PRO_MONTHLY = "price_pro_m";
  process.env.STRIPE_PRICE_TEAM_MONTHLY = "price_team_m";
});
vi.mock("server-only", () => ({}));
const mutation = vi.fn();
const subscriptionsCancel = vi.fn();
const subscriptionsRetrieve = vi.fn();
const pricesRetrieve = vi.fn();
const subscriptionsUpdate = vi.fn();
vi.mock("@/lib/stripe", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/stripe")>();
  return {
    ...actual,
    getStripe: () => {
      const stripe = actual.getStripe();
      stripe.subscriptions.cancel = subscriptionsCancel as never;
      stripe.subscriptions.retrieve = subscriptionsRetrieve as never;
      stripe.prices.retrieve = pricesRetrieve as never;
      stripe.subscriptions.update = subscriptionsUpdate as never;
      return stripe;
    },
  };
});
vi.mock("convex/browser", () => ({ ConvexHttpClient: class { mutation = mutation; } }));

const SECRET = "whsec_test_xxxxxxxxxxxx";

const subscriptionEvent = {
  id: "evt_test_1",
  object: "event",
  type: "customer.subscription.updated",
  data: { object: { id: "sub_1", customer: "cus_1", status: "active", cancel_at_period_end: false, metadata: { projectId: "p1" }, items: { data: [] } } },
};

function topupEvent(type: string, paymentStatus: string) {
  return { id: "evt_topup", object: "event", type, data: { object: { id: "cs_topup", customer: "cus_1", mode: "payment", payment_intent: "pi_topup", payment_status: paymentStatus, client_reference_id: "p1", metadata: { projectId: "p1", kind: "ai_checks", pack: "10k", checks: "10000" } } } };
}

/** Stripe holds exactly what the event says, unless a test sets something newer. */
function signedRequest(event: { id: string; object: string; type: string; created?: number; data: { object: object } } = subscriptionEvent) {
  subscriptionsRetrieve.mockResolvedValue(event.data.object);
  const payload = JSON.stringify(event);
  const signature = Stripe.webhooks.generateTestHeaderString({ payload, secret: SECRET });
  return new Request("http://localhost/api/stripe/webhook", { method: "POST", body: payload, headers: { "stripe-signature": signature } });
}

describe("stripe webhook", () => {
  beforeEach(() => {
    mutation.mockReset();
    subscriptionsCancel.mockReset();
    subscriptionsRetrieve.mockReset();
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_xxxxxxxxxxxx");
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", SECRET);
    vi.stubEnv("STRIPE_SYNC_SECRET", "sync_xxxxxxxxxxxx");
    vi.stubEnv("NEXT_PUBLIC_CONVEX_URL", "https://example.convex.cloud");
  });

  test("acknowledges an event whose project no longer exists", async () => {
    mutation.mockResolvedValue({ synced: false });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { POST } = await import("./route");
    const res = await POST(signedRequest());
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ skipped: "project-not-found" });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("evt_test_1"));
  });

  test("treats a portal cancel (cancel_at set, cancel_at_period_end false) as cancelling", async () => {
    mutation.mockResolvedValue({ synced: true, cancelAiCheckLevels: [] });
    const { POST } = await import("./route");
    const event = { ...subscriptionEvent, data: { object: { ...subscriptionEvent.data.object, status: "trialing", cancel_at: 1_797_658_616 } } };
    expect((await POST(signedRequest(event))).status).toBe(200);
    expect(mutation).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ cancelAtPeriodEnd: true }));
  });

  test("a switch in the portal to an older Team price syncs the Team plan", async () => {
    pricesRetrieve.mockImplementation(async (id: string) => ({ id, product: id === "price_team_m" ? "prod_team" : "prod_pro" }));
    mutation.mockResolvedValue({ synced: true, cancelAiCheckLevels: [] });
    const { POST } = await import("./route");
    const event = { ...subscriptionEvent, data: { object: { ...subscriptionEvent.data.object, metadata: { ownerId: "user_1", plan: "pro" }, items: { data: [{ price: { id: "price_team_older_yearly", product: "prod_team" } }] } } } };
    expect((await POST(signedRequest(event))).status).toBe(200);
    expect(mutation).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ planTier: "team", stripePriceId: "price_team_older_yearly" }));
  });

  test("lets transient failures surface so Stripe retries", async () => {
    mutation.mockRejectedValue(new Error("Convex unavailable"));
    const { POST } = await import("./route");
    await expect(POST(signedRequest())).rejects.toThrow("Convex unavailable");
  });

  test("a paid AI check top-up adds its pack once paid, and never touches the subscription", async () => {
    mutation.mockResolvedValue({ added: true });
    const { POST } = await import("./route");
    await POST(signedRequest(topupEvent("checkout.session.completed", "unpaid")));
    expect(mutation).not.toHaveBeenCalled();
    await POST(signedRequest(topupEvent("checkout.session.async_payment_succeeded", "paid")));
    expect(mutation).toHaveBeenCalledTimes(1);
    expect(mutation.mock.calls[0][1]).toEqual({ syncSecret: "sync_xxxxxxxxxxxx", projectId: "p1", pack: "10k", checks: 10_000, stripeCheckoutSessionId: "cs_topup", stripePaymentIntentId: "pi_topup" });
  });

  test("a refund takes back the refunded share of a top-up", async () => {
    mutation.mockResolvedValue(undefined);
    const { POST } = await import("./route");
    const res = await POST(signedRequest({ id: "evt_refund", object: "event", type: "charge.refunded", data: { object: { id: "ch_1", payment_intent: "pi_topup", amount: 1000, amount_refunded: 250, metadata: {} } } }));
    expect(res.status).toBe(200);
    expect(mutation.mock.calls[0][1]).toEqual({ syncSecret: "sync_xxxxxxxxxxxx", stripePaymentIntentId: "pi_topup", refundedShare: 0.25 });
  });

  test("a monthly AI check level subscription syncs the level and never replaces the plan subscription", async () => {
    mutation.mockResolvedValue({ synced: true });
    const { POST } = await import("./route");
    const metadata = { projectId: "p1", kind: "ai_checks_level" };
    await POST(signedRequest({ id: "evt_lvl_checkout", object: "event", type: "checkout.session.completed", data: { object: { id: "cs_lvl", customer: "cus_1", mode: "subscription", subscription: "sub_level", client_reference_id: "p1", metadata } } }));
    expect(mutation).not.toHaveBeenCalled();
    await POST(signedRequest({ id: "evt_lvl", object: "event", created: 1_800_000_000, type: "customer.subscription.updated", data: { object: { id: "sub_level", customer: "cus_1", status: "active", cancel_at_period_end: false, metadata, items: { data: [{ price: { id: "price_x", unit_amount: 1_500 } }] } } } }));
    expect(mutation).toHaveBeenCalledTimes(1);
    expect(mutation.mock.calls[0][1]).toEqual({ syncSecret: "sync_xxxxxxxxxxxx", projectId: "p1", stripeSubscriptionId: "sub_level", status: "active", level: 20_000, stoppedOnFree: false });
  });

  test("an AI check level paid for a project deleted here is stopped, and Stripe resends the message until that works", async () => {
    const { POST } = await import("./route");
    const event = { id: "evt_late", object: "event", type: "customer.subscription.updated", data: { object: { id: "sub_late", customer: "cus_1", status: "active", cancel_at_period_end: false, metadata: { projectId: "p1", kind: "ai_checks_level" }, items: { data: [] } } } };
    subscriptionsRetrieve.mockResolvedValue({ status: "active", cancel_at_period_end: false });
    mutation.mockResolvedValue({ synced: false, projectDeleted: false });
    expect((await POST(signedRequest(event))).status).toBe(200);
    expect(subscriptionsUpdate).not.toHaveBeenCalled();
    mutation.mockResolvedValue({ synced: false, projectDeleted: true });
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    subscriptionsUpdate.mockRejectedValueOnce(new Error("stripe down"));
    expect((await POST(signedRequest(event))).status).toBe(500);
    error.mockRestore();
    expect((await POST(signedRequest(event))).status).toBe(200);
    expect(subscriptionsUpdate).toHaveBeenLastCalledWith("sub_late", { cancel_at_period_end: true }, expect.anything());
  });

  test("a disputed top-up payment takes all of its unused checks back", async () => {
    mutation.mockResolvedValue(undefined);
    const { POST } = await import("./route");
    await POST(signedRequest({ id: "evt_dispute", object: "event", type: "charge.dispute.created", data: { object: { id: "dp_1", payment_intent: "pi_topup", metadata: {} } } }));
    expect(mutation.mock.calls[0][1]).toEqual({ syncSecret: "sync_xxxxxxxxxxxx", stripePaymentIntentId: "pi_topup", refundedShare: 1 });
  });

  test("a subscription event passes the buyer's ownerId on and cancels the AI check levels the sync ends", async () => {
    mutation.mockResolvedValue({ synced: true, cancelAiCheckLevels: ["sub_level_a", "sub_level_b"] });
    subscriptionsCancel.mockResolvedValue({});
    const { POST } = await import("./route");
    const event = { ...subscriptionEvent, id: "evt_owner", data: { object: { ...subscriptionEvent.data.object, status: "canceled", metadata: { ownerId: "user_1" } } } };
    expect((await POST(signedRequest(event))).status).toBe(200);
    expect(mutation.mock.calls[0][1]).toMatchObject({ ownerId: "user_1", projectId: undefined, stripeSubscriptionId: "sub_1", status: "canceled" });
    expect(subscriptionsCancel.mock.calls.map((call) => call[0])).toEqual(["sub_level_a", "sub_level_b"]);
  });
});
