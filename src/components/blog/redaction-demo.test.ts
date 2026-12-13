// @vitest-environment node
import { describe, expect, it } from "vitest";
import { storedValue } from "./redaction-demo";

describe("storedValue", () => {
  it("masks only sensitive fields when redacting, and keeps nothing when the span is dropped", () => {
    const card = { key: "card", value: "4242", sensitive: true };
    const name = { key: "tool", value: "charge" };
    expect(storedValue(card, "raw")).toBe("4242");
    expect(storedValue(card, "field")).toBe("[redacted]");
    expect(storedValue(name, "field")).toBe("charge");
    expect(storedValue(name, "span")).toBeNull();
  });
});
