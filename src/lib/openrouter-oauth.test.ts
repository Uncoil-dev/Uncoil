import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { OPENROUTER_KEY_URL, exchangeOpenRouterCode, openRouterAuthUrl, pkceChallenge, randomToken } from "./openrouter-oauth.ts";

test("pkceChallenge is the unpadded base64url SHA-256 of the verifier", async () => {
  const verifier = randomToken();
  assert.equal(await pkceChallenge(verifier), createHash("sha256").update(verifier).digest("base64url"));
});

test("randomToken is URL safe and different each time", () => {
  const a = randomToken();
  assert.match(a, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(a, randomToken());
});

test("openRouterAuthUrl sends the callback, S256 challenge and state", () => {
  const url = new URL(openRouterAuthUrl("https://app.example.com/cb?x=1", "chal", "st"));
  assert.equal(url.origin + url.pathname, "https://openrouter.ai/auth");
  assert.equal(url.searchParams.get("callback_url"), "https://app.example.com/cb?x=1");
  assert.equal(url.searchParams.get("code_challenge"), "chal");
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.equal(url.searchParams.get("state"), "st");
});

test("exchangeOpenRouterCode posts code and verifier and returns the key", async () => {
  let sent: { url: string; body: unknown } | undefined;
  const fetcher = (async (url: string, init: RequestInit) => {
    sent = { url, body: JSON.parse(String(init.body)) };
    return new Response(JSON.stringify({ key: "sk-or-v1-abc" }), { status: 200 });
  }) as unknown as typeof fetch;
  assert.equal(await exchangeOpenRouterCode("c1", "v1", fetcher), "sk-or-v1-abc");
  assert.deepEqual(sent, { url: OPENROUTER_KEY_URL, body: { code: "c1", code_verifier: "v1", code_challenge_method: "S256" } });
});

test("exchangeOpenRouterCode returns null on refusal, bad JSON or network failure", async () => {
  const answer = (response: Response) => (async () => response) as unknown as typeof fetch;
  assert.equal(await exchangeOpenRouterCode("c", "v", answer(new Response("{}", { status: 403 }))), null);
  assert.equal(await exchangeOpenRouterCode("c", "v", answer(new Response("nope", { status: 200 }))), null);
  assert.equal(await exchangeOpenRouterCode("c", "v", answer(new Response(JSON.stringify({ key: 5 }), { status: 200 }))), null);
  assert.equal(await exchangeOpenRouterCode("c", "v", (async () => { throw new Error("down"); }) as unknown as typeof fetch), null);
});
