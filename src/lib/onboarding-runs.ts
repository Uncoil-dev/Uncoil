// Runs sent by setup checks rather than by the user's agent: the onboarding
// connection test (`onboarding-<uuid>`), the SDK setup check (`doctor_<id>`) and
// the sample run of the SDK `test-trace` command (`test_trace_<id>`).
export const SETUP_CHECK_PREFIXES = ["onboarding-", "doctor_", "test_trace_"];

export function isSetupCheckRun(runId: string): boolean {
  return SETUP_CHECK_PREFIXES.some((prefix) => runId.startsWith(prefix));
}

/** The newest run the agent sent, skipping setup checks. The list is newest first, as `agentRuns.listByProject` returns it. */
export function latestAgentRun<T extends { runId: string }>(runs: readonly T[]): T | null {
  return runs.find((run) => !isSetupCheckRun(run.runId)) ?? null;
}

/**
 * Properties for the first-trace analytics event. The run that arrives here is
 * always one the agent sent (setup checks are skipped), so an accepted test
 * span is reported separately instead of changing the source.
 */
export function firstTraceProperties({
  elapsedSeconds,
  secondsSinceSignup,
  probeAccepted,
  region,
}: {
  elapsedSeconds: number;
  secondsSinceSignup: number | null;
  probeAccepted: boolean;
  region: string;
}) {
  return {
    elapsed_seconds: elapsedSeconds,
    seconds_since_signup: secondsSinceSignup,
    source: "agent",
    probe_accepted: probeAccepted,
    region,
  };
}

/** Minutes from project creation to the first run the agent sent, to one decimal. Null until both times are known. */
export function minutesToFirstTrace(createdAtMs: number | null | undefined, firstRunAtMs: number | null | undefined): number | null {
  if (createdAtMs == null || firstRunAtMs == null) return null;
  if (!Number.isFinite(createdAtMs) || !Number.isFinite(firstRunAtMs)) return null;
  return Math.round((Math.max(0, firstRunAtMs - createdAtMs) / 60_000) * 10) / 10;
}
