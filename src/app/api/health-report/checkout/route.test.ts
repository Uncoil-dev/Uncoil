import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sessionsCreate = vi.fn();
vi.mock("@/lib/stripe", () => ({ getStripe: () => ({ checkout: { sessions: { create: sessionsCreate } } }) }));

import { POST } from "./route";

const post = () => new Request("https://uncoil.dev/api/health-report/checkout", { method: "POST", headers: { host: "uncoil.dev" } });

describe("POST /api/health-report/checkout", () => {
  beforeEach(() => {
    vi.stubEnv("STRIPE_SECRET_KEY", ["sk", "test", "placeholder"].join("_"));
    vi.stubEnv("STRIPE_PRICE_HEALTH_REPORT", "price_report");
    sessionsCreate.mockResolvedValue({ url: "https://checkout.stripe.test/r" });
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it("answers 503 without Stripe or without the report price", async () => {
    vi.stubEnv("STRIPE_PRICE_HEALTH_REPORT", "");
    expect((await POST(post())).status).toBe(503);
    vi.stubEnv("STRIPE_SECRET_KEY", "");
    expect((await POST(post())).status).toBe(503);
    expect(sessionsCreate).not.toHaveBeenCalled();
  });

  it("creates a one-off payment for the configured price with fixed return URLs", async () => {
    const res = await POST(post());
    expect(await res.json()).toEqual({ url: "https://checkout.stripe.test/r" });
    const args = sessionsCreate.mock.calls[0][0];
    expect(args.mode).toBe("payment");
    expect(args.line_items).toEqual([{ price: "price_report", quantity: 1 }]);
    expect(args.success_url).toBe("https://uncoil.dev/pricing/checkout/health-report?session_id={CHECKOUT_SESSION_ID}");
    expect(args.cancel_url).toBe("https://uncoil.dev/health-report");
  });

  it("hides Stripe error details behind a 502", async () => {
    sessionsCreate.mockRejectedValue(new Error("secret detail"));
    const res = await POST(post());
    expect(res.status).toBe(502);
    expect(JSON.stringify(await res.json())).not.toContain("secret detail");
  });
});
