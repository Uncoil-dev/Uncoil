/** Half an emoji: what is left when text is cut in the middle of one. */
const HALF_CHARACTER = /[\uD800-\uDFFF]/gu;
/** JSON.stringify always writes half a character this way, so most values need no second look. */
const ESCAPED_IN_JSON = /\\ud[89a-f]/i;

const repair = (_key: string, value: unknown) => (typeof value === "string" ? value.replace(HALF_CHARACTER, "\uFFFD") : value);

/** Reads JSON and replaces half an emoji with "\uFFFD": ClickHouse and Convex refuse a whole write over one. */
export const parseWellFormed = (json: string): unknown => JSON.parse(json, ESCAPED_IN_JSON.test(json) ? repair : undefined);

/** Writes JSON with the same repair, for text that was cut after it was read. */
export function stringifyWellFormed(value: unknown): string {
  const json = JSON.stringify(value);
  return ESCAPED_IN_JSON.test(json) ? JSON.stringify(value, repair) : json;
}
