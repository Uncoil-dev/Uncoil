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
  ["validation list", '[{"code":"invalid_type","path":["items",0,"sku"],"message":"Expected string"}]', "items.0.sku: Expected string"],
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
