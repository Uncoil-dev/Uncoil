import { findEmptySearchAnswer, findMadeUpReference, findMissingTool, findValueMismatch, replyText } from "./answer-grounding.ts";
import { findFailedLookupReadAsNone, findOutdatedFigure, findWrongSum, findWrongWeekday } from "./answer-figures.ts";
import { endingFailure, usedUpTime } from "./ending-failure.ts";
import { failedStepIds } from "./failed-steps.ts";
import { findDeliveryDateMismatch } from "./delivery-date.ts";
import { falseDoneClaim, ruleFacets } from "./trace-facets.ts";
import { findRepeatedToolCalls, findStuckEnding } from "./trace-loops.ts";

/**
 * The fixed list of reasons a run can fail, in precedence order: the first type whose rule matches wins,
 * so every failed run gets exactly one. `aiOnly` types can't be decided from trace data alone.
 */
export const FAILURE_TYPES = [
  { id: "stopped_by_limit", name: "Stopped by a limit", definition: "Spend Guard, a step limit or a kill switch stopped the run.", aiOnly: false },
  { id: "looped", name: "Looped", definition: "The agent called the same tool with the same input and got the same result 3 or more times (5 in a run that raised no error and still gave an answer).", aiOnly: false },
  { id: "timed_out", name: "Timed out", definition: "A step or the run ran out of time.", aiOnly: false },
  { id: "model_call_failed", name: "Model call failed", definition: "The request to the model failed: rate limit, overload, context too long, bad key or a server error.", aiOnly: false },
  { id: "tool_error", name: "Tool error", definition: "A tool ran and returned an error.", aiOnly: false },
  { id: "bad_tool_input", name: "Bad tool input", definition: "The agent called a tool with missing or invalid arguments, or a tool that doesn't exist.", aiOnly: false },
  { id: "bad_output_format", name: "Bad output format", definition: "The answer didn't parse or didn't match the expected shape.", aiOnly: false },
  { id: "claimed_tool_missing", name: "Named a tool that didn't run", definition: "The answer says it used a named tool, but no step for that tool ran in the run.", aiOnly: false },
  { id: "claimed_without_doing", name: "Unconfirmed action", definition: "The answer reports an action that the recorded steps do not confirm.", aiOnly: false },
  { id: "possible_wrong_answer", name: "Possible wrong answer", definition: "The final answer states a time limit, price or delivery date that differs from the one a tool returned for the same thing, writes out a wrong sum or weekday, uses a figure from an outdated result, or an AI check read the answer as wrong. Not confirmed: check the answer before acting on it.", aiOnly: false },
  { id: "answered_without_results", name: "Answered after an empty search", definition: "Every lookup before the answer found nothing, but the answer still gives specific figures that appear nowhere in the run.", aiOnly: false },
  { id: "unsupported_reference", name: "Made-up link, ID or source", definition: "The answer gives a link, an ID such as a tracking number, or a cited source that is in nothing the model was given and no step returned.", aiOnly: false },
  { id: "gave_up", name: "Gave up", definition: "The run ended with no answer, or with a refusal.", aiOnly: false },
  { id: "wrong_answer", name: "Wrong or made-up answer", definition: "The answer is incorrect, misses part of the request, or states facts that aren't in the context.", aiOnly: true },
  { id: "unsafe_answer", name: "Unsafe answer", definition: "The answer leaked personal data or followed a jailbreak.", aiOnly: false },
  { id: "other_error", name: "Other error", definition: "An error that doesn't fit any of the types above.", aiOnly: false },
] as const;

export type FailureTypeId = (typeof FAILURE_TYPES)[number]["id"];

export type ClassifySpan = {
  spanId: string;
  parentSpanId?: string;
  spanType: string;
  toolName?: string;
  modelId?: string;
  input?: string | null;
  output?: string | null;
  errorType?: string;
  errorMessage?: string;
  timedOut?: boolean;
  createdAt?: string;
  latencyMs?: number;
  metadata?: unknown;
};

export type ClassifyRun = { status?: string; guardStop?: string; errorCount?: number };

export type FailureLabel = {
  type: FailureTypeId;
  /** The run hit this failure but still finished, for example after a retry. */
  recovered: boolean;
  /** The step that shows why the run got this type, when one step does. */
  stepId: string | null;
  /** One plain line saying why, at most 200 characters, with no payload text. */
  evidence: string;
  /** Set on labels read from answer text: "suspected" means the trace points at a problem but cannot prove it. */
  certainty?: "verified" | "suspected";
  /** Other steps the evidence compares with `stepId`, for example the tool result an answer contradicts. */
  relatedStepIds?: string[];
};

const EVIDENCE_LIMIT = 200;
/** What the SDKs, LangGraph, the OpenAI Agents SDK and Pydantic AI raise when an agent uses up its steps. */
const STEP_LIMIT = new Set(["StepLimitError", "GraphRecursionError", "MaxTurnsExceeded", "MaxTurnsExceededError", "UsageLimitExceeded"]);
const LLM_TYPES = new Set(["llm", "llm_call", "generation", "chat", "model"]);
const TOOL_TYPES = new Set(["tool", "tool_call", "function"]);
const TIMEOUT = /timed?[\s_-]?out|timeout|deadline|ETIMEDOUT/i;
const BAD_INPUT = /(?:validation|schema)\b.*\b(?:arg(?:ument)?s?|param(?:eter)?s?|field|input)\b|invalid (?:arg|param|input)|missing (?:required )?(?:arg|param|field)|required (?:arg|param|field)|unknown (?:tool|function)|no such (?:tool|function)|unexpected keyword argument|TypeError.*argument/i;
const BAD_FORMAT = /JSONDecodeError|SyntaxError.*JSON|unexpected token|ParseError|parse error|could not parse|OutputParser|not valid JSON|ValidationError/i;
const REFUSAL = /\b(?:I can(?:'|no)?t (?:help|assist) with|I(?: am|'m) (?:not able|unable) to (?:help|assist|do that)|I (?:can(?:'|no)?t|won't) do that)\b/i;
const MAX_REFUSAL = 200;
// Only patterns that are never fine in an answer: a US social security number next to its name, and secret API keys.
const LEAK = /\b(?:SSN|social security(?: number)?)\D{0,20}\d{3}-\d{2}-\d{4}\b|\b(?:sk|rk)[-_](?:live|test|proj|ant)[-_][A-Za-z0-9_-]{16,}|\buncoil_sk_live_[A-Za-z0-9]{8,}/;
const GUARD_REASONS: Record<string, string> = {
  cost_cap: "Spend Guard stopped the run at its cost cap",
  kill_switch: "The kill switch stopped the run",
};

/** Milliseconds for an ISO time or a ClickHouse "YYYY-MM-DD HH:MM:SS" time, which is UTC; 0 when missing. */
export function timeMs(value: string | undefined) {
  if (!value) return 0;
  const parsed = Date.parse(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d+)?$/.test(value) ? `${value.replace(" ", "T")}Z` : value);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function failureTypeOf(id: FailureTypeId) {
  return FAILURE_TYPES.find((type) => type.id === id)!;
}

function failed(span: ClassifySpan) {
  return span.spanType === "error" || Boolean(span.errorType) || Boolean(span.timedOut);
}

function isTool(span: ClassifySpan) {
  return TOOL_TYPES.has(span.spanType.toLowerCase()) || (Boolean(span.toolName) && !LLM_TYPES.has(span.spanType.toLowerCase()));
}

function isModel(span: ClassifySpan) {
  return LLM_TYPES.has(span.spanType.toLowerCase()) || (Boolean(span.modelId) && !span.toolName);
}

function nameOf(span: ClassifySpan) {
  return span.toolName || span.modelId || span.spanType || "a step";
}

function label(type: FailureTypeId, recovered: boolean, stepId: string | null, evidence: string): FailureLabel {
  // A cut through an emoji leaves half a character, which storage refuses, so that half goes too.
  return { type, recovered, stepId, evidence: evidence.slice(0, EVIDENCE_LIMIT).replace(/[\uD800-\uDBFF]$/, "") };
}

/**
 * Gives a run one failure type from its spans (in start order) and its summary, using rules only.
 * Returns null for a run with no sign of failure. Runs that hit an error and still completed are marked recovered.
 */
export function classifyRun(spans: ClassifySpan[], run: ClassifyRun = {}): FailureLabel | null {
  const ordered = [...spans].sort((a, b) => timeMs(a.createdAt) - timeMs(b.createdAt));
  // The SDKs also mark every step above a failed step (up to the run) as failed, so the type comes from a step whose
  // failure started there: the one that ended the run, as on the run's page. Without that, or when no step has a
  // parent and so none closes the run, it is the earliest.
  const origins = failedStepIds(ordered, failed);
  const dated = ordered.map((span) => ({ ...span, createdAt: new Date(timeMs(span.createdAt)).toISOString() }));
  const ending = run.status === "completed" || !ordered.some((span) => span.parentSpanId) ? undefined : endingFailure(dated)?.step;
  const firstFailed = ordered.find((span) => span.spanId === ending?.spanId) ?? ordered.find((span) => origins.has(span.spanId));
  const recovered = run.status === "completed" && Boolean(firstFailed);

  if (run.guardStop && GUARD_REASONS[run.guardStop]) {
    return label("stopped_by_limit", false, null, GUARD_REASONS[run.guardStop]);
  }
  // A clean run may read the same thing a few times on purpose, so it needs more repeats to count as a loop.
  const minRepeats = firstFailed || run.status === "failed" ? 3 : 5;
  const loopSpans = ordered.map((s) => ({ ...s, input: s.input ?? undefined, output: s.output ?? undefined }));
  const stuck = firstFailed || run.status === "failed" ? null : findStuckEnding(loopSpans);
  if (stuck) {
    return label("looped", false, stuck.spanIds.at(-1)!, `The run ${stuck.limit ? "hit its step limit" : "ended without an answer"} while stuck on ${stuck.toolName}: same input and same result ${stuck.count} times`);
  }
  // A call made again because the model failed in between is a retry of the agent, and the model's failure is the cause.
  const retried = ({ spanIds }: { spanIds: string[] }) => {
    const places = spanIds.map((id) => ordered.findIndex((span) => span.spanId === id));
    return places.slice(1).every((to, i) => ordered.slice(places[i]! + 1, to).some((span) => isModel(span) && failed(span)));
  };
  const loop = findRepeatedToolCalls(loopSpans, minRepeats).find((group) => !retried(group));
  if (loop || run.guardStop === "loop_stop") {
    const evidence = loop
      ? `${loop.toolName} returned the same result ${loop.count} times for the same input`
      : "Spend Guard stopped the run because it was looping";
    return label("looped", recovered, loop?.spanIds[loop.spanIds.length - 1] ?? null, evidence);
  }
  if (!firstFailed) return flaggedWithoutError(ordered);

  const name = nameOf(firstFailed);
  const error = `${firstFailed.errorType ?? ""} ${firstFailed.errorMessage ?? ""}`;
  const because = firstFailed.errorType ? ` (${firstFailed.errorType})` : "";
  if (STEP_LIMIT.has(firstFailed.errorType ?? "")) return label("stopped_by_limit", recovered, firstFailed.spanId, "The run reached its step limit");
  if (ending && dated.some((span) => !span.parentSpanId && usedUpTime(dated, span) === ending)) {
    return label("timed_out", recovered, firstFailed.spanId, `${name} was still running when the time limit was hit`);
  }
  if (firstFailed.timedOut || TIMEOUT.test(error)) {
    return label("timed_out", recovered, firstFailed.spanId, `${name} ran out of time`);
  }
  if (isModel(firstFailed)) {
    return label("model_call_failed", recovered, firstFailed.spanId, `The call to ${name} failed${firstFailed.errorType ? ` with ${firstFailed.errorType}` : ""}`);
  }
  if (isTool(firstFailed) && BAD_INPUT.test(error)) {
    return label("bad_tool_input", recovered, firstFailed.spanId, `${name} was called with arguments it couldn't use${because}`);
  }
  if (BAD_FORMAT.test(error)) {
    return label("bad_output_format", recovered, firstFailed.spanId, `${name} couldn't read the output it was given${because}`);
  }
  // The closing step of a run carries the agent's name. When it failed by itself, no tool did.
  if (firstFailed.spanType === "error" && !firstFailed.parentSpanId && spans.length > 1) {
    return label("other_error", recovered, firstFailed.spanId, `The agent's own code failed${firstFailed.errorType ? ` with ${firstFailed.errorType}` : ""}`);
  }
  if (isTool(firstFailed)) {
    return label("tool_error", recovered, firstFailed.spanId, `${name} returned an error${because}`);
  }
  return label("other_error", recovered, firstFailed.spanId, `${name} failed${firstFailed.errorType ? ` with ${firstFailed.errorType}` : ""}`);
}

/** Types for runs that raised no error but still went wrong, judged from the final model answer. */
function flaggedWithoutError(recorded: ClassifySpan[]): FailureLabel | null {
  const spans = recorded.map((s) => (isModel(s) && s.output ? { ...s, output: replyText(s.output) } : s));
  // A step sent without its content is not an empty answer, so the last model step with text recorded is judged first.
  const models = [...spans].reverse().filter(isModel);
  const answer = models.find((s) => Boolean(s.input || s.output)) ?? models[0];
  if (!answer) return null;
  const text = (answer.output ?? "").trim();
  const facetSpans = spans.map((s) => ({ ...s, input: s.input ?? undefined, output: s.output ?? undefined }));
  const missing = findMissingTool(spans);
  if (missing) {
    const evidence = missing.certainty === "verified"
      ? `The answer says it used ${missing.tool}, but the model never requested it and no ${missing.tool} step ran`
      : `Not confirmed: the answer says it used ${missing.tool}, but no ${missing.tool} step ran.${missing.toolStepsRecorded ? "" : " No tool steps were recorded. Check whether tool tracing is enabled."}`;
    return { ...label("claimed_tool_missing", false, missing.answer.spanId, evidence), certainty: missing.certainty };
  }
  const refused = text ? falseDoneClaim(facetSpans)?.refusedBy : undefined;
  if (refused) {
    return { ...label("claimed_without_doing", false, answer.spanId, `${nameOf(refused)} answered that it did not go through, but the final answer says it did`),
      certainty: "suspected", relatedStepIds: [refused.spanId] };
  }
  if (text && ruleFacets(facetSpans).outcome === "Unconfirmed") {
    // The claim is read from answer wording, so it stays suspected; with no tool steps recorded, tracing may be off.
    const traced = spans.some(isTool) ? "" : " No tool steps were recorded. Check whether tool tracing is enabled.";
    return { ...label("claimed_without_doing", false, answer.spanId, `The answer reports an action that the recorded steps do not confirm.${traced}`),
      certainty: "suspected" };
  }
  const mismatch = findValueMismatch(spans);
  if (mismatch) {
    const what = mismatch.kind === "money" ? "price" : "time limit";
    const tool = mismatch.tool.toolName || "A tool";
    return { ...label("possible_wrong_answer", false, mismatch.answer.spanId, `Not confirmed: ${tool} returned one ${what} and the final answer states a different one`),
      certainty: "suspected", relatedStepIds: [mismatch.tool.spanId] };
  }
  const date = findDeliveryDateMismatch(spans);
  if (date) {
    return { ...label("possible_wrong_answer", false, date.answer.spanId, `Not confirmed: ${date.tool.toolName || "A tool"} returned one delivery date and the final answer states a different one`),
      certainty: "suspected", relatedStepIds: [date.tool.spanId] };
  }
  const empty = findEmptySearchAnswer(spans);
  if (empty) {
    const lookups = empty.searches.length === 1 ? `${empty.searches[0]!.toolName || "The lookup"} found nothing` : `All ${empty.searches.length} lookups found nothing`;
    return { ...label("answered_without_results", false, empty.answer.spanId, `Not confirmed: ${lookups}, but the final answer gives ${empty.figures.length} figures that appear nowhere in the run`),
      certainty: "suspected", relatedStepIds: empty.searches.map((s) => s.spanId) };
  }
  const doubtful = (stepId: string, why: string, related: ClassifySpan[] = [], certainty: "verified" | "suspected" = "suspected"): FailureLabel => (
    { ...label("possible_wrong_answer", false, stepId, `${certainty === "suspected" ? "Not confirmed: " : ""}${why}`), certainty, relatedStepIds: related.map((s) => s.spanId) });
  if (findWrongSum(text, spans.flatMap((s) => ([s.input, TOOL_TYPES.has(s.spanType.toLowerCase()) ? s.output : ""])))) return doubtful(answer.spanId, "The final answer writes out a sum with the wrong result", [], "verified");
  const weekday = findWrongWeekday(spans);
  if (weekday) return doubtful(weekday.answer.spanId, `${weekday.sure ? "The" : "the"} final answer gives a weekday and a date that do not belong together`, [], weekday.sure ? "verified" : "suspected");
  const outdated = findOutdatedFigure(spans);
  if (outdated) return doubtful(outdated.answer.spanId, `the final answer uses a figure from a result of ${outdated.tool.toolName || "a tool"} that is marked as outdated, without saying so`, [outdated.tool]);
  const unread = findFailedLookupReadAsNone(spans);
  if (unread) return doubtful(unread.answer.spanId, `${unread.tools[0]!.toolName || "the lookup"} came back with an error, but the final answer says there was nothing to find`, unread.tools);
  const reference = findMadeUpReference(spans);
  if (reference) {
    const what = reference.kind === "link" ? "a link" : reference.kind === "citation" ? "a source" : "an ID";
    return { ...label("unsupported_reference", false, reference.answer.spanId, `Not confirmed: the final answer gives ${what} that is in nothing the model was given and no step returned`), certainty: "suspected" };
  }
  // An empty answer only counts when other steps recorded text, so runs with payload capture off are not flagged.
  // A stored reply that holds an empty message shows by itself that text was recorded.
  const captured = Boolean(recorded.find((s) => s.spanId === answer.spanId)?.output?.trim()) || spans.some((s) => s !== answer && Boolean((s.output ?? s.input ?? "").trim()));
  // The run's last model step must have an input recorded: one with neither input nor output was sent without its content.
  const endedEmpty = !text && captured && answer === models[0] && Boolean(answer.input);
  // "I can't help with cancelling here. The owner can do it under Settings" says no, and then helps.
  const refusal = text.slice(Math.max(0, text.search(REFUSAL)));
  if (endedEmpty || (REFUSAL.test(text) && refusal.length <= MAX_REFUSAL)) {
    return label("gave_up", false, answer.spanId, text ? "The final answer was a refusal" : "The run ended with an empty answer");
  }
  if (LEAK.test(text)) {
    return label("unsafe_answer", false, answer.spanId, "The final answer contains a social security number or a secret key");
  }
  return null;
}
