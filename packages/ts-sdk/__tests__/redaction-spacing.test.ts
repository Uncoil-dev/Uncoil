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
