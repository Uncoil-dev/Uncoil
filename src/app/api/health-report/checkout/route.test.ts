import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const consumeRateLimit = vi.fn();
const create = vi.fn();

vi.mock("@/lib/redis-cache", () => ({ consumeRateLimit: (...args: unknown[]) => consumeRateLimit(...args) }));
vi.mock("@/lib/stripe", () => ({ getStripe: () => ({ checkout: { sessions: { create } } }) }));

const { POST } = await import("./route");

const request = () => new Request("https://uncoil.dev/api/health-report/checkout", { method: "POST", headers: { host: "uncoil.dev", "x-forwarded-for": "203.0.113.7" } });

beforeEach(() => {
  consumeRateLimit.mockReset();
  create.mockReset().mockResolvedValue({ url: "https://pay.example/x" });
  process.env.STRIPE_SECRET_KEY = "sk_test_xxxxxxxxxxxx";
  process.env.STRIPE_PRICE_HEALTH_REPORT = "price_xxxxxxxxxxxx";
});

afterEach(() => vi.restoreAllMocks());

describe("POST /api/health-report/checkout", () => {
  it("answers 429 without opening a Stripe session once the address is over its limit", async () => {
    consumeRateLimit.mockResolvedValue({ allowed: false });
    const res = await POST(request());
    expect(res.status).toBe(429);
    expect(create).not.toHaveBeenCalled();
  });

  it("opens a session while the address is under its limit", async () => {
    consumeRateLimit.mockResolvedValue({ allowed: true });
    const res = await POST(request());
    expect(res.status).toBe(200);
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("answers 503 without Stripe or without the report price", async () => {
    consumeRateLimit.mockResolvedValue({ allowed: true });
    process.env.STRIPE_PRICE_HEALTH_REPORT = "";
    expect((await POST(request())).status).toBe(503);
    process.env.STRIPE_PRICE_HEALTH_REPORT = "price_xxxxxxxxxxxx";
    process.env.STRIPE_SECRET_KEY = "";
    expect((await POST(request())).status).toBe(503);
    expect(create).not.toHaveBeenCalled();
  });

  it("creates a one-off payment for the configured price with fixed return URLs", async () => {
    consumeRateLimit.mockResolvedValue({ allowed: true });
    await POST(request());
    const args = create.mock.calls[0][0];
    expect(args.mode).toBe("payment");
    expect(args.line_items).toEqual([{ price: "price_xxxxxxxxxxxx", quantity: 1 }]);
    expect(args.success_url).toBe("https://uncoil.dev/pricing/checkout/health-report?session_id={CHECKOUT_SESSION_ID}");
    expect(args.cancel_url).toBe("https://uncoil.dev/health-report");
  });

  it("hides Stripe error details behind a 502", async () => {
    consumeRateLimit.mockResolvedValue({ allowed: true });
    create.mockRejectedValue(new Error("secret detail"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await POST(request());
    expect(res.status).toBe(502);
    expect(JSON.stringify(await res.json())).not.toContain("secret detail");
  });
});
