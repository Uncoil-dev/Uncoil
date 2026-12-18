/**
 * Pushes this app's Inngest function list to the Inngest server after boot.
 *
 * The self-hosted Inngest server syncs an app only when the server starts or
 * when the app's last sync failed. A deploy that adds, removes or changes a
 * function is therefore not picked up on its own. A PUT to our own serve route
 * makes the SDK register the current functions with the server.
 *
 * The SDK registers the URL built from INNGEST_SERVE_ORIGIN, so callers must
 * only run this when that is set. Without it the SDK would register the
 * loopback address of this request, which the Inngest server cannot reach.
 */
export type InngestSyncOptions = {
  port?: string;
  attempts?: number;
  delayMs?: number;
  onFailure?: (message: string) => Promise<void> | void;
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function syncInngestFunctions({
  port = process.env.PORT || "3000",
  attempts = 24,
  delayMs = 5000,
  onFailure = reportSyncFailure,
}: InngestSyncOptions = {}): Promise<boolean> {
  const url = `http://127.0.0.1:${port}/api/inngest`;
  let lastError = "no attempt made";
  for (let attempt = 1; attempt <= attempts; attempt++) {
    // The server is not listening yet when instrumentation runs, so wait first.
    await sleep(delayMs);
    try {
      const res = await fetch(url, { method: "PUT" });
      const body = await res.text();
      if (res.ok) {
        console.info(`[inngest] functions synced after boot (attempt ${attempt}): ${body.slice(0, 200)}`);
        return true;
      }
      lastError = `HTTP ${res.status}: ${body.slice(0, 300)}`;
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
  }
  const message = `Inngest function sync after boot failed after ${attempts} attempts: ${lastError}`;
  console.error(`[inngest] ${message}`);
  await onFailure(message);
  return false;
}

async function reportSyncFailure(message: string) {
  const { reportCrash } = await import("@/lib/crash-report");
  await reportCrash({ source: "server", message, route: "/api/inngest" });
}
