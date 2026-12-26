import { describe, expect, it } from "vitest";
import type { AskSpan } from "./ask-ai.ts";
import { earlierEvidence, givesNoReason, readRunCause, runCausePrompt, valueOrigins } from "./run-cause.ts";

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
    ["a cause that says it only seems so", { cause: "The total seems to be wrong." }],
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

it("leaves out a step that was still running when the failed step started", () => {
  const slow: AskSpan = { spanId: "slow", parentSpanId: "root", spanType: "tool", toolName: "slow_inventory", createdAt: at(1), latencyMs: 60_000, input: '{"sku":"chair"}', output: '{"stock":0,"note":"sold out"}' };
  const run = [spans[0]!, slow, spans[2]!];
  expect(earlierEvidence(run, "refund")).toEqual([]);
  expect(readRunCause(reply({ quote: '"note":"sold out"' }), run, "refund")).toEqual({ stepId: null });
  expect(runCausePrompt(run, "refund")).not.toContain("sold out");
  expect(earlierEvidence([spans[0]!, { ...slow, latencyMs: 1000 }, spans[2]!], "refund")).toHaveLength(1);
});

it("can blame a model call that contains the failed tool call, once it had answered", () => {
  const model: AskSpan = { spanId: "model", parentSpanId: "root", spanType: "llm_call", modelId: "gpt", createdAt: at(1), latencyMs: 900, input: "Book 21 December 2026", output: '{"tool":"book","date":"2025-12-21"}' };
  const book: AskSpan = { spanId: "book", parentSpanId: "model", spanType: "tool", toolName: "book", createdAt: at(2), input: '{"date":"2025-12-21"}', errorType: "ValidationError", errorMessage: "date is in the past" };
  const answer = reply({ step: "s2", quote: '"date":"2025-12-21"', cause: "The model wrote 2025 where the request said 2026." });
  expect(runCausePrompt([spans[0]!, model, book], "book")).toContain("2025-12-21: first in s2 output");
  expect(readRunCause(answer, [spans[0]!, model, book], "book")).toMatchObject({ stepId: "model" });
  for (const latencyMs of [5000, undefined]) {
    const running = [spans[0]!, { ...model, latencyMs }, book];
    expect(runCausePrompt(running, "book")).not.toContain('"tool":"book"');
    expect(readRunCause(answer, running, "book")).toEqual({ stepId: null });
  }
});

it("does not show what the surrounding agent answered after the failure", () => {
  const run = [{ ...spans[0]!, latencyMs: 9000, output: "Sorry, the refund failed" }, ...spans.slice(1)];
  expect(runCausePrompt(run, "refund")).toContain("Refund order A-1001");
  expect(runCausePrompt(run, "refund")).not.toContain("Sorry");
});

it.each(["<masked:card>", "<redacted>", "[removed]", "[filtered]", "[content not recorded]", "XXXXXXXX", "••••••••"])("takes no hidden value as evidence: %s", (mask) => {
  const run = spans.map((span) => (span.spanId === "lookup" ? { ...span, output: JSON.stringify({ card: mask }) } : span));
  for (const quote of [mask, `{"card":"${mask}"}`]) expect(readRunCause(reply({ quote }), run, "refund")).toEqual({ stepId: null });
});

it("shows an empty result to the model and takes it as evidence for the step that returned it", () => {
  const run = spans.map((span) => (span.spanId === "lookup" ? { ...span, output: "[]" } : span));
  expect(runCausePrompt(run, "refund")).toContain("output: [] (empty result)");
  const cause = "lookup_order found no order, so the amount was made up.";
  for (const quote of ["[]", "[] (empty result)", "output: []"]) expect(readRunCause(reply({ quote, cause }), run, "refund")).toMatchObject({ stepId: "lookup", cause });
  expect(runCausePrompt(run, "refund")).toContain("copy that result as the quote");
  expect(runCausePrompt(spans, "refund")).not.toContain("copy that result as the quote");
  // Saying that something was empty is not enough: the quote has to be the empty result.
  for (const quote of ['"order":null', "xyz", '{"event":"start"}']) expect(readRunCause(reply({ quote, cause: "issue_refund failed to find the order." }), run, "refund")).toEqual({ stepId: null });
  expect(readRunCause(reply({ quote: "{}", cause: "The total is in cents." }), run, "refund")).toEqual({ stepId: null });
  expect(readRunCause(reply({ quote: "[]", cause }), spans, "refund")).toEqual({ stepId: null });
  expect(earlierEvidence(run.map((span) => ({ ...span, input: "" })), "refund")).toHaveLength(1);
});

it("knows an error that gives no reason from one that does", () => {
  for (const errorMessage of ["Something went wrong", "update failed", "tool returned an error", "Error: failed", "An unexpected error occurred. Please try again later.", ""]) expect(givesNoReason({ errorType: "Error", errorMessage })).toBe(true);
  for (const errorMessage of ["order rejected: no stock", "date is in the past", "failed to parse date 2024-13-01", "amount must be positive", "policy not found"]) expect(givesNoReason({ errorType: "Error", errorMessage })).toBe(false);
  expect(givesNoReason({ errorType: "KeyError", errorMessage: "" })).toBe(false);
});

it("does not blame a hidden value next to a readable quote", () => {
  expect(readRunCause(reply({ cause: "lookup_order returned a masked card number." }), spans, "refund")).toEqual({ stepId: null });
});

it("needs a step with readable contents, not only a note that they were not recorded", () => {
  const run = spans.map((span) => ({ ...span, input: "[content not recorded]", output: "[content not recorded]" }));
  expect(earlierEvidence(run, "refund")).toEqual([]);
});

it("keeps paths and addresses that look like a prompt label", () => {
  const cause = (text: string, run = spans) => readRunCause(reply({ cause: text }), run, "refund");
  expect(cause("It saved s2/report-50 to s2://reports.")).toMatchObject({ cause: "It saved s2/report-50 to s2://reports." });
  expect(cause("The total came from s2.")).toMatchObject({ cause: "The total came from lookup_order." });
  const bucket = spans.map((span) => (span.spanId === "lookup" ? { ...span, input: "read from the s2 bucket" } : span));
  expect(cause("The s2 bucket held cents, read in step s2 by step s2.", bucket)).toMatchObject({ cause: "The s2 bucket held cents, read by lookup_order." });
});

describe("a long run", () => {
  const long = (count: number, output: string): AskSpan[] => {
    const start = Date.parse(at(0));
    const filler = Array.from({ length: count }, (_, index) => ({ spanId: `f${index}`, spanType: "tool", toolName: `read_${index}`, createdAt: new Date(start + index).toISOString(), input: `{"account":"acct_${index}"}`, output }));
    return [...filler, { spanId: "post", spanType: "tool", toolName: "post_total", createdAt: new Date(start + count).toISOString(), input: '{"account":"acct_3"}', errorType: "ValidationError", errorMessage: "total is not a number" }];
  };

  it("keeps the steps nearest the failure and the one that first held its value", () => {
    const prompt = runCausePrompt(long(100, "{}"), "post");
    expect(prompt).toContain("acct_3: first in s4 input");
    for (const name of ['s4 tool "read_3"', 's100 tool "read_99"', 's101 tool "post_total"']) expect(prompt).toContain(name);
    expect(prompt).not.toContain('"read_10"');
  });

  it("has a size limit however much each step recorded", () => {
    const prompt = runCausePrompt(long(120, "lorem ipsum ".repeat(200)), "post");
    expect(prompt.length).toBeLessThan(26_000);
    expect(prompt).toContain('s120 tool "read_119"');
    expect(prompt).toContain('s4 tool "read_3"');
  });
});

it("finds no evidence when no earlier step recorded its contents", () => {
  const hidden = spans.map((span) => ({ ...span, input: "", output: "" }));
  expect(earlierEvidence(hidden, "refund")).toEqual([]);
});

it("traces a value the failed step was given back to the step that first recorded it", () => {
  expect(valueOrigins(spans, "refund")).toEqual([{ value: "4200", label: "s2", side: "output" }]);
  const longer = spans.map((span) => (span.spanId === "lookup" ? { ...span, output: '{"total":42001}' } : span));
  expect(valueOrigins(longer, "refund")).toEqual([]);
});
