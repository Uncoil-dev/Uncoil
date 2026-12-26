import assert from "node:assert/strict";
import test from "node:test";
import { mapInTurns } from "./map-in-turns.ts";

test("slow work keeps its order and lets other work run in between", async () => {
  const items = [1, 2, 3, 4, 5, 6];
  let others = 0;
  const timer = setInterval(() => others++, 1);
  const output = await mapInTurns(items, (item) => {
    const start = performance.now();
    while (performance.now() - start < 30);
    return item * 2;
  });
  clearInterval(timer);
  assert.deepEqual(output, [2, 4, 6, 8, 10, 12]);
  assert.ok(others >= 3, `other work ran ${others} times`);
});
