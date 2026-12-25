import assert from "node:assert/strict";
import test from "node:test";
import { PROVIDER_PRESETS, checkBaseUrl, jsonAnswer, lastFour, connectionModel, liveModel, ownChatBody, ownConnectionModel, presetFor, switchedOffNotice } from "./llm-providers.ts";

test("presetFor returns the matching preset for every known id", () => {
  for (const preset of PROVIDER_PRESETS) assert.equal(presetFor(preset.id), preset);
  assert.equal(presetFor("openai")?.baseUrl, "https://api.openai.com/v1");
});

test("presetFor returns undefined for unknown or differently cased ids", () => {
  assert.equal(presetFor("nope"), undefined);
  assert.equal(presetFor(""), undefined);
  assert.equal(presetFor("OpenAI"), undefined);
});

test("every preset with a base URL passes checkBaseUrl unchanged", () => {
  for (const preset of PROVIDER_PRESETS.filter((p) => p.baseUrl)) {
    assert.deepEqual(checkBaseUrl(preset.baseUrl), { ok: true, url: preset.baseUrl });
  }
});

test("checkBaseUrl trims whitespace and strips trailing slashes, query and hash", () => {
  assert.deepEqual(checkBaseUrl("  https://api.example.com/v1/  "), { ok: true, url: "https://api.example.com/v1" });
  assert.deepEqual(checkBaseUrl("https://api.example.com/v1///"), { ok: true, url: "https://api.example.com/v1" });
  assert.deepEqual(checkBaseUrl("https://api.example.com/v1?x=1#frag"), { ok: true, url: "https://api.example.com/v1" });
  assert.deepEqual(checkBaseUrl("https://api.example.com"), { ok: true, url: "https://api.example.com" });
});

test("checkBaseUrl accepts the explicit default HTTPS port", () => {
  assert.deepEqual(checkBaseUrl("https://api.example.com:443/v1"), { ok: true, url: "https://api.example.com/v1" });
});

test("checkBaseUrl rejects malformed input", () => {
  for (const value of ["", "   ", "not a url", "api.example.com/v1"]) {
    const result = checkBaseUrl(value);
    assert.equal(result.ok, false, value);
    if (!result.ok) assert.match(result.reason, /full address/);
  }
});

test("checkBaseUrl rejects non-HTTPS schemes", () => {
  for (const value of ["http://api.example.com", "ftp://api.example.com", "file:///etc/passwd"]) {
    const result = checkBaseUrl(value);
    assert.equal(result.ok, false, value);
    if (!result.ok) assert.match(result.reason, /https/);
  }
});

test("checkBaseUrl rejects embedded credentials and non-standard ports", () => {
  const creds = checkBaseUrl("https://user:secret@api.example.com");
  assert.equal(creds.ok, false);
  if (!creds.ok) assert.match(creds.reason, /key out/);
  const port = checkBaseUrl("https://api.example.com:8443");
  assert.equal(port.ok, false);
  if (!port.ok) assert.match(port.reason, /port/);
});

test("checkBaseUrl rejects local and single-label hosts", () => {
  for (const value of ["https://localhost", "https://app.localhost", "https://printer.local", "https://db.internal", "https://intranet"]) {
    const result = checkBaseUrl(value);
    assert.equal(result.ok, false, value);
    if (!result.ok) assert.match(result.reason, /not reachable/);
  }
});

test("checkBaseUrl rejects private, loopback, IPv6 and numeric hosts", () => {
  const privateOrIp = ["https://10.0.0.1", "https://127.0.0.1", "https://192.168.1.5", "https://172.16.0.1", "https://169.254.169.254", "https://100.64.0.1", "https://[::1]", "https://8.8.8.8"];
  for (const value of privateOrIp) assert.equal(checkBaseUrl(value).ok, false, value);
});

test("lastFour trims and returns the final four characters", () => {
  assert.equal(lastFour("  sk-abcd1234  "), "1234");
  assert.equal(lastFour("ab"), "ab");
});

test("a connection to another service uses the model typed for it", () => {
  assert.equal(ownConnectionModel("custom", "llama-3.3-70b", "gpt-4o-mini"), "llama-3.3-70b");
  assert.equal(ownConnectionModel("custom", null, "gpt-4o-mini"), "gpt-4o-mini");
  assert.equal(ownConnectionModel("openai", "gpt-4o", "gpt-4o-mini"), "gpt-4o-mini");
});

test("a saved model that was switched off is replaced", () => {
  assert.equal(liveModel("gemini-2.0-flash"), "gemini-3.5-flash-lite");
  assert.equal(liveModel("my-model"), "my-model");
  assert.equal(liveModel(undefined), null);
  for (const preset of PROVIDER_PRESETS) assert.equal(liveModel(preset.defaultModel, Date.UTC(2028, 0, 1)), preset.defaultModel || null);
});

test("OpenAI models that shut down on January 14, 2027 are replaced the day before, but never on an \"Other\" service", () => {
  const [before, after] = [Date.UTC(2027, 0, 12, 23), Date.UTC(2027, 0, 13)];
  for (const [model, next] of [["gpt-4o-mini", "gpt-6-luna"], ["gpt-4.1-mini", "gpt-6-luna"], ["openai/gpt-4o-mini", "openai/gpt-6-luna"]]) {
    assert.deepEqual([liveModel(model, before), liveModel(model, after)], [model, next]);
  }
  assert.equal(connectionModel("custom", "gemini-2.0-flash"), "gemini-2.0-flash");
  assert.equal(connectionModel("google", "gemini-2.0-flash"), "gemini-3.5-flash-lite");
});

test("Claude requests leave out the fields its OpenAI-format endpoint refuses", () => {
  const messages = [{ role: "user" as const, content: "hi" }];
  const options = { temperature: 0, json: true };
  assert.deepEqual(ownChatBody("claude-haiku-5-5", messages, options), { model: "claude-haiku-5-5", messages });
  assert.deepEqual(ownChatBody("us.anthropic.claude-haiku-5-5", messages, options), { model: "us.anthropic.claude-haiku-5-5", messages });
  assert.deepEqual(ownChatBody("anthropic/claude-haiku-5.5", messages, options), { model: "anthropic/claude-haiku-5.5", messages });
  assert.deepEqual(ownChatBody("gpt-6-luna", messages, options), { model: "gpt-6-luna", messages, reasoning_effort: "none", response_format: { type: "json_object" } });
  assert.deepEqual(ownChatBody("gpt-6-sol", messages, options), { model: "gpt-6-sol", messages, reasoning_effort: "low", response_format: { type: "json_object" } });
  assert.deepEqual(ownChatBody("gpt-4o-mini", messages, options), { model: "gpt-4o-mini", messages, temperature: 0, response_format: { type: "json_object" } });
});

test("jsonAnswer reads JSON with or without text around it", () => {
  assert.deepEqual(jsonAnswer('{"score":1}'), { score: 1 });
  assert.deepEqual(jsonAnswer('Here it is:\n```json\n{"score":0.5,"explanation":"uses {id}"}\n```'), { score: 0.5, explanation: "uses {id}" });
  assert.deepEqual(jsonAnswer(undefined), {});
  assert.throws(() => jsonAnswer("I can't grade this."));
});

test("a typed address can't reach something internal by another name", () => {
  for (const host of ["localhost.", "db.internal.", "printer.lan", "app.corp", "10.0.0.5.nip.io", "models.203.0.113.9.sslip.io", "localtest.me", "x.lvh.me"]) assert.equal(checkBaseUrl(`https://${host}/v1`).ok, false, host);
});

test("a saved connection on a wildcard DNS name keeps working only while it spells out one public address", () => {
  for (const host of ["models.203.0.113.9.sslip.io", "llm-203-0-113-9.nip.io", "api.example.com."]) assert.equal(checkBaseUrl(`https://${host}/v1`, true).ok, true, host);
  for (const host of ["10.0.0.5.nip.io", "app.192-168-1-4.sslip.io", "8.8.8.8.127.0.0.1.nip.io", "7f000001.nip.io", "010.0.0.5.nip.io", "localtest.me", "box.traefik.me"]) assert.equal(checkBaseUrl(`https://${host}/v1`, true).ok, false, host);
});

test("an experiment's old model is named before and after the switch-off", () => {
  assert.match(switchedOffNotice("gpt-4o-2024-08-06", Date.UTC(2026, 11, 23)) ?? "", /switches off gpt-4o-2024-08-06 on January 14, 2027.*gpt-6-luna/);
  assert.match(switchedOffNotice("openai/gpt-4.1-2025-04-14", Date.UTC(2027, 0, 15)) ?? "", /switched off.*openai\/gpt-6-luna/);
  assert.equal(switchedOffNotice("gpt-6-luna"), null);
});
