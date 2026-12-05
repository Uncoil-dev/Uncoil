export type LoopSpan = { spanId: string; spanType: string; toolName?: string; input?: string; output?: string };
export type RepeatedToolCall = { toolName: string; count: number; spanIds: string[] };

// Canonical form of a payload: JSON is re-serialised with sorted keys so key order and whitespace do not matter.
function normalize(payload: string | undefined): string {
  const text = (payload ?? "").trim();
  try {
    return JSON.stringify(sortKeys(JSON.parse(text)));
  } catch {
    return text;
  }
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
    const key = JSON.stringify([span.toolName, normalize(span.input), normalize(span.output)]);
    const group = groups.get(key) ?? { toolName: span.toolName, count: 0, spanIds: [] };
    group.count += 1;
    group.spanIds.push(span.spanId);
    groups.set(key, group);
  }
  return [...groups.values()].filter((group) => group.count >= minRepeats).sort((a, b) => b.count - a.count);
}
