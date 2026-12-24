import { SUGGESTED_PRICES, parsePriceInput, type ModelPrice } from "../../convex/modelPricing.ts";

/** One line of the model price form, with every price as typed. A blank cache price is allowed and charges those tokens as input. */
export type PriceRow = { pattern: string; inputPerM: string; outputPerM: string; cacheReadPerM: string; cacheWritePerM: string; cacheWriteLongPerM: string; note: string };

const CACHE_FIELDS = ["cacheReadPerM", "cacheWritePerM", "cacheWriteLongPerM"] as const;
const text = (value: number | undefined) => (value === undefined ? "" : String(value));
const optionalPrice = (value: string) => (value.trim() === "" ? undefined : parsePriceInput(value));

export const toRow = (price: ModelPrice): PriceRow => ({
  pattern: price.pattern, inputPerM: String(price.inputPerM), outputPerM: String(price.outputPerM),
  cacheReadPerM: text(price.cacheReadPerM), cacheWritePerM: text(price.cacheWritePerM), cacheWriteLongPerM: text(price.cacheWriteLongPerM), note: price.note ?? "",
});

export const toPrice = (row: PriceRow): ModelPrice => ({
  pattern: row.pattern.trim(), inputPerM: parsePriceInput(row.inputPerM), outputPerM: parsePriceInput(row.outputPerM),
  cacheReadPerM: optionalPrice(row.cacheReadPerM), cacheWritePerM: optionalPrice(row.cacheWritePerM), cacheWriteLongPerM: optionalPrice(row.cacheWriteLongPerM),
  note: row.note.trim() || undefined,
});

/**
 * Adds the common prices a project does not have yet. A row already in the list keeps everything typed in it; its blank cache
 * prices are filled only when its input and output prices equal the common ones, so a negotiated rate is left alone.
 * `filled` counts those rows, so the page can say which saved prices the draft would change.
 */
export function withCommonPrices(rows: PriceRow[], prices: ModelPrice[] = SUGGESTED_PRICES): { rows: PriceRow[]; filled: number } {
  const nameOf = (row: PriceRow) => row.pattern.trim().toLowerCase();
  const common = prices.map(toRow);
  let filled = 0;
  const kept = rows.map((row) => {
    const match = common.find((item) => item.pattern === nameOf(row));
    if (!match || parsePriceInput(row.inputPerM) !== Number(match.inputPerM) || parsePriceInput(row.outputPerM) !== Number(match.outputPerM)) return row;
    const blanks = CACHE_FIELDS.filter((key) => row[key].trim() === "" && match[key] !== "");
    if (blanks.length === 0) return row;
    filled += 1;
    return { ...row, ...Object.fromEntries(blanks.map((key) => [key, match[key]])) };
  });
  const names = new Set(rows.map(nameOf));
  return { rows: [...kept, ...common.filter((item) => !names.has(item.pattern))], filled };
}
