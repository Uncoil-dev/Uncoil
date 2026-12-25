import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { convexTest } from "convex-test";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api } from "convex/_generated/api";
import authSchema from "../../convex/betterAuth/schema";
import schema from "../../convex/schema";

// The real database functions run against stand-ins for Stripe and trace storage, so each test checks what is left in all three.
const state = vi.hoisted(() => ({
  client: null as unknown,
  traces: new Set<string>(),
  subscriptions: {} as Record<string, { status: string; cancel_at_period_end: boolean }>,
  down: new Set<string>(),
}));
vi.mock("@/lib/auth-server", () => ({ isAuthenticated: async () => true }));
vi.mock("@/lib/convex-server", () => ({ getAuthedConvexClient: async () => state.client }));
vi.mock("@/lib/tinybird", () => ({
  deleteProjectAnalytics: async (projectId: string) => {
    if (state.down.has("traces")) throw new Error("storage down");
    state.traces.delete(projectId);
  },
}));
vi.mock("@/lib/stripe", () => ({
  getStripe: () => {
    const reach = (id: string) => { if (state.down.has("stripe")) throw new Error("stripe down"); return state.subscriptions[id]; };
    return { subscriptions: { retrieve: async (id: string) => reach(id), update: async (id: string, change: object) => Object.assign(reach(id), change) } };
  },
}));

const { POST } = await import("@/app/(frontend)/api/projects/[projectId]/delete/route");
const { deleteProjectCompletely } = await import("./delete-project");
const { finishProjectDeletions } = await import("./finish-project-deletions");
const modules = import.meta.glob("../../convex/**/*.ts");
const SECRET = "retention-test-secret";
const HOUR = 60 * 60 * 1000;

beforeEach(() => {
  vi.stubEnv("STRIPE_SECRET_KEY", ["sk", "test", "placeholder"].join("_"));
  vi.stubEnv("UNCOIL_RETENTION_SECRET", SECRET);
  vi.spyOn(console, "error").mockImplementation(() => {});
  state.down.clear();
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

/** A project with traces, a paid monthly AI check level and an old plan next to the plan its owner's account already pays for. */
async function setup() {
  const t = convexTest(schema, modules);
  t.registerComponent("betterAuth", authSchema, import.meta.glob("../../convex/betterAuth/**/*.ts"));
  const projectId = await t.run(async (ctx) => {
    await ctx.db.insert("billingAccounts", { ownerId: "owner", planTier: "pro", stripeSubscriptionId: "sub_account", stripeSubscriptionStatus: "active", updatedAt: 0 });
    return ctx.db.insert("projects", { name: "Acme", clerkOrgId: "org", clerkUserId: "owner", aiCheckLevel: 20_000, aiCheckLevelSubscriptionId: "sub_level", stripeSubscriptionId: "sub_extra", stripeSubscriptionStatus: "active" });
  });
  state.traces = new Set([projectId, "other"]);
  state.subscriptions = Object.fromEntries(["sub_account", "sub_level", "sub_extra"].map((id) => [id, { status: "active", cancel_at_period_end: false }]));
  const owner = t.withIdentity({ subject: "owner", orgId: "org" });
  state.client = owner;
  const setAccount = (set: object) => t.run(async (ctx) => { const account = await ctx.db.query("billingAccounts").first(); await ctx.db.patch(account!._id, set); });
  const viaRoute = (name = "Acme") => deleteProjectCompletely(projectId, name, "DELETE", (async (_url: string, init: RequestInit) =>
    POST(new Request("https://uncoil.dev/x", init) as never, { params: Promise.resolve({ projectId }) })) as typeof fetch);
  const left = async () => ({
    project: (await t.run((ctx) => ctx.db.get(projectId))) !== null,
    traces: state.traces.has(projectId),
    renewing: Object.keys(state.subscriptions).filter((id) => !state.subscriptions[id].cancel_at_period_end),
    unfinished: (await t.run((ctx) => ctx.db.query("projectDeletions").collect())).filter((row) => !row.finishedAt).length,
  });
  const job = (later = 0) => finishProjectDeletions(t as never, SECRET, Date.now() + later);
  return { t, projectId, owner, setAccount, viaRoute, left, job };
}
const untouched = { project: true, traces: true, renewing: ["sub_account", "sub_level", "sub_extra"], unfinished: 0 };

test("a delete button stops the project's subscriptions, clears its traces and keeps the account's own plan", async () => {
  const { viaRoute, left, job } = await setup();
  await viaRoute();
  expect(await left()).toEqual({ project: false, traces: false, renewing: ["sub_account"], unfinished: 1 });
  expect(state.traces.has("other")).toBe(true);
  expect(await job(HOUR)).toBe(0);
  expect((await left()).unfinished).toBe(0);
});

test("nothing is deleted when Stripe cannot be reached or the name is wrong", async () => {
  const { viaRoute, left } = await setup();
  await expect(viaRoute("acme")).rejects.toThrow("does not match");
  state.down.add("stripe");
  await expect(viaRoute()).rejects.toThrow("nothing was deleted");
  expect(await left()).toEqual(untouched);
});

test("the project stays when its traces cannot be cleared, and a second try finishes", async () => {
  const { viaRoute, left } = await setup();
  state.down.add("traces");
  await expect(viaRoute()).rejects.toThrow("the project was not deleted. The project's own subscription will not renew.");
  expect(await left()).toMatchObject({ project: true, traces: true, renewing: ["sub_account"] });
  state.down.clear();
  await viaRoute();
  expect(await left()).toMatchObject({ project: false, traces: false });
});

test("a project whose AI check level was stopped earlier can still be deleted", async () => {
  const { viaRoute, left } = await setup();
  state.subscriptions.sub_level.status = "canceled";
  await viaRoute();
  expect((await left()).project).toBe(false);
});

test("a deletion that reached only the database is finished by the daily job, which keeps trying until both are done", async () => {
  const { owner, projectId, left, job } = await setup();
  await owner.mutation(api.projects.deleteProject, { projectId, confirmationName: "Acme", confirmationWord: "DELETE" });
  expect(await left()).toMatchObject({ project: false, traces: true, unfinished: 1 });

  state.down.add("stripe");
  expect(await job(HOUR)).toBe(1);
  expect(await left()).toMatchObject({ traces: false, renewing: ["sub_account", "sub_level", "sub_extra"], unfinished: 1 });

  state.down.clear();
  // A step that was still on its way when the traces were cleared.
  state.traces.add(projectId);
  expect(await job(HOUR)).toBe(0);
  expect(await left()).toEqual({ project: false, traces: false, renewing: ["sub_account"], unfinished: 0 });
});

test("a fresh deletion stays listed, since steps can still arrive for a while", async () => {
  const { viaRoute, left, job } = await setup();
  await viaRoute();
  expect(await job()).toBe(0);
  expect((await left()).unfinished).toBe(1);
});

test("a deletion is not called finished while records are left, and the job clears them", async () => {
  const { t, projectId, viaRoute, left, job } = await setup();
  await viaRoute();
  await t.finishAllScheduledFunctions(() => {});
  // Saved by a check that was still running when the project went.
  await t.run((ctx) => ctx.db.insert("traceSummaries", { projectId, runId: "r", intent: "text", sentiment: "ok", outcome: "ok", issues: [] }));
  expect(await job(HOUR)).toBe(1);
  expect((await left()).unfinished).toBe(1);
  await t.finishAllScheduledFunctions(() => {});
  expect(await t.run((ctx) => ctx.db.query("traceSummaries").collect())).toEqual([]);
  expect(await job(HOUR)).toBe(0);
  expect((await left()).unfinished).toBe(0);
});

test.each(["canceled", "incomplete_expired"])("an old plan moves to an account whose own plan is %s and keeps running", async (status) => {
  const { t, viaRoute, left, setAccount } = await setup();
  await setAccount({ stripeSubscriptionStatus: status });
  await viaRoute();
  expect((await left()).renewing).toEqual(["sub_account", "sub_extra"]);
  expect((await t.run((ctx) => ctx.db.query("billingAccounts").first()))?.stripeSubscriptionId).toBe("sub_extra");
});

test("the daily job leaves a plan alone that the account has started using since the deletion", async () => {
  const { viaRoute, left, job, setAccount } = await setup();
  await viaRoute();
  // The account's own plan ended, the old one took its place, and its owner turned renewal back on.
  await setAccount({ stripeSubscriptionId: "sub_extra" });
  state.subscriptions.sub_extra.cancel_at_period_end = false;
  state.subscriptions.sub_level.cancel_at_period_end = false;
  expect(await job(HOUR)).toBe(0);
  expect(await left()).toMatchObject({ renewing: ["sub_account", "sub_extra"], unfinished: 0 });
});

test("a finished deletion is remembered for a month, so a level paid for at the last moment is recognised", async () => {
  vi.stubEnv("STRIPE_SYNC_SECRET", "sync_xxxxxxxxxxxx");
  const { t, projectId, viaRoute, job } = await setup();
  const latePayment = () => t.mutation(api.billing.setAiCheckLevel, { syncSecret: "sync_xxxxxxxxxxxx", projectId, stripeSubscriptionId: "sub_late", status: "active", level: 20_000 });
  await viaRoute();
  await job(HOUR);
  await job(29 * 24 * HOUR);
  expect(await latePayment()).toEqual({ synced: false, projectDeleted: true });
  await job(30 * 24 * HOUR);
  expect(await latePayment()).toEqual({ synced: false, projectDeleted: false });
});

test("only project admins can read what would be stopped, and only the job can list or finish deletions", async () => {
  const { t, projectId } = await setup();
  const as = (orgRole: string, orgId = "org") => t.withIdentity({ subject: "someone", orgId, orgRole }).query(api.projects.subscriptionsToStopOnDelete, { projectId });
  expect(await as("org:admin")).toEqual(["sub_level", "sub_extra"]);
  expect(await as("org:member")).toBeNull();
  expect(await as("org:admin", "elsewhere")).toBeNull();
  await expect(t.query(api.retention.listProjectDeletions, { jobSecret: "wrong", cursor: null })).rejects.toThrow("unauthorized");
  await expect(t.query(api.retention.isPlanInUse, { jobSecret: "wrong", stripeSubscriptionId: "sub_extra" })).rejects.toThrow("unauthorized");
  const deletionId = await t.run((ctx) => ctx.db.insert("projectDeletions", { deletedProjectId: projectId, subscriptionIds: [], deletedAt: 0 }));
  await expect(t.mutation(api.retention.settleProjectDeletion, { jobSecret: "wrong", deletionId, forget: true })).rejects.toThrow("unauthorized");
});

test("no screen or route deletes a project through the database alone", () => {
  const src = new URL("..", import.meta.url).pathname;
  const direct = readdirSync(src, { recursive: true, encoding: "utf8" })
    .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file) && readFileSync(join(src, file), "utf8").includes("projects.deleteProject"));
  expect(direct).toEqual(["app/(frontend)/api/projects/[projectId]/delete/route.ts"]);
});
