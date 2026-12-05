import { describe, expect, it } from "vitest";
import { shortcutsForPage } from "./shortcut-help";

describe("shortcutsForPage", () => {
  it("lists only the shortcuts a page responds to", () => {
    const steps = shortcutsForPage("steps").flatMap((entry) => entry.keys);
    expect(steps).toEqual(["/", "j", "k", "Esc", "?"]);
    expect(shortcutsForPage("tracing").flatMap((entry) => entry.keys)).toContain("j");
  });
});
