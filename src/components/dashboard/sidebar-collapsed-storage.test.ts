import { afterEach, describe, expect, it, vi } from "vitest";
import { readSidebarCollapsed, writeSidebarCollapsed } from "./sidebar-collapsed-storage";

function stubStorage(store: Map<string, string>) {
  vi.stubGlobal("window", {
    localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) },
  });
}

describe("sidebar collapsed storage", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("round-trips the choice and honours the legacy key", () => {
    const store = new Map<string, string>([["uncoil:dashboard-sidebar", "collapsed"]]);
    stubStorage(store);
    expect(readSidebarCollapsed()).toBe(true);
    writeSidebarCollapsed(false);
    expect(readSidebarCollapsed()).toBe(false);
  });

  it("does not throw when storage is blocked", () => {
    const blocked = () => { throw new DOMException("denied", "SecurityError"); };
    vi.stubGlobal("window", { localStorage: { getItem: blocked, setItem: blocked } });
    expect(readSidebarCollapsed()).toBe(false);
    expect(() => writeSidebarCollapsed(true)).not.toThrow();
  });
});
