import { describe, expect, it, onTestFinished, vi } from "vitest";
import { addText, cutFirst, cutText, isCutFirst } from "../src/cut";
import { integrationPayload, MAX_PAYLOAD_CHARS, UncoilClient } from "../src/index";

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

  it("masks the user name and password in an address", () => {
    const login = ["app", "pw-1"].join(":");
    expect(integrationPayload({ db: `postgres://${login}@db.example.com:5432/x` })).toBe('{"db":"postgres://[redacted]@db.example.com:5432/x"}');
    for (const text of ["http://localhost:3000/a", "https://example.com:8080/@user", "https://example.com/a:b@c"]) expect(integrationPayload(text)).toBe(text);
  });

  it("masks JWT-like strings", () => {
    // Built at runtime so no token-shaped literal sits in the source.
    const jwt = ["eyJ" + "a".repeat(17), "eyJ" + "b".repeat(30), "c".repeat(16)].join(".");
    expect(integrationPayload(`token=${jwt}`)).not.toContain("eyJ");
    expect(integrationPayload(`jwt ${jwt} end`)).toBe("jwt [redacted] end");
  });

  it("stays quick on a long text that starts a key again and again", () => {
    const start = performance.now();
    expect(integrationPayload("-eyJ".repeat(50_000))).not.toContain("[redacted]");
    expect(performance.now() - start).toBeLessThan(2_000);
  });

  it("masks secret fields inside serialised objects", () => {
    expect(integrationPayload({ password: "hunter2hunter2" })).toBe('{"password":"[redacted]"}');
  });

  it("masks secret fields inside JSON that is itself a string, such as tool call arguments", () => {
    // Built at runtime so no key-shaped literal sits in the source.
    const value = ["abcdef", "123456"].join("");
    const toolCalls = [{ function: { name: "deploy", arguments: JSON.stringify({ ["api" + "_key"]: value, note: "keep" }) } }];
    const text = integrationPayload(toolCalls);
    expect(text).not.toContain(value);
    expect(text).toContain("keep");
  });

  it("masks a whole plain password value that contains a backslash", () => {
    expect(integrationPayload("login failed, password=Wint\\er2024xyz retry")).toBe("login failed, password=[redacted] retry");
    expect(integrationPayload("password: \\\\fileserver-9 ok")).toBe("password: [redacted] ok");
    expect(integrationPayload({ password: "Wint\\er2024xyz" })).toBe('{"password":"[redacted]"}');
  });

  it("masks a backslash password inside JSON that is itself a string and keeps the JSON valid", () => {
    const args = JSON.stringify({ password: "ab\\cd1234ef", note: "keep, it's fine" });
    const text = integrationPayload([{ function: { name: "login", arguments: args } }]);
    expect(text).not.toContain("cd1234ef");
    const parsed = JSON.parse(text);
    expect(JSON.parse(parsed[0].function.arguments)).toEqual({ password: "[redacted]", note: "keep, it's fine" });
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

  it("keeps a leading double backslash out of the output for a plain password", () => {
    const text = integrationPayload("password: \\\\fileserver-9 ok");
    expect(text).toBe("password: [redacted] ok");
    expect(text).not.toContain("\\");
    expect(integrationPayload("password=\\\\\\\\share9 ok")).toBe("password=[redacted] ok");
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

  it("leaves text at the cap untouched", () => {
    const text = "a".repeat(MAX_PAYLOAD_CHARS);
    expect(integrationPayload(text)).toBe(text);
  });

  it("keeps the start and the end of a long text and notes how many chars were left out", () => {
    const text = `first words\n${"a".repeat(20_000)}\nlast words`;
    const result = integrationPayload(text);
    const [, head, dropped, tail] = /^(first words\na+)… \[truncated (\d+) chars\] …(a+\nlast words)$/.exec(result)!;
    expect(head.length + Number(dropped) + tail.length).toBe(text.length);
    expect(result.length).toBeLessThanOrEqual(MAX_PAYLOAD_CHARS);
    expect(integrationPayload(result)).toBe(result);
  });

  const system = { role: "system", content: `RULES ${"r ".repeat(15_000)}` };
  const messagesOf = (value: unknown): Array<{ role: string; content: string }> => {
    const result = integrationPayload(value);
    expect(result.length).toBeLessThanOrEqual(MAX_PAYLOAD_CHARS);
    return JSON.parse(result);
  };

  it("keeps the newest message whole behind long instructions, as readable JSON", () => {
    const messages = messagesOf([system, { role: "user", content: "Why was order 7 refused?" }]);
    expect(messages[0]).toEqual({ role: "system", content: expect.stringMatching(/^RULES .*… \[truncated \d+ chars\] …/) });
    expect(messages[1]).toEqual({ role: "user", content: "Why was order 7 refused?" });
  });

  it("leaves out the middle of a long chat, and keeps the newest question and the last messages", () => {
    const work = Array.from({ length: 60 }, (_, i) => ({ role: i % 2 ? "tool" : "assistant", content: `step ${i} ${"d ".repeat(400)}` }));
    const messages = messagesOf([system, { role: "user", content: "older" }, { role: "assistant", content: "ok" }, { role: "user", content: "THE QUESTION" }, ...work]);
    expect(messages.filter((message) => message.role === "user").at(-1)!.content).toBe("THE QUESTION");
    expect(messages.at(-1)).toEqual(work.at(-1));
    expect(messages.find((message) => message.role === "truncated")!.content).toMatch(/^… \[truncated \d+ chars\] … \d+ messages left out$/);
  });

  it("keeps the first and last rows of a long result, and the short fields beside a long one", () => {
    const result = JSON.parse(integrationPayload({ ok: false, error: "no stock", rows: Array.from({ length: 5_000 }, (_, id) => ({ id })), page: "p ".repeat(20_000) }));
    expect(result).toMatchObject({ ok: false, error: "no stock" });
    expect(result.rows[1]).toEqual({ id: 1 });
    expect(result.rows.at(-1)).toEqual({ id: 4_999 });
  });

  it("does not round long numbers in JSON text", () => {
    expect(integrationPayload(`{"id":12345678901234567890,"text":"${"t".repeat(20_000)}"}`)).toContain("12345678901234567890");
  });

  it("cuts at a new line or field, so no part keeps half a value or a value without its name", () => {
    const line = "deploy_note = abcdefghijklmnopqrstuvwxyz0123456789";
    for (const [before, after] of [["\n", "\n"], ["\\n", "\\n"], [', "a": "', '", "b": "']]) {
      for (let shift = 0; shift < line.length; shift++) {
        const tail = integrationPayload("x".repeat(20_000) + before + line + after + "y".repeat(5_930 + shift)).split("chars] …")[1];
        expect(tail.includes(line) || !/[a-z0-9]{4}/.test(tail.replace(/y+$/, ""))).toBe(true);
        const head = integrationPayload("x".repeat(3_930 + shift) + before + line + after + "y".repeat(20_000)).split("… [")[0];
        expect(head.includes(line) || !/[a-z0-9]{4}/.test(head.replace(/^x+/, "").replace(/y+$/, ""))).toBe(true);
      }
    }
  });

  it("masks a private key whole, so a cut cannot leave its last lines", () => {
    const body = Array.from({ length: 25 }, (_, i) => `Line${i}${"k".repeat(58)}`).join("\n");
    const text = `${"x".repeat(20_000)}\n${"-----BEGIN "}PRIVATE KEY-----\n${body}\n-----END PRIVATE KEY-----\n${"y".repeat(5_000)}`;
    expect(integrationPayload(text)).not.toContain("kkkk");
    expect(integrationPayload([{ role: "user", content: text }])).not.toContain("kkkk");
  });

  it("stays fast on a long unfinished JSON string next to a long number", () => {
    const start = performance.now();
    expect(integrationPayload(`[12345678901234567890,"${'\\"\\a'.repeat(50_000)}`)!.length).toBeLessThanOrEqual(10_000);
    expect(performance.now() - start).toBeLessThan(2_000);
  });

  it("stays fast on a long text inside very deep JSON", () => {
    const start = performance.now();
    const text = integrationPayload("[".repeat(3_000) + JSON.stringify("x ".repeat(100_000)) + "]".repeat(3_000))!;
    expect(text.length).toBeLessThanOrEqual(10_000);
    expect(text).toContain("chars] …");
    expect(performance.now() - start).toBeLessThan(1_000);
  });

  it("ends a very long stream before the word it stopped in, so half a key is not kept", () => {
    const key = ["sk", "proj", "QzXwAbCdEfGhIjKlMnOpQrSt"].join("-");
    for (const before of ["word ".repeat(39_998), "word\n".repeat(39_998), "x".repeat(199_980) + '"']) {
      let text = "";
      for (const part of [before, key.slice(0, 12), key.slice(12), " and more text"]) text = addText(text, part);
      expect(text).toMatch(/… \[truncated after 200000 chars\]$/);
      expect(text.length).toBeLessThan(200_100);
      expect(integrationPayload(text)).not.toMatch(/sk-proj|QzXw|and more/);
    }
    expect(addText("a", "b")).toBe("ab");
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

  it("ends quickly for objects that point at each other, and marks what is left out", () => {
    const people = Array.from({ length: 12 }, (_, id) => ({ id, knows: [] as unknown[] }));
    for (const person of people) person.knows = people.filter((other) => other !== person);
    let parts: unknown = { leaf: 1 };
    for (let level = 0; level < 24; level++) parts = { left: parts, right: parts };
    for (const value of [people, parts]) {
      const start = performance.now();
      const text = integrationPayload(value);
      expect(performance.now() - start).toBeLessThan(2_000);
      expect(text).toContain("[truncated");
      expect(text.length).toBeLessThanOrEqual(MAX_PAYLOAD_CHARS);
    }
  });

  it("keeps the first and the last items of a list too large to write in full", () => {
    const rows = Array.from({ length: 300_000 }, (_, id) => ({ id, name: `row ${id}` }));
    const result = JSON.parse(integrationPayload({ page: 1, rows }));
    expect(result.page).toBe(1);
    expect(result.rows.slice(0, 2)).toEqual(rows.slice(0, 2));
    expect(result.rows.slice(-2)).toEqual(rows.slice(-2));
    expect(result.rows.filter((row: unknown) => typeof row === "string").join()).toMatch(/items left out/);
  });

  it("sends the same of a long text as when the whole of it is cleaned", () => {
    const say = (words: string, count: number) => `${words} and then some more. `.repeat(count);
    const chat = Array.from({ length: 400 }, (_, i) => ({ role: i === 150 ? "user" : i % 2 ? "tool" : "assistant", content: say(`message ${i}`, i % 7 ? 5 : 900) }));
    const rows = Array.from({ length: 4_000 }, (_, id) => ({ id, state: `shipped ${id}`, note: say("fine", id % 9) }));
    for (const value of [chat, rows, { model: "m", messages: chat, rows }, say("plain", 20_000), JSON.stringify({ args: JSON.stringify(rows) })]) {
      expect(integrationPayload(value)).toBe(cutText(typeof value === "string" ? value : JSON.stringify(value), MAX_PAYLOAD_CHARS));
    }
  });

  it("needs only the first cut of a chat with long messages", () => {
    for (const lines of [2_500, 3_000, 10_000]) {
      const chat = Array.from({ length: 30 }, () => [{ role: "user", content: "a line about order 7\n".repeat(lines) }, { role: "assistant", content: "ok" }]).flat();
      const first = cutFirst(JSON.stringify(chat))!;
      expect(first.length).toBeLessThan(200_000);
      expect(isCutFirst(cutText(first, MAX_PAYLOAD_CHARS))).toBe(false);
      // The first cut counts a line break inside a text as one character, and the JSON of it has two.
      const withoutCount = (text: string) => text.replace(/truncated \d+ chars/g, "");
      expect(withoutCount(integrationPayload(chat))).toBe(withoutCount(cutText(JSON.stringify(chat), MAX_PAYLOAD_CHARS)));
    }
  });

  it("leaves no part of a very long token behind, whatever stands before it", () => {
    const end = "TheEndOfTheToken";
    for (const name of ["Authorization: Bearer ", '{"token": "', "password: "]) {
      for (const before of ["", "sent with ", "the request that failed was sent with "]) {
        for (const length of [30_000, 90_000]) {
          const text = `${"some words. ".repeat(3_000)}${before}${name}${"aB3x".repeat(length / 4)}${end}`;
          for (const value of [text, [{ role: "user", content: text }]]) expect(integrationPayload(value), name + before).not.toContain(end);
        }
      }
    }
  });

  it("leaves no part of a secret from any place in a long text", async () => {
    let sent = "";
    vi.stubGlobal("fetch", async (_url: string, init: { body: string }) => { sent = JSON.parse(init.body).input; return new Response("{}"); });
    onTestFinished(() => { vi.unstubAllGlobals(); });
    const client = new UncoilClient({ apiKey: "uncoil_sk_live_eu_test" });
    let seed = 7;
    const random = (max: number) => { seed = (seed * 1664525 + 1013904223) >>> 0; return Math.floor((seed / 2 ** 32) * max); };
    const token = (length: number) => Array.from({ length }, () => "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789"[random(57)]).join("");
    const words = (length: number) => { let text = ""; while (text.length < length) text += `${["the", "order", "was", "sent", "back", "in", "May,", "7"][random(8)]}${random(12) ? " " : "\n"}`; return text; };
    const parts: string[] = [];
    /** Notes the start and the end of a secret, which is what a cut through it would leave. */
    const note = (secret: string) => { parts.push(secret.slice(0, 16), secret.slice(-16)); return secret; };
    const long = () => token(random(8) ? 40 + random(200) : 5_000 + random(20_000));
    const secrets = [
      () => `sk-proj-${note(long())}`,
      () => `password=${note(long())}`,
      () => `Authorization: Bearer ${note(long())}`,
      () => `"token": "${note(long())}"`,
      () => `eyJ${note(token(20))}.${note(long())}.${note(token(40))}`,
      () => `${note(token(20).toLowerCase())}@example.com`,
      () => note("4111 1111 1111 1111"),
      () => `${"-----BEGIN RSA "}PRIVATE KEY-----\n${Array.from({ length: 10 + random(90) }, () => note(token(64))).join("\n")}\n-----END RSA PRIVATE KEY-----`,
    ];
    const text = (length: number) => { let all = ""; while (all.length < length) all += `${words(random(random(3) ? 200 : 5_000))} ${secrets[random(secrets.length)]()} `; return all; };
    const shapes = [
      (length: number) => text(length),
      (length: number) => Array.from({ length: 2 + random(30) }, (_, i) => ({ role: i % 2 ? "user" : "assistant", content: text(random(length / 8)) })),
      (length: number) => ({ args: JSON.stringify({ body: text(length) }), list: Array.from({ length: 40 }, () => text(300)) }),
      (length: number) => Object.fromEntries(Array.from({ length: 2 + random(60) }, (_, i) => [`field ${i}`, text(random(length / 10))])),
    ];
    for (let round = 0; round < 60; round++) {
      parts.length = 0;
      await client.ingest({ runId: "r", spanType: "tool_call", input: shapes[round % shapes.length](40_000 + random(120_000)) });
      await client.flush();
      expect(sent.length).toBeLessThanOrEqual(MAX_PAYLOAD_CHARS);
      expect(parts.filter((part) => sent.includes(part))).toEqual([]);
    }
  }, 30_000);
});
