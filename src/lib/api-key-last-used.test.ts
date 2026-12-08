import { describe, expect, it, vi } from "vitest";
import { KEY_LAST_USED_INTERVAL_MS, KEY_USE_RETRY_MS, recordKeyUse, shouldRecordKeyUse } from "./api-key-last-used";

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

describe("recordKeyUse", () => {
  it("reports a revoked key even though the write failed, and drops the cached project", async () => {
    const onRevoked = vi.fn();
    const result = await recordKeyUse({}, 5_000_000, async () => { throw new Error("Invalid API key"); }, onRevoked);
    expect(result).toBe("revoked");
    expect(onRevoked).toHaveBeenCalledTimes(1);
  });

  it("keeps the key valid on other failures and retries after a short pause", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const project: { apiKeyLastUsedAt?: number } = {};
    const now = 5_000_000;
    expect(await recordKeyUse(project, now, async () => { throw new Error("down"); }, vi.fn())).toBe("ok");
    expect(shouldRecordKeyUse(project.apiKeyLastUsedAt, now + KEY_USE_RETRY_MS - 1)).toBe(false);
    expect(shouldRecordKeyUse(project.apiKeyLastUsedAt, now + KEY_USE_RETRY_MS)).toBe(true);
    warn.mockRestore();
  });
});
