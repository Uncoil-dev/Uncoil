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
