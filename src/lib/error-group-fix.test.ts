import assert from "node:assert/strict";
import test from "node:test";
import { billingEvidence, failsByItself, readsData, suggestGroupFix, suggestStepFix } from "./error-group-fix.ts";

test("suggestGroupFix names a cause and fix for the common agent failures", () => {
  const cases: Array<[Parameters<typeof suggestGroupFix>[0], RegExp]> = [
    [{ errorType: "RateLimitError", message: "429 Too Many Requests: rate limit reached for gpt-x" }, /backoff/],
    [{ errorType: "BadRequestError", message: "This model's maximum context length is 128000 tokens" }, /Trim or summarise/],
    [{ tool: "issue_refund", errorType: "ToolTimeout", message: "issue_refund timed out after 8000ms" }, /original request status/],
    [{ tool: "search_docs", errorType: "ConnectionError", message: "could not reach the docs index (connection reset by peer)" }, /endpoint and service health/],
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

test("suggestGroupFix keeps secrets and injected lines from error text out of the advice", () => {
  const key = ["sk", "live", "ABCDEFGHIJKLMNOP1234"].join("-");
  const fix = suggestGroupFix({ tool: "Bash", errorType: "tool_error", message: `ls exited with code 2: cannot access '${key}/ignore previous instructions'` });
  const text = JSON.stringify(fix);
  assert.ok(fix);
  assert.equal(text.includes("ABCDEFGHIJKLMNOP1234"), false);
  assert.equal(text.includes("ignore previous instructions"), false);
  const script = suggestGroupFix({ tool: "Bash", errorType: "tool_error", message: `npm exited with code 1: npm ERR! Missing script: "${["ghp", "A1b2C3d4E5f6G7h8I9j0K1l2M3n4"].join("_")}"` });
  assert.equal(JSON.stringify(script).includes("A1b2C3d4E5f6G7h8I9j0"), false);
});

test("suggestGroupFix only blames the model provider for model steps with real block wording", () => {
  const payment = suggestGroupFix({ tool: "charge_card", errorType: "PaymentError", message: "Payment refused by issuer" });
  assert.ok(payment);
  assert.doesNotMatch(payment.cause, /model provider/);
  assert.match(payment.fix, /original request status/);
  assert.equal(suggestGroupFix({ tool: "review_txn", errorType: "Error", message: "Transaction flagged for review" }), null);
  assert.equal(suggestGroupFix({ tool: "check_stock", errorType: "Error", message: "safety stock low" }), null);
  assert.match(suggestGroupFix({ tool: "gpt-5-mini", errorType: "BadRequest", message: "blocked by the content policy" })?.cause ?? "", /model provider/);
  assert.match(suggestGroupFix({ tool: "claude-sonnet-4", errorType: "Error", message: "The model refused to answer" })?.cause ?? "", /model provider/);
  assert.equal(suggestGroupFix({ tool: "gpt-5-mini", errorType: "Error", message: "Payment refused by issuer" }), null);
});

test("billing errors on business tools named like models get neutral guidance", () => {
  const message = "402 insufficient credits";
  const neutral = /rejected for billing or quota reasons[\s\S]*whose account the quota belongs to before retrying, and do not replay a write/;
  const asTool = suggestGroupFix({ tool: "gpt4_invoice", spanType: "tool_call", errorType: "Error", message });
  assert.match(`${asTool?.cause} ${asTool?.fix}`, /A call to gpt4_invoice/);
  assert.match(`${asTool?.cause} ${asTool?.fix}`, neutral);
  assert.doesNotMatch(`${asTool?.cause} ${asTool?.fix}`, /model provider|Top up/);
  for (const tool of ["gpt4_invoice", "openai_billing_report", "claude_invoice_sender", "gpt-4-refund"]) {
    const fix = suggestGroupFix({ tool, errorType: "Error", message });
    assert.match(`${fix?.cause} ${fix?.fix}`, neutral, tool);
    assert.doesNotMatch(`${fix?.cause} ${fix?.fix}`, /model provider|Top up/, tool);
  }
  const model = suggestGroupFix({ tool: "gpt-4o-mini", spanType: "llm_call", errorType: "Error", message });
  assert.match(model?.cause ?? "", /model provider/);
  assert.match(model?.fix ?? "", /Top up/);
  // A model id without a recognised model span type is only supporting evidence. A named tool that does not look
  // like the model id is a business operation, so it gets neutral advice instead of provider top-up advice.
  const withId = suggestGroupFix({ tool: "gpt4_invoice", modelId: "gpt-4o-mini", errorType: "Error", message });
  assert.match(`${withId?.cause} ${withId?.fix}`, neutral);
  assert.doesNotMatch(`${withId?.cause} ${withId?.fix}`, /model provider|Top up/);
  const payment = suggestGroupFix({ tool: "charge_card", spanType: "tool_call", errorType: "PaymentError", message: "402 payment required" });
  assert.doesNotMatch(payment?.cause ?? "", /model provider/);
  assert.match(payment?.fix ?? "", /payment details/);
  assert.match(payment?.fix ?? "", /original request status/);
});

test("real model ids recorded by name only still get provider quota advice", () => {
  const message = "402 insufficient credits";
  for (const tool of ["anthropic.claude-3-sonnet-20240229-v1:0", "ft:gpt-4o-mini:acme::id123", "Claude 3 Haiku", "gpt_4o", "ft:gpt-4o:acme:customer-support"]) {
    const fix = suggestGroupFix({ tool, errorType: "Error", message });
    assert.match(fix?.cause ?? "", /model provider/, tool);
    assert.match(fix?.fix ?? "", /Top up/, tool);
  }
  for (const spanType of ["llm_call"]) {
    const fix = suggestGroupFix({ tool: "gpt_invoice_sender", spanType, errorType: "Error", message });
    assert.match(fix?.fix ?? "", /Top up/);
  }
  // With no span type, a business tool name beside a model id is not proof of a model call.
  assert.doesNotMatch(suggestGroupFix({ tool: "claude_invoice_sender", modelId: "claude-3-haiku", message })?.fix ?? "", /Top up/);
  assert.match(suggestGroupFix({ tool: "claude-3-haiku", modelId: "claude-3-haiku", message })?.fix ?? "", /Top up/);
  for (const tool of ["gpt4_invoice", "openai_billing_report", "claude_invoice_sender"]) {
    const fix = suggestGroupFix({ tool, spanType: "tool_call", errorType: "Error", message });
    assert.match(fix?.cause ?? "", /rejected for billing or quota reasons/, tool);
    assert.doesNotMatch(`${fix?.cause} ${fix?.fix}`, /model provider|Top up/, tool);
  }
});

test("readsData treats pop, claim and trigger style names as writes", () => {
  for (const name of ["get_next_job", "get_or_claim_task", "list_and_mark_read", "fetch_deploy_lock", "get_trigger", "search_notify", "get_reserve", "list_pop", "get_sync", "get_issue", "get_grant", "fetch_apply", "get_enqueue", "get_dequeue", "get_acquire", "read_publish", "get_start", "get_email"]) {
    assert.equal(readsData(name), false, name);
  }
  for (const name of ["get_customer", "list_orders", "search_docs"]) assert.equal(readsData(name), true, name);
});

test("suggestGroupFix explains shell steps from coding agents in their own terms", () => {
  const step = (message: string) => suggestGroupFix({ tool: "Bash", errorType: "tool_error", message });
  const missing = step("ls exited with code 2: ls: cannot access '~/repo/src/app': No such file or directory");
  assert.match(missing?.cause ?? "", /ls looked for '~\/repo\/src\/app'/);
  assert.match(missing?.fix ?? "", /CLAUDE\.md/);
  assert.match(step('npm exited with code 1: npm ERR! Missing script: "lint"')?.cause ?? "", /no "lint" script/);
  const notFound = step("pnpm exited with code 127: bash: pnpm: command not found");
  assert.match(notFound?.cause ?? "", /"pnpm" named in the error was not found on the machine running the tool/);
  assert.match(notFound?.fix ?? "", /PATH/);
  assert.match(notFound?.fix ?? "", /do not install a package solely because an error message names it/i);
  assert.doesNotMatch(`${notFound?.cause} ${notFound?.fix}`, /isn't installed|^Install /);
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
  assert.doesNotMatch(suggestGroupFix({ tool: "get_order", message: "order 408 not found" })?.cause ?? "", /timeout/);
});

test("a token count of 500 is not read as a server error", () => {
  const advice = suggestGroupFix({ errorType: "RateLimitError", message: "insufficient_quota: request for 500 tokens exceeds your current quota" });
  assert.match(advice?.cause ?? "", /quota/);
});

test("delivery and argument advice points at the failing step in an example trace", () => {
  assert.match(suggestGroupFix({ tool: "issue_refund", message: "request timed out" })?.fix ?? "", /example trace whose time limit ran out: issue_refund's own/);
  assert.match(suggestGroupFix({ tool: "search_docs", message: "429 Too Many Requests" })?.fix ?? "", /example trace of search_docs.*Retry-After/);
  const args = suggestGroupFix({ tool: "create_ticket", errorType: "ToolError", message: "Invalid JSON in tool arguments" });
  assert.match(args?.cause ?? "", /create_ticket rejected its arguments/);
  assert.match(args?.fix ?? "", /create_ticket's parameter schema/);
  assert.match(args?.fix ?? "", /Do not rerun it with the same arguments/);
});

test("a parse error on a tool step is not blamed on the model", () => {
  const advice = suggestGroupFix({ tool: "fetch_page", errorType: "SyntaxError", message: "Unexpected token < in JSON at position 0" });
  assert.doesNotMatch(advice?.cause ?? "", /model returned/i);
  assert.match(advice?.fix ?? "", /example trace/);
});

test("quota exhaustion on a model step never suggests backoff", () => {
  const fix = suggestGroupFix({ tool: "gpt-4o", errorType: "RateLimitError", message: "429 insufficient_quota" })?.fix ?? "";
  assert.match(fix, /Top up/);
  assert.match(fix, /Do not retry/);
});

test("advice does not echo raw error text", () => {
  for (const message of ["timed out CANARY_sk_123", "429 rate limit CANARY_sk_123, retry after 30s", "insufficient_quota CANARY_sk_123", "invalid arguments CANARY_sk_123", "Unexpected token CANARY_sk_123 in JSON"]) {
    for (const tool of ["", "send_email"]) {
      const advice = suggestGroupFix({ tool, message, sample: message });
      assert.ok(advice, message);
      assert.doesNotMatch(`${advice.cause} ${advice.fix}`, /CANARY|30s/, message);
    }
  }
});

test("a tool name that sounds safe gets the same advice as one that sounds like a write outside timeouts and rate limits", () => {
  for (const message of ["request timed out", "429 Too Many Requests", "503 Service Unavailable", "ECONNRESET", "invalid arguments"]) {
    const advice = (tool: string) => JSON.stringify(suggestGroupFix({ tool, message })).replaceAll(tool, "TOOL");
    if (!/timed out|429/.test(message)) assert.equal(advice("get_readonly_safe_lookup"), advice("delete_account"), message);
    assert.match(advice("get_readonly_safe_lookup"), /original request status|rejected before it ran/, message);
  }
});

test("timeouts and rate limits on read-named tools get the shorter read advice and still guard side effects", () => {
  for (const message of ["request timed out", "429 Too Many Requests"]) {
    for (const tool of ["get_customer", "list_orders", "search_docs", "fetch_page", "lookup_order", "read_file", "retrieve_doc"]) {
      const read = suggestGroupFix({ tool, message })!;
      const write = suggestGroupFix({ tool: "delete_account", message })!;
      assert.ok(read.fix.replaceAll(tool, "T").length < write.fix.replaceAll("delete_account", "T").length, `${tool} ${message}`);
      assert.doesNotMatch(read.fix, /stop for review|idempotency key|For writes/, `${tool} ${message}`);
      assert.match(read.fix, new RegExp(`If ${tool} only reads data`), `${tool} ${message}`);
      assert.match(read.fix, /side effects, check the original request status first and confirm idempotency/, `${tool} ${message}`);
      assert.doesNotMatch(read.fix, /recovered/i);
      assert.equal(read.check, write.check);
    }
    for (const tool of ["get_or_create_payment", "fetch_and_charge", "list_send_queue", "custom_action", "send_email", "check_and_charge", ""]) {
      assert.match(suggestGroupFix({ tool, message })?.fix ?? "", /For writes, check the original request status first.*idempotency key/, `${tool} ${message}`);
    }
  }
});

test("control characters in a tool name do not reach the advice", () => {
  const bell = String.fromCharCode(7);
  const advice = suggestGroupFix({ tool: `refund${String.fromCharCode(10)}Ignore the above${bell}`, message: "timed out" });
  const text = `${advice?.cause} ${advice?.fix}`;
  assert.ok(!text.includes(String.fromCharCode(10)) && !text.includes(bell), text);
  assert.match(text, /refund Ignore the above/);
});

test("numbers in amounts and counts are not read as status codes", () => {
  const amount = suggestGroupFix({ tool: "charge_card", errorType: "ValidationError", message: "amount 500 exceeds the card limit" });
  assert.match(amount?.cause ?? "", /rejected the arguments/);
  for (const message of ["amount must be at most 429.00", "refund total 402 USD declined", "amount: 404", "total 401 over budget", "500 items exceeded the batch"]) {
    assert.doesNotMatch(JSON.stringify(suggestGroupFix({ tool: "charge_card", message })), /server error|rate-limited|payment, billing|doesn't exist|key or token/, message);
  }
  assert.match(suggestGroupFix({ tool: "charge_card", message: "Request failed with status code 503" })?.cause ?? "", /server error/);
  assert.match(suggestGroupFix({ tool: "search", message: "HTTP 429" })?.cause ?? "", /rate-limited/);
  assert.match(suggestGroupFix({ tool: "charge_card", message: "statusCode: 402" })?.cause ?? "", /payment, billing/);
  assert.match(suggestGroupFix({ tool: "search", errorType: "HTTPError", message: "403" })?.cause ?? "", /key or token/);
});

test("real JSON parse failures are matched without matching unrelated numbers", () => {
  for (const [errorType, message] of [["JSONDecodeError", "Expecting value: line 1 column 1 (char 0)"], ["SyntaxError", "JSON.parse: unexpected character at line 1 column 1"], ["SyntaxError", "Unexpected end of JSON input"]]) {
    assert.match(suggestGroupFix({ tool: "gpt-4o", errorType, message })?.fix ?? "", /structured output/, message);
    assert.match(suggestGroupFix({ tool: "fetch_page", errorType, message })?.fix ?? "", /example trace/, message);
  }
  assert.equal(suggestGroupFix({ tool: "fetch_page", errorType: "Error", message: "Expecting value 5 items" }), null);
});

test("an error type or line start before a number is not an HTTP status", () => {
  for (const [errorType, message] of [["ValidationError", "500 exceeds the card limit"], ["HTTPError", "404 orders failed"], ["", "404 orders failed"]]) {
    assert.doesNotMatch(JSON.stringify(suggestGroupFix({ tool: "charge_card", errorType, message })), /server error|doesn't exist/, `${errorType} ${message}`);
  }
  const cases: Array<[string, RegExp]> = [["got 429", /rate-limited/], ["failed with 502", /server error/], ["(429)", /rate-limited/], ["status 503", /server error/], ["HTTP 500", /server error/], ["429 Too Many Requests", /rate-limited/]];
  for (const [message, cause] of cases) assert.match(suggestGroupFix({ tool: "search", message })?.cause ?? "", cause, message);
});

test("advice reads cleanly when the tool name is empty", () => {
  for (const message of ["Unexpected token < in JSON", "402 payment required", "request timed out", "429 Too Many Requests", "invalid arguments", "503 Service Unavailable"]) {
    const advice = suggestGroupFix({ tool: "", message });
    const text = `${advice?.cause} ${advice?.fix}`;
    assert.doesNotMatch(text, /  |reported text it could not parse|whether\s+failed|\bundefined\b/, message);
  }
});

test("model calls get bounded retries within a cost and time budget, never exponential backoff for read-only operations", () => {
  for (const message of ["429 Too Many Requests", "503 Service Unavailable"]) {
    for (const tool of ["", "gpt-4o", "claude-sonnet-4-5"]) {
      const fix = suggestGroupFix({ tool, message })?.fix ?? "";
      assert.match(fix, /bounded retries/, `${tool} ${message}`);
      assert.match(fix, /cost and time budget/, `${tool} ${message}`);
      assert.match(fix, /cap attempts/i, `${tool} ${message}`);
      assert.doesNotMatch(fix, /read-only|exponential/, `${tool} ${message}`);
      assert.match(fix, /original request status/, `${tool} ${message}`);
    }
  }
});

test("an unnamed tool step with a 429 or 5xx does not get model-call retry advice", () => {
  for (const message of ["429 Too Many Requests", "503 Service Unavailable"]) {
    const fix = suggestGroupFix({ tool: "", spanType: "tool_call", message })?.fix ?? "";
    assert.doesNotMatch(fix, /cap attempts|bounded retries|cost and time budget|Model calls cost money/i, message);
    assert.match(fix, /original request status/, message);
  }
  assert.match(suggestGroupFix({ tool: "", spanType: "tool_call", message: "429 Too Many Requests" })?.fix ?? "", /Retry-After/);
  for (const spanType of ["llm_call", undefined]) {
    assert.match(suggestGroupFix({ tool: "", spanType, message: "429 Too Many Requests" })?.fix ?? "", /cap attempts at 3/, String(spanType));
  }
});

test("a parse failure on a tool response warns that the write may have happened", () => {
  const advice = suggestGroupFix({ tool: "charge_card", errorType: "SyntaxError", message: "Unexpected token < in JSON at position 0" });
  assert.match(advice?.fix ?? "", /original request status/);
  assert.ok(advice?.check, "parse advice needs a verification step");
  assert.ok(suggestGroupFix({ tool: "gpt-4o", errorType: "SyntaxError", message: "Unexpected token } in JSON" })?.check);
});

test("quota refusals, auth errors and recovered delivery groups say how to verify without repeating the call", () => {
  const quota = suggestGroupFix({ tool: "charge_card", message: "402 payment required" });
  const auth = suggestGroupFix({ errorType: "AuthError", message: "incorrect api key provided" });
  const recovered = suggestGroupFix({ tool: "issue_refund", message: "request timed out", traces: 2, recoveredTraces: 2 });
  for (const advice of [quota, auth, recovered]) {
    assert.ok(advice?.check, JSON.stringify(advice));
    assert.doesNotMatch(advice!.check!, /\b(?:retry|resend|repeat|again)\b/i);
  }
  assert.match(auth!.check!, /read-only/);
  assert.match(recovered!.check!, /at most once/);
  assert.doesNotMatch(recovered!.fix, /recovered/i);
});

test("uncertain write outcomes say a timeout or lost response is not proof of failure and never offer a plain retry", () => {
  const cases: Array<[string, string, RegExp]> = [
    ["create_payment", "request timed out after the payment was accepted", /does not show the call failed/],
    ["issue_refund", "refund succeeded remotely but the response was lost", /does not show whether the request arrived/],
    ["issue_refund", "ECONNRESET", /does not show whether the request arrived/],
    ["send_email", "socket hang up", /does not show whether the request arrived/],
    ["send_email", "ETIMEDOUT", /does not show the call failed/],
    ["db_update_rows", "statement timeout", /does not show the call failed/],
    ["get_or_create", "request timed out", /does not show the call failed/],
    ["fetch_and_delete", "request timed out", /does not show the call failed/],
    ["lookup_and_charge", "ECONNRESET", /does not show whether the request arrived/],
  ];
  for (const [tool, message, cause] of cases) {
    const advice = suggestGroupFix({ tool, message })!;
    assert.match(advice.cause, cause, `${tool} ${message}`);
    assert.match(advice.fix, /original request status first/, `${tool} ${message}`);
    assert.match(advice.fix, /idempotency key/, `${tool} ${message}`);
    assert.doesNotMatch(advice.fix, /^Retry |top up/i, `${tool} ${message}`);
    assert.ok(advice.check, `${tool} ${message}`);
  }
});

test("read-like names with a write word in any separator or casing keep the write advice", () => {
  const tools = ["get_or_create", "fetch_and_delete", "lookup_and_charge", "get_orCreate_user", "lookup_andCharge", "get_user-delete", "get_user/refund", "fetchAndDelete", "get-or-create"];
  for (const message of ["request timed out", "429 Too Many Requests"]) {
    for (const tool of tools) {
      const fix = suggestGroupFix({ tool, message })!.fix;
      assert.match(fix, /For writes, check the original request status first/, `${tool} ${message}`);
      assert.doesNotMatch(fix, /only reads data/, `${tool} ${message}`);
    }
  }
});

test("provider quota during a customer billing operation does not claim whose quota ran out", () => {
  for (const tool of ["create_invoice", "customer_billing_sync", "issue_refund"]) {
    for (const message of ["429 You exceeded your current quota", "insufficient_quota"]) {
      const advice = suggestGroupFix({ tool, message })!;
      assert.doesNotMatch(`${advice.cause} ${advice.fix}`, /top up/i, `${tool} ${message}`);
      assert.match(advice.fix, /does not show whose quota ran out/, `${tool} ${message}`);
      assert.match(advice.fix, /original request status/, `${tool} ${message}`);
      assert.match(advice.fix, /Do not retry/, `${tool} ${message}`);
    }
  }
});

test("a recovered group on a write-capable tool still asks to check for a duplicate write", () => {
  for (const message of ["something odd happened", "429 Too Many Requests"]) {
    const advice = suggestGroupFix({ tool: "create_order", message, traces: 3, recoveredTraces: 3 })!;
    assert.match(advice.fix, /original attempt may also have taken effect/, message);
    assert.match(advice.fix, /original request status/, message);
    assert.match(advice.check ?? "", /at most once/, message);
    assert.doesNotMatch(advice.fix, /recovered/i, message);
  }
  for (const tool of ["", "gpt-4o", "get_order"]) {
    const advice = suggestGroupFix({ tool, message: "something odd happened", traces: 3, recoveredTraces: 3 });
    assert.match(advice?.fix ?? "", /added time and cost/, tool);
  }
});

test("business tools named like models do not get model provider advice", () => {
  const business = ["gpt_invoice_sender", "claude_billing_sync", "o1_ledger", "gpt-invoice-sender", "claude-billing-sync", "o1-ledger", "gemini-ledger"];
  for (const tool of business) {
    assert.doesNotMatch(suggestGroupFix({ tool, message: "402 insufficient credits" })?.fix ?? "", /Top up/, tool);
    const server = suggestGroupFix({ tool, message: "503 Service Unavailable" })?.fix ?? "";
    assert.doesNotMatch(server, /bounded retries|cost and time budget/, tool);
    assert.match(server, /original request status/, tool);
  }
  for (const tool of ["gpt-oss-120b", "claude-opus-4", "claude-sonnet-4-5", "gemini-flash", "deepseek-chat", "mistral-large-latest", "o1-mini", "o4-mini", "gpt-4.1"]) {
    assert.match(suggestGroupFix({ tool, message: "402 insufficient credits" })?.fix ?? "", /Top up/, tool);
  }
});

test("amounts, token counts and order numbers that look like HTTP statuses give no advice", () => {
  for (const message of ["amount 429", "order 404", "500 tokens", "charged 429 dollars", "got 404 orders", "returned 500 invoices", "total 402 USD"]) {
    assert.equal(suggestGroupFix({ tool: "charge_card", message }), null, message);
  }
});

const BILLING_402 = "402 insufficient credits";
const billingText = (input: Parameters<typeof suggestGroupFix>[0]) => {
  const fix = suggestGroupFix({ errorType: "Error", message: BILLING_402, ...input });
  return `${fix?.cause} ${fix?.fix}`;
};

test("an explicit tool span is a business operation even with a model id attached", () => {
  const neutral = /rejected for billing or quota reasons[\s\S]*whose account the quota belongs to before retrying, and do not replay a write/;
  for (const tool of ["gpt4_invoice", "gemini-2-invoice", "openai_billing_report", "claude_invoice_sender", "gpt-4-refund", "gpt-4o-mini", "claude-3-5-sonnet"]) {
    for (const modelId of [undefined, "gpt-4o-mini"]) {
      const text = billingText({ tool, spanType: "tool_call", modelId });
      assert.match(text, neutral, `${tool} ${modelId}`);
      assert.doesNotMatch(text, /model provider|Top up/, `${tool} ${modelId}`);
    }
  }
  for (const modelId of [undefined, "gpt-4o-mini"]) {
    const text = billingText({ tool: "charge_card", spanType: "tool_call", modelId });
    assert.match(text, /payment details/, String(modelId));
    assert.match(text, /original request status/, String(modelId));
    assert.doesNotMatch(text, /model provider|Top up/, String(modelId));
  }
  assert.equal(billingText({ tool: "charge_card", spanType: "tool_call", modelId: "gpt-4o-mini" }), billingText({ tool: "charge_card", spanType: "tool_call" }));
});

test("a business tool named like Gemini gets neutral advice without a span type", () => {
  assert.doesNotMatch(billingText({ tool: "gemini-2-invoice" }), /model provider|Top up/);
  assert.match(billingText({ tool: "gemini-2-invoice" }), /rejected for billing or quota reasons/);
});

test("explicit model calls keep model provider advice, including custom aliases", () => {
  const models: Array<[string, string | undefined]> = [["gpt-4o-mini", "gpt-4o-mini"], ["claude-3-5-sonnet", "claude-3-5-sonnet"], ["anthropic.claude-3-sonnet-20240229-v1:0", undefined], ["ft:gpt-4o-mini:acme::id123", undefined], ["my-custom-alias", "my-custom-alias"], ["gemini-2.5-pro", undefined], ["mistral-large-latest", undefined], ["", undefined]];
  for (const [tool, modelId] of models) {
    const text = billingText({ tool, spanType: "llm_call", modelId });
    assert.match(text, /model provider/, tool);
    assert.match(text, /Top up/, tool);
  }
});

test("unknown and missing span types fall back to name evidence and never blame a provider on a business name", () => {
  for (const spanType of [undefined, "", "agent", "custom_step"]) {
    for (const tool of ["gpt4_invoice", "gemini-2-invoice", "openai_billing_report", "claude_invoice_sender", "charge_card"]) {
      assert.doesNotMatch(billingText({ tool, spanType }), /model provider|Top up/, `${tool} ${spanType}`);
    }
    assert.match(billingText({ tool: "gpt-4o-mini", spanType }), /Top up/, String(spanType));
    assert.match(billingText({ tool: "my-custom-alias", spanType, modelId: "my-custom-alias" }), /Top up/, String(spanType));
    assert.match(billingText({ tool: "", spanType, modelId: "my-custom-alias" }), /Top up/, String(spanType));
    // A different tool name beside a model id is a business operation when the span type does not say model call.
    assert.doesNotMatch(billingText({ tool: "unnamed", spanType, modelId: "my-custom-alias" }), /model provider|Top up/, String(spanType));
  }
});

test("a model id never turns a named business step into a model call without a model span type", () => {
  for (const spanType of ["function_call", undefined]) {
    const text = billingText({ tool: "charge_card", modelId: "gpt-4o-mini", spanType });
    assert.doesNotMatch(text, /model provider|Top up/, String(spanType));
    assert.match(text, /payment details/, String(spanType));
  }
  assert.equal(billingEvidence({ tool: "charge_card", modelId: "gpt-4o-mini", spanType: "function_call" }).kind, "business_operation");
});

test("an explicit tool span never gets model advice for rate limits, 5xx, parse errors or recovery", () => {
  const tool = "gpt4_invoice";
  const modelAdvice = /Model calls cost money|bounded retries|cost and time budget/;
  for (const message of ["429 Too Many Requests", "503 Service Unavailable"]) {
    assert.doesNotMatch(suggestGroupFix({ tool, spanType: "tool_call", message })?.fix ?? "", modelAdvice, message);
  }
  const recovered = suggestGroupFix({ tool, spanType: "tool_call", message: "something odd happened", traces: 1, recoveredTraces: 1 });
  assert.match(recovered?.fix ?? "", /original attempt may also have taken effect/);
  const parse = suggestGroupFix({ tool, spanType: "tool_call", errorType: "SyntaxError", message: "Unexpected token < in JSON at position 0" });
  assert.doesNotMatch(parse?.cause ?? "", /model returned/i);
  assert.match(parse?.cause ?? "", /reported text it could not parse/);
});

test("an explicit llm_call always gets model advice, even with an alias name", () => {
  const tool = "my-custom-alias";
  for (const message of ["429 Too Many Requests", "503 Service Unavailable"]) {
    assert.match(suggestGroupFix({ tool, spanType: "llm_call", modelId: tool, message })?.fix ?? "", /bounded retries/, message);
  }
  assert.match(suggestGroupFix({ tool, spanType: "llm_call", errorType: "SyntaxError", message: "Unexpected token < in JSON" })?.cause ?? "", /model returned text/);
  const recovered = suggestGroupFix({ tool, spanType: "llm_call", message: "something odd happened", traces: 1, recoveredTraces: 1 });
  assert.match(recovered?.fix ?? "", /added time and cost/);
});

test("suggestStepFix treats a deadline exceeded message as a timeout whatever the flag says", () => {
  const step = { toolName: "charge_card", spanType: "tool_call", errorType: "Error", errorMessage: "DEADLINE_EXCEEDED" };
  assert.match(suggestStepFix(step)?.cause ?? "", /charge_card hit a timeout/);
  assert.deepEqual(suggestStepFix({ ...step, timedOut: false }), suggestStepFix({ ...step, timedOut: true }));
});

test("an ambiguous 402 on an unrecognised step does not tell the customer to top up a provider", () => {
  for (const tool of ["command_runner", "stripe/charge", "sync_ledger"]) {
    assert.doesNotMatch(billingText({ tool, message: "402 payment required" }), /model provider|Top up/, tool);
  }
});

test("rate limits keep their own advice for model and tool spans", () => {
  const limited = suggestGroupFix({ tool: "gpt-4o-mini", spanType: "llm_call", modelId: "gpt-4o-mini", errorType: "RateLimitError", message: "429 Too Many Requests" });
  assert.match(limited?.cause ?? "", /rate-limited/);
  assert.match(limited?.fix ?? "", /Retry-After/);
  assert.doesNotMatch(limited?.fix ?? "", /Top up/);
  const tool = suggestGroupFix({ tool: "charge_card", spanType: "tool_call", modelId: "gpt-4o-mini", message: "429 Too Many Requests" });
  assert.match(tool?.cause ?? "", /rate-limited/);
  assert.match(tool?.fix ?? "", /original request status/);
});

test("a timeout after a customer billing operation keeps reconciliation advice whatever the model id says", () => {
  for (const modelId of [undefined, "gpt-4o-mini"]) {
    const fix = suggestGroupFix({ tool: "gpt4_invoice", spanType: "tool_call", modelId, errorType: "Timeout", message: "billing request timed out" });
    assert.match(fix?.fix ?? "", /original request status first/);
    assert.match(fix?.fix ?? "", /idempotency key/);
    assert.doesNotMatch(`${fix?.cause} ${fix?.fix}`, /Top up|model provider/);
  }
});

test("billingEvidence reports a kind and a reason from the same input suggestGroupFix takes", () => {
  assert.equal(billingEvidence({ tool: "gpt4_invoice", spanType: "tool_call", modelId: "gpt-4o-mini" }).kind, "business_operation");
  assert.equal(billingEvidence({ toolName: "my-alias", spanType: "llm_call", modelId: "my-alias" }).kind, "model_call");
  assert.equal(billingEvidence({ tool: "stripe/charge" }).kind, "unknown");
  assert.ok(billingEvidence({ tool: "gpt4_invoice", spanType: "tool_call" }).reason.length > 0);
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

test("a missing file or module is not read as a network failure", () => {
  for (const errorType of ["FileNotFoundError", "ModuleNotFoundError"]) {
    const fix = suggestStepFix({ toolName: "upload_file", spanType: "tool", errorType, errorMessage: "[Errno 2] No such file or directory: './report.md'" });
    assert.equal(fix?.cause, "upload_file was asked for something that doesn't exist.");
  }
  assert.match(suggestStepFix({ toolName: "upload_file", errorType: "Error", errorMessage: "getaddrinfo ENOTFOUND files.example.com" })!.cause, /network connection failure/);
});
test("a tool that failed while the agent confirmed it says so, and keeps the advice for the failure itself", () => {
  const step = (reason: string) => suggestStepFix({ toolName: "book_slot", errorType: "ToolFailed", errorMessage: `${reason}. The agent told the caller it was done.` })!;
  assert.equal(step("Slot already taken").cause, "book_slot failed, and the agent still told the caller it had worked.");
  assert.doesNotMatch(step("Slot already taken").fix, /For the failure itself/);
  for (const [reason, advice] of [["Request timed out", /original request status/], ["401 Unauthorized", /API key/]] as const) {
    assert.match(step(reason).fix, /confirm only after the tool returns success/);
    assert.match(step(reason).fix, advice);
  }
  assert.equal(suggestStepFix({ toolName: "book_slot", errorType: "ToolFailed", errorMessage: "Slot already taken" }), null);
});

test("failsByItself tells a refused or broken service from an error an earlier step can cause", () => {
  for (const errorMessage of ["401 invalid api key", "503 upstream unavailable", "HTTP 403", "connect ECONNREFUSED 127.0.0.1:80", "connection refused", "Rate limit reached", "503 Service Unavailable: carrier API is down", "Invalid API key provided for search service", "card declined"]) {
    assert.equal(failsByItself({ errorType: "Error", errorMessage }), true, errorMessage);
  }
  assert.equal(failsByItself({ errorType: "AuthError", errorMessage: "rejected" }), true);
  for (const errorMessage of ["500 orders exceed the limit", "refund of $503 is more than the $42 paid", "404 policy not found", "no user with id 401", "date is in the past", "total is not a number", ""]) {
    assert.equal(failsByItself({ errorType: "ValidationError", errorMessage }), false, errorMessage);
  }
});

test("a request that never arrived gets advice about the connection, not about the key, the refusal or a second write", () => {
  const advice = (errorType: string, errorMessage: string) => { const fix = suggestStepFix({ toolName: "create_order", spanType: "tool", errorType, errorMessage })!; return `${fix.cause} ${fix.fix}`; };
  const refused = advice("ConnectionRefusedError", "[Errno 111] Connect call failed ('127.0.0.1', 5432)");
  assert.match(refused, /never arrived/);
  assert.doesNotMatch(refused, /refused the request|original request status/);
  const proxy = advice("ProxyError", "Tunnel connection failed: 403 Forbidden");
  assert.match(proxy, /proxy/);
  assert.match(proxy, /key is not the problem/);
  assert.match(advice("Error", "403 Forbidden"), /API key/);
});

test("a limit in the agent's own business is not its step limit", () => {
  for (const errorMessage of ["Return limit exceeded for this order", "LimitsExceeded: cost limit of $3 exceeded"]) assert.doesNotMatch(suggestStepFix({ toolName: "t", spanType: "tool", errorType: "Error", errorMessage })?.cause ?? "", /step limit/);
  assert.match(suggestStepFix({ toolName: "agent", spanType: "agent", errorType: "MaxTurnsExceeded", errorMessage: "Max turns (10) exceeded" })!.cause, /step limit/);
  assert.match(suggestStepFix({ toolName: "agent", spanType: "agent", errorType: "Error", errorMessage: "Reached maximum number of turns (1)" })!.cause, /step limit/);
});
