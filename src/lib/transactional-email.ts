import { uncoilOnly } from "@/lib/self-hosted";
import { deliverEmail, type EmailPriority } from "../../convex/emailProviders";

type EmailMessage = { to: string | string[]; subject: string; html: string; text: string; idempotencyKey: string; replyTo?: string; priority?: EmailPriority };

/** Sends through Resend, or Brevo when Resend refuses. Throws when neither takes the email. */
export async function sendTransactionalEmail(message: EmailMessage) {
  const from = process.env.EMAIL_FROM || "Kristoffer from Uncoil <kb@uncoil.dev>";
  const replyTo = message.replyTo || process.env.EMAIL_REPLY_TO || uncoilOnly("kb@uncoil.dev");
  const outcome = await deliverEmail({ from, replyTo, to: message.to, subject: message.subject, html: message.html, text: message.text, idempotencyKey: message.idempotencyKey }, process.env, fetch, message.priority);
  if (outcome.notConfigured) { console.info("[email:dev]", { subject: message.subject, idempotencyKey: message.idempotencyKey }); return { delivered: false, mode: "development" as const }; }
  if (outcome.held) return { delivered: false, mode: "held" as const };
  if (!outcome.ok) throw new Error(`Email provider returned ${outcome.status ?? "no answer"}`);
  return { delivered: true, mode: "provider" as const, provider: outcome.provider };
}
