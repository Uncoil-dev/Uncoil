/** What a run did before its final answer, cut to a size an AI judge can read. Text rules only, no model call. */
import { MODEL_TYPES, partialChunk, startTime, TOOL_TYPES, type GroundingSpan } from "./answer-grounding.ts";
import { redactJudgeText } from "./judge-redaction.ts";
import { redactCredentials, redactString } from "./redaction.ts";

export type JudgeSpan = GroundingSpan & { errorMessage?: string };
export type JudgeStep = { tool: string; input: string; output: string; error?: string };
/** `conversation` is what the model was given: its instructions, earlier messages and the question. */
export type JudgeRun = { conversation: string; steps: JudgeStep[]; earlierStepsLeftOut?: number };

/** Newest tool steps kept: a long run ends with the ones its answer rests on. */
export const MAX_JUDGE_STEPS = 25;
const MAX_NAME = 100;
const MAX_INPUT = 500;
const MAX_OUTPUT = 1_500;
const MAX_ALL_OUTPUTS = 20_000;
const MAX_CONVERSATION = 4_000;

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

/** The tool steps of a run in order, and what its model was given. `endSpanId` is the step that holds the final answer. */
export function judgeRun(spans: JudgeSpan[], endSpanId: string): JudgeRun {
  const ordered = spans.filter((span) => span.spanId !== endSpanId && !partialChunk(span)).sort((a, b) => (startTime(a) ?? 0) - (startTime(b) ?? 0));
  const tools = ordered.filter((span) => TOOL_TYPES.test(span.spanType ?? "") || (span.spanType === "error" && span.toolName));
  const models = ordered.filter((span) => MODEL_TYPES.test(span.spanType ?? "") && span.input?.trim());
  // With no tool recorded as a step of its own, the last call to the model is the one that may hold the tool results.
  const given = tools.length ? models[0] : models.at(-1);
  const kept = tools.slice(-MAX_JUDGE_STEPS);
  // Many steps share the room, so a long run costs no more than a few times a short one.
  const outputRoom = Math.min(MAX_OUTPUT, Math.floor(MAX_ALL_OUTPUTS / Math.max(kept.length, 1)));
  return {
    conversation: clean(given?.input ?? "", MAX_CONVERSATION),
    steps: kept.map((span) => {
      const error = span.errorMessage || span.errorType || (span.timedOut ? "timed out" : "");
      return { tool: clean(span.toolName ?? "", MAX_NAME), input: clean(span.input ?? "", MAX_INPUT), output: clean(span.output ?? "", outputRoom), ...(error ? { error: clean(error, MAX_INPUT) } : {}) };
    }),
    ...(tools.length > kept.length ? { earlierStepsLeftOut: tools.length - kept.length } : {}),
  };
}
