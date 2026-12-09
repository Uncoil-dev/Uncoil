import assert from "node:assert/strict";
import test from "node:test";
import { plainWordsPrompt, readPlainWords } from "./plain-words-filter.ts";

const NOW = Date.UTC(2026, 11, 9, 15, 30);

test("keeps valid filters and drops unknown fields or unparseable numbers", () => {
  const result = readPlainWords('{"query":"status:error user:bob colour:red latency:>fast -env:dev timeout","when":null}', NOW);
  assert.equal(result?.query, "status:error user:bob -env:dev timeout");
});

test("yesterday becomes that calendar day in the browser's time zone", () => {
  // Oslo is UTC+1: getTimezoneOffset() is -60.
  const result = readPlainWords('{"query":"status:error","when":"yesterday"}', NOW, -60);
  assert.equal(result?.from, Date.UTC(2026, 11, 7, 23));
  assert.equal(result?.to, Date.UTC(2026, 11, 8, 23));
});

test("today ends now, a preset becomes a range, an unknown window is ignored", () => {
  assert.equal(readPlainWords('{"query":"","when":"today"}', NOW, 0)?.to, NOW);
  assert.equal(readPlainWords('{"query":"status:error","when":"7d"}', NOW)?.range, "7d");
  assert.equal(readPlainWords('{"query":"status:error","when":"last tuesday"}', NOW)?.range, undefined);
});

test("rejects answers that are not usable JSON or that filter nothing", () => {
  assert.equal(readPlainWords("sorry, I cannot help", NOW), null);
  assert.equal(readPlainWords('{"query":"colour:red","when":null}', NOW), null);
});

test("accepts JSON wrapped in a code fence", () => {
  assert.equal(readPlainWords('```json\n{"query":"model:gpt-5","when":null}\n```', NOW)?.query, "model:gpt-5");
});

test("the prompt lists every search field", () => {
  for (const field of ["user:", "status:", "latency:", "model:"]) assert.ok(plainWordsPrompt().includes(field));
});

test("only a sentence without filter tokens offers the conversion", async () => {
  const { looksLikeSentence } = await import("./plain-words-filter.ts");
  assert.equal(looksLikeSentence("failed runs from user bob yesterday"), true);
  assert.equal(looksLikeSentence("timeout error"), false);
  assert.equal(looksLikeSentence("failed runs status:error"), false);
});
