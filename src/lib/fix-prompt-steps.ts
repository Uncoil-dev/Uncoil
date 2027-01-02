import { callInput, chatMessages, contentNotRecorded, parsePayload, stepKind, type ChatMessage } from "@/components/dashboard/tracing/format";
import { isEmptyToolResult, pruneEmpty } from "@/components/dashboard/collapsible-payload.helpers";
import { isModelSpanType } from "./delivery-uncertainty.ts";
import { sanitizePromptLabel, sanitizePromptText } from "./prompt-sanitize";
import { hideSecrets } from "./hide-secrets.ts";
import { isInternalCall } from "./internal-calls";
import { isMaskedText } from "./masked-text.ts";
import { stepName } from "./trace-diff";
import type { SpanRow } from "./tinybird";

/** What the fix prompt reads from each step besides the failing one. `metadata` is optional and only tells why a model stopped. */
export type PromptStep = Pick<SpanRow, "spanId" | "spanType" | "input" | "output" | "modelId" | "toolName" | "parentSpanId" | "errorType" | "errorMessage"> & { createdAt: string; metadata?: unknown };

const MAX_STEPS = 8;
const MAX_STEPS_LONG = 20;
// A section with at least this much room shows more steps and more of each.
const LONG_ROOM = 6000;
// Tried from the longest down until the section fits the room it has.
const SIDE_LIMITS = [900, 600, 400, 260, 160, 90];
const SIDE_LIMITS_LONG = [6000, 3000, 2000, 1400, ...SIDE_LIMITS];
// How a long JSON value is shortened, gentlest first: items kept of each list, characters kept of each text.
const JSON_LIMITS = [[40, 400], [12, 400], [6, 200], [3, 160], [3, 60], [2, 60], [1, 60], [1, 30]];
const MAX_FIELDS = 60;
const MAX_LIST = 200;
// Steps nearest to the failure that are looked at for a repeat of the step before them.
const MAX_COMPARED = 80;
const REPEAT_MIN_CHARS = 120;
// Text read per shortened value, so a huge result can't hold up the page. Far more than a prompt can show.
const READ_CHARS = 60_000;
// Values are cleaned at this length first and shortened afterwards, so a secret is never cut in half.
const SCAN_CHARS = 6000;
const CUT_SHORT = /"(?:finish_?reason|stop_?reason)"\s*:\s*"(?:length|max_tokens|MAX_TOKENS)"/i;

const isModel = (step: PromptStep) => isModelSpanType(step.spanType) || stepKind(step.spanType) === "llm";

/** Python prints an object it can't describe as its class and its place in memory, which tells a reader nothing. */
export const withoutObjects = (text: string) => text.replace(/\b\w+=<[\w.]+ object at 0x[\da-f]+>(?:, )?/gi, "").replace(/<(?:[\w.]*\.)?(\w+) object at 0x[\da-f]+>/gi, "<$1>");

// Masking "tom\u00e1s@example.com" can leave the backslash of the letter behind, and then the JSON no longer parses.
const HALF_ESCAPE = /(?<!\\)\\+(?=\[redacted)/gi;

/** A recorded payload with secrets hidden, parsed when it is JSON. */
const readPayload = (payload: string) => parsePayload(hideSecrets(payload).replace(HALF_ESCAPE, ""));

type Recorded = { input: unknown; given: unknown; output: unknown };
const recordings = new WeakMap<PromptStep, Partial<Recorded>>();

/** What a step recorded, read once however many texts are built from it. `given` is the input without printed objects. */
function recorded<K extends keyof Recorded>(step: PromptStep, part: K): unknown {
  const known = recordings.get(step) ?? {};
  recordings.set(step, known);
  if (!(part in known)) known[part] = readPayload(part === "given" ? withoutObjects(step.input) : step[part as "input" | "output"]);
  return known[part];
}

const asRecord = (value: unknown) => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null);

/** The conversation in a model call's input: a message list, or an object holding one next to its instructions. */
function conversation(value: unknown): ChatMessage[] | null {
  const holder = asRecord(value);
  const list = holder ? holder.messages ?? holder.contents ?? holder.input : value;
  const system = [holder?.instructions, holder?.system].filter((text): text is string => typeof text === "string" && !!text.trim()).map((content) => ({ role: "system", content }));
  if (holder && typeof list === "string") return [...system, { role: "user", content: list }];
  if (!Array.isArray(list)) return null;
  // Tool calls and results can sit between the messages without a role of their own.
  const messages = chatMessages(list.filter((item) => asRecord(item)?.role || asRecord(item)?.parts));
  return messages ? [...system, ...messages] : null;
}

const PRINTED_MESSAGE = /^content=[\s\S]* additional_kwargs=/;

/**
 * A LangChain message as Python prints it, down to its text and tool calls: the ids, model settings and usage around them
 * fill a prompt without saying anything about the failure. Other text comes back unchanged.
 */
function shortMessage(text: string): string {
  if (/^Send\(node=/.test(text)) return text.replace(/, \\?'state\\?': \{[\s\S]*$/, "})");
  if (!PRINTED_MESSAGE.test(text)) return text;
  const at = text.lastIndexOf(" additional_kwargs=");
  const content = text.slice("content=".length, at);
  const calls = / tool_calls=(\[[\s\S]*?\])(?: invalid_tool_calls=| usage_metadata=|$)/.exec(text.slice(at))?.[1];
  // A tool that failed says so only here, and so does a call whose arguments the model wrote as broken JSON.
  const broken = / invalid_tool_calls=(\[[\s\S]*?\])(?: usage_metadata=|$)/.exec(text.slice(at))?.[1];
  const extra = `${/ status='error'/.test(text.slice(at)) ? " status='error'" : ""}${broken && broken !== "[]" ? ` invalid_tool_calls=${broken}` : ""}`;
  // The provider's own content parts repeat the tool calls.
  const said = calls && calls !== "[]" ? (/^(?:''|""|\[)/.test(content) ? `tool_calls=${calls}` : `${content} tool_calls=${calls}`) : content;
  return said + extra;
}

const shortMessages = (value: unknown): unknown =>
  typeof value === "string" ? shortMessage(value)
    : Array.isArray(value) ? value.map(shortMessages)
    : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).map(([name, item]) => [name, shortMessages(item)])) : value;

/** The message inside a LangChain model result: { generations: [[{ message }]] }. */
function generatedMessage(output: unknown): unknown {
  const generations = asRecord(output)?.generations;
  const message = asRecord(Array.isArray(generations) && Array.isArray(generations[0]) ? asRecord(generations[0][0])?.message : null);
  if (!message) return output;
  const calls = Array.isArray(message.tool_calls) ? message.tool_calls.flatMap((item) => {
    const call = asRecord(item);
    if (!call) return [];
    // Some recordings hold the arguments only in the provider's own content part.
    const part = Array.isArray(message.content) ? message.content.map(asRecord).find((item) => item && call.id && (item.call_id === call.id || item.id === call.id)) : null;
    const args = call.args ?? part?.arguments ?? part?.input;
    return [{ function: { name: call.name, arguments: args === undefined ? "arguments not recorded" : typeof args === "string" ? args : JSON.stringify(args) } }];
  }) : [];
  // The provider's own content parts repeat the tool calls.
  return [{ role: "assistant", content: calls.length && typeof message.content !== "string" ? "" : message.content, tool_calls: calls }];
}

const isPrinted = (list: unknown): list is string[] => Array.isArray(list) && list.length > 0 && list.every((item) => typeof item === "string" && PRINTED_MESSAGE.test(item));
const printedList = (value: unknown) => { const list = asRecord(value)?.messages ?? (Array.isArray(value) ? value : [value]); return isPrinted(list) ? list : null; };
/** The text of a printed message without its quotes. Empty for a list of content parts. */
const printedText = (message: string) => /^content=(['"])([\s\S]*)\1$/.exec(message.slice(0, message.lastIndexOf(" additional_kwargs=")))?.[2].replace(/\\n/g, "\n").replace(/\\(['"])/g, "$1") ?? "";

/** What makes two recordings of a message the same one: its text and the ids of its tool calls. Empty when it has neither. */
const messageKey = (text: string, callIds: string[]) => (text || callIds.length ? JSON.stringify([text, ...callIds]) : "");
const printedKey = (message: string) => messageKey(printedText(message), [...(/ tool_calls=(\[[\s\S]*?\]) invalid_tool_calls=/.exec(message)?.[1] ?? "").matchAll(/'id': '([^']+)'/g)].map((match) => match[1]));

/** Keys of the messages an agent step only passed along, or null when it recorded anything else worth reading. */
function passedAlong(step: PromptStep): string[] | null {
  if (stepKind(step.spanType) !== "agent" || step.errorType || step.errorMessage) return null;
  const keys: string[] = [];
  for (const value of [recorded(step, "input"), recorded(step, "output")]) {
    const list = printedList(value);
    if (!list || Object.keys(asRecord(value) ?? {}).some((name) => name !== "messages" && name !== "remaining_steps")) return null;
    keys.push(...list.map(printedKey));
  }
  return keys.every(Boolean) ? keys : null;
}

/** The key of a LangChain model call's answer, to recognise it in the agent steps around that call. */
function answerKey(step: PromptStep): string {
  const value = recorded(step, "output");
  const generations = asRecord(value)?.generations;
  const message = asRecord(Array.isArray(generations) && Array.isArray(generations[0]) ? asRecord(generations[0][0])?.message : null);
  if (!message) return "";
  const ids = Array.isArray(message.tool_calls) ? message.tool_calls.map((call) => String(asRecord(call)?.id ?? "")).filter(Boolean) : [];
  return messageKey(typeof message.content === "string" ? message.content : "", ids);
}

/** The steps without the agent steps that only pass along messages the prompt already shows, as every LangGraph wrapper does. */
function withoutRepeats(steps: PromptStep[], request: string): PromptStep[] {
  const seen = new Set([messageKey(request, []), ...steps.filter(isModel).map(answerKey)]);
  return steps.filter((step) => {
    const keys = passedAlong(step);
    if (!keys) return true;
    const fresh = keys.some((key) => !seen.has(key));
    keys.forEach((key) => seen.add(key));
    return fresh;
  });
}

/** The spans that were still open around a step: its parent, that parent's parent, and so on. */
function ancestorsOf(parentOf: Map<string, string>, step: PromptStep) {
  const found = new Set<string>();
  for (let id = step.parentSpanId; id && !found.has(id); id = parentOf.get(id) ?? "") found.add(id);
  return found;
}

/** Names of the tools the run called. Model calls and the agents around the steps also carry a tool name, and are left out. */
export function toolNames(steps: PromptStep[]): string[] {
  const parents = new Set(steps.map((step) => step.parentSpanId));
  return [...new Set(steps.filter((step) => {
    if (isModel(step) || stepKind(step.spanType) === "agent") return false;
    return step.spanType !== "error" || (!step.modelId && !parents.has(step.spanId));
  }).map((step) => step.toolName).filter(Boolean))];
}

const isToolResult = (text: string) => /^tool_result\b/.test(text);
const USER_TEXT = /"role"\s*:\s*"user"\s*,\s*"content"\s*:\s*"((?:[^"\\]|\\.)+)"/g;

/** The newest thing the user said in a recorded payload. Plain text counts as said by the user. */
function userText(payload: string): string {
  const value = readPayload(payload);
  const messages = conversation(value);
  if (messages) return messages.filter((message) => message.role === "user" && message.content.trim() && !isToolResult(message.content)).at(-1)?.content ?? "";
  if (typeof value !== "string") return "";
  if (!/^\s*[[{]/.test(value)) return value;
  // Cut or masked JSON no longer parses; a whole user message in it can still be read.
  const last = [...value.slice(0, SCAN_CHARS).matchAll(USER_TEXT)].at(-1)?.[1];
  if (!last) return "";
  try {
    return JSON.parse(`"${last}"`) as string;
  } catch {
    return last;
  }
}

/**
 * What the run was asked to do: the input of the agent around the steps, else the user's message in the first model
 * call that has one. A tool's input is never offered as the request. Empty when nothing recorded shows it.
 */
export function requestOf(ordered: PromptStep[]): string {
  const root = ordered.find((step) => !step.parentSpanId);
  const isTool = root && !isModel(root) && stepKind(root.spanType) !== "agent" && !ordered.some((step) => step.parentSpanId === root.spanId);
  if (root && !isTool) {
    const value = readPayload(root.input);
    const printed = printedList(value)?.filter((message) => !/ tool_calls=| tool_call_id=/.test(message)).map(printedText).filter(Boolean).at(-1);
    if (printed) return printed;
    // Other shapes, such as {"question": "..."}, are shown as recorded.
    const input = conversation(value) || typeof value === "string" ? userText(root.input) : root.input;
    if (pruneEmpty(value) !== undefined && input.trim()) return input;
  }
  for (const step of ordered) {
    const text = isModel(step) ? userText(step.input) : "";
    if (text.trim()) return text;
  }
  return "";
}

/** What a run's page says the agent was asked. `text` is empty when the step holds the question in a form that can't be shown as text. */
export type Asked = { stepId: string; from: "run" | "model" | "agent"; text: string } | { stepId: null; why: "off" | "missing" };

const LEFT_OUT = /^\[(?:content )?not (?:recorded|captured)\]$/i;
const holdsText = (step: PromptStep) => !LEFT_OUT.test(step.input.trim()) && pruneEmpty(readPayload(step.input)) !== undefined;

/** The newest message in a model call's input, or "" when that message has no text or the recording was cut. An older message is never used in its place. */
function newestQuestion(value: unknown): string {
  if (typeof value === "string") return /^\s*[[{]/.test(value) ? "" : value;
  // Some SDKs name the message or the message list "prompt".
  const prompt = asRecord(value)?.prompt;
  const messages = conversation(value) ?? (typeof prompt === "string" ? [{ role: "user", content: prompt }] : conversation(prompt));
  if (messages) return messages.filter((message) => message.role === "user" && !isToolResult(message.content)).at(-1)?.content ?? "";
  // LangChain wraps the printed messages of one call in a list of its own.
  const printed = printedList(Array.isArray(value) && value.length === 1 && Array.isArray(value[0]) ? value[0] : value);
  const said = printed?.filter((message) => !/ tool_calls=| tool_call_id=/.test(message)).at(-1);
  return said ? printedText(said) : "";
}

/** What a run was given: its question, or its arguments as recorded. */
function ownInput(value: unknown): string {
  const input = callInput(value);
  const fields = asRecord(input);
  // A chat next to another text can be the history that came with a new question, so both are shown.
  const besides = fields && Object.entries(fields).some(([name, item]) => typeof item === "string" && item.trim() && !/^(?:input|prompt|system|instructions|model)$/.test(name));
  return (besides ? "" : newestQuestion(input)) || (typeof input === "string" ? input : JSON.stringify(input));
}

/**
 * What the agent was asked, for the run's page: the run's own input when it was sent, else the newest user message in its
 * first model step, else the input of the first agent step inside it. Side calls, such as writing a chat title, are passed
 * over unless nothing else holds a question. Null when the run is a single tool call.
 */
export function askedOf(ordered: PromptStep[]): Asked | null {
  const root = ordered.find((step) => !step.parentSpanId);
  const model = ordered.find((step) => isModel(step) && !isInternalCall({ input: step.input, metadata: typeof step.metadata === "string" ? step.metadata : undefined }));
  const rootIsModel = Boolean(root && isModel(root));
  if (root && !rootIsModel && stepKind(root.spanType) === "tool" && !model) return null;
  if (root && !rootIsModel && stepKind(root.spanType) !== "tool" && holdsText(root)) return { stepId: root.spanId, from: "run", text: ownInput(readPayload(root.input)).trim() };
  if (model && holdsText(model)) return { stepId: model.spanId, from: "model", text: newestQuestion(readPayload(model.input)).trim() };
  const agent = ordered.find((step) => step !== root && stepKind(step.spanType) === "agent" && holdsText(step));
  if (agent) return { stepId: agent.spanId, from: "agent", text: ownInput(readPayload(agent.input)).trim() };
  // A lone call can look like a side call and still be the question, unless the app marked it as one.
  const lone = model ? undefined : ordered.find((step) => isModel(step) && holdsText(step) && !isInternalCall({ metadata: typeof step.metadata === "string" ? step.metadata : undefined }));
  if (lone) return { stepId: lone.spanId, from: "model", text: newestQuestion(readPayload(lone.input)).trim() };
  const off = [root, model].some((step) => step && (LEFT_OUT.test(step.input.trim()) || contentNotRecorded(step.metadata as string | object | undefined)));
  return { stepId: null, why: off ? "off" : "missing" };
}

const USER_TURN = /\\?["'](?:role|type)\\?["']\s*:\s*\\?["'](?:user|human)\\?["']|\bHumanMessage\(/g;

/** How many times the user spoke in the input the request was read from. */
export function userTurns(ordered: PromptStep[]): number {
  const turns = [ordered.find((step) => !step.parentSpanId), ordered.find(isModel)].map((step) => (step?.input.slice(0, SCAN_CHARS).match(USER_TURN) ?? []).length);
  return Math.max(...turns);
}

const sortedKeys = (_: string, value: unknown) => value && typeof value === "object" && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1))) : value;
const sameText = (value: unknown) => JSON.stringify(typeof value === "string" ? parsePayload(value) : value, sortedKeys);

/** The calls a model asked for in its answer: each tool's name and arguments. */
function askedCalls(answer: unknown, found: { name: string; given: string }[] = [], depth = 0): { name: string; given: string }[] {
  if (!answer || typeof answer !== "object" || depth > 8) return found;
  const { name, arguments: list, input, args } = answer as Record<string, unknown>;
  const given = list ?? input ?? args;
  if (typeof name === "string" && given !== undefined) found.push({ name, given: sameText(given) });
  else for (const inner of Object.values(answer)) askedCalls(inner, found, depth + 1);
  return found;
}

/** The named arguments a tool step was called with, or null when some were given by position. */
function namedArguments(step: PromptStep): string | null {
  if (step.input.length > READ_CHARS) return null;
  const value = recorded(step, "given");
  const record = asRecord(Array.isArray(value) && value.length === 1 ? value[0] : value);
  if (!record || !Array.isArray(record.args) || !("kwargs" in record)) return record ? sameText(record) : null;
  return record.args.every((item) => /^<\w+>$/.test(String(item))) ? sameText(record.kwargs) : null;
}

/**
 * The model calls that only started the steps right after them, with exactly the arguments those steps show. Listing
 * both would halve the room. The call nearest to the failure stays, because it shows the agent's instructions.
 */
function onlyStarted(all: PromptStep[]): Set<PromptStep> {
  const found = new Set<PromptStep>();
  const steps = all.slice(-MAX_COMPARED);
  const nearest = steps.findLast(isModel);
  steps.forEach((step, index) => {
    if (!isModel(step) || step === nearest || step.errorType || step.errorMessage) return;
    const next = steps.findIndex((other, at) => at > index && isModel(other));
    const started = steps.slice(index + 1, next < 0 ? undefined : next).filter((other) => stepKind(other.spanType) === "tool");
    if (!started.length) return;
    const answer = recorded(step, "output");
    // What the model said besides the calls can hold its reasoning.
    if (!answer || typeof answer !== "object" || valuesIn(answer).some((value) => value.length > 80 && !/^\s*[[{]/.test(value))) return;
    const asked = askedCalls(answer);
    if (asked.length && asked.length === started.length && asked.every((call, at) => call.name === started[at].toolName && call.given === namedArguments(started[at]))) found.add(step);
  });
  return found;
}

/** Separate values of three characters or more in a payload, so a step that first produced one can be found. */
function valuesIn(payload: unknown): string[] {
  const found = new Set<string>();
  const walk = (value: unknown) => {
    if (found.size >= 20) return;
    if (value && typeof value === "object") Object.values(value).forEach(walk);
    else if ((typeof value === "string" || typeof value === "number") && String(value).length >= 3 && !isMaskedText(String(value))) found.add(String(value));
  };
  walk(payload);
  return [...found];
}

/** The steps most likely to explain a failure, best first: where its values first came from, empty or failed results, then the nearest ones. */
function mostTelling(ran: PromptStep[], failing: PromptStep, request: string): PromptStep[] {
  // The steps nearest to the failure keep their messages, so repeats are looked for from there.
  const before = withoutRepeats([...ran].reverse(), request).reverse();
  const origins = valuesIn(recorded(failing, "given")).flatMap((value) => before.find((step) => step.output.includes(value)) ?? []);
  const nearest = [...before].reverse();
  const problems = nearest.filter((step) => step.errorType || (!isModel(step) && isEmptyToolResult(step.output)));
  return [...new Set([...[...new Set(origins)].slice(0, 3), ...problems.slice(0, 2), ...nearest])].slice(0, MAX_STEPS_LONG);
}

/** One line of cleaned text, shortened in the middle because an ending (a cut-off answer, a last field) is often the clue. */
function squeeze(text: string, max: number): { text: string; cut: boolean } {
  if (text.length <= max) return { text, cut: false };
  const chars = Array.from(text);
  const head = Math.ceil(max * 0.65);
  const tail = max - head;
  if (chars.length <= max) return { text, cut: false };
  return { text: `${chars.slice(0, head).join("")} … [${chars.length - max} characters cut] … ${chars.slice(-tail).join("")}`, cut: true };
}

const holdsOne = (value: unknown, wanted: Set<string>): boolean =>
  value && typeof value === "object" ? Object.entries(value).some(([name, item]) => wanted.has(name) || holdsOne(item, wanted)) : typeof value === "string" && wanted.has(value);

/** The items of a list to keep: first the ones a later step used, such as the offer that was ordered, then from the start. */
function mostWanted(list: unknown[], items: number, picked: Set<string>): unknown[] {
  if (list.length <= items || !picked.size) return list.slice(0, items);
  const places = list.slice(0, MAX_LIST).map((item, at) => ({ at, used: holdsOne(item, picked) }));
  const kept = [...places.filter((place) => place.used), ...places.filter((place) => !place.used)].slice(0, items);
  return kept.sort((a, b) => a.at - b.at).map(({ at }) => list[at]);
}

/**
 * A JSON value with its long lists and texts shortened but every field name kept, because the name or value the code
 * should have used is often in the middle. Texts are cleaned before they are cut, so a secret is never cut in half.
 */
function shortValue(value: unknown, items: number, chars: number, picked: Set<string>, room = { left: READ_CHARS }): unknown {
  if (room.left <= 0 && value && (typeof value === "object" || (typeof value === "string" && value.length > chars))) return "[not read]";
  room.left -= 20;
  if (typeof value === "string") {
    // Tool servers and web calls often return JSON as text.
    const inner = value.length > chars + 40 && /^\s*[{[]/.test(value) ? readPayload(value) : null;
    if (inner && typeof inner === "object") return shortValue(inner, items, chars, picked, room);
    room.left -= Math.min(value.length, SCAN_CHARS);
    const text = sanitizePromptText(value, SCAN_CHARS);
    // The note about the cut takes room too, so a slightly longer text stays whole.
    return text.length > chars + 40 ? squeeze(text, chars).text : text;
  }
  if (Array.isArray(value)) {
    const kept = mostWanted(value, items, picked).map((item) => shortValue(item, items, chars, picked, room));
    return value.length > items ? [...kept, `… ${value.length - items} more`] : kept;
  }
  const record = asRecord(value);
  if (!record) return value;
  const fields = Object.entries(record);
  const kept = fields.slice(0, MAX_FIELDS).map(([name, item]) => [name, shortValue(item, items, chars, picked, room)]);
  return Object.fromEntries(fields.length > MAX_FIELDS ? [...kept, ["…", `${fields.length - MAX_FIELDS} more fields`]] : kept);
}

/** One recorded value on one line, for a prompt. JSON held inside JSON loses its extra quoting, so it reads better. */
const oneLine = (value: unknown) => sanitizePromptText((typeof value === "string" ? value : JSON.stringify(value) ?? "").replace(/(?<!\\)\\+"/g, '"'), SCAN_CHARS).replace(/\s+/g, " ");

/** `raw` is the whole recorded text the side came from. `short` keeps the shortened versions made so far, because several lengths are tried for the same value. */
type Side = { name: string; text: string; value?: unknown; raw?: string; short: string[] };

/** A side within `max` characters: whole, else with its JSON shortened, else cut in the middle. */
function fitSide(side: Side, max: number, picked: Set<string>): { text: string; cut: boolean } {
  if (side.text.length <= max || !side.value || typeof side.value !== "object") return squeeze(side.text, max);
  let text = side.text;
  for (const [i, [items, chars]] of JSON_LIMITS.entries()) {
    text = side.short[i] ??= oneLine(shortValue(side.value, items, chars, picked));
    if (text.length <= max) break;
  }
  return { text: squeeze(text, max).text, cut: true };
}

/** What a step recorded, cleaned once. A model call shows its instructions and its decision instead of the whole conversation. */
function sidesOf(step: PromptStep, request: string): { instructions: string; sides: Side[]; partial: boolean } {
  const sides: Side[] = [];
  const add = (name: string, value: unknown) => { const text = oneLine(value); if (text.trim()) sides.push({ name, text, value, raw: name === "input" ? step.input : step.output, short: [] }); };
  const input = shortMessages(recorded(step, "given"));
  const messages = isModel(step) ? conversation(input) : null;
  const printed = isModel(step) && Array.isArray(input) && Array.isArray(input[0]) ? input[0] : null;
  const asked = printed?.length === 1 && printed[0] === `'${request}'`;
  if (!messages && !asked && (!isModel(step) || step.input.trim() !== request.trim())) add("input", input);
  if (step.errorType || step.errorMessage) add("error", [step.errorType, hideSecrets(step.errorMessage ?? "")].filter(Boolean).join(": "));
  else {
    const answer = recorded(step, "output");
    const output = shortMessages(isModel(step) ? generatedMessage(answer) : answer);
    const reply = isModel(step) ? chatMessages(output, { reply: true })?.map((message) => message.content).filter(Boolean).join("\n") : "";
    const stopped = isModel(step) && CUT_SHORT.test(`${step.output} ${typeof step.metadata === "string" ? step.metadata : JSON.stringify(step.metadata ?? "")}`);
    add(stopped ? "output, stopped at the model's output limit" : "output", reply || output || "(nothing recorded)");
  }
  const instructions = oneLine((messages ?? []).filter((message) => /^(?:system|developer)$/.test(message.role)).map((message) => message.content).join("\n"));
  return { instructions, sides, partial: !!messages };
}

/**
 * The steps that ran before the failing one, nearest first, within `room` characters. Everything from the trace is
 * cleaned and kept on one line, so recorded text cannot start a heading or pass for another step.
 * An agent that fails in its own code started first and fails last, so the steps inside the failing one count as before it.
 * Empty when no such step recorded anything.
 */
export function stepsBefore(ordered: PromptStep[], failing: PromptStep, request: string): (room: number) => string {
  const parentOf = new Map(ordered.map((step) => [step.spanId, step.parentSpanId]));
  const around = ancestorsOf(parentOf, failing);
  const at = ordered.indexOf(failing);
  const ranBefore = (step: PromptStep, index: number) => ancestorsOf(parentOf, step).has(failing.spanId) || (index < at && (isModel(step) || !around.has(step.spanId)));
  const ran = ordered.filter((step, index) => step !== failing && ranBefore(step, index) && (step.input.trim() || step.output.trim() || step.errorType));
  const started = onlyStarted([...ran, failing]);
  const before = ran.filter((step) => !started.has(step));
  if (!before.length) return () => "";
  const ranked = mostTelling(before, failing, request);
  const cleaned = new Map<PromptStep, ReturnType<typeof sidesOf>>();
  const sidesFor = (step: PromptStep) => cleaned.get(step) ?? cleaned.set(step, sidesOf(step, request)).get(step)!;
  // The time lets a reader judge recorded dates, such as a token that had already expired.
  const time = Date.parse(failing.createdAt);
  const startedAt = Number.isFinite(time) ? ` The failing step started at ${new Date(time).toISOString()}.` : "";
  // Ids and other exact values that the steps were called with.
  const picked = new Set([failing, ...before].filter((step) => !isModel(step) && step.input.length <= READ_CHARS).flatMap((step) => valuesIn(recorded(step, "given"))).filter((value) => value.length >= 4 && value.length <= 60 && /\d/.test(value)));
  const render = (count: number, limit: number) => {
    const steps = ranked.slice(0, count).sort((a, b) => before.indexOf(b) - before.indexOf(a));
    const left = before.length - steps.length;
    const seen = new Set<string>();
    const shown = new Map<string, string>();
    const lines = steps.map((step) => {
      const { instructions, sides, partial } = sidesFor(step);
      const fresh: Side[] = instructions && !seen.has(instructions) ? [{ name: "instructions", text: instructions, short: [] }] : [];
      seen.add(instructions);
      const short = [...fresh, ...sides].map((side) => {
        // Agents often read the same thing twice. The second copy would only take room from the other steps.
        // The recorded text decides, because two different values can look alike once they are cleaned and cut.
        const key = `${side.text}\n${side.raw}`;
        const earlier = side.text.length > REPEAT_MIN_CHARS && shown.get(key);
        if (earlier) return { name: side.name, text: `(the same as the ${earlier} above)`, cut: false };
        shown.set(key, `${side.name} of ${sanitizePromptLabel(stepName(step), 80)}`);
        return { name: side.name, ...fitSide(side, limit, picked) };
      });
      // The id is only worth its length when there is more to read than what is shown here.
      const id = partial || short.some((side) => side.cut) ? `, step id ${sanitizePromptLabel(step.spanId, 80)}` : "";
      return [`- ${sanitizePromptLabel(stepName(step), 80)} (${isModel(step) ? "model call" : sanitizePromptLabel(step.spanType, 30)}${id})`, ...short.map((side) => `  ${side.name}: ${side.text}`)].join("\n");
    });
    return [`## Steps before the failure\nNearest to the failure first.${startedAt}${left ? ` ${left} more earlier ${left === 1 ? "step is" : "steps are"} not shown.` : ""}${started.size ? " Model calls that only started the next step with the same values are left out." : ""}`, ...lines].join("\n");
  };
  // Shorter texts first, then fewer steps, the least telling ones going first.
  return (room) => {
    const long = room >= LONG_ROOM;
    const most = Math.min(ranked.length, long ? MAX_STEPS_LONG : MAX_STEPS);
    for (const limit of long ? SIDE_LIMITS_LONG : SIDE_LIMITS) {
      const text = render(most, limit);
      if (text.length <= room) return text;
    }
    for (let count = most - 1; count > 0; count -= 1) {
      const text = render(count, SIDE_LIMITS.at(-1)!);
      if (text.length <= room) return text;
    }
    return "";
  };
}
