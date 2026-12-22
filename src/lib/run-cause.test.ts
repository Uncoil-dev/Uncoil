import { describe, expect, it } from "vitest";
import type { AskSpan } from "./ask-ai.ts";
import { earlierEvidence, readRunCause, runCausePrompt, valueOrigins } from "./run-cause.ts";

const at = (second: number) => `2026-12-21T10:00:0${second}.000Z`;
const spans: AskSpan[] = [
  { spanId: "root", spanType: "agent", toolName: "refund_agent", createdAt: at(0), input: "Refund order A-1001" },
  { spanId: "lookup", parentSpanId: "root", spanType: "tool", toolName: "lookup_order", createdAt: at(1), input: '{"order_id":"A-1001"}', output: '{"order_id":"A-1001","total":4200,"card":"[REDACTED]"}' },
  { spanId: "refund", parentSpanId: "root", spanType: "tool", toolName: "issue_refund", createdAt: at(2), input: '{"amount_usd":4200}', errorType: "ValueError", errorMessage: "refund of $4200.00 is more than the $42.00 paid" },
  { spanId: "after", parentSpanId: "root", spanType: "llm", modelId: "m", createdAt: at(3), output: "The refund did not go through" },
];
const reply = (over: object) => Object.entries({ "bad value": "4200", step: "s2", quote: '"total":4200', cause: "lookup_order returned the total in cents.", ...over }).map(([key, value]) => `${key}: ${value}`).join("\n");

describe("readRunCause", () => {
  it("keeps a cause whose quote is in the earlier step it names", () => {
    expect(readRunCause(reply({}), spans, "refund")).toEqual({ stepId: "lookup", stepName: "lookup_order", quote: '"total":4200', cause: "lookup_order returned the total in cents." });
  });

  it("accepts a real quote wrapped in brackets or ending in dots", () => {
    expect(readRunCause(reply({ quote: '{"total": 4200}' }), spans, "refund")).toMatchObject({ stepId: "lookup" });
    expect(readRunCause(reply({ quote: '{"order_id":"A-1001","tot...' }), spans, "refund")).toMatchObject({ stepId: "lookup" });
    expect(readRunCause(reply({ quote: '{"total": 42}' }), spans, "refund")).toEqual({ stepId: null });
  });

  it.each([
    ["a quote the step never recorded", { quote: "total_cents: 4200" }],
    ["a step that does not exist", { step: "s9" }],
    ["the failed step itself", { step: "s3", quote: "amount_usd" }],
    ["a step that ran after the failure", { step: "s4", quote: "did not go through" }],
    ["a quote too short to prove anything", { quote: "42" }],
    ["a redacted value as the quote", { quote: "[REDACTED]" }],
    ["the request held by the agent the failed step runs in", { step: "s1", quote: "Refund order A-1001" }],
    ["a cause that is only a guess", { cause: "The total might have been wrong." }],
    ["no cause text", { cause: "" }],
    ["no step", { step: "none" }],
  ])("answers not enough evidence for %s", (_, over) => {
    expect(readRunCause(reply(over), spans, "refund")).toEqual({ stepId: null });
  });

  it("returns null for a reply that names no step, so it is never stored as an answer", () => {
    expect(readRunCause("The total looks wrong.", spans, "refund")).toBeNull();
  });
});

it("shows step names in the cause, not the labels used in the prompt", () => {
  const found = readRunCause(reply({ cause: "The model in step s1 used the total from s2." }), spans, "refund");
  expect(found).toMatchObject({ cause: "The model used the total from lookup_order." });
});

it("shows the model nothing that happened after the failure", () => {
  const prompt = runCausePrompt(spans, "refund");
  expect(prompt).toContain('The FAILED step is s3 "issue_refund"');
  expect(prompt).not.toContain("did not go through");
});

it("finds no evidence when no earlier step recorded its contents", () => {
  const hidden = spans.map((span) => ({ ...span, input: "", output: "" }));
  expect(earlierEvidence(hidden, "refund")).toEqual([]);
});

it("traces a value the failed step was given back to the step that first recorded it", () => {
  expect(valueOrigins(spans, "refund")).toEqual(["4200: first in s2 output"]);
  const longer = spans.map((span) => (span.spanId === "lookup" ? { ...span, output: '{"total":42001}' } : span));
  expect(valueOrigins(longer, "refund")).toEqual([]);
});
