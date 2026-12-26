import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const retrieve = vi.fn();
const subsUpdate = vi.fn();
const subsRetrieve = vi.fn();
const custUpdate = vi.fn();
const query = vi.fn();
const sessionsExpire = vi.fn();
let ownPlans: { id: string; status: string; metadata: object }[] = [];
async function* each<T>(items: T[]) { yield* items; }
const syncMutation = vi.fn();

vi.mock("@/lib/stripe", () => ({
  getStripe: () => ({ checkout: { sessions: { retrieve, expire: sessionsExpire, list: () => each([{ id: "cs_open", mode: "subscription", metadata: {} }]) } }, subscriptions: { update: subsUpdate, retrieve: subsRetrieve, list: () => each(ownPlans) }, customers: { update: custUpdate } }),
  planForSubscription: async (_stripe: unknown, subscription: { items: { data: { price: { id: string } }[] } }) => (subscription.items.data[0]?.price.id === "price_pro_m" ? "pro" : undefined),
  isCancelling: (subscription: { cancel_at_period_end: boolean; cancel_at?: number | null }) => subscription.cancel_at_period_end || subscription.cancel_at != null,
}));
vi.mock("server-only", () => ({}));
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
    query.mockResolvedValue({ ownerId: "user_1", stripeSubscriptionId: null, stripeSubscriptionStatus: null });
    retrieve.mockResolvedValue(paidGuestSession());
    subsRetrieve.mockResolvedValue({ ...paidGuestSession().subscription, customer: "cus_1", metadata: { ownerId: "user_1" } });
    syncMutation.mockResolvedValue({ synced: true, cancelAiCheckLevels: [] });
    ownPlans = [];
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
    for (const body of [{}, { sessionId: "pi_1" }]) {
      expect((await POST(post(body))).status).toBe(400);
    }
    expect(retrieve).not.toHaveBeenCalled();
  });

  it("needs a signed-in account", async () => {
    query.mockResolvedValue(null);
    expect((await POST(post({ sessionId: "cs_1" }))).status).toBe(401);
    expect(retrieve).not.toHaveBeenCalled();
  });

  it("refuses an account that already has an active subscription", async () => {
    query.mockResolvedValue({ ownerId: "user_1", stripeSubscriptionId: "sub_x", stripeSubscriptionStatus: "active" });
    expect((await POST(post({ sessionId: "cs_1" }))).status).toBe(409);
    expect(subsUpdate).not.toHaveBeenCalled();
  });

  it("refuses sessions that are not guest sessions of this region", async () => {
    for (const metadata of [{ ownerId: "user_9", uncoilRegion: "eu" }, { guest: "1", uncoilRegion: "us" }]) {
      retrieve.mockResolvedValue(paidGuestSession({ metadata }));
      expect((await POST(post({ sessionId: "cs_1" }))).status).toBe(400);
    }
    expect(subsUpdate).not.toHaveBeenCalled();
  });

  it("waits for unfinished or unpaid sessions", async () => {
    for (const over of [{ status: "open" }, { payment_status: "unpaid" }, { subscription: "sub_1" }]) {
      retrieve.mockResolvedValue(paidGuestSession(over));
      expect((await POST(post({ sessionId: "cs_1" }))).status).toBe(409);
    }
    expect(subsUpdate).not.toHaveBeenCalled();
  });

  it("refuses a payment that is already linked to another account", async () => {
    const s = paidGuestSession();
    (s.subscription as { metadata: Record<string, string> }).metadata = { ownerId: "user_2" };
    retrieve.mockResolvedValue(s);
    expect((await POST(post({ sessionId: "cs_1" }))).status).toBe(409);
    expect(subsUpdate).not.toHaveBeenCalled();
  });

  it("opens an already linked payment again for the same account without syncing twice", async () => {
    const s = paidGuestSession();
    (s.subscription as { metadata: Record<string, string> }).metadata = { ownerId: "user_1" };
    retrieve.mockResolvedValue(s);
    query.mockResolvedValue({ ownerId: "user_1", stripeSubscriptionId: "sub_1", stripeSubscriptionStatus: "active" });
    const res = await POST(post({ sessionId: "cs_1" }));
    expect(res.status).toBe(200);
    expect(subsUpdate).not.toHaveBeenCalled();
    expect(syncMutation).not.toHaveBeenCalled();
  });

  it("finishes a claim that stopped after the payment was marked", async () => {
    syncMutation.mockRejectedValueOnce(new Error("down"));
    expect((await POST(post({ sessionId: "cs_1" }))).status).toBe(502);
    const s = paidGuestSession();
    (s.subscription as { metadata: Record<string, string> }).metadata = { ownerId: "user_1" };
    retrieve.mockResolvedValue(s);
    syncMutation.mockClear();
    expect((await POST(post({ sessionId: "cs_1" }))).status).toBe(200);
    expect(syncMutation.mock.calls[0][1]).toMatchObject({ ownerId: "user_1", stripeSubscriptionId: "sub_1", planTier: "pro" });
  });

  it("closes the account's own open checkout and refuses when Stripe already has a plan for it", async () => {
    query.mockResolvedValue({ ownerId: "user_1", stripeCustomerId: "cus_own", stripeSubscriptionId: null, stripeSubscriptionStatus: null });
    ownPlans = [{ id: "sub_own", status: "active", metadata: {} }];
    expect((await POST(post({ sessionId: "cs_1" }))).status).toBe(409);
    expect(sessionsExpire).toHaveBeenCalledWith("cs_open");
    expect(subsUpdate).not.toHaveBeenCalled();
    ownPlans = [];
    expect((await POST(post({ sessionId: "cs_1" }))).status).toBe(200);
  });

  it("marks the payment claimed before syncing the subscription to the account", async () => {
    const res = await POST(post({ sessionId: "cs_1" }));
    expect(await res.json()).toEqual({ ok: true });
    expect(subsUpdate).toHaveBeenCalledWith("sub_1", { metadata: { ownerId: "user_1", guest: "" } });
    expect(subsUpdate.mock.invocationCallOrder[0]).toBeLessThan(syncMutation.mock.invocationCallOrder[0]);
    expect(syncMutation.mock.calls[0][1]).toMatchObject({ syncSecret: "sync", ownerId: "user_1", stripeSubscriptionId: "sub_1", planTier: "pro", currentPeriodEnd: 1_900_000_000_000 });
  });

  it("answers 503 when the billing sync secret is missing", async () => {
    vi.stubEnv("STRIPE_SYNC_SECRET", "");
    expect((await POST(post({ sessionId: "cs_1" }))).status).toBe(503);
    expect(subsUpdate).not.toHaveBeenCalled();
  });
});
