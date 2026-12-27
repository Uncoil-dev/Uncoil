import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// These checks still speak to OpenAI's address, so the tests let its key through.
vi.mock("@/lib/hosted-ai", async (real) => { const all = await real<typeof import("@/lib/hosted-ai")>(); return { ...all, HOSTED_AI: { ...all.HOSTED_AI, host: "api.openai.com" } }; });
const sessionsCreate = vi.fn();
const customersCreate = vi.fn();
const subscriptionsRetrieve = vi.fn();
const subscriptionsUpdate = vi.fn();
const subscriptionsCancel = vi.fn();
const query = vi.fn();
const mutation = vi.fn();

vi.mock("@/lib/stripe", () => ({
  getStripe: () => ({ checkout: { sessions: { create: sessionsCreate } }, customers: { create: customersCreate }, subscriptions: { retrieve: subscriptionsRetrieve, update: subscriptionsUpdate, cancel: subscriptionsCancel } }),
}));
vi.mock("@/lib/convex-server", () => ({ getAuthedConvexClient: async () => ({ query, mutation }) }));

vi.mock("@/lib/auth-server", () => ({ isAuthenticated: async () => signedIn }));
const judgesAnswer = vi.fn(async () => true);
vi.mock("@/lib/convex", () => ({ getConvexClient: () => ({ action: judgesAnswer }) }));
let signedIn = true;
const sales = vi.hoisted(() => ({ on: true }));
vi.mock("@/lib/ai-check-packs", async (original) => Object.defineProperty({ ...await original<object>() }, "AI_CHECKS_ON_SALE", { get: () => sales.on, enumerable: true }));

import { hostedJudgesWork } from "@/lib/hosted-ai-ready";
import { GET, POST } from "./route";

const aiAnswers = () => vi.fn(async () => Response.json({ choices: [{ message: { content: "ok" } }] }));
const aiRefuses = () => vi.fn(async () => Response.json({ error: { message: "You exceeded your current quota" } }, { status: 429 }));

function post(body: unknown) {
  return new Request("https://uncoil.dev/api/stripe/ai-checks", { method: "POST", headers: { host: "uncoil.dev" }, body: JSON.stringify(body) });
}

describe("POST /api/stripe/ai-checks", () => {
  beforeEach(() => {
    vi.stubEnv("STRIPE_SECRET_KEY", ["sk", "test", "placeholder"].join("_"));
    vi.stubEnv("OPENAI_API_KEY", "test-key");
    vi.stubGlobal("fetch", aiAnswers());
    hostedJudgesWork.forget();
    sessionsCreate.mockResolvedValue({ url: "https://checkout.stripe.test/s" });
    customersCreate.mockResolvedValue({ id: "cus_new" });
  });
  afterEach(() => {
    sales.on = true;
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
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

  it("sells no pack, new level or higher level while sales are off, without asking the AI, and still lowers or stops a level", async () => {
    sales.on = false;
    expect(await (await GET()).json()).toEqual({ forSale: false });
    query.mockResolvedValue({ name: "A", planTier: "pro", stripeCustomerId: "cus_1" });
    for (const body of [{ pack: "30k" }, { level: 5_000 }]) {
      const refused = await POST(post({ projectId: "p1", ...body }));
      expect(refused.status).toBe(503);
      expect(await refused.json()).toEqual({ error: "AI checks aren't for sale right now." });
    }
    query.mockResolvedValue({ name: "A", planTier: "pro", stripeCustomerId: "cus_1", aiCheckLevelSubscriptionId: "sub_1" });
    subscriptionsRetrieve.mockResolvedValue({ id: "sub_1", status: "active", items: { data: [{ id: "si_1", price: { product: "prod_1", unit_amount: 1500 } }] } });
    expect((await POST(post({ projectId: "p1", level: 60_000 }))).status).toBe(503);
    expect(subscriptionsUpdate).not.toHaveBeenCalled();
    expect((await POST(post({ projectId: "p1", level: 5_000 }))).status).toBe(200);
    expect((await POST(post({ projectId: "p1", level: 0 }))).status).toBe(200);
    expect(subscriptionsUpdate).toHaveBeenCalledTimes(1);
    expect(subscriptionsCancel).toHaveBeenCalledWith("sub_1");
    expect(sessionsCreate).not.toHaveBeenCalled();
    expect(globalThis.fetch).not.toHaveBeenCalled();
    expect(judgesAnswer).not.toHaveBeenCalled();
  });

  it("sells the pack as a one-time payment at the server's price, whatever amount the client sends", async () => {
    query.mockResolvedValue({ name: "A", stripeCustomerId: "cus_1" });
    const res = await POST(post({ projectId: "p1", pack: "30k", amount: 1 }));
    expect(await res.json()).toEqual({ url: "https://checkout.stripe.test/s" });
    const args = sessionsCreate.mock.calls[0][0];
    expect(args.mode).toBe("payment");
    expect(args.customer).toBe("cus_1");
    expect(args.client_reference_id).toBe("p1");
    expect(args.metadata).toMatchObject({ projectId: "p1", kind: "ai_checks", pack: "30k", checks: "30000" });
    expect(args.line_items[0].price_data.unit_amount).toBe(2_500);
    expect(args.success_url).toBe("https://uncoil.dev/dashboard/p1/billing?topup=success#ai-checks");
  });

  it("charges the person buying, not whoever bought an older plan for the project", async () => {
    query.mockResolvedValueOnce({ name: "A", stripeCustomerId: "cus_buyer" }).mockResolvedValueOnce({ ownerId: "user_1", stripeCustomerId: null });
    expect((await POST(post({ projectId: "p1", pack: "30k" }))).status).toBe(200);
    expect(customersCreate.mock.calls[0][1]).toEqual({ idempotencyKey: expect.stringMatching(/user_1$/) });
    expect(sessionsCreate.mock.calls[0][0].customer).toBe("cus_new");
  });

  it("sells a monthly level only on a paid plan, as its own subscription", async () => {
    query.mockResolvedValue({ name: "A", stripeCustomerId: "cus_1", planTier: "free", aiCheckLevelSubscriptionId: "sub_left" });
    expect((await POST(post({ projectId: "p1", level: 20_000 }))).status).toBe(403);
    // A project back on Free can still stop a level it no longer uses.
    subscriptionsRetrieve.mockResolvedValue({ id: "sub_left", status: "active", items: { data: [{ id: "si_1", price: { product: "prod_1", unit_amount: 1_500 } }] } });
    expect((await POST(post({ projectId: "p1", level: 0 }))).status).toBe(200);
    expect(subscriptionsCancel).toHaveBeenCalledWith("sub_left");
    expect((await POST(post({ projectId: "p1", level: 12_345 }))).status).toBe(400);
    query.mockResolvedValue({ name: "A", stripeCustomerId: "cus_1", planTier: "pro", aiCheckLevelSubscriptionId: null });
    await POST(post({ projectId: "p1", level: 20_000 }));
    const args = sessionsCreate.mock.calls[0][0];
    expect(args.mode).toBe("subscription");
    expect(args.line_items[0].price_data).toMatchObject({ unit_amount: 1_500, recurring: { interval: "month" } });
    expect(args.subscription_data.metadata).toMatchObject({ projectId: "p1", kind: "ai_checks_level", level: "20000" });
    // Two clicks or tabs reuse one checkout instead of opening two subscriptions.
    expect(sessionsCreate.mock.calls[0][1].idempotencyKey).toMatch(/^ai-level-p1-20000-/);
  });

  it("charges a higher level in full and starts a new month once paid; a lower level applies now with no refund", async () => {
    query.mockResolvedValue({ name: "A", stripeCustomerId: "cus_1", planTier: "team", aiCheckLevelSubscriptionId: "sub_level" });
    subscriptionsRetrieve.mockResolvedValue({ id: "sub_level", status: "active", items: { data: [{ id: "si_1", price: { product: "prod_1", unit_amount: 1_500 } }] } });
    expect(await (await POST(post({ projectId: "p1", level: 60_000 }))).json()).toEqual({ ok: true });
    expect(subscriptionsUpdate.mock.calls[0][1]).toMatchObject({ billing_cycle_anchor: { type: "now" }, proration_behavior: "none", payment_behavior: "pending_if_incomplete" });
    expect(subscriptionsUpdate.mock.calls[0][1].items[0]).toMatchObject({ id: "si_1", price_data: { unit_amount: 3_900, product: "prod_1" } });
    await POST(post({ projectId: "p1", level: 5_000 }));
    expect(subscriptionsUpdate.mock.calls[1][1]).toMatchObject({ proration_behavior: "none" });
    expect(subscriptionsUpdate.mock.calls[1][1].billing_cycle_anchor).toBeUndefined();
    await POST(post({ projectId: "p1", level: 0 }));
    expect(subscriptionsCancel).toHaveBeenCalledWith("sub_level");
    expect(sessionsCreate).not.toHaveBeenCalled();
  });

  describe("while our AI isn't answering", () => {
    const level = (cents: number) => {
      query.mockResolvedValue({ name: "A", stripeCustomerId: "cus_1", planTier: "pro", aiCheckLevelSubscriptionId: "sub_1" });
      subscriptionsRetrieve.mockResolvedValue({ id: "sub_1", status: "active", items: { data: [{ id: "si_1", price: { product: "prod_1", unit_amount: cents } }] } });
    };

    it.each([
      ["this server's key is refused", () => { vi.stubGlobal("fetch", aiRefuses()); }],
      ["this server has no key", () => { vi.stubEnv("OPENAI_API_KEY", ""); }],
      ["the AI judges get no answer", () => { judgesAnswer.mockResolvedValueOnce(false); }],
      ["the AI judges can't be asked", () => { judgesAnswer.mockRejectedValueOnce(new Error("down")); }],
    ])("sells no pack, new level or higher level when %s", async (_why, breakIt) => {
      breakIt();
      expect(await (await GET()).json()).toEqual({ forSale: false });
      query.mockResolvedValue({ name: "A", stripeCustomerId: "cus_1", planTier: "pro", aiCheckLevelSubscriptionId: null });
      for (const body of [{ pack: "10k" }, { level: 5_000 }]) {
        const response = await POST(post({ projectId: "p1", ...body }));
        expect(response.status).toBe(503);
        expect((await response.json()).error).toMatch(/problem on our side, not your limit/);
      }
      level(500);
      expect((await POST(post({ projectId: "p1", level: 20_000 }))).status).toBe(503);
      expect(sessionsCreate).not.toHaveBeenCalled();
      expect(subscriptionsUpdate).not.toHaveBeenCalled();
    });

    it("still lowers and stops a level", async () => {
      vi.stubGlobal("fetch", aiRefuses());
      level(1_500);
      expect((await POST(post({ projectId: "p1", level: 5_000 }))).status).toBe(200);
      expect((await POST(post({ projectId: "p1", level: 0 }))).status).toBe(200);
      expect(subscriptionsUpdate).toHaveBeenCalledTimes(1);
      expect(subscriptionsCancel).toHaveBeenCalledTimes(1);
    });

    it("asks the AI once for everyone who looks, and sells again a minute after a fix", async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      try {
        const refuses = aiRefuses();
        vi.stubGlobal("fetch", refuses);
        await Promise.all([GET(), GET(), GET()]);
        // Twice, because one failed question can be bad luck.
        expect(refuses).toHaveBeenCalledTimes(2);
        const answers = aiAnswers();
        vi.stubGlobal("fetch", answers);
        expect(await (await GET()).json()).toEqual({ forSale: false });
        vi.setSystemTime(Date.now() + 61_000);
        expect(await (await GET()).json()).toEqual({ forSale: true });
        vi.setSystemTime(Date.now() + 9 * 60_000);
        await GET();
        expect(answers).toHaveBeenCalledTimes(1);
      } finally {
        vi.useRealTimers();
      }
    });

    it("keeps selling after a single failed question", async () => {
      const replies = [aiRefuses(), aiAnswers()];
      vi.stubGlobal("fetch", async () => replies.shift()!());
      expect(await (await GET()).json()).toEqual({ forSale: true });
    });

    it("answers signed-in people only", async () => {
      signedIn = false;
      expect((await GET()).status).toBe(401);
      signedIn = true;
      expect(globalThis.fetch).not.toHaveBeenCalled();
    });
  });
});
