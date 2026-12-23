import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, components, internal } from "./_generated/api";
import authSchema from "./betterAuth/schema";
import schema from "./schema";
const modules = import.meta.glob("./**/*.ts");

const COPY = { UNCOIL_SELF_HOSTED: "true", SITE_URL: "https://traces.acme.example", NEXT_PUBLIC_SITE_URL: undefined, STRIPE_SECRET_KEY: undefined, STRIPE_SYNC_SECRET: undefined, STRIPE_WEBHOOK_SECRET: undefined };
const use = (env: Record<string, string | undefined>) => { for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value); };

beforeEach(() => vi.stubEnv("UNCOIL_API_KEY_HASH_SECRET", "api-key-secret-for-tests"));
afterEach(() => vi.unstubAllEnvs());

/** What a brand new account can do, asked through the same functions the app, the SDKs and the ingest route call. */
async function newAccount() {
  const t = convexTest(schema, modules);
  t.registerComponent("betterAuth", authSchema, import.meta.glob("./betterAuth/**/*.ts"));
  const now = Date.now();
  const create = async (model: string, data: Record<string, unknown>) =>
    ((await t.mutation(components.betterAuth.adapter.create, { input: { model, data } as never })) as { _id: string })._id;
  const userId = await create("user", { name: "Boss", email: "boss@acme.com", emailVerified: true, createdAt: now, updatedAt: now });
  const orgId = await create("organization", { name: "Acme", slug: "acme", createdAt: now });
  await create("member", { organizationId: orgId, userId, role: "owner", createdAt: now });
  const owner = t.withIdentity({ subject: userId, email: "boss@acme.com", orgId, orgRole: "owner" });

  let projects = 0;
  let projectId = null as Awaited<ReturnType<typeof make>> | null;
  const make = async () => (await owner.mutation(api.projects.createProject, { name: `Project ${projects + 1}` })).projectId;
  let projectRefusal: string | null = null;
  while (projects < 12 && !projectRefusal) {
    try { projectId = await make(); projects += 1; } catch (error) { projectRefusal = (error as { data?: { code?: string } }).data?.code ?? String(error); }
  }
  // A stored billing row is read with the same rule as a project.
  await t.run((ctx) => ctx.db.insert("billingAccounts", { ownerId: userId, planTier: "free", updatedAt: now }));
  const apiKeyHash = (await t.run((ctx) => ctx.db.get(projectId!)))!.apiKeyHash!;
  const alert = await owner
    .mutation(api.alertRules.create, { projectId: projectId!, name: "Failed runs", metric: "failed_runs", threshold: 1, windowMinutes: 60, emailTo: ["boss@acme.com"] })
    .then(() => "created", (error: Error) => error.message);
  const halt = await t.mutation(api.guardHalts.set, { apiKeyHash, scope: "agent", target: "planner" });
  const cap = await t.mutation(api.guardHalts.setCap, { apiKeyHash, maxCostUsd: 2 });
  const saml = await owner
    .mutation(api.samlSso.setSaml, { organizationId: orgId, entryPoint: "https://idp.acme.com/sso", idpIssuer: "https://idp.acme.com", certificate: "x", enabled: true })
    .then(() => "on", (error: { data?: { code?: string } }) => error.data?.code);
  return {
    projects,
    projectRefusal,
    alert,
    killSwitch: halt && "upgradeRequired" in halt ? "refused" : "set",
    costCap: cap && "upgradeRequired" in cap ? "refused" : "set",
    memberLimit: await t.query(internal.billing.memberLimitForOrg, { organizationId: orgId }),
    ingestTier: (await t.query(api.projects.getProjectByApiKey, { apiKeyHash }))?.planTier,
    ownPlan: await owner.query(api.billing.getMyUsage, {}).then((usage) => [usage?.planTier, usage?.maxProjects]),
    checksADay: (await owner.query(api.aiChecks.summary, { projectId: projectId! })).dailyLimit,
    storedTiers: await t.run(async (ctx) => [...new Set((await ctx.db.query("projects").collect()).map((project) => project.planTier ?? "free"))]),
    saml,
  };
}

const FREE = {
  projects: 2, projectRefusal: "project_limit", alert: "Alerts are part of Pro. Upgrade to create alert rules.", killSwitch: "refused", costCap: "refused",
  memberLimit: 2, ingestTier: "free", ownPlan: ["free", 2], checksADay: 50, storedTiers: ["free"], saml: "plan",
};

describe("a new account keeps every Free limit", () => {
  test.each([
    ["when nothing is set", { ...COPY, UNCOIL_SELF_HOSTED: undefined, SITE_URL: undefined }],
    ["on the cloud", { ...COPY, UNCOIL_SELF_HOSTED: undefined, SITE_URL: "https://eu.cloud.uncoil.dev", STRIPE_SYNC_SECRET: "s" }],
    ["on the cloud with the switch turned on by mistake", { ...COPY, SITE_URL: "https://eu.cloud.uncoil.dev", STRIPE_SYNC_SECRET: "s" }],
    ["on the cloud with the switch on and the Stripe secret lost", { ...COPY, SITE_URL: "https://eu.cloud.uncoil.dev" }],
    ["on the cloud with the switch on and the address lost", { ...COPY, SITE_URL: undefined, STRIPE_SYNC_SECRET: "s" }],
    ["on the cloud with the switch on, and both the address and the Stripe secret lost", { ...COPY, SITE_URL: undefined }],
    ["on a cloud whose address was changed to another domain with the switch on", { ...COPY, STRIPE_SYNC_SECRET: "s" }],
    ["on a self-hosted copy without the switch", { ...COPY, UNCOIL_SELF_HOSTED: undefined }],
  ])("%s", async (_name, env) => {
    use(env);
    expect(await newAccount()).toEqual(FREE);
  });
});

test("a self-hosted copy has no plan limits, stores no paid plan, and keeps company sign-in off", async () => {
  use(COPY);
  expect(await newAccount()).toEqual({
    projects: 12, projectRefusal: null, alert: "created", killSwitch: "set", costCap: "set",
    memberLimit: null, ingestTier: "self-hosted", ownPlan: ["self-hosted", null], checksADay: null, storedTiers: ["free"], saml: "plan",
  });
});

test.each([
  ["the cloud deletes by plan", { ...COPY, UNCOIL_SELF_HOSTED: undefined, SITE_URL: "https://eu.cloud.uncoil.dev" }, "free"],
  ["a copy that lost its switch keeps all history", { ...COPY, UNCOIL_SELF_HOSTED: undefined }, "self-hosted"],
  ["a copy with a mistyped switch keeps all history", { ...COPY, UNCOIL_SELF_HOSTED: "True" }, "self-hosted"],
])("daily clean-up: %s, and a project's own window stays", async (_name, env, planTier) => {
  use({ ...env, UNCOIL_RETENTION_SECRET: "job" });
  const t = convexTest(schema, modules);
  await t.run((ctx) => ctx.db.insert("projects", { name: "P", clerkOrgId: "o", clerkUserId: "u", retentionDays: 14 }));
  const { projects } = await t.query(api.retention.listProjectsForRetention, { jobSecret: "job" });
  expect(projects).toMatchObject([{ planTier, retentionDays: 14 }]);
});

test("AI on a self-hosted copy's own key has no money limit and still waits after repeated server errors", async () => {
  const { holdBudget } = await import("./freeAiBudget");
  const now = Date.now();
  const month = new Date(now).toISOString().slice(0, 7);
  const t = convexTest(schema, modules);
  const budget = await t.run((ctx) => ctx.db.insert("aiCheckBudget", { month, microUsd: 1_000_000_000 }));
  const hold = (cost: number | null) => t.run((ctx) => holdBudget(ctx as never, "owner", cost, now));
  use({ ...COPY, UNCOIL_SELF_HOSTED: undefined });
  expect([await hold(5), await hold(null)]).toEqual([{ ok: false, reason: "budget" }, { ok: false, reason: "price" }]);
  use(COPY);
  expect([(await hold(5)).ok, (await hold(null)).ok]).toEqual([true, true]);
  await t.run((ctx) => ctx.db.patch(budget, { downUntil: now + 1000 }));
  expect(await hold(5)).toEqual({ ok: false, reason: "down" });
});
