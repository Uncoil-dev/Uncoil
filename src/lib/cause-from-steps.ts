import { isEmptyToolResult } from "@/components/dashboard/collapsible-payload.helpers";
import { parsePayload, stepKind } from "@/components/dashboard/tracing/format";
import { isModelSpanType, isTimeoutEvidence } from "./delivery-uncertainty.ts";
import { failsByItself } from "./error-group-fix.ts";
import type { PromptStep } from "./fix-prompt-steps";
import { hideSecrets } from "./hide-secrets.ts";
import { isMaskedText } from "./masked-text.ts";
import { earlierEvidence } from "./run-cause.ts";
import { isFailed, stepName } from "./trace-diff.ts";
import { unknownToolBehind, type UnknownTool } from "./unknown-tool.ts";

/** A sentence in parts, so a page can make its step names clickable and a prompt can write them as plain text. */
export type SentencePart = string | { code: string } | { step: string; name: string };
export type StepSentence = { title: SentencePart[]; detail: SentencePart[] };

/** The sentence as text. `clean` runs over every name and value that came from the run. */
export const sentenceText = (parts: SentencePart[], clean: (text: string) => string = (text) => text) =>
  parts.map((part) => (typeof part === "string" ? part : `\`${clean("code" in part ? part.code : part.name)}\``)).join("");

type CauseStep = PromptStep & { latencyMs?: number; timedOut?: boolean };
type Field = { path: string; name: string; value: unknown };

const MAX_FIELDS = 400;
const MAX_MESSAGE = 4000;
const NAME = "[\"'`]?([A-Za-z_][\\w.-]{0,60})[\"'`]?";
// Wording that can only be about an argument of the call: plain text, pydantic and zod.
const MISSING_ARGUMENT = [
  new RegExp(`${NAME} must (?:be|have)\\b[^.]{0,80}\\b(?:got|received|but was) (?:undefined|null|None|NaN|nothing)\\b`),
  new RegExp(`\\bmissing (?:required )?(?:field|argument|parameter|property):? ${NAME}`, "i"),
  // Only as the last words: "branch is required to be up to date" is about something else.
  new RegExp(`${NAME} is required[.!"'}\\s]*$`),
  /(?:^|\n)([A-Za-z_][\w.]{0,60})\n\s+(?:Field required|Input should be [^\n]*input_value=None)/,
  /"received":\s*"(?:undefined|null)"[\s\S]{0,120}?"path":\s*\[\s*"([^"]{1,60})"/,
  /"path":\s*\[\s*"([^"]{1,60})"[\s\S]{0,120}?"received":\s*"(?:undefined|null)"/,
];
const PYTHON_ARGUMENT = /\b(\w{1,80})\(\) missing \d{1,3} required (?:positional|keyword-only) arguments?: '(\w{1,60})'/;
// Words that stand in the place of a name without being one, and things a person or an account gives rather than a step.
const NOT_A_FIELD = /^(?:a|an|the|is|was|field|argument|parameter|property|key|it|this|that|input|number|string|and|or|of|for|not|be|permission|approval|authentication|authorization|login|consent|confirmation|payment|verification|review|upgrade|subscription|access)$/i;
// Many unrelated things carry these names, so the same name in two steps does not mean the same value.
const SHARED_NAME = /^(?:id|name|type|kind|status|state|value|data|text|date|time|url|title|code|message|description|result|results|content|label|count)$/i;
const LOOKS_THINGS_UP = /^(?:search|find|get|list|look_?up|query|fetch|read|retrieve|load)/i;

const folded = (name: string) => name.replace(/[_\-\s]/g, "").toLowerCase();
const isBlank = (value: unknown) => value === null || value === undefined || value === "";
const isPlain = (value: unknown) => ["string", "number", "boolean"].includes(typeof value);
const short = (value: unknown) => { const chars = Array.from(String(value).replace(/\s+/g, " ")); return chars.length > 40 ? `${chars.slice(0, 39).join("")}…` : chars.join(""); };

/** Every named value in a recorded payload, or null when it is not whole JSON or too large to read in full. */
function fieldsOf(payload: string): Field[] | null {
  let value = parsePayload(hideSecrets(payload));
  // The Python SDK records a call as { args, kwargs }. A value given by position has no name to compare.
  const call = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  if (call && Array.isArray(call.args) && call.kwargs && typeof call.kwargs === "object") {
    if (call.args.length) return null;
    value = call.kwargs;
  }
  if (!value || typeof value !== "object") return null;
  const found: Field[] = [];
  const walk = (item: unknown, path: string) => {
    if (found.length > MAX_FIELDS || !item || typeof item !== "object") return;
    for (const [name, inner] of Object.entries(item)) {
      const inList = Array.isArray(item);
      const at = inList ? `${path}[${name}]` : path ? `${path}.${name}` : name;
      if (!inList) found.push({ path: at, name, value: inner });
      walk(inner, at);
    }
  };
  walk(value, "");
  return found.length > MAX_FIELDS ? null : found;
}

/** The argument the error says was missing, or an empty string. */
function missingArgument(failing: CauseStep, input: Field[]): string {
  const message = hideSecrets(failing.errorMessage).slice(0, MAX_MESSAGE);
  const python = PYTHON_ARGUMENT.exec(message);
  // The error can come from a function inside the tool, whose arguments the agent never sees.
  if (python) return folded(python[1]) === folded(stepName(failing)) ? python[2] : "";
  const names = MISSING_ARGUMENT.map((pattern) => pattern.exec(message)?.[1]);
  const field = names.find((name) => name && !NOT_A_FIELD.test(name))?.split(".").at(-1) ?? "";
  if (field) return field;
  // An empty argument that the error names, in any wording.
  return input.find((item) => isBlank(item.value) && new RegExp(`\\b${item.name.replace(/[^\w]/g, "\\$&")} (?:is|was) (?:required|missing|empty|null|None|undefined|not (?:set|given|provided))\\b`).test(message))?.name ?? "";
}

/** True when an earlier step was about the same thing as the failing call, going by the ids and other values both recorded. */
function sameSubject(earlier: CauseStep, input: Field[]): boolean {
  const theirs = [...(fieldsOf(earlier.input) ?? []), ...(fieldsOf(earlier.output) ?? [])].filter((field) => isPlain(field.value) && !isBlank(field.value));
  const ours = input.filter((field) => isPlain(field.value) && !isBlank(field.value));
  const values = new Set(theirs.map((field) => String(field.value)));
  // The same argument with another value, or an id the earlier step never saw, points to another order or customer.
  if (ours.some((field) => !values.has(String(field.value)) && (/\d/.test(String(field.value)) || theirs.some((other) => folded(other.name) === folded(field.name))))) return false;
  return !ours.length || ours.some((field) => values.has(String(field.value)));
}

const MAX_TOOLS = 5;

/** Says which tool the model asked for and, when the run shows it, which ones it could have used. */
export function unknownToolSentence(unknown: UnknownTool, step: Exclude<SentencePart, string>): StepSentence {
  const code = (name: string): SentencePart => ({ code: short(hideSecrets(name)) });
  const offered = unknown.offered ?? [], more = offered.length - MAX_TOOLS;
  const list = offered.slice(0, MAX_TOOLS).flatMap((name, i) => (i ? [", ", code(name)] : [code(name)]));
  return {
    title: [step, " asked for ", code(unknown.tool), ", a tool your agent doesn't have"],
    detail: [...(list.length ? ["It could use ", ...list, more > 0 ? ` and ${more} more. ` : ". "] : []), "Add the tool, or tell the model which tools it has."],
  };
}

/**
 * Why a call lacked a value, when the steps before it show it without asking a model: an earlier step returned the
 * value and it was not passed on, returned it empty, or found nothing. A wrong sentence is worse than none, so this
 * returns null whenever the recorded steps leave room for another reading.
 */
export function causeFromSteps(ordered: CauseStep[], failingId: string): StepSentence | null {
  const isModel = (step: CauseStep) => isModelSpanType(step.spanType) || stepKind(step.spanType) === "llm";
  const failing = ordered.find((step) => step.spanId === failingId);
  const unknown = failing ? unknownToolBehind(ordered, failing) : null;
  const asking = unknown && ordered.find((step) => step.spanId === unknown.spanId);
  if (asking) return unknownToolSentence(unknown, { step: asking.spanId, name: stepName(asking) });
  if (!failing || stepKind(failing.spanType) === "agent" || isModel(failing) || !failing.input.trim() || isMaskedText(failing.input)) return null;
  // The service refused or was down, so no earlier step is to blame.
  if (failsByItself(failing) || isTimeoutEvidence(failing)) return null;
  const input = fieldsOf(failing.input);
  if (!input) return null;
  const field = missingArgument(failing, input);
  const key = folded(field);
  if (!key || SHARED_NAME.test(field)) return null;
  // Given after all, maybe under a longer name such as total_amount.
  if (input.some((item) => !isBlank(item.value) && (folded(item.name).includes(key) || key.includes(folded(item.name))))) return null;

  const known = new Set(earlierEvidence(ordered, failingId).map(({ span }) => span.spanId));
  const before = ordered.filter((step) => known.has(step.spanId));
  const tools = before.filter((step) => !isModel(step) && stepKind(step.spanType) !== "agent" && !isFailed(step)).reverse();
  const nameStep = (step: CauseStep): SentencePart[] => [{ step: step.spanId, name: stepName(step) }, ...(step === before.at(-1) ? [", the step before,"] : [])];
  const title: SentencePart[] = [{ step: failing.spanId, name: stepName(failing) }, " got no ", { code: field }];

  const hits = tools.flatMap((step) => (fieldsOf(step.output) ?? []).filter((item) => folded(item.name) === key).map((item) => ({ step, ...item })));
  const full = hits.filter((hit) => !isBlank(hit.value));
  if (hits.length) {
    const hit = full[0] ?? hits[0];
    if (!sameSubject(hit.step, input)) return null;
    if (!full.length) return { title, detail: [...nameStep(hit.step), " returned it empty."] };
    if (full.some((item) => !isPlain(item.value) || isMaskedText(String(item.value))) || new Set(full.map((item) => String(item.value))).size > 1) return null;
    // Passed on under another name, so the name is the problem and not the value.
    if (input.some((item) => String(item.value) === String(hit.value))) return null;
    // Text from the run is set apart from our own words. A number needs no marks.
    return { title, detail: [...nameStep(hit.step), " returned ", { code: hit.path }, ": ", typeof hit.value === "number" ? String(hit.value) : { code: short(hit.value) }, ". It wasn't passed on."] };
  }
  const last = tools[0];
  if (!last?.output.trim() || !LOOKS_THINGS_UP.test(stepName(last)) || !isEmptyToolResult(last.output)) return null;
  // Only a search for the missing thing itself explains why it is missing.
  const about = field.replace(/([a-z\d])([A-Z])/g, "$1_$2").split(/[_-]/).some((word) => word.length >= 3 && folded(stepName(last)).includes(word.toLowerCase()));
  return about ? { title, detail: [...nameStep(last), " found nothing."] } : null;
}
