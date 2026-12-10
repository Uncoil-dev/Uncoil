import assert from "node:assert/strict";
import test from "node:test";
import { compareRules, diffPrompts, diffStats, findRules } from "./prompt-diff.ts";

const rebuild = (parts: ReturnType<typeof diffPrompts>, side: "before" | "after") =>
  parts.filter((p) => p.kind === "same" || p.kind === (side === "before" ? "removed" : "added")).map((p) => p.text).join("");

test("word diff marks only the changed words and rebuilds both prompts exactly", () => {
  const before = "You are a support agent. Answer in two sentences.\nNever share refund codes.";
  const after = "You are a friendly support agent. Answer in three sentences.\nNever share refund codes.";
  const parts = diffPrompts(before, after);
  assert.equal(rebuild(parts, "before"), before);
  assert.equal(rebuild(parts, "after"), after);
  assert.deepEqual(parts.filter((p) => p.kind === "removed").map((p) => p.text.trim()), ["two"]);
  assert.deepEqual(parts.filter((p) => p.kind !== "same").map((p) => p.text.trim()).filter(Boolean).sort(), ["friendly", "three", "two"]);
  assert.deepEqual(diffStats(parts), { added: 2, removed: 1 });
});

test("identical and empty prompts give no changes", () => {
  assert.deepEqual(diffPrompts("same text", "same text"), [{ kind: "same", text: "same text" }]);
  assert.deepEqual(diffPrompts("", ""), []);
  assert.deepEqual(diffPrompts("", "new"), [{ kind: "added", text: "new" }]);
});

test("a full rewrite of a long prompt still rebuilds both sides", () => {
  const before = Array.from({ length: 3000 }, (_, i) => `old${i}`).join(" ");
  const after = Array.from({ length: 3000 }, (_, i) => `new${i}`).join(" ");
  const parts = diffPrompts(before, after);
  assert.equal(rebuild(parts, "before"), before);
  assert.equal(rebuild(parts, "after"), after);
});

test("finds instruction sentences, including bullets and several per line", () => {
  const rules = findRules("You help customers.\n- Always greet the user by name. Keep it short.\n2. Do not promise refunds.\nUse JSON only.");
  assert.deepEqual(rules, ["Always greet the user by name.", "Do not promise refunds.", "Use JSON only."]);
});

test("rules are reported as removed, reworded or added", () => {
  const before = "Never share internal discount codes.\nAlways ask for the order number before checking status.\nDon't mention competitors.";
  const after = "Always ask the customer for their order number before checking status.\nDon't mention competitors.\nYou must reply in the customer's language.";
  assert.deepEqual(compareRules(before, after), [
    { kind: "removed", before: "Never share internal discount codes." },
    { kind: "reworded", before: "Always ask for the order number before checking status.", after: "Always ask the customer for their order number before checking status." },
    { kind: "added", after: "You must reply in the customer's language." },
  ]);
});

test("changing only spacing or case keeps a rule unchanged", () => {
  assert.deepEqual(compareRules("Never  guess prices.", "never guess prices"), []);
});

test("a dropped line stays whole and an edited line shows only the changed word", () => {
  const before = "Rules:\n- Do not promise a refund.\n- Keep answers under 120 words.\n";
  const after = "Rules:\n- You must reply in the customer's language.\n- Keep answers under 80 words.\n";
  const changes = diffPrompts(before, after).filter((p) => p.kind !== "same");
  assert.deepEqual(changes, [
    { kind: "removed", text: "- Do not promise a refund.\n" },
    { kind: "added", text: "- You must reply in the customer's language.\n" },
    { kind: "removed", text: "120" },
    { kind: "added", text: "80" },
  ]);
});
