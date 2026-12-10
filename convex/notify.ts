import { webhookBlockReason, type Resolver } from "./webhookGuard";

/** Sending helpers shared by alert rules, cost budgets and the weekly summary. */

export function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char] as string);
}

export type DeliveryResult = { ok: boolean; status?: number; error?: string };

/** Plain-words reason a Slack or webhook post failed, shown next to the rule. */
export function explainFailure(kind: string, status: number | undefined, body: string): string {
  const text = body.trim().slice(0, 120);
  if (kind === "slack") {
    if (/no_service|invalid_token|token_revoked/.test(text) || status === 404) return "Slack says this link no longer works. Create a new incoming webhook and paste it again.";
    if (/channel_not_found|channel_is_archived/.test(text)) return "Slack can't find the channel for this link. It may have been deleted or archived.";
    if (/action_prohibited/.test(text) || status === 403) return "Slack refused the message. Ask a workspace admin to allow this webhook.";
    if (status === 429) return "Slack is rate-limiting this link. It will work again shortly.";
  }
  if (kind === "pagerduty" && status === 400) return "PagerDuty rejected the message. Check the integration key is an Events API v2 key.";
  if (status === undefined) return "Could not reach the address. Check the link and that the service is online.";
  if (status === 401 || status === 403) return `The address refused the message (${status}). Check any password or key it needs.`;
  if (status === 404 || status === 410) return `The address was not found (${status}). The link may have been removed.`;
  if (status >= 300 && status < 400) return `The address redirected (${status}). Paste the final link instead; redirects are not followed.`;
  if (status === 429) return "The address is rate-limiting us (429).";
  if (status >= 500) return `The address had a server error (${status}).`;
  return `The address replied ${status}.`;
}

/** HMAC-SHA256 of `<timestamp>.<body>` as hex. Receivers recompute it with the shared secret to check a message came from Uncoil. */
export async function signWebhookBody(secret: string, timestamp: number, body: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${timestamp}.${body}`));
  return Array.from(new Uint8Array(mac), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * Posts JSON once and says how it went. Never throws, so one failed destination cannot stop the others.
 * Retries one time on network errors and 5xx. Slack answers 200 with an error word in the body for some problems, so the body is checked too.
 */
export async function postJson(kind: string, url: string, body: unknown, resolve?: Resolver, signingSecret?: string): Promise<DeliveryResult> {
  if (kind === "webhook") {
    const blocked = await webhookBlockReason(url, resolve);
    if (blocked) return { ok: false, error: blocked };
  }
  let last: DeliveryResult = { ok: false, error: "Not sent" };
  const payload = JSON.stringify(body);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const headers: Record<string, string> = { "Content-Type": "application/json", "User-Agent": "Uncoil-Alerts/1.0" };
      if (signingSecret) {
        const timestamp = Math.floor(Date.now() / 1000);
        headers["X-Uncoil-Signature"] = `t=${timestamp},v1=${await signWebhookBody(signingSecret, timestamp, payload)}`;
      }
      const response = await fetch(url, { method: "POST", headers, body: payload, redirect: "manual", signal: AbortSignal.timeout(10_000) });
      const text = await response.text().catch(() => "");
      const slackRejected = kind === "slack" && response.ok && text.trim() !== "" && text.trim() !== "ok";
      if (response.ok && !slackRejected) return { ok: true, status: response.status };
      last = { ok: false, status: response.status, error: explainFailure(kind, response.status, text) };
      console.error(`[alerts] ${kind} returned`, response.status, text.slice(0, 80));
      if (response.status < 500) return last;
    } catch (error) {
      console.error(`[alerts] ${kind} failed`, error);
      last = { ok: false, error: explainFailure(kind, undefined, "") };
    }
  }
  return last;
}

/**
 * Sends through Resend, with replies going to the founder, and says how it went. Never throws.
 * Without RESEND_API_KEY it logs and skips, so nothing breaks before the key is added.
 */
export async function sendEmail(args: { to: string[]; subject: string; text: string; html: string; idempotencyKey: string; headers?: Record<string, string> }): Promise<DeliveryResult> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) { console.info("[alerts] no RESEND_API_KEY set, email skipped:", args.subject); return { ok: false, error: "Email is not set up" }; }
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", "Idempotency-Key": args.idempotencyKey },
      body: JSON.stringify({ from: process.env.EMAIL_FROM || "Uncoil <alerts@uncoil.dev>", reply_to: process.env.EMAIL_REPLY_TO || "kb@uncoil.dev", to: args.to, subject: args.subject, text: args.text, html: args.html, ...(args.headers ? { headers: args.headers } : {}) }),
      signal: AbortSignal.timeout(10_000),
    });
    if (response.ok) return { ok: true, status: response.status };
    console.error("[alerts] email provider returned", response.status);
    return { ok: false, status: response.status, error: `The email provider replied ${response.status}.` };
  } catch (error) {
    console.error("[alerts] email failed", error);
    return { ok: false, error: "Could not reach the email provider." };
  }
}
