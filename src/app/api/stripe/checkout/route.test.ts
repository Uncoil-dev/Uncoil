import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sessionsCreate = vi.fn();
const customersCreate = vi.fn();
const query = vi.fn();
const mutation = vi.fn();

vi.mock("@/lib/stripe", () => ({
  getStripe: () => ({ checkout: { sessions: { create: sessionsCreate } }, customers: { create: customersCreate } }),
  stripePriceIds: { pro: { monthly: "price_pro_m", annual: "price_pro_a" }, team: { monthly: "price_team_m", annual: undefined } },
}));
vi.mock("@/lib/convex-server", () => ({ getAuthedConvexClient: async () => ({ query, mutation }) }));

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
    sessionsCreate.mockResolvedValue({ url: "https://checkout.stripe.test/s" });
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

  it("rejects a project the caller does not administer", async () => {
    query.mockResolvedValue(null);
    const res = await POST(post({ projectId: "p_other", plan: "pro", interval: "monthly" }));
    expect(res.status).toBe(403);
    expect(sessionsCreate).not.toHaveBeenCalled();
  });

  it("refuses a second subscription on a project that already has an active one", async () => {
    query.mockResolvedValue({ name: "A", stripeSubscriptionId: "sub_1", stripeSubscriptionStatus: "active", stripeCustomerId: "cus_1" });
    const res = await POST(post({ projectId: "p1", plan: "pro", interval: "monthly" }));
    expect(res.status).toBe(409);
    expect(sessionsCreate).not.toHaveBeenCalled();
  });

  it("builds a project checkout with the allow-listed price, fixed return URLs and promotion codes", async () => {
    query.mockResolvedValue({ name: "A", stripeCustomerId: "cus_1" });
    const res = await POST(post({ projectId: "p1", plan: "pro", interval: "annual" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ url: "https://checkout.stripe.test/s" });
    const args = sessionsCreate.mock.calls[0][0];
    expect(args.line_items).toEqual([{ price: "price_pro_a", quantity: 1 }]);
    expect(args.allow_promotion_codes).toBe(true);
    expect(args.customer).toBe("cus_1");
    expect(args.client_reference_id).toBe("p1");
    expect(args.success_url).toBe("https://uncoil.dev/dashboard/p1/billing?checkout=success");
    expect(args.cancel_url).toBe("https://uncoil.dev/dashboard/p1/billing?checkout=cancelled");
    expect(args.subscription_data.trial_period_days).toBe(7);
    expect(customersCreate).not.toHaveBeenCalled();
  });

  it("creates and attaches a customer when the project has none", async () => {
    query.mockResolvedValue({ name: "A" });
    await POST(post({ projectId: "p1", plan: "pro", interval: "monthly" }));
    expect(customersCreate).toHaveBeenCalledOnce();
    expect(mutation).toHaveBeenCalledWith(expect.anything(), { projectId: "p1", stripeCustomerId: "cus_new" });
    expect(sessionsCreate.mock.calls[0][0].customer).toBe("cus_new");
  });

  it("skips the trial for a project that had a subscription before", async () => {
    query.mockResolvedValue({ name: "A", stripeCustomerId: "cus_1", stripeSubscriptionId: "sub_old", stripeSubscriptionStatus: "canceled" });
    await POST(post({ projectId: "p1", plan: "pro", interval: "monthly" }));
    expect(sessionsCreate.mock.calls[0][0].subscription_data.trial_period_days).toBeUndefined();
  });

  it("lets a guest pay first without touching project data", async () => {
    const res = await POST(post({ plan: "team", interval: "monthly" }));
    expect(res.status).toBe(200);
    expect(query).not.toHaveBeenCalled();
    const args = sessionsCreate.mock.calls[0][0];
    expect(args.metadata.guest).toBe("1");
    expect(args.success_url).toBe("https://uncoil.dev/pricing/checkout/welcome?session_id={CHECKOUT_SESSION_ID}");
    expect(args.cancel_url).toBe("https://uncoil.dev/pricing");
  });

  it("surfaces a Stripe failure as 502", async () => {
    sessionsCreate.mockRejectedValue(new Error("boom"));
    const res = await POST(post({ plan: "pro", interval: "monthly" }));
    expect(res.status).toBe(502);
  });
});
