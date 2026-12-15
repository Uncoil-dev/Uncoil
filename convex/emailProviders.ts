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
};

export type EmailProvider = "resend" | "brevo";
export type EmailOutcome = { ok: boolean; provider?: EmailProvider; status?: number; error?: string; notConfigured?: boolean };

type Env = Record<string, string | undefined>;
type Fetch = typeof fetch;

const TIMEOUT_MS = 10_000;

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
    return { ok: false, provider: "resend", error: "Could not reach Resend." };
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
    return { ok: false, provider: "brevo", error: "Could not reach Brevo." };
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
export async function deliverEmail(email: OutgoingEmail, env: Env = process.env, doFetch: Fetch = fetch): Promise<EmailOutcome> {
  const resendKey = env.RESEND_API_KEY;
  const brevoKey = env.BREVO_API_KEY;
  if (!resendKey && !brevoKey) return { ok: false, notConfigured: true, error: "Email is not set up" };
  if (resendKey) {
    const first = await sendWithResend(email, resendKey, doFetch);
    if (first.ok || !brevoKey || !shouldFallBack(first)) {
      if (!first.ok) console.error("[email] resend failed", first.status ?? "network");
      return first;
    }
    console.warn("[email] resend refused, sending through brevo", first.status ?? "network");
  }
  const outcome = await sendWithBrevo(email, brevoKey as string, doFetch);
  if (!outcome.ok) console.error("[email] brevo failed", outcome.status ?? "network");
  return outcome;
}
