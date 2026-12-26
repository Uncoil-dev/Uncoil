import { convexTest } from "convex-test";
import { afterEach, expect, test, vi } from "vitest";
import { api, components } from "./_generated/api";
import authSchema from "./betterAuth/schema";
import schema from "./schema";
const modules = import.meta.glob("./**/*.ts");

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllEnvs(); });

test("a pause emails the owner once, and only an admin can turn the same key back on", async () => {
  vi.useFakeTimers();
  vi.stubEnv("RESEND_API_KEY", "re_test");
  const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response("{}", { status: 200 }));
  const t = convexTest(schema, modules);
  t.registerComponent("betterAuth", authSchema, import.meta.glob("./betterAuth/**/*.ts"));
  const now = Date.now();
  const user = (await t.mutation(components.betterAuth.adapter.create, {
    input: { model: "user", data: { name: "Owner", email: "owner@example.com", emailVerified: true, createdAt: now, updatedAt: now } },
  } as never)) as { _id: string };
  const projectId = await t.run((ctx) => ctx.db.insert("projects", { name: "Demo", ownerId: user._id, clerkUserId: user._id, apiKeyHash: "h", apiKeyStatus: "active" }));
  const pause = () => t.mutation(api.projects.pauseApiKeyForAbuse, { projectId, apiKeyHash: "h", reason: "Too much", notifyOwner: true });

  await Promise.all([pause(), pause(), pause()]);
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  const mails = fetchMock.mock.calls.filter(([url]) => String(url) === "https://api.resend.com/emails");
  expect(mails).toHaveLength(1);
  expect(JSON.parse(String(mails[0][1]?.body)).to).toEqual(["owner@example.com"]);
  expect(await t.query(api.projects.getProjectByApiKey, { apiKeyHash: "h" })).toBeNull();

  await expect(t.mutation(api.projects.resumeApiKey, { projectId })).rejects.toThrow("Not authenticated");
  await expect(t.withIdentity({ subject: "stranger" }).mutation(api.projects.resumeApiKey, { projectId })).rejects.toThrow();
  await t.run((ctx) => ctx.db.patch(projectId, { clerkOrgId: "org1" }));
  await expect(t.withIdentity({ subject: "teammate", orgId: "org1", orgRole: "member" }).mutation(api.projects.resumeApiKey, { projectId })).rejects.toThrow("Admin access required");
  const owner = t.withIdentity({ subject: user._id });
  expect(await owner.query(api.projects.getProjectById, { projectId })).toMatchObject({ apiKeyStatus: "paused", apiKeyPausedAt: expect.any(Number) });
  await owner.mutation(api.projects.resumeApiKey, { projectId });
  expect(await t.query(api.projects.getProjectByApiKey, { apiKeyHash: "h" })).toMatchObject({ _id: projectId });
  expect(await owner.query(api.projects.getProjectById, { projectId })).toMatchObject({ apiKeyStatus: "active", apiKeyPausedAt: null });
});

test("a website that does not ask for the email, and our own test projects, pause without one", async () => {
  vi.useFakeTimers();
  vi.stubEnv("RESEND_API_KEY", "re_test");
  const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response("{}", { status: 200 }));
  const t = convexTest(schema, modules);
  for (const [apiKeyHash, extra, notifyOwner] of [["old", {}, undefined], ["ours", { isInternalTest: true }, true]] as const) {
    const projectId = await t.run((ctx) => ctx.db.insert("projects", { name: "Demo", ownerId: "u", clerkUserId: "u", apiKeyHash, apiKeyStatus: "active", ...extra }));
    await t.mutation(api.projects.pauseApiKeyForAbuse, { projectId, apiKeyHash, reason: "Too much", ...(notifyOwner ? { notifyOwner } : {}) });
    expect((await t.run((ctx) => ctx.db.get(projectId)))?.apiKeyStatus).toBe("paused");
  }
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(fetchMock).not.toHaveBeenCalled();
});

test("once the project's creator has left the workspace, a pause emails a workspace owner instead", async () => {
  vi.useFakeTimers();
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
  const projectId = await t.run((ctx) => ctx.db.insert("projects", { name: "Demo", ownerId: left._id, clerkUserId: left._id, clerkOrgId: "org_1", apiKeyHash: "h", apiKeyStatus: "active" }));

  await t.mutation(api.projects.pauseApiKeyForAbuse, { projectId, apiKeyHash: "h", reason: "Too much", notifyOwner: true });
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  const mails = fetchMock.mock.calls.filter(([url]) => String(url) === "https://api.resend.com/emails");
  expect(mails.map(([, init]) => JSON.parse(String(init?.body)).to)).toEqual([["boss@example.com"]]);
});
