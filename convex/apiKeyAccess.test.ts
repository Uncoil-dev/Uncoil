/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { beforeEach, expect, test } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
const modules = import.meta.glob("./**/*.ts");

beforeEach(() => { process.env.UNCOIL_API_KEY_HASH_SECRET = "test-secret"; });

async function setup(key: { apiKeyScope?: "full" | "ingest" | "read"; apiKeyExpiresAt?: number } = {}) {
  const t = convexTest(schema, modules);
  const projectId = await t.run((ctx) => ctx.db.insert("projects", { name: "Mine", clerkOrgId: "org", clerkUserId: "owner", apiKeyHash: "h", apiKeyStatus: "active", ...key }));
  return { t, projectId, owner: t.withIdentity({ subject: "owner" }) };
}

test("a key made before scopes existed keeps full access", async () => {
  const { t } = await setup();
  expect(await t.query(api.projects.getProjectByApiKey, { apiKeyHash: "h" })).toMatchObject({ apiKeyScope: "full", apiKeyExpiresAt: null });
  expect(await t.query(api.fixes.listByFingerprint, { apiKeyHash: "h", fingerprint: "f" })).toEqual([]);
  expect(await t.mutation(api.fixes.add, { apiKeyHash: "h", fingerprint: "f", note: "ok" })).not.toBeNull();
});

test("rotating with a scope and expiry stores both and the new key reports them", async () => {
  const { t, projectId, owner } = await setup();
  const before = Date.now();
  await owner.mutation(api.projects.rotateApiKey, { projectId, scope: "ingest", expiresInDays: 30 });
  const project = await t.run((ctx) => ctx.db.get(projectId));
  expect(project?.apiKeyScope).toBe("ingest");
  expect(project!.apiKeyExpiresAt! - before).toBeGreaterThanOrEqual(30 * 86_400_000);
  const resolved = await t.query(api.projects.getProjectByApiKey, { apiKeyHash: project!.apiKeyHash! });
  expect(resolved?.apiKeyScope).toBe("ingest");

  // Rotating again without options gives a full key that never expires.
  await owner.mutation(api.projects.rotateApiKey, { projectId });
  const again = await t.run((ctx) => ctx.db.get(projectId));
  expect(again?.apiKeyScope).toBeUndefined();
  expect(again?.apiKeyExpiresAt).toBeUndefined();
});

test("replacing the key of a project that has data does not ask for setup again", async () => {
  const { t, projectId, owner } = await setup();
  await owner.mutation(api.projects.rotateApiKey, { projectId });
  expect(await owner.query(api.projects.getProjectById, { projectId })).toMatchObject({ onboardingDismissedAt: null });
  await t.run((ctx) => ctx.db.patch(projectId, { apiKeyLastUsedAt: 1 }));
  await owner.mutation(api.projects.rotateApiKey, { projectId });
  expect(await owner.query(api.projects.getProjectById, { projectId })).toMatchObject({ apiKeyLastUsedAt: null, onboardingDismissedAt: expect.any(Number) });
});

test("an expiry outside the offered choices is refused", async () => {
  const { projectId, owner } = await setup();
  await expect(owner.mutation(api.projects.rotateApiKey, { projectId, expiresInDays: 5 })).rejects.toThrow();
});

test("an expired key resolves to nothing everywhere", async () => {
  const { t } = await setup({ apiKeyExpiresAt: Date.now() - 1000 });
  expect(await t.query(api.projects.getProjectByApiKey, { apiKeyHash: "h" })).toBeNull();
  expect(await t.query(api.guardHalts.check, { apiKeyHash: "h" })).toBeNull();
  expect(await t.query(api.fixes.listByFingerprint, { apiKeyHash: "h", fingerprint: "f" })).toBeNull();
});

test("an ingest-only key can make runtime calls but cannot read or change data", async () => {
  const { t } = await setup({ apiKeyScope: "ingest" });
  expect(await t.query(api.guardHalts.check, { apiKeyHash: "h" })).not.toBeNull();
  expect(await t.query(api.fixes.listByFingerprint, { apiKeyHash: "h", fingerprint: "f" })).toBeNull();
  expect(await t.mutation(api.fixes.add, { apiKeyHash: "h", fingerprint: "f", note: "x" })).toBeNull();
  expect(await t.mutation(api.guardHalts.setCap, { apiKeyHash: "h", maxCostUsd: 1 })).toBeNull();
});

test("a read-only key can read but not change data", async () => {
  const { t } = await setup({ apiKeyScope: "read" });
  expect(await t.query(api.fixes.listByFingerprint, { apiKeyHash: "h", fingerprint: "f" })).toEqual([]);
  expect(await t.mutation(api.fixes.add, { apiKeyHash: "h", fingerprint: "f", note: "x" })).toBeNull();
});

test("a read-only key cannot write the run span cache that ingest fills", async () => {
  const { t, projectId } = await setup({ apiKeyScope: "read" });
  const write = () => t.mutation(api.analyticsCache.upsertRunSpanCache, { projectId, runId: "r1", runStatus: "completed", spans: [], refresh: "normal", apiKeyHash: "h" });
  await expect(write()).rejects.toThrow("Invalid API key");
});

test("the key lookup says whether the newest version of an active evaluator grades live traces", async () => {
  const { t, projectId } = await setup();
  const lookup = async () => (await t.query(api.projects.getProjectByApiKey, { apiKeyHash: "h" }))?.hasOnlineEvaluators;
  expect(await lookup()).toBe(false);
  const config = { target: "span" as const, scoreType: "boolean" as const, rule: "json_valid", sampleRate: 1 };
  const evaluatorId = await t.run(async (ctx) => {
    const now = Date.now();
    const id = await ctx.db.insert("evaluators", { projectId, name: "Valid JSON", type: "code", criteria: "json_valid", active: true, createdBy: "owner", createdAt: now, updatedAt: now });
    await ctx.db.insert("evaluatorVersions", { projectId, evaluatorId: id, version: 1, config: { ...config, enabledOnline: true }, createdBy: "owner", createdAt: now });
    return id;
  });
  expect(await lookup()).toBe(true);
  await t.run((ctx) => ctx.db.insert("evaluatorVersions", { projectId, evaluatorId, version: 2, config: { ...config, enabledOnline: false }, createdBy: "owner", createdAt: Date.now() }));
  expect(await lookup()).toBe(false);
  await t.run(async (ctx) => {
    await ctx.db.insert("evaluatorVersions", { projectId, evaluatorId, version: 3, config: { ...config, enabledOnline: true }, createdBy: "owner", createdAt: Date.now() });
    await ctx.db.patch(evaluatorId, { active: false });
  });
  expect(await lookup()).toBe(false);
});

test("a Free owner's projects share one usage counter even before a billing account exists", async () => {
  const t = convexTest(schema, modules);
  await t.run(async (ctx) => {
    await ctx.db.insert("projects", { name: "A", clerkUserId: "owner", ownerId: "owner", apiKeyHash: "a", apiKeyStatus: "active" });
    await ctx.db.insert("projects", { name: "B", clerkUserId: "owner", ownerId: "owner", apiKeyHash: "b", apiKeyStatus: "active" });
    // A project paid for on its own, before plans moved to the account, keeps its own count.
    await ctx.db.insert("projects", { name: "Old paid", clerkUserId: "owner", ownerId: "owner", apiKeyHash: "c", apiKeyStatus: "active", planTier: "pro", stripeSubscriptionId: "sub_old" });
    // A Pro project made later inherits the plan without its own subscription; it must not use up the Free allowance either.
    await ctx.db.insert("projects", { name: "Inherited pro", clerkUserId: "owner", ownerId: "owner", apiKeyHash: "d", apiKeyStatus: "active", planTier: "pro" });
  });
  expect((await t.query(api.projects.getProjectByApiKey, { apiKeyHash: "a" }))?.ownerId).toBe("owner");
  expect((await t.query(api.projects.getProjectByApiKey, { apiKeyHash: "b" }))?.ownerId).toBe("owner");
  expect((await t.query(api.projects.getProjectByApiKey, { apiKeyHash: "c" }))?.ownerId).toBeUndefined();
  expect((await t.query(api.projects.getProjectByApiKey, { apiKeyHash: "d" }))?.ownerId).toBeUndefined();
});
