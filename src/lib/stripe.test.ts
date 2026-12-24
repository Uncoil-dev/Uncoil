import type Stripe from "stripe";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const reportHandledError = vi.hoisted(() => vi.fn());
vi.mock("@/lib/crash-report", () => ({ reportHandledError }));

const products: Record<string, string> = { price_pro_m: "prod_pro", price_team_m: "prod_team" };
const retrieve = vi.fn(async (id: string) => ({ id, product: products[id] }));
const stripe = { prices: { retrieve } } as unknown as Stripe;
const on = (id: string, product: string, status = "active") => ({ id: "sub_1", status, items: { data: [{ price: { id, product } }] } }) as unknown as Stripe.Subscription;

describe("planForSubscription", () => {
  beforeEach(() => {
    vi.resetModules();
    retrieve.mockClear();
    reportHandledError.mockClear();
    vi.stubEnv("STRIPE_PRICE_PRO_MONTHLY", "price_pro_m");
    vi.stubEnv("STRIPE_PRICE_PRO_ANNUAL", "price_pro_a");
    vi.stubEnv("STRIPE_PRICE_TEAM_MONTHLY", "price_team_m");
    vi.stubEnv("STRIPE_PRICE_TEAM_ANNUAL", "price_team_a");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("reads a configured price without asking Stripe", async () => {
    const { planForSubscription } = await import("./stripe");
    expect(await planForSubscription(stripe, on("price_team_a", "prod_team"))).toBe("team");
    expect(retrieve).not.toHaveBeenCalled();
  });

  it("gives an older price of the same product its plan", async () => {
    const { planForSubscription } = await import("./stripe");
    expect(await planForSubscription(stripe, on("price_team_old", "prod_team"))).toBe("team");
    expect(await planForSubscription(stripe, on("price_pro_old", "prod_pro"))).toBe("pro");
  });

  it("does not ask Stripe about the price of a subscription that has ended, so the end is always saved", async () => {
    retrieve.mockRejectedValue(new Error("Not allowed to read prices"));
    const { planForSubscription } = await import("./stripe");
    expect(await planForSubscription(stripe, on("price_team_old", "prod_team", "canceled"))).toBeUndefined();
    expect(retrieve).not.toHaveBeenCalled();
    retrieve.mockImplementation(async (id: string) => ({ id, product: products[id] }));
  });

  it("reports a price of a product that is not a plan and names no plan for it", async () => {
    const { planForSubscription } = await import("./stripe");
    expect(await planForSubscription(stripe, on("price_other", "prod_other"))).toBeUndefined();
    const [, error] = reportHandledError.mock.calls[0] as [string, Error];
    expect(error.message).toContain("sub_1");
    expect(error.message).toContain("price_other");
  });

  it("lets a Stripe failure through, so the webhook is retried instead of saving the wrong plan", async () => {
    retrieve.mockRejectedValueOnce(new Error("Stripe unavailable"));
    const { planForSubscription } = await import("./stripe");
    await expect(planForSubscription(stripe, on("price_team_old", "prod_team"))).rejects.toThrow("Stripe unavailable");
  });
});
