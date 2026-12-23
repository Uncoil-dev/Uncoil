import { convexTest } from "convex-test";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { components, internal } from "./_generated/api";
import { accountNudgeEmail } from "./accountNudge";
import authSchema from "./betterAuth/schema";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");
const HOUR = 60 * 60_000;

beforeEach(() => {
  vi.stubEnv("UNCOIL_API_KEY_HASH_SECRET", "test-secret-not-real");
  vi.stubEnv("RESEND_API_KEY", "test-key-not-real");
  vi.stubEnv("CONVEX_SITE_URL", "https://api.example.com");
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

function setup() {
  const t = convexTest(schema, modules);
  t.registerComponent("betterAuth", authSchema, import.meta.glob("./betterAuth/**/*.ts"));
  const create = async (model: string, data: Record<string, unknown>) =>
    ((await t.mutation(components.betterAuth.adapter.create, { input: { model, data } as never })) as { _id: string })._id;
  const signUp = (name: string, ageHours = 30, emailVerified = true) => {
    const at = Date.now() - ageHours * HOUR;
    return create("user", { name, email: `${name}@x.test`, emailVerified, createdAt: at, updatedAt: at });
  };
  const project = (fields: Record<string, unknown>) => t.run((ctx) => ctx.db.insert("projects", { name: "p", createdAt: Date.now(), ...fields }));
  return { t, create, signUp, project };
}

/** Records every email the provider is asked to send. */
function mailbox() {
  const sent: { to: string; subject: string; text: string; headers?: Record<string, string> }[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    if (init?.method === "POST" && String(url).endsWith("/emails")) sent.push(JSON.parse(String(init.body)));
    return new Response(JSON.stringify({ id: "1" }), { status: 200 });
  }));
  return { sent, to: () => sent.flatMap((email) => email.to).sort() };
}

test("only confirmed people without any project get the reminder, and only once", async () => {
  const { t, create, signUp, project } = setup();
  const mail = mailbox();
  await signUp("stuck");
  await signUp("fresh", 5);
  await signUp("old", 100);
  await signUp("unconfirmed", 30, false);
  await project({ ownerId: await signUp("owner") });
  await project({ clerkUserId: await signUp("legacy") });

  const teammate = await signUp("teammate");
  const team = await create("organization", { name: "Team", slug: "team", createdAt: Date.now() });
  await create("member", { organizationId: team, userId: teammate, role: "member", createdAt: Date.now() });
  await project({ clerkOrgId: team, ownerId: "someone-else" });
  const alone = await signUp("alone");
  const empty = await create("organization", { name: "Empty", slug: "empty", createdAt: Date.now() });
  await create("member", { organizationId: empty, userId: alone, role: "owner", createdAt: Date.now() });

  const invite = (name: string, expiresAt: number) => create("invitation", { organizationId: team, email: `${name}@x.test`, status: "pending", expiresAt, createdAt: Date.now(), inviterId: "someone-else" });
  await signUp("invited");
  await invite("invited", Date.now() + HOUR);
  await invite("alone", Date.now() - HOUR);

  await t.action(internal.accountNudge.sendAll, {});
  expect(mail.to()).toEqual(["alone@x.test", "stuck@x.test"]);
  await t.action(internal.accountNudge.sendAll, {});
  expect(mail.sent).toHaveLength(2);
  expect(mail.sent[0].headers?.["List-Unsubscribe"]).toContain("https://api.example.com/email/unsubscribe?t=");
});

test("people who turned setup emails off are left alone, by link or by the account switch", async () => {
  const { t, signUp } = setup();
  const mail = mailbox();
  await t.mutation(internal.setupNudge.optOut, { ownerId: await signUp("link") });
  const switched = await signUp("switch");
  await t.run((ctx) => ctx.db.insert("notificationPreferences", { userKey: `https://api.example.com|${switched}`, operational: false, product: false, updatedAt: 1 }));
  await t.action(internal.accountNudge.sendAll, {});
  expect(mail.sent).toEqual([]);
});

test("someone who makes a project between the search and the send gets nothing", async () => {
  const { t, signUp, project } = setup();
  const id = await signUp("quick");
  const now = Date.now();
  expect((await t.query(internal.accountNudge.duePage, { now, cursor: null })).due).toEqual([id]);
  await project({ ownerId: id });
  expect(await t.mutation(internal.accountNudge.claim, { userId: id, now })).toBeNull();
});

test("the search reaches past the first page of newer accounts and stops after the window", async () => {
  const { t, signUp } = setup();
  const mail = mailbox();
  // Accounts come back in the order they were stored, newest first, so the newest are stored last.
  await signUp("old", 100);
  await signUp("stuck");
  for (let i = 0; i < 105; i++) await signUp(`new${i}`, 1);
  await t.action(internal.accountNudge.sendAll, {});
  expect(mail.to()).toEqual(["stuck@x.test"]);
});

test("the email links to setup, has a way out and no tracking picture", () => {
  const email = accountNudgeEmail("https://api.example.com/email/unsubscribe?t=abc");
  for (const body of [email.text, email.html]) {
    expect(body).toContain("/onboarding");
    expect(body).toContain("email/unsubscribe?t=abc");
  }
  expect(email.html).not.toMatch(/<img/i);
});
