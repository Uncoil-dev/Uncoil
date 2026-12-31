import { UNCOIL_REGION_HOSTS, type UncoilRegion } from "./index";

export interface FixOptions {
  apiKey?: string;
  region?: UncoilRegion;
  host?: string;
  /** Replaces the global fetch, for tests. */
  fetch?: typeof fetch;
  /** Replaces process.env, for tests. */
  env?: NodeJS.ProcessEnv;
}

export interface FixResult {
  runId: string;
  fingerprint: string | null;
  note: string;
}

/** Longest note the API stores. */
export const FIX_NOTE_LIMIT = 500;

/**
 * Records what fixed a failed run. The server finds the failure's fingerprint from the run's
 * first failing step, so later runs that fail the same way can show this note.
 */
export async function runFix(runId: string, note: string, options: FixOptions = {}): Promise<FixResult> {
  const env = options.env ?? process.env;
  const apiKey = (options.apiKey || env.UNCOIL_API_KEY || "").trim();
  if (!apiKey) throw new Error("No API key was found. Set UNCOIL_API_KEY, run `npx \"@uncoil.dev/sdk\" login`, or pass --key.");
  const trimmed = note.trim();
  if (!trimmed) throw new Error("The fix note is empty. Usage: uncoil fix <runId> \"what fixed it\"");
  if (trimmed.length > FIX_NOTE_LIMIT) throw new Error(`The fix note is ${trimmed.length} characters; the limit is ${FIX_NOTE_LIMIT}.`);
  const region: UncoilRegion = options.region ?? (/^uncoil_sk_live_us_/.test(apiKey) ? "us" : env.UNCOIL_REGION?.toLowerCase() === "us" ? "us" : "eu");
  const host = (options.host || env.UNCOIL_HOST || UNCOIL_REGION_HOSTS[region]).replace(/\/$/, "");
  let response: Response;
  try {
    response = await (options.fetch ?? fetch)(`${host}/api/v1/fixes`, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ runId, note: trimmed }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch { throw new Error(`Could not reach ${host}. Check your connection, region and UNCOIL_HOST.`); }
  if (response.status === 401 || response.status === 403) throw new Error("The host rejected this API key. Check the key and region.");
  const body = (await response.json().catch(() => ({}))) as { error?: string; fingerprint?: string };
  if (response.status === 404) throw new Error(body.error || `Run ${runId} was not found in this project.`);
  if (!response.ok) throw new Error(body.error || `Saving the fix failed (HTTP ${response.status}).`);
  return { runId, fingerprint: body.fingerprint ?? null, note: trimmed };
}

export function formatFix(result: FixResult): string {
  return `Saved. The next run that fails the same way will show this note.${result.fingerprint ? ` (failure ${result.fingerprint})` : ""}`;
}

export interface VerifyResult {
  groupId: string;
  since: string;
  status: "fixed" | "better" | "still_failing" | "too_early" | "no_baseline" | "came_back" | "weak_baseline" | "not_comparable" | "recovered" | "error_gone";
  runsBefore: number;
  failedBefore: number;
  runsAfter: number;
  failedAfter: number;
  lastFailedRunId: string | null;
  lastFailedAt: string | null;
  /** Of the runs that failed this way, how many a retry saved (the run still ended with run_end). Missing from older servers. */
  recoveredBefore?: number;
  recoveredAfter?: number;
  /** Runs since the fix before the first one that failed this way, and runs from that one on. Missing from older servers. */
  cleanRunsAfter?: number;
  runsSinceReturn?: number;
  /** More clean runs that would show the fix worked: 0 when they are in, null when it failed again or more runs cannot show it. Missing from older servers. */
  runsNeeded?: number | null;
  /** Runs since the fix that did not fail this way, but where the same step failed with a different error. Missing from older servers. */
  otherErrorsAfter?: number;
  /** Only when no run since reached the failing step: runs since in the same environment and trace name that did not reach it. */
  runsWithoutStep?: number;
  /** Runs since the fix that failed this way in a setup other than the compared one. Any of them rules out "fixed". Missing from older servers. */
  failedElsewhere?: number;
  /** Of those, how many a retry saved. */
  recoveredElsewhere?: number;
  /** Only when the last 30 days were compared: runs right before the fix, after the last failure. */
  quietRunsBefore?: number;
  /** Runs since the fix that hit the error and are still running, in none of the other counts. Missing from older servers. */
  runningAfter?: number;
  /** came_back because the fix held for a clean stretch and the failure then returned. */
  returned?: boolean;
  /** Only with error_gone: a tool that came back empty in the runs that failed and still does. */
  emptyStep?: { toolName: string; failedBefore: number; emptyBefore: number; runsAfter: number; emptyAfter: number; lastRunId: string };
  /** The newest run since the fix failed this way, whatever the status. Missing from older servers. */
  latestRunFailed?: boolean;
  /** The last 24 hours of the after window, counted on its own. Only present when the fix is over two days old. */
  recent?: { runs: number; failed: number; hours: number };
  /**
   * The setup that was compared: environment, trace name and step (its tool and its model, each when the step has one). Empty
   * text means the runs sent none. `others` counts setups with this error that were not checked. Missing when the
   * error never happened before the fix.
   */
  cohort?: { environment: string; traceName: string; toolName: string; modelId: string; others: number };
}

/**
 * Asks whether a fix worked: how many runs failed the same way as `runId` (or error group `group`) since `since`
 * (2h, 7d, a date or a release name; default: the newest saved fix note), against the same stretch before it, or
 * against the last 30 days before it when that stretch has under 20 runs.
 */
export async function runVerify(target: { runId?: string; group?: string; since?: string }, options: FixOptions = {}): Promise<VerifyResult> {
  const env = options.env ?? process.env;
  const apiKey = (options.apiKey || env.UNCOIL_API_KEY || "").trim();
  if (!apiKey) throw new Error("No API key was found. Set UNCOIL_API_KEY, run `npx \"@uncoil.dev/sdk\" login`, or pass --key.");
  const region: UncoilRegion = options.region ?? (/^uncoil_sk_live_us_/.test(apiKey) ? "us" : env.UNCOIL_REGION?.toLowerCase() === "us" ? "us" : "eu");
  const host = (options.host || env.UNCOIL_HOST || UNCOIL_REGION_HOSTS[region]).replace(/\/$/, "");
  const query = new URLSearchParams(Object.entries(target).filter((entry): entry is [string, string] => Boolean(entry[1])));
  let response: Response;
  try {
    response = await (options.fetch ?? fetch)(`${host}/api/v1/fixes/check?${query}`, { headers: { Authorization: `Bearer ${apiKey}` }, signal: AbortSignal.timeout(20_000) });
  } catch { throw new Error(`Could not reach ${host}. Check your connection, region and UNCOIL_HOST.`); }
  if (response.status === 401 || response.status === 403) throw new Error("The host rejected this API key. Check the key and region.");
  const body = (await response.json().catch(() => ({}))) as { error?: string; check?: VerifyResult };
  if (!response.ok || !body.check) throw new Error(body.error || `The fix check failed (HTTP ${response.status}).`);
  return body.check;
}

const rate = (failed: number, runs: number) => `${failed} of ${runs} run${runs === 1 ? "" : "s"}`;

/** Too few runs for a verdict: what has been seen since the fix, and what would settle it. */
function unproven(result: VerifyResult): string {
  const { runsAfter, failedAfter, failedBefore, runsNeeded, runsWithoutStep } = result;
  if (runsAfter === 0) {
    return runsWithoutStep
      ? `Not tested yet: ${runsWithoutStep} run${runsWithoutStep === 1 ? "" : "s"} since, but none reached the step that failed. Run the input that failed before, or check whether the step was removed or renamed.`
      : "Not tested yet: no runs since. Run the input that failed before to check the fix.";
  }
  if (failedAfter > 0) return `Happened again: ${rate(failedAfter, runsAfter)} since failed the same way. Too little seen to tell whether it happens less often.`;
  const seen = `No repeat so far: ${runsAfter} run${runsAfter === 1 ? "" : "s"} since, none failed the same way.`;
  const quiet = (result.quietRunsBefore ?? 0) > 10 ? ` It had already stayed away for the last ${result.quietRunsBefore} runs before.` : "";
  return runsNeeded
    ? `${seen}${quiet} Not proven yet: about ${runsNeeded} more clean run${runsNeeded === 1 ? "" : "s"} would show it is fixed.`
    : `${seen}${quiet} It failed only ${failedBefore === 1 ? "once" : `${failedBefore} times`} in the earlier runs compared, so clean runs alone cannot rule out a rare error. Run the input that failed before to be sure.`;
}

export function formatVerify(result: VerifyResult): string {
  const counts = `Since ${result.since}: ${rate(result.failedAfter, result.runsAfter)} failed this way. Before: ${rate(result.failedBefore, result.runsBefore)}.`;
  const unsure = result.runsNeeded !== undefined && (result.status === "too_early" || result.status === "weak_baseline");
  const verdict = result.status === "too_early" && result.runningAfter ? `Too early to tell: ${result.runningAfter} ${result.runningAfter === 1 ? "run that hit it is" : "runs that hit it are"} still running.` : unsure ? unproven(result) : {
    fixed: "Fixed: no run has failed this way since.",
    better: "Better: it still happens, but less than half as often.",
    still_failing: "Still failing.",
    too_early: "Too early to tell: fewer than 20 runs since.",
    no_baseline: "Nothing to compare: it did not fail this way in the stretch before either.",
    came_back: result.returned ? "Came back: the fix held for a clean stretch, then it failed again at over half the earlier rate." : "Came back: the last 24 hours failed at over half the earlier rate.",
    weak_baseline: "Cannot tell: the earlier rate rests on under 20 earlier runs or under 3 earlier failures, or is too low to expect 3 failures since the fix.",
    not_comparable: "Cannot compare: the failing step names no trace and no tool or model, so no runs can be matched to it.",
    recovered: "Runs recover: the error still happens, but a retry saved every run that hit it since.",
    error_gone: "Error gone, but check the cause.",
  }[result.status] ?? `Uncoil answered "${result.status}", which this version of the SDK does not know. Run it with @uncoil.dev/sdk@latest.`;
  const latest = result.latestRunFailed && result.status !== "still_failing" && result.status !== "came_back" && result.status !== "recovered" ? "The latest run failed this way." : "";
  const returned = result.returned && result.cleanRunsAfter !== undefined && result.runsSinceReturn
    ? `The first ${result.cleanRunsAfter} runs since were clean, then ${rate(result.failedAfter, result.runsSinceReturn)} failed this way.`
    : "";
  const saved = result.recoveredAfter ? `A retry saved ${result.recoveredAfter} of those since, ${result.recoveredBefore ?? 0} before.` : "";
  const elsewhere = result.failedElsewhere ? `${result.failedElsewhere} run${result.failedElsewhere === 1 ? "" : "s"} since failed this way in another setup.${result.recoveredElsewhere ? ` A retry saved ${result.recoveredElsewhere === result.failedElsewhere ? "all" : result.recoveredElsewhere} of those.` : ""}` : "";
  const other = result.otherErrorsAfter ? `${rate(result.otherErrorsAfter, result.runsAfter)} since failed at the same step with a different error.` : "";
  const recent = result.recent ? `Last ${result.recent.hours} hours: ${rate(result.recent.failed, result.recent.runs)} failed this way.` : "";
  const empty = result.emptyStep
    ? `${result.emptyStep.toolName} still came back empty in ${rate(result.emptyStep.emptyAfter, result.emptyStep.runsAfter)} since${result.cohort?.toolName ? " where the step that failed did not go through" : ""}, as it did in ${result.emptyStep.emptyBefore} of the ${result.emptyStep.failedBefore} that failed. Read run ${result.emptyStep.lastRunId} to see whether it did what was asked.`
    : "";
  const cohort = result.cohort;
  const setup = cohort
    ? `Checked ${[cohort.environment || "no environment", cohort.traceName || "unnamed trace", cohort.toolName && cohort.modelId ? `${cohort.toolName} (${cohort.modelId})` : cohort.toolName || cohort.modelId || "no tool or model"].join(" · ")}.${cohort.others > 0 ? ` Also seen in ${cohort.others} other ${cohort.others === 1 ? "setup" : "setups"}, not checked.` : ""}`
    : "";
  return [verdict, empty, elsewhere, latest, counts, returned, saved, other, recent, setup, result.lastFailedRunId ? `Last failed run: ${result.lastFailedRunId} (${result.lastFailedAt})` : ""].filter(Boolean).join("\n");
}
