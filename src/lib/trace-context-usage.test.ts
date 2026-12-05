import { expect, test } from "vitest";
import { contextUsage, contextWindowFor, formatContextUsage } from "./trace-context-usage";

test("dated snapshots resolve to the longest matching model and unknown models give no usage", () => {
  expect(contextWindowFor("gpt-5-mini-2025-08-07")).toBe(272000);
  expect(contextWindowFor("openai/gpt-4.1")).toBe(1047576);
  expect(contextWindowFor("my-finetune")).toBeNull();
  const usage = contextUsage("gpt-5-mini", 136000);
  expect(usage?.percent).toBe(50);
  expect(formatContextUsage(usage!)).toBe("50% of 272,000");
  expect(contextUsage("gpt-5-mini", 0)).toBeNull();
  expect(contextUsage("my-finetune", 5000)).toBeNull();
});
