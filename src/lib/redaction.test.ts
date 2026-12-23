import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";

import { DEFAULT_REDACTION_RULES, encodedLimit, redactCredentials, redactError, redactErrorText, redactForShare, redactPayload, redactRecord, redactString } from "./redaction.ts";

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

// Inputs near 1 MB: a linear pass takes tens of milliseconds, a quadratic one takes minutes, so a
// one-second budget catches a regression without failing on a busy CI runner.
test("redactForShare handles long adversarial tokens in linear time", () => {
  const inputs = [
    "secret".repeat(170_000),
    "x-secret".repeat(125_000),
    `?${"token".repeat(200_000)}`,
    `${"password-".repeat(110_000)} = `,
  ];
  for (const input of inputs) {
    const start = performance.now();
    redactForShare(input);
    assert.ok(performance.now() - start < 1000, `took ${Math.round(performance.now() - start)}ms`);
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
  for (const text of ["- ".repeat(100_000), "x".repeat(200_000), "1-".repeat(100_000)]) {
    const start = performance.now();
    redactString(text);
    assert.ok(performance.now() - start < 2000);
  }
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
    "tracify_sk_live_" + "abcdefghijklmnop",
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

const luhnCard = (prefix: string, length: number) => {
  const body = prefix.padEnd(length - 1, "3");
  const sum = [...body].reverse().reduce((total, digit, index) => {
    const value = Number(digit) * (index % 2 ? 1 : 2);
    return total + (value > 9 ? value - 9 : value);
  }, 0);
  return body + ((10 - (sum % 10)) % 10);
};

test("real phone numbers and cards stay hidden", () => {
  const phones = [
    "+1 415 555 0132", "+14155550132", "(415) 555-0132", "415-555-0132", "415.555.0132", "1 415 555 0132", "1 4155550132",
    "+47 912 34 567", "+4791234567", "0047 91234567", "002908999", "004791234567", "912 34 567", "+44 20 7946 0958", "020 7946 0958", "07911 123456",
    "07911123456", "0612345678", "06 12 34 56 78", "+33 6 12 34 56 78", "+49 1512 3456789", "0151 23456789", "+91 98765 43210",
    "+81 90-1234-5678", "+86 131 2345 6789", "+55 11 91234-5678", "02.123.45.67", "+61412345678",
  ];
  for (const phone of phones) {
    assert.equal(redactString(`Hi, ${phone} thanks`), "Hi, [REDACTED_PHONE] thanks", phone);
    assert.deepEqual(JSON.parse(redactPayload({ note: phone })), { note: "[REDACTED_PHONE]" }, phone);
  }
  for (const [prefix, length] of [["4", 13], ["4", 16], ["51", 16], ["2221", 16], ["34", 15], ["37", 15], ["36", 14], ["6011", 16], ["3528", 16], ["62", 19]] as const) {
    const card = luhnCard(prefix, length);
    assert.equal(redactString(`paid ${card} ok`), "paid [REDACTED_CARD] ok", card);
    assert.deepEqual(JSON.parse(redactPayload(`{"n":${card}}`)), { n: "[REDACTED_CARD]" }, card);
    assert.ok(!/\d{4}/.test(redactString(`item 3 ${card.replace(/(\d{4})(?=\d)/g, "$1 ")}`)), card);
  }
  assert.equal(redactString("card 4111 1111 1111 1112"), "card [REDACTED_CARD]", "a mistyped card still looks like one");
});

test("bare digits are hidden when a field or the words nearby point at a person's number", () => {
  const hidden = [
    "my phone number is 4155550132", "call me on 4155550132", "text me about my order at 4155550132", "Ring meg på 4791234567", "sip:4155550132",
    "Jane, 4155550132, jane@example.com", "tel4155550132", "4155550132x123", "ssn 123456789", "fødselsnummer 12345678901",
  ];
  for (const text of hidden) assert.ok(!/\d{9}/.test(redactString(text)), text);
  const n = "4155550132";
  for (const value of [
    { phone: n }, { customerPhone: n }, { phone_number: Number(n) }, { phones: [n, Number(n)] }, { phone: { number: n } }, { to: n }, { wa_id: n }, { ssn: "123456789" },
    { type: "phone", value: n }, { value: n, type: "mobile" }, { arguments: JSON.stringify({ phone: Number(n) }) },
    [{ role: "assistant", content: "What is your phone number?" }, { role: "user", content: `it's ${n}` }],
  ]) {
    const text = JSON.stringify(value);
    const output = redactPayload(value);
    assert.ok(!/\d{9}/.test(output), text);
    assert.doesNotThrow(() => JSON.parse(output), text);
    assert.equal(redactPayload(output), output, text);
  }
  assert.deepEqual(redactForShare({ to: n, list: [{ type: "phone", value: n }], json: JSON.stringify({ phone: Number(n) }) }), {
    to: "[REDACTED_PHONE]", list: [{ type: "phone", value: "[REDACTED_PHONE]" }], json: JSON.stringify({ phone: "[REDACTED_PHONE]" }),
  });
  assert.deepEqual(redactRecord({ customer: { phone: n }, order_id: n }), { customer: { phone: "[REDACTED_PHONE]" }, order_id: n });
});

test("order numbers, times, durations and IP addresses stay readable", () => {
  for (const text of [
    "Order 1766412345 shipped", "call the customer about order 9912345678", "ord_176641234567", "ORD-2026-00012345", "order 112-4184165-7244107",
    "at 2026-12-22 14:05", "2026-12-22 14:05:33.123 INFO", "22.12.2026 14:05", "20261222-140533", "1766412345 1766412399", "1766412345.678901", "took 0.123456789s",
    "0.4111111111111111", "from 192.168.100.200:443", "a1b2c3766412345678d", "tool call 4155550132", "paid 4155550132",
  ]) assert.equal(redactString(text), text);
  for (const text of [
    '{ "id": 12345678901234567890 , "price":1.50}', '{"started_at":1766412345.678901,"ended":1766412345678,"from":1766412345,"ip":"10.20.100.200"}',
    '{"phone_number_id":"106540352242922","sms_id":4155550132,"phone_verified_at":1766412345,"sms_body":"Order 9912345678 is ready"}',
  ]) assert.equal(redactPayload(text), text);
});

test("share pages hide every long number, with or without a clue", () => {
  for (const text of ["paid 4155550132", "Mi número es 612345678", "order 1766412345", '["4155550132"]', '{"caller_id":4155550132}', '{"order_id":"4155550132"}', '{"a":"{\\"b\\":4155550132}"}', '{"value":"4155550132","ty']) {
    assert.ok(!/\d{9}/.test(redactForShare(text)), text);
  }
  assert.deepEqual(redactForShare({ startedAt: 1766412345678, at: "2026-12-22" }), { startedAt: 1766412345678, at: "2026-12-22" });
});

test("JSON cut off by a size limit keeps its clues and its order numbers", () => {
  const rows = Array.from({ length: 12 }, (_, i) => ({ order_id: String(1766412345 + i), contacts: [{ type: "phone", value: String(4155550100 + i) }, { value: String(4155550200 + i), type: "mobile" }], callerId: 4155550300 + i, note: 'said "ok" \\ \u00e9' }));
  const whole = JSON.stringify(rows).replaceAll("é", "\\u00e9");
  for (const note of ["", "… [truncated 120 chars]", "\n…[trimmed by Uncoil: Free plan keeps up to 64 KB of text per field]"]) {
    for (let cut = whole.length - 330; cut < whole.length; cut++) {
      const text = whole.slice(0, cut) + note;
      const output = redactString(text);
      assert.ok(!/41555\d{5}/.test(output), `cut at ${cut}: ${output.slice(-120)}`);
      assert.ok(output.includes('"order_id":"1766412345"') && output.includes('"order_id":"1766412353"'), `cut at ${cut}`);
      if (note) assert.ok(output.endsWith(note), `cut at ${cut}`);
    }
  }
  assert.equal(redactString("[INFO] order 1766412345 done"), "[INFO] order 1766412345 done");
  assert.equal(redactString("{'phone': 4155550132, 'order': 4155550133}"), "{'phone': \"[REDACTED_PHONE]\", 'order': 4155550133}");
});

test("phone clues work in other languages, scripts and field names", () => {
  for (const text of [
    "Mi número es 612345678", "Llámame al 612345678", "il mio numero è 3471234567", "Mój numer to 512345678", "telemóvel 912345678", "meu número é 11987654321",
    "我的手机号是13812345678", "电话：13812345678", "電話番号は9012345678", "मेरा नंबर 9876543210", "Мой телефон 9161234567", "мій номер 380501234567", "رقم هاتفي 501234567", "전화번호 1012345678",
    "Number: 4155550132", "Ph: 4155550132", "My phone for this order is 4155550132", "my number for the booking is 4155550132", "https://wa.me/4155550132", "CPF 52998224725", "my social is 219099999",
  ]) assert.ok(!/\d{9}/.test(redactString(text)), text);
  for (const key of ["caller_id", "callerId", "whatsapp_id", "customer_number", "number", "ph", "mob", "móvil", "rufnummer", "手机号", "телефон", "هاتف", "電話番号", "cpf"]) {
    assert.deepEqual(JSON.parse(redactPayload({ [key]: "4155550132" })), { [key]: "[REDACTED_PHONE]" }, key);
  }
  assert.ok(!redactPayload({ customer: { number: "4155550132" } }).includes("4155"));
  for (const [question, reply] of [["Quel est votre numéro ?", "612345678"], ["请提供您的手机号", "13812345678"], ["What number can we reach you at?", "4155550132"]]) {
    assert.ok(!redactPayload([{ role: "assistant", content: question }, { role: "user", content: reply }]).includes(reply), question);
  }
  assert.ok(!redactPayload({ question: "What is your phone number?", answer: "4155550132" }).includes("4155"));
  for (const text of [
    "Mi número de pedido es 9912345678", "votre numéro de commande est 9912345678", "номер заказа 9912345678", "订单号 9912345678", "Order number: 9912345678",
    '{"orderNumber":9912345678,"订单号":"9912345678","invoice":{"number":"9912345678"}}', '[{"content":"What is your order number?"},{"content":"9912345678"}]',
    '{"a":"[REDACTED_PHONE], ref paid 9912345678"}',
  ]) assert.equal(redactString(text), text);
});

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
  for (const text of ['{"tokens":{"input":1200,"output":35}}', '{"tokens":["Hello"," world"],"max_tokens":4096}', 'usage {"tokens":{"input":1200}} done', '{"has_password":true,"token":null}', "the password policy [v2] is live"]) assert.equal(redactString(text), text);
});

test("phones and cards written as decimals are hidden whole", () => {
  assert.equal(redactPayload('{"phone":4155550132.0,"card":4242424242424242.0,"mobile":-4155550132,"tel":"4155550132.0","order_id":4155550132.0,"ts":1766412345.0}'),
    '{"phone":"[REDACTED_PHONE]","card":"[REDACTED_CARD]","mobile":"[REDACTED_PHONE]","tel":"[REDACTED_PHONE]","order_id":4155550132.0,"ts":1766412345.0}');
});

test("a mask never breaks the JSON around it", () => {
  const input = {
    phone: 4155550132, note: "line\njane@example.com", password: 1234, credentials: { user: "a" }, api_key: "two words", token: null, tokens: [1, 2],
    args: JSON.stringify({ phone: 4155550132, order_id: 123456789012, path: "C:\\new" }),
  };
  assert.deepEqual(JSON.parse(redactPayload(input)), {
    phone: "[REDACTED_PHONE]", note: "line\n[REDACTED_EMAIL]", password: "[REDACTED_SECRET]", credentials: "[REDACTED_SECRET]", api_key: "[REDACTED_SECRET]", token: null, tokens: [1, 2],
    args: JSON.stringify({ phone: "[REDACTED_PHONE]", order_id: 123456789012, path: "C:\\new" }),
  });
  assert.equal(redactString('```json\n{"phone": 4155550132}\n```'), '```json\n{"phone": "[REDACTED_PHONE]"}\n```');
});

test("number and JSON scanning stays fast on hostile input", () => {
  for (const text of ["1 ".repeat(500_000), "[".repeat(300_000) + "]".repeat(300_000), '{"a":['.repeat(100_000) + "]}".repeat(100_000), JSON.stringify({ a: '\\"\n'.repeat(200_000) }), "\\".repeat(500_000), "password: [".repeat(90_000), "tokens={a'".repeat(100_000)]) {
    const start = performance.now();
    redactString(text);
    assert.ok(performance.now() - start < 3000, `${text.slice(0, 6)} took ${Math.round(performance.now() - start)}ms`);
  }
});

const HIDDEN = "Vk3mirror" + "Canary81";

test("secrets printed in log lines are hidden in every common form", () => {
  const cases = [
    `cookies: [Object: null prototype] { sid: '${HIDDEN}' }`, `password: Secret { value: '${HIDDEN}' }`, `secrets: Map(1) { 'db' => '${HIDDEN}' }`,
    `tokens: Set(1) { '${HIDDEN}' }`, `secrets: <ref *1> { a: '${HIDDEN}' }`, `{'password': Secret('${HIDDEN}')}`, `{'password': b'${HIDDEN}'}`, `{'password': ('${HIDDEN}', 1)}`,
    `authorization: 'Bearer ${HIDDEN}'`, `Authorization: Basic ${HIDDEN}==`, `Authorization: ${HIDDEN}`, `creds: '${HIDDEN}'`, `encryptionKey: ${HIDDEN}`, `signing_key=${HIDDEN}`,
    `passcode: ${HIDDEN}`, `SecretString: '${HIDDEN}'`, `jwt: ${HIDDEN}`, `API key: ${HIDDEN}`, `Cookie: theme=dark; sid=${HIDDEN}; Path=/`,
    `body: "{\\"password\\":\\"${HIDDEN}\\"}"`, `password: 'alpha beta ${HIDDEN}'`, `password="it's ${HIDDEN}" ok`, `{ password: { value: '${HIDDEN}', oth`,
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
    "Order 1766412345 not found (order_id=9912345678)", "connect ECONNREFUSED 10.0.0.12:5432", "token: undefined", "ApiKeyLookupError: no rows", 'OpenAI(api_key=os.environ["OPENAI_API_KEY"])',
  ]) assert.equal(redactError({ errorType: "ApiKeyServiceUnavailable", errorMessage, stackTrace: "" }).errorMessage, errorMessage);
  for (const text of [
    "get_secret: timeout after 3000ms", 'Tool check_password: {"status":500,"detail":"db is down"}', "password: This password is too common.", "refresh_token: HTTP 503 from upstream",
    "Vault secret: permission denied", "credentials: Unable to locate credentials", '{"token":"Token has wrong audience"}', "get_secret: [Errno 111] Connection refused", "password: too_short",
    "Unexpected token abc123 in JSON", "secret prod-db-2 not found", "API key expired at 2026-12-22T14:05:00Z", "jwt RS256 signature invalid", "at refreshToken (/app/token.ts:120:15)",
  ]) assert.equal(redactErrorText(text), text);
});

test("an error is cleaned the same way when its text is URL encoded", () => {
  const twice = (text: string) => encodeURIComponent(encodeURIComponent(text));
  for (const text of [
    "404 for url: https://api.example.com/users?email=ann.lee%40example.org&page=2", `GET /x?u=${encodeURIComponent(`postgres://svc:${HIDDEN}@db`)}`, `h=${encodeURIComponent(`Authorization: Bearer ${HIDDEN}`)}`,
    `h=Authorization%3A+Bearer+${HIDDEN}`, `next=X-Amz-Signature%3D${HIDDEN}`, `body=${encodeURIComponent(JSON.stringify({ password: HIDDEN }))}`, `u=${twice("https://a.example/?email=ann.lee@example.org")}`,
    `{"error":{"url":"https://a.example/?email=ann.lee%40example.org"}}`, `x=${encodeURIComponent(`password=${HIDDEN}`)}%E2%8`, "tel=%2B1%20415%20555%200143", "q=4242+4242+4242+4242", `x=${twice(twice(twice(`password=${HIDDEN}`)))}`,
  ]) {
    const out = redactErrorText(text);
    assert.ok(![HIDDEN, "ann.lee", "555", "4242"].some((secret) => out.includes(secret)), out);
    assert.match(out, /REDACTED/);
    assert.equal(redactErrorText(out), out);
  }
  for (const text of [
    "404 for url: https://api.example.com/search?q=red%20shoes&sort=a%2Cb", "disk is 95% full, 5%25 left", "bad escape %ZZ in path /a%2Fb%2", "city=%E6%9D%B1%E4%BA%AC",
  ]) assert.equal(redactErrorText(text), text);
  assert.equal(redactErrorText("404 for url: https://api.example.com/users?email=ann.lee%40example.org&page=2"), "404 for url: https://api.example.com/users?email=[REDACTED_EMAIL]&page=2");
  assert.equal(redactErrorText("error=password%20is%20required"), "error=password is required");
  assert.equal(redactErrorText("msg=token%3A%20expired"), "msg=token: expired");
  const start = performance.now();
  for (const text of ["%25".repeat(20_000), "a%40".repeat(20_000), `${"%2525".repeat(4_000)}40`, "x".repeat(60_000) + "%", "%" + "25".repeat(125_000), `a%${"25".repeat(20)}40b `.repeat(5_000)]) redactErrorText(text);
  assert.ok(performance.now() - start < 3000, `took ${performance.now() - start} ms`);
});

test("stored inputs, outputs, logs and metadata are cleaned when their text is URL encoded", () => {
  const strict = (text: string) => encodeURIComponent(text).replace(/'/g, "%27");
  const form = (text: string) => new URLSearchParams({ x: text }).toString().slice(2);
  const twice = (text: string) => encodeURIComponent(encodeURIComponent(text));
  for (const plain of [
    `password=${HIDDEN}`, `{"password": "${HIDDEN}"}`, `{'password': '${HIDDEN}'}`, `login(password='${HIDDEN}')`, `The token '${HIDDEN}' has expired`, `Authorization: Bearer ${HIDDEN}`,
    `Cookie: a=b; sid=${HIDDEN}`, `postgres://svc:${HIDDEN}@db/x`, `X-Amz-Signature=${HIDDEN}`, "ann.lee@example.org", "+1 415 555 0143", "4242 4242 4242 4242",
  ]) {
    for (const encode of [encodeURIComponent, strict, form, twice]) {
      const url = `GET https://a.example/cb?x=${encode(plain)}&page=2 done`;
      for (const out of [redactString(url), redactPayload({ rows: [{ url }] }), redactPayload(JSON.stringify({ log: JSON.stringify({ url }) })), JSON.stringify(redactRecord({ http: { url } }))]) {
        const shown = out.replace(/%25/g, "%").replace(/%40/g, "@");
        assert.ok(![HIDDEN, "ann.lee", "0143", "4242"].some((secret) => shown.includes(secret)), `${url} gave ${out}`);
      }
      assert.equal(redactString(redactString(url)), redactString(url));
      assert.doesNotThrow(() => JSON.parse(redactPayload({ rows: [{ url }] })));
    }
  }
});

test("a public share page cleans URL-encoded text and keeps harmless URLs", () => {
  for (const plain of [`password=${HIDDEN}`, `{'password': '${HIDDEN}'}`, `{"password": "${HIDDEN}"}`, `Cookie: a=b; sid=${HIDDEN}`, "ann.lee@example.org", "4242 4242 4242 4242", "4155550143", "10.20.30.40"]) {
    for (const encoded of [encodeURIComponent(plain), new URLSearchParams({ x: plain }).toString().slice(2), encodeURIComponent(encodeURIComponent(plain))]) {
      const url = `GET https://a.example/cb?x=${encoded}&page=2 done`;
      for (const out of [redactForShare(url), redactForShare(JSON.stringify({ rows: [{ url }] })), redactForShare(`{"rows":[{"url":"${url}"`)]) {
        assert.ok(![HIDDEN, "ann.lee", "4242", "0143", "30.40"].some((secret) => out.includes(secret)), `${url} gave ${out}`);
        assert.equal(redactForShare(out), out);
      }
    }
  }
  for (const text of ["https://a.example/search?q=red%20shoes%2C%20size%2042&utm=a%2Bb", "https://a.example/p?u=https%3A%2F%2Fb.example%2Fx%3Fa%3D1", "width:100%;height:50%"]) assert.equal(redactForShare(text), text);
  for (const part of ["a%40b ", "password%3Da ", "4242+4242+4242+4242 ", "%C3%28", "1%20", "'%41"]) {
    const start = performance.now();
    redactForShare(part.repeat(1_000_000 / part.length));
    assert.ok(performance.now() - start < 5000, `${part} took ${Math.round(performance.now() - start)}ms`);
  }
});

test("a date range in a URL is not a phone number, and a phone after an escape still is", () => {
  const range = "https://a.example/?range=2026-01-01%20to%202026-12-31";
  for (const clean of [redactString, redactErrorText, (text: string) => redactForShare(text)]) {
    assert.equal(clean(range), range);
    assert.doesNotMatch(clean("tel=%204155550143"), /0143/);
    assert.doesNotMatch(clean("tel=%20415-555-0143"), /0143/);
  }
});

test("harmless URLs and percent signs in stored text stay as they were sent", () => {
  for (const text of [
    "https://a.example/search?q=red%20shoes%2C%20size%2042&utm=a%2Bb", "https://a.example/p?u=https%3A%2F%2Fb.example%2Fx%3Fa%3D1", "https://a.example/wiki/K%C3%B8benhavn", "https://a.example/?at=2026-12-22T14%3A05%3A00%2B01%3A00",
    "https://a.example/?ll=59.913868%2C10.752245", "https://a.example/?filter=%7B%22status%22%3A%22open%22%2C%22max_tokens%22%3A500%7D", "https://a.example/?q=forgot%20password%20help", "https://a.example/?q=100+200+300",
    "https://a.example/?page%5Bsize%5D=20", "width:100%;height:50%", "a LIKE '%25abc%'", "printf('%20s|%5.2f|%d%s')", "bad escape %ZZ, %FF and %E2%8", "['https://a.example/x%20y','https://b.example/c%2Fd']",
  ]) {
    assert.equal(redactString(text), text);
    assert.equal(redactPayload({ text }), JSON.stringify({ text }));
    assert.deepEqual(redactRecord({ text }), { text });
  }
  const list = "['https://a.example/x%20y','https://b.example/?e=ann.lee%40example.org']";
  assert.equal(redactString(list), "['https://a.example/x%20y','https://b.example/?e=[REDACTED_EMAIL]']");
});

test("a sum written with pluses stays, and a card written with pluses is hidden", () => {
  for (const clean of [redactString, redactErrorText, (text: string) => redactForShare(text), (text: string) => JSON.parse(redactPayload({ expression: text })).expression as string]) {
    for (const sum of ["1200+3400+5600", "2024+2025+2026", "1024+2048+4096+8192", "1200+3400+5600%"]) assert.equal(clean(sum), sum);
    assert.equal(clean("q=4242+4242+4242+4242&x=1200+3400+5600"), "q=[REDACTED_CARD]&x=1200+3400+5600");
    assert.equal(clean("q=3782+822463+10005"), "q=[REDACTED_CARD]");
  }
  assert.equal(redactString("q=4242+4242+4242+4242", ["email"]), "q=4242+4242+4242+4242");
});

test("a card inside a long run of digits is still found", () => {
  const run = `${"1-".repeat(500)}4242-4242-4242-4242${"-1".repeat(500)}`;
  assert.ok(!redactString(run).includes("4242"));
  assert.ok(!redactForShare(run).includes("4242"));
});

// These took 2 to 5 seconds per MB when every group of digits was read again for each start.
test("very long runs of digits and dates are cleaned in linear time", () => {
  for (const part of ["1-", "1%2D", "1 ", "1", "1--", "2026-01-01 ", "12345678901234567 "]) {
    for (const end of ["", "%41"]) {
      const text = part.repeat(Math.ceil(4_000_000 / part.length)) + end;
      for (const clean of [redactString, redactForShare]) {
        const start = performance.now();
        clean(text);
        assert.ok(performance.now() - start < 5000, `${part}${end} took ${Math.round(performance.now() - start)}ms`);
      }
    }
  }
});

test("text that only starts like JSON is cleaned in time that grows with its length", () => {
  for (const part of ["{1token%2B ", "%2B {1token", "{1%41 ", "[1token%2B ", "{%22a%22:t%2B ", "[nul%6cx ", "sig=2026-12-22%22", "%7B123412342026-12-22-"]) {
    const text = part.repeat(Math.ceil(400_000 / part.length));
    for (const clean of [redactString, redactErrorText, (value: string) => redactForShare(value)]) {
      const start = performance.now();
      clean(text);
      assert.ok(performance.now() - start < 3000, `${part} took ${Math.round(performance.now() - start)}ms`);
    }
  }
  const value = Array(60_000).fill("{1abc");
  for (const clean of [() => redactPayload({ value }), () => redactRecord({ value }), () => redactForShare({ value })]) {
    const start = performance.now();
    clean();
    assert.ok(performance.now() - start < 3000, `list took ${Math.round(performance.now() - start)}ms`);
  }
});

test("long lists of short texts are cleaned quickly", () => {
  for (const items of [["a"], ["The", " quick", " fox", ",", " don't", "\n", " 12"], ["hello there"], ["item-42"], ["env:prod"]]) {
    const value = Array.from({ length: 200_000 }, (_, i) => items[i % items.length]);
    for (const clean of [() => redactPayload(value), () => redactErrorText(JSON.stringify(value)), () => redactRecord({ value }), () => redactForShare({ value })]) {
      const start = performance.now();
      clean();
      assert.ok(performance.now() - start < 1500, `${items[0]} took ${Math.round(performance.now() - start)}ms`);
    }
  }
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
  for (const text of [`postgres://u:Vk3%2520${HIDDEN}@db/x`, `token%3D api_key%253a%2520${HIDDEN}`, `curl -u%20bob:Vk3%20${HIDDEN}`, `call 4155550143 my%20phone`, `a+b%2Bc ${HIDDEN}`]) {
    for (const clean of [redactString, redactErrorText]) assert.equal(clean(text, undefined, { ...encodedLimit(), words: 0 }), "[REDACTED_SECRET]");
    assert.deepEqual(redactRecord({ url: text, id: "order 7" }, undefined, 0, { ...encodedLimit(), words: 0 }), { url: "[REDACTED_SECRET]", id: "order 7" });
    assert.equal(redactPayload({ url: text, id: "order 7" }, undefined, { ...encodedLimit(), words: 0 }), '{"url":"[REDACTED_SECRET]","id":"order 7"}');
  }
  // Nothing here is encoded, so it is cleaned as usual.
  assert.equal(redactString("100% of order-7 is 1+2", undefined, { ...encodedLimit(), words: 0 }), "100% of order-7 is 1+2");
  assert.equal(redactString("a%20bc.example d%20ef.example", undefined, { ...encodedLimit(), words: 1 }), "[REDACTED_SECRET]");
  assert.equal(redactString("a%20bc.example d%20ef.example", undefined, { ...encodedLimit(), words: 2 }), "a%20bc.example d%20ef.example");
  const limit = encodedLimit();
  const before = limit.words;
  redactPayload({ rows: ["a%40b.example", "c%20d.example"] }, undefined, limit);
  redactRecord({ row: "e%20f.example" }, undefined, 0, limit);
  assert.equal(before - limit.words, 3);
});

test("a project that hides only emails keeps the rest of an encoded URL", () => {
  const url = `https://a.example/?X-Amz-Signature%3D${HIDDEN}%20ok`;
  assert.equal(redactString(url, ["email"]), url);
  assert.equal(redactString("e=ann.lee%40example.org", ["email"]), "e=[REDACTED_EMAIL]");
});

// The largest accepted request is 4 MB. A linear pass over 1 MB takes about a second at worst, a quadratic one takes minutes.
for (const part of ["%41 ", "a%40b ", "a%40", "%25", "%2525252541 ", "%C3%28", "%E2%8", "password%3Da ", "password%3D'", "'%41", "x'%3D", "a%3A+'", "4242+4242+4242+4242 ", "password%3A%5B", "%7B%22password%22%3A", "x-signature%3D", "-%20", ";+%20"]) {
  test(`cleaning 1 MB of ${JSON.stringify(part)} stays fast`, () => {
    const text = `${part.repeat(Math.ceil(400_000 / part.length))}%41`;
    for (const clean of [redactString, (value: string) => redactPayload({ value })]) {
      const start = performance.now();
      clean(text);
      const took = performance.now() - start;
      assert.ok(took < 5000, `took ${Math.round(took)}ms`);
    }
  });
}

test("cleaning many short encoded values stays fast", () => {
  const value = Array(120_000).fill("a%40b");
  for (const clean of [() => redactPayload({ value }), () => redactRecord({ value })]) {
    const start = performance.now();
    clean();
    assert.ok(performance.now() - start < 5000, `took ${Math.round(performance.now() - start)}ms`);
  }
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

test("an error's type, message and stack trace follow the project's rules", () => {
  const error = { errorType: "http_401", errorMessage: `jane@example.com sent password=${HIDDEN}`, stackTrace: `at login (a.ts:120:15)\nAuthorization: Bearer ${HIDDEN}` };
  assert.deepEqual(redactError(error), {
    errorType: "http_401", errorMessage: "[REDACTED_EMAIL] sent password=[REDACTED_SECRET]", stackTrace: "at login (a.ts:120:15)\nAuthorization: Bearer [REDACTED_TOKEN]",
  });
  assert.equal(redactError(error, ["email"]).errorMessage, `[REDACTED_EMAIL] sent password=${HIDDEN}`);
});

test("a list of texts that only start like JSON is cleaned in time that grows with its length", () => {
  for (const text of ["{1abc", "[1abc", '{"a']) {
    const value = Array(60_000).fill(text);
    for (const clean of [() => redactPayload({ value }), () => redactRecord({ value })]) {
      const start = performance.now();
      clean();
      assert.ok(performance.now() - start < 3000, `${text} took ${Math.round(performance.now() - start)}ms`);
    }
  }
});

test("error text that only starts like JSON is cleaned in time that grows with its length", () => {
  for (const part of ["{1token%2B ", "%2B {1token", "{1%41 ", "[1token%2B ", "{%22a%22:t%2B ", "[nul%6cx "]) {
    const text = part.repeat(Math.ceil(400_000 / part.length));
    const start = performance.now();
    redactErrorText(text);
    assert.ok(performance.now() - start < 3000, `${part} took ${Math.round(performance.now() - start)}ms`);
  }
});

test("a JSON error cut off at any point is still read as JSON", () => {
  const whole = JSON.stringify({ a: [1, -2.5e+3, true, null, "x\"\\\n\u0001é"], password: HIDDEN, b: { c: false, d: [] } });
  for (let end = 1; end < whole.length; end++) {
    for (const note of ["", "… [truncated 120 chars]"]) {
      const output = redactErrorText(whole.slice(0, end) + note);
      assert.ok(!output.includes(HIDDEN.slice(0, 4)), output);
      if (end < whole.indexOf(HIDDEN)) assert.equal(output, whole.slice(0, end) + note);
    }
  }
  for (const text of ['{"a":01}', '{"a":"\\x"}', "[1,]", '{"a" 1}', "[1}", "{a:1}", "[1] x"]) assert.equal(redactErrorText(text), text);
});

test("an error with encoded words past the limit is hidden whole", () => {
  for (const text of [`postgres://u:Vk3%2520${HIDDEN}@db/x`, `token%3D api_key%253a%2520${HIDDEN}`, `curl -u%20bob:Vk3%20${HIDDEN}`, `call 4155550143 my%20phone`, `a+b%2Bc ${HIDDEN}`]) {
    assert.equal(redactErrorText(text, undefined, { ...encodedLimit(), words: 0 }), "[REDACTED_SECRET]");
    assert.equal(redactErrorText(JSON.stringify({ url: text, id: "order 7" }), undefined, { ...encodedLimit(), words: 0 }), '{"url":"[REDACTED_SECRET]","id":"order 7"}');
  }
  // Nothing here is encoded, so it is cleaned as usual.
  assert.equal(redactErrorText("100% of order-7 is 1+2", undefined, { ...encodedLimit(), words: 0 }), "100% of order-7 is 1+2");
  assert.equal(redactErrorText("a%20bc.example d%20ef.example", undefined, { ...encodedLimit(), words: 1 }), "[REDACTED_SECRET]");
  assert.equal(redactErrorText("a%20bc.example d%20ef.example", undefined, { ...encodedLimit(), words: 2 }), "a%20bc.example d%20ef.example");
  const limit = encodedLimit();
  const before = limit.words;
  redactError({ errorType: "a%20b.example", errorMessage: "c%20d.example", stackTrace: "e%20f.example" }, undefined, limit);
  assert.equal(before - limit.words, 3);
});

test("one very long encoded word counts by its size", () => {
  const limit = { ...encodedLimit(), characters: 20 };
  assert.equal(redactString("a%20bc.example", undefined, limit), "a%20bc.example");
  assert.equal(redactString("a%20bc.example", undefined, limit), "[REDACTED_SECRET]");
  // An encoded picture or JSON of ordinary size stays as sent.
  const picture = `data:image/svg+xml,${encodeURIComponent('<path d="M1 2 L3 4"/>'.repeat(5_000))}`;
  assert.equal(redactString(picture), picture);
  for (const part of ["%2D4242424242424242a", "4155550143555%41", "jwt555|%25550e8400-e29b-41d4-a716-446655440000"]) {
    const start = performance.now();
    assert.equal(redactString(part.repeat(Math.ceil(4_000_000 / part.length))), "[REDACTED_SECRET]");
    assert.ok(performance.now() - start < 3000, `${part} took ${Math.round(performance.now() - start)}ms`);
  }
});

test("secret scanning stays fast on hostile log text", () => {
  for (const part of ['password: {"', "password: { at ", "password: '\\", 'password: "is a b c d e f g h i j k l m n o p q r s t 1x" ', "cookie: a=b;", "password: f(a=", "api_key_not", "token is is ", 'get_secret: {"error":', "password\n  x input_value="]) {
    const start = performance.now();
    redactErrorText(part.repeat(Math.ceil(500_000 / part.length)));
    assert.ok(performance.now() - start < 3000, `${part} took ${Math.round(performance.now() - start)}ms`);
  }
  const nested = '{"password":'.repeat(40_000) + '"is"' + "}".repeat(40_000);
  for (const clean of [redactString, redactErrorText]) {
    const start = performance.now();
    clean(nested);
    assert.ok(performance.now() - start < 3000, `nested took ${Math.round(performance.now() - start)}ms`);
  }
});
