import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";

import { DEFAULT_REDACTION_RULES, encodedLimit, redactCredentials, redactCredentialShapes, redactErrorText, redactForShare, redactPayload, redactRecord, redactString } from "./redaction.ts";

test("redactCredentials hides more token shapes and whole label values", () => {
  const shapes = [
    ["gsk", "A1b2C3d4E5f6G7h8I9j0K1l2M3"].join("_"),
    ["hf", "A1b2C3d4E5f6G7h8I9j0K1l2M3n4"].join("_"),
    ["npm", "A1b2C3d4E5f6G7h8I9j0K1l2M3n4"].join("_"),
    ["glpat", "A1b2C3d4E5f6G7h8I9j0"].join("-"),
    ["SG", "A1b2C3d4E5f6G7h8I9j0", "K1l2M3n4O5p6Q7r8S9t0"].join("."),
    ["ya29", "A1b2C3d4E5f6G7h8I9j0K1l2"].join("."),
  ];
  for (const shape of shapes) assert.equal(redactCredentials(`x ${shape} y`).includes(shape.slice(5)), false, shape);
  assert.equal(/horse|battery/.test(redactCredentials("password: correct horse battery")), false);
  assert.equal(redactCredentials("Cookie: a=1; b=2").includes("b=2"), false);
  assert.equal(redactCredentials("password: p@ss,word!").includes("word!"), false);
  assert.equal(redactCredentials("password: abc def\nkept line"), "password: [REDACTED_SECRET]\nkept line");
});

test("redactCredentials hides credential shapes and keeps ordinary identifiers", () => {
  const github = ["ghp", "A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8"].join("_");
  const slack = ["xoxb", "123456789012", "abcdefghijklmnop"].join("-");
  const out = redactCredentials(`run_42 gpt-5-mini ${github} ${slack} https://u:pw1234@host.test/x Authorization: Basic Zm9vOmJhcg== password=synthetic1`);
  for (const secret of [github, slack, "pw1234", "Zm9vOmJhcg==", "synthetic1"]) assert.equal(out.includes(secret), false);
  assert.ok(out.startsWith("run_42 gpt-5-mini "));
  assert.ok(out.includes("host.test/x"));
});

test("redactCredentials and redactString hide Stripe webhook secrets and restricted keys", () => {
  const webhook = ["whsec", "1234567890abcdefABCDEF"].join("_");
  const testKey = ["rk", "test", "abcdefghijklmnop1234"].join("_");
  const liveKey = ["rk", "live", "abcdefghijklmnop1234"].join("_");
  const credentials = redactCredentials(`signature check failed for ${webhook}`);
  assert.equal(credentials, "signature check failed for [REDACTED_STRIPE_SECRET]");
  assert.equal(redactCredentials(`key ${testKey} and ${liveKey}`).includes("abcdefghijklmnop"), false);
  for (const secret of [webhook, testKey, liveKey]) {
    assert.equal(redactString(`failed for ${secret}`).includes(secret.slice(6)), false, secret);
  }
  // Ordinary words and short look-alikes stay readable.
  const plain = "the whsec_short value, rk_test_short, work_test_environment and whsecret are fine";
  assert.equal(redactCredentials(plain), plain);
});

test("redactCredentials hides pwd, passphrase, private_key and credential values", () => {
  assert.equal(redactCredentials("login failed, pwd: S3cretValue1").includes("S3cretValue1"), false);
  const phrase = redactCredentials("passphrase=correct horse\nkept line");
  assert.equal(phrase, "passphrase=[REDACTED_SECRET]\nkept line");
  assert.equal(redactCredentials('{"private_key": "abc123xyz"}').includes("abc123xyz"), false);
  assert.equal(redactCredentials("credential=zzTopValue9").includes("zzTopValue9"), false);
  assert.equal(redactCredentials("password=synthetic1"), "password=[REDACTED_SECRET]");
  const record = redactRecord({ pwd: "S3cretValue1", passphrase: "correct horse", private_key: "abc", credential: "xyz", note: "ok" });
  assert.deepEqual(record, { pwd: "[REDACTED_SECRET]", passphrase: "[REDACTED_SECRET]", private_key: "[REDACTED_SECRET]", credential: "[REDACTED_SECRET]", note: "ok" });
});

test("plural credential words are redacted, look-alike words are not", () => {
  for (const input of ["db credentials=hunter2pass", "passwords: hunter2", "secrets=hunter2pass", "tokens: abc123xyz", "pwds=hunter2pass", "passphrases: hunter2pass"]) {
    const value = input.split(/[:=]\s*/)[1];
    assert.equal(redactCredentials(input).includes(value), false, input);
    assert.equal(redactString(input).includes(value), false, input);
  }
  for (const plain of ["credentialing is slow", "credentialing=on", "the pwd command", "inputTokens: 123", "max_tokens=4096"]) {
    assert.equal(redactCredentials(plain), plain);
    assert.equal(redactString(plain), plain);
  }
});

test("default rules cover every supported rule", () => {
  assert.deepEqual([...DEFAULT_REDACTION_RULES], ["email", "phone", "credit_card", "api_key", "ssn"]);
});

test("email rule redacts addresses case-insensitively", () => {
  assert.equal(
    redactString("Contact Jane.Doe+x@Example.co.uk now", ["email"]),
    "Contact [REDACTED_EMAIL] now",
  );
});

test("phone rule redacts formatted numbers", () => {
  assert.equal(redactString("call +1 (555) 123-4567 today", ["phone"]), "call [REDACTED_PHONE] today");
});

test("credit_card rule redacts spaced and dashed card numbers", () => {
  assert.match(redactString("card 4111 1111 1111 1111 ok", ["credit_card"]), /\[REDACTED_CARD\]/);
  assert.equal(redactString("4111-1111-1111-1111", ["credit_card"]), "[REDACTED_CARD]");
});

test("api_key rule redacts known key prefixes", () => {
  assert.equal(redactString(`key=${"sk_" + "live_"}abcdef12345`, ["api_key"]), "key=[REDACTED_API_KEY]");
  assert.equal(redactString("uncoil_sk_live_AbCd1234efgh", ["api_key"]), "[REDACTED_API_KEY]");
});

test("ssn rule redacts only the dashed format", () => {
  assert.equal(redactString("ssn 123-45-6789.", ["ssn"]), "ssn [REDACTED_SSN].");
  assert.equal(redactString("order 123456789", ["ssn"]), "order 123456789");
});

test("card numbers and SSNs keep their own labels whatever the rule order", () => {
  const input = "card 4242 4242 4242 4242 ssn 123-45-6789 phone +1 415 555 0100";
  const expected = "card [REDACTED_CARD] ssn [REDACTED_SSN] phone [REDACTED_PHONE]";
  assert.equal(redactString(input), expected);
  assert.equal(redactString(input, ["phone", "credit_card", "ssn"]), expected);
});

test("only the selected rules are applied", () => {
  assert.equal(redactString("a@b.com 123-45-6789", ["ssn"]), "a@b.com [REDACTED_SSN]");
});

test("missing, empty, or unknown rule lists fall back to all default rules", () => {
  const input = "a@b.com 123-45-6789";
  const expected = redactString(input, [...DEFAULT_REDACTION_RULES]);
  assert.ok(!expected.includes("a@b.com"));
  assert.ok(!expected.includes("123-45-6789"));
  assert.equal(redactString(input), expected);
  assert.equal(redactString(input, []), expected);
  assert.equal(redactString(input, ["nope"]), expected);
});

test("text without sensitive data is unchanged", () => {
  assert.equal(redactString("hello world", ["email", "ssn", "api_key"]), "hello world");
});

test("redactRecord redacts nested strings, arrays, and objects without mutating input", () => {
  const input = {
    email: "a@b.com",
    count: 3,
    flag: null,
    list: ["a@b.com", 5, { inner: "c@d.org" }],
    nested: { deep: { value: "e@f.net" } },
  };
  const snapshot = structuredClone(input);
  assert.deepEqual(redactRecord(input, ["email"]), {
    email: "[REDACTED_EMAIL]",
    count: 3,
    flag: null,
    list: ["[REDACTED_EMAIL]", 5, { inner: "[REDACTED_EMAIL]" }],
    nested: { deep: { value: "[REDACTED_EMAIL]" } },
  });
  assert.deepEqual(input, snapshot);
});

test("redactRecord stops recursing past depth 8", () => {
  let deep: Record<string, unknown> = { value: "a@b.com" };
  for (let i = 0; i < 10; i += 1) deep = { child: deep };
  let cursor = redactRecord(deep, ["email"]) as Record<string, unknown>;
  while (cursor.child) cursor = cursor.child as Record<string, unknown>;
  assert.equal(cursor, "[REDACTED_DEEP]");
});

test("redactPayload handles strings, objects, and nullish values", () => {
  assert.equal(redactPayload("a@b.com", ["email"]), "[REDACTED_EMAIL]");
  assert.equal(redactPayload({ to: "a@b.com" }, ["email"]), '{"to":"[REDACTED_EMAIL]"}');
  assert.equal(redactPayload(undefined, ["email"]), '""');
  assert.equal(redactPayload(null, ["email"]), '""');
});

test("redactForShare masks provider and platform keys", () => {
  const fake = (prefix: string, body: string) => prefix + body;
  const cases: [string, string][] = [
    [fake("sk-", "proj1234567890abcdefgh"), "[REDACTED_API_KEY]"],
    [fake("sk-ant-", "api03-abcdefghij1234567890"), "[REDACTED_API_KEY]"],
    [fake("uncoil_sk_", "test_abcdefgh12345678"), "[REDACTED_API_KEY]"],
    [fake("ghp_", "abcdefghijklmnopqrstuvwxyz0123456789"), "[REDACTED_API_KEY]"],
    [fake("github_pat_", "11ABCDEFG0abcdefghijkl_mnopqrstuvwxyz"), "[REDACTED_API_KEY]"],
    [fake("AKIA", "IOSFODNN7EXAMPLE"), "[REDACTED_API_KEY]"],
    [fake("xoxb-", "123456789012-abcdefghijkl"), "[REDACTED_API_KEY]"],
  ];
  for (const [input, expected] of cases) {
    assert.equal(redactForShare(`use ${input} here`), `use ${expected} here`);
  }
});

test("redactForShare masks bearer tokens and JWTs", () => {
  assert.equal(redactForShare("Authorization: Bearer abc.def-123_xyz=="), "Authorization: Bearer [REDACTED_TOKEN]");
  const jwt = ["eyJhbGciOiJIUzI1NiJ9", "eyJzdWIiOiIxMjM0NTYifQ", "c2lnbmF0dXJlMTIz"].join(".");
  assert.equal(redactForShare(`t=${jwt}`), "t=[REDACTED_JWT]");
  // An encrypted token has five parts, and none of them may be left.
  assert.equal(redactForShare(`Bearer ${jwt}.${"part4"}.${"part5"}`), "Bearer [REDACTED_TOKEN]");
  // Glued to a name, after another dotted word, and twice in one text.
  assert.equal(redactForShare(`tool_0_${jwt} a.b-${jwt}, eyJshort.x`), "tool_0_[REDACTED_JWT] a.b-[REDACTED_JWT], eyJshort.x");
});

test("redactForShare masks PEM private key blocks", () => {
  const mark = (side: string) => `-----${side} RSA ${"PRIVATE"} KEY-----`;
  const pem = `${mark("BEGIN")}\nMIIBOgIBAAJB\nabc\n${mark("END")}`;
  assert.equal(redactForShare(`key:\n${pem}\nend`), "key:\n[REDACTED_PRIVATE_KEY]\nend");
});

test("redactForShare masks secret values in URL query strings", () => {
  assert.equal(
    redactForShare("https://x.test/cb?id=7&token=abc123&sig=zz9&page=2"),
    "https://x.test/cb?id=7&token=[REDACTED_SECRET]&sig=[REDACTED_SECRET]&page=2",
  );
});

test("redactForShare masks values of sensitive object keys, including nested and JSON strings", () => {
  assert.deepEqual(redactForShare({ user: "ann", Password: "hunter2", nested: [{ api_key: "x" }], cookie: "a=b" }), {
    user: "ann",
    Password: "[REDACTED_SECRET]",
    nested: [{ api_key: "[REDACTED_SECRET]" }],
    cookie: "[REDACTED_SECRET]",
  });
  assert.equal(redactForShare('{"authorization":"Basic zzz","n":1}'), '{"authorization":"[REDACTED_SECRET]","n":1}');
});

test("redactForShare masks emails, phones, cards and IPv4 addresses", () => {
  assert.equal(redactForShare("a@b.io"), "[REDACTED_EMAIL]");
  assert.equal(redactForShare("call +1 (555) 123-4567"), "call [REDACTED_PHONE]");
  assert.equal(redactForShare("4111 1111 1111 1111"), "[REDACTED_CARD]");
  assert.equal(redactForShare("from 192.168.1.10 to 10.0.0.1"), "from [REDACTED_IP] to [REDACTED_IP]");
});

test("redactForShare leaves harmless text alone and survives odd input", () => {
  assert.equal(redactForShare("The agent called search twice in 42 ms."), "The agent called search twice in 42 ms.");
  assert.equal(redactForShare(null), null);
  assert.equal(redactForShare(7), 7);
  const deep: Record<string, unknown> = {};
  let cursor = deep;
  for (let i = 0; i < 50; i++) cursor = (cursor.next = {}) as Record<string, unknown>;
  const circular: Record<string, unknown> = {};
  circular.self = circular;
  assert.doesNotThrow(() => redactForShare(deep));
  assert.doesNotThrow(() => redactForShare(circular));
});

test("redactForShare masks secrets written as plain text key-value pairs", () => {
  const cases: [string, string][] = [
    ["password: hunter2secret", "password: [REDACTED_SECRET]"],
    ["db password=hunter2secret ok", "db password=[REDACTED_SECRET] ok"],
    ["curl -H 'X-Api-Key: xxxxxxxxxxxxxxxx'", "curl -H 'X-Api-Key: [REDACTED_SECRET]'"],
    ["client_secret = abc/def+123", "client_secret = [REDACTED_SECRET]"],
  ];
  for (const [input, expected] of cases) assert.equal(redactForShare(input), expected);
  assert.equal(redactForShare("token count: 120"), "token count: 120");
  assert.equal(redactForShare("whsec_abcdefghijklmnop12345"), "[REDACTED_API_KEY]");
});

const GROWTH = 8;
/**
 * Fails when the time grows faster than the length of the text. Text that is 8 times as long takes about 8 times as long
 * in a linear pass and up to 64 times in a quadratic one. Both lengths run on the same machine, so its speed does not matter,
 * and only this process's own processor time counts, so waiting for other work on the machine does not either.
 */
function assertLinear(clean: (text: string) => unknown, textOf: (length: number) => string, length: number, label: string) {
  const [short, long] = [textOf(length / GROWTH), textOf(length)];
  const time = (text: string) => { const start = process.cpuUsage(); clean(text); const { user, system } = process.cpuUsage(start); return (user + system) / 1000; };
  time(short);
  let [shortest, longest, ratio] = [Infinity, Infinity, Infinity];
  for (let turn = 0; turn < 5 && ratio >= GROWTH * 3 && (turn === 0 || longest < 5_000); turn++) {
    shortest = Math.min(shortest, time(short), time(short), time(short));
    longest = Math.min(longest, time(long));
    // In a few milliseconds the garbage collector can decide the ratio.
    ratio = longest / Math.max(shortest, 4);
  }
  assert.ok(ratio < GROWTH * 3, `${label}: ${GROWTH} times the text took ${ratio.toFixed(1)} times as long (${Math.round(longest)}ms)`);
}
const repeated = (unit: string) => (length: number) => unit.repeat(Math.ceil(length / unit.length));

test("redactForShare handles long adversarial tokens in linear time", () => {
  for (const [before, unit, after] of [["", "secret", ""], ["", "x-secret", ""], ["?", "token", ""], ["", "password-", " = "], ["", "-eyJ", ""], ["", "eyJhbGciOi-", "."]]) {
    assertLinear((text) => redactForShare(text), (length) => before + repeated(unit)(length) + after, 400_000, unit);
  }
  assert.equal(redactForShare("db_password: hunter2"), "db_password: [REDACTED_SECRET]");
  assert.equal(redactForShare("https://x.test/?my_token=abc"), "https://x.test/?my_token=[REDACTED_SECRET]");
});

test("keeps deterministic diagnostic IDs and dates in ordinary text", () => {
  for (let i = 0; i < 10_000; i++) {
    const b = createHash("sha256").update(`uncoil-redaction-v1:${i}`).digest().subarray(0, 16);
    b[6] = (b[6] & 15) | 64;
    b[8] = (b[8] & 63) | 128;
    const h = b.toString("hex");
    const id = [h.slice(0, 8), h.slice(8, 12), h.slice(12, 16), h.slice(16, 20), h.slice(20)].join("-");
    const value = i % 2 ? id.toUpperCase() : id;
    for (const text of [`id (${value}).`, JSON.stringify({ id: value })]) {
      assert.ok(redactString(text) === text, `default corpus index ${i}`);
      assert.ok(redactForShare(text) === text, `share corpus index ${i}`);
    }
  }
  for (const text of ["basket_total", "skipValidation", "2026-12-16", "2026-12-16T12:34:56Z", "2024-02-29", "12345678-1234-4234-8234-123456789012"]) {
    assert.equal(redactString(text), text);
    assert.equal(redactForShare(text), text);
  }
});

test("dates after a word character stay readable and phones stay masked", () => {
  for (const text of ["trace-2026-01-01", "id_2026-01-01T10:20:30Z", "v1.12.123"]) assert.equal(redactString(text), text);
  assert.equal(redactString("call (415) 555-0132 x"), "call [REDACTED_PHONE] x");
  assert.equal(redactString("call +1 415 555 0132 x"), "call [REDACTED_PHONE] x");
  assert.ok(redactString("trace-2026-99-99").includes("[REDACTED_PHONE]"));
});

test("keeps diagnostics beside sensitive values while masking secrets", () => {
  const id = "12345678-1234-4234-8234-123456789012";
  assert.equal(redactString(`2026-12-16 call +1 (555) 123-4567`), "2026-12-16 call [REDACTED_PHONE]");
  assert.equal(redactString(`${id}, 4111 1111 1111 1111`), `${id}, [REDACTED_CARD]`);
  assert.equal(redactString(`a@example.test (${id})`), `[REDACTED_EMAIL] (${id})`);
  for (const obj of [{ password: id }, { nested: [{ token: id }] }, JSON.stringify({ api_key: id }), `https://example.test/?sig=${id}`]) {
    const masked = JSON.stringify(redactForShare(obj));
    assert.ok(!masked.includes(id), "sensitive value must be masked");
  }
  assert.equal(redactForShare(`Bearer ${id}`), "Bearer [REDACTED_TOKEN]");
  assert.ok(redactString("2026-99-99") !== "2026-99-99");
});

test("masks sensitive record fields while preserving token counts and custom rules", () => {
  const id = "12345678-1234-4234-8234-123456789012";
  assert.deepEqual(redactRecord({ password: id, inputTokens: 123, nested: [{ accessToken: id, id }] }), {
    password: "[REDACTED_SECRET]", inputTokens: 123, nested: [{ accessToken: "[REDACTED_SECRET]", id }],
  });
  const selected = redactRecord({ password: id, id }, ["phone"]);
  assert.ok(selected.password !== id);
  assert.equal(selected.id, id);
});

test("keeps sensitive controls masked across repeated passes", () => {
  const id = "12345678-1234-4234-8234-123456789012";
  const key = "sk-" + "synthetic1234567890abcdef";
  const controls = [
    ["a@example.test", "[REDACTED_EMAIL]"],
    ["+1 (555) 123-4567", "[REDACTED_PHONE]"],
    ["123-45-6789", "[REDACTED_SSN]"],
    ["4111 1111 1111 1111", "[REDACTED_CARD]"],
    [key, "[REDACTED_API_KEY]"],
  ];
  for (const [value, mask] of controls) {
    const output = redactString(`é (${value}), id ${id}\nend`);
    assert.ok(output.includes(mask) && output.includes(id) && !output.includes(value));
    assert.equal(redactString(output), output);
  }
  for (const input of [`password=${id}`, `https://example.test/?sig=${id}`, `Bearer ${id}`, `api_key=${id}`]) {
    const output = String(redactForShare(input));
    assert.ok(!output.includes(id));
    assert.equal(redactForShare(output), output);
  }
});

test("diagnostic scanning stays bounded for long separators", () => {
  for (const unit of ["- ", "x", "1-"]) assertLinear((text) => redactString(text), repeated(unit), 200_000, unit);
});

test("masks sensitive fields in serialized payloads", () => {
  const id = "12345678-1234-4234-8234-123456789012";
  const result = redactPayload({ password: id, id, nested: { api_key: id } });
  assert.ok(result.includes(`"id":"${id}"`));
  assert.ok(!result.includes(`"password":"${id}"`));
  assert.ok(!result.includes(`"api_key":"${id}"`));
});

test("does not exempt numeric tokens embedded in longer candidates", () => {
  const value = "4111 2026-12-16 1111 1111";
  assert.ok(!redactString(value).includes("2026-12-16"));
  const url = "https://example.test/?sig=12345678-1234-4234-8234-123456789012&ok=1";
  assert.equal(redactString(url), "https://example.test/?sig=[REDACTED_SECRET]&ok=1");
});

test("keeps adjacent diagnostic dates readable", () => {
  const text = "2026-12-16 2026-12-17";
  assert.equal(redactString(text), text);
  assert.equal(redactForShare(text), text);
});

test("redacts through object and array depths and safely bounds cycles", () => {
  const email = "fixture" + "@example.com";
  const key = "uncoil_sk_" + "eu_abcdefghijk";
  for (let depth = 1; depth <= 12; depth++) {
    for (const wrap of [
      (v: unknown) => ({ next: v }),
      (v: unknown) => ({ items: [v] }),
      (v: unknown) => ({ items: [[v]] }),
    ]) {
      let value: unknown = { message: email, password: key, mixed: [email, "+1 (555) 123-4567", "4111 1111 1111 1111", key] };
      for (let i = 0; i < depth; i++) value = wrap(value);
      const result = redactRecord(value as Record<string, unknown>);
      const serialized = JSON.stringify(result);
      for (const secret of [email, key, "555", "4111"]) assert.ok(!serialized.includes(secret), `depth ${depth}`);
      assert.deepEqual(redactRecord(result), result);
    }
  }
  const object: Record<string, unknown> = { email };
  const array: unknown[] = [email];
  object.self = object;
  array.push(array);
  object.array = array;
  const output = JSON.stringify(redactRecord(object));
  assert.ok(!output.includes(email));
  let nested: unknown = email;
  for (let i = 0; i < 100; i++) nested = [nested];
  assert.ok(!JSON.stringify(redactRecord({ nested })).includes(email));
  const shared = { email };
  assert.deepEqual(redactRecord({ a: shared, b: shared }), {
    a: { email: "[REDACTED_EMAIL]" }, b: { email: "[REDACTED_EMAIL]" },
  });
});

test("preserves credential compatibility and rule subsets", () => {
  const keys = [
    "uncoil_sk_" + "eu_abcdefghijk",
    "uncoil_sk_live_" + "eu_abcdefghijklmnop",
    "earlier_sk_live_" + "abcdefghijklmnop",
    "sk-" + "proj-abcdefghijklmnop",
    "sk_" + "live_abcdefghijklmnop",
    "pk_" + "test_abcdefghijklmnop",
  ];
  for (const key of keys) {
    for (const input of [key, `key (${key}), done`, `https://example.test/?value=${key}&ok=1`, `credential=${key}`]) {
      const masked = redactString(input);
      assert.ok(!masked.includes(key), "credential must be masked");
      assert.equal(redactString(masked), masked);
    }
    assert.ok(!JSON.stringify(redactRecord({ value: key })).includes(key));
  }
  for (const word of ["basket_total", "skipValidation"]) assert.equal(redactString(word), word);
  assert.equal(redactString("fixture@example.com +1 (555) 123-4567", ["email"]), "[REDACTED_EMAIL] +1 (555) 123-4567");
});

test("retains ordinary structure and masks leaves at previously supported depths", () => {
  for (let depth = 1; depth <= 8; depth++) {
    for (const arrays of [false, true]) {
      let input: Record<string, unknown> = { message: "fixture" + "@example.com", id: "diagnostic" };
      let expected: Record<string, unknown> = { message: "[REDACTED_EMAIL]", id: "diagnostic" };
      for (let i = 1; i < depth; i++) {
        input = arrays ? { items: [[input]] } : { next: input };
        expected = arrays ? { items: [[expected]] } : { next: expected };
      }
      assert.deepEqual(redactRecord(input), expected);
    }
  }
  for (let depth = 1; depth <= 12; depth++) {
    let value: unknown = "fixture" + "@example.com";
    let expected: unknown = "[REDACTED_EMAIL]";
    for (let i = 0; i < depth; i++) {
      value = [value];
      expected = [expected];
    }
    assert.deepEqual(redactRecord({ value }), { value: expected });
  }
});

// Built in pieces so that secret scanners do not take these made-up values for real ones.
const MADE_UP = "Zq8Lm3Rt7Xw2Kc9" + "Vb4Nj6Hd1Pf5";
const KEY_START = "-----BEGIN " + "PRIVATE KEY-----";
const MADE_UP_HEX = "5e1f00d5" + "0123456789abcdef89abcdef";
const CREDENTIAL_TEXTS: Record<string, string> = {
  "database password": `postgres://admin:${MADE_UP}@db:5432/app`,
  "database password before an IP address": `postgres://admin:${MADE_UP}@10.0.0.5/app`,
  "database password with special characters": `postgres://admin:x$${MADE_UP}!y@db.example.com/app`,
  "database password with an encoded sign": `mysql://root:p%40${MADE_UP}@db/app`,
  "database password with an @": `mysql://root:p@${MADE_UP}@db/app`,
  "password without a user name": `redis://:${MADE_UP}@cache:6379/0`,
  "bearer token": `curl -H 'Authorization: Bearer ${MADE_UP}'`,
  "GitHub token": `ghp_${MADE_UP}`,
  "GitHub token with a long number in it": `ghp_${MADE_UP}4155550100123`,
  "Slack token": `xoxb-${MADE_UP}`,
  "database password that starts like a port": `postgres://admin:2024,${MADE_UP}@db/app`,
  "basic sign-in header inside JSON inside JSON": JSON.stringify(JSON.stringify({ Authorization: `Basic ${MADE_UP}==` })),
  "Slack app token": `xapp-1-${MADE_UP}`,
  "basic sign-in header": `Authorization: Basic ${MADE_UP}==`,
  "Slack webhook": `https://hooks.slack.com/services/T0/B0/${MADE_UP}`,
  "Google key": `AIza${MADE_UP}${MADE_UP}`,
  JWT: `eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0.${MADE_UP}`,
  "PyPI token": `pypi-AgEIcHlwaS5vcmc${MADE_UP}${MADE_UP}`,
  "Shopify token": `shpat_${MADE_UP_HEX}`,
  "DigitalOcean token": `dop_v1_${MADE_UP_HEX}${MADE_UP_HEX}`,
  "Vault token": `hvs.${MADE_UP}`,
  "Linear key": `lin_api_${MADE_UP}${MADE_UP}`,
  "Notion token": `ntn_${MADE_UP}${MADE_UP}`,
  "Databricks token": `dapi${MADE_UP_HEX}`,
  "Supabase token": `sbp_${MADE_UP_HEX}0a1b2c3d`,
  "Tavily key": `tvly-dev-${MADE_UP}`,
  "Perplexity key": `pplx-${MADE_UP}${MADE_UP}`,
  "Replicate token": `r8_${MADE_UP}${MADE_UP}`.slice(0, 40),
  "Figma token": `figd_${MADE_UP}${MADE_UP}`,
  "Postman key": `PMAK-${MADE_UP_HEX.slice(0, 24)}-${MADE_UP_HEX}0a`,
  "Resend key": `re_${MADE_UP.slice(0, 8)}_${MADE_UP.slice(8)}Gs3Ty`,
  "xAI key": `xai-${MADE_UP}${MADE_UP}${MADE_UP}`,
  "Pinecone key": `pcsk_${MADE_UP}_${MADE_UP}`,
  "NVIDIA key": `nvapi-${MADE_UP}-${MADE_UP}_${MADE_UP}`,
  "Cerebras key": `csk-${MADE_UP}${MADE_UP}`,
  "LangSmith key": `lsv2_pt_${MADE_UP_HEX}_5e1f00d5ab`,
  "E2B key": `e2b_${MADE_UP_HEX}5e1f00d5`,
  "Telegram bot token": `https://api.telegram.org/bot123456789:AA${MADE_UP}Gs3Ty8/sendMessage`,
  "Azure storage key": `AccountName=shop;AccountKey=${MADE_UP}==;EndpointSuffix=core.windows.net`,
  "AWS secret key": `AWS_SECRET_ACCESS_KEY=${MADE_UP}/a1b2c3d4e5f6`,
  "X-API-Key header": `{'X-API-Key': '${MADE_UP}'}`,
  "key in a web address": `401 for url: https://api.example.com/v1?api_key=${MADE_UP}&page=2`,
  "private key": `${KEY_START}\n${MADE_UP}\n${KEY_START.replace("BEGIN", "END")}`,
};

for (const [name, text] of Object.entries(CREDENTIAL_TEXTS)) {
  test(`hides a ${name} in a prompt and in metadata`, () => {
    for (const stored of [redactString(`Check ${text} please`), redactPayload([{ role: "user", content: `Check ${text} please` }]), JSON.stringify(redactRecord({ note: `Check ${text} please` }))]) {
      assert.ok(!/Zq8Lm3Rt|Pf5|5e1f00d5/.test(stored), stored);
      assert.match(stored, /Check [^]* please/);
    }
  });
}

test("credentials stay when a project does not hide keys", () => {
  assert.equal(redactString(`ghp_${MADE_UP}`, ["ssn"]), `ghp_${MADE_UP}`);
});

test("text around credentials and text that only looks like one is kept", () => {
  for (const text of [
    "postgres://localhost:5432/app and http://localhost:3000/a?b=c",
    "https://medium.com/@someone and https://example.com?by=@someone",
    "ssh://git@github.com/acme/app",
    "The Bearer token is missing, use Bearer authentication",
    "Bearer tokens are sent in a header, and the bearer of this letter may enter",
    "Unsupported Bearer format, expected Bearer JWT. token_type: bearer expires_in: 3600",
    "http://localhost:3000?email=ann@example.com and http://localhost:3000,ann@example.com",
    "Acme,https://acme.com,ann@acme.com and (see https://acme.com)ann@acme.com",
    "the xapp-installation-guide page, Authorization: Basic authentication is required",
    `Paste the ${KEY_START} header first. Then run the build.`,
    "skipping task-runner, version eyJ, AKIA",
    "model pplx-70b-online, dapi_client and lin_api_client failed, r8_model, re_ranker_v2, tvly-search",
    "commit 5e1f00d50123456789abcdef89abcdef01234567, job 12345678:AABB",
  ]) assert.equal(redactString(text, ["api_key"]), text);
});

test("JSON stays valid when a private key in it is cut off", () => {
  const start = `${KEY_START}\n${MADE_UP}`;
  for (const text of [start, `${KEY_START.replace("PRIVATE", "RSA PRIVATE")}\nProc-Type: 4,ENCRYPTED\n\n${MADE_UP}`, `${start}\\`, `${start}\\\\`, `startsWith("${start}") || "x"`, `"${start}\\"`, `startsWith("${KEY_START}")`]) {
    const stored = redactPayload({ a: text, nested: JSON.stringify({ text, deeper: JSON.stringify({ text }) }), b: "kept" });
    assert.ok(!stored.includes("Pf5"), stored);
    const parsed = JSON.parse(stored);
    assert.equal(parsed.b, "kept");
    assert.doesNotThrow(() => JSON.parse(JSON.parse(parsed.nested).deeper), text);
  }
});

test("a bearer token without digits is hidden", () => {
  assert.equal(redactString(`Bearer token-${"Zqx".repeat(8)}`), "Bearer [REDACTED_TOKEN]");
  assert.equal(redactString("Authorization: Bearer QwErTyUiOpAsDf"), "Authorization: Bearer [REDACTED_TOKEN]");
});

test("a secret in a web address is hidden when its name looks like a key", () => {
  const stored = redactString(`https://example.com/a?api_key_2_password=${MADE_UP}&sk_client_secret=${MADE_UP}`);
  assert.ok(!/Zq8Lm3Rt|Pf5/.test(stored), stored);
});

test("the same credentials are hidden in error text", () => {
  for (const [name, text] of Object.entries(CREDENTIAL_TEXTS)) assert.ok(!/Zq8Lm3Rt|Pf5|5e1f00d5/.test(redactCredentialShapes(`failed at ${text} today`)), name);
});

test("error text keeps everything but the credential", () => {
  for (const text of [
    "the x-api-key header is missing, x-api-key: missing-or-invalid-value",
    "https://example.com/list?page_token=abcdefghijkl&token=short&sort=api_key",
    "AccountKey=missing, set AWS_SECRET_ACCESS_KEY=your-secret-here",
    "TypeError at step 12345678:12, password= was empty",
    "fetch(`/verify-email?token=${newToken}&next=1`) and /oauth?client_secret=[CLIENT_SECRET]",
    "ApiKeyExpiredError", "API_KEY_INVALID", "sk_client_error", 'violates unique constraint "pk_orders_2024"',
    'constraint "sk_orders_customer_id_fkey" on "pk_live_orders_table_name"', "SK_CUSTOMERS, sk-learn-pipeline-version-mismatch, task-sk-learn-pipeline-long-name",
    "at getApiKeyFromHeader (/app/src/lib/api-key-auth-v2.ts:42:11)",
  ]) assert.equal(redactCredentialShapes(text), text);
  assert.equal(redactCredentialShapes(`could not reach postgres://admin:${MADE_UP}@db:5432/app, order 4155550100 at 2026-12-24`), "could not reach postgres://[REDACTED_USERINFO]@db:5432/app, order 4155550100 at 2026-12-24");
});

test("long text made of credential starts is cleaned in time that grows with its length", () => {
  for (const unit of ["-eyJaaaaaaaa", "a://b:", "a://", "Bearer ", KEY_START, `${KEY_START}aaaaaaaaaaaaaaaa"`, KEY_START + "\\".repeat(500), "-sk-ant-aa", "SG.aaaaaaaaaaaaaaaaa", "hooks.slack.com/", "pypi-", "hvs.", "tvly-", "12345678:AA", "x-api-key:", "x-api-key: a", "?token=", "AccountKey=", "aws_secret_access_key=", "re_a1", `${KEY_START}\nProc-Type: `]) {
    assertLinear(redactCredentialShapes, repeated(unit), 400_000, unit.slice(0, 40));
  }
});

test("a private key that is cut off is hidden and the text after it is kept", () => {
  const line = `${MADE_UP}/${MADE_UP}+x`;
  for (const [text, stored] of [
    [`${KEY_START}\n${line}\n${line}...\nThe other 3 files are fine.`, "[REDACTED_PRIVATE_KEY]...\nThe other 3 files are fine."],
    [`+${KEY_START}\r\n+${line}\r\nrest of the diff`, "+[REDACTED_PRIVATE_KEY]\r\nrest of the diff"],
    [`     1\t${KEY_START}\n     2\t${line}\n     3\t${line}`, "     1\t[REDACTED_PRIVATE_KEY]"],
    [`     1→${KEY_START}\n     2→${line}\n     3→all done`, "     1→[REDACTED_PRIVATE_KEY]\n     3→all done"],
  ]) assert.equal(redactString(text, ["api_key"]), stored);
  const listing = `a.pem:${KEY_START}\nconfig/production/server.pem: a certificate\n214 orders were checked`;
  assert.equal(redactString(listing, ["api_key"]), listing);
});

test("a key with a fixed start is hidden when it has no digits", () => {
  const letters = "QwErTyUiOpAsDfGhJk" + "LzXcVbNmQwErTyUiOp";
  // Hugging Face tokens are letters only. Shorter keys of other makers have no digit now and then.
  for (const key of [`hf_${letters.slice(0, 34)}`, `glpat-${letters.slice(0, 20)}`, `AKIA${letters.slice(0, 16).toUpperCase()}`, `rk_live_${letters.slice(0, 24)}`]) {
    for (const stored of [redactString(`401 for ${key}, retry`), redactCredentialShapes(`401 for ${key}, retry`)]) {
      assert.match(stored, /^401 for \[REDACTED_[A-Z_]+\], retry$/);
    }
  }
  assert.equal(redactCredentialShapes("sk-learn-pipeline-version failed"), "sk-learn-pipeline-version failed");
});

const HIDDEN = "Vk3mirror" + "Canary81";

test("a secret field is hidden with everything inside it, in any spelling and any shape", () => {
  const value = "zq7Hidden9Value";
  const names = ["password", "passwords", "userPassword", "passphrases", "secret", "secrets", "client_secrets", "clientSecretKey", "SECRET-KEY", "secretAccessKey", "aws_secret_access_key",
    "apiKey", "apiKeys", "api_keys", "API-KEYS", "apikeys", "api keys", "openaiApiKeys", "token", "tokens", "accessTokens", "auth_tokens", "Authorization", "credentials", "cookie", "cookies", "privateKeys", "signingKey"];
  const shapes: Record<string, (name: string) => Record<string, unknown>> = {
    plain: (name) => ({ [name]: value }),
    object: (name) => ({ [name]: { prod: { value } } }),
    list: (name) => ({ [name]: ["short", value] }),
    objects: (name) => ({ [name]: [{ name: "x", value }] }),
    "JSON text": (name) => ({ args: JSON.stringify([{ [name]: { prod: [value] } }]) }),
    "JSON inside a sentence": (name) => ({ log: `Loaded ${JSON.stringify({ a: 1, [name]: { prod: value }, b: 2 })} ok` }),
    "escaped JSON inside a sentence": (name) => ({ log: `got ${JSON.stringify(JSON.stringify({ [name]: [value] }))} ok` }),
    "Python text": (name) => ({ log: `{'${name}': {'prod': '${value}'}, 'n': None}` }),
  };
  for (const name of names) for (const [shape, build] of Object.entries(shapes)) {
    const output = redactPayload(build(name));
    assert.ok(!output.includes(value), `${name} as ${shape}`);
    assert.doesNotThrow(() => JSON.parse(output), `${name} as ${shape}`);
    assert.ok(!JSON.stringify(redactRecord(build(name))).includes(value), `record ${name} as ${shape}`);
    assert.ok(!redactPayload(JSON.stringify({ a: build(name) }).slice(0, -3)).includes(value), `cut ${name} as ${shape}`);
  }
  const inText = redactString('Loaded {"region":"eu","apiKeys":{"prod":"a]b}c"},"retries":3} ok');
  assert.equal(inText, 'Loaded {"region":"eu","apiKeys":"[REDACTED_SECRET]","retries":3} ok');
  assert.equal(redactString(inText), inText);
  // Usage counts and split-up text are not credentials.
  for (const text of ['{"tokens":{"input":1200,"output":35}}', '{"tokens":["Hello"," world"],"max_tokens":4096}', '{"has_password":true,"token":null}', "the password policy [v2] is live"]) assert.equal(redactString(text), text);
});

test("a mask never breaks the JSON around it", () => {
  const input = {
    phone: 4155550132, note: "line\njane@example.com", password: 1234, credentials: { user: "a" }, api_key: "two words", token: null, tokens: [1, 2],
    args: JSON.stringify({ phone: 4155550132, path: "C:\\new" }),
  };
  assert.deepEqual(JSON.parse(redactPayload(input)), {
    phone: "[REDACTED_PHONE]", note: "line\n[REDACTED_EMAIL]", password: "[REDACTED_SECRET]", credentials: "[REDACTED_SECRET]", api_key: "[REDACTED_SECRET]", token: null, tokens: [1, 2],
    args: JSON.stringify({ phone: "[REDACTED_PHONE]", path: "C:\\new" }),
  });
  // Numbers too long for JavaScript keep their digits.
  assert.equal(redactPayload('{"a":0.10,"b":1e400}'), '{"a":0.10,"b":1e400}');
});

test("secrets printed in log lines are hidden in every common form", () => {
  const cases = [
    `cookies: [Object: null prototype] { sid: '${HIDDEN}' }`, `password: Secret { value: '${HIDDEN}' }`, `secrets: Map(1) { 'db' => '${HIDDEN}' }`,
    `tokens: Set(1) { '${HIDDEN}' }`, `secrets: <ref *1> { a: '${HIDDEN}' }`, `{'password': Secret('${HIDDEN}')}`, `{'password': b'${HIDDEN}'}`, `{'password': ('${HIDDEN}', 1)}`,
    `authorization: 'Bearer ${HIDDEN}'`, `Authorization: Basic ${HIDDEN}==`, `Authorization: ${HIDDEN}`, `creds: '${HIDDEN}'`, `encryptionKey: ${HIDDEN}`, `signing_key=${HIDDEN}`,
    `passcode: ${HIDDEN}`, `SecretString: '${HIDDEN}'`, `jwt: ${HIDDEN}`, `API key: ${HIDDEN}`, `Cookie: theme=dark; sid=${HIDDEN}; Path=/`,
    `body: "{\\"password\\":\\"${HIDDEN}\\"}"`, `password: 'alpha beta ${HIDDEN}'`, `password="it's ${HIDDEN}" ok`, `password=ab#${HIDDEN}`, `{ password: { value: '${HIDDEN}', oth`,
    `connect to postgres://app:p!${HIDDEN}@db.example.com:5432/x failed`, `password: \u001b[32m'${HIDDEN}'\u001b[39m`, `x {"password":{"v":"${HIDDEN}"}}`,
    `{"a":1,"password":{"v":"${HIDDEN}"}}… [truncated 120 chars]`, `password: expired-${HIDDEN}`, `{"password":["is required","${HIDDEN}"]}`,
  ];
  for (const text of cases) {
    const output = redactString(text);
    assert.ok(!output.includes(HIDDEN), output);
    assert.equal(redactString(output), output);
    assert.doesNotThrow(() => JSON.parse(redactPayload({ log: text })));
    assert.ok(!String(redactForShare(text)).includes(HIDDEN), `shared: ${redactForShare(text)}`);
  }
  assert.equal(redactString(`login(password='${HIDDEN}') failed for ann`), "login(password='[REDACTED_SECRET]') failed for ann");
});

test("an error keeps its code, field names, order numbers and reason", () => {
  for (const errorMessage of [
    '{"error":{"message":"API key expired","code":"api_key_expired_error"}}', "Invalid token: expired", "password: Field required", "Invalid password: must be at least 8 characters",
    '{"errors":{"password":["is too short (minimum is 8 characters)"]}}', "{'password': ['This field is required.']}", "Unexpected token: { at line 1. The order lookup returned no rows",
    "Missing API key: set OPENAI_API_KEY", "Bearer token is missing", "max_tokens: 4096 is too large", "Limit 30000 tokens per min, requested 2000 tokens: 31000",
    "Order 1766412345 not found (order_id=9912345678) for ann@example.com", "connect ECONNREFUSED 10.0.0.12:5432", "token: undefined", "ApiKeyLookupError: no rows", 'OpenAI(api_key=os.environ["OPENAI_API_KEY"])',
  ]) assert.equal(redactErrorText(errorMessage), errorMessage);
  for (const text of [
    "get_secret: timeout after 3000ms", 'Tool check_password: {"status":500,"detail":"db is down"}', "password: This password is too common.", "refresh_token: HTTP 503 from upstream",
    "Vault secret: permission denied", "credentials: Unable to locate credentials", '{"token":"Token has wrong audience"}', "get_secret: [Errno 111] Connection refused", "password: too_short",
    "Unexpected token abc123 in JSON", "secret prod-db-2 not found", "API key expired at 2026-12-22T14:05:00Z", "jwt RS256 signature invalid", "at refreshToken (/app/token.ts:120:15)",
  ]) assert.equal(redactErrorText(text), text);
});

test("secrets in URL-encoded text are hidden and ordinary addresses stay as they were sent", () => {
  const form = (text: string) => new URLSearchParams({ x: text }).toString().slice(2);
  const twice = (text: string) => encodeURIComponent(encodeURIComponent(text));
  for (const plain of [`password=${HIDDEN}`, `{"password": "${HIDDEN}"}`, `{'password': '${HIDDEN}'}`, `The token '${HIDDEN}' has expired`, `Authorization: Bearer ${HIDDEN}`, `Cookie: a=b; sid=${HIDDEN}`, `postgres://svc:${HIDDEN}@db/x`, `X-Amz-Signature=${HIDDEN}`]) {
    for (const encode of [encodeURIComponent, form, twice]) {
      const url = `GET https://a.example/cb?x=${encode(plain)}&page=2 done`;
      for (const out of [redactString(url), redactErrorText(url), redactPayload({ rows: [{ url }] }), redactPayload(JSON.stringify({ log: JSON.stringify({ url }) })), JSON.stringify(redactRecord({ http: { url } })), redactForShare(url), redactForShare(JSON.stringify({ rows: [{ url }] }))]) {
        assert.ok(!out.includes(HIDDEN), `${url} gave ${out}`);
      }
      assert.equal(redactString(redactString(url)), redactString(url));
    }
  }
  for (const personal of ["ann.lee@example.org", "+1 415 555 0143", "4242 4242 4242 4242"]) for (const encode of [encodeURIComponent, form]) {
    const url = `https://a.example/cb?x=${encode(personal)}&page=2`;
    for (const out of [redactString(url), redactForShare(url)]) assert.doesNotMatch(out, /ann\.lee|0143|4242/);
  }
  for (const text of [
    "https://a.example/search?q=red%20shoes%2C%20size%2042&utm=a%2Bb", "https://a.example/p?u=https%3A%2F%2Fb.example%2Fx%3Fa%3D1", "https://a.example/wiki/K%C3%B8benhavn", "https://a.example/?q=forgot%20password%20help", "q=1200+3400+5600",
    "q=1024+2048+4096+8192", "https://a.example/?page%5Bsize%5D=20", "width:100%;height:50%", "a LIKE '%25abc%'", "printf('%20s|%5.2f|%d%s')", "bad escape %ZZ, %FF and %E2%8", "['https://a.example/x%20y','https://b.example/c%2Fd']",
  ]) for (const clean of [redactString, redactErrorText, (value: string) => redactForShare(value)]) assert.equal(clean(text), text);
  const url = `https://a.example/?X-Amz-Signature%3D${HIDDEN}%20ok`;
  assert.equal(redactString(url, ["email"]), url);
});

test("a JSON text cut off at any point is still read as JSON", () => {
  const whole = JSON.stringify({ a: [1, -2.5e+3, true, null, "x\"\\\n\u0001é"], password: HIDDEN, b: { c: false, d: [] } });
  for (let end = 1; end < whole.length; end++) {
    for (const note of ["", "… [truncated 120 chars]"]) {
      const output = redactString(whole.slice(0, end) + note);
      assert.ok(!output.includes(HIDDEN.slice(0, 4)), output);
      if (end < whole.indexOf(HIDDEN)) assert.equal(output, whole.slice(0, end) + note);
    }
  }
  for (const text of ['{"a":01}', '{"a":"\\x"}', "[1,]", '{"a" 1}', "[1}", "{a:1}", "[1] x"]) assert.equal(redactString(text), text);
});

test("a text with encoded words past the limit is hidden whole", () => {
  const none = () => ({ ...encodedLimit(), words: 0 });
  const text = `token%3D api_key%253a%2520${HIDDEN}`;
  assert.equal(redactString(text, undefined, none()), "[REDACTED_SECRET]");
  assert.equal(redactErrorText(text, none()), "[REDACTED_SECRET]");
  assert.deepEqual(redactRecord({ url: text, id: "order 7" }, undefined, 0, none()), { url: "[REDACTED_SECRET]", id: "order 7" });
  assert.equal(redactPayload({ url: text, id: "order 7" }, undefined, none()), '{"url":"[REDACTED_SECRET]","id":"order 7"}');
  // Nothing here is encoded, so it is cleaned as usual.
  assert.equal(redactString("100% of order-7 is 1+2", undefined, none()), "100% of order-7 is 1+2");
  const limit = { ...encodedLimit(), characters: 20 };
  assert.equal(redactString("a%20bc.example", undefined, limit), "a%20bc.example");
  assert.equal(redactString("a%20bc.example", undefined, limit), "[REDACTED_SECRET]");
});

test("words that explain an error can be a passphrase in any other text", () => {
  for (const text of ['{"passphrase":"no more secrets please"}', "login {password: 'missing you tonight'}", '{"a":{"password":["is too short"]}}']) {
    assert.match(redactString(text), /REDACTED_SECRET/);
    assert.doesNotMatch(redactString(text), /secrets please|you tonight|too short/);
  }
});

test("an empty object or list under a secret name stays, and nothing in a filled or cut one does", () => {
  for (const text of ['{"cookies":[],"rows":[]}', '{"token":{},"password":[ ]}', '{"log":"{\\"token\\":{}}"}']) {
    assert.equal(redactPayload(text), text);
    assert.equal(redactErrorText(text), text);
  }
  for (const text of [
    `{"password":[[],"${HIDDEN}"]}`, `{"password":{"a":{},"b":"${HIDDEN}"}}`, `{"password":{"${HIDDEN}":null}}`, `{"password":{"${HIDDEN}":[]}}`,
    `{"password":[{},{"v":"${HIDDEN}`, `{"password":{"${HIDDEN}`, `{"password":[],"token":["${HIDDEN}`, `{"password":[[],["${HIDDEN}"]… [truncated 9 chars]`,
  ]) assert.ok(!redactPayload(text).includes(HIDDEN), redactPayload(text));
});

test("secrets named in an ordinary sentence are hidden", () => {
  for (const text of [
    `401 {"error":{"message":"Incorrect API key provided: ${HIDDEN}. You can find it"}}`, `invalid token ${HIDDEN}`, `password ${HIDDEN} was rejected`, `password "${HIDDEN}" is wrong`,
    `The token '${HIDDEN}' has expired`, `bad api key (${HIDDEN})`, `password is ${HIDDEN}`, `password was: ${HIDDEN}`, `token -> ${HIDDEN}`, `password: must not be ${HIDDEN}`,
    `redis://:${HIDDEN}@10.0.0.2:6379`, `https://hooks.slack.com/services/T0/B0/${HIDDEN}`, `curl -u admin:${HIDDEN} https://a.example`, `<password>${HIDDEN}</password>`,
    `1 validation error for Login\npassword\n  Value error, too weak [type=value_error, input_value='${HIDDEN}', input_type=str]`,
    `get_secret: {"value":"${HIDDEN}"}`, `check_password: {"error":"bad","password":"${HIDDEN}"}`,
  ]) for (const clean of [redactString, redactErrorText]) {
    assert.ok(!clean(text).includes(HIDDEN), clean(text));
    assert.equal(clean(clean(text)), clean(text));
  }
  const letters = "tGhYbNmKo" + "PlQwErT";
  for (const text of [`api_key: ${letters} is invalid`, `token: ${letters} expired`, `secret: ${letters} for user ann`, `password: ${letters} expired`, `get_token: ${letters}`, `token: ${letters.toLowerCase()} expired`, `Incorrect API key provided: ${letters}`]) {
    assert.ok(!new RegExp(letters, "i").test(redactErrorText(text)), redactErrorText(text));
  }
  assert.equal(redactErrorText(`Incorrect API key provided: ${HIDDEN}. See the docs`), "Incorrect API key provided: [REDACTED_SECRET]. See the docs");
});

test("every line of a wrapped key without a header is hidden", () => {
  const line = "Zq8Lm3Rt".repeat(8);
  for (const clean of [redactString, redactErrorText, (text: string) => JSON.parse(redactPayload({ text })).text as string]) {
    assert.equal(clean(`private_key: ${line}\n${line}\nQm9i\nNext step: retry`), "private_key: [REDACTED_SECRET]\nNext step: retry");
  }
});

test("a shared run hides a long number in JSON", () => {
  assert.equal(redactForShare('{"phone":4155550132,"card":4242424242424242,"count":12}'), '{"phone":"[REDACTED_PHONE]","card":"[REDACTED_CARD]","count":12}');
});

test("hostile text is cleaned in time that grows with its length", () => {
  for (const part of ["[", '{"a":[', "\\", "password: [", "tokens={a'", 'password: {"', "password: '\\", "cookie: a=b;", "password: f(a=", "token is is ", 'get_secret: {"error":', "password\n  x input_value=", "%25", "a%40", "password%3A%5B", "{1token%2B "]) {
    for (const clean of [(text: string) => redactString(text), (text: string) => redactErrorText(text), (text: string) => redactForShare(text)]) assertLinear(clean, repeated(part), 200_000, part);
  }
});

test("token counts in a log line stay, and a credential in the same place is hidden", () => {
  for (const text of ['usage {"tokens":{"input":1200,"output":35}} done', "usage { tokens: { input: 1200, output: 35 } }", 'INFO tokens={"in":3}']) {
    assert.equal(redactString(text), text);
    assert.equal(redactRecord({ log: text }).log, text);
  }
  const key = "Vk3mirror" + "Canary81";
  for (const text of [`x {"tokens":{"a":"${key}"}} y`, `x {"tokens":{"count":1,"value":"${key}"}} y`, `x {"access_tokens":{"count":1,"value":"${key}"}} y`, `x {"tokens":["${key}`, `x {"tokens":{"count":1},"api_key":"${key}`]) {
    assert.ok(!redactString(text).includes(key), redactString(text));
  }
});

test("a date after an escape in a web address stays, and a phone there is hidden", () => {
  const range = "https://a.example/?range=2026-01-01%20to%202026-12-31";
  for (const clean of [redactString, (text: string) => redactForShare(text)]) {
    assert.equal(clean(range), range);
    assert.doesNotMatch(clean("tel=%204155550143"), /0143/);
    assert.doesNotMatch(clean("tel=%20415-555-0143"), /0143/);
    assert.doesNotMatch(clean("tel=%202026-55-0143"), /0143/);
  }
});

test("dates with a time, private addresses and computed decimals are not taken for phone or card numbers", () => {
  for (const text of [
    "2026-11-05 08:30:00 started", "window 2026-11-05 08:30 to 09:30", "2024-12-09 14:10:05 - 2024-12-09 15:20", "2026-01-01 - 2026-03-31",
    "connect ECONNREFUSED 127.0.0.1:20400", "http://10.4.0.134:8080", "(192.168.1.20) refused", "Listening on 0.0.0.0", "took 0.016666666666666666 s", "took 0.4242424242424242.",
    '{"score":0.8437219465,"tookSeconds":12.345678901234567,"cost_usd":1.234567891,"list":[-0.4111111111111111]}',
  ]) {
    assert.equal(redactString(text), text);
    assert.equal(redactString(JSON.stringify({ text })), JSON.stringify({ text }));
  }
});

test("a number that can be a phone, a card, a birth date or a position stays hidden", () => {
  for (const text of [
    "2026-11-05 08 30 12 34", "2026-11-05 4155550132", "call 2026-11-05 1455", "10.4.0.134 555 1234", "from 81.166.20.114", "010.000.000.12", "06.10.53.87.66", "tel 172.20.30.40", "phone number: 172.20.30.40",
    "Ana (612.345.678)", "08:30 612.345.678", "612.345.678 - 612.345.679", "born 12.05.85 08:30", "1990-05-14 00:00:00", "DOB 1990-05-14 - 2021-01-02",
    "2012-2015", "1588-2000", "415.5550132", "2.8613912345671 Wang", "1.4242424242424242", "x0.1 4242 4242 4242 4242", "born 14.05.2021",
    "59.91386881234567, 10.75224541234567", "maps?q=51.50735091234567,0.12775831234567", "gps 0.12775831234567",
  ]) assert.match(redactString(text), /REDACTED/, text);
  for (const json of [
    '{"phone":4155550132.0}', '{"card":4111111111111111.0}', '{"phone":415.5550132}', '{"lat":0.1234567891}', '{"location":{"x":10.7522454,"y":59.9138688}}',
    '{"bbox":[10.7522454,59.9138688]}', "[59.9138688,10.7522454]", '{"latAvg":59.9138688}', '{"lat_total":59.9138688}', '{"lat":{"mean":59.9138688}}', '{"gps":{"seconds":49.92767999}}', '{"location":"[59.9138688,10.7522454]"}', '{"name":"latitude","value":59.9138688}',
  ]) {
    assert.doesNotMatch(redactString(json), /\d{5}/, json);
    assert.doesNotMatch(redactForShare(json), /\d{5}/, json);
  }
  assert.equal(redactForShare('{"score":0.8437219465}'), '{"score":0.8437219465}');
});

test("a long field name over many numbers is read quickly", () => {
  const started = performance.now();
  redactString(JSON.stringify({ ["x".repeat(100_000)]: Array(50_000).fill(1.2345678) }));
  assert.ok(performance.now() - started < 3_000);
});
