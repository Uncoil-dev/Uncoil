import { describe, expect, it } from "vitest";
import { buildRedactor } from "../src/index";

describe("card number masking keeps surrounding spacing", () => {
  const redact = buildRedactor()!;

  it("keeps a trailing space", () => {
    expect(redact("card 4111 1111 1111 1111 ok")).toBe("card [redacted] ok");
  });

  it("keeps a trailing hyphen", () => {
    expect(redact("card 4111-1111-1111-1111- ok")).toBe("card [redacted]- ok");
  });

  it("masks a number at the end of the text and leaves long ids alone", () => {
    expect(redact("card 4111111111111111")).toBe("card [redacted]");
    expect(redact("id 1700000000000000 ok")).toBe("id 1700000000000000 ok");
  });
});

describe("trailing separator trimming stays linear", () => {
  const redact = buildRedactor()!;

  it("handles a long run of spaces and hyphens after a number", () => {
    const text = `card 4111-1111-1111-1111${"- ".repeat(50_000)}x`;
    const start = Date.now();
    expect(redact(text)).toBe(`card [redacted]${"- ".repeat(50_000)}x`);
    expect(Date.now() - start).toBeLessThan(1000);
  });
});

describe("email masking stays linear", () => {
  const redact = buildRedactor()!;

  it("masks an address and handles a long run of address characters without an @", () => {
    expect(redact("mail jane.doe@example.com now")).toBe("mail [redacted] now");
    const text = "%".repeat(100_000);
    const start = Date.now();
    expect(redact(text)).toBe(text);
    expect(Date.now() - start).toBeLessThan(1000);
  });
});

it("masks positive controls with custom options and bounded work", async () => {
  const { buildRedactor } = await import("../src/index");
  const redact = buildRedactor({ replacement: "<hidden>" })!;
  const id = "12345678-1234-4234-8234-123456789012";
  for (const value of ["+1 (555) 123-4567", "4111 1111 1111 1111", "a@example.test"]) {
    const masked = redact(`é (${value}),\n${id}`);
    expect(masked.includes(value)).toBe(false);
    expect(masked.includes(id)).toBe(true);
    expect(redact(masked)).toBe(masked);
  }
  expect(buildRedactor({ pii: false })).toBeUndefined();
  expect(buildRedactor({ pii: false, patterns: ["literal"], replacement: "X" })!("literal " + id)).toBe("X " + id);
  for (const text of ["- ".repeat(100_000), "x".repeat(200_000)]) {
    const start = Date.now();
    redact(text);
    expect(Date.now() - start).toBeLessThan(2000);
  }
});

it("keeps adjacent diagnostic dates readable", () => {
  const text = "2026-12-16 2026-12-17";
  expect(buildRedactor()!(text)).toBe(text);
});
