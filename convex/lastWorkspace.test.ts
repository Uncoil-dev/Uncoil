import { convexTest } from "convex-test";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api, components } from "./_generated/api";
import authSchema from "./betterAuth/schema";
import schema from "./schema";
const modules = import.meta.glob("./**/*.ts");

const HEADERS = { host: "eu.cloud.uncoil.dev", origin: "https://eu.cloud.uncoil.dev", "content-type": "application/json" };
// Each request comes from its own address, because sign-ins are limited per address.
let n = 0;
beforeEach(() => { vi.stubGlobal("fetch", async () => new Response("")); process.env.BETTER_AUTH_SECRET = "test-secret-".padEnd(40, "x"); });
afterEach(() => { vi.unstubAllGlobals(); delete process.env.BETTER_AUTH_SECRET; });

/** People sign up and in, switch and leave through the real auth endpoints. */
async function setup() {
  const t = convexTest(schema, modules);
  t.registerComponent("betterAuth", authSchema, import.meta.glob("./betterAuth/**/*.ts"));
  const adapter = components.betterAuth.adapter;
  const create = async (model: string, data: Record<string, unknown>) =>
    ((await t.mutation(adapter.create, { input: { model, data } as never })) as { _id: string })._id;
  const find = (model: string, where: Record<string, string>) =>
    t.query(adapter.findOne, { model, where: Object.entries(where).map(([field, value]) => ({ field, value })) } as never) as Promise<Record<string, unknown> | null>;
  const post = (path: string, body: object, cookie = "") =>
    t.fetch(`/api/auth/${path}`, { method: "POST", headers: { ...HEADERS, cookie, "cf-connecting-ip": `203.0.113.${++n}` }, body: JSON.stringify(body) });
  const cookieOf = (response: Response) => /([^\s,;]*session_token=[^;]+)/.exec(response.headers.get("set-cookie") ?? "")?.[1] ?? "";
  const signUp = async (email: string) => {
    const response = await post("sign-up/email", { name: "Dev", email, password: "long-enough-password" });
    expect(response.status).toBe(200);
    return { cookie: cookieOf(response), id: (await find("user", { email }))!._id as string };
  };
  /** A sign-in on a new computer: the cookie and the workspace it opens. */
  const signIn = async (email: string) => {
    const response = await post("sign-in/email", { email, password: "long-enough-password" });
    expect(response.status).toBe(200);
    const cookie = cookieOf(response);
    return { cookie, workspace: await active(cookie) };
  };
  const active = async (cookie: string) => {
    const response = await t.fetch("/api/auth/get-session", { headers: { ...HEADERS, cookie } });
    return ((await response.json()) as { session: { activeOrganizationId?: string | null } }).session.activeOrganizationId ?? null;
  };
  const workspace = (name: string) => create("organization", { name, slug: name.toLowerCase(), createdAt: 1 });
  const join = (organizationId: string, userId: string, createdAt: number, role = "viewer") => create("member", { organizationId, userId, role, createdAt });
  return { t, post, signUp, signIn, workspace, join };
}

test("signing in again opens the team someone joined, and the personal space for everyone else", async () => {
  const s = await setup();
  const acme = await s.workspace("Acme");
  const older = await s.workspace("Older");
  const dev = await s.signUp("dev@acme.com");
  expect((await s.signIn("dev@acme.com")).workspace).toBeNull();
  await s.join(acme, dev.id, 200);
  await s.join(older, dev.id, 100);
  expect((await s.signIn("dev@acme.com")).workspace).toBe(acme);
});

test("signing in again opens the workspace that was picked last, personal included", async () => {
  const s = await setup();
  const acme = await s.workspace("Acme");
  const beta = await s.workspace("Beta");
  const dev = await s.signUp("dev@acme.com");
  await s.join(acme, dev.id, 100);
  await s.join(beta, dev.id, 200);
  const first = await s.signIn("dev@acme.com");
  await s.post("organization/set-active", { organizationId: acme }, first.cookie);
  expect((await s.signIn("dev@acme.com")).workspace).toBe(acme);
  await s.post("organization/set-active", { organizationId: null }, first.cookie);
  expect((await s.signIn("dev@acme.com")).workspace).toBeNull();
});

test("signing in never opens a workspace the person is no longer in", async () => {
  const s = await setup();
  const acme = await s.workspace("Acme");
  const boss = await s.signUp("boss@acme.com");
  const dev = await s.signUp("dev@acme.com");
  await s.join(acme, boss.id, 100, "owner");
  await s.join(acme, dev.id, 100);
  await s.post("organization/set-active", { organizationId: acme }, dev.cookie);
  await s.post("organization/set-active", { organizationId: acme }, boss.cookie);
  const removed = await s.post("organization/remove-member", { memberIdOrEmail: "dev@acme.com", organizationId: acme }, boss.cookie);
  expect(removed.status).toBe(200);
  expect((await s.signIn("dev@acme.com")).workspace).toBeNull();
});

test("losing or leaving one workspace opens another team, not the personal space", async () => {
  const s = await setup();
  const acme = await s.workspace("Acme");
  const beta = await s.workspace("Beta");
  const gone = await s.workspace("Gone");
  const dev = await s.signUp("dev@acme.com");
  await s.join(acme, dev.id, 100);
  await s.join(beta, dev.id, 200);
  await s.post("organization/set-active", { organizationId: beta }, dev.cookie);
  expect((await s.post("organization/set-active", { organizationId: gone }, dev.cookie)).status).toBe(403);
  expect((await s.signIn("dev@acme.com")).workspace).toBe(beta);
  await s.post("organization/set-active", { organizationId: beta }, dev.cookie);
  expect((await s.post("organization/leave", { organizationId: beta }, dev.cookie)).status).toBe(200);
  expect((await s.signIn("dev@acme.com")).workspace).toBe(acme);
});

test("the only owner can leave only after someone else became an owner", async () => {
  const s = await setup();
  const acme = await s.workspace("Acme");
  const boss = await s.signUp("boss@acme.com");
  const dev = await s.signUp("dev@acme.com");
  await s.join(acme, boss.id, 100, "owner");
  const seat = await s.join(acme, dev.id, 200);
  const projectId = await s.t.run((ctx) => ctx.db.insert("projects", { name: "App", clerkOrgId: acme, clerkUserId: boss.id }));
  await s.post("organization/set-active", { organizationId: acme }, boss.cookie);
  const leave = () => s.post("organization/leave", { organizationId: acme }, boss.cookie);

  expect((await leave()).status).toBe(400);
  expect((await s.post("organization/update-member-role", { memberId: seat, role: "owner", organizationId: acme }, boss.cookie)).status).toBe(200);
  expect((await leave()).status).toBe(200);
  expect((await s.signIn("boss@acme.com")).workspace).toBeNull();
  // The project stays with the workspace and its plan account, out of reach for the person who made it.
  expect(await s.t.run((ctx) => ctx.db.get(projectId))).toMatchObject({ clerkOrgId: acme, ownerId: boss.id });
  expect(await s.t.withIdentity({ subject: boss.id }).query(api.projects.getProject, { projectId })).toBeNull();
});

test("a project link names the project's workspace to its current members only", async () => {
  const s = await setup();
  const acme = await s.workspace("Acme");
  const dev = await s.signUp("dev@acme.com");
  const outsider = await s.signUp("out@else.com");
  await s.join(acme, dev.id, 100);
  const projectId = await s.t.run((ctx) => ctx.db.insert("projects", { name: "App", clerkOrgId: acme, clerkUserId: "boss" }));
  const state = (claims: Parameters<typeof s.t.withIdentity>[0]) => s.t.withIdentity(claims).query(api.projects.getProjectRouteState, { projectId });

  expect(await state({ subject: dev.id })).toEqual({ status: "no_projects", projectId: null, workspaceId: acme });
  expect(await state({ subject: outsider.id })).toEqual({ status: "no_projects", projectId: null });
  const inside = await state({ subject: dev.id, org_id: acme, org_role: "viewer" });
  expect(inside).toMatchObject({ status: "ready", projectId });
  expect(inside.workspaceId).toBeUndefined();
});
