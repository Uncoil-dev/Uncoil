import assert from "node:assert/strict";
import test from "node:test";
import { suggestGroupFix } from "./error-group-fix.ts";

test("suggestGroupFix names a cause and fix for the common agent failures", () => {
  const cases: Array<[Parameters<typeof suggestGroupFix>[0], RegExp]> = [
    [{ errorType: "RateLimitError", message: "429 Too Many Requests: rate limit reached for gpt-x" }, /backoff/],
    [{ errorType: "BadRequestError", message: "This model's maximum context length is 128000 tokens" }, /Trim or summarise/],
    [{ tool: "issue_refund", errorType: "ToolTimeout", message: "issue_refund timed out after 8000ms" }, /Retry issue_refund once/],
    [{ tool: "search_kb", errorType: "ConnectionError", message: "could not reach the knowledge index (connection reset by peer)" }, /Retry search_kb on connection errors/],
    [{ tool: "lookup_order", errorType: "ValidationError", message: "order_id '?' was not found for customer ?" }, /plain "not found" result from lookup_order/],
    [{ errorType: "AuthenticationError", message: "401 invalid api key" }, /API key/],
    [{ errorType: "SyntaxError", message: "Unexpected token } in JSON at position ?" }, /structured output/],
    [{ errorType: "RateLimitError", message: "429 You exceeded your current quota" }, /Top up/],
  ];
  for (const [group, fix] of cases) assert.match(suggestGroupFix(group)?.fix ?? "", fix, JSON.stringify(group));
});

test("suggestGroupFix returns null when no rule fits or nothing was recorded", () => {
  assert.equal(suggestGroupFix({ tool: "charge_card", errorType: "CardDeclined", message: "card declined" }), null);
  assert.equal(suggestGroupFix({}), null);
});

test("suggestGroupFix reads the raw sample when the grouped message hides the cause", () => {
  assert.match(suggestGroupFix({ errorType: "Error", message: "request failed", sample: "upstream returned 503 Service Unavailable" })?.cause ?? "", /outage/);
});

test("suggestGroupFix names the matching rule so feedback can follow it", () => {
  assert.equal(suggestGroupFix({ message: "429 rate limit exceeded" })?.rule, "rate-limit");
});
