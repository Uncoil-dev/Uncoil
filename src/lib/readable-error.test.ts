import assert from "node:assert/strict";
import test from "node:test";
import { readableError } from "./readable-error.ts";

const cases: Array<[string, string, string]> = [
  ["plain JSON error", '422 Unprocessable Entity: {"error":"order_id is required"}', "order_id is required"],
  ["OpenAI", '429 {"error":{"message":"Rate limit reached for gpt-4o","type":"requests","code":"rate_limit_exceeded"}}', "Rate limit reached for gpt-4o"],
  ["OpenAI Python repr", `Error code: 400 - {'error': {'message': "Invalid value: 'x'.", 'type': 'invalid_request_error', 'param': None}}`, "Invalid value: 'x'."],
  ["Anthropic", 'Error: 529 {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}', "Overloaded"],
  ["Google", '[{"error":{"code":400,"message":"API key not valid.","status":"INVALID_ARGUMENT"}}]', "API key not valid."],
  ["Mistral", '{"object":"error","message":"Invalid model: mistral-x","type":"invalid_model","code":"1500"}', "Invalid model: mistral-x"],
  ["FastAPI", '422: {"detail":[{"type":"missing","loc":["body","order_id"],"msg":"Field required"},{"loc":["body","amount"],"msg":"Field required"}]}', "order_id is required (and 1 more)"],
  ["validation list", '[{"code":"invalid_type","path":["items",0,"sku"],"message":"Expected string"}]', "Expected string (items.0.sku)"],
  ["OAuth", '{"error":"invalid_grant","error_description":"Token has expired"}', "Token has expired"],
  ["cut off body", '400 {"error":{"message":"context length exceeded","type":"invalid_requ', "context length exceeded"],
  ["plain text", "Connection refused by order service", "Connection refused by order service"],
  ["brackets in plain text", 'Missing keys ["a"]', 'Missing keys ["a"]'],
  ["Python traceback", 'Traceback (most recent call last):\n  File "a.py", line 3\nKeyError: order_id', "KeyError: order_id"],
  ["stack trace", "TypeError: x is not a function\n    at run (a.js:1:1)", "TypeError: x is not a function"],
  ["JSON with no message", '500 {"ok":false}', '500 {"ok":false}'],
  ["empty", "", ""],
];

test("shows the human message from common error bodies", () => {
  for (const [name, raw, expected] of cases) assert.equal(readableError(raw), expected, name);
});

test("hides secrets and personal data in the message it pulls out", () => {
  // Joined here so the secret scanner does not read the made-up key as a real one.
  const key = ["sk", "proj", "abcdefghij".repeat(3)].join("-");
  const shown = readableError(`401 {"error":{"message":"Incorrect API key provided: ${key} for jo@example.com"}}`);
  assert.ok(!shown.includes("abcdefghij"), shown);
  assert.ok(!shown.includes("jo@example.com"), shown);
});

test("clips very long messages", () => {
  const shown = readableError(`{"message":"${"word ".repeat(2000)}"}`);
  assert.ok(shown.length <= 200 && shown.endsWith("…"), shown);
});

test("masks secrets that have no known shape, and leaves ordinary sentences alone", () => {
  // Joined so the secret scanner does not read the made-up values as real ones.
  const value = ["7f3aQ9zL", "mW2xRt5vBn8K"].join("");
  for (const raw of [`{"error":{"message":"Incorrect API key provided: ${value}. Check it"}}`, `{"error":"invalid token ${value}"}`, `request ${value} was refused`]) {
    assert.ok(!readableError(raw).includes(value), readableError(raw));
  }
  assert.equal(readableError('{"message":"login failed, password hunter2 was rejected"}'), "login failed, password [REDACTED_SECRET] was rejected");
  assert.equal(readableError(`POST https://hooks.slack.com/services/T0AB12/B0CD34/${value} failed`), "POST https://hooks.slack.com/… failed");
  for (const prose of ["invalid token limit", "maximum number of tokens is 4096", "model gemini-1.5-flash-8b-exp not found", "password is required"]) {
    assert.equal(readableError(prose), prose);
  }
  assert.equal(readableError('{"message":"max_tokens: Input should be a valid integer"}'), "max_tokens - Input should be a valid integer");
  assert.equal(readableError('[{"loc":["body","max_tokens"],"msg":"Input should be a valid integer"}]'), "Input should be a valid integer (max_tokens)");
  assert.equal(readableError('[{"loc":["body","password"],"msg":"String should have at least 8 characters"}]'), "String should have at least 8 characters (password)");
});

test("keeps the reason in multi-line Python errors", () => {
  const pydantic = "2 validation errors for Order\norder_id\n  Field required [type=missing, input_value={}, input_type=dict]\n    For further information visit https://errors.pydantic.dev/2.9/v/missing\namount\n  Field required [type=missing, input_value={}, input_type=dict]";
  const trace = 'Traceback (most recent call last):\n  File "a.py", line 3, in <module>\n    run()\n';
  assert.equal(readableError(pydantic), "order_id is required (and 1 more)");
  assert.equal(readableError(`${trace}pydantic_core._pydantic_core.ValidationError: ${pydantic}`), "order_id is required (and 1 more)");
  assert.equal(readableError(`${trace}ValueError: Order 12 was refused\nReason: card expired`), "ValueError: Order 12 was refused Reason: card expired");
  assert.equal(readableError(`Tool failed: ${trace}KeyError: 'order_id'`), "KeyError: 'order_id'");
  // A check on the whole model has no field line, and its input must not be shown.
  const whole = "1 validation error for Refund\n  Value error, amount is above the refund limit [type=value_error, input_value={'customer': 'Jane Doe', 'amount': 900}, input_type=dict]\n    For further information visit https://errors.pydantic.dev/2.9/v/value_error";
  for (const raw of [whole, `${trace}pydantic_core._pydantic_core.ValidationError: ${whole}`]) {
    assert.equal(readableError(raw), "Value error, amount is above the refund limit");
  }
  assert.equal(readableError("Error:\n  something real broke"), "Error: something real broke");
});
