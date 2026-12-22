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

  it("opens the caller's own portal without a project and returns to the Projects page", async () => {
    query.mockResolvedValueOnce({ ownerId: "user_1", stripeCustomerId: "cus_account" });
    expect((await POST(post({}))).status).toBe(200);
    expect(portalCreate).toHaveBeenCalledWith({ customer: "cus_account", return_url: "https://uncoil.dev/dashboard/projects" });
  });

  it("opens no portal without a project when nobody is signed in", async () => {
    query.mockResolvedValueOnce(null);
    expect((await POST(post({}))).status).toBe(404);
    expect(portalCreate).not.toHaveBeenCalled();
  });

  it("opens the caller's own portal from a project they can't manage and returns to the Projects page", async () => {
    query.mockResolvedValueOnce(null).mockResolvedValueOnce({ ownerId: "user_1", stripeCustomerId: "cus_account" });
    expect((await POST(post({ projectId: "p1" }))).status).toBe(200);
    expect(portalCreate).toHaveBeenCalledWith({ customer: "cus_account", return_url: "https://uncoil.dev/dashboard/projects" });
  });

  it("answers 404 and opens no portal when the account has no customer, even if someone else bought an older plan for the project", async () => {
    query.mockResolvedValueOnce({ name: "A", stripeCustomerId: "cus_buyer" }).mockResolvedValueOnce({ ownerId: "user_1", stripeCustomerId: null });
    expect((await POST(post({ projectId: "p1" }))).status).toBe(404);
    expect(portalCreate).not.toHaveBeenCalled();
  });

  it("opens the portal for the account's customer, not the project's, and returns to our billing page", async () => {
    query.mockResolvedValueOnce({ name: "A", stripeCustomerId: "cus_project" }).mockResolvedValueOnce({ ownerId: "user_1", stripeCustomerId: "cus_account" });
    const res = await POST(post({ projectId: "p1" }));
    expect(await res.json()).toEqual({ url: "https://billing.stripe.test/p" });
    expect(portalCreate).toHaveBeenCalledWith({ customer: "cus_account", return_url: "https://uncoil.dev/dashboard/p1/billing" });
  });
});
