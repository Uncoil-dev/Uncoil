import { describe, expect, it } from "vitest";
import { traceShortcut } from "./shortcuts";

const press = (key: string, mods: Partial<Record<"ctrlKey" | "metaKey" | "altKey", boolean>> = {}, tagName = "BODY") =>
  traceShortcut({ key, ctrlKey: false, metaKey: false, altKey: false, ...mods, target: { tagName } as unknown as EventTarget });

describe("traceShortcut", () => {
  it("maps the plain keys to their Tracing actions", () => {
    expect(press("/")).toBe("search");
    expect(press("Escape")).toBe("close");
    expect(press("j")).toBe("next");
    expect(press("ArrowDown")).toBe("next");
    expect(press("k")).toBe("previous");
    expect(press("ArrowUp")).toBe("previous");
    expect(press("?")).toBe("help");
  });

  it("ignores keys held with Ctrl, Cmd or Alt, so Ctrl+K keeps the selected trace", () => {
    expect(press("k", { ctrlKey: true })).toBeNull();
    expect(press("k", { metaKey: true })).toBeNull();
    expect(press("j", { altKey: true })).toBeNull();
  });

  it("ignores a key that an open menu already used, so Escape closes the menu and keeps the run open", () => {
    const used = (key: string) => traceShortcut({ key, ctrlKey: false, metaKey: false, altKey: false, defaultPrevented: true, target: null });
    expect(used("Escape")).toBeNull();
    expect(used("ArrowDown")).toBeNull();
  });

  it("ignores keys typed into form fields", () => {
    expect(press("j", {}, "INPUT")).toBeNull();
    expect(press("/", {}, "TEXTAREA")).toBeNull();
    expect(press("?", {}, "INPUT")).toBeNull();
  });
});
