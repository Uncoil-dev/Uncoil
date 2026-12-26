import { describe, expect, it } from "vitest";
import { SUGGESTED_PRICES, checkPrices } from "../../convex/modelPricing";
import { toPrice, toRow, withCommonPrices } from "./model-price-rows";

describe("model price rows", () => {
  it("keeps the rates of every common price, saves one rate for every call, and leaves a blank cache price unset", () => {
    for (const price of SUGGESTED_PRICES) expect(toPrice(toRow(price))).toEqual({ ...price, longPrompt: undefined, fastMode: undefined });
    expect(toPrice(toRow({ pattern: "mine", inputPerM: 1, outputPerM: 2 })).cacheReadPerM).toBeUndefined();
    expect(checkPrices([toPrice({ ...toRow({ pattern: "mine", inputPerM: 1, outputPerM: 2 }), cacheReadPerM: "abc" })])).toMatch(/between 0/);
  });

  it("adds missing common prices and fills blank cache prices only on rows that match the common rate", () => {
    const listed = toRow({ pattern: "GPT-6.3-astra", inputPerM: 8, outputPerM: 40, note: "ours" });
    const negotiated = toRow({ pattern: "gpt-6.2-sol", inputPerM: 1.5, outputPerM: 10 });
    const ownCacheRate = toRow({ pattern: "claude-opus-5-6", inputPerM: 4, outputPerM: 20, cacheReadPerM: 1, cacheWritePerM: 2, cacheWriteLongPerM: 3 });
    const { rows, filled } = withCommonPrices([listed, negotiated, ownCacheRate]);
    expect(filled).toBe(1);
    expect(rows[0]).toEqual({ ...listed, cacheReadPerM: "0.4", cacheWritePerM: "10", cacheWriteLongPerM: "20" });
    expect(rows.slice(1, 3)).toEqual([negotiated, ownCacheRate]);
    expect(rows).toHaveLength(SUGGESTED_PRICES.length);
    expect(withCommonPrices(rows)).toEqual({ rows, filled: 0 });
  });
});
