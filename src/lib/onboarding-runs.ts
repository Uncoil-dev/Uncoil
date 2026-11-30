// Runs sent by setup checks rather than by the user's agent: the onboarding
// connection test (`onboarding-<uuid>`) and the SDK setup check (`doctor_<id>`).
const SETUP_CHECK_PREFIXES = ["onboarding-", "doctor_"];

export function isSetupCheckRun(runId: string): boolean {
  return SETUP_CHECK_PREFIXES.some((prefix) => runId.startsWith(prefix));
}

/** The last run in the list that the agent sent, skipping setup checks. */
export function latestAgentRun<T extends { runId: string }>(runs: readonly T[]): T | null {
  return runs.filter((run) => !isSetupCheckRun(run.runId)).at(-1) ?? null;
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
