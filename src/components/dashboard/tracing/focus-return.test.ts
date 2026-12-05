import { describe, expect, it, vi } from "vitest";
import { returnFocus } from "./focus-return";

describe("returnFocus", () => {
  const body = {};

  it("puts focus back on the trigger when focus fell to the page body", () => {
    const trigger = { focus: vi.fn() };
    expect(returnFocus(trigger, body, body)).toBe(true);
    expect(trigger.focus).toHaveBeenCalledOnce();
  });

  it("leaves focus alone when the person already moved to another control", () => {
    const elsewhere = {};
    const trigger = { focus: vi.fn() };
    expect(returnFocus(trigger, elsewhere, body)).toBe(false);
    expect(trigger.focus).not.toHaveBeenCalled();
  });
});
