import { emailsLeft } from "../../convex/emailProviders";
import { CRASH_DIGEST_TO } from "@/lib/crash-report";
import { claimOnce, releaseClaim } from "@/lib/redis-cache";
import { sendTransactionalEmail } from "@/lib/transactional-email";

/** The operator is warned when fewer than this many emails are left: 30 to 50 people signing up by email. */
export const LOW_EMAILS = 100;
const WARN_EVERY_HOURS = 12;
const WARN_KEY = "email:low-alert";
/** A busy sign-up page asks often. The providers are asked at most once in this time. */
const KEEP_MS = 60_000;

let kept: { at: number; left: Promise<number | null> } | null = null;

export function readEmailsLeft(now = Date.now()) {
  if (!kept || now - kept.at >= KEEP_MS) kept = { at: now, left: emailsLeft() };
  return kept.left;
}

/** Emails the operator while there is still time to raise the limit. Never throws. */
export async function warnWhenLow(left: number | null) {
  if (left === null || left >= LOW_EMAILS || !CRASH_DIGEST_TO || process.env.NODE_ENV !== "production") return;
  let claimed = false;
  try {
    claimed = await claimOnce(WARN_KEY, WARN_EVERY_HOURS * 3600);
    if (!claimed) return;
    const text = [
      `Uncoil can send about ${left} more emails now. Each person who signs up by email needs 2 or 3.`,
      "At zero, the sign-up page points people to GitHub and Google instead.",
      "To raise the limit, move Brevo or Resend to a paid plan. Nothing has to change in Uncoil.",
    ].join("\n\n");
    const html = text.split("\n\n").map((line) => `<p>${line}</p>`).join("");
    const result = await sendTransactionalEmail({ to: CRASH_DIGEST_TO, priority: "account", subject: `Uncoil can send about ${left} more emails`, text, html, idempotencyKey: `email-low-${Date.now()}` });
    if (!result.delivered) throw new Error(`not delivered (${result.mode})`);
  } catch (error) {
    if (claimed) await releaseClaim(WARN_KEY).catch(() => {});
    console.error("[email] low warning not sent", error instanceof Error ? error.message : error);
  }
}
