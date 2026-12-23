export type LoopSpan = { spanId: string; spanType: string; toolName?: string; input?: string; output?: string };
export type RepeatedToolCall = { toolName: string; count: number; spanIds: string[] };

// Canonical form of a payload: JSON is re-serialised with sorted keys so key order and whitespace do not matter.
export function canonicalPayload(payload: string | undefined): string {
  return parsePayload(payload).key;
}

// Strings are skipped whole, so only number literals outside strings are checked.
const JSON_TOKEN = /"(?:[^"\\]|\\.)*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g;
/** True when a number literal would change on a round trip (12345678901234567891, 1.0, 1e2), so parsing would lose it. */
function lossyNumber(text: string): boolean {
  for (const match of text.matchAll(JSON_TOKEN)) {
    const token = match[0];
    if (token[0] !== '"' && String(Number(token)) !== token) return true;
  }
  return false;
}

/**
 * The canonical key of a payload and, for JSON, its parsed value, so callers parse each payload once. JSON with a
 * number that would round (large ids, 1.0) keeps its trimmed raw text as the key, so different numbers never compare equal.
 */
export function parsePayload(payload: string | null | undefined): { key: string; value?: unknown; json: boolean } {
  const text = (payload ?? "").trim();
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { key: text, json: false };
  }
  return { key: lossyNumber(text) ? text : JSON.stringify(sortKeys(value)), value, json: true };
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, v]) => [k, sortKeys(v)]));
  }
  return value;
}

// Finds tool calls repeated at least `minRepeats` times with the same tool, input and output. Calls that return
// something new each time (polling, pagination) are not loops, so they are left out.
export function findRepeatedToolCalls(spans: LoopSpan[], minRepeats = 3): RepeatedToolCall[] {
  const groups = new Map<string, RepeatedToolCall>();
  for (const span of spans) {
    if (!span.toolName || (span.spanType !== "tool_call" && span.spanType !== "tool")) continue;
    // Steps sent without their content all look the same, so they say nothing about repeats.
    if (!span.input && !span.output) continue;
    const key = JSON.stringify([span.toolName, canonicalPayload(span.input), canonicalPayload(span.output)]);
    const group = groups.get(key) ?? { toolName: span.toolName, count: 0, spanIds: [] };
    group.count += 1;
    group.spanIds.push(span.spanId);
    groups.set(key, group);
  }
  return [...groups.values()].filter((group) => group.count >= minRepeats).sort((a, b) => b.count - a.count);
}
