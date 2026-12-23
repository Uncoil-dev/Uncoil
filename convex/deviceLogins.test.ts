import { constants, createHash, createHmac, generateKeyPairSync, privateDecrypt } from "node:crypto";
import { convexTest } from "convex-test";
import { ConvexError } from "convex/values";
import { beforeEach, expect, test, vi } from "vitest";
import { api, components } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import authSchema from "./betterAuth/schema";
import { MAX_EXTRA_KEYS } from "./projectApiKeys";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");
const hash = "a".repeat(64);
const pair = generateKeyPairSync("rsa", { modulusLength: 2048 });
const publicKey = pair.publicKey.export({ type: "spki", format: "der" }).toString("base64");

beforeEach(() => { process.env.UNCOIL_API_KEY_HASH_SECRET = "test-secret"; });

async function begin(t: ReturnType<typeof convexTest>, newProjectName?: string, deviceCodeHash = hash) {
  return t.mutation(api.deviceLogins.start, { deviceCodeHash, publicKey, newProjectName });
}
const open = (key: string) => privateDecrypt({ key: pair.privateKey, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" }, Buffer.from(key, "base64")).toString();

/** An owner with a project whose main key hash is "main". */
async function withProject() {
  const t = convexTest(schema, modules);
  const owner = t.withIdentity({ subject: "owner", tokenIdentifier: "t|owner" });
  const projectId = await t.run((ctx) => ctx.db.insert("projects", { name: "Live", clerkUserId: "owner", apiKeyHash: "main", apiKeyStatus: "active" }));
  return { t, owner, projectId };
}

test("a new project is created on approval and the key is readable only by the terminal, once", async () => {
  const t = convexTest(schema, modules);
  const { userCode } = await begin(t, "Support bot");
  expect(userCode).toMatch(/^[BCDFGHJKLMNPQRSTVWXZ]{4}-[BCDFGHJKLMNPQRSTVWXZ]{4}$/);
  await expect(t.mutation(api.deviceLogins.poll, { deviceCodeHash: hash })).resolves.toEqual({ status: "pending" });

  const user = t.withIdentity({ subject: "user_1", tokenIdentifier: "t|user_1" });
  await expect(user.query(api.deviceLogins.lookup, { userCode: userCode.toLowerCase() })).resolves.toMatchObject({ state: "pending", newProjectName: "Support bot" });
  const approved = await user.action(api.deviceLogins.approve, { userCode });
  expect(approved.projectName).toBe("Support bot");

  const polled = await t.mutation(api.deviceLogins.poll, { deviceCodeHash: hash });
  if (polled.status !== "approved") throw new Error("expected approved");
  const apiKey = open(polled.encryptedKey);
  expect(apiKey).toMatch(/^uncoil_sk_live_eu_[0-9a-f]{32}$/);
  expect(polled.projectId).toBe(approved.projectId);
  // Stored hash matches the key, and no plaintext or ciphertext remains.
  const project = await user.query(api.projects.getProjectById, { projectId: polled.projectId as never });
  expect(project?.name).toBe("Support bot");
  await expect(t.mutation(api.deviceLogins.poll, { deviceCodeHash: hash })).resolves.toEqual({ status: "expired" });
  const rows = await t.run((ctx) => ctx.db.query("deviceLogins").collect());
  expect(rows[0].encryptedKey).toBeUndefined();
});

test("signed-out callers cannot approve or look up codes", async () => {
  const t = convexTest(schema, modules);
  const { userCode } = await begin(t);
  await expect(t.action(api.deviceLogins.approve, { userCode })).rejects.toThrow("not_authenticated");
  await expect(t.query(api.deviceLogins.lookup, { userCode })).resolves.toBeNull();
});

test("someone else's project cannot be chosen", async () => {
  const t = convexTest(schema, modules);
  const owner = t.withIdentity({ subject: "owner", tokenIdentifier: "t|owner" });
  const other = t.withIdentity({ subject: "other", tokenIdentifier: "t|other" });
  const { projectId } = await owner.mutation(api.projects.createProject, { name: "Mine" });
  const { userCode } = await begin(t);
  await expect(other.action(api.deviceLogins.approve, { userCode, projectId })).rejects.toThrow("could not find that project");
});

/** One terminal's whole sign-in to an existing project. Returns the stored hash of the key it got. */
async function signIn(t: ReturnType<typeof convexTest>, owner: Pick<ReturnType<typeof convexTest>, "action">, projectId: Id<"projects">, keyName?: string) {
  const deviceCodeHash = createHash("sha256").update(`${Math.random()}`).digest("hex");
  const { userCode } = await begin(t, undefined, deviceCodeHash);
  await owner.action(api.deviceLogins.approve, { userCode, projectId, keyName });
  const polled = await t.mutation(api.deviceLogins.poll, { deviceCodeHash });
  if (polled.status !== "approved") throw new Error("expected approved");
  return createHmac("sha256", "test-secret").update(open(polled.encryptedKey)).digest("hex");
}

test("each terminal sign-in gets its own key, and the keys before it keep working", async () => {
  const { t, owner, projectId } = await withProject();
  const first = await signIn(t, owner, projectId, "Work laptop");
  const second = await signIn(t, owner, projectId);
  for (const apiKeyHash of ["main", first, second]) {
    expect(await t.query(api.projects.getProjectByApiKey, { apiKeyHash })).toMatchObject({ _id: projectId });
  }
  const names = (await owner.query(api.projects.listExtraKeys, { projectId }))!.map((key) => key.name);
  expect(names).toEqual([expect.stringMatching(/^Terminal, \d+ \w+ \d{4}$/), "Work laptop"]);
});

test("an older page that still sends the replace tick box adds a key too", async () => {
  const { t, owner, projectId } = await withProject();
  const { userCode } = await begin(t);
  await owner.action(api.deviceLogins.approve, { userCode, projectId, confirmReplace: true });
  expect(await t.query(api.projects.getProjectByApiKey, { apiKeyHash: "main" })).not.toBeNull();
});

test("a sign-in cannot lift a pause or go past the key limit, and the code still works once that is fixed", async () => {
  const { t, owner, projectId } = await withProject();
  const { userCode } = await begin(t);
  await t.run((ctx) => ctx.db.patch(projectId, { apiKeyStatus: "paused" }));
  await expect(owner.action(api.deviceLogins.approve, { userCode, projectId })).rejects.toThrow("key_paused");
  await owner.mutation(api.projects.resumeApiKey, { projectId });

  await t.run(async (ctx) => { for (let i = 0; i < MAX_EXTRA_KEYS; i++) await ctx.db.insert("projectApiKeys", { projectId, name: `k${i}`, hash: `k${i}`, prefix: "p", last4: "0000", createdAt: i, createdBy: "owner" }); });
  await expect(owner.action(api.deviceLogins.approve, { userCode, projectId })).rejects.toThrow("key_limit");
  const [oldest] = (await owner.query(api.projects.listExtraKeys, { projectId }))!;
  await owner.mutation(api.projects.revokeExtraKey, { keyId: oldest._id });
  await expect(owner.action(api.deviceLogins.approve, { userCode, projectId })).resolves.toMatchObject({ projectId });
});

test("a project without a working key gets the new one as its main key", async () => {
  const { t, owner, projectId } = await withProject();
  await t.run((ctx) => ctx.db.patch(projectId, { apiKeyHash: undefined, apiKeyStatus: undefined }));
  const key = await signIn(t, owner, projectId);
  expect((await t.run((ctx) => ctx.db.get(projectId)))?.apiKeyHash).toBe(key);
  expect(await owner.query(api.projects.listExtraKeys, { projectId })).toEqual([]);
});

test("the owner is emailed about each added key, also the first one of a project with no data yet", async () => {
  vi.stubEnv("RESEND_API_KEY", "re_test");
  const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response("{}", { status: 200 }));
  const t = convexTest(schema, modules);
  t.registerComponent("betterAuth", authSchema, import.meta.glob("./betterAuth/**/*.ts"));
  const now = Date.now();
  const user = (await t.mutation(components.betterAuth.adapter.create, {
    input: { model: "user", data: { name: "Owner", email: "owner@example.com", emailVerified: true, createdAt: now, updatedAt: now } },
  } as never)) as { _id: string };
  const owner = t.withIdentity({ subject: user._id, tokenIdentifier: `t|${user._id}`, email: "owner@example.com" });
  const projectId = await t.run((ctx) => ctx.db.insert("projects", { name: "Bot", ownerId: user._id, clerkUserId: user._id, apiKeyHash: "main", apiKeyStatus: "active" }));
  const mails = async () => {
    await t.finishInProgressScheduledFunctions();
    await new Promise((resolve) => setTimeout(resolve, 20));
    await t.finishInProgressScheduledFunctions();
    return fetchMock.mock.calls.filter(([url]) => String(url) === "https://api.resend.com/emails").map(([, init]) => JSON.parse(String(init?.body)) as { to: string[]; text: string });
  };
  await signIn(t, owner, projectId, "Laptop");
  expect(await mails()).toHaveLength(1);
  await signIn(t, owner, projectId, "Desktop");
  const sent = await mails();
  expect(sent.map((mail) => mail.to)).toEqual([["owner@example.com"], ["owner@example.com"]]);
  expect(sent[0].text).toContain('"Laptop"');
  expect(sent[1].text).toContain('"Desktop"');
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

test("cancelled, used and expired codes are refused", async () => {
  const t = convexTest(schema, modules);
  const user = t.withIdentity({ subject: "u", tokenIdentifier: "t|u" });
  const first = await begin(t);
  await user.mutation(api.deviceLogins.deny, { userCode: first.userCode });
  await expect(t.mutation(api.deviceLogins.poll, { deviceCodeHash: hash })).resolves.toEqual({ status: "denied" });
  await expect(user.action(api.deviceLogins.approve, { userCode: first.userCode })).rejects.toThrow("already used");

  const second = await begin(t, undefined, "b".repeat(64));
  await t.run(async (ctx) => { const row = await ctx.db.query("deviceLogins").withIndex("by_userCode", (q) => q.eq("userCode", second.userCode)).first(); await ctx.db.patch(row!._id, { expiresAt: Date.now() - 1 }); });
  await expect(user.action(api.deviceLogins.approve, { userCode: second.userCode })).rejects.toThrow("expired");
  await expect(t.mutation(api.deviceLogins.poll, { deviceCodeHash: "b".repeat(64) })).resolves.toEqual({ status: "expired" });
});

test("bad requests are rejected", async () => {
  const t = convexTest(schema, modules);
  await expect(t.mutation(api.deviceLogins.start, { deviceCodeHash: "short", publicKey })).rejects.toThrow("Invalid request");
  await expect(t.mutation(api.deviceLogins.start, { deviceCodeHash: hash, publicKey: "x".repeat(400) })).rejects.toThrow("Invalid public key");
});

test("approval failures reach the page as a code and a message, and change nothing", async () => {
  const t = convexTest(schema, modules);
  const user = t.withIdentity({ subject: "u", tokenIdentifier: "t|u" });
  const { userCode } = await begin(t);
  const encrypt = vi.spyOn(crypto.subtle, "encrypt").mockRejectedValueOnce(new Error("not allowed here"));
  const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const failure = await user.action(api.deviceLogins.approve, { userCode }).catch((error: unknown) => error);
  expect(logged).toHaveBeenCalledWith("Terminal sign-in approval failed", expect.any(Error));
  encrypt.mockRestore();
  logged.mockRestore();

  expect(failure).toBeInstanceOf(ConvexError);
  expect((failure as ConvexError<{ code: string }>).data.code).toBe("server_error");
  // Nothing was created, so the same code still works.
  expect(await t.run((ctx) => ctx.db.query("projects").collect())).toHaveLength(0);
  await expect(user.action(api.deviceLogins.approve, { userCode })).resolves.toMatchObject({ projectName: "My first project" });
});

test("once the project's creator has left the workspace, its key emails go to a workspace owner instead", async () => {
  vi.stubEnv("RESEND_API_KEY", "re_test");
  const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response("{}", { status: 200 }));
  const t = convexTest(schema, modules);
  t.registerComponent("betterAuth", authSchema, import.meta.glob("./betterAuth/**/*.ts"));
  const now = Date.now();
  const add = (model: string, data: object) => t.mutation(components.betterAuth.adapter.create, { input: { model, data } } as never) as Promise<{ _id: string }>;
  const person = (email: string) => add("user", { name: email, email, emailVerified: true, createdAt: now, updatedAt: now });
  const left = await person("left@example.com");
  const boss = await person("boss@example.com");
  await add("member", { organizationId: "org_1", userId: boss._id, role: "owner", createdAt: now });
  await t.run((ctx) => ctx.db.insert("endedMemberships", { organizationId: "org_1", userId: left._id, endedAt: now }));
  const projectId = await t.run((ctx) => ctx.db.insert("projects", { name: "Bot", ownerId: left._id, clerkUserId: left._id, clerkOrgId: "org_1", apiKeyHash: "main", apiKeyStatus: "active" }));
  const owner = t.withIdentity({ subject: boss._id, tokenIdentifier: `t|${boss._id}`, email: "boss@example.com", org_id: "org_1", org_role: "owner" });
  const settle = async () => {
    await t.finishInProgressScheduledFunctions();
    await new Promise((resolve) => setTimeout(resolve, 20));
    await t.finishInProgressScheduledFunctions();
  };

  await signIn(t, owner, projectId, "Laptop");
  await settle();
  await t.mutation(api.projects.pauseApiKeyForAbuse, { projectId, apiKeyHash: "main", reason: "Too much" });
  await settle();
  const sent = fetchMock.mock.calls.filter(([url]) => String(url) === "https://api.resend.com/emails").map(([, init]) => JSON.parse(String(init?.body)) as { to: string[]; subject: string });
  expect(sent.map((mail) => mail.to)).toEqual([["boss@example.com"], ["boss@example.com"]]);
  expect(sent.map((mail) => mail.subject)).toEqual([expect.stringContaining("was made"), expect.stringContaining("is paused")]);
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
