import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const portalCreate = vi.fn();
const query = vi.fn();

vi.mock("@/lib/stripe", () => ({ getStripe: () => ({ billingPortal: { sessions: { create: portalCreate } } }) }));
vi.mock("@/lib/convex-server", () => ({ getAuthedConvexClient: async () => ({ query }) }));

import { POST } from "./route";

const post = (body: unknown) =>
  new Request("https://uncoil.dev/api/stripe/portal", { method: "POST", headers: { host: "uncoil.dev" }, body: JSON.stringify(body) });

describe("POST /api/stripe/portal", () => {
  beforeEach(() => {
    vi.stubEnv("STRIPE_SECRET_KEY", ["sk", "test", "placeholder"].join("_"));
    portalCreate.mockResolvedValue({ url: "https://billing.stripe.test/p" });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.clearAllMocks();
    query.mockReset();
  });

  it("answers 503 when Stripe is not configured", async () => {
    vi.stubEnv("STRIPE_SECRET_KEY", "");
    expect((await POST(post({ projectId: "p1" }))).status).toBe(503);
  });

  it("requires a project id", async () => {
    expect((await POST(post({}))).status).toBe(400);
    expect(portalCreate).not.toHaveBeenCalled();
  });

  it("answers 404 and opens no portal when the caller has no admin access or the project has no customer", async () => {
    query.mockResolvedValueOnce(null).mockResolvedValueOnce({ name: "A" });
    expect((await POST(post({ projectId: "p1" }))).status).toBe(404);
    expect((await POST(post({ projectId: "p1" }))).status).toBe(404);
    expect(portalCreate).not.toHaveBeenCalled();
  });

  it("opens the portal for the project's own customer and returns to our billing page", async () => {
    query.mockResolvedValue({ stripeCustomerId: "cus_1" });
    const res = await POST(post({ projectId: "p1" }));
    expect(await res.json()).toEqual({ url: "https://billing.stripe.test/p" });
    expect(portalCreate).toHaveBeenCalledWith({ customer: "cus_1", return_url: "https://uncoil.dev/dashboard/p1/billing" });
  });
});
