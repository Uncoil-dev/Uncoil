import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import schema from "./schema";
import { isAllowedAdminEmail } from "./adminAccess";
import { ADMIN_TABS, attentionItems } from "./adminAttention";
import { CAP, loadCustomerData } from "./adminCustomers";

const modules = import.meta.glob("./**/*.ts");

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

const load = (t: ReturnType<typeof convexTest>) => t.run(async (ctx) => ({ ...(await loadCustomerData(ctx)), internalOwners: [...(await loadCustomerData(ctx)).internalOwners] }));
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
