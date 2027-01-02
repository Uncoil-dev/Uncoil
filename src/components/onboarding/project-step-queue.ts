import { friendlyAuthError } from "@/lib/auth-errors";
import type { ConvexAuthReadiness } from "@/hooks/use-convex-auth-readiness";

export type QueuedSubmitAction = "none" | "wait" | "run" | "fail";

/** Decides what to do with a submit that was held back while the workspace session was loading. */
export function queuedSubmitAction(queued: boolean, status: ConvexAuthReadiness["status"]): QueuedSubmitAction {
  if (!queued) return "none";
  if (status === "loading") return "wait";
  return status === "authenticated" ? "run" : "fail";
}

export function verificationSentMessage(email: string): string {
  return `Sent to ${email}. Check your inbox, then try again.`;
}

/** Asks for a new confirmation email and says what really happened, so a refused send never reads as sent. */
export async function resendConfirmation(send: () => Promise<{ error?: unknown }>, email: string): Promise<{ sent: boolean; note: string }> {
  const result = await send().catch((error: unknown) => ({ error }));
  return result.error
    ? { sent: false, note: friendlyAuthError(result.error, "We could not send the email. Try again in a minute.") }
    : { sent: true, note: verificationSentMessage(email) };
}
