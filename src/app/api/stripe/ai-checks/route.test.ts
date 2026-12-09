import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sessionsCreate = vi.fn();
const customersCreate = vi.fn();
const query = vi.fn();
const mutation = vi.fn();

vi.mock("@/lib/stripe", () => ({
  getStripe: () => ({ checkout: { sessions: { create: sessionsCreate } }, customers: { create: customersCreate } }),
}));
vi.mock("@/lib/convex-server", () => ({ getAuthedConvexClient: async () => ({ query, mutation }) }));

import { POST } from "./route";

function post(body: unknown) {
  return new Request("https://uncoil.dev/api/stripe/ai-checks", { method: "POST", headers: { host: "uncoil.dev" }, body: JSON.stringify(body) });
}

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
    expect(args.metadata).toMatchObject({ projectId: "p1", kind: "ai_checks", pack: "30k" });
    expect(args.line_items[0].price_data.unit_amount).toBe(2_500);
    expect(args.success_url).toBe("https://uncoil.dev/dashboard/p1/billing?topup=success#ai-checks");
  });
});
