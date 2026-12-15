import { createHash } from "node:crypto";

import { consumeRateLimit } from "@/lib/redis-cache";
import { sendTransactionalEmail } from "@/lib/transactional-email";

export type CrashReport = {
  source: "server" | "browser";
  message: string;
  stack?: string;
  route?: string;
  digest?: string;
};

// One email per distinct error per hour, and never more than 20 crash emails an hour overall.
const PER_ERROR_WINDOW_SECONDS = 60 * 60;
const GLOBAL_LIMIT_PER_HOUR = 20;

const clip = (value: string | undefined, max: number) => (value ?? "").slice(0, max);

// Strip emails and long tokens so a crash email never carries customer data or keys.
export function scrub(text: string) {
  return text
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email]")
    .replace(/(?:uncoil_sk_live_|sk-|Bearer\s+)[A-Za-z0-9_\-.]{8,}/g, "[key]");
}

// Ids that change on every request (Convex request ids and document ids, uuids, long hex) must not make each repeat look new.
const volatileId = /\[Request ID: [^\]]*\]|\b(?=[0-9a-z]*\d)(?=[0-9a-z]*[a-z])[0-9a-z]{30,40}\b|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|\b[0-9a-f]{12,}\b/gi;

export function crashFingerprint(report: CrashReport) {
  // Next gives a server error and the error screen it causes in the browser the same digest,
  // so one incident is keyed by it and sends one email, not one per side.
  if (report.digest) return createHash("sha256").update(`digest|${report.digest}`).digest("hex").slice(0, 16);
  const message = report.message.replace(volatileId, "#");
  const firstFrame = clip(report.stack, 2000).split("\n").find((line) => line.trim().startsWith("at ")) ?? "";
  return createHash("sha256").update([report.source, message, firstFrame].join("|")).digest("hex").slice(0, 16);
}

export async function reportCrash(input: CrashReport) {
  const report: CrashReport = {
    source: input.source,
    message: scrub(clip(input.message, 500)),
    stack: scrub(clip(input.stack, 4000)),
    route: clip(input.route, 200),
    digest: clip(input.digest, 64),
  };
  const fingerprint = crashFingerprint(report);
  // Always lands in the Coolify container log, even if email or Redis is down.
  console.error("[crash]", JSON.stringify({ fingerprint, ...report }));

  try {
    const perError = await consumeRateLimit(`crash:${fingerprint}`, 1, 1, PER_ERROR_WINDOW_SECONDS);
    if (!perError.allowed) return { emailed: false as const, reason: "duplicate" as const };
    const overall = await consumeRateLimit("crash:all", 1, GLOBAL_LIMIT_PER_HOUR, 60 * 60);
    if (!overall.allowed) return { emailed: false as const, reason: "throttled" as const };

    const to = process.env.CRASH_ALERT_EMAIL || process.env.EMAIL_REPLY_TO || "kb@uncoil.dev";
    const env = (process.env.UNCOIL_ENVIRONMENT ?? process.env.TRACIFY_ENVIRONMENT) || process.env.NODE_ENV || "production";
    const lines = [
      `Where: ${report.source}${report.route ? ` ${report.route}` : ""}`,
      `Environment: ${env}`,
      report.digest ? `Ref: ${report.digest}` : "",
      "",
      report.message,
      "",
      report.stack ?? "",
    ].filter((line, i, all) => line || all[i - 1] !== "");
    const text = lines.join("\n");
    const html = `<pre style="font:13px/1.5 ui-monospace,monospace;white-space:pre-wrap">${text.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</pre>`;
    await sendTransactionalEmail({
      to,
      subject: `Uncoil crash: ${report.message.slice(0, 80) || "unknown error"}`,
      html,
      text,
      priority: "routine",
      idempotencyKey: `crash-${fingerprint}-${Math.floor(Date.now() / (PER_ERROR_WINDOW_SECONDS * 1000))}`,
    });
    return { emailed: true as const };
  } catch (error) {
    console.error("[crash] alert not sent", error instanceof Error ? error.message : error);
    return { emailed: false as const, reason: "error" as const };
  }
}

/**
 * For errors a route catches and turns into a friendly 503: they never reach Next's error hook, so without this
 * a broken query or a lost span only shows in the container log. Same scrubbing, dedupe and rate limit as a crash.
 * Never throws and never blocks the response for long. Quiet outside production.
 * A bare "fetch failed" carries the real network error (host unreachable, refused, timed out) as its cause, so that goes in too.
 */
export async function reportHandledError(where: string, error: unknown) {
  console.error(`[handled] ${where}:`, error instanceof Error ? error.message : error);
  if (process.env.NODE_ENV !== "production" || process.env.PLAYWRIGHT_LOCAL_SERVER === "1") return;
  const err = error instanceof Error ? error : new Error(String(error));
  const cause = err.cause instanceof Error ? err.cause : null;
  const code = cause && "code" in cause && typeof cause.code === "string" ? ` (${cause.code})` : "";
  const stack = cause ? `${err.stack ?? ""}\nCaused by: ${cause.stack ?? cause.message}` : err.stack;
  try {
    await Promise.race([
      reportCrash({ source: "server", message: `${where}: ${err.message}${code}`, stack, route: where }),
      new Promise((resolve) => setTimeout(resolve, 2_000)),
    ]);
  } catch {
    // Reporting must never turn a handled error into a failed request.
  }
}
