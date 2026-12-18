import assert from "node:assert/strict";
import test from "node:test";
import { suggestGroupFix } from "./error-group-fix.ts";

test("suggestGroupFix names a cause and fix for the common agent failures", () => {
  const cases: Array<[Parameters<typeof suggestGroupFix>[0], RegExp]> = [
    [{ errorType: "RateLimitError", message: "429 Too Many Requests: rate limit reached for gpt-x" }, /backoff/],
    [{ errorType: "BadRequestError", message: "This model's maximum context length is 128000 tokens" }, /Trim or summarise/],
    [{ tool: "issue_refund", errorType: "ToolTimeout", message: "issue_refund timed out after 8000ms" }, /original request status/],
    [{ tool: "search_kb", errorType: "ConnectionError", message: "could not reach the knowledge index (connection reset by peer)" }, /endpoint and service health/],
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
  assert.match(suggestGroupFix({ errorType: "Error", message: "request failed", sample: "upstream returned 503 Service Unavailable" })?.cause ?? "", /server error/);
});

test("suggestGroupFix explains shell steps from coding agents in their own terms", () => {
  const step = (message: string) => suggestGroupFix({ tool: "Bash", errorType: "tool_error", message });
  const missing = step("ls exited with code 2: ls: cannot access '~/repo/src/app': No such file or directory");
  assert.match(missing?.cause ?? "", /ls looked for '~\/repo\/src\/app'/);
  assert.match(missing?.fix ?? "", /CLAUDE\.md/);
  assert.match(step('npm exited with code 1: npm ERR! Missing script: "lint"')?.cause ?? "", /no "lint" script/);
  assert.match(step("pnpm exited with code 127: bash: pnpm: command not found")?.cause ?? "", /pnpm isn't installed/);
  assert.match(step("npx exited with code 2: src/a.ts(3,1): error TS2304: Cannot find name 'x'.")?.cause ?? "", /TypeScript check/);
  assert.match(step("git exited with code 1: ! [rejected] main -> main (fetch first)")?.fix ?? "", /Pull/);
  assert.match(step("git was not allowed to run")?.fix ?? "", /settings\.json/);
  assert.match(step("ls exited with code 2")?.cause ?? "", /ls stopped with exit code 2/);
});

test("uncertain tool outcomes require verification before any repeat", () => {
  for (const message of ["timeout", "ECONNRESET", "503 Service Unavailable", "429 Too Many Requests"]) {
    for (const tool of ["refund", "send_email", "custom_action"]) {
      const fix = suggestGroupFix({ tool, message })?.fix ?? "";
      assert.match(fix, /idempotency key/i);
      assert.doesNotMatch(fix, /^Retry /);
    }
  }
});

test("ISO mismatches lead to a contract test without echoing the payload", () => {
  const fix = suggestGroupFix({ tool: "lookup_rate", message: "Expected ISO code NO, got Norway" });
  assert.match(fix?.fix ?? "", /ISO code/);
  assert.match(fix?.fix ?? "", /test/);
  assert.doesNotMatch(fix?.fix ?? "", /Norway/);
});

test("timeouts on billing operations take precedence over billing words and run completion", () => {
  for (const recoveredTraces of [0, 1]) {
    const advice = suggestGroupFix({ tool: "refund", message: "Billing API timed out", traces: 1, recoveredTraces });
    assert.match(advice?.fix ?? "", /original request status/);
    assert.doesNotMatch(advice?.fix ?? "", /top up/i);
  }
});

test("ambiguous network failures with quota text require checking the write outcome", () => {
  for (const message of ["fetch failed: insufficient quota", "network request failed after 429", "request aborted: billing service timeout"]) {
    const fix = suggestGroupFix({ tool: "issue_refund", message })?.fix ?? "";
    assert.match(fix, /original request status/);
    assert.doesNotMatch(fix, /top up/i);
  }
});

test("other connection failures and HTTP 408 get the write warning", () => {
  for (const message of ["ECONNABORTED", "write EPIPE", "getaddrinfo EAI_AGAIN api.example.com", "Connection lost", "stream terminated", "408 Request Timeout", "HTTP 408"]) {
    assert.match(suggestGroupFix({ tool: "charge_card", message })?.fix ?? "", /original request status/, message);
  }
});

test("a declined payment on a tool step is not blamed on the model provider", () => {
  const advice = suggestGroupFix({ tool: "charge_card", errorType: "PaymentError", message: "402 payment required: card declined" });
  assert.doesNotMatch(`${advice?.cause} ${advice?.fix}`, /model provider|top up/i);
  assert.match(advice?.fix ?? "", /original request status/);
  assert.match(suggestGroupFix({ tool: "gpt-4o-mini", errorType: "APIError", message: "402 insufficient credits" })?.fix ?? "", /Top up/);
  assert.doesNotMatch(suggestGroupFix({ tool: "command_runner", message: "402 payment required" })?.fix ?? "", /Top up/);
  for (const tool of ["stripe/charge", "github/create_issue", "text-search", "command-runner", "o365_send", "o2_client", "claude_code_run"]) {
    assert.doesNotMatch(suggestGroupFix({ tool, message: "402 payment required" })?.fix ?? "", /Top up/, tool);
  }
  for (const tool of ["", "gpt-4o", "o3-mini", "o1", "claude-sonnet-4-5", "gemini-2.5-pro", "command-r-plus", "openai/gpt-4o-mini"]) {
    assert.match(suggestGroupFix({ tool, message: "402 insufficient credits" })?.fix ?? "", /Top up/, tool);
  }
});

test("a 408 inside other text is not read as a timeout", () => {
  assert.doesNotMatch(suggestGroupFix({ tool: "get_order", message: "order 408 not found" })?.cause ?? "", /time limit/);
});

test("a token count of 500 is not read as a server error", () => {
  const advice = suggestGroupFix({ errorType: "RateLimitError", message: "insufficient_quota: request for 500 tokens exceeds your current quota" });
  assert.match(advice?.cause ?? "", /quota/);
});

test("rule advice for a lookup-named payment tool never says to repeat the call", () => {
  for (const tool of ["get_or_create_payment", "check_and_charge", "get_order"]) {
    for (const message of ["Connection reset", "request timed out", "503 Service Unavailable"]) {
      const fix = suggestGroupFix({ tool, errorType: "tool_error", message })!;
      assert.match(fix.fix, /original request status first/, `${tool} ${message}`);
      assert.doesNotMatch(fix.fix, /^Retry /, `${tool} ${message}`);
    }
  }
});
