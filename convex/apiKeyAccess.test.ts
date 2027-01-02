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
  // The usage page reads the same count as the one new data is refused on.
  const shown = await t.run((ctx) => ctx.db.query("projects").collect());
  const owner = t.withIdentity({ subject: "owner" });
  const counts = await Promise.all(shown.map(async ({ _id }) => (await owner.query(api.projects.getProjectById, { projectId: _id }))?.spanOwnerId));
  expect(counts).toEqual(["owner", "owner", null, null]);
});

type ExtraKey = { hash?: string; scope?: "full" | "ingest" | "read"; expiresAt?: number };
async function withExtra(main: Parameters<typeof setup>[0], extra: ExtraKey = {}) {
  const base = await setup(main);
  const { hash = "x", ...rest } = extra;
  const keyId = await base.t.run((ctx) => ctx.db.insert("projectApiKeys", { projectId: base.projectId, name: "Laptop", hash, prefix: "p_", last4: "abcd", createdAt: 1, createdBy: "owner", ...rest }));
  return { ...base, keyId };
}

test("an extra key and the main key work side by side, and removing one leaves the other", async () => {
  const { t, projectId, keyId } = await withExtra({});
  for (const apiKeyHash of ["h", "x"]) expect(await t.query(api.projects.getProjectByApiKey, { apiKeyHash })).toMatchObject({ _id: projectId, name: "Mine" });
  expect(await t.query(api.projects.getProjectByApiKey, { apiKeyHash: "x" })).toMatchObject({ apiKeyLast4: "abcd" });
  await t.run((ctx) => ctx.db.delete(keyId));
  expect(await t.query(api.projects.getProjectByApiKey, { apiKeyHash: "x" })).toBeNull();
  expect(await t.query(api.projects.getProjectByApiKey, { apiKeyHash: "h" })).not.toBeNull();
});

test("scope comes from the key that was sent, in both directions", async () => {
  const note = (t: Awaited<ReturnType<typeof setup>>["t"], apiKeyHash: string) => t.mutation(api.fixes.add, { apiKeyHash, fingerprint: "f", note: "ok" });
  const cache = (s: Awaited<ReturnType<typeof setup>>, apiKeyHash: string) => s.t.mutation(api.analyticsCache.upsertRunSpanCache, { projectId: s.projectId, runId: "r1", runStatus: "completed", spans: [], refresh: "normal", apiKeyHash });

  const readExtra = await withExtra({}, { scope: "read" });
  expect(await note(readExtra.t, "x")).toBeNull();
  expect(await readExtra.t.query(api.fixes.listByFingerprint, { apiKeyHash: "x", fingerprint: "f" })).toEqual([]);
  await expect(cache(readExtra, "x")).rejects.toThrow("Invalid API key");
  expect(await note(readExtra.t, "h")).not.toBeNull();

  const fullExtra = await withExtra({ apiKeyScope: "read" });
  expect(await note(fullExtra.t, "x")).not.toBeNull();
  expect(await note(fullExtra.t, "h")).toBeNull();
  await expect(cache(fullExtra, "h")).rejects.toThrow("Invalid API key");
});

test("expiry comes from the key that was sent", async () => {
  const past = Date.now() - 1000;
  const expiredMain = await withExtra({ apiKeyExpiresAt: past });
  expect(await expiredMain.t.query(api.projects.getProjectByApiKey, { apiKeyHash: "h" })).toBeNull();
  expect(await expiredMain.t.query(api.projects.getProjectByApiKey, { apiKeyHash: "x" })).not.toBeNull();
  const expiredExtra = await withExtra({}, { expiresAt: past });
  expect(await expiredExtra.t.query(api.projects.getProjectByApiKey, { apiKeyHash: "x" })).toBeNull();
});

test("a pause set off by one key stops every key of the project until it is lifted", async () => {
  const { t, projectId } = await withExtra({});
  await t.mutation(api.projects.pauseApiKeyForAbuse, { projectId, apiKeyHash: "x", reason: "Too much" });
  for (const apiKeyHash of ["h", "x"]) {
    expect(await t.query(api.projects.getProjectByApiKey, { apiKeyHash })).toBeNull();
    expect(await t.query(api.projects.isApiKeyPaused, { apiKeyHash })).toBe(true);
  }
  const audit = await t.run((ctx) => ctx.db.query("auditLogs").collect());
  expect(audit.at(-1)?.summary).toMatch(/set off by the extra key ".+" \(ending .+\): Too much$/);
  await t.run((ctx) => ctx.db.patch(projectId, { apiKeyStatus: "active" }));
  for (const apiKeyHash of ["h", "x"]) expect(await t.query(api.projects.getProjectByApiKey, { apiKeyHash })).not.toBeNull();
});

test("using an extra key marks the project as used without touching the main key's time", async () => {
  const { t, projectId, owner, keyId } = await withExtra({});
  const used = Date.now();
  await t.mutation(api.projects.markApiKeyUsed, { projectId, apiKeyHash: "x", lastUsedAt: used });
  await t.mutation(api.projects.markApiKeyUsed, { projectId, apiKeyHash: "x", lastUsedAt: used + 60_000 });
  expect(await owner.query(api.projects.getProjectById, { projectId })).toMatchObject({ apiKeyLastUsedAt: used, mainKeyLastUsedAt: null });
  expect((await t.run((ctx) => ctx.db.get(keyId)))?.lastUsedAt).toBe(used);
  await t.mutation(api.projects.markApiKeyUsed, { projectId, apiKeyHash: "h", lastUsedAt: used + 1 });
  expect(await owner.query(api.projects.getProjectById, { projectId })).toMatchObject({ apiKeyLastUsedAt: used + 1, mainKeyLastUsedAt: used + 1 });
});

test("an extra key cannot act for another project, and stops with its own", async () => {
  const { t, projectId, owner } = await withExtra({});
  const otherId = await t.run((ctx) => ctx.db.insert("projects", { name: "Other", clerkUserId: "someone", apiKeyHash: "o", apiKeyStatus: "active" }));
  await expect(t.mutation(api.projects.markApiKeyUsed, { projectId: otherId, apiKeyHash: "x", lastUsedAt: 1 })).rejects.toThrow("Invalid API key");
  await owner.mutation(api.projects.deleteProject, { projectId, confirmationName: "Mine", confirmationWord: "DELETE" });
  expect(await t.query(api.projects.getProjectByApiKey, { apiKeyHash: "x" })).toBeNull();
  await t.finishAllScheduledFunctions(() => {});
  expect(await t.run((ctx) => ctx.db.query("projectApiKeys").collect())).toEqual([]);
});

test("the export has no trace of key hashes", async () => {
  const { owner, projectId } = await withExtra({});
  expect(await owner.query(api.projectData.exportTables, {})).not.toContain("projectApiKeys");
  await expect(owner.query(api.projectData.exportPage, { projectId, table: "projectApiKeys", cursor: null })).rejects.toThrow("Unknown table");
});

test("an admin lists, renames and revokes an extra key, and the page never gets its hash", async () => {
  const { t, projectId, owner, keyId } = await withExtra({});
  const listed = await owner.query(api.projects.listExtraKeys, { projectId });
  expect(listed).toMatchObject([{ _id: keyId, scope: "full", lastUsedAt: null }]);
  expect(Object.keys(listed![0])).not.toContain("hash");

  await owner.mutation(api.projects.renameExtraKey, { keyId, name: "  Work \n laptop  " });
  expect((await owner.query(api.projects.listExtraKeys, { projectId }))![0].name).toBe("Work laptop");
  await expect(owner.mutation(api.projects.renameExtraKey, { keyId, name: "   " })).rejects.toThrow("Give the key a name");

  await owner.mutation(api.projects.revokeExtraKey, { keyId });
  expect(await t.query(api.projects.getProjectByApiKey, { apiKeyHash: "x" })).toBeNull();
  expect(await t.query(api.projects.getProjectByApiKey, { apiKeyHash: "h" })).not.toBeNull();
  const actions = (await t.run((ctx) => ctx.db.query("auditLogs").collect())).map((log) => log.action);
  expect(actions).toEqual(["api_key.renamed", "api_key.revoked"]);
});

test("only a project admin can see or change extra keys", async () => {
  const { t, projectId, keyId } = await withExtra({});
  await t.run((ctx) => ctx.db.patch(projectId, { clerkOrgId: "org_1" }));
  const member = t.withIdentity({ subject: "m", tokenIdentifier: "t|m", org_id: "org_1", org_role: "org:member" });
  const stranger = t.withIdentity({ subject: "s", tokenIdentifier: "t|s" });
  for (const caller of [t, stranger, member]) {
    expect(await caller.query(api.projects.listExtraKeys, { projectId })).toBeNull();
    await expect(caller.mutation(api.projects.renameExtraKey, { keyId, name: "Mine now" })).rejects.toThrow();
    await expect(caller.mutation(api.projects.revokeExtraKey, { keyId })).rejects.toThrow();
  }
  await expect(member.mutation(api.projects.revokeExtraKey, { keyId })).rejects.toThrow("Admin access required");
  expect(await t.query(api.projects.getProjectByApiKey, { apiKeyHash: "x" })).not.toBeNull();
});

test("an admin removing a teammate revokes only the keys picked, only that person's, and only in this workspace", async () => {
  const { t, projectId } = await setup();
  const admin = t.withIdentity({ subject: "boss", tokenIdentifier: "t|boss", email: "boss@example.com", org_id: "org_1", org_role: "admin" });
  const ids = await t.run(async (ctx) => {
    await ctx.db.patch(projectId, { clerkOrgId: "org_1" });
    const elsewhere = await ctx.db.insert("projects", { name: "Elsewhere", clerkUserId: "sam", clerkOrgId: "org_2", apiKeyHash: "e", apiKeyStatus: "active" });
    const add = (project: typeof projectId, hash: string, createdBy: string) =>
      ctx.db.insert("projectApiKeys", { projectId: project, name: hash, hash, prefix: "p", last4: "0000", createdAt: 1, createdBy, createdByEmail: `${createdBy}@example.com` });
    return { laptop: await add(projectId, "laptop", "sam"), server: await add(projectId, "server", "sam"), kims: await add(projectId, "kims", "kim"), other: await add(elsewhere, "other", "sam") };
  });
  const about = { organizationId: "org_1", userId: "sam" };
  const listed = await admin.query(api.projects.listMemberKeys, about);
  expect(listed?.map((key) => key.name).sort()).toEqual(["laptop", "server"]);
  expect(Object.keys(listed![0])).not.toContain("hash");

  expect(await admin.mutation(api.projects.revokeMemberKeys, { ...about, keepIds: [ids.server] })).toBe(1);
  expect((await t.run((ctx) => ctx.db.query("projectApiKeys").collect())).map((key) => key.name).sort()).toEqual(["kims", "other", "server"]);
  const [log] = await t.run((ctx) => ctx.db.query("auditLogs").collect());
  expect(log).toMatchObject({ action: "api_key.revoked", actorEmail: "boss@example.com", projectId });
  expect(log.summary).toContain("made by sam@example.com revoked when they were removed");

  const member = t.withIdentity({ subject: "m", tokenIdentifier: "t|m", org_id: "org_1", org_role: "member" });
  const outsideAdmin = t.withIdentity({ subject: "o", tokenIdentifier: "t|o", org_id: "org_2", org_role: "owner" });
  for (const caller of [t, member, outsideAdmin]) {
    expect(await caller.query(api.projects.listMemberKeys, about)).toBeNull();
    await expect(caller.mutation(api.projects.revokeMemberKeys, { ...about, keepIds: [] })).rejects.toThrow("Admin access required");
  }
});
