import Stripe from "stripe";
import { convexTest } from "convex-test";
import { beforeEach, describe, expect, test, vi } from "vitest";
import authSchema from "../../../../../convex/betterAuth/schema";
import { api, components } from "../../../../../convex/_generated/api";
import schema from "../../../../../convex/schema";

/*
 * The real webhook route and the real billing functions, with a small stand-in for Stripe. Every test ends the same
 * way: whatever order the messages came in, our copy must match what Stripe holds.
 */
vi.hoisted(() => {
  process.env.STRIPE_PRICE_PRO_MONTHLY = "price_pro";
  process.env.STRIPE_PRICE_TEAM_MONTHLY = "price_team";
});
vi.mock("server-only", () => ({}));

const SECRET = "whsec_order_xxxxxxxx";
const modules = import.meta.glob("../../../../../convex/**/*.ts");
type Sub = { id: string; customer: string; status: string; cancel_at_period_end: boolean; metadata: Record<string, string>; items: { data: { price: { id: string; unit_amount: number }; current_period_end: number }[] } };
type Message = { type: string; object: object };

let held: Map<string, Sub>;
let messages: Message[];
let t: ReturnType<typeof convexTest>;
/** Runs just before a read of Stripe is answered or a save reaches our database, so a test can interleave two messages. */
let beforeRead: ((id: string) => Promise<void> | void) | undefined;
let beforeSave: ((args: { status?: string }) => Promise<void> | void) | undefined;

vi.mock("@/lib/stripe", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/stripe")>();
  return {
    ...actual,
    getStripe: () => {
      const stripe = actual.getStripe();
      stripe.subscriptions.retrieve = (async (id: string) => {
        if (!held.has(id)) throw new Stripe.errors.StripeInvalidRequestError({ type: "invalid_request_error", code: "resource_missing", message: "No such subscription" });
        const answer = structuredClone(held.get(id));
        await beforeRead?.(id);
        return answer;
      }) as never;
      stripe.subscriptions.cancel = (async (id: string) => change(id, { status: "canceled" })) as never;
      stripe.subscriptions.update = (async (id: string, { metadata, ...next }: Partial<Sub>) => {
        // Like Stripe: metadata is merged, and an empty value removes the key.
        const merged = Object.fromEntries(Object.entries({ ...held.get(id)!.metadata, ...metadata }).filter(([, value]) => value !== ""));
        return change(id, { ...next, metadata: merged });
      }) as never;
      return stripe;
    },
  };
});
vi.mock("convex/browser", () => ({
  ConvexHttpClient: class {
    async mutation(reference: never, args: never) {
      await beforeSave?.(args);
      return t.mutation(reference, ...([args] as never));
    }
  },
}));

function send(sub: Sub, type = "updated") {
  messages.push({ type: `customer.subscription.${type}`, object: structuredClone(sub) });
}
function change(id: string, next: Partial<Sub>) {
  const sub = held.get(id)!;
  Object.assign(sub, next);
  send(sub, sub.status === "canceled" ? "deleted" : "updated");
  return sub;
}
function create(id: string, status: string, metadata: Record<string, string> = { ownerId: "owner" }, price = { id: "price_pro", unit_amount: 1_900 }) {
  const sub: Sub = { id, customer: "cus_1", status, cancel_at_period_end: false, metadata, items: { data: [{ price, current_period_end: 1_900_000_000 }] } };
  held.set(id, sub);
  send(sub, "created");
}
/** A checkout without a trial, message for message as Stripe sends them, all in one second. */
function buy(id: string) {
  create(id, "incomplete");
  change(id, { status: "active" });
  messages.push({ type: "checkout.session.completed", object: { id: `cs_${id}`, customer: "cus_1", subscription: id, client_reference_id: "owner", metadata: { ownerId: "owner" } } });
}
async function deliver(message: Message) {
  const { POST } = await import("./route");
  const payload = JSON.stringify({ id: "evt_1", object: "event", created: 1_800_000_000, type: message.type, data: { object: message.object } });
  const signature = Stripe.webhooks.generateTestHeaderString({ payload, secret: SECRET });
  return POST(new Request("http://localhost/api/stripe/webhook", { method: "POST", body: payload, headers: { "stripe-signature": signature } }));
}
const account = () => t.run((ctx) => ctx.db.query("billingAccounts").unique()) as Promise<Record<string, unknown> | null>;
const project = () => t.run((ctx) => ctx.db.query("projects").first()) as Promise<Record<string, unknown> | null>;

function orders<T>(items: T[]): T[][] {
  return items.length < 2 ? [items] : items.flatMap((item, i) => orders([...items.slice(0, i), ...items.slice(i + 1)]).map((rest) => [item, ...rest]));
}
const label = (order: Message[]) => order.map((m) => `${m.type.split(".").at(-1)}:${(m.object as Sub).status ?? ""}`).join(" > ");

async function reset() {
  held = new Map();
  messages = [];
  beforeRead = beforeSave = undefined;
  t = convexTest(schema, modules);
  t.registerComponent("betterAuth", authSchema, import.meta.glob("../../../../../convex/betterAuth/**/*.ts"));
  await t.run((ctx) => ctx.db.insert("projects", { name: "Bot", clerkUserId: "owner", ownerId: "owner" } as never));
}

/** Runs the same story once per order of its messages, and once more with every message sent twice. */
async function inEveryOrder(story: () => Promise<void> | void, check: (order: string) => Promise<void>) {
  await reset();
  await story();
  const count = messages.length;
  for (const order of orders([...Array(count).keys()])) {
    for (const twice of [false, true]) {
      await reset();
      await story();
      const arriving = order.map((i) => messages[i]);
      messages = [];
      for (const message of twice ? [...arriving, ...arriving] : arriving) expect((await deliver(message)).status).toBe(200);
      await check(label(arriving) + (twice ? " (twice)" : ""));
    }
  }
}

beforeEach(async () => {
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_xxxxxxxxxxxx");
  vi.stubEnv("STRIPE_WEBHOOK_SECRET", SECRET);
  vi.stubEnv("STRIPE_SYNC_SECRET", "sync_xxxxxxxxxxxx");
  vi.stubEnv("NEXT_PUBLIC_CONVEX_URL", "https://example.convex.cloud");
  vi.spyOn(console, "error").mockImplementation(() => {});
  await reset();
});

describe("Stripe messages in any order", () => {
  test("someone who paid is on the plan", () => inEveryOrder(() => buy("sub_1"), async (order) => {
    expect(await account(), order).toMatchObject({ planTier: "pro", stripeSubscriptionStatus: "active", stripeSubscriptionId: "sub_1" });
    expect(await project(), order).toMatchObject({ planTier: "pro" });
  }));

  test("someone whose plan was cancelled at once is on Free", () => inEveryOrder(() => {
    create("sub_1", "active");
    change("sub_1", { cancel_at_period_end: true });
    change("sub_1", { status: "canceled" });
  }, async (order) => {
    expect(await account(), order).toMatchObject({ planTier: "free", stripeSubscriptionStatus: "canceled" });
    expect(await project(), order).toMatchObject({ planTier: "free" });
  }));

  test("someone who left and came back is on the new plan, however late the old plan's messages are", () => inEveryOrder(() => {
    buy("sub_old");
    messages.splice(0, 2); // The two subscription messages arrived; its checkout message is the late one.
    change("sub_old", { status: "canceled" });
    create("sub_new", "active", { ownerId: "owner" }, { id: "price_team", unit_amount: 3_900 });
  }, async (order) => {
    expect(await account(), order).toMatchObject({ planTier: "team", stripeSubscriptionId: "sub_new" });
  }));

  test("a new plan's failed payment and cancellation count after a late message of the old plan", async () => {
    buy("sub_old");
    const late = messages.pop()!;
    change("sub_old", { status: "canceled" });
    buy("sub_new");
    for (const message of messages.splice(0)) await deliver(message);
    await deliver(late);
    change("sub_new", { status: "past_due" });
    await deliver(messages.pop()!);
    const since = (await account())?.pastDueSince;
    expect(since).toBeTypeOf("number");
    await deliver(late);
    expect((await account())?.pastDueSince).toBe(since);
    change("sub_new", { status: "canceled" });
    await deliver(messages.pop()!);
    expect(await account()).toMatchObject({ planTier: "free", stripeSubscriptionStatus: "canceled", stripeSubscriptionId: "sub_new" });
  });

  test("a new plan replaces one that ended at Stripe before we heard about it", async () => {
    create("sub_old", "active");
    await deliver(messages.pop()!);
    change("sub_old", { status: "canceled" });
    const late = messages.pop()!;
    create("sub_new", "active");
    await deliver(messages.pop()!);
    expect(await account()).toMatchObject({ planTier: "pro", stripeSubscriptionId: "sub_new" });
    await deliver(late);
    expect(await account()).toMatchObject({ planTier: "pro", stripeSubscriptionId: "sub_new" });
  });

  test("two messages handled at once: the slow one, holding an older read, does not win", async () => {
    create("sub_1", "incomplete");
    const [created] = messages.splice(0);
    let release = () => {};
    const held1 = new Promise<void>((resolve) => { release = resolve; });
    beforeSave = async (args) => { if (args.status === "incomplete") await held1; };
    const slow = deliver(created);
    await new Promise((resolve) => setTimeout(resolve, 20)); // The slow one has read "incomplete" and waits to save it.
    change("sub_1", { status: "active" });
    await deliver(messages.pop()!);
    expect(await account()).toMatchObject({ planTier: "pro" });
    release();
    await slow;
    expect(await account()).toMatchObject({ planTier: "pro", stripeSubscriptionStatus: "active" });
  });

  test("a failure halfway asks Stripe to send the message again, and that repairs it", async () => {
    buy("sub_1");
    let reads = 0;
    beforeRead = () => { if (++reads === 2) throw new Error("Stripe is down"); };
    await expect(deliver(messages[0])).rejects.toThrow("Stripe is down");
    await deliver(messages[0]);
    expect(await account()).toMatchObject({ planTier: "pro" });
  });

  test("a guest's plan waits for its owner, and a late first message then lands on their account", async () => {
    create("sub_1", "active", { guest: "1" });
    const created = messages.pop()!;
    expect(await (await deliver(created)).json()).toMatchObject({ deferred: "guest" });
    expect(await account()).toBeNull();
    held.get("sub_1")!.metadata = { ownerId: "owner" };
    await deliver(created);
    expect(await account()).toMatchObject({ ownerId: "owner", planTier: "pro" });
  });
});

describe("a plan and the workspace its payer created", () => {
  const PRO = { id: "price_pro", unit_amount: 1_900 };
  const TEAM = { id: "price_team", unit_amount: 3_900 };
  const priced = (price: typeof PRO) => ({ items: { data: [{ price, current_period_end: 1_900_000_000 }] } });

  /** The payer has two projects, one of them in the workspace, where a teammate made a third. */
  async function workspace() {
    const { adapter } = components.betterAuth;
    const add = async (model: string, data: object) => ((await t.mutation(adapter.create, { input: { model, data } as never })) as { _id: string })._id;
    const organizationId = await add("organization", { name: "Acme", slug: "acme", createdAt: 1 });
    await add("member", { organizationId, userId: "owner", role: "owner", createdAt: 1 });
    await add("member", { organizationId, userId: "mate", role: "member", createdAt: 60_000 });
    await t.run(async (ctx) => {
      for (const userId of ["owner", "mate"]) await ctx.db.insert("projects", { name: userId, clerkOrgId: organizationId, clerkUserId: userId, ownerId: userId, apiKeyHash: userId, apiKeyStatus: "active" } as never);
      await ctx.db.patch((await ctx.db.query("projects").first())!._id as never, { apiKeyHash: "personal", apiKeyStatus: "active" } as never);
    });
  }
  /** The plan each project's incoming data is held to: the payer's personal one, their workspace one, the teammate's. */
  const plans = () => Promise.all(["personal", "owner", "mate"].map(async (apiKeyHash) => (await t.query(api.projects.getProjectByApiKey, { apiKeyHash }))?.planTier));

  const stories: [string, () => void, string[]][] = [
    ["bought Team", () => { create("sub_1", "incomplete", undefined, TEAM); change("sub_1", { status: "active" }); }, ["team", "team", "team"]],
    ["went from Pro to Team", () => { create("sub_1", "active", undefined, PRO); change("sub_1", priced(TEAM)); }, ["team", "team", "team"]],
    ["went from Team to Pro", () => { create("sub_1", "active", undefined, TEAM); change("sub_1", priced(PRO)); }, ["pro", "pro", "free"]],
    ["missed a payment and paid later", () => { create("sub_1", "active", undefined, TEAM); change("sub_1", { status: "past_due" }); change("sub_1", { status: "active" }); }, ["team", "team", "team"]],
    ["cancelled", () => { create("sub_1", "active", undefined, TEAM); change("sub_1", { status: "canceled" }); }, ["free", "free", "free"]],
  ];
  test.each(stories)("someone who %s, in every order and with every message twice", (_, happens, expected) =>
    inEveryOrder(async () => { await workspace(); happens(); }, async (order) => expect(await plans(), order).toEqual(expected)));
});

describe("AI check level messages in any order", () => {
  const LEVEL = { id: "price_level", unit_amount: 1_500 };
  const metadata = async () => ({ kind: "ai_checks_level", projectId: String((await project())!._id) });

  test("a paid level counts and a cancelled one does not", async () => {
    await inEveryOrder(async () => { create("lvl", "incomplete", await metadata(), LEVEL); change("lvl", { status: "active" }); },
      async (order) => expect(await project(), order).toMatchObject({ aiCheckLevel: 20_000 }));
    await inEveryOrder(async () => { create("lvl", "active", await metadata(), LEVEL); change("lvl", { status: "canceled" }); },
      async (order) => expect(await project(), order).toMatchObject({ aiCheckLevel: 0 }));
  });

  test("a level bought right after stopping another is kept, not cancelled as a second one", async () => {
    create("lvl_old", "active", await metadata(), LEVEL);
    await deliver(messages.pop()!);
    change("lvl_old", { status: "canceled" });
    messages.pop(); // Still on its way.
    create("lvl_new", "active", await metadata(), LEVEL);
    await deliver(messages.pop()!);
    expect(held.get("lvl_new")!.status).toBe("active");
    expect(await project()).toMatchObject({ aiCheckLevel: 20_000, aiCheckLevelSubscriptionId: "lvl_new" });
  });

  test("the nightly job ends a level on a Free project and resumes it on a paid one, and one already gone at Stripe does not stop the rest", async () => {
    const { matchAiCheckLevels } = await import("@/lib/stripe-sync");
    const { getStripe } = await import("@/lib/stripe");
    await t.run((ctx) => ctx.db.insert("projects", { name: "Gone", clerkUserId: "other", aiCheckLevel: 5_000, aiCheckLevelSubscriptionId: "lvl_gone" }));
    await t.run((ctx) => ctx.db.insert("projects", { name: "Paid", clerkUserId: "third", planTier: "pro", aiCheckLevel: 5_000, aiCheckLevelSubscriptionId: "lvl_paid" }));
    await t.run(async (ctx) => ctx.db.patch((await ctx.db.query("projects").first())!._id, { aiCheckLevel: 20_000, aiCheckLevelSubscriptionId: "lvl" }));
    create("lvl", "active", await metadata(), LEVEL);
    create("lvl_paid", "active", {}, LEVEL);
    const client = { query: (reference: never, args: never) => t.query(reference, ...([args] as never)), mutation: (reference: never, args: never) => t.mutation(reference, ...([args] as never)) } as never;
    const nightly = () => matchAiCheckLevels({ stripe: getStripe(), client, syncSecret: "sync_xxxxxxxxxxxx" });
    expect(await nightly()).toEqual({ ended: 1, resumed: 0 });
    // What is paid for stays: it only stops renewing.
    expect(["lvl", "lvl_paid"].map((id) => [held.get(id)!.status, held.get(id)!.cancel_at_period_end])).toEqual([["active", true], ["active", false]]);
    await deliver(messages.at(-1)!);
    // The owner got their role back, which Stripe knows nothing about.
    await t.run(async (ctx) => ctx.db.patch((await ctx.db.query("projects").first())!._id, { planTier: "pro" }));
    expect(await nightly()).toMatchObject({ resumed: 1 });
    expect(held.get("lvl")).toMatchObject({ status: "active", cancel_at_period_end: false });
  });

  test("one level Stripe refuses to change does not keep the nightly job from ending the others", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { matchAiCheckLevels } = await import("@/lib/stripe-sync");
    const { getStripe } = await import("@/lib/stripe");
    for (const id of ["lvl_bad", "lvl_ok"]) {
      const projectId = await t.run((ctx) => ctx.db.insert("projects", { name: id, clerkUserId: id, aiCheckLevel: 20_000, aiCheckLevelSubscriptionId: id }));
      create(id, "active", { kind: "ai_checks_level", projectId }, LEVEL);
    }
    beforeRead = (id) => { if (id === "lvl_bad") throw new Error("Stripe is busy"); };
    const client = { query: (reference: never, args: never) => t.query(reference, ...([args] as never)), mutation: (reference: never, args: never) => t.mutation(reference, ...([args] as never)) } as never;
    await expect(matchAiCheckLevels({ stripe: getStripe(), client, syncSecret: "sync_xxxxxxxxxxxx" })).rejects.toThrow("1 AI check levels");
    expect(["lvl_bad", "lvl_ok"].map((id) => held.get(id)!.cancel_at_period_end)).toEqual([false, true]);
  });

  test("a level whose own payment is late stops at once when its project is on Free", async () => {
    await planWithLevel();
    change("lvl", { status: "past_due" });
    await deliverAll();
    expect(held.get("lvl")!.status).toBe("past_due");
    await eightDaysLate();
    expect(held.get("lvl")!.status).toBe("canceled");
    expect(await project()).toMatchObject({ aiCheckLevel: 0 });
  });

  /** A Pro plan with a paid AI check level, all messages delivered. */
  async function planWithLevel() {
    create("sub_1", "active");
    await deliverAll();
    create("lvl", "active", await metadata(), LEVEL);
    await deliverAll();
  }
  async function deliverAll() {
    while (messages.length) expect((await deliver(messages.shift()!)).status).toBe(200);
  }

  async function failingFor8Days() {
    change("sub_1", { status: "past_due" });
    await deliverAll();
    const pastDueSince = Date.now() - 8 * 86_400_000;
    await t.run(async (ctx) => {
      await ctx.db.patch((await ctx.db.query("billingAccounts").unique())!._id, { pastDueSince });
      await ctx.db.patch((await ctx.db.query("projects").first())!._id, { pastDueSince });
    });
  }
  /** The plan's payment has been failing for 8 days, and Stripe sends another message about it. */
  async function eightDaysLate() {
    await failingFor8Days();
    change("sub_1", { status: "past_due" });
    await deliverAll();
  }

  test("a late plan payment does not take away a level that is already paid for", async () => {
    await planWithLevel();
    await eightDaysLate();
    expect(held.get("lvl")).toMatchObject({ status: "active", cancel_at_period_end: true });
    change("sub_1", { status: "active" });
    await deliverAll();
    expect(held.get("lvl")).toMatchObject({ status: "active", cancel_at_period_end: false });
    expect(held.get("lvl")!.metadata.stoppedOnFree).toBeUndefined();
    expect(await project()).toMatchObject({ planTier: "pro", aiCheckLevel: 20_000 });
  });

  test("the plan is paid before the message about the ending level arrives, and the level still goes on", async () => {
    await planWithLevel();
    await failingFor8Days();
    change("sub_1", { status: "past_due" });
    await deliver(messages.shift()!);
    const aboutLevel = messages.splice(0);
    expect(aboutLevel).toHaveLength(1);
    change("sub_1", { status: "active" });
    await deliver(messages.shift()!);
    messages.push(...aboutLevel);
    await deliverAll();
    expect(held.get("lvl")).toMatchObject({ status: "active", cancel_at_period_end: false });
  });

  test("a level the customer stopped is never started again", async () => {
    await planWithLevel();
    change("lvl", { cancel_at_period_end: true });
    await deliverAll();
    await eightDaysLate();
    change("sub_1", { status: "active" });
    await deliverAll();
    expect(held.get("lvl")).toMatchObject({ status: "active", cancel_at_period_end: true });
  });

  test("an end date set after ours was taken off counts as the customer's", async () => {
    await planWithLevel();
    change("lvl", { metadata: { ...(await metadata()), stoppedOnFree: "1" } });
    await deliverAll();
    change("lvl", { cancel_at_period_end: true });
    await deliverAll();
    expect(held.get("lvl")).toMatchObject({ status: "active", cancel_at_period_end: true });
  });

  test("a cancelled plan still stops its level at once", async () => {
    await planWithLevel();
    change("sub_1", { status: "canceled" });
    await deliverAll();
    expect(held.get("lvl")!.status).toBe("canceled");
    expect(await project()).toMatchObject({ planTier: "free", aiCheckLevel: 0 });
  });

  test("a real second level is still cancelled", async () => {
    create("lvl_a", "active", await metadata(), LEVEL);
    create("lvl_b", "active", await metadata(), LEVEL);
    for (const message of messages.splice(0)) await deliver(message);
    expect(["lvl_a", "lvl_b"].map((id) => held.get(id)!.status)).toEqual(["active", "canceled"]);
    expect(await project()).toMatchObject({ aiCheckLevel: 20_000, aiCheckLevelSubscriptionId: "lvl_a" });
  });
});
