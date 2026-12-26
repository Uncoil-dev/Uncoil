import { convexTest } from "convex-test";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api, components, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import authSchema from "./betterAuth/schema";
import { monthStartIso } from "./monthlySpans";
import schema from "./schema";
import { planById } from "../src/lib/pricing-plans";
const modules = import.meta.glob("./**/*.ts");

const DAY = 86_400_000;
const syncSecret = "sync-secret-for-tests";
beforeEach(() => {
  process.env.STRIPE_SYNC_SECRET = syncSecret;
  process.env.UNCOIL_API_KEY_HASH_SECRET = "hash-secret-for-tests";
  process.env.BETTER_AUTH_SECRET = "test-secret-".padEnd(40, "x");
});
afterEach(() => { vi.useRealTimers(); });

/** Boss created and owns Acme, Mate is a member there and Second an admin. Everyone starts on Free, with one project each in Acme and a personal one for Boss and Mate. */
async function setup() {
  const t = convexTest(schema, modules);
  t.registerComponent("betterAuth", authSchema, import.meta.glob("./betterAuth/**/*.ts"));
  const { adapter } = components.betterAuth;
  const create = async (model: string, data: Record<string, unknown>) =>
    ((await t.mutation(adapter.create, { input: { model, data } as never })) as { _id: string })._id;
  const person = (name: string) => create("user", { name, email: `${name.toLowerCase()}@acme.com`, emailVerified: true, createdAt: 1, updatedAt: 1 });
  const orgId = await create("organization", { name: "Acme", slug: "acme", createdAt: 1 });
  const [boss, mate, second] = [await person("Boss"), await person("Mate"), await person("Second")];
  const join = (userId: string, role: string, createdAt = 60_000) => create("member", { organizationId: orgId, userId, role, createdAt });
  const seat = { boss: await join(boss, "owner", 1), mate: await join(mate, "member"), second: await join(second, "admin") };
  let n = 0;
  /** A project whose key hash is its name, with spans already saved this month. */
  const project = (name: string, ownerId: string, clerkOrgId?: string, spans = 0) => t.run(async (ctx) => {
    const id = await ctx.db.insert("projects", { name, clerkOrgId, clerkUserId: ownerId, ownerId, planTier: "free", apiKeyHash: name, apiKeyStatus: "active", createdAt: ++n });
    await ctx.db.insert("monthlySpans", { projectId: id, monthStart: monthStartIso(), spans, complete: true });
    return id;
  });
  const ids = {
    boss: await project("boss", boss, orgId, 1),
    mate: await project("mate", mate, orgId, 10),
    second: await project("second", second, orgId, 100),
    bossOwn: await project("bossOwn", boss, undefined, 1_000),
    mateOwn: await project("mateOwn", mate, undefined, 10_000),
  };
  const pay = (ownerId: string, planTier: "pro" | "team", status = "active") =>
    t.mutation(api.billing.syncSubscription, { syncSecret, ownerId, stripeCustomerId: `cus_${ownerId}`, stripeSubscriptionId: `sub_${ownerId}`, status, planTier });
  /** What ingest is told: the plan, and the account the spans count against. */
  const ingest = async (name: string) => {
    const found = (await t.query(api.projects.getProjectByApiKey, { apiKeyHash: name }))!;
    return [found.planTier, found.ownerId];
  };
  const inAcme = (id: string, role: string) => t.withIdentity({ subject: id, org_id: orgId, org_role: role });
  const alone = (id: string) => t.withIdentity({ subject: id });
  const setRole = (memberId: string, role: string) => t.run((ctx) => ctx.runMutation(adapter.updateOne, { input: { model: "member", where: [{ field: "_id", value: memberId }], update: { role } } } as never));
  const refresh = () => t.mutation(internal.endedMemberships.ownersChanged, { organizationId: orgId });
  return { t, create, project, orgId, boss, mate, second, seat, ids, pay, ingest, inAcme, alone, setRole, refresh };
}

test("the workspace owner's plan covers teammates' projects there, and nobody's personal ones", async () => {
  const s = await setup();
  await s.pay(s.boss, "team");
  for (const name of ["boss", "mate", "second", "bossOwn"]) expect(await s.ingest(name), name).toEqual(["team", s.boss]);
  expect(await s.ingest("mateOwn")).toEqual(["free", s.mate]);

  // Each span counts once: the owner's four projects together, the teammate's personal one alone.
  const mate = s.inAcme(s.mate, "member");
  expect(await mate.query(api.billing.getMonthlyUsage, { projectId: s.ids.mate })).toMatchObject({ spans: 1_111, projectSpans: 10, projects: 4, planTier: "team", paidByOwner: true });
  expect(await mate.query(api.billing.getMyUsage, {})).toMatchObject({ planTier: "free", spans: 10_000, projects: 1, workspaceTier: "team" });
  const boss = s.inAcme(s.boss, "owner");
  expect(await boss.query(api.billing.getMyUsage, {})).toMatchObject({ planTier: "team", spans: 1_111, projects: 4, workspaceTier: null });
  expect((await boss.query(api.billing.getMonthlyUsage, { projectId: s.ids.mate }))?.paidByOwner).toBe(false);
  expect(await s.alone(s.mate).query(api.billing.getMyUsage, {})).toMatchObject({ workspaceTier: null });
});

test("Pro covers only the projects its payer made, in a workspace they created too", async () => {
  const s = await setup();
  await s.pay(s.boss, "pro");
  for (const name of ["boss", "bossOwn"]) expect(await s.ingest(name), name).toEqual(["pro", s.boss]);
  for (const [name, id] of [["mate", s.mate], ["second", s.second]]) expect(await s.ingest(name), name).toEqual(["free", id]);
  expect(await s.inAcme(s.boss, "owner").query(api.billing.getMyUsage, {})).toMatchObject({ projects: 2, spans: 1_001 });
  expect(await s.inAcme(s.mate, "member").query(api.billing.getMyUsage, {})).toMatchObject({ workspaceTier: null });
  // Up to Team and back down: the teammates' projects follow each time.
  await s.pay(s.boss, "team");
  expect(await s.ingest("mate")).toEqual(["team", s.boss]);
  await s.pay(s.boss, "pro");
  expect(await s.ingest("mate")).toEqual(["free", s.mate]);
});

test("someone made co-owner of a workspace does not share their plan with it", async () => {
  const s = await setup();
  await s.pay(s.second, "team");
  await s.setRole(s.seat.second, "admin,owner");
  await s.refresh();
  await s.pay(s.second, "team");
  expect(await s.ingest("second")).toEqual(["team", s.second]);
  for (const [name, id] of [["mate", s.mate], ["boss", s.boss]]) expect(await s.ingest(name), name).toEqual(["free", id]);
  expect(await s.alone(s.second).query(api.billing.getMyUsage, {})).toMatchObject({ projects: 1, spans: 100 });
});

test.each(["member", "admin", "viewer"])("a plan paid by someone who is only %s covers their own projects, not the workspace's", async (role) => {
  const s = await setup();
  await s.setRole(s.seat.mate, role);
  await s.pay(s.mate, "team");
  expect(await s.ingest("mate")).toEqual(["team", s.mate]);
  expect(await s.ingest("boss")).toEqual(["free", s.boss]);
  expect(await s.ingest("second")).toEqual(["free", s.second]);
});

test("when the owner's plan ends, every project falls back to its creator's own plan", async () => {
  const s = await setup();
  await s.pay(s.mate, "pro");
  await s.pay(s.boss, "team");
  expect(await s.ingest("mate")).toEqual(["team", s.boss]);
  expect(await s.ingest("mateOwn")).toEqual(["pro", s.mate]);
  await s.pay(s.boss, "team", "canceled");
  expect(await s.ingest("mate")).toEqual(["pro", s.mate]);
  expect(await s.ingest("second")).toEqual(["free", s.second]);
  expect((await s.t.run((ctx) => ctx.db.get(s.ids.second)))?.workspacePlan).toBeUndefined();
});

test("a teammate's better plan keeps their project, and an equal one leaves it to the owner", async () => {
  const s = await setup();
  await s.pay(s.boss, "team");
  const mateHas = (planTier: "team" | "enterprise") => s.t.run((ctx) => ctx.db.patch(s.ids.mate, { planTier }));
  await mateHas("enterprise");
  expect((await s.ingest("mate"))[0]).toBe("enterprise");
  await mateHas("team");
  expect(await s.ingest("mate")).toEqual(["team", s.boss]);
});

test("a late payment by the owner covers teammates for seven days, then each falls back without any message from Stripe", async () => {
  const s = await setup();
  await s.pay(s.mate, "pro");
  await s.pay(s.boss, "team", "past_due");
  expect(await s.ingest("mate")).toEqual(["team", s.boss]);
  vi.useFakeTimers({ now: Date.now() + 7 * DAY + 1, toFake: ["Date"] });
  expect(await s.ingest("mate")).toEqual(["pro", s.mate]);
  expect(await s.ingest("second")).toEqual(["free", s.second]);
  expect(await s.inAcme(s.mate, "member").query(api.billing.getMonthlyUsage, { projectId: s.ids.mate })).toMatchObject({ planTier: "pro", projects: 2, paidByOwner: false });
});

test("new projects in the workspace use the owner's plan and its cap, not the teammate's own allowance", async () => {
  const s = await setup();
  await s.pay(s.boss, "team");
  const mate = s.inAcme(s.mate, "member");
  const made = await mate.mutation(api.projects.createProject, { name: "New" });
  expect(await s.t.run((ctx) => ctx.db.get(made.projectId))).toMatchObject({ planTier: "free", workspacePlan: { ownerId: s.boss, planTier: "team" } });
  // The teammate still has their own Free places: one used, one left.
  await s.alone(s.mate).mutation(api.projects.createProject, { name: "Mine 2" });
  await expect(s.alone(s.mate).mutation(api.projects.createProject, { name: "Mine 3" })).rejects.toThrow(/The Free plan includes up to 2/);
  // Boss has five projects on the plan. Five more fill it, for the owner as well.
  for (let i = 0; i < 5; i++) await mate.mutation(api.projects.createProject, { name: `More ${i}` });
  await expect(mate.mutation(api.projects.createProject, { name: "Too many" })).rejects.toThrow(/owner's Team plan, which includes up to 10/);
  await expect(s.alone(s.boss).mutation(api.projects.createProject, { name: "Too many" })).rejects.toThrow(/Your Team plan includes up to 10/);
});

test("the plan follows the workspace's creator through the real sign-in endpoints, and no other owner's plan steps in", async () => {
  const s = await setup();
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(process.env.BETTER_AUTH_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signIn = async (userId: string) => {
    const token = `session-token-${userId}`;
    await s.create("session", { userId, token, expiresAt: Date.now() + DAY, createdAt: Date.now(), updatedAt: Date.now(), activeOrganizationId: s.orgId });
    const signature = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(token)))));
    const cookie = ["better-auth.session_token", "__Secure-better-auth.session_token"].map((name) => `${name}=${encodeURIComponent(`${token}.${signature}`)}`).join("; ");
    return async (path: string, body: object) => {
      const response = await s.t.fetch(`/api/auth/organization/${path}`, { method: "POST", headers: { host: "eu.cloud.uncoil.dev", origin: "https://eu.cloud.uncoil.dev", "content-type": "application/json", cookie }, body: JSON.stringify(body) });
      const text = await response.text();
      expect(response.status, text).toBe(200);
      return JSON.parse(text);
    };
  };
  const [boss, second] = [await signIn(s.boss), await signIn(s.second)];
  const role = (post: typeof boss, memberId: string, role: string) => post("update-member-role", { memberId, role, organizationId: s.orgId });
  await s.pay(s.boss, "team");
  await s.pay(s.second, "team");
  await role(boss, s.seat.second, "owner");
  expect(await s.ingest("mate")).toEqual(["team", s.boss]);
  await role(boss, s.seat.boss, "admin");
  expect(await s.ingest("mate")).toEqual(["free", s.mate]);
  await role(second, s.seat.boss, "owner");
  expect(await s.ingest("mate")).toEqual(["team", s.boss]);
  await second("remove-member", { memberIdOrEmail: s.seat.boss, organizationId: s.orgId });
  expect(await s.ingest("mate")).toEqual(["free", s.mate]);
  expect(await s.ingest("boss")).toEqual(["team", s.boss]);
  // Invited back as an owner, they are one of the owners and no longer the creator.
  await s.create("member", { organizationId: s.orgId, userId: s.boss, role: "owner", createdAt: Date.now() });
  expect(await s.ingest("mate")).toEqual(["free", s.mate]);

  // A workspace made through the real endpoint knows its creator.
  const made = await second("create", { name: "Beta", slug: "beta" });
  await s.project("beta", s.mate, made.id);
  await s.t.mutation(internal.endedMemberships.ownersChanged, { organizationId: made.id });
  expect(await s.ingest("beta")).toEqual(["team", s.second]);
});

test("a project that leaves the workspace is back on its creator's own plan at once", async () => {
  const s = await setup();
  await s.pay(s.boss, "team");
  for (const clerkOrgId of [undefined, "another-workspace"]) {
    await s.t.run((ctx) => ctx.db.patch(s.ids.mate, { clerkOrgId }));
    expect(await s.ingest("mate")).toEqual(["free", s.mate]);
    expect(await s.alone(s.boss).query(api.billing.getMyUsage, {})).toMatchObject({ projects: 3, spans: 1_101 });
  }
});

test("the daily refresh covers workspaces from before, and clears a plan that no longer applies", async () => {
  vi.useFakeTimers();
  const s = await setup();
  await s.pay(s.boss, "team");
  await s.t.run(async (ctx) => { for (const id of Object.values(s.ids)) await ctx.db.patch(id, { workspacePlan: undefined }); });
  const nightly = async () => {
    await s.t.mutation(internal.workspacePlans.refreshAll, { from: "accounts", cursor: null });
    await s.t.finishAllScheduledFunctions(vi.runAllTimers);
  };
  expect(await s.ingest("mate")).toEqual(["free", s.mate]);
  await nightly();
  expect(await s.ingest("mate")).toEqual(["team", s.boss]);
  await s.t.run(async (ctx) => {
    const account = await ctx.db.query("billingAccounts").withIndex("by_ownerId", (q) => q.eq("ownerId", s.boss)).unique();
    await ctx.db.patch(account!._id, { planTier: "free" });
  });
  await nightly();
  expect(await s.ingest("mate")).toEqual(["free", s.mate]);
});

test("a monthly AI check level stops only on projects that no plan covers any more", async () => {
  const s = await setup();
  await s.pay(s.mate, "pro");
  await s.pay(s.boss, "team");
  const level = (id: Id<"projects">, sub: string) => s.t.mutation(api.billing.setAiCheckLevel, { syncSecret, projectId: id, stripeSubscriptionId: sub, status: "active", level: 5_000 });
  await level(s.ids.mate, "ai_mate");
  await level(s.ids.mateOwn, "ai_mateOwn");
  await level(s.ids.second, "ai_second");
  expect((await s.pay(s.mate, "pro", "canceled")).synced).toBe(true);
  const again = await s.pay(s.mate, "pro", "canceled");
  expect(again).toMatchObject({ cancelAiCheckLevels: ["ai_mateOwn"] });
  expect(((await s.pay(s.boss, "team", "canceled")) as { cancelAiCheckLevels: string[] }).cancelAiCheckLevels.sort()).toEqual(["ai_mate", "ai_second"]);
});

test("only the person whose plan a project runs on may change that plan", async () => {
  const s = await setup();
  const canPay = async (id: string, role: string) => (await s.inAcme(id, role).query(api.projects.myAccess, { projectId: s.ids.mate }))?.canPay;
  expect([await canPay(s.mate, "member"), await canPay(s.boss, "owner"), await canPay(s.second, "owner")]).toEqual([true, false, false]);
  await s.pay(s.boss, "team");
  expect([await canPay(s.mate, "member"), await canPay(s.boss, "owner"), await canPay(s.second, "owner")]).toEqual([false, true, false]);
});

test("a teammate who is removed leaves their workspace project on the owner's plan", async () => {
  const s = await setup();
  await s.pay(s.boss, "team");
  await s.t.mutation(internal.endedMemberships.record, { organizationId: s.orgId, userId: s.mate });
  expect(await s.ingest("mate")).toEqual(["team", s.boss]);
  expect(await s.ingest("mateOwn")).toEqual(["free", s.mate]);
  await s.pay(s.boss, "team", "canceled");
  expect(await s.ingest("mate")).toEqual(["free", s.mate]);
});

test("the usage email about a shared plan goes once to the person who pays, and counts teammates' projects", async () => {
  const s = await setup();
  await s.pay(s.boss, "team");
  const spans = Math.ceil(planById("team").spanLimit * 0.85);
  await s.t.run(async (ctx) => {
    const row = await ctx.db.query("monthlySpans").withIndex("by_projectId_and_monthStart", (q) => q.eq("projectId", s.ids.mate)).unique();
    await ctx.db.patch(row!._id, { spans });
  });
  const { due } = await s.t.query(internal.usageNotices.pageToCheck, { cursor: null });
  expect(due).toEqual([expect.objectContaining({ ownerId: s.boss, tier: "team", kind: "warn", projects: 4, spans: spans + 1_101 })]);
});

test("the delete box says a plan is left only when it covers nothing else, teammates' projects included", async () => {
  const s = await setup();
  await s.pay(s.boss, "team");
  await s.t.run((ctx) => ctx.db.delete(s.ids.bossOwn));
  const boss = s.inAcme(s.boss, "owner");
  expect(await boss.query(api.billing.getDeleteNotice, { projectId: s.ids.boss })).toMatchObject({ planLeft: null });
  await s.t.run(async (ctx) => { await ctx.db.delete(s.ids.mate); await ctx.db.delete(s.ids.second); });
  expect(await boss.query(api.billing.getDeleteNotice, { projectId: s.ids.boss })).toMatchObject({ planLeft: "team" });
});

/** What the nightly clean-up is told for a project: the plan whose history it keeps. */
async function setupHistory() {
  process.env.UNCOIL_RETENTION_SECRET = "retention-secret-for-tests";
  vi.useFakeTimers({ now: Date.UTC(2027, 0, 10, 9), toFake: ["Date"] });
  const s = await setup();
  const kept = async (id: Id<"projects">) => {
    const { projects } = await s.t.query(api.retention.listProjectsForRetention, { jobSecret: "retention-secret-for-tests" });
    return projects.find((project) => project.projectId === id)!.planTier;
  };
  const to = (day: number, hour = 9) => vi.setSystemTime(Date.UTC(2027, 0, day, hour));
  return { ...s, kept, to };
}

test("a cancelled plan's history is kept for 30 days, while new limits apply at once", async () => {
  const s = await setupHistory();
  await s.pay(s.boss, "team");
  expect(await s.kept(s.ids.mate)).toBe("team");
  await s.pay(s.boss, "team", "canceled");
  for (const name of ["boss", "bossOwn", "mate"] as const) {
    expect((await s.ingest(name))[0], name).toBe("free");
    expect(await s.kept(s.ids[name]), name).toBe("team");
  }
  // A repeated message and the nightly refresh do not move the date.
  s.to(25);
  await s.pay(s.boss, "team", "canceled");
  await s.t.mutation(internal.endedMemberships.ownersChanged, { organizationId: s.orgId });
  s.to(40, 23);
  expect(await s.kept(s.ids.mate)).toBe("team");
  s.to(41, 0);
  for (const name of ["boss", "bossOwn", "mate"] as const) expect(await s.kept(s.ids[name]), name).toBe("free");
});

test("a late payment holds history from the day the plan stops, also when Stripe ends the plan later", async () => {
  const s = await setupHistory();
  await s.pay(s.boss, "team", "past_due");
  s.to(17, 8);
  expect(await s.ingest("mate")).toEqual(["team", s.boss]);
  s.to(17, 10);
  expect(await s.ingest("mate")).toEqual(["free", s.mate]);
  expect([await s.kept(s.ids.boss), await s.kept(s.ids.mate)]).toEqual(["team", "team"]);
  // The nightly refresh takes the plan off the teammate's project. Then Stripe gives up, which clears the date of the failed payment.
  s.to(18);
  await s.refresh();
  s.to(30);
  await s.pay(s.boss, "team", "canceled");
  s.to(47, 23);
  expect([await s.kept(s.ids.boss), await s.kept(s.ids.mate)]).toEqual(["team", "team"]);
  s.to(48, 0);
  expect([await s.kept(s.ids.boss), await s.kept(s.ids.mate)]).toEqual(["free", "free"]);
});

test("a late payment that is never settled holds history for 30 days with no message at all", async () => {
  const s = await setupHistory();
  await s.pay(s.boss, "team", "past_due");
  s.to(47, 23);
  expect(await s.kept(s.ids.mate)).toBe("team");
  s.to(48, 0);
  expect(await s.kept(s.ids.mate)).toBe("free");
});

test("paying again clears the hold, and the next drop gets its own 30 days", async () => {
  const s = await setupHistory();
  await s.pay(s.boss, "team");
  await s.pay(s.boss, "team", "canceled");
  s.to(30);
  await s.pay(s.boss, "pro");
  expect((await s.t.run((ctx) => ctx.db.get(s.ids.boss)))?.heldHistory).toBeUndefined();
  expect(await s.kept(s.ids.boss)).toBe("pro");
  // Pro does not cover the teammate's project, so its date stays.
  expect(await s.kept(s.ids.mate)).toBe("team");
  s.to(41);
  expect(await s.kept(s.ids.mate)).toBe("free");
  await s.pay(s.boss, "pro", "unpaid");
  s.to(70);
  expect(await s.kept(s.ids.boss)).toBe("pro");
  s.to(72);
  expect(await s.kept(s.ids.boss)).toBe("free");
});

test("history is held when the paying owner loses the role, but not when the project's own plan keeps as much", async () => {
  const s = await setupHistory();
  await s.pay(s.boss, "team");
  await s.pay(s.mate, "pro");
  await s.setRole(s.seat.boss, "admin");
  await s.refresh();
  expect(await s.ingest("second")).toEqual(["free", s.second]);
  expect(await s.kept(s.ids.second)).toBe("team");
  const held = async (id: Id<"projects">) => (await s.t.run((ctx) => ctx.db.get(id)))?.heldHistory;
  expect(await held(s.ids.second)).toEqual({ planTier: "team", until: Date.UTC(2027, 1, 10) });
  expect(await held(s.ids.mate)).toBeUndefined();
  expect(await held(s.ids.boss)).toBeUndefined();
});

test("the line about older runs shows only while there are some to lose, and never past a shorter window the project chose", async () => {
  const s = await setupHistory();
  await s.pay(s.boss, "team");
  const mate = s.inAcme(s.mate, "member");
  const line = async () => (await mate.query(api.billing.getMonthlyUsage, { projectId: s.ids.mate }))?.heldHistory;
  const run = (runId: string, daysAgo: number, keepUntil?: number) => s.t.run((ctx) => {
    const at = new Date(Date.now() - daysAgo * DAY).toISOString();
    return ctx.db.insert("agentRuns", { projectId: s.ids.mate, runId, status: "completed", spanCount: 1, totalCostUsd: 0, startedAt: at, createdAt: at, keepUntil });
  });
  await run("new", 29);
  await run("kept", 60, Date.now() + 90 * DAY);
  await s.pay(s.boss, "team", "canceled");
  expect(await line()).toBeNull();
  await run("old", 60);
  expect(await line()).toEqual({ planTier: "team", until: Date.UTC(2027, 1, 10), days: 30 });
  await s.t.run((ctx) => ctx.db.patch(s.ids.mate, { retentionDays: 20 }));
  expect(await line()).toBeNull();
});

test("saving the settings during a hold does not cut the history, and choosing fewer days does", async () => {
  const s = await setupHistory();
  await s.pay(s.boss, "team");
  await s.pay(s.boss, "team", "canceled");
  const boss = s.alone(s.boss);
  const project = () => boss.query(api.projects.getProjectSettings, { projectId: s.ids.bossOwn });
  expect(await project()).toMatchObject({ planTier: "free", historyPlanTier: "team" });
  await boss.mutation(api.projects.updateProject, { projectId: s.ids.bossOwn, name: "Renamed", retentionDays: 90 });
  await expect(boss.mutation(api.projects.updateProject, { projectId: s.ids.bossOwn, retentionDays: 91 })).rejects.toThrow(/90 days/);
  await boss.mutation(api.projects.updateProject, { projectId: s.ids.bossOwn, retentionDays: 30 });
  expect(await project()).toMatchObject({ retentionDays: 30 });
  s.to(42);
  await expect(boss.mutation(api.projects.updateProject, { projectId: s.ids.bossOwn, retentionDays: 90 })).rejects.toThrow(/30 days/);
});

test("deleting a project the workspace owner's plan covers never stops that plan", async () => {
  const s = await setup();
  await s.pay(s.boss, "team");
  const boss = s.inAcme(s.boss, "owner");
  // Second's project also has an old plan of its own beside a plan on Second's account, so only the old one ends.
  await s.pay(s.second, "pro");
  await s.t.run((ctx) => ctx.db.patch(s.ids.second, { stripeSubscriptionId: "sub_old", stripeSubscriptionStatus: "active", planTier: "pro" }));

  for (const [name, stops] of [["mate", []], ["second", ["sub_old"]], ["boss", []]] as const) {
    const projectId = s.ids[name];
    expect(await boss.query(api.projects.subscriptionsToStopOnDelete, { projectId }), name).toEqual(stops);
    await boss.mutation(api.projects.deleteProject, { projectId, confirmationName: name, confirmationWord: "DELETE" });
  }
  const recorded = await s.t.run((ctx) => ctx.db.query("projectDeletions").collect());
  expect(recorded.flatMap((one) => one.subscriptionIds)).toEqual(["sub_old"]);
  expect(await s.ingest("bossOwn")).toEqual(["team", s.boss]);
});

test("a teammate's AI check level ends when the plan that covered it moves to Pro, and the nightly job finds the quiet changes", async () => {
  const s = await setup();
  await s.pay(s.boss, "team");
  const level = (status: string, stoppedOnFree = false) => s.t.mutation(api.billing.setAiCheckLevel, { syncSecret, projectId: s.ids.mate, stripeSubscriptionId: "ai_mate", status, level: 5_000, stoppedOnFree });
  const nightly = async () => {
    const { end, resume } = await s.t.query(api.billing.aiCheckLevelChanges, { syncSecret, cursor: null });
    return { end, resume };
  };
  await level("active");
  expect(await s.pay(s.boss, "team")).toMatchObject({ cancelAiCheckLevels: [], endAiCheckLevels: [] });
  // Pro is a smaller plan, not a cancelled one, so the month that is paid for runs out first.
  expect(await s.pay(s.boss, "pro")).toMatchObject({ cancelAiCheckLevels: [], endAiCheckLevels: ["ai_mate"] });
  // The same message again, after the first one failed halfway, still names it.
  expect(await s.pay(s.boss, "pro")).toMatchObject({ endAiCheckLevels: ["ai_mate"] });
  await level("active", true);
  // Back on Team, it goes on at once and does not wait for the night.
  expect(await s.pay(s.boss, "team")).toMatchObject({ endAiCheckLevels: [], resumeAiCheckLevels: ["ai_mate"] });
  await level("active");
  expect(await nightly()).toEqual({ end: [], resume: [] });
  // The owner loses the role, which Stripe knows nothing about.
  await s.setRole(s.seat.boss, "admin");
  await s.refresh();
  expect(await nightly()).toEqual({ end: ["ai_mate"], resume: [] });
  // Once it is set to end it is not reported again, until the owner has the role back.
  await level("active", true);
  expect(await nightly()).toEqual({ end: [], resume: [] });
  await s.setRole(s.seat.boss, "owner");
  await s.refresh();
  expect(await nightly()).toEqual({ end: [], resume: ["ai_mate"] });
  // A level whose payment is late is left to Stripe on a paid plan, and stopped on Free.
  await level("past_due");
  expect(await nightly()).toEqual({ end: [], resume: [] });
  await s.pay(s.boss, "pro");
  expect(await nightly()).toEqual({ end: ["ai_mate"], resume: [] });
  // A level that already stopped is not reported again.
  await level("canceled");
  expect(await nightly()).toEqual({ end: [], resume: [] });
  await expect(s.t.query(api.billing.aiCheckLevelChanges, { syncSecret: "wrong", cursor: null })).rejects.toThrow(/secret/);
});
