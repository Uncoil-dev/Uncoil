import { createHash } from "node:crypto";
import { convexTest } from "convex-test";
import { afterEach, expect, test, vi } from "vitest";
import { components } from "./_generated/api";
import authSchema from "./betterAuth/schema";
import schema from "./schema";

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

const sha1 = (text: string) => createHash("sha1").update(text).digest("hex").toUpperCase();
const LEAKED = "password123";
const FINE = "violet tram eats soup";

let caller = 0;

/** The auth server with a leak list we control. Returns what was sent to that list. */
function setup(list: () => Promise<Response>) {
  vi.stubEnv("BETTER_AUTH_SECRET", "test-secret-".padEnd(40, "x"));
  vi.stubEnv("SITE_URL", "https://eu.cloud.uncoil.dev");
  const sent: string[] = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (!url.startsWith("https://api.pwnedpasswords.com/")) return Response.json({});
    sent.push(`${url} ${init?.body ?? ""}`);
    return await list();
  });
  const t = convexTest(schema, import.meta.glob("./**/*.ts"));
  t.registerComponent("betterAuth", authSchema, import.meta.glob("./betterAuth/**/*.ts"));
  const ask = async (path: string, body: object) => {
    const address = `203.0.113.${++caller}`;
    const answer = await t.fetch(`/api/auth${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: "https://eu.cloud.uncoil.dev", "cf-connecting-ip": address, "x-forwarded-for": address, "x-better-auth-forwarded-host": "eu.cloud.uncoil.dev", "x-better-auth-forwarded-proto": "https" },
      body: JSON.stringify(body),
    });
    return { ...(await answer.json() as { code?: string; message?: string }), status: answer.status };
  };
  /** The secret part of the reset link that was mailed. */
  const resetToken = async () => {
    const { page } = await t.query(components.betterAuth.adapter.findMany, { model: "verification", paginationOpts: { numItems: 20, cursor: null } } as never) as unknown as { page: { identifier: string }[] };
    return page.map((row) => row.identifier).find((id) => id.startsWith("reset-password:"))!.slice("reset-password:".length);
  };
  return { ask, sent, resetToken };
}

const leakList = async () => new Response(`${sha1(LEAKED).slice(5)}:42\r\n${"0".repeat(35)}:0`);
const signUp = (password: string) => ({ name: "Ada", email: "ada@example.com", password });

test("a short or leaked password is refused wherever someone picks one", async () => {
  const { ask, sent } = setup(leakList);
  for (const [path, body] of [
    ["/sign-up/email", signUp],
    ["/reset-password", (newPassword: string) => ({ newPassword, token: "made-up" })],
    ["/change-password", (newPassword: string) => ({ newPassword, currentPassword: "old-password" })],
  ] as const) {
    expect(await ask(path, body("nine char")), path).toMatchObject({ status: 400, code: "PASSWORD_REFUSED", message: "Use at least 10 characters for your password." });
    expect(await ask(path, body(LEAKED)), path).toMatchObject({ status: 400, code: "PASSWORD_REFUSED", message: expect.stringContaining("leaked passwords") });
    expect((await ask(path, body(FINE))).code, path).not.toBe("PASSWORD_REFUSED");
  }
  // Only the first five characters of the hash go out.
  expect(new Set(sent)).toEqual(new Set([LEAKED, FINE].map((p) => `https://api.pwnedpasswords.com/range/${sha1(p).slice(0, 5)} `)));
}, 60_000);

test("a password is accepted when the leak list is down or slow", async () => {
  for (const list of [async () => new Response("", { status: 503 }), () => new Promise<Response>(() => {})]) {
    const { ask } = setup(list);
    expect((await ask("/reset-password", { newPassword: LEAKED, token: "made-up" })).code).toBe("INVALID_TOKEN");
  }
}, 60_000);

test("signing in with an old short or leaked password is not refused by the rule", async () => {
  const { ask, sent } = setup(leakList);
  expect((await ask("/sign-in/email", { email: "ada@example.com", password: "password" })).code).toBe("INVALID_EMAIL_OR_PASSWORD");
  expect(sent).toEqual([]);
}, 60_000);

test("a refused password does not use up the reset link", async () => {
  const { ask, resetToken } = setup(leakList);
  expect((await ask("/sign-up/email", signUp(FINE))).status).toBe(200);
  expect((await ask("/request-password-reset", { email: "ada@example.com", redirectTo: "/reset-password" })).status).toBe(200);
  const token = await resetToken();
  expect((await ask("/reset-password", { newPassword: LEAKED, token })).code).toBe("PASSWORD_REFUSED");
  expect((await ask("/reset-password", { newPassword: `${FINE} twice`, token })).status).toBe(200);
}, 60_000);
