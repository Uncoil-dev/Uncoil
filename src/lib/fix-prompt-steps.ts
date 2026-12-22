import { chatMessages, parsePayload, stepKind, type ChatMessage } from "@/components/dashboard/tracing/format";
import { isEmptyToolResult, pruneEmpty } from "@/components/dashboard/collapsible-payload.helpers";
import { isModelSpanType } from "./delivery-uncertainty.ts";
import { sanitizePromptLabel, sanitizePromptText } from "./prompt-sanitize";
import { redactRecord } from "./redaction.ts";
import { stepName } from "./trace-diff";
import type { SpanRow } from "./tinybird";

/** What the fix prompt reads from each step besides the failing one. `metadata` is optional and only tells why a model stopped. */
export type PromptStep = Pick<SpanRow, "spanId" | "spanType" | "input" | "output" | "modelId" | "toolName" | "parentSpanId" | "errorType" | "errorMessage"> & { createdAt: string; metadata?: unknown };

const MAX_STEPS = 8;
// Tried from the longest down until the section fits the room it has.
const SIDE_LIMITS = [400, 260, 160, 90];
// Values are cleaned at this length first and shortened afterwards, so a secret is never cut in half.
const SCAN_CHARS = 6000;
const CUT_SHORT = /"(?:finish_?reason|stop_?reason)"\s*:\s*"(?:length|max_tokens|MAX_TOKENS)"/i;

const isModel = (step: PromptStep) => isModelSpanType(step.spanType) || stepKind(step.spanType) === "llm";

// In JSON that was cut there is no telling where a secret's object ends, so everything after its name is dropped.
const OPEN_SECRET = /((?:password|passwd|passphrase|pwd|private[_-]?key|credentials?|secrets?|tokens?|api[_-]?key|authorization|cookie|signature)[\\"']{0,8}\s{0,8}:\s{0,8}[\\"']{0,8})[[{][\s\S]*/i;

/** A recorded payload with every value under a secret's name hidden, at any depth and inside JSON kept as text. Depth is limited, so odd nesting is safe to walk. */
function readPayload(payload: string): unknown {
  const inner = (value: unknown, depth: number): unknown => {
    if (typeof value === "string") {
      if (depth > 12 || !/^\s*[[{"]/.test(value)) return value.replace(OPEN_SECRET, "$1[REDACTED_SECRET]");
      try {
        return JSON.stringify(inner(redactRecord({ value: JSON.parse(value) }).value, depth + 1));
      } catch {
        return value.replace(OPEN_SECRET, "$1[REDACTED_SECRET]");
      }
    }
    if (Array.isArray(value)) return value.map((item) => inner(item, depth + 1));
    if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, inner(item, depth + 1)]));
    return value;
  };
  return parsePayload(inner(payload, 0) as string);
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

/** The spans that were still open around a step: its parent, that parent's parent, and so on. */
function ancestorsOf(steps: PromptStep[], step: PromptStep) {
  const parentOf = new Map(steps.map((item) => [item.spanId, item.parentSpanId]));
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

/** Separate values of three characters or more in a payload, so a step that first produced one can be found. */
function valuesIn(payload: string): string[] {
  const found = new Set<string>();
  const walk = (value: unknown) => {
    if (found.size >= 20) return;
    if (value && typeof value === "object") Object.values(value).forEach(walk);
    else if ((typeof value === "string" || typeof value === "number") && String(value).length >= 3) found.add(String(value));
  };
  walk(readPayload(payload));
  return [...found];
}

/** The steps most likely to explain a failure, best first: where its values first came from, empty or failed results, then the nearest ones. */
function mostTelling(before: PromptStep[], failing: PromptStep): PromptStep[] {
  const origins = valuesIn(failing.input).flatMap((value) => before.find((step) => step.output.includes(value)) ?? []);
  const nearest = [...before].reverse();
  const problems = nearest.filter((step) => step.errorType || (!isModel(step) && isEmptyToolResult(step.output)));
  return [...new Set([...[...new Set(origins)].slice(0, 3), ...problems.slice(0, 2), ...nearest])].slice(0, MAX_STEPS);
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

type Side = { name: string; text: string };

/** What a step recorded, cleaned once. A model call shows its instructions and its decision instead of the whole conversation. */
function sidesOf(step: PromptStep, request: string): { instructions: string; sides: Side[]; partial: boolean } {
  // JSON held inside JSON loses its extra quoting, so it reads better.
  const clean = (value: unknown) => sanitizePromptText((typeof value === "string" ? value : JSON.stringify(value) ?? "").replace(/(?<!\\)\\+"/g, '"'), SCAN_CHARS).replace(/\s+/g, " ");
  const sides: Side[] = [];
  const add = (name: string, value: unknown) => { const text = clean(value); if (text.trim()) sides.push({ name, text }); };
  const input = readPayload(step.input);
  const messages = isModel(step) ? conversation(input) : null;
  if (!messages && (!isModel(step) || step.input.trim() !== request.trim())) add("input", input);
  if (step.errorType || step.errorMessage) add("error", [step.errorType, step.errorMessage].filter(Boolean).join(": "));
  else {
    const output = readPayload(step.output);
    const reply = isModel(step) ? chatMessages(output, { reply: true })?.map((message) => message.content).filter(Boolean).join("\n") : "";
    const stopped = isModel(step) && CUT_SHORT.test(`${step.output} ${typeof step.metadata === "string" ? step.metadata : JSON.stringify(step.metadata ?? "")}`);
    add(stopped ? "output, stopped at the model's output limit" : "output", reply || output || "(nothing recorded)");
  }
  const instructions = clean((messages ?? []).filter((message) => /^(?:system|developer)$/.test(message.role)).map((message) => message.content).join("\n"));
  return { instructions, sides, partial: !!messages };
}

/**
 * The steps that ran before the failing one, nearest first, within `room` characters. Everything from the trace is
 * cleaned and kept on one line, so recorded text cannot start a heading or pass for another step.
 * Empty when no earlier step recorded anything.
 */
export function stepsBefore(ordered: PromptStep[], failing: PromptStep, request: string, room: number): string {
  const around = ancestorsOf(ordered, failing);
  const before = ordered.slice(0, ordered.indexOf(failing)).filter((step) => (isModel(step) || !around.has(step.spanId)) && (step.input.trim() || step.output.trim() || step.errorType));
  if (!before.length) return "";
  const ranked = mostTelling(before, failing).map((step) => ({ step, ...sidesOf(step, request) }));
  // The time lets a reader judge recorded dates, such as a token that had already expired.
  const time = Date.parse(failing.createdAt);
  const started = Number.isFinite(time) ? ` The failing step started at ${new Date(time).toISOString()}.` : "";
  const render = (count: number, limit: number) => {
    const steps = ranked.slice(0, count).sort((a, b) => before.indexOf(b.step) - before.indexOf(a.step));
    const left = before.length - steps.length;
    const seen = new Set<string>();
    const lines = steps.map(({ step, instructions, sides, partial }) => {
      const fresh = instructions && !seen.has(instructions) ? [{ name: "instructions", text: instructions }] : [];
      seen.add(instructions);
      const short = [...fresh, ...sides].map((side) => ({ name: side.name, ...squeeze(side.text, limit) }));
      // The id is only worth its length when there is more to read than what is shown here.
      const id = partial || short.some((side) => side.cut) ? `, step id ${sanitizePromptLabel(step.spanId, 80)}` : "";
      return [`- ${sanitizePromptLabel(stepName(step), 80)} (${isModel(step) ? "model call" : sanitizePromptLabel(step.spanType, 30)}${id})`, ...short.map((side) => `  ${side.name}: ${side.text}`)].join("\n");
    });
    return [`## Steps before the failure\nNearest to the failure first.${started}${left ? ` ${left} more earlier ${left === 1 ? "step is" : "steps are"} not shown.` : ""}`, ...lines].join("\n");
  };
  // Shorter texts first, then fewer steps, the least telling ones going first.
  for (const limit of SIDE_LIMITS) {
    const text = render(ranked.length, limit);
    if (text.length <= room) return text;
  }
  for (let count = ranked.length - 1; count > 0; count -= 1) {
    const text = render(count, SIDE_LIMITS.at(-1)!);
    if (text.length <= room) return text;
  }
  return "";
}
