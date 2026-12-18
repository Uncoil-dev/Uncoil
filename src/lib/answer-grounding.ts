/**
 * Compares the final answer of a run with what its tools returned, using text rules only (no model call).
 * Each check stays silent unless the trace itself shows the problem, so a run with missing or masked text
 * gets no finding: that is "not enough evidence", never "fine" and never "wrong".
 */
import { isMaskedText } from "./masked-text.ts";

export type GroundingSpan = {
  spanId: string; spanType?: string; toolName?: string; input?: string | null; output?: string | null;
  errorType?: string; timedOut?: boolean; createdAt?: string; isStreamChunk?: boolean | number; streamFinal?: boolean | number;
};

/** Start time in ms, or null when the step has no usable timestamp. ClickHouse times have no zone and are UTC. */
export function startTime(span: { createdAt?: string }): number | null {
  const value = span.createdAt?.trim();
  if (!value) return null;
  const parsed = Date.parse(value.includes("T") ? value : `${value.replace(" ", "T")}Z`);
  return Number.isFinite(parsed) ? parsed : null;
}

/** A streamed step is sent in parts; only the part marked final holds the whole output. */
export function partialChunk(span: Pick<GroundingSpan, "isStreamChunk" | "streamFinal">) {
  return Boolean(Number(span.isStreamChunk)) && span.streamFinal != null && !Number(span.streamFinal);
}

/** Model output that only asks for tool calls (OpenAI tool_calls, Anthropic tool_use blocks) and says nothing to the user. */
export function toolCallOnly(output: string) {
  let value: unknown;
  try { value = JSON.parse(output); } catch { return false; }
  const call = (item: unknown) => !!item && typeof item === "object" && (/^(tool_use|tool_call|function_call|function)$/.test(String((item as { type?: unknown }).type)) || typeof (item as { function?: unknown }).function === "object");
  if (Array.isArray(value)) return value.length > 0 && value.every(call);
  if (!value || typeof value !== "object") return false;
  const message = value as { content?: unknown; tool_calls?: unknown; function_call?: unknown };
  const content = Array.isArray(message.content) ? message.content.filter((item) => !call(item)) : message.content;
  return (!!message.tool_calls || !!message.function_call || (Array.isArray(message.content) && message.content.length > 0)) &&
    (content == null || content === "" || (Array.isArray(content) && !content.length));
}

const MODEL_TYPES = /^(llm|llm_call|generation|chat)$/i;
const TOOL_TYPES = /^(tool|tool_call|function)$/i;
const failed = (span: GroundingSpan) => span.spanType === "error" || Boolean(span.errorType) || Boolean(span.timedOut);
const usable = (span: GroundingSpan) => !failed(span) && !partialChunk(span) && Boolean(span.output?.trim()) && !isMaskedText(span.output!);

/** The last dated model step that says something to the user, and the usable tool steps that started before it. */
export function answerAndTools<S extends GroundingSpan>(spans: S[]) {
  const answer = spans.filter((s) => usable(s) && MODEL_TYPES.test(s.spanType ?? "") && !toolCallOnly(s.output!) && startTime(s) !== null)
    .sort((a, b) => startTime(a)! - startTime(b)!).at(-1);
  if (!answer) return null;
  const tools = spans.filter((s) => usable(s) && TOOL_TYPES.test(s.spanType ?? "") && startTime(s) !== null && startTime(s)! < startTime(answer)!);
  return { answer, tools };
}

const WORDS_IGNORED = new Set(["the", "a", "an", "of", "to", "for", "and", "or", "is", "are", "be", "within", "in", "on", "your", "you", "we", "our", "it", "this", "that", "with", "from", "by", "at", "as", "can", "will", "have", "has", "up", "after", "before", "day", "days", "week", "weeks", "hour", "hours", "month", "months", "year", "years", "policy", "allows", "allow"]);
const SCOPE_WORDS = /\b(except|unless|excluding|exclude|only|if|when|depending|varies|may|members?|premium|enterprise|sale|damaged|custom|different|region|eu|uk|us|international|digital|subscription)\b/i;
// A price next to these words is a different figure from the item price (a fee, a discount, a monthly rate).
const MONEY_SCOPE = /\b(shipping|delivery|tax|vat|discount|coupon|off|fee|fees|plus|including|incl|per|each|monthly|annual|yearly|deposit|save|saving|refund(?:ed)?|used to|instead|two|three|four|five|both|pair|dozen|together|combined|altogether)\b/i;
const PRICE_WORDS = /\b(costs?|price[ds]?|priced|charge[ds]?|pay|total|amount)\b/i;
const PRICE_FIELD = /"(price|amount|total|cost)"\s*:/i;
const SENTENCES = /(?<=[.!?\n])\s+/;

type Fact = { kind: "duration" | "money"; value: number; group: string; sentence: string; subject: Set<string>; keyed: boolean };

function subjectWords(sentence: string) {
  return new Set((sentence.toLowerCase().match(/[a-z]{3,}/g) ?? []).map((word) => word.replace(/(ing|ed|es|s)$/, "")).filter((word) => !WORDS_IGNORED.has(word)));
}

/** Hour, day and week compare in days; month and year compare in months. A day count never compares with a month count. */
const UNITS: Record<string, [string, number]> = { hour: ["days", 1 / 24], day: ["days", 1], week: ["days", 7], month: ["months", 1], year: ["months", 12] };
const CURRENCY: Record<string, string> = { "$": "USD", usd: "USD", dollar: "USD", dollars: "USD", "€": "EUR", eur: "EUR", euro: "EUR", euros: "EUR", "£": "GBP", gbp: "GBP" };
const MONEY = /(?:([$€£])\s?|\b(USD|EUR|GBP)\s?)(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?\b|\b(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?\s?(USD|EUR|GBP|dollars?|euros?)\b/gi;

function facts(text: string): Fact[] {
  const found: Fact[] = [];
  for (const sentence of text.split(SENTENCES)) {
    const base = { sentence: sentence.trim().slice(0, 200), subject: subjectWords(sentence), keyed: PRICE_FIELD.test(sentence) };
    for (const match of sentence.matchAll(/\b(\d+(?:\.\d+)?)[\s-]*(hour|day|week|month|year)s?\b/gi)) {
      const [group, size] = UNITS[match[2]!.toLowerCase()]!;
      found.push({ ...base, kind: "duration", value: Number(match[1]) * size, group });
    }
    for (const match of sentence.matchAll(MONEY)) {
      const symbol = (match[1] ?? match[2] ?? match[7] ?? "").toLowerCase();
      const whole = Number((match[3] ?? match[5] ?? "0").replace(/,/g, ""));
      const cents = Number(((match[4] ?? match[6] ?? "") + "00").slice(0, 2));
      found.push({ ...base, kind: "money", value: whole * 100 + cents, group: CURRENCY[symbol] ?? symbol });
    }
  }
  return found;
}

const numbersIn = (sentence: string) => (sentence.match(/\d+(?:[.,]\d+)*/g) ?? []).length;

/** True when the tool fact and the answer fact are about the same thing, so a different value is worth a look. */
function sameSubject(fact: Fact, claim: Fact) {
  if ([...fact.subject].filter((word) => claim.subject.has(word)).length >= 2) return true;
  return claim.kind === "money" && fact.keyed && PRICE_WORDS.test(claim.sentence);
}

export type ValueMismatch<S extends GroundingSpan = GroundingSpan> = {
  kind: "duration" | "money"; tool: S; answer: S; toolSentence: string; answerSentence: string;
};

/**
 * Does the final answer state a time limit or a price that differs from the one a tool returned for the same thing?
 * Returns a finding only when the answer states exactly one such value, exactly one earlier tool value matches it
 * by subject, the units compare, and neither sentence narrows the rule (exceptions, plans, regions, fees). Else null.
 */
export function findValueMismatch<S extends GroundingSpan>(spans: S[]): ValueMismatch<S> | null {
  const found = answerAndTools(spans);
  if (!found) return null;
  const said = facts(found.answer.output!);
  if (said.length !== 1) return null;
  const claim = said[0]!;
  if (SCOPE_WORDS.test(claim.sentence) || (claim.kind === "money" && (MONEY_SCOPE.test(claim.sentence) || numbersIn(claim.sentence) > 1))) return null;
  const matches = found.tools.flatMap((tool) => facts(tool.output!).map((fact) => ({ tool, fact })))
    .filter(({ fact }) => fact.kind === claim.kind && sameSubject(fact, claim));
  if (matches.length !== 1) return null;
  const { tool, fact } = matches[0]!;
  if (SCOPE_WORDS.test(fact.sentence) || fact.group !== claim.group || Math.abs(fact.value - claim.value) < 1e-9) return null;
  return { kind: claim.kind, tool, answer: found.answer, toolSentence: fact.sentence, answerSentence: claim.sentence };
}
