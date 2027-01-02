import { uncoilOnly } from "@/lib/self-hosted";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { getConvexClient } from "@/lib/convex";
import { sendTransactionalEmail } from "@/lib/transactional-email";
import type { EmailPriority } from "../../convex/emailProviders";
import { ABUSE_BAD_MINUTES, ABUSE_REFUSALS_PER_MINUTE, ABUSE_WINDOW_SECONDS, UPGRADE_URL, dailySpanLimit, enforcedSpanLimit, monthKey, planLimitMessage, secondsUntilNextDay, secondsUntilNextMonth, utcDay, type DayUsage } from "@/lib/plan-limits";
import { consumeRateLimit, getStrings, peekRateLimit, reserveQuota, returnRateLimit, setStrings } from "@/lib/redis-cache";

/** Which usage counters a request was really charged on. */
export type PlanReservation = { day: boolean; month: boolean };

const DAY_COUNTER_SECONDS = 2 * 24 * 3600;
const dayCounterKey = (counter: string, at: Date) => `ingest-day:${counter}:${utcDay(at.getTime())}`;
const dayRefusedKey = (counter: string, at: Date) => `ingest-day-refused:${counter}:${utcDay(at.getTime())}`;

/**
 * Counts incoming spans against the owner's monthly plan limit. One plan covers all of a person's projects,
 * so every project of the same owner draws from one shared count.
 * Returns a 429 response when the account is over its limit, or null when the data may be saved.
 * A batch that crosses the limit is refused whole.
 * `reserved` records which counters were really charged, so a later refund only returns what was taken. A counter that was down, or a
 * refused request, leaves it empty: nothing was charged and nothing may be given back.
 */
export async function planLimitResponse(project: { _id: unknown; planTier?: string; name?: string; ownerId?: string; clerkUserId?: string }, spans = 1, month = new Date(), reserved: PlanReservation = { day: false, month: false }): Promise<Response | null> {
  const spanLimit = enforcedSpanLimit(project.planTier);
  if (spanLimit === null || spans < 1) return null;
  const counter = usageCounterKey(project);
  try {
    const dayLimit = dailySpanLimit(project.planTier);
    if (dayLimit !== null) {
      const daily = await reserveQuota(dayCounterKey(counter, month), spans, dayLimit, DAY_COUNTER_SECONDS);
      if (daily.allowed) reserved.day = true;
      if (!daily.allowed) {
        // Lets the dashboard say that data was turned away, also when a big batch did not fit just under the cap. Never throws.
        await setStrings([[dayRefusedKey(counter, month), "1"]], DAY_COUNTER_SECONDS);
        void alertUncoilOnce(project, `daily-cap:${month.toISOString().slice(0, 10)}`, `Free account hit its daily cap of ${dayLimit.toLocaleString("en-US")} spans`, "routine");
        await reportDayLimit(project, counter, month, spanLimit);
        const retryAfterSeconds = secondsUntilNextDay(month);
        return Response.json(
          { error: `This Free account reached its daily limit of ${dayLimit.toLocaleString("en-US")} spans. New data is saved again after midnight UTC, or upgrade now: ${UPGRADE_URL}`, code: "daily_limit_reached", limit: dayLimit, retryAfterSeconds, upgradeUrl: UPGRADE_URL },
          { status: 429, headers: { "Retry-After": String(retryAfterSeconds), "X-Uncoil-Daily-Limit": String(dayLimit) } },
        );
      }
    }
    const monthly = await reserveQuota(`ingest-month:${counter}:${monthKey(month)}`, spans, spanLimit, 40 * 24 * 3600);
    if (monthly.allowed) { reserved.month = true; return null; }
    await refundPlanUsage(project, spans, month, reserved);
    if ((project.planTier ?? "free") === "free") await reportPausedAccount(project, counter);
    const retryAfterSeconds = secondsUntilNextMonth(month);
    return Response.json(
      { error: planLimitMessage(spanLimit, project.planTier), code: "plan_limit_reached", limit: spanLimit, retryAfterSeconds, upgradeUrl: UPGRADE_URL },
      { status: 429, headers: { "Retry-After": String(retryAfterSeconds), "X-Uncoil-Plan-Limit": String(spanLimit) } },
    );
  } catch (error) {
    // A broken counter must never drop customer data: accept the span and carry on.
    console.warn("Monthly plan counter unavailable; accepting data:", error);
    return null;
  }
}

/**
 * Gives back spans that `planLimitResponse` counted but that were not stored: resent duplicates, and spans whose storage failed
 * so the SDK will send them again. Pass the same time the count was taken at and the `reserved` object `planLimitResponse` filled in:
 * only counters that were charged are given back, and each is cleared once returned so a second call cannot return it twice.
 * Never throws: at worst a span is counted twice.
 */
export async function refundPlanUsage(project: { _id: unknown; planTier?: string; ownerId?: string; clerkUserId?: string }, spans: number, countedAt: Date, reserved: PlanReservation) {
  if (enforcedSpanLimit(project.planTier) === null || spans < 1) return;
  const counter = usageCounterKey(project);
  try {
    if (reserved.day) { reserved.day = false; await returnRateLimit(dayCounterKey(counter, countedAt), spans); }
    if (reserved.month) { reserved.month = false; await returnRateLimit(`ingest-month:${counter}:${monthKey(countedAt)}`, spans); }
  } catch (error) {
    console.warn("Could not give back uncounted spans:", error);
  }
}

/** Asks Convex to email the owner that new data is paused. Asked at most once an hour per account; Convex sends one email a month. Never throws. */
async function reportPausedAccount(project: { _id: unknown }, counter: string) {
  try {
    const first = await consumeRateLimit(`paused-notice:${counter}`, 1, 1, 3600);
    if (!first.allowed) return;
    await getConvexClient().mutation(api.usageNotices.reportPaused, { serverSecret: process.env.EVALUATION_INTERNAL_SECRET ?? "", projectId: project._id as Id<"projects"> });
  } catch (error) {
    console.warn("Paused account email could not be requested:", error);
  }
}

/**
 * Asks Convex to email the owner that the daily limit turned data away. Asked at most once an hour per account; Convex sends one
 * email a month. When the month's spans are used up too, saving does not start again at midnight, so the paused email goes out instead.
 * Never throws.
 */
async function reportDayLimit(project: { _id: unknown }, counter: string, at: Date, monthLimit: number) {
  try {
    const first = await consumeRateLimit(`day-limit-notice:${counter}`, 1, 1, 3600);
    if (!first.allowed) return;
    const { used } = await peekRateLimit(`ingest-month:${counter}:${monthKey(at)}`, monthLimit);
    if (used >= monthLimit) return await reportPausedAccount(project, counter);
    await getConvexClient().mutation(api.usageNotices.reportDayLimit, { serverSecret: process.env.EVALUATION_INTERNAL_SECRET ?? "", projectId: project._id as Id<"projects">, at: at.getTime() });
  } catch (error) {
    console.warn("Daily limit email could not be requested:", error);
  }
}

/** The shared usage counter for a project: its owner's account, or the project itself when it has no owner. */
export function usageCounterKey(project: { _id: unknown; ownerId?: string | null; clerkUserId?: string }) {
  const owner = project.ownerId ?? project.clerkUserId;
  return owner ? `acct:${owner}` : String(project._id);
}

/** Today's spans on the counter that `planLimitResponse` enforces, or null for plans with no daily cap. Throws when Redis is unavailable. */
export async function readDayUsage(project: Parameters<typeof usageCounterKey>[0] & { planTier?: string }, now = new Date()): Promise<DayUsage | null> {
  const limit = dailySpanLimit(project.planTier);
  if (limit === null) return null;
  const counter = usageCounterKey(project);
  const [{ used }, [refused]] = await Promise.all([peekRateLimit(dayCounterKey(counter, now), limit), getStrings([dayRefusedKey(counter, now)])]);
  return { used, limit, refused: refused !== null };
}

/**
 * This month's spans on the counter that `planLimitResponse` enforces, or null for plans without a limit. Throws when Redis is unavailable.
 * It can be higher than the spans found in the saved runs: it also has those of runs that began last month and of deleted projects.
 */
export async function readMonthUsage(project: Parameters<typeof usageCounterKey>[0] & { planTier?: string; spanOwnerId?: string | null }, now = new Date()): Promise<number | null> {
  const limit = enforcedSpanLimit(project.planTier);
  if (limit === null) return null;
  // Without `spanOwnerId` the server does not say whose count it is, so none is shown rather than someone else's.
  if (project.spanOwnerId === undefined) return null;
  const counter = usageCounterKey({ _id: project._id, ownerId: project.spanOwnerId });
  return (await peekRateLimit(`ingest-month:${counter}:${monthKey(now)}`, limit)).used;
}

/**
 * Counts a rate-limit refusal for a Free project. A minute with too many refusals is one bad minute, and enough bad minutes
 * close together pause the key. The owner is emailed and can turn it back on from the API keys page. Paid plans are never paused here.
 */
export async function recordRateLimitStrike(project: { _id: unknown; planTier?: string; name?: string }, apiKeyHash: string) {
  if ((project.planTier ?? "free") !== "free") return;
  try {
    const refusals = await consumeRateLimit(`ingest-refusals:${String(project._id)}`, 1, ABUSE_REFUSALS_PER_MINUTE, 60);
    // Only the refusal that crosses the line counts the minute; the count goes up by one each time, so exactly one request sees it.
    if (refusals.used !== ABUSE_REFUSALS_PER_MINUTE + 1) return;
    const badMinutesKey = `ingest-bad-minutes:${String(project._id)}`;
    const badMinutes = await consumeRateLimit(badMinutesKey, 1, ABUSE_BAD_MINUTES, ABUSE_WINDOW_SECONDS);
    if (badMinutes.used < ABUSE_BAD_MINUTES) return;
    await getConvexClient().mutation(api.projects.pauseApiKeyForAbuse, {
      projectId: project._id as Id<"projects">,
      apiKeyHash,
      reason: "Repeated rate-limit refusals on the Free plan",
      notifyOwner: true,
    });
    // A key that is turned back on starts from zero.
    await returnRateLimit(badMinutesKey, badMinutes.used);
    await alertUncoilOnce(project, "paused", "Free API key paused after repeated rate-limit refusals");
  } catch (error) {
    console.warn("Abuse check unavailable; leaving the key active:", error);
  }
}

/** Emails the Uncoil team once per project and event, so we notice a spike before the database does. Routine ones leave the day's last sends to sign-in mail. Never throws. */
async function alertUncoilOnce(project: { _id: unknown; name?: string }, event: string, what: string, priority: EmailPriority = "account") {
  try {
    const first = await consumeRateLimit(`abuse-alert:${String(project._id)}:${event}`, 1, 1, 2 * 24 * 3600);
    if (!first.allowed) return;
    const to = process.env.UNCOIL_ABUSE_ALERT_EMAIL || uncoilOnly("kb@uncoil.dev");
    if (!to) return;
    const label = project.name ? `${project.name} (${String(project._id)})` : String(project._id);
    await sendTransactionalEmail({
      to,
      subject: `[Uncoil] ${what}`,
      text: `${what}.\n\nProject: ${label}\nTime: ${new Date().toISOString()}\n\nSee it in the admin page: https://eu.cloud.uncoil.dev/admin`,
      html: `<p>${what}.</p><p>Project: ${label}<br>Time: ${new Date().toISOString()}</p><p><a href="https://eu.cloud.uncoil.dev/admin">Open the admin page</a></p>`,
      idempotencyKey: `abuse-alert-${String(project._id)}-${event}`,
      priority,
    });
  } catch (error) {
    console.warn("Abuse alert email could not be sent:", error);
  }
}
