import assert from "node:assert/strict";
import test from "node:test";
import { createAnalyticsLifecycle, createLazyAnalyticsLifecycle } from "./analytics-lifecycle.ts";
function fixture() { const calls: string[] = []; return { calls, lifecycle: createAnalyticsLifecycle({ initialize: () => calls.push("init"), optIn: () => calls.push("in"), optOut: () => calls.push("out") }) }; }
test("accept initializes exactly once", () => { const { calls, lifecycle } = fixture(); lifecycle.apply({ analytics: true }); lifecycle.apply({ analytics: true }); assert.deepEqual(calls, ["init", "in", "in"]); });
test("reject does not initialize", () => { const { calls, lifecycle } = fixture(); lifecycle.apply({ analytics: false }); assert.deepEqual(calls, []); });
test("withdrawal opts out after initialization", () => { const { calls, lifecycle } = fixture(); lifecycle.apply({ analytics: true }); lifecycle.apply({ analytics: false }); assert.deepEqual(calls, ["init", "in", "out"]); });
function lazyFixture() {
  const calls: string[] = [];
  let loads = 0;
  const lifecycle = createLazyAnalyticsLifecycle(async () => { loads += 1; calls.push("load"); return { initialize: () => calls.push("init"), optIn: () => calls.push("in"), optOut: () => calls.push("out") }; });
  return { calls, lifecycle, loads: () => loads };
}
test("lazy: no consent never loads the library", async () => { const { calls, lifecycle, loads } = lazyFixture(); await lifecycle.apply({ analytics: false }); assert.equal(loads(), 0); assert.deepEqual(calls, []); });
test("lazy: consent loads once and behaves like the eager lifecycle", async () => { const { calls, lifecycle, loads } = lazyFixture(); await lifecycle.apply({ analytics: true }); await lifecycle.apply({ analytics: true }); await lifecycle.apply({ analytics: false }); assert.equal(loads(), 1); assert.deepEqual(calls, ["load", "init", "in", "in", "out"]); });
test("lazy: withdrawal while loading ends opted out", async () => { const { calls, lifecycle } = lazyFixture(); const first = lifecycle.apply({ analytics: true }); const second = lifecycle.apply({ analytics: false }); await Promise.all([first, second]); assert.notEqual(calls.at(-1), "in"); });
