import { describe, expect, it } from "vitest";

import { buildCommandItems, queryAfterOpenChange, resolveCommandKey } from "./dashboard-command-menu.helpers";

describe("dashboard command menu keys", () => {
  it("types a query, presses Down and Enter, and navigates to the highlighted match", () => {
    const items = buildCommandItems("eval", "p1");
    expect(items.map(([label]) => label)).toEqual([
      "Inspect run “eval”",
      "Open session “eval”",
      "Evaluators",
      "Evaluation",
      "Evaluation rules",
    ]);

    const down = resolveCommandKey("ArrowDown", 0, items);
    expect(down).toEqual({ active: 1 });

    const enter = resolveCommandKey("Enter", down!.active, items);
    expect(enter?.navigateTo).toBe("/dashboard/p1/sessions/eval");
    expect(enter?.close).toBe(true);
  });

  it("wraps with Up and ignores keys when nothing matches", () => {
    const items = buildCommandItems("eval", "p1");
    expect(resolveCommandKey("ArrowUp", 0, items)?.active).toBe(4);
    expect(resolveCommandKey("Enter", 0, buildCommandItems("zzzz"))).toBeNull();
  });

  it("clears the query when the menu closes", () => {
    expect(resolveCommandKey("Escape", 0, [])?.close).toBe(true);
    expect(queryAfterOpenChange(false, "eval")).toBe("");
    expect(queryAfterOpenChange(true, "eval")).toBe("eval");
  });
});
