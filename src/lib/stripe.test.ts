import type Stripe from "stripe";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const products: Record<string, string> = { price_pro_m: "prod_pro", price_team_m: "prod_team" };
const retrieve = vi.fn(async (id: string) => ({ id, product: products[id] }));
const stripe = { prices: { retrieve } } as unknown as Stripe;
const price = (id: string, product: string) => ({ id, product }) as Stripe.Price;

describe("planForSubscriptionPrice", () => {
  beforeEach(() => {
    vi.resetModules();
    retrieve.mockClear();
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
    const { planForSubscriptionPrice } = await import("./stripe");
    expect(await planForSubscriptionPrice(stripe, price("price_team_a", "prod_team"))).toBe("team");
    expect(retrieve).not.toHaveBeenCalled();
  });

  it("gives an older price of the same product its plan", async () => {
    const { planForSubscriptionPrice } = await import("./stripe");
    expect(await planForSubscriptionPrice(stripe, price("price_team_old", "prod_team"))).toBe("team");
    expect(await planForSubscriptionPrice(stripe, price("price_pro_old", "prod_pro"))).toBe("pro");
  });

  it("logs a price of a product that is not a plan and names no plan for it", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { planForSubscriptionPrice } = await import("./stripe");
    expect(await planForSubscriptionPrice(stripe, price("price_other", "prod_other"))).toBeUndefined();
    expect(log).toHaveBeenCalledWith(expect.stringContaining("price_other"));
  });

  it("lets a Stripe failure through, so the webhook is retried instead of saving the wrong plan", async () => {
    retrieve.mockRejectedValueOnce(new Error("Stripe unavailable"));
    const { planForSubscriptionPrice } = await import("./stripe");
    await expect(planForSubscriptionPrice(stripe, price("price_team_old", "prod_team"))).rejects.toThrow("Stripe unavailable");
  });
});
