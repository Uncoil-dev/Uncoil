import { CRASH_DIGEST_TO } from "@/lib/crash-report";
import type { JobHealth } from "@/lib/job-health";
import { claimOnce, releaseClaim } from "@/lib/redis-cache";
import { sendTransactionalEmail } from "@/lib/transactional-email";

/** At most one stall email per this many hours, however often the health check runs. */
export const STALL_ALERT_HOURS = 6;
const STALL_ALERT_KEY = "jobs:stall-alert";

const ago = (seconds: number | null) => {
  if (seconds === null) return "no finished run recorded";
  if (seconds < 2 * 3600) return `last finished ${Math.round(seconds / 60)} min ago`;
  return `last finished ${Math.round(seconds / 3600)} h ago`;
};

export function buildStallAlert(health: JobHealth) {
  const lines = health.stalled.map((id) => `- ${id}: ${ago(health.lastRunAgeS[id])}`);
  const text = [
    `${health.stalled.length} scheduled background ${health.stalled.length === 1 ? "job has" : "jobs have"} not run on time:`,
    "",
    ...lines,
    "",
    "Check that Inngest is running and that it has every function registered (Apps page, Resync).",
    "The hourly error digest runs on Inngest too, so it may be quiet until this is fixed.",
    `This email is sent at most once every ${STALL_ALERT_HOURS} hours while jobs stay late.`,
  ].join("\n");
  const subject = `Uncoil background jobs stalled: ${health.stalled.join(", ")}`;
  const html = `<pre style="font:13px/1.5 ui-monospace,monospace;white-space:pre-wrap">${text.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</pre>`;
  return { subject, text, html };
}

/**
 * Emails the owner when scheduled jobs are stalled. Sent straight from the app, not through Inngest,
 * because a stall usually means Inngest is the part that stopped. Never throws.
 */
export async function alertStalledJobs(health: JobHealth, now = Date.now()) {
  if (health.ok || !health.stalled.length) return { sent: false as const, reason: "healthy" as const };
  // Local and test servers have no scheduled jobs running, so their stalls are expected.
  if (process.env.NODE_ENV !== "production" || process.env.PLAYWRIGHT_LOCAL_SERVER === "1") return { sent: false as const, reason: "not production" as const };
  if (!CRASH_DIGEST_TO) return { sent: false as const, reason: "no address" as const };
  let claimed = false;
  try {
    claimed = await claimOnce(STALL_ALERT_KEY, STALL_ALERT_HOURS * 3600);
    if (!claimed) return { sent: false as const, reason: "recently sent" as const };
    // The Redis claim already limits this to one email per window, so the key only guards this one send.
    // "account" priority: a rare alert must not be held back to save the daily email allowance.
    const result = await sendTransactionalEmail({ to: CRASH_DIGEST_TO, priority: "account", ...buildStallAlert(health), idempotencyKey: `jobs-stall-${now}` });
    if (!result.delivered) throw new Error(`stall email not delivered (${result.mode})`);
    return { sent: true as const };
  } catch (error) {
    // Let the next health check try again instead of staying quiet for the whole window.
    if (claimed) await releaseClaim(STALL_ALERT_KEY);
    console.error("[jobs] stall alert not sent", error instanceof Error ? error.message : error);
    return { sent: false as const, reason: "error" as const };
  }
}
