import { isEmptyToolResult } from "@/components/dashboard/collapsible-payload.helpers";
import { parsePayload, stepKind } from "@/components/dashboard/tracing/format";
import { isModelSpanType, isTimeoutEvidence } from "./delivery-uncertainty.ts";
import { failsByItself } from "./error-group-fix.ts";
import { requestOf, type PromptStep } from "./fix-prompt-steps";
import { hideSecrets } from "./hide-secrets.ts";
import { isMaskedText } from "./masked-text.ts";
import { earlierEvidence } from "./run-cause.ts";
import { isFailed, stepName } from "./trace-diff.ts";

/** A sentence in parts, so a page can make its step names clickable and a prompt can write them as plain text. */
export type SentencePart = string | { code: string } | { value: string } | { step: string; name: string };
export type StepSentence = { title: SentencePart[]; detail: SentencePart[] };

/** The sentence as text. `clean` runs over every name and value that came from the run. */
export const sentenceText = (parts: SentencePart[], clean: (text: string) => string = (text) => text) =>
  parts.map((part) => (typeof part === "string" ? part : "value" in part ? clean(part.value) : `\`${clean("code" in part ? part.code : part.name)}\``)).join("");

type CauseStep = PromptStep & { latencyMs?: number; timedOut?: boolean };
type Field = { path: string; name: string; value: unknown };

const MAX_FIELDS = 400;
const NAME = "[\"'`]?([A-Za-z_][\\w.-]{0,60})[\"'`]?";
// The usual ways an error names a value that was not there: plain text, pydantic and zod.
const SAYS_MISSING = [
  new RegExp(`${NAME} must (?:be|have)\\b[^.]{0,80}\\b(?:got|received|but was|not) (?:undefined|null|None|NaN|nothing|empty)\\b`),
  new RegExp(`${NAME} (?:is|was|are|were)? ?(?:required|missing|undefined|null|None|empty|blank|not (?:provided|given|set))\\b`),
  new RegExp(`\\b(?:missing|required)(?: required)? (?:field|argument|parameter|property|value|key):? ${NAME}`, "i"),
  /(?:^|\n)([A-Za-z_][\w.]*)\n\s+(?:Field required|Input should be [^\n]*input_value=None)/,
  /"received":\s*"(?:undefined|null)"[\s\S]{0,120}?"path":\s*\[\s*"([^"]+)"/,
  /"path":\s*\[\s*"([^"]+)"[\s\S]{0,120}?"received":\s*"(?:undefined|null)"/,
];
const PYTHON_ARGUMENT = /(\w+)\(\) missing \d+ required (?:positional|keyword-only) arguments?: '(\w+)'/;
// Words that stand in the place of a name without being one, and things a person or an account gives rather than a step.
const NOT_A_FIELD = /^(?:a|an|the|is|was|field|argument|parameter|property|key|required|it|this|that|input|number|string|and|or|of|for|not|be|got|received|returned|reading|with|from|to|in|permission|approval|authentication|authorization|login|consent|confirmation|payment|verification|review|upgrade|subscription|access)$/i;
// Many unrelated things carry these names, so the same name in two steps does not mean the same value.
const SHARED_NAME = /^(?:id|name|type|kind|status|state|value|data|text|date|time|url|title|code|message|description|result|results|content|label|count)$/i;
const EMPTY_READ = /cannot read propert|\bNoneType\b|\bnull\b|\bundefined\b|is not iterable/i;
const SAYS_NOT_FOUND = /\bnot found\b|\bno such\b|\bdoes(?: not|n't) exist\b/i;
// A program or package missing on the machine says nothing about what the model wrote.
const MISSING_PROGRAM = /command not found|not installed|no module named|cannot find module/i;
const LOOKS_THINGS_UP = /^(?:search|find|get|list|look_?up|query|fetch|read|retrieve|load)/i;
/** An id, a name in code or a path. A date is left out: a model works those out from words such as "yesterday". */
const LOOKS_LIKE_ID = /^(?!\d{4}-\d\d-\d\d)(?=.*[\d_./@-])\S{3,80}$/;

const isModel = (step: PromptStep) => isModelSpanType(step.spanType) || stepKind(step.spanType) === "llm";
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

/** The name of the value the error says was missing, or an empty string. */
function missingName(failing: CauseStep, message: string): string {
  const python = PYTHON_ARGUMENT.exec(message);
  // The error can come from a function inside the tool, whose arguments the agent never sees.
  if (python) return folded(python[1]) === folded(stepName(failing)) ? python[2] : "";
  for (const pattern of SAYS_MISSING) {
    const name = pattern.exec(message)?.[1]?.split(".").at(-1);
    if (name && !NOT_A_FIELD.test(name)) return name;
  }
  return "";
}

/** The failing call lacks a value: where it was lost on the way. */
function missingValue(failing: CauseStep, tools: CauseStep[], nameStep: (step: CauseStep) => SentencePart[]): StepSentence | null {
  if (isMaskedText(failing.input)) return null;
  const input = fieldsOf(failing.input);
  if (!input) return null;
  const message = hideSecrets(failing.errorMessage);
  const empty = [...new Set(input.filter((field) => isBlank(field.value)).map((field) => field.name))];
  const field = missingName(failing, message) || (EMPTY_READ.test(`${failing.errorType}: ${message}`) && empty.length === 1 ? empty[0] : "");
  const key = folded(field);
  if (!key || SHARED_NAME.test(field)) return null;
  // Given after all, maybe under a longer name such as total_amount.
  if (input.some((item) => !isBlank(item.value) && (folded(item.name).includes(key) || key.includes(folded(item.name))))) return null;

  const title: SentencePart[] = [{ step: failing.spanId, name: stepName(failing) }, " got no ", { code: field }];
  const hits = tools.flatMap((step) => (fieldsOf(step.output) ?? []).filter((item) => folded(item.name) === key).map((item) => ({ step, ...item })));
  const full = hits.filter((hit) => !isBlank(hit.value));
  if (full.length) {
    if (full.some((hit) => !isPlain(hit.value) || isMaskedText(String(hit.value))) || new Set(full.map((hit) => String(hit.value))).size > 1) return null;
    const [hit] = full;
    // Passed on under another name, so the name is the problem and not the value.
    if (input.some((item) => String(item.value) === String(hit.value))) return null;
    return { title, detail: [...nameStep(hit.step), " returned ", { code: hit.path }, ": ", { value: short(hit.value) }, ". It wasn't passed on."] };
  }
  if (hits.length) return { title, detail: [...nameStep(hits[0].step), " returned it empty."] };
  const last = tools[0];
  // Only a search for the missing thing itself explains why it is missing.
  const about = field.replace(/([a-z\d])([A-Z])/g, "$1_$2").split(/[_-]/).some((word) => word.length >= 3 && folded(stepName(last ?? failing)).includes(word.toLowerCase()));
  if (last && about && LOOKS_THINGS_UP.test(stepName(last)) && last.output.trim() && isEmptyToolResult(last.output)) return { title, detail: [...nameStep(last), " found nothing."] };
  return null;
}

/** The model used an id that nothing in the run gave it. */
function madeUpValue(ordered: CauseStep[], before: CauseStep[], failing: CauseStep): StepSentence | null {
  const message = hideSecrets(failing.errorMessage);
  const error = `${failing.errorType}: ${message}`;
  if (!SAYS_NOT_FOUND.test(error) || MISSING_PROGRAM.test(error)) return null;
  // Everything before has to be recorded in full, or the value may have been in what is missing.
  const started = ordered.slice(0, ordered.indexOf(failing));
  if (started.some((step) => isMaskedText(step.input) || isMaskedText(step.output))) return null;
  if (before.some((step) => (isModel(step) ? !step.input.trim() : stepKind(step.spanType) !== "agent" && !isFailed(step) && !step.output.trim()))) return null;
  const input = fieldsOf(failing.input);
  if (!input || isMaskedText(failing.input)) return null;
  // More than one candidate leaves open which of them was not found.
  const values = [...new Set(input.map((field) => field.value).filter((value): value is string => typeof value === "string" && LOOKS_LIKE_ID.test(value) && message.includes(value)))];
  if (values.length !== 1) return null;
  const [value] = values;
  if (isMaskedText(value) || !before.some((step) => isModel(step) && step.output.includes(value))) return null;
  // A value built from something in the run, such as a file name put behind a folder, is not made up either.
  const known = [requestOf(ordered), ...started.map((step) => (isModel(step) ? step.input : `${step.input}\n${step.output}\n${step.errorMessage}`))].join("\n").toLowerCase();
  if ([value, ...value.split(/[^A-Za-z\d]+/).filter((part) => part.length >= 4)].some((part) => known.includes(part.toLowerCase()))) return null;
  return {
    title: [{ step: failing.spanId, name: stepName(failing) }, " couldn't find ", { code: short(value) }],
    detail: ["No earlier step returned it and it isn't in the request, so the model probably made it up."],
  };
}

/**
 * Why a step failed, when the steps before it show it without asking a model. A wrong sentence is worse than none,
 * so this returns null whenever the recorded steps leave room for another reading.
 */
export function causeFromSteps(ordered: CauseStep[], failingId: string): StepSentence | null {
  const failing = ordered.find((step) => step.spanId === failingId);
  if (!failing || stepKind(failing.spanType) === "agent" || isModel(failing) || !failing.input.trim()) return null;
  // The service refused or was down, so no earlier step is to blame.
  if (failsByItself(failing) || isTimeoutEvidence(failing)) return null;
  const known = new Set(earlierEvidence(ordered, failingId).map(({ span }) => span.spanId));
  const before = ordered.filter((step) => known.has(step.spanId));
  const nearest = before.at(-1);
  const tools = before.filter((step) => !isModel(step) && stepKind(step.spanType) !== "agent" && !isFailed(step)).reverse();
  const nameStep = (step: CauseStep): SentencePart[] => [{ step: step.spanId, name: stepName(step) }, ...(step === nearest ? [", the step before,"] : [])];
  return missingValue(failing, tools, nameStep) ?? madeUpValue(ordered, before, failing);
}
