import { expect, test } from "vitest";
import { failureFingerprint, normalizeFailure } from "./failure-fingerprint";

const fp = (message: string, tool?: string, type?: string) =>
  failureFingerprint({ message, tool, type });

test("same cause with different ids, numbers and timestamps collides", () => {
  const timeouts = [
    "Timeout after 30000ms calling https://api.example.com/v1/orders/8812",
    "Timeout after 45000ms calling https://api.example.com/v1/orders/17",
  ];
  expect(new Set(timeouts.map((m) => fp(m, "search_orders", "TimeoutError"))).size).toBe(1);

  const rateLimits = [
    "Rate limit reached for gpt-4o in organization org-AbC123xyz on tokens per min. Retry in 12s",
    "Rate limit reached for gpt-4o in organization org-ZZ99qqq on tokens per min. Retry in 40s",
  ];
  expect(new Set(rateLimits.map((m) => fp(m, "llm", "RateLimitError"))).size).toBe(1);

  const parse = [
    "Unexpected token } in JSON at position 412",
    "Unexpected token } in JSON at position 9",
  ];
  expect(fp(parse[0], "parse", "JSONDecodeError")).toBe(fp(parse[1], "parse", "JSONDecodeError"));
});

test("a failed phone call has one cause, whether or not the agent claimed it had worked", () => {
  const messages = ["Calendar token expired", "Calendar token expired. It never went through.", "Calendar token expired. The agent told the caller it was done."];
  expect(new Set(messages.map((m) => fp(m, "book_slot", "ToolFailed"))).size).toBe(1);
  expect(fp("[REDACTED_SECRET] It never went through.")).toBe(fp("[REDACTED_SECRET]"));
  expect(fp("Slot taken. It never went through.", "book_slot", "ToolFailed")).not.toBe(fp(messages[1], "book_slot", "ToolFailed"));
});

test("uuids, quoted values, paths and iso timestamps are stripped", () => {
  const a = `Tool 'get_user' failed for 3f2b8c1e-9d4a-4e7b-8a21-5c6d7e8f9a0b at 2026-05-01T12:00:03Z in /srv/app/tools/user.py`;
  const b = `Tool 'get_invoice' failed for 91a0b2c3-1111-2222-3333-444455556666 at 2026-06-09T08:15:44.123Z in /home/x/tools/invoice.py`;
  expect(normalizeFailure({ message: a })).toBe(normalizeFailure({ message: b }));
});

test("different causes do not collide", () => {
  const ids = [
    fp("Timeout after 30000ms", "search", "TimeoutError"),
    fp("Rate limit reached, retry in 5s", "search", "RateLimitError"),
    fp("Unexpected token } in JSON at position 3", "search", "JSONDecodeError"),
    fp("Tool not found: lookup_customer", "lookup_customer", "ToolNotFound"),
    fp("quantity: value is not a valid integer", "create_order", "ValidationError"),
    fp("email: field required", "create_order", "ValidationError"),
  ];
  expect(new Set(ids).size).toBe(ids.length);
});

test("the same message from a different tool is a different failure", () => {
  expect(fp("connection refused", "search")).not.toBe(fp("connection refused", "send_email"));
});

test("only the first line counts and the id is short and stable", () => {
  const one = fp("Schema mismatch\n  at frame 1\n  at frame 2", "t", "E");
  const two = fp("Schema mismatch\n  at other frame", "t", "E");
  expect(one).toBe(two);
  expect(one).toMatch(/^[0-9a-f]{12}$/);
});

test("apostrophes inside words do not pair up and hide the text between them", () => {
  const a = fp("can't find the user's account 42");
  const b = fp("can't find the user's invoice 42");
  expect(a).not.toBe(b);
  expect(normalizeFailure({ message: "can't find the user's account" })).toContain("can't find the user's account");
});
