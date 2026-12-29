// @vitest-environment node
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { fixAfter, MAX_FIXES, rememberFix } from "./fixes";

const stored = new Map<string, string>();
beforeEach(() => { stored.clear(); vi.stubGlobal("window", { localStorage: { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => void stored.set(key, value) } }); });
afterEach(() => vi.unstubAllGlobals());

test("keeps the newest hand-off of each run, up to a limit", () => {
  for (let i = 0; i <= MAX_FIXES; i++) rememberFix({ projectId: "p1", runId: `r${i}`, after: i });
  rememberFix({ projectId: "p1", runId: "r5", after: 99 });
  expect(fixAfter({ projectId: "p1", runId: "r5" })).toBe(99);
  expect(fixAfter({ projectId: "p1", runId: "r0" })).toBeNull();
  expect(fixAfter({ projectId: "p2", runId: "r5" })).toBeNull();
  expect(JSON.parse(stored.get("uncoil.fixes")!)).toHaveLength(MAX_FIXES);
});

test("reads nothing from text that is not a list of hand-offs", () => {
  for (const text of ["{", "7", '[null,{"runId":1},{"runId":"r1"}]']) {
    stored.set("uncoil.fixes", text);
    expect(fixAfter({ projectId: "p1", runId: "r1" }), text).toBeNull();
  }
});
