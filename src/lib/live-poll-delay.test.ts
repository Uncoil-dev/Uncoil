import { describe, expect, it } from "vitest";
import { LIVE_ACTIVE_MS, LIVE_IDLE_MS, LIVE_UNMARKED_MS, livePollDelay } from "./live-poll-delay";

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
