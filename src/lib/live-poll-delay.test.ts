import { describe, expect, it, vi } from "vitest";
import { catchUpOnReturn, LIVE_ACTIVE_MS, LIVE_IDLE_MS, LIVE_UNMARKED_MS, livePollDelay } from "./live-poll-delay";

describe("livePollDelay", () => {
  it("keeps the fast cadence right after new data arrived", () => {
    expect(livePollDelay({ hasMark: true, msSinceMarkChange: 30_000, failures: 0 })).toBe(LIVE_ACTIVE_MS);
  });
  it("slows down once the project has been quiet for two minutes", () => {
    expect(livePollDelay({ hasMark: true, msSinceMarkChange: 121_000, failures: 0 })).toBe(LIVE_IDLE_MS);
  });
  it("uses a medium cadence when there is no activity mark", () => {
    expect(livePollDelay({ hasMark: false, msSinceMarkChange: 0, failures: 0 })).toBe(LIVE_UNMARKED_MS);
  });
  it("backs off after failures and never exceeds the idle interval", () => {
    expect(livePollDelay({ hasMark: true, msSinceMarkChange: 0, failures: 2 })).toBe(20_000);
    expect(livePollDelay({ hasMark: true, msSinceMarkChange: 0, failures: 9 })).toBe(LIVE_IDLE_MS);
  });
});

describe("catchUpOnReturn", () => {
  it("fires when the tab is shown or the browser reconnects, not when it is hidden, and detaches", () => {
    const handlers: Record<string, Array<() => void>> = {};
    const add = (name: string, fn: () => void) => { (handlers[name] ??= []).push(fn); };
    const remove = (name: string, fn: () => void) => { handlers[name] = (handlers[name] ?? []).filter((h) => h !== fn); };
    const doc = { visibilityState: "hidden" as DocumentVisibilityState, addEventListener: add, removeEventListener: remove };
    const win = { addEventListener: add, removeEventListener: remove };
    const catchUp = vi.fn();
    const stop = catchUpOnReturn(catchUp, { document: doc, window: win } as never);
    handlers.visibilitychange.forEach((fn) => fn());
    expect(catchUp).not.toHaveBeenCalled();
    doc.visibilityState = "visible";
    handlers.visibilitychange.forEach((fn) => fn());
    handlers.online.forEach((fn) => fn());
    expect(catchUp).toHaveBeenCalledTimes(2);
    stop();
    expect(handlers.visibilitychange).toHaveLength(0);
    expect(handlers.online).toHaveLength(0);
  });
});
