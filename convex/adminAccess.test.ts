import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, components } from "./_generated/api";
import authSchema from "./betterAuth/schema";
import type { Id } from "./_generated/dataModel";
import schema from "./schema";
import { isAllowedAdminEmail } from "./adminAccess";
import { ADMIN_TABS, attentionItems, followUpLists, noContactReason } from "./adminAttention";
import { CAP, loadCustomerData } from "./adminCustomers";

const modules = import.meta.glob("./**/*.ts");

const site = (SITE_URL?: string, NEXT_PUBLIC_SITE_URL?: string) => { vi.stubEnv("SITE_URL", SITE_URL); vi.stubEnv("NEXT_PUBLIC_SITE_URL", NEXT_PUBLIC_SITE_URL); };
beforeEach(() => { vi.stubEnv("STRIPE_SYNC_SECRET", undefined); site("https://eu.cloud.uncoil.dev"); });
afterEach(() => vi.unstubAllEnvs());

const UNCOIL_ADMINS = ["admin@uncoil.dev", "kristoffer.bon@gmail.com", "kristofferbon@gmail.com"];

/** What the backend answers for an account with this email. */
async function adminAccess(email: string, emailVerified = true) {
  const t = convexTest(schema, modules);
  t.registerComponent("betterAuth", authSchema, import.meta.glob("./betterAuth/**/*.ts"));
  const now = Date.now();
  const user = (await t.mutation(components.betterAuth.adapter.create, { input: { model: "user", data: { name: email, email, emailVerified, createdAt: now, updatedAt: now } } as never })) as { _id: string };
  return (await t.withIdentity({ subject: user._id, email }).query(api.admin.access, {})).allowed;
}

describe("who is an admin on which copy", () => {
  test.each([["https://eu.cloud.uncoil.dev", undefined], ["https://www.uncoil.dev", undefined], ["https://eu.cloud.uncoil.dev", "https://eu.cloud.uncoil.dev"]])("Uncoil's cloud at %s keeps its own admins, confirmed ones only", async (a, b) => {
    site(a, b);
    for (const email of UNCOIL_ADMINS) {
      expect(await adminAccess(email), email).toBe(true);
      expect(await adminAccess(email, false), email).toBe(false);
    }
    expect(await adminAccess("someone@acme.example")).toBe(false);
  });

  test.each([
    ["its own address", "https://traces.acme.example", undefined],
    ["no address", undefined, undefined],
    ["a blank address", " ", undefined],
    ["an address that is not a URL", "eu.cloud.uncoil.dev", undefined],
    ["one address of its own and one of Uncoil's", "https://traces.acme.example", "https://eu.cloud.uncoil.dev"],
    ["a lookalike address", "https://uncoil.dev.acme.example", undefined],
  ])("a copy with %s has no admin until its owner names one", async (_name, a, b) => {
    site(a, b);
    for (const setting of [undefined, "", " , ,"]) {
      vi.stubEnv("UNCOIL_LIBRARY_ADMIN_EMAILS", setting);
      vi.stubEnv("UNCOIL_ADMIN_USER_IDS", setting);
      for (const email of [...UNCOIL_ADMINS, "owner@acme.example"]) expect(await adminAccess(email), `${email} with ${JSON.stringify(setting)}`).toBe(false);
    }
    vi.stubEnv("UNCOIL_LIBRARY_ADMIN_EMAILS", "owner@acme.example");
    expect(await adminAccess("owner@acme.example")).toBe(true);
    expect(await adminAccess("owner@acme.example", false)).toBe(false);
    for (const email of UNCOIL_ADMINS) expect(await adminAccess(email), email).toBe(false);
  });
});

test.each([[undefined], ["eu.cloud.uncoil.dev"]])("Uncoil's cloud keeps its admins when its address setting is %s", async (address) => {
  site(address);
  vi.stubEnv("STRIPE_SYNC_SECRET", "s");
  expect(await adminAccess("admin@uncoil.dev")).toBe(true);
  expect(await adminAccess("someone@acme.example")).toBe(false);
  site("https://traces.acme.example");
  expect(await adminAccess("kristofferbon@gmail.com")).toBe(false);
});

test("only the account's own confirmed email counts as confirmed", async () => {
  const t = convexTest(schema, modules);
  t.registerComponent("betterAuth", authSchema, import.meta.glob("./betterAuth/**/*.ts"));
  const now = Date.now();
  const add = async (email: string, emailVerified: boolean) => ((await t.mutation(components.betterAuth.adapter.create, { input: { model: "user", data: { name: email, email, emailVerified, createdAt: now, updatedAt: now } } as never })) as { _id: string })._id;
  const confirmed = await add("a@acme.example", true);
  const unconfirmed = await add("b@acme.example", false);
  expect(await t.withIdentity({ subject: confirmed }).query(api.auth.isEmailConfirmed, {})).toBe(true);
  expect(await t.withIdentity({ subject: unconfirmed, email: "a@acme.example" }).query(api.auth.isEmailConfirmed, {})).toBe(false);
  expect(await t.query(api.auth.isEmailConfirmed, {})).toBe(false);
});

test("only the exact admin list passes the admin rule", () => {
  for (const ok of ["admin@uncoil.dev", "Admin@Uncoil.dev", " admin@uncoil.dev ", "kristoffer.bon@gmail.com", "kristofferbon@gmail.com"]) {
    expect(isAllowedAdminEmail(ok), ok).toBe(true);
  }
  for (const no of [
    "a@uncoil.dev", "kb@uncoil.dev", "support@uncoil.dev", "admin@uncoil.dev.evil.com",
    "someone@gmail.com", "x@uncoil.dev.evil.com", "x@evil-uncoil.dev", "x@sub.uncoil.dev",
    "uncoil.dev@gmail.com", "a@b@uncoil.dev", "kristoffer.bon@gmail.com.evil.com", "kristofferbon@gmail.co",
    "", null, undefined,
  ]) {
    expect(isAllowedAdminEmail(no), String(no)).toBe(false);
  }
});

test("admin data rejects signed-out and non-admin accounts", async () => {
  const t = convexTest(schema, modules);
  await expect(t.query(api.admin.overview, {})).rejects.toThrow("Admin access required");
  const stranger = t.withIdentity({ subject: "u1", email: "stranger@gmail.com" });
  await expect(stranger.query(api.admin.access, {})).resolves.toEqual({ authenticated: true, allowed: false, passed: false });
  await expect(stranger.query(api.admin.overview, {})).rejects.toThrow("Admin access required");
  const lookalike = t.withIdentity({ subject: "u2", email: "me@uncoil.dev.evil.com" });
  await expect(lookalike.query(api.admin.overview, {})).rejects.toThrow("Admin access required");
});

test("every 'Needs you now' warning opens an admin tab that exists", () => {
  const items = attentionItems({ newLeads: 2, pastDue: 1, activeAlerts: 3, failedRuns24h: 4, unverifiedSignups7d: 5 });
  expect(items).toHaveLength(5);
  for (const item of items) expect(ADMIN_TABS, item.kind).toContain(item.tab);
  expect(items.find((i) => i.kind === "billing")?.tab).toBe("Money");
  expect(items.find((i) => i.kind === "users")?.tab).toBe("People");
  expect(attentionItems({ newLeads: 0, pastDue: 0, activeAlerts: 0, failedRuns24h: 0, unverifiedSignups7d: 0 })).toEqual([]);
});

const load = (t: ReturnType<typeof convexTest>) => t.run(async (ctx) => { const d = await loadCustomerData(ctx); return { projectDocs: d.projectDocs, internalDocs: d.internalDocs, runDocs: d.runDocs, alertDocs: d.alertDocs, internalOwners: [...d.internalOwners] }; });
const run = (projectId: Id<"projects">, n: number, extra = {}) => ({ runId: `r${n}`, status: "completed" as const, spanCount: 3, totalCostUsd: 0.01, startedAt: new Date(Date.UTC(2026, 11, 1) + n * 1000).toISOString(), projectId, ...extra });

test("internal projects and runs never use up the admin query limits", async () => {
  const t = convexTest(schema, modules);
  const data = await t.run(async (ctx) => {
    const internal = await ctx.db.insert("projects", { name: "Enterprise test", clerkOrgId: "o1", clerkUserId: "internal-owner", isInternalTest: true });
    // More real projects than the cap, all newer than the flagged one.
    const customers = [];
    for (let i = 0; i <= CAP + 5; i++) customers.push(await ctx.db.insert("projects", { name: `Customer ${i}`, clerkOrgId: `c${i}`, clerkUserId: `owner${i}` }));
    for (let i = 0; i < CAP + 20; i++) await ctx.db.insert("agentRuns", run(internal, i));
    for (let i = 0; i < 3; i++) await ctx.db.insert("agentRuns", run(customers[customers.length - 1], 10_000 + i, { createdAt: new Date().toISOString() }));
    await ctx.db.insert("alerts", { projectId: internal, runId: "r1", type: "run_failed", message: "x", triggeredAt: new Date().toISOString() } as never);
    return { internal, first: customers[customers.length - 1] };
  });
  const loaded = await load(t);
  expect(loaded.projectDocs).toHaveLength(CAP);
  expect(loaded.projectDocs.some((p) => p._id === data.internal)).toBe(false);
  expect(loaded.internalOwners).toContain("internal-owner");
  expect(loaded.runDocs.filter((r) => r.projectId === data.first)).toHaveLength(3);
  expect(loaded.runDocs.some((r) => r.projectId === data.internal)).toBe(false);
  expect(loaded.alertDocs).toHaveLength(0);
});

test("an owner of both a test project and a real project still counts as a customer", async () => {
  const t = convexTest(schema, modules);
  await t.run(async (ctx) => {
    await ctx.db.insert("projects", { name: "Test", clerkOrgId: "o", clerkUserId: "same", isInternalTest: true });
    await ctx.db.insert("projects", { name: "Real", clerkOrgId: "o", clerkUserId: "same" });
  });
  const loaded = await load(t);
  expect(loaded.internalOwners).not.toContain("same");
  expect(loaded.projectDocs.map((p) => p.name)).toEqual(["Real"]);
});

test("customer rows are identical before and after internal ingestion", async () => {
  const t = convexTest(schema, modules);
  const customer = await t.run((ctx) => ctx.db.insert("projects", { name: "Real", clerkOrgId: "o", clerkUserId: "u" }));
  await t.run(async (ctx) => { for (let i = 0; i < 5; i++) await ctx.db.insert("agentRuns", run(customer, i)); });
  const key = (d: Awaited<ReturnType<typeof load>>) => JSON.stringify([d.projectDocs.map((p) => p._id), d.runDocs.map((r) => r._id), d.alertDocs.length]);
  const before = key(await load(t));
  await t.run(async (ctx) => {
    const internal = await ctx.db.insert("projects", { name: "Test", clerkOrgId: "x", clerkUserId: "t", isInternalTest: true });
    for (let i = 0; i < 700; i++) await ctx.db.insert("agentRuns", run(internal, 50_000 + i));
  });
  expect(key(await load(t))).toBe(before);
});

test("follow-up lists pick real people who are stuck, with the right time cut-offs", () => {
  const now = Date.UTC(2026, 11, 20);
  const day = 86_400_000;
  const user = (id: string, o = {}) => ({ id, email: `${id}@x.test`, name: id, verified: true, signedUpAt: now - 3 * day, projectCount: 0, ...o });
  const project = (id: string, o = {}) => ({ id, name: id, owner: `u-${id}`, ownerEmail: `${id}@x.test`, hasApiKey: true, plan: "free", createdAt: now - 2 * day, minutesToFirstTrace: null as number | null, ...o });
  const lists = followUpLists({
    now,
    users: [user("stuck"), user("fresh", { signedUpAt: now - 3600_000 }), user("unverified", { verified: false }), user("hasProject", { projectCount: 1 }), user("old", { signedUpAt: now - 90 * day })],
    projects: [project("nothing"), project("justMade", { createdAt: now - 600_000 }), project("working", { minutesToFirstTrace: 4 }), project("quiet", { minutesToFirstTrace: 4 }), project("active", { minutesToFirstTrace: 4 }), project("dead", { minutesToFirstTrace: 4 })],
    latestRunAt: new Map([["quiet", new Date(now - 10 * day).toISOString()], ["active", new Date(now - day).toISOString()], ["dead", new Date(now - 200 * day).toISOString()]]),
  });
  expect(lists.noProject.map((u) => u.id)).toEqual(["stuck"]);
  expect(lists.noFirstTrace.map((p) => p.id)).toEqual(["nothing"]);
  expect(lists.stopped.map((p) => p.id)).toEqual(["quiet"]);
});

test("the follow-up lists say who must not be written to", () => {
  const person = { verified: true, refused: false, sendsElsewhere: false };
  expect(noContactReason(person)).toBeNull();
  expect(noContactReason({ ...person, sendsElsewhere: true })).toBe("another project works");
  expect(noContactReason({ ...person, verified: false })).toBe("email not confirmed");
  expect(noContactReason({ ...person, verified: undefined })).toBe("account not loaded");
  expect(noContactReason({ verified: false, refused: true, sendsElsewhere: true })).toBe("asked for no emails");
});

test("the admin page leaves teammates off the stuck list and marks who refused emails", async () => {
  vi.stubEnv("CONVEX_SITE_URL", "https://example.convex.site");
  const t = convexTest(schema, modules);
  t.registerComponent("betterAuth", authSchema, import.meta.glob("./betterAuth/**/*.ts"));
  const now = Date.now();
  const create = async (model: string, data: Record<string, unknown>) => ((await t.mutation(components.betterAuth.adapter.create, { input: { model, data } as never })) as { _id: string })._id;
  const signUp = (name: string, email = `${name}@acme.example`) => create("user", { name, email, emailVerified: true, createdAt: now - 3 * 86_400_000, updatedAt: now });
  const admin = await signUp("admin", "admin@uncoil.dev");
  const [stuck, refused, switchedOff, teammate, builder, gone] = [await signUp("stuck"), await signUp("refused"), await signUp("switched-off"), await signUp("teammate"), await signUp("builder"), "deleted-account"];
  const team = await create("organization", { name: "Team", slug: "team", createdAt: now });
  await create("member", { organizationId: team, userId: teammate, role: "member", createdAt: now });
  await t.run(async (ctx) => {
    await ctx.db.insert("adminStepUps", { email: "admin@uncoil.dev", sessionId: "s1", expiresAt: now + 3_600_000 });
    await ctx.db.insert("emailOptOuts", { ownerId: refused, scope: "setup", createdAt: now });
    await ctx.db.insert("notificationPreferences", { userKey: `https://example.convex.site|${switchedOff}`, operational: false, product: false, updatedAt: now });
    const project = (name: string, ownerId: string, clerkOrgId?: string) => ctx.db.insert("projects", { name, ownerId, clerkOrgId, createdAt: now - 2 * 86_400_000 });
    await project("quiet", builder, team);
    await project("orphan", gone);
    const works = await project("works", builder);
    const at = new Date(now).toISOString();
    await ctx.db.insert("agentRuns", { runId: "r1", status: "completed", spanCount: 1, totalCostUsd: 0, startedAt: at, createdAt: at, projectId: works });
  });
  const { followUp } = await t.withIdentity({ subject: admin, email: "admin@uncoil.dev", sessionId: "s1" }).query(api.admin.overview, {});
  const noProject = new Map(followUp.noProject.map((u) => [u.id, u.noContact]));
  expect(noProject.get(stuck)).toBeNull();
  expect(noProject.get(refused)).toBe("asked for no emails");
  expect(noProject.get(switchedOff)).toBe("asked for no emails");
  expect(noProject.has(teammate)).toBe(false);
  expect(new Map(followUp.noFirstTrace.map((p) => [p.name, p.noContact]))).toEqual(new Map([["quiet", "another project works"], ["orphan", "account not loaded"]]));
});

test("the admin people and project lists include test accounts, tagged", async () => {
  const t = convexTest(schema, modules);
  await t.run(async (ctx) => {
    await ctx.db.insert("projects", { name: "Test", clerkOrgId: "o", clerkUserId: "tester", isInternalTest: true });
    await ctx.db.insert("projects", { name: "Real", clerkOrgId: "o2", clerkUserId: "buyer" });
  });
  const loaded = await t.run(async (ctx) => { const d = await loadCustomerData(ctx); return { counted: d.projectDocs.map((p) => p.name), internal: d.internalDocs.map((p) => p.name), owners: [...d.internalOwners] }; });
  expect(loaded).toEqual({ counted: ["Real"], internal: ["Test"], owners: ["tester"] });
});

test("no admin element puts light text on a yellow background", () => {
  const dir = join(process.cwd(), "src/components/admin");
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".tsx"))) {
    readFileSync(join(dir, file), "utf8").split("\n").forEach((line, i) => {
      if (!/(?<!hover:)bg-\[#(f4d44d|fff4b5)\](?![/\d])/.test(line)) return;
      if (/const fill|h-(1\.5|2) w-(1\.5|2)|"bg-\[#f4d44d\]"/.test(line)) return; // bars and dots carry no text
      expect(line, `${file}:${i + 1}`).toContain("text-[#090909]");
    });
  }
});

const countQueries = (t: ReturnType<typeof convexTest>) => t.run(async (ctx) => {
  let n = 0;
  const db = new Proxy(ctx.db, { get: (target, key) => (key === "query" ? (...args: Parameters<typeof target.query>) => { n++; return target.query(...args); } : Reflect.get(target, key)) });
  const data = await loadCustomerData({ ...ctx, db } as typeof ctx);
  return { n, data: { openAlertCount: data.openAlertCount, alertDocs: data.alertDocs.length } };
});

test("an unresolved alert on a project idle for 15 days still counts, resolved and internal ones do not", async () => {
  const t = convexTest(schema, modules);
  const old = new Date(Date.now() - 15 * 24 * 3600 * 1000).toISOString();
  await t.run(async (ctx) => {
    const idle = await ctx.db.insert("projects", { name: "Idle", clerkOrgId: "o1", clerkUserId: "u1" });
    const internal = await ctx.db.insert("projects", { name: "Test", clerkOrgId: "o2", clerkUserId: "u2", isInternalTest: true });
    await ctx.db.insert("agentRuns", run(idle, 1, { startedAt: old }));
    const alert = (projectId: Id<"projects">, extra = {}) => ctx.db.insert("alerts", { projectId, runId: "r1", type: "run_failed", message: "x", triggeredAt: old, ...extra });
    await alert(idle, { state: "active" });
    await alert(idle); // older rows have no state and count as open
    await alert(idle, { state: "resolved" });
    await alert(internal, { state: "active" });
  });
  const { data } = await countQueries(t);
  expect(data.openAlertCount).toBe(2);
});

test("rule-based alerts on a project with no runs count as open", async () => {
  const t = convexTest(schema, modules);
  await t.run(async (ctx) => {
    const quiet = await ctx.db.insert("projects", { name: "Quiet", clerkOrgId: "o", clerkUserId: "u" });
    await ctx.db.insert("alerts", { projectId: quiet, runId: "rule", type: "cost_exceeded", message: "x", triggeredAt: new Date().toISOString(), state: "active" });
  });
  const { data } = await countQueries(t);
  expect(data.openAlertCount).toBe(1);
  expect(data.alertDocs).toBe(1);
});

test("open alerts past the newest hundred are all counted, and the reads do not grow with the project count", async () => {
  const t = convexTest(schema, modules);
  const seed = (projects: number) => t.run(async (ctx) => {
    for (let i = 0; i < projects; i++) {
      const id = await ctx.db.insert("projects", { name: `P${i}`, clerkOrgId: `o${i}`, clerkUserId: `u${i}` });
      if (i < 3) for (let k = 0; k < 60; k++) await ctx.db.insert("alerts", { projectId: id, runId: `r${k}`, type: "run_failed", message: "x", triggeredAt: new Date().toISOString(), state: "active" });
    }
  });
  await seed(10);
  const small = await countQueries(t);
  await seed(30);
  const large = await countQueries(t);
  expect(small.data.openAlertCount).toBe(180);
  expect(large.data.openAlertCount).toBe(360);
  // Alerts cost the same number of queries at 10 and 40 projects; only the per-project run reads grow.
  expect(large.n - small.n).toBe(30);
});
