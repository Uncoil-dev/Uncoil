import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { components } from "./_generated/api";
import authSchema from "./betterAuth/schema";
import schema from "./schema";
const modules = import.meta.glob("./**/*.ts");

const HOST = "https://eu.cloud.uncoil.dev";
const PASSWORD = "long-enough-password";
// Each request comes from its own address, because sign-ups are limited per address.
let n = 0;
let mails: { to: string; text: string }[] = [];
let githubEmail = "";
const githubId = 7;

beforeEach(() => {
  mails = [];
  for (const [name, value] of Object.entries({ BETTER_AUTH_SECRET: "test-secret-".padEnd(40, "x"), SITE_URL: HOST, RESEND_API_KEY: "test-only", GITHUB_CLIENT_ID: "id", GITHUB_CLIENT_SECRET: "test-only", TURNSTILE_SECRET_KEY: "" })) vi.stubEnv(name, value);
  const realFetch = globalThis.fetch;
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url.startsWith("https://api.pwnedpasswords.com/")) return new Response("");
    if (url.startsWith("https://api.resend.com/")) { const mail = JSON.parse(String(init?.body)); mails.push({ to: String(mail.to), text: mail.text }); return Response.json({ id: "1" }); }
    if (url.startsWith("https://github.com/login/oauth/access_token")) return Response.json({ access_token: "a", token_type: "bearer", scope: "user:email" });
    if (url === "https://api.github.com/user") return Response.json({ id: githubId, login: "dev", name: "Dev", email: githubEmail });
    if (url === "https://api.github.com/user/emails") return Response.json([{ email: githubEmail, primary: true, verified: true }]);
    return realFetch(input, init);
  });
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

const cookiesOf = (response: Response) => response.headers.getSetCookie().map((cookie) => cookie.split(";")[0]).join("; ");

/** Talks to the real auth endpoints. */
function setup() {
  const t = convexTest(schema, modules);
  t.registerComponent("betterAuth", authSchema, import.meta.glob("./betterAuth/**/*.ts"));
  const call = (path: string, body?: object, cookie = "") =>
    t.fetch(`/api/auth/${path}`, {
      method: body ? "POST" : "GET",
      headers: { host: "eu.cloud.uncoil.dev", origin: HOST, "content-type": "application/json", "cf-connecting-ip": `203.0.113.${++n}`, cookie },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  const signUp = (email: string) => call("sign-up/email", { name: "Dev", email, password: PASSWORD });
  const signIn = (email: string, password = PASSWORD) => call("sign-in/email", { email, password });
  const accounts = async () => ((await t.query(components.betterAuth.adapter.findMany, { model: "user", paginationOpts: { cursor: null, numItems: 50 } } as never)) as { page: { _id: string; email: string; emailVerified: boolean }[] }).page;
  const change = (model: string, id: string, update: object) => t.mutation(components.betterAuth.adapter.updateOne, { input: { model, where: [{ field: "_id", value: id }], update } } as never);
  /** An account as they were stored before: the address without its dots, and no mailbox. */
  const oldAccount = async (email: string, stored: string) => {
    await signUp(email);
    const { _id } = (await accounts()).find((account) => account.email === email)!;
    await change("user", _id, { email: stored, mailbox: null, emailVerified: true });
    return _id;
  };
  const github = async (email: string) => {
    githubEmail = email;
    const start = await call("sign-in/social", { provider: "github", callbackURL: "/dashboard" });
    const state = new URL((await start.json()).url).searchParams.get("state");
    const done = await call(`callback/github?code=c&state=${state}`, undefined, cookiesOf(start));
    return { to: done.headers.get("location"), cookie: cookiesOf(done) };
  };
  const who = async (cookie: string) => (await (await call("get-session", undefined, cookie)).json())?.user;
  return { t, call, signUp, signIn, accounts, change, oldAccount, github, who };
}

const SPELLINGS = ["ada.love@gmail.com", "adalove@gmail.com", "Ada.Love@Gmail.com", "a.d.a.love+news@gmail.com", "adalove@googlemail.com"];

describe("a new account", () => {
  test("keeps the address as typed, gets its mail there, and signs in with any spelling", async () => {
    const s = setup();
    const made = await s.signUp("Ada.Love@gmail.com");
    expect((await made.json()).user).toMatchObject({ email: "ada.love@gmail.com" });
    expect(mails.map((mail) => mail.to)).toEqual(["ada.love@gmail.com"]);
    for (const email of SPELLINGS) {
      const signedIn = await s.signIn(email);
      expect(signedIn.status, email).toBe(200);
      const user = await s.who(cookiesOf(signedIn));
      expect(user, email).toMatchObject({ email: "ada.love@gmail.com" });
      expect(user).not.toHaveProperty("mailbox");
    }
  });

  test("is the only one its inbox can have", async () => {
    const s = setup();
    await s.signUp("ada.love@gmail.com");
    for (const email of SPELLINGS) expect((await s.signUp(email)).status, email).toBe(422);
    expect(await s.accounts()).toHaveLength(1);
  });

  test("is the only one when two spellings sign up at the same moment", async () => {
    const s = setup();
    await Promise.all([s.signUp("ada.love@gmail.com"), s.signUp("adalove@gmail.com")]);
    expect(await s.accounts()).toHaveLength(1);
  });

  test("at a company, where dots and tags count, stays separate", async () => {
    const s = setup();
    for (const email of ["ada.love@acme.com", "adalove@acme.com", "adalove+test@acme.com"]) expect((await s.signUp(email)).status, email).toBe(200);
    expect(await s.accounts()).toHaveLength(3);
  });

  test("from GitHub keeps the address GitHub gives, dots and all", async () => {
    const s = setup();
    const { to, cookie } = await s.github("ada.love@gmail.com");
    expect(to).toBe("/dashboard");
    expect(await s.who(cookie)).toMatchObject({ email: "ada.love@gmail.com" });
    expect((await s.signUp("adalove@gmail.com")).status).toBe(422);
  });
});

test("a new password ends every other reset link of that account, and nobody else's", async () => {
  const s = setup();
  const resetLink = async (email: string) => {
    mails = [];
    await s.call("request-password-reset", { email, redirectTo: "/reset-password" });
    return mails[0].text.match(/reset-password\/([^?\s]+)/)![1];
  };
  await s.signUp("ada@example.com");
  await s.signUp("bo@example.com");
  const [older, other, newest] = [await resetLink("ada@example.com"), await resetLink("bo@example.com"), await resetLink("ada@example.com")];
  const reset = async (token: string, newPassword: string) => (await s.call("reset-password", { token, newPassword })).status;
  expect(await reset(newest, "the-new-password")).toBe(200);
  expect(await reset(older, "someone-elses-pick")).toBe(400);
  expect((await s.signIn("ada@example.com", "the-new-password")).status).toBe(200);
  expect(await reset(other, "a-password-for-bo")).toBe(200);
});

describe("an account stored without its dots", () => {
  test("signs in with and without them", async () => {
    const s = setup();
    await s.oldAccount("ada.love@gmail.com", "adalove@gmail.com");
    for (const email of SPELLINGS) expect((await s.signIn(email)).status, email).toBe(200);
    expect((await s.signIn("ada.love@gmail.com", "a-wrong-password")).status).toBe(401);
    expect((await s.signUp("ada.love@gmail.com")).status).toBe(422);
    expect(await s.accounts()).toHaveLength(1);
  });

  test("resets its password from either spelling", async () => {
    const s = setup();
    await s.oldAccount("ada.love@gmail.com", "adalove@gmail.com");
    for (const [i, email] of ["ada.love@gmail.com", "adalove@gmail.com"].entries()) {
      mails = [];
      expect((await s.call("request-password-reset", { email, redirectTo: "/reset-password" })).status).toBe(200);
      expect(mails).toHaveLength(1);
      const token = mails[0].text.match(/reset-password\/([^?\s]+)/)![1];
      expect((await s.call("reset-password", { token, newPassword: `another-password-${i}` })).status).toBe(200);
      expect((await s.signIn(email, `another-password-${i}`)).status).toBe(200);
    }
  });

  test("is the one GitHub signs in to, first time and later", async () => {
    const s = setup();
    const id = await s.oldAccount("ada.love@gmail.com", "adalove@gmail.com");
    for (let i = 0; i < 2; i += 1) {
      const { to, cookie } = await s.github("ada.love@gmail.com");
      expect(to).toBe("/dashboard");
      expect(await s.who(cookie)).toMatchObject({ id });
    }
    expect(await s.accounts()).toHaveLength(1);
  });

  test("still works both ways once its address is corrected", async () => {
    const s = setup();
    const id = await s.oldAccount("ada.love@gmail.com", "adalove@gmail.com");
    await s.change("user", id, { email: "ada.love@gmail.com", mailbox: "adalove@gmail.com" });
    for (const email of SPELLINGS) expect((await s.signIn(email)).status, email).toBe(200);
    expect(await s.who((await s.github("ada.love@gmail.com")).cookie)).toMatchObject({ id, email: "ada.love@gmail.com" });
  });
});

test("an invitation reaches the person however either side wrote the address", async () => {
  const s = setup();
  await s.signUp("boss@acme.com");
  const boss = cookiesOf(await s.signIn("boss@acme.com"));
  const org = await (await s.call("organization/create", { name: "Acme", slug: "acme" }, boss)).json();
  const invite = async (email: string) => (await (await s.call("organization/invite-member", { email, role: "member", organizationId: org.id }, boss)).json());

  // Invited before they have an account, then signed up with another spelling.
  const { id } = await invite("adalove@gmail.com");
  expect(await invite("ada.love@gmail.com")).toMatchObject({ code: "USER_IS_ALREADY_INVITED_TO_THIS_ORGANIZATION" });
  await s.signUp("ada.love@gmail.com");
  expect(await invite("ada.love@gmail.com")).toMatchObject({ code: "USER_IS_ALREADY_INVITED_TO_THIS_ORGANIZATION" });
  const [, ada] = await s.accounts();
  await s.change("user", ada._id, { emailVerified: true });
  await s.signUp("eve@gmail.com");
  const eve = cookiesOf(await s.signIn("eve@gmail.com"));
  expect((await s.call(`organization/get-invitation?id=${id}`, undefined, eve)).status).toBe(403);
  const cookie = cookiesOf(await s.signIn("ada.love@gmail.com"));
  expect(await (await s.call(`organization/get-invitation?id=${id}`, undefined, cookie)).json()).toMatchObject({ email: "ada.love@gmail.com" });
  expect((await s.call("organization/accept-invitation", { invitationId: id }, eve)).status).toBe(403);
  expect((await s.call("organization/accept-invitation", { invitationId: id }, cookie)).status).toBe(200);

  // Someone already in the workspace is recognised in another spelling.
  expect(await invite("adalove@gmail.com")).toMatchObject({ code: "USER_IS_ALREADY_A_MEMBER_OF_THIS_ORGANIZATION" });
});
