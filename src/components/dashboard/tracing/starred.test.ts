import { afterEach, describe, expect, it, vi } from "vitest";
import { MAX_STARRED, nextStarred, readStarred, toggleStarred } from "./starred";

describe("starred traces", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("adds newest first, removes on a second toggle and caps the list at 200", () => {
    expect(nextStarred(["a"], "b")).toEqual(["b", "a"]);
    expect(nextStarred(["b", "a"], "b")).toEqual(["a"]);
    const full = Array.from({ length: MAX_STARRED }, (_, i) => `r${i}`);
    const next = nextStarred(full, "new");
    expect(next).toHaveLength(MAX_STARRED);
    expect(next[0]).toBe("new");
    expect(next).not.toContain(`r${MAX_STARRED - 1}`);
  });

  it("persists toggles and ignores corrupt stored text", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) });
    toggleStarred("run_1");
    expect(JSON.parse(store.get("uncoil.tracing.starred") ?? "[]")).toEqual(["run_1"]);
    store.set("uncoil.tracing.starred", "{oops");
    expect(readStarred()).toEqual([]);
  });

  it("keeps working in memory when storage throws", () => {
    const boom = () => { throw new Error("blocked"); };
    vi.stubGlobal("localStorage", { getItem: boom, setItem: boom });
    expect(readStarred()).toEqual([]);
    expect(() => toggleStarred("run_2")).not.toThrow();
  });
});
