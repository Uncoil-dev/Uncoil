import { expect, test } from "vitest";
import { idsWithFailedDescendant } from "./trace-failed-descendants";

type N = { id: string; children: N[] };
const node = (id: string, children: N[] = []): N => ({ id, children });

test("marks every ancestor of a failed step but not the failed step or its siblings", () => {
  const tree = [node("root", [node("a", [node("a1", [node("bad")])]), node("b", [node("b1")])])];
  const marked = idsWithFailedDescendant(tree, (id) => id === "bad");
  expect([...marked].sort()).toEqual(["a", "a1", "root"]);
});

test("a failed parent alone does not mark itself", () => {
  expect(idsWithFailedDescendant([node("p", [node("c")])], (id) => id === "p").size).toBe(0);
});
