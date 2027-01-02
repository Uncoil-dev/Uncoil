/**
 * Sends one email through Resend, and through Brevo when Resend refuses it.
 *
 * Both free plans have a daily cap (Resend 100, Brevo 300). Resend answers 429 once
 * its cap or rate limit is hit, so a 429, a 5xx, a refused Resend key (401/403) or a
 * network error hands the email to Brevo when BREVO_API_KEY is set. Other 4xx answers
 * (bad address, bad body) are returned as they are, because Brevo would refuse the
 * same email. Brevo has no idempotency key, so a Resend timeout that did send can
 * rarely mean a second copy; a duplicate is better than a lost sign-in email.
 *
 * Resend's daily count is shared by every sender. "routine" mail (weekly summary, setup
 * nudge, first-trace note, crash note, failed-run emails) leaves the last EMAIL_DAILY_RESERVE
 * sends of Resend's day and month to account mail (sign-up links, resets, invites, alert rules): near
 * the cap it goes straight to Brevo, or is skipped when Brevo is not set up.
 *
 * Resend stores every email in the United States; Brevo stores them in the EU. With ERROR_EMAILS_VIA_BREVO=1 an
 * email that quotes a run's error text or names a customer's user goes through Brevo first, and Resend only ever gets
 * the version without it.
 *
 * Plain module with no Convex imports, so the web app can share it.
 */

export type OutgoingEmail = {
  from: string;
  to: string | string[];
  subject: string;
  html: string;
  text: string;
  replyTo?: string;
  idempotencyKey?: string;
  headers?: Record<string, string>;
  /** The same email without error text or a customer's user. Set only on emails that hold one of them. */
  withoutRunText?: { subject: string; html: string; text: string };
};

export type EmailProvider = "resend" | "brevo";
/** `maybeSent` is true when a provider gave no answer, so the email may have gone out although `ok` is false. */
export type EmailOutcome = { ok: boolean; provider?: EmailProvider; status?: number; error?: string; notConfigured?: boolean; held?: boolean; maybeSent?: boolean };
export type EmailPriority = "account" | "routine";
export type ResendUsage = { dailyUsed: number; dailyLimit: number | null; monthlyUsed: number; monthlyLimit: number | null };

type Env = Record<string, string | undefined>;
type Fetch = typeof fetch;

const TIMEOUT_MS = 10_000;
const DEFAULT_RESERVE = 25;

/**
 * Reads Resend's own count for today and this month, which covers every sender on the account.
 * The usage endpoint may need a full-access key, so the newsletter key is tried first.
 */
export async function readResendUsage(env: Env = process.env, doFetch: Fetch = fetch): Promise<ResendUsage | null> {
  for (const key of [env.NEWSLETTER_RESEND_KEY, env.RESEND_API_KEY]) {
    if (!key) continue;
    try {
      const response = await doFetch("https://api.resend.com/usage", { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(5_000) });
      if (!response.ok) continue;
      const body = (await response.json()) as { emails?: { daily?: { used?: number; limit?: number | null }; monthly?: { used?: number; limit?: number | null } } };
      const daily = body.emails?.daily;
      if (typeof daily?.used !== "number") continue;
      return { dailyUsed: daily.used, dailyLimit: daily.limit ?? null, monthlyUsed: body.emails?.monthly?.used ?? 0, monthlyLimit: body.emails?.monthly?.limit ?? null };
    } catch {
      // A slow or missing count must never stop an email.
    }
  }
  return null;
}

/** True when routine mail should leave what is left of Resend's day or month to account mail. */
export function nearResendCap(usage: ResendUsage | null, reserve: number) {
  if (!usage) return false;
  if (usage.dailyLimit !== null && usage.dailyUsed >= usage.dailyLimit - reserve) return true;
  return usage.monthlyLimit !== null && usage.monthlyUsed >= usage.monthlyLimit - reserve;
}

/** What is left of Brevo's day on its free plan, or of the month on a paid one. Null when Brevo does not say. */
async function readBrevoLeft(apiKey: string, doFetch: Fetch): Promise<number | null> {
  try {
    const response = await doFetch("https://api.brevo.com/v3/account", { headers: { "api-key": apiKey, Accept: "application/json" }, signal: AbortSignal.timeout(5_000) });
    if (!response.ok) return null;
    const { plan } = (await response.json()) as { plan?: { type?: string; creditsType?: string; credits?: number }[] };
    const credits = plan?.find((item) => item.creditsType === "sendLimit" && item.type !== "sms")?.credits;
    return typeof credits === "number" ? credits : null;
  } catch {
    return null;
  }
}

/**
 * How many emails both providers still take now, or null when that is not known. Past its limit Brevo answers "accepted"
 * and holds the email until later, so a sign-up link can arrive after it has run out and no error shows it.
 */
export async function emailsLeft(env: Env = process.env, doFetch: Fetch = fetch): Promise<number | null> {
  const [usage, brevo] = await Promise.all([
    env.RESEND_API_KEY ? readResendUsage(env, doFetch) : null,
    env.BREVO_API_KEY ? readBrevoLeft(env.BREVO_API_KEY, doFetch) : 0,
  ]);
  if (brevo === null) return null;
  if (!env.RESEND_API_KEY) return env.BREVO_API_KEY ? brevo : null;
  // Account email reaches Brevo once Resend refuses it, so an empty Brevo nearly always means both are used up.
  if (!usage) return env.BREVO_API_KEY && brevo <= 0 ? 0 : null;
  const day = usage.dailyLimit === null ? Infinity : usage.dailyLimit - usage.dailyUsed;
  const month = usage.monthlyLimit === null ? Infinity : usage.monthlyLimit - usage.monthlyUsed;
  const left = Math.max(0, Math.min(day, month)) + Math.max(0, brevo);
  return Number.isFinite(left) ? left : null;
}

function reserveFrom(env: Env) {
  const parsed = Number(env.EMAIL_DAILY_RESERVE);
  return env.EMAIL_DAILY_RESERVE && Number.isFinite(parsed) && parsed >= 0 ? parsed : DEFAULT_RESERVE;
}

/** Splits `Name <address>` into its parts. A bare address has no name. */
export function parseMailbox(value: string): { email: string; name?: string } {
  const match = value.match(/^\s*(.*?)\s*<([^>]+)>\s*$/);
  if (!match) return { email: value.trim() };
  const name = match[1].replace(/^"|"$/g, "").trim();
  return name ? { email: match[2].trim(), name } : { email: match[2].trim() };
}

function shouldFallBack(outcome: EmailOutcome) {
  const status = outcome.status;
  return status === undefined || status === 401 || status === 403 || status === 429 || status >= 500;
}

async function sendWithResend(email: OutgoingEmail, apiKey: string, doFetch: Fetch): Promise<EmailOutcome> {
  try {
    const response = await doFetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", ...(email.idempotencyKey ? { "Idempotency-Key": email.idempotencyKey } : {}) },
      body: JSON.stringify({ from: email.from, to: email.to, subject: email.subject, html: email.html, text: email.text, ...(email.replyTo ? { reply_to: email.replyTo } : {}), ...(email.headers ? { headers: email.headers } : {}) }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.ok) return { ok: true, provider: "resend", status: response.status };
    return { ok: false, provider: "resend", status: response.status, error: `Resend replied ${response.status}.` };
  } catch {
    return { ok: false, provider: "resend", maybeSent: true, error: "Could not reach Resend." };
  }
}

async function postToBrevo(email: OutgoingEmail, apiKey: string, doFetch: Fetch, headers?: Record<string, string>): Promise<EmailOutcome> {
  const recipients = (Array.isArray(email.to) ? email.to : [email.to]).map((address) => parseMailbox(address));
  try {
    const response = await doFetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "api-key": apiKey, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ sender: parseMailbox(email.from), to: recipients, subject: email.subject, htmlContent: email.html, textContent: email.text, ...(email.replyTo ? { replyTo: parseMailbox(email.replyTo) } : {}), ...(headers ? { headers } : {}) }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.ok) return { ok: true, provider: "brevo", status: response.status };
    return { ok: false, provider: "brevo", status: response.status, error: `Brevo replied ${response.status}.` };
  } catch {
    return { ok: false, provider: "brevo", maybeSent: true, error: "Could not reach Brevo." };
  }
}

async function sendWithBrevo(email: OutgoingEmail, apiKey: string, doFetch: Fetch): Promise<EmailOutcome> {
  const outcome = await postToBrevo(email, apiKey, doFetch, email.headers);
  // Brevo only accepts some custom headers. If it turns the email down because of
  // them (400), send it again without, so an unsubscribe header never costs the email.
  if (!outcome.ok && outcome.status === 400 && email.headers) return postToBrevo(email, apiKey, doFetch);
  return outcome;
}

/** Sends the email and says which provider took it. Never throws. */
export async function deliverEmail(email: OutgoingEmail, env: Env = process.env, doFetch: Fetch = fetch, priority: EmailPriority = "account"): Promise<EmailOutcome> {
  const resendKey = env.RESEND_API_KEY;
  const brevoKey = env.BREVO_API_KEY;
  if (!resendKey && !brevoKey) return { ok: false, notConfigured: true, error: "Email is not set up" };
  if (email.withoutRunText && env.ERROR_EMAILS_VIA_BREVO === "1") return deliverRunTextEmail(email, email.withoutRunText, env, doFetch, priority);
  if (resendKey && priority === "routine" && nearResendCap(await readResendUsage(env, doFetch), reserveFrom(env))) {
    if (!brevoKey) {
      console.warn("[email] resend is near its cap, routine email skipped:", email.subject);
      return { ok: false, held: true, error: "Skipped so account emails can still go out today." };
    }
    const outcome = await sendWithBrevo(email, brevoKey, doFetch);
    if (!outcome.ok) console.error("[email] brevo failed", outcome.status ?? "network");
    return outcome;
  }
  let maybeSent = false;
  if (resendKey) {
    const first = await sendWithResend(email, resendKey, doFetch);
    if (first.ok || !brevoKey || !shouldFallBack(first)) {
      if (!first.ok) console.error("[email] resend failed", first.status ?? "network");
      return first;
    }
    maybeSent = first.maybeSent === true;
    console.warn("[email] resend refused, sending through brevo", first.status ?? "network");
  }
  const outcome = await sendWithBrevo(email, brevoKey as string, doFetch);
  if (outcome.ok) return outcome;
  console.error("[email] brevo failed", outcome.status ?? "network");
  return maybeSent ? { ...outcome, maybeSent } : outcome;
}

/** Brevo gets the full email. If it can't take it, Resend sends the version without the run's text. */
async function deliverRunTextEmail(email: OutgoingEmail, withoutRunText: NonNullable<OutgoingEmail["withoutRunText"]>, env: Env, doFetch: Fetch, priority: EmailPriority): Promise<EmailOutcome> {
  let maybeSent = false;
  if (env.BREVO_API_KEY) {
    const first = await sendWithBrevo(email, env.BREVO_API_KEY, doFetch);
    if (first.ok) return first;
    console.error("[email] brevo failed", first.status ?? "network");
    if (!env.RESEND_API_KEY) return first;
    maybeSent = first.maybeSent === true;
  }
  const second = await deliverEmail({ ...email, ...withoutRunText, withoutRunText: undefined }, { ...env, BREVO_API_KEY: undefined }, doFetch, priority);
  return !second.ok && maybeSent ? { ...second, maybeSent } : second;
}
