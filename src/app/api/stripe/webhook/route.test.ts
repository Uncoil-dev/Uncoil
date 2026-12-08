import Stripe from "stripe";
import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));
const mutation = vi.fn();
vi.mock("convex/browser", () => ({ ConvexHttpClient: class { mutation = mutation; } }));

const SECRET = "whsec_test_xxxxxxxxxxxx";

function signedRequest() {
  const payload = JSON.stringify({
    id: "evt_test_1",
    object: "event",
    type: "customer.subscription.updated",
    data: { object: { id: "sub_1", customer: "cus_1", status: "active", cancel_at_period_end: false, metadata: { projectId: "p1" }, items: { data: [] } } },
  });
  const signature = Stripe.webhooks.generateTestHeaderString({ payload, secret: SECRET });
  return new Request("http://localhost/api/stripe/webhook", { method: "POST", body: payload, headers: { "stripe-signature": signature } });
}

describe("stripe webhook", () => {
  beforeEach(() => {
    mutation.mockReset();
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

  test("lets transient failures surface so Stripe retries", async () => {
    mutation.mockRejectedValue(new Error("Convex unavailable"));
    const { POST } = await import("./route");
    await expect(POST(signedRequest())).rejects.toThrow("Convex unavailable");
  });
});
