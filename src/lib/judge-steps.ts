/** What a run did before its final answer, cut to a size an AI judge can read. Text rules only, no model call. */
import { MODEL_TYPES, partialChunk, startTime, TOOL_TYPES, type GroundingSpan } from "./answer-grounding.ts";
import { redactJudgeText } from "./judge-redaction.ts";
import { redactCredentials, redactString } from "./redaction.ts";

export type JudgeSpan = GroundingSpan & { errorMessage?: string };
export type JudgeStep = { /** Its place among all tool steps of the run, so a judge can name it. */ n: number; tool: string; input: string; output: string; error?: string };
/** `conversation` is what the model was given: its instructions, earlier messages and the question. */
export type JudgeRun = { conversation: string; /** Said right beside the run when `conversation` is missing or holds only the question: a judge overlooks the same rule in its instructions. */ recordingGap?: string; steps: JudgeStep[]; earlierStepsLeftOut?: number; /** Figures of the answer that stand only in text that was cut away. Without them a judge would call them made up. */ figuresFoundElsewhere?: string[] };

/** Newest tool steps kept: a long run ends with the ones its answer rests on. */
export const MAX_JUDGE_STEPS = 25;
const MAX_NAME = 100;
const MAX_INPUT = 500;
const MAX_OUTPUT = 1_500;
const MAX_ALL_OUTPUTS = 20_000;
const MAX_ANSWER = 8_000;
const MAX_FIGURES = 30;
/** Long instructions often hold the facts an answer rests on. */
const MAX_CONVERSATION = 8_000;

const NO_CONVERSATION = "The agent's instructions and earlier messages were not recorded. A detail that no step mentions can come from there, so it is not made up. Only a contradiction, or an action in this run without a step, counts.";

/** Keeps the start and the end, because either can hold what matters, and says that something is missing. */
function clip(text: string, max: number) {
  if (text.length <= max) return text;
  const start = Math.ceil(max * 0.4);
  return `${text.slice(0, start)} [... ${text.length - max} characters left out ...] ${text.slice(text.length - (max - start))}`;
}

/** The usual rules, without the ones for phone and ID numbers: those hide order numbers and dates a judge needs, and redactJudgeText has its own. */
const TEXT_RULES = ["email", "api_key", "credit_card"];

/** Text as the judge may see it: credentials and personal data hidden, then cut. In that order, because a cut can take away the words that give a secret away. */
export function clean(text: string, max: number) {
  return clip(redactJudgeText(redactCredentials(redactString(text, TEXT_RULES))), max);
}

const figures = (text: string) => new Set((text.match(/\d+(?:[.,]\d+)*/g) ?? []).map((figure) => figure.replace(/,(?=\d{3}(?!\d))/g, "")));

/** The steps before the final answer, oldest first. */
const before = (spans: JudgeSpan[], endSpanId: string) => spans.filter((span) => span.spanId !== endSpanId && !partialChunk(span)).sort((a, b) => (startTime(a) ?? 0) - (startTime(b) ?? 0));
const isTool = (span: JudgeSpan) => TOOL_TYPES.test(span.spanType ?? "") || (span.spanType === "error" && Boolean(span.toolName));

/** The stored step that a judge names at the start of its reason ("Step 2 (get_order): ..."), or undefined when it names none. */
export function namedStep(spans: JudgeSpan[], endSpanId: string, reason: string) {
  const n = Number(/^\W*step (\d{1,4})\b/i.exec(reason)?.[1]);
  return n ? before(spans, endSpanId).filter(isTool)[n - 1]?.spanId : undefined;
}

/** Figures that a tool returned or a model was given before any model wrote them. One that a model wrote first may be made up, and later inputs only repeat it. */
function givenFigures(ordered: JudgeSpan[]) {
  const given = new Set<string>();
  const written = new Set<string>();
  for (const span of ordered) {
    const tool = isTool(span);
    if (!tool && !MODEL_TYPES.test(span.spanType ?? "")) continue;
    const [source, model] = tool ? [span.output, span.input] : [span.input, span.output];
    if (tool) for (const figure of figures(model ?? "")) if (!given.has(figure)) written.add(figure);
    for (const figure of figures(source ?? "")) if (!written.has(figure)) given.add(figure);
    if (!tool) for (const figure of figures(model ?? "")) if (!given.has(figure)) written.add(figure);
  }
  return given;
}

/** The tool steps of a run in order, and what its model was given. `endSpanId` is the step that holds the final answer. */
export function judgeRun(spans: JudgeSpan[], endSpanId: string): JudgeRun {
  const ordered = before(spans, endSpanId);
  const tools = ordered.filter(isTool);
  const models = ordered.filter((span) => MODEL_TYPES.test(span.spanType ?? "") && span.input?.trim());
  // With no tool recorded as a step of its own, the last call to the model is the one that may hold the tool results.
  const given = tools.length ? models[0] : models.at(-1);
  const kept = tools.slice(-MAX_JUDGE_STEPS);
  // Many steps share the room, so a long run costs no more than a few times a short one.
  const outputRoom = Math.min(MAX_OUTPUT, Math.floor(MAX_ALL_OUTPUTS / Math.max(kept.length, 1)));
  const conversation = clean(given?.input ?? "", MAX_CONVERSATION);
  const steps = kept.map((span, i) => {
    const error = span.errorMessage || span.errorType || (span.timedOut ? "timed out" : "");
    return { n: tools.length - kept.length + i + 1, tool: clean(span.toolName ?? "", MAX_NAME), input: clean(span.input ?? "", MAX_INPUT), output: clean(span.output ?? "", outputRoom), ...(error ? { error: clean(error, MAX_INPUT) } : {}) };
  });
  const shown = figures(conversation + steps.map((step) => ` ${step.input} ${step.output}`).join(""));
  const recorded = givenFigures(ordered);
  const end = spans.find((span) => span.spanId === endSpanId);
  const answer = end?.output ?? "";
  const nothingButTheQuestion = !given || given.input?.trim() === end?.input?.trim();
  const elsewhere = [...figures(clean(answer, MAX_ANSWER))].filter((figure) => !shown.has(figure) && recorded.has(figure)).slice(0, MAX_FIGURES);
  return {
    conversation,
    ...(nothingButTheQuestion ? { recordingGap: NO_CONVERSATION } : {}),
    steps,
    ...(tools.length > kept.length ? { earlierStepsLeftOut: tools.length - kept.length } : {}),
    ...(elsewhere.length ? { figuresFoundElsewhere: elsewhere } : {}),
  };
}
