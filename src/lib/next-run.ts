import type { SentencePart } from "./cause-from-steps";
import { endingFailure } from "./ending-failure.ts";
import { errorWords } from "./failure-line";
import type { FixPromptSpan } from "./fix-prompt";
import { requestOf, userTurns } from "./fix-prompt-steps";
import { isMaskedText } from "./masked-text.ts";
import { actionableFailures } from "./step-fix.ts";
import { errorSignature, isFailed, stepName, stepType } from "./trace-diff.ts";

/** A finished run that started after the failed one, with its steps. `failed` is what the run list says about it. */
export type LaterRun = { runId: string; at: number; environment: string; failed: boolean; steps: FixPromptSpan[] };

/** What one later run did at the step that failed. */
export type RunCheck = {
  runId: string; at: number; environment: string;
  /** "called less": it ran the step, but fewer times than it took to fail, so the call that failed may be missing.
   *  "other input": no call that went through had the input of the one that failed. "input unknown": one of the two can't be read. */
  outcome: "passed" | "same error" | "other error" | "called less" | "other input" | "input unknown" | "not reached";
  asked: "same" | "other" | "unknown";
  /** What a new error says. */
  error?: string;
  /** The step that broke the run after it got past the one that failed before. */
  brokeAt?: string;
};

export type NextRun = {
  runId: string;
  tone: "good" | "bad" | "unsure" | "unknown";
  title: SentencePart[]; line: string;
  /** The one line for someone who opens the failed run without having pressed the button. Missing when it would say nothing. */
  since?: SentencePart[];
};

const inOrder = (steps: FixPromptSpan[]) => [...steps].sort((a, b) => a.createdAt.localeCompare(b.createdAt));

/** The request as one line of text, or nothing when it is hidden, cut or one turn of a longer chat and so can't be compared. */
function comparableRequest(ordered: FixPromptSpan[]): string {
  if (userTurns(ordered) > 1) return "";
  const text = requestOf(ordered).replace(/\s+/g, " ").trim();
  return isMaskedText(text) || /\[truncated/.test(text) ? "" : text;
}

const sameError = (a: FixPromptSpan, b: FixPromptSpan) => JSON.stringify(errorSignature(a)) === JSON.stringify(errorSignature(b));

const readable = (input: string) => Boolean(input.trim()) && !isMaskedText(input);

/** Spacing and the order of keys don't count. Long numbers are compared as text only: parsing rounds them, so two ids could look the same. */
function sameInput(a: string, b: string): boolean {
  const sorted = (_: string, value: unknown) => value && typeof value === "object" && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).sort(([x], [y]) => (x < y ? -1 : 1))) : value;
  if (a === b) return true;
  if (/\d{16}/.test(`${a} ${b}`)) return false;
  try { return JSON.stringify(JSON.parse(a), sorted) === JSON.stringify(JSON.parse(b), sorted); } catch { return false; }
}

/** Whether a call that went through had the input of the one that failed. The same tool can act on something else, such as another order. */
function throughWith(calls: FixPromptSpan[], failing: FixPromptSpan): "passed" | "other input" | "input unknown" {
  // The agent itself is compared by what it was asked, and a fix may change what a model is sent.
  if (!failing.parentSpanId || stepType(failing) === "llm") return "passed";
  const given = calls.map((step) => step.input).filter(readable);
  if (!readable(failing.input) || !given.length) return "input unknown";
  return given.some((input) => sameInput(input, failing.input)) ? "passed" : "other input";
}

/** Compares a later run with the step that failed. A failure that a retry got past counts as gone through. */
export function checkRun(failedRun: FixPromptSpan[], failedStepId: string, later: LaterRun): RunCheck | null {
  const before = inOrder(failedRun);
  const failing = before.find((step) => step.spanId === failedStepId);
  if (!failing) return null;
  const steps = inOrder(later.steps);
  const [was, now] = [comparableRequest(before), comparableRequest(steps)];
  const result = { runId: later.runId, at: later.at, environment: later.environment, asked: !was || !now ? "unknown" : was === now ? "same" : "other" } as const;

  const sameStep = (step: FixPromptSpan) => stepName(step) === stepName(failing);
  const reached = steps.filter(sameStep);
  if (!reached.length) return { ...result, outcome: "not reached" };
  const failures = actionableFailures(steps);
  // An agent that failed has not gone through, also when a failed step inside it is the one to fix.
  const failed = reached.filter((step) => failures.has(step.spanId) || (later.failed && !step.parentSpanId && isFailed(step)));
  if (failed.some((step) => sameError(step, failing))) return { ...result, outcome: "same error" };
  if (failed.length) return { ...result, outcome: "other error", error: errorWords(failed[0]) };
  // The step can work for one input and fail for the next. Repeats with the same input count once.
  const inputs = (list: FixPromptSpan[]) => new Set(list.map((step) => step.input)).size;
  const untilFailure = before.slice(0, before.indexOf(failing) + 1).filter(sameStep);
  if (inputs(reached) < inputs(untilFailure) && !reached.some((step) => step.input && step.input === failing.input)) return { ...result, outcome: "called less" };
  const ending = later.failed ? endingFailure(steps)?.step : undefined;
  return { ...result, outcome: throughWith(reached.filter((step) => !isFailed(step)), failing), brokeAt: ending && stepName(ending) };
}

/** "2 minutes ago", in whole words because it stands inside a sentence. */
export function timeAgo(at: number, now: number): string {
  const minutes = Math.floor((now - at) / 60_000);
  if (minutes < 1) return "just now";
  const [count, unit] = minutes < 60 ? [minutes, "minute"] : minutes < 24 * 60 ? [Math.floor(minutes / 60), "hour"] : [Math.floor(minutes / (24 * 60)), "day"];
  return `${count} ${unit}${count === 1 ? "" : "s"} ago`;
}

const upperFirst = (text: string) => `${text[0].toUpperCase()}${text.slice(1)}`;

const gotThere = (check: RunCheck) => check.outcome !== "not reached" && check.outcome !== "called less";

/** The run worth showing: the newest that was asked the same thing, else the newest that got to the step, else the newest. */
const pick = (newestFirst: RunCheck[]) =>
  newestFirst.find((check) => check.asked === "same" && gotThere(check)) ?? newestFirst.find(gotThere) ?? newestFirst[0];

/** Says what the runs since the failure did. It never says the problem is solved: one good run can be luck. */
export function describeNextRun(checks: RunCheck[], failed: {
  step: { step: string; name: string }; environment: string;
  /** What the agent was asked, when it is short enough to repeat. */
  request?: string;
  /** True when `checks` holds every run since: none is still going, unread, or beyond the end of the list. */
  all: boolean;
  /** True when a run that started later than these is still going. */
  running?: boolean; now: number;
}): NextRun | null {
  const runs = [...checks].sort((a, b) => b.at - a.at);
  const shown = pick(runs);
  if (!shown) return null;
  const { step } = failed;
  const which = failed.all && runs.length === 1 ? "the next run" : shown === runs[0] && !failed.running ? "the newest run" : "a later run";
  const when = timeAgo(shown.at, failed.now);
  const others = runs.filter((check) => check !== shown);
  const places = shown.environment && failed.environment && shown.environment !== failed.environment ? `That run was in ${shown.environment}, this one in ${failed.environment}.` : "";
  const say = (...parts: string[]) => parts.filter(Boolean).join(" ");
  const base = { runId: shown.runId };

  if (shown.outcome === "same error") {
    return { ...base, tone: "bad", title: [step, " failed the same way again"], line: say(`In ${which}, ${when}.`, places, "If that run had the fix, tell your coding tool it still fails."), since: [step, ` failed the same way in ${which}, ${when}.`] };
  }
  if (shown.outcome === "other error") {
    return { ...base, tone: "bad", title: [step, " now fails with another error"], line: say(shown.error ? `“${shown.error.replace(/\.+$/, "")}”.` : `In ${which}, ${when}. It gave no message.`, places), since: [step, ` failed with another error in ${which}, ${when}.`] };
  }
  if (shown.outcome === "not reached") {
    return { ...base, tone: "unsure", title: [`${upperFirst(which)} didn't get to `, step], line: say("It may have ended before that, or taken another way.", places) };
  }
  if (shown.outcome === "called less") {
    return { ...base, tone: "unsure", title: [`${upperFirst(which)} called `, step, " fewer times"], line: say("It may not have made the call that failed here, so check that run.", places) };
  }

  const since: SentencePart[] = [step, ` went through in ${which}, ${when}.`];
  if (shown.brokeAt) {
    return { ...base, tone: "unsure", title: [step, ` went through in ${which}, but `, { code: shown.brokeAt }, " failed"], line: say(`That run still ended with an error, ${when}.`, places), since: [step, ` went through in ${which}, ${when}, but `, { code: shown.brokeAt }, " failed."] };
  }
  const stillFailed = runs.filter((check) => check.outcome === "same error").length;
  const alsoPassed = others.length > 0 && others.every((check) => check.outcome === "passed" && !check.brokeAt);
  const record = !failed.all ? "" : stillFailed ? `It still failed in ${stillFailed} of the ${runs.length} runs since.` : alsoPassed ? `So did the other ${others.length === 1 ? "run" : `${others.length} runs`} since.` : "";
  if (shown.asked === "other") {
    return { ...base, tone: "unsure", title: [step, ` went through in ${which}, but it was asked something else`], line: say(`To be sure, ask it the same${failed.request ? `: “${failed.request}”` : ""}.`, record, places), since: [step, ` went through in ${which}, ${when}, but it was asked something else.`] };
  }
  if (shown.outcome === "other input") {
    return { ...base, tone: "unsure", title: [step, ` went through in ${which}, but with other input`], line: say("It may have acted on something else than the call that failed here, so check that run.", record, places), since: [step, ` went through in ${which}, ${when}, but with other input.`] };
  }
  if (shown.outcome === "input unknown") {
    return { ...base, tone: "unknown", title: [step, ` went through in ${which}`], line: say("We can't see whether it got the same input as the call that failed here, so check that run.", record, places), since };
  }
  // Failures before the good run fit a change made in between; one after it does not.
  const failedAfter = runs.some((check) => check.outcome === "same error" && check.at > shown.at);
  return shown.asked === "same"
    ? { ...base, tone: failedAfter ? "unsure" : "good", title: [step, ` went through in ${which}`], line: say(`The agent was asked the same thing, ${when}.`, record, places), since }
    : { ...base, tone: "unknown", title: [step, ` went through in ${which}`], line: say("We can't see what it was asked, so check that run.", record, places), since };
}
