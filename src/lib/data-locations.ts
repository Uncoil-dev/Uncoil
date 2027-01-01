import { HOSTED_AI } from "./hosted-ai.ts";
import { PLAN_RETENTION_DAYS } from "./retention.ts";

/**
 * Public "where your data lives" facts for the EU cloud. Every line here must stay true:
 * - Convex: config/regional-cloud.json (aws eu-west-1, Ireland).
 * - Our server (web app, API, ClickHouse, Inngest, Redis): one Contabo machine in Lauterbourg,
 *   France, checked by IP location and Contabo's EU data centre page.
 * - Backups: nightly to a Cloudflare R2 bucket with EU jurisdiction, 14 days kept.
 * - Email: Resend sends from Ireland (eu-west-1) but stores every email in the United States, whatever
 *   the sending region (resend.com/security/gdpr). Backup sender Brevo: OVH France and Germany plus
 *   Google Cloud Belgium (Brevo help article "Data storage location").
 * - Analytics: PostHog's EU cloud in Frankfurt (NEXT_PUBLIC_POSTHOG_HOST is eu.i.posthog.com).
 * TRACE_STORE_LOCATION is the city and country of that server.
 */
export const TRACE_STORE_LOCATION: string | null = "Lauterbourg, France";

export const BACKUP_DAYS = 14;

export type DataLocation = {
  what: string;
  where: string;
  place: string;
  eu: "yes" | "no" | "own";
  note: string;
};

const OUR_SERVER = TRACE_STORE_LOCATION ?? "A server we run, not a shared cloud";

export const dataLocations: readonly DataLocation[] = [
  {
    what: "Account and project data",
    where: "Convex",
    place: "Ireland (AWS eu-west-1)",
    eu: "yes",
    note: "Sign-in, projects, API-key hashes, alerts, prompts, datasets, comments, scores and settings.",
  },
  {
    what: "Traces and steps",
    where: "Our own ClickHouse database",
    place: OUR_SERVER,
    eu: "own",
    note: "Every run and every step, with inputs and outputs after redaction.",
  },
  {
    what: "Event queue",
    where: "Our own Inngest server",
    place: OUR_SERVER,
    eu: "own",
    note: "Checks and alerts wait here. An entry holds the ids of a span and a short error text. Prompts and answers go straight to trace storage.",
  },
  {
    what: "Cache and rate limits",
    where: "Our own Redis",
    place: OUR_SERVER,
    eu: "own",
    note: "Short-lived counters, cached chart data and daily totals of page visits, without IP addresses or ids.",
  },
  {
    what: "Encrypted backups",
    where: "Cloudflare R2",
    place: "EU bucket",
    eu: "yes",
    note: `Nightly copies. Each one is deleted after ${BACKUP_DAYS} days.`,
  },
  {
    what: "Emails we send",
    where: "Resend",
    place: "United States",
    eu: "no",
    note: "Sign-in links, alerts and account emails. Alert and failure emails can include the error text of a run. Budget emails can name one of your end users. They are sent from Ireland, but Resend stores them in the United States.",
  },
  {
    what: "Emails when Resend is full or down",
    where: "Brevo",
    place: "France, Germany and Belgium",
    eu: "yes",
    note: "The same emails, sent only when Resend is at its daily limit or unavailable.",
  },
  {
    what: "Payments",
    where: "Stripe",
    place: "Stripe's own regions",
    eu: "no",
    note: "Billing only. Uncoil never stores full card numbers.",
  },
  {
    what: "Site analytics, if you accept it",
    where: "PostHog, Google Analytics and Microsoft Clarity",
    place: "Germany (PostHog) and United States (Google)",
    eu: "no",
    note: "Page visits and clicks. Microsoft Clarity also records scrolling and mouse movement. All of it is off until you accept it in the cookie banner.",
  },
  {
    what: "AI checks and AI answers",
    where: `${HOSTED_AI.name}, or the AI key you add`,
    place: `${HOSTED_AI.country} (${HOSTED_AI.name})`,
    eu: HOSTED_AI.eu ? "yes" : "no",
    note: "Off until an owner or admin of the project turns it on. Then only the text a check or question needs is sent.",
  },
  {
    what: "Sign-in protection",
    where: "Better Auth",
    place: "Can be in the United States",
    eu: "no",
    note: "Cloudflare can also check that an email sign-up is not a bot, from details of the browser. Better Auth receives browser details and the name of the page when you open a sign-in, sign-up or password page, sign in or out, change your account or team, or open a project in another team. It can also receive account and team activity with names, email addresses and IP addresses.",
  },
];

export const retentionRows = [
  ["Free", PLAN_RETENTION_DAYS.free],
  ["Pro", PLAN_RETENTION_DAYS.pro],
  ["Team", PLAN_RETENTION_DAYS.team],
] as const;

const COUNT_WORDS = ["No", "One", "Two", "Three", "Four", "Five", "Six"] as const;

/** Counts behind the /security copy, derived from the table so the text cannot drift from it. */
export function dataPlaceSummary(rows: readonly DataLocation[] = dataLocations) {
  const outside = rows.filter((row) => row.eu === "no").length;
  return { total: rows.length, outsideEu: outside, outsideEuWord: COUNT_WORDS[outside] ?? String(outside) };
}

/** Where traces sit, worded for the privacy policy; follows the trace store row so the pages agree. */
export function traceStorageSentence(): string {
  return `Account data is stored in Ireland. Traces, the event queue and the cache run on a server we operate ourselves in ${TRACE_STORE_LOCATION ?? "the EU"}.`;
}
