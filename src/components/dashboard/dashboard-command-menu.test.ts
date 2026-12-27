import { describe, expect, it } from "vitest";

import { buildCommandItems, queryAfterOpenChange, resolveCommandKey } from "./dashboard-command-menu.helpers";

describe("dashboard command menu keys", () => {
  it("types a query, presses Down and Enter, and navigates to the highlighted match", () => {
    const items = buildCommandItems("eval", "p1");
    expect(items.map(([label]) => label)).toEqual([
      "Evaluators",
      "Evaluation",
      "Evaluation rules",
      "Inspect run “eval”",
      "Open session “eval”",
    ]);

    const down = resolveCommandKey("ArrowDown", 0, items);
    expect(down).toEqual({ active: 1 });

    const enter = resolveCommandKey("Enter", down!.active, items);
    expect(enter?.navigateTo).toBe("/dashboard/p1/evaluation");
    expect(enter?.close).toBe(true);
  });

  it("wraps with Up and ignores keys when nothing matches", () => {
    const items = buildCommandItems("eval", "p1");
    expect(resolveCommandKey("ArrowUp", 0, items)?.active).toBe(4);
    expect(resolveCommandKey("Enter", 0, buildCommandItems("zzzz"))).toBeNull();
  });

  it("opens the page, not a lookup, when the query names a destination", () => {
    const items = buildCommandItems("settings", "p1");
    expect(resolveCommandKey("Enter", 0, items)?.navigateTo).toBe("/dashboard/p1/settings");
  });

  it("ignores keys while an IME composition is active", () => {
    const items = buildCommandItems("eval", "p1");
    expect(resolveCommandKey("Enter", 0, items, true)).toBeNull();
  });

  it("clears the query when the menu closes", () => {
    expect(resolveCommandKey("Escape", 0, [])?.close).toBe(true);
    expect(queryAfterOpenChange(false, "eval")).toBe("");
    expect(queryAfterOpenChange(true, "eval")).toBe("eval");
  });

  it("offers Ask AI when the text matches no destination", () => {
    expect(buildCommandItems("why did checkout fail", "p1")).toEqual([
      ["Ask AI: why did checkout fail", "/dashboard/p1/tracing?ask=why%20did%20checkout%20fail"],
    ]);
    const idLike = buildCommandItems("run_abc123", "p1").map(([label]) => label);
    expect(idLike).toEqual(["Inspect run “run_abc123”", "Open session “run_abc123”", "Ask AI: run_abc123"]);
    expect(buildCommandItems("why did checkout fail", "p1", undefined, false)).toEqual([]);
    expect(buildCommandItems("eval", "p1").some(([label]) => label.startsWith("Ask AI"))).toBe(false);
  });
});
