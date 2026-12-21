import { describe, expect, it } from "vitest";
import { limitFeed, FEED_LIMIT } from "./feed-limit";

describe("limitFeed", () => {
  it("keeps a short feed whole", () => {
    expect(limitFeed([1, 2, 3])).toEqual({ shown: [1, 2, 3], hidden: 0 });
  });
  it("shows only the first FEED_LIMIT items of a huge feed and counts the rest", () => {
    const items = Array.from({ length: FEED_LIMIT + 2500 }, (_, i) => i);
    const result = limitFeed(items);
    expect(result.shown).toHaveLength(FEED_LIMIT);
    expect(result.shown[0]).toBe(0);
    expect(result.hidden).toBe(2500);
  });
});
