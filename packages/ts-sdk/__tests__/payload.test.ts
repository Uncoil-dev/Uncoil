import { describe, expect, it } from "vitest";
import { integrationPayload, MAX_PAYLOAD_CHARS } from "../src/index";

describe("integrationPayload", () => {
  it("turns null and undefined into an empty string", () => {
    expect(integrationPayload(null)).toBe("");
    expect(integrationPayload(undefined)).toBe("");
  });

  it("serialises objects to JSON", () => {
    expect(integrationPayload({ q: "hi", n: 2 })).toBe('{"q":"hi","n":2}');
  });

  it("masks bearer tokens", () => {
    const token = "t".repeat(24);
    expect(integrationPayload(`Authorization: Bearer ${token}`)).toBe("Authorization: [redacted]");
  });

  it("masks sk- style keys", () => {
    const key = ["sk", "proj", "x".repeat(22)].join("-");
    expect(integrationPayload(`key ${key} done`)).toBe("key [redacted] done");
  });

  it("masks JWT-like strings", () => {
    // Built at runtime so no token-shaped literal sits in the source.
    const jwt = ["eyJ" + "a".repeat(17), "eyJ" + "b".repeat(30), "c".repeat(16)].join(".");
    expect(integrationPayload(`token=${jwt}`)).not.toContain("eyJ");
    expect(integrationPayload(`jwt ${jwt} end`)).toBe("jwt [redacted] end");
  });

  it("masks secret fields inside serialised objects", () => {
    expect(integrationPayload({ password: "hunter2hunter2" })).toBe('{"password":"[redacted]"}');
  });

  it("leaves text at the cap untouched", () => {
    const text = "a".repeat(MAX_PAYLOAD_CHARS);
    expect(integrationPayload(text)).toBe(text);
  });

  it("cuts text over the cap and notes how many chars were dropped", () => {
    const extra = 37;
    const result = integrationPayload("a".repeat(MAX_PAYLOAD_CHARS + extra));
    expect(result.startsWith("a".repeat(MAX_PAYLOAD_CHARS))).toBe(true);
    expect(result.slice(MAX_PAYLOAD_CHARS)).toBe(`… [truncated ${extra} chars]`);
  });

  it("keeps readable JSON for circular references and BigInt values", () => {
    const loop: Record<string, unknown> = { name: "a" };
    loop.self = loop;
    expect(integrationPayload(loop)).toBe('{"name":"a","self":"[Circular]"}');
    expect(integrationPayload({ id: 12n })).toBe('{"id":"12"}');
    const shared = { x: 1 };
    expect(integrationPayload({ a: shared, b: shared })).toBe('{"a":{"x":1},"b":{"x":1}}');
  });

  it("keeps the contents of Map, Set and Error values", () => {
    expect(integrationPayload({ m: new Map([["a", 1]]), s: new Set([1, 2]) })).toBe('{"m":[["a",1]],"s":[1,2]}');
    expect(integrationPayload({ err: new TypeError("bad input") })).toBe('{"err":{"name":"TypeError","message":"bad input"}}');
    const m = new Map<string, unknown>();
    m.set("self", m);
    expect(integrationPayload(m)).toBe('[["self","[Circular]"]]');
  });

  it("masks the user name and password in an address", () => {
    const login = ["app", "pw-1"].join(":");
    expect(integrationPayload({ db: `postgres://${login}@db.example.com:5432/x` })).toBe('{"db":"postgres://[redacted]@db.example.com:5432/x"}');
    for (const text of ["http://localhost:3000/a", "https://example.com:8080/@user", "https://example.com/a:b@c"]) expect(integrationPayload(text)).toBe(text);
  });

  it.each([
    ["GitHub token", ["ghp", "a".repeat(36)].join("_")],
    ["GitHub fine-grained token", ["github_pat", "A1".repeat(15)].join("_")],
    ["AWS access key id", "AKIA" + "B7".repeat(8)],
    ["Slack token", ["xoxb", "1234567890", "abcdefghijkl"].join("-")],
    ["Google API key", "AIza" + "Sy".repeat(17) + "a"],
    ["npm token", ["npm", "z".repeat(36)].join("_")],
  ])("masks a %s in free text", (_name, secret) => {
    expect(integrationPayload(`auth failed for ${secret}, retry`)).toBe("auth failed for [redacted], retry");
  });

  it("masks a Slack token that ends in a hyphen without leaving the hyphen", () => {
    const secret = ["xoxb", "1234567890", "abcdefghij", ""].join("-");
    expect(integrationPayload(`slack ${secret} done`)).toBe("slack [redacted] done");
  });

  it("masks a Google API key that ends in a hyphen without leaving the hyphen", () => {
    const secret = "AIza" + "Sy".repeat(17) + "-";
    expect(integrationPayload(`maps ${secret} done`)).toBe("maps [redacted] done");
  });

  it("leaves ordinary ids and short prefixed names alone", () => {
    const text = "run-2024-05-17 span_ab12 xoxb-short sk-short AIza-short";
    expect(integrationPayload(text)).toBe(text);
  });

  it("does not mask ordinary words that start like a token prefix", () => {
    const text = "npm_config is set, ghp is short, AKIA alone, xoxo hugs";
    expect(integrationPayload(text)).toBe(text);
  });
});
