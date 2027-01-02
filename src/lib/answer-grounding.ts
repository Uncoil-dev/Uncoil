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

const TEXT_BLOCK = /^(?:text|output_text|thinking|redacted_thinking|reasoning)$/;
/** The words in a message's content, or null when it holds something else, such as a tool request. */
function contentText(content: unknown): string | null {
  if (typeof content === "string") return content;
  if (content == null) return "";
  if (!Array.isArray(content) || !content.every((block) => TEXT_BLOCK.test(String((block as { type?: unknown } | null)?.type)))) return null;
  return content.map((block) => (block as { text?: unknown }).text).filter((text) => typeof text === "string").join("\n");
}

/**
 * What the model said. The SDKs store a reply as the provider returned it: OpenAI's `choices`, a list of messages, or
 * Anthropic's content blocks. A reply that asks for a tool becomes its bare message, which toolCallOnly reads.
 */
export function replyText(output: string): string {
  let value: unknown;
  try { value = JSON.parse(output); } catch { return output; }
  const list = Array.isArray(value) ? value : (value as { choices?: unknown } | null)?.choices ?? [value];
  if (!Array.isArray(list) || !list.length) return output;
  type Message = { role?: unknown; content?: unknown; refusal?: unknown; tool_calls?: unknown; function_call?: unknown };
  const messages: Array<Message | null> = list.map((item) => (item as { message?: Message } | null)?.message ?? (item as Message | null));
  if (!messages.every((message) => message?.role === "assistant")) return Array.isArray(value) ? contentText(value) ?? output : output;
  const asks = messages.find((message) => (Array.isArray(message!.tool_calls) && message!.tool_calls.length) || message!.function_call);
  if (asks) return JSON.stringify(asks);
  const texts = messages.map((message) => (typeof message!.refusal === "string" ? message!.refusal : contentText(message!.content)));
  return texts.some((text) => text === null) ? output : texts.join("\n");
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

export const MODEL_TYPES = /^(llm|llm_call|generation|chat)$/i;
export const TOOL_TYPES = /^(tool|tool_call|function|retrieval|retriever)$/i;
const failed = (span: GroundingSpan) => span.spanType === "error" || Boolean(span.errorType) || Boolean(span.timedOut);
const usable = (span: GroundingSpan) => !failed(span) && !partialChunk(span) && Boolean(span.output?.trim()) && !isMaskedText(span.output!);

/**
 * The last dated model step that says something to the user, and the usable tool steps that started before it. A tool that
 * answers within the same millisecond counts too: the step that holds the final answer starts no tool.
 */
export function answerAndTools<S extends GroundingSpan>(spans: S[]) {
  const answer = spans.filter((s) => usable(s) && MODEL_TYPES.test(s.spanType ?? "") && !toolCallOnly(s.output!) && startTime(s) !== null)
    .sort((a, b) => startTime(a)! - startTime(b)!).at(-1);
  if (!answer) return null;
  const tools = spans.filter((s) => usable(s) && TOOL_TYPES.test(s.spanType ?? "") && startTime(s) !== null && startTime(s)! <= startTime(answer)!);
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
  // The amount is somewhere in the results after all: the other one is a limit or belongs to something else.
  if (claim.kind === "money" && found.tools.some((tool) => (tool.output!.match(FIGURE) ?? []).some((figure) => Math.round(Number(figure.replace(/,/g, "")) * 100) === claim.value))) return null;
  const { tool, fact } = matches[0]!;
  if (SCOPE_WORDS.test(fact.sentence) || fact.group !== claim.group || Math.abs(fact.value - claim.value) < 1e-9) return null;
  return { kind: claim.kind, tool, answer: found.answer, toolSentence: fact.sentence, answerSentence: claim.sentence };
}

// "I called track_package", "we've checked `get_inventory`": a first-person claim of using a named tool.
const USED_TOOL = /\b(?:I|[Ww]e)(?:'ve| have| just| also)?\s+(?:called|checked|used|ran|queried|invoked|looked (?:it )?up (?:in|with)|searched)\s+(?:the\s+)?`?([a-z][a-z0-9]*(?:_[a-z0-9]+)+|[a-z]+(?:[A-Z][a-z0-9]+)+)`?/g;

export type MissingTool<S extends GroundingSpan = GroundingSpan> = {
  tool: string; answer: S; certainty: "verified" | "suspected"; toolStepsRecorded: boolean;
};

/** Tool names the model asked for in outputs that only request tool calls, or null when no such output was recorded. */
function requestedTools(spans: GroundingSpan[]) {
  const outputs = spans.filter((s) => MODEL_TYPES.test(s.spanType ?? "") && s.output && toolCallOnly(s.output));
  if (!outputs.length) return null;
  return new Set(outputs.flatMap((s) => [...s.output!.matchAll(/"name"\s*:\s*"([^"]+)"/g)].map((m) => m[1]!.toLowerCase())));
}

/**
 * Does the final answer say it used a named tool that has no step in this run? "verified" needs the run to show the tool
 * was on offer (its definition is in a model input) and to record the model's tool requests without one for it.
 * Anything less is "suspected": the tool may run outside tracing.
 */
export function findMissingTool<S extends GroundingSpan>(spans: S[]): MissingTool<S> | null {
  const found = answerAndTools(spans);
  if (!found) return null;
  const ran = new Set(spans.map((s) => s.toolName?.toLowerCase()).filter(Boolean));
  const named = [...found.answer.output!.matchAll(USED_TOOL)].map((m) => m[1]!).find((name) => !ran.has(name.toLowerCase()));
  if (!named) return null;
  const key = named.toLowerCase();
  const offered = spans.some((s) => MODEL_TYPES.test(s.spanType ?? "") && s.input && new RegExp(`"name"\\s*:\\s*"${named}"`, "i").test(s.input));
  const requested = requestedTools(spans);
  const certainty = offered && requested !== null && !requested.has(key) ? "verified" : "suspected";
  return { tool: named, answer: found.answer, certainty, toolStepsRecorded: spans.some((s) => TOOL_TYPES.test(s.spanType ?? "")) };
}

const LINK = /https?:\/\/[^\s<>"'`)\]]+/g;
const CODE = /\b[A-Z0-9][A-Z0-9-]{7,}[A-Z0-9]\b/g;
const flat = (text: string) => text.replace(/\\/g, "").replace(/\s+/g, "").toLowerCase();

// Author-year citations inside brackets ("(Smith 2024, Lee 2023)") or with "et al.". The name is what must be found.
const CITE_GROUP = /[([]([^()[\]]*\b(?:19|20)\d{2}\b[^()[\]]*)[)\]]/g;
const CITE = /\b([A-Z][a-z]{2,})(?: et al\.?| (?:and|&) [A-Z][a-z]{2,})?,? (?:19|20)\d{2}\b/g;
const ET_AL = /\b([A-Z][a-z]{2,}) et al\.?,? \(?(?:19|20)\d{2}\b/g;
const NOT_NAMES = new Set(["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December", "Since", "From", "Until", "Before", "After", "During", "Spring", "Summer", "Autumn", "Fall", "Winter", "Version", "Release", "Year", "Fiscal", "The"]);

type Reference = { text: string; kind: "link" | "id" | "citation"; match: string };

/** Links, IDs such as order or tracking numbers (9+ capitals and digits with 2+ digits and a letter, or 10+ digits), and citations. */
function references(text: string): Reference[] {
  const links = [...text.matchAll(LINK)].map((m) => m[0].replace(/[.,;:!?]+$/, "")).map((link) => ({ text: link, kind: "link" as const, match: link.replace(/\/$/, "") }));
  const rest = text.replace(LINK, " ");
  const codes = [...rest.matchAll(CODE)].map((m) => m[0])
    .filter((code) => /^\d{10,}$/.test(code) || ((code.match(/\d/g) ?? []).length >= 2 && /[A-Z]/.test(code)))
    .map((code) => ({ text: code, kind: "id" as const, match: code }));
  const cited = [...[...rest.matchAll(CITE_GROUP)].flatMap((group) => [...group[1]!.matchAll(CITE)]), ...rest.matchAll(ET_AL)]
    .filter((m) => !NOT_NAMES.has(m[1]!)).map((m) => ({ text: m[0].trim(), kind: "citation" as const, match: m[1]! }));
  return [...links, ...codes, ...cited];
}

export type MadeUpReference<S extends GroundingSpan = GroundingSpan> = { reference: string; kind: Reference["kind"]; answer: S };

/**
 * Does the final answer give a link, an ID or a cited author that appears in no recorded input or output of the run? Needs the answer
 * step's own input (what the model was given) recorded and unmasked. A link also needs that input to hold a tool result
 * when tools ran first, which shows it is the whole context and not only the user's last message. Else null.
 */
export function findMadeUpReference<S extends GroundingSpan>(spans: S[]): MadeUpReference<S> | null {
  const found = answerAndTools(spans);
  const given = found?.answer.input?.trim();
  if (!found || !given || isMaskedText(given)) return null;
  const context = flat(given);
  const results = found.tools.map((tool) => flat(tool.output!).slice(0, 24)).filter((part) => part.length >= 8);
  // An input without the tool results may leave out the system prompt, where a link can live. An order or tracking
  // number can't come from there, so IDs still count when every earlier tool step recorded its output.
  const before = spans.filter((s) => TOOL_TYPES.test(s.spanType ?? "") && (startTime(s) ?? Infinity) <= startTime(found.answer)!);
  const wholeContext = !before.length || results.some((part) => context.includes(part));
  if (!wholeContext && before.length !== found.tools.length) return null;
  // What the run knew before answering: inputs up to the answer, and earlier tool and model outputs. Wrapper steps such as
  // the agent or run end often repeat the answer as their own output, so their outputs don't count.
  const at = startTime(found.answer)!;
  const seen = flat(spans.flatMap((s) => {
    const time = startTime(s);
    const earlier = s !== found.answer && time !== null && time <= at && (TOOL_TYPES.test(s.spanType ?? "") || MODEL_TYPES.test(s.spanType ?? ""));
    // A tool step with no usable time may have run before the answer, so its output counts as seen.
    const undatedTool = time === null && TOOL_TYPES.test(s.spanType ?? "");
    return [time === null || time <= at ? s.input ?? "" : "", earlier || undatedTool ? s.output ?? "" : ""];
  }).join(" "));
  const reference = references(found.answer.output!)
    .filter((ref) => wholeContext || ref.kind !== "link")
    .find((ref) => !seen.includes(flat(ref.match)));
  return reference ? { reference: reference.text, kind: reference.kind, answer: found.answer } : null;
}

// Outputs that say outright that nothing was found. An empty string does not count: capture may be off.
const NOTHING = /^(?:\[\s*\]|\{\s*\}|null|none|no (?:results?|matches|documents?|hits) found\.?|no results\.?|0 (?:results?|chunks?|documents?|hits|matches))$/i;
const RESULT_LISTS = ["results", "documents", "docs", "hits", "items", "chunks", "matches", "data"];
const ADMITS = /\b(?:couldn't|could not|can't|cannot|unable to|didn't find|did not find|don't have|do not have|not sure|no (?:results|information|documents|matches|data|record)|nothing (?:came up|was found|matched))\b/i;
const FIGURE = /\d+(?:[.,]\d+)*/g;

function foundNothing(output: string) {
  const text = output.trim();
  if (NOTHING.test(text)) return true;
  let value: unknown;
  try { value = JSON.parse(text); } catch { return false; }
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const lists = Object.entries(value).filter(([key, item]) => RESULT_LISTS.includes(key.toLowerCase()) && Array.isArray(item));
  return lists.length > 0 && lists.every(([, item]) => (item as unknown[]).length === 0);
}

export type EmptySearchAnswer<S extends GroundingSpan = GroundingSpan> = { answer: S; searches: S[]; figures: string[] };

/**
 * Did every tool step before the answer say it found nothing, while the answer still states at least two figures that
 * appear in no recorded input or output before it? Answers that admit nothing was found are left alone. The model may
 * know the figures from an unrecorded system prompt, so this is never more than suspected.
 */
export function findEmptySearchAnswer<S extends GroundingSpan>(spans: S[]): EmptySearchAnswer<S> | null {
  const found = answerAndTools(spans);
  if (!found || ADMITS.test(found.answer.output!)) return null;
  const at = startTime(found.answer)!;
  const searches = spans.filter((s) => TOOL_TYPES.test(s.spanType ?? "") && !failed(s) && (startTime(s) ?? Infinity) <= at);
  if (!searches.length || !searches.every((s) => s.output != null && foundNothing(s.output))) return null;
  // A tool step with no usable time may have run before the answer, so its text counts as known.
  const undated = (s: S) => startTime(s) === null && TOOL_TYPES.test(s.spanType ?? "");
  const known = spans.filter((s) => (startTime(s) ?? Infinity) <= at || undated(s))
    .map((s) => `${s.input ?? ""} ${(s !== found.answer && MODEL_TYPES.test(s.spanType ?? "")) || undated(s) ? s.output ?? "" : ""}`).join(" ");
  const seen = new Set(known.match(FIGURE) ?? []);
  const figures = [...new Set(found.answer.output!.match(FIGURE) ?? [])].filter((figure) => !seen.has(figure));
  return figures.length >= 2 ? { answer: found.answer, searches, figures } : null;
}
