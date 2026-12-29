import { SELF_HOSTED_TIER } from "./self-hosted.ts";
import { planById, type PlanId } from "./pricing-plans.ts";

/** Paid plans may run this far past their included spans before new data is refused (a buffer, not a promise). */
export const PAID_GRACE = 0.1;

/**
 * Monthly span limits applied when data comes in.
 * Free stops exactly at its limit. Pro and Team stop at their limit plus a 10% buffer, so a busy day never cuts off a paying customer right at the line.
 * Enterprise and unknown tiers are never blocked, so a backend that has not been redeployed yet cannot lock anyone out.
 */
export function enforcedSpanLimit(tier: string | undefined): number | null {
  if (tier === "free") return planById("free" as PlanId).spanLimit;
  if (tier === "pro" || tier === "team") return Math.floor(planById(tier).spanLimit * (1 + PAID_GRACE));
  return null;
}

/** Plans that are never held to a monthly number: Enterprise, and every project on a self-hosted copy. */
export function hasNoSpanCap(tier: string | undefined): boolean {
  return tier === "enterprise" || tier === SELF_HOSTED_TIER;
}

/**
 * People a workspace may hold, counting open invitations, taken from the best plan it can draw on.
 * A workspace with no paid plan gets the Free limit; Enterprise and self-hosted copies are never limited.
 */
export function memberLimit(tiers: readonly (string | undefined)[]): number | null {
  if (tiers.some(hasNoSpanCap)) return null;
  const best: PlanId = tiers.includes("team") ? "team" : tiers.includes("pro") ? "pro" : "free";
  return Number(planById(best).members);
}

/** Company sign-in (SAML) is a Team and Enterprise feature, also on a self-hosted copy: true when the workspace can draw on one of those. */
export function allowsCompanySignIn(tiers: readonly (string | undefined)[]): boolean {
  return tiers.includes("team") || tiers.includes("enterprise");
}

/** The refusal shown when an invitation would go past the plan's member limit, or null when there is room. */
export function memberLimitMessage(limit: number | null, seatsUsed: number): string | null {
  if (limit === null || seatsUsed < limit) return null;
  return `Your plan allows ${limit} member${limit === 1 ? "" : "s"}. Upgrade to invite more people.`;
}

/** Seat counter shown beside the invite form: people plus open invitations against the plan limit. */
export function seatCounterLabel(limit: number | null, seatsUsed: number): string {
  return limit === null ? `${seatsUsed} seats used` : `${seatsUsed} of ${limit} seats used`;
}

/** One row per limit that changes when moving between plans, e.g. "Steps a month: 50k to 200k". */
export function planChangeRows(from: PlanId, to: PlanId): { label: string; from: string; to: string }[] {
  const a = planById(from);
  const b = planById(to);
  return [
    { label: "Steps a month", from: a.spans, to: b.spans },
    { label: "History", from: a.retention, to: b.retention },
    { label: "People", from: a.members, to: b.members },
  ].filter((row) => row.from !== row.to);
}

export type UsageLevel = "ok" | "warn" | "over" | "blocked";

/** Where a project stands against its plan: ok under 80%, warn from 80%, over the included spans, blocked once new data is refused. */
export function usageLevel(spans: number, tier: string | undefined): UsageLevel {
  if (hasNoSpanCap(tier)) return "ok";
  const included = planById((tier ?? "free") as PlanId).spanLimit;
  const hard = enforcedSpanLimit(tier);
  if (hard !== null && spans >= hard) return "blocked";
  if (spans >= included) return "over";
  return spans / included >= 0.8 ? "warn" : "ok";
}

/** One plain line for the top of the usage meter: spans used of the included amount, the reset date and what happens at the cap. */
export function usageSentence(spans: number, tier: string | undefined, now: Date): string {
  const used = spans.toLocaleString("en-US");
  if (tier === "enterprise") return `${used} spans used this month. Enterprise has no monthly span cap.`;
  if (tier === SELF_HOSTED_TIER) return `${used} spans used this month. A self-hosted Uncoil has no span cap.`;
  const plan = planById((tier ?? "free") as PlanId);
  const reset = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  const head = `${used} of ${plan.spanLimit.toLocaleString("en-US")} spans used this month. Resets ${reset}.`;
  const hard = enforcedSpanLimit(tier) ?? plan.spanLimit;
  if (hard > plan.spanLimit) return `${head} ${plan.name} never charges extra for spans: new data pauses at ${hard.toLocaleString("en-US")}.`;
  return `${head} ${plan.name} never charges you: new data pauses at the limit.`;
}

/** Calendar month in UTC, e.g. "2026-10". Matches the usage meter, which also counts by UTC month. */
export function monthKey(now: Date) {
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** Whole seconds until the next UTC month begins (at least 1). */
export function secondsUntilNextMonth(now: Date) {
  const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1);
  return Math.max(1, Math.ceil((next - now.getTime()) / 1000));
}

/** Where a refused request tells people to go to upgrade. Plain link, no sign-in step in between. */
export const UPGRADE_URL = "https://www.uncoil.dev/pricing";

/** Splits a limit message from the upgrade address it ends with, for screens that show a button in its place. */
export function splitUpgradeUrl(message: string): { text: string; upgrade: boolean } {
  const upgrade = message.endsWith(`: ${UPGRADE_URL}`);
  return { text: upgrade ? `${message.slice(0, -UPGRADE_URL.length - 2)}.` : message, upgrade };
}

export function planLimitMessage(limit: number, tier: string | undefined = "free") {
  const formatted = limit.toLocaleString("en-US");
  if (tier === "free") {
    return `Your account has used its ${formatted} free spans for the month, shared by all your projects. New data is not saved until the month resets or you upgrade: ${UPGRADE_URL}`;
  }
  return `Your account has used all ${formatted} spans its plan allows this month, shared by all your projects. New data is not saved until the month resets or the plan is upgraded: ${UPGRADE_URL}`;
}

/** Free projects get one email when they pass 80% of the month's spans. */
export function shouldWarnAboutUsage(spans: number, tier: string | undefined, warnedMonth: string | undefined, month: string) {
  if ((tier ?? "free") !== "free" || warnedMonth === month) return false;
  return usageLevel(spans, tier) !== "ok";
}

/** Free accounts may own this many projects; all of them share the account's monthly spans. */
export { FREE_MAX_PROJECTS } from "./free-plan-limits.ts";

/** Requests (or OTLP spans) per minute per project. Free is held lower than paid so a leaked or looping key cannot flood storage. */
export function ingestLimitPerMinute(tier: string | undefined, paidLimit: number): number {
  return (tier ?? "free") === "free" ? Math.min(paidLimit, 300) : paidLimit;
}

/** Most spans one OTLP request may carry; bigger batches are refused with 413 so they cannot sidestep the per-span checks. */
export const MAX_SPANS_PER_REQUEST = 1_000;

/** Free spans bigger than this are trimmed (not refused), so a long prompt still shows up, just shortened. Paid plans keep the full 1 MB request. */
export const FREE_MAX_SPAN_BYTES = 256 * 1024;

const TRIM_NOTE = "\n…[trimmed by Uncoil: Free plan keeps up to 64 KB of text per field]";
const FIELD_LIMITS = { input: 64_000, output: 64_000, errorMessage: 16_000, stackTrace: 16_000 } as const;
const METADATA_LIMIT = 32_000;
const ATTACHMENTS_LIMIT = 32_000;

function asText(value: unknown) {
  return typeof value === "string" ? value : JSON.stringify(value ?? "");
}

/** Shortens the large text fields of an oversized Free span. Returns the same object when nothing needed trimming. */
export function trimOversizedSpan<T extends Record<string, unknown>>(span: T): { span: T; trimmed: boolean } {
  const next: Record<string, unknown> = { ...span };
  let trimmed = false;
  for (const [field, limit] of Object.entries(FIELD_LIMITS)) {
    if (next[field] === undefined) continue;
    const text = asText(next[field]);
    if (text.length > limit) {
      next[field] = text.slice(0, limit) + TRIM_NOTE;
      trimmed = true;
    }
  }
  if (next.attachments !== undefined && asText(next.attachments).length > ATTACHMENTS_LIMIT) {
    next.attachments = [];
    trimmed = true;
  }
  const metadata = next.metadata as Record<string, unknown> | undefined;
  if (metadata && asText(metadata).length > METADATA_LIMIT) {
    next.metadata = { uncoilTrimmed: "metadata over 32 KB was dropped on the Free plan" };
    trimmed = true;
  }
  if (!trimmed) return { span, trimmed };
  next.metadata = { ...(next.metadata as Record<string, unknown> | undefined), uncoilTrimmed: true };
  return { span: next as T, trimmed };
}

/** Daily cap for Free: 10,000 spans. Room for a heavy day of testing, but one runaway loop cannot burn the 50k month. */
export const FREE_DAILY_SPAN_LIMIT = 10_000;

export function dailySpanLimit(tier: string | undefined): number | null {
  return (tier ?? "free") === "free" ? FREE_DAILY_SPAN_LIMIT : null;
}

/** A Free account's spans counted so far this UTC day. `refused` is true once data was turned away today because it did not fit. */
export type DayUsage = { used: number; limit: number; refused: boolean };

/** Where a Free account stands against its daily cap. A batch that does not fit is refused whole, so data can be turned away just under the cap. */
export function dayUsageLevel(day: DayUsage | null | undefined): Exclude<UsageLevel, "over"> {
  if (!day) return "ok";
  if (day.refused || day.used >= day.limit) return "blocked";
  return day.used / day.limit >= 0.8 ? "warn" : "ok";
}

/** The usage pages' label once the daily cap turned data away. Under the cap only what did not fit was refused; smaller sends are still saved. */
export function dayBlockedLabel(day: DayUsage) {
  return day.used >= day.limit ? "New data paused" : "Some data not saved";
}

/** True when the daily cap is what stops, or will first stop, this account's data. The monthly limit wins a tie, since it lasts longer. */
export function dayLimitComesFirst(month: UsageLevel, day: DayUsage | null | undefined) {
  const urgency: Record<UsageLevel, number> = { ok: 0, warn: 1, over: 2, blocked: 3 };
  return urgency[dayUsageLevel(day)] > urgency[month];
}

/** When the daily count starts over, with the reader's own clock time when that is not UTC. */
export function dayResetLabel(now: Date, timeZone?: string) {
  const reset = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
  const time = (zone?: string) => reset.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: zone });
  const local = time(timeZone);
  return local === time("UTC") ? "midnight UTC" : `midnight UTC (${local} your time)`;
}

/** What the daily cap means right now, for the limit notice and the usage pages. Null while the account is far from it. */
export function dayUsageSentence(day: DayUsage | null | undefined, now: Date, timeZone?: string): string | null {
  const level = dayUsageLevel(day);
  if (!day || level === "ok") return null;
  const limit = day.limit.toLocaleString("en-US");
  const reset = dayResetLabel(now, timeZone);
  if (day.used >= day.limit) return `You've used all ${limit} spans the Free plan saves in a day. New data is paused until ${reset} or an upgrade.`;
  const head = `You've used ${day.used.toLocaleString("en-US")} of the ${limit} spans the Free plan saves in a day.`;
  if (level === "blocked") return `${head} Data that did not fit was not saved. The count resets at ${reset}, or upgrade now.`;
  return `${head} At the limit, new data pauses until ${reset} or an upgrade.`;
}

/** Whole seconds until the next UTC midnight (at least 1). */
export function secondsUntilNextDay(now: Date) {
  const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  return Math.max(1, Math.ceil((next - now.getTime()) / 1000));
}

/**
 * A Free key is paused only for sending far too much for a long time. A minute counts against it when more than this many calls
 * were refused in it, and it counts once however many more follow, so one burst of parallel steps is one bad minute at most.
 */
export const ABUSE_REFUSALS_PER_MINUTE = 300;
/** Bad minutes within the window below that pause the key. */
export const ABUSE_BAD_MINUTES = 10;
export const ABUSE_WINDOW_SECONDS = 900;

/** AI checks (AI judge grades run on Uncoil's own model key) a Free project gets per UTC day. Code checks are not counted. */
export const FREE_AI_CHECKS_PER_DAY = 50;

/**
 * The most Uncoil pays its AI provider per UTC month, in US dollars: Free projects, paid plans, judges, chats and
 * calls without an answer together. Five dollars stays under five euros. Only the AI checks of a project that bought some
 * come on top: the buyer paid for those.
 */
export const AI_BUDGET_USD_PER_MONTH = 5;

/**
 * The most one account may use of that month, in US dollars, on any plan. All projects of the same owner count together, so one
 * account can't use up the AI of everyone else, and more projects don't give more.
 */
export const AI_ACCOUNT_USD_PER_MONTH = 1;
/** A check of a project that bought checks stays outside those limits while it can cost at most this much. A dearer one, such as a costly model in a test set, counts like any other call. */
export const BOUGHT_CHECK_MAX_USD = 0.05;

/** The most the chat on the public website may use of that month, in US dollars. Its visitors have no account. */
export const AI_SITE_CHAT_USD_PER_MONTH = 0.5;

/**
 * The most one Free project may spend per UTC day on Uncoil's model key, in US dollars, where a person picks the model and writes the
 * prompt: `prompts` is the playground and experiments, `tests` is test-set runs, which also take free AI checks. The two are apart so
 * that playground use never takes away the free checks. They keep one person from using up the shared monthly budget: with the two
 * projects a Free account may own, both limits reached every day of a month come to $4.65. Projects deleted that day still count. On the default model, `prompts` is about
 * 42 ordinary answers and `tests` is about three times what 50 ordinary checks cost.
 */
export const FREE_DAILY_AI_USD = { prompts: 0.025, tests: 0.05 } as const;
export type FreeDailyUse = keyof typeof FREE_DAILY_AI_USD;

const FREE_DAILY_USE = {
  prompts: { limit: "The playground and experiments share a small daily limit on Uncoil's model", item: "This prompt" },
  tests: { limit: "Test-set runs have a small daily cost limit on Uncoil's model, next to the free AI checks", item: "This test-set row" },
} as const;

/** Shown when a call does not fit in what is left of the project's free day. */
export function freeDayMessage(use: FreeDailyUse) {
  return `This run needs more than what is left of today's free AI. ${FREE_DAILY_USE[use].limit}, and it starts over at midnight UTC. Add your own AI key in Project settings to carry on now with no limit from Uncoil, try a shorter prompt or a cheaper model, or upgrade: ${UPGRADE_URL}`;
}

/** Shown when one call could cost more than a whole free day, so waiting would not help. */
export function freeSizeMessage(use: FreeDailyUse) {
  return `${FREE_DAILY_USE[use].item} is too large to run on this model for free: it could cost more than a project's whole daily limit. Try a shorter prompt or a cheaper model, add your own AI key in Project settings to run it with no limit from Uncoil, or upgrade: ${UPGRADE_URL}`;
}

/** Shown when the month's AI budget has no room left for a call. */
export const AI_BUDGET_MESSAGE = "Uncoil's AI is paused until the 1st: we have reached the most we spend on it in a month. That's our limit, not yours, and no AI check was used. Add your own AI key in Project settings to carry on now.";

/** Shown when the account has used its own share of the month's AI budget. */
export const AI_ACCOUNT_BUDGET_MESSAGE = "This account has used its share of Uncoil's AI for this month, so it is paused until the 1st. The share counts all projects of the same owner, and no AI check was used. Add your own AI key in Project settings to carry on now.";

/** Shown when the provider behind Uncoil's own AI has given its whole amount for the day. */
export const AI_USED_UP_TODAY_MESSAGE = "Uncoil's AI has run out for today, for every project. Your own checks and limits are untouched. It is back after midnight UTC. To keep going now, connect your own model key in Project settings, under AI and model keys.";

/** Shown for a model whose price is unknown, so its cost cannot be limited. */
export const UNPRICED_MODEL_MESSAGE = "This model has no known price, so it can't run on Uncoil's AI. Pick another model, or add your own AI key in Project settings.";

/** Shown when a Free project has no AI checks left on Uncoil's key for the day. */
export const AI_CHECK_LIMIT_MESSAGE = `Free AI checks on Uncoil's model are used up for now (${FREE_AI_CHECKS_PER_DAY} a day per project). Add your own AI key in Project settings to keep checking with no limit, or upgrade: ${UPGRADE_URL}`;

/**
 * Most checks a project gets back per UTC day for calls that timed out or came back empty. A prompt can be written
 * to do that every time, so without a limit it would be free AI use without end. After a refusal or a server error of the AI service a
 * check is always given back, and what such a call may have cost still counts in the monthly budget.
 */
export const UNANSWERED_CHECKS_PER_DAY = 50;

/** AI checks on Uncoil's model key included each UTC month with a paid plan. */
export const INCLUDED_AI_CHECKS_PER_MONTH = { pro: 2_000, team: 5_000 } as const;

/** Monthly AI check levels a paid project can add on top of its plan, in checks per month. 0 means none added. */
export const AI_CHECK_LEVELS = [0, 5_000, 20_000, 60_000] as const;

/** How long prepaid AI check top-ups stay usable after purchase. */
export const AI_CHECK_TOPUP_DAYS = 365;

/** Monthly AI checks for a paid plan (included plus the chosen level), or null when the plan has no monthly limit. */
export function aiCheckMonthlyLimit(tier: string | undefined, level: number | undefined): number | null {
  if (tier !== "pro" && tier !== "team") return null;
  return INCLUDED_AI_CHECKS_PER_MONTH[tier] + (level ?? 0);
}

/** Daily AI check limit for a plan, or null when the plan has none. */
export function aiCheckDailyLimit(tier: string | undefined): number | null {
  return (tier ?? "free") === "free" ? FREE_AI_CHECKS_PER_DAY : null;
}

/** Calendar day in UTC, e.g. "2026-12-09"; the key the daily AI check count is kept under. */
export function utcDay(now: number) {
  return new Date(now).toISOString().slice(0, 10);
}
