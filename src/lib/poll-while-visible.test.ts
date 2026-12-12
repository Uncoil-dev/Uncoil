import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { nextLiveRefresh, pollWhileVisible } from "./poll-while-visible";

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

describe("nextLiveRefresh", () => {
  const start = { seen: undefined, pending: false };

  it("reloads when new data arrives, not on the first mark or an unchanged one", () => {
    let step = nextLiveRefresh(start, undefined, false);
    expect(step.refresh).toBe(false);
    step = nextLiveRefresh(step.state, 1_000, false);
    expect(step.refresh).toBe(false);
    step = nextLiveRefresh(step.state, 1_000, false);
    expect(step.refresh).toBe(false);
    step = nextLiveRefresh(step.state, 61_000, false);
    expect(step.refresh).toBe(true);
  });

  it("holds a change seen in a hidden tab until the tab is shown", () => {
    let step = nextLiveRefresh(start, null, false);
    step = nextLiveRefresh(step.state, 5_000, true);
    expect(step.refresh).toBe(false);
    step = nextLiveRefresh(step.state, 5_000, true);
    expect(step.refresh).toBe(false);
    step = nextLiveRefresh(step.state, 5_000, false);
    expect(step.refresh).toBe(true);
    expect(nextLiveRefresh(step.state, 5_000, false).refresh).toBe(false);
  });
});
