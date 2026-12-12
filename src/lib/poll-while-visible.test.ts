import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pollWhileVisible } from "./poll-while-visible";

function fakeDocument() {
  const listeners = new Set<() => void>();
  return {
    visibilityState: "visible" as DocumentVisibilityState,
    addEventListener: (_: string, fn: () => void) => { listeners.add(fn); },
    removeEventListener: (_: string, fn: () => void) => { listeners.delete(fn); },
    show() { this.visibilityState = "visible"; listeners.forEach((fn) => fn()); },
    hide() { this.visibilityState = "hidden"; listeners.forEach((fn) => fn()); },
    listenerCount: () => listeners.size,
  };
}

describe("pollWhileVisible", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("loads once a minute while visible, not while hidden, and catches up when shown again", () => {
    const doc = fakeDocument();
    const load = vi.fn();
    const stop = pollWhileVisible(load, 60_000, doc as unknown as Document);

    vi.advanceTimersByTime(59_999);
    expect(load).toHaveBeenCalledTimes(0);
    vi.advanceTimersByTime(1);
    expect(load).toHaveBeenCalledTimes(1);

    doc.hide();
    vi.advanceTimersByTime(10 * 60_000);
    expect(load).toHaveBeenCalledTimes(1);

    doc.show();
    expect(load).toHaveBeenCalledTimes(2);

    stop();
    vi.advanceTimersByTime(5 * 60_000);
    expect(load).toHaveBeenCalledTimes(2);
    expect(doc.listenerCount()).toBe(0);
  });

  it("does not load on showing the page when no tick was skipped", () => {
    const doc = fakeDocument();
    const load = vi.fn();
    pollWhileVisible(load, 60_000, doc as unknown as Document);
    doc.hide();
    doc.show();
    expect(load).not.toHaveBeenCalled();
  });
});
