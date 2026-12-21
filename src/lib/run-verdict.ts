/**
 * Two separate verdicts for one run: how it executed and what its checks say about the outcome.
 * There is no combined label. Recovery, a completed status or a recorded error never decides whether the
 * result was right; only a check result speaks to that.
 */

/** Latest check results for the run, "loading" while they are read, "unavailable" where this view cannot read them. */
export type CheckResults = { failed: string[]; passed: string[]; /** True when older check results were not read, so more checks may exist. */ incomplete?: boolean } | "loading" | "unavailable";

/**
 * Builds check results from the feedback maps: every failed name when known, else the single older value.
 * Pass `incomplete` for a run whose check read hit its limit.
 */
export function checkResultsFrom({ allFailed, failed, passed, incomplete }: { allFailed?: string[]; failed?: string; passed?: string[]; incomplete?: boolean }): Exclude<CheckResults, string> {
  const failedNames = allFailed?.length ? allFailed : failed ? [failed] : [];
  return { failed: failedNames, passed: passed ?? [], ...(incomplete ? { incomplete: true } : {}) };
}
export type Execution = "running" | "completed" | "failed" | "recovered" | "unknown";
export type Outcome = "check_passed" | "check_failed" | "mixed" | "unverified" | "checks_loading" | "checks_unavailable";

export type RunVerdict = {
  execution: Execution;
  outcome: Outcome;
  failedChecks: string[];
  passedChecks: string[];
  /** True when older check results were not read, so the lists may be missing checks. */
  checksIncomplete: boolean;
  executionLine: string;
  outcomeLine: string;
  /** How to inspect the failed checks, or null when none failed. */
  inspect: string | null;
  /** True when a failed execution or a failed check is known. Missing, loading or unavailable checks never set it. */
  needsAttention: boolean;
};

const FAILED_STATUS = /^(?:failed|failure|error|errored|timeout|timed_out)$/;
const DONE_STATUS = /^(?:completed|complete|success|succeeded|ok)$/;
const OPEN_STATUS = /^(?:running|pending|queued|started|in_progress)$/;

/** Said wherever check results for a run are shown and its check read stopped at the limit. */
export const OLDER_CHECKS_NOT_READ = "Older check results were not read";

/** Opening text of the Ask AI panel for a run, from its latest check results. */
export function askPanelIntro({ failed, passed, incomplete = false, checksLoaded }: { failed: string[]; passed: string[]; incomplete?: boolean; checksLoaded: boolean }): string {
  const note = incomplete ? ` ${OLDER_CHECKS_NOT_READ}, so more checks may have failed.` : "";
  if (failed.length) {
    const more = failed.length - 1;
    return `Check ${String.fromCharCode(0x201c)}${failed[0]}${String.fromCharCode(0x201d)} returned false${more > 0 ? ` (+${more} more failed)` : ""}.${note} Compare the answer with the evaluator rule.`;
  }
  if (passed.length) {
    return incomplete
      ? `Newest check results passed on this run (${passed.join(", ")}). ${OLDER_CHECKS_NOT_READ}, so other checks may have failed. Ask anything about it. Answers point to the exact steps they come from.`
      : `Quality checks passed on this run (${passed.join(", ")}). Ask anything about it. Answers point to the exact steps they come from.`;
  }
  return `Ask anything about this run. Answers point to the exact steps they come from.${incomplete ? ` ${OLDER_CHECKS_NOT_READ}.` : checksLoaded ? " No pass or fail check has scored it." : ""}`;
}

const plain = (value: string | undefined, max = 120) => (value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const names = (list: string[]) => list.map((name) => `"${name}"`).join(", ");

/**
 * Only a stored failed status makes the execution failed. A summary error count or a failed step alone leaves it
 * unknown (the stored status may still be loading or missing), so the text never claims a failure it cannot show.
 */
export function runVerdict({ status, recovered, hasFailedStep, checks }: {
  status?: string; errorCount?: number; recovered?: boolean; hasFailedStep: boolean; checks: CheckResults;
}): RunVerdict {
  const state = plain(status, 40).toLowerCase();
  const failedChecks = typeof checks === "object" ? checks.failed.map((name) => plain(name)).filter(Boolean) : [];
  const passedChecks = typeof checks === "object" ? checks.passed.map((name) => plain(name)).filter(Boolean) : [];

  let execution: Execution;
  if (OPEN_STATUS.test(state)) execution = "running";
  else if (FAILED_STATUS.test(state)) execution = "failed";
  else if (recovered) execution = "recovered";
  else if (DONE_STATUS.test(state)) execution = "completed";
  else execution = "unknown";

  let outcome: Outcome;
  if (checks === "loading") outcome = "checks_loading";
  else if (checks === "unavailable") outcome = "checks_unavailable";
  else if (failedChecks.length && passedChecks.length) outcome = "mixed";
  else if (failedChecks.length) outcome = "check_failed";
  else if (passedChecks.length) outcome = "check_passed";
  else outcome = "unverified";

  const executionLine = {
    running: "Still running. No verdict yet.",
    completed: "Execution completed.",
    failed: hasFailedStep ? "Execution failed." : "Execution failed, but no captured step recorded an error.",
    recovered: "Execution recovered after an earlier error. Recovery says nothing about whether the result was right.",
    unknown: "Execution status is not recorded.",
  }[execution];

  const failedText = failedChecks.length ? `${failedChecks.length === 1 ? "Check" : "Checks"} ${names(failedChecks)} failed.` : "";
  const passedText = passedChecks.length ? `${passedChecks.length === 1 ? "Check" : "Checks"} ${names(passedChecks)} passed. This covers only what that check measures.` : "";
  const checksIncomplete = typeof checks === "object" && checks.incomplete === true;
  const partial = checksIncomplete ? ` ${OLDER_CHECKS_NOT_READ}.` : "";
  const outcomeLine = {
    check_failed: failedText + partial,
    check_passed: passedText + partial,
    mixed: `${failedText} ${passedText}${partial}`,
    unverified: checksIncomplete ? `No check result was found in the newest results.${partial} The outcome is not verified.` : "No check has scored this run, so the outcome is not verified.",
    checks_loading: "Check results are loading.",
    checks_unavailable: "Check results are not available in this view.",
  }[outcome];

  const inspect = failedChecks.length
    ? `Open the result of ${failedChecks.length === 1 ? "the check" : "each failed check"} ${names(failedChecks)}, read what it expected, and compare that with the run's final output.`
    : null;

  const needsAttention = execution !== "running" && (execution === "failed" || failedChecks.length > 0);
  return { execution, outcome, failedChecks, passedChecks, checksIncomplete, executionLine, outcomeLine, inspect, needsAttention };
}
