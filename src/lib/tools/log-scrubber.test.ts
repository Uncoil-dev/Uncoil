import assert from "node:assert/strict";
import test from "node:test";
import { scrub, type FindingKind } from "./log-scrubber.ts";

// Key-shaped strings are built from parts so the repository holds no literal secret pattern.
const j = (...parts: string[]) => parts.join("");
const OPENAI = j("sk-", "proj-", "Q8vX2mLr7TnB4kPz9WcY1dHs6FgJ0aEu");
const ANTHROPIC = j("sk-", "ant-", "api03-", "Zr4Kp9XmQ2vL7nB1cT8wY5hJ3gF6dS0a");
const GITHUB = j("gh", "p_", "aB3dE5fG7hJ9kL1mN3pQ5rS7tU9vW1xY3zA5");
const STRIPE = j("sk", "_live_", "51NzQx8Lm4Kp7Rt2Vw9Yb3");
const JWT = j("eyJhbGciOiJIUzI1NiJ9", ".", "eyJzdWIiOiIxMjM0NTY3ODkwIn0", ".", "dBjftJeZ4CVPmB92K27uhbUJU1p1r_wW1gFWFOEjXk");

function kinds(text: string): FindingKind[] {
  return scrub(text).findings.map((f) => f.kind);
}

test("finds provider keys and tokens by their shape", () => {
  assert.deepEqual(kinds(`OPENAI=${OPENAI}`), ["openai"]);
  assert.deepEqual(kinds(`key ${ANTHROPIC} end`), ["anthropic"]);
  assert.deepEqual(kinds("aws AKIAIOSFODNN7EXAMPLE here"), ["aws"]);
  assert.deepEqual(kinds(`token ${GITHUB}`), ["github"]);
  assert.deepEqual(kinds(`stripe ${STRIPE}`), ["stripe"]);
  assert.deepEqual(kinds(`cookie ${JWT}`), ["jwt"]);
});

test("a private key block is hidden whole", () => {
  const block = j("-----BEGIN RSA ", "PRIVATE KEY-----\nMIIEowIBAAKCAQEA7\nabc\n-----END RSA ", "PRIVATE KEY-----");
  const r = scrub(`before\n${block}\nafter`);
  assert.deepEqual(r.findings.map((f) => f.kind), ["privateKey"]);
  assert.equal(r.text, "before\n[PRIVATE_KEY_1]\nafter");
});

test("values after password and secret names are hidden, the name stays", () => {
  const r = scrub('{"password": "hunter2hunter2", "db_url": "postgres://app:s3cretPass@db.internal:5432/app"}');
  assert.deepEqual(r.findings.map((f) => f.kind), ["secret", "secret"]);
  assert.equal(r.text, '{"password": "[SECRET_1]", "db_url": "postgres://app:[SECRET_2]@db.internal:5432/app"}');
  assert.equal(scrub("Authorization: Bearer abcdef0123456789abcdefXYZ").text, "Authorization: Bearer [SECRET_1]");
  assert.equal(scrub("Authorization: Basic dXNlcjpwYXNz").text, "Authorization: Basic [SECRET_1]");
});

test("secret values with spaces, commas, @ or leading symbols are hidden whole", () => {
  assert.equal(scrub('password="hunter two, words"').text, 'password="[SECRET_1]"');
  assert.equal(scrub("postgres://u:p@ss@db.host/app").text, "postgres://u:[SECRET_1]@db.host/app");
  assert.equal(scrub("password=$ecretPass1 pin_token=123456").text, "password=[SECRET_1] pin_token=[SECRET_2]");
  assert.equal(scrub("password=${DB_PASSWORD} api_key=<your-key>").findings.length, 0);
  assert.equal(scrub(j("-----BEGIN ", "PRIVATE KEY-----\nMIIEvQIBADAN")).text, "[PRIVATE_KEY_1]");
});

test("emails, phone numbers, valid cards and IP addresses are found", () => {
  assert.deepEqual(kinds("mail jane.doe+ai@example.co.uk now"), ["email"]);
  assert.deepEqual(kinds("call +44 20 7946 0958 or (415) 555-0132"), ["phone", "phone"]);
  assert.deepEqual(kinds("card 4242 4242 4242 4242 ok"), ["card"]);
  assert.deepEqual(kinds("from 203.0.113.42:443"), ["ip"]);
});

test("normal trace content is not flagged", () => {
  const clean = [
    "2026-12-09T10:00:00.120Z INFO run_id=9b2f6c1e-4a7d-4e2b-9c11-3f5a7b8d0e21 started",
    "commit 3f9a1c2e7b4d5f60718293a4b5c6d7e8f9012345 deployed",
    "trace_id=4bf92f3577b34da6a3ce929d0e0e4736 span 00f067aa0ba902b7",
    "\"max_tokens\": 4096, \"token_count\": 1832, \"temperature\": 0.2",
    "ts=1765274400123 duration_ms=4111111111 version 1.2.3.4 v2.0.1",
    "card-like 4242 4242 4242 4241 fails the check",
    "getUserProfileByIdHandlerFactory loaded from node_modules/@types/node",
    'password: null, token: "", secret: true, api_key: "[REDACTED]"',
    "listening on 0.0.0.0:3000 and 127.0.0.1",
    "Paris has a population of 2102650 people and 20 arrondissements.",
  ].join("\n");
  assert.deepEqual(scrub(clean).findings, []);
});

test("a long random token is caught, a long identifier is not", () => {
  assert.deepEqual(kinds(j("client_secret=", "x7Kq2Lm9Pz4Rt8Vw3Yb6Nc1Hd5Jf0Gs")), ["secret"]);
  assert.deepEqual(kinds(j("blob ", "x7Kq2Lm9Pz4Rt8Vw3Yb6Nc1Hd5Jf0GsA2")), ["token"]);
  assert.deepEqual(kinds("ThisIsAVeryLongDescriptiveIdentifierName"), []);
});

test("the same value gets the same label, and stars hide the rest", () => {
  const input = "a@x.io wrote to b@x.io, then a@x.io again";
  assert.equal(scrub(input).text, "[EMAIL_1] wrote to [EMAIL_2], then [EMAIL_1] again");
  assert.equal(scrub(input, { style: "stars" }).text, "****** wrote to ******, then ****** again");
});

test("kinds turned off are left as they are", () => {
  const r = scrub("jane@acme.io from 198.51.100.7", { skip: ["ip"] });
  assert.equal(r.text, "[EMAIL_1] from 198.51.100.7");
  assert.deepEqual(r.counts, { email: 1, ip: 1 });
});

test("a specific key wins over the broad rules that overlap it", () => {
  const r = scrub(`api_key=${OPENAI}`);
  assert.deepEqual(r.findings.map((f) => f.kind), ["openai"]);
  assert.equal(r.text, "api_key=[OPENAI_KEY_1]");
});

test("long hostile inputs are scanned in linear time", () => {
  for (const input of ["a@" + "b.".repeat(50_000) + "1", "sk-" + "a-".repeat(50_000), "x://" + "b.".repeat(50_000), "jane@acme.io 4242 4242 4242 4242 ".repeat(10_000)]) {
    const started = performance.now();
    scrub(input);
    assert.ok(performance.now() - started < 1500, `took too long on input starting ${input.slice(0, 12)}`);
  }
});
