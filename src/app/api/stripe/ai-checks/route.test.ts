import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sessionsCreate = vi.fn();
const customersCreate = vi.fn();
const subscriptionsRetrieve = vi.fn();
const subscriptionsUpdate = vi.fn();
const subscriptionsCancel = vi.fn();
const query = vi.fn();
const mutation = vi.fn();

vi.mock("@/lib/stripe", () => ({
  getStripe: () => ({ checkout: { sessions: { create: sessionsCreate } }, customers: { create: customersCreate }, subscriptions: { retrieve: subscriptionsRetrieve, update: subscriptionsUpdate, cancel: subscriptionsCancel } }),
}));
vi.mock("@/lib/convex-server", () => ({ getAuthedConvexClient: async () => ({ query, mutation }) }));

import { POST } from "./route";

function post(body: unknown) {
  return new Request("https://uncoil.dev/api/stripe/ai-checks", { method: "POST", headers: { host: "uncoil.dev" }, body: JSON.stringify(body) });
}

const sale = vi.hoisted(() => ({ on: true }));
vi.mock("@/lib/ai-check-packs", async (original) => Object.defineProperty({ ...await original<object>() }, "AI_CHECKS_ON_SALE", { get: () => sale.on }));

describe("POST /api/stripe/ai-checks", () => {
  beforeEach(() => {
    vi.stubEnv("STRIPE_SECRET_KEY", ["sk", "test", "placeholder"].join("_"));
    sessionsCreate.mockResolvedValue({ url: "https://checkout.stripe.test/s" });
    customersCreate.mockResolvedValue({ id: "cus_new" });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.clearAllMocks();
    query.mockReset();
    sale.on = true;
  });

  it("opens no checkout and raises no level while sales are off, but lowers and stops one", async () => {
    sale.on = false;
    query.mockResolvedValue({ name: "A", stripeCustomerId: "cus_1", planTier: "pro", aiCheckLevel: 20_000, aiCheckLevelSubscriptionId: "sub_level" });
    subscriptionsRetrieve.mockResolvedValue({ id: "sub_level", status: "active", items: { data: [{ id: "si_1", price: { product: "prod_1", unit_amount: 1_500 } }] } });
    for (const body of [{ pack: "10k" }, { level: 60_000 }]) expect((await POST(post({ projectId: "p1", ...body }))).status).toBe(409);
    expect(sessionsCreate).not.toHaveBeenCalled();
    expect(subscriptionsUpdate).not.toHaveBeenCalled();
    for (const level of [5_000, 0]) expect((await POST(post({ projectId: "p1", level }))).status).toBe(200);
    expect(subscriptionsCancel).toHaveBeenCalledWith("sub_level");
  });

  it("charges nothing while sales are off when the saved level is higher than what Stripe has", async () => {
    sale.on = false;
    query.mockResolvedValue({ name: "A", stripeCustomerId: "cus_1", planTier: "pro", aiCheckLevel: 20_000, aiCheckLevelSubscriptionId: "sub_level" });
    subscriptionsRetrieve.mockResolvedValue({ id: "sub_level", status: "active", items: { data: [{ id: "si_1", price: { product: "prod_1", unit_amount: 500 } }] } });
    expect((await POST(post({ projectId: "p1", level: 20_000 }))).status).toBe(409);
    subscriptionsRetrieve.mockResolvedValue({ id: "sub_level", status: "canceled", items: { data: [] } });
    expect((await POST(post({ projectId: "p1", level: 5_000 }))).status).toBe(409);
    expect(subscriptionsUpdate).not.toHaveBeenCalled();
    expect(sessionsCreate).not.toHaveBeenCalled();
  });

  it("rejects unknown packs, missing projects and projects the caller does not administer", async () => {
    query.mockResolvedValue(null);
    expect((await POST(post({ projectId: "p1", pack: "1m" }))).status).toBe(400);
    expect((await POST(post({ pack: "10k" }))).status).toBe(400);
    expect((await POST(post({ projectId: "p_other", pack: "10k" }))).status).toBe(403);
    expect(sessionsCreate).not.toHaveBeenCalled();
  });

  it("sells the pack as a one-time payment at the server's price, whatever amount the client sends", async () => {
    query.mockResolvedValue({ name: "A", stripeCustomerId: "cus_1" });
    const res = await POST(post({ projectId: "p1", pack: "30k", amount: 1 }));
    expect(await res.json()).toEqual({ url: "https://checkout.stripe.test/s" });
    const args = sessionsCreate.mock.calls[0][0];
    expect(args.mode).toBe("payment");
    expect(args.customer).toBe("cus_1");
    expect(args.client_reference_id).toBe("p1");
    expect(args.metadata).toMatchObject({ projectId: "p1", kind: "ai_checks", pack: "30k", checks: "30000" });
    expect(args.line_items[0].price_data.unit_amount).toBe(2_500);
    expect(args.success_url).toBe("https://uncoil.dev/dashboard/p1/billing?topup=success#ai-checks");
  });

  it("sells a monthly level only on a paid plan, as its own subscription", async () => {
    query.mockResolvedValue({ name: "A", stripeCustomerId: "cus_1", planTier: "free", aiCheckLevelSubscriptionId: "sub_left" });
    expect((await POST(post({ projectId: "p1", level: 20_000 }))).status).toBe(403);
    // A project back on Free can still stop a level it no longer uses.
    subscriptionsRetrieve.mockResolvedValue({ id: "sub_left", status: "active", items: { data: [{ id: "si_1", price: { product: "prod_1", unit_amount: 1_500 } }] } });
    expect((await POST(post({ projectId: "p1", level: 0 }))).status).toBe(200);
    expect(subscriptionsCancel).toHaveBeenCalledWith("sub_left");
    expect((await POST(post({ projectId: "p1", level: 12_345 }))).status).toBe(400);
    query.mockResolvedValue({ name: "A", stripeCustomerId: "cus_1", planTier: "pro", aiCheckLevelSubscriptionId: null });
    await POST(post({ projectId: "p1", level: 20_000 }));
    const args = sessionsCreate.mock.calls[0][0];
    expect(args.mode).toBe("subscription");
    expect(args.line_items[0].price_data).toMatchObject({ unit_amount: 1_500, recurring: { interval: "month" } });
    expect(args.subscription_data.metadata).toMatchObject({ projectId: "p1", kind: "ai_checks_level", level: "20000" });
    // Two clicks or tabs reuse one checkout instead of opening two subscriptions.
    expect(sessionsCreate.mock.calls[0][1].idempotencyKey).toMatch(/^ai-level-p1-20000-/);
  });

  it("charges a higher level in full and starts a new month once paid; a lower level applies now with no refund", async () => {
    query.mockResolvedValue({ name: "A", stripeCustomerId: "cus_1", planTier: "team", aiCheckLevelSubscriptionId: "sub_level" });
    subscriptionsRetrieve.mockResolvedValue({ id: "sub_level", status: "active", items: { data: [{ id: "si_1", price: { product: "prod_1", unit_amount: 1_500 } }] } });
    expect(await (await POST(post({ projectId: "p1", level: 60_000 }))).json()).toEqual({ ok: true });
    expect(subscriptionsUpdate.mock.calls[0][1]).toMatchObject({ billing_cycle_anchor: { type: "now" }, proration_behavior: "none", payment_behavior: "pending_if_incomplete" });
    expect(subscriptionsUpdate.mock.calls[0][1].items[0]).toMatchObject({ id: "si_1", price_data: { unit_amount: 3_900, product: "prod_1" } });
    await POST(post({ projectId: "p1", level: 5_000 }));
    expect(subscriptionsUpdate.mock.calls[1][1]).toMatchObject({ proration_behavior: "none" });
    expect(subscriptionsUpdate.mock.calls[1][1].billing_cycle_anchor).toBeUndefined();
    await POST(post({ projectId: "p1", level: 0 }));
    expect(subscriptionsCancel).toHaveBeenCalledWith("sub_level");
    expect(sessionsCreate).not.toHaveBeenCalled();
  });
});
