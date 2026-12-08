import { beforeEach, describe, expect, it, vi } from "vitest";

const consumeRateLimit = vi.fn();
const create = vi.fn();

vi.mock("@/lib/redis-cache", () => ({ consumeRateLimit: (...args: unknown[]) => consumeRateLimit(...args) }));
vi.mock("@/lib/stripe", () => ({ getStripe: () => ({ checkout: { sessions: { create } } }) }));

const { POST } = await import("./route");

const request = () => new Request("http://localhost/api/health-report/checkout", { method: "POST", headers: { "x-forwarded-for": "203.0.113.7" } });

beforeEach(() => {
  consumeRateLimit.mockReset();
  create.mockReset().mockResolvedValue({ url: "https://pay.example/x" });
  process.env.STRIPE_SECRET_KEY = "sk_test_xxxxxxxxxxxx";
  process.env.STRIPE_PRICE_HEALTH_REPORT = "price_xxxxxxxxxxxx";
});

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
});
