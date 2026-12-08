import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const retrieve = vi.fn();
const subsUpdate = vi.fn();
const custUpdate = vi.fn();
const query = vi.fn();
const syncMutation = vi.fn();

vi.mock("@/lib/stripe", () => ({
  getStripe: () => ({ checkout: { sessions: { retrieve } }, subscriptions: { update: subsUpdate }, customers: { update: custUpdate } }),
  planForPrice: (id?: string) => (id === "price_pro_m" ? "pro" : undefined),
}));
vi.mock("@/lib/convex-server", () => ({ getAuthedConvexClient: async () => ({ query }) }));
vi.mock("convex/browser", () => ({ ConvexHttpClient: class { mutation = syncMutation; } }));

import { POST } from "./route";

const post = (body: unknown) => new Request("https://uncoil.dev/api/stripe/claim", { method: "POST", body: JSON.stringify(body) });
const paidGuestSession = (over: Record<string, unknown> = {}) => ({
  metadata: { guest: "1", uncoilRegion: "eu" },
  status: "complete",
  payment_status: "paid",
  customer: "cus_1",
  subscription: {
    id: "sub_1",
    status: "active",
    metadata: {},
    cancel_at_period_end: false,
    items: { data: [{ price: { id: "price_pro_m" }, current_period_end: 1_900_000_000 }] },
  },
  ...over,
});

describe("POST /api/stripe/claim", () => {
  beforeEach(() => {
    vi.stubEnv("STRIPE_SECRET_KEY", ["sk", "test", "placeholder"].join("_"));
    vi.stubEnv("STRIPE_SYNC_SECRET", "sync");
    vi.stubEnv("NEXT_PUBLIC_CONVEX_URL", "https://convex.test");
    vi.stubEnv("NEXT_PUBLIC_UNCOIL_REGION", "eu");
    query.mockResolvedValue({ name: "A" });
    retrieve.mockResolvedValue(paidGuestSession());
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    vi.clearAllMocks();
    query.mockReset();
    retrieve.mockReset();
  });

  it("rejects malformed requests without calling Stripe", async () => {
    for (const body of [{}, { sessionId: "pi_1", projectId: "p1" }, { sessionId: "cs_1" }]) {
      expect((await POST(post(body))).status).toBe(400);
    }
    expect(retrieve).not.toHaveBeenCalled();
  });

  it("rejects a project the caller does not administer", async () => {
    query.mockResolvedValue(null);
    expect((await POST(post({ sessionId: "cs_1", projectId: "p1" }))).status).toBe(403);
    expect(retrieve).not.toHaveBeenCalled();
  });

  it("refuses a project that already has an active subscription", async () => {
    query.mockResolvedValue({ name: "A", stripeSubscriptionId: "sub_x", stripeSubscriptionStatus: "active" });
    expect((await POST(post({ sessionId: "cs_1", projectId: "p1" }))).status).toBe(409);
  });

  it("refuses sessions that are not guest sessions of this region", async () => {
    for (const metadata of [{ projectId: "p9", uncoilRegion: "eu" }, { guest: "1", uncoilRegion: "us" }]) {
      retrieve.mockResolvedValue(paidGuestSession({ metadata }));
      expect((await POST(post({ sessionId: "cs_1", projectId: "p1" }))).status).toBe(400);
    }
    expect(subsUpdate).not.toHaveBeenCalled();
  });

  it("waits for unfinished or unpaid sessions", async () => {
    for (const over of [{ status: "open" }, { payment_status: "unpaid" }, { subscription: "sub_1" }]) {
      retrieve.mockResolvedValue(paidGuestSession(over));
      expect((await POST(post({ sessionId: "cs_1", projectId: "p1" }))).status).toBe(409);
    }
    expect(subsUpdate).not.toHaveBeenCalled();
  });

  it("refuses a payment that is already linked to a project", async () => {
    const s = paidGuestSession();
    (s.subscription as { metadata: Record<string, string> }).metadata = { projectId: "p2" };
    retrieve.mockResolvedValue(s);
    expect((await POST(post({ sessionId: "cs_1", projectId: "p1" }))).status).toBe(409);
    expect(subsUpdate).not.toHaveBeenCalled();
  });

  it("marks the payment claimed before syncing the subscription to the project", async () => {
    const res = await POST(post({ sessionId: "cs_1", projectId: "p1" }));
    expect(await res.json()).toEqual({ ok: true });
    expect(subsUpdate).toHaveBeenCalledWith("sub_1", { metadata: { projectId: "p1", guest: "" } });
    expect(subsUpdate.mock.invocationCallOrder[0]).toBeLessThan(syncMutation.mock.invocationCallOrder[0]);
    expect(syncMutation.mock.calls[0][1]).toMatchObject({ syncSecret: "sync", projectId: "p1", stripeSubscriptionId: "sub_1", planTier: "pro", currentPeriodEnd: 1_900_000_000_000 });
  });

  it("answers 503 when the billing sync secret is missing", async () => {
    vi.stubEnv("STRIPE_SYNC_SECRET", "");
    expect((await POST(post({ sessionId: "cs_1", projectId: "p1" }))).status).toBe(503);
    expect(subsUpdate).not.toHaveBeenCalled();
  });
});
