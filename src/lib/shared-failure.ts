import type { SentencePart } from "./cause-from-steps";
import { endingFailure } from "./ending-failure.ts";
import { failureLine, safeToShow, type AfterFailure } from "./failure-line";
import { buildFixPrompt, COPIED_PROMPT_MAX_CHARS, type FixPromptSpan } from "./fix-prompt";
import { requestOf } from "./fix-prompt-steps";
import { isMaskedText } from "./masked-text.ts";
import { runEndedWell } from "./step-fix.ts";
import { isFailed } from "./trace-diff.ts";

/** What a shared page says about the step that broke the run. Everything in it may be read by anyone with the link. */
export type SharedFailure = {
  stepId: string;
  title: SentencePart[]; line: SentencePart[];
  /** The run got past this or is still going. */
  calm: boolean;
  /** What the buttons hand to a coding agent. Without it there are no buttons. */
  text?: string;
  /** The same text with more of the recorded steps, for the clipboard. */
  longText?: string;
  /** What the agent was asked, when that is recorded as plain words. */
  request?: string;
};

const MAX_NAME = 60;
const MAX_REQUEST = 300;
const shorten = (text: string, max: number) => { const chars = Array.from(text); return chars.length > max ? `${chars.slice(0, max - 1).join("")}…` : text; };

// Anyone can record a run and send its link, so what goes into a heading or an instruction has to look like a name.
const NAME = /^[\p{L}\p{N}_.:/@-]+(?: [\p{L}\p{N}_:-]+){0,3}$/u;
const nameOrNothing = (name: string) => (NAME.test(name) && !/https?:|www\./i.test(name) ? name : "");

// Reading a long run in full would keep the server busy for seconds each time its link is opened.
const MAX_READ = 200_000;
const MAX_FIELD = 40_000;
const MAX_ERROR = 300;

/** The steps with only the texts that can explain the failure: its own, the request, and the ones closest before it. */
function withinReach(ordered: FixPromptSpan[], failing: FixPromptSpan): FixPromptSpan[] {
  const at = ordered.indexOf(failing);
  const first = [failing, ordered.find((step) => !step.parentSpanId), ordered.find((step) => step.modelId)].filter((step) => step !== undefined);
  let room = MAX_READ;
  const read = new Map<FixPromptSpan, FixPromptSpan>();
  for (const step of new Set([...first, ...ordered.slice(0, at).reverse()])) {
    const kept = { ...step, input: step.input.slice(0, MAX_FIELD), output: step.output.slice(0, MAX_FIELD), errorMessage: step.errorMessage.slice(0, MAX_FIELD) };
    room -= kept.input.length + kept.output.length + kept.errorMessage.length;
    if (room < 0) break;
    read.set(step, kept);
  }
  // Equal texts keep equal marks, so a step that ran again with the same input still counts as the same call.
  const marks = new Map<string, string>();
  const mark = (text: string) => {
    if (!text) return "";
    if (!marks.has(text)) marks.set(text, `[truncated ${marks.size + 1}]`);
    return marks.get(text)!;
  };
  return ordered.map((step) => read.get(step) ?? { ...step, input: mark(step.input), output: mark(step.output), errorMessage: step.errorMessage.slice(0, MAX_ERROR) });
}

/**
 * The step that broke the run, found in the steps as they were recorded. Only its id and what the run did next leave
 * here. With `hideContent` the recorded words don't help to choose it, because the choice would tell something about them.
 */
export function findFailure(recorded: FixPromptSpan[], { isRunning, hideContent }: { isRunning: boolean; hideContent: boolean }): { stepId: string; after: AfterFailure } | null {
  // A step that worked can have a message that mentions a timeout.
  const steps = recorded.map((step) => {
    const failed = isFailed(step) || step.timedOut;
    return hideContent ? { ...step, input: "", output: "", errorType: failed ? "otel_error" : "", errorMessage: "" } : failed ? step : { ...step, errorMessage: "" };
  });
  const ending = endingFailure(steps);
  if (!ending) return null;
  const { step, endedRun } = ending;
  // An agent can report the error at the end and still do other things first.
  const isLast = !steps.some((other) => other.parentSpanId && other.createdAt > step.createdAt);
  return { stepId: step.spanId, after: isRunning ? "running" : runEndedWell(steps) ? "went on" : endedRun && isLast ? "ended" : "unknown" };
}

/**
 * The words and the text for a coding agent on a shared page. `steps` must already be cleaned for sharing: this only
 * repeats what they hold. With `hideContent` it says which step failed and nothing about why.
 */
export function sharedFailure(steps: FixPromptSpan[], { stepId, after }: { stepId: string; after: AfterFailure }, { nameOf, hideContent }: { nameOf: (stepId: string) => string; hideContent: boolean }): SharedFailure | null {
  const all = [...steps].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const failing = all.find((other) => other.spanId === stepId);
  if (!failing) return null;
  const calm = after === "went on" || after === "running";
  const named = (parts: SentencePart[]) => parts.map((part) => (typeof part === "object" && "step" in part ? { ...part, name: shorten(nameOrNothing(nameOf(part.step)) || "A step", MAX_NAME) } : part));
  if (hideContent) {
    return { stepId, calm, title: named([{ step: stepId, name: "" }, " failed"]), line: ["The sender hid the inputs, outputs and errors. Ask for a link that shows them if you want to fix it."] };
  }
  const ordered = withinReach(all, failing).map((other) => ({ ...other, toolName: nameOrNothing(other.toolName), modelId: nameOrNothing(other.modelId) }));
  const step = ordered[all.indexOf(failing)];
  const said = failureLine(ordered, step, after);
  const request = safeToShow(requestOf(ordered));
  return {
    stepId, calm, title: named(said.title), line: named(said.line),
    text: buildFixPrompt(ordered, stepId) ?? undefined,
    longText: buildFixPrompt(ordered, stepId, COPIED_PROMPT_MAX_CHARS) ?? undefined,
    request: request && !isMaskedText(request) && !/^[[{]/.test(request) ? shorten(request, MAX_REQUEST) : undefined,
  };
}
