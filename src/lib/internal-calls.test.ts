import { expect, test } from "vitest";
import { isInternalCall, userInput } from "./internal-calls";
import { INTERNAL_CALL } from "./trace-list-sql";

test("title and summary prompts and flagged steps are internal; real questions are not", () => {
  expect(isInternalCall({ input: '[{"role":"user","content":"Generate a short title for this conversation"}]' })).toBe(true);
  expect(isInternalCall({ input: "Summarize the chat in a few words" })).toBe(true);
  expect(isInternalCall({ input: "hello", metadata: '{"internal":true}' })).toBe(true);
  expect(isInternalCall({ input: "Suggest a name for my startup", metadata: "not json" })).toBe(false);
  expect(isInternalCall({ input: "Why did my refund fail?" })).toBe(false);
});

test("the run input skips a side call that ran first", () => {
  const spans = [
    { parentSpanId: "r", input: "Generate a short title for this chat" },
    { parentSpanId: "r", input: "Where is my order?" },
  ];
  expect(userInput(spans)).toBe("Where is my order?");
  expect(userInput([{ parentSpanId: "", input: "root question" }, ...spans])).toBe("root question");
  expect(userInput([spans[0]!])).toBe("Generate a short title for this chat");
});

test("the list query uses the same pattern, escaped for SQL", () => {
  expect(INTERNAL_CALL).toContain("JSONExtractBool(metadata, 'internal')");
  expect(INTERNAL_CALL).toContain("\\\\b");
});
