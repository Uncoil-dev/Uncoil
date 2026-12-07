import { describe, expect, it } from "vitest";
import { KEY_LAST_USED_INTERVAL_MS, shouldRecordKeyUse } from "./api-key-last-used";

describe("shouldRecordKeyUse", () => {
  it("records the first use of a key", () => {
    expect(shouldRecordKeyUse(undefined, 1_000)).toBe(true);
    expect(shouldRecordKeyUse(null, 1_000)).toBe(true);
  });

  it("writes at most once per interval as the clock advances", () => {
    let now = 1_700_000_000_000;
    let stored: number | undefined;
    let writes = 0;
    for (let i = 0; i < 60; i += 1) {
      if (shouldRecordKeyUse(stored, now)) {
        stored = now;
        writes += 1;
      }
      now += 60_000;
    }
    // 60 requests, one a minute: first one plus one every 10 minutes.
    expect(writes).toBe(6);
  });

  it("records again exactly when the interval has passed", () => {
    const last = 5_000_000;
    expect(shouldRecordKeyUse(last, last + KEY_LAST_USED_INTERVAL_MS - 1)).toBe(false);
    expect(shouldRecordKeyUse(last, last + KEY_LAST_USED_INTERVAL_MS)).toBe(true);
  });
});
