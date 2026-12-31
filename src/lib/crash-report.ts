import { uncoilOnly } from "@/lib/self-hosted";
import { createHash } from "node:crypto";

import { addCrashDigestEntry, takeCrashDigestEntries, type CrashDigestEntry } from "@/lib/redis-cache";
import { CLOUD_CRASH_INTAKE, PUBLIC_SITE_HOST } from "@/lib/report-browser-crash";
import { sendTransactionalEmail } from "@/lib/transactional-email";

export type CrashReport = {
  source: "server" | "browser";
  message: string;
  stack?: string;
  route?: string;
  digest?: string;
  /** The host the visitor asked for, when known. */
  host?: string;
};

const clip = (value: string | undefined, max: number) => (value ?? "").slice(0, max);

// Strip emails and long tokens so a crash email never carries customer data or keys.
export function scrub(text: string) {
  return text
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email]")
    .replace(/(?:(?:uncoil_)?sk_live_|sk-|Bearer\s+)[A-Za-z0-9_\-.]{8,}/g, "[key]");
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

/** Where the hourly digest goes. Without an address, errors stay in the container log. */
export const CRASH_DIGEST_TO = process.env.CRASH_ALERT_EMAIL || uncoilOnly("admin@uncoil.dev");

/**
 * Logs the error and adds it to the pending digest in Redis. Nothing is emailed here:
 * `sendCrashDigest` mails one list of everything new, grouped by fingerprint, once an hour.
 * The public site has no Redis, so it hands the scrubbed report to the cloud app instead.
 */
export async function reportCrash(input: CrashReport) {
  const report: CrashReport = {
    source: input.source,
    message: scrub(clip(input.message, 500)),
    stack: scrub(clip(input.stack, 4000)),
    // A web address can carry a key or a name after the question mark.
    route: scrub(clip(input.route?.split("?")[0], 200)),
    digest: clip(input.digest, 64),
  };
  const fingerprint = crashFingerprint(report);
  // Always lands in the Coolify container log, even if Redis is down.
  console.error("[crash]", JSON.stringify({ fingerprint, ...report }));

  try {
    if (input.host === PUBLIC_SITE_HOST && !process.env.REDIS_URL) {
      const response = await fetch(CLOUD_CRASH_INTAKE, {
        method: "POST",
        body: JSON.stringify({ ...report, route: `${PUBLIC_SITE_HOST}${report.route}` }),
        signal: AbortSignal.timeout(2_000),
      });
      if (!response.ok) throw new Error(`crash intake answered ${response.status}`);
      return { queued: true as const };
    }
    const now = Date.now();
    await addCrashDigestEntry({
      fingerprint,
      source: report.source,
      route: report.route ?? "",
      message: report.message,
      stack: report.stack ?? "",
      digest: report.digest ?? "",
      count: 1,
      firstSeen: now,
      lastSeen: now,
    });
    return { queued: true as const };
  } catch (error) {
    console.error("[crash] not queued for the digest", error instanceof Error ? error.message : error);
    return { queued: false as const, reason: "error" as const };
  }
}

const escapeHtml = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;");
const stamp = (ms: number) => new Date(ms).toISOString().slice(0, 16).replace("T", " ") + " UTC";

/** The digest mail for a batch of entries, most frequent first. */
export function buildCrashDigest(entries: CrashDigestEntry[]) {
  const sorted = [...entries].sort((a, b) => b.count - a.count || b.lastSeen - a.lastSeen);
  const total = sorted.reduce((sum, e) => sum + e.count, 0);
  const env = process.env.UNCOIL_ENVIRONMENT || process.env.NODE_ENV || "production";
  const blocks = sorted.map((e, i) => {
    const frame = e.stack.split("\n").find((line) => line.trim().startsWith("at ")) ?? "";
    return [
      `${i + 1}. ${e.message.slice(0, 200) || "unknown error"}`,
      `   ${e.count}x, first ${stamp(e.firstSeen)}, last ${stamp(e.lastSeen)}`,
      `   Where: ${e.source}${e.route ? ` ${e.route}` : ""}${e.digest ? ` (ref ${e.digest})` : ""}`,
      frame ? `   ${frame.trim()}` : "",
    ].filter(Boolean).join("\n");
  });
  const text = [`${sorted.length} distinct ${sorted.length === 1 ? "error" : "errors"}, ${total} in total. Environment: ${env}`, "", ...blocks.flatMap((b) => [b, ""])].join("\n").trimEnd();
  const subject = `Uncoil errors: ${sorted.length} new ${sorted.length === 1 ? "error" : "errors"}, ${total} in total`;
  const html = `<pre style="font:13px/1.5 ui-monospace,monospace;white-space:pre-wrap">${escapeHtml(text)}</pre>`;
  return { subject, text, html };
}

/** Sends one digest of everything queued since the last one. Does nothing when the queue is empty. Puts the entries back if sending fails. */
export async function sendCrashDigest(now = Date.now()) {
  const entries = await takeCrashDigestEntries();
  if (!entries.length || !CRASH_DIGEST_TO) return { sent: false as const, errors: entries.length };
  const mail = buildCrashDigest(entries);
  try {
    await sendTransactionalEmail({
      to: CRASH_DIGEST_TO,
      priority: "routine",
      ...mail,
      idempotencyKey: `crash-digest-${Math.floor(now / (60 * 60 * 1000))}-${createHash("sha256").update(entries.map((e) => `${e.fingerprint}:${e.count}`).sort().join(",")).digest("hex").slice(0, 12)}`,
    });
  } catch (error) {
    await Promise.all(entries.map((entry) => addCrashDigestEntry(entry).catch(() => {})));
    throw error;
  }
  return { sent: true as const, errors: entries.length };
}

/**
 * For errors a route catches and turns into a friendly 503: they never reach Next's error hook, so without this
 * a broken query or a lost span only shows in the container log. Same scrubbing and digest as a crash.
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
