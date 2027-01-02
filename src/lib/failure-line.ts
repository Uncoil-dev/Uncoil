import { causeFromSteps, type SentencePart } from "./cause-from-steps";
import { isTimeoutEvidence } from "./delivery-uncertainty.ts";
import { usedUpTime } from "./ending-failure.ts";
import { failsByItself, shortStepFix, STEP_LIMIT, type ShortFix } from "./error-group-fix.ts";
import { exitCodeText } from "./explain-failure.ts";
import type { PromptStep } from "./fix-prompt-steps";
import { hideSecrets } from "./hide-secrets.ts";
import { sanitizePromptLabel } from "./prompt-sanitize.ts";
import { stepName } from "./trace-diff.ts";
import { findRepeatedToolCalls } from "./trace-loops.ts";

type FailedStep = PromptStep & { latencyMs?: number; timedOut?: boolean };
export type FailureLine = { title: SentencePart[]; line: SentencePart[] };
/** What the run did after the failure. "unknown" when nothing recorded shows it. */
export type AfterFailure = "ended" | "went on" | "running" | "unknown";

const AFTER: Record<AfterFailure, string> = {
  ended: " failed and the run ended there", "went on": " failed, but the run went on after it", running: " failed. The run is still going.", unknown: " failed",
};

const MAX_ERROR = 120;

// Tracing libraries write these when the error came without words.
const NO_WORDS = /^(?:otel_error|errors?|exception|unknown(?: error)?|failed)?$/i;

/** The sentence inside an error that is JSON, such as {"error":{"message":"..."}} or a list of rejected fields. */
function saidIn(value: unknown, depth = 0): string {
  if (typeof value === "string") return value;
  if (!value || typeof value !== "object" || depth > 4) return "";
  if (Array.isArray(value)) return saidIn(value[0], depth + 1);
  const { message, error, detail, errors, path } = value as Record<string, unknown>;
  const said = [message, error, detail, errors].map((part) => saidIn(part, depth + 1)).find(Boolean) ?? "";
  return said && Array.isArray(path) && path.length ? `${path.join(".")}: ${said}` : said;
}

/** The one line of an error that says what happened: the last one of a Python traceback, the message in JSON, else the first. */
function tellingLine(message: string): string {
  const text = message.trim();
  if (/^[[{]/.test(text)) {
    try {
      const said = saidIn(JSON.parse(text)).trim();
      if (said) return /^[[{]/.test(said) && said !== text ? tellingLine(said) : said;
    } catch { /* Not whole JSON: read it as text. */ }
  }
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (/^Traceback \(most recent call last\)/.test(text)) return lines.at(-1) ?? "";
  // A line that only opens a bracket says nothing without the ones after it.
  return /[[{(]$/.test(lines[0] ?? "") ? lines.join(" ") : lines[0] ?? "";
}

/** Recorded text made fit to show large: secrets and contact details hidden, on one line. */
export const safeToShow = (text: string) => sanitizePromptLabel(hideSecrets(text), 400).trim();

/** What the error says, short enough to read at a glance, or nothing when it has no words. */
export function errorWords(step: FailedStep): string {
  const text = [tellingLine(hideSecrets(step.errorMessage)), step.errorType.trim()].map(safeToShow).find((words) => !NO_WORDS.test(words)) ?? "";
  const chars = Array.from(text);
  return chars.length > MAX_ERROR ? `${chars.slice(0, MAX_ERROR - 1).join("")}…` : text;
}

/**
 * What went wrong at a failed step, in one title and one line. A refusal or an outage explains itself, so it comes
 * first. Then what the earlier steps show, the known errors, an exit code, and last the error's own words. When the run
 * got past the failure or is still going, the title says that and the cause moves into the line.
 */
export function failureLine(ordered: FailedStep[], failing: FailedStep, after: AfterFailure): FailureLine {
  const step: SentencePart = { step: failing.spanId, name: stepName(failing) };
  const quoted = errorWords(failing);
  const ownWords: SentencePart[] = quoted ? [`“${quoted.replace(/\.+$/, "")}”.`] : ["The step was marked as failed without a message."];
  const title = [step, AFTER[after]];
  const withCause = (cause: FailureLine): FailureLine => (after === "went on" || after === "running" ? { title, line: [...cause.title, ". ", ...cause.line] } : cause);
  const fromRule = (known: ShortFix): FailureLine => {
    const [before, rest] = known.title.split("{step}");
    return withCause({ title: rest === undefined ? [known.title] : [before, step, rest].filter(Boolean), line: known.line ? [known.line] : ownWords });
  };

  if (ordered.some((root) => !root.parentSpanId && usedUpTime(ordered, root) === failing)) {
    return withCause({ title: [step, " was still running when the time limit was hit"], line: ["It took most of the run's time. It may still have gone through. Check that before you run it again."] });
  }
  const known = shortStepFix(failing);
  if (known && (failsByItself(failing) || isTimeoutEvidence(failing))) return fromRule(known);
  const cause = causeFromSteps(ordered, failing.spanId);
  if (cause) return withCause({ title: cause.title, line: cause.detail });
  const repeat = known && STEP_LIMIT.test(`${failing.errorType} ${failing.errorMessage}`) ? findRepeatedToolCalls(ordered.filter((other) => !other.errorType && !other.errorMessage))[0] : undefined;
  if (known && repeat) {
    return withCause({ title: [known.title], line: [{ step: repeat.spanIds[0], name: repeat.toolName }, ` ran ${repeat.count} times with the same input and gave the same result each time.`] });
  }
  if (known) return fromRule(known);
  const exit = exitCodeText(failing.errorType, failing.errorMessage);
  if (exit) return { title, line: [`${exit[0].toUpperCase()}${exit.slice(1)}.`] };
  return { title, line: quoted ? [...ownWords, " A coding tool can look for the reason in your agent's code."] : ownWords };
}
