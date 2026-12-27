import { causeFromSteps, type SentencePart } from "./cause-from-steps";
import { isTimeoutEvidence } from "./delivery-uncertainty.ts";
import { failsByItself, shortStepFix, type ShortFix } from "./error-group-fix.ts";
import { exitCodeText } from "./explain-failure.ts";
import type { PromptStep } from "./fix-prompt-steps";
import { hideSecrets } from "./hide-secrets.ts";
import { stepName } from "./trace-diff.ts";

type FailedStep = PromptStep & { latencyMs?: number; timedOut?: boolean };
export type FailureLine = { title: SentencePart[]; line: SentencePart[] };

const MAX_ERROR = 120;

/** The first line of the error, short enough to read at a glance. */
function firstLine(step: FailedStep): string {
  const text = (hideSecrets(step.errorMessage).split(/\r?\n/).find((line) => line.trim()) ?? step.errorType).trim();
  const chars = Array.from(text);
  return chars.length > MAX_ERROR ? `${chars.slice(0, MAX_ERROR - 1).join("")}…` : text;
}

/**
 * What went wrong at a failed step, in one title and one line. A refusal or an outage explains itself, so it comes
 * first. Then what the earlier steps show, the known errors, an exit code, and last the error's own words.
 */
export function failureLine(ordered: FailedStep[], failing: FailedStep, endedRun: boolean): FailureLine {
  const step: SentencePart = { step: failing.spanId, name: stepName(failing) };
  const quoted = firstLine(failing);
  const ownWords: SentencePart[] = quoted ? ["“", { value: quoted }, "”"] : ["The step was marked as failed without a message."];
  const fromRule = (known: ShortFix): FailureLine => {
    const [before, after] = known.title.split("{step}");
    return { title: after === undefined ? [known.title] : [before, step, after].filter(Boolean), line: known.line ? [known.line] : ownWords };
  };

  const known = shortStepFix(failing);
  if (known && (failsByItself(failing) || isTimeoutEvidence(failing))) return fromRule(known);
  const cause = causeFromSteps(ordered, failing.spanId);
  if (cause) return { title: cause.title, line: cause.detail };
  if (known) return fromRule(known);
  const title = [step, endedRun ? " failed and the run ended there" : " failed"];
  const exit = exitCodeText(failing.errorType, failing.errorMessage);
  if (exit) return { title, line: [`${exit[0].toUpperCase()}${exit.slice(1)}.`] };
  return { title, line: quoted ? [...ownWords, ". Claude can look for the reason in your agent's code."] : ownWords };
}
