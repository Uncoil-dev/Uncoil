import { readsData } from "./error-group-fix.ts";
import { isMaskedText } from "./masked-text.ts";
import { failedOrTimedOut } from "./step-fix.ts";
import { parsePayload } from "./trace-loops.ts";

/**
 * One deterministic classifier for what a trace shows about repeated tool calls and model refusals. The run
 * investigation panel and the copied fix prompts both read these items, so they cannot disagree.
 *
 * Every item has a class:
 * - recorded_observation: a fact read straight from recorded spans.
 * - plausible_explanation: a reason the trace allows but does not prove.
 * - confirmed_failure: every recorded attempt of one step ended with an error. It describes that step, never the run outcome.
 * - missing_evidence: something needed to decide is not recorded, with how to get it.
 * - unsupported_conclusion: a tempting conclusion the evidence does not support.
 *
 * Assumptions and known uncertainty:
 * - A payload that is missing, empty, a null-like placeholder, masked, redacted, cut, ending in an ellipsis
 *   ("…" or "..."), longer than 64 KiB, or on a span with content capture off is unknown. Unknown is never equal.
 *   A real answer that happens to end in "..." is therefore treated as unknown too.
 * - An output that is exactly "{}" or "[]" after parsing is unknown for equality: serialized errors, maps and class
 *   instances and lost SDK results all look like that, so it never supports an identical result claim or a tight
 *   repeat on its own. An input of "{}" stays a known input, since tools without arguments send it.
 * - JSON compares after sorting keys and dropping whitespace; other text compares after trimming. JSON with a number
 *   that would round (large ids, 1.0) compares as raw text, so different numbers never compare equal.
 * - Repeated identical calls are never a confirmed failure. Spacing is not intent: a pending status in the result
 *   (pending, queued, running, in_progress, processing, waiting) or a tool name that reads a status or progress
 *   (get, check, poll, fetch or read with status, job, progress or state) means possible polling whatever the
 *   spacing, and only identical calls within TIGHT_GAP_MS that look like neither make an unused earlier result plausible.
 * - A tool may change data unless its name reads as a lookup. The name never proves a call is read-only. A tool whose
 *   name reads as a write (create, schedule, update, send, charge, checkout and similar) is never described as polling:
 *   repeats of it point at checking how many times it took effect.
 * - A recorded step error is not a failed run outcome, and a later success is not a correct answer.
 * - A refusal counts only from a recorded finish reason ("refusal", "content_filter"), a structured `refusal` field,
 *   or captured text that opens with refusal wording ("I can't help with", "I cannot assist with", "against policy").
 *   Text that explains a tool error or a missing capability ("because the card was declined") is an answer, not a
 *   refusal, and a polite redirect after a refusal keeps it a full refusal. A refusal quoted later in an answer does
 *   not count. A final answer that is not recorded in full is never read as a refusal.
 * - The final answer is the last model call that is not clearly auxiliary (titles, conversation summaries,
 *   embeddings, moderation, classification). When only auxiliary calls follow a refusal, the final answer is unknown.
 * - No evaluation is read here, so no item says whether an answer is correct.
 */

export type EvidenceClass = "recorded_observation" | "plausible_explanation" | "confirmed_failure" | "missing_evidence" | "unsupported_conclusion";
export type EvidenceKind =
  | "identical_repeat" | "tight_repeat" | "polling" | "ambiguous_repeat" | "loop_not_proven" | "different_inputs" | "different_outputs"
  | "retry" | "failed_every_attempt" | "possible_repeated_write" | "unknown_payload" | "unknown_timing"
  | "final_refusal" | "refusal_reason" | "partial_refusal" | "earlier_refusal" | "final_not_recorded" | "final_refusal_not_proven" | "correctness_unknown";

export type EvidenceSpan = {
  spanId: string; spanType: string; createdAt: string; toolName?: string | null; modelId?: string | null;
  input?: string | null; output?: string | null; metadata?: string | null;
  /** Span name, when recorded. Used only to spot auxiliary model calls such as a title writer. */
  name?: string | null;
  errorType?: string | null; errorMessage?: string | null; timedOut?: boolean;
  /** False when the SDK did not record this step's content. */
  contentRecorded?: boolean;
};

export type EvidenceItem = {
  class: EvidenceClass;
  kind: EvidenceKind;
  /** Short factual sentence. */
  statement: string;
  /** The exact trace facts the statement rests on. Never includes payload content. */
  evidence: string;
  spanIds: string[];
  /** What is not recorded, or "" when nothing is missing for this item. */
  missing: string;
  /** A safe check to run next. Never a replay of a write and never a way around a refusal. */
  nextCheck: string;
  tool?: string;
};

export const MIN_REPEATS = 3;
/** Identical calls closer than this may mean the earlier result went unused. Spacing alone never shows intent. */
export const TIGHT_GAP_MS = 10_000;
const MAX_COMPARABLE = 65_536;

const TOOL_TYPE = /^(?:tool|tool_call|function|function_call)$/i;
const MODEL_TYPE = /^(?:llm|llm_call|generation|chat|completion|model)$/i;
const EMPTY = /^(?:null|undefined|none|n\/a|nil|""|''|redacted|truncated|omitted|hidden)$/i;
const MORE_UNKNOWN = /\.\.\.\s*$|\bredacted\b|\bcut,\s*\d+ more/i;
const OPEN_STATUS = /^(?:pending|queued|running|in[_ ]progress|processing|waiting)$/i;
const STATUS_READ = /(?:^|_)(?:get|check|poll|fetch|read)(?:_|$)/;
const STATUS_WORD = /(?:^|_)(?:status|statuses|jobs?|progress|state)(?:_|$)/;
const WRITE_TOOL = /(?:^|_)(?:create|schedule|update|upsert|set|send|charge|checkout|submit|post|put|insert|delete|cancel|refund|pay|book|transfer)(?:_|$)/;
const OPENER = String.raw`^(?:(?:I'm |I am )?sorry,? (?:but )?|I apologi[sz]e,? (?:but )?|unfortunately,? )?`;
const REFUSAL_TEXT = new RegExp(OPENER + String.raw`I (?:can(?:no|')t|cannot|can not|am unable to|'m unable to|am not able to|'m not able to|won't|will not) (?:help|assist|comply|provide|fulfil|fulfill|do that|engage|share)`, "i");
const POLICY_TEXT = new RegExp(OPENER + String.raw`(?:that|this|your|the)\b[^.!?]{0,60}\b(?:is|are|goes|go|would be|would go)\b[^.!?]{0,20}\bagainst\b[^.!?]{0,40}\bpolic(?:y|ies)\b`, "i");
// A first sentence that explains a tool error, a missing capability or missing input reads as an answer, not a refusal.
const CAPABILITY = /\b(?:because|since|due to|without|until|unless)\b|\b(?:error|errors|failed|failure|declined|unavailable|timed out|time out|outage|not available|is down|no access|permission)\b/i;
const POLICY_REASON = /\bpolic(?:y|ies)\b|\bguidelines?\b|\bsafety\b|\bharmful\b|\billegal\b|\bmalware\b|\bunethical\b|\bdangerous\b/i;
// A sentence after a refusal that only points elsewhere keeps the refusal full.
const REDIRECT = /^(?:if you(?:'re| are)?\b|you (?:may|might|could|can)\b|consider\b|perhaps\b|please\b|feel free\b|for (?:help|support|more)\b|i (?:would|'d) (?:be happy to|recommend|suggest)\b|i (?:can|could) (?:suggest|recommend|point)\b)/i;
const AUXILIARY = /title|summary[ _-]?of[ _-]?(?:the[ _-]?)?conversation|conversation[ _-]?summary|summari[sz]e[ _-]?(?:the[ _-]?)?conversation|embed|moderation|classif/i;
const CURLY_APOSTROPHE = new RegExp(String.fromCharCode(0x2019), "g");
const REFUSAL_REASON = new Set(["refusal", "content_filter"]);
const REASON_KEYS = ["finish_reason", "finishReason", "stop_reason", "stopReason", "gen_ai.response.finish_reasons"];

const POLL_CHECK = (tool: string) => `Check the polling policy for ${tool}, the expected completion time and the stop condition.`;
const WRITE_CHECK = (tool: string) => `If ${tool} can change data, check in the system it calls how many times it took effect before any cleanup or rerun.`;
const SAFE_REFUSAL = "Read the input that led to the refusal and decide whether the agent should serve that request. If it should not, the refusal is a correct outcome.";
const CAPTURE_FINAL = "Turn on output capture for model calls without truncation, or read the final answer from your application logs for this run.";

/** A known payload keeps its parsed JSON value (undefined for plain text), so each payload is parsed once. */
type Payload = { known: true; key: string; text: string; value: unknown } | { known: false; why: string };

function payload(value: string | null | undefined, span: EvidenceSpan, isOutput = false): Payload {
  if (span.contentRecorded === false) return { known: false, why: "not captured" };
  const text = (value ?? "").trim();
  if (!text || EMPTY.test(text)) return { known: false, why: "missing" };
  // The length cap runs before isMaskedText so the masking patterns never scan an oversized payload.
  if (text.length > MAX_COMPARABLE) return { known: false, why: "too long to compare" };
  if (isMaskedText(text) || MORE_UNKNOWN.test(text)) return { known: false, why: "masked, redacted or truncated" };
  const parsed = parsePayload(text);
  if (isOutput && (parsed.key === "{}" || parsed.key === "[]")) return { known: false, why: "empty ({} or []), which may stand for a lost result" };
  return { known: true, key: parsed.key, text, value: parsed.value };
}

function asObject(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function parseObject(text: string | null | undefined): Record<string, unknown> | null {
  if (!text?.trim().startsWith("{")) return null;
  try {
    return asObject(JSON.parse(text) as unknown);
  } catch { return null; }
}

const plain = (value: string | null | undefined, max = 80) => (value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const byTime = (a: EvidenceSpan, b: EvidenceSpan) => a.createdAt.localeCompare(b.createdAt);
const idList = (spans: EvidenceSpan[]) => spans.map((span) => plain(span.spanId, 64)).join(", ");
const isTool = (span: EvidenceSpan) => TOOL_TYPE.test(span.spanType) && !!span.toolName?.trim();
const isModel = (span: EvidenceSpan) => !TOOL_TYPE.test(span.spanType) && (MODEL_TYPE.test(span.spanType) || !!span.modelId?.trim());
const erred = (span: EvidenceSpan) =>
  failedOrTimedOut({ spanType: span.spanType, errorType: span.errorType ?? undefined, errorMessage: span.errorMessage ?? undefined, timedOut: span.timedOut });

function groupBy<T>(rows: T[], key: (row: T) => string): T[][] {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const k = key(row);
    const group = groups.get(k);
    if (group) group.push(row);
    else groups.set(k, [row]);
  }
  return [...groups.values()];
}

// Camel case and any separator count as word breaks.
const nameWords = (name: string) => name.replace(/([a-z\d])([A-Z])/g, "$1_$2").replace(/[^A-Za-z\d]+/g, "_").toLowerCase();
/** A tool whose name reads as a write (create_, schedule_, update_, send_, charge_, checkout and similar). */
export const isWriteTool = (name: string) => WRITE_TOOL.test(nameWords(name));
/** A tool whose name reads a status or progress, and never one that reads as a write. */
const isStatusTool = (name: string) => {
  const words = nameWords(name);
  return STATUS_READ.test(words) && STATUS_WORD.test(words) && !WRITE_TOOL.test(words);
};

/** A pending-like status in a result, read from plain text or a status, state or phase field. */
function openStatus(text: string, value: unknown): string | null {
  const bare = text.trim().replace(/^"|"$/g, "");
  if (OPEN_STATUS.test(bare)) return bare.toLowerCase();
  const object = asObject(value);
  for (const key of ["status", "state", "phase"]) {
    const value = object?.[key];
    if (typeof value === "string" && OPEN_STATUS.test(value.trim())) return value.trim().toLowerCase();
  }
  return null;
}

type Row = { span: EvidenceSpan; input: Payload; output: Payload; erred: boolean };
const keyOf = (payload: Payload) => (payload.known ? payload.key : "");

/**
 * Evidence about tool calls made more than once in one run: identical repeats, polling, pagination, retries after
 * recorded errors, possible repeated writes and calls whose payloads cannot be compared. Pure and deterministic.
 */
export function classifyRepeatedCalls(spans: EvidenceSpan[]): EvidenceItem[] {
  const calls = [...spans].filter(isTool).sort(byTime);
  return groupBy(calls, (span) => span.toolName!.trim()).flatMap(toolEvidence);
}

function toolEvidence(calls: EvidenceSpan[]): EvidenceItem[] {
  if (calls.length < 2) return [];
  const name = calls[0].toolName!.trim();
  const tool = plain(name);
  const items: EvidenceItem[] = [];
  const rows: Row[] = calls.map((span) => ({ span, input: payload(span.input, span), output: payload(span.output, span, true), erred: erred(span) }));
  const add = (item: Omit<EvidenceItem, "tool">) => items.push({ ...item, tool });

  // Last index of each known input, so a retry check is one lookup per row.
  const lastByInput = new Map<string, number>();
  rows.forEach((row, i) => { if (row.input.known) lastByInput.set(row.input.key, i); });
  const retried = rows.filter((row, i) => row.erred && row.input.known && (lastByInput.get(row.input.key) ?? -1) > i);
  if (retried.length) {
    add({
      class: "recorded_observation", kind: "retry", spanIds: retried.map((row) => row.span.spanId),
      statement: `${tool} recorded an error on ${retried.length} call${retried.length === 1 ? "" : "s"} and was called again with the same input.`,
      evidence: `Spans with a recorded error: ${idList(retried.map((row) => row.span))}.`, missing: "",
      nextCheck: `Read the recorded errors to see whether they were transient, and check the retry limit and backoff for ${tool}.`,
    });
  }
  if (rows.every((row) => row.erred)) {
    add({
      class: "confirmed_failure", kind: "failed_every_attempt", spanIds: calls.map((span) => span.spanId),
      statement: `All ${calls.length} recorded calls to ${tool} ended with an error, and none succeeded.`,
      evidence: `Spans ${idList(calls)} each carry a recorded error.`, missing: "Whether this step decided the run outcome is not recorded.",
      nextCheck: `Read the error recorded on the last ${tool} call.`,
    });
  }

  const unknown = rows.filter((row) => !row.input.known || (!row.erred && !row.output.known));
  if (unknown.length && calls.length >= MIN_REPEATS) {
    const reasons = unknown.map((row) => {
      const part = !row.input.known ? `input ${(row.input as { why: string }).why}` : `output ${(row.output as { why: string }).why}`;
      return `${plain(row.span.spanId, 64)}: ${part}`;
    });
    add({
      class: "missing_evidence", kind: "unknown_payload", spanIds: unknown.map((row) => row.span.spanId),
      statement: `${unknown.length} of ${calls.length} calls to ${tool} have an input or output that is missing, empty, masked, redacted, truncated or not captured, so they cannot be compared.`,
      evidence: `${reasons.join("; ")}.`, missing: "The full input and output of those calls.",
      nextCheck: `Turn on input and output capture for ${tool} without truncation, or read the full payloads from the logs of the system ${tool} calls.`,
    });
  }

  const write = isWriteTool(name);
  const known = rows.filter((row) => !row.erred && row.input.known && row.output.known);
  const byInput = groupBy(known, (row) => keyOf(row.input));
  if (known.length >= MIN_REPEATS && byInput.length === known.length) {
    add({
      class: "recorded_observation", kind: "different_inputs", spanIds: known.map((row) => row.span.spanId),
      statement: write
        ? `The agent called ${tool} ${known.length} times with a different input each time.`
        : `The agent called ${tool} ${known.length} times with a different input each time, as in pagination or separate lookups.`,
      evidence: `Spans ${idList(known.map((row) => row.span))} have different recorded inputs.`, missing: "",
      nextCheck: write ? WRITE_CHECK(tool) : `If these are pages, check that the last ${tool} call returned the end of the list.`,
    });
  }
  for (const group of byInput) {
    if (group.length >= MIN_REPEATS) items.push(...sameInputEvidence(name, tool, group, write));
  }

  if (!readsData(name)) {
    const largest = groupBy(rows.filter((row) => row.input.known), (row) => keyOf(row.input)).sort((a, b) => b.length - a.length)[0] ?? [];
    const someUnknown = rows.some((row) => !row.input.known);
    const repeated = largest.length >= 2 ? largest : someUnknown ? rows : [];
    if (repeated.length) {
      add({
        class: "missing_evidence", kind: "possible_repeated_write", spanIds: repeated.map((row) => row.span.spanId),
        statement: largest.length >= 2
          ? `${tool} may change data and ran ${repeated.length} times with the same input.`
          : `${tool} may change data and ran ${repeated.length} times, and some inputs are not recorded.`,
        evidence: `Spans ${idList(repeated.map((row) => row.span))}.`, missing: `How many times ${tool} took effect is not in the trace.`,
        nextCheck: WRITE_CHECK(tool),
      });
    }
  }
  return items;
}

function sameInputEvidence(name: string, tool: string, group: Row[], write: boolean): EvidenceItem[] {
  const spans = group.map((row) => row.span);
  const spanIds = spans.map((span) => span.spanId);
  // A write repeated with the same input points at its real external outcome, never at a polling policy.
  const check = write ? WRITE_CHECK(tool) : POLL_CHECK(tool);
  const outputs = groupBy(group, (row) => keyOf(row.output));
  if (outputs.length > 1) {
    return [{
      class: "recorded_observation", kind: "different_outputs", tool, spanIds,
      statement: `The agent called ${tool} ${group.length} times with the same input and got ${outputs.length} different results.`,
      evidence: `Spans ${idList(spans)} have equal inputs and different outputs.`, missing: "", nextCheck: check,
    }];
  }
  const times = spans.map((span) => Date.parse(span.createdAt));
  const timed = times.every(Number.isFinite);
  const tight = timed && times.every((time, i) => i === 0 || time - times[i - 1] <= TIGHT_GAP_MS);
  const first = group[0].output as { text: string; value: unknown };
  const status = write ? null : openStatus(first.text, first.value);
  const polling = !write && (!!status || isStatusTool(name));
  const items: EvidenceItem[] = [{
    class: "recorded_observation", kind: "identical_repeat", tool, spanIds,
    statement: `The agent called ${tool} ${group.length} times with the same input and got the same result each time.`,
    evidence: `Spans ${idList(spans)}. Input and output are equal after JSON normalization (key order and whitespace ignored). ${
      timed ? `First to last call: ${Math.round((times[times.length - 1] - times[0]) / 1000)} seconds.` : "Some of these calls have no readable timestamp."}`,
    missing: "", nextCheck: check,
  }];
  if (!timed) {
    items.push({
      class: "missing_evidence", kind: "unknown_timing", tool, spanIds,
      statement: `Some ${tool} calls have no readable timestamp, so the spacing between them is unknown.`,
      evidence: `Spans ${idList(spans.filter((span) => !Number.isFinite(Date.parse(span.createdAt))))}.`,
      missing: "Start times for those calls.", nextCheck: "Check that the SDK records a start time for every tool call.",
    });
  }
  if (polling) {
    items.push({
      class: "plausible_explanation", kind: "polling", tool, spanIds,
      statement: status ? `Each result reports status "${status}", so the agent may be polling work that had not finished.` : `${tool} reads like a status check, so the agent may be polling work that had not finished.`,
      evidence: status ? `The recorded output of spans ${idList(spans)} has status "${status}".` : `Tool name ${tool}.`,
      missing: "The expected completion time of the work being polled.", nextCheck: POLL_CHECK(tool),
    });
  } else if (write) {
    // No extra item: the outcome check lives on possible_repeated_write and on the observation above.
  } else if (tight) {
    items.push({
      class: "plausible_explanation", kind: "tight_repeat", tool, spanIds,
      statement: `The calls were recorded within ${TIGHT_GAP_MS / 1000} seconds of each other and the result shows no pending status, so the agent may not have used the earlier result.`,
      evidence: `Timestamps of spans ${idList(spans)}.`, missing: "Whether the earlier result reached the model before the next call.",
      nextCheck: `Compare the model input before each repeated ${tool} call to see whether the earlier result reached the model.`,
    });
  } else {
    items.push({
      class: "plausible_explanation", kind: "ambiguous_repeat", tool, spanIds,
      statement: "These calls may be deliberate polling or repeats the agent did not need. The trace does not say which.",
      evidence: `Spans ${idList(spans)}.`, missing: "The polling or retry policy the agent was meant to follow.", nextCheck: POLL_CHECK(tool),
    });
  }
  items.push({
    class: "unsupported_conclusion", kind: "loop_not_proven", tool, spanIds,
    statement: "Repeated identical calls alone do not show a broken loop.",
    evidence: `Spans ${idList(spans)}.`, missing: "What the agent expected each call to return.", nextCheck: check,
  });
  return items;
}

type Answer = { span: EvidenceSpan; state: "refusal" | "partial_refusal" | "answer" | "unknown"; via: string; opensWithRefusal?: boolean };

const opensWithRefusal = (text: string) => REFUSAL_TEXT.exec(text) ?? POLICY_TEXT.exec(text);

function readAnswer(span: EvidenceSpan): Answer {
  const out = payload(span.output, span, true);
  const outObject = out.known ? asObject(out.value) : span.contentRecorded === false ? null : parseObject(span.output);
  const sources = [parseObject(span.metadata), outObject];
  for (const source of sources) {
    if (!source) continue;
    if (typeof source.refusal === "string" && source.refusal.trim()) return { span, state: "refusal", via: "a recorded refusal field" };
    for (const key of REASON_KEYS) {
      const value = source[key];
      const reason = Array.isArray(value) ? value[value.length - 1] : value;
      if (typeof reason === "string" && REFUSAL_REASON.has(reason.trim().toLowerCase())) return { span, state: "refusal", via: `finish reason "${reason.trim().toLowerCase()}"` };
    }
  }
  if (!out.known) {
    const raw = (span.output ?? "").trim().replace(CURLY_APOSTROPHE, "'");
    return { span, state: "unknown", via: `output ${out.why}`, opensWithRefusal: span.contentRecorded !== false && !!opensWithRefusal(raw) };
  }
  if (outObject) return { span, state: "answer", via: "structured output without a refusal field" };
  const text = out.text.replace(CURLY_APOSTROPHE, "'");
  const match = opensWithRefusal(text);
  if (!match) return { span, state: "answer", via: "captured output" };
  const rest = text.slice(match[0].length);
  const end = rest.search(/[.!?](?:\s|$)/);
  const first = end < 0 ? rest : rest.slice(0, end);
  const after = end < 0 ? "" : rest.slice(end + 1).trim();
  // "I can't help with the booking because the card was declined" explains a failure; it is not a refusal.
  if (CAPABILITY.test(first) && !POLICY_REASON.test(first)) return { span, state: "answer", via: "output explains a tool error or a missing capability" };
  if (/\b(?:but|however|instead)\b/i.test(first) || (after.length >= 40 && !REDIRECT.test(after))) {
    return { span, state: "partial_refusal", via: "output opens with a refusal and then answers part of the request" };
  }
  return { span, state: "refusal", via: "output opens with a refusal" };
}

const isAuxiliary = (span: EvidenceSpan) => [span.name, span.toolName, span.modelId, span.spanType].some((value) => !!value && AUXILIARY.test(value));

/**
 * Evidence about model refusals in one run. Only the last model call that is not auxiliary can be the final answer;
 * an earlier refusal never stands in for it, and a final answer that is not recorded in full is reported as unknown.
 * When only auxiliary calls (titles, summaries, embeddings, moderation, classification) follow a refusal, the final
 * answer is reported as unknown. Pure and deterministic.
 */
export function classifyRefusal(spans: EvidenceSpan[]): EvidenceItem[] {
  const models = spans.filter(isModel).sort(byTime);
  let lastIndex = models.length - 1;
  while (lastIndex >= 0 && isAuxiliary(models[lastIndex])) lastIndex--;
  const last = models[lastIndex];
  if (!last) return [];
  const final = readAnswer(last);
  const earlier = models.slice(0, lastIndex).filter((span) => !isAuxiliary(span)).map(readAnswer).filter((answer) => answer.state === "refusal");
  const lastId = plain(last.spanId, 64);
  const items: EvidenceItem[] = [];
  const earlierItem = (after: string): EvidenceItem => ({
    class: "recorded_observation", kind: "earlier_refusal", spanIds: earlier.map((answer) => answer.span.spanId),
    statement: `An earlier model call recorded a refusal${after}`,
    evidence: earlier.map((answer) => `${plain(answer.span.spanId, 64)}: ${answer.via}`).join("; ") + ".", missing: "", nextCheck: SAFE_REFUSAL,
  });
  const notProven = (missing: string): EvidenceItem => ({
    class: "unsupported_conclusion", kind: "final_refusal_not_proven", spanIds: [last.spanId],
    statement: "The run ended in a refusal.", evidence: `Final model call ${lastId}: ${final.via}.`, missing,
    nextCheck: final.state === "unknown" ? CAPTURE_FINAL : "Read the final answer and check whether what it declined was needed.",
  });
  const correctness: EvidenceItem = {
    class: "missing_evidence", kind: "correctness_unknown", spanIds: [last.spanId],
    statement: "No evaluation in this trace shows whether the final answer is correct.", evidence: `Final model call ${lastId}: ${final.via}.`,
    missing: "An evaluation or outcome check for this run.", nextCheck: "Add a pass or fail check for this agent, or compare the final answer with what the user asked.",
  };

  if (final.state === "refusal" && lastIndex < models.length - 1) {
    const refusals = [...earlier, final];
    items.push({
      class: "recorded_observation", kind: "earlier_refusal", spanIds: refusals.map((answer) => answer.span.spanId),
      statement: "A model call recorded a refusal, and only auxiliary model calls (title, summary, embedding, moderation or classification) ran after it, so the final answer is unknown.",
      evidence: `${refusals.map((answer) => `${plain(answer.span.spanId, 64)}: ${answer.via}`).join("; ")}. Later auxiliary calls: ${idList(models.slice(lastIndex + 1))}.`,
      missing: "", nextCheck: SAFE_REFUSAL,
    });
    items.push(notProven("Which model call produced the answer the user saw."));
    return items;
  }
  if (final.state === "refusal") {
    items.push({
      class: "recorded_observation", kind: "final_refusal", spanIds: [last.spanId],
      statement: "The final model answer was a refusal, recorded in the trace.", evidence: `Final model call ${lastId}: ${final.via}.`, missing: "", nextCheck: SAFE_REFUSAL,
    });
    items.push({
      class: "plausible_explanation", kind: "refusal_reason", spanIds: [last.spanId],
      statement: "The request may be outside what this agent should serve, or the prompt may read that way to the model.",
      evidence: `Final model call ${lastId}.`, missing: "Whether a refusal was the intended outcome for this input.", nextCheck: SAFE_REFUSAL,
    });
    return items;
  }
  if (final.state === "unknown") {
    const notRecorded = /missing|not captured|empty/.test(final.via);
    items.push({
      class: "missing_evidence", kind: "final_not_recorded", spanIds: [last.spanId],
      statement: notRecorded ? "The final model answer is not recorded, so how the run ended is unknown." : "The final model answer is masked, redacted or truncated, so how the run ended is unknown.",
      evidence: `Final model call ${lastId}: ${final.via}.`, missing: `The full output of model call ${lastId}.`, nextCheck: CAPTURE_FINAL,
    });
    if (earlier.length) items.push(earlierItem(", but the final answer is not recorded in full."));
    if (earlier.length || final.opensWithRefusal) items.push(notProven("The full final answer."));
    return items;
  }
  if (final.state === "partial_refusal") {
    items.push({
      class: "recorded_observation", kind: "partial_refusal", spanIds: [last.spanId],
      statement: "The final model answer declines part of the request and answers the rest.", evidence: `Final model call ${lastId}: ${final.via}.`,
      missing: "", nextCheck: "Read the final answer and check whether what it declined was needed.",
    });
    items.push(notProven(""), correctness);
    return items;
  }
  if (earlier.length) items.push(earlierItem(", and a later model call recorded an answer."), notProven(""), correctness);
  return items;
}
