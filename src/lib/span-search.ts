export type SearchableSpan = {
  spanId: string;
  parentSpanId: string;
  spanType: string;
  toolName: string;
  modelId: string;
  errorMessage: string;
};

export type SpanSearchResult = {
  /** False when the query is blank, in which case every span is visible. */
  active: boolean;
  /** Span ids that match, in the input order. */
  matches: string[];
  /** Matching spans plus all of their ancestors. */
  visible: Set<string>;
};

function matchesQuery(span: SearchableSpan, needle: string): boolean {
  return [span.spanType, span.toolName, span.modelId, span.errorMessage].some((field) =>
    (field ?? "").toLowerCase().includes(needle),
  );
}

/**
 * Finds spans whose type, tool name, model or error text contains the query
 * (case-insensitive). Ancestors of every match stay visible so a hit keeps its
 * place in the tree; the parent walk stops on cycles in malformed data.
 */
export function searchSpans(spans: SearchableSpan[], query: string): SpanSearchResult {
  const needle = query.trim().toLowerCase();
  if (!needle) return { active: false, matches: [], visible: new Set(spans.map((s) => s.spanId)) };

  const byId = new Map(spans.map((s) => [s.spanId, s]));
  const matches: string[] = [];
  const visible = new Set<string>();
  for (const span of spans) {
    if (!matchesQuery(span, needle)) continue;
    matches.push(span.spanId);
    let current: SearchableSpan | undefined = span;
    while (current && !visible.has(current.spanId)) {
      visible.add(current.spanId);
      current = current.parentSpanId ? byId.get(current.parentSpanId) : undefined;
    }
  }
  return { active: true, matches, visible };
}

/**
 * Splits text into [before, match, after] around the first case-insensitive hit. Lower-casing can
 * change a character's length (for example "İ"), so offsets are mapped back to the original text.
 */
export function splitMatch(text: string, query: string): [string, string, string] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [text, "", ""];
  let lowered = "";
  const origin: number[] = [];
  for (let i = 0; i < text.length; ) {
    const codePoint = text.codePointAt(i) as number;
    const char = String.fromCodePoint(codePoint);
    const lower = char.toLowerCase();
    for (let k = 0; k < lower.length; k++) origin.push(i);
    lowered += lower;
    i += char.length;
  }
  const index = lowered.indexOf(needle);
  if (index < 0) return [text, "", ""];
  const start = origin[index];
  const lastOrigin = origin[index + needle.length - 1];
  const end = lastOrigin + String.fromCodePoint(text.codePointAt(lastOrigin) as number).length;
  return [text.slice(0, start), text.slice(start, end), text.slice(end)];
}

/**
 * Keeps a match cursor valid when the match list changes length (for example while a run is
 * still streaming spans): clamps to the last match, or null when nothing matches.
 */
export function clampCursor(cursor: number | null, count: number): number | null {
  if (cursor === null || count <= 0) return null;
  return Math.min(cursor, count - 1);
}
