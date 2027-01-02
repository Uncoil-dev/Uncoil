import { convexTest } from "convex-test";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { components } from "./_generated/api";
import authSchema from "./betterAuth/schema";
import schema from "./schema";
const modules = import.meta.glob("./**/*.ts");

const SITEVERIFY = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
// Each request comes from its own address, because sign-ups are limited per address.
let n = 0;
let asked: Record<string, unknown>[] = [];
let answer: () => Response;
// Better Auth's own bot check answers with a puzzle, which the browser solves before it sends the same sign-up again.
let puzzle = false;
// What Better Auth's service answers to everything, when set.
let botCheckStatus: number | null = null;

beforeEach(() => {
  asked = [];
  puzzle = false;
  botCheckStatus = null;
  answer = () => Response.json({ success: true, action: "sign-up" });
  vi.stubEnv("BETTER_AUTH_SECRET", "test-secret-".padEnd(40, "x"));
  vi.stubEnv("TURNSTILE_SECRET_KEY", "cloudflare-test-secret");
  const realFetch = globalThis.fetch;
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    if (botCheckStatus && url.includes("/api/v1/")) return Response.json({ message: "refused" }, { status: botCheckStatus });
    if (puzzle && url.includes("/identify/")) return Response.json({ visitorId: "v1", requestId: "r1" });
    if (puzzle && url.endsWith("/security/check")) return Response.json({ action: "challenge", reason: "rate_limited", challenge: "puzzle" });
    if (url.startsWith("https://api.pwnedpasswords.com/")) return new Response("");
    if (!url.startsWith(SITEVERIFY)) return realFetch(input, init);
    asked.push(JSON.parse(String(init?.body)));
    return answer();
  });
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

/** Posts to the real auth endpoints and looks the account up afterwards. */
function setup() {
  const t = convexTest(schema, modules);
  t.registerComponent("betterAuth", authSchema, import.meta.glob("./betterAuth/**/*.ts"));
  const post = (path: string, headers: Record<string, string> = {}) =>
    t.fetch(`/api/auth/${path}`, {
      method: "POST",
      headers: { host: "eu.cloud.uncoil.dev", origin: "https://eu.cloud.uncoil.dev", "content-type": "application/json", "cf-connecting-ip": `203.0.113.${++n}`, ...headers },
      body: JSON.stringify({ name: "Dev", email: "dev@acme.com", password: "long-enough-password" }),
    });
  const account = () => t.query(components.betterAuth.adapter.findOne, { model: "user", where: [{ field: "email", value: "dev@acme.com" }] } as never);
  return { post, account };
}

test("an email sign-up without a passed bot check creates no account", async () => {
  const s = setup();
  const missing = await s.post("sign-up/email");
  expect([missing.status, (await missing.json()).code]).toEqual([400, "MISSING_RESPONSE"]);
  expect(asked).toHaveLength(0);

  answer = () => Response.json({ success: false, "error-codes": ["invalid-input-response"] });
  const refused = await s.post("sign-up/email", { "x-captcha-response": "made-up" });
  expect([refused.status, (await refused.json()).code]).toEqual([403, "VERIFICATION_FAILED"]);

  // A token from another Turnstile form is not a sign-up token.
  answer = () => Response.json({ success: true, action: "contact" });
  expect((await s.post("sign-up/email", { "x-captcha-response": "other-form" })).status).toBe(403);
  expect(await s.account()).toBeNull();
});

test("a passed bot check creates the account, and Cloudflare is not told an address", async () => {
  const s = setup();
  expect((await s.post("sign-up/email", { "x-captcha-response": "good" })).status).toBe(200);
  expect(await s.account()).toMatchObject({ email: "dev@acme.com" });
  expect(asked).toEqual([{ secret: "cloudflare-test-secret", response: "good" }]);
});

test("sign-in is never held up by the bot check", async () => {
  const s = setup();
  await s.post("sign-up/email", { "x-captcha-response": "good" });
  expect((await s.post("sign-in/email")).status).toBe(200);
  expect(asked).toHaveLength(1);
});

test("without a secret, as on a self-hosted copy, sign-up works as before", async () => {
  vi.stubEnv("TURNSTILE_SECRET_KEY", "");
  expect((await setup().post("sign-up/email")).status).toBe(200);
  expect(asked).toHaveLength(0);
});

test("a puzzle from Better Auth's bot check does not use up the token the second try needs", async () => {
  puzzle = true;
  vi.stubEnv("BETTER_AUTH_API_KEY", "test-only");
  const headers = { "x-captcha-response": "good", "x-visitor-id": "v1", "x-request-id": "r1" };
  expect((await setup().post("sign-up/email", headers)).status).toBe(423);
  expect(asked).toHaveLength(0);
});

test("a used-up bot check allowance stops no sign-up or sign-in, while its other refusals still do", async () => {
  vi.stubEnv("BETTER_AUTH_API_KEY", "test-only");
  const headers = { "x-captcha-response": "good" };
  botCheckStatus = 400;
  const s = setup();
  expect((await s.post("sign-up/email", headers)).status).toBe(403);
  expect(await s.account()).toBeNull();

  botCheckStatus = 402;
  expect((await s.post("sign-up/email")).status).toBe(400); // Cloudflare's check still asks for its token.
  expect((await s.post("sign-up/email", headers)).status).toBe(200);
  expect((await s.post("sign-in/email")).status).toBe(200);
});
