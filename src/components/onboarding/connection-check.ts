/** Turns a rejected test run into a plain next step instead of a raw status code. */
export function probeFailureMessage(status: number, reason?: string): string {
  if (status === 401) return "Uncoil did not recognise this key. Copy the key again or make a new one in API keys.";
  // Ingest answers 403 only for a key paused after a long overload.
  if (status === 403) return "This key is paused: it kept sending far more than the Free plan allows. Turn it back on in API keys.";
  if (status === 429) return "Too many requests from this key right now. Wait a minute, then send the test run again.";
  if (status >= 500) return "Something went wrong on our side. Your setup is fine; try again in a moment.";
  return reason ? `The test run was not accepted: ${reason}` : "The test run was not accepted. Try again, or contact support if it keeps happening.";
}

export type CloudHealth = "checking" | "healthy" | "down" | "unreachable";

/** "down" is our own answer that something is broken; "unreachable" is no answer at all, which can be the person's network. */
export async function readCloudHealth(fetcher: typeof fetch = fetch): Promise<CloudHealth> {
  try {
    const response = await fetcher("/api/health/region", { cache: "no-store" });
    return response.ok ? "healthy" : "down";
  } catch {
    return "unreachable";
  }
}

/** Sends one test run with the project's key, so people can tell "Uncoil is broken" from "my agent is not sending". Throws the reason in plain words. */
export async function sendTestRun(apiKey: string, fetcher: typeof fetch = fetch): Promise<void> {
  const runId = `onboarding-${crypto.randomUUID()}`;
  const response = await fetcher(`${window.location.origin}/api/ingest`, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      spanId: `${runId}-span`,
      runId,
      spanType: "run_end",
      createdAt: new Date().toISOString(),
      latencyMs: 1,
      input: "Uncoil onboarding connection check",
      output: "Connection accepted",
      traceName: "uncoil-onboarding-check",
      environment: "onboarding",
    }),
  }).catch(() => { throw new Error("The test run could not be sent. Check your connection and try again."); });
  if (response.ok) return;
  const body = await response.json().catch(() => ({})) as { error?: string };
  throw new Error(probeFailureMessage(response.status, body.error));
}
