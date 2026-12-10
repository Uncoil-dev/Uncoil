import { SEARCH_FIELDS, parseSearch, tokenize } from "./trace-search.ts";

export const MAX_PLAIN_WORDS = 300;
const RANGES = ["5m", "15m", "30m", "1h", "3h", "6h", "12h", "24h", "2d", "3d", "7d", "14d", "30d", "90d"];
const DAY_MS = 86_400_000;

export type PlainWordsResult = { query: string; range?: string; from?: number; to?: number };

/** The instruction for the model: turn a request into search tokens plus an optional time window, as JSON only. */
export function plainWordsPrompt() {
  const fields = SEARCH_FIELDS.map((field) => `${field.token}: (${field.hint})`).join("\n");
  return [
    "You turn a request about AI agent traces into filters. Reply with one JSON object and nothing else:",
    '{"query": string, "when": string | null}',
    "query: space-separated filter tokens in the form field:value, with a leading - to exclude (-env:dev). Quote values with spaces (name:\"my agent\").",
    "Numeric fields take comparisons: latency:>2s, cost:>=0.01, tokens:<5k. status takes error or healthy.",
    "Fields you may use:", fields,
    "Words that fit no field may stay as plain search text at the end. Copy ids, names and models exactly as the user wrote them. Never invent values.",
    `when: the time window the user named, one of ${RANGES.join(", ")}, "today" or "yesterday", or null if none.`,
    "Examples:",
    'failed runs from user bob yesterday -> {"query":"status:error user:bob","when":"yesterday"}',
    'slow gpt-5 calls over 5 seconds in production -> {"query":"model:gpt-5 latency:>5s env:production","when":null}',
  ].join("\n");
}

/** Start and end (ms) of the user's calendar day that is `daysAgo` days back, given the browser's offset from UTC in minutes. */
function dayWindow(now: number, tzOffsetMinutes: number, daysAgo: number) {
  const shifted = now - tzOffsetMinutes * 60_000;
  const start = Math.floor(shifted / DAY_MS) * DAY_MS - daysAgo * DAY_MS + tzOffsetMinutes * 60_000;
  return { from: start, to: Math.min(start + DAY_MS, now) };
}

/**
 * Checks the model's answer and keeps only what the search box can run: tokens for known fields with values that
 * parse, plain text, and a known time window. Anything else is dropped, so a confused answer can never break the page.
 */
export function readPlainWords(raw: string, now: number, tzOffsetMinutes = 0): PlainWordsResult | null {
  const json = raw.match(/\{[\s\S]*\}/)?.[0];
  if (!json) return null;
  let data: { query?: unknown; when?: unknown };
  try { data = JSON.parse(json) as typeof data; } catch { return null; }
  if (typeof data.query !== "string") return null;
  const kept = tokenize(data.query.replace(/\s+/g, " ").trim()).map((token) => token.raw).filter((token) => {
    const parsed = parseSearch(token);
    return parsed.errors.length === 0 && (parsed.filters.length > 0 || !/^-?\w+:/.test(token));
  });
  const result: PlainWordsResult = { query: kept.join(" ") };
  const when = typeof data.when === "string" ? data.when.toLowerCase() : "";
  if (RANGES.includes(when)) result.range = when;
  else if (when === "today" || when === "yesterday") Object.assign(result, dayWindow(now, tzOffsetMinutes, when === "today" ? 0 : 1));
  return result.query || result.range || result.from !== undefined ? result : null;
}

/** True for a request that reads like a sentence (three or more words, no `field:value` token), so the box can offer to turn it into filters. */
export function looksLikeSentence(text: string) {
  const words = tokenize(text.trim());
  return words.length >= 3 && words.every((word) => !/^-?\w+:/.test(word.raw));
}
