import { refusedResult } from "./trace-facets.ts";

export type LoopSpan = { spanId: string; spanType: string; toolName?: string; input?: string; output?: string; errorType?: string; timedOut?: boolean };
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
// something new each time (polling, pagination) are not loops, so they are left out, and so is waiting for a job that
// answers "pending" until it is done. Steps come in start order.
export function findRepeatedToolCalls(spans: LoopSpan[], minRepeats = 3): RepeatedToolCall[] {
  const groups = new Map<string, RepeatedToolCall & { call: string }>();
  const lastResult = new Map<string, string>();
  for (const span of spans) {
    if (!span.toolName || (span.spanType !== "tool_call" && span.spanType !== "tool")) continue;
    // Without any text there is no telling whether two calls were the same.
    if (!span.input && !span.output) continue;
    const call = JSON.stringify([span.toolName, canonicalPayload(span.input)]);
    const key = JSON.stringify([call, canonicalPayload(span.output)]);
    if (!span.errorType && !span.timedOut) lastResult.set(call, key);
    const group = groups.get(key) ?? { toolName: span.toolName, count: 0, spanIds: [], call };
    group.count += 1;
    group.spanIds.push(span.spanId);
    groups.set(key, group);
  }
  return [...groups].filter(([key, group]) => group.count >= minRepeats && (lastResult.get(group.call) ?? key) === key)
    .map(([, { toolName, count, spanIds }]) => ({ toolName, count, spanIds })).sort((a, b) => b.count - a.count);
}

type StuckSpan = LoopSpan & { parentSpanId?: string; modelId?: string; createdAt?: string };

/** The note an agent loop returns when it runs out of steps: "Stopped after 25 steps", "Agent stopped due to max iterations." */
const LIMIT_NOTE = /\b(?:stopped|stopping|ended|halted|gave up|giving up)\b.{0,30}\b(?:\d+|max(?:imum)?|limit of)\b.{0,20}\b(?:steps?|turns?|iterations?|rounds?|tool calls?|time limit)\b|\b(?:max(?:imum)?|step|turn|iteration|recursion|tool[- ]call)\b.{0,30}\b(?:limit|steps|turns|iterations|rounds|tool calls)\b.{0,20}\b(?:reached|exceeded|hit)\b|\b(?:reached|exceeded|hit)\b.{0,20}\b(?:max(?:imum)?|step|turn|iteration|recursion|tool[- ]call)\b.{0,20}\b(?:limit|steps|turns|iterations|rounds|tool calls)\b/i;
const MAX_NOTE = 300;
/** A result that says the work is not done yet. Asking again is right, and the run may leave the job to finish by itself. */
const NOT_DONE_YET = /\b(?:pending|queued|running|in[_ ]progress|processing|waiting)\b/i;
const MODEL_TYPES = new Set(["llm", "llm_call", "generation", "chat", "model"]);

/**
 * The repeated call a run was still making when it ended, in a run that raised no error. `limit` is true when the
 * run's own result says that it ran out of steps, and false when it ended on an error text or with no answer at all.
 * A run that answered after the repeats is not stuck, and neither is waiting for a job that gets done. Steps come in start order.
 */
export function findStuckEnding(spans: StuckSpan[]): (RepeatedToolCall & { limit: boolean }) | null {
  const isTool = (span: StuckSpan) => Boolean(span.toolName) && (span.spanType === "tool_call" || span.spanType === "tool");
  const lastTools = new Set(spans.filter(isTool).slice(-2).map((span) => span.spanId));
  const loop = findRepeatedToolCalls(spans).find((group) => lastTools.has(group.spanIds.at(-1)!));
  if (!loop) return null;
  // Without its closing step the run may still be going.
  const end = spans.findLast((span) => span.spanType === "run_end" && !span.parentSpanId);
  if (!end) return null;
  const result = end.output?.trim() ?? "";
  if (result.length <= MAX_NOTE && LIMIT_NOTE.test(result)) return { ...loop, limit: true };
  if (NOT_DONE_YET.test(spans.find((span) => span.spanId === loop.spanIds[0])?.output ?? "")) return null;
  // An answer can come from a last call that was not recorded, and a tool can hand in the result.
  if (result && !refusedResult(result)) return null;
  const at = (id: string) => spans.findIndex((span) => span.spanId === id);
  const [from, to] = [at(loop.spanIds[0]), at(loop.spanIds.at(-1)!)];
  const models = spans.flatMap((span, index) => (MODEL_TYPES.has(span.spanType) || (span.modelId && !span.toolName) ? [index] : []));
  if (models.some((index) => index > to)) return null;
  // Code that calls a tool several times by itself is not an agent going round: a model has to ask for it in between.
  const askedAgain = models.some((index) => index > from);
  return askedAgain || (!models.length && refusedResult(result)) ? { ...loop, limit: false } : null;
}
